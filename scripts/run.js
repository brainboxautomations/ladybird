#!/usr/bin/env node
'use strict';
// Result folders for audit runs.
//
//   node scripts/run.js new <name> --env local|staging|prod [--depth full|smoke|code] [--url http://…] [--platforms web,android|ios] [--mode manual]
//   node scripts/run.js confirm-prod <run> [--full]   (--full: full testing with a test account, never paying)
//   node scripts/run.js set-device <run> <device-id>
//   node scripts/run.js latest <name>     path of the newest run
//   node scripts/run.js list <name>       all runs, newest first
//
// A run folder looks like:
//   workspace/<name>/results/<YYYY-MM-DD_HHMM>_<env>/
//     run.json         what/where/when
//     findings.json    source of truth (built from parts/ by report.js finalize)
//     parts/           each checker writes its own <agent>.json here
//     coverage/        which journeys were tested, partly tested or skipped
//     notes/           plain-language notes from each checker (.md)
//     screenshots/
//     tests/           generated Playwright .spec.ts files

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const c = require('./lib/common');
const P = require('./lib/projects');

const ENVS = { local: 'local', staging: 'staging', prod: 'prod', production: 'prod' };

function rel(p) {
  return path.relative(c.ROOT, p).split(path.sep).join('/');
}

function runsOf(name) {
  const dir = c.resultsDir(name);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{4}-\d{2}-\d{2}_\d{4}/.test(f) && fs.statSync(path.join(dir, f)).isDirectory())
    .sort()
    .reverse()
    .map((f) => path.join(dir, f));
}

// Accepts a run folder path, "<project>" (newest run) or "<project>/<run-folder>".
function resolveRun(ref) {
  if (!ref) c.fail('Which run?', 'Give a project name or a results folder.');
  const asPath = path.resolve(c.ROOT, ref);
  if (fs.existsSync(path.join(asPath, 'run.json')) || fs.existsSync(path.join(asPath, 'findings.json'))) return asPath;
  const [proj, folder] = String(ref).split(/[\\/]/);
  if (folder) {
    const p = path.join(c.resultsDir(proj), folder);
    if (fs.existsSync(p)) return p;
  }
  const latest = runsOf(proj)[0];
  if (latest) return latest;
  c.fail(`I can't find any results for "${ref}".`, 'Run /qa first to test the project.');
}

function newRun(name, opts) {
  const p = P.getProject(name);
  const env = ENVS[String(opts.env || 'local').toLowerCase()];
  if (!env) c.fail(`"${opts.env}" is not a place I know.`, 'Use local, staging or prod.');
  if (env === 'local' && !p.repo && String(opts.platforms || 'web').split(',').map((x) => x.trim()).includes('web')) {
    c.fail('There is no code for this project, so I can\'t run it on this computer.', 'Test its staging or production address instead (or add its code: node scripts/project.js add <code address> --name ' + p.name + ').');
  }
  const base = path.join(c.resultsDir(p.name), `${c.timestamp()}_${env}`);
  let dir = base;
  for (let i = 2; fs.existsSync(dir); i++) dir = `${base}-${i}`;
  for (const sub of ['parts', 'notes', 'screenshots', 'tests', 'coverage']) c.ensureDir(path.join(dir, sub));

  // Shim so generated tests can simply: import { test, expect } from './qa-fixture';
  const fixture = path.relative(path.join(dir, 'tests'), path.join(c.ROOT, 'scripts', 'lib', 'qa-fixture.js')).split(path.sep).join('/');
  fs.writeFileSync(
    path.join(dir, 'tests', 'qa-fixture.js'),
    `// Do not edit: adds Ladybird's production guard to every test.\nmodule.exports = require('${fixture}');\n`
  );

  let url = opts.url || '';
  if (!url && env !== 'local') url = (p.urls && p.urls[env]) || '';
  const git = spawnSync('git', ['log', '-1', '--format=%h|%s|%cI'], { cwd: c.appDir(p.name), encoding: 'utf8' });
  const [commit, subject, date] = (git.stdout || '').trim().split('|');
  const run = {
    project: p.name,
    environment: env,
    base_url: url,
    depth: opts.depth || 'full',
    platforms: String(opts.platforms || 'web').split(',').map((s) => s.trim()).filter(Boolean),
    started_at: new Date().toISOString(),
    finished_at: null,
    code_version: commit ? { commit, subject, date } : null,
    folder: rel(dir),
  };
  const phones = run.platforms.filter((x) => x === 'android' || x === 'ios');
  if (phones.length > 1) {
    c.fail('One run tests one kind of phone.', 'Make one run for Android and another for iPhone (I do this for you in /qa).');
  }
  // Guided (manual) testing: the QA taps on their own phone, Claude guides.
  // No device automation, so it works for iPhones on any computer.
  const manual = String(opts.mode || '') === 'manual';
  if (manual) run.mode = 'manual';
  if (phones[0] === 'ios' && !c.isMac && !manual) c.fail('Automatic iPhone testing needs a Mac.', 'Choose guided testing on your own iPhone instead (I guide, you tap).');
  const phone = phones[0] || '';
  if (phone) {
    run.phone_platform = phone;
    run.app_id = (p.app_id && p.app_id[phone]) || '';
    run.prod_confirmed = false;
  }
  c.writeJson(path.join(dir, 'run.json'), run);
  // Tell the phone guard what is being tested (production = strict rules).
  // Guided runs drive nothing, so they don't touch the phone session.
  if (phone && !manual) {
    require('./lib/mobile-session').write({ project: p.name, platform: phone, environment: env, run: run.folder, app_id: run.app_id, prod_confirmed: false, device: opts.device || '' });
  }
  return { dir, run };
}

if (require.main === module) {
  const args = c.parseArgs();
  const [action, name] = args._;
  switch (action) {
    case 'new': {
      if (!name) c.fail('Which project?', 'Use: node scripts/run.js new <name> --env local');
      const { dir, run } = newRun(name, args);
      if (args.json) console.log(JSON.stringify({ dir: rel(dir), ...run }));
      else console.log(rel(dir));
      break;
    }
    case 'set-url': {
      const dir = resolveRun(name);
      const run = c.readJson(path.join(dir, 'run.json'), {});
      run.base_url = args._[2];
      c.writeJson(path.join(dir, 'run.json'), run);
      console.log(`Saved address ${run.base_url}.`);
      break;
    }
    case 'confirm-prod': {
      // Only after the QA said yes to: "navigation only, test accounts only".
      const dir = resolveRun(name);
      const run = c.readJson(path.join(dir, 'run.json'), {});
      if (run.environment !== 'prod') {
        console.log('This run is not on production: nothing to confirm.');
        break;
      }
      run.prod_confirmed = true;
      run.prod_confirmed_at = new Date().toISOString();
      // --full: the QA agreed to FULL testing with a dedicated test account
      // (log in, forms, posts, deletes), never buying or paying.
      if (args.full) {
        const g = require('./lib/prod-access').grant(run.project, run.folder);
        run.prod_access = 'full';
        run.prod_access_until = g.expires_at;
      } else {
        run.prod_access = 'look';
      }
      c.writeJson(path.join(dir, 'run.json'), run);
      if (run.mode !== 'manual') {
        require('./lib/mobile-session').update({ project: run.project, environment: 'prod', run: run.folder, app_id: run.app_id || '', prod_confirmed: true, prod_access: run.prod_access });
      }
      if (args.full) {
        const until = new Date(run.prod_access_until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        console.log(`Confirmed: FULL testing on the live app of "${run.project}" with the test account, until ${until} (or until everything is stopped). Nothing will be bought or paid.`);
      } else {
        console.log('Confirmed: on the live app I will only navigate and use the test account.');
      }
      break;
    }
    case 'set-device': {
      const dir = resolveRun(name);
      const run = c.readJson(path.join(dir, 'run.json'), {});
      run.device = args._[2];
      c.writeJson(path.join(dir, 'run.json'), run);
      require('./lib/mobile-session').update({ device: run.device });
      console.log(`Using device ${run.device}.`);
      break;
    }
    case 'latest': {
      console.log(rel(resolveRun(name)));
      break;
    }
    case 'list': {
      const runs = runsOf(name);
      if (!runs.length) console.log('No results yet.');
      for (const r of runs) {
        const f = c.readJson(path.join(r, 'findings.json'), null);
        const n = f && Array.isArray(f.findings) ? `${f.findings.length} issue(s)` : 'not finished';
        console.log(`${path.basename(r)} — ${n}`);
      }
      break;
    }
    default:
      console.log('Use: new <name> --env local|staging|prod [--platforms web,android|ios] [--mode manual] | latest <name> | list <name> | set-url <run> <url> | confirm-prod <run> [--full] | set-device <run> <id>');
  }
}

module.exports = { resolveRun, runsOf, newRun, rel };
