# Feature verification

The continuation regression results and fresh public scan are recorded in
[the continuation report](CONTINUATION_REPORT.md). The inventory below retains
the earlier feature evidence and its limitations.

The [control inventory](CONTROL_INVENTORY.md) lists the individual static controls and dynamic actions. Tests use Chromium and a local GitHub fixture unless a row explicitly says PASS_REAL. A browser pass verifies the local interaction and fixture contract.

## Status definitions

| Status | Meaning |
| --- | --- |
| PASS_REAL | Verified against an actual external integration |
| PASS_BROWSER | Verified through real browser interaction with local data or controlled fixtures |
| PASS_UNIT | Verified through meaningful unit tests |
| PASS_MOCK | Verified only using mocked external behavior |
| SOURCE_ONLY | Inspected in source and not executed |
| BLOCKED | Required credentials, external access or approved infrastructure unavailable |
| FAIL | Incorrect or broken behavior |

## Product and acceptance checks

| ID | Behavior | Implementation and data | Authorization | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| XR01 | Parse GitHub URLs and owner/repo | `github.js` parser | None | `analysis.test.cjs`, browser input tests | PASS_UNIT |
| XR02 | Retrieve public repository metadata, languages, root files, README, releases, owner and commits | `POST /api/scan`, `github.js` | Public | `verify-public.cjs` returned 200 for octocat/Hello-World, octocat/Spoon-Knife and github/gitignore | PASS_REAL |
| XR03 | Score documentation, activity, risk and community; display findings and recommendations | `github.js` scoring, report UI | Public | `analysis.test.cjs`, `acceptance-analysis.test.cjs`, J report journey | PASS_UNIT |
| XR04 | Paginate commits and flag capped coverage | `github.js`, GitHub commits | Public | `analysis.test.cjs` 300-commit fixture | PASS_UNIT |
| XR05 | Show cached timestamps and coalesce scans | `server.cjs` scan cache | Public | `server.test.cjs`; three live cache hits used zero upstream requests | PASS_REAL |
| XR06 | Show secret findings without returning values | `github.js` patterns and entropy | None | `acceptance-analysis.test.cjs` synthetic patterns, redaction and false-positive checks | PASS_UNIT |
| XR10 | Fresh public scan after quota reset | `scripts/verify-fresh.cjs` | Public | One uncached octocat/Hello-World scan, seven HTTP 200 requests, browser rendered | PASS_REAL |
| XR07 | Analyze large repositories and handle network or rate failures | `github.js`, `server.cjs` | Public | facebook/react network failure; nodejs/node rate limited; fixture failure tests | BLOCKED |
| XR08 | Preview, copy and download drafts; export report | `app.js`, browser clipboard/download | None | J report journey and N draft test | PASS_BROWSER |
| XR09 | Cancel, retry and replace a scan | `app.js` request lifecycle | None | J cancellation, retry and replacement journeys | PASS_BROWSER |
| BR01 | Discover and classify repository files | `POST /api/branch/inspect`, `backend/organizer.cjs` | Public | J organization journey and `organizer.test.cjs` | PASS_BROWSER |
| BR02 | Select moves and deletions, update supported relative links and ignore rules | `POST /api/branch/preview` | Public preview | J organization journey, `organizer.test.cjs` | PASS_BROWSER |
| BR03 | Generate missing documentation and append suggested README sections | `/api/branch/preview`, `github.js`, `server.cjs` | Public preview | `server.test.cjs`, `organizer.test.cjs`, J preview journey | PASS_MOCK |
| BR04 | Reject protected paths, conflicts, stale revisions and unauthorized writes | `backend/core.cjs`, `backend/organizer.cjs` | GitHub App, push rights and session | `core.test.cjs`, `organizer.test.cjs`, `server.test.cjs` | PASS_MOCK |
| BR05 | Confirm and create isolated branch, commit and PR | `POST /api/branch/execute` | Session, CSRF and installation permissions | J full journey, `core.test.cjs` and `server.test.cjs` | PASS_MOCK |
| BR06 | Review audit history and reject open PRs or changed branches | `GET /api/branch/audit`, `POST /api/branch/rollback` | Session, CSRF for review, current write rights | J rejection and command-copy journey, `core.test.cjs` | PASS_MOCK |
| BR07 | Perform real GitHub branch, commit and PR operations | GitHub App installation | Approved disposable repository | No approved repository or installation supplied. Procedure in [live verification](LIVE_VERIFICATION.md) | BLOCKED |
| AU01 | Start OAuth, validate state and PKCE, verify identity and rotate session | `/auth/github`, `/auth/callback`, `server.cjs` | GitHub consent | `auth-lifecycle.test.cjs`, `server.test.cjs`, J sign-in | PASS_MOCK |
| AU02 | Refresh, expire, isolate and log out sessions | `/api/session`, `/api/logout` | Session and CSRF for logout | `auth-lifecycle.test.cjs`, `server.test.cjs`, J sign-out | PASS_MOCK |
| AU03 | Verify real OAuth consent, token refresh and installation permissions | GitHub App | Approved installation | Credentials and approved installation unavailable | BLOCKED |
| AU04 | Enforce origin, CSRF, session-bound plans and write confirmation | `server.cjs` | Server-side checks | `server.test.cjs`, `auth-lifecycle.test.cjs` | PASS_UNIT |
| PF01 | Load public profiles, paginate up to 500 repos and show optional pins | `POST /api/profile`, GitHub REST and optional GraphQL | Public; session for pins | `profile.test.cjs`, J profile journey | PASS_MOCK |
| PF02 | Derive language counts, direction and checklist from sampled repositories | `backend/identity.cjs` | None | `analysis.test.cjs`, `profile.test.cjs` | PASS_UNIT |
| PF03 | Generate and download profile README and identity snapshot | `app.js`, local Markdown | None | J profile export journey | PASS_BROWSER |
| PF04 | Retrieve live public profile and pins | GitHub REST and GraphQL | Public or authenticated | Live octocat profile request returned 429; pins require a session | BLOCKED |
| UI01 | Desktop and mobile navigation, FAQ, dialogs, tabs and keyboard | `index.html`, `app.js`, `styles.css` | None | N, C and J browser tests, [individual inventory](CONTROL_INVENTORY.md) | PASS_BROWSER |
| UI02 | Reduced motion and WebGL fallback | `scene.js`, `styles.css` | None | N fallback test with WebGL disabled and reduced motion enabled | PASS_BROWSER |
| UI03 | Hardware GPU and other browser engines | Local Three.js module | None | Chromium only, hardware combinations unverified | BLOCKED |
| ST01 | Persist, serialize and validate audit records; stop writes on corruption or failure | `server.cjs` file storage | Operator filesystem access | `server.test.cjs`, `core.test.cjs` | PASS_UNIT |
| ST02 | Enforce exact disposable-repository allowlist in live-test mode | `backend/live-test.cjs` | Explicit environment approval | `live-test-policy.test.cjs` | PASS_UNIT |
| ST03 | Production startup, static delivery and graceful lock release | `npm run build`, `npm start` | Local process | `startup.test.cjs` and clean-worktree smoke results in engineering review | PASS_UNIT |
| ST04 | Distributed session, plan and audit storage | Single-process deployment | Operator infrastructure | Shared distributed storage is outside the current deployment model | BLOCKED |
| EX01 | External links and mail destination availability | Static links and generated GitHub links | External clients | N verifies click destinations locally; remote destinations and mail handlers remain unverified | BLOCKED |

## Evidence boundaries

The December 19 controlled fresh scan passed after the quota reset. See [rate-limit investigation](RATE_LIMIT_INVESTIGATION.md) for headers, counts and authentication limitations.

The live read-only run used GitHub's public API. The script reported network failure for facebook/react and rate limiting for nodejs/node and the octocat profile. Live results vary with quota and network access. No real GitHub writes or merges were performed.

The local test suite covers synthetic secret patterns and failure paths. It cannot establish that a repository contains no secrets. The organizer rewrites supported links in the root README, HTML and moved Markdown files. Other Markdown files and complex syntax require manual review. Large trees and unsafe text files fail closed.
