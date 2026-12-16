'use strict';
// npm test. Works in a throwaway copy, so it never touches real projects.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
let root;
before(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ladybird-')));
  for (const d of ['scripts', 'practice', '.claude']) fs.cpSync(path.join(REPO, d), path.join(root, d), { recursive: true });
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  fs.writeFileSync(path.join(root, 'projects.yaml'), 'projects:\n  - name: shop\n    type: web\n    urls: { staging: https://staging.shop.test, prod: https://shop.test }\n');
});
after(() => fs.rmSync(root, { recursive: true, force: true }));

const run = (...a) => spawnSync(process.execPath, a, { cwd: root, encoding: 'utf8' });
const ok = (...a) => {
  const r = run(...a);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
const read = (...p) => JSON.parse(fs.readFileSync(path.join(root, ...p), 'utf8'));
const write = (p, data) => fs.writeFileSync(path.join(root, p), JSON.stringify(data));
let minute = 0;
function newRun(env = 'staging', more = []) {
  const r = JSON.parse(ok('scripts/run.js', 'new', 'shop', '--env', env, ...more, '--json'));
  // Runs made in the same test would share a start time.
  const j = read(r.dir, 'run.json');
  j.started_at = new Date(Date.UTC(2030, 0, 1, 0, minute++)).toISOString();
  write(`${r.dir}/run.json`, j);
  return r.dir;
}
const F = (issue, more = {}) => ({ platform: 'web', severity: 'medium', category: 'functional', file_or_url: 'https://staging.shop.test/cart', line: null, issue, expected: 'a', actual: 'b', found_by: 'web-tester', ...more });
const finalize = (dir) => {
  const out = ok('scripts/report.js', 'finalize', dir);
  return { out, ...read(dir, 'findings.json') };
};

test('joins the same problem, keeps look-alikes apart, and only suggests the rest', () => {
  const dir = newRun();
  write(`${dir}/parts/web-tester.json`, [
    F('Email field accepts wrong format'),
    F('Phone field accepts wrong format'),
    F('Cart total ignores the quantity', { severity: 'high' }),
    F('The cart total ignores the quantity of items', { file_or_url: 'https://staging.shop.test/cart?x=1', found_by: 'code-auditor' }),
  ]);
  const r = finalize(dir);
  assert.equal(r.findings.length, 3);
  const cart = r.findings.find((f) => /cart total/i.test(f.issue));
  assert.equal(cart.severity, 'high');
  assert.equal(cart.also_seen.length, 1);
  const list = JSON.parse(ok('scripts/verify.js', 'list', dir, '--json'));
  assert.equal(list.possible_duplicates.length, 1);
  const [a, b] = list.possible_duplicates[0];
  ok('scripts/verify.js', 'different', dir, a, b);
  assert.equal(JSON.parse(ok('scripts/verify.js', 'list', dir, '--json')).possible_duplicates.length, 0);
});

test('double-check results survive a rebuild, keep ids, and unrepeated issues are not counted', () => {
  const dir = newRun();
  write(`${dir}/parts/web-tester.json`, [F('Login is broken', { severity: 'critical' }), F('Search shows nothing', { severity: 'high' }), F('Small typo', { severity: 'low' })]);
  let r = finalize(dir);
  const id = (t) => r.findings.find((f) => f.issue === t).id;
  const [login, search] = [id('Login is broken'), id('Search shows nothing')];
  assert.equal(r.findings.find((f) => f.id === login).checked, 'not-checked');
  assert.notEqual(run('scripts/verify.js', 'set', dir, login, 'confirmed').status, 0, 'a note is required');
  ok('scripts/verify.js', 'set', dir, login, 'not-repeated', '--note', 'Logged in three times');
  ok('scripts/verify.js', 'set', dir, search, 'confirmed', '--note', 'Same result', '--severity', 'medium');
  write(`${dir}/parts/code-auditor.json`, [F('Another thing entirely', { severity: 'critical', found_by: 'code-auditor' })]);
  r = finalize(dir);
  assert.equal(id('Login is broken'), login);
  assert.equal(id('Search shows nothing'), search);
  assert.equal(r.findings.at(-1).id, login);
  assert.match(r.out, /^3 issues: 1 critical, 1 medium, 1 low\./);
  assert.match(fs.readFileSync(path.join(root, dir, 'report.html'), 'utf8'), /Couldn't repeat/);
});

test('only calls an issue fixed when it was tried again', () => {
  const first = newRun();
  write(`${first}/parts/web-tester.json`, [F('Alpha button is dead'), F('Beta page is blank'), F('Gamma price is wrong'), F('Delta image is missing')]);
  fs.writeFileSync(path.join(root, first, 'tests', 'cart.spec.ts'), "import { test } from './qa-fixture';\n");
  finalize(first);
  const second = newRun();
  assert.match(ok('scripts/retest.js', 'prepare', second), /1 saved test\(s\) copied, 4 issue/);
  assert.ok(fs.existsSync(path.join(root, second, 'tests', 'cart.spec.ts')));
  const pid = (t) => read(second, 'previous.json').findings.find((f) => f.issue.startsWith(t)).pid;
  ok('scripts/retest.js', 'set', second, pid('Alpha'), 'fixed', '--note', 'It works');
  ok('scripts/retest.js', 'set', second, pid('Beta'), 'still-there', '--note', 'Still blank');
  write(`${second}/parts/web-tester.json`, [F('Wording changed completely here', { same_as: pid('Gamma') }), F('Epsilon is new')]);
  for (let i = 0; i < 2; i++) {
    const r = finalize(second);
    assert.equal(r.findings.length, 3);
    const c = r.run.comparison;
    assert.deepEqual([c.new, c.still_there, c.fixed.length, c.not_rechecked.length], [1, 2, 1, 1]);
    assert.match(c.not_rechecked[0].issue, /^Delta/);
  }
});

test('tests from full testing on the live site are not reused for a look-only run', () => {
  const first = newRun('prod');
  write(`${first}/run.json`, { ...read(first, 'run.json'), prod_access: 'full' });
  fs.writeFileSync(path.join(root, first, 'tests', 'post.spec.ts'), "import { test } from './qa-fixture';\n");
  finalize(first);
  const second = newRun('prod');
  assert.match(ok('scripts/retest.js', 'prepare', second), /0 saved test/);
});

test('shows journeys nobody tested, and asks for a reason', () => {
  const dir = newRun();
  write(`${dir}/coverage/plan.json`, [{ journey: 'Log in' }, { journey: 'Refund an order' }]);
  write(`${dir}/coverage/web-tester.json`, [{ journey: 'Log in', status: 'tested', checked: ['right password'] }, { journey: 'Search', status: 'skipped' }]);
  const r = finalize(dir);
  assert.deepEqual(r.run.journeys.map((j) => [j.journey, j.status]).sort(), [['Log in', 'tested'], ['Refund an order', 'skipped'], ['Search', 'skipped']]);
  assert.match(r.out, /"Search" is skipped but has no reason/);
});

test('the practice answer key is closed during a practice test', () => {
  const guard = (tool_name, tool_input) => spawnSync(process.execPath, ['.claude/hooks/app-guard.js'], { cwd: root, encoding: 'utf8', input: JSON.stringify({ tool_name, tool_input, cwd: root, hook_event_name: 'PreToolUse' }), env: { ...process.env, CLAUDE_PROJECT_DIR: root } });
  const blocked = (...a) => {
    const r = guard(...a);
    return r.status === 2 || /deny|Blocked/.test(r.stdout + r.stderr);
  };
  const key = path.join(root, 'practice', 'answers.json');
  assert.equal(blocked('Read', { file_path: key }), false);
  ok('scripts/practice.js', 'start');
  assert.equal(blocked('Read', { file_path: key }), true);
  assert.equal(blocked('Grep', { pattern: 'coupon' }), true);
  assert.equal(blocked('Bash', { command: 'cat practice/answers.json' }), true);
  assert.equal(blocked('Grep', { pattern: 'coupon', path: path.join(root, 'workspace/practice-shop/app') }), false);
  assert.equal(blocked('Bash', { command: 'cat workspace/practice-shop/app/server.js' }), false);
  assert.equal(blocked('Bash', { command: 'node scripts/practice.js score practice-shop' }), false);
  assert.equal(fs.existsSync(path.join(root, 'workspace/practice-shop/app/answers.json')), false);
});

test('every planted bug matches its own description and no other', () => {
  const { matchBug } = require('../scripts/practice');
  const answers = JSON.parse(fs.readFileSync(path.join(REPO, 'practice', 'answers.json'), 'utf8'));
  assert.equal(answers.length, 20);
  for (const a of answers) assert.deepEqual(answers.filter((b) => matchBug({ issue: a.bug }, b)).map((b) => b.id), [a.id]);
});
