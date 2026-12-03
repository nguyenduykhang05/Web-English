import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Run against an already-started local preview; the normal E2E config still owns its test servers.
export default defineConfig({
  ...base,
  webServer: undefined,
  use: {
    ...base.use,
    baseURL: process.env.UI_TEST_BASE_URL || 'http://127.0.0.1:5173',
    channel: 'chrome',
  },
});
