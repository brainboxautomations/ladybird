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

const RISKY =
  /\b(submit|send|save|buy|purchase|pay|payment|checkout|check[\s-]?out|order|subscribe|sign[\s-]?up|register|create (an )?account|join|delete|remove|destroy|erase|cancel|unsubscribe|confirm|book|reserve|donate|transfer|withdraw|deposit|apply|post|publish|upload|log[\s-]?in|sign[\s-]?in|update|add to (cart|bag|basket)|complete|finish|reset|verify|accept|agree|claim|redeem|refund|archive|deactivate|close account)\b/i;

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
    if (changing) deny(BLOCK_MSG('sending data with a command', hit.project));
  }
  // Generated tests must go through the guarded runner.
  if (/playwright(\.cmd)?\s+test\b/.test(cmd) && /results[\\/]/.test(cmd)) {
    deny('Run generated tests with: node scripts/run-tests.js <run-folder>  (it adds the production guard).');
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
    if (RISKY.test(desc)) deny(BLOCK_MSG(`clicking "${desc.slice(0, 60)}"`, hit.project));
    allow();
  default:
    allow();
}
