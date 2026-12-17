#!/usr/bin/env node
'use strict';
// Run the saved Maestro phone flows of one audit run.
//
//   node scripts/run-flows.js <run-folder-or-project> [--device id] [--only file.yaml] [--confirmed]
//
// On production, every flow is checked first (look-only + test-account log in)
// and the QA must have confirmed (node scripts/run.js confirm-prod <run>).
// Writes mobile-summary.json and copies screenshots into screenshots/.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const c = require('./lib/common');
const A = require('./lib/android');
const { maestroPath } = require('./lib/maestro');
const guard = require('./lib/flow-guard');
const session = require('./lib/mobile-session');
const { resolveRun, rel } = require('./run');

const args = c.parseArgs();
const dir = resolveRun(args._[0]);
const run = c.readJson(path.join(dir, 'run.json'), {});
const testsDir = path.join(dir, 'tests');
if (run.mode === 'manual') c.fail('This is a guided run: you tap on your own phone, so there are no automatic flows to run.', 'Carry on with the guided steps, or start a new run on a virtual phone/simulator.');

const bin = maestroPath();
if (!bin) c.fail('Maestro (the phone test runner) is not installed.', 'Type /qa-setup and follow the 👉 steps for Android.');

let files = guard.flowFilesIn(testsDir);
if (args.only) files = files.filter((f) => path.basename(f) === path.basename(String(args.only)));
if (!files.length) c.fail('There are no phone flows in this run yet.', 'Ask me to write flows for the main journeys first.');

// ----- An app that was already on the phone keeps its data -----
if (run.app_source === 'installed' || (run.environment === 'prod' && run.phone_platform === 'android')) {
  const wipes = guard.wipes({ files });
  if (wipes.length) c.fail(`I won't run this: ${wipes[0]}.`, 'Use plain "launchApp" in the flow: the app was already on the phone, so its data stays.');
}

// ----- Production safety -----
if (run.environment === 'prod') {
  const s = session.read() || {};
  const confirmed = args.confirmed || run.prod_confirmed || (s.run === run.folder && s.prod_confirmed);
  if (!confirmed) {
    c.fail('Phone tests on the live (production) app need your OK first.', 'I will ask you to confirm, then run them.');
  }
  const full = run.prod_access === 'full' && require('./lib/prod-access').isFull(run.project);
  const problems = guard.lintFiles(files, { root: testsDir, full });
  if (problems.length) {
    console.log(problems.map((p) => `  - ${p}`).join('\n'));
    if (full) c.fail('Some flows would buy or pay on the live app.', 'I will take those steps out. For paid features, use an account that is already subscribed.');
    c.fail('Some flows would do more than look around on the live app.', 'I will change those flows to navigation only (or test them on a staging build instead).');
  }
}

// ----- Device -----
const platform = run.phone_platform || ((run.platforms || []).includes('ios') ? 'ios' : 'android');
let device = args.device;
if (!device) {
  // Ready devices as ids: Android serials, or booted iPhone simulator udids.
  const ready = platform === 'ios' ? require('./lib/ios').devices().filter((d) => d.booted).map((d) => d.udid) : A.devices().filter((d) => d.ready).map((d) => d.serial);
  const ours = c.loadRunning().entries.filter((e) => e.type === (platform === 'ios' ? 'ios-simulator' : 'android-emulator')).map((e) => (platform === 'ios' ? e.udid : e.serial));
  const s = session.read();
  const chosen = run.device || (s && s.device);
  device = (chosen && ready.includes(chosen) && chosen) || ready.find((d) => ours.includes(d)) || (ready.length === 1 && ready[0]);
}
if (!device) {
  c.fail(
    'I don\'t know which phone to use.',
    platform === 'ios' ? 'Start an iPhone simulator (I can do that), or tell me which one to use.' : 'Connect one phone or start a virtual phone, or tell me which device to use.'
  );
}

// ----- Run -----
const outDir = path.join(dir, 'maestro-output');
fs.rmSync(outDir, { recursive: true, force: true });
c.ensureDir(outDir);
const reportFile = path.join(dir, 'maestro-report.xml');

const envFile = c.readEnvFile(c.envFile(run.project));
const flowEnv = Object.entries(envFile).filter(([k]) => /^QA_/.test(k));
// The app id may have been learned after the run started (from the installed APK).
const appId = run.app_id || (() => {
  try {
    const p = require('./lib/projects').getProject(run.project, { required: false });
    return (p && p.app_id && p.app_id[platform]) || '';
  } catch {
    return '';
  }
})();
if (appId) flowEnv.push(['APP_ID', appId]);
else {
  c.fail(
    'I don\'t know the app id yet.',
    platform === 'ios' ? 'Install the simulator build first (node scripts/ios.js install <project>).' : 'Install the build first (node scripts/android.js install <project>), or save the id from the Play Store link.'
  );
}

const argv = ['test', '--udid', device, '--format', 'JUNIT', '--output', reportFile, '--test-output-dir', outDir, '--no-ansi'];
for (const [k, v] of flowEnv) argv.push('-e', `${k}=${v}`);
argv.push(...files);

const quote = (s) => (/[\s"&|<>^]/.test(s) ? `"${String(s).replace(/"/g, '\\"')}"` : s);
const startedAt = Date.now();
const child = c.isWindows
  ? spawn([quote(bin), ...argv.map(quote)].join(' '), { shell: true, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  : spawn(bin, argv, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const entry = c.addRunning({ project: run.project, type: 'process', pid: child.pid, command: 'Maestro phone flows', cwd: dir });

const deviceName = platform === 'ios' ? (require('./lib/ios').devices().find((d) => d.udid === device) || {}).name || device : device;
console.log(`Running ${files.length} phone flow(s) on ${deviceName}…`);
let output = '';
const secrets = flowEnv.map(([, v]) => v).filter((v) => v && v.length >= 4);
const hide = (t) => secrets.reduce((acc, s) => acc.split(s).join('••••'), t);
let partial = '';
child.stdout.on('data', (d) => {
  output += d;
  // Relay short progress lines (flow names), nothing noisy. Chunks can end
  // mid-line, so keep the unfinished part for next time.
  const lines = (partial + String(d)).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/);
  partial = lines.pop();
  for (const line of lines) if (/^\s*\[(Passed|Failed|Skipped)\]\s+\S/i.test(line)) console.log(hide(line.trim()));
});
child.stderr.on('data', (d) => (output += d));

child.on('exit', () => {
  c.removeRunning(entry.id);
  const xml = fs.existsSync(reportFile) ? fs.readFileSync(reportFile, 'utf8') : '';
  // maestro-output/<time>/<flow name>/{screenshots,takeScreenshot,…}/*.png
  // Only this run's files (a rerun adds a new <time> folder).
  const copiedNames = new Set();
  const pngs = [];
  const walk = (p, flow) => {
    for (const f of fs.readdirSync(p)) {
      const fp = path.join(p, f);
      const st = fs.statSync(fp);
      if (st.isDirectory()) walk(fp, flow);
      else if (/\.png$/i.test(f) && st.mtimeMs >= startedAt - 1000) pngs.push({ src: fp, flow, auto: path.basename(p) === 'screenshots', mtime: st.mtimeMs });
    }
  };
  if (fs.existsSync(outDir)) {
    for (const t of fs.readdirSync(outDir)) {
      const tp = path.join(outDir, t);
      if (!fs.statSync(tp).isDirectory()) continue;
      for (const flow of fs.readdirSync(tp)) {
        const fp = path.join(tp, flow);
        if (fs.statSync(fp).isDirectory()) walk(fp, flow);
        else if (/\.png$/i.test(flow) && fs.statSync(fp).mtimeMs >= startedAt - 1000) pngs.push({ src: fp, flow: '', auto: false, mtime: fs.statSync(fp).mtimeMs });
      }
    }
  }
  pngs.sort((a, b) => a.mtime - b.mtime);
  const copied = pngs.map((x) => {
    const base = c.safeName(path.basename(x.src, '.png')) || 'screen';
    let name = `mobile-${x.flow ? `${c.safeName(x.flow).slice(0, 40)}-` : ''}${base}.png`;
    for (let i = 2; copiedNames.has(name); i++) name = name.replace(/(-\d+)?\.png$/, `-${i}.png`);
    copiedNames.add(name);
    fs.copyFileSync(x.src, path.join(dir, 'screenshots', name));
    return { ...x, rel: `screenshots/${name}` };
  });

  const flows = [];
  const unescape = (s) => String(s || '').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  for (const m of xml.matchAll(/<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)) {
    const attrs = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], unescape(a[2])]));
    const body = m[3] || '';
    const fail = body.match(/<(failure|error)\b[^>]*?(?:message="([^"]*)")?[^>]*>([\s\S]*?)<\/\1>|<(failure|error)\b[^>]*?message="([^"]*)"[^>]*\/>/);
    const name = attrs.name || attrs.id || 'flow';
    // The failure screenshot Maestro takes automatically, else the last one of that flow.
    const mine = copied.filter((x) => x.flow === name);
    const shot = fail ? mine.filter((x) => x.auto).pop() || mine.pop() || null : null;
    flows.push({
      name,
      status: fail ? 'failed' : /<skipped/.test(body) ? 'skipped' : 'passed',
      error: fail ? hide(unescape(fail[2] || fail[5] || fail[3] || '').trim().split('\n')[0]) : '',
      screenshot: shot ? shot.rel : '',
      duration_s: Number(attrs.time || 0),
    });
  }
  if (!flows.length) {
    console.log(hide(output).split('\n').slice(-25).join('\n'));
    c.fail('The phone flows could not run.', 'This is usually a mistake in a flow file or the app isn\'t installed. I will look at it.');
  }
  // Re-running some flows (--only) updates those and keeps the others' results.
  let screenshots = copied.map((x) => x.rel);
  if (args.only) {
    const prev = c.readJson(path.join(dir, 'mobile-summary.json'), null);
    if (prev && Array.isArray(prev.flows)) {
      const names = new Set(flows.map((f) => f.name));
      flows.unshift(...prev.flows.filter((f) => !names.has(f.name)));
      screenshots = [...new Set([...(prev.screenshots || []), ...screenshots])];
    }
  }
  const summary = {
    device,
    device_name: deviceName,
    platform,
    ran_at: new Date().toISOString(),
    passed: flows.filter((f) => f.status === 'passed').length,
    failed: flows.filter((f) => f.status === 'failed').length,
    skipped: flows.filter((f) => f.status === 'skipped').length,
    flows,
    screenshots,
  };
  c.writeJson(path.join(dir, 'mobile-summary.json'), summary);
  console.log(`\nPhone flows: ${summary.passed} passed, ${summary.failed} failed${summary.skipped ? `, ${summary.skipped} skipped` : ''}.`);
  for (const f of flows.filter((x) => x.status === 'failed')) console.log(`\n✗ ${f.name}\n  ${f.error}${f.screenshot ? `\n  screenshot: ${f.screenshot}` : ''}`);
  console.log(`\nDetails saved in ${rel(path.join(dir, 'mobile-summary.json'))}`);
  process.exit(0);
});
