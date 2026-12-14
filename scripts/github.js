#!/usr/bin/env node
'use strict';
// GitHub sign-in, so Ladybird can download private projects the QA has access to.
//
//   node scripts/github.js status [--json]     installed? signed in? as whom?
//   node scripts/github.js install             private copy of the GitHub CLI in .qa/tools/gh (no admin rights)
//   node scripts/github.js login [--json]      start the browser sign-in: prints the one-time code and opens github.com/login/device
//   node scripts/github.js wait [--timeout 300]  wait until the QA clicked "Authorize" in the browser
//   node scripts/github.js cancel              stop a sign-in that wasn't finished
//   node scripts/github.js check <repo-url>    can the signed-in account see this project?
//
// No password or token ever passes through Ladybird or the chat.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const c = require('./lib/common');
const G = require('./lib/github');
const proc = require('./lib/proc');

const args = c.parseArgs();
const [action, target] = args._;

function openUrl(url) {
  if (process.env.QA_NO_BROWSER) return false; // tests
  const [cmd, a] = c.isWindows ? ['explorer.exe', [url]] : c.isMac ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, a, { detached: true, stdio: 'ignore', windowsHide: true }).unref(); return true; } catch { return false; }
}

function copy(text) {
  if (process.env.QA_NO_BROWSER) return false; // tests
  const [cmd, a] = c.isWindows ? ['clip', []] : c.isMac ? ['pbcopy', []] : ['xclip', ['-selection', 'clipboard']];
  try { return spawnSync(cmd, a, { input: text, windowsHide: true, timeout: 5000 }).status === 0; } catch { return false; }
}

function assetName(version) {
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  if (c.isMac) return `gh_${version}_macOS_${arch}.zip`;
  if (c.isWindows) return `gh_${version}_windows_${arch}.zip`;
  return `gh_${version}_linux_${arch}.tar.gz`;
}

async function download(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'ladybird' }, redirect: 'follow' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

// Extract with tools every OS already has (tar handles .zip on Windows 10+).
function extract(file, dest) {
  c.ensureDir(dest);
  let r;
  if (c.isMac) r = spawnSync('ditto', ['-x', '-k', file, dest]);
  else r = spawnSync('tar', ['-xf', file, '-C', dest], { windowsHide: true });
  return r.status === 0;
}

async function install() {
  const have = process.env.QA_GH_FORCE_INSTALL ? null : G.ghPath();
  if (have) { console.log(`The GitHub sign-in tool is already installed (${G.status().version || 'gh'}).`); return have; }
  console.log('Downloading the GitHub sign-in tool (one time, about 15 MB)…');
  let rel;
  try {
    rel = JSON.parse((await download('https://api.github.com/repos/cli/cli/releases/latest')).toString('utf8'));
  } catch {
    c.fail('I could not reach GitHub to download the sign-in tool.', 'Check your internet connection and try again.');
  }
  const version = String(rel.tag_name || '').replace(/^v/, '');
  const name = assetName(version);
  const asset = (rel.assets || []).find((a) => a.name === name);
  const sums = (rel.assets || []).find((a) => /checksums\.txt$/.test(a.name));
  if (!asset || !sums) c.fail('I could not find the GitHub sign-in tool for this computer.', 'Install "GitHub CLI" from https://cli.github.com, then try again.');
  const [bin, sumText] = await Promise.all([download(asset.browser_download_url), download(sums.browser_download_url)]);
  const want = (sumText.toString('utf8').split('\n').find((l) => l.trim().endsWith(name)) || '').split(/\s+/)[0];
  const got = crypto.createHash('sha256').update(bin).digest('hex');
  if (!want || want !== got) c.fail('The download looks damaged, so I did not use it.', 'Try again in a minute. If it keeps happening, install "GitHub CLI" from https://cli.github.com.');
  const tmp = path.join(c.QA_DIR, 'tools', `.gh-download-${process.pid}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  c.ensureDir(tmp);
  const archive = path.join(tmp, name);
  fs.writeFileSync(archive, bin);
  if (!extract(archive, tmp)) c.fail('I could not unpack the GitHub sign-in tool.', 'Install "GitHub CLI" from https://cli.github.com, then try again.');
  const top = fs.readdirSync(tmp).find((f) => f.startsWith('gh_') && fs.statSync(path.join(tmp, f)).isDirectory());
  fs.rmSync(G.TOOLS_DIR, { recursive: true, force: true });
  fs.renameSync(path.join(tmp, top), G.TOOLS_DIR);
  fs.rmSync(tmp, { recursive: true, force: true });
  const p = path.join(G.TOOLS_DIR, 'bin', c.isWindows ? 'gh.exe' : 'gh');
  if (!c.isWindows) fs.chmodSync(p, 0o755);
  if (!G.ghPath()) c.fail('The GitHub sign-in tool did not start.', 'Install "GitHub CLI" from https://cli.github.com, then try again.');
  console.log(`Installed (version ${version}).`);
  return p;
}

function readCode() {
  const log = fs.existsSync(G.LOGIN_LOG) ? fs.readFileSync(G.LOGIN_LOG, 'utf8') : '';
  const m = /one-time code(?:\s*\(|:\s*)([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(log);
  return { code: m ? m[1] : '', log };
}

async function startLogin() {
  const st = G.status();
  if (st.signedIn) {
    const out = { signed_in: true, login: st.login };
    if (args.json) console.log(JSON.stringify(out));
    else console.log(`Already signed in to GitHub as ${st.login || 'your account'}. Nothing to do.`);
    return;
  }
  const p = st.installed ? st.path : await install();
  G.cancelLogin();
  c.ensureDir(path.dirname(G.LOGIN_LOG));
  const fd = fs.openSync(G.LOGIN_LOG, 'w');
  const child = spawn(p, ['auth', 'login', '--hostname', G.HOST, '--git-protocol', 'https', '--web', '--skip-ssh-key'], {
    detached: true, stdio: ['ignore', fd, fd], windowsHide: true, env: G.ENV,
  });
  child.unref();
  fs.closeSync(fd);
  c.writeJson(G.LOGIN_FILE, { pid: child.pid, started_at: new Date().toISOString() });
  let code = '';
  for (let i = 0; i < 40 && !code; i++) {
    await c.sleep(500);
    code = readCode().code;
    if (!proc.isAlive(child.pid)) break;
  }
  if (!code) {
    G.cancelLogin();
    c.fail('GitHub did not give me a sign-in code.', 'Check your internet connection and try again. If you are on a company network, ask IT whether github.com is allowed.');
  }
  const url = 'https://github.com/login/device';
  const copied = copy(code);
  const opened = openUrl(url);
  if (args.json) { console.log(JSON.stringify({ signed_in: false, code, url, opened, copied })); return; }
  console.log(`Your one-time code: ${code}${copied ? '  (already copied, you can paste it)' : ''}`);
  console.log(opened ? `I opened ${url} in your browser.` : `Open ${url} in your browser.`);
  console.log('There: sign in to GitHub if asked, paste the code, press Continue, then "Authorize GitHub CLI".');
  console.log('👉 Then run: node scripts/github.js wait');
}

async function waitLogin() {
  const pend = G.pendingLogin();
  const limit = Number(args.timeout || 300) * 1000;
  const t0 = Date.now();
  while (Date.now() - t0 < limit) {
    const st = G.status();
    if (st.signedIn) {
      G.cancelLogin();
      if (args.json) console.log(JSON.stringify({ signed_in: true, login: st.login }));
      else console.log(`Signed in to GitHub as ${st.login || 'your account'}. Private projects you have access to will now download.`);
      return;
    }
    if (!pend) c.fail('No GitHub sign-in is in progress.', 'Start one with: node scripts/github.js login');
    if (!proc.isAlive(pend.pid)) {
      G.cancelLogin();
      const { log } = readCode();
      const expired = /expired|timed out|denied|access_denied/i.test(log);
      c.fail(expired ? 'The sign-in code expired or was cancelled.' : 'The GitHub sign-in did not finish.', 'Say "sign in again" and I will start a new one (you get a fresh code).');
    }
    await c.sleep(3000);
  }
  G.cancelLogin();
  c.fail('I waited 5 minutes but the sign-in was not finished.', 'Say "sign in again" and I will start a new one (you get a fresh code).');
}

(async () => {
  switch (action) {
    case 'status': {
      const st = G.status();
      if (args.json) { console.log(JSON.stringify(st, null, 2)); break; }
      if (!st.installed) console.log('GitHub sign-in: not set up yet. Only needed for private GitHub projects; I set it up when you add one.');
      else if (!st.signedIn) console.log('GitHub sign-in: tool installed, not signed in yet.');
      else console.log(`GitHub sign-in: signed in as ${st.login || 'your account'}.`);
      break;
    }
    case 'install':
      await install();
      break;
    case 'login':
      await startLogin();
      break;
    case 'wait':
      await waitLogin();
      break;
    case 'cancel':
      console.log(G.cancelLogin() ? 'Stopped the GitHub sign-in.' : 'No GitHub sign-in was in progress.');
      break;
    case 'check': {
      if (!target) c.fail('Which project address?', 'Use: node scripts/github.js check <github address>');
      if (!G.isGithubUrl(target)) c.fail('That is not a GitHub address.', 'This check only works for github.com projects.');
      const st = G.status();
      if (!st.signedIn) c.fail('You are not signed in to GitHub yet.', 'Run: node scripts/github.js login');
      const ok = G.canSee(target);
      if (args.json) { console.log(JSON.stringify({ access: !!ok, login: st.login, repo: G.repoSlug(target) })); break; }
      if (ok) console.log(`Your GitHub account ${st.login} can open ${G.repoSlug(target)}.`);
      else c.fail(`Your GitHub account "${st.login}" can't open ${G.repoSlug(target)}.`, `Ask a developer to add "${st.login}" to the project with Read access, or test the website by its address instead.`);
      break;
    }
    default:
      console.log('Use: status | install | login | wait | cancel | check <repo-url>');
  }
})().catch((e) => c.fail('Something went wrong with the GitHub sign-in.', `Try again. (${e.message})`));
