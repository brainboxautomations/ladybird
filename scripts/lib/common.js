'use strict';
// Shared helpers for every Ladybird script. Node only, no shell tricks,
// so everything behaves the same on Windows, macOS and Linux.

const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = path.resolve(__dirname, '..', '..');
const WORKSPACE = path.join(ROOT, 'workspace');
const QA_DIR = path.join(ROOT, '.qa');
const RUNNING_FILE = path.join(QA_DIR, 'running.json');
const PROJECTS_FILE = path.join(ROOT, 'projects.yaml');
const LOG_DIR = path.join(QA_DIR, 'logs');

const isWindows = process.platform === 'win32';
const isMac = process.platform === 'darwin';

// ---------- small utils ----------

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

// Write via a temp file + rename so a crash never leaves half a file.
function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function timestamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

function friendlyTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

// Parse "--key value", "--key=value" and "--flag" into an object; the rest are positional.
function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > -1) {
        out[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out[a.slice(2)] = next;
          i++;
        } else {
          out[a.slice(2)] = true;
        }
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

// Plain-language failure: what went wrong + what to do next. Exits.
function fail(message, nextStep) {
  console.error(`❌ ${message}`);
  if (nextStep) console.error(`👉 ${nextStep}`);
  process.exit(1);
}

function safeName(name) {
  return String(name)
    .toLowerCase()
    .replace(/\.git$/, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

// ---------- project paths ----------

function projectDir(name) {
  return path.join(WORKSPACE, name);
}
function appDir(name) {
  return path.join(WORKSPACE, name, 'app');
}
function resultsDir(name) {
  return path.join(WORKSPACE, name, 'results');
}
function envFile(name) {
  return path.join(WORKSPACE, name, '.env.qa');
}

// ---------- simple cross-process lock (for running.json) ----------

function withLock(name, fn) {
  ensureDir(QA_DIR);
  const lock = path.join(QA_DIR, `${name}.lock`);
  const started = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      // A lock older than 15s belongs to a crashed script: take it over.
      try {
        const age = Date.now() - fs.statSync(lock).mtimeMs;
        if (age > 15000) {
          fs.rmSync(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() - started > 20000) throw new Error('Timed out waiting for a lock on ' + name);
      sleepSync(50);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

// ---------- running registry (.qa/running.json) ----------

function loadRunning() {
  const data = readJson(RUNNING_FILE, null);
  if (!data || !Array.isArray(data.entries)) return { entries: [] };
  return data;
}

function saveRunning(data) {
  writeJson(RUNNING_FILE, data);
}

function addRunning(entry) {
  return withLock('running', () => {
    const data = loadRunning();
    const full = {
      id: `${entry.project || 'qa'}-${entry.type}-${Date.now().toString(36)}`,
      startedAt: new Date().toISOString(),
      ...entry,
    };
    data.entries.push(full);
    saveRunning(data);
    return full;
  });
}

function updateRunning(id, patch) {
  return withLock('running', () => {
    const data = loadRunning();
    const e = data.entries.find((x) => x.id === id);
    if (e) Object.assign(e, patch);
    saveRunning(data);
    return e;
  });
}

function removeRunning(ids) {
  const set = new Set([].concat(ids));
  return withLock('running', () => {
    const data = loadRunning();
    data.entries = data.entries.filter((e) => !set.has(e.id));
    saveRunning(data);
    return data;
  });
}

// ---------- .env files ----------

function parseEnv(text) {
  const out = {};
  const comments = {};
  let pending = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) {
      pending = [];
      continue;
    }
    if (line.startsWith('#')) {
      pending.push(line.replace(/^#+\s?/, ''));
      continue;
    }
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let val = m[2];
    const inline = val.match(/^([^'"#]*?)\s+#\s?(.*)$/);
    if (inline) {
      val = inline[1];
      pending.push(inline[2]);
    }
    val = val.trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[m[1]] = val;
    if (pending.length) comments[m[1]] = pending.join(' ');
    pending = [];
  }
  return { values: out, comments };
}

function readEnvFile(file) {
  try {
    return parseEnv(fs.readFileSync(file, 'utf8')).values;
  } catch {
    return {};
  }
}

module.exports = {
  ROOT,
  WORKSPACE,
  QA_DIR,
  RUNNING_FILE,
  PROJECTS_FILE,
  LOG_DIR,
  isWindows,
  isMac,
  os,
  ensureDir,
  readJson,
  writeJson,
  sleep,
  sleepSync,
  timestamp,
  friendlyTime,
  parseArgs,
  fail,
  safeName,
  projectDir,
  appDir,
  resultsDir,
  envFile,
  withLock,
  loadRunning,
  saveRunning,
  addRunning,
  updateRunning,
  removeRunning,
  parseEnv,
  readEnvFile,
};
