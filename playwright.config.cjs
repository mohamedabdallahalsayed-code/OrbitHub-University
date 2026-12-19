const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.cjs',
  use: { baseURL: 'http://localhost:4175', browserName: 'chromium' },
  webServer: { command: 'node tests/e2e/server.cjs', url: 'http://localhost:4175/api/session', reuseExistingServer: false },
  reporter: 'list',
});
