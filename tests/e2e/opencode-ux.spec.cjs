'use strict';

const { test, expect } = require('@playwright/test');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const REPO_ERROR = 'That does not look like a repository. Try owner/repo or a github.com URL.';
const TOKEN_ERROR =
  'That does not look like a GitHub token. Use a read-only personal access token beginning with ghp_ or github_pat_.';

async function blockExternalNetwork(page) {
  await page.route('**/*', (route) => {
    let parsed;
    try {
      parsed = new URL(route.request().url());
    } catch {
      return route.abort();
    }
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:' || parsed.protocol === 'file:') {
      return route.continue();
    }
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && LOCAL_HOSTS.has(parsed.hostname)) {
      return route.continue();
    }
    return route.abort();
  });
}

test.beforeEach(async ({ page }) => {
  await blockExternalNetwork(page);
});

test('invalid repository shows a persistent inline error and clears it on input', async ({ page }) => {
  let scanRequests = 0;
  await page.route('**/api/scan', (route) => {
    scanRequests++;
    return route.fulfill({ status: 503, json: { error: { message: 'Should not be called' } } });
  });
  await page.goto('/');

  const input = page.locator('#repo-url');
  const wrap = page.locator('#scan-input-wrap');
  const error = page.locator('#repo-error');
  const submit = page.locator('#scan-button');

  await expect(error).toBeHidden();
  await expect(error).toHaveAttribute('role', 'alert');
  await expect(input).toHaveAttribute('aria-describedby', 'scan-helper repo-error');
  await expect(input).toHaveAttribute('aria-errormessage', 'repo-error');

  await input.fill('invalid');
  await submit.click();

  await expect(error).toBeVisible();
  await expect(error).toHaveText(REPO_ERROR);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toBeFocused();
  await expect(wrap).toHaveClass(/is-error/);
  expect(scanRequests).toBe(0);

  await input.fill('student/project');
  await expect(error).toBeHidden();
  await expect(wrap).not.toHaveClass(/is-error/);
  expect(await input.getAttribute('aria-invalid')).toBeNull();
  expect(await error.textContent()).toBe('');
});

test('token dialog exposes inline validation state and resets it on edit and reopen', async ({ page }) => {
  await page.goto('/');

  const dialog = page.locator('#token-dialog');
  const input = page.locator('#token-input');
  const error = page.locator('#token-error');
  const tokenButton = page.locator('#token-button');

  await tokenButton.click();
  await expect(dialog).toBeVisible();
  await expect(input).toHaveAttribute('aria-describedby', 'token-field-note token-error');
  await expect(input).toHaveAttribute('aria-errormessage', 'token-error');

  await input.fill('bad_fake_token');
  await dialog.getByRole('button', { name: 'Save token' }).click();

  await expect(dialog).toBeVisible();
  await expect(error).toBeVisible();
  await expect(error).toHaveText(TOKEN_ERROR);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(input).toBeFocused();

  await input.press('a');
  await expect(error).toBeHidden();
  await expect.poll(() => input.getAttribute('aria-invalid')).toBeNull();

  await input.fill('bad_fake_token');
  await dialog.getByRole('button', { name: 'Save token' }).click();
  await expect(error).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');

  await dialog.locator('.dialog-foot button[value="cancel"]').click();
  await expect(dialog).toBeHidden();

  await tokenButton.click();
  await expect(dialog).toBeVisible();
  await expect(error).toBeHidden();
  await expect.poll(() => input.getAttribute('aria-invalid')).toBeNull();
});

test('mobile menu traps focus, makes background inert, and restores focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  const toggle = page.locator('#menu-toggle');
  const menu = page.locator('#mobile-menu');
  const firstLink = page.locator('#mobile-menu nav a').first();
  const lastLink = page.locator('#mobile-menu a').last();

  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(menu).toBeVisible();
  await expect(menu).toHaveClass(/is-open/);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(firstLink).toBeFocused();

  const inertWhileOpen = await page.evaluate(() => ({
    main: document.querySelector('#main').inert,
    footer: document.querySelector('.footer').inert,
  }));
  expect(inertWhileOpen).toEqual({ main: true, footer: true });

  const backgroundAcceptedFocus = await page.evaluate(() => {
    const backgroundInput = document.querySelector('#repo-url');
    backgroundInput.focus();
    return document.activeElement === backgroundInput;
  });
  expect(backgroundAcceptedFocus).toBe(false);

  await page.keyboard.press('Shift+Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(lastLink).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(firstLink).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toHaveAttribute('aria-label', 'Open menu');
  await expect(toggle).toBeFocused();
  await expect(menu).toBeHidden();

  const inertAfterClose = await page.evaluate(() => ({
    main: document.querySelector('#main').inert,
    footer: document.querySelector('.footer').inert,
  }));
  expect(inertAfterClose).toEqual({ main: false, footer: false });
});
