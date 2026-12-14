'use strict';
// GitHub sign-in for private projects, through the GitHub CLI ("gh").
// - Uses the gh already on this computer, or a private copy in .qa/tools/gh
//   (downloaded by `node scripts/github.js install`, no admin rights needed).
// - The sign-in is a browser flow: the QA types a one-time code on github.com
//   and clicks "Authorize". No passwords or tokens pass through Ladybird.
// - The QA's own Git settings are never changed: Ladybird passes the sign-in to
//   its own git commands only (see gitAuthArgs).

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const c = require('./common');

const TOOLS_DIR = path.join(c.QA_DIR, 'tools', 'gh');
const LOGIN_FILE = path.join(c.QA_DIR, 'github-login.json');
const LOGIN_LOG = path.join(c.QA_DIR, 'logs', 'github-login.log');
const HOST = 'github.com';
const ENV = { ...process.env, GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1', GH_SPINNER_DISABLED: '1' };

function exe(name) { return c.isWindows ? `${name}.exe` : name; }

function works(p) {
  try {
    const r = spawnSync(p, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 15000, env: ENV });
    return r.status === 0 ? (r.stdout || '').split('\n')[0].trim() : null;
  } catch { return null; }
}

// Our own copy first, then gh on PATH, then the usual install places
// (apps started from the Dock or Start menu don't always see the full PATH).
function ghPath() {
  const candidates = [
    path.join(TOOLS_DIR, 'bin', exe('gh')),
    'gh',
    ...(c.isWindows
      ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'GitHub CLI', 'gh.exe')]
      : ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']),
  ];
  for (const p of candidates) {
    if (p !== 'gh' && !fs.existsSync(p)) continue;
    if (works(p)) return p;
  }
  return null;
}

function gh(argv, opts = {}) {
  const p = opts.path || ghPath();
  if (!p) return { ok: false, out: '', err: 'gh not installed', code: -1 };
  const r = spawnSync(p, argv, { encoding: 'utf8', windowsHide: true, timeout: opts.timeout || 30000, env: ENV });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim(), code: r.status };
}

function login(p) {
  const r = gh(['api', 'user', '--jq', '.login'], { path: p, timeout: 20000 });
  return r.ok ? r.out : '';
}

function status() {
  const p = ghPath();
  if (!p) return { installed: false, signedIn: false, login: '', path: '' };
  const s = gh(['auth', 'status', '--hostname', HOST], { path: p, timeout: 20000 });
  const signedIn = s.ok;
  return { installed: true, path: p, own_copy: p.startsWith(TOOLS_DIR), version: works(p), signedIn, login: signedIn ? login(p) : '' };
}

function isGithubUrl(url) {
  return /^(https?:\/\/|git@|ssh:\/\/git@)(www\.)?github\.com[/:]/i.test(String(url || '').trim());
}

// "owner/repo" from any GitHub address.
function repoSlug(url) {
  const m = /github\.com[/:]([^/\s]+)\/([^/\s#?]+)/i.exec(String(url || ''));
  return m ? `${m[1]}/${m[2].replace(/\.git$/i, '')}` : '';
}

// Extra git arguments that make one git command use the gh sign-in for
// github.com only. Nothing is written to the QA's Git settings.
function gitAuthArgs(url) {
  if (url && !isGithubUrl(url)) return [];
  const p = ghPath();
  if (!p) return [];
  if (!gh(['auth', 'status', '--hostname', HOST], { path: p, timeout: 20000 }).ok) return [];
  const helper = `!"${p.split(path.sep).join('/')}" auth git-credential`;
  return ['-c', `credential.https://${HOST}.helper=`, '-c', `credential.https://${HOST}.helper=${helper}`];
}

// Can the signed-in account see this repository?
function canSee(url) {
  const slug = repoSlug(url);
  if (!slug) return null;
  const r = gh(['api', `repos/${slug}`, '--jq', '.full_name'], { timeout: 20000 });
  return r.ok;
}

function pendingLogin() {
  return c.readJson(LOGIN_FILE, null);
}

function cancelLogin() {
  const pend = pendingLogin();
  if (!pend) return false;
  try { process.kill(pend.pid); } catch {}
  try { fs.unlinkSync(LOGIN_FILE); } catch {}
  return true;
}

module.exports = { TOOLS_DIR, LOGIN_FILE, LOGIN_LOG, HOST, ENV, ghPath, gh, status, login, isGithubUrl, repoSlug, gitAuthArgs, canSee, pendingLogin, cancelLogin };
