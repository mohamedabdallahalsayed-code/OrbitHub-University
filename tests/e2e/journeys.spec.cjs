const { test, expect } = require('@playwright/test');

test('scan, review, authorize and create a PR using mocked GitHub', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://**/*', route => route.abort());
  await page.route('**/auth/github', async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    const state = new URL(response.headers().location).searchParams.get('state');
    const callback = 'http://localhost:4175/auth/callback?code=test&state=' + state;
    return route.fulfill({ response, headers: { ...response.headers(), location: callback } });
  });
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await page.locator('[data-fix]').first().click();
  await expect(page.locator('#fix-dialog')).toBeVisible();
  await page.locator('#fix-close').click();
  const download = page.waitForEvent('download');
  await page.locator('#dashboard [data-export]').first().click();
  expect((await download).suggestedFilename()).toMatch(/\.md$/);
  await page.locator('#branch-files input[value=".gitignore"]').check();
  await page.getByRole('button', { name: 'Generate branch preview' }).click();
  await expect(page.locator('#branch-operations')).toContainText('CREATE');
  await expect(page.getByRole('button', { name: 'Create branch and pull request' })).toBeDisabled();
  await page.getByRole('link', { name: 'Sign in with GitHub' }).click();
  await expect(page.locator('#branch-session')).toContainText('Signed in as student');
  await expect(page.locator('#branch-status')).toContainText('Scan restored');
  await page.getByRole('button', { name: 'Generate branch preview' }).click();
  await expect(page.locator('#branch-plan')).toBeVisible();
  await page.locator('#branch-confirm').check();
  await page.getByRole('button', { name: 'Create branch and pull request' }).click();
  await expect(page.locator('#branch-status')).toContainText('Pull request created');
  const prLink = page.getByRole('link', { name: 'View pull request' });
  await expect(prLink).toHaveAttribute('href', 'https://github.com/student/project/pull/1');
  await page.getByRole('button', { name: 'View audit history' }).click();
  await expect(page.locator('#branch-audit')).toContainText('executed');
  await page.getByRole('button', { name: 'Review rollback' }).click();
  await expect(page.locator('#branch-status')).toContainText('Close the pull request');
  await page.route('**/api/branch/rollback', route => route.fulfill({ json: {
    manualRequired: true, command: 'git push --force-with-lease=refs/heads/orbithub/cleanup-test:abc origin :refs/heads/orbithub/cleanup-test'
  } }));
  await page.getByRole('button', { name: 'Review rollback' }).click();
  await expect(page.locator('#branch-status')).toContainText('Manual deletion required');
  await page.getByRole('button', { name: 'Copy conditional deletion command' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('--force-with-lease=');
  await page.locator('#profile-username').fill('student');
  await page.getByRole('button', { name: 'Load profile' }).click();
  await expect(page.locator('#profile-details')).toContainText('1 public repositories');
  await expect(page.locator('#identity-notes')).toContainText('JavaScript');
  await expect(page.getByRole('button', { name: 'Download profile README' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#branch-session')).toContainText('Sign in');
  expect(errors).toEqual([]);
});

test('mobile navigation, demo, invalid input and rate limits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toBeVisible();
  await page.getByRole('link', { name: '04 Branch' }).click();
  await expect(page.locator('#branch-workflow')).toBeVisible();
  await page.getByRole('button', { name: 'See a sample report' }).click();
  await expect(page.locator('#dashboard')).toContainText('Sample');
  await page.locator('#repo-url').fill('invalid');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#scan-input-wrap')).toHaveClass(/is-error/);
  await page.route('**/api/scan', route => route.fulfill({ status: 429, json: { error: { code: 'rate-limit', message: 'GitHub API rate limit reached.', details: { source: 'github', kind: 'primary', tokenHelpful: true } } } }));
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#dashboard')).toContainText('GitHub API rate limit reached');
  await page.locator('#dashboard [data-open-token]').click();
  await expect(page.locator('#token-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close token dialog' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('organization options require selection and show link updates before confirmation', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await expect(page.locator('#branch-preview')).toBeDisabled();
  await page.locator('#branch-inspect').click();
  await expect(page.locator('#branch-organization')).toContainText('Move diagram.png');
  await expect(page.locator('#branch-organization')).toContainText('Delete build.log');
  await page.locator('#branch-organization input[value="diagram.png"]').check();
  await page.locator('#branch-organization input[value="build.log"]').check();
  await page.locator('#branch-files input[value="README.md"]').check();
  await page.locator('#branch-preview').click();
  await expect(page.locator('#branch-operations')).toContainText('MOVE');
  await expect(page.locator('#branch-operations')).toContainText('DELETE');
  await expect(page.locator('#branch-operations')).toContainText('UPDATE');
  await expect(page.locator('#branch-operations')).toContainText('Append:');
  await expect(page.locator('#branch-operations')).not.toContainText('![Diagram]');
  await expect(page.locator('#branch-execute')).toBeDisabled();
  await page.locator('#branch-organization input[value="diagram.png"]').uncheck();
  await expect(page.locator('#branch-plan')).toBeHidden();
  await page.locator('#branch-organization input[value="diagram.png"]').check();
  await page.route('**/auth/github', async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    const state = new URL(response.headers().location).searchParams.get('state');
    return route.fulfill({ response, headers: { ...response.headers(),
      location: 'http://localhost:4175/auth/callback?code=test&state=' + state } });
  });
  await page.locator('#branch-login').click();
  await expect(page.locator('#branch-status')).toContainText('Scan restored');
  await expect(page.locator('#branch-organization input[value="diagram.png"]')).toBeChecked();
  await expect(page.locator('#branch-organization input[value="build.log"]')).toBeChecked();
  await expect(page.locator('#branch-files input[value="README.md"]')).toBeChecked();
  await expect(page.locator('#branch-execute')).toBeDisabled();
});

test('report tabs, draft selection, copy and downloads remain local', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.locator('#sample-cta').click();
  const findings = page.locator('#report-tab-findings');
  const signals = page.locator('#report-tab-signals');
  const plan = page.locator('#report-tab-plan');
  await findings.focus();
  await findings.press('ArrowRight');
  await expect(signals).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#report-panel-signals')).toBeVisible();
  await signals.press('End');
  await expect(plan).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#report-panel-plan')).toBeVisible();
  await page.locator('[data-copy-plan]').click();
  await expect(page.locator('#toast')).toContainText('Plan copied');
  await page.locator('#report-panel-plan [data-fix]').first().click();
  await expect(page.locator('#fix-dialog')).toBeVisible();
  const select = page.locator('#fix-select');
  const values = await select.locator('option').evaluateAll(options => options.map(o => o.value));
  expect(values.length).toBeGreaterThan(1);
  await select.selectOption(values[1]);
  await page.locator('#fix-copy').click();
  await expect(page.locator('#toast')).toContainText('Copied');
  expect((await page.evaluate(() => navigator.clipboard.readText())).length).toBeGreaterThan(0);
  const download = page.waitForEvent('download');
  await page.locator('#fix-download').click();
  expect((await download).suggestedFilename()).toBeTruthy();
  await page.locator('#fix-close').click();
  await expect(page.locator('#fix-dialog')).toBeHidden();
});

test('cancel, retry and FAQ recovery with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', route => route.abort());
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  let attempts = 0;
  await page.route('**/api/scan', async route => {
    attempts++;
    if (attempts === 1) {
      await hold;
      try { await route.fulfill({ status: 503, json: { error: { message: 'Busy' } } }); } catch { /* cancelled */ }
    } else if (attempts === 2) {
      await route.fulfill({ status: 503, json: { error: { message: 'Busy' } } });
    } else await route.continue();
  });
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await page.getByRole('button', { name: 'Cancel scan' }).click();
  release();
  await expect(page.locator('#dashboard')).toContainText('Your report will appear here');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#dashboard')).toContainText('Busy');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  for (const item of await page.locator('#faq details').all()) {
    if (await item.getAttribute('open') !== null) await item.locator('summary').click();
    await item.locator('summary').click();
    await expect(item).toHaveAttribute('open', '');
  }
});

test('public profile export and identity snapshot survive a later scan', async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.locator('#profile-username').fill('student');
  await page.getByRole('button', { name: 'Load profile' }).click();
  await expect(page.locator('#profile-status')).toContainText('public repositories');
  await expect(page.locator('#identity-hint')).toContainText('loaded profile');
  await page.getByRole('button', { name: 'Generate profile snapshot' }).click();
  await expect(page.locator('#identity-snapshot-text')).toContainText('student');
  const snapshot = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download snapshot' }).click();
  expect((await snapshot).suggestedFilename()).toBe('profile-snapshot.md');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download profile README' }).click();
  expect((await download).suggestedFilename()).toBe('profile-README.md');
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await expect(page.locator('#identity-hint')).toContainText('loaded profile');
  await expect(page.locator('#profile-export')).toBeVisible();
});

test('sample replaces an in-flight scan without a runtime error', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route('**/api/scan', async route => {
    await hold;
    try { await route.fulfill({ status: 503, json: { error: { message: 'Busy' } } }); } catch { /* cancelled */ }
  });
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.getByRole('button', { name: 'Run X-Ray' }).click();
  await page.getByRole('button', { name: 'See a sample report' }).click();
  release();
  await expect(page.getByRole('button', { name: 'Run X-Ray' })).toBeEnabled();
  await expect(page.locator('#dashboard')).toContainText('Sample');
  expect(errors).toEqual([]);
});
test('rate diagnostics distinguish internal limits and remove rejected browser tokens', async ({ page }) => {
  const token = 'ghp_test_fake_12345';
  await page.goto('/');
  await page.evaluate(token => sessionStorage.setItem('orbithub.token', token), token);
  let mode = 'internal';
  await page.route('**/api/scan', async route => {
    expect(route.request().headers().authorization).toBe('Bearer ' + token);
    const error = mode === 'internal'
      ? { code: 'rate-limit', message: 'OrbitHub shared budget exhausted.', details: { source: 'application', kind: 'internal', remaining: 0, authenticated: true } }
      : { code: 'auth', message: 'GitHub rejected the token.', details: { authSource: 'browser-token' } };
    await route.fulfill({ status: mode === 'internal' ? 429 : 401, json: { error } });
  });
  await page.locator('#repo-url').fill('student/project');
  await page.locator('#scan-button').click();
  await expect(page.locator('#dashboard')).toContainText('OrbitHub request limit reached');
  await expect(page.locator('#dashboard')).toContainText('0 requests remaining');
  await expect(page.locator('#dashboard [data-open-token]')).toHaveCount(0);
  mode = 'auth';
  await page.locator('#scan-button').click();
  await expect(page.locator('#dashboard')).toContainText('GitHub rejected the token.');
  expect(await page.evaluate(() => sessionStorage.getItem('orbithub.token'))).toBeNull();
});
