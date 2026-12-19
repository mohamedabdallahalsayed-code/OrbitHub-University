'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../server.cjs');

test('profile pagination, empty users, errors and public-only data are handled', async t => {
  const calls = [];
  const repos = Array.from({ length: 205 }, (_, i) => ({ name: 'repo-' + i, language: i % 2 ? 'Python' : 'TypeScript',
    private: false, fork: false, stargazers_count: 1, topics: [] }));
  const fetcher = async url => {
    const p = new URL(url); calls.push(p.pathname + p.search);
    if (p.pathname === '/users/missing') return new Response('', { status: 404 });
    if (p.pathname === '/users/empty') return Response.json({ login: 'empty', public_repos: 0 });
    if (p.pathname === '/users/empty/repos') return Response.json([]);
    if (p.pathname === '/users/student') return Response.json({ login: 'student', public_repos: 205 });
    if (p.pathname === '/users/student/repos') {
      const page = Number(p.searchParams.get('page') || 1);
      return Response.json(repos.slice((page - 1) * 100, page * 100));
    }
    throw Error('Unexpected fixture request');
  };
  const server = createApp({ fetch: fetcher });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const post = username => fetch('http://127.0.0.1:' + server.address().port + '/api/profile', {
    method: 'POST', headers: { Origin: 'http://localhost:4173', 'Content-Type': 'application/json' }, body: JSON.stringify({ username })
  });
  const result = await (await post('student')).json();
  assert.equal(result.sampled, 205);
  assert.equal(result.identity.observations, 205);
  assert.equal(result.identity.direction, 'Web development');
  assert.equal(result.pinned, null);
  assert.equal(calls.length, 4);
  assert.equal((await post('student')).status, 200);
  assert.equal(calls.length, 4);
  const empty = await (await post('empty')).json();
  assert.equal(empty.sampled, 0);
  assert.equal(empty.identity.direction, null);
  assert.equal((await post('missing')).status, 404);
  assert.equal((await post('../bad')).status, 400);
});
