/* ==========================================================================
   OrbitHub — GitHub signal engine
   Shared read-only scanning, health scoring, findings and local fix drafts.
   Optional browser tokens live in sessionStorage.
   ========================================================================== */
(function () {
  'use strict';

  const API = 'https://api.github.com';
  const TOKEN_KEY = 'orbithub.token';
  const REQUEST_TIMEOUT = 20000;

  const LANG_COLORS = {
    TypeScript: '#3178C6', JavaScript: '#F1E05A', HTML: '#E34C26', CSS: '#563D7C',
    SCSS: '#C6538C', Python: '#3572A5', Java: '#B07219', 'C++': '#F34B7D',
    C: '#555555', 'C#': '#178600', Go: '#00ADD8', Rust: '#DEA584', Ruby: '#701516',
    PHP: '#4F5D95', Shell: '#89E051', Swift: '#F05138', Kotlin: '#A97BFF',
    Dart: '#00B4AB', Vue: '#41B883', Svelte: '#FF3E00', 'Jupyter Notebook': '#DA5B0B',
    MDX: '#FCB32C', Astro: '#FF5A03', Lua: '#000080', Perl: '#0298C3', R: '#198CE7',
    Scala: '#C22D40', Elixir: '#6E4A7E', Haskell: '#5E5086', 'Objective-C': '#438EFF',
    PowerShell: '#012456', Dockerfile: '#384D54', Makefile: '#427819', Nix: '#7E7EFF',
    Zig: '#EC915C', Solidity: '#AA6746', TeX: '#3D6117', GDScript: '#355570',
  };

  const SEVERITY_RANK = { high: 0, med: 1, low: 2, info: 3 };

  class OrbitError extends Error {
    constructor(code, message, extra) {
      super(message);
      this.name = 'OrbitError';
      this.code = code;
      Object.assign(this, extra || {});
    }
  }

  let rateLimit = { limit: null, remaining: null, reset: null };

  function getToken() {
    try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (err) { return ''; }
  }
  function setToken(token) {
    rateLimit = { limit: null, remaining: null, reset: null };
    try { sessionStorage.setItem(TOKEN_KEY, token.trim()); } catch (err) { /* ignore */ }
  }
  function removeToken() {
    rateLimit = { limit: null, remaining: null, reset: null };
    try { sessionStorage.removeItem(TOKEN_KEY); } catch (err) { /* ignore */ }
  }

  function readRateLimit(headers, target) {
    const remaining = headers.get('x-ratelimit-remaining');
    const limit = headers.get('x-ratelimit-limit');
    const reset = headers.get('x-ratelimit-reset');
    const number = value => value !== null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
    target.remaining = number(remaining);
    target.limit = number(limit);
    const seconds = number(reset);
    target.reset = seconds !== null && Number.isSafeInteger(seconds * 1000) ? seconds * 1000 : null;
  }

  async function githubResponseError(response, authenticated = false, authSource = 'anonymous') {
    const status = response.status;
    const headers = response.headers;
    const integer = value => value !== null && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null;
    const remaining = integer(headers.get('x-ratelimit-remaining'));
    const reset = integer(headers.get('x-ratelimit-reset'));
    const retry = headers.get('retry-after');
    const retrySeconds = integer(retry) ?? (retry && Number.isFinite(Date.parse(retry))
      ? Math.max(0, Math.ceil((Date.parse(retry) - Date.now()) / 1000)) : null);
    const resource = headers.get('x-ratelimit-resource');
    const details = { source: 'github', authenticated, authSource, limit: integer(headers.get('x-ratelimit-limit')),
      remaining, used: integer(headers.get('x-ratelimit-used')), resetAt: reset !== null && Number.isSafeInteger(reset * 1000) && reset * 1000 <= 8640000000000000 ? reset * 1000 : null,
      resource: resource && /^[a-z_]{1,40}$/.test(resource) ? resource : null, retryAfter: retrySeconds };
    if (status === 401) {
      const message = authSource === 'browser-token' || authSource === 'token'
        ? 'GitHub rejected the token. Update or remove the read-only token.'
        : authSource === 'session' ? 'GitHub rejected the session. Sign in again.'
          : 'GitHub rejected the request credentials. Check the server configuration.';
      return new OrbitError('auth', message, { details });
    }
    if (status === 404) return new OrbitError('not-found', 'Repository not found or inaccessible. Check the public repository URL.', { details });
    if (status === 403 || status === 429) {
      let message = '';
      try { const body = await response.clone().json(); if (typeof body.message === 'string') message = body.message.slice(0, 500); } catch { /* no usable error body */ }
      const kind = remaining === 0 ? 'primary' : retrySeconds !== null || /secondary rate limit|abuse detection/i.test(message)
        ? 'secondary' : /api rate limit exceeded/i.test(message) ? 'primary' : status === 429 ? 'unknown' : null;
      if (kind) {
        const tokenHelpful = kind === 'primary' && !authenticated;
        let text = kind === 'primary' ? 'GitHub primary rate limit exhausted.' : kind === 'secondary'
          ? 'GitHub secondary rate limit reached.' : 'GitHub returned a rate limit without identifying its type.';
        if (kind === 'primary' && details.resetAt) text += ' Reset at ' + new Date(details.resetAt).toISOString() + '.';
        if (retrySeconds !== null) text += ' Retry after ' + retrySeconds + ' seconds.';
        text += authenticated ? ' The request was authenticated.' : ' The request was unauthenticated.';
        if (tokenHelpful) text += ' A read-only token can use a separate authenticated quota.';
        return new OrbitError('rate-limit', text, { details: { ...details, kind, tokenHelpful } });
      }
      return new OrbitError('forbidden', 'GitHub denied access. Check repository visibility and permissions.', { details });
    }
    if (status === 451) return new OrbitError('unavailable', 'This repository is unavailable for legal reasons.', { details });
    if (status === 409) return new OrbitError('empty', 'This repository has no readable commits yet.', { details });
    return new OrbitError('api', 'GitHub returned an unexpected response (' + status + ').', { details });
  }

  async function gh(path, options) {
    const opts = options || {};
    const headers = {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    };
    const context = opts.context || {};
    const token = context.token;
    if (token) headers.Authorization = `Bearer ${token}`;

    let res;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    const cancel = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', cancel, { once: true });
    }
    try {
      res = await (context.fetcher || fetch)(API + path, { headers, redirect: 'error', signal: controller.signal });

    const currentLimit = { limit: null, remaining: null, reset: null };
    readRateLimit(res.headers, currentLimit);
    if (context.rateLimit) {
      for (const [key, value] of Object.entries(currentLimit)) if (value !== null) context.rateLimit[key] = value;
    }

    if (res.status === 404 && opts.allow404) return null;
    if (!res.ok) throw await githubResponseError(res, Boolean(token), context.authSource || (token ? 'token' : 'anonymous'));
    return await res.json();
    } catch (err) {
      if (err instanceof OrbitError || err?.details?.source === 'application') throw err;
      if (controller.signal.aborted || err?.name === 'AbortError' || err?.name === 'TimeoutError') {
        throw new OrbitError(opts.signal?.aborted ? 'aborted' : 'timeout',
          opts.signal?.aborted ? 'The scan was cancelled.' : 'GitHub did not respond in time. Try again.');
      }
      throw new OrbitError('network', 'Could not reach api.github.com. Check your connection and try again.');
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', cancel);
    }
  }

  function parseRepoInput(value) {
    const input = String(value || '').trim();
    if (!input) throw new OrbitError('input', 'Paste a public GitHub repository URL or owner/repo.');
    if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) {
      let url;
      try { url = new URL(input); } catch { throw new OrbitError('input', 'Invalid GitHub URL.'); }
      if (!['https:', 'http:'].includes(url.protocol) || !['github.com', 'www.github.com'].includes(url.hostname.toLowerCase()) ||
          url.username || url.password || url.port) throw new OrbitError('input', 'Use a github.com repository URL.');
    }

    let cleaned = input
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/^github\.com\//i, '')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '')
      .replace(/\.git$/i, '');

    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length < 2) throw new OrbitError('input', 'That does not look like a repository. Try owner/repo or a github.com URL.');
    const owner = parts[0];
    const repo = parts[1];
    const valid = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner) &&
      /^[A-Za-z0-9._-]{1,100}$/.test(repo) && repo !== '.' && repo !== '..';
    if (!valid) throw new OrbitError('input', 'That repository name contains characters GitHub does not allow.');
    return { owner, repo, fullName: `${owner}/${repo}` };
  }

  function safe(promise, fallback) {
    return promise.catch((err) => {
      if (err?.code === 'not-found') return fallback;
      throw err;
    });
  }

  function decodeBase64(value) {
    const clean = String(value || '').replace(/\s/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function daysBetween(a, b) {
    return Math.max(0, Math.floor((b - a) / 86400000));
  }

  function formatNumber(value) {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    if (value >= 1000000) return (value / 1000000).toFixed(1).replace(/\.0$/, '') + 'm';
    if (value >= 1000) return (value / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(value);
  }

  function timeAgo(iso) {
    if (!iso) return 'unknown';
    const days = daysBetween(new Date(iso).getTime(), Date.now());
    if (days === 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 30) return `${days}d ago`;
    if (days < 365) return `${Math.floor(days / 30)}mo ago`;
    return `${Math.floor(days / 365)}y ago`;
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 KB';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1048576) return Math.round(bytes / 1024) + ' KB';
    return (bytes / 1048576).toFixed(1) + ' MB';
  }

  function normalizeRepo(raw) {
    if (!raw || typeof raw.owner?.login !== 'string' || typeof raw.name !== 'string' ||
        typeof raw.full_name !== 'string' || typeof raw.html_url !== 'string') {
      throw new OrbitError('api', 'GitHub returned an invalid repository response.');
    }
    return {
      owner: raw.owner.login,
      ownerType: raw.owner.type,
      name: raw.name,
      fullName: raw.full_name,
      url: 'https://github.com/' + encodeURIComponent(raw.owner.login) + '/' + encodeURIComponent(raw.name),
      description: redactText(raw.description),
      homepage: redactText(raw.homepage).replace(/([?&](?:token|key|secret|password|signature|auth)=)[^&#]*/gi, '$1[redacted]'),
      stars: raw.stargazers_count || 0,
      forks: raw.forks_count || 0,
      watchers: raw.subscribers_count || raw.watchers_count || 0,
      openIssues: raw.open_issues_count || 0,
      size: raw.size || 0,
      defaultBranch: raw.default_branch || 'main',
      license: raw.license ? (raw.license.spdx_id || raw.license.name) : null,
      licenseName: raw.license ? (raw.license.name || raw.license.spdx_id) : null,
      topics: Array.isArray(raw.topics) ? raw.topics.map(redactText) : [],
      archived: Boolean(raw.archived),
      private: Boolean(raw.private),
      createdAt: raw.created_at,
      pushedAt: raw.pushed_at,
      updatedAt: raw.updated_at,
      language: raw.language || null,
      avatar: safeAvatar(raw.owner.avatar_url),
    };
  }

  function safeAvatar(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === 'avatars.githubusercontent.com' && !url.port ? url.href : '';
    } catch { return ''; }
  }

  function normalizeOwner(raw, fallback) {
    if (!raw) return fallback;
    return {
      login: raw.login,
      name: redactText(raw.name || raw.login),
      avatar: safeAvatar(raw.avatar_url),
      bio: redactText(raw.bio),
      company: redactText(raw.company),
      location: redactText(raw.location),
      blog: redactText(raw.blog),
      followers: raw.followers || 0,
      following: raw.following || 0,
      publicRepos: raw.public_repos || 0,
      createdAt: raw.created_at,
    };
  }

  function normalizeLanguages(raw) {
    const entries = Object.entries(raw || {}).filter(([, bytes]) => bytes > 0);
    const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0) || 1;
    return entries
      .map(([name, bytes]) => ({
        name,
        bytes,
        percent: Math.round((bytes / total) * 1000) / 10,
        color: LANG_COLORS[name] || '#909692',
      }))
      .sort((a, b) => b.bytes - a.bytes);
  }

  function normalizeFiles(raw) {
    return (Array.isArray(raw) ? raw : []).map((entry) => ({
      name: entry.name,
      path: entry.path,
      type: entry.type,
      size: entry.size || 0,
    }));
  }

  function readmeInfo(raw) {
    if (!raw) return { found: false, name: '', size: 0, content: '', url: '' };
    if (!raw.content || raw.size > 1048576 || raw.content.length > 1500000)
      return { found: true, name: redactText(raw.name || 'README.md'), size: raw.size || 0, content: '', url: '', scanComplete: false };
    let content = '';
    try { content = decodeBase64(raw.content); } catch (err) { content = ''; }
    return {
      found: true,
      name: redactText(raw.name || 'README.md'),
      size: raw.size || content.length,
      content,
      url: '',
      scanComplete: Boolean(content),
    };
  }

  function buildActivity(repo, commits, weeklyTotals) {
    const now = Date.now();
    let weekly = new Array(12).fill(0);
    const dayCounts = new Array(84).fill(0);

    if (Array.isArray(weeklyTotals) && weeklyTotals.length === 12) {
      weekly = weeklyTotals.slice();
      weekly.forEach((total, weekIndex) => {
        const base = Math.floor(total / 7);
        const extra = total % 7;
        const pattern = [3, 5, 1, 6, 0, 4, 2];
        for (let d = 0; d < 7; d += 1) {
          const count = base + (pattern[d] < extra ? 1 : 0);
          dayCounts[weekIndex * 7 + d] = count;
        }
      });
    } else {
      (Array.isArray(commits) ? commits : []).forEach((commit) => {
        const date = new Date(commit.commit && commit.commit.author ? commit.commit.author.date : commit.created_at);
        if (Number.isNaN(date.getTime())) return;
        const daysAgo = daysBetween(date.getTime(), now);
        if (daysAgo > 83) return;
        const weekIndex = 11 - Math.floor(daysAgo / 7);
        const dayIndex = 83 - daysAgo;
        if (weekIndex >= 0 && weekIndex < 12) weekly[weekIndex] += 1;
        if (dayIndex >= 0 && dayIndex < 84) dayCounts[dayIndex] += 1;
      });
    }

    const last4 = weekly.slice(8).reduce((a, b) => a + b, 0);
    const prev4 = weekly.slice(4, 8).reduce((a, b) => a + b, 0);
    const momentum = prev4 === 0 ? (last4 > 0 ? 100 : 0) : Math.round(((last4 - prev4) / prev4) * 100);

    const heatmap = dayCounts.map((count) => {
      if (!count) return 0;
      if (count <= 2) return 1;
      if (count <= 5) return 2;
      if (count <= 9) return 3;
      return 4;
    });

    const lastPush = repo.pushedAt ? new Date(repo.pushedAt).getTime() : null;
    return {
      weekly,
      heatmap,
      last4,
      prev4,
      momentum,
      last12: weekly.reduce((a, b) => a + b, 0),
      daysSincePush: lastPush ? daysBetween(lastPush, now) : null,
      lastPush,
      truncated: Array.isArray(commits) && commits.length >= 100,
    };
  }

  function shannonEntropy(value) {
    if (!value.length) return 0;
    const counts = new Map();
    for (const char of value) counts.set(char, (counts.get(char) || 0) + 1);
    return [...counts.values()].reduce((sum, count) => {
      const p = count / value.length;
      return sum - p * Math.log2(p);
    }, 0);
  }

  const credentialPatterns = [
      ['AWS access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
      ['GitHub token', /(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{20,})/],
      ['private key', /-----BEGIN (?:(?:RSA|EC|OPENSSH|DSA|ENCRYPTED|PGP) )?PRIVATE KEY(?: BLOCK)?-----/],
      ['Stripe secret key', /(?:sk|rk)_live_[0-9A-Za-z]{16,}/],
      ['OpenAI API key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/],
      ['Slack token', /(?:xox[baprs]|xapp)-[0-9A-Za-z-]{10,}/],
      ['Google API key', /AIza[0-9A-Za-z_-]{30,}/],
      ['GitLab token', /glpat-[A-Za-z0-9_-]{20,}/],
      ['SendGrid key', /SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}/],
      ['API bearer token', /Bearer\s+[A-Za-z0-9._~+\/-]{20,}/i],
      ['database credential', /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s/:]+:[^\s/@]+@[^\s/]+/i],
      ['JWT', /\beyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{8,}\b/],
      ['generic API secret', /(?<![\w-])["']?(?:api[_-]?key|(?:aws[_-]?)?secret(?:[_-]?access[_-]?key)?|token|password)["']?\s*[:=]\s*['"](?!example|replace|your[_-])[A-Za-z0-9_./+=-]{12,}['"]/i],
  ];
  function redactText(value) {
    let text = String(value || '');
    for (const [, pattern] of credentialPatterns) {
      const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
      text = text.replace(new RegExp(pattern.source, flags), '[redacted]');
    }
    return text;
  }
  function scanTextForSecrets(readme, files) {
    const hits = [];
    const text = readme.content || '';
    const patterns = credentialPatterns;
    patterns.forEach(([label, regex]) => {
      regex.lastIndex = 0;
      if (regex.test(text)) hits.push(label);
    });

    const assignments = /(?<![\w-])["']?(?:password|secret|token|api[_-]?key)["']?\s*[:=]\s*['"]?([A-Za-z0-9_./+=-]{20,})/gi;
    for (const match of text.matchAll(assignments)) {
      if (!/^(?:process\.env\.|\$\{|example|replace|your[_-])/i.test(match[1]) && shannonEntropy(match[1]) >= 3.5) {
        hits.push('high-entropy credential-like assignment (review for false positives)');
        break;
      }
    }
    const risky = files.filter(file => file.type === 'file' && /^(\.env(?:\.|$)|id_(?:rsa|dsa|ecdsa|ed25519)$|secrets?\.(json|ya?ml|txt)$|credentials\.(json|ya?ml)$|\.npmrc$|\.pypirc$|kubeconfig$|service-account\.json$)|\.(pem|key|p12|pfx|jks|keystore)$/i.test(file.name) && !/\.(example|sample|template|dist)$/i.test(file.name));
    risky.forEach(file => hits.push(redactText(file.name) + ' at the root'));
    return hits;
  }

  function buildChecks(ctx) {
    const docs = [];
    const activity = [];
    const risk = [];
    const community = [];

    const add = (list, check) => list.push(Object.assign({ earned: 0, weight: 0 }, check));
    const full = (check) => Object.assign(check, { earned: check.weight });
    const none = (check) => Object.assign(check, { earned: 0 });

    // Documentation
    add(docs, full({
      key: 'readme', weight: 40,
      label: 'README found',
      detail: ctx.readme.found ? `${ctx.readme.name} · ${formatBytes(ctx.readme.size)}` : 'No README at the repository root.',
      finding: ctx.readme.found ? null : {
        key: 'readme', severity: 'high', title: 'README.md is missing',
        detail: 'A visitor cannot tell what this project does or how to run it. Start with a short purpose, setup steps, and a usage example.',
      },
    }));
    if (!ctx.readme.found) add(docs, none({ key: 'readme-depth', weight: 20, label: 'README depth', detail: 'Skipped — no README to read.' }));
    else add(docs, ctx.readme.content.trim().length >= 700 ? full({
      key: 'readme-depth', weight: 20, label: 'README depth',
      detail: `${formatNumber(ctx.readme.content.trim().length)} characters of context.`,
    }) : none({
      key: 'readme-depth', weight: 20, label: 'README depth', detail: 'Under 700 characters. Add context, screenshots, and structure.',
      finding: { key: 'readme', severity: 'med', title: 'README is too thin', detail: 'The README is under 700 characters. Add what the project is, why it exists, and how to use it.' },
    }));
    const hasSetup = /(getting started|installation|install|setup|quick ?start|development)/i.test(ctx.readme.content);
    add(docs, ctx.readme.found && hasSetup ? full({
      key: 'readme-setup', weight: 15, label: 'Setup instructions', detail: 'A stranger can find the install steps.',
    }) : none({
      key: 'readme-setup', weight: 15, label: 'Setup instructions', detail: ctx.readme.found ? 'No install or getting-started section.' : 'No README to hold setup steps.',
      finding: ctx.readme.found ? { key: 'readme', severity: 'med', title: 'README has no setup path', detail: 'There is no installation or getting-started section, so a new visitor cannot run the project.' } : null,
    }));
    const hasUsage = /(usage|how to use|example|screenshots?|demo)/i.test(ctx.readme.content);
    add(docs, ctx.readme.found && hasUsage ? full({
      key: 'readme-usage', weight: 10, label: 'Usage or example', detail: 'The README shows the project in use.',
    }) : none({
      key: 'readme-usage', weight: 10, label: 'Usage or example', detail: ctx.readme.found ? 'No usage section or example.' : 'No README to show usage.',
      finding: ctx.readme.found ? { key: 'readme', severity: 'low', title: 'README has no usage example', detail: 'Add a short usage section or a screenshot so the work is legible at a glance.' } : null,
    }));
    add(docs, ctx.docs.license ? full({
      key: 'license', weight: 15, label: 'License file', detail: ctx.repo.licenseName || 'License detected.',
    }) : none({
      key: 'license', weight: 15, label: 'License file', detail: 'No license at the repository root.',
      finding: { key: 'license', severity: 'high', title: 'No license means no safe reuse', detail: 'Without a LICENSE file, others cannot confidently use, share, or contribute to the work.' },
    }));

    // Activity
    const days = ctx.activity.daysSincePush;
    add(activity, days !== null && days <= 30 ? full({
      key: 'pushed-30', weight: 35, label: 'Pushed within 30 days', detail: days === 0 ? 'Pushed today.' : `Last push ${days} day${days === 1 ? '' : 's'} ago.`,
    }) : none({
      key: 'pushed-30', weight: 35, label: 'Pushed within 30 days', detail: days === null ? 'No push date available.' : `Last push ${days} days ago.`,
      finding: { key: 'activity', severity: 'med', title: 'The repository looks inactive', detail: 'No push in the last 30 days. A short maintenance note or a fresh commit makes the project easier to trust.' },
    }));
    add(activity, days !== null && days <= 7 ? full({
      key: 'pushed-7', weight: 15, label: 'Pushed within 7 days', detail: 'Recent momentum is visible.',
    }) : none({ key: 'pushed-7', weight: 15, label: 'Pushed within 7 days', detail: 'No push in the last week.' }));
    add(activity, ctx.activity.last4 >= 4 ? full({
      key: 'commits-4w', weight: 30, label: 'Commits in the last 4 weeks', detail: `${ctx.activity.last4} commits in the last 4 weeks.`,
    }) : none({
      key: 'commits-4w', weight: 30, label: 'Commits in the last 4 weeks', detail: `${ctx.activity.last4} commit${ctx.activity.last4 === 1 ? '' : 's'} in the last 4 weeks.`,
    }));
    add(activity, ctx.activity.last12 >= 20 ? full({
      key: 'commits-12w', weight: 20, label: 'Commits in the last 12 weeks', detail: `${ctx.activity.last12} commits in the last 12 weeks.`,
    }) : none({ key: 'commits-12w', weight: 20, label: 'Commits in the last 12 weeks', detail: `${ctx.activity.last12} commits in the last 12 weeks.` }));

    // Risk
    add(risk, ctx.docs.license ? full({
      key: 'license', weight: 20, label: 'Reuse is legally clear', detail: 'A license is present.',
    }) : none({
      key: 'license', weight: 20, label: 'Reuse is legally clear', detail: 'No license detected at the root.',
      finding: { key: 'license', severity: 'high', title: 'No license means no safe reuse', detail: 'Without a LICENSE file, others cannot confidently use, share, or contribute to the work.' },
    }));
    add(risk, ctx.docs.gitignore ? full({
      key: 'gitignore', weight: 20, label: '.gitignore protects the repo', detail: 'Common local and secret files are ignored.',
    }) : none({
      key: 'gitignore', weight: 20, label: '.gitignore protects the repo', detail: 'No .gitignore at the root.',
      finding: { key: 'gitignore', severity: 'med', title: '.gitignore is missing', detail: 'Without a .gitignore, dependency folders, build output, and local env files can slip into commits.' },
    }));
    add(risk, ctx.docs.security ? full({
      key: 'security', weight: 10, label: 'Security policy', detail: 'A SECURITY.md is present.',
    }) : none({
      key: 'security', weight: 10, label: 'Security policy', detail: 'No SECURITY.md at the root.',
      finding: { key: 'security', severity: 'low', title: 'No security reporting path', detail: 'A SECURITY.md tells people how to report a vulnerability privately instead of opening a public issue.' },
    }));
    add(risk, ctx.readme.scanComplete === false ? none({
      key: 'secrets', weight: 35, label: 'Secret scan coverage', detail: 'README content was unavailable or exceeded the scan limit.',
      finding: { key: 'scan-coverage', severity: 'med', title: 'Secret scan incomplete',
        detail: 'Review the README manually. OrbitHub could not scan its full contents.' },
    }) : ctx.secrets.length === 0 ? full({
      key: 'secrets', weight: 35, label: 'No obvious secrets', detail: 'Root text and filenames look clean.',
    }) : none({
      key: 'secrets', weight: 35, label: 'No obvious secrets', detail: `Potential exposure: ${ctx.secrets.join(', ')}.`,
      finding: { key: 'secrets', severity: 'high', title: 'Potential secret exposure', detail: `Possible credentials found: ${ctx.secrets.join(', ')}. Rotate anything real and remove it from history before sharing the repository.` },
    }));
    add(risk, !ctx.repo.archived ? full({
      key: 'archived', weight: 15, label: 'Repository is active', detail: 'Not archived.',
    }) : none({
      key: 'archived', weight: 15, label: 'Repository is active', detail: 'This repository is archived.',
      finding: { key: 'archived', severity: 'med', title: 'Repository is archived', detail: 'Archived repositories are read-only. Unarchive it if the work is still maintained, or say so clearly in the README.' },
    }));

    // Community
    add(community, ctx.repo.description.length >= 20 ? full({
      key: 'description', weight: 25, label: 'Description', detail: 'A clear one-line description.',
    }) : none({
      key: 'description', weight: 25, label: 'Description', detail: ctx.repo.description ? 'Description is very short.' : 'No description.',
      finding: { key: 'description', severity: 'low', title: 'Repository description is missing', detail: 'Add a one-line description so the repository is understandable in search, profiles, and link previews.' },
    }));
    add(community, ctx.repo.topics.length >= 3 ? full({
      key: 'topics', weight: 15, label: 'Topics', detail: `${ctx.repo.topics.length} topics help people find it.`,
    }) : none({
      key: 'topics', weight: 15, label: 'Topics', detail: ctx.repo.topics.length ? `${ctx.repo.topics.length} topic${ctx.repo.topics.length === 1 ? '' : 's'} — add a few more.` : 'No topics.',
      finding: { key: 'topics', severity: 'low', title: 'Topics are missing', detail: 'Add three to six topics (for example: typescript, portfolio, design-system) so the work is discoverable.' },
    }));
    add(community, ctx.repo.homepage ? full({
      key: 'homepage', weight: 15, label: 'Homepage', detail: 'A live link is attached.',
    }) : none({
      key: 'homepage', weight: 15, label: 'Homepage', detail: 'No homepage link.',
      finding: { key: 'homepage', severity: 'low', title: 'No live link', detail: 'Attach a homepage or demo URL so a reviewer can see the project running.' },
    }));
    add(community, (ctx.docs.contributing || ctx.docs.codeOfConduct) ? full({
      key: 'contributing', weight: 15, label: 'Contribution path', detail: 'Contributing or code-of-conduct guidance is present.',
    }) : none({
      key: 'contributing', weight: 15, label: 'Contribution path', detail: 'No CONTRIBUTING.md or CODE_OF_CONDUCT.md at the root.',
      finding: { key: 'contributing', severity: 'low', title: 'No contribution guide', detail: 'Add a short CONTRIBUTING.md with setup, branch, and review expectations so collaboration is easier.' },
    }));
    add(community, ctx.docs.license ? full({
      key: 'license', weight: 15, label: 'License', detail: 'The license is visible.',
    }) : none({
      key: 'license', weight: 15, label: 'License', detail: 'No license detected.',
      finding: { key: 'license', severity: 'high', title: 'No license means no safe reuse', detail: 'Without a LICENSE file, others cannot confidently use, share, or contribute to the work.' },
    }));
    add(community, ctx.releases.length > 0 ? full({
      key: 'releases', weight: 10, label: 'Published release', detail: 'At least one release is published.',
    }) : none({
      key: 'releases', weight: 10, label: 'Published release', detail: 'No releases published.',
      finding: { key: 'releases', severity: 'low', title: 'No published release', detail: 'Publish a tagged release so the project has a stable reference point and a clear changelog.' },
    }));

    return { docs, activity, risk, community };
  }

  function scoreChecks(checks) {
    const total = checks.reduce((sum, check) => sum + check.weight, 0) || 1;
    const earned = checks.reduce((sum, check) => sum + check.earned, 0);
    return Math.round((earned / total) * 100);
  }

  function checkStatus(check) {
    if (check.earned >= check.weight) return 'good';
    if (check.earned > 0) return 'warn';
    return 'bad';
  }

  function verdictFor(score) {
    if (score >= 85) return 'Excellent signal';
    if (score >= 70) return 'Good foundation';
    if (score >= 50) return 'Needs attention';
    return 'High friction';
  }

  function buildReport(raw) {
    const repo = raw.repo;
    const activity = buildActivity(repo, raw.commits, raw.weeklyTotals);
    const files = raw.files || [];
    const rootNames = new Set(files.filter(file => file.type === 'file').map((file) => file.name.toLowerCase()));
    const readme = raw.readme || { found: false, name: '', size: 0, content: '' };
    const docs = {
      readme: readme.found,
      license: Boolean(repo.license) || [...rootNames].some((name) => /^(license|copying)(\.|$)/.test(name)),
      gitignore: rootNames.has('.gitignore'),
      security: rootNames.has('security.md'),
      contributing: rootNames.has('contributing.md'),
      codeOfConduct: rootNames.has('code_of_conduct.md') || rootNames.has('code-of-conduct.md'),
    };
    const secrets = [...new Set([...scanTextForSecrets(readme, files), ...(raw.metadataSecrets || [])])];
    // Scoring needs only release presence. Keep release bodies and author data out of reports.
    const releases = Array.isArray(raw.releases) ? raw.releases.slice(0, 1).map(() => ({ published: true })) : [];

    const ctx = { repo, readme, docs, activity, secrets, releases };
    const groups = buildChecks(ctx);
    const metricMeta = [
      ['docs', 'Documentation', 'book'],
      ['activity', 'Activity', 'pulse'],
      ['risk', 'Risk', 'shield-check'],
      ['community', 'Community', 'people'],
    ];
    const metrics = metricMeta.map(([key, label, icon]) => ({
      key, label, icon, score: scoreChecks(groups[key]), checks: groups[key].map((check) => ({
        key: check.key, label: check.label, detail: check.detail, weight: check.weight, earned: check.earned, status: checkStatus(check),
      })),
    }));

    const score = Math.round(
      metrics[0].score * 0.30 + metrics[1].score * 0.30 + metrics[2].score * 0.25 + metrics[3].score * 0.15
    );

    const seen = new Set();
    const findings = [];
    groups.docs.concat(groups.activity, groups.risk, groups.community).forEach((check) => {
      if (!check.finding || check.earned >= check.weight) return;
      if (seen.has(check.finding.key)) return;
      seen.add(check.finding.key);
      findings.push(Object.assign({}, check.finding, {
        metric: check.key,
        fixId: ['readme', 'license', 'gitignore', 'security', 'contributing'].includes(check.finding.key) ? check.finding.key : null,
      }));
    });
    const largeFiles = files.filter(file => file.type === 'file' && file.size > 1024 * 1024);
    if (largeFiles.length) {
      findings.push({ key: 'large-files', metric: 'risk', severity: 'med', title: 'Large files at the root',
        detail: `${largeFiles.length} root file(s) exceed 1 MiB. Review whether Git LFS or a separate distribution is appropriate.`,
        fixId: null });
    }
    findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

    const report = {
      mode: raw.demo ? 'demo' : 'live',
      scannedAt: new Date().toISOString(),
      repo,
      owner: raw.owner || { login: repo.owner, name: repo.owner, avatar: repo.avatar },
      languages: raw.languages || [],
      files: files.map(file => ({ ...file, name: redactText(file.name), path: redactText(file.path) })),
      readme,
      docs,
      activity,
      releases,
      secrets,
      metrics,
      score,
      verdict: verdictFor(score),
      findings,
      weekly: activity.weekly,
      rateLimit: Object.assign({}, raw.rateLimit || {}),
    };
    report.fixes = buildFixes(report);
    // Keep README contents and detected credentials out of returned reports.
    if (readme.scanComplete === false || scanTextForSecrets(readme, []).length) {
      report.fixes = report.fixes.filter(fix => fix.id !== 'readme');
    }
    report.readme = { ...readme, content: '' };
    return report;
  }

  function getPackageHint(report) {
    const names = new Set(report.files.map((file) => file.name.toLowerCase()));
    if (names.has('package.json')) return 'node';
    if (names.has('requirements.txt') || names.has('pyproject.toml')) return 'python';
    if (names.has('pubspec.yaml')) return 'flutter';
    if (names.has('cargo.toml')) return 'rust';
    if (names.has('go.mod')) return 'go';
    if (names.has('composer.json')) return 'php';
    if (names.has('gemfile')) return 'ruby';
    return 'generic';
  }

  function readmeTemplate(report) {
    const name = report.repo.name.replace(/[-_]/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
    const description = report.repo.description || 'A short, clear description of what this project does and who it is for.';
    const hint = getPackageHint(report);
    const setup = {
      node: 'npm install\nnpm run dev',
      python: 'python -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt',
      flutter: 'flutter pub get\nflutter run',
      rust: 'cargo build\ncargo run',
      go: 'go mod download\ngo run .',
      php: 'composer install\nphp -S localhost:8000',
      ruby: 'bundle install\nbin/dev',
      generic: 'Clone the repository, install the dependencies listed in the project, then start it with the command in the project configuration.',
    }[hint];

    return `# ${name}

${description}

## Why this exists

Explain the problem this project solves and the person it is for. Keep it to two or three sentences.

## Features

- Feature one — what it does and why it matters.
- Feature two — the part you are most proud of.
- Feature three — a constraint or design decision.

## Getting started

### Requirements

List the runtime, package manager, and any services needed to run the project locally.

### Install

\`\`\`bash
${setup}
\`\`\`

## Usage

Describe the main flow, then show the smallest useful example.

\`\`\`bash
# replace this with the real command
npm run start
\`\`\`

Add a screenshot or a short recording if the project has a visual interface.

## Project structure

\`\`\`text
.
├── src/          # application code
├── public/       # static assets
└── README.md
\`\`\`

## Contributing

Open an issue before starting significant work. Keep pull requests focused, describe the change, and include a test or a manual verification step.

## License

MIT — see [LICENSE](LICENSE) for details.
`;
  }

  function readmeFix(report) {
    if (!report.readme.found) return readmeTemplate(report);
    const existing = report.readme.content.trim();
    const additions = [];
    if (!/(getting started|installation|install|setup|quick ?start|development)/i.test(existing)) {
      const hint = getPackageHint(report);
      const setup = {
        node: 'npm install\nnpm run dev',
        python: 'python -m venv .venv\nsource .venv/bin/activate\npip install -r requirements.txt',
        flutter: 'flutter pub get\nflutter run',
        rust: 'cargo build\ncargo run',
        go: 'go mod download\ngo run .',
        php: 'composer install\nphp -S localhost:8000',
        ruby: 'bundle install\nbin/dev',
        generic: 'Install the project dependencies, then start the project with its configured command.',
      }[hint];
      additions.push(`## Getting started\n\n\`\`\`bash\n${setup}\n\`\`\``);
    }
    if (!/(usage|how to use|example|screenshots?|demo)/i.test(existing)) {
      additions.push('## Usage\n\nDescribe the main flow in a few lines, then show the smallest useful command or example. Add a screenshot if the project has a visual interface.');
    }
    if (existing.length < 700) {
      additions.push('## Project structure\n\nExplain where the important code lives and why the layout is shaped that way.');
    }
    if (!additions.length) {
      additions.push('## Project structure\n\nAdd a short map of the repository so a new contributor can find the entry point quickly.');
    }
    return `${additions.join('\n\n')}\n`;
  }

  function licenseFix(report) {
    const year = new Date().getFullYear();
    const holder = report.owner.name || report.owner.login || report.repo.owner;
    return `MIT License

Copyright (c) ${year} ${holder}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
  }

  function gitignoreFix(report) {
    const hint = getPackageHint(report);
    const blocks = {
      node: `# Dependencies
node_modules/

# Build output
dist/
build/
.next/
out/
coverage/

# Environment
.env
.env.local
.env.*.local

# Logs
*.log
npm-debug.log*
yarn-debug.log*
pnpm-debug.log*

# Editor and OS
.DS_Store
Thumbs.db
.vscode/
.idea/

# Cache
.cache/
.turbo/`,
      python: `# Byte-compiled files
__pycache__/
*.py[cod]

# Virtual environments
.venv/
venv/
env/

# Distribution
dist/
build/
*.egg-info/

# Environment
.env
.env.*
!.env.example

# Tests and coverage
.pytest_cache/
.coverage
htmlcov/

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      flutter: `# Flutter and Dart
.dart_tool/
.packages
build/
.flutter-plugins
.flutter-plugins-dependencies

# Environment
.env
.env.*
!.env.example

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      rust: `# Rust
/target/
**/*.rs.bk

# Environment
.env
.env.*

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      go: `# Go
/bin/
/dist/
*.test
*.out

# Environment
.env
.env.*

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      php: `# PHP
/vendor/
.phpunit.result.cache
.php-cs-fixer.cache

# Environment
.env
.env.*
!.env.example

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      ruby: `# Ruby
/.bundle/
/vendor/bundle
/log/
/tmp/
*.gem

# Environment
.env
.env.*

# Editor and OS
.DS_Store
.vscode/
.idea/`,
      generic: `# Environment
.env
.env.*
!.env.example

# Build output
dist/
build/
out/
coverage/

# Logs
*.log

# Editor and OS
.DS_Store
Thumbs.db
.vscode/
.idea/`,
    };
    return `# Generated for ${report.repo.fullName} by OrbitHub.\n# Review before committing — adjust paths to match this project.\n\n${blocks[hint]}\n`;
  }

  function securityFix(report) {
    return `# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| Latest release | Yes |
| Older releases | Best effort |

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting on the **Security** tab of this repository. If that is not available, contact the maintainer directly and include:

- A short description of the issue and its impact.
- Steps to reproduce, or a minimal proof of concept.
- The version, commit, or environment where it appears.
- Any suggested remediation.

## What to expect

- Acknowledgement within 3–5 working days.
- A private channel for updates while the issue is investigated.
- Credit in the fix notes if you would like it.

## Scope

This policy covers the code in this repository. It does not cover third-party services, dependencies, or deployments that are not maintained here.
`;
  }

  function contributingFix(report) {
    return `# Contributing to ${report.repo.name}

Thanks for taking the time to improve this project. Keep changes focused and easy to review.

## Before you start

- Open an issue for anything larger than a typo or a small fix.
- Check open issues and pull requests so work is not duplicated.
- Keep the discussion in the issue until the approach is clear.

## Local setup

1. Fork the repository and clone your fork.
2. Follow the setup steps in the README.
3. Create a branch from \`${report.repo.defaultBranch}\`:

\`\`\`bash
git checkout -b feat/short-description
\`\`\`

## Making a change

- Use clear commit messages in the imperative mood.
- Keep pull requests small; one concern per pull request.
- Add or update documentation when behavior changes.
- Include a test or a manual verification step in the pull request.

## Pull request checklist

- [ ] The change is described in the pull request title and body.
- [ ] The project builds and the relevant checks pass.
- [ ] New behavior is covered by a test or a manual step.
- [ ] Screenshots are attached for visual changes.
- [ ] The README is updated if setup or usage changed.

## Review

A maintainer will review as soon as possible. Address feedback in new commits rather than force-pushing over the review history.

By contributing, you agree that your contribution is licensed under the same license as this project.
`;
  }

  function buildFixes(report) {
    const fixes = [];
    const add = (id, title, file, content, why) => {
      fixes.push({ id, title, file, content, why });
    };

    if (!report.readme.found) {
      add('readme', 'Create a complete README', 'README.md', readmeTemplate(report), 'A README is the front door of the repository. This template gives a visitor the purpose, setup path, usage example, and project structure in one pass.');
    } else if (!/(getting started|installation|install|setup|quick ?start|development)/i.test(report.readme.content) || !/(usage|how to use|example|screenshots?|demo)/i.test(report.readme.content) || report.readme.content.trim().length < 700) {
      add('readme', 'Strengthen the README', 'README.md', readmeFix(report), 'This draft contains suggested sections to append to the existing README. Review the commands and content first.');
    }
    if (!report.docs.license) {
      add('license', 'Add an MIT license', 'LICENSE', licenseFix(report), 'A license makes reuse and contribution legally clear. MIT is the simplest permissive option; change it if the project needs different terms.');
    }
    if (!report.docs.gitignore) {
      add('gitignore', 'Add a project .gitignore', '.gitignore', gitignoreFix(report), 'A .gitignore keeps dependencies, build output, editor files, and local environment files out of the repository.');
    }
    if (!report.docs.security) {
      add('security', 'Add a security policy', 'SECURITY.md', securityFix(report), 'A security policy gives researchers a private reporting path instead of forcing them into a public issue.');
    }
    if (!report.docs.contributing && !report.docs.codeOfConduct) {
      add('contributing', 'Add a contribution guide', 'CONTRIBUTING.md', contributingFix(report), 'A short contribution guide sets expectations for setup, branches, review, and pull requests.');
    }
    return fixes;
  }

  async function scanRepo(options) {
    const opts = options || {};
    const { owner, repo } = opts;
    const signal = opts.signal;
    const context = { fetcher: opts.fetch, token: opts.publicOnly ? opts.readToken || '' : getToken(), authSource: opts.authSource,
      rateLimit: { limit: null, remaining: null, reset: null } };
    const request = async (path, options) => {
      if (opts.onRequest) opts.onRequest();
      return gh(path, { ...options, context });
    };
    const repoPath = '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo);
    const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};

    onProgress('Reading repository metadata', 10);
    const rawRepo = await request(repoPath, { signal });
    if (rawRepo.private !== false || (rawRepo.visibility && rawRepo.visibility !== 'public'))
      throw new OrbitError('forbidden', 'Only public repositories can be scanned.');

    onProgress('Reading languages and root files', 28);
    const rawLanguages = await safe(request(repoPath + '/languages', { signal }), {});
    const rawContents = await safe(request(repoPath + '/contents/', { signal, allow404: true }), []);

    onProgress('Reading the last 12 weeks of commits', 48);
    const since = new Date(Date.now() - 84 * 86400000).toISOString();
    const rawCommits = await safe(
      request(repoPath + '/commits?since=' + encodeURIComponent(since) + '&per_page=100&page=1', { signal }),
      []
    );
    let commitPage = rawCommits;
    for (let page = 2; Array.isArray(commitPage) && commitPage.length === 100 && page <= 3; page++) {
      commitPage = await request(repoPath + '/commits?since=' + encodeURIComponent(since) + '&per_page=100&page=' + page, { signal });
      if (!Array.isArray(commitPage)) throw new OrbitError('api', 'GitHub returned an invalid commit page.');
      rawCommits.push(...commitPage);
    }

    onProgress('Reading README and community files', 66);
    const rawReadme = await safe(request(repoPath + '/readme', { signal, allow404: true }), null);
    const rawReleases = await safe(request(repoPath + '/releases?per_page=1', { signal }), []);
    const rawOwner = await safe(request('/users/' + encodeURIComponent(owner), { signal }), null);

    onProgress('Scoring documentation, activity, risk, and community', 84);

    const repoNormalized = normalizeRepo(rawRepo);
    const report = buildReport({
      repo: repoNormalized,
      owner: normalizeOwner(rawOwner, {
        login: repoNormalized.owner,
        name: repoNormalized.owner,
        avatar: repoNormalized.avatar,
        bio: '',
        followers: 0,
        following: 0,
        publicRepos: 0,
      }),
      languages: normalizeLanguages(rawLanguages),
      files: normalizeFiles(rawContents),
      readme: readmeInfo(rawReadme),
      commits: Array.isArray(rawCommits) ? rawCommits : [],
      releases: Array.isArray(rawReleases) ? rawReleases : [],
      metadataSecrets: scanTextForSecrets({ content: [rawRepo.description, rawRepo.homepage].filter(Boolean).join('\n') }, []),
      rateLimit: context.rateLimit,
      demo: false,
    });
    report.activity.truncated = Array.isArray(commitPage) && commitPage.length === 100;
    report.coverage = {
      rootFilesMayBeTruncated: Array.isArray(rawContents) && rawContents.length >= 1000,
      readmeComplete: !rawReadme || report.readme.scanComplete !== false,
    };
    if (opts.publicOnly) report.rateLimit = { limit: null, remaining: null, reset: null };
    if (!opts.publicOnly) rateLimit = { ...context.rateLimit };

    onProgress('Preparing safe fixes and the report', 96);
    return report;
  }

  const DEMO_README = `# Portfolio

A front-end portfolio built with TypeScript, React, and a small design system. It collects selected product work, writing, and experiments in one calm, fast interface.

![Portfolio preview](./docs/preview.png)

## Highlights

- A strict grid and a compact type scale that stay readable on small screens.
- Case studies with the decision, the constraint, and the result.
- Motion that responds to intent, with a reduced-motion path.

## Getting started

\`\`\`bash
npm install
npm run dev
\`\`\`

Open the local URL printed by Vite. The site reads project content from \`src/content\`.

## Project structure

\`\`\`text
src/
├── components/   shared interface pieces
├── content/      case studies and writing
├── styles/       tokens, grid, and layout
└── main.tsx
\`\`\`

## Notes

Built as a personal site, maintained in public. The design system is intentionally small: tokens first, components second.
`;

  function demoReport() {
    const now = Date.now();
    const daysAgo = (days) => new Date(now - days * 86400000).toISOString();
    const demoRepo = {
      owner: { login: 'mohamed', type: 'User', avatar_url: '' },
      name: 'portfolio',
      full_name: 'mohamed/portfolio',
      html_url: 'https://github.com/mohamed/portfolio',
      description: 'Front-end portfolio built with TypeScript, React, and a custom design system.',
      homepage: 'https://mohamed.dev',
      stargazers_count: 128,
      forks_count: 24,
      subscribers_count: 9,
      open_issues_count: 3,
      size: 1840,
      default_branch: 'main',
      license: null,
      topics: ['portfolio', 'typescript', 'design-system'],
      archived: false,
      created_at: daysAgo(620),
      pushed_at: daysAgo(2),
      updated_at: daysAgo(1),
      language: 'TypeScript',
    };
    const files = [
      { name: 'README.md', path: 'README.md', type: 'file', size: 1780 },
      { name: 'package.json', path: 'package.json', type: 'file', size: 920 },
      { name: 'src', path: 'src', type: 'dir', size: 0 },
      { name: 'public', path: 'public', type: 'dir', size: 0 },
      { name: 'docs', path: 'docs', type: 'dir', size: 0 },
      { name: 'index.html', path: 'index.html', type: 'file', size: 640 },
      { name: 'tsconfig.json', path: 'tsconfig.json', type: 'file', size: 520 },
      { name: 'vite.config.ts', path: 'vite.config.ts', type: 'file', size: 380 },
    ];
    const raw = {
      repo: normalizeRepo(demoRepo),
      owner: {
        login: 'mohamed',
        name: 'Mohamed A.',
        avatar: '',
        bio: 'Front-end developer building calm interfaces and clear systems.',
        company: 'Independent',
        location: 'Ramallah, Palestine',
        blog: 'https://mohamed.dev',
        followers: 184,
        following: 92,
        publicRepos: 24,
        createdAt: daysAgo(1400),
      },
      languages: normalizeLanguages({
        TypeScript: 184000,
        CSS: 48000,
        HTML: 22000,
        JavaScript: 14000,
      }),
      files,
      readme: { found: true, name: 'README.md', size: DEMO_README.length, content: DEMO_README },
      weeklyTotals: [10, 10, 11, 11, 8, 8, 9, 9, 9, 10, 10, 11],
      releases: [],
      demo: true,
    };
    return buildReport(raw);
  }

  function buildIdentity(report) {
    const owner = report.owner || {};
    const languages = (report.languages || []).slice(0, 4);
    const topics = (report.repo.topics || []).slice(0, 3);
    const slots = [
      [14, 26], [82, 20], [84, 58], [18, 74], [52, 10], [30, 88], [72, 90], [10, 50],
    ];
    const nodes = [];
    languages.forEach((language, index) => {
      const slot = slots[nodes.length] || slots[index];
      nodes.push({
        label: language.name,
        value: `${Math.round(language.percent)}%`,
        color: language.color,
        x: slot[0],
        y: slot[1],
        delay: index * 70,
      });
    });
    topics.forEach((topic, index) => {
      const slot = slots[nodes.length] || [50, 50];
      nodes.push({
        label: '#' + topic,
        value: 'topic',
        color: index % 2 ? '#C8B6EC' : '#0FBF3E',
        x: slot[0],
        y: slot[1],
        delay: (languages.length + index) * 70,
      });
    });

    const top = languages[0];
    const initials = String(owner.name || owner.login || report.repo.owner)
      .split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase();

    const cue = top && top.name === 'TypeScript'
      ? 'Package your strongest interface work as a reusable, documented library.'
      : top && top.name === 'Python'
        ? 'Ship one small CLI or data tool with a README a stranger can follow.'
        : top && ['CSS', 'HTML', 'SCSS'].includes(top.name)
          ? 'Turn the visual system into a documented component collection.'
          : 'Ship one public API-backed tool with a clear setup path and a live demo.';

    const missingProfileItem = report.profileChecklist?.find(item => item.passed === false);
    const profileAction = report.profileScope
      ? (missingProfileItem ? missingProfileItem.suggestion : 'Review your public profile and pinned projects regularly.')
      : !report.repo.homepage
      ? 'Add the live link to the repository homepage field so reviewers can open the work in one click.'
      : report.repo.topics.length < 3
        ? 'Add three to six topics so the repository shows up in the right searches.'
        : 'Pin the strongest production-ready repository so your profile leads with finished work.';

    return {
      initials,
      name: owner.name || owner.login || report.repo.owner,
      login: owner.login || report.repo.owner,
      avatar: owner.avatar || '',
      bio: owner.bio || '',
      nodes,
      notes: [
        {
          label: 'Strongest signal',
          text: top ? (report.profileScope
            ? `${top.name} is the primary language in ${Math.round(top.percent)}% of sampled non-fork repositories.`
            : `${top.name} leads ${Math.round(top.percent)}% of the codebase${topics.length ? `, with ${topics.slice(0, 2).map((topic) => '#' + topic).join(' and ')} framing the work.` : '.'}`)
            : 'Not enough language data yet. Push a few files to start the signal.',
        },
        { label: 'Next project cue', text: cue },
        { label: 'Profile action', text: profileAction },
      ],
    };
  }

  function exportMarkdown(report) {
    const cell = value => String(value ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ');
    const lines = [];
    lines.push(`# OrbitHub report — ${report.repo.fullName}`);
    lines.push('');
    lines.push(`> Generated ${new Date(report.scannedAt).toLocaleString()} · ${report.mode === 'live' ? 'Live public data' : 'Sample report'} · Read-only scan`);
    lines.push('');
    lines.push(`**Health score:** ${report.score}/100 — ${report.verdict}`);
    if (report.activity.truncated || report.coverage?.rootFilesMayBeTruncated || report.coverage?.readmeComplete === false)
      lines.push('Coverage is limited. Commit, root file or README data may be incomplete.');
    lines.push('');
    if (report.repo.description) lines.push(`**About:** ${report.repo.description}`);
    lines.push(`**Repository:** ${report.repo.url}`);
    if (report.repo.homepage) lines.push(`**Homepage:** ${report.repo.homepage}`);
    lines.push(`**Default branch:** ${report.repo.defaultBranch}`);
    lines.push('');
    lines.push('## Signals');
    lines.push('');
    lines.push('| Signal | Score | What it reads |');
    lines.push('| --- | --- | --- |');
    report.metrics.forEach((metric) => {
      lines.push(`| ${cell(metric.label)} | ${metric.score}/100 | ${cell(metric.checks.map((check) => check.label).join(', '))} |`);
    });
    lines.push('');
    lines.push('## Findings');
    lines.push('');
    if (!report.findings.length) {
      lines.push('No blocking findings. The repository reads clearly on the signals OrbitHub checks.');
    } else {
      lines.push('| Severity | Finding | Why it matters |');
      lines.push('| --- | --- | --- |');
      report.findings.forEach((finding) => {
        lines.push(`| ${cell(finding.severity.toUpperCase())} | ${cell(finding.title)} | ${cell(finding.detail)} |`);
      });
    }
    lines.push('');
    lines.push('## Languages');
    lines.push('');
    if (report.languages.length) {
      report.languages.slice(0, 8).forEach((language) => {
        lines.push(`- ${language.name}: ${language.percent}%`);
      });
    } else {
      lines.push('No language data reported.');
    }
    lines.push('');
    lines.push('## Safe plan');
    lines.push('');
    lines.push(`Preview branch: \`orbithub/preview\` — main stays untouched.`);
    lines.push('');
    if (report.fixes.length) {
      report.fixes.forEach((fix) => {
        lines.push(`- [ ] Add \`${fix.file}\` — ${fix.why}`);
      });
    } else {
      lines.push('No generated files needed. Review the findings manually.');
    }
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('OrbitHub is an independent student project. It is not affiliated with or endorsed by GitHub, Inc. This scan made no repository changes.');
    lines.push('');
    return lines.join('\n');
  }

  async function scanFromWebsite(options) {
    const backend = typeof document !== 'undefined' && document.querySelector('meta[name="orbithub-api"]');
    if (!backend) {
      try { return await scanRepo(options); }
      catch (error) {
        if (error.code === 'auth') removeToken();
        throw error;
      }
    }
    const token = getToken();
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (options.signal) {
      if (options.signal.aborted) cancel();
      else options.signal.addEventListener('abort', cancel, { once: true });
    }
    const timer = setTimeout(cancel, 90000);
    try {
      options.onProgress?.('Reading public repository data', 25);
      const response = await fetch('/api/scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify({ owner: options.owner, repo: options.repo }), signal: controller.signal,
      });
      let body;
      try { body = await response.json(); }
      catch { throw new OrbitError('api', 'The OrbitHub server returned an unreadable response. Try again later.'); }
      if (!response.ok) {
        if (body.error?.code === 'auth' && body.error?.details?.authSource === 'browser-token') removeToken();
        throw new OrbitError(body.error?.code || 'api', body.error?.message || 'The scan failed. Try again later.',
          { details: body.error?.details });
      }
      options.onProgress?.(body.cached ? 'Preparing cached report' : 'Preparing report', 95);
      body.report.cached = body.cached;
      rateLimit = Object.assign({}, body.report.rateLimit || rateLimit);
      return body.report;
    } catch (error) {
      if (error instanceof OrbitError) throw error;
      if (controller.signal.aborted) throw new OrbitError(options.signal?.aborted ? 'aborted' : 'timeout', 'The scan was cancelled or timed out.');
      throw new OrbitError('network', 'The OrbitHub server could not be reached.');
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  }

  const api = {
    githubResponseError,
    redactText,
    safeAvatar,
    makeReadmeAdditions: (report, content) => readmeFix({ ...report, readme: { ...report.readme, found: true, content } }),
    parseRepoInput,
    scanRepo: scanFromWebsite,
    scanPublicRepo: scanRepo,
    shannonEntropy,
    scanTextForSecrets,
    demoReport,
    buildIdentity,
    exportMarkdown,
    getToken,
    setToken,
    removeToken,
    getRateLimit: () => Object.assign({}, rateLimit),
    formatNumber,
    timeAgo,
    formatBytes,
    OrbitError,
    LANG_COLORS,
  };
  if (typeof window !== 'undefined') window.OrbitHub = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
