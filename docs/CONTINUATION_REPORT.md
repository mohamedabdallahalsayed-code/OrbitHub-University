# OrbitHub continuation report

## Outcome and Git history

The continuation preserves the interrupted rate-limit changes and the four
product modules. The starting commit was
`6f0101a06579f76cb98207d269e52289fd355dc8` on
`feature/orbithub-engineering-ux`. The original working tree contained ten
modified and four untracked files, with nothing staged. A local snapshot
(`a41ce81`) supplied the first isolated OpenCode worktrees. The integrated
review snapshot was `1ac1277`. Use `git rev-parse HEAD` for the final local
commit. No branches were merged, pushed or deployed.

The [checkpoint](CONTINUATION_CHECKPOINT.md) records the resumed work.
Earlier rate-limit findings remain in [the investigation](RATE_LIMIT_INVESTIGATION.md).

## Independent engineering

OpenCode CLI 2.2.7 ran with the explicit model
`opencode/deepseek-v4.1-flash-free`. The installed catalog exposed multiple
free models. The [OpenCode catalog](https://opencode.ai/docs/console/models)
and [service site](https://opencode.ai/) identified the selected model as
free and available without an account. The actual CLI runs read source,
edited multiple files and returned step costs of zero. No paid provider or
stored provider credentials were used. The first broad sessions were
interrupted and resumed with smaller scopes.

The security worktree found an internal organizer validation gap involving
non-regular file modes. Its fix and three tests were reviewed and integrated.
The normal preparation path already filters those modes, so the finding is
defense in depth. The UX worktree supplied inline accessible validation,
focus containment for the mobile menu, navigation and progress semantics,
contrast and touch-target changes, and three browser tests. Codex reviewed
and integrated the diffs and adjusted the hero typography after visual QA.

Three further read-only OpenCode sessions reviewed the integrated snapshot.
The frontend review identified Enter-key cancellation, incomplete menu
isolation, focus loss, stale results and branch request races. Codex added
fixes and browser regressions. The reliability review reproduced queued
aborts spending budget, cooldowns exhausting the local budget, inconsistent
cache clocks and audit failures consuming plans. These are covered by new
tests. The QA review ran the three focused UX tests and the 64-test baseline,
and identified gaps in header isolation and assertion coverage. The initial
reliability run was stopped after inspection and resumed for its conclusion.
All reported OpenCode step costs remained zero.

## Integrated changes

- GitHub read requests share a rate gate and cooldowns. Identical scans and
  profiles coalesce within a credential scope. Disconnected scan waiters
  release work and abandoned scans do not populate the cache.
- Queued requests settle on abort without spending budget. Read budgets are
  charged after cooldown checks. Profile and scan caches use a consistent
  clock. GitHub write requests and optional GraphQL reads also use the gate.
- Session validity is checked again when a plan is consumed. Rejected read
  credentials invalidate the relevant session. Malformed upstream JSON is
  reported safely. Audit validation detects torn final records and blocks
  writes when the 16 MiB limit is reached.
- Audit reads and appends are serialized. An initial audit failure leaves
  the plan available for retry. Session validity is checked before any writes.
- Repository and token validation now expose persistent field errors and
  accessibility state. Mobile navigation contains and restores focus.
  Loading, progress, active navigation, dialog sizing, contrast and touch
  targets have clearer presentation. Existing restrained dialog and report
  transitions respect reduced motion.
- Token submission via Enter, header isolation and navigation focus were
  corrected. Failed scans and profile lookups clear stale displays. Branch
  selection changes invalidate previews with feedback, and network errors
  have readable messages.
- API error types and the regression coverage were extended. Branch operations
  retain explicit confirmation, permission checks and manual rollback review.

## Verification

| Check | Result |
| --- | --- |
| `npm test` | PASS_UNIT, 68 passed |
| `npm run typecheck` | Passed |
| `npm run build` | Passed |
| `npm audit --audit-level=high` | Passed, 0 vulnerabilities reported |
| `npm run test:e2e` | PASS_BROWSER, 34 Chromium tests passed using local fixtures |
| `node scripts/verify-fresh.cjs --live` | PASS_REAL, uncached public `octocat/Hello-World` scan rendered; 7 upstream HTTP 200 responses, no credentials |
| `node scripts/visual-qa.cjs` | PASS_BROWSER, desktop, tablet and mobile screenshots and metrics; no horizontal overflow or page errors |

The final live quota probe reported 46 of 60 remaining before the scan and 39
afterward. The scan returned a score of 28 and nine findings. GitHub OAuth,
authenticated profile pins, installation permissions and real branch or PR
writes remain BLOCKED without an approved installation and disposable
repository. Browser journeys and write/rollback tests use fixtures. Large
live scans remain subject to network and quota limits.

## Local visual measurements

One Chromium run with reduced motion and a local fixture produced the values
below. These are observations, not production performance guarantees. The
browser's heap measurement is coarse.

| Viewport | DOM ready | Fixture scan | Layout shift | Reported heap |
| --- | ---: | ---: | ---: | ---: |
| 1440 × 900 | 171 ms | 47 ms | 0.00848 | 10 MB |
| 768 × 1024 | 151 ms | 49 ms | 0 | 10 MB |
| 390 × 844 | 154 ms | 48 ms | 0.00391 | 10 MB |

Screenshots are generated under `test-results/visual-qa/` and are ignored
by Git. Desktop and mobile landing images and a tablet report were reviewed.
Chromium keyboard and reduced-motion tests passed. Other browser engines,
physical GPU configurations and manual screen-reader testing remain unverified.

## Operating limits and startup

The service targets one Node process. Sessions, plans, caches and limits are
in memory. Audit storage requires a private writable persistent volume.
Interrupted remote operations need review before retrying. Rollback produces
a conditional manual command and cannot atomically check PR state and delete
a ref. No real GitHub writes were performed.

```bash
npm ci
npm start
```

Open `http://localhost:4173`. Optional GitHub App setup and the approval-gated
live procedure are in [live verification](LIVE_VERIFICATION.md).

## Changed files

- INTEGRATION_MATRIX.md
- README.md
- app.js
- backend/contracts.d.ts
- backend/core.cjs
- backend/github-scan-gate.cjs
- backend/organizer.cjs
- docs/CONTINUATION_CHECKPOINT.md
- docs/CONTINUATION_REPORT.md
- docs/CONTROL_INVENTORY.md
- docs/ENGINEERING_REVIEW.md
- docs/FEATURE_VERIFICATION.md
- docs/OPENCODE_SECURITY_REVIEW.md
- docs/OPENCODE_UX_REVIEW.md
- docs/RATE_LIMIT_INVESTIGATION.md
- github.js
- index.html
- scripts/build.cjs
- scripts/verify-fresh.cjs
- scripts/visual-qa.cjs
- server.cjs
- styles.css
- tests/acceptance-analysis.test.cjs
- tests/auth-lifecycle.test.cjs
- tests/continuation-reliability.test.cjs
- tests/core.test.cjs
- tests/e2e/controls.spec.cjs
- tests/e2e/journeys.spec.cjs
- tests/e2e/opencode-ux.spec.cjs
- tests/e2e/review-regressions.spec.cjs
- tests/e2e/server.cjs
- tests/github-rate.test.cjs
- tests/opencode-security.test.cjs
- tests/server.test.cjs
- tests/types/contracts.test.ts
