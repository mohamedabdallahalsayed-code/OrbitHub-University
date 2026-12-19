const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests/cross',
  testMatch: '**/*.spec.cjs',
  projects: ['chromium', 'firefox', 'webkit'].map(browserName => ({ name: browserName, use: { browserName } })),
  use: { baseURL: 'http://localhost:4175', reducedMotion: 'reduce' },
  webServer: { command: 'node tests/e2e/server.cjs', url: 'http://localhost:4175/health/live', reuseExistingServer: false },
  reporter: 'list'
});
