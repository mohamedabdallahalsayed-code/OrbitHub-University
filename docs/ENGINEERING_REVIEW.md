# Engineering acceptance review

## Current phases

The work started from `9e72f8dd473a6682cf6fc409f1ddea2b087baee9` on `feature/orbithub-engineering-ux` with a clean working tree. The current local commit is available through `git rev-parse HEAD`. No push, merge or deployment was performed.

### Implementation

- GitHub integration now includes an installation link and safe setup return, authenticated repository discovery and permission preflight. Read-only test mode locks requests to one public organization repository and blocks execution and rollback. The server repeats authorization before writing.
- The interface adds a framed repository overview, clearer report metrics and a staged connection, selection and review workflow. Responsive layouts, keyboard focus, labels and reduced motion were checked with browser fixtures.
- Production safeguards include local readiness and liveness checks, drain behavior, HTTPS origin enforcement, restrictive permissions headers and audit file link checks. The [operations runbook](OPERATIONS.md) covers storage, monitoring, backup, recovery and deployment.
- The [live verification guide](LIVE_VERIFICATION.md) describes the approval gate and test configuration.

### Authorization and recovery path

GitHub sign-in uses state and S256 PKCE. The callback verifies the user and creates a secure session when HTTPS is configured. Expiring tokens refresh in the server, and rejected tokens invalidate the session. Repository discovery and preflight check the installation, repository selection and user push rights. A session-bound preview records the base revision and selected changes. Execution requires CSRF protection and explicit confirmation, repeats authorization and checks the base revision before creating Git objects, a branch and a PR. The audit log records intent and outcomes. After an interrupted request, inspect GitHub and the audit log before retrying. Rollback review offers a manual SHA-conditional command after checking the actor, branch and open PRs.

The implementation was checked against GitHub's [user access token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [setup URL](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/about-the-setup-url) documentation. GitHub's installation ID is not trusted as proof of access.

### GitHub integration status

| Capability | Status | Evidence |
| --- | --- | --- |
| OAuth | BLOCKED | No approved disposable installation and live credentials supplied for verification. Callback and session tests use fixtures. |
| Installation | BLOCKED | Setup return and permission checks tested with fixtures. |
| Public read | VERIFIED | Live scan of `octocat/Hello-World` rendered successfully after seven upstream requests. |
| Branch creation | BLOCKED | Fixture only. Exact repository and operation approval required. |
| Commit creation | BLOCKED | Fixture only. Exact repository and operation approval required. |
| Pull-request creation | BLOCKED | Fixture only. Exact repository and operation approval required. |

For a live write, first identify an organization-owned disposable public repository and the exact selected file changes, branch, commit and PR. Request approval for those operations. The app requires Metadata read, Contents read/write and Pull requests read/write. The operation creates Git objects, a branch and a PR. Cleanup needs separate approval and a fresh check of the branch SHA and open PRs.

### Verification

| Command | Result | Evidence |
| --- | --- | --- |
| `npm.cmd test` | 72 passed, 0 failed | Local Node tests with mocked GitHub |
| `npm.cmd run typecheck` | Passed | Local type contracts |
| `npm.cmd run build` | Passed | Local production build |
| `npm.cmd audit --audit-level=high` | 0 vulnerabilities | Live npm advisory audit |
| `npm.cmd run test:e2e` | 34 passed, 0 failed | Chromium, local GitHub fixture |
| `npm.cmd run test:cross` | 18 passed, 0 failed | Chromium, Firefox and WebKit, local fixture |
| `node scripts/visual-qa.cjs` | Passed at 1440, 768 and 390 px | Local screenshots and layout checks |
| `node scripts/verify-fresh.cjs --live` | Passed, 7 upstream reads | Live unauthenticated public scan |

Screenshots of landing, report, workflow and identity views were inspected. The browser checks cover accessible names, landmarks, keyboard interactions, focus and primary-action contrast. Physical devices and manual screen-reader testing remain unverified. Browser fixtures do not prove live GitHub writes.

OpenCode 2.2.7 used the explicit `opencode/deepseek-v4.1-flash-free` model in an isolated worktree for the operations runbook. Its 12 reported steps each cost zero. A subsequent independent code review hit the free usage limit with HTTP 429. Codex reviewed the integrated changes locally. No paid model was used.

### Remaining risks

- Live OAuth, installation and write compatibility require an approved disposable organization repository and configured GitHub App.
- Sessions, plans, caches and limits are process-local. Run one instance with a private persistent audit volume. Horizontal scaling requires shared coordination and transactional audit storage.
- Interrupted remote operations can leave GitHub objects behind. Review the audit record and GitHub state before retrying or requesting cleanup.
- The PR check and manual ref deletion cannot be atomic. Operators must recheck GitHub before cleanup.

### Local commands

Run `npm ci` and `npm start`, then open http://localhost:4173. Run `npx playwright install chromium firefox webkit` if browsers are missing. The verification commands are listed above. Use `npm run build` before starting with `NODE_ENV=production`.

### Changed files

- `.env.example`
- `README.md`
- `app.js`
- `backend/contracts.d.ts`
- `backend/core.cjs`
- `backend/github-integration.cjs`
- `backend/live-test.cjs`
- `docs/ENGINEERING_REVIEW.md`
- `docs/LIVE_VERIFICATION.md`
- `docs/OPERATIONS.md`
- `index.html`
- `package.json`
- `playwright.cross.config.cjs`
- `scripts/check-integration.cjs`
- `scripts/visual-qa.cjs`
- `server.cjs`
- `styles.css`
- `tests/cross/product.spec.cjs`
- `tests/e2e/server.cjs`
- `tests/github-integration.test.cjs`
- `tests/server.test.cjs`

## Earlier acceptance history

The current continuation results, including the OpenCode review and final
verification, are recorded in [the continuation report](CONTINUATION_REPORT.md).
The sections below preserve the earlier acceptance history.

## Baseline and decision

The verified starting point was `6078858eeff5db4d0fbe8c3d3828efef6ecee7ce` on `feature/orbithub-integration`. The working tree was clean and the integration reports were checked against the code. The local acceptance branch is `feature/orbithub-final-acceptance`. The first hardening commit is `38d7243`; subsequent acceptance changes are on the same branch. Use `git rev-parse HEAD` for the final commit.

The application is ready for local use and fixture-based acceptance. Real GitHub App authorization and repository writes remain BLOCKED pending an approved disposable repository. No push, merge or deployment was performed. The public API check was partially blocked by network and rate limits.

## Independent collaboration

Antigravity CLI ran a read-only review in a detached worktree at the baseline. The review identified cookie clobbering, token lifecycle gaps, the pull-request deletion race, missing organization operations, sensitive path gaps, audit failures and shared cache concerns. The conversation ID was `e57f29be-8385-4214-a8e4-d8fe9cd64e5f`.

Antigravity also produced 21 baseline characterization tests in a separate worktree. Codex inspected the file and integrated the useful tests with updated expectations for the hardened behavior. Its conversation ID was `bd34f66d-3bbe-42a6-8beb-d3828c0e27a6`. Codex owns the integrated changes and final regression checks.

The requested independent review of the fixes at `38d7243` could not be completed. The first attempt lacked headless command permission. The retry returned HTTP 429, an individual quota exhaustion message and an empty review response. Codex reviewed the changes locally and added regression tests. Independent browser and performance review of the final changes remains BLOCKED by that quota.

## Findings and resolutions

| Area | Verified issue | Resolution |
| --- | --- | --- |
| Authentication | OAuth state could overwrite a signed-in cookie, and expired or revoked tokens left stale sessions. | Separate cookies, rotate sessions, validate state, use S256 PKCE and request expiring access. Refresh requests coalesce. Rejected tokens invalidate the local session. HTTPS uses host-prefixed secure cookies and HSTS. |
| Authorization | A preview could not prove installation, repository rights or a current revision on its own. | Server checks user identity, push rights, installation permissions, selected repository and base SHA before writes. Plans are session-bound and consumed once. POST origin and CSRF checks protect mutations. |
| Branch scope | The integrated workflow created only missing root files. | Added explicit selection of eligible moves and temporary-file deletions, link updates, ignore rules and existing README additions. Preserve sources, sensitive paths and symlinks. Validate tree SHAs and reject conflicts. |
| Rollback | A PR can open between a PR check and ref deletion. | Removed automatic deletion. Review verifies actor, current SHA and open PRs, then produces a manual Git command with an expected-SHA lease. The PR check and manual action remain non-atomic. Recheck GitHub before acting. |
| Audit | A failed or corrupt log could obscure partial writes. | Serialize and sync appends, validate the log before appending, cap storage, and record intent and unconfirmed outcomes. Stop before ref creation on audit failure. Report a created branch when later audit storage fails. |
| Analysis | README truncation, limited history and credential-bearing metadata could mislead users or leak values. | Bound and disclose coverage, paginate commits, redact detected patterns and omit source text and release bodies. Suppress unsafe README drafts. Scanning remains heuristic. |
| Profile | Language evidence and pagination were limited, and the direction was unclear. | Sample up to 500 public repositories, count non-fork primary languages and explain the suggested direction. Ties produce no single direction. Pins are optional. |
| Reliability | Shared scan results could couple callers and expose rate metadata. | Scope cache keys to token identity, suppress public quota metadata, coalesce matching scans and bound requests. Report upstream failure and cached timestamps. |
| Frontend | Selection and sign-in transitions could leave stale previews. | Invalidate plans on changes, restore selections after sign-in, gate execution on confirmation and surface failure states. Browser tests exercise navigation, dialog and recovery paths. |

GitHub documents [PKCE and user access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [token refresh](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens). These contracts were checked against documentation and mocked responses. Live compatibility remains unverified.

## Verification

| Command | Result |
| --- | --- |
| `npm test` | 52 Node tests passed, including profile pagination and startup lock release. |
| `npm ci` | Passed in a detached clean worktree using Node 24.15.0 and npm 11.12.1. |
| `npm run test:e2e` | 24 Chromium tests passed with local fixtures. |
| `npm run build` | Passed, static assets built and JavaScript syntax checked. |
| `npm audit --audit-level=high` | 0 vulnerabilities reported. |
| `npm run typecheck` | Passed strict checks of the API declarations and TypeScript contract tests. JavaScript runtime behavior is checked by the Node and browser suites. |
| `node scripts/verify-public.cjs` | Three live scans returned 200. Their cache hits made zero upstream calls. Larger scans and the profile check were blocked by network or rate limits. |
| `git diff --check` | Passed. Git emitted Windows line-ending notices. |
| `npm start` | Clean-worktree startup passed. Production mode served the page, scene, local Three.js module and session endpoint with HTTP 200. A second process sharing the audit path exited with an error. |

The [feature inventory](FEATURE_VERIFICATION.md) and [control inventory](CONTROL_INVENTORY.md) distinguish browser, unit, mocked and real results. Browser testing covered desktop and a 390 × 844 mobile viewport, reduced motion and a forced WebGL fallback. Other engines and physical GPU configurations remain unverified.

## Public performance observation

The read-only run measured octocat/Hello-World at 2,890 ms with 7 upstream requests, octocat/Spoon-Knife at 1,060 ms with 7 requests, and github/gitignore at 1,960 ms with 8 requests. Cache hits took 1–3 ms with zero upstream requests. RSS increased by 16 MiB over the run. These are single local observations. facebook/react returned a network error, while nodejs/node and the octocat profile returned rate limits. Failed scans were not cached.

## Deployment and recovery limits

The service targets one Node process. Sessions, plans, caches and request limits live in memory and disappear on restart. Audit records persist on the configured volume. The startup lock prevents two processes sharing the same audit path. Separate volumes cannot detect each other. A reverse proxy needs its own client-aware rate limiting because the server uses the socket address.

Audit storage must be private and writable. A corrupt or full log blocks new writes. Back up and review it before operator-managed rotation. After a crash, check the lock's recorded PID before removing a stale lock. Unconfirmed branch or PR creation requires a GitHub review before retrying. A failed PR does not trigger automatic branch deletion.

## Local startup

```bash
npm ci
npm start
```

Open <http://localhost:4173>. Optional GitHub App setup and the gated live acceptance procedure are in [live verification](LIVE_VERIFICATION.md). No credentials are needed for local sample reports.
