const { test, expect } = require('@playwright/test');

test('each desktop anchor navigates or dispatches its external destination', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(() => {
    document.addEventListener('click', event => {
      const a = event.target.closest('a');
      if (a && /^(https:|mailto:)/.test(a.getAttribute('href') || '')) {
        event.preventDefault();
        window.lastExternalDestination = a.getAttribute('href');
      }
    }, true);
  });
  const anchors = page.locator('a[href]');
  const count = await anchors.count();
  let checked = 0;
  for (let i = 0; i < count; i++) {
    const link = anchors.nth(i), href = await link.getAttribute('href');
    if (!href || !/^(#|https:|mailto:)/.test(href) || !(await link.isVisible())) continue;
    if (href.startsWith('#')) {
      await expect(page.locator(href)).toBeAttached();
      if (await link.evaluate(el => el.classList.contains('skip-link'))) await link.focus();
      await link.click({ timeout: 4000 });
      await expect(page).toHaveURL(new RegExp(href + '$'));
    } else {
      await link.click({ timeout: 4000 });
      expect(await page.evaluate(() => window.lastExternalDestination)).toBe(href);
    }
    checked++;
  }
  expect(checked).toBeGreaterThan(30);
});

test('every mobile menu link closes the menu and reaches its section', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.evaluate(() => document.addEventListener('click', event => {
    const a = event.target.closest('a');
    if (a && /^https:/.test(a.getAttribute('href') || '')) {
      event.preventDefault(); window.lastExternalDestination = a.getAttribute('href');
    }
  }, true));
  const links = page.locator('#mobile-menu a');
  for (let i = 0; i < await links.count(); i++) {
    await page.locator('#menu-toggle').click();
    const href = await links.nth(i).getAttribute('href');
    await links.nth(i).click();
    if (href.startsWith('#')) await expect(page).toHaveURL(new RegExp(href + '$'));
    else expect(await page.evaluate(() => window.lastExternalDestination)).toBe(href);
    await expect(page.locator('#mobile-menu')).toBeHidden();
    await expect(page.locator('#menu-toggle')).toHaveAttribute('aria-expanded', 'false');
  }
});

test('each example submits its own repository and WebGL fallback remains usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
      if (/webgl|experimental-webgl/i.test(kind)) return null;
      return getContext.call(this, kind, ...args);
    };
  });
  await page.route('https://**/*', route => route.abort());
  const submitted = [];
  await page.route('**/api/scan', async route => {
    submitted.push(route.request().postDataJSON());
    await route.fulfill({ status: 503, json: { error: { message: 'Fixture unavailable' } } });
  });
  await page.goto('/');
  await expect(page.locator('#hero-visual')).toHaveClass(/no-webgl/);
  for (const chip of await page.locator('[data-sample]').all()) {
    const value = await chip.getAttribute('data-sample');
    await chip.click();
    await expect(page.locator('#dashboard')).toContainText('Fixture unavailable');
    const [owner, repo] = value.split('/');
    expect(submitted.at(-1)).toEqual({ owner, repo });
  }
  expect(submitted).toHaveLength(3);
  await page.locator('#sample-cta').click();
  await expect(page.locator('#dashboard')).toContainText('Sample');
});

test('report tabs, every available draft and dialog dismissal work with keyboard', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://**/*', route => route.abort());
  await page.goto('/');
  await page.locator('#sample-cta').click();
  await page.evaluate(() => document.addEventListener('click', event => {
    const a = event.target.closest('#dashboard .report-head a');
    if (a) { event.preventDefault(); window.reportDestination = a.getAttribute('href'); }
  }, true));
  for (const link of await page.locator('#dashboard .report-head a').all()) {
    const href = await link.getAttribute('href');
    await link.click();
    expect(await page.evaluate(() => window.reportDestination)).toBe(href);
    expect(href).toMatch(/^https:\/\/github\.com\//);
  }
  for (const name of ['findings', 'signals', 'plan']) {
    await page.locator('#report-tab-' + name).click();
    await expect(page.locator('#report-panel-' + name)).toBeVisible();
  }
  const drafts = page.locator('#report-panel-plan [data-fix]');
  expect(await drafts.count()).toBeGreaterThan(0);
  for (let i = 0; i < await drafts.count(); i++) {
    const id = await drafts.nth(i).getAttribute('data-fix');
    await drafts.nth(i).click();
    await expect(page.locator('#fix-select')).toHaveValue(id);
    await page.keyboard.press('Escape');
    await expect(page.locator('#fix-dialog')).toBeHidden();
  }
  for (const name of ['docs', 'activity', 'risk', 'community']) {
    await page.locator('#signal-tab-' + name).click();
    await expect(page.locator('#signal-tab-' + name)).toHaveAttribute('aria-selected', 'true');
  }
  await page.locator('#token-button').click();
  await page.getByRole('button', { name: 'Close token dialog' }).click();
  await expect(page.locator('#token-dialog')).toBeHidden();
});
