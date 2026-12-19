'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const organizer = require('../backend/organizer.cjs');

const sha = 'a'.repeat(40);
const tree = [
  { path: 'README.md', size: 12, mode: '100644', sha, type: 'blob' },
  { path: 'diagram.png', size: 4, mode: '100644', sha, type: 'blob' },
  { path: 'debug.log', size: 4, mode: '100644', sha, type: 'blob' }
];

const operations = {
  create: mode => ({ type: 'create', path: 'LICENSE', mode, content: 'MIT\n' }),
  update: mode => ({ type: 'update', path: 'README.md', mode, sha, content: '# Updated\n' }),
  move: mode => ({ type: 'move', path: 'assets/diagram.png', from: 'diagram.png', mode, sha }),
  delete: mode => ({ type: 'delete', path: 'debug.log', mode, sha })
};

test('organizer.validate rejects non-100644 modes for create, update, move and delete', () => {
  for (const type of ['create', 'update', 'move', 'delete']) {
    assert.throws(() => organizer.validate(tree, [operations[type]('120000')]), /Invalid/,
      `${type} should reject symlink mode`);
    assert.throws(() => organizer.validate(tree, [operations[type]('100755')]), /Invalid/,
      `${type} should reject executable mode`);
  }
});

test('organizer.validate requires move and delete to carry the exact regular candidate mode', () => {
  for (const type of ['move', 'delete']) {
    assert.throws(() => organizer.validate(tree, [operations[type](undefined)]), /Invalid/,
      `${type} should require an explicit mode`);
    assert.doesNotThrow(() => organizer.validate(tree, [operations[type]('100644')]));
  }
});

test('organizer.validate keeps accepting regular create and update operations', () => {
  assert.doesNotThrow(() => organizer.validate(tree, [operations.create(undefined)]));
  assert.doesNotThrow(() => organizer.validate(tree, [operations.create('100644')]));
  assert.doesNotThrow(() => organizer.validate(tree, [operations.update(undefined)]));
  assert.doesNotThrow(() => organizer.validate(tree, [operations.update('100644')]));
  const entries = organizer.treeEntries([operations.create('100644'), operations.update('100644')]);
  assert.deepEqual(entries.map(e => e.mode), ['100644', '100644']);
});
