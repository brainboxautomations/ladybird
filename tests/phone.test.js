'use strict';
// An app that is already on the phone: found by opening it, never wiped.
// Uses a pretend adb, so no real phone is ever touched.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const skip = process.platform === 'win32' ? 'the pretend adb is a shell script' : false;
let root;
let run;
const env = () => ({ ...process.env, ANDROID_HOME: path.join(root, 'sdk'), ANDROID_SDK_ROOT: '', MAESTRO_BIN: path.join(root, 'sdk', 'maestro') });
const node = (...a) => spawnSync(process.execPath, a, { cwd: root, encoding: 'utf8', env: env() });
const ok = (...a) => {
  const r = node(...a);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const onScreen = (app) => fs.writeFileSync(path.join(root, 'screen'), `  topResumedActivity=ActivityRecord{1a2b3c u0 ${app}/.MainActivity t12}\n`);
const hook = (tool_name, tool_input) =>
  spawnSync(process.execPath, ['.claude/hooks/prod-guard.js'], { cwd: root, encoding: 'utf8', env: { ...env(), CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ tool_name, tool_input }) });
const blocked = (r) => r.status === 2 || /"deny"/.test(r.stdout);
const flow = (yaml) => ({ device_id: 'PHONE1', yaml: `appId: com.shop.app\n---\n${yaml}` });
const WIPE = '- launchApp:\n    clearState: true';

before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ladybird-')));
  for (const d of ['scripts', '.claude']) fs.cpSync(path.join(REPO, d), path.join(root, d), { recursive: true });
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  if (skip) return;
  const bin = path.join(root, 'sdk', 'platform-tools');
  fs.mkdirSync(bin, { recursive: true });
  // A pretend Maestro too: if a flow ever got through, nothing real would run.
  fs.writeFileSync(path.join(root, 'sdk', 'maestro'), '#!/bin/sh\necho PRETEND-MAESTRO-RAN\n', { mode: 0o755 });
  fs.writeFileSync(
    path.join(bin, 'adb'),
    `#!/bin/sh
case "$*" in
  "devices -l") printf 'List of devices attached\\nPHONE1 device usb:1 model:Pixel_8\\n';;
  *"activity activities"*) cat "${root}/screen";;
  *"packages -3"*) printf 'package:com.shop.app\\n';;
  *"packages -i"*) printf 'package:com.shop.app  installer=com.android.vending\\n';;
  *"list packages"*) printf 'package:com.shop.app\\npackage:com.launcher\\n';;
  *"dumpsys package"*) printf '    versionName=2.4.1\\n';;
esac
`,
    { mode: 0o755 }
  );
  ok('scripts/project.js', 'add-app', 'shopapp');
  run = JSON.parse(ok('scripts/run.js', 'new', 'shopapp', '--env', 'staging', '--platforms', 'android', '--json')).dir;
  ok('scripts/run.js', 'set-device', run, 'PHONE1');
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('finds the app that is open, and not the home screen', { skip }, () => {
  onScreen('com.launcher');
  const r = node('scripts/android.js', 'open-app');
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /open the app you want to test/i);
  onScreen('com.shop.app');
  const app = JSON.parse(ok('scripts/android.js', 'open-app', '--json'));
  assert.deepEqual([app.appId, app.version, app.store], ['com.shop.app', '2.4.1', true]);
});

test('an app already on the phone is never wiped, also on staging', { skip }, () => {
  assert.ok(!blocked(hook('mcp__maestro__run', flow(WIPE))), 'a test build installed by Ladybird may start fresh');
  ok('scripts/android.js', 'use-app', run, 'com.shop.app');
  const saved = JSON.parse(fs.readFileSync(path.join(root, run, 'run.json'), 'utf8'));
  assert.deepEqual([saved.app_id, saved.app_source], ['com.shop.app', 'installed']);

  assert.ok(blocked(hook('mcp__maestro__run', flow(WIPE))));
  assert.ok(blocked(hook('mcp__maestro__run', flow('- repeat:\n    times: 2\n    commands:\n      - clearState'))));
  assert.ok(blocked(hook('Bash', { command: 'adb -s PHONE1 shell pm clear com.shop.app' })));
  assert.ok(!blocked(hook('mcp__maestro__run', flow('- launchApp\n- tapOn: "Delete"'))), 'normal testing still works');

  const file = path.join(root, run, 'tests', 'a.yaml');
  fs.writeFileSync(file, flow(WIPE).yaml);
  const r = node('scripts/run-flows.js', run);
  assert.notEqual(r.status, 0);
  assert.match(r.stdout + r.stderr, /wipe the app's data/);
  assert.doesNotMatch(r.stdout, /PRETEND-MAESTRO-RAN/);
});

test('the live app is never wiped, even with full testing', { skip }, () => {
  const live = JSON.parse(ok('scripts/run.js', 'new', 'shopapp', '--env', 'prod', '--platforms', 'android', '--json')).dir;
  ok('scripts/run.js', 'set-device', live, 'PHONE1');
  ok('scripts/run.js', 'confirm-prod', live, '--full');
  assert.ok(blocked(hook('mcp__maestro__run', flow(WIPE))));
});
