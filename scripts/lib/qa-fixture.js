'use strict';
// Every generated Playwright test imports { test, expect } from this file
// (through the small tests/qa-fixture.js shim created in each run folder).
// It adds the production network guard to every test automatically.

const { test: base, expect } = require('@playwright/test');
const { installNetworkGuard } = require('./net-guard');

const test = base.extend({
  context: async ({ context }, use, testInfo) => {
    const blocked = [];
    await installNetworkGuard(context, (msg) => blocked.push(msg));
    await use(context);
    if (blocked.length) {
      testInfo.annotations.push({
        type: 'production-guard',
        description: `${blocked.length} request(s) to production were blocked to keep it read-only.`,
      });
    }
  },
});

module.exports = { test, expect };
