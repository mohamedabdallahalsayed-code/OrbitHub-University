# OrbitHub operations runbook

## Configuration

Use Node.js 22.9 or newer. Run `npm ci`, `npm run build` and `npm start` from the repository root. Set `NODE_ENV=production` to serve built assets from `dist/`. Build before starting production mode.

| Setting | Guidance |
| --- | --- |
| `HOST`, `PORT` | Default to `127.0.0.1` and `4173`. Keep the listener on loopback behind a TLS proxy. |
| `ORBITHUB_ORIGIN` | Set the exact public HTTPS origin without a path or query. HTTP is allowed for loopback. The default is `http://localhost:4173`. |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Inject GitHub App credentials privately. Set the callback to `<origin>/auth/callback` and the setup URL to `<origin>/auth/setup`. |
| `GITHUB_APP_SLUG` | Optional app slug for the installation link. Installation IDs returned by GitHub are untrusted. Access is checked using the signed-in user token. |
| `GITHUB_READ_TOKEN` | Optional server-side read-only token for public reads. |
| `ORBITHUB_AUDIT_PATH` | Private persistent JSONL file. Defaults to `.orbithub/audit.jsonl` under the application directory. |

Keep credentials in a secret store or protected, ignored `.env` file. Never log tokens or include them in reports. Enforce OS ownership and ACLs on the audit directory and file, especially on Windows. New directories and files use modes `0700` and `0600` where supported. Existing permissions are unchanged.

## Process and storage limits

Run one process per audit path. Startup exclusively creates a `.lock` file containing the PID. Separate volumes cannot coordinate through this lock.

Sessions, OAuth state, plans, caches, rate counters and in-flight work live in memory. Restarting requires users to sign in and regenerate previews. Sessions last one hour and previews ten minutes. Plans are session-bound and single-use. The shared cache holds up to 100 entries with a two-minute default TTL. Scan and profile queues each allow 20 pending keys.

API and auth routes limit requests per socket address. Behind a proxy, clients share its address. Restrict direct access and enforce trusted client rate limits at the proxy. Public GitHub reads also have hourly application budgets of 48 anonymous requests or 3,000 shared-token requests. Upstream calls time out after 20 seconds. POST bodies are limited to 16 KiB.

Horizontal scaling would require shared session and plan storage, coordinated limits and a transactional audit store. Introduce these only when multiple instances are needed.

## Health and monitoring

- `GET /health/live` confirms the process responds.
- `GET /health/ready` checks that the process is accepting work and local audit storage is writable, regular and below its cap. It does not verify log contents, OAuth or GitHub connectivity.
- `GET /` checks static assets. `GET /api/session` without cookies reports whether OAuth is configured. Avoid sending cookies with probes because a session may refresh.
- Monitor 503 audit errors, disk capacity, restarts and upstream 429, 502 and 504 responses. The application has no built-in metrics store or watchdog.

On SIGINT or SIGTERM, the server stops accepting connections and waits up to ten seconds for shutdown. In-flight work is not persisted. Review audit events and GitHub state after an interrupted write before retrying.

## Backup and recovery

Audit appends are serialized and synced. The active file is capped at 16 MiB. Corrupt or incomplete records block audit operations. Rollback review relies on the latest matching record in the active log.

1. Stop the single instance gracefully and confirm the lock is gone.
2. Copy the audit file to a restricted backup location. Retain records needed for incident review and rollback.
3. To rotate a full log, move it out of the active path while the service is stopped. The next write recreates it. Keep the archive available to operators.
4. For corruption, preserve the damaged file and restore a verified newline-terminated backup after reviewing any lost records. Do not edit a running service's log.
5. If a crash leaves a lock, verify the recorded PID and process list on the host. Remove only the lock after confirming no instance owns the path.

## Deployment and rollback

These procedures require operator authorization.

1. Run `npm ci`, the verification commands in the README and `npm run build`.
2. Stop the existing instance and preserve the audit file. Configure the public origin, private credentials, persistent volume and TLS proxy. Keep the browser Origin header unchanged.
3. Start one instance. Check the health endpoints and static page. Verify OAuth and any write workflow only with the approved disposable repository procedure in [live verification](LIVE_VERIFICATION.md).
4. For a code rollback, stop the instance, restore the known-good source and configuration, rebuild assets and restart one instance. Preserve the audit history. Check health again.

GitHub branches, commits and PRs remain after a code rollback. The in-app rollback review checks the recorded actor, branch SHA and open PRs and offers a manual SHA-conditional Git command. Recheck GitHub before acting because PR state and ref deletion cannot be checked atomically. Obtain approval for cleanup.
