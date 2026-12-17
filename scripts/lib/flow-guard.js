'use strict';
// MOBILE PRODUCTION GUARD for Maestro flows.
//
// On production, phone flows may only NAVIGATE (open the app, tap through
// screens, scroll, go back, check what's visible, take screenshots) and log
// in with a TEST account. Anything that could create, change, buy, delete,
// send or post is refused. Unknown commands are refused too (allow-list).
//
// FULL ACCESS mode ({ full: true }, the QA opted in with a test account):
// tapping, typing, posting and deleting are fine, but nothing that buys or
// pays (see PURCHASE in risky.js), no card numbers, and still no custom code.
//
// Used by scripts/run-flows.js and by the prod-guard hook for Maestro MCP.

const fs = require('fs');
const path = require('path');
const { RISKY_MOBILE, PURCHASE } = require('./risky');

// Commands that only look or move around.
const SAFE = new Set([
  'launchApp', 'stopApp', 'killApp', 'clearState', 'clearKeychain', 'back', 'hideKeyboard',
  'scroll', 'scrollUntilVisible', 'swipe', 'assertVisible', 'assertNotVisible', 'assertTrue',
  'assertScreenshot', 'extendedWaitUntil', 'waitForAnimationToEnd', 'takeScreenshot',
  'startRecording', 'stopRecording', 'openLink', 'copyTextFrom', 'eraseText', 'setLocation',
  'travel', 'setOrientation', 'setAirplaneMode', 'toggleAirplaneMode', 'waitUntil',
]);
// Tapping: checked against risky words.
const TAPS = new Set(['tapOn', 'doubleTapOn', 'longPressOn']);
// Never on production.
const BLOCKED = {
  runScript: 'runs custom code',
  evalScript: 'runs custom code',
  inputRandomText: 'types made-up data',
  inputRandomEmail: 'types made-up data',
  inputRandomNumber: 'types made-up data',
  inputRandomPersonName: 'types made-up data',
  pasteText: 'pastes text into the app',
  addMedia: 'adds photos/videos to the phone',
  assertWithAI: 'sends screenshots to an online AI service',
  assertNoDefectsWithAI: 'sends screenshots to an online AI service',
  extractTextWithAI: 'sends screenshots to an online AI service',
};
// Allowed in full-access mode only.
const FULL_ONLY = new Set(['inputRandomText', 'inputRandomEmail', 'inputRandomNumber', 'inputRandomPersonName', 'pasteText', 'addMedia', 'pressKey', 'inputText']);
// Something that looks like a card number (13–19 digits, maybe spaced).
const CARD_NUMBER = /(?:\d[ -]?){13,19}/;
// Only test-account settings may be typed, e.g. ${QA_TEST_EMAIL}.
const TEST_ACCOUNT_TEXT = /^\s*(\$\{\s*QA_[A-Z0-9_]+\s*\}\s*)+$/;

function loadYaml() {
  return require('yaml'); // throws if helpers aren't installed: callers fail closed
}

function selectorStrings(v) {
  if (typeof v === 'string' || typeof v === 'number') return [String(v)];
  if (!v || typeof v !== 'object') return [];
  const out = [];
  for (const k of ['text', 'id', 'label', 'below', 'above', 'leftOf', 'rightOf', 'containsChild', 'childOf']) {
    const x = v[k];
    if (typeof x === 'string') out.push(x);
    else if (x && typeof x === 'object') out.push(...selectorStrings(x));
  }
  return out;
}

function hasTarget(v) {
  if (typeof v === 'string' || typeof v === 'number') return true;
  return !!(v && typeof v === 'object' && (v.text || v.id || v.label));
}

// Parse a flow (optional config header + "---" + command list).
function parseFlow(text) {
  const YAML = loadYaml();
  const docs = YAML.parseAllDocuments(String(text));
  for (const d of docs) if (d.errors && d.errors.length) throw new Error(d.errors[0].message.split('\n')[0]);
  const values = docs.map((d) => d.toJS());
  let config = {};
  let commands = [];
  if (values.length === 1) {
    if (Array.isArray(values[0])) commands = values[0];
    else config = values[0] || {};
  } else if (values.length >= 2) {
    config = values[0] || {};
    commands = Array.isArray(values[1]) ? values[1] : [];
  }
  return { config, commands };
}

function lintCommands(commands, ctx, where) {
  for (const [i, raw] of (commands || []).entries()) {
    const at = `${where} step ${i + 1}`;
    let name;
    let arg;
    if (typeof raw === 'string') {
      name = raw;
    } else if (raw && typeof raw === 'object') {
      name = Object.keys(raw)[0];
      arg = raw[name];
    } else {
      ctx.problems.push(`${at}: can't read this step`);
      continue;
    }

    if (ctx.full && FULL_ONLY.has(name)) {
      const t = typeof arg === 'object' && arg ? arg.text : arg;
      if (name === 'inputText' && CARD_NUMBER.test(String(t || ''))) ctx.problems.push(`${at}: typing what looks like a card number (nothing is paid on production)`);
    } else if (BLOCKED[name]) {
      ctx.problems.push(`${at}: "${name}" ${BLOCKED[name]}`);
    } else if (TAPS.has(name)) {
      if (!hasTarget(arg)) ctx.problems.push(`${at}: "${name}" taps a screen position, so I can't tell what it presses`);
      const risky = selectorStrings(arg).find((s) => PURCHASE.test(s) || (!ctx.full && RISKY_MOBILE.test(s)));
      if (risky) ctx.problems.push(ctx.full ? `${at}: tapping "${risky}" could buy or pay (use an account that is already subscribed)` : `${at}: tapping "${risky}" could change real data`);
    } else if (name === 'inputText') {
      const t = typeof arg === 'object' && arg ? arg.text : arg;
      if (!TEST_ACCOUNT_TEXT.test(String(t || ''))) {
        ctx.problems.push(`${at}: typing is only allowed for test-account settings like \${QA_TEST_EMAIL}`);
      }
    } else if (name === 'pressKey') {
      if (/^(enter|search|send)$/i.test(String(arg || '').trim())) ctx.problems.push(`${at}: pressing "${arg}" can submit a form`);
    } else if (name === 'runFlow') {
      if (typeof arg === 'string') lintFile(path.resolve(ctx.baseDir, arg), ctx);
      else if (arg && arg.file) lintFile(path.resolve(ctx.baseDir, arg.file), ctx);
      if (arg && Array.isArray(arg.commands)) lintCommands(arg.commands, ctx, `${at} (runFlow)`);
    } else if (name === 'repeat' || name === 'retry') {
      if (arg && arg.file) lintFile(path.resolve(ctx.baseDir, arg.file), ctx);
      lintCommands(arg && arg.commands, ctx, `${at} (${name})`);
    } else if (!SAFE.has(name)) {
      ctx.problems.push(`${at}: "${name}" is not on the list of look-only steps`);
    }
  }
}

function lintConfig(config, ctx, where) {
  for (const hook of ['onFlowStart', 'onFlowComplete']) {
    if (Array.isArray(config[hook])) lintCommands(config[hook], ctx, `${where} ${hook}`);
  }
}

function lintFile(file, ctx) {
  const rel = path.relative(ctx.root, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    ctx.problems.push(`${path.basename(file)}: flows must live in the run's tests folder`);
    return;
  }
  if (ctx.seen.has(file)) return;
  ctx.seen.add(file);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    ctx.problems.push(`${rel}: file not found`);
    return;
  }
  try {
    const { config, commands } = parseFlow(text);
    const sub = { ...ctx, baseDir: path.dirname(file) };
    lintConfig(config, sub, rel);
    lintCommands(commands, sub, rel);
  } catch (e) {
    ctx.problems.push(`${rel}: not valid YAML (${e.message})`);
  }
}

function newCtx(root, baseDir, full) {
  return { root: path.resolve(root), baseDir: path.resolve(baseDir || root), problems: [], seen: new Set(), full: !!full };
}

// Public API ---------------------------------------------------------------

function lintText(text, { root, baseDir, full }) {
  const ctx = newCtx(root, baseDir, full);
  try {
    const { config, commands } = parseFlow(text);
    lintConfig(config, ctx, 'flow');
    lintCommands(commands, ctx, 'flow');
  } catch (e) {
    ctx.problems.push(`flow: not valid YAML (${e.message})`);
  }
  return ctx.problems;
}

function lintFiles(files, { root, full }) {
  const ctx = newCtx(root, undefined, full);
  for (const f of files) lintFile(path.resolve(root, f), ctx);
  return ctx.problems;
}

function flowFilesIn(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.ya?ml$/i.test(f) && !/^config\.ya?ml$/i.test(f))
    .map((f) => path.join(dir, f));
}

function lintDir(dir, { root, full } = {}) {
  return lintFiles(flowFilesIn(dir), { root: root || dir, full });
}

// Steps that wipe the app's data or the phone's saved passwords. Refused for an
// app that was already on the phone (it may be somebody's own, logged-in app).
function findWipes(node, ctx, baseDir) {
  if (node === 'clearState' || node === 'clearKeychain') ctx.problems.push(`"${node}" would wipe the app's data on the phone`);
  else if (Array.isArray(node)) node.forEach((x) => findWipes(x, ctx, baseDir));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'clearState' || k === 'clearKeychain') && v !== false) ctx.problems.push(`"${k}" would wipe the app's data on the phone`);
      else if ((k === 'runFlow' || k === 'file') && typeof v === 'string') wipesInFile(path.resolve(baseDir, v), ctx);
      else if (v && typeof v === 'object') findWipes(v, ctx, baseDir);
    }
  }
}

function wipesInText(text, ctx, baseDir) {
  try {
    const { config, commands } = parseFlow(text);
    findWipes([config.onFlowStart, config.onFlowComplete, commands], ctx, baseDir);
  } catch (e) {
    ctx.problems.push(`can't read this flow (${e.message})`);
  }
}

function wipesInFile(file, ctx) {
  if (ctx.seen.has(file)) return;
  ctx.seen.add(file);
  if (/\.js$/i.test(file)) return;
  try {
    wipesInText(fs.readFileSync(file, 'utf8'), ctx, path.dirname(file));
  } catch {
    ctx.problems.push(`${path.basename(file)}: file not found`);
  }
}

// { text, baseDir } or { files } → list of problems ([] = the data is safe).
function wipes({ text, baseDir, files }) {
  const ctx = { problems: [], seen: new Set() };
  if (text !== undefined) wipesInText(text, ctx, baseDir);
  for (const f of files || []) wipesInFile(path.resolve(f), ctx);
  return ctx.problems;
}

module.exports = { wipes, lintText, lintFiles, lintDir, flowFilesIn, parseFlow, TEST_ACCOUNT_TEXT };
