'use strict';
// Isolated test server. Every GitHub call is handled by the fixture below.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../../server.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithub-e2e-'));
const auditPath = path.join(dir, 'audit.jsonl');
const sha = 'a'.repeat(40), tree = 'b'.repeat(40), commit = 'c'.repeat(40);
const files = { 'README.md': '# Project\n\n![Diagram](diagram.png)\n', 'guide.md': '[Source](src/main.js)\n',
  'diagram.png': 'image', 'build.log': 'temporary', 'src/main.js': 'console.log("hello")' };
const entries = Object.entries(files).map(([name, content], i) => ({
  path: name, type: 'blob', mode: '100644', size: Buffer.byteLength(content), sha: String(i + 1).repeat(40)
}));
const repo = { owner: { login: 'student', type: 'User', avatar_url: '' }, name: 'project',
  full_name: 'student/project', html_url: 'https://github.com/student/project', default_branch: 'main',
  description: 'A public student project', pushed_at: new Date().toISOString(), topics: ['javascript'],
  id: 101, node_id: 'R_test', private: false, permissions: { push: true }, stargazers_count: 3 };
let branch;
async function github(url, options = {}) {
  const p = new URL(url);
  if (p.hostname === 'github.com' && p.pathname === '/login/oauth/access_token') return Response.json({ access_token: 'test-only' });
  const route = p.pathname;
  if (route === '/user') return Response.json({ id: 42, login: 'student' });
  if (route === '/user/installations') return Response.json({ installations: [
    { id: 7, account: { login: 'student' }, permissions: { contents: 'write', pull_requests: 'write' } }] });
  if (route === '/user/installations/7/repositories') return Response.json({ repositories: [
    { ...repo, id: 101, full_name: 'student/project' }] });
  if (route === '/users/student') return Response.json({ login: 'student', name: 'Student', bio: 'Developer', public_repos: 1, followers: 2 });
  if (route === '/users/student/repos') return Response.json([{ name: 'project', html_url: repo.html_url, language: 'JavaScript',
    stargazers_count: 3, forks_count: 1, fork: false, private: false, topics: ['javascript'] }]);
  if (route === '/graphql') return Response.json({ data: { user: { pinnedItems: { nodes: [] } } } });
  if (route === '/repos/student/project') return Response.json(repo);
  if (route.endsWith('/languages')) return Response.json({ JavaScript: 100 });
  if (route.endsWith('/contents/')) return Response.json([{ name: 'README.md', path: 'README.md', type: 'file', size: 15 }]);
  if (route.endsWith('/readme')) return Response.json({ name: 'README.md', size: 15, encoding: 'base64', content: Buffer.from('# Project').toString('base64') });
  if (route === '/repos/student/project/commits') return Response.json([]);
  if (route.endsWith('/releases')) return Response.json([]);
  if (route.endsWith('/commits/main')) return Response.json({ sha, commit: { tree: { sha: tree } } });
  if (route.endsWith('/git/trees/' + tree)) return Response.json({ tree: entries });
  if (route.includes('/git/blobs/')) {
    const entry = entries.find(e => route.endsWith('/' + e.sha));
    if (entry) return Response.json({ encoding: 'base64', size: entry.size, content: Buffer.from(files[entry.path]).toString('base64') });
  }
  if (route.endsWith('/git/trees')) return Response.json({ sha: tree });
  if (route.endsWith('/git/commits')) return Response.json({ sha: commit });
  if (route.endsWith('/git/refs') && options.method === 'POST') { branch = JSON.parse(options.body).ref; return Response.json({}); }
  if (route.endsWith('/pulls') && options.method === 'POST' && branch) return Response.json({ number: 1, html_url: 'https://github.com/student/project/pull/1' });
  if (branch && route.endsWith('/git/ref/heads/' + branch.replace('refs/heads/', ''))) return Response.json({ object: { sha: commit } });
  if (route.endsWith('/pulls') && branch) return Response.json([{ number: 1 }]);
  throw Error('Unexpected fixture request: ' + route);
}
global.fetch = github;
const port = Number(process.env.ORBITHUB_FIXTURE_PORT || 4175);
const server = createApp({ origin: 'http://localhost:' + port, clientId: 'test', clientSecret: 'test', fetch: github, auditPath });
server.listen(port, '127.0.0.1');
function stop() {
  server.close(() => {
    if (fs.existsSync(auditPath)) fs.unlinkSync(auditPath);
    fs.rmdirSync(dir);
    process.exit(0);
  });
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('message', message => { if (message === 'stop') stop(); });
