'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server.cjs');
const { liveTestPolicy } = require('../backend/live-test.cjs');
const { discoverRepositories } = require('../backend/github-integration.cjs');

const readOnly = { ORBITHUB_LIVE_TEST_MODE: 'read-only', ORBITHUB_LIVE_TEST_REPO: 'team/disposable',
  ORBITHUB_APPROVED_TEST_REPO: 'team/disposable' };
test('read-only mode rejects write flags and scopes the exact repository', () => {
  const guard = liveTestPolicy(readOnly);
  assert.equal(guard.readOnly, true);
  assert.doesNotThrow(() => guard({ owner: 'team', repo: 'disposable' }));
  assert.throws(() => guard({ owner: 'team', repo: 'other' }));
  assert.throws(() => liveTestPolicy({ ...readOnly, ORBITHUB_ALLOW_LIVE_TEST_WRITES: 'anything' }));
});
test('discovery filters private, unselected, non-writable and personal repositories', async () => {
  const repo = (name, extra = {}) => ({ name, private: false, permissions: { push: true },
    owner: { login: 'team', type: 'Organization' }, ...extra });
  const gh = async endpoint => endpoint.startsWith('/user/installations?')
    ? { installations: [{ id: 7, account: { login: 'team' }, permissions: { contents: 'write', pull_requests: 'write' } }] }
    : { repositories: [repo('disposable'), repo('other'), repo('private', { private: true }),
      repo('readonly', { permissions: { push: false } }), repo('personal', { owner: { login: 'team', type: 'User' } })] };
  assert.deepEqual((await discoverRepositories(gh, 'fixture', liveTestPolicy(readOnly))).repositories,
    [{ owner: 'team', repo: 'disposable' }]);
});
test('read-only server blocks writes, ignores setup IDs and exposes non-sensitive health', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithub-health-'));
  const server = createApp({ liveTestEnv: readOnly, auditPath: path.join(dir, 'audit.jsonl'),
    fetch: async () => { throw Error('Unexpected upstream call'); } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(async () => { await new Promise(r => { server.close(r); server.closeAllConnections(); }); fs.rmdirSync(dir); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = route => fetch(base + route, { method: 'POST', headers: { Origin: 'http://localhost:4173', 'Content-Type': 'application/json' }, body: '{}' });
  for (const route of ['/api/branch/execute', '/api/branch/rollback']) assert.equal((await post(route)).status, 403);
  const setup = await fetch(base + '/auth/setup?installation_id=untrusted', { redirect: 'manual' });
  assert.equal(setup.headers.get('location'), '/?installation=review#branch-workflow');
  assert.equal((await fetch(base + '/health/live')).status, 200);
  assert.equal((await fetch(base + '/health/ready')).status, 200);
  assert.equal((await (await fetch(base + '/api/session')).json()).readOnly, true);
  server.beginDrain();
  assert.equal((await fetch(base + '/health/ready')).status, 503);
  assert.equal((await fetch(base + '/health/live')).status, 200);
  assert.equal((await fetch(base + '/api/session')).status, 503);
});

test('test mode rejects personal repositories before scan or planning', async t => {
  const calls = [];
  const server = createApp({ liveTestEnv: readOnly, clientId: 'fixture', clientSecret: 'fixture',
    fetch: async url => {
      calls.push(url);
      if (url.includes('/login/oauth/access_token')) return Response.json({ access_token: 'fixture' });
      if (url.endsWith('/user')) return Response.json({ id: 1, login: 'student' });
      if (url.endsWith('/repos/team/disposable')) return Response.json({ private: false, owner: { type: 'User' } });
      throw Error('Unexpected request');
    } });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (route, cookie) => fetch(base + route, { method: 'POST', headers: {
    Origin: 'http://localhost:4173', 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify({ owner: 'team', repo: 'disposable' }) });
  assert.equal((await post('/api/scan')).status, 401);
  const login = await fetch(base + '/auth/github', { redirect: 'manual' });
  const state = new URL(login.headers.get('location')).searchParams.get('state');
  const callback = await fetch(base + '/auth/callback?code=fixture&state=' + state, {
    headers: { cookie: login.headers.get('set-cookie').split(';')[0] }, redirect: 'manual' });
  const cookie = callback.headers.get('set-cookie').split(';')[0];
  for (const route of ['/api/scan', '/api/branch/inspect', '/api/branch/preview'])
    assert.equal((await post(route, cookie)).status, 403);
  assert.equal(calls.length, 5);
});
