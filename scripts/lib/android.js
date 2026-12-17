'use strict';
// Android helpers: find the SDK, list devices, boot emulators, install APKs.
// Works the same on Windows, macOS and Linux.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { ROOT, isWindows, isMac } = require('./common');

const EXE = isWindows ? '.exe' : '';

function sdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    isMac && path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    isWindows && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'),
    !isMac && !isWindows && path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || '';
}

function onPath(name) {
  const r = spawnSync(isWindows ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : '';
}

function tool(sub, name) {
  const root = sdkRoot();
  const p = root && path.join(root, sub, name + EXE);
  if (p && fs.existsSync(p)) return p;
  return onPath(name);
}

// A wired or Wi-Fi phone only needs adb, not Android Studio. Ladybird keeps its
// own copy here when the computer has none (this computer only, git-ignored).
const OWN_TOOLS = path.join(ROOT, '.qa', 'tools');
const ownAdb = () => {
  const p = path.join(OWN_TOOLS, 'platform-tools', 'adb' + EXE);
  return fs.existsSync(p) ? p : '';
};
const adbPath = () => tool('platform-tools', 'adb') || ownAdb();

// Downloads Google's "platform-tools" (about 15 MB). Returns '' or what went wrong.
async function installAdb() {
  const sys = isWindows ? 'windows' : isMac ? 'darwin' : 'linux';
  const zip = path.join(OWN_TOOLS, 'platform-tools.zip');
  try {
    fs.mkdirSync(OWN_TOOLS, { recursive: true });
    const res = await fetch(`https://dl.google.com/android/repository/platform-tools-latest-${sys}.zip`, { signal: AbortSignal.timeout(180000) });
    if (!res.ok) return `Google's download page answered ${res.status}`;
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
    // Windows 10+ and macOS can unzip with tar; Linux needs unzip.
    const r = sys === 'linux' ? spawnSync('unzip', ['-oq', zip, '-d', OWN_TOOLS]) : spawnSync('tar', ['-xf', zip, '-C', OWN_TOOLS], { windowsHide: true });
    if (r.status !== 0) return 'the download could not be unpacked';
    return ownAdb() ? '' : 'the download was incomplete';
  } catch (e) {
    return /timeout|abort/i.test(`${e.name} ${e.message}`) ? 'the download took too long' : 'the download did not work';
  } finally {
    fs.rmSync(zip, { force: true });
  }
}
const emulatorPath = () => tool('emulator', 'emulator');

function aaptPath() {
  const root = sdkRoot();
  const bt = root && path.join(root, 'build-tools');
  if (!bt || !fs.existsSync(bt)) return '';
  const versions = fs.readdirSync(bt).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const v of versions) {
    const p = path.join(bt, v, 'aapt' + EXE);
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function adb(args, opts = {}) {
  const bin = adbPath();
  if (!bin) return { ok: false, out: '', err: 'adb not found' };
  const r = spawnSync(bin, args, { encoding: opts.encoding === null ? null : 'utf8', windowsHide: true, timeout: opts.timeout || 30000, maxBuffer: 64 * 1024 * 1024 });
  const timedOut = r.error && /ETIMEDOUT/.test(String(r.error.code || r.error.message));
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr ? String(r.stderr) : '') + (timedOut ? '\nETIMEDOUT' : ''), timedOut };
}

// [{ serial, state, kind: 'emulator'|'phone', model, ready }]
function devices() {
  const r = adb(['devices', '-l']);
  if (!r.ok) return [];
  return r.out
    .split(/\r?\n/)
    .slice(1)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [serial, state, ...rest] = l.split(/\s+/);
      const info = Object.fromEntries(rest.map((kv) => kv.split(':')).filter((a) => a.length === 2));
      return {
        serial,
        state,
        kind: serial.startsWith('emulator-') ? 'emulator' : 'phone',
        model: (info.model || '').replace(/_/g, ' '),
        ready: state === 'device',
      };
    });
}

function deviceProblem(d) {
  if (d.state === 'unauthorized') return 'Unlock the phone and tap "Allow" on the "Allow USB debugging?" pop-up (tick "Always allow").';
  if (d.state === 'offline') return 'The device is not responding. Unplug and replug the cable, or restart the emulator.';
  if (d.state === 'no' || d.state === 'no permissions') return 'This computer has no permission to use the phone. Try another USB cable or port.';
  return '';
}

function avds() {
  const bin = emulatorPath();
  if (!bin) return [];
  const r = spawnSync(bin, ['-list-avds'], { encoding: 'utf8', windowsHide: true, timeout: 20000 });
  return (r.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(INFO|WARNING|ERROR)\b/.test(s));
}

function bootCompleted(serial) {
  const r = adb(['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], { timeout: 8000 });
  return r.ok && r.out.trim() === '1';
}

// Booted AND the app installer answers. Right after boot (or under heavy
// load) Android can restart its core services, so callers should see this
// true a few times in a row before trusting it.
function systemReady(serial) {
  if (!bootCompleted(serial)) return false;
  const r = adb(['-s', serial, 'shell', 'pm', 'path', 'android'], { timeout: 15000 });
  return r.ok && /^package:/m.test(r.out);
}

// Errors that mean "the device is busy restarting", worth waiting and retrying.
const TRANSIENT = /Broken pipe|Can't find service|DeadSystem|device offline|device not found|Failure calling service|closed/i;

function emulatorAvdName(serial) {
  const r = adb(['-s', serial, 'emu', 'avd', 'name'], { timeout: 8000 });
  return r.ok ? r.out.split(/\r?\n/)[0].trim() : '';
}

// Is the file a real APK (zip with AndroidManifest.xml), an AAB, or something else?
function packageKind(file) {
  const lower = file.toLowerCase();
  if (lower.endsWith('.aab')) return 'aab';
  if (lower.endsWith('.apks') || lower.endsWith('.xapk')) return 'bundle';
  if (lower.endsWith('.ipa')) return 'ipa';
  if (!lower.endsWith('.apk')) return 'unknown';
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(4);
    fs.readSync(fd, b, 0, 4, 0);
    fs.closeSync(fd);
    if (b.toString('hex') !== '504b0304') return 'broken';
  } catch {
    return 'broken';
  }
  // File names live in the zip's directory at the end of the file.
  const size = fs.statSync(file).size;
  const len = Math.min(size, 4 * 1024 * 1024);
  const buf = Buffer.alloc(len);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, buf, 0, len, size - len);
  fs.closeSync(fd);
  const names = buf.toString('latin1');
  if (names.includes('BundleConfig.pb') || names.includes('base/manifest/AndroidManifest.xml')) return 'aab';
  return 'apk';
}

// Package name (app id) inside an APK, if the SDK's aapt tool is around.
function apkAppId(file) {
  const aapt = aaptPath();
  if (!aapt) return '';
  const r = spawnSync(aapt, ['dump', 'badging', file], { encoding: 'utf8', windowsHide: true, timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
  const m = (r.stdout || '').match(/package: name='([^']+)'/);
  return m ? m[1] : '';
}

function installedPackages(serial) {
  const r = adb(['-s', serial, 'shell', 'pm', 'list', 'packages']);
  return new Set(r.out.split(/\r?\n/).map((l) => l.replace(/^package:/, '').trim()).filter(Boolean));
}

function isInstalled(serial, appId) {
  return installedPackages(serial).has(appId);
}

// The app on the screen right now: { appId, version, store } or null (home screen, system app).
function openApp(serial) {
  const r = adb(['-s', serial, 'shell', 'dumpsys', 'activity', 'activities'], { timeout: 20000 });
  const m = r.out.match(/(?:topResumedActivity|mResumedActivity|ResumedActivity)\b[^\n]*?\s([A-Za-z][\w.]+)\/[\w.$]+/);
  if (!m) return null;
  // Only apps somebody installed, never the launcher, Settings or other system apps.
  const own = adb(['-s', serial, 'shell', 'pm', 'list', 'packages', '-3']).out.split(/\r?\n/).map((l) => l.replace(/^package:/, '').trim());
  return own.includes(m[1]) ? appInfo(serial, m[1]) : null;
}

function appInfo(serial, appId) {
  const v = adb(['-s', serial, 'shell', 'dumpsys', 'package', appId], { timeout: 20000 }).out.match(/versionName=(\S+)/);
  const from = adb(['-s', serial, 'shell', 'pm', 'list', 'packages', '-i', appId]).out.split(/\r?\n/).find((l) => l.startsWith(`package:${appId} `)) || '';
  return { appId, version: v ? v[1] : '', store: /installer=com\.android\.vending/.test(from) };
}

function installApk(serial, file) {
  // -r replace an older copy, -t allow debug/test builds, -d allow going back a version
  return adb(['-s', serial, 'install', '-r', '-t', '-d', file], { timeout: 300000 });
}

function launch(serial, appId) {
  return adb(['-s', serial, 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']);
}

function screenshot(serial, file) {
  const r = adb(['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: null, timeout: 30000 });
  if (!r.ok || !r.out || !r.out.length) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, r.out);
  return true;
}

module.exports = {
  sdkRoot,
  openApp,
  appInfo,
  adbPath,
  installAdb,
  emulatorPath,
  aaptPath,
  adb,
  devices,
  deviceProblem,
  avds,
  bootCompleted,
  systemReady,
  TRANSIENT,
  emulatorAvdName,
  packageKind,
  apkAppId,
  installedPackages,
  isInstalled,
  installApk,
  launch,
  screenshot,
  onPath,
};
