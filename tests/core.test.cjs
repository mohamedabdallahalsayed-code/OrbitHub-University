'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../backend/core.cjs');
const engine = require('../github.js');
const ref = core.repoRef({ owner: 'student', repo: 'project' });
const sha = 'a'.repeat(40), next = 'b'.repeat(40), treeSha = 'c'.repeat(40);
const makePlan = () => core.createPlan(ref, 'main', sha, [{ file: '.gitignore', content: 'node_modules/\n' }]);

test('an initial audit failure leaves the plan unconsumed and performs no writes', async () => {
  const { gh, calls } = mock();
  let consumed = false;
  await assert.rejects(core.executePlan({ gh, ref, token: 'test', plan: makePlan(),
    consume: () => { consumed = true; }, audit: async () => { throw Error('storage unavailable'); } }));
  assert.equal(consumed, false);
  assert.ok(calls.every(call => !call.body));
});
function mock(overrides = {}) {
  const calls = [];
  const gh = async (url, token, body, method) => {
    calls.push({ url, token, body, method });
    if (overrides[url]) return overrides[url];
    if (url === '/graphql') return { data: { updateRefs: { clientMutationId: body.variables.input.clientMutationId } } };
    if (url === '/user') return { id: 12 };
    if (url === ref.path) return { id: 101, node_id: 'R_test', private: false, permissions: { push: true }, default_branch: 'main' };
    if (url === '/user/installations?per_page=100&page=1') return { installations: [
      { id: 7, account: { login: 'student' }, permissions: { contents: 'write', pull_requests: 'write' } }] };
    if (url === '/user/installations/7/repositories?per_page=100&page=1') return { repositories: [
      { id: 101, full_name: 'student/project' }] };
    if (url.endsWith('/commits/main')) return { sha, commit: { tree: { sha: treeSha } } };
    if (url.includes('/git/trees/')) return { tree: [{ path: 'src', type: 'tree' }] };
    if (url.endsWith('/git/trees')) return { sha: treeSha };
    if (url.endsWith('/git/commits')) return { sha: next };
    if (url.endsWith('/git/refs')) return {};
    if (url.endsWith('/pulls')) return { number: 1, html_url: 'https://github.com/student/project/pull/1' };
    throw Error('Unexpected mock request: ' + url);
  };
  return { gh, calls };
}
test('repository and branch input validation', () => {
  for (const input of [{ owner: '../x', repo: 'a' }, { owner: 'a', repo: '..' }, { owner: 'a', repo: 'x/y' }])
    assert.throws(() => core.repoRef(input));
  assert.equal(core.safeBranch('main'), false);
  assert.equal(core.safeBranch(makePlan().branch), true);
  assert.throws(() => core.createPlan(ref, 'main', sha, [{ file: '.github/workflows/x', content: '' }]));
});
test('entropy, secret detection and sample scoring', () => {
  assert.equal(engine.shannonEntropy('aaaa'), 0);
  assert.equal(engine.shannonEntropy('abcd'), 2);
  const fake = 'ghp_' + 'A'.repeat(36);
  const hits = engine.scanTextForSecrets({ content: fake }, []);
  assert.ok(hits.includes('GitHub token'));
  assert.ok(!JSON.stringify(hits).includes(fake));
  const report = engine.demoReport();
  const weights = [0.30, 0.30, 0.25, 0.15];
  assert.equal(report.score, Math.round(report.metrics.reduce((n, m, i) => n + m.score * weights[i], 0)));
});
test('classification and relative links respect path boundaries', () => {
  const result = core.inspectTree([{ path: '.env', type: 'blob' }, { path: 'src/a.js', type: 'blob' }], '[ok](src/a.js) [bad](../outside) [web](https://example.com)');
  assert.equal(result.counts.sensitive, 1);
  assert.equal(result.counts.code, 1);
  assert.deepEqual(result.brokenLinks, ['../outside']);
  assert.equal(core.classifyPath('.env.example'), 'other');
  assert.equal(core.classifyPath('config/private.pem'), 'sensitive');
  const links = core.inspectTree([{ path: 'docs/a.md', type: 'blob' }],
    '[ok](/docs/a.md#section)\n[bad]: missing.md\n<img src="missing.png">\n```\n[x](ignored)\n```');
  assert.deepEqual(links.brokenLinks, ['missing.md', 'missing.png']);
  assert.equal(core.inspectTree([], 'x'.repeat(240001)).linksTruncated, true);
});
test('confirmed execution creates only an isolated branch and records audit', async () => {
  const { gh, calls } = mock(), plan = makePlan(), records = [];
  const result = await core.executePlan({ gh, ref, token: 'test', plan, audit: async r => records.push(r) });
  assert.equal(result.sha, next);
  assert.deepEqual(records.map(r => r.status), ['intent', 'branch-intent', 'created', 'executed']);
  const refWrite = calls.find(c => c.url.endsWith('/git/refs'));
  assert.equal(refWrite.body.ref, 'refs/heads/' + plan.branch);
  assert.ok(calls.every(c => !c.method || c.method !== 'PATCH'));
});
test('stale, unauthorized and existing files prevent writes', async () => {
  for (const override of [
    { [ref.path]: { private: true, permissions: { push: true } } },
    { [ref.path]: { private: false, permissions: { push: false } } },
    { '/user/installations?per_page=100&page=1': { installations: [] } },
    { '/user/installations/7/repositories?per_page=100&page=1': { repositories: [{ id: 999, full_name: 'student/other' }] } },
    { [ref.path + '/commits/main']: { sha: next, commit: { tree: { sha: treeSha } } } },
    { [ref.path + '/git/trees/' + treeSha]: { tree: [{ path: '.gitignore', type: 'blob' }] } },
  ]) {
    const { gh, calls } = mock(override);
    await assert.rejects(core.executePlan({ gh, ref, token: 'test', plan: makePlan(), audit: async () => {} }));
    assert.ok(!calls.some(c => c.body));
  }
  await assert.rejects(core.authorize(mock().gh, ref, ''), { code: 'auth' });
});
test('rollback requires matching actor, unchanged ref and closed PR', async () => {
  const plan = makePlan();
  const record = { actor: '12', owner: ref.owner, repo: ref.repo, branch: plan.branch, sha: next };
  const branchUrl = ref.path + '/git/ref/heads/' + plan.branch;
  const pullsUrl = ref.path + '/pulls?state=open&head=' + encodeURIComponent(ref.owner + ':' + plan.branch);
  const { gh, calls } = mock({ [branchUrl]: { object: { sha: next } }, [pullsUrl]: [] });
  const audit = [];
  const review = await core.rollback({ gh, ref, token: 'test', record, audit: async r => audit.push(r) });
  assert.equal(review.manualRequired, true);
  assert.ok(review.command.includes('--force-with-lease=refs/heads/' + plan.branch + ':' + next));
  assert.ok(calls.every(c => !c.body && !c.method));
  assert.deepEqual(audit.map(r => r.status), ['rollback-reviewed']);
  for (const [changed, overrides] of [
    [{ actor: '99' }, {}],
    [{}, { [branchUrl]: { object: { sha } } }],
    [{}, { [branchUrl]: { object: { sha: next } }, [pullsUrl]: [{}] }],
  ]) {
    const m = mock(overrides);
    await assert.rejects(core.rollback({ gh: m.gh, ref, token: 'test', record: { ...record, ...changed }, audit: async () => {} }));
    assert.ok(!m.calls.some(c => c.url === '/graphql'));
  }
});
test('PR failure preserves and records the created branch', async () => {
  const m = mock();
  const gh = async (...args) => {
    if (args[0].endsWith('/pulls')) throw Error('GitHub unavailable');
    return m.gh(...args);
  };
  const audit = [];
  const result = await core.executePlan({ gh, ref, token: 'test', plan: makePlan(), audit: async r => audit.push(r) });
  assert.ok(result.warning);
  assert.equal(audit.at(-1).status, 'pr-unconfirmed');
});
test('rollback review never issues a deletion even when the ref changes after inspection', async () => {
  const plan = makePlan();
  const record = { actor: '12', owner: ref.owner, repo: ref.repo, branch: plan.branch, sha: next };
  const m = mock({
    [ref.path + '/git/ref/heads/' + plan.branch]: { object: { sha: next } },
    [ref.path + '/pulls?state=open&head=' + encodeURIComponent(ref.owner + ':' + plan.branch)]: [],
    '/graphql': { errors: [{ message: 'beforeOid mismatch' }] },
  });
  const audit = [];
  const review = await core.rollback({ gh: m.gh, ref, token: 'test', record, audit: async r => audit.push(r) });
  assert.ok(review.command.includes(':' + next));
  assert.ok(!m.calls.some(c => c.url === '/graphql' || c.body));
  assert.deepEqual(audit.map(r => r.status), ['rollback-reviewed']);
});

test('uncertain branch creation retains the commit for guarded recovery', async () => {
  const m = mock(), records = [];
  const gh = async (...args) => {
    if (args[0].endsWith('/git/refs')) throw Error('connection lost');
    return m.gh(...args);
  };
  await assert.rejects(core.executePlan({ gh, ref, token: 'test', plan: makePlan(), audit: async r => records.push(r) }),
    { code: 'branch-unconfirmed' });
  assert.deepEqual(records.map(r => r.status), ['intent', 'branch-intent', 'branch-unconfirmed']);
  assert.equal(records.at(-1).sha, next);
});

test('audit failures prevent new refs and report a created branch without opening a PR', async () => {
  for (const failure of ['intent', 'branch-intent', 'created']) {
    const m = mock();
    const run = core.executePlan({ gh: m.gh, ref, token: 'test', plan: makePlan(), audit: async record => {
      if (record.status === failure) throw Error('disk unavailable');
    } });
    if (failure === 'created') {
      const result = await run;
      assert.match(result.warning, /Branch created/);
      assert.ok(m.calls.some(c => c.url.endsWith('/git/refs')));
    } else {
      await assert.rejects(run, /disk unavailable/);
      assert.ok(!m.calls.some(c => c.url.endsWith('/git/refs')));
    }
    assert.ok(!m.calls.some(c => c.url.endsWith('/pulls')));
  }
});

test('invalid pull request response remains explicitly unconfirmed', async () => {
  const m = mock(), records = [];
  const gh = async (...args) => args[0].endsWith('/pulls') ? {} : m.gh(...args);
  const result = await core.executePlan({ gh, ref, token: 'test', plan: makePlan(), audit: async r => records.push(r) });
  assert.match(result.warning, /could not be confirmed/);
  assert.equal(records.at(-1).status, 'pr-unconfirmed');
});
