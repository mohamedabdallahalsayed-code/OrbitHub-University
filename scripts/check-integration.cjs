'use strict';
// Offline validation only. Never contacts GitHub or prints configuration values.
const { liveTestPolicy } = require('../backend/live-test.cjs');
try {
  const guard = liveTestPolicy(process.env);
  const oauthConfigured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
  const valid = Boolean(guard && oauthConfigured);
  console.log(JSON.stringify({ mode: guard ? (guard.readOnly ? 'read-only' : 'write-enabled') : 'disabled',
    targetConfigured: Boolean(guard), oauthConfigured, valid }));
  if (!valid) process.exitCode = 2;
} catch {
  console.error('Integration configuration is invalid. Review the live verification guide.');
  process.exitCode = 2;
}
