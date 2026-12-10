#!/usr/bin/env node
'use strict';
// /qa-setup: check that this computer has everything qa-tool needs.
//   node scripts/setup-check.js         check only, print ✅ / ❌ checklist
//   node scripts/setup-check.js --fix   also install the qa-tool helpers and the test browser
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
  console.log('Installing the qa-tool helpers (one time, about a minute)…');
  const r = spawnSync(isWindows ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: isWindows });
  return r.status === 0;
}

function installBrowser() {
  console.log('Downloading the test browser (one time, about 150 MB)…');
  const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const r = spawnSync(process.execPath, [cli, 'install', 'chromium'], { cwd: ROOT, stdio: 'inherit' });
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

let helpersOk = fs.existsSync(path.join(ROOT, 'node_modules', 'yaml')) && fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'test')) && fs.existsSync(path.join(ROOT, 'node_modules', '@playwright', 'mcp'));
if (!helpersOk && args.fix && nodeMajor >= 20) helpersOk = npmInstall();
add('Basics', 'qa-tool helpers', helpersOk, helpersOk ? 'installed' : 'not installed', 'Type /qa-setup and say "fix it", or ask me to install them.');

let browserOk = helpersOk && browserInstalled();
if (helpersOk && !browserOk && args.fix) browserOk = installBrowser() && browserInstalled();
add('Website testing', 'Test browser (Chromium)', browserOk, browserOk ? 'installed' : 'not installed', 'Type /qa-setup and say "fix it" — I will download it for you.');

const ghAuth = cmd('git', ['config', '--get', 'credential.helper']);
add(
  'Website testing',
  'Git sign-in for private projects',
  true,
  ghAuth ? `saved sign-in helper: ${ghAuth}` : 'no saved sign-in yet — you will be asked the first time you add a private project',
  ''
);

// ---------- Phones (phase 2/3) ----------
const caps = capabilities();
if (caps.android) {
  const java = cmd('java', ['-version']);
  add('Android', 'Java', !!java, java ? java.split('\n')[0] : 'not found', 'Install Java 17 from https://adoptium.net (choose "Temurin 17 LTS").');
  const adb = cmd('adb', ['version']);
  add('Android', 'Android tools (adb)', !!adb, adb ? adb.split('\n')[0] : 'not found', 'Install Android Studio from https://developer.android.com/studio');
}
if (caps.iphone) {
  const xcode = cmd('xcodebuild', ['-version']);
  add('iPhone', 'Xcode', !!xcode, xcode ? xcode.split('\n')[0] : 'not found', 'Install Xcode from the Mac App Store, open it once, and accept the license.');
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
if (caps.notes.length) console.log("\n" + caps.notes.map((n) => `ℹ️  ${n}`).join("\n"));
const missing = checks.filter((c) => !c.ok);
console.log(missing.length ? `\n${missing.length} thing(s) missing. Follow the 👉 steps above.` : '\nAll set. Type /qa to start testing.');
