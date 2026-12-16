#!/usr/bin/env node
'use strict';
// Reports.
//
//   node scripts/report.js finalize <run>   merge parts/*.json -> findings.json, then build
//   node scripts/report.js build <run>      findings.json -> findings.csv + report.html (+ dashboard)
//   node scripts/report.js dashboard        rebuild dashboard.html
//   node scripts/report.js validate <run>   check findings.json against the schema
//
// <run> is a run folder, a project name (newest run) or "<project>/<run-folder>".

const fs = require('fs');
const path = require('path');
const c = require('./lib/common');
const { resolveRun, runsOf, rel } = require('./run');
const V = require('./lib/review');

const SEVERITIES = ['critical', 'high', 'medium', 'low'];
const FIELDS = [
  'id',
  'project',
  'environment',
  'platform',
  'severity',
  'category',
  'file_or_url',
  'line',
  'issue',
  'steps',
  'expected',
  'actual',
  'suggested_fix',
  'screenshot',
  'found_by',
  'checked', // double-check result (see lib/review.js CHECKS)
  'checked_note',
  'change', // compared with the last run: new | still there
  'also_seen', // other reports of the same problem
];

// Issues a second check could not repeat are shown apart and never counted.
const counts_ = (f) => f.checked !== 'not-repeated';

// ---------- findings ----------

function normalize(f, run, i) {
  const out = {};
  for (const k of FIELDS) out[k] = f[k] === undefined ? null : f[k];
  out.project = out.project || run.project || '';
  out.environment = out.environment || run.environment || '';
  out.platform = String(out.platform || 'web').toLowerCase();
  out.severity = String(out.severity || 'medium').toLowerCase();
  if (!SEVERITIES.includes(out.severity)) out.severity = 'medium';
  out.category = String(out.category || 'functional').toLowerCase();
  if (typeof out.steps === 'string') out.steps = out.steps.split(/\r?\n/).map((s) => s.replace(/^\s*(\d+[.)]|[-*])\s*/, '').trim()).filter(Boolean);
  if (!Array.isArray(out.steps)) out.steps = [];
  if (out.line !== null && out.line !== '') out.line = Number(out.line) || out.line;
  out.found_by = out.found_by || 'qa';
  if (!Array.isArray(out.also_seen)) out.also_seen = [];
  if (f.key) out.key = f.key;
  out.id = out.id || `F${String(i + 1).padStart(3, '0')}`;
  return out;
}

function problems(f) {
  const p = [];
  if (!f.issue) p.push('missing "issue"');
  if (!f.file_or_url) p.push('missing "file_or_url"');
  if (!f.expected && !f.actual && f.category !== 'test-coverage') p.push('missing "expected"/"actual"');
  if (f.screenshot && !/^screenshots\//.test(f.screenshot)) p.push('"screenshot" should be a path inside screenshots/');
  return p;
}

function finalize(dir) {
  const run = c.readJson(path.join(dir, 'run.json'), {});
  const partsDir = path.join(dir, 'parts');
  let all = [];
  const errors = [];
  if (fs.existsSync(partsDir)) {
    for (const f of fs.readdirSync(partsDir).filter((x) => x.endsWith('.json')).sort()) {
      const data = c.readJson(path.join(partsDir, f), undefined);
      if (data === undefined) {
        errors.push(`parts/${f} is not valid JSON`);
        continue;
      }
      const list = Array.isArray(data) ? data : data.findings || [];
      const agent = f.replace(/\.json$/, '');
      all.push(...list.map((x) => ({ found_by: agent, ...x })));
    }
  }
  const sevRank = (f) => {
    const i = SEVERITIES.indexOf(String(f.severity || 'medium').toLowerCase());
    return i < 0 ? 2 : i;
  };
  const prev = c.readJson(path.join(dir, 'previous.json'), null);
  const { findings, comparison } = V.updateReview(dir, (review) => {
    const unique = new Map();
    for (const f of all) {
      const key = V.keyOf(f);
      if (!unique.has(key)) unique.set(key, { ...f, key });
    }
    // Issues from last time that a tester repeated but nobody wrote up again.
    const raw = [...unique.values()];
    const old = prev ? prev.findings : [];
    const sameAsOld = (f, o) => f.same_as === o.pid || V.surelySame(f, o);
    for (const o of old) {
      if ((prev.results[o.pid] || {}).status !== 'still-there' || raw.some((f) => sameAsOld(f, o))) continue;
      const f = { ...o, same_as: o.pid, checked: null, checked_note: null, change: null, also_seen: [] };
      delete f.pid;
      delete f.id;
      f.key = V.keyOf(f);
      f.screenshot = carryScreenshot(dir, prev.run, o);
      raw.push(f);
    }

    const merged = V.groupFindings(raw, review).map((group) => {
      group.sort((x, y) => sevRank(x) - sevRank(y) || (y.screenshot ? 1 : 0) - (x.screenshot ? 1 : 0));
      const [main, ...rest] = group;
      const f = { ...main, severity: SEVERITIES[sevRank(main)], keys: group.map((x) => x.key), same_as: group.map((x) => x.same_as).filter(Boolean) };
      f.also_seen = rest.map((x) => ({ found_by: x.found_by, file_or_url: x.file_or_url || '', line: x.line || null, issue: x.issue || '', screenshot: x.screenshot || null }));
      const check = f.keys.map((k) => review.checks[k]).find(Boolean);
      if (check) {
        f.checked = check.result;
        f.checked_note = check.note || '';
        if (check.severity) f.severity = check.severity;
      } else if (group.some((x) => x.found_by === 'qa-manual')) f.checked = 'seen-by-person';
      else f.checked = V.SERIOUS.has(f.severity) ? 'not-checked' : null;
      return f;
    });
    merged.sort((x, y) => counts_(y) - counts_(x) || sevRank(x) - sevRank(y));

    // Ids stay the same when the report is rebuilt.
    let next = Math.max(0, ...Object.values(review.ids).map((id) => Number(id.slice(1)) || 0));
    const used = new Set();
    for (const f of merged) {
      let id = f.keys.map((k) => review.ids[k]).find((x) => x && !used.has(x));
      if (!id) id = `F${String(++next).padStart(3, '0')}`;
      used.add(id);
      for (const k of f.keys) if (!review.ids[k] || k === f.key) review.ids[k] = id;
      f.id = id;
    }

    let comparison = null;
    if (prev) {
      const matched = new Set();
      for (const f of merged) {
        const hits = old.filter((o) => f.same_as.includes(o.pid) || V.surelySame(f, o));
        f.change = hits.length ? 'still there' : 'new';
        if (counts_(f)) hits.forEach((o) => matched.add(o.pid));
      }
      const brief = (o) => ({ id: o.pid, severity: o.severity, issue: o.issue, file_or_url: o.file_or_url, note: (prev.results[o.pid] || {}).note || '' });
      const left = old.filter((o) => !matched.has(o.pid));
      comparison = {
        run: prev.run,
        started_at: prev.started_at,
        new: merged.filter((f) => counts_(f) && f.change === 'new').length,
        still_there: merged.filter((f) => counts_(f) && f.change === 'still there').length,
        // Only "fixed" when someone tried it again and it worked.
        fixed: left.filter((o) => (prev.results[o.pid] || {}).status === 'fixed').map(brief),
        not_rechecked: left.filter((o) => (prev.results[o.pid] || {}).status !== 'fixed').map(brief),
      };
    }
    return { findings: merged.map((f, i) => normalize(f, run, i)), comparison };
  });

  const cov = V.readCoverage(dir);
  errors.push(...cov.errors);
  run.journeys = cov.journeys;
  run.comparison = comparison;
  run.finished_at = run.finished_at || new Date().toISOString();
  c.writeJson(path.join(dir, 'run.json'), run);
  c.writeJson(path.join(dir, 'findings.json'), { run, findings });
  return { findings, errors };
}

function carryScreenshot(dir, prevRun, o) {
  if (!o.screenshot) return null;
  const from = path.resolve(c.ROOT, prevRun, o.screenshot);
  const name = `screenshots/last-time-${o.pid}${path.extname(from)}`;
  try {
    fs.copyFileSync(from, path.join(dir, name));
    return name;
  } catch {
    return null;
  }
}

function load(dir) {
  const file = path.join(dir, 'findings.json');
  const data = c.readJson(file, undefined);
  if (data === undefined) {
    if (fs.existsSync(file)) c.fail('findings.json has a formatting mistake.', 'Ask me to fix findings.json, then run /qa-report again.');
    c.fail('This run has no findings.json yet.', 'Finish the audit first (or ask me to "finalize the report").');
  }
  const run = data.run || c.readJson(path.join(dir, 'run.json'), {});
  const list = Array.isArray(data) ? data : data.findings || [];
  return { run, findings: list.map((f, i) => normalize(f, run, i)) };
}

// ---------- CSV ----------

function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = Array.isArray(v) ? v.map((x, i) => `${i + 1}. ${x}`).join('\n') : String(v);
  // Stop spreadsheet apps from treating text as a formula.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(findings) {
  const cell = (f, k) => csvCell(k === 'also_seen' ? f.also_seen.map((x) => `${x.file_or_url}${x.line ? ':' + x.line : ''} (${x.found_by})`) : k === 'checked' ? V.CHECKS[f.checked] || '' : f[k]);
  const head = FIELDS.join(',');
  return '﻿' + [head, ...findings.map((f) => FIELDS.map((k) => cell(f, k)).join(','))].join('\r\n') + '\r\n';
}

// ---------- HTML helpers ----------

const esc = (s) =>
  String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const jsonForScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, '');

function imageDataUri(dir, rp) {
  if (!rp) return '';
  const file = path.resolve(dir, rp);
  if (!file.startsWith(dir) || !fs.existsSync(file)) return '';
  const ext = path.extname(file).toLowerCase().slice(1);
  const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext];
  if (!mime) return '';
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

function readNotes(dir) {
  const nd = path.join(dir, 'notes');
  if (!fs.existsSync(nd)) return [];
  return fs
    .readdirSync(nd)
    .filter((f) => /\.(md|txt)$/.test(f))
    .sort()
    .map((f) => ({ title: f.replace(/\.(md|txt)$/, '').replace(/[-_]+/g, ' '), text: fs.readFileSync(path.join(nd, f), 'utf8') }));
}

// Tiny, safe markdown: headings, bullets, bold, code. Everything is escaped first.
function miniMarkdown(md) {
  const lines = esc(md).split(/\r?\n/);
  let html = '';
  let inList = false;
  for (const l of lines) {
    const inline = (t) => t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    if (/^\s*[-*]\s+/.test(l)) {
      if (!inList) (html += '<ul>'), (inList = true);
      html += `<li>${inline(l.replace(/^\s*[-*]\s+/, ''))}</li>`;
      continue;
    }
    if (inList) (html += '</ul>'), (inList = false);
    const h = l.match(/^(#{1,4})\s+(.*)$/);
    if (h) html += `<h4>${inline(h[2])}</h4>`;
    else if (l.trim()) html += `<p>${inline(l)}</p>`;
  }
  if (inList) html += '</ul>';
  return html;
}

const STYLE = `
:root{--bg:#f6f7f9;--card:#fff;--ink:#1d2330;--muted:#5d6678;--line:#e3e6ec;--crit:#b3132b;--high:#d9480f;--med:#b8860b;--low:#2f6fb3;--ok:#2b8a3e;--accent:#3b5bdb}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;background:var(--bg);color:var(--ink)}
header{background:var(--card);border-bottom:1px solid var(--line);padding:20px 28px}
h1{margin:0 0 4px;font-size:22px}.meta{color:var(--muted);font-size:13px}
main{max-width:1100px;margin:0 auto;padding:20px 28px 60px}
.summary{display:flex;gap:12px;flex-wrap:wrap;margin:0 0 18px}
.pill{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 16px;min-width:110px;cursor:pointer;user-select:none}
.pill b{display:block;font-size:24px}.pill span{font-size:13px;color:var(--muted)}
.pill.critical b{color:var(--crit)}.pill.high b{color:var(--high)}.pill.medium b{color:var(--med)}.pill.low b{color:var(--low)}
.pill.on{outline:2px solid var(--accent)}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:16px}
select,input,button{font:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink)}
button{cursor:pointer}button.primary{background:var(--accent);color:#fff;border-color:var(--accent)}
.card{background:var(--card);border:1px solid var(--line);border-left:5px solid var(--line);border-radius:10px;padding:16px 18px;margin:0 0 12px}
.card.critical{border-left-color:var(--crit)}.card.high{border-left-color:var(--high)}.card.medium{border-left-color:var(--med)}.card.low{border-left-color:var(--low)}
.card h3{margin:0 0 6px;font-size:16px}.tags{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px}
.tag{font-size:12px;border-radius:20px;padding:2px 9px;background:#eef1f6;color:var(--muted)}
.tag.sev{color:#fff}.tag.critical{background:var(--crit)}.tag.high{background:var(--high)}.tag.medium{background:var(--med)}.tag.low{background:var(--low)}
.where{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:13px;color:var(--muted);word-break:break-all}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px}.grid div{background:#f8f9fb;border-radius:8px;padding:8px 10px}
.label{font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);display:block}
ol{margin:6px 0 0;padding-left:22px}.fix{margin-top:10px;background:#f1f8f3;border-radius:8px;padding:8px 10px}
.shot{margin-top:10px}.shot img{max-width:100%;max-height:420px;border:1px solid var(--line);border-radius:8px;cursor:zoom-in}
.actions{margin-top:10px;display:flex;gap:8px}
.empty{text-align:center;color:var(--muted);padding:40px}
details.notes{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 16px;margin:0 0 12px}
details.notes summary{cursor:pointer;font-weight:600;text-transform:capitalize}
code{background:#eef1f6;border-radius:4px;padding:0 4px}
.toast{position:fixed;bottom:20px;left:50%;transform:translateX(-50%);background:#1d2330;color:#fff;padding:8px 16px;border-radius:8px;opacity:0;transition:opacity .2s}
.toast.show{opacity:1}
#zoom{position:fixed;inset:0;background:rgba(0,0,0,.8);display:none;align-items:center;justify-content:center;padding:30px;cursor:zoom-out}#zoom img{max-width:100%;max-height:100%}
table{border-collapse:collapse;width:100%;background:var(--card)}th,td{border-bottom:1px solid var(--line);text-align:left;padding:8px 10px;font-size:14px}
a{color:var(--accent)}
.tag.chk.confirmed,.tag.chk.seen-by-person{background:#d3f0da;color:#1e6b30}.tag.chk.needs-person,.tag.chk.not-checked{background:#fff0cc;color:#7a5200}.tag.chk.not-repeated{background:#e3e6ec;color:#444}
@media (max-width:700px){.grid{grid-template-columns:1fr}}
@media print{.toolbar,.actions,.summary{display:none}}
`;

const ENV_LABEL = { local: 'Local (this computer)', staging: 'Staging', prod: 'Production' };

const JOURNEY = { tested: '✅ Tested', partly: '🟡 Partly tested', skipped: '⏭️ Not tested' };

function journeysHtml(run) {
  const js = run.journeys || [];
  if (!js.length) return '<details class="notes" open><summary style="text-transform:none">What was tested</summary><p class="meta">No list of journeys was recorded for this run, so this report can\'t show what was left out.</p></details>';
  const n = (s) => js.filter((j) => j.status === s).length;
  return `<details class="notes" open><summary style="text-transform:none">What was tested: ${n('tested')} tested, ${n('partly')} partly, ${n('skipped')} not tested</summary>
<table><tr><th>Journey</th><th>Result</th><th>Why, or what was checked</th></tr>${js
    .map((j) => `<tr><td>${esc(j.journey)}${j.platform && j.platform !== 'web' ? ` <span class="meta">(${esc(j.platform)})</span>` : ''}</td><td style="white-space:nowrap">${JOURNEY[j.status]}</td><td>${esc([j.reason, j.checked.join(', ')].filter(Boolean).join(' · '))}</td></tr>`)
    .join('')}</table></details>`;
}

function comparisonHtml(run) {
  const x = run.comparison;
  if (!x) return '';
  const list = (title, items) => (items.length ? `<h4>${title}</h4><ul>${items.map((o) => `<li><b>${esc(o.severity)}</b> ${esc(o.issue)} <span class="where">${esc(o.file_or_url)}</span>${o.note ? ` — ${esc(o.note)}` : ''}</li>`).join('')}</ul>` : '');
  return `<details class="notes"><summary style="text-transform:none">Since the last run (${esc(c.friendlyTime(x.started_at))}): ${x.new} new, ${x.still_there} still there, ${x.fixed.length} fixed${x.not_rechecked.length ? `, ${x.not_rechecked.length} not checked again` : ''}</summary>
<p class="meta">"New" means it wasn't in the last report. "Fixed" means it was tried again and worked.</p>${list('Fixed', x.fixed)}${list('Not checked again', x.not_rechecked)}</details>`;
}

function siteChecksHtml(dir) {
  const s = c.readJson(path.join(dir, 'site-checks.json'), null);
  if (!s || !s.pages.length) return '';
  const sec = (ms) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);
  return `<details class="notes"><summary style="text-transform:none">Accessibility and speed (${s.pages.length} page${s.pages.length === 1 ? '' : 's'})</summary>
<p class="meta">Measured on this computer${s.environment === 'local' ? ' with the local copy, so speeds are only a hint' : ''}. Automatic accessibility checks find some problems, not all.</p>
<table><tr><th>Page</th><th>Accessibility problems</th><th>First response</th><th>Main content shown</th><th>Layout movement</th></tr>${s.pages
    .map((p) => (p.error ? `<tr><td>${esc(p.path)}</td><td colspan="4">${esc(p.error)}</td></tr>` : `<tr><td>${esc(p.path)}</td><td>${p.accessibility == null ? 'could not check' : p.accessibility}</td><td>${sec(p.ttfb)}</td><td>${sec(p.lcp)}</td><td>${p.cls == null ? '—' : p.cls.toFixed(2)}</td></tr>`))
    .join('')}</table></details>`;
}

function buildHtml(dir, run, findings) {
  const shots = {};
  for (const f of findings) if (f.screenshot) shots[f.id] = imageDataUri(dir, f.screenshot);
  const notes = readNotes(dir);
  const tests = c.readJson(path.join(dir, 'test-summary.json'), null);
  const phone = c.readJson(path.join(dir, 'mobile-summary.json'), null);
  const csv = toCsv(findings);
  const title = `QA report — ${run.project || ''} · ${ENV_LABEL[run.environment] || run.environment || ''}`;
  const counts = Object.fromEntries(SEVERITIES.map((s) => [s, findings.filter((f) => counts_(f) && f.severity === s).length]));
  const real = findings.filter(counts_).length;
  const unrepeated = findings.length - real;
  const meta = [
    run.base_url && `Tested: ${esc(run.base_url)}`,
    run.code_version && `Code version: ${esc(run.code_version.commit)} “${esc(run.code_version.subject)}”`,
    run.started_at && `Started ${esc(c.friendlyTime(run.started_at))}`,
    run.depth && `Depth: ${esc(run.depth)}`,
    tests && `Automated tests: ${tests.passed} passed, ${tests.failed} failed${tests.flaky ? `, ${tests.flaky} unreliable` : ''}${tests.browsers ? ` (${esc(tests.browsers.join(', '))})` : ''}`,
    run.app_id && `App: ${esc(run.app_id)}`,
    phone && `Phone flows: ${phone.passed} passed, ${phone.failed} failed${phone.device ? ` (on ${esc(phone.device_name || phone.device)})` : ''}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${STYLE}</style></head>
<body>
<header><h1>${esc(title)}</h1><div class="meta">${meta}</div></header>
<main>
<div class="summary">
  <div class="pill all on" data-sev=""><b>${real}</b><span>All issues</span></div>
  ${SEVERITIES.map((s) => `<div class="pill ${s}" data-sev="${s}"><b>${counts[s]}</b><span>${s[0].toUpperCase() + s.slice(1)}</span></div>`).join('\n  ')}
  ${unrepeated ? `<div class="pill" data-sev="unrepeated"><b>${unrepeated}</b><span>Couldn't repeat</span></div>` : ''}
</div>
${journeysHtml(run)}
${comparisonHtml(run)}
${siteChecksHtml(dir)}
<div class="toolbar">
  <select id="fSev"><option value="">All severities</option>${SEVERITIES.map((s) => `<option value="${s}">${s}</option>`).join('')}${unrepeated ? `<option value="unrepeated">couldn't repeat</option>` : ''}</select>
  <select id="fCat"><option value="">All categories</option></select>
  <select id="fPlat"><option value="">All platforms</option></select>
  <input id="fText" type="search" placeholder="Search…">
  <span style="flex:1"></span>
  <button class="primary" id="dlCsv">Download CSV</button>
</div>
${phone && phone.flows && phone.flows.length ? `<details class="notes"><summary style="text-transform:none">Phone flows (${phone.passed} passed, ${phone.failed} failed)</summary><ul>${phone.flows
    .map((f) => `<li>${f.status === 'passed' ? '✅' : f.status === 'failed' ? '❌' : '⏭️'} ${esc(f.name)}${f.error ? ` — <i>${esc(f.error)}</i>` : ''}</li>`)
    .join('')}</ul></details>` : ''}
${notes.map((n) => `<details class="notes"><summary>Notes: ${esc(n.title)}</summary>${miniMarkdown(n.text)}</details>`).join('\n')}
<div id="list"></div>
</main>
<div id="zoom"><img alt=""></div>
<div class="toast" id="toast">Copied</div>
<script type="application/json" id="data">${jsonForScript({ run, findings, shots, csv })}</script>
<script>
(function(){
  var D = JSON.parse(document.getElementById('data').textContent);
  var F = D.findings, CHECKS = ${jsonForScript(V.CHECKS)};
  var $ = function(id){ return document.getElementById(id); };
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];}); }
  function uniq(k){ var o={}; F.forEach(function(f){ if(f[k]) o[f[k]]=1; }); return Object.keys(o).sort(); }
  uniq('category').forEach(function(v){ $('fCat').insertAdjacentHTML('beforeend','<option>'+esc(v)+'</option>'); });
  uniq('platform').forEach(function(v){ $('fPlat').insertAdjacentHTML('beforeend','<option>'+esc(v)+'</option>'); });

  function ticket(f){
    var t = '['+f.severity.toUpperCase()+'] '+f.issue+'\\n\\n';
    t += 'Project: '+f.project+'  |  Environment: '+f.environment+'  |  Platform: '+f.platform+'\\n';
    t += 'Where: '+(f.file_or_url||'')+(f.line?(':'+f.line):'')+'\\n';
    t += 'Category: '+f.category+'\\n';
    if (f.checked) t += 'Double-check: '+(CHECKS[f.checked]||f.checked)+'\\n';
    t += '\\n';
    if (f.steps && f.steps.length) t += 'Steps to reproduce:\\n'+f.steps.map(function(s,i){return (i+1)+'. '+s;}).join('\\n')+'\\n\\n';
    if (f.expected) t += 'Expected: '+f.expected+'\\n';
    if (f.actual) t += 'Actual: '+f.actual+'\\n';
    if (f.suggested_fix) t += '\\nSuggested fix: '+f.suggested_fix+'\\n';
    if (f.screenshot) t += '\\nScreenshot: '+f.screenshot+' (see QA report)\\n';
    t += '\\nFound by: '+f.found_by+' ('+f.id+')';
    return t;
  }
  function card(f){
    var where = esc(f.file_or_url||'') + (f.line ? ':'+esc(f.line) : '');
    var h = '<div class="card '+f.severity+'" data-id="'+esc(f.id)+'">';
    h += '<div class="tags"><span class="tag sev '+f.severity+'">'+f.severity+'</span><span class="tag">'+esc(f.category)+'</span><span class="tag">'+esc(f.platform)+'</span><span class="tag">'+esc(f.environment)+'</span><span class="tag">'+esc(f.id)+' · '+esc(f.found_by)+'</span>'+(f.checked?'<span class="tag chk '+esc(f.checked)+'">'+esc(CHECKS[f.checked]||f.checked)+'</span>':'')+(f.change?'<span class="tag">'+(f.change==='new'?'New since last run':'Still there')+'</span>':'')+'</div>';
    h += '<h3>'+esc(f.issue)+'</h3>';
    if (where) h += '<div class="where">'+where+'</div>';
    if (f.steps && f.steps.length) h += '<div style="margin-top:8px"><span class="label">Steps to reproduce</span><ol>'+f.steps.map(function(s){return '<li>'+esc(s)+'</li>';}).join('')+'</ol></div>';
    if (f.expected || f.actual) h += '<div class="grid"><div><span class="label">Expected</span>'+esc(f.expected)+'</div><div><span class="label">Actual</span>'+esc(f.actual)+'</div></div>';
    if (f.checked_note) h += '<div class="where" style="font-family:inherit;margin-top:8px"><b>Double-check:</b> '+esc(f.checked_note)+'</div>';
    if (f.also_seen && f.also_seen.length) h += '<div style="margin-top:8px"><span class="label">Same problem also seen at</span><ul style="margin:4px 0 0;padding-left:22px">'+f.also_seen.map(function(x){return '<li>'+esc(x.file_or_url)+(x.line?':'+esc(x.line):'')+' <span class="meta">('+esc(x.found_by)+')</span></li>';}).join('')+'</ul></div>';
    if (f.suggested_fix) h += '<div class="fix"><span class="label">Suggested fix</span>'+esc(f.suggested_fix)+'</div>';
    if (D.shots[f.id]) h += '<div class="shot"><img loading="lazy" alt="Screenshot" src="'+D.shots[f.id]+'"></div>';
    h += '<div class="actions"><button data-copy="'+esc(f.id)+'">Copy as ticket</button></div></div>';
    return h;
  }
  function render(){
    var sev=$('fSev').value, cat=$('fCat').value, plat=$('fPlat').value, q=$('fText').value.toLowerCase();
    var list = F.filter(function(f){
      var un = f.checked==='not-repeated';
      if (sev==='unrepeated' ? !un : un || (sev && f.severity!==sev)) return false;
      if (cat && f.category!==cat) return false;
      if (plat && f.platform!==plat) return false;
      if (q && JSON.stringify(f).toLowerCase().indexOf(q)===-1) return false;
      return true;
    });
    $('list').innerHTML = list.length ? list.map(card).join('') : '<div class="empty">'+(F.length?'No issues match these filters.':'No issues found in this run. 🎉')+'</div>';
    document.querySelectorAll('.pill').forEach(function(p){ p.classList.toggle('on', p.getAttribute('data-sev')===sev); });
  }
  ['fSev','fCat','fPlat'].forEach(function(id){ $(id).addEventListener('change',render); });
  $('fText').addEventListener('input',render);
  document.querySelectorAll('.pill').forEach(function(p){ p.addEventListener('click',function(){ $('fSev').value=p.getAttribute('data-sev'); render(); }); });
  function toast(msg){ var t=$('toast'); t.textContent=msg; t.classList.add('show'); setTimeout(function(){t.classList.remove('show');},1400); }
  function copy(text){
    // execCommand works for files opened straight from disk; the clipboard API is the backup.
    var ok = false, ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e) {}
    ta.remove();
    if (ok) return toast('Copied — paste it into your ticket');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function(){ toast('Copied — paste it into your ticket'); }, function(){ toast('Could not copy — select the text and copy it by hand'); });
    else toast('Could not copy — select the text and copy it by hand');
  }
  document.addEventListener('click',function(e){
    var id = e.target.getAttribute && e.target.getAttribute('data-copy');
    if (id){ var f=F.filter(function(x){return x.id===id;})[0]; if(f) copy(ticket(f)); }
    if (e.target.tagName==='IMG' && e.target.closest('.shot')){ $('zoom').querySelector('img').src=e.target.src; $('zoom').style.display='flex'; }
  });
  $('zoom').addEventListener('click',function(){ this.style.display='none'; });
  $('dlCsv').addEventListener('click',function(){
    var blob=new Blob([D.csv],{type:'text/csv;charset=utf-8'});
    var a=document.createElement('a'); a.href=URL.createObjectURL(blob);
    a.download=(D.run.project||'qa')+'-'+(D.run.environment||'')+'-findings.csv'; document.body.appendChild(a); a.click(); a.remove();
  });
  render();
})();
</script>
</body></html>
`;
}

// ---------- dashboard ----------

function buildDashboard() {
  let projects = [];
  try {
    projects = require('./lib/projects').listProjects();
  } catch {}
  const names = new Set(projects.map((p) => p.name));
  if (fs.existsSync(c.WORKSPACE)) {
    for (const d of fs.readdirSync(c.WORKSPACE)) if (fs.existsSync(path.join(c.WORKSPACE, d, 'results'))) names.add(d);
  }
  const rows = [];
  for (const name of [...names].sort()) {
    const p = projects.find((x) => x.name === name) || { name };
    const runs = runsOf(name).map((dir) => {
      const data = c.readJson(path.join(dir, 'findings.json'), null);
      const run = (data && data.run) || c.readJson(path.join(dir, 'run.json'), {});
      const fs_ = data && Array.isArray(data.findings) ? data.findings : null;
      const counts = fs_ ? Object.fromEntries(SEVERITIES.map((s) => [s, fs_.filter((f) => counts_(f) && String(f.severity).toLowerCase() === s).length])) : null;
      const hasReport = fs.existsSync(path.join(dir, 'report.html'));
      return { folder: path.basename(dir), link: hasReport ? rel(path.join(dir, 'report.html')) : '', run, counts, total: fs_ ? fs_.length : null };
    });
    rows.push({ p, runs });
  }
  const sevCells = (counts) =>
    counts ? SEVERITIES.map((s) => `<td><span class="tag sev ${counts[s] ? s : ''}" style="${counts[s] ? '' : 'background:#eef1f6;color:#5d6678'}">${counts[s]}</span></td>`).join('') : '<td colspan="4" class="meta">not finished</td>';
  const body = rows.length
    ? rows
        .map(({ p, runs }) => {
          const latest = runs[0];
          const header = `<h2 style="margin:28px 0 6px">${esc(p.name)} <span class="meta" style="font-weight:normal">${esc(p.stack || p.type || '')}</span></h2>`;
          if (!runs.length) return header + '<p class="meta">Not tested yet.</p>';
          const table = `<table><tr><th>When</th><th>Where</th><th>Critical</th><th>High</th><th>Medium</th><th>Low</th><th>Report</th></tr>${runs
            .slice(0, 10)
            .map(
              (r, i) =>
                `<tr${i === 0 ? ' style="font-weight:600"' : ''}><td>${esc(c.friendlyTime(r.run.started_at) || r.folder)}</td><td>${esc(ENV_LABEL[r.run.environment] || r.run.environment || '')}</td>${sevCells(r.counts)}<td>${
                  r.link ? `<a href="${esc(r.link)}">Open report</a>` : '<span class="meta">—</span>'
                }</td></tr>`
            )
            .join('')}</table>`;
          return header + (latest ? table : '');
        })
        .join('\n')
    : '<p class="empty">No projects yet. In Claude, type /qa to add one.</p>';
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>QA dashboard</title><style>${STYLE}</style></head><body>
<header><h1>QA dashboard</h1><div class="meta">All projects and their latest reports · updated ${esc(c.friendlyTime(new Date().toISOString()))}</div></header>
<main>${body}</main></body></html>
`;
  fs.writeFileSync(path.join(c.ROOT, 'dashboard.html'), html);
  return path.join(c.ROOT, 'dashboard.html');
}

// ---------- build ----------

function build(dir) {
  const { run, findings } = load(dir);
  fs.writeFileSync(path.join(dir, 'findings.csv'), toCsv(findings));
  fs.writeFileSync(path.join(dir, 'report.html'), buildHtml(dir, run, findings));
  buildDashboard();
  return { run, findings };
}

function summaryLine(findings, run = {}) {
  const real = findings.filter(counts_);
  const n = (k) => findings.filter((f) => f.checked === k).length;
  const lines = [];
  if (!real.length) lines.push('No issues found.');
  else {
    const parts = SEVERITIES.map((s) => [s, real.filter((f) => f.severity === s).length]).filter(([, x]) => x);
    lines.push(`${real.length} issue${real.length === 1 ? '' : 's'}: ` + parts.map(([s, x]) => `${x} ${s}`).join(', ') + '.');
  }
  const checks = ['confirmed', 'seen-by-person', 'not-repeated', 'needs-person', 'not-checked'].filter(n).map((k) => `${n(k)} ${V.CHECKS[k].toLowerCase()}`);
  if (checks.length) lines.push(`Double-check: ${checks.join(', ')}.`);
  const js = run.journeys || [];
  const j = (s) => js.filter((x) => x.status === s).length;
  lines.push(js.length ? `Journeys: ${j('tested')} tested, ${j('partly')} partly, ${j('skipped')} not tested.` : 'Journeys: no list was recorded.');
  const x = run.comparison;
  if (x) lines.push(`Since the last run: ${x.new} new, ${x.still_there} still there, ${x.fixed.length} fixed, ${x.not_rechecked.length} not checked again.`);
  return lines.join('\n');
}

if (require.main === module) {
  const args = c.parseArgs();
  const [action, ref] = args._;
  switch (action) {
    case 'finalize': {
      const dir = resolveRun(ref);
      const { errors } = finalize(dir);
      for (const e of errors) console.log(`⚠️  ${e} — skipped.`);
      const { run, findings } = build(dir);
      const bad = findings.map((f) => [f.id, problems(f)]).filter(([, p]) => p.length);
      for (const [id, p] of bad) console.log(`⚠️  ${id}: ${p.join(', ')}`);
      console.log(summaryLine(findings, run));
      console.log(`Report: ${rel(path.join(dir, 'report.html'))}`);
      console.log('Dashboard: dashboard.html');
      break;
    }
    case 'build': {
      const dir = resolveRun(ref);
      const { run, findings } = build(dir);
      console.log(summaryLine(findings, run));
      console.log(`Report: ${rel(path.join(dir, 'report.html'))}`);
      console.log(`Spreadsheet: ${rel(path.join(dir, 'findings.csv'))}`);
      console.log('Dashboard: dashboard.html');
      break;
    }
    case 'dashboard':
      buildDashboard();
      console.log('Dashboard: dashboard.html');
      break;
    case 'validate': {
      const dir = resolveRun(ref);
      const { findings } = load(dir);
      const bad = findings.map((f) => [f.id, problems(f)]).filter(([, p]) => p.length);
      if (!bad.length) console.log(`All ${findings.length} findings look complete.`);
      for (const [id, p] of bad) console.log(`${id}: ${p.join(', ')}`);
      break;
    }
    default:
      console.log('Use: finalize <run> | build <run> | dashboard | validate <run>');
  }
}

module.exports = { build, finalize, load, summaryLine, buildDashboard, toCsv, FIELDS, SEVERITIES };
