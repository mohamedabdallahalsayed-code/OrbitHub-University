'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
fs.mkdirSync(out, { recursive: true });
for (const name of ['index.html', 'styles.css', 'app.js', 'github.js', 'scene.js', 'assets']) {
  fs.cpSync(path.join(root, name), path.join(out, name), { recursive: true });
}
for (const name of ['app.js', 'github.js', 'scene.js', 'server.cjs', 'backend/core.cjs', 'backend/identity.cjs', 'backend/organizer.cjs', 'backend/live-test.cjs', 'backend/github-scan-gate.cjs']) {
  new (require('node:vm').Script)(fs.readFileSync(path.join(root, name), 'utf8'), { filename: name });
}
console.log('Production assets built in dist/');
