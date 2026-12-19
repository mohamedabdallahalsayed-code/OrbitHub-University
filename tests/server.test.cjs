'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server.cjs');
const engine = require('../github.js');
const sha = 'a'.repeat(40), tree = 'b'.repeat(40), commit = 'c'.repeat(40);

test('HTTP session, preview, CSRF, execution and audit use verified GitHub identity', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithub-test-'));
  const auditPath = path.join(dir, 'audit.jsonl');
  const writes = [];
  let openPullRequest = true;
  let authorizationStarted, resumeAuthorization;
  const response = data => Response.json(data);
  const fetchMock = async (url, options = {}) => {
    if (url.includes('/login/oauth/access_token')) return response({ access_token: 'mock-token' });
    const endpoint = url.replace('https://api.github.com', '');
    if (options.method === 'POST' && endpoint !== '/graphql') writes.push(endpoint);
    if (endpoint === '/user') return response({ id: 42, login: 'student' });
    if (endpoint === '/repos/student/project') return response({ id: 101, node_id: 'R_test', private: false, default_branch: 'main', permissions: { push: true } });
    if (endpoint === '/user/installations?per_page=100&page=1') {
      if (authorizationStarted) {
        authorizationStarted();
        await new Promise(resolve => { resumeAuthorization = resolve; });
      }
      return response({ installations: [
        { id: 7, account: { login: 'student' }, permissions: { contents: 'write', pull_requests: 'write' } }] });
    }
    if (endpoint === '/user/installations/7/repositories?per_page=100&page=1') return response({ repositories: [
      { id: 101, full_name: 'student/project', name: 'project', private: false,
        owner: { login: 'student', type: 'User' }, permissions: { push: true } }] });
    if (endpoint === '/repos/student/project/commits/main') return response({ sha, commit: { tree: { sha: tree } } });
    if (endpoint.startsWith('/repos/student/project/git/trees/' + tree)) return response({ tree: [{ path: 'src/a.js', type: 'blob' }] });
    if (endpoint === '/repos/student/project/readme?ref=' + sha) return response({ encoding: 'base64', size: 0, content: '' });
    if (endpoint === '/repos/student/project/git/trees') return response({ sha: tree });
    if (endpoint === '/repos/student/project/git/commits') return response({ sha: commit });
    if (endpoint === '/repos/student/project/git/refs') return response({});
    if (endpoint === '/repos/student/project/pulls') return response({ number: 7, html_url: 'https://github.com/student/project/pull/7' });
    if (endpoint.startsWith('/repos/student/project/git/ref/heads/')) return response({ object: { sha: commit } });
    if (endpoint.startsWith('/repos/student/project/pulls?')) return response(openPullRequest ? [{ number: 7 }] : []);
    if (endpoint === '/graphql') {
      const input = JSON.parse(options.body).variables.input;
      assert.equal(input.refUpdates[0].beforeOid, commit);
      return response({ data: { updateRefs: { clientMutationId: input.clientMutationId } } });
    }
    throw Error('Unexpected request ' + endpoint);
  };
  const sample = engine.demoReport();
  sample.readme.found = true;
  sample.fixes = [{ id: 'gitignore', file: '.gitignore', content: 'node_modules/\n' }];
  const server = createApp({ origin: 'http://localhost:4173', clientId: 'test', clientSecret: 'test',
    fetch: fetchMock, scan: async () => sample, auditPath });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (fs.existsSync(auditPath)) fs.unlinkSync(auditPath);
    fs.rmdirSync(dir);
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, body, headers = {}) => fetch(base + route, { method: 'POST', headers: {
    Origin: 'http://localhost:4173', 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post('/api/scan', { owner: 'student', repo: 'project' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await post('/api/branch/execute', { owner: 'student', repo: 'project' })).status, 401);
  const login = await fetch(base + '/auth/github', { redirect: 'manual' });
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  const initialCookie = login.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base + '/auth/callback?code=test&state=bad', { headers: { cookie: initialCookie }, redirect: 'manual' })).status, 403);
  const callback = await fetch(base + '/auth/callback?code=test&state=' + state, { headers: { cookie: initialCookie }, redirect: 'manual' });
  assert.equal(callback.status, 302);
  const cookie = callback.headers.get('set-cookie').split(';')[0];
  const session = await (await fetch(base + '/api/session', { headers: { cookie } })).json();
  assert.equal(session.login, 'student');
  const discovery = await fetch(base + '/api/github/repositories', { headers: { cookie } });
  assert.deepEqual((await discovery.json()).repositories, [{ owner: 'student', repo: 'project' }]);
  assert.equal((await post('/api/github/verify', { owner: 'student', repo: 'project' }, { cookie })).status, 403);
  const verified = await post('/api/github/verify', { owner: 'student', repo: 'project' }, { cookie, 'X-CSRF-Token': session.csrf });
  assert.deepEqual((await verified.json()).permissions, { contents: 'write', pullRequests: 'write', push: true });
  assert.equal(writes.length, 0);
  const preview = await post('/api/branch/preview', { owner: 'student', repo: 'project', files: ['.gitignore'] });
  assert.equal(preview.status, 200);
  const anonymous = await preview.json();
  const headers = { cookie, 'X-CSRF-Token': session.csrf };
  assert.equal((await post('/api/branch/execute', { owner: 'student', repo: 'project', planId: anonymous.plan.id,
    confirm: 'CREATE BRANCH AND PR' }, headers)).status, 400);
  const signedPreview = await post('/api/branch/preview', { owner: 'student', repo: 'project', files: ['.gitignore'] }, { cookie });
  const { plan } = await signedPreview.json();
  assert.equal(writes.length, 0);
  const body = { owner: 'student', repo: 'project', planId: plan.id, confirm: 'CREATE BRANCH AND PR' };
  assert.equal((await post('/api/branch/execute', body, { cookie })).status, 403);
  assert.equal((await post('/api/branch/execute', { ...body, confirm: '' }, { cookie, 'X-CSRF-Token': session.csrf })).status, 400);
  assert.equal((await post('/api/branch/execute', { ...body, repo: 'other' }, headers)).status, 400);
  const secondLogin = await fetch(base + '/auth/github', { redirect: 'manual' });
  const secondState = new URL(secondLogin.headers.get('location')).searchParams.get('state');
  const secondCallback = await fetch(base + '/auth/callback?code=test&state=' + secondState, {
    headers: { cookie: secondLogin.headers.get('set-cookie').split(';')[0] }, redirect: 'manual' });
  const secondCookie = secondCallback.headers.get('set-cookie').split(';')[0];
  const secondSession = await (await fetch(base + '/api/session', { headers: { cookie: secondCookie } })).json();
  assert.equal((await post('/api/branch/execute', body, { cookie: secondCookie, 'X-CSRF-Token': secondSession.csrf })).status, 400);
  const result = await post('/api/branch/execute', body, { cookie, 'X-CSRF-Token': session.csrf });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).number, 7);
  assert.equal((await post('/api/branch/execute', body, { cookie, 'X-CSRF-Token': session.csrf })).status, 400);
  const audit = await (await fetch(base + '/api/branch/audit', { headers: { cookie } })).json();
  assert.equal(audit.records[0].actor, '42');
  assert.equal(audit.records[0].status, 'executed');
  assert.ok(!JSON.stringify(audit).includes('mock-token'));
  assert.equal(writes.length, 4);
  const rollback = { owner: 'student', repo: 'project', branch: plan.branch, confirm: 'REVIEW ORBITHUB BRANCH' };
  assert.equal((await post('/api/branch/rollback', rollback, headers)).status, 409);
  openPullRequest = false;
  const reviewed = await post('/api/branch/rollback', rollback, headers);
  assert.equal(reviewed.status, 200);
  assert.equal((await reviewed.json()).manualRequired, true);
  const after = await (await fetch(base + '/api/branch/audit', { headers: { cookie } })).json();
  assert.equal(after.records[0].status, 'rollback-reviewed');
  const another = await (await post('/api/branch/preview', { owner: 'student', repo: 'project', files: ['.gitignore'] }, { cookie })).json();
  const authorizing = new Promise(resolve => { authorizationStarted = resolve; });
  const executing = post('/api/branch/execute', { ...body, planId: another.plan.id }, headers);
  await authorizing;
  assert.equal((await post('/api/logout', {}, headers)).status, 200);
  resumeAuthorization();
  assert.equal((await executing).status, 401);
  assert.equal(writes.length, 4);
  authorizationStarted = null;
  // Use the independently signed-in session for audit integrity checks below.
  const auditHeaders = { cookie: secondCookie, 'X-CSRF-Token': secondSession.csrf };
  const validLength = fs.statSync(auditPath).size;
  fs.appendFileSync(auditPath, JSON.stringify(after.records[0]));
  assert.equal((await fetch(base + '/api/branch/audit', { headers: auditHeaders })).status, 503);
  fs.truncateSync(auditPath, validLength);
  fs.appendFileSync(auditPath, 'invalid-json\n');
  assert.equal((await fetch(base + '/api/branch/audit', { headers: auditHeaders })).status, 503);
  const next = await (await post('/api/branch/preview', { owner: 'student', repo: 'project', files: ['.gitignore'] }, { cookie: secondCookie })).json();
  const count = writes.length;
  assert.equal((await post('/api/branch/execute', { ...body, planId: next.plan.id }, auditHeaders)).status, 503);
  assert.equal(writes.length, count);
});

test('static files and malformed inputs are handled safely', async t => {
  const server = createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await page.text(), /orbithub-api/);
  assert.equal((await fetch(base + '/assets/vendor/three-0.160.1.module.min.js')).status, 200);
  assert.equal((await fetch(base + '/.env')).status, 404);
  assert.equal((await fetch(base + '/server.cjs')).status, 404);
  const response = await fetch(base + '/api/scan', { method: 'POST', headers: {
    Origin: 'http://localhost:4173', 'Content-Type': 'application/json' }, body: '{"owner":"../","repo":"x"}' });
  assert.equal(response.status, 400);
});

test('scans coalesce, malformed bodies are rejected and route limits apply', async t => {
  let scans = 0;
  const server = createApp({ readToken: 'test-only', scan: async () => {
    scans++; await new Promise(resolve => setTimeout(resolve, 30)); return { mode: 'live' };
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const headers = { Origin: 'http://localhost:4173', 'Content-Type': 'application/json' };
  const request = body => fetch(base + '/api/scan', { method: 'POST', headers, body });
  assert.equal((await request('{')).status, 400);
  assert.equal((await request(JSON.stringify({ data: 'x'.repeat(17000) }))).status, 413);
  const input = JSON.stringify({ owner: 'student', repo: 'project' });
  const both = await Promise.all([request(input), request(input)]);
  assert.ok(both.every(r => r.status === 200));
  assert.equal(scans, 1);
  for (let i = 0; i < 11; i++) assert.equal((await request(input)).status, 200);
  assert.equal((await request(input)).status, 429);
  assert.equal(scans, 1);
});
