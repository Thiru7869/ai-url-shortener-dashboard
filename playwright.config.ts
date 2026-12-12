import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  globalSetup: './tests/start-server.mjs',
  use: { baseURL: 'http://127.0.0.1:5176', channel: process.env.BROWSER_CHANNEL || 'chrome' }
})
