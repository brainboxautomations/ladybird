'use strict';
// iPhone simulator helpers (macOS only). Real iPhones are manual testing only.
//
// Everything goes through `xcrun simctl`. Ladybird never erases, deletes or
// changes simulators; it only boots one, installs/opens the app under test,
// takes screenshots, and shuts down the simulator it booted itself.

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { isMac } = require('./common');

function xcrun(args, opts = {}) {
  if (!isMac) return { ok: false, out: '', err: 'not a Mac' };
  const r = spawnSync('xcrun', args, { encoding: 'utf8', timeout: opts.timeout || 60000, maxBuffer: 64 * 1024 * 1024 });
  const timedOut = r.error && /ETIMEDOUT/.test(String(r.error.code || r.error.message));
  return { ok: r.status === 0, out: r.stdout || '', err: (r.stderr || '') + (timedOut ? '\nETIMEDOUT' : ''), timedOut };
}

const simctl = (args, opts) => xcrun(['simctl', ...args], opts);

function xcodeInfo() {
  if (!isMac) return { ok: false };
  const sel = spawnSync('xcode-select', ['-p'], { encoding: 'utf8' });
  const devDir = (sel.stdout || '').trim();
  const v = spawnSync('xcodebuild', ['-version'], { encoding: 'utf8', timeout: 30000 });
  const version = v.status === 0 ? v.stdout.split('\n')[0].trim() : '';
  const fullXcode = /\.app\/Contents\/Developer$/.test(devDir);
  return { ok: !!version && fullXcode, version, devDir, fullXcode, error: v.status === 0 ? '' : (v.stderr || '').trim() };
}

function simctlWorks() {
  return simctl(['help'], { timeout: 30000 }).ok;
}

// [{ name, identifier, version }] for iOS only
function runtimes() {
  const r = simctl(['list', 'runtimes', 'available', '-j']);
  if (!r.ok) return [];
  try {
    return JSON.parse(r.out)
      .runtimes.filter((x) => x.isAvailable !== false && /iOS/.test(x.name))
      .map((x) => ({ name: x.name, identifier: x.identifier, version: x.version }));
  } catch {
    return [];
  }
}

// [{ udid, name, state, booted, runtime: "iOS 27.0", kind: 'iphone'|'ipad'|'other' }]
function devices() {
  const r = simctl(['list', 'devices', 'available', '-j']);
  if (!r.ok) return [];
  let data;
  try {
    data = JSON.parse(r.out).devices;
  } catch {
    return [];
  }
  const out = [];
  for (const [rt, list] of Object.entries(data)) {
    const m = rt.match(/SimRuntime\.iOS-(\d+)-(\d+)/);
    if (!m) continue; // watchOS, tvOS, visionOS: not for us
    for (const d of list) {
      out.push({
        udid: d.udid,
        name: d.name,
        state: d.state,
        booted: d.state === 'Booted',
        runtime: `iOS ${m[1]}.${m[2]}`,
        kind: /iPhone/i.test(d.deviceTypeIdentifier || d.name) ? 'iphone' : /iPad/i.test(d.deviceTypeIdentifier || d.name) ? 'ipad' : 'other',
      });
    }
  }
  return out;
}

function find(ref) {
  const list = devices();
  return list.find((d) => d.udid === ref) || list.find((d) => d.name.toLowerCase() === String(ref).toLowerCase()) || null;
}

// Boots and waits until the simulator is fully ready.
function boot(udid, timeoutMs = 300000) {
  return simctl(['bootstatus', udid, '-b'], { timeout: timeoutMs });
}

function shutdown(udid) {
  return simctl(['shutdown', udid], { timeout: 60000 });
}

// Show the Simulator window for this device (it's one app for all simulators).
// Some Xcode versions don't include the Simulator window app: then simulators
// simply run in the background (tests and screenshots still work).
function simulatorAppAvailable() {
  return spawnSync('open', ['-Ra', 'Simulator'], { timeout: 20000 }).status === 0;
}

function showWindow(udid) {
  if (!simulatorAppAvailable()) return false;
  return spawnSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid], { timeout: 30000 }).status === 0;
}

function simulatorAppRunning() {
  return spawnSync('pgrep', ['-x', 'Simulator']).status === 0;
}

function quitSimulatorApp() {
  spawnSync('osascript', ['-e', 'tell application "Simulator" to quit'], { timeout: 20000 });
}

// ---------- Builds ----------

function readPlist(file) {
  const r = spawnSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8', timeout: 20000 });
  if (r.status !== 0) return null;
  try {
    return JSON.parse(r.stdout);
  } catch {
    return null;
  }
}

// Info about an .app folder: id, name, and whether it's built for the simulator.
function appInfo(appDir) {
  const plist = readPlist(path.join(appDir, 'Info.plist'));
  if (!plist) return null;
  const platforms = [].concat(plist.CFBundleSupportedPlatforms || [], plist.DTPlatformName || []).map(String);
  const simulator = platforms.some((p) => /simulator/i.test(p));
  const device = !simulator && platforms.some((p) => /^iphoneos$/i.test(p));
  return {
    id: plist.CFBundleIdentifier || '',
    name: plist.CFBundleDisplayName || plist.CFBundleName || path.basename(appDir, '.app'),
    version: plist.CFBundleShortVersionString || '',
    simulator,
    device,
    macOnly: platforms.some((p) => /^macosx$/i.test(p)),
  };
}

function findAppIn(dir, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return '';
  for (const f of fs.readdirSync(dir)) {
    const fp = path.join(dir, f);
    if (!fs.statSync(fp).isDirectory() || f === '__MACOSX') continue;
    if (f.endsWith('.app')) return fp;
    const inner = findAppIn(fp, depth + 1);
    if (inner) return inner;
  }
  return '';
}

// Unpack a zipped/tarred .app into builds/.unpacked/<name>/ (once per file version).
function unpack(file, buildsDir) {
  const stat = fs.statSync(file);
  const dest = path.join(buildsDir, '.unpacked', `${path.basename(file).replace(/[^\w.-]+/g, '_')}-${Math.round(stat.mtimeMs)}`);
  const found = findAppIn(dest);
  if (found) return found;
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  const r = /\.zip$/i.test(file)
    ? spawnSync('ditto', ['-x', '-k', file, dest], { encoding: 'utf8', timeout: 300000 })
    : spawnSync('tar', ['-xf', file, '-C', dest], { encoding: 'utf8', timeout: 300000 });
  if (r.status !== 0) return '';
  return findAppIn(dest);
}

// What kind of build is this file/folder?
//   { kind: 'sim-app' | 'device-app' | 'ipa' | 'android' | 'mac' | 'broken', app, info }
function buildKind(file, buildsDir) {
  if (/\.(apk|aab|apks|xapk)$/i.test(file)) return { kind: 'android' };
  if (/\.ipa$/i.test(file)) return { kind: 'ipa' };
  let app = '';
  if (/\.app$/i.test(file) && fs.existsSync(file) && fs.statSync(file).isDirectory()) app = file;
  else if (/\.(zip|tar|tar\.gz|tgz)$/i.test(file)) app = unpack(file, buildsDir || path.dirname(file));
  if (!app) return { kind: 'broken' };
  const info = appInfo(app);
  if (!info) return { kind: 'broken', app };
  if (info.simulator) return { kind: 'sim-app', app, info };
  if (info.macOnly) return { kind: 'mac', app, info };
  return { kind: 'device-app', app, info };
}

// ---------- Apps on a simulator ----------

function install(udid, app) {
  return simctl(['install', udid, app], { timeout: 300000 });
}

function isInstalled(udid, bundleId) {
  return simctl(['get_app_container', udid, bundleId], { timeout: 30000 }).ok;
}

function launch(udid, bundleId) {
  return simctl(['launch', udid, bundleId], { timeout: 60000 });
}

function screenshot(udid, file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = simctl(['io', udid, 'screenshot', '--type=png', file], { timeout: 60000 });
  return r.ok && fs.existsSync(file) && fs.statSync(file).size > 0;
}

module.exports = {
  xcrun,
  simctl,
  xcodeInfo,
  simctlWorks,
  runtimes,
  devices,
  find,
  boot,
  shutdown,
  showWindow,
  simulatorAppAvailable,
  simulatorAppRunning,
  quitSimulatorApp,
  appInfo,
  buildKind,
  install,
  isInstalled,
  launch,
  screenshot,
};
