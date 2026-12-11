#!/usr/bin/env node
'use strict';
// What can THIS computer test? Used by /qa to only offer possible options.
//   node scripts/platform.js          plain summary
//   node scripts/platform.js --json   machine-readable

const { parseArgs, isMac, isWindows } = require('./lib/common');

// Turn these on as the phases ship.
const FEATURES = { android: true, ios: false };

function androidStatus() {
  const A = require('./lib/android');
  const { maestroPath } = require('./lib/maestro');
  const missing = [];
  if (!A.adbPath()) missing.push('Android tools (adb)');
  if (!maestroPath()) missing.push('Maestro');
  const devices = missing.length ? [] : A.devices();
  const avds = A.emulatorPath() ? A.avds() : [];
  if (!missing.length && !devices.some((d) => d.ready) && !avds.length) missing.push('a phone or a virtual phone');
  return { ready: missing.length === 0, missing, devices: devices.filter((d) => d.ready).length, virtual_phones: avds.length };
}

function capabilities() {
  const osName = isMac ? 'macOS' : isWindows ? 'Windows' : 'Linux';
  const caps = {
    os: osName,
    website: true,
    android: false,
    android_status: null,
    iphone: FEATURES.ios && isMac,
    code_review: true,
    coverage: true,
    notes: [],
  };
  if (FEATURES.android) {
    caps.android_status = androidStatus();
    caps.android = caps.android_status.ready;
    if (!caps.android) caps.notes.push(`Android testing needs setup (missing: ${caps.android_status.missing.join(', ')}). Type /qa-setup.`);
  }
  if (!isMac) caps.notes.push('iPhone testing needs a Mac.');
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
