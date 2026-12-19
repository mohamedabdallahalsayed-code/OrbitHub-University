# OrbitHub

**Turn your GitHub into a clear signal.**

[العربية](README.ar.md) · [Integration matrix](INTEGRATION_MATRIX.md) · [Feature verification](docs/FEATURE_VERIFICATION.md) · [Engineering review](docs/ENGINEERING_REVIEW.md)

OrbitHub combines public repository analysis, reviewed branch changes, profile insights and an identity map. Scans are read-only. An authenticated, explicitly approved workflow can create a separate branch and pull request. OrbitHub never merges a pull request.

## Run locally

Install Node.js 22.9 or newer, then run from the repository root.

```bash
npm ci
npm start
```

Open <http://localhost:4173>. Public scans, profiles, sample reports and local drafts work without GitHub credentials, subject to GitHub rate limits. An optional browser read token is stored in the tab's session storage and forwarded through the OrbitHub server to GitHub for public reads. See [rate-limit investigation](docs/RATE_LIMIT_INVESTIGATION.md) for diagnostics and verification.

```bash
npm test
npm run typecheck
npm run build
npm run test:e2e
npm run test:cross
npm audit --audit-level=high
```

Playwright tests require Chromium, Firefox and WebKit. Install them with `npx playwright install chromium firefox webkit` if needed. Tests use a local GitHub fixture and never write to GitHub. Run `node scripts/visual-qa.cjs` for local screenshots and layout measurements. See the [engineering review](docs/ENGINEERING_REVIEW.md) for verification results.

To serve built assets, run `npm run build`, set `NODE_ENV=production`, then run `npm start`. In PowerShell use `$env:NODE_ENV='production'`.

## Optional branch execution

1. Register a GitHub App with callback URL `http://localhost:4173/auth/callback`. Grant Contents read/write, Pull requests read/write and Metadata read. Install it on the intended public repository.
2. Copy `.env.example` to `.env` and set the GitHub App client ID and secret privately. Never commit credentials.
3. Start the server, scan a public repository and inspect its structure in Branch Preview. Select each draft, move or deletion and generate a preview.
4. Sign in with GitHub, regenerate the preview, review the changes and explicitly confirm branch and pull request creation. The server verifies the user, repository push permission, installation permissions, repository selection and base revision.
5. Use audit history to review the branch. Rollback review checks the recorded actor, branch SHA and open pull requests, then offers a SHA-conditional Git command for manual use. Recheck GitHub immediately before running it. GitHub cannot atomically check pull request state and delete a ref.

Organization moves root images to `assets/` and eligible root documents to `docs/`. Selected tracked log, temporary and system files can be deleted after explicit review. Protected paths, symlinks and source files are excluded. The preview updates supported links in the root README, HTML files and moved Markdown documents. Existing ignore rules are extended when safe. Review other Markdown links and generated license and setup text manually. Large or credential-bearing link files require manual handling.

See [live verification](docs/LIVE_VERIFICATION.md) for the allowlisted disposable-repository procedure. Real OAuth and write verification require an approved installation. The [operations runbook](docs/OPERATIONS.md) covers readiness, storage, recovery and deployment. Set `GITHUB_APP_SLUG` to enable the installation link and configure the app setup URL as `/auth/setup` on the configured origin.

## Architecture

- `index.html`, `styles.css`, `app.js` and `scene.js` provide the responsive interface and local scene.
- `github.js` provides shared scanning, scoring, drafts and Markdown export.
- `server.cjs` serves the site and API. `backend/core.cjs` validates plans and authorization. `backend/organizer.cjs` handles proposed file operations. `backend/identity.cjs` derives profile evidence.
- `schemas/identity-output.schema.json` describes profile identity output. Language counts cover up to 500 recently updated public repositories, excluding forks. Pinned data is optional and requires an authenticated session.
- Public results are cached for two minutes. Sessions and plans are held in process memory. The audit log is private JSON Lines storage at `.orbithub/audit.jsonl` by default.

## API

| Method and path | Purpose |
| --- | --- |
| POST `/api/scan` | Public scan with `owner` and `repo` |
| POST `/api/profile` | Public profile and identity with `username` |
| GET `/api/session` | OAuth configuration and local session |
| GET `/auth/github`, GET `/auth/callback`, GET `/auth/setup` | GitHub App authorization and installation return |
| GET `/api/github/repositories` | Discover writable public repositories on installations |
| POST `/api/github/verify` | Verify current repository permissions without writing |
| GET `/health/live`, GET `/health/ready` | Process liveness and local storage readiness |
| POST `/api/logout` | End the local session |
| POST `/api/branch/inspect` | Discover eligible organization options |
| POST `/api/branch/preview` | Review selected `files` and `actions` |
| POST `/api/branch/execute` | Execute a session-bound plan with explicit confirmation |
| GET `/api/branch/audit` | Current user's audit events |
| POST `/api/branch/rollback` | Review an audited branch for manual conditional deletion |

POST requests require JSON and the configured origin. Authenticated mutations also require `X-CSRF-Token`. Errors use `{ "error": { "code": "...", "message": "..." } }`.

## Configuration

| Variable | Purpose |
| --- | --- |
| `PORT`, `HOST` | Listener, default 4173 and 127.0.0.1 |
| `ORBITHUB_ORIGIN` | Exact browser origin, default `http://localhost:4173` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub App credentials |
| `GITHUB_APP_SLUG` | Optional GitHub App installation link |
| `GITHUB_READ_TOKEN` | Optional server-side read-only public GitHub token |
| `ORBITHUB_AUDIT_PATH` | Private persistent audit file path |
| `NODE_ENV` | Set to `production` to serve `dist/` |

The service targets one process. It locks the audit path at startup and refuses another process using the same path. Use a private writable persistent volume and enforce OS permissions, particularly Windows ACLs. After a crash, verify the recorded process is gone before removing a stale `.lock` file. Audit appends are serialized and synced. At 16 MiB, writes stop until an operator archives the log. Preserve records needed for recovery. Separate volumes on separate instances cannot enforce a shared lock, so do not run multiple instances.

HTTPS origins enable secure host-prefixed cookies and HSTS. Behind a reverse proxy, rate limiting sees the proxy address. Configure trusted rate limiting at the proxy and restrict direct access. A multi-instance service needs shared session and plan storage, coordinated limits and a transactional audit store.

## Analysis limits

The score weights Documentation 30%, Activity 30%, Risk 25% and Community 15%. Commit activity covers 12 weeks and at most 300 commits. Root directory responses can contain at most 1,000 entries. README scanning is limited to 1 MiB. The UI flags incomplete coverage. Pattern and entropy checks cover README content, metadata and root filenames. They can miss credentials or produce false positives. Review findings and rotate exposed credentials.

Identity directions describe observed project languages. They do not establish personal expertise. Public data can be cached briefly, and cached reports display their original scan time. The service surfaces upstream errors and rate limits.

OrbitHub is independent of GitHub. Octicons, Mona Sans and the locally served Three.js module retain their respective licenses. See [LICENSE](LICENSE).
