'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { ApiError, invalid, repoRef, createPlan, inspectTree, authorize, executePlan, rollback } = require('./backend/core.cjs');
const { discoverRepositories } = require('./backend/github-integration.cjs');
const engine = require('./github.js');
const { analyzeIdentity } = require('./backend/identity.cjs');
const organizer = require('./backend/organizer.cjs');
const { liveTestPolicy } = require('./backend/live-test.cjs');
const { createScanGate } = require('./backend/github-scan-gate.cjs');
const ROOT = __dirname;
const random = () => crypto.randomBytes(32).toString('hex');

function createApp(config = {}) {
  const testGuard = liveTestPolicy(config.liveTestEnv || process.env);
  const branchRef = input => { const ref = repoRef(input); if (testGuard) testGuard(ref); return ref; };
  const originUrl = new URL(config.origin || process.env.ORBITHUB_ORIGIN || 'http://localhost:4173');
  if (!['http:', 'https:'].includes(originUrl.protocol) || originUrl.username || originUrl.password ||
      originUrl.pathname !== '/' || originUrl.search || originUrl.hash) throw invalid('Configure an HTTP or HTTPS origin.');
  const origin = originUrl.origin;
  if (process.env.NODE_ENV === 'production' && originUrl.protocol !== 'https:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(originUrl.hostname)) throw invalid('Production requires an HTTPS origin.');
  const staticRoot = process.env.NODE_ENV === 'production' ? path.join(ROOT, 'dist') : ROOT;
  const clientId = config.clientId || process.env.GITHUB_CLIENT_ID;
  const clientSecret = config.clientSecret || process.env.GITHUB_CLIENT_SECRET;
  const appSlug = config.appSlug ?? process.env.GITHUB_APP_SLUG;
  if (appSlug && !/^[a-z\d](?:[a-z\d-]{0,98}[a-z\d])?$/.test(appSlug)) throw invalid('Configure a valid GitHub App slug.');
  const fetcher = config.fetch || fetch;
  const auditPath = config.auditPath || process.env.ORBITHUB_AUDIT_PATH || path.join(ROOT, '.orbithub', 'audit.jsonl');
  const sessions = new Map(), oauthStates = new Map(), plans = new Map(), cache = new Map(), pending = new Map(), limits = new Map();
  const rollingBack = new Set(), profilePending = new Map();
  const refreshing = new Map();
  const readToken = config.readToken ?? process.env.GITHUB_READ_TOKEN;
  const githubGate = createScanGate(fetcher, config.now || Date.now);
  const scanGate = (url, options, authSource) => {
    const token = options.headers?.Authorization?.replace(/^Bearer /, '');
    return githubGate(url, options, authSource, () => publicRead(1, token));
  };
  let publicBudget = { count: 0, expires: 0 };
  let sharedTokenBudget = { count: 0, expires: 0 };
  const ttl = 60 * 60 * 1000;
  let auditQueue = Promise.resolve();
  let draining = false;
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  async function openAudit(flags, mode) {
    // Windows may not provide O_NOFOLLOW. Reject links explicitly on all platforms.
    try {
      if ((await fs.promises.lstat(auditPath)).isSymbolicLink()) throw new ApiError(503, 'audit-unavailable', 'Audit storage is unavailable.');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return fs.promises.open(auditPath, flags | noFollow, mode);
  }
  const secure = originUrl.protocol === 'https:';
  const sessionName = (secure ? '__Host-' : '') + 'orbithub_session';
  const stateName = (secure ? '__Host-' : '') + 'orbithub_oauth_state';
  const cookieFor = (name, id, age) => name + '=' + id + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (secure ? '; Secure' : '');
  const cookie = (id, age) => cookieFor(sessionName, id, age);
  const oauthCookie = (id, age) => cookieFor(stateName, id, age);
  function equalSecret(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const x = Buffer.from(a), y = Buffer.from(b);
    return x.length === y.length && crypto.timingSafeEqual(x, y);
  }
  function clearSession(id) {
    sessions.delete(id);
    for (const [key, value] of plans) if (value.sessionId === id) plans.delete(key);
  }
  async function sessionWork(s, work) {
    try { return await work(await tokenFor(s)); }
    catch (error) { if (error.status === 401 || error.code === 'auth') clearSession(s.id); throw error; }
  }
  const session = req => {
    const matches = (req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s.startsWith(sessionName + '='));
    const id = matches.length === 1 ? matches[0].slice(sessionName.length + 1) : null;
    const s = sessions.get(id);
    if (!s || s.expires <= Date.now()) { sessions.delete(id); return null; }
    return { ...s, id };
  };
  async function tokenFor(s) {
    if (!s) return undefined;
    const live = sessions.get(s.id);
    if (!live || live.expires <= Date.now()) throw new ApiError(401, 'auth', 'Sign in with GitHub again.');
    if (!live.tokenExpires || live.tokenExpires > Date.now() + 30000) return live.token;
    if (!live.refreshToken) {
      if (live.tokenExpires > Date.now()) return live.token;
      clearSession(s.id);
      throw new ApiError(401, 'auth', 'Your GitHub session expired. Sign in again.');
    }
    if (!refreshing.has(s.id)) {
      const refresh = (async () => {
        let response;
        try {
          response = await fetcher('https://github.com/login/oauth/access_token', {
            method: 'POST', redirect: 'error', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: live.refreshToken }),
            signal: AbortSignal.timeout(20000),
          });
        } catch { throw new ApiError(502, 'network', 'GitHub session refresh could not be reached. Try again.'); }
        let data;
        try { data = await response.json(); } catch { throw new ApiError(502, 'github', 'GitHub returned an invalid token response.'); }
        if (!response.ok || !data || typeof data.access_token !== 'string' || !data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
          if (response.status >= 500 || response.status === 429) throw new ApiError(502, 'github', 'GitHub session refresh failed. Try again.');
          clearSession(s.id);
          throw new ApiError(401, 'auth', 'Your GitHub session expired. Sign in again.');
        }
        if (sessions.get(s.id) !== live) throw new ApiError(401, 'auth', 'Sign in with GitHub again.');
        live.token = data.access_token;
        live.tokenExpires = Date.now() + data.expires_in * 1000;
        live.refreshToken = data.refresh_token || null;
        return live.token;
      })().finally(() => refreshing.delete(s.id));
      refreshing.set(s.id, refresh);
    }
    return refreshing.get(s.id);
  }
  const audit = record => {
    const write = auditQueue.then(async () => {
      await readRecords(() => false, 0);
      await fs.promises.mkdir(path.dirname(auditPath), { recursive: true, mode: 0o700 });
      const handle = await openAudit(fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT, 0o600);
      try {
        if (!(await handle.stat()).isFile()) throw new ApiError(503, 'audit-unavailable', 'Audit storage is unavailable.');
        const line = JSON.stringify({ ...record, time: new Date().toISOString() }) + '\n';
        if ((await handle.stat()).size + Buffer.byteLength(line) > 16 * 1024 * 1024)
          throw new ApiError(503, 'audit-full', 'Audit storage is full. Contact the operator.');
        await handle.writeFile(line);
        await handle.sync();
      } finally { await handle.close(); }
    }).catch(error => {
      if (error instanceof ApiError) throw error;
      throw new ApiError(503, 'audit-unavailable', 'Audit storage is unavailable. Contact the operator.');
    });
    auditQueue = write.catch(() => {});
    return write;
  };
  function records(predicate, max = 100) {
    const read = auditQueue.then(() => readRecords(predicate, max));
    auditQueue = read.catch(() => {});
    return read;
  }
  async function readRecords(predicate, max = 100) {
    const result = [];
    let stream, corrupt = false;
    try {
      // An interrupted append can leave a valid JSON value without its newline.
      // Appending to that file would corrupt the next record as well.
      const file = await openAudit(fs.constants.O_RDONLY);
      try {
        const stat = await file.stat();
        if (!stat.isFile()) throw new ApiError(503, 'audit-unavailable', 'Audit storage is unavailable.');
        const { size } = stat;
        if (size > 16 * 1024 * 1024) throw new ApiError(503, 'audit-full', 'Audit storage is full. Contact the operator.');
        if (size) {
          const last = Buffer.alloc(1);
          const { bytesRead } = await file.read(last, 0, 1, size - 1);
          if (bytesRead !== 1 || last[0] !== 10) throw new ApiError(503, 'audit-corrupt', 'Audit history needs operator review before rollback.');
        }
      stream = fs.createReadStream(null, { fd: file.fd, autoClose: false, encoding: 'utf8' }); await new Promise((resolve, reject) => {
      const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
      stream.on('error', reject);
      lines.on('error', reject);
      lines.on('line', line => {
        try {
          const record = JSON.parse(line);
          if (!record || typeof record.actor !== 'string' || typeof record.status !== 'string' ||
              typeof record.branch !== 'string' || typeof record.owner !== 'string' || typeof record.repo !== 'string') { corrupt = true; return; }
          if (predicate(record)) { result.push(record); if (result.length > max) result.shift(); }
        } catch { corrupt = true; }
      });
      lines.on('close', resolve);
      }); } finally { await file.close(); }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error.code !== 'ENOENT') throw new ApiError(503, 'audit-unavailable', 'Audit storage is unavailable. Contact the operator.');
    }
    if (corrupt) throw new ApiError(503, 'audit-corrupt', 'Audit history needs operator review before rollback.');
    return result;
  }
  async function gh(endpoint, token, body, method, policy = {}) {
    let res;
    try {
      const options = {
        method: method || (body ? 'POST' : 'GET'), redirect: 'error',
        headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
          ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(20000),
      };
      const source = policy.authSource || (token ? (token === readToken ? 'server-token' : 'session') : 'anonymous');
      res = await githubGate('https://api.github.com' + endpoint, options, source,
        policy.budget ? () => publicRead(1, token) : undefined);
    } catch (error) {
      if (error instanceof engine.OrbitError || error instanceof ApiError) throw error;
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new ApiError(504, 'timeout', 'GitHub did not respond in time.');
      throw new ApiError(502, 'network', 'GitHub could not be reached.');
    }
    if (!res.ok) {
      const source = policy.authSource || (token ? (token === readToken ? 'server-token' : 'session') : 'anonymous');
      const error = await engine.githubResponseError(res, Boolean(token), source);
      const status = ({ 'rate-limit': 429, 'not-found': 404, auth: 401, forbidden: 403 }[error.code] || 502);
      throw Object.assign(new ApiError(status, error.code, error.message), { details: error.details });
    }
    if (res.status === 204) return null;
    try { return await res.json(); }
    catch { throw new ApiError(502, 'github', 'GitHub returned an unreadable response.'); }
  }
  const publicGh = (endpoint, token, authSource) => gh(endpoint, token, undefined, undefined, { budget: true, authSource });
  function expire(map, now = Date.now) {
    for (const [key, val] of map) if (val.expires < now()) map.delete(key);
  }
  function prune(map, max, now = Date.now) {
    expire(map, now);
    while (map.size >= max) map.delete(map.keys().next().value);
  }
  function reserve(map, max) {
    expire(map);
    if (map.size >= max) throw new ApiError(503, 'busy', 'Service capacity reached. Try again later.');
  }
  function publicRead(cost, token) {
    if (token && token === readToken) {
      if (sharedTokenBudget.expires < Date.now()) sharedTokenBudget = { count: 0, expires: Date.now() + 3600000 };
      if (sharedTokenBudget.count + cost > 3000) throw internalBudget(sharedTokenBudget, 3000, true);
      sharedTokenBudget.count += cost;
      return;
    }
    if (token) return;
    if (publicBudget.expires < Date.now()) publicBudget = { count: 0, expires: Date.now() + 3600000 };
    if (publicBudget.count + cost > 48) throw internalBudget(publicBudget, 48, false);
    publicBudget.count += cost;
  }
  function internalBudget(budget, limit, authenticated) {
    return Object.assign(new ApiError(429, 'rate-limit', 'OrbitHub’s shared read budget is exhausted. Try again after its reset.'),
      { details: { source: 'application', kind: 'internal', authenticated, limit, remaining: Math.max(0, limit - budget.count),
        resetAt: budget.expires, tokenHelpful: false } });
  }
  function readBrowserToken(req) {
    const authorization = req.headers.authorization;
    if (authorization && !/^Bearer (?:ghp_|github_pat_)[A-Za-z0-9_]{8,255}$/.test(authorization))
      throw invalid('Provide a read-only GitHub personal access token or remove it.');
    return authorization?.slice(7);
  }
  async function scan(ref, token = readToken, authSource = token ? 'server-token' : 'anonymous', signal) {
    const scope = token ? crypto.createHash('sha256').update(token).digest('hex') : 'anonymous';
    const key = 'v2:' + scope + ':' + ref.owner.toLowerCase() + '/' + ref.repo.toLowerCase();
    const now = config.now || Date.now;
    const hit = cache.get(key);
    if (hit && hit.expires > now()) return { report: hit.report, cached: true };
    if (!pending.has(key)) {
      if (pending.size >= 20) throw new ApiError(503, 'busy', 'The scan queue is full. Try again shortly.');
      const controller = new AbortController();
      const entry = { controller, waiters: 0, settled: false };
      entry.promise = (config.scan || engine.scanPublicRepo)({ ...ref, publicOnly: true, readToken: token, authSource,
        signal: controller.signal, fetch: (url, options) => scanGate(url, options, authSource) }).then(report => {
        if (controller.signal.aborted) throw new ApiError(499, 'aborted', 'The scan was cancelled.');
        prune(cache, 100, now);
        cache.set(key, { report, expires: now() + (config.scanTtl ?? 120000) });
        return report;
      }).finally(() => { entry.settled = true; if (pending.get(key) === entry) pending.delete(key); });
      pending.set(key, entry);
    }
    const entry = pending.get(key);
    entry.waiters++;
    let onAbort;
    try {
      const report = signal ? await Promise.race([entry.promise, new Promise((_, reject) => {
        onAbort = () => reject(new ApiError(499, 'aborted', 'The scan was cancelled.'));
        if (signal.aborted) onAbort();
        else signal.addEventListener('abort', onAbort, { once: true });
      })]) : await entry.promise;
      return { report, cached: false };
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
      if (--entry.waiters === 0 && !entry.settled) {
        entry.controller.abort();
        if (pending.get(key) === entry) pending.delete(key);
      }
    }
  }
  async function snapshot(ref, token, authSource) {
    const repo = await publicGh(ref.path, token, authSource);
    if (repo.private !== false || (repo.visibility && repo.visibility !== 'public'))
      throw new ApiError(403, 'forbidden', 'Only public repositories are supported.');
    const commit = await publicGh(ref.path + '/commits/' + encodeURIComponent(repo.default_branch), token, authSource);
    if (!/^[a-f0-9]{40}$/i.test(commit?.sha) || !/^[a-f0-9]{40}$/i.test(commit?.commit?.tree?.sha))
      throw invalid('GitHub returned an invalid repository revision.');
    const tree = await publicGh(ref.path + '/git/trees/' + commit.commit.tree.sha + '?recursive=1', token, authSource);
    if (!/^[a-f0-9]{40}$/i.test(commit.sha) || !/^[a-f0-9]{40}$/i.test(commit.commit?.tree?.sha) ||
        tree.truncated || !Array.isArray(tree.tree) || tree.tree.some(e => !e || !organizer.safePath(e.path)))
      throw invalid('Repository tree is too large or invalid to verify.');
    return { repo, commit, tree: tree.tree };
  }
  async function loadProfile(username, token) {
    const now = config.now || Date.now;
    const scope = token ? crypto.createHash('sha256').update(token).digest('hex') : 'anonymous';
    const key = 'profile:' + scope + ':' + username.toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > now()) return cached;
    if (!profilePending.has(key)) {
      if (profilePending.size >= 20) throw new ApiError(503, 'busy', 'The profile queue is full. Try again shortly.');
      const promise = (async () => {
        const user = await publicGh('/users/' + username, token);
        let page = await publicGh('/users/' + username + '/repos?per_page=100&sort=updated&type=owner', token);
        if (!user?.login || !Array.isArray(page)) throw new ApiError(502, 'github', 'GitHub returned an invalid profile.');
        const repos = [...page];
        for (let n = 2; page.length === 100 && n <= 5; n++) {
          page = await publicGh('/users/' + username + '/repos?per_page=100&sort=updated&type=owner&page=' + n, token);
          if (!Array.isArray(page)) throw new ApiError(502, 'github', 'GitHub returned an invalid repository page.');
          repos.push(...page);
        }
        const result = { user, repos: repos.filter(r => r && r.private === false &&
          (!r.visibility || r.visibility === 'public')), expires: now() + (config.scanTtl ?? 120000) };
        prune(cache, 100, now); cache.set(key, result);
        return result;
      })().finally(() => profilePending.delete(key));
      profilePending.set(key, promise);
    }
    return profilePending.get(key);
  }
  async function bodyOf(req) {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw invalid('JSON is required.');
    let size = 0, chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16384) throw new ApiError(413, 'input', 'Request is too large.');
      chunks.push(chunk);
    }
    try { const body = JSON.parse(Buffer.concat(chunks).toString()); if (!body || typeof body !== 'object' || Array.isArray(body)) throw 0; return body; }
    catch { throw invalid('Invalid JSON.'); }
  }
  function requireSession(req, csrf = false) {
    const s = session(req);
    if (!s?.token) throw new ApiError(401, 'auth', 'Sign in with GitHub first.');
    if (csrf && !equalSecret(req.headers['x-csrf-token'], s.csrf)) throw new ApiError(403, 'csrf', 'Invalid request confirmation.');
    return s;
  }
  async function checkTestRepository(req, ref) {
    if (!testGuard) return;
    const s = requireSession(req);
    const repo = await sessionWork(s, token => gh(ref.path, token));
    if (repo.owner?.type !== 'Organization' || repo.private !== false || (repo.visibility && repo.visibility !== 'public'))
      throw new ApiError(403, 'forbidden', 'Integration testing requires a public organization repository.');
  }
  const json = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  const redirect = (res, location, setCookie) => {
    res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...(setCookie ? { 'Set-Cookie': setCookie } : {}) }); res.end();
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://avatars.githubusercontent.com; font-src 'self'; connect-src 'self' https://api.github.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(req.url, origin);
      const route = url.pathname;
      if (req.method === 'GET' && route === '/health/live') return json(res, 200, { status: 'ok' });
      if (req.method === 'GET' && route === '/health/ready') {
        try {
          if (draining) throw Error();
          await fs.promises.access(path.dirname(auditPath), fs.constants.W_OK);
          try {
            const stat = await fs.promises.lstat(auditPath);
            if (!stat.isFile() || stat.size >= 16 * 1024 * 1024) throw Error();
            await fs.promises.access(auditPath, fs.constants.W_OK);
          }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
          return json(res, 200, { status: 'ready' });
        } catch { return json(res, 503, { status: 'unavailable' }); }
      }
      if (draining) throw new ApiError(503, 'draining', 'OrbitHub is shutting down. Try again later.');
      if (req.method === 'GET' && route === '/auth/setup') {
        // GitHub's installation_id is untrusted and is never used for authorization.
        return redirect(res, '/?installation=review#branch-workflow');
      }
      if (route.startsWith('/api/') || route.startsWith('/auth/')) {
        const ip = req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        const routeLimit = ({ '/auth/github': 10, '/api/scan': 15, '/api/profile': 20, '/api/branch/preview': 10 })[route] || 90;
        for (const [key, max] of [[ip + ':all', 90], [ip + ':' + route, routeLimit]]) {
          let limit = limits.get(key);
          if (!limit || limit.expires < now) {
            reserve(limits, 10000);
            limit = { count: 0, expires: now + 60000 }; limits.set(key, limit);
          }
          if (++limit.count > max) throw Object.assign(new ApiError(429, 'rate-limit', 'OrbitHub request limit reached. Try again after its reset.'),
            { details: { source: 'application', kind: 'internal', authenticated: false, limit: max, remaining: 0,
              resetAt: limit.expires, tokenHelpful: false } });
        }
        if (req.method === 'POST' && req.headers.origin !== origin) throw new ApiError(403, 'origin', 'Untrusted request origin.');
        if (testGuard?.readOnly && ['/api/branch/execute', '/api/branch/rollback'].includes(route))
          throw new ApiError(403, 'read-only', 'Integration verification is running in read-only mode.');
      }
      if (req.method === 'GET' && route === '/auth/github') {
        if (!clientId || !clientSecret) throw new ApiError(503, 'config', 'GitHub OAuth is not configured.');
        reserve(oauthStates, 1000);
        const id = random(), state = random(), verifier = random();
        oauthStates.set(id, { state, verifier, expires: Date.now() + 600000 });
        const dest = new URL('https://github.com/login/oauth/authorize');
        dest.search = new URLSearchParams({ client_id: clientId, redirect_uri: origin + '/auth/callback', state,
          scope: 'offline_access', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
        return redirect(res, dest.href, oauthCookie(id, 600));
      }
      if (req.method === 'GET' && route === '/auth/callback') {
        const matches = (req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s.startsWith(stateName + '='));
        const stateId = matches.length === 1 ? matches[0].slice(stateName.length + 1) : null;
        const s = oauthStates.get(stateId);
        if (!s || s.expires <= Date.now() || !equalSecret(url.searchParams.get('state'), s.state)) throw new ApiError(403, 'auth', 'Invalid or expired sign-in request.');
        oauthStates.delete(stateId);
        if (url.searchParams.has('error')) return redirect(res, '/?auth=cancelled#branch-workflow', oauthCookie('', 0));
        if (!url.searchParams.get('code')) throw new ApiError(403, 'auth', 'Invalid sign-in response.');
        let response, data;
        try { response = await fetcher('https://github.com/login/oauth/access_token', {
          method: 'POST', redirect: 'error', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: url.searchParams.get('code'),
            redirect_uri: origin + '/auth/callback', code_verifier: s.verifier }),
          signal: AbortSignal.timeout(20000),
        }); data = await response.json(); }
        catch { throw new ApiError(502, 'network', 'GitHub sign-in could not be completed. Try again.'); }
        if (!response.ok || !data || typeof data.access_token !== 'string' || !data.access_token ||
            (data.expires_in !== undefined && (!Number.isFinite(data.expires_in) || data.expires_in <= 0)))
          throw new ApiError(403, 'auth', 'GitHub sign-in failed.');
        const user = await gh('/user', data.access_token);
        if (!Number.isSafeInteger(user?.id) || !user.login) throw new ApiError(403, 'auth', 'GitHub identity could not be verified.');
        reserve(sessions, 1000);
        const id = random();
        const tokenExpires = Number.isFinite(data.expires_in) ? Date.now() + Math.max(0, data.expires_in) * 1000 : null;
        sessions.set(id, { token: data.access_token, refreshToken: data.refresh_token || null, tokenExpires,
          login: user.login, csrf: random(), expires: Date.now() + ttl });
        const old = session(req); if (old) clearSession(old.id);
        return redirect(res, '/#branch-workflow', [cookie(id, 3600), oauthCookie('', 0)]);
      }
      if (route === '/api/session' && req.method === 'GET') {
        let s = session(req);
        if (s) {
          try { await tokenFor(s); } catch (error) { if (error.status === 401) s = null; else throw error; }
        }
        return json(res, 200, { configured: Boolean(clientId && clientSecret), login: s?.login || null, csrf: s?.csrf || null,
          readOnly: Boolean(testGuard?.readOnly),
          installUrl: clientId && clientSecret && appSlug ? 'https://github.com/apps/' + appSlug + '/installations/new' : null });
      }
      if (route === '/api/logout' && req.method === 'POST') {
        const s = requireSession(req, true); clearSession(s.id);
        res.setHeader('Set-Cookie', cookie('', 0)); return json(res, 200, { ok: true });
      }
      if (route === '/api/scan' && req.method === 'POST') {
        const ref = repoRef(await bodyOf(req)), s = session(req);
        if (testGuard) testGuard(ref);
        await checkTestRepository(req, ref);
        const browserToken = readBrowserToken(req);
        const controller = new AbortController();
        const onClose = () => { if (!res.writableEnded) controller.abort(); };
        res.once('close', onClose);
        try {
          const result = browserToken ? await scan(ref, browserToken, 'browser-token', controller.signal)
            : s ? await sessionWork(s, token => scan(ref, token, 'session', controller.signal))
              : await scan(ref, readToken, undefined, controller.signal);
          if (!res.destroyed) return json(res, 200, result);
        } finally { res.removeListener('close', onClose); }
        return;
      }
      if (route === '/api/github/repositories' && req.method === 'GET') {
        const s = requireSession(req);
        return json(res, 200, await sessionWork(s, token => discoverRepositories(gh, token, testGuard)));
      }
      if (route === '/api/github/verify' && req.method === 'POST') {
        const s = requireSession(req, true), ref = branchRef(await bodyOf(req));
        const result = await sessionWork(s, token => authorize(gh, ref, token));
        if (testGuard && result.repo.owner?.type !== 'Organization')
          throw new ApiError(403, 'forbidden', 'Integration testing requires a disposable organization repository.');
        return json(res, 200, { repository: ref.owner + '/' + ref.repo, login: s.login,
          permissions: { contents: 'write', pullRequests: 'write', push: true }, readOnly: Boolean(testGuard?.readOnly) });
      }
      if (route === '/api/profile' && req.method === 'POST') {
        const { username } = await bodyOf(req);
        if (typeof username !== 'string' || !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(username)) throw invalid('Invalid GitHub username.');
        const s = session(req);
        const profileToken = await tokenFor(s) || readToken;
        const profileData = await loadProfile(username, profileToken);
        const { user, repos } = profileData;
        const publicRepos = repos.filter(r => r.private === false && (!r.visibility || r.visibility === 'public') && typeof r.name === 'string')
          .map(r => ({ name: engine.redactText(r.name),
            url: engine.redactText(r.name) === r.name ? 'https://github.com/' + encodeURIComponent(user.login) + '/' + encodeURIComponent(r.name) : '',
            language: typeof r.language === 'string' ? engine.redactText(r.language) : null,
            stars: r.stargazers_count, forks: r.forks_count, pushedAt: r.pushed_at, fork: r.fork,
            topics: Array.isArray(r.topics) ? r.topics.map(engine.redactText) : [] }));
        let pinned = null;
        if (s && user.type === 'User') {
          try {
            const response = await githubGate('https://api.github.com/graphql', { method: 'POST', redirect: 'error',
              headers: { Authorization: 'Bearer ' + profileToken, 'Content-Type': 'application/json' },
              body: JSON.stringify({ query: 'query($login:String!){user(login:$login){pinnedItems(first:6,types:REPOSITORY){nodes{... on Repository{name url visibility}}}}}', variables: { login: username } }),
              signal: AbortSignal.timeout(20000) }, 'session');
            const data = await response.json();
            if (response.ok && Array.isArray(data.data?.user?.pinnedItems?.nodes)) {
              pinned = data.data.user.pinnedItems.nodes.filter(r => r?.visibility === 'PUBLIC' && typeof r.name === 'string' &&
                engine.redactText(r.name) === r.name).map(r => ({ name: r.name, url: 'https://github.com/' +
                  encodeURIComponent(user.login) + '/' + encodeURIComponent(r.name) }));
            }
          } catch { /* pinned information is optional */ }
        }
        const profile = { login: user.login, name: engine.redactText(user.name), bio: engine.redactText(user.bio), avatar: engine.safeAvatar(user.avatar_url),
          followers: user.followers, publicRepos: user.public_repos };
        const identity = analyzeIdentity(profile, publicRepos, pinned);
        return json(res, 200, { user: profile, repos: publicRepos, identity, pinned,
          sampled: publicRepos.length, scope: 'Up to 500 recently updated public repositories. Language counts exclude forks.' });
      }
      if (route === '/api/branch/inspect' && req.method === 'POST') {
        const ref = branchRef(await bodyOf(req)), browserToken = readBrowserToken(req);
        await checkTestRepository(req, ref);
        const token = browserToken || await tokenFor(session(req)) || readToken;
        const { commit, tree } = await snapshot(ref, token, browserToken ? 'browser-token' : undefined);
        const result = organizer.discover(tree);
        const warnings = [...result.warnings];
        if (result.candidates.length > 500) warnings.push('Only the first 500 options are shown.');
        return json(res, 200, { sha: commit.sha, candidates: result.candidates.slice(0, 500).map(({ type, path, from, reason }) =>
          ({ type, path: from || path, reason, destination: from ? path : null })), warnings });
      }
      if (route === '/api/branch/preview' && req.method === 'POST') {
        const body = await bodyOf(req), ref = branchRef(body);
        await checkTestRepository(req, ref);
        const actions = body.actions || [];
        if (!Array.isArray(body.files) || !Array.isArray(actions) || (!body.files.length && !actions.length) ||
            body.files.some(f => typeof f !== 'string')) throw invalid('Select at least one draft or organization operation.');
        const s = session(req);
        const browserToken = readBrowserToken(req);
        const previewToken = browserToken || await tokenFor(s) || readToken;
        const { report } = await scan(ref, previewToken, browserToken ? 'browser-token' : s ? 'session' : 'server-token');
        const source = browserToken ? 'browser-token' : s ? 'session' : undefined;
        const { repo, commit, tree } = await snapshot(ref, previewToken, source);
        let readme = '', readmeUnavailable = false;
        if (report.readme.found) {
          try {
            const raw = await publicGh(ref.path + '/readme?ref=' + commit.sha, previewToken, source);
            if (raw?.encoding === 'base64' && Number.isSafeInteger(raw.size) && raw.size <= 240000 && typeof raw.content === 'string')
              readme = Buffer.from(raw.content, 'base64').toString('utf8');
            else readmeUnavailable = true;
          } catch (error) { if (error.status !== 404) throw error; readmeUnavailable = true; }
        }
        const existing = new Set(tree.map(f => f.path.toLowerCase()));
        const readBlob = async entry => {
          if (!/^[a-f0-9]{40}$/i.test(entry.sha)) throw invalid('A link file cannot be safely reviewed.');
          const blob = await publicGh(ref.path + '/git/blobs/' + entry.sha, previewToken, source);
          if (!blob || blob.encoding !== 'base64' || !Number.isSafeInteger(blob.size) || blob.size < 0 ||
              blob.size > 131072 || typeof blob.content !== 'string') throw invalid('A link file cannot be safely reviewed.');
          try {
            const bytes = Buffer.from(blob.content, 'base64');
            if (bytes.length !== blob.size) throw Error();
            const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            if (text.includes('\0')) throw Error();
            return text;
          } catch { throw invalid('A link file is not valid text. Review it manually.'); }
        };
        const additions = [];
        const files = body.files.map(name => {
          const fix = report.fixes.find(f => f.file === name);
          if (fix && name === 'README.md' && report.readme.found) {
            const entry = tree.find(f => f.path === 'README.md' && f.type === 'blob' && f.mode === '100644');
            if (!entry || !/^[a-f\d]{40}$/i.test(entry.sha)) throw invalid('The existing README cannot be safely updated.');
            additions.push(entry); return null;
          }
          if (!fix || (name === 'README.md' && report.readme.found) || existing.has(name.toLowerCase())) throw invalid('A selected draft is unavailable or already exists.');
          return fix;
        }).filter(Boolean);
        if (new Set(body.files).size !== body.files.length) throw invalid('Duplicate drafts are not allowed.');
        const organization = await organizer.prepare(tree, actions, readBlob, engine.scanTextForSecrets);
        for (const entry of additions) {
          const original = await readBlob(entry);
          if (engine.scanTextForSecrets({ content: original }, []).length) throw invalid('The README requires manual security review.');
          if (/(getting started|installation|install|setup|quick ?start|development)/i.test(original) &&
              /(usage|how to use|example|screenshots?|demo)/i.test(original) && original.trim().length >= 700)
            throw invalid('The README has changed and no longer needs the suggested additions.');
          const appended = engine.makeReadmeAdditions(report, original);
          const update = organization.operations.find(op => op.type === 'update' && op.path === entry.path);
          if (update) { update.content = update.content.replace(/\s*$/, '') + '\n\n---\n\n' + appended; update.preview = appended; }
          else organization.operations.push({ type: 'update', path: entry.path, sha: entry.sha, mode: entry.mode,
            content: original.replace(/\s*$/, '') + '\n\n---\n\n' + appended, preview: appended });
        }
        const plan = createPlan(ref, repo.default_branch, commit.sha, files, organization.operations);
        organizer.validate(tree, plan.operations);
        plan.inspection = inspectTree(tree, readme);
        if (readmeUnavailable) plan.inspection.linksTruncated = true;
        plan.warnings = organization.warnings;
        const publicPlan = { ...plan, operations: plan.operations.map(op => op.type === 'create' ? op :
          Object.fromEntries(Object.entries(op).filter(([key]) => key !== 'content'))) };
        if (s) {
          reserve(plans, 500);
          plans.set(plan.id, { plan, sessionId: s.id, expires: plan.expires, busy: false });
        }
        return json(res, 200, { plan: publicPlan });
      }
      if (route === '/api/branch/execute' && req.method === 'POST') {
        const s = requireSession(req, true), body = await bodyOf(req), ref = branchRef(body);
        const entry = plans.get(body.planId), plan = entry?.plan;
        if (body.confirm !== 'CREATE BRANCH AND PR') throw invalid('Explicit confirmation is required.');
        if (!plan || entry.sessionId !== s.id || entry.expires < Date.now()) throw invalid('Plan expired or belongs to another session. Generate a new preview.');
        if (entry.busy) throw new ApiError(409, 'busy', 'This plan is already being executed.');
        entry.busy = true;
        try {
          return json(res, 200, await sessionWork(s, token => executePlan({ gh, ref, token, plan, audit, requireOrganization: Boolean(testGuard), consume: () => {
            const live = sessions.get(s.id);
            if (!live || live.expires <= Date.now()) throw new ApiError(401, 'auth', 'Your session ended. Sign in again.');
            plans.delete(plan.id);
          } })));
        } finally { entry.busy = false; }
      }
      if (route === '/api/branch/audit' && req.method === 'GET') {
        const s = requireSession(req);
        const user = await sessionWork(s, token => gh('/user', token));
        return json(res, 200, { records: (await records(r => r.actor === String(user.id))).reverse() });
      }
      if (route === '/api/branch/rollback' && req.method === 'POST') {
        const s = requireSession(req, true), body = await bodyOf(req), ref = branchRef(body);
        await checkTestRepository(req, ref);
        if (body.confirm !== 'REVIEW ORBITHUB BRANCH') throw invalid('Explicit rollback review is required.');
        const token = await tokenFor(s);
        const user = await sessionWork(s, t => gh('/user', t));
        const [record] = await records(r => r.actor === String(user.id) && r.branch === body.branch &&
          r.owner?.toLowerCase() === ref.owner.toLowerCase() && r.repo?.toLowerCase() === ref.repo.toLowerCase(), 1);
        if (!record || !['executed', 'pr-unconfirmed', 'created', 'branch-intent', 'branch-unconfirmed', 'rollback-intent', 'rollback-unconfirmed', 'rollback-rejected', 'rollback-reviewed'].includes(record.status)) throw invalid('No active OrbitHub branch is available.');
        const key = ref.path.toLowerCase() + ':' + record.branch;
        if (rollingBack.has(key)) throw new ApiError(409, 'busy', 'This branch is already being checked for deletion.');
        rollingBack.add(key);
        try { return json(res, 200, await rollback({ gh, ref, token, record, audit })); }
        finally { rollingBack.delete(key); }
      }
      if (route.startsWith('/api/') || route.startsWith('/auth/')) throw new ApiError(404, 'not-found', 'Endpoint not found.');
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new ApiError(405, 'method', 'Method not allowed.');
      const allowed = ['/', '/index.html', '/styles.css', '/app.js', '/github.js', '/scene.js'];
      if (!allowed.includes(route) && !/^\/assets\/[a-zA-Z0-9_./-]+$/.test(route)) throw new ApiError(404, 'not-found', 'File not found.');
      const file = path.resolve(staticRoot, '.' + (route === '/' ? '/index.html' : route));
      if (!file.startsWith(staticRoot + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new ApiError(404, 'not-found', 'File not found.');
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg' };
      let content = await fs.promises.readFile(file);
      if (file.endsWith('index.html')) content = Buffer.from(content.toString().replace('</head>', '<meta name="orbithub-api" content="enabled" /></head>'));
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (res.destroyed) return;
      if (error.code === 'auth' && error.status === 401 && error.details?.source === 'github' && !req.headers.authorization) {
        const current = session(req);
        if (current) clearSession(current.id);
      }
      const status = error.status || (error instanceof engine.OrbitError
        ? ({ 'rate-limit': 429, 'not-found': 404, forbidden: 403, auth: 401, empty: 409, input: 400, aborted: 504, timeout: 504, busy: 503 }[error.code] || 502) : 500);
      const code = error.code || 'internal';
      const message = error instanceof ApiError || error instanceof engine.OrbitError ? error.message : 'The request could not be completed.';
      if (!res.headersSent) json(res, status, { error: { code, message,
        ...((error instanceof ApiError || error instanceof engine.OrbitError) && error.details ? { details: error.details } : {}) } });
      else res.end();
    }
  });
  server.beginDrain = () => { draining = true; };
  return server;
}
if (require.main === module) {
  const port = Number(process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Configure a valid listening port.');
    process.exit(1);
  }
  const auditPath = process.env.ORBITHUB_AUDIT_PATH || path.join(ROOT, '.orbithub', 'audit.jsonl');
  const lock = path.resolve(auditPath + '.lock');
  let fd;
  try {
    fs.mkdirSync(path.dirname(lock), { recursive: true, mode: 0o700 });
    fd = fs.openSync(lock, 'wx', 0o600);
    fs.writeFileSync(fd, String(process.pid));
  } catch {
    console.error('Cannot acquire the audit storage lock. Check storage permissions and ensure only one OrbitHub instance uses it.');
    process.exit(1);
  }
  const release = () => { try { fs.closeSync(fd); fs.unlinkSync(lock); } catch { /* operator can recover a stale lock */ } };
  process.once('exit', release);
  let server;
  try { server = createApp(); }
  catch { console.error('OrbitHub configuration is invalid. Check the origin and live-test settings.'); process.exit(1); }
  server.on('error', () => { console.error('OrbitHub could not start its HTTP listener. Check the host and port.'); process.exit(1); });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    server.beginDrain();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10000).unref();
  });
  server.listen(port, process.env.HOST || '127.0.0.1', () => console.log('OrbitHub listening on ' + (process.env.ORBITHUB_ORIGIN || 'http://localhost:' + port)));
}
module.exports = { createApp };
