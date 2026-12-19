'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { liveTestPolicy } = require('../backend/live-test.cjs');
const { createApp } = require('../server.cjs');
const approved = {
  ORBITHUB_LIVE_TEST_MODE: '1',
  ORBITHUB_ALLOW_LIVE_TEST_WRITES: 'I_APPROVE_DISPOSABLE_REPOSITORY_WRITES',
  ORBITHUB_LIVE_TEST_REPO: 'tester/disposable',
  ORBITHUB_APPROVED_TEST_REPO: 'tester/disposable'
};
test('live test mode requires explicit approval and an exact isolated repository', () => {
  assert.equal(liveTestPolicy({}), null);
  for (const change of [
    { ORBITHUB_ALLOW_LIVE_TEST_WRITES: '' },
    { ORBITHUB_LIVE_TEST_REPO: 'tester/*' },
    { ORBITHUB_APPROVED_TEST_REPO: 'tester/other' },
    { ORBITHUB_LIVE_TEST_REPO: 'Mohamed-Rashwan-Bonus/team-collaboration', ORBITHUB_APPROVED_TEST_REPO: 'Mohamed-Rashwan-Bonus/team-collaboration' }
  ]) assert.throws(() => liveTestPolicy({ ...approved, ...change }));
  const guard = liveTestPolicy(approved);
  assert.doesNotThrow(() => guard({ owner: 'Tester', repo: 'disposable' }));
  assert.throws(() => guard({ owner: 'tester', repo: 'other' }));
});
test('live test server rejects another repository before any GitHub call', async t => {
  let calls = 0;
  const server = createApp({ liveTestEnv: approved, fetch: async () => { calls++; throw Error('unexpected'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const r = await fetch('http://127.0.0.1:' + server.address().port + '/api/branch/preview', {
    method: 'POST', headers: { Origin: 'http://localhost:4173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: 'tester', repo: 'other', files: ['README.md'] })
  });
  assert.equal(r.status, 403);
  assert.equal(calls, 0);
});
