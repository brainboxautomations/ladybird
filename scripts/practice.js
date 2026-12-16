#!/usr/bin/env node
'use strict';
// How good is Ladybird? Test a shop with 20 bugs planted on purpose.
//
//   node scripts/practice.js start            set up a fresh copy and close the answer key
//   node scripts/practice.js score <run> [--map F003=coupon,F009=typo]
//   node scripts/practice.js history          earlier scores
//   node scripts/practice.js cancel           open the answer key without scoring
//   node scripts/practice.js remove           delete the practice project and its results
//
// --map: a finding the word matching missed, matched by hand after reading it.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const c = require('./lib/common');
const P = require('./lib/projects');

const NAME = 'practice-shop';
const SOURCE = path.join(c.ROOT, 'practice', 'shop');
const ANSWERS = path.join(c.ROOT, 'practice', 'answers.json');
const ACTIVE = path.join(c.QA_DIR, 'practice-active.json');
const HISTORY = path.join(c.QA_DIR, 'practice-scores.json');

// Which planted bugs does this finding describe? Words only, so check misses by eye.
function matchBug(finding, bug) {
  const text = [finding.issue, finding.actual, finding.file_or_url, ...(finding.also_seen || []).map((x) => x.issue)].join(' \n ').toLowerCase();
  return bug.all.every((r) => new RegExp(r, 'i').test(text)) && !(bug.not || []).some((r) => new RegExp(r, 'i').test(text));
}

function score(findings, answers, byHand = {}) {
  const real = findings.filter((f) => f.checked !== 'not-repeated');
  const found = {};
  const extra = [];
  for (const f of real) {
    const ids = byHand[f.id] ? [byHand[f.id]] : answers.filter((a) => matchBug(f, a)).map((a) => a.id);
    if (!ids.length) extra.push(f);
    for (const id of ids) (found[id] = found[id] || []).push(f.id);
  }
  return { found, missed: answers.filter((a) => !found[a.id]), extra, reported: real.length, set_aside: findings.filter((f) => f.checked === 'not-repeated') };
}

function main() {
  const args = c.parseArgs();
  const [action, ref] = args._;
  switch (action) {
    case 'start': {
      const app = c.appDir(NAME);
      if (c.loadRunning().entries.some((e) => e.project === NAME)) c.fail('The practice shop is still running.', `Stop it first: node scripts/stop.js ${NAME}`);
      fs.rmSync(app, { recursive: true, force: true });
      fs.cpSync(SOURCE, app, { recursive: true });
      for (const sub of ['builds', 'results']) c.ensureDir(path.join(c.projectDir(NAME), sub));
      P.saveProject({
        name: NAME, repo: 'practice', branch: '', type: 'web', stack: 'Node.js website', install: '', start: 'node server.js', port: 4100,
        urls: { local: '', staging: '', prod: '' }, prod_extra_hosts: [], app_id: { android: '', ios: '' }, checks: { e2e: true, code: true, coverage: false },
        test_command: '', coverage_command: '', env_example: '', test_accounts_note: 'One customer account, saved as QA_TEST_EMAIL / QA_TEST_PASSWORD', confirmed: true, added_at: new Date().toISOString().slice(0, 10),
      });
      const password = crypto.randomBytes(9).toString('base64url');
      for (const [k, v] of [['SHOP_EMAIL', 'sam@example.test'], ['SHOP_PASSWORD', password], ['QA_TEST_EMAIL', 'sam@example.test'], ['QA_TEST_PASSWORD', password]]) {
        const r = spawnSync(process.execPath, [path.join(__dirname, 'env.js'), 'set', NAME, k, v], { encoding: 'utf8' });
        if (r.status !== 0) c.fail('I could not save the practice account.', 'Type /qa-setup, then try again.');
      }
      c.writeJson(ACTIVE, { until: new Date(Date.now() + 8 * 3600 * 1000).toISOString() });
      console.log(`The practice shop is ready as "${NAME}". The answer key is closed until you score the test.`);
      break;
    }
    case 'score': {
      const { resolveRun, rel } = require('./run');
      const dir = resolveRun(ref || NAME);
      const data = c.readJson(path.join(dir, 'findings.json'), null);
      if (!data) c.fail('This practice test has no report yet.', `Run: node scripts/report.js finalize ${rel(dir)}`);
      if (data.run.project !== NAME) c.fail('That is not a test of the practice shop.', 'Use: node scripts/practice.js score practice-shop');
      const answers = c.readJson(ANSWERS, []);
      const byHand = Object.fromEntries(String(args.map && args.map !== true ? args.map : '').split(',').filter(Boolean).map((x) => x.split('=').map((y) => y.trim())));
      for (const [f, b] of Object.entries(byHand)) {
        if (!data.findings.some((x) => x.id === f)) c.fail(`There is no issue ${f} in this report.`, 'Use the F-numbers from the report.');
        if (!answers.some((x) => x.id === b)) c.fail(`There is no planted bug called "${b}".`, `Use one of: ${answers.map((x) => x.id).join(', ')}`);
      }
      const s = score(data.findings, answers, byHand);
      const n = answers.length - s.missed.length;
      console.log(`Found ${n} of ${answers.length} planted bugs.`);
      for (const a of answers) console.log(`  ${s.found[a.id] ? '✅' : '❌'} ${a.bug}${s.found[a.id] ? ` (${s.found[a.id].join(', ')})` : ` [${a.id}]`}`);
      console.log(`\n${s.extra.length} of ${s.reported} reported issues match no planted bug. Each may be a false alarm or a real problem nobody planted: read them.`);
      for (const f of s.extra) console.log(`  ${f.id} [${f.severity}] ${f.issue}`);
      if (s.set_aside.length) console.log(`\n${s.set_aside.length} set aside because the double-check couldn't repeat them.`);
      const result = { run: rel(dir), scored_at: new Date().toISOString(), depth: data.run.depth, planted: answers.length, found: n, missed: s.missed.map((a) => a.id), reported: s.reported, extra: s.extra.map((f) => f.id), set_aside: s.set_aside.length, matched_by_hand: byHand };
      c.writeJson(path.join(dir, 'practice-score.json'), result);
      const history = c.readJson(HISTORY, []).filter((h) => h.run !== result.run);
      c.writeJson(HISTORY, [...history, result]);
      fs.rmSync(ACTIVE, { force: true });
      break;
    }
    case 'history': {
      const list = c.readJson(HISTORY, []);
      if (!list.length) console.log('No practice scores yet. Type /qa-practice to get the first one.');
      for (const h of list) console.log(`${c.friendlyTime(h.scored_at)} (${h.depth}): found ${h.found} of ${h.planted}, ${h.extra.length} of ${h.reported} reports matched nothing planted`);
      break;
    }
    case 'cancel':
      fs.rmSync(ACTIVE, { force: true });
      console.log('Practice test cancelled.');
      break;
    case 'remove':
      if (c.loadRunning().entries.some((e) => e.project === NAME)) c.fail('The practice shop is still running.', `Stop it first: node scripts/stop.js ${NAME}`);
      fs.rmSync(ACTIVE, { force: true });
      fs.rmSync(c.projectDir(NAME), { recursive: true, force: true });
      P.removeProject(NAME);
      console.log('Removed the practice shop. Earlier scores are kept.');
      break;
    default:
      console.log('Use: start | score <run> [--map F003=coupon] | history | cancel | remove');
  }
}

if (require.main === module) main();
module.exports = { score, matchBug };
