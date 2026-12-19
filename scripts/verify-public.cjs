'use strict';
// Read-only live smoke test. This never invokes a branch mutation endpoint.
const { createApp } = require('../server.cjs');
let requests = 0;
const fetcher = (...args) => { requests++; return fetch(...args); };
const origin = 'http://localhost:4173';
const server = createApp({ origin, fetch: fetcher });
const repos = ['octocat/Hello-World', 'octocat/Spoon-Knife', 'github/gitignore', 'facebook/react', 'nodejs/node'];
async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const startMemory = process.memoryUsage().rss;
  const post = async (route, body) => {
    const before = requests, start = performance.now();
    const response = await fetch(base + route, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body) });
    const data = await response.json();
    return { status: response.status, ms: Math.round(performance.now() - start), requests: requests - before,
      cached: data.cached === true, error: data.error?.code, data };
  };
  const show = (label, r) => {
    const { data, ...metrics } = r;
    console.log(label, JSON.stringify(metrics));
    if (r.status !== 200) process.exitCode = 1;
  };
  try {
    for (const name of repos) {
      const [owner, repo] = name.split('/');
      show(name, await post('/api/scan', { owner, repo }));
      show(name + ' cached', await post('/api/scan', { owner, repo }));
    }
    show('profile octocat', await post('/api/profile', { username: 'octocat' }));
    show('profile octocat cached', await post('/api/profile', { username: 'octocat' }));
    console.log('RSS change MiB', Math.round((process.memoryUsage().rss - startMemory) / 1048576));
  } finally { await new Promise(resolve => server.close(resolve)); }
}
main().catch(() => { console.error('Public verification could not complete.'); process.exitCode = 1; server.close(); });
