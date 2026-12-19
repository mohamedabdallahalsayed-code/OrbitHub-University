'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createApp } = require('../server.cjs');
const origin = 'http://localhost:4173';

async function fixture(t, issue, refresh) {
  let revoked = false;
  const exchanges = [];
  const fetcher = async (url, options = {}) => {
    if (url.includes('/login/oauth/access_token')) {
      const body = JSON.parse(options.body);
      exchanges.push(body);
      return Response.json(body.grant_type === 'refresh_token' ? await refresh(body) : issue());
    }
    if (url.endsWith('/user')) {
      if (revoked && options.headers.Authorization === 'Bearer initial') return new Response('', { status: 401 });
      return Response.json({ id: 42, login: 'student' });
    }
    if (revoked && url.includes('/repos/')) return new Response('', { status: 401 });
    throw Error('Unexpected fixture request');
  };
  const server = createApp({ origin, clientId: 'test', clientSecret: 'test', fetch: fetcher });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function begin() {
    const r = await fetch(base + '/auth/github', { redirect: 'manual' });
    const query = new URL(r.headers.get('location')).searchParams;
    return { state: query.get('state'), challenge: query.get('code_challenge'), method: query.get('code_challenge_method'),
      scope: query.get('scope'), cookie: r.headers.get('set-cookie').split(';')[0] };
  }
  async function login(oldCookie) {
    const pending = await begin();
    const r = await fetch(base + '/auth/callback?code=test&state=' + pending.state, {
      redirect: 'manual', headers: { cookie: [pending.cookie, oldCookie].filter(Boolean).join('; ') } });
    assert.equal(r.status, 302);
    return r.headers.get('set-cookie').split(';')[0];
  }
  const session = async cookie => {
    const r = await fetch(base + '/api/session', { headers: { cookie } });
    return { status: r.status, data: await r.json() };
  };
  const post = (route, cookie, csrf) => fetch(base + route, { method: 'POST', headers: {
    Origin: origin, 'Content-Type': 'application/json', cookie, 'X-CSRF-Token': csrf || '' }, body: '{}' });
  return { base, begin, login, session, post, exchanges, revoke: () => { revoked = true; } };
}

test('OAuth exchanges the original S256 verifier and requests expiring access', async t => {
  const app = await fixture(t, () => ({ access_token: 'initial' }), async () => ({}));
  const pending = await app.begin();
  assert.equal(pending.method, 'S256');
  assert.equal(pending.scope, 'offline_access');
  const r = await fetch(app.base + '/auth/callback?code=test&state=' + pending.state, {
    redirect: 'manual', headers: { cookie: pending.cookie } });
  assert.equal(r.status, 302);
  const verifier = app.exchanges[0].code_verifier;
  assert.match(verifier, /^[a-f0-9]{64}$/);
  assert.equal(crypto.createHash('sha256').update(verifier).digest('base64url'), pending.challenge);
});

test('a revoked session is cleared after a read-only GitHub request', async t => {
  const app = await fixture(t, () => ({ access_token: 'initial' }), async () => ({}));
  const cookie = await app.login();
  app.revoke();
  const response = await fetch(app.base + '/api/branch/inspect', { method: 'POST', headers: {
    Origin: origin, 'Content-Type': 'application/json', cookie
  }, body: JSON.stringify({ owner: 'student', repo: 'project' }) });
  assert.equal(response.status, 401);
  assert.equal((await app.session(cookie)).data.login, null);
});

test('HTTPS origins use host-only secure cookies and HSTS', async t => {
  const server = createApp({ origin: 'https://example.test/', clientId: 'test', clientSecret: 'test' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const r = await fetch('http://127.0.0.1:' + server.address().port + '/auth/github', { redirect: 'manual' });
  assert.match(r.headers.get('set-cookie'), /^__Host-orbithub_oauth_state=/);
  assert.match(r.headers.get('set-cookie'), /; Secure/);
  assert.match(r.headers.get('set-cookie'), /; HttpOnly/);
  assert.equal(r.headers.get('strict-transport-security'), 'max-age=31536000');
  assert.equal(new URL(r.headers.get('location')).searchParams.get('redirect_uri'), 'https://example.test/auth/callback');
});

test('refresh coalesces concurrent requests and logout invalidates the session', async t => {
  let refreshes = 0;
  const app = await fixture(t, () => ({ access_token: 'initial', refresh_token: 'refresh', expires_in: 1 }),
    async () => { refreshes++; await new Promise(r => setTimeout(r, 20)); return { access_token: 'renewed', refresh_token: 'next', expires_in: 3600 }; });
  const cookie = await app.login();
  const both = await Promise.all([app.session(cookie), app.session(cookie), app.session(cookie)]);
  assert.equal(refreshes, 1);
  assert.ok(both.every(r => r.data.login === 'student'));
  assert.ok(!JSON.stringify(both).includes('renewed'));
  assert.equal((await app.post('/api/logout', cookie, 'wrong')).status, 403);
  assert.equal((await app.post('/api/logout', cookie, both[0].data.csrf)).status, 200);
  assert.equal((await app.session(cookie)).data.login, null);
});

test('cancelled OAuth preserves existing session and successful login rotates it', async t => {
  const app = await fixture(t, () => ({ access_token: 'initial' }), async () => ({}));
  const first = await app.login(), pending = await app.begin();
  const cancelled = await fetch(app.base + '/auth/callback?error=access_denied&state=' + pending.state, {
    redirect: 'manual', headers: { cookie: pending.cookie + '; ' + first } });
  assert.equal(cancelled.status, 302);
  assert.equal((await app.session(first)).data.login, 'student');
  const second = await app.login(first);
  assert.notEqual(first, second);
  assert.equal((await app.session(first)).data.login, null);
  assert.equal((await app.session(second)).data.login, 'student');
});

test('revoked tokens invalidate the local session and refresh outages remain retryable', async t => {
  const app = await fixture(t, () => ({ access_token: 'initial' }), async () => ({}));
  const cookie = await app.login();
  app.revoke();
  const audit = await fetch(app.base + '/api/branch/audit', { headers: { cookie } });
  assert.equal(audit.status, 401);
  assert.equal((await app.session(cookie)).data.login, null);
  let tries = 0;
  const retry = await fixture(t, () => ({ access_token: 'initial', refresh_token: 'refresh', expires_in: 1 }),
    async () => { if (++tries === 1) throw Error('offline'); return { access_token: 'new', expires_in: 3600 }; });
  const retryCookie = await retry.login();
  assert.equal((await retry.session(retryCookie)).status, 502);
  assert.equal((await retry.session(retryCookie)).data.login, 'student');
  assert.equal(tries, 2);
});

test('expired non-refreshable tokens and rejected refreshes require sign-in', async t => {
  const app = await fixture(t, () => ({ access_token: 'initial', expires_in: 0.01 }), async () => ({}));
  const cookie = await app.login();
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await app.session(cookie)).data.login, null);
  const rejected = await fixture(t, () => ({ access_token: 'initial', refresh_token: 'refresh', expires_in: 1 }), async () => ({}));
  assert.equal((await rejected.session(await rejected.login())).data.login, null);
});
