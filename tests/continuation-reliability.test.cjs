'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server.cjs');
const { createScanGate } = require('../backend/github-scan-gate.cjs');
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
async function listen(t, options) {
  const server = createApp({ readToken: '', ...options });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise(r => { server.close(r); server.closeAllConnections(); }));
  return { server, post: (route, body, signal) => fetch('http://127.0.0.1:' + server.address().port + route, {
    method: 'POST', headers: { Origin: 'http://localhost:4173', 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal
  }) };
}

test('aborted queued requests settle promptly and never spend budget or fetch', async () => {
  const started = deferred(), release = deferred();
  let calls = 0, charges = 0;
  const gate = createScanGate(async () => { calls++; started.resolve(); await release.promise; return Response.json({}); });
  const first = gate('https://api.github.com/a', {});
  await started.promise;
  const controller = new AbortController();
  const second = gate('https://api.github.com/b', { signal: controller.signal }, 'anonymous', () => charges++);
  controller.abort();
  await assert.rejects(second, { name: 'AbortError' });
  await assert.rejects(gate('https://api.github.com/c', { signal: controller.signal }), { name: 'AbortError' });
  release.resolve();
  await first;
  await gate('https://api.github.com/d', {});
  assert.equal(calls, 2);
  assert.equal(charges, 0);
});

test('cooldown rejections do not exhaust the application read budget', async t => {
  let calls = 0;
  const { post } = await listen(t, { fetch: async () => {
    calls++;
    return Response.json({ message: 'secondary rate limit' }, { status: 403, headers: { 'retry-after': '120' } });
  } });
  for (let i = 0; i < 50; i++) {
    const response = await post('/api/branch/inspect', { owner: 'student', repo: 'project' });
    const { error } = await response.json();
    assert.equal(response.status, 429);
    assert.equal(error.details.source, 'github');
    if (i) assert.equal(error.details.cooldown, true);
  }
  assert.equal(calls, 1);
});

test('scan and profile caches use the same clock for expiry and eviction', async t => {
  let now = 1000, scans = 0, calls = 0;
  const { post } = await listen(t, { now: () => now, scanTtl: 100, scan: async () => ({ n: ++scans }),
    fetch: async url => { calls++; return Response.json(url.includes('/repos?') ? [] : { login: 'student' }); } });
  const scan = repo => post('/api/scan', { owner: 'student', repo });
  const profile = () => post('/api/profile', { username: 'student' });
  await scan('a'); await scan('b');
  assert.equal((await (await scan('a')).json()).cached, true);
  await profile(); await profile();
  assert.equal(calls, 2);
  now += 101;
  await scan('a'); await profile();
  assert.equal(scans, 3);
  assert.equal(calls, 4);
});
test('a disconnected scan leaves shared work running for other callers', async t => {
  const started = deferred(), both = deferred(), release = deferred();
  let calls = 0, scanSignal, requests = 0;
  const { server, post } = await listen(t, { scan: async options => {
    calls++; scanSignal = options.signal; started.resolve(); await release.promise; return { ok: true };
  } });
  server.prependListener('request', () => { if (++requests === 2) both.resolve(); });
  const controller = new AbortController(), ref = { owner: 'student', repo: 'project' };
  const first = post('/api/scan', ref, controller.signal).catch(e => e);
  await started.promise;
  const second = post('/api/scan', ref);
  await both.promise;
  controller.abort();
  await first;
  await new Promise(r => setTimeout(r, 25));
  assert.equal(scanSignal.aborted, false);
  release.resolve();
  assert.equal((await second).status, 200);
  assert.equal(calls, 1);
});
test('an abandoned scan is cancelled and is never cached', async t => {
  const started = deferred(), stopped = deferred();
  let calls = 0;
  const { post } = await listen(t, { scan: async ({ signal }) => {
    if (++calls > 1) return { ok: true };
    started.resolve();
    await new Promise((_, reject) => signal.addEventListener('abort', () => {
      stopped.resolve(); reject(Error('cancelled'));
    }, { once: true }));
  } });
  const ref = { owner: 'student', repo: 'project' }, controller = new AbortController();
  const first = post('/api/scan', ref, controller.signal).catch(e => e);
  await started.promise; controller.abort(); await first; await stopped.promise;
  const next = await (await post('/api/scan', ref)).json();
  assert.equal(next.cached, false); assert.equal(calls, 2);
});
test('identical profiles share upstream requests and failures are not cached', async t => {
  let calls = 0, fail = true;
  const { post } = await listen(t, { fetch: async url => {
    calls++;
    if (fail) return new Response('', { status: 503 });
    return Response.json(url.includes('/repos?') ? [] : { login: 'student' });
  } });
  assert.equal((await post('/api/profile', { username: 'student' })).status, 502);
  fail = false;
  const responses = await Promise.all(Array.from({ length: 4 }, () => post('/api/profile', { username: 'student' })));
  assert.ok(responses.every(r => r.status === 200));
  assert.equal(calls, 3);
});
test('profile reads share GitHub cooldowns without retrying upstream', async t => {
  let calls = 0;
  const { post } = await listen(t, { fetch: async () => {
    calls++;
    return Response.json({ message: 'You have exceeded a secondary rate limit' },
      { status: 403, headers: { 'retry-after': '120', 'x-ratelimit-remaining': '42' } });
  } });
  const first = await post('/api/profile', { username: 'student' });
  assert.equal(first.status, 429);
  const second = await post('/api/profile', { username: 'student' });
  assert.equal(second.status, 429);
  assert.equal((await second.json()).error.details.cooldown, true);
  assert.equal(calls, 1);
});
