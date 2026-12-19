# Integration decisions

See [the continuation report](docs/CONTINUATION_REPORT.md) for the latest
integrated changes and verification boundaries.

The website was introduced on main after develop. The fetched develop tip is an ancestor of main, so the feature branch retains both histories. Scanning remains read-only. A separate authenticated, explicitly confirmed workflow supports reviewed documentation and organization changes. Identity describes project direction. See [the acceptance review](docs/ENGINEERING_REVIEW.md) for current verification and limitations.

| Product module | Existing frontend | Source | Required integration | Status |
| --- | --- | --- | --- | --- |
| Repo X-Ray | Scan and report | X-Ray, scanner | Retain documented 30/30/25/15 scoring; share engine with server; add entropy, credential and large-file signals | Integrated |
| Branch | Local fix drafts | Branch | Classify paths and guard proposed changes; authenticated isolated branch and PR only after confirmation | Integrated |
| Profile | Scan owner and identity map | Profile, identity | Public profile and repository statistics; optional pinned data | Integrated |
| Identity | Language and topic map | Identity, additional profile | Explain language-based direction and checklist; use local README generation | Integrated |

## Source inventory

| Repository | Branch and commit | Findings and disposition |
| --- | --- | --- |
| [Primary](https://github.com/Mohamed-Rashwan-Bonus/team-collaboration) | main 7188a0b9bab861e7ee47572c4b9af7855efb1b35 | Static HTML, CSS, JS. Develop predates the website. |
| [X-Ray](https://github.com/alikhaled007/orbithub-xray) | main 702934a9b63c7b7b87391620a1eee47db01e02e2 | TS, C++/WASM, Vitest, optional Upstash. Reuse validation, cache versioning and file-risk rules in JS; retain existing scoring. WASM duplicates scoring. |
| [Branch](https://github.com/mohamedabdallahalsayed-code/OrbitHub-Branch) | chore/orbithub-branch-professionalization-20261209 2f47aa2be930d516e4ae30e8a30f07bd95c2b879 | C++17 planner and TS GitHub App workflow. Port conservative path and ref guards. Eligible temporary files require explicit selection and confirmation for deletion. No automatic merge. |
| [Identity](https://github.com/retaajm1-svg/orbit-hub-identity-module) | main 1e1aba5743fe4d9d5b2cac475190bef233976c25 | C++ classifier, TS payload and README generator. Language evidence and checklist adapted; output schema empty and test script unfinished. |
| [Profile](https://github.com/janaeliela18/OrbitHub) | main bd4b5d73a35b115e6e178b200003cf9ca7ceaee3 | JS fetch and TS GraphQL. Express server imports undeclared Express; reuse public user/repository retrieval without mandatory Redis. |
| [Scanner](https://github.com/basantezzat2007-lgtm/OrbitHub) | main 0e7d2649428b34ffd905ed3727d6a9159d86137d | C++17 and GoogleTest. Port Shannon entropy and credential patterns; never return matched values. |
| [Additional profile](https://github.com/rahmamkamal14/orbithub) | main fd21b67c5711051b7332e1d70325bc0184520c5c | C++ desktop checklist models. Reuse checklist concepts; desktop UI and ownership model are unsuitable for the web. |

Source checks use each repository's package scripts or C++ build instructions. See README for integrated verification and deployment limitations.

## Source verification

- X-Ray `npm ci --ignore-scripts` and `npm test` passed 4 tests. The C++ rule test compiled with `g++ -std=c++17` and passed. The older `task-b-cpp` branch contains the standalone C++ implementation at 36494bf.
- Branch `npm ci --ignore-scripts`, `npm test` and `npm run build` passed 50 tests with 4 skipped and TypeScript checking. The C++ tests compiled with `g++ -std=c++17` and passed 29 of 29.
- Identity `npm ci --ignore-scripts` and `tsc --noEmit` succeeded. Its `npm test` exits with an unimplemented-test message. The C++ program compiled and produced output from the supplied example. The empty output schema is replaced by the validated web identity result.
- Profile `npm ci --ignore-scripts` and `npm run typecheck` succeeded. `npm run test:fetch` encountered GitHub rate limiting and a Windows Node assertion. The Express server also imports an undeclared dependency.
- Scanner GoogleTest sources compiled with `g++ -std=c++17 -pthread` and passed 18 tests. Its filesystem traversal and masked values are excluded from the web scanner.
- Additional profile C++ example compiled and ran. It uses hardcoded desktop data and has no automated test suite.

No team repository was modified during verification.
