const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.route('https://**/*', route => route.abort());
});

test('responsive landing and navigation remain usable', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Turn your GitHub into a clear signal.' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width <= 1024) {
      await page.locator('#menu-toggle').click();
      await expect(page.locator('#mobile-menu a').first()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('#menu-toggle')).toBeFocused();
    }
  }
  expect(errors).toEqual([]);
});

test('keyboard form, token dialog and signal semantics', async ({ page }) => {
  await page.goto('/');
  await page.locator('#token-button').click();
  const input = page.locator('#token-input');
  await input.fill('invalid'); await input.press('Enter');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#token-error')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#token-dialog')).toBeHidden();
  await page.locator('#signal-tab-docs').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#signal-tab-activity')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#signal-panel')).toHaveAttribute('aria-labelledby', 'signal-tab-activity');
});

test('scan, findings and preview use the local GitHub fixture', async ({ page }) => {
  await page.goto('/');
  await page.locator('#repo-url').fill('student/project');
  await page.locator('#scan-button').click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await page.locator('#branch-inspect').click();
  await expect(page.locator('#branch-organization')).toBeVisible();
  await page.locator('#branch-files input').first().check();
  await page.locator('#branch-preview').click();
  await expect(page.locator('#branch-plan')).toBeVisible();
  await expect(page.locator('#branch-execute')).toBeDisabled();
});

test('sign-in, permission preflight and confirmed PR use only local fixtures', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#branch-login')).toBeVisible();
  // The request context shares the browser cookie jar and avoids engine-specific redirect interception.
  const login = await page.request.get('/auth/github', { maxRedirects: 0 });
  const state = new URL(login.headers().location).searchParams.get('state');
  const callback = await page.request.get('/auth/callback?code=test&state=' + state, { maxRedirects: 0 });
  expect(callback.status()).toBe(302);
  expect((await (await page.request.get('/api/session')).json()).login).toBe('student');
  await page.goto('/#branch-workflow');
  await page.reload();
  await expect(page.locator('#branch-session')).toContainText('Signed in as student');
  await page.locator('#connected-load').click();
  await expect(page.locator('#connected-repositories')).toHaveValue('student/project');
  await page.locator('#connected-use').click();
  await expect(page.locator('#dashboard')).toContainText('student/project');
  await page.locator('#branch-verify').click();
  await expect(page.locator('#connection-status')).toContainText('verified');
  await page.locator('#branch-files input').first().check();
  await page.locator('#branch-preview').click();
  await expect(page.locator('#branch-plan')).toBeVisible();
  await page.locator('#branch-confirm').check();
  await page.locator('#branch-execute').click();
  await expect(page.locator('#branch-status')).toContainText('Pull request created');
});

test('profile and accessibility landmarks have names', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toHaveCount(1);
  await expect(page.getByRole('textbox', { name: 'GitHub username' })).toBeVisible();
  await page.locator('#profile-username').fill('student');
  await page.locator('#profile-form button').click();
  await expect(page.locator('#profile-export')).toBeVisible();
  const unlabeled = await page.locator('input:not([type=hidden]), select').evaluateAll(nodes => nodes.filter(node => {
    if (!node.getClientRects().length) return false;
    return !node.getAttribute('aria-label') && !node.getAttribute('aria-labelledby') && !node.labels?.length;
  }).length);
  expect(unlabeled).toBe(0);
});

test('primary actions have visible keyboard focus and sufficient contrast', async ({ page }) => {
  await page.goto('/');
  const action = page.locator('.hero-actions .btn-primary');
  await action.focus();
  await page.keyboard.press('ArrowRight');
  const style = await action.evaluate(el => {
    const s = getComputedStyle(el);
    return { foreground: s.color, background: s.backgroundColor, outline: s.outlineStyle, width: s.outlineWidth };
  });
  const luminance = color => {
    const rgb = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => {
      const c = v / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
    });
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  const a = luminance(style.foreground), b = luminance(style.background);
  expect((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toBeGreaterThanOrEqual(4.5);
  await expect(action).toBeFocused();
  expect(style.outline).not.toBe('none');
  expect(parseFloat(style.width)).toBeGreaterThan(0);
});
