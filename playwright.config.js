import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.js',
  use: { baseURL: 'http://127.0.0.1:5178', viewport: { width: 1300, height: 850 } },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5178 --strictPort --bypass-lock',
    url: 'http://127.0.0.1:5178',
  },
})
