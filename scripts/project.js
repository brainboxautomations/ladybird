#!/usr/bin/env node
'use strict';
// Manage projects in projects.yaml and their copies in workspace/.
//
//   node scripts/project.js list [--json]
//   node scripts/project.js show <name> [--json]
//   node scripts/project.js add <git-url-or-folder> [--name x] [--branch b]
//   node scripts/project.js add-app <name> [--android-id com.x.y] [--ios-id com.x.y]   phone app with no code (builds or store app only)
//   node scripts/project.js detect <name> [--json]      re-detect the stack (doesn't save)
//   node scripts/project.js set <name> <field> <value>   e.g. set shop urls.staging https://staging.shop.com
//   node scripts/project.js confirm <name>              mark details as checked by QA
//   node scripts/project.js update <name>               get the latest code
//   node scripts/project.js remove <name>               remove from the list (keeps files)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const c = require('./lib/common');
const P = require('./lib/projects');
const { detect } = require('./lib/detect');

const args = c.parseArgs();
const [action, name, ...rest] = args._;

function git(argv, cwd) {
  const r = spawnSync('git', argv, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '1' } });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

function nameFromRepo(repo) {
  const last = String(repo).replace(/[\\/]+$/, '').split(/[\\/:]/).pop();
  return c.safeName(last || 'project');
}

function describe(p) {
  const lines = [];
  lines.push(`Project: ${p.name}`);
  lines.push(`  Kind: ${{ web: 'Website', android: 'Android app', ios: 'iPhone app', mixed: p.repo ? 'Phone app (and maybe website)' : 'Phone app (Android and/or iPhone)' }[p.type] || p.type}`);
  lines.push(`  Built with: ${p.stack || 'unknown'}`);
  lines.push(`  Code from: ${p.repo ? `${p.repo}${p.branch ? ` (branch ${p.branch})` : ''}` : 'no code (app builds only)'}`);
  const ids = p.app_id || {};
  if (ids.android) lines.push(`  Android app id: ${ids.android}`);
  if (ids.ios) lines.push(`  iPhone app id: ${ids.ios}`);
  if (p.install) lines.push(`  Install with: ${p.install}`);
  if (p.start) lines.push(`  Start with: ${p.start}`);
  lines.push(`  Local port: ${p.port || 'auto'}`);
  const u = p.urls || {};
  lines.push(`  Staging: ${u.staging || 'not set'}`);
  lines.push(`  Production: ${u.prod || 'not set'}`);
  const ch = p.checks || {};
  lines.push(`  Checks: click-through ${ch.e2e ? 'on' : 'off'}, code review ${ch.code ? 'on' : 'off'}, test coverage ${ch.coverage ? 'on' : 'off'}`);
  if (p.test_accounts_note) lines.push(`  Test accounts: ${p.test_accounts_note}`);
  lines.push(`  Confirmed by QA: ${p.confirmed ? 'yes' : 'not yet'}`);
  return lines.join('\n');
}

function parseValue(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (v === 'null' || v === '') return null;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

switch (action) {
  case 'list': {
    const list = P.listProjects();
    if (args.json) {
      console.log(JSON.stringify(list, null, 2));
      break;
    }
    if (!list.length) {
      console.log('No projects yet. Run /qa and choose "Add new".');
      break;
    }
    for (const p of list) {
      const cloned = !p.repo ? ' (no code, app builds only)' : fs.existsSync(c.appDir(p.name)) ? '' : ' (not downloaded yet)';
      console.log(`- ${p.name}: ${p.stack || p.type}${cloned}`);
    }
    break;
  }

  case 'show': {
    const p = P.getProject(name);
    console.log(args.json ? JSON.stringify(p, null, 2) : describe(p));
    break;
  }

  case 'add': {
    if (!name) c.fail('Tell me where the project lives.', 'Paste its git address, e.g. https://github.com/company/shop.git');
    const repo = name;
    const pname = c.safeName(args.name || nameFromRepo(repo));
    if (P.getProject(pname, { required: false })) {
      c.fail(`A project called "${pname}" already exists.`, `Use it from /qa, or add this one with a different name (--name something-else).`);
    }
    const dir = c.appDir(pname);
    if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
      console.log(`Found an existing copy in workspace/${pname}/app — using it.`);
    } else {
      c.ensureDir(path.dirname(dir));
      console.log(`Downloading ${repo}…`);
      const argv = ['clone', '--depth', '50'];
      if (args.branch) argv.push('--branch', String(args.branch));
      argv.push(repo, dir);
      const r = git(argv, c.ROOT);
      if (!r.ok) {
        const err = r.err.toLowerCase();
        let next = 'Check the address is right and that you can open it in your browser.';
        if (/authentication|permission denied|could not read username|403|404|not found/.test(err)) {
          next = 'This looks like a private project. Ask a developer to give your account access, then try again (you may be asked to sign in).';
        } else if (/could not resolve host|network/.test(err)) {
          next = 'Check your internet connection and try again.';
        }
        c.fail('I could not download the project.', next);
      }
    }
    for (const sub of ['builds', 'results']) c.ensureDir(path.join(c.projectDir(pname), sub));

    const d = detect(dir);
    const branch = args.branch || git(['rev-parse', '--abbrev-ref', 'HEAD'], dir).out || '';
    const project = {
      name: pname,
      repo,
      branch,
      type: d.type,
      stack: d.stack,
      install: d.install,
      start: d.start,
      port: d.port,
      urls: { local: 'http://localhost:{port}', staging: '', prod: '' },
      prod_extra_hosts: [],
      app_id: { android: (d.app_id && d.app_id.android) || '', ios: (d.app_id && d.app_id.ios) || '' },
      checks: { e2e: true, code: true, coverage: !!d.test_command },
      test_command: d.test_command,
      coverage_command: d.coverage_command,
      env_example: d.env_example,
      test_accounts_note: '',
      confirmed: false,
      added_at: new Date().toISOString().slice(0, 10),
    };
    P.saveProject(project);
    console.log(`Saved "${pname}" to the project list (not confirmed yet).\n`);
    console.log(describe(project));
    if (d.notes.length) console.log('\nThings to know:\n' + d.notes.map((n) => `  - ${n}`).join('\n'));
    if (args.json) console.log('\n' + JSON.stringify({ project, detection: d }, null, 2));
    break;
  }

  case 'add-app': {
    if (!name) c.fail('What should the project be called?', 'Use: node scripts/project.js add-app <name> [--android-id com.company.app]');
    const pname = c.safeName(name);
    if (P.getProject(pname, { required: false })) c.fail(`A project called "${pname}" already exists.`, 'Pick it from /qa, or use a different name.');
    const androidId = args['android-id'] ? String(args['android-id']) : '';
    if (androidId && !/^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/.test(androidId)) {
      c.fail('That does not look like an Android app id.', 'It looks like com.company.app. In a Play Store link it is the part after "id=".');
    }
    const iosId = args['ios-id'] ? String(args['ios-id']) : '';
    if (iosId && !/^[A-Za-z][\w-]*(\.[\w-]+)+$/.test(iosId)) {
      c.fail('That does not look like an iPhone app id.', 'It looks like com.company.app. A developer can tell you (it is the "Bundle Identifier").');
    }
    // Android only / iPhone only / both or not known yet.
    const kind = androidId && !iosId ? 'android' : iosId && !androidId ? 'ios' : 'mixed';
    for (const sub of ['builds', 'results']) c.ensureDir(path.join(c.projectDir(pname), sub));
    const project = {
      name: pname,
      repo: '',
      branch: '',
      type: kind,
      stack: 'Phone app (no code)',
      install: '',
      start: '',
      port: null,
      urls: { local: '', staging: '', prod: '' },
      prod_extra_hosts: [],
      app_id: { android: androidId, ios: iosId },
      checks: { e2e: true, code: false, coverage: false },
      test_command: '',
      coverage_command: '',
      env_example: '',
      test_accounts_note: '',
      confirmed: false,
      added_at: new Date().toISOString().slice(0, 10),
    };
    P.saveProject(project);
    console.log(`Saved "${pname}" to the project list (not confirmed yet).`);
    console.log(`Put app builds (Android APK, iPhone simulator .app/.zip) in: ${path.join(c.projectDir(pname), 'builds')}\n`);
    console.log(describe(project));
    break;
  }

  case 'detect': {
    P.getProject(name);
    const d = detect(c.appDir(name));
    console.log(args.json ? JSON.stringify(d, null, 2) : `${d.stack} (${d.type})\n${d.notes.join('\n')}`);
    break;
  }

  case 'set': {
    const [field, ...valueParts] = rest;
    if (!name || !field) c.fail('Missing details.', 'Use: node scripts/project.js set <name> <field> <value>');
    let value = valueParts.join(' ');
    if (field === 'prod_extra_hosts') value = value.split(/[\s,]+/).filter(Boolean);
    else value = parseValue(value);
    if (field === 'name') c.fail('Renaming is not supported.', 'Remove the project and add it again with the new name.');
    P.setField(name, field, value);
    console.log(`Updated ${field} for ${name}.`);
    break;
  }

  case 'confirm': {
    P.setField(name, 'confirmed', true);
    console.log(`Great, "${name}" is confirmed.`);
    break;
  }

  case 'update': {
    const p = P.getProject(name);
    const dir = c.appDir(p.name);
    if (!p.repo) c.fail('This project has no code to update.', 'For a new app version, put the new APK in its builds folder and run /qa again.');
    if (!fs.existsSync(dir)) c.fail('This project has not been downloaded yet.', 'Run /qa and pick it: I will download it first.');
    console.log('Getting the latest code…');
    const branch = p.branch || git(['rev-parse', '--abbrev-ref', 'HEAD'], dir).out;
    const f = git(['fetch', '--depth', '50', 'origin', branch], dir);
    if (!f.ok) c.fail('I could not get the latest code.', 'Check your internet connection and that you still have access to the project.');
    // workspace/*/app is a read-only mirror: always match the remote exactly.
    const r = git(['reset', '--hard', 'FETCH_HEAD'], dir);
    if (!r.ok) c.fail('I could not switch to the latest code.', 'Run /qa-exit to stop the app if it is running, then try again.');
    console.log(`Up to date: ${git(['log', '-1', '--format=%h %s (%cr)'], dir).out}`);
    break;
  }

  case 'remove': {
    const ok = P.removeProject(name);
    console.log(ok ? `Removed "${name}" from the list. Its files are still in workspace/${name}/ (delete that folder yourself if you no longer need it).` : `No project called "${name}".`);
    break;
  }

  default:
    console.log('Use: list | show <name> | add <git-url> | add-app <name> [--android-id x] [--ios-id y] | detect <name> | set <name> <field> <value> | confirm <name> | update <name> | remove <name>');
}
