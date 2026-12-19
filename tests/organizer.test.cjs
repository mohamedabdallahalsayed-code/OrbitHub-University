'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const organizer = require('../backend/organizer.cjs');
const { scanTextForSecrets } = require('../github.js');
const sha = 'a'.repeat(40);
const file = (path, size = 0, mode = '100644') => ({ path, size, mode, sha, type: 'blob' });

test('discovery protects secrets, configuration, symlinks, sources and conflicting destinations', () => {
  const tree = [file('README.md'), file('guide.md'), file('diagram.png'), file('src/main.js'),
    file('.env'), file('.npmrc'), file('nested/private.key'), file('.github/workflows/check.yml'),
    file('bad.log', 1, '120000'), file('debug.log'), file('scratch.tmp'), file('Thumbs.db'),
    file('conflict.pdf'), file('docs/conflict.pdf'), file('../escape.md')];
  const result = organizer.discover(tree);
  assert.deepEqual(result.candidates.map(o => [o.type, o.from || o.path]), [
    ['move', 'guide.md'], ['move', 'diagram.png'], ['delete', 'debug.log'],
    ['delete', 'scratch.tmp'], ['delete', 'Thumbs.db']]);
  assert.match(result.warnings[0], /destination exists/);
  for (const path of ['../x', '/x', 'a//b', 'a\\b', '.git/config', 'x/./y', 'x\0y'])
    assert.equal(organizer.safePath(path), false);
  assert.throws(() => organizer.validate(tree, [{ type: 'delete', path: '.env', sha }]));
});

test('relative link updates preserve query and fragments, skip code and redact preview suffixes', () => {
  const text = [
    '![diagram](diagram.png?private=value#section)', '[guide](guide.md)',
    '`[code](diagram.png)`', '~~~', '[code](diagram.png)', '~~~',
    '<img src="diagram.png">', '[external](https://example.org/diagram.png)'
  ].join('\n');
  const result = organizer.rewriteLinks(text, 'README.md', 'README.md',
    new Map([['diagram.png', 'assets/diagram.png'], ['guide.md', 'docs/guide.md']]));
  assert.match(result.content, /assets\/diagram\.png\?private=value#section/);
  assert.match(result.content, /docs\/guide\.md/);
  assert.match(result.content, /`\[code\]\(diagram.png\)`/);
  assert.match(result.content, /~~~\n\[code\]\(diagram.png\)\n~~~/);
  assert.match(result.content, /src="assets\/diagram.png"/);
  assert.ok(!JSON.stringify(result.changes).includes('private=value'));
  const moved = organizer.rewriteLinks('[source](src/main.js)', 'guide.md', 'docs/guide.md', new Map());
  assert.equal(moved.content, '[source](../src/main.js)');
});

test('only explicitly selected operations are prepared and validated against tree revisions', async () => {
  const contents = { 'README.md': '![diagram](diagram.png)', 'guide.md': '[source](src/main.js)',
    '.gitignore': 'node_modules/\n' };
  const tree = [...Object.entries(contents).map(([p, c]) => file(p, Buffer.byteLength(c))),
    file('diagram.png'), file('debug.log'), file('src/main.js')];
  const read = async e => contents[e.path];
  const result = await organizer.prepare(tree, [{ type: 'move', path: 'diagram.png' },
    { type: 'delete', path: 'debug.log' }], read, scanTextForSecrets);
  assert.deepEqual(result.operations.map(o => [o.type, o.path]), [
    ['move', 'assets/diagram.png'], ['delete', 'debug.log'], ['update', 'README.md'], ['update', '.gitignore']]);
  assert.match(result.operations[2].content, /assets\/diagram.png/);
  assert.match(result.operations[3].content, /\*\.log/);
  organizer.validate(tree, result.operations);
  const entries = organizer.treeEntries(result.operations);
  assert.equal(entries[0].sha, null);
  assert.equal(entries[1].sha, sha);
  assert.equal(entries[2].sha, null);
  assert.throws(() => organizer.validate(tree.map(e => e.path === 'README.md' ? { ...e, sha: 'b'.repeat(40) } : e), result.operations));
  await assert.rejects(() => organizer.prepare(tree, [{ type: 'move', path: 'diagram.png' },
    { type: 'move', path: 'diagram.png' }], read, scanTextForSecrets));
  await assert.rejects(() => organizer.prepare(tree, [{ type: 'delete', path: 'src/main.js' }], read, scanTextForSecrets));
});

test('link review fails closed on oversized or credential-bearing files', async () => {
  const selected = [{ type: 'move', path: 'diagram.png' }];
  await assert.rejects(() => organizer.prepare([file('diagram.png'), file('README.md', 131073)],
    selected, async () => '', scanTextForSecrets), /safe limits/);
  await assert.rejects(() => organizer.prepare([file('diagram.png'), file('README.md', 30)],
    selected, async () => 'ghp_' + 'A'.repeat(36), scanTextForSecrets), /credential-like/);
  const result = await organizer.prepare([file('debug.log')], [{ type: 'delete', path: 'debug.log' }],
    async () => '', scanTextForSecrets);
  assert.match(result.warnings[0], /ignore rules manually/);
});
