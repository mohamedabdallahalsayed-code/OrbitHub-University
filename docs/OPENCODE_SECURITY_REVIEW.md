# OpenCode Security Review

## Scope

Defense-in-depth review of repository organizer operation validation in `backend/organizer.cjs`.

- Branch: `review/orbithub-opencode-security`
- Baseline commit: `a41ce81`
- Changed files: `backend/organizer.cjs`, `tests/opencode-security.test.cjs`, `docs/OPENCODE_SECURITY_REVIEW.md`
- No changes to `backend/core.cjs`, no commits, no pushes, and no live GitHub requests or writes.

## Confirmed Finding

`organizer.validate` accepted caller-supplied operation modes other than `100644` for `create`, `update`, `move`, and `delete`. The downstream `organizer.treeEntries` function trusts `op.mode` for `move`/`delete` and falls back to `op.mode` for `create`/`update`. A caller that bypassed the normal `prepare` path could therefore validate an operation and emit a non-regular tree entry such as a symlink (`120000`) or executable (`100755`).

### Reproduction (Before Fix)

With a tree containing regular `100644` blobs for `README.md`, `diagram.png`, and `debug.log`, `organizer.validate` accepted:

- `create` of `LICENSE` with `mode: '120000'`
- `update` of `README.md` with `mode: '120000'`
- `move` of `diagram.png` to `assets/diagram.png` with `mode: '120000'`
- `delete` of `debug.log` with `mode: '120000'`

Passing the validated operations to `organizer.treeEntries` emitted `mode: '120000'` entries in each case.

## Fix

Updated `organizer.validate` in `backend/organizer.cjs`:

- `create`: rejects any defined `mode` that is not `100644`. Undefined `mode` remains accepted because normal create plans omit it and `treeEntries` defaults to `100644`.
- `update`: rejects any defined `mode` that is not `100644`. Undefined `mode` remains accepted for compatibility with existing prepare-derived updates.
- `move` and `delete`: require the discovered candidate to have mode `100644` and require `op.mode` to exactly equal `candidate.mode`.

`discover` only emits `100644` blob candidates, so move and delete operations derived from `prepare` already satisfy the exact-mode requirement.

## Regression Test

Added `tests/opencode-security.test.cjs` with focused cases covering:

- Rejection of `120000` and `100755` modes for `create`, `update`, `move`, and `delete`.
- Rejection of `move` and `delete` operations with missing `mode`, and acceptance with `100644`.
- Continued acceptance of `create` and `update` with omitted or `100644` modes, and confirmation that `treeEntries` emits `100644` for them.

## Verification

- `node --test tests/opencode-security.test.cjs`: 3 tests passed, 0 failed.
- `node --test tests/organizer.test.cjs`: 4 tests passed, 0 failed.

## Limitations

- Tests are local and use in-memory trees; no live GitHub API writes or remote verification were performed.
- The fix is defense-in-depth at `validate`: code paths must invoke `organizer.validate` before `organizer.treeEntries` for enforcement.
- The normal `prepare` path already filters these modes. Codex reviewed and
  integrated the fix and included its tests in the final regression run.
- `backend/core.cjs` was intentionally left unchanged. Unrelated hardening opportunities were not pursued within this focused scope.
