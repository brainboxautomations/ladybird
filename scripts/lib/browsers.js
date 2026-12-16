'use strict';
// Browser engines Playwright can drive. WebKit is the engine behind Safari,
// not Safari itself, so call it that.
const fs = require('fs');

const BROWSERS = { chromium: 'Chrome engine', firefox: 'Firefox engine', webkit: 'Safari engine' };

function installed(name) {
  try {
    return fs.existsSync(require('@playwright/test')[name].executablePath());
  } catch {
    return false;
  }
}

module.exports = { BROWSERS, installed };
