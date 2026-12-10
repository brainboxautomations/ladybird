#!/usr/bin/env node
'use strict';
// What can THIS computer test? Used by /qa to only offer possible options.
//   node scripts/platform.js          plain summary
//   node scripts/platform.js --json   machine-readable

const { parseArgs, isMac, isWindows } = require('./lib/common');

// Turn these on as the phases ship.
const FEATURES = { android: false, ios: false };

function capabilities() {
  const osName = isMac ? 'macOS' : isWindows ? 'Windows' : 'Linux';
  const caps = {
    os: osName,
    website: true,
    android: FEATURES.android,
    iphone: FEATURES.ios && isMac,
    code_review: true,
    coverage: true,
    notes: [],
  };
  if (!isMac) caps.notes.push('iPhone testing needs a Mac.');
  if (!FEATURES.android) caps.notes.push('Android phone testing is coming in the next update.');
  if (isMac && !FEATURES.ios) caps.notes.push('iPhone (simulator) testing is coming in a later update.');
  return caps;
}

if (require.main === module) {
  const args = parseArgs();
  const c = capabilities();
  if (args.json) {
    console.log(JSON.stringify(c, null, 2));
  } else {
    const can = ['Website', c.android && 'Android', c.iphone && 'iPhone (simulator)'].filter(Boolean);
    console.log(`This computer: ${c.os}`);
    console.log(`Can test: ${can.join(', ')}, plus code review and test coverage.`);
    for (const n of c.notes) console.log(`Note: ${n}`);
  }
}

module.exports = { capabilities, FEATURES };
