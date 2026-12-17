#!/usr/bin/env node
'use strict';
// PRODUCTION GUARD (PreToolUse + PostToolUse).
//
// Production = the live site real customers use. QA may only LOOK at it.
// This hook blocks browser actions that could change something there:
// form submits, purchases, payments, deletes, sign-ups, log-ins, uploads,
// running custom code. A second, network-level guard inside the browser
// (scripts/lib/net-guard.js) blocks any POST/PUT/PATCH/DELETE to production
// even if something slips past this hook.
//
// PostToolUse on browser tools only records the page the browser is on.
//
// PHONES (Maestro): on production only navigation-only flows run, typing is
// limited to test-account settings, and the QA must confirm first. Flows are
// checked by scripts/lib/flow-guard.js. If we don't know which app/place is
// being tested (.qa/mobile-session.json missing), production rules apply.

const fs = require('fs');
const path = require('path');
const { ROOT, readInput, deny, allow } = require('./lib');

let prod;
try {
  prod = require(path.join(ROOT, 'scripts', 'lib', 'prod-hosts.js'));
} catch {
  allow();
}

const STATE = path.join(ROOT, '.qa', 'browser-state.json');
const input = readInput();
const tool = String(input.tool_name || '');
const ti = input.tool_input || {};

function mobileSession() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, '.qa', 'mobile-session.json'), 'utf8'));
  } catch {
    return null;
  }
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch {
    return {};
  }
}

// ---------- PostToolUse: remember where the browser is ----------
if (input.hook_event_name === 'PostToolUse') {
  const text = JSON.stringify(input.tool_response || '');
  const all = [...text.matchAll(/Page URL: (\S+?)(?:\\n|\\"|"|\s|$)/g)];
  if (all.length) {
    try {
      fs.mkdirSync(path.dirname(STATE), { recursive: true });
      fs.writeFileSync(STATE, JSON.stringify({ url: all[all.length - 1][1], at: new Date().toISOString() }));
    } catch {}
  }
  allow();
}

const BLOCK_MSG = (what, project) =>
  `Blocked: ${what} on the PRODUCTION site${project ? ` of "${project}"` : ''}. Production is look-only: no submitting forms, buying, paying, deleting, signing up or logging in. ` +
  'Use staging for anything that changes data, or check it manually with a test account.';

const { RISKY_WEB: RISKY, PURCHASE, PAYMENT_FIELD, isPaymentRequest } = require(path.join(ROOT, 'scripts', 'lib', 'risky.js'));
// Full access on production (opt-in per project; see scripts/lib/prod-access.js).
// If it can't be read, the strict look-only rules apply.
function access() {
  try {
    return require(path.join(ROOT, 'scripts', 'lib', 'prod-access.js'));
  } catch {
    return { isFull: () => false };
  }
}

// ---------- Bash: block changing requests to production ----------
if (tool === 'Bash') {
  const cmd = String(ti.command || '');
  // Look at each separate command (split on ; && || | and new lines).
  for (const seg of cmd.split(/;|&&|\|\||\||\n/)) {
    const s = seg.trim();
    const client = s.match(/^(?:\S+=\S+\s+)*(curl|wget|http|https|xh|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)(\.exe)?\b/i);
    if (!client) continue;
    const urls = s.match(/https?:\/\/[^\s'"]+/g) || [];
    const hit = urls.map((u) => prod.matchProd(u)).find(Boolean);
    if (!hit) continue;
    const changing =
      /(-X|--request|--method|-Method)\s*=?\s*['"]?(POST|PUT|PATCH|DELETE)/i.test(s) ||
      /\s(-d|-F|-T|--data\S*|--form\S*|--json|--upload-file|--post-data|--post-file|--body-data|-Body|-InFile)(\s|=|$)/.test(s) ||
      // httpie style: http POST url  /  key=value data items
      (/^(http|https|xh)\b/i.test(s) && /\s(POST|PUT|PATCH|DELETE)\s/i.test(s));
    if (changing && access().isFull(hit.project) && !urls.some((u) => isPaymentRequest(u))) continue;
    if (changing) deny(BLOCK_MSG('sending data with a command', hit.project));
  }
  // Generated tests must go through the guarded runner.
  if (/playwright(\.cmd)?\s+test\b/.test(cmd) && /results[\\/]/.test(cmd)) {
    deny('Run generated tests with: node scripts/run-tests.js <run-folder>  (it adds the production guard).');
  }
  // Phone flows must go through the guarded runner; no Maestro Cloud uploads.
  if (/(^|[\s;&|/\\])maestro(\.bat)?\s+(--?\S+\s+)*(test|record)\b/.test(cmd) && !/\s(--help|-h)(\s|$)/.test(cmd)) {
    deny('Run phone flows with: node scripts/run-flows.js <run-folder>  (it checks them and keeps the live app safe).');
  }
  if (/(^|[\s;&|/\\])maestro(\.bat)?\s+(--?\S+\s+)*cloud\b/.test(cmd)) {
    deny('Maestro Cloud is not set up for Ladybird. Phone tests run on this computer.');
  }
  // Raw adb taps/typing would bypass the phone guard when testing the live app.
  if (/\badb(\.exe)?\b[^;&|]*\bshell\b[^;&|]*\b(input|am\s+(start|broadcast)|content\s+(insert|update|delete)|pm\s+clear)\b/.test(cmd) || /\badb(\.exe)?\b[^;&|]*\b(uninstall|emu\s+sms)\b/.test(cmd)) {
    const ms = mobileSession();
    if (!ms || (ms.environment === 'prod' && !access().isFull(ms.project))) {
      deny('Blocked: direct phone commands are not allowed while testing the live app. Use Maestro flows (they are checked first) or node scripts/android.js.');
    }
  }
  if (/\badb(\.exe)?\b[^;&|]*\b(pm\s+clear|uninstall)\b/.test(cmd)) {
    const ms = mobileSession();
    if (ms && ms.app_source === 'installed') deny('Blocked: this app was already on the phone, so it is never removed and its data is never cleared.');
  }
  // iPhone simulators: never wipe, delete, rename or shut them down directly
  // (some may be the QA's own). Ladybird's scripts do the safe parts.
  if (/\bsimctl\b[^;&|\n]*\b(erase|delete|shutdown|uninstall|unpair|rename|clone|create)\b/.test(cmd)) {
    deny('Blocked: simulators are only started and stopped by Ladybird (node scripts/ios.js, node scripts/stop.js). Simulators the QA uses themselves must not be changed.');
  }
  if (/\badb(\.exe)?\b[^;&|\n]*\bemu\s+kill\b/.test(cmd)) {
    deny('Blocked: stop virtual phones with node scripts/stop.js (it only stops the ones Ladybird started).');
  }
  // Raw simulator actions would bypass the phone guard when testing the live app.
  if (/\bsimctl\b[^;&|\n]*\b(openurl|privacy|push|addmedia|pbcopy|keychain|location)\b/.test(cmd)) {
    const ms = mobileSession();
    if (!ms || (ms.environment === 'prod' && !access().isFull(ms.project))) {
      deny('Blocked: direct simulator commands are not allowed while testing the live app. Use Maestro flows (they are checked first) or node scripts/ios.js.');
    }
  }
  allow();
}

// ---------- Maestro MCP (phones) ----------
if (tool.startsWith('mcp__maestro__')) {
  const action = tool.replace('mcp__maestro__', '');
  if (/cloud/.test(action)) deny('Maestro Cloud is not set up for Ladybird. Phone tests run on this computer.');
  if (action !== 'run') allow(); // list_devices, inspect_screen, take_screenshot, cheat_sheet: look-only
  const ms = mobileSession();
  // Only the device chosen for this test: the QA may have their own phones
  // or emulators connected that Ladybird must not touch.
  if (ms && ms.device && ti.device_id && ti.device_id !== ms.device) {
    deny(`This test uses the device ${ms.device}. Run phone flows only there (other connected devices may be personal ones).`);
  }
  const isProd = !ms || ms.environment === 'prod';
  // An app that was already on the phone keeps its data (also on staging).
  if (ms && (ms.app_source === 'installed' || (isProd && ms.platform === 'android'))) {
    let wipes;
    try {
      const guard = require(path.join(ROOT, 'scripts', 'lib', 'flow-guard.js'));
      const base = path.join(ms.run ? path.join(ROOT, ms.run) : ROOT, 'tests');
      const files = [...(Array.isArray(ti.files) ? ti.files.map((f) => path.resolve(ROOT, f)) : []), ...(ti.dir ? guard.flowFilesIn(path.resolve(ROOT, ti.dir)) : [])];
      wipes = guard.wipes({ text: ti.yaml, baseDir: base, files });
    } catch (e) {
      deny('I could not check this phone flow, so it was not run. Type /qa-setup to repair the helpers.');
    }
    if (wipes.length) deny(`Blocked: ${wipes[0]}. This app was already on the phone, so use plain "launchApp".`);
  }
  if (!isProd) allow();
  if (!ms) deny('Start the phone test from /qa first (so I know which app and which place you are testing). Until then, phone actions follow the strict live-app rules.');
  if (!ms.prod_confirmed) deny('Phone tests on the LIVE app need the QA\'s OK first: ask them, then run node scripts/run.js confirm-prod <run>.');
  let problems;
  try {
    const guard = require(path.join(ROOT, 'scripts', 'lib', 'flow-guard.js'));
    const runDir = ms.run ? path.join(ROOT, ms.run) : ROOT;
    const root = path.join(runDir, 'tests');
    var full = access().isFull(ms.project);
    if (ti.yaml) problems = guard.lintText(ti.yaml, { root, baseDir: root, full });
    else if (Array.isArray(ti.files)) problems = guard.lintFiles(ti.files.map((f) => path.resolve(ROOT, f)), { root, full });
    else if (ti.dir) problems = guard.lintDir(path.resolve(ROOT, ti.dir), { root, full });
    else problems = ['nothing to run'];
  } catch (e) {
    deny('I could not check this phone flow, so it was not run on the live app. Type /qa-setup to repair the helpers.');
  }
  if (problems.length) {
    deny((full ? 'Blocked on the LIVE app (full access, but nothing is bought or paid):\n- ' : 'Blocked on the LIVE app (navigation and test-account log in only):\n- ') + problems.slice(0, 8).join('\n- '));
  }
  allow();
}

if (!tool.startsWith('mcp__playwright__')) allow();
const action = tool.replace('mcp__playwright__', '');

// Never allowed: these could switch off the network guard.
if (action === 'browser_unroute') deny('Blocked: removing network rules would switch off the production guard.');
if (action === 'browser_run_code_unsafe' && /unroute|route\s*\(|setExtraHTTPHeaders|\.request\.|APIRequest|fetch\s*\(/.test(String(ti.code || ''))) {
  deny('Blocked: custom browser code may not change network rules or send its own requests. Use normal clicks and checks instead.');
}

// Where is the browser right now?
let current = readState().url || '';
if (action === 'browser_navigate') allow(); // looking is always fine
if (action === 'browser_tabs' && ti.url) allow();
const hit = current ? prod.matchProd(current) : null;
if (!hit) allow();

// ----- The browser is on production -----
const desc = `${ti.element || ''} ${ti.target || ''}`.trim();

// Full access (the QA opted in for this project, with a test account):
// everything is allowed except spending money or typing payment details.
if (access().isFull(hit.project)) {
  const NO_PAY = `Blocked: ${'%s'} on the PRODUCTION site of "${hit.project}". Even with full access, nothing is bought or paid on production. For paid features, use an account that is already subscribed.`;
  const fields = Array.isArray(ti.fields) ? ti.fields.map((f) => `${f.name || ''} ${f.element || ''}`).join(' ') : '';
  if (['browser_click', 'browser_check', 'browser_select_option', 'browser_drag', 'browser_hover'].includes(action) && PURCHASE.test(desc)) {
    deny(NO_PAY.replace('%s', `clicking "${desc.slice(0, 60)}"`));
  }
  if (['browser_type', 'browser_press_sequentially', 'browser_fill_form'].includes(action) && PAYMENT_FIELD.test(`${desc} ${fields}`)) {
    deny(NO_PAY.replace('%s', 'typing into a card or bank field'));
  }
  allow();
}
switch (action) {
  case 'browser_fill_form':
    deny(BLOCK_MSG('filling in a form', hit.project));
  case 'browser_file_upload':
  case 'browser_drop':
    deny(BLOCK_MSG('uploading a file', hit.project));
  case 'browser_evaluate':
  case 'browser_run_code_unsafe':
  case 'browser_webmcp_call':
  case 'browser_route':
    deny(BLOCK_MSG('running custom code', hit.project));
  case 'browser_mouse_click_xy':
  case 'browser_mouse_down':
  case 'browser_mouse_up':
  case 'browser_mouse_drag_xy':
    deny(BLOCK_MSG('clicking by screen position (I can\'t tell what it would press)', hit.project));
  case 'browser_handle_dialog':
    if (ti.accept) deny(BLOCK_MSG('accepting a confirmation pop-up', hit.project));
    allow();
  case 'browser_type':
  case 'browser_press_sequentially':
    if (ti.submit) deny(BLOCK_MSG('submitting what was typed', hit.project));
    if (/pass(word)?|card|cvv|cvc|iban|account number/i.test(desc)) deny(BLOCK_MSG('typing into a password or payment field', hit.project));
    allow();
  case 'browser_press_key':
  case 'browser_keydown':
    if (/^(enter|return|numpadenter)$/i.test(String(ti.key || ''))) deny(BLOCK_MSG('pressing Enter (it can submit a form)', hit.project));
    allow();
  case 'browser_click':
  case 'browser_check':
  case 'browser_uncheck':
  case 'browser_select_option':
  case 'browser_drag':
    if (RISKY.test(desc) || PURCHASE.test(desc)) deny(BLOCK_MSG(`clicking "${desc.slice(0, 60)}"`, hit.project));
    allow();
  default:
    allow();
}
