'use strict';
// Local fixture only. Captures representative layouts and lightweight metrics.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const out = path.join('test-results', 'visual-qa');
let port;
const connect = () => new Promise(resolve => {
  const socket = net.connect(port, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
async function main() {
  const reservation = net.createServer();
  await new Promise(r => reservation.listen(0, '127.0.0.1', r));
  port = reservation.address().port;
  await new Promise(r => reservation.close(r));
  fs.mkdirSync(out, { recursive: true });
  const server = spawn(process.execPath, ['tests/e2e/server.cjs'], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true, env: { ...process.env, ORBITHUB_FIXTURE_PORT: String(port) } });
  let browser;
  try {
    for (let i = 0; !await connect(); i++) {
      if (i >= 100 || server.exitCode !== null) throw Error('Fixture server failed to start.');
      await new Promise(r => setTimeout(r, 100));
    }
    browser = await chromium.launch();
    for (const [name, width, height] of [['desktop', 1440, 900], ['tablet', 768, 1024], ['mobile', 390, 844]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://**/*', route => route.abort());
      await page.addInitScript(() => {
        window.qaShifts = 0;
        new PerformanceObserver(list => {
          for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.qaShifts += entry.value;
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto('http://localhost:' + port);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(out, name + '-landing.png') });
      const landing = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth, viewport: innerWidth,
        dom: document.querySelectorAll('*').length, shifts: window.qaShifts,
        heapBytes: performance.memory?.usedJSHeapSize ?? null,
        domReadyMs: Math.round(performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd)
      }));
      await page.locator('#repo-url').fill('student/project');
      const start = Date.now();
      await page.locator('#scan-button').click();
      await page.locator('#dashboard').getByText('student/project', { exact: false }).first().waitFor();
      const scanMs = Date.now() - start;
      await page.locator('#toast.is-visible').waitFor({ state: 'hidden' });
      await page.locator('#dashboard').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(out, name + '-report.png') });
      const report = await page.evaluate(() => ({ width: document.documentElement.scrollWidth,
        heapBytes: performance.memory?.usedJSHeapSize ?? null }));
      await page.locator('#branch-workflow .integration-panel').screenshot({ path: path.join(out, name + '-workflow.png') });
      await page.locator('#profile-username').fill('student');
      await page.locator('#profile-form button').click();
      await page.locator('#profile-export').waitFor({ state: 'visible' });
      await page.locator('#toast.is-visible').waitFor({ state: 'hidden' });
      await page.locator('.identity-inner').screenshot({ path: path.join(out, name + '-identity.png') });
      console.log(JSON.stringify({ name, ...landing, report, scanMs, errors }));
      if (landing.width > width || report.width > width || errors.length) process.exitCode = 1;
      await page.close();
    }
  } finally {
    if (browser) await browser.close();
    if (server.exitCode === null && server.connected) {
      server.send('stop');
      await new Promise(resolve => {
        const timer = setTimeout(() => { server.kill(); resolve(); }, 3000);
        server.once('exit', () => { clearTimeout(timer); resolve(); });
      });
    }
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
