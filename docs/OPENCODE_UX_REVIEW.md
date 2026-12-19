# OrbitHub — Frontend Usability & Accessibility Review

## Scope and method

Audit of the static frontend (`index.html`, `styles.css`, `app.js`) and focused
browser tests added for the integrated Chromium run. No real GitHub requests
were made by this worktree.

The review covered keyboard traversal and focus order, visible focus
indicators, inline validation semantics, scan loading and error feedback, mobile
menu focus containment, touch targets and contrast. Codex performed the final
browser and responsive checks after integration.

## Findings and changes

| Area | Finding | Change |
| --- | --- | --- |
| Focus indicator | `:focus-visible` used green `#0fbf3e` only (2.46:1 on white) and changed `border-radius` to 4px on every focused control. | Added a two-tone indicator in `styles.css`: 3px `--lilac-deep` outline with a `--green-1` halo, without mutating component shape. |
| Repository validation | Invalid input only triggered a transient toast; the input had no `aria-invalid`/error association and no persistent error text. | Added `#repo-error` (`role="alert"`) in `index.html`; `app.js` sets/clears `aria-invalid`, error text, focus, and field state on submit/input. |
| Token validation | Invalid token showed an error visually but did not expose invalid state or associate the note/error with the field. | Added `aria-describedby`, `aria-errormessage`, and `aria-invalid` handling on `#token-input`; error clears on input and reopen in `app.js`. |
| Scan loading/status | Progress bar had no progressbar semantics, busy state was not announced, and loading helper/log text used low-contrast `--muted-2` on dark (2.93:1). | Added `aria-busy`, `role="progressbar"`, `aria-valuenow`/`aria-valuetext` updates, and switched loading secondary text to `--gray-3` in `app.js`/`styles.css`. |
| Scan errors | Error state was announced but focus stayed behind; retry context could be missed by keyboard users. | `.scan-error` is focusable (`tabindex="-1"`) and receives programmatic focus; cancel restores focus to the scan button in `app.js`. |
| Mobile menu | Opening the menu left background content reachable and let Tab escape into the page; closing did not return focus. | `app.js` moves focus into the menu, traps Tab/Shift+Tab within toggle + menu, marks `#main` and `.footer` `inert`, and returns focus to the toggle on Escape. |
| Touch targets & small text | Chips, token link, footer links, menu toggle, and several small labels were undersized or too small/low contrast. | Increased target sizes and minimum heights, raised helper/meta/error text sizes and contrast, and adjusted disabled/loading button styling in `styles.css`. |
| Dialogs & narrow viewports | Error layout could squeeze text/buttons on small screens; dialogs used only `vh` max-height. | Added wrapping/left accent to error panels, `dvh` dialog height with mobile width, and responsive `.scan-error`/dialog tweaks in `styles.css`. |
| Navigation semantics | Skip link did not move focus to `<main>`; active desktop nav lacked current-page state. | Added `tabindex="-1"` to `#main` and `aria-current="location"` updates for the active nav link. |

## Tests added

`tests/e2e/opencode-ux.spec.cjs` adds focused Chromium coverage for:

1. Invalid repository input: visible persistent `role="alert"` error, `aria-invalid`, describedby/errormessage wiring, focus retention, no scan request, and clearing on input.
2. Token dialog: inline error visibility, `aria-invalid`, field/error associations, clearing on edit, and reset on reopen.
3. Mobile menu: focus moves to the first menu link, background `inert` state and rejected focus, Tab/Shift+Tab containment, and Escape closing the menu while restoring focus to the toggle.

## Verification

Codex reviewed the worktree changes and ran the integrated suite. The final
results were 68 Node tests and 34 Chromium tests passed, including the three
focused UX tests and six follow-up review regressions. The visual QA script also checked desktop, tablet and mobile
layouts. See [the continuation report](CONTINUATION_REPORT.md) for measurements
and verification boundaries.

## Limitations

- Verification is Chromium-only via Playwright; Firefox/Safari behavior and real screen-reader passes (NVDA/JAWS/VoiceOver) were not performed.
- Tests use local fixtures and mocked scan routes; no live GitHub or OAuth calls were exercised.
- The mobile menu uses focus trapping and `inert` background handling but is not marked as a modal dialog; its disclosure-button semantics are intentional.
- Some decorative/mono metadata labels remain small by design; only primary helper, status, and error text was raised.
- WebGL visual fallback was left as existing behavior; no new animation or reduced-motion work was added beyond existing preferences.
