#!/usr/bin/env node
'use strict';
// READ-ONLY GUARD (PreToolUse on Edit / Write / MultiEdit / NotebookEdit / Read / Grep / Glob / Bash).
//
// The projects we test live in workspace/<name>/app/. QA never changes them:
// no editing files, no git commit/push/reset, no deleting. Writing is only
// allowed in results/, builds/ and .env.qa (through scripts/env.js).
// Also keeps secrets files from being printed.

const path = require('path');
const { ROOT, readInput, deny, allow } = require('./lib');

const input = readInput();
const tool = String(input.tool_name || '');
const ti = input.tool_input || {};
const cwd = input.cwd || ROOT;
const WS = path.join(ROOT, 'workspace');

const norm = (p) => path.resolve(cwd, String(p || '')).split(path.sep).join('/');
const WSN = WS.split(path.sep).join('/');
const insideApp = (abs) => abs.startsWith(WSN + '/') && /^[^/]+\/app(\/|$)/.test(abs.slice(WSN.length + 1));
const isSecretFile = (abs) => /(^|\/)\.env\.qa$/.test(abs);

const READ_ONLY_MSG =
  'Blocked: the project code in workspace/*/app/ is read-only. QA never changes it. ' +
  'Put notes, tests and results in workspace/<project>/results/ instead.';

if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
  const abs = norm(ti.file_path || ti.notebook_path);
  if (insideApp(abs)) deny(READ_ONLY_MSG);
  if (isSecretFile(abs)) deny('Save secrets with: node scripts/env.js set <project> KEY "value" (it never shows the value).');
  allow();
}

// While the practice shop is being tested, its answer key stays closed, or the
// score would mean nothing. (practice.js start/score switch this on and off.)
const PRACTICE = path.join(ROOT, 'practice').split(path.sep).join('/');
function practiceRunning() {
  try {
    const s = JSON.parse(require('fs').readFileSync(path.join(ROOT, '.qa', 'practice-active.json'), 'utf8'));
    return Date.parse(s.until) > Date.now();
  } catch {
    return false;
  }
}
const NO_PEEKING = 'Blocked: the practice answers stay closed until the test is scored. Look only in workspace/practice-shop/. (To stop early: node scripts/practice.js cancel.)';
if (['Read', 'Grep', 'Glob'].includes(tool) && practiceRunning()) {
  const abs = norm(ti.file_path || ti.path || '.');
  if (abs === PRACTICE || abs.startsWith(PRACTICE + '/') || (tool !== 'Read' && PRACTICE.startsWith(abs + '/'))) deny(NO_PEEKING);
}
if (tool === 'Bash' && /(^|[\s'"=/\\])practice([\\/]|\s|['"]|$)/.test(String(ti.command || '')) && practiceRunning()) deny(NO_PEEKING);

if (tool === 'Read') {
  const abs = norm(ti.file_path);
  if (isSecretFile(abs)) deny('Secrets files are never opened or shown. Use: node scripts/env.js check <project> to see which settings are missing.');
  allow();
}

if (tool !== 'Bash') allow();

const cmd = String(ti.command || '');
const cwdN = norm('.');
const mentionsApp = /workspace[\\/][^\s\\/'"]+[\\/]app\b/.test(cmd) || insideApp(cwdN);

// Showing a secrets file.
if (/\.env\.qa\b/.test(cmd) && !/^\s*node\s+(\.\/)?scripts[\\/]/.test(cmd)) {
  deny('Secrets files are never printed. Use: node scripts/env.js check|set|keys <project>.');
}

// Our own helper scripts are allowed to manage the app folder (clone, update, install).
if (/^\s*node\s+(\.\/)?scripts[\\/][\w-]+\.js\b/.test(cmd) && !/[;&|`]|\$\(/.test(cmd.replace(/\|\|?\s*true\s*$/, ''))) allow();

if (mentionsApp) {
  // git commands that change the project or its history.
  if (/\bgit\b[^;&|\n]*\b(commit|push|add|rm|mv|reset|rebase|merge|checkout|switch|restore|stash|clean|cherry-pick|revert|tag|am|apply|pull|config|branch\s+-[dDmM]|remote\s+(add|set-url|remove))\b/.test(cmd)) {
    deny(READ_ONLY_MSG + ' (To get the latest code use: node scripts/project.js update <name>.)');
  }
  // Deleting, moving or rewriting files.
  if (/(^|[\s;&|])(rm|rmdir|del|erase|mv|move|ren|rename|unlink|truncate|shred)\s/.test(cmd) && !/node_modules|coverage|\.next|dist|build/.test(cmd)) {
    deny(READ_ONLY_MSG);
  }
  if (/\b(sed|perl|ruby)\s+(-[a-zA-Z]*i|--in-place)/.test(cmd)) deny(READ_ONLY_MSG);
  // Redirecting output INTO the app folder.
  if (/(>>?|\btee\b(\s+-a)?)\s*['"]?[^\s'"]*workspace[\\/][^\s\\/'"]+[\\/]app[\\/]/.test(cmd)) deny(READ_ONLY_MSG);
  if (insideApp(cwdN) && /(^|[^2&])>>?\s*['"]?(?!\/dev\/null)[^\s'"&]+/.test(cmd) && !/(results|coverage|\/tmp|\$TMPDIR)/.test(cmd)) deny(READ_ONLY_MSG);
  // Package changes that rewrite package.json.
  if (/\b(npm|pnpm|yarn|bun)\s+((add|remove|rm|uninstall|upgrade|update|up|link|version|publish|dedupe)\b|(install|i)\s+(-\S+\s+)*[^-\s])/.test(cmd)) {
    deny('Blocked: adding or changing packages would modify the project. QA uses the project as it is.');
  }
}

// Never push anything anywhere from a QA session.
// (Only a real "git … push" command, not "git" and "push" on different lines.)
if (/(^|[;&|\n(`]|\$\()\s*git(\s+[^\s;&|]+)*?\s+push\b/.test(cmd)) deny('Blocked: QA sessions never push code.');

allow();
