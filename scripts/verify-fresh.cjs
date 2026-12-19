'use strict';
// One controlled public scan through a fresh local server. No retries or writes.
const net = require('node:net');
const { chromium } = require('@playwright/test');
const { createApp } = require('../server.cjs');
const names = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-used',
  'x-ratelimit-reset', 'x-ratelimit-resource', 'retry-after'];
const headers = h => Object.fromEntries(names.map(n => [n, h.get(n)]));
async function main() {
  if (!process.argv.includes('--live')) { console.log('Pass --live for one public scan.'); return; }
  const probe = await fetch('https://api.github.com/rate_limit?t=' + Date.now(), {
    headers: { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' },
    redirect: 'error', signal: AbortSignal.timeout(20000)
  });
  const h = headers(probe.headers);
  console.log('Quota probe', JSON.stringify({ status: probe.status, headers: h, authenticated: false }));
  if (!probe.ok || !/^\d+$/.test(h['x-ratelimit-remaining'] || '') || Number(h['x-ratelimit-remaining']) === 0) {
    console.log('Fresh scan blocked by unavailable or exhausted quota.'); process.exitCode = 2; return;
  }
  const reservation = net.createServer();
  await new Promise(r => reservation.listen(0, '127.0.0.1', r));
  const port = reservation.address().port;
  await new Promise(r => reservation.close(r));
  const origin = 'http://127.0.0.1:' + port;
  let requests = 0, server, browser;
  try {
    browser = await chromium.launch();
    server = createApp({ origin, readToken: '', fetch: async (url, options) => {
      const index = ++requests;
      const response = await fetch(url, options);
      console.log('Upstream', JSON.stringify({ request: index, path: new URL(url).pathname,
        status: response.status, headers: headers(response.headers), authenticated: Boolean(options.headers.Authorization) }));
      return response;
    } });
    await new Promise(r => server.listen(port, '127.0.0.1', r));
    const page = await browser.newPage();
    await page.route('https://**/*', route => route.abort());
    await page.goto(origin);
    await page.locator('#repo-url').fill('octocat/Hello-World');
    const responsePromise = page.waitForResponse(r => r.url() === origin + '/api/scan' && r.request().method() === 'POST');
    await page.locator('#scan-button').click();
    const response = await responsePromise;
    const result = await response.json();
    if (!response.ok) throw Error('Scan failed: ' + (result.error?.code || response.status()));
    await page.locator('#dashboard').getByText('octocat/Hello-World', { exact: false }).first().waitFor();
    console.log('Fresh scan', JSON.stringify({ requests, cached: result.cached, repository: result.report.repo.fullName,
      score: result.report.score, findings: result.report.findings.length, rendered: true }));
    if (!requests || result.cached) process.exitCode = 2;
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(r => { server.close(r); server.closeAllConnections(); });
  }
}
main().catch(e => { console.error('Verification stopped:', e.message); process.exitCode = 2; });
