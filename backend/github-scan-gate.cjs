'use strict';
const { createHash } = require('node:crypto');
const { githubResponseError, OrbitError } = require('../github.js');

// Serialize public scan requests per credential and remember rate-limit cooldowns.
function createScanGate(fetcher, now = Date.now) {
  const scopes = new Map();
  return function request(url, options, authSource = 'anonymous', beforeRequest = () => {}) {
    const signal = options.signal;
    const abortError = () => signal?.reason || new DOMException('Request cancelled', 'AbortError');
    if (signal?.aborted) return Promise.reject(abortError());
    const token = options.headers?.Authorization || '';
    const key = token ? createHash('sha256').update(token).digest('hex') : 'anonymous';
    let state = scopes.get(key);
    if (!state) {
      for (const [k, v] of scopes) if (!v.active && v.until <= now() && now() - v.touched > 3600000) scopes.delete(k);
      if (scopes.size >= 1000) throw new OrbitError('busy', 'The GitHub request queue is full.');
      state = { tail: Promise.resolve(), until: 0, strikes: 0, lastFailure: 0, active: 0, touched: now() };
      scopes.set(key, state);
    }
    state.active++;
    const run = state.tail.then(async () => {
      state.touched = now();
      if (signal?.aborted) throw abortError();
      if (state.until > now()) {
        const seconds = Math.ceil((state.until - now()) / 1000);
        throw new OrbitError('rate-limit', 'GitHub rate-limit cooldown active. Retry after ' + seconds + ' seconds.',
          { details: { ...state.details, retryAfter: seconds, cooldown: true } });
      }
      beforeRequest();
      const response = await fetcher(url, options);
      if (response.status === 403 || response.status === 429) {
        const error = await githubResponseError(response, Boolean(token), authSource);
        if (error.code === 'rate-limit') {
          const d = error.details;
          state.strikes = Math.min(state.strikes + 1, 5);
          const delay = d.kind === 'primary' && d.resetAt > now() ? d.resetAt - now()
            : d.retryAfter !== null ? Math.max(1000, d.retryAfter * 1000)
              : Math.min(900000, 60000 * 2 ** (state.strikes - 1));
          state.lastFailure = now();
          state.until = now() + delay;
          state.details = d;
        }
      } else if (response.ok) { state.until = 0; if (now() - state.lastFailure > 3600000) state.strikes = 0; }
      return response;
    }).finally(() => { state.active--; });
    state.tail = run.catch(() => {});
    if (!signal) return run;
    let onAbort;
    const cancelled = new Promise((_, reject) => {
      onAbort = () => reject(abortError());
      signal.addEventListener('abort', onAbort, { once: true });
      if (signal.aborted) onAbort();
    });
    return Promise.race([run, cancelled]).finally(() => signal.removeEventListener('abort', onAbort));
  };
}
module.exports = { createScanGate };
