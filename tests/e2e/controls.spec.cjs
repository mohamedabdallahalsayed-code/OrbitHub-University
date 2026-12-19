'use strict';

const { test, expect } = require('@playwright/test');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const FAKE_GHP_TOKEN = 'ghp_test_fake_12345';
const FAKE_PAT_TOKEN = 'github_pat_test_fake_12345';
const INVALID_TOKEN = 'bad_fake_token';
const TOKEN_ERROR_TEXT =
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
  await page.goto('/');
});

test.describe('Signal tabs', () => {
  const signalExpectations = [
    {
      key: 'docs',
      tabId: '#signal-tab-docs',
      heading: 'Can a stranger understand this repo?',
      note: 'Documentation is the first trust signal. OrbitHub reads the README, license, setup path, and contribution guidance — then shows exactly what is missing.',
    },
    {
      key: 'activity',
      tabId: '#signal-tab-activity',
      heading: 'Is the project still moving?',
      note: 'Activity is read from the last 12 weeks of commits and the last push date. Consistency matters more than a single burst of work.',
    },
    {
      key: 'risk',
      tabId: '#signal-tab-risk',
      heading: 'What could hurt trust or safety?',
      note: 'Risk looks at licensing, ignore rules, a security reporting path, archived state, and obvious secret patterns in public text.',
    },
    {
      key: 'community',
      tabId: '#signal-tab-community',
      heading: 'Who else can find and use it?',
      note: 'Community reads the description, topics, homepage, contribution path, license, and whether a release gives the work a stable reference point.',
    },
  ];

  test('renders documentation tab selected by default with sample data note', async ({ page }) => {
    const docsTab = page.locator('#signal-tab-docs');
    const panel = page.locator('#signal-panel');

    await expect(docsTab).toHaveAttribute('aria-selected', 'true');
    for (const item of signalExpectations.slice(1)) {
      await expect(page.locator(item.tabId)).toHaveAttribute('aria-selected', 'false');
    }

    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-docs');
    await expect(panel.locator('#signal-panel-content h3')).toHaveText(signalExpectations[0].heading);
    await expect(panel.locator('.signal-note p')).toHaveText(signalExpectations[0].note);
    await expect(panel.locator('.signal-check').first()).toBeVisible();
    await expect(page.locator('#signal-foot-note')).toContainText('Sample data shown until you scan a repository.');
  });

  test('switches signal panels when clicking each tab', async ({ page }) => {
    const panel = page.locator('#signal-panel');

    for (const expected of signalExpectations) {
      const tab = page.locator(expected.tabId);
      await tab.click();

      await expect(tab).toHaveAttribute('aria-selected', 'true');
      for (const other of signalExpectations) {
        if (other.key !== expected.key) {
          await expect(page.locator(other.tabId)).toHaveAttribute('aria-selected', 'false');
        }
      }

      await expect(panel).toHaveAttribute('aria-labelledby', `signal-tab-${expected.key}`);
      await expect(panel.locator('#signal-panel-content h3')).toHaveText(expected.heading);
      await expect(panel.locator('.signal-note p')).toHaveText(expected.note);
      await expect(panel.locator('.signal-panel-score')).toContainText('/100');
      await expect(panel.locator('.signal-check').first()).toBeVisible();
    }
  });

  test('supports arrow, Home, and End keyboard navigation across signal tabs', async ({ page }) => {
    const docsTab = page.locator('#signal-tab-docs');
    const activityTab = page.locator('#signal-tab-activity');
    const riskTab = page.locator('#signal-tab-risk');
    const communityTab = page.locator('#signal-tab-community');
    const panel = page.locator('#signal-panel');

    await docsTab.focus();
    await docsTab.press('ArrowRight');
    await expect(activityTab).toBeFocused();
    await expect(activityTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-activity');

    await activityTab.press('ArrowDown');
    await expect(riskTab).toBeFocused();
    await expect(riskTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-risk');

    await riskTab.press('End');
    await expect(communityTab).toBeFocused();
    await expect(communityTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-community');

    await communityTab.press('ArrowRight');
    await expect(docsTab).toBeFocused();
    await expect(docsTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-docs');

    await docsTab.press('ArrowLeft');
    await expect(communityTab).toBeFocused();
    await expect(communityTab).toHaveAttribute('aria-selected', 'true');

    await communityTab.press('ArrowUp');
    await expect(riskTab).toBeFocused();
    await expect(riskTab).toHaveAttribute('aria-selected', 'true');

    await riskTab.press('Home');
    await expect(docsTab).toBeFocused();
    await expect(docsTab).toHaveAttribute('aria-selected', 'true');
    await expect(panel).toHaveAttribute('aria-labelledby', 'signal-tab-docs');
  });
});

test.describe('Token dialog', () => {
  test('rejects an invalid fake token without saving or closing', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const error = page.locator('#token-error');
    const remove = page.locator('#token-remove');
    const status = page.locator('#api-status');
    const statusText = page.locator('#api-status-text');
    const tokenButton = page.locator('#token-button');

    await tokenButton.click();
    await expect(dialog).toBeVisible();
    await expect(remove).toBeHidden();
    await expect(error).toBeHidden();

    await input.fill(INVALID_TOKEN);
    await dialog.getByRole('button', { name: 'Save token' }).click();

    await expect(dialog).toBeVisible();
    await expect(error).toBeVisible();
    await expect(error).toHaveText(TOKEN_ERROR_TEXT);
    await expect(input).toBeFocused();
    await expect(status).not.toHaveClass(/is-token/);
    await expect(statusText).toHaveText('Public API · 60 requests/hour');
    await expect(tokenButton).toHaveText('Add token');

    await dialog.locator('.dialog-foot button[value="cancel"]').click();
    await expect(dialog).toBeHidden();

    await tokenButton.click();
    await expect(dialog).toBeVisible();
    await expect(input).toHaveValue('');
    await expect(error).toBeHidden();
    await expect(remove).toBeHidden();
  });

  test('toggles token input visibility and resets masking when reopened', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const reveal = page.locator('#token-reveal');

    await page.locator('#token-button').click();
    await expect(dialog).toBeVisible();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(reveal).toHaveAttribute('aria-label', 'Show token');

    await input.fill(FAKE_GHP_TOKEN);
    await reveal.click();
    await expect(input).toHaveAttribute('type', 'text');
    await expect(input).toHaveValue(FAKE_GHP_TOKEN);
    await expect(reveal).toHaveAttribute('aria-label', 'Hide token');

    await reveal.click();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(reveal).toHaveAttribute('aria-label', 'Show token');

    await reveal.click();
    await expect(input).toHaveAttribute('type', 'text');
    await dialog.locator('.dialog-foot button[value="cancel"]').click();
    await expect(dialog).toBeHidden();

    await page.locator('#token-button').click();
    await expect(dialog).toBeVisible();
    await expect(input).toHaveAttribute('type', 'password');
  });

  test('saves a valid fake ghp_ token and persists it across reopens', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const remove = page.locator('#token-remove');
    const status = page.locator('#api-status');
    const statusText = page.locator('#api-status-text');
    const tokenButton = page.locator('#token-button');
    const toast = page.locator('#toast');

    await tokenButton.click();
    await input.fill(FAKE_GHP_TOKEN);
    await dialog.getByRole('button', { name: 'Save token' }).click();

    await expect(dialog).toBeHidden();
    await expect(toast).toContainText('Read-only token saved for this tab.');
    await expect(status).toHaveClass(/is-token/);
    await expect(statusText).toHaveText('Token active · read-only');
    await expect(tokenButton).toHaveText('Update token');

    await tokenButton.click();
    await expect(dialog).toBeVisible();
    await expect(input).toHaveAttribute('type', 'password');
    await expect(input).toHaveValue(FAKE_GHP_TOKEN);
    await expect(remove).toBeVisible();
  });

  test('accepts a valid fake github_pat_ token and trims surrounding whitespace', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const status = page.locator('#api-status');
    const tokenButton = page.locator('#token-button');

    await tokenButton.click();
    await input.fill(`  ${FAKE_PAT_TOKEN}  `);
    await dialog.getByRole('button', { name: 'Save token' }).click();

    await expect(dialog).toBeHidden();
    await expect(status).toHaveClass(/is-token/);
    await expect(tokenButton).toHaveText('Update token');

    await tokenButton.click();
    await expect(input).toHaveValue(FAKE_PAT_TOKEN);
  });

  test('removes a saved fake token with the Remove token button', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const remove = page.locator('#token-remove');
    const status = page.locator('#api-status');
    const statusText = page.locator('#api-status-text');
    const tokenButton = page.locator('#token-button');
    const toast = page.locator('#toast');

    await tokenButton.click();
    await input.fill(FAKE_GHP_TOKEN);
    await dialog.getByRole('button', { name: 'Save token' }).click();
    await expect(tokenButton).toHaveText('Update token');

    await tokenButton.click();
    await expect(remove).toBeVisible();
    await remove.click();

    await expect(dialog).toBeHidden();
    await expect(toast).toContainText('Token removed from this tab.');
    await expect(status).not.toHaveClass(/is-token/);
    await expect(statusText).toHaveText('Public API · 60 requests/hour');
    await expect(tokenButton).toHaveText('Add token');

    await tokenButton.click();
    await expect(input).toHaveValue('');
    await expect(remove).toBeHidden();
  });

  test('removes a saved fake token when submitted with whitespace only', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const remove = page.locator('#token-remove');
    const status = page.locator('#api-status');
    const statusText = page.locator('#api-status-text');
    const tokenButton = page.locator('#token-button');
    const toast = page.locator('#toast');

    await tokenButton.click();
    await input.fill(FAKE_GHP_TOKEN);
    await dialog.getByRole('button', { name: 'Save token' }).click();
    await expect(tokenButton).toHaveText('Update token');

    await tokenButton.click();
    await input.fill('   ');
    await dialog.getByRole('button', { name: 'Save token' }).click();

    await expect(dialog).toBeHidden();
    await expect(toast).toContainText('Token removed from this tab.');
    await expect(status).not.toHaveClass(/is-token/);
    await expect(statusText).toHaveText('Public API · 60 requests/hour');
    await expect(tokenButton).toHaveText('Add token');

    await tokenButton.click();
    await expect(input).toHaveValue('');
    await expect(remove).toBeHidden();
  });

  test('cancels without saving changes or modifying an existing token', async ({ page }) => {
    const dialog = page.locator('#token-dialog');
    const input = page.locator('#token-input');
    const error = page.locator('#token-error');
    const tokenButton = page.locator('#token-button');

    await tokenButton.click();
    await input.fill(FAKE_GHP_TOKEN);
    await dialog.getByRole('button', { name: 'Save token' }).click();
    await expect(tokenButton).toHaveText('Update token');

    await tokenButton.click();
    await input.fill(INVALID_TOKEN);
    await dialog.locator('.dialog-foot button[value="cancel"]').click();
    await expect(dialog).toBeHidden();

    await tokenButton.click();
    await expect(input).toHaveValue(FAKE_GHP_TOKEN);
    await expect(error).toBeHidden();

    await dialog.getByRole('button', { name: 'Close token dialog' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#api-status')).toHaveClass(/is-token/);
    await expect(page.locator('#api-status-text')).toHaveText('Token active · read-only');
  });
});

test.describe('Navigation', () => {
  test('header and skip navigation links target existing sections and update URL hash', async ({ page }) => {
    await expect(page.locator('.skip-link')).toHaveAttribute('href', '#main');
    await expect(page.locator('#main')).toBeAttached();
    await expect(page.locator('.brand').first()).toHaveAttribute('href', '#top');
    await expect(page.locator('.header-cta')).toHaveAttribute('href', '#scan');

    const githubLink = page.locator('.header-github');
    await expect(githubLink).toHaveAttribute('href', 'https://github.com');
    await expect(githubLink).toHaveAttribute('target', '_blank');
    await expect(githubLink).toHaveAttribute('rel', /noopener/);

    const navLinks = page.locator('.main-nav a');
    const expectedHrefs = [
      '#product',
      '#signals',
      '#scan',
      '#branch-workflow',
      '#profile-form',
      '#identity',
      '#faq',
    ];
    await expect(navLinks).toHaveCount(expectedHrefs.length);

    for (let i = 0; i < expectedHrefs.length; i += 1) {
      await expect(navLinks.nth(i)).toHaveAttribute('href', expectedHrefs[i]);
      await expect(page.locator(expectedHrefs[i])).toBeAttached();
    }

    await page.locator('.main-nav a[href="#signals"]').click();
    await expect(page).toHaveURL(/#signals$/);
    await expect(page.locator('#signals')).toBeInViewport();

    await page.locator('.main-nav a[href="#scan"]').click();
    await expect(page).toHaveURL(/#scan$/);
    await expect(page.locator('#scan')).toBeInViewport();

    await page.locator('.main-nav a[href="#faq"]').click();
    await expect(page).toHaveURL(/#faq$/);
    await expect(page.locator('#faq')).toBeInViewport();

    await page.locator('.back-to-top').click();
    await expect(page).toHaveURL(/#top$/);
    await expect(page.locator('#top')).toBeInViewport();
  });

  test('updates header scrolled state, scroll progress bar, and active nav link on scroll', async ({ page }) => {
    const header = page.locator('#site-header');
    const progress = page.locator('#scroll-progress');

    await expect(header).not.toHaveClass(/is-scrolled/);

    await page.evaluate(() => {
      const target = document.querySelector('#signals');
      window.scrollTo({
        top: target.getBoundingClientRect().top + window.scrollY - 80,
        behavior: 'instant',
      });
    });

    await expect(header).toHaveClass(/is-scrolled/);
    await expect(page.locator('.main-nav a[href="#signals"]')).toHaveClass(/is-active/);

    const progressWidth = await progress.evaluate((el) => parseFloat(el.style.width || '0'));
    expect(progressWidth).toBeGreaterThan(0);

    await page.evaluate(() => {
      const target = document.querySelector('#faq');
      window.scrollTo({
        top: target.getBoundingClientRect().top + window.scrollY - 80,
        behavior: 'instant',
      });
    });

    await expect(page.locator('.main-nav a[href="#faq"]')).toHaveClass(/is-active/);
    await expect(page.locator('.main-nav a[href="#signals"]')).not.toHaveClass(/is-active/);
  });

  test('opens and closes the mobile menu via toggle, Escape, link click, and viewport resize', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    const toggle = page.locator('#menu-toggle');
    const menu = page.locator('#mobile-menu');
    const body = page.locator('body');

    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-label', 'Open menu');
    await expect(menu).toBeHidden();

    // Open and close with Escape
    await toggle.click();
    await expect(menu).toBeVisible();
    await expect(menu).toHaveClass(/is-open/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toHaveAttribute('aria-label', 'Close menu');
    await expect(body).toHaveClass(/menu-open/);

    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-label', 'Open menu');
    await expect(body).not.toHaveClass(/menu-open/);
    await expect(menu).toBeHidden();

    // Open and close via mobile nav link
    await toggle.click();
    await expect(menu).toBeVisible();
    await menu.locator('nav a[href="#signals"]').click();
    await expect(page).toHaveURL(/#signals$/);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(body).not.toHaveClass(/menu-open/);
    await expect(menu).toBeHidden();

    // Open and close via resizing above desktop breakpoint (> 1024px)
    await toggle.click();
    await expect(menu).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(body).not.toHaveClass(/menu-open/);
    await expect(menu).toBeHidden();
  });
});
