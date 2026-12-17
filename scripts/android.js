#!/usr/bin/env node
'use strict';
// Android phones and emulators.
//
//   node scripts/android.js devices [--json]                  connected phones/emulators
//   node scripts/android.js avds [--json]                     virtual phones on this computer
//   node scripts/android.js start-emulator [name] [--project p] [--json]
//   node scripts/android.js install <project> [file.apk] [--device id] [--json]
//   node scripts/android.js launch <project-or-app-id> [--device id]
//   node scripts/android.js installed <project-or-app-id> [--device id]
//   node scripts/android.js screenshot <file.png> [--device id]
//   node scripts/android.js builds <project>                  list builds in builds/
//
// Emulators started here are registered in .qa/running.json BEFORE waiting,
// so /qa-exit and closing Claude always shut them down. Devices that were
// already running are used but never stopped.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const c = require('./lib/common');
const A = require('./lib/android');
const proc = require('./lib/proc');

const args = c.parseArgs();
const [action, target, extra] = args._;

const NO_ADB = 'Android tools are not installed. Type /qa-setup and say "fix it": I will download them for you.';

function say(text, data) {
  if (args.json) console.log(JSON.stringify(data));
  else console.log(text);
}

function label(d) {
  const what = d.kind === 'emulator' ? 'virtual phone' : 'phone';
  return `${d.model || d.serial} (${what}, ${d.serial})`;
}

// Choose the device to use: --device, else the only ready one, else the one we started.
function pickDevice() {
  if (!A.adbPath()) c.fail('I can\'t talk to Android devices yet.', NO_ADB);
  const list = A.devices();
  if (args.device) {
    const d = list.find((x) => x.serial === args.device);
    if (!d) c.fail(`Device "${args.device}" is not connected.`, 'Run /qa again and pick one of the connected devices.');
    if (!d.ready) c.fail(`${label(d)} is not ready.`, A.deviceProblem(d));
    return d;
  }
  const ready = list.filter((d) => d.ready);
  if (!ready.length) {
    const bad = list.find((d) => !d.ready);
    if (bad) c.fail(`${label(bad)} is connected but not ready.`, A.deviceProblem(bad));
    c.fail('No Android phone or emulator is connected.', 'Start a virtual phone (I can do that for you), or plug in an Android phone with USB debugging on.');
  }
  const chosen = (require('./lib/mobile-session').read() || {}).device;
  if (chosen) {
    const d = ready.find((x) => x.serial === chosen);
    if (d) return d;
  }
  if (ready.length === 1) return ready[0];
  const ours = c.loadRunning().entries.filter((e) => e.type === 'android-emulator').map((e) => e.serial);
  const mine = ready.find((d) => ours.includes(d.serial));
  if (mine) return mine;
  c.fail(`Several devices are connected: ${ready.map((d) => `${label(d)} [${d.serial}]`).join(', ')}.`, 'Tell me which one to use.');
}

function projectOrAppId(ref) {
  if (!ref) c.fail('Which app?', 'Give a project name or an app id like com.company.app.');
  try {
    const p = require('./lib/projects').getProject(ref, { required: false });
    if (p) {
      const id = p.app_id && p.app_id.android;
      if (!id) c.fail(`I don't know the Android app id of "${p.name}" yet.`, 'Install a build first (I read the id from it), or tell me the app id from its Play Store link (the part after "id=").');
      return { project: p, appId: id };
    }
  } catch {}
  if (/^[a-zA-Z][\w]*(\.[\w]+)+$/.test(ref)) return { project: null, appId: ref };
  c.fail(`"${ref}" is not a project or an app id.`, 'Use a project name, or an app id like com.company.app.');
}

function builds(project) {
  const dir = path.join(c.projectDir(project), 'builds');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(apk|aab|apks|xapk|ipa|app|zip)$/i.test(f))
    .map((f) => ({ file: path.join(dir, f), name: f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
}

function explainInstallError(out) {
  if (/UPDATE_INCOMPATIBLE|signatures do not match/i.test(out))
    return 'A different copy of this app (for example from the Play Store) is already on the device. Remove it from the device (long-press the icon → Uninstall), then try again.';
  if (/NO_MATCHING_ABIS/i.test(out)) return 'This build doesn\'t run on this kind of device. Ask the developers for a "universal" APK, or use a real phone.';
  if (/OLDER_SDK/i.test(out)) return 'The device\'s Android version is too old for this build. Use a newer emulator or phone.';
  if (/INSUFFICIENT_STORAGE/i.test(out)) return 'The device is full. Delete some apps or photos from it and try again.';
  if (/VERSION_DOWNGRADE/i.test(out)) return 'A newer version is already installed. Remove it from the device first.';
  if (/INVALID_APK|PARSE_FAILED/i.test(out)) return 'The APK file looks broken. Ask the developers for a new build.';
  if (/USER_RESTRICTED|INSTALL_CANCELED_BY_USER/i.test(out)) return 'The phone blocked the install. On the phone, allow "Install via USB" in Developer options, then try again.';
  if (!out.trim() || /timed? ?out|ETIMEDOUT/i.test(out))
    return 'The device is too busy to answer (a new virtual phone keeps setting itself up for several minutes). Wait 2–3 minutes and try again.';
  return 'Show this to a developer: ' + out.trim().split('\n').pop();
}

(async () => {
  switch (action) {
    case 'devices': {
      if (!A.adbPath()) c.fail('Android tools are not installed.', NO_ADB);
      const list = A.devices();
      const ours = c.loadRunning().entries.filter((e) => e.type === 'android-emulator').map((e) => e.serial);
      const rich = list.map((d) => ({
        ...d,
        // Virtual phones all report the same model: their own name tells them apart.
        name: d.kind === 'emulator' && d.ready ? A.emulatorAvdName(d.serial).replace(/_/g, ' ') : d.model,
        started_by_qa_tool: ours.includes(d.serial),
        problem: A.deviceProblem(d),
      }));
      if (args.json) return console.log(JSON.stringify(rich, null, 2));
      if (!rich.length) return console.log('No Android phone or emulator is connected.');
      for (const d of rich) console.log(`- ${d.name || d.model || d.serial} (${d.kind === 'emulator' ? 'virtual phone' : 'phone'}) [${d.serial}] — ${d.ready ? 'ready' : d.problem || d.state}${d.started_by_qa_tool ? ', started by Ladybird' : ''}`);
      break;
    }

    case 'avds': {
      const list = A.avds();
      if (args.json) return console.log(JSON.stringify(list));
      console.log(list.length ? list.map((n) => `- ${n.replace(/_/g, ' ')}  [${n}]`).join('\n') : 'No virtual phones yet. Create one in Android Studio → Device Manager → "+".');
      break;
    }

    case 'start-emulator': {
      const bin = A.emulatorPath();
      if (!bin) c.fail('The Android emulator is not installed.', 'Install Android Studio (https://developer.android.com/studio), open it once, and let it finish setting up.');
      const avds = A.avds();
      if (!avds.length) c.fail('There are no virtual phones on this computer yet.', 'Open Android Studio → Device Manager → "+" → pick a phone (e.g. Pixel) → Next → Finish. Then try again.');
      const avd = target || avds[0];
      if (!avds.includes(avd)) c.fail(`There's no virtual phone called "${avd}".`, `Available: ${avds.join(', ')}`);

      // Already running (started by us or by the QA)? Reuse it, never stop it.
      for (const d of A.devices().filter((x) => x.kind === 'emulator' && x.ready)) {
        if (A.emulatorAvdName(d.serial) === avd) {
          return say(`The virtual phone ${avd.replace(/_/g, ' ')} is already running.`, { serial: d.serial, avd, reused: true });
        }
      }

      const busy = new Set(A.devices().map((d) => d.serial));
      let port = 5554;
      while ((busy.has(`emulator-${port}`) || (await proc.isPortInUse(port)) || (await proc.isPortInUse(port + 1))) && port < 5680) port += 2;
      const serial = `emulator-${port}`;

      c.ensureDir(c.LOG_DIR);
      const logFile = path.join(c.LOG_DIR, `emulator-${avd}.log`);
      const out = fs.openSync(logFile, 'w');
      console.log('Starting the virtual phone… (1–3 minutes the first time)');
      // -no-snapshot-save: don't change the QA's saved emulator state.
      const child = spawn(bin, ['-avd', avd, '-port', String(port), '-no-boot-anim', '-no-snapshot-save', '-no-audio'], {
        detached: true,
        stdio: ['ignore', out, out],
        windowsHide: true,
      });
      child.unref();
      const entry = c.addRunning({ project: args.project || '', type: 'android-emulator', pid: child.pid, serial, avd, command: `emulator -avd ${avd}`, logFile });

      const t0 = Date.now();
      let note = t0;
      let pid = child.pid;
      let lostAt = 0;
      let stable = 0;
      let askedAllow = false;
      while (Date.now() - t0 < Number(args.timeout || 360) * 1000) {
        // On some systems the "emulator" launcher hands over to the real
        // emulator process and exits: follow the process that owns the port.
        if (!proc.isAlive(pid)) {
          const owner = proc.pidsOnPort(port)[0];
          if (owner) {
            pid = owner;
            c.updateRunning(entry.id, { pid });
            lostAt = 0;
          } else if (!lostAt) {
            lostAt = Date.now();
          } else if (Date.now() - lostAt > 20000) {
            break;
          }
        }
        const st = (A.devices().find((x) => x.serial === serial) || {}).state;
        if (st === 'unauthorized' && !askedAllow) {
          console.log('👉 On the virtual phone\'s screen, tap "Allow" on the "Allow USB debugging?" pop-up (tick "Always allow").');
          askedAllow = true;
        }
        // Ready = booted and stable for 3 checks in a row (Android may restart
        // its core services once right after boot).
        stable = st === 'device' && A.systemReady(serial) ? stable + 1 : 0;
        if (stable >= 3) {
          const owner = proc.pidsOnPort(port)[0];
          if (owner && owner !== pid) {
            pid = owner;
            c.updateRunning(entry.id, { pid });
          }
          A.adb(['-s', serial, 'shell', 'input', 'keyevent', '82']); // unlock screen
          c.updateRunning(entry.id, { readyAt: new Date().toISOString() });
          return say(`The virtual phone is ready (${avd.replace(/_/g, ' ')}).`, { serial, avd, reused: false, id: entry.id });
        }
        if (Date.now() - note > 30000) {
          console.log('Still starting the virtual phone…');
          note = Date.now();
        }
        await c.sleep(2000);
      }
      A.adb(['-s', serial, 'emu', 'kill']);
      await proc.killTree(pid);
      await proc.killTree(child.pid);
      c.removeRunning(entry.id);
      const tail = require('./lib/logs').tailLog(logFile, 15);
      console.log(`\nLast lines from the emulator:\n${tail}\n`);
      let next = 'Open Android Studio → Device Manager and start the virtual phone there once to see what\'s wrong.';
      if (/HVF|hypervisor|HAXM|WHPX|acceleration/i.test(tail)) next = 'The computer\'s virtualisation feature is off or unavailable. Ask IT to enable it (Windows: "Windows Hypervisor Platform"), or use a real phone.';
      if (/not enough space|disk/i.test(tail)) next = 'The computer is low on disk space. Free up a few GB and try again.';
      c.fail('The virtual phone did not start.', next);
      break;
    }

    case 'builds': {
      if (!target) c.fail('Which project?', 'Use: node scripts/android.js builds <project>');
      const list = builds(target);
      if (args.json) return console.log(JSON.stringify(list.map((b) => ({ ...b, kind: A.packageKind(b.file) }))));
      if (!list.length) return console.log(`No builds yet. Put the APK file in: ${path.join(c.projectDir(target), 'builds')}`);
      for (const b of list) console.log(`- ${b.name} (${A.packageKind(b.file)}, ${c.friendlyTime(new Date(b.mtime).toISOString())})`);
      break;
    }

    case 'install': {
      if (!target) c.fail('Which project?', 'Use: node scripts/android.js install <project> [file.apk]');
      const P = require('./lib/projects');
      const p = P.getProject(target);
      let file = extra ? path.resolve(c.ROOT, extra) : '';
      if (!file) {
        // Newest APK; an AAB/APK set only if there is no APK (to explain it).
        const list = builds(p.name);
        const apk = list.find((b) => /\.apk$/i.test(b.name)) || list.find((b) => /\.(aab|apks|xapk)$/i.test(b.name));
        if (!apk) c.fail('There is no Android build for this project yet.', `Ask the developers for an APK file and put it in: ${path.join(c.projectDir(p.name), 'builds')}`);
        file = apk.file;
      }
      if (!fs.existsSync(file)) c.fail(`I can't find ${file}.`, 'Check the file name, or put the APK into the project\'s builds folder.');
      const kind = A.packageKind(file);
      if (kind === 'aab' || kind === 'bundle')
        c.fail(
          `${path.basename(file)} is a Play Store upload file (${kind === 'aab' ? 'AAB' : 'APK set'}), which can't be installed directly.`,
          'Ask the developers for an APK instead (Android Studio: Build → Build APK(s)).'
        );
      if (kind === 'ipa') c.fail(`${path.basename(file)} is an iPhone app, not an Android one.`, 'Ask the developers for the Android APK.');
      if (kind !== 'apk') c.fail(`${path.basename(file)} doesn't look like a working APK.`, 'Ask the developers for a new APK build.');

      const d = pickDevice();
      const appId = A.apkAppId(file) || (p.app_id && p.app_id.android) || '';
      const before = appId ? null : A.installedPackages(d.serial);
      console.log(`Installing ${path.basename(file)} on ${label(d)}…`);
      let r = A.installApk(d.serial, file);
      // The device may be busy restarting its services: wait and retry.
      for (let i = 0; i < 4 && !r.ok && A.TRANSIENT.test(r.out + r.err); i++) {
        console.log('The device is busy, trying again in a moment…');
        const t1 = Date.now();
        while (Date.now() - t1 < 60000 && !A.systemReady(d.serial)) await c.sleep(3000);
        await c.sleep(5000);
        r = A.installApk(d.serial, file);
      }
      const outText = r.out + r.err;
      if (!r.ok || /Failure|INSTALL_FAILED/i.test(outText)) c.fail('The app could not be installed.', explainInstallError(outText));
      let finalId = appId;
      if (!finalId && before) {
        const added = [...A.installedPackages(d.serial)].filter((x) => !before.has(x));
        if (added.length === 1) finalId = added[0];
      }
      if (finalId && (!p.app_id || p.app_id.android !== finalId)) P.setField(p.name, 'app_id.android', finalId);
      // Tell the current audit run (if it's for this project) which app it is.
      const S = require('./lib/mobile-session');
      const ms = S.read();
      if (finalId && ms && ms.project === p.name && (ms.platform || 'android') === 'android' && !ms.app_id) {
        S.update({ app_id: finalId });
        if (ms.run) {
          const runFile = path.join(c.ROOT, ms.run, 'run.json');
          const run = c.readJson(runFile, null);
          if (run && !run.app_id) c.writeJson(runFile, { ...run, app_id: finalId });
        }
      }
      say(`Installed${finalId ? ` (${finalId})` : ''}.`, { serial: d.serial, appId: finalId, file: path.relative(c.ROOT, file) });
      break;
    }

    case 'installed': {
      const { appId } = projectOrAppId(target);
      const d = pickDevice();
      const yes = A.isInstalled(d.serial, appId);
      say(yes ? `${appId} is installed on ${label(d)}.` : `${appId} is not installed on ${label(d)}.`, { serial: d.serial, appId, installed: yes });
      break;
    }

    // Which app is open on the phone right now? (The QA opens it, nobody needs an app id.)
    case 'open-app': {
      const d = pickDevice();
      const app = A.openApp(d.serial);
      if (!app) c.fail('I can\'t see an app open on the phone.', 'Unlock the phone, open the app you want to test, leave it on the screen, then try again.');
      say(`Open on ${label(d)}: ${app.appId}${app.version ? `, version ${app.version}` : ''}${app.store ? ', installed from the Play Store' : ''}.`, { serial: d.serial, ...app });
      break;
    }

    // Test an app that is already on the phone. Its data is never cleared.
    case 'use-app': {
      if (!target || !extra) c.fail('Which app?', 'Use: node scripts/android.js use-app <run-folder> <app-id>');
      const dir = require('./run').resolveRun(target);
      const runFile = path.join(dir, 'run.json');
      const run = c.readJson(runFile, {});
      if (run.phone_platform !== 'android') c.fail('This run is not for an Android app.', 'Start an Android test from /qa first.');
      const d = pickDevice();
      if (!A.isInstalled(d.serial, extra)) c.fail(`${extra} is not on ${label(d)}.`, 'Open the app on the phone, then let me look again.');
      const app = A.appInfo(d.serial, extra);
      c.writeJson(runFile, { ...run, app_id: extra, app_source: 'installed', app_version: app.version });
      const S = require('./lib/mobile-session');
      const ms = S.read();
      if (ms && ms.run === run.folder) S.update({ app_id: extra, app_source: 'installed' });
      const P = require('./lib/projects');
      const p = P.getProject(run.project, { required: false });
      if (p && !(p.app_id && p.app_id.android)) P.setField(p.name, 'app_id.android', extra);
      say(`Testing ${extra}${app.version ? ` (version ${app.version})` : ''}, already on ${label(d)}. I won't reinstall it or clear its data.`, { serial: d.serial, ...app });
      break;
    }

    case 'launch': {
      const { project, appId } = projectOrAppId(target);
      const d = pickDevice();
      if (!A.isInstalled(d.serial, appId)) {
        c.fail(
          `The app (${appId}) is not on ${label(d)}.`,
          project && builds(project.name).length
            ? 'Install the build first (I can do that).'
            : `For the live app, open the Play Store on the device, search for it and install it. For a test build, put the APK in workspace/${project ? project.name : '<project>'}/builds/.`
        );
      }
      const r = A.launch(d.serial, appId);
      if (!r.ok || /No activities found|monkey aborted/i.test(r.out + r.err)) c.fail('The app did not open.', 'Open it by hand on the device once, then try again.');
      say(`Opened ${appId} on ${label(d)}.`, { serial: d.serial, appId });
      break;
    }

    case 'screenshot': {
      if (!target) c.fail('Where should I save it?', 'Use: node scripts/android.js screenshot <run>/screenshots/name.png');
      const file = path.resolve(c.ROOT, target);
      const rel = path.relative(c.WORKSPACE, file);
      if (rel.startsWith('..') || !/[\\/]results[\\/]/.test(file)) c.fail('Screenshots go into a results folder.', 'Use <run folder>/screenshots/<name>.png');
      const d = pickDevice();
      if (!A.screenshot(d.serial, file)) c.fail('I could not take a screenshot.', 'Make sure the device screen is on and unlocked.');
      say(`Saved ${path.relative(c.ROOT, file)}.`, { file: path.relative(c.ROOT, file) });
      break;
    }

    default:
      console.log('Use: devices | avds | start-emulator [name] | builds <project> | install <project> [apk] | installed <app> | open-app | use-app <run> <app-id> | launch <app> | screenshot <file>');
  }
})().catch((e) => c.fail(`Something went wrong: ${e.message}`, 'Try again, or run /qa-exit and start over.'));
