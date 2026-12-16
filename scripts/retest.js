#!/usr/bin/env node
'use strict';
// Starting from what we learned last time.
//
//   node scripts/retest.js prepare <run>     copy last run's tests and list its issues
//   node scripts/retest.js list <run> [--json]
//   node scripts/retest.js set <run> <P-id> fixed|still-there --note "what happened"
//
// "Last run" = the newest finished one for the same project, place and kind of
// test. An issue is only called fixed when someone tried it again.

const fs = require('fs');
const path = require('path');
const c = require('./lib/common');
const { resolveRun, runsOf, rel } = require('./run');

const args = c.parseArgs();
const [action, ref, id, result] = args._;
if (!['prepare', 'list', 'set'].includes(action)) {
  console.log('Use: prepare <run> | list <run> | set <run> <P-id> fixed|still-there --note "…"');
  process.exit(action ? 1 : 0);
}
const dir = resolveRun(ref);
const file = path.join(dir, 'previous.json');

if (action === 'prepare') {
  const run = c.readJson(path.join(dir, 'run.json'), {});
  if (fs.existsSync(file)) {
    console.log('Already prepared.');
    process.exit(0);
  }
  if (run.project === 'practice-shop') {
    console.log('The practice shop always starts fresh, so its score stays fair.');
    process.exit(0);
  }
  const kind = (r) => [r.environment, r.phone_platform || '', r.mode || '', (r.platforms || []).includes('web')].join('|');
  const older = runsOf(run.project).filter((d) => {
    if (path.resolve(d) === path.resolve(dir)) return false;
    const r = c.readJson(path.join(d, 'run.json'), {});
    return r.finished_at && kind(r) === kind(run) && String(r.started_at) < String(run.started_at) && fs.existsSync(path.join(d, 'findings.json'));
  });
  const last = older.sort((a, b) => String(c.readJson(path.join(b, 'run.json'), {}).started_at).localeCompare(String(c.readJson(path.join(a, 'run.json'), {}).started_at)))[0];
  if (!last) {
    console.log('First test of this kind for this project: nothing to compare with yet.');
    process.exit(0);
  }
  const lastRun = c.readJson(path.join(last, 'run.json'), {});
  const findings = (c.readJson(path.join(last, 'findings.json'), {}).findings || [])
    .filter((f) => f.checked !== 'not-repeated')
    .map((f, i) => ({ ...f, pid: `P${String(i + 1).padStart(3, '0')}` }));

  // Tests written for full testing on the live site may change data: only
  // reuse them when this run was given the same permission.
  const full = (r) => r.environment === 'prod' && r.prod_access === 'full';
  const copied = [];
  if (!full(lastRun) || full(run)) {
    for (const f of fs.existsSync(path.join(last, 'tests')) ? fs.readdirSync(path.join(last, 'tests')) : []) {
      const to = path.join(dir, 'tests', f);
      if (!/\.(spec\.(ts|js|mjs)|ya?ml)$/.test(f) || fs.existsSync(to)) continue;
      fs.copyFileSync(path.join(last, 'tests', f), to);
      copied.push(f);
    }
  }
  c.writeJson(file, { run: rel(last), started_at: lastRun.started_at, tests: copied, findings, results: {} });
  console.log(`Last run: ${rel(last)}. ${copied.length} saved test(s) copied, ${findings.length} issue(s) to check again.`);
} else {
  const prev = c.readJson(file, null);
  if (!prev) {
    if (action === 'list') {
      console.log(args.json ? '{"findings":[]}' : 'Nothing from an earlier run to check.');
      process.exit(0);
    }
    c.fail('This run has no earlier issues to check.', `Run: node scripts/retest.js prepare ${ref}`);
  }
  if (action === 'list') {
    if (args.json) console.log(JSON.stringify(prev, null, 2));
    else for (const f of prev.findings) console.log(`- ${f.pid} [${f.severity}] ${f.issue} (${f.file_or_url}) — ${(prev.results[f.pid] || {}).status || 'not checked again yet'}`);
  } else {
    if (!prev.findings.some((f) => f.pid === id)) c.fail(`I can't find ${id || 'that issue'} in the last run.`, `See the list with: node scripts/retest.js list ${ref}`);
    if (!['fixed', 'still-there'].includes(result)) c.fail(`"${result || ''}" is not a result I know.`, 'Use fixed or still-there. If you could not try it, leave it out.');
    if (!args.note || args.note === true) c.fail('Please say what happened when you tried it again.', 'Add --note "The total now counts both items".');
    c.withLock('review', () => {
      const now = c.readJson(file, prev);
      now.results[id] = { status: result, note: String(args.note), at: new Date().toISOString() };
      c.writeJson(file, now);
    });
    console.log(`${id}: ${result === 'fixed' ? 'fixed' : 'still there'}.`);
  }
}
