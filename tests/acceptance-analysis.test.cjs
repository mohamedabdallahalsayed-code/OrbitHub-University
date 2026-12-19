'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const engine = require('../github.js');

// Synthetic fake values only — constructed dynamically so nothing resembles real credentials.
const FAKE_AWS_KEY = 'AKIA' + 'FAKETESTEXAMPLE0';
const FAKE_AWS_DOC_EXAMPLE = 'AKIA' + 'IOSFODNN7EXAMPLE';
const FAKE_AWS_TEMP_KEY = 'ASIA' + 'FAKETESTEXAMPLE0';
const FAKE_GH_TOKEN = 'ghp_' + 'FAKE1234'.repeat(4) + 'ABCD';
const FAKE_GH_ZEROS = 'ghp_' + '0'.repeat(36);
const FAKE_STRIPE_KEY = 'sk_live_' + 'FAKE0000TEST0000';
const FAKE_STRIPE_RESTRICTED = 'rk_live_' + 'FAKE0000TEST0000';
const FAKE_SLACK_TOKEN = 'xoxb-' + '0000000000-FAKE';
const FAKE_SLACK_APP_TOKEN = 'xapp-' + '1-FAKE0000000-0000000000';
const FAKE_GOOGLE_KEY = 'AIza' + 'FakeTestKey_0123456789abcdef0123';
const FAKE_PRIV_KEY_HEADER = '-----BEGIN ' + 'RSA PRIVATE KEY-----';
const FAKE_ENC_PRIV_KEY_HEADER = '-----BEGIN ' + 'ENCRYPTED PRIVATE KEY-----';
const FAKE_PGP_PRIV_KEY_HEADER = '-----BEGIN ' + 'PGP PRIVATE KEY BLOCK-----';
const FAKE_HIGH_ENTROPY = 'FakeSecret0123456789AbCdEfGhIjKl';
const FAKE_JWT = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJmYWtlIn0.fake_signature_0123456789';
const FAKE_DB_URI = 'postgres://fakeuser:FakePassw0rd123!@db.example.invalid:5432/app';

function makeRepo(overrides) {
  return Object.assign({
    owner: {
      login: 'octostudent',
      type: 'User',
      avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4',
    },
    name: 'sample-app',
    full_name: 'octostudent/sample-app',
    html_url: 'https://github.com/octostudent/sample-app',
    default_branch: 'main',
    description: 'A synthetic repository used for offline acceptance tests.',
    homepage: 'https://example.invalid',
    pushed_at: new Date().toISOString(),
    topics: ['testing', 'offline', 'security'],
    private: false,
    visibility: 'public',
    archived: false,
  }, overrides || {});
}

function makeMockFetcher(options) {
  const opts = options || {};
  const owner = opts.owner || 'octostudent';
  const repoName = opts.repoName || 'sample-app';
  const base = `/repos/${owner}/${repoName}`;
  const routes = Object.assign({
    [base]: makeRepo(opts.repo),
    [`${base}/languages`]: { JavaScript: 1000 },
    [`${base}/contents/`]: [{ name: 'README.md', path: 'README.md', type: 'file', size: 120 }],
    [`${base}/readme`]: {
      name: 'README.md',
      content: Buffer.from(opts.readmeText ?? '# Sample App\n\nClean documentation.\n').toString('base64'),
      html_url: `https://github.com/${owner}/${repoName}/blob/main/README.md`,
    },
    [`/users/${owner}`]: Object.assign({ login: owner, name: 'Octo Student', bio: '' }, opts.user),
    [`${base}/releases`]: [],
    [`${base}/commits`]: [],
  }, opts.routes || {});

  const calls = [];
  const fetcher = async (url, init) => {
    const parsed = new URL(url);
    calls.push({ url: parsed, init: init || {} });
    if (opts.onCall) {
      const override = await opts.onCall(parsed, init || {}, calls.length);
      if (override !== undefined) return override;
    }
    const headers = Object.assign({ 'x-ratelimit-remaining': '50', 'x-ratelimit-limit': '60' }, opts.headers || {});
    assert.ok(Object.hasOwn(routes, parsed.pathname), `Unexpected mocked route: ${parsed.pathname}`);
    const body = routes[parsed.pathname];
    if (body instanceof Response) return body;
    return Response.json(body, { headers });
  };
  fetcher.calls = calls;
  return fetcher;
}

function makeAbortError(message) {
  const err = new Error(message || 'The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

// ---------------------------------------------------------------------------
// 1. Secret detection — baseline true positives & entropy
// ---------------------------------------------------------------------------

test('secret detection flags known synthetic provider patterns and risky root files', () => {
  const samples = [
    ['AWS access key', `config: ${FAKE_AWS_KEY}`],
    ['GitHub token', `GH=${FAKE_GH_TOKEN}`],
    ['private key', FAKE_PRIV_KEY_HEADER],
    ['Stripe secret key', `STRIPE=${FAKE_STRIPE_KEY}`],
    ['Slack token', `SLACK=${FAKE_SLACK_TOKEN}`],
    ['Google API key', `GOOGLE=${FAKE_GOOGLE_KEY}`],
    ['generic API secret', 'api_key = "fake_value_0123456789abcd"'],
    ['high-entropy credential-like assignment (review for false positives)', `password=${FAKE_HIGH_ENTROPY}`],
  ];
  for (const [expectedLabel, content] of samples) {
    const hits = engine.scanTextForSecrets({ content }, []);
    assert.ok(hits.includes(expectedLabel), `Expected "${expectedLabel}" for: ${content}; got ${JSON.stringify(hits)}`);
  }

  const fileHits = engine.scanTextForSecrets({ content: '' }, [
    { name: '.env', type: 'file' },
    { name: '.env.', type: 'file' },
    { name: 'id_rsa', type: 'file' },
    { name: 'credentials.json', type: 'file' },
    { name: '.env.example', type: 'file' },
    { name: '.env.sample', type: 'file' },
    { name: '.env.template', type: 'file' },
    { name: '.env.dist', type: 'file' },
    { name: 'id_rsa.pub', type: 'file' },
  ]);
  assert.deepEqual(fileHits, [
    '.env at the root',
    '.env. at the root',
    'id_rsa at the root',
    'credentials.json at the root',
  ]);
});

test('shannonEntropy returns 0 for empty or uniform strings and >= 3.5 for varied fake tokens', () => {
  assert.equal(engine.shannonEntropy(''), 0);
  assert.equal(engine.shannonEntropy('A'.repeat(20)), 0);
  assert.ok(engine.shannonEntropy(FAKE_HIGH_ENTROPY) >= 3.5);
});

// ---------------------------------------------------------------------------
// 2. Secret detection — false positives
// ---------------------------------------------------------------------------

test('credential patterns cover quoted keys and synthetic provider formats', () => {
  const samples = [
    ['AWS access key', FAKE_AWS_TEMP_KEY], ['Stripe secret key', FAKE_STRIPE_RESTRICTED],
    ['OpenAI API key', 'sk-proj-' + 'A'.repeat(32)],
    ['Slack token', FAKE_SLACK_APP_TOKEN], ['private key', FAKE_ENC_PRIV_KEY_HEADER],
    ['private key', FAKE_PGP_PRIV_KEY_HEADER], ['JWT', FAKE_JWT],
    ['database credential', FAKE_DB_URI], ['generic API secret', '{"api_key": "' + FAKE_HIGH_ENTROPY + '"}'],
  ];
  for (const [label, content] of samples) {
    const hits = engine.scanTextForSecrets({ content }, []);
    assert.ok(hits.includes(label), label);
    assert.ok(!JSON.stringify(hits).includes(content));
  }
});

test('root file detection flags sensitive files and ignores directories and templates', () => {
  const names = ['.env.local', 'id_ed25519', 'server.pem', '.npmrc', 'service-account.json'];
  const files = names.map(name => ({ name, type: 'file' }));
  files.push({ name: '.env', type: 'dir' }, { name: '.env.example', type: 'file' });
  assert.deepEqual(engine.scanTextForSecrets({ content: '' }, files), names.map(n => n + ' at the root'));
});

test('README detection scans beyond the previous truncation point and withholds unsafe drafts', async () => {
  const fetcher = makeMockFetcher({ readmeText: 'x'.repeat(240000) + '\n' + FAKE_GH_TOKEN });
  const report = await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher });
  assert.ok(report.secrets.includes('GitHub token'));
  assert.ok(!report.fixes.some(f => f.id === 'readme'));
  assert.ok(!JSON.stringify(report).includes(FAKE_GH_TOKEN));
});

// 4. Redaction
// ---------------------------------------------------------------------------

test('redaction strips README secrets, release bodies, unsafe avatars, and untrusted html_url', async () => {
  const fetcher = makeMockFetcher({
    readmeText: `# App\n${FAKE_GH_TOKEN}\n${FAKE_STRIPE_KEY}\n`,
    repo: {
      html_url: 'https://evil.example/redirect',
      owner: {
        login: 'octostudent',
        type: 'User',
        avatar_url: 'https://evil.example/avatar.png',
      },
    },
    user: {
      login: 'octostudent',
      name: 'Octo Student',
      avatar_url: 'https://avatars.githubusercontent.com:8443/u/1',
    },
    routes: {
      '/repos/octostudent/sample-app/releases': [
        { body: `release leaked ${FAKE_AWS_KEY}`, author: { login: 'leaker' } },
      ],
    },
  });

  const report = await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher });
  const serialized = JSON.stringify(report);
  const markdown = engine.exportMarkdown(report);

  assert.ok(report.secrets.includes('GitHub token'));
  assert.ok(report.secrets.includes('Stripe secret key'));
  assert.equal(report.readme.content, '');
  assert.ok(!report.fixes.some((f) => f.id === 'readme'));
  assert.deepEqual(report.releases, [{ published: true }]);
  assert.equal(report.repo.url, 'https://github.com/octostudent/sample-app');
  assert.equal(report.repo.avatar, '');
  assert.equal(report.owner.avatar, '');

  for (const fakeValue of [FAKE_GH_TOKEN, FAKE_STRIPE_KEY, FAKE_AWS_KEY]) {
    assert.ok(!serialized.includes(fakeValue), `Report leaked ${fakeValue}`);
    assert.ok(!markdown.includes(fakeValue), `Markdown leaked ${fakeValue}`);
  }
});

test('metadata and sensitive filenames are redacted in reports and exports', async () => {
  const riskyName = '.env.' + FAKE_STRIPE_KEY;
  const fetcher = makeMockFetcher({
    repo: { description: 'Synthetic ' + FAKE_GH_TOKEN, homepage: 'https://example.invalid/?key=' + FAKE_GOOGLE_KEY },
    routes: {
      '/repos/octostudent/sample-app/readme': null,
      '/repos/octostudent/sample-app/contents/': [{ name: riskyName, path: riskyName, type: 'file', size: 42 }],
    },
  });
  const report = await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher });
  for (const secret of [FAKE_GH_TOKEN, FAKE_GOOGLE_KEY, FAKE_STRIPE_KEY]) {
    assert.ok(!JSON.stringify(report).includes(secret));
    assert.ok(!engine.exportMarkdown(report).includes(secret));
  }
  assert.ok(report.secrets.includes('GitHub token'));
});

// 5. Rate-limit handling
// ---------------------------------------------------------------------------

test('rate-limit: 403 with remaining=0 reports the primary reset timestamp', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const cases = [
    [nowSec + 20, nowSec + 20],
    [nowSec + 180, nowSec + 180],
    [nowSec - 120, nowSec - 120],
  ];
  for (const [resetSec, expectedPattern] of cases) {
    const fetcher = makeMockFetcher({
      onCall: () => Response.json({}, {
        status: 403,
        headers: {
          'x-ratelimit-remaining': '0',
          'x-ratelimit-limit': '60',
          'x-ratelimit-reset': String(resetSec),
        },
      }),
    });
    await assert.rejects(
      engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher }),
      (err) => {
        assert.equal(err.code, 'rate-limit');
        assert.equal(err.details.kind, 'primary');
        assert.equal(err.details.resetAt, expectedPattern * 1000);
        return true;
      }
    );
  }
});

test('rate-limit: 403 Retry-After identifies secondary rate-limit while plain 403 is forbidden', async () => {
  const retryAfterFetch = makeMockFetcher({
    onCall: () => Response.json({}, { status: 403, headers: { 'retry-after': '120', 'x-ratelimit-remaining': '10' } }),
  });
  await assert.rejects(
    engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: retryAfterFetch }),
    (err) => {
      assert.equal(err.code, 'rate-limit');
      assert.equal(err.details.kind, 'secondary');
      assert.equal(err.details.retryAfter, 120);
      return true;
    }
  );

  const forbiddenFetch = makeMockFetcher({
    onCall: () => Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '5' } }),
  });
  await assert.rejects(
    engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: forbiddenFetch }),
    { code: 'forbidden' }
  );

  const tooManyFetch = makeMockFetcher({
    onCall: () => Response.json({}, { status: 429 }),
  });
  await assert.rejects(
    engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: tooManyFetch }),
    { code: 'rate-limit' }
  );
});

test('invalid rate headers do not imply a rate limit or produce NaN', async () => {
  const denied = makeMockFetcher({ onCall: () => Response.json({}, { status: 403, headers: { 'x-ratelimit-remaining': '' } }) });
  await assert.rejects(engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: denied }), { code: 'forbidden' });
  const fetcher = makeMockFetcher({ headers: { 'x-ratelimit-reset': 'not-a-number' } });
  const report = await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher });
  assert.equal(report.rateLimit.reset, null);
});

test('rate-limit: secondary endpoint 429 is not swallowed by safe() or Promise.allSettled', async () => {
  for (const failingSuffix of ['/languages', '/contents/', '/commits', '/readme', '/releases', '/users/octostudent']) {
    const fetcher = makeMockFetcher({
      onCall: (parsed) => {
        if (parsed.pathname.endsWith(failingSuffix)) {
          return Response.json({}, { status: 429, headers: { 'x-ratelimit-remaining': '0' } });
        }
        return undefined;
      },
    });
    await assert.rejects(
      engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher }),
      { code: 'rate-limit' },
      `Expected rate-limit failure for ${failingSuffix}`
    );
  }
});

test('rate-limit: publicOnly leaves module rateLimit untouched while default mode updates it', async () => {
  const baseline = engine.getRateLimit();
  const publicFetcher = makeMockFetcher({
    headers: { 'x-ratelimit-remaining': '17', 'x-ratelimit-limit': '60' },
  });
  const publicReport = await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: publicFetcher });
  assert.equal(publicReport.rateLimit.remaining, null);
  assert.deepEqual(engine.getRateLimit(), baseline);

  const nonPublicFetcher = makeMockFetcher({
    headers: { 'x-ratelimit-remaining': '33', 'x-ratelimit-limit': '60' },
  });
  await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: false, fetch: nonPublicFetcher });
  assert.equal(engine.getRateLimit().remaining, 33);
  assert.equal(engine.getRateLimit().limit, 60);
});

// ---------------------------------------------------------------------------
// 6. Timeout and abort handling
// ---------------------------------------------------------------------------

test('abort: pre-aborted caller signal rejects with aborted and passes aborted signal to fetch', async () => {
  const ac = new AbortController();
  ac.abort();
  let observedSignalAborted = false;
  const fetcher = async (_url, init) => {
    observedSignalAborted = Boolean(init.signal && init.signal.aborted);
    throw makeAbortError();
  };
  await assert.rejects(
    engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher, signal: ac.signal }),
    (err) => err.code === 'aborted' && err.message === 'The scan was cancelled.'
  );
  assert.equal(observedSignalAborted, true);
});

test('abort: mid-flight caller abort rejects with aborted', async () => {
  const ac = new AbortController();
  const fetcher = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(makeAbortError()), { once: true });
    queueMicrotask(() => ac.abort());
  });
  await assert.rejects(
    engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher, signal: ac.signal }),
    { code: 'aborted' }
  );
});

test('timeout: 20s REQUEST_TIMEOUT aborts stalled fetch and throws OrbitError timeout', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ac = new AbortController();
  let fetchSignalAborted = false;
  const fetcher = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      fetchSignalAborted = true;
      reject(makeAbortError());
    }, { once: true });
  });

  const promise = engine.scanPublicRepo({
    owner: 'octostudent',
    repo: 'sample-app',
    publicOnly: true,
    fetch: fetcher,
    signal: ac.signal,
  });
  t.mock.timers.tick(20000);

  await assert.rejects(promise, (err) => {
    assert.equal(err.code, 'timeout');
    assert.match(err.message, /did not respond in time/i);
    return true;
  });
  assert.equal(fetchSignalAborted, true);
  assert.equal(ac.signal.aborted, false);
});

test('timeout errors are classified and caller abort listeners are removed', async () => {
  const error = new Error('timed out'); error.name = 'TimeoutError';
  await assert.rejects(engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true,
    fetch: async () => { throw error; } }), { code: 'timeout' });
  let added = 0, removed = 0;
  const signal = { aborted: false, addEventListener: () => added++, removeEventListener: () => removed++ };
  await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: makeMockFetcher(), signal });
  assert.ok(added > 0);
  assert.equal(removed, added);
});

// 7. Redirect handling
// ---------------------------------------------------------------------------

test('redirects: every API request uses redirect=error and does not attach token when unauthenticated', async () => {
  const fetcher = makeMockFetcher();
  await engine.scanPublicRepo({ owner: 'octostudent', repo: 'sample-app', publicOnly: true, fetch: fetcher });
  assert.ok(fetcher.calls.length >= 6);
  for (const call of fetcher.calls) {
    assert.equal(call.url.origin, 'https://api.github.com');
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.init.headers.Authorization, undefined);
  }

  const authedFetcher = makeMockFetcher();
  const fakeReadToken = 'ghp_' + 'READONLYFAKE'.repeat(3);
  await engine.scanPublicRepo({
    owner: 'octostudent',
    repo: 'sample-app',
    publicOnly: true,
    readToken: fakeReadToken,
    fetch: authedFetcher,
  });
  for (const call of authedFetcher.calls) {
    assert.equal(call.init.redirect, 'error');
    assert.equal(call.init.headers.Authorization, `Bearer ${fakeReadToken}`);
  }
});

test('redirects: rejected redirect surfaces as network error and ignored 3xx response throws api without following Location', async () => {
  let redirectRejectCalls = 0;
  await assert.rejects(
    engine.scanPublicRepo({
      owner: 'octostudent',
      repo: 'sample-app',
      publicOnly: true,
      fetch: async (_url, init) => {
        redirectRejectCalls += 1;
        assert.equal(init.redirect, 'error');
        throw new TypeError('redirect mode is set to error');
      },
    }),
    { code: 'network' }
  );
  assert.equal(redirectRejectCalls, 1);

  for (const status of [301, 302, 307, 308]) {
    let calls = 0;
    const fakeLocation = 'https://evil.example/steal';
    await assert.rejects(
      engine.scanPublicRepo({
        owner: 'octostudent',
        repo: 'sample-app',
        publicOnly: true,
        readToken: 'ghp_' + 'READONLYFAKE'.repeat(3),
        fetch: async (_url, init) => {
          calls += 1;
          assert.equal(init.redirect, 'error');
          return new Response(null, { status, headers: { location: fakeLocation } });
        },
      }),
      (err) => {
        assert.equal(err.code, 'api');
        assert.ok(err.message.includes(String(status)));
        assert.ok(!err.message.includes(fakeLocation));
        return true;
      }
    );
    assert.equal(calls, 1);
  }
});
