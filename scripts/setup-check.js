#!/usr/bin/env node
'use strict';
// /qa-setup: check that this computer has everything Ladybird needs.
//   node scripts/setup-check.js         check only, print ✅ / ❌ checklist
//   node scripts/setup-check.js --fix   also install the Ladybird helpers, the test browser and (for an Android phone) adb
//   node scripts/setup-check.js --browsers   also install the Firefox and Safari engines
//   node scripts/setup-check.js --json

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { ROOT, parseArgs, isWindows, isMac } = require('./lib/common');
const { capabilities } = require('./platform');

const args = parseArgs();
const checks = [];

function cmd(c, a) {
  const r = spawnSync(c, a, { encoding: 'utf8', shell: isWindows, windowsHide: true, timeout: 20000 });
  return r.status === 0 ? (r.stdout || r.stderr || '').trim() : null;
}

function add(group, name, ok, detail, fix) {
  checks.push({ group, name, ok, detail: detail || '', fix: fix || '' });
}

function npmInstall() {
  console.log('Installing the Ladybird helpers (one time, about a minute)…');
  const r = spawnSync(isWindows ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: isWindows });
  return r.status === 0;
}

function installBrowser(names = ['chromium']) {
  console.log(names.includes('chromium') ? 'Downloading the test browser (one time, about 150 MB)…' : 'Downloading the Firefox and Safari engines (one time)…');
  const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const r = spawnSync(process.execPath, [cli, 'install', ...names], { cwd: ROOT, stdio: 'inherit' });
  return r.status === 0;
}

function browserInstalled() {
  try {
    const { chromium } = require(path.join(ROOT, 'node_modules', '@playwright', 'test'));
    return fs.existsSync(chromium.executablePath());
  } catch {
    return false;
  }
}

// ---------- Basics ----------
const nodeMajor = Number(process.versions.node.split('.')[0]);
add(
  'Basics',
  'Node.js',
  nodeMajor >= 20,
  `version ${process.versions.node}`,
  'Install the "LTS" version from https://nodejs.org, then close and reopen the Claude app.'
);

const git = cmd('git', ['--version']);
add(
  'Basics',
  'Git (downloads projects)',
  !!git,
  git ? git.replace('git version ', 'version ') : 'not found',
  isWindows
    ? 'Install Git from https://git-scm.com/download/win (keep all the default options), then reopen the Claude app.'
    : 'Open the Terminal app, type: xcode-select --install and press Enter, then follow the pop-up.'
);

let helpersOk = fs.existsSync(path.join(ROOT, 'node_modules', 'yaml')) && fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'test')) && fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'mcp')) && fs.existsSync(path.join(ROOT, 'node_modules', 'axe-core'));
if (!helpersOk && args.fix && nodeMajor >= 20) helpersOk = npmInstall();
add('Basics', 'Ladybird helpers', helpersOk, helpersOk ? 'installed' : 'not installed', 'Type /qa-setup and say "fix it", or ask me to install them.');

let browserOk = helpersOk && browserInstalled();
if (helpersOk && !browserOk && args.fix) browserOk = installBrowser() && browserInstalled();
add('Website testing', 'Test browser (Chromium)', browserOk, browserOk ? 'installed' : 'not installed', 'Type /qa-setup and say "fix it" — I will download it for you.');

// Optional: the engines behind Firefox and Safari. Never a ❌.
if (helpersOk) {
  const B = require('./lib/browsers');
  const extra = Object.keys(B.BROWSERS).filter((b) => b !== 'chromium');
  if (args.browsers && extra.some((b) => !B.installed(b))) installBrowser(extra.filter((b) => !B.installed(b)));
  const have = extra.filter(B.installed);
  add('Website testing', 'Firefox and Safari engines (optional)', true, have.length === extra.length ? 'installed' : 'not installed: ask me to "add the other browsers" to test there too', '');
}

// Optional: only needed for private GitHub projects. Never a ❌.
const ghs = require('./lib/github').status();
add(
  'Website testing',
  'GitHub sign-in (private projects only)',
  true,
  ghs.signedIn ? `signed in as ${ghs.login || 'your account'}` : ghs.installed ? 'not signed in: I help you when you add a private GitHub project' : 'not needed yet: I set it up when you add a private GitHub project',
  ''
);

(async () => {
// ---------- Phones ----------
const caps = capabilities();
const { FEATURES } = require('./platform');
// Only check what the QA's own answers need (/qa-devices). No answers yet = no
// phone tools on the list: websites need none of them.
const prof = require('./lib/common').readJson(path.join(ROOT, '.qa', 'devices.json'), null);
const hasAndroid = !!(prof && prof.phones.android);
const needAndroid = FEATURES.android && (hasAndroid || !!(prof && prof.virtual.android));
const needIphoneSim = FEATURES.ios && isMac && !!(prof && prof.virtual.iphone);
if (needAndroid) {
  const A = require('./lib/android');
  const studio = 'Install Android Studio from https://developer.android.com/studio, open it once and click through the setup wizard (Standard), then reopen the Claude app.';

  // Their own phone: adb is enough. Android Studio is only for virtual phones.
  if (!hasAndroid) add('Android', 'Android Studio (for a virtual phone)', !!A.emulatorPath(), A.emulatorPath() ? 'installed' : 'not found', `${studio} Have an Android phone? Type /qa-devices instead: a wired phone doesn't need this.`);

  let problem = '';
  if (!A.adbPath() && args.fix) {
    console.log('Downloading the phone connection tool from Google (one time, about 15 MB)…');
    problem = await A.installAdb();
  }
  const adb = A.adbPath();
  add('Android', 'Phone connection tool (adb)', !!adb, adb ? 'installed' : problem || 'not found', problem ? 'Check the internet connection, then type /qa-setup and say "fix it" again.' : 'Type /qa-setup and say "fix it": I will download it for you (small, from Google).');

  const devices = adb ? A.devices() : [];
  const ready = devices.filter((d) => d.ready);
  const avds = A.emulatorPath() ? A.avds() : [];
  const notReady = devices.find((d) => !d.ready);
  const found =
    [ready.length && `${ready.length} connected`, avds.length && `${avds.length} virtual phone${avds.length === 1 ? '' : 's'}: ${avds.join(', ')}`].filter(Boolean).join(', ') ||
    (notReady ? `a device is connected but ${A.deviceProblem(notReady) || 'not ready'}` : '');
  // An unplugged phone is normal: /qa helps connect it when it's needed.
  if (hasAndroid) add('Android', 'Your Android phone', true, found || 'not plugged in now: I help you connect it when you test', '');
  else add('Android', 'A virtual phone', ready.length > 0 || avds.length > 0, found || 'none yet', 'In Android Studio: Device Manager → "+" → Pixel → Next → Finish.');
}
if (needAndroid || needIphoneSim) {
  const { maestroPath, maestroVersion } = require('./lib/maestro');
  const javaOut = (() => {
    const r = spawnSync('java', ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 20000, shell: isWindows });
    return r.status === 0 ? (r.stderr || r.stdout || '').split(/\r?\n/)[0] : '';
  })();
  const javaMajor = Number((javaOut.match(/version "(?:1\.)?(\d+)/) || [])[1] || 0);
  add(
    'Phone tests (Android and iPhone)',
    'Java 17 or newer',
    javaMajor >= 17,
    javaOut ? javaOut.replace(/^.*version /, 'version ') : 'not found',
    'Install "Temurin 17 LTS" from https://adoptium.net (default options), then reopen the Claude app.'
  );

  const maestro = maestroPath();
  add(
    'Phone tests (Android and iPhone)',
    'Maestro (runs phone tests)',
    !!maestro,
    maestro ? maestroVersion() || 'installed' : 'not found',
    isWindows
      ? 'Follow https://docs.maestro.dev/getting-started/installing-maestro/windows (download, unzip to C:\\maestro, add C:\\maestro\\bin to PATH), then reopen the Claude app.'
      : 'Open the Terminal app, paste:  curl -Ls "https://get.maestro.mobile.dev" | bash  and press Enter. Then close and reopen the Claude app.'
  );
}
if (needIphoneSim) {
  const I = require('./lib/ios');
  const x = I.xcodeInfo();
  add(
    'iPhone (simulator)',
    'Xcode',
    x.ok,
    x.version || (x.devDir && !x.fullXcode ? 'only the command line tools are selected' : 'not found'),
    x.version && !x.fullXcode
      ? 'Open Xcode → Settings → Locations → "Command Line Tools": pick the Xcode version. Then type /qa-setup again.'
      : /license/i.test(x.error || '')
        ? 'Open Xcode once and click "Agree" on the license, then type /qa-setup again.'
        : 'Install Xcode from the Mac App Store (it is large: allow an hour), open it once and let it finish. Then type /qa-setup again.'
  );
  const simOk = x.ok && I.simctlWorks();
  const rts = simOk ? I.runtimes() : [];
  add('iPhone (simulator)', 'iOS simulator system', rts.length > 0, rts.length ? rts.map((r) => r.name).join(', ') : 'none installed', 'Open Xcode → Settings → Components → click "Get" next to iOS. Then type /qa-setup again.');
  const sims = rts.length ? I.devices().filter((d) => d.kind === 'iphone') : [];
  add(
    'iPhone (simulator)',
    'An iPhone simulator',
    sims.length > 0,
    sims.length ? `${sims.length} available${sims.some((d) => d.booted) ? `, ${sims.filter((d) => d.booted).length} running` : ''}` : 'none yet',
    'Open Xcode → Window → Devices and Simulators → Simulators → "+" → pick an iPhone → Create.'
  );
}

// ---------- Output ----------
if (args.json) {
  console.log(JSON.stringify({ platform: caps, checks }, null, 2));
  process.exit(0);
}

console.log(`\nComputer: ${caps.os}\n`);
let group = '';
for (const c of checks) {
  if (c.group !== group) {
    group = c.group;
    console.log(`${group}`);
  }
  console.log(`  ${c.ok ? '✅' : '❌'} ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  if (!c.ok && c.fix) console.log(`     👉 ${c.fix}`);
}
if (!prof) console.log('\nPhone apps: nothing to install until you need it. Type /qa-devices, pick the phone you have, and I only ask for what it needs.');
else if (prof.phones.iphone) console.log('\nYour iPhone: nothing to install. You tap, I guide you and write the report.');
const missing = checks.filter((c) => !c.ok);
console.log(missing.length ? `\n${missing.length} thing(s) missing. Follow the 👉 steps above.` : '\nAll set. Type /qa to start testing.');
})().catch((e) => {
  console.error(`❌ The check stopped: ${e.message}\n👉 Close and reopen the Claude app, then type /qa-setup again.`);
  process.exit(1);
});
