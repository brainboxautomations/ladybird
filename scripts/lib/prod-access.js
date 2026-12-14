'use strict';
// FULL ACCESS on production (opt-in, per project, time-limited).
//
// By default production is look-only. When the QA explicitly agrees (after
// being told the risks) and gives a dedicated test account, one project's
// production can be fully tested: logging in, forms, purchases, posts,
// deletes. The grant lives in .qa/prod-access.json and ends after 8 hours, at
// the end of the session, or with `node scripts/stop.js --all`.
// Read by the hooks, the browser network guard and the phone flow runner.

const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', '..', '.qa', 'prod-access.json');
const DEFAULT_HOURS = 8;

let cache = { mtime: -1, data: { grants: [] } };
function read() {
  try {
    const m = fs.statSync(FILE).mtimeMs;
    if (m !== cache.mtime) cache = { mtime: m, data: JSON.parse(fs.readFileSync(FILE, 'utf8')) };
  } catch {
    cache = { mtime: -1, data: { grants: [] } };
  }
  return cache.data;
}

function write(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

function active() {
  const now = Date.now();
  return (read().grants || []).filter((g) => Date.parse(g.expires_at) > now);
}

function isFull(project) {
  return !!project && active().some((g) => g.project === project);
}

function grant(project, run, hours = DEFAULT_HOURS) {
  const now = Date.now();
  const grants = active().filter((g) => g.project !== project);
  const g = { project, run, granted_at: new Date(now).toISOString(), expires_at: new Date(now + hours * 3600 * 1000).toISOString() };
  grants.push(g);
  write({ grants });
  return g;
}

function revoke(project) {
  const grants = active().filter((g) => project && g.project !== project);
  if (!grants.length) fs.rmSync(FILE, { force: true });
  else write({ grants });
}

module.exports = { FILE, isFull, grant, revoke, active, DEFAULT_HOURS };
