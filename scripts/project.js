#!/usr/bin/env node
'use strict';
// Manage projects in projects.yaml and their copies in workspace/.
//
//   node scripts/project.js list [--json]
//   node scripts/project.js show <name> [--json]
//   node scripts/project.js add <git-url-or-folder> [--name x] [--branch b]   (--name of a website-only project = add its code)
//   node scripts/project.js add-site <website-url> [--name x] [--env staging|prod]   website with no code: tested by its address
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
const G = require('./lib/github');

const args = c.parseArgs();
const [action, name, ...rest] = args._;

// For GitHub projects, use the Ladybird GitHub sign-in (scripts/github.js) for
// this one command only; the QA's own Git settings are never changed.
function git(argv, cwd, repo) {
  argv = [...G.gitAuthArgs(repo || ''), ...argv];
  const r = spawnSync('git', argv, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '1' } });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

const GIT_HOSTS = /(^|\.)(github\.com|gitlab\.com|bitbucket\.org|dev\.azure\.com|visualstudio\.com|codeberg\.org|sourceforge\.net)$/i;

// A website address (not a code address): http(s), and either not a known
// code host with no "owner/repo" path, e.g. https://shop.com or https://staging.shop.com/login.
function looksLikeWebsite(u) {
  let url;
  try { url = new URL(u); } catch { return false; }
  if (!/^https?:$/.test(url.protocol)) return false;
  if (/\.git$/i.test(url.pathname)) return false;
  if (GIT_HOSTS.test(url.hostname)) return false;
  return url.pathname.split('/').filter(Boolean).length < 2;
}

function normalizeUrl(u) {
  let s = String(u || '').trim();
  if (!s) return '';
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  try {
    const url = new URL(s);
    if (!/^https?:$/.test(url.protocol)) return '';
    return url.toString().replace(/\/$/, '');
  } catch { return ''; }
}

// "https://staging.shop.example.com" → "shop"
function nameFromSite(u) {
  const parts = new URL(u).hostname.toLowerCase().split('.').filter((x) => !/^(www\d*|staging|stage|test|testing|dev|qa|uat|preview|beta|app|web|m)$/.test(x));
  const label = parts.length > 2 ? parts[parts.length - 3] || parts[0] : parts[0];
  return c.safeName(label || 'website');
}

function guessEnv(u) {
  return /(^|[.-])(staging|stage|test|testing|dev|qa|uat|preview|beta)([.-]|$)/i.test(new URL(u).hostname) ? 'staging' : 'prod';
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
  lines.push(`  Code from: ${p.repo ? `${p.repo}${p.branch ? ` (branch ${p.branch})` : ''}` : p.type === 'web' ? 'no code (tested by its web address)' : 'no code (app builds only)'}`);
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

(async () => {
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
      const cloned = !p.repo ? (p.type === 'web' ? ' (no code, tested by its address)' : ' (no code, app builds only)') : fs.existsSync(c.appDir(p.name)) ? '' : ' (not downloaded yet)';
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
    if (looksLikeWebsite(repo)) {
      c.fail('That looks like a website address, not the project\'s code.', `To test the website without code, use: node scripts/project.js add-site ${repo}`);
    }
    const pname = c.safeName(args.name || nameFromRepo(repo));
    // Adding code to a project that so far was tested by its address only.
    const existing = P.getProject(pname, { required: false });
    if (existing && (existing.repo || existing.type !== 'web')) {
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
      const r = git(argv, c.ROOT, repo);
      if (!r.ok) {
        fs.rmSync(dir, { recursive: true, force: true });
        const err = r.err.toLowerCase();
        const privateLike = /authentication|permission denied|could not read username|terminal prompts disabled|403|404|not found|repository .* not found/.test(err);
        if (/could not resolve host|network|timed out/.test(err)) c.fail('I could not download the project.', 'Check your internet connection and try again.');
        if (privateLike && G.isGithubUrl(repo)) {
          const st = G.status();
          if (!st.signedIn) {
            console.error('NEEDS: github-sign-in');
            c.fail('This GitHub project is private (or the address is wrong), and you are not signed in to GitHub here.', 'Sign in to GitHub: run node scripts/github.js login (it opens a browser page, no password typed here). Then try again. No access at all? Test the website by its address instead.');
          }
          console.error('NEEDS: github-access');
          c.fail(`Your GitHub account "${st.login}" can't open this project.`, `Check the address. If it's right, ask a developer to add "${st.login}" to the project with Read access, then try again. Meanwhile you can test the website by its address.`);
        }
        if (privateLike) {
          c.fail('I could not download the project: it looks private, or the address is wrong.', 'Check the address opens in your browser. If it does, ask a developer to give your account Read access, or test the website by its address instead.');
        }
        c.fail('I could not download the project.', 'Check the address is right and that you can open it in your browser.');
      }
    }
    for (const sub of ['builds', 'results']) c.ensureDir(path.join(c.projectDir(pname), sub));

    const d = detect(dir);
    const branch = args.branch || git(['rev-parse', '--abbrev-ref', 'HEAD'], dir).out || '';
    const keep = existing || {};
    const project = {
      name: pname,
      repo,
      branch,
      type: d.type,
      stack: d.stack,
      install: d.install,
      start: d.start,
      port: d.port,
      urls: { local: 'http://localhost:{port}', staging: (keep.urls && keep.urls.staging) || '', prod: (keep.urls && keep.urls.prod) || '' },
      prod_extra_hosts: keep.prod_extra_hosts || [],
      app_id: { android: (d.app_id && d.app_id.android) || '', ios: (d.app_id && d.app_id.ios) || '' },
      checks: { e2e: true, code: true, coverage: !!d.test_command },
      test_command: d.test_command,
      coverage_command: d.coverage_command,
      env_example: d.env_example,
      test_accounts_note: keep.test_accounts_note || '',
      confirmed: false,
      added_at: keep.added_at || new Date().toISOString().slice(0, 10),
    };
    P.saveProject(project);
    console.log(existing ? `Added the code to "${pname}" (its web addresses are kept). Please check the details again.\n` : `Saved "${pname}" to the project list (not confirmed yet).\n`);
    console.log(describe(project));
    if (d.notes.length) console.log('\nThings to know:\n' + d.notes.map((n) => `  - ${n}`).join('\n'));
    if (args.json) console.log('\n' + JSON.stringify({ project, detection: d }, null, 2));
    break;
  }

  case 'add-site': {
    const url = normalizeUrl(name);
    if (!url) c.fail('That does not look like a website address.', 'Paste it like https://shop.example.com (copy it from your browser\'s address bar).');
    if (!looksLikeWebsite(url) && !args.force) {
      c.fail('That looks like the address of the project\'s code, not its website.', `To download the code, use: node scripts/project.js add ${url}`);
    }
    const env = String(args.env || guessEnv(url)).toLowerCase();
    if (!['staging', 'prod'].includes(env)) c.fail(`"${args.env}" is not a place I know.`, 'Use --env staging (a test copy) or --env prod (the live site).');
    const pname = c.safeName(args.name || nameFromSite(url));
    const existing = P.getProject(pname, { required: false });
    if (existing) {
      if (existing.type === 'web' || existing.type === 'mixed') {
        P.setField(pname, `urls.${env}`, url);
        console.log(`"${pname}" already exists: saved ${url} as its ${env === 'prod' ? 'production (live)' : 'staging'} address.`);
        break;
      }
      c.fail(`A project called "${pname}" already exists.`, 'Pick it from /qa, or add this one with a different name (--name something-else).');
    }
    // Can we reach it? A warning only: it may need a VPN or office network.
    let reach = '';
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 ladybird' } });
      reach = r.status < 500 ? `opens (status ${r.status})` : `answers with an error (status ${r.status})`;
    } catch {
      reach = 'unreachable';
    }
    for (const sub of ['builds', 'results']) c.ensureDir(path.join(c.projectDir(pname), sub));
    const project = {
      name: pname,
      repo: '',
      branch: '',
      type: 'web',
      stack: 'Website (no code)',
      install: '',
      start: '',
      port: null,
      urls: { local: '', staging: env === 'staging' ? url : '', prod: env === 'prod' ? url : '' },
      prod_extra_hosts: [],
      app_id: { android: '', ios: '' },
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
    console.log(reach === 'unreachable'
      ? `⚠️  I couldn't open ${url} from this computer. If it needs a VPN or the office network, connect first.`
      : `The website ${reach}.`);
    console.log(`Saved it as the ${env === 'prod' ? 'production (live) address: I only look there unless you choose full testing' : 'staging (test copy) address'}.\n`);
    console.log(describe(project));
    console.log('\nWithout the code I can click through the website, take screenshots and check links, errors and layout.');
    console.log(`I can't run it on this computer, read its code or run the developers' own tests. Got code access later? node scripts/project.js add <code address> --name ${pname}`);
    if (args.json) console.log('\n' + JSON.stringify({ project, reachable: reach !== 'unreachable' }, null, 2));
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
    const f = git(['fetch', '--depth', '50', 'origin', branch], dir, p.repo);
    if (!f.ok) {
      const needSignIn = G.isGithubUrl(p.repo) && !G.status().signedIn && /authentication|could not read username|403|404|not found/i.test(f.err);
      c.fail('I could not get the latest code.', needSignIn ? 'Sign in to GitHub first: node scripts/github.js login. Then try again.' : 'Check your internet connection and that you still have access to the project.');
    }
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
    console.log('Use: list | show <name> | add <git-url> | add-site <website-url> [--env staging|prod] | add-app <name> [--android-id x] [--ios-id y] | detect <name> | set <name> <field> <value> | confirm <name> | update <name> | remove <name>');
}
})().catch((e) => c.fail('Something went wrong.', `Try again. (${e.message})`));
