// Playwright 設定：測試會啟動（或沿用）本機伺服器，並在測試結束後清掉測試產生的訂單
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  globalSetup: './tests/global-setup.js',
  globalTeardown: './tests/global-teardown.js',
  workers: 1,
  fullyParallel: false,
  timeout: 60000,
  expect: { timeout: 8000 },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    viewport: { width: 420, height: 900 },
  },
  webServer: {
    command: 'npm start',
    url: 'http://localhost:3000/api/menu',
    reuseExistingServer: true,
    timeout: 30000,
  },
});
