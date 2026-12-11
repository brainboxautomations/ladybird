#!/usr/bin/env node
'use strict';
// What can THIS computer test? Used by /qa to only offer possible options.
//   node scripts/platform.js          plain summary
//   node scripts/platform.js --json   machine-readable

const { parseArgs, isMac, isWindows } = require('./lib/common');

// Turn these on as the phases ship.
const FEATURES = { android: true, ios: true };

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

function iosStatus() {
  const I = require('./lib/ios');
  const { maestroPath } = require('./lib/maestro');
  const missing = [];
  const x = I.xcodeInfo();
  if (!x.ok) missing.push('Xcode');
  else if (!I.simctlWorks()) missing.push('the simulator tools (open Xcode once)');
  const sims = missing.length ? [] : I.devices().filter((d) => d.kind === 'iphone');
  if (!missing.length && !I.runtimes().length) missing.push('an iOS simulator system (Xcode → Settings → Components)');
  else if (!missing.length && !sims.length) missing.push('an iPhone simulator');
  if (!maestroPath()) missing.push('Maestro');
  return { ready: missing.length === 0, missing, simulators: sims.length, running: sims.filter((d) => d.booted).length };
}

function capabilities() {
  const osName = isMac ? 'macOS' : isWindows ? 'Windows' : 'Linux';
  const caps = {
    os: osName,
    website: true,
    android: false,
    android_status: null,
    iphone: false,
    iphone_status: null,
    // Guided testing: the QA taps on their own phone (any phone, any computer).
    guided: true,
    code_review: true,
    coverage: true,
    notes: [],
  };
  if (FEATURES.android) {
    caps.android_status = androidStatus();
    caps.android = caps.android_status.ready;
    if (!caps.android) caps.notes.push(`Android testing needs setup (missing: ${caps.android_status.missing.join(', ')}). Type /qa-setup.`);
  }
  if (!isMac) caps.notes.push('Automatic iPhone testing needs a Mac. On your own iPhone I can guide you while you tap.');
  if (isMac && FEATURES.ios) {
    caps.iphone_status = iosStatus();
    caps.iphone = caps.iphone_status.ready;
    if (!caps.iphone) caps.notes.push(`iPhone testing needs setup (missing: ${caps.iphone_status.missing.join(', ')}). Type /qa-setup.`);
  }
  if (caps.iphone) caps.notes.push('iPhone apps run automatically on simulators on this Mac. On a real iPhone I guide you while you tap.');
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
