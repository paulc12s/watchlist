// Copyright (c) 2026 Paul Constantinides. Licensed under the MIT License; see LICENSE.
// Browser tests (tests/e2e/): the real pages in Chromium, served from this
// folder and with every outside service answered by stand-ins, so they need
// no server, no keys and no network. Run with: npm run test:e2e
// (first time: npm install && npx playwright install chromium)
'use strict';

const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
  testDir: 'tests/e2e',
  timeout: 20000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { ...devices['Pixel 7'] } }
  ]
});
