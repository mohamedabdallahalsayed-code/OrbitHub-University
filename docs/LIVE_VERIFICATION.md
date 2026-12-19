# Live verification

## Integration preflight

Use a disposable repository owned by a test organization. Set the GitHub App
callback to `<origin>/auth/callback` and the setup URL to `<origin>/auth/setup`.
Grant Metadata read, Contents read/write and Pull requests read/write. Install
the app only on the designated repository. Set `GITHUB_APP_SLUG` to enable the
installation link. Keep client credentials in a private environment or secret
store. Never include them in logs or reports.

For a read-only authenticated check, privately set the following variables
after selecting the exact test organization and repository. Replace the example
with that repository. Do not set the write approval flag.

```powershell
$env:ORBITHUB_LIVE_TEST_MODE = 'read-only'
$env:ORBITHUB_LIVE_TEST_REPO = 'test-org/disposable-repo'
$env:ORBITHUB_APPROVED_TEST_REPO = 'test-org/disposable-repo'
node --env-file-if-exists=.env scripts/check-integration.cjs
npm start
```

The offline check reports configuration booleans only. Sign in, find connected
repositories, select the designated repository, scan it and verify access.
The server ignores setup URL installation IDs. It checks the user token,
repository push rights and the app installation. Read-only mode blocks branch
execution and rollback review. The preflight requires an organization-owned
repository. Stop the process and remove the three test variables afterward.

## Write approval gate

Real branch, commit and pull request creation remain blocked until the owner
explicitly approves the exact organization, repository and operations. Before
requesting approval, identify the selected file changes, new branch, commit
and PR, the required permissions, and the cleanup implications. A successful
read-only preflight does not authorize writes. Enable write test mode only after
that approval. No PR is merged automatically. Manual cleanup requires separate
review and approval.

Public read-only checks can be run with `node scripts/verify-public.cjs`. The script scans five public repositories twice and loads the public octocat profile twice. It reports response times, upstream request counts, cache hits and RSS change. GitHub quotas and network access can prevent completion.

## GitHub App acceptance

Real authorization and writes require a dedicated disposable public repository and explicit approval from its owner. Do not use the team repository or another production repository. No live write is authorized by the local test suite.

1. Obtain approval for the exact repository and intended branch and PR operations. Register a GitHub App with callback `http://localhost:4173/auth/callback`. Grant Contents read/write, Pull requests read/write and Metadata read. Install it only on the approved disposable repository.
2. Put the app client ID and secret in the local protected `.env` file. Keep the file out of Git. Use `npm start` from the repository root. Do not share credentials in chat or terminal output.
3. For the acceptance server, configure the following environment variables privately. Replace the example with the exact approved repository. The server rejects mismatched names and the OrbitHub team repository. These settings constrain branch endpoints to the one repository.

```powershell
$env:ORBITHUB_LIVE_TEST_MODE = '1'
$env:ORBITHUB_LIVE_TEST_REPO = 'approved-owner/disposable-repo'
$env:ORBITHUB_APPROVED_TEST_REPO = 'approved-owner/disposable-repo'
$env:ORBITHUB_ALLOW_LIVE_TEST_WRITES = 'I_APPROVE_DISPOSABLE_REPOSITORY_WRITES'
npm start
```

4. Open the local site, scan the approved repository and inspect its structure. Select only changes approved for this test. Generate a preview, sign in, regenerate the preview and inspect every operation. Confirm creation once. Verify the new OrbitHub branch, commit and pull request directly on GitHub. Check the local audit history against those objects.
5. Exercise sign-out and sign-in again. Verify a user without installation or push permission cannot execute. Check that cancelling consent preserves an existing session. Real refresh can be verified when GitHub issues an expiring token and the refresh threshold is reached.
6. For rollback review, close only the pull request created by this test. Review the recorded branch in OrbitHub and recheck its SHA and open PRs on GitHub. The offered command uses a SHA lease. Any manual deletion requires separate approval and a final GitHub review. Never delete an existing branch.
7. Stop the server and remove the four live-test environment variables. Retain the audit log securely. Record actual results and any failures without recording tokens.

If any prerequisite is unavailable, leave live verification **BLOCKED**. Browser and HTTP tests use fixtures and cannot establish real GitHub behavior.
