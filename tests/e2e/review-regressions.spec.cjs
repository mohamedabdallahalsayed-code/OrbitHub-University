const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
});

test('Enter saves or validates the token and reveal resets on reopen', async ({ page }) => {
  await page.goto('/');
  await page.locator('#token-button').click();
  const input = page.locator('#token-input');
  await input.fill('bad');
  await input.press('Enter');
  await expect(page.locator('#token-error')).toBeVisible();
  await page.locator('#token-reveal').click();
  await page.locator('#token-cancel').click();
  await page.locator('#token-button').click();
  await expect(page.locator('#token-reveal')).toHaveAttribute('aria-label', 'Show token');
  await input.fill('ghp_abcdefgh12345678');
  await input.press('Enter');
  await expect(page.locator('#token-dialog')).toBeHidden();
  await expect(page.locator('#api-status-text')).toContainText('Token active');
});

test('mobile menu isolates header controls and focuses the destination', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto('/');
  await page.locator('#menu-toggle').click();
  await expect(page.locator('#mobile-menu a').first()).toBeFocused();
  expect(await page.locator('#site-header .brand').evaluate(el => { el.focus(); return document.activeElement === el; })).toBe(false);
  expect(await page.locator('.header-cta').evaluate(el => el.inert)).toBe(true);
  await page.locator('#mobile-menu nav a[href="#scan"]').press('Enter');
  await expect(page.locator('#scan')).toBeFocused();
  expect(await page.locator('#site-header .brand').evaluate(el => el.inert)).toBe(false);
});

test('failed scans clear previous live signals and focus returns after success', async ({ page }) => {
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.locator('#scan-button').press('Enter');
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await expect(page.locator('#dashboard')).toBeFocused();
  await page.route('**/api/scan', route => route.fulfill({ status: 404, json: { error: { code: 'not-found', message: 'Not found' } } }));
  await page.locator('#repo-url').fill('missing/project');
  await page.locator('#scan-button').click();
  await expect(page.locator('#dashboard')).toContainText('Not found');
  await expect(page.locator('#hero-mode-badge')).toHaveText('Sample');
  await expect(page.locator('#signal-foot-note')).toContainText('Sample data');
  await expect(page.locator('#identity-hint')).toContainText('Sample profile');
});

test('failed profile lookup clears the prior identity and export', async ({ page }) => {
  await page.goto('/');
  await page.locator('#profile-username').fill('student');
  await page.locator('#profile-form button').click();
  await expect(page.locator('#profile-export')).toBeVisible();
  await page.route('**/api/profile', route => route.fulfill({ status: 404, json: { error: { message: 'Profile not found' } } }));
  await page.locator('#profile-username').fill('missing');
  await page.locator('#profile-form button').click();
  await expect(page.locator('#profile-status')).toHaveText('Profile not found');
  await expect(page.locator('#profile-export')).toBeHidden();
  await expect(page.locator('#identity-hint')).toContainText('Sample profile');
});

test('inspection survives selection changes and preview explains invalidation', async ({ page }) => {
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.locator('#scan-button').click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route('**/api/branch/inspect', async route => { const response = await route.fetch(); await hold; await route.fulfill({ response }); });
  await page.locator('#branch-inspect').click();
  await page.locator('#branch-files input').first().check();
  release();
  await expect(page.locator('#branch-organization')).toBeVisible();
  let releasePreview;
  const previewHold = new Promise(resolve => { releasePreview = resolve; });
  await page.route('**/api/branch/preview', async route => { const response = await route.fetch(); await previewHold; await route.fulfill({ response }); });
  await page.locator('#branch-preview').click();
  await page.locator('#branch-files input').first().uncheck();
  await expect(page.locator('#branch-status')).toContainText('Selection changed');
  releasePreview();
  await expect(page.locator('#branch-plan')).toBeHidden();
});

test('profile network failures have a usable message and signal tabs use roving focus', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#signal-tab-activity')).toHaveAttribute('tabindex', '-1');
  await page.route('**/api/profile', route => route.abort('failed'));
  await page.locator('#profile-username').fill('student');
  await page.locator('#profile-form button').click();
  await expect(page.locator('#profile-status')).toContainText('could not be reached');
});
