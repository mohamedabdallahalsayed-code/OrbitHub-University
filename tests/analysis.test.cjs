'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../github.js');
const { analyzeIdentity } = require('../backend/identity.cjs');

test('identity counts only sampled non-fork primary languages and marks unknown pins', () => {
  const result = analyzeIdentity({ login: 'student', bio: 'Developer', avatar: '' }, [
    { name: 'a', language: 'Python', topics: ['data'] },
    { name: 'b', language: 'TypeScript' },
    { name: 'c', language: 'Python', fork: true },
  ], null);
  assert.equal(result.observations, 2);
  assert.equal(result.languages[0].percent, 50);
  assert.equal(result.checklist.at(-1).passed, null);
  assert.equal(result.direction, null);
  assert.equal(analyzeIdentity({ login: 'student' }, [
    { name: 'a', language: 'TypeScript' }, { name: 'b', language: 'TypeScript' }, { name: 'c', language: 'Python' }
  ], []).direction, 'Web development');
  assert.throws(() => analyzeIdentity({}, [], null));
  assert.deepEqual(analyzeIdentity({ login: 'empty' }, [], []).languages, []);
});
test('repository input rejects non-GitHub URLs and path traversal', () => {
  assert.equal(engine.parseRepoInput('https://github.com/owner/repo.git').fullName, 'owner/repo');
  for (const input of ['https://evil.example/a/b', 'https://user@github.com/a/b', 'owner/..'])
    assert.throws(() => engine.parseRepoInput(input));
});
test('shared scan scores mocked GitHub data without returning credential contents', async t => {
  const original = global.fetch;
  t.after(() => { global.fetch = original; });
  const fake = 'ghp_' + 'A'.repeat(36);
  const repo = { owner: { login: 'student', type: 'User', avatar_url: '' }, name: 'project',
    full_name: 'student/project', html_url: 'https://github.com/student/project', default_branch: 'main',
    description: 'A sample project', pushed_at: new Date().toISOString(), topics: [], private: false };
  const responses = {
    '/repos/student/project': repo,
    '/repos/student/project/languages': { JavaScript: 100 },
    '/repos/student/project/contents/': [{ name: 'README.md', path: 'README.md', type: 'file', size: 100 }],
    '/repos/student/project/readme': { name: 'README.md', content: Buffer.from('# Project\n' + fake).toString('base64') },
    '/users/student': { login: 'student' },
    '/repos/student/project/releases': [],
    '/repos/student/project/commits': [],
  };
  global.fetch = async url => {
    const parsed = new URL(url);
    assert.ok(Object.hasOwn(responses, parsed.pathname), parsed.pathname);
    return Response.json(responses[parsed.pathname], { headers: { 'x-ratelimit-remaining': '42' } });
  };
  const report = await engine.scanPublicRepo({ owner: 'student', repo: 'project', publicOnly: true });
  assert.ok(report.secrets.includes('GitHub token'));
  assert.equal(report.readme.content, '');
  assert.ok(!report.fixes.some(f => f.id === 'readme'));
  assert.ok(!JSON.stringify(report).includes(fake));
  responses['/repos/student/project/readme'] = { name: 'README.md', content: Buffer.from('# Unique original text').toString('base64') };
  responses['/repos/student/project/releases'] = [{ body: fake, author: { login: 'someone' } }];
  const clean = await engine.scanPublicRepo({ owner: 'student', repo: 'project', publicOnly: true });
  assert.ok(clean.fixes.some(f => f.id === 'readme'));
  assert.ok(!JSON.stringify(clean).includes('Unique original text'));
  assert.ok(!JSON.stringify(clean).includes(fake));
  global.fetch = async () => Response.json({ message: 'rate limited' }, { status: 429 });
  await assert.rejects(engine.scanPublicRepo({ owner: 'student', repo: 'project' }), { code: 'rate-limit' });
  global.fetch = async () => Response.json({ ...repo, private: true });
  await assert.rejects(engine.scanPublicRepo({ owner: 'student', repo: 'project', publicOnly: true }), { code: 'forbidden' });
});

test('concurrent scans keep rate-limit failures isolated and reject private data early', async () => {
  const limited = async () => Response.json({}, { status: 429, headers: { 'x-ratelimit-remaining': '0' } });
  const forbidden = async () => Response.json({}, { status: 403 });
  const results = await Promise.allSettled([
    engine.scanPublicRepo({ owner: 'one', repo: 'repo', publicOnly: true, fetch: limited }),
    engine.scanPublicRepo({ owner: 'two', repo: 'repo', publicOnly: true, fetch: forbidden }),
  ]);
  assert.deepEqual(results.map(r => r.reason.code), ['rate-limit', 'forbidden']);
  let calls = 0;
  await assert.rejects(engine.scanPublicRepo({ owner: 'one', repo: 'repo', fetch: async () => {
    calls++; return Response.json({ private: true });
  } }), { code: 'forbidden' });
  assert.equal(calls, 1);
});

test('Markdown export escapes table separators and line breaks', () => {
  const report = engine.demoReport();
  report.findings = [{ severity: 'low', title: 'A | B', detail: 'first\nsecond' }];
  assert.match(engine.exportMarkdown(report), /A \\\| B \| first second/);
});

test('commit pagination reports capped coverage and counts actual observations', async () => {
  const pages = [];
  const repo = { owner: { login: 'student' }, name: 'project', full_name: 'student/project', html_url: '',
    default_branch: 'main', private: false };
  const fetcher = async url => {
    const p = new URL(url);
    if (p.pathname === '/repos/student/project') return Response.json(repo);
    if (p.pathname.endsWith('/commits')) {
      pages.push(p.searchParams.get('page'));
      return Response.json(Array.from({ length: 100 }, () => ({ commit: { author: { date: new Date().toISOString() } } })));
    }
    if (p.pathname.endsWith('/readme')) return new Response('', { status: 404 });
    if (p.pathname.endsWith('/languages')) return Response.json({});
    if (p.pathname === '/users/student') return Response.json({ login: 'student' });
    return Response.json([]);
  };
  const report = await engine.scanPublicRepo({ owner: 'student', repo: 'project', publicOnly: true, fetch: fetcher });
  assert.deepEqual(pages, ['1', '2', '3']);
  assert.equal(report.activity.last12, 300);
  assert.equal(report.activity.truncated, true);
  assert.match(engine.exportMarkdown(report), /Coverage is limited/);
});
