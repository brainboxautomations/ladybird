#!/usr/bin/env node
'use strict';
// iPhone simulator helper (Mac only). Real iPhones are manual testing only.
//
//   node scripts/ios.js devices [--json]                 iPhone simulators on this Mac
//   node scripts/ios.js start-simulator [name|udid] [--project p]
//                                                        start one (reuses one already open)
//   node scripts/ios.js builds <project> [--json]        builds in workspace/<p>/builds
//   node scripts/ios.js install <project> [file] [--device udid]
//   node scripts/ios.js installed <project|bundle-id> [--device udid]
//   node scripts/ios.js launch <project|bundle-id> [--device udid]
//   node scripts/ios.js screenshot <run>/screenshots/<name>.png [--device udid]
//
// Builds must be SIMULATOR builds (.app folder, or a .zip of it). An .ipa is
// for real iPhones and can't run on a simulator.

const fs = require('fs');
const path = require('path');
const c = require('./lib/common');
const I = require('./lib/ios');

const args = c.parseArgs();
const [action, target, extra] = args._;

const NEED_MAC = 'iPhone testing needs a Mac.';
const NO_XCODE = 'Install Xcode from the Mac App Store, open it once and let it finish installing. Then type /qa-setup.';
const SIM_BUILD =
  'Ask the developers for a SIMULATOR build: in Xcode pick an iPhone simulator as the target, build (⌘B), then Product → Show Build Folder in Finder, and zip the .app from "Debug-iphonesimulator". Put the zip in the builds folder.';

function say(text, data) {
  if (args.json) console.log(JSON.stringify(data));
  else console.log(text);
}

const label = (d) => `${d.name} (iPhone simulator, ${d.runtime})`;

function ensureTools() {
  if (!c.isMac) c.fail(NEED_MAC, 'Use a Mac for iPhone testing, or test the Android app / website here.');
  if (!I.simctlWorks()) c.fail('The iPhone simulator tools are not ready.', NO_XCODE);
}

// --device, else the device chosen for this test, else the one Ladybird
// started, else the only open one.
function pickDevice() {
  ensureTools();
  const list = I.devices();
  if (args.device) {
    const d = list.find((x) => x.udid === args.device || x.name === args.device);
    if (!d) c.fail(`There's no simulator "${args.device}".`, 'Run /qa again and pick one of the listed simulators.');
    if (!d.booted) c.fail(`${label(d)} is not running.`, `Start it first: node scripts/ios.js start-simulator ${d.udid}`);
    return d;
  }
  const booted = list.filter((d) => d.booted);
  const chosen = (require('./lib/mobile-session').read() || {}).device;
  const mine = booted.find((d) => d.udid === chosen);
  if (mine) return mine;
  const ours = c.loadRunning().entries.filter((e) => e.type === 'ios-simulator').map((e) => e.udid);
  const started = booted.find((d) => ours.includes(d.udid));
  if (started) return started;
  if (booted.length === 1) return booted[0];
  if (!booted.length) c.fail('No iPhone simulator is running.', 'Start one (I can do that for you).');
  c.fail(`Several simulators are open: ${booted.map((d) => `${d.name} [${d.udid}]`).join(', ')}.`, 'Tell me which one to use.');
}

function projectOrBundleId(ref) {
  if (!ref) c.fail('Which app?', 'Give a project name or a bundle id like com.company.app.');
  const p = require('./lib/projects').getProject(ref, { required: false });
  if (p) {
    const id = p.app_id && p.app_id.ios;
    if (!id) c.fail(`I don't know the iPhone app id of "${p.name}" yet.`, 'Install a simulator build first (I read the id from it).');
    return { project: p, appId: id };
  }
  if (/^[a-zA-Z][\w-]*(\.[\w-]+)+$/.test(ref)) return { project: null, appId: ref };
  c.fail(`"${ref}" is not a project or an app id.`, 'Use a project name, or an app id like com.company.app.');
}

function builds(project) {
  const dir = path.join(c.projectDir(project), 'builds');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(app|zip|tar|tar\.gz|tgz|ipa)$/i.test(f))
    .map((f) => ({ file: path.join(dir, f), name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

function explainKind(k, name) {
  switch (k.kind) {
    case 'ipa':
      return [`${name} is a build for real iPhones (.ipa), which can't run on a simulator.`, SIM_BUILD];
    case 'device-app':
      return [`${name} is built for real iPhones, not for the simulator.`, SIM_BUILD];
    case 'mac':
      return [`${name} is a Mac app, not an iPhone app.`, SIM_BUILD];
    case 'android':
      return [`${name} is an Android build.`, 'Use it for Android testing, and ask the developers for an iPhone simulator build.'];
    default:
      return [`${name} doesn't look like a working iPhone app build.`, SIM_BUILD];
  }
}

function explainInstallError(out) {
  if (/incompatible|architecture|arm64|x86_64|Mach-O/i.test(out))
    return 'This build was made for a different kind of Mac (Intel vs Apple chip). Ask the developers to build it for "Any iOS Simulator Device" (both chip types).';
  if (/MinimumOSVersion|requires a newer|OS version/i.test(out))
    return 'The app needs a newer iOS than this simulator has. Pick a simulator with a newer iOS (Xcode → Settings → Components to add one).';
  if (/ETIMEDOUT/.test(out)) return 'The simulator is too busy to answer. Wait a minute and try again.';
  return 'Show this to a developer: ' + out.trim().split('\n').pop();
}

(async () => {
  switch (action) {
    case 'devices': {
      ensureTools();
      const ours = c.loadRunning().entries.filter((e) => e.type === 'ios-simulator').map((e) => e.udid);
      const list = I.devices()
        .filter((d) => d.kind === 'iphone' || args.all)
        .map((d) => ({ ...d, started_by_qa_tool: ours.includes(d.udid) }));
      if (args.json) return console.log(JSON.stringify(list, null, 2));
      if (!list.length) return console.log('No iPhone simulators yet. In Xcode: Window → Devices and Simulators → Simulators → "+".');
      for (const d of list) console.log(`- ${label(d)} [${d.udid}] — ${d.booted ? 'running' : 'off'}${d.started_by_qa_tool ? ', started by Ladybird' : ''}`);
      break;
    }

    case 'start-simulator': {
      ensureTools();
      const list = I.devices().filter((d) => d.kind === 'iphone');
      if (!list.length) c.fail('There are no iPhone simulators on this Mac yet.', 'Open Xcode → Settings → Components and add an iOS simulator, then try again.');
      let d;
      if (target) {
        d = I.find(target);
        if (!d) c.fail(`There's no simulator called "${target}".`, `Available: ${list.map((x) => x.name).join(', ')}`);
      } else {
        // Newest iOS first, then a simulator that's off (don't take over one the QA has open).
        const byVersion = (x) => x.runtime.replace('iOS ', '').split('.').map(Number).reduce((a, n) => a * 100 + n, 0);
        d = [...list].sort((a, b) => byVersion(b) - byVersion(a) || Number(a.booted) - Number(b.booted))[0];
      }
      if (d.booted) {
        I.showWindow(d.udid);
        return say(`The simulator ${d.name} is already running.`, { udid: d.udid, name: d.name, runtime: d.runtime, reused: true });
      }
      const openedApp = I.simulatorAppAvailable() && !I.simulatorAppRunning();
      const entry = c.addRunning({ project: args.project || '', type: 'ios-simulator', udid: d.udid, name: d.name, openedSimulatorApp: openedApp, command: `simulator ${d.name}` });
      console.log(`Starting the iPhone simulator ${d.name}… (up to a minute)`);
      const r = I.boot(d.udid, Number(args.timeout || 300) * 1000);
      if (!r.ok) {
        I.shutdown(d.udid);
        c.removeRunning(entry.id);
        const out = r.out + r.err;
        let next = 'Open Xcode → Window → Devices and Simulators, start it there once to see what\'s wrong.';
        if (/runtime|unavailable/i.test(out)) next = 'Its iOS version is missing. Open Xcode → Settings → Components and install it, or pick another simulator.';
        if (/space|disk/i.test(out)) next = 'The Mac is low on disk space. Free up a few GB and try again.';
        c.fail('The iPhone simulator did not start.', next);
      }
      const visible = I.showWindow(d.udid);
      c.updateRunning(entry.id, { readyAt: new Date().toISOString() });
      if (!visible) console.log('(It runs in the background, without a window. Screenshots show what is on its screen.)');
      return say(`The iPhone simulator is ready (${d.name}, ${d.runtime}).`, { udid: d.udid, name: d.name, runtime: d.runtime, reused: false, id: entry.id });
    }

    case 'builds': {
      if (!target) c.fail('Which project?', 'Use: node scripts/ios.js builds <project>');
      const dir = path.join(c.projectDir(target), 'builds');
      const list = builds(target).map((b) => {
        const k = I.buildKind(b.file, dir);
        return { ...b, kind: k.kind, app_id: (k.info && k.info.id) || '' };
      });
      if (args.json) return console.log(JSON.stringify(list.map(({ file, ...b }) => ({ ...b, file: path.relative(c.ROOT, file) }))));
      if (!list.length) return console.log(`No iPhone builds yet. Put the simulator build (.app or .zip) in: ${dir}`);
      const words = { 'sim-app': 'simulator build ✅', 'device-app': 'real-iPhone build ❌', ipa: 'real-iPhone build (.ipa) ❌', android: 'Android build', mac: 'Mac app ❌', broken: 'not a working build ❌' };
      for (const b of list) console.log(`- ${b.name} (${words[b.kind] || b.kind}${b.app_id ? `, ${b.app_id}` : ''}, ${c.friendlyTime(new Date(b.mtime).toISOString())})`);
      break;
    }

    case 'install': {
      if (!target) c.fail('Which project?', 'Use: node scripts/ios.js install <project> [build]');
      ensureTools();
      const P = require('./lib/projects');
      const p = P.getProject(target);
      const dir = path.join(c.projectDir(p.name), 'builds');
      let file = extra ? path.resolve(c.ROOT, extra) : '';
      let k;
      if (!file) {
        const list = builds(p.name);
        if (!list.length) c.fail('There is no iPhone build for this project yet.', `${SIM_BUILD}\nBuilds folder: ${dir}`);
        // Newest simulator build; otherwise explain why the newest one won't work.
        for (const b of list) {
          const kk = I.buildKind(b.file, dir);
          if (kk.kind === 'sim-app') {
            file = b.file;
            k = kk;
            break;
          }
        }
        if (!file) {
          const [what, next] = explainKind(I.buildKind(list[0].file, dir), list[0].name);
          c.fail(what, next);
        }
      }
      if (!fs.existsSync(file)) c.fail(`I can't find ${file}.`, 'Check the name, or put the build into the project\'s builds folder.');
      k = k || I.buildKind(file, dir);
      if (k.kind !== 'sim-app') {
        const [what, next] = explainKind(k, path.basename(file));
        c.fail(what, next);
      }
      const d = pickDevice();
      console.log(`Installing ${k.info.name} on ${label(d)}…`);
      let r = I.install(d.udid, k.app);
      if (!r.ok && /busy|timed? ?out|ETIMEDOUT/i.test(r.err)) {
        await c.sleep(10000);
        r = I.install(d.udid, k.app);
      }
      if (!r.ok) c.fail('The app could not be installed.', explainInstallError(r.out + r.err));
      const id = k.info.id;
      if (id && (!p.app_id || p.app_id.ios !== id)) P.setField(p.name, 'app_id.ios', id);
      // Tell the current audit run (if it's for this project's iPhone app) which app it is.
      const S = require('./lib/mobile-session');
      const ms = S.read();
      if (id && ms && ms.project === p.name && ms.platform === 'ios' && !ms.app_id) {
        S.update({ app_id: id });
        const runFile = path.join(c.ROOT, ms.run || '', 'run.json');
        const run = ms.run ? c.readJson(runFile, null) : null;
        if (run && !run.app_id) c.writeJson(runFile, { ...run, app_id: id });
      }
      say(`Installed ${k.info.name}${k.info.version ? ` ${k.info.version}` : ''} (${id}).`, { udid: d.udid, appId: id, file: path.relative(c.ROOT, file) });
      break;
    }

    case 'installed': {
      const { appId } = projectOrBundleId(target);
      const d = pickDevice();
      const yes = I.isInstalled(d.udid, appId);
      say(yes ? `${appId} is installed on ${label(d)}.` : `${appId} is not installed on ${label(d)}.`, { udid: d.udid, appId, installed: yes });
      break;
    }

    case 'launch': {
      const { project, appId } = projectOrBundleId(target);
      const d = pickDevice();
      if (!I.isInstalled(d.udid, appId)) {
        c.fail(`The app (${appId}) is not on ${label(d)}.`, project ? 'Install the simulator build first (I can do that).' : SIM_BUILD);
      }
      const r = I.launch(d.udid, appId);
      if (!r.ok) c.fail('The app did not open.', 'It may have crashed on start. Try again once; if it happens again, that is a finding for the developers.');
      say(`Opened ${appId} on ${label(d)}.`, { udid: d.udid, appId });
      break;
    }

    case 'screenshot': {
      if (!target) c.fail('Where should I save it?', 'Use: node scripts/ios.js screenshot <run>/screenshots/name.png');
      const file = path.resolve(c.ROOT, target);
      const rel = path.relative(c.WORKSPACE, file);
      if (rel.startsWith('..') || !/[\\/]results[\\/]/.test(file)) c.fail('Screenshots go into a results folder.', 'Use <run folder>/screenshots/<name>.png');
      const d = pickDevice();
      if (!I.screenshot(d.udid, file)) c.fail('I could not take a screenshot.', 'Make sure the simulator is running and try again.');
      say(`Saved ${path.relative(c.ROOT, file)}.`, { file: path.relative(c.ROOT, file) });
      break;
    }

    default:
      console.log('Use: devices | start-simulator [name] | builds <project> | install <project> [build] | installed <app> | launch <app> | screenshot <file>');
  }
})().catch((e) => c.fail(`Something went wrong: ${e.message}`, 'Try again, or run /qa-exit and start over.'));
