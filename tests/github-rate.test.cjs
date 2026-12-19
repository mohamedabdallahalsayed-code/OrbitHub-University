'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../github.js');
const { createScanGate } = require('../backend/github-scan-gate.cjs');
test('GitHub errors preserve safe diagnostics and distinguish limits and permissions', async () => {
  const cases = [
    [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' }, {}, 'rate-limit', 'primary'],
    [403, { 'retry-after': '120', 'x-ratelimit-remaining': '12' }, { message: 'secondary rate limit' }, 'rate-limit', 'secondary'],
    [429, {}, {}, 'rate-limit', 'unknown'], [401, {}, {}, 'auth'], [403, {}, {}, 'forbidden'], [404, {}, {}, 'not-found']
  ];
  for (const [status, headers, body, code, kind] of cases) {
    const e = await engine.githubResponseError(Response.json(body, { status, headers }), false);
    assert.equal(e.code, code); if (kind) assert.equal(e.details.kind, kind);
    if (kind) assert.equal(e.details.tokenHelpful, kind === 'primary');
  }
});
test('secondary cooldown grows without sending retries and scopes credentials separately', async () => {
  let time = 1000000, calls = 0;
  const gate = createScanGate(async () => { calls++; return Response.json({ message: 'secondary rate limit' }, { status: 403 }); }, () => time);
  const opts = { headers: {} };
  await gate('https://api.github.com/test', opts);
  await assert.rejects(gate('https://api.github.com/test', opts), e => e.details.retryAfter === 60);
  assert.equal(calls, 1);
  time += 60000;
  await gate('https://api.github.com/test', opts);
  await assert.rejects(gate('https://api.github.com/test', opts), e => e.details.retryAfter === 120);
  await gate('https://api.github.com/test', { headers: { Authorization: 'Bearer fake' } }, 'browser-token');
  assert.equal(calls, 3);
});
test('scan forwards a browser token, coalesces, caches and expires without leaking credentials', async t => {
  const { createApp } = require('../server.cjs');
  const token = 'github_pat_' + 'A'.repeat(30);
  const repo = { owner: { login: 'student', type: 'User' }, name: 'project', full_name: 'student/project',
    private: false, default_branch: 'main', html_url: 'https://github.com/student/project' };
  const responses = { '/repos/student/project': repo, '/repos/student/project/languages': {},
    '/repos/student/project/contents/': [], '/repos/student/project/commits': [],
    '/repos/student/project/readme': null, '/repos/student/project/releases': [], '/users/student': { login: 'student' } };
  let time = 1000000, count = 0;
  const server = createApp({ readToken: '', now: () => time, scanTtl: 1000, fetch: async (url, options) => {
    count++; assert.equal(options.headers.Authorization, 'Bearer ' + token);
    const data = responses[new URL(url).pathname];
    return data === null ? new Response('', { status: 404 }) : Response.json(data);
  } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  const post = () => fetch('http://127.0.0.1:' + server.address().port + '/api/scan', {
    method: 'POST', headers: { Origin: 'http://localhost:4173', 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ owner: 'student', repo: 'project' })
  }).then(r => r.json());
  const results = await Promise.all([post(), post()]);
  assert.equal(count, 7); assert.ok(results.every(r => r.report && !JSON.stringify(r).includes(token)));
  assert.equal((await post()).cached, true); assert.equal(count, 7);
  time += 1001; assert.equal((await post()).cached, false); assert.equal(count, 14);
});
test('network, timeout, invalid credentials and unauthenticated requests are distinct', async () => {
  const options = { owner: 'student', repo: 'project', publicOnly: true };
  await assert.rejects(engine.scanPublicRepo({ ...options, fetch: async () => { throw new TypeError('offline'); } }), { code: 'network' });
  await assert.rejects(engine.scanPublicRepo({ ...options, fetch: async () => { throw new DOMException('timeout', 'TimeoutError'); } }), { code: 'timeout' });
  const token = 'ghp_' + 'A'.repeat(36);
  await assert.rejects(engine.scanPublicRepo({ ...options, readToken: token, authSource: 'browser-token',
    fetch: async (url, req) => {
      assert.equal(req.headers.Authorization, 'Bearer ' + token);
      return Response.json({ message: token }, { status: 401 });
    } }), e => e.code === 'auth' && e.details.authenticated && !JSON.stringify(e).includes(token));
  await assert.rejects(engine.scanPublicRepo({ ...options, fetch: async (url, req) => {
    assert.equal(req.headers.Authorization, undefined);
    return Response.json({}, { status: 404 });
  } }), { code: 'not-found' });
});
