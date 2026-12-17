'use strict';
// The setup checklist only asks for what the QA's own phones need.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
let root;
before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ladybird-')));
  fs.cpSync(path.join(REPO, 'scripts'), path.join(root, 'scripts'), { recursive: true });
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  fs.mkdirSync(path.join(root, '.qa'));
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

// A computer with no phone tools: empty home folder, nothing extra on the PATH.
// Its own adb port, so the real adb (and the QA's phones) are left alone.
const bare = { ...process.env, HOME: '/nonexistent', USERPROFILE: '/nonexistent', LOCALAPPDATA: '', ANDROID_HOME: '', ANDROID_SDK_ROOT: '', MAESTRO_BIN: '', ANDROID_ADB_SERVER_PORT: '5999', PATH: process.platform === 'win32' ? process.env.SystemRoot + '\\System32' : '/usr/bin:/bin' };
const run = (...a) => spawnSync(process.execPath, a, { cwd: root, encoding: 'utf8', env: bare });
const names = () => JSON.parse(run('scripts/setup-check.js', '--json').stdout).checks.map((c) => c.name).join(' | ');
const save = (...a) => {
  fs.rmSync(path.join(root, '.qa', 'devices.json'), { force: true });
  const r = run('scripts/devices.js', 'save', ...a);
  assert.equal(r.status, 0, r.stdout + r.stderr);
};

test('no phone answers yet: no phone tools on the list', () => {
  const out = run('scripts/setup-check.js').stdout;
  assert.doesNotMatch(out, /Android Studio|Xcode|Maestro|Java/);
  assert.match(out, /nothing to install until you need it/);
});

test('own Android phone: adb, Java and Maestro, but no Android Studio or Xcode', () => {
  save('--android-phone', 'yes', '--iphone', 'no');
  const n = names();
  assert.match(n, /adb.*Java.*Maestro/);
  assert.doesNotMatch(n, /Android Studio|Xcode/);
});

test('own iPhone: nothing to install', () => {
  save('--android-phone', 'no', '--iphone', 'yes');
  assert.doesNotMatch(names(), /Android Studio|Xcode|adb|Java|Maestro/);
});

test('virtual phones: the big installs are listed only when asked for', () => {
  save('--android-phone', 'no', '--iphone', 'no', '--virtual-android', 'yes');
  assert.match(names(), /Android Studio/);
});
