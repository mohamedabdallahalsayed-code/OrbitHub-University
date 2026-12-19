# Visible control inventory

Additional validation and focus tests are in
`tests/e2e/opencode-ux.spec.cjs`. The final integrated results are in
[the continuation report](CONTINUATION_REPORT.md).

Each row identifies a control in `index.html`. Line numbers refer to that file. Browser results use Chromium with local fixtures. External link clicks are intercepted to verify destinations, and their remote availability is unverified. Dynamic controls are listed below.

Test keys use `N` for `tests/e2e/navigation-acceptance.spec.cjs`, `C` for `tests/e2e/controls.spec.cjs`, and `J` for `tests/e2e/journeys.spec.cjs`. UI handlers live in `app.js` unless noted. All static navigation uses browser anchors. GitHub actions in browser tests use mocked responses.

| ID | Screen and control | Expected behavior | Implementation and source | Endpoint / data | Authorization | Test and real-world verification method | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| UI-001 | page · Skip to content | Navigate to #main | `a[href="#main"] occurrence 1` · index.html:125; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-002 | site-header · OrbitHub v1.0 home | Navigate to #top | `a[href="#top"] occurrence 1` · index.html:129; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-003 | Main navigation · Product | Navigate to #product | `a[href="#product"] occurrence 1` · index.html:138; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-004 | Main navigation · Signals | Navigate to #signals | `a[href="#signals"] occurrence 1` · index.html:139; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-005 | Main navigation · X-Ray | Navigate to #scan | `a[href="#scan"] occurrence 1` · index.html:140; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-006 | Main navigation · Branch | Navigate to #branch-workflow | `a[href="#branch-workflow"] occurrence 1` · index.html:141; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-007 | Main navigation · Profile | Navigate to #profile-form | `a[href="#profile-form"] occurrence 1` · index.html:142; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-008 | Main navigation · Identity | Navigate to #identity | `a[href="#identity"] occurrence 1` · index.html:143; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-009 | Main navigation · FAQ | Navigate to #faq | `a[href="#faq"] occurrence 1` · index.html:144; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-010 | site-header · GitHub | Navigate to https://github.com | `a[href="https://github.com"] occurrence 1` · index.html:148; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-011 | site-header · Scan a repo | Navigate to #scan | `a[href="#scan"] occurrence 2` · index.html:152; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-012 | site-header · Open menu | Activate Open menu | `button#menu-toggle` · index.html:153; app.js | Local UI | None | C / N · desktop and mobile interaction | PASS_BROWSER |
| UI-013 | Mobile navigation · 01 Product | Navigate to #product | `a[href="#product"] occurrence 2` · index.html:163; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-014 | Mobile navigation · 02 Signals | Navigate to #signals | `a[href="#signals"] occurrence 2` · index.html:164; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-015 | Mobile navigation · 03 X-Ray | Navigate to #scan | `a[href="#scan"] occurrence 3` · index.html:165; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-016 | Mobile navigation · 04 Branch | Navigate to #branch-workflow | `a[href="#branch-workflow"] occurrence 2` · index.html:166; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-017 | Mobile navigation · 05 Profile | Navigate to #profile-form | `a[href="#profile-form"] occurrence 2` · index.html:167; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-018 | Mobile navigation · 06 Identity | Navigate to #identity | `a[href="#identity"] occurrence 2` · index.html:168; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-019 | Mobile navigation · 07 FAQ | Navigate to #faq | `a[href="#faq"] occurrence 2` · index.html:169; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-020 | page · Scan a repository | Navigate to #scan | `a[href="#scan"] occurrence 4` · index.html:172; app.js | Local anchor | None | N · mobile or desktop click | PASS_BROWSER |
| UI-021 | page · GitHub | Navigate to https://github.com | `a[href="https://github.com"] occurrence 2` · index.html:173; app.js | External destination | None | N · mobile or desktop click | PASS_BROWSER |
| UI-022 | top · Scan a repository | Navigate to #scan | `a[href="#scan"] occurrence 5` · index.html:191; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-023 | top · See a sample report | Activate See a sample report | `button#sample-cta` · index.html:196; app.js | Local UI | None | C · browser interaction | PASS_BROWSER |
| UI-024 | top · Scroll to inspect ↓ | Navigate to #product | `a[href="#product"] occurrence 3` · index.html:258; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-025 | product · Run your first X-Ray | Navigate to #scan | `a[href="#scan"] occurrence 6` · index.html:271; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-026 | product · Run an X-Ray | Navigate to #scan | `a[href="#scan"] occurrence 7` · index.html:296; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-027 | product · Preview a safe plan | Navigate to #branch-workflow | `a[href="#branch-workflow"] occurrence 3` · index.html:312; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-028 | product · Improve your profile | Navigate to #profile-form | `a[href="#profile-form"] occurrence 3` · index.html:328; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-029 | product · Discover your direction | Navigate to #identity | `a[href="#identity"] occurrence 3` · index.html:348; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-030 | how-it-works · Try it on a repo | Navigate to #scan | `a[href="#scan"] occurrence 8` · index.html:360; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-031 | signals · Documentation Can a stranger understand this repo? → | Activate Documentation Can a stranger understand this repo? → | `button#signal-tab-docs` · index.html:422; app.js | Local report or sample | None | N / C · click signal tab | PASS_BROWSER |
| UI-032 | signals · Activity Is the project still moving? → | Activate Activity Is the project still moving? → | `button#signal-tab-activity` · index.html:427; app.js | Local report or sample | None | N / C · click signal tab | PASS_BROWSER |
| UI-033 | signals · Risk What could hurt trust or safety? → | Activate Risk What could hurt trust or safety? → | `button#signal-tab-risk` · index.html:432; app.js | Local report or sample | None | N / C · click signal tab | PASS_BROWSER |
| UI-034 | signals · Community Who else can find and use it? → | Activate Community Who else can find and use it? → | `button#signal-tab-community` · index.html:437; app.js | Local report or sample | None | N / C · click signal tab | PASS_BROWSER |
| UI-035 | signals · Scan your own | Navigate to #scan | `a[href="#scan"] occurrence 9` · index.html:451; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-036 | scan · repo-url | Enter repo-url | `input#repo-url` · index.html:469; app.js | POST /api/scan or local token dialog | None | J / N · local scan fixture | PASS_BROWSER |
| UI-037 | scan · Run X-Ray | Activate Run X-Ray | `button#scan-button` · index.html:470; app.js | POST /api/scan or local token dialog | None | J / N · local scan fixture | PASS_BROWSER |
| UI-038 | scan · primer/octicons | Activate primer/octicons | `button [primer/octicons]` · index.html:478; app.js | POST /api/scan or local token dialog | None | J / N · local scan fixture | PASS_BROWSER |
| UI-039 | scan · github/explore | Activate github/explore | `button [github/explore]` · index.html:479; app.js | POST /api/scan or local token dialog | None | J / N · local scan fixture | PASS_BROWSER |
| UI-040 | scan · facebook/react | Activate facebook/react | `button [facebook/react]` · index.html:480; app.js | POST /api/scan or local token dialog | None | J / N · local scan fixture | PASS_BROWSER |
| UI-041 | scan · Add token | Open the token dialog | `button#token-button` · index.html:485; app.js | Local dialog and tab sessionStorage | User-supplied token | C / N · open and use the token dialog | PASS_BROWSER |
| UI-042 | branch-workflow · Sign in with GitHub | Navigate to /auth/github | `a[href="/auth/github"] occurrence 1` · index.html:504; app.js | GET /auth/github, callback | GitHub App for sign-in or write | J · local GitHub fixture | PASS_BROWSER |
| UI-043 | branch-workflow · Sign out | Activate Sign out | `button#branch-logout` · index.html:505; app.js | POST /api/logout | Session and CSRF for writes | J · local GitHub fixture | PASS_BROWSER |
| UI-044 | branch-workflow · View audit history | Activate View audit history | `button#branch-history` · index.html:506; app.js | GET /api/branch/audit | GitHub App for sign-in or write | J · local GitHub fixture | PASS_BROWSER |
| UI-045 | branch-workflow · Inspect repository structure | Activate Inspect repository structure | `button#branch-inspect` · index.html:509; app.js | POST /api/branch/inspect | None for preview | J · local GitHub fixture | PASS_BROWSER |
| UI-046 | branch-workflow · Generate branch preview | Activate Generate branch preview | `button#branch-preview` · index.html:511; app.js | POST /api/branch/preview | None for preview | J · local GitHub fixture | PASS_BROWSER |
| UI-047 | branch-workflow · branch-confirm | Select branch-confirm | `input#branch-confirm` · index.html:515; app.js | Local confirmation | None for preview | J · local GitHub fixture | PASS_BROWSER |
| UI-048 | branch-workflow · Create branch and pull request | Activate Create branch and pull request | `button#branch-execute` · index.html:516; app.js | POST /api/branch/execute | Session and CSRF for writes | J · local GitHub fixture | PASS_BROWSER |
| UI-049 | identity · profile-username | Enter profile-username | `input#profile-username` · index.html:531; app.js | POST /api/profile / browser download | None | J · local profile fixture | PASS_BROWSER |
| UI-050 | identity · Load profile | Activate Load profile | `button [Load profile]` · index.html:532; app.js | POST /api/profile / browser download | None | J · local profile fixture | PASS_BROWSER |
| UI-051 | identity · Download profile README | Activate Download profile README | `button#profile-export` · index.html:536; app.js | POST /api/profile / browser download | None | J · local profile fixture | PASS_BROWSER |
| UI-052 | identity · Generate profile snapshot | Activate Generate profile snapshot | `button#identity-button` · index.html:537; app.js | Local UI | None | J · snapshot and download | PASS_BROWSER |
| UI-053 | identity · Download snapshot | Activate Download snapshot | `button#identity-download` · index.html:542; app.js | Local UI | None | J · snapshot and download | PASS_BROWSER |
| UI-054 | faq · Read the GitHub REST docs | Navigate to https://docs.github.com/en/rest | `a[href="https://docs.github.com/en/rest"] occurrence 1` · index.html:627; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-055 | faq · Does OrbitHub modify my repository? + | Expand or collapse this FAQ answer | `summary [Does OrbitHub modify my repository? +]` · index.html:632; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-056 | faq · Do I need to sign in? + | Expand or collapse this FAQ answer | `summary [Do I need to sign in? +]` · index.html:636; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-057 | faq · What does the X-Ray actually check? + | Expand or collapse this FAQ answer | `summary [What does the X-Ray actually check? +]` · index.html:640; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-058 | faq · Can it scan private repositories? + | Expand or collapse this FAQ answer | `summary [Can it scan private repositories? +]` · index.html:644; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-059 | faq · Is OrbitHub affiliated with GitHub? + | Expand or collapse this FAQ answer | `summary [Is OrbitHub affiliated with GitHub? +]` · index.html:648; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-060 | faq · Where does my data go? + | Expand or collapse this FAQ answer | `summary [Where does my data go? +]` · index.html:652; app.js | Local UI | None | J · expand each answer | PASS_BROWSER |
| UI-061 | cta · Scan a repository | Navigate to #scan | `a[href="#scan"] occurrence 10` · index.html:666; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-062 | cta · Explore the modules | Navigate to #product | `a[href="#product"] occurrence 4` · index.html:667; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-063 | footer · OrbitHub home | Navigate to #top | `a[href="#top"] occurrence 2` · index.html:677; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-064 | footer · GitHub | Navigate to https://github.com | `a[href="https://github.com"] occurrence 3` · index.html:685; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-065 | footer · GitHub REST API documentation | Navigate to https://docs.github.com/en/rest | `a[href="https://docs.github.com/en/rest"] occurrence 2` · index.html:686; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-066 | footer · Scan a repository | Navigate to #scan | `a[href="#scan"] occurrence 11` · index.html:687; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-067 | footer · Repo X-Ray | Navigate to #product | `a[href="#product"] occurrence 5` · index.html:692; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-068 | footer · Branch Preview | Navigate to #branch-workflow | `a[href="#branch-workflow"] occurrence 4` · index.html:693; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-069 | footer · Profile | Navigate to #profile-form | `a[href="#profile-form"] occurrence 4` · index.html:694; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-070 | footer · Identity | Navigate to #identity | `a[href="#identity"] occurrence 4` · index.html:695; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-071 | footer · GitHub REST API | Navigate to https://docs.github.com/en/rest | `a[href="https://docs.github.com/en/rest"] occurrence 3` · index.html:699; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-072 | footer · Octicons | Navigate to https://primer.style/octicons/ | `a[href="https://primer.style/octicons/"] occurrence 1` · index.html:700; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-073 | footer · Mona Sans | Navigate to https://github.com/github/mona-sans | `a[href="https://github.com/github/mona-sans"] occurrence 1` · index.html:701; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-074 | footer · GitHub brand elements | Navigate to https://brand.github.com/graphic-elements | `a[href="https://brand.github.com/graphic-elements"] occurrence 1` · index.html:702; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-075 | footer · FAQ | Navigate to #faq | `a[href="#faq"] occurrence 3` · index.html:706; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-076 | footer · Trust & safety | Navigate to #trust | `a[href="#trust"] occurrence 1` · index.html:707; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-077 | footer · hello@orbithub.dev | Navigate to mailto:hello@orbithub.dev | `a[href="mailto:hello@orbithub.dev"] occurrence 1` · index.html:708; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-078 | footer · Octicons | Navigate to https://primer.style/octicons/ | `a[href="https://primer.style/octicons/"] occurrence 2` · index.html:713; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-079 | footer · Mona Sans | Navigate to https://github.com/github/mona-sans | `a[href="https://github.com/github/mona-sans"] occurrence 2` · index.html:713; app.js | External destination | None | N · click and verify destination | PASS_BROWSER |
| UI-080 | footer · Back to top ↑ | Navigate to #top | `a[href="#top"] occurrence 3` · index.html:714; app.js | Local anchor | None | N · click and verify destination | PASS_BROWSER |
| UI-081 | token-dialog · Close token dialog | Activate Close token dialog | `button [Close token dialog]` · index.html:725; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-082 | token-dialog · token-input | Enter token-input | `input#token-input` · index.html:732; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-083 | token-dialog · Show token | Activate Show token | `button#token-reveal` · index.html:733; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-084 | token-dialog · Remove token | Activate Remove token | `button#token-remove` · index.html:739; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-085 | token-dialog · Cancel | Activate Cancel | `button [cancel]` · index.html:741; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-086 | token-dialog · Save token | Activate Save token | `button [save]` · index.html:742; app.js | Tab sessionStorage | User-supplied token | C / N · synthetic token and dialog | PASS_BROWSER |
| UI-087 | fix-dialog · Close fix preview | Activate Close fix preview | `button#fix-close` · index.html:757; app.js | Local draft / clipboard or download | None | J / N · draft dialog | PASS_BROWSER |
| UI-088 | fix-dialog · fix-select | Select fix-select | `select#fix-select` · index.html:761; app.js | Local draft / clipboard or download | None | J / N · draft dialog | PASS_BROWSER |
| UI-089 | fix-dialog · Copy file | Activate Copy file | `button#fix-copy` · index.html:767; app.js | Local draft / clipboard or download | None | J / N · draft dialog | PASS_BROWSER |
| UI-090 | fix-dialog · Download file | Activate Download file | `button#fix-download` · index.html:768; app.js | Local draft / clipboard or download | None | J / N · draft dialog | PASS_BROWSER |

## Dynamic controls

| ID | Screen and control | Expected behavior | Implementation | Endpoint / data | Authorization | Test and verification method | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| D01 | Scan · Cancel scan | Abort the active request | app.js | POST /api/scan | None | J · held request and cancellation | PASS_BROWSER |
| D02 | Scan · Try again | Retry the failed scan | app.js | POST /api/scan | None | J · simulated failure then retry | PASS_BROWSER |
| D03 | Scan error · Add token | Open the token dialog | app.js | Local dialog | None | J · click after rate limit | PASS_BROWSER |
| D04 | Report · Findings tab | Display findings | app.js | Local report | None | N · click each report tab | PASS_BROWSER |
| D05 | Report · Signals tab | Display signal details | app.js | Local report | None | N · click each report tab | PASS_BROWSER |
| D06 | Report · Safe plan tab | Display available drafts | app.js | Local report | None | N · click each report tab | PASS_BROWSER |
| D07 | Report · Export | Download Markdown | app.js | Browser download | None | J · download report | PASS_BROWSER |
| D08 | Safe plan · Copy plan | Copy proposed tasks | app.js | Clipboard | Clipboard permission | J · clipboard and toast | PASS_BROWSER |
| D09 | Safe plan · Preview draft | Open the selected draft | app.js | Generated draft | None | N · click each sample draft | PASS_BROWSER |
| D10 | Finding · Preview fix | Open matching draft when available | app.js | Generated draft | None | J · click a finding preview | PASS_BROWSER |
| D11 | Report · Repository title | Open repository | app.js | GitHub URL | None | N · intercept and verify sample destination | PASS_BROWSER |
| D12 | Report · Open | Open repository | app.js | GitHub URL | None | N · intercept and verify sample destination | PASS_BROWSER |
| D13 | Branch · Draft checkbox | Select a draft for preview | app.js | POST /api/branch/preview | None | J · select .gitignore | PASS_BROWSER |
| D14 | Branch · Move checkbox | Include the selected move | app.js | POST /api/branch/preview | None | J · select diagram.png | PASS_BROWSER |
| D15 | Branch · Delete checkbox | Include the selected deletion | app.js | POST /api/branch/preview | None | J · select build.log | PASS_BROWSER |
| D16 | Branch · Review rollback | Check recorded branch and open PRs | app.js | POST /api/branch/rollback | Session, CSRF, write permission | J · open PR rejection; unit test for manual review | PASS_BROWSER |
| D17 | Branch · Copy conditional deletion command | Copy the manual command | app.js | Clipboard | Session and successful review | J · copy after simulated review | PASS_BROWSER |
| D18 | Branch · View pull request | Open the returned PR URL | app.js | GitHub URL | Session | J · mocked PR creation; link destination unverified | PASS_MOCK |
| D19 | Branch · Restore selection after sign-in | Restore scan and selected draft | app.js | POST /api/scan | Session | J · sign-in and scan restoration | PASS_BROWSER |
| D20 | Branch · Restore organization selection | Restore selected moves and deletes | app.js | POST /api/branch/inspect | Session | J · sign in after selecting a move and deletion | PASS_BROWSER |

Dynamic signal tabs, token controls, FAQ summaries, and dialog controls are included in the static rows. UI verification covers the available fixture variants. Real OAuth consent, GitHub writes, external site availability, OS mail handlers and other browser engines remain BLOCKED.
