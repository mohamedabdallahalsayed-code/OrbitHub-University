'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

test('startup acquires the audit lock and graceful shutdown releases it', { timeout: 10000 }, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'orbithub-startup-'));
  const preload = path.join(directory, 'signal.cjs'), audit = path.join(directory, 'audit.jsonl');
  fs.writeFileSync(preload, "process.stdin.once('data', () => process.emit('SIGTERM')); process.stdin.resume();");
  const portFinder = net.createServer();
  await new Promise(resolve => portFinder.listen(0, '127.0.0.1', resolve));
  const port = portFinder.address().port;
  await new Promise(resolve => portFinder.close(resolve));
  const child = spawn(process.execPath, ['--require', preload, path.join(__dirname, '..', 'server.cjs')], {
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', ORBITHUB_ORIGIN: 'http://localhost:' + port,
      ORBITHUB_AUDIT_PATH: audit, ORBITHUB_LIVE_TEST_MODE: '0', ORBITHUB_ALLOW_LIVE_TEST_WRITES: '',
      ORBITHUB_LIVE_TEST_REPO: '', ORBITHUB_APPROVED_TEST_REPO: '' },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  const closed = once(child, 'close');
  t.after(() => {
    if (child.exitCode === null) child.kill();
    for (const f of [preload, audit, audit + '.lock']) if (fs.existsSync(f)) fs.unlinkSync(f);
    fs.rmdirSync(directory);
  });
  await new Promise((resolve, reject) => {
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; if (output.includes('OrbitHub listening')) resolve(); });
    child.once('error', reject);
    child.once('exit', code => reject(Error('Server exited before startup: ' + code)));
  });
  assert.equal(fs.existsSync(audit + '.lock'), true);
  child.stdin.write('shutdown');
  const [code] = await closed;
  assert.equal(code, 0);
  assert.equal(fs.existsSync(audit + '.lock'), false);
});
