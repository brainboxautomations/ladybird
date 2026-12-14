#!/usr/bin/env node
'use strict';
// Stop what Ladybird started (everything in .qa/running.json).
//
//   node scripts/stop.js --all        stop everything (+ leftover test browsers)
//   node scripts/stop.js <name>       stop just one project
//   --quiet  only print the final line    --json  machine-readable
//
// Kills whole process trees, shuts down emulators/simulators we started,
// and checks the ports are free afterwards.

const path = require('path');
const c = require('./lib/common');
const proc = require('./lib/proc');

const args = c.parseArgs();
const target = args._[0];
const all = !!args.all || target === 'all' || target === '--all';

const LABEL = {
  'web-server': 'app',
  'android-emulator': 'Android emulator',
  'ios-simulator': 'iPhone simulator',
  browser: 'test browser',
  process: 'helper',
};

async function stopEntry(e, procs) {
  switch (e.type) {
    case 'android-emulator': {
      // Only emulators Ladybird started are in the list, so this never
      // touches a virtual phone the QA opened themselves.
      if (e.serial && proc.isAlive(e.pid)) require('./lib/android').adb(['-s', e.serial, 'emu', 'kill'], { timeout: 15000 });
      for (let i = 0; i < 20 && proc.isAlive(e.pid); i++) await c.sleep(500);
      if (e.pid) await proc.killTree(e.pid);
      return true;
    }
    case 'ios-simulator': {
      // Only simulators Ladybird booted are in the list: ones the QA opened stay on.
      const I = require('./lib/ios');
      if (e.udid) I.shutdown(e.udid);
      // Close the Simulator window too if we opened it and nothing else runs in it.
      if (e.openedSimulatorApp && !I.devices().some((d) => d.booted)) I.quitSimulatorApp();
      return true;
    }
    default: {
      await proc.killTree(e.pid);
      // Anything still holding the port that belongs to this project's folder
      // (e.g. a server whose parent already exited) is ours too.
      if (e.port && (await proc.isPortInUse(e.port))) {
        for (const pid of proc.pidsOnPort(e.port)) {
          const info = procs.find((x) => x.pid === pid);
          const cmd = (info && info.cmd) || '';
          const cwd = proc.processCwd(pid);
          if ((e.cwd && (cmd.includes(e.cwd) || (cwd && cwd.startsWith(e.cwd)))) || cmd.includes(c.WORKSPACE)) {
            await proc.killTree(pid);
          }
        }
      }
      return true;
    }
  }
}

// Browsers launched by Playwright (the browser Claude drives, or test runs)
// that are still open.
// This folder's name (e.g. ladybird), so renaming the folder never breaks the check.
const ROOT_NAME = require('path').basename(c.ROOT);

async function stopTestBrowsers(procs) {
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  const ours = (p) => {
    // Walk up the parents looking for a Ladybird Playwright process.
    let cur = p;
    for (let i = 0; cur && i < 10; i++) {
      if (/@playwright[\\/](mcp|test)|playwright[\\/]cli/.test(cur.cmd) || cur.cmd.includes(ROOT_NAME)) {
        if (c.isWindows) return true;
        const cwd = proc.processCwd(cur.pid);
        return !cwd || cwd.startsWith(c.ROOT);
      }
      cur = byPid.get(cur.ppid);
    }
    return false;
  };
  const roots = procs.filter((p) => /ms-playwright|playwright_chromiumdev_profile/.test(p.cmd) && !/--type=/.test(p.cmd) && ours(p));
  for (const b of roots) await proc.killTree(b.pid);
  return roots.length;
}

(async () => {
  const data = c.loadRunning();
  const chosen = all ? data.entries : data.entries.filter((e) => e.project === target);
  if (!all && !target) c.fail('What should I stop?', 'Use /qa-exit to stop everything, or /qa-exit <project> for one.');

  const procs = proc.listProcesses();
  let stopped = 0;
  const stillBusy = [];
  for (const e of chosen) {
    const wasAlive = proc.isAlive(e.pid) || (e.port && (await proc.isPortInUse(e.port))) || e.type === 'ios-simulator';
    await stopEntry(e, procs);
    if (wasAlive) stopped++;
    if (e.port && (await proc.isPortInUse(e.port))) stillBusy.push(e.port);
    if (!args.quiet) console.log(`Stopped ${e.project} ${LABEL[e.type] || e.type}${e.port ? ` (port ${e.port})` : ''}.`);
  }
  if (chosen.length) c.removeRunning(chosen.map((e) => e.id));

  let browsers = 0;
  // Full access on production ends when everything is stopped (or just this project).
  require('./lib/prod-access').revoke(all ? undefined : target);
  if (all) require('./lib/github').cancelLogin(); // an unfinished GitHub sign-in
  if (all) {
    browsers = await stopTestBrowsers(proc.listProcesses());
    require('./lib/mobile-session').clear();
  }
  stopped += browsers;

  const left = c.loadRunning().entries.length;
  let line;
  if (!chosen.length && !browsers) line = all ? 'Nothing was running.' : `Nothing was running for "${target}".`;
  else line = `Stopped ${stopped} thing${stopped === 1 ? '' : 's'}.`;
  line += left ? ` ${left} other thing${left === 1 ? ' is' : 's are'} still running (see /qa-status).` : ' Nothing is running now.';
  if (stillBusy.length) line += ` Port ${stillBusy.join(', ')} is still busy — another program on this computer may be using it.`;

  if (args.json) console.log(JSON.stringify({ stopped, browsers, remaining: left, stillBusy }));
  else console.log(line);
})().catch((e) => {
  console.error(`❌ Stopping failed: ${e.message}`);
  console.error('👉 Close the Claude app and reopen it; anything left over will be reported when it starts.');
  process.exit(1);
});
