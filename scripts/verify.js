#!/usr/bin/env node
'use strict';
// Double-checking findings before they reach the report.
//
//   node scripts/verify.js list <run> [--all] [--json]     what still needs a second look, and possible duplicates
//   node scripts/verify.js set <run> <F-id> confirmed|not-repeated|needs-person --note "what happened" [--severity high]
//   node scripts/verify.js same <run> <F-id> <F-id> [...]  these are one problem
//   node scripts/verify.js different <run> <F-id> <F-id>   these only look alike
//
// Run `node scripts/report.js finalize <run>` before (to get ids) and after.

const path = require('path');
const c = require('./lib/common');
const V = require('./lib/review');
const { resolveRun } = require('./run');
const { SEVERITIES } = require('./report');

const args = c.parseArgs();
const [action, ref, ...rest] = args._;
if (!['list', 'set', 'same', 'different'].includes(action)) {
  console.log('Use: list <run> | set <run> <F-id> confirmed|not-repeated|needs-person --note "…" | same <run> <F-id> <F-id> | different <run> <F-id> <F-id>');
  process.exit(action ? 1 : 0);
}

const dir = resolveRun(ref);
const data = c.readJson(path.join(dir, 'findings.json'), null);
if (!data || !Array.isArray(data.findings)) c.fail('This run has no merged findings yet.', `Run: node scripts/report.js finalize ${ref}`);
const keysOf = (id) => {
  const f = data.findings.find((x) => x.id === id);
  if (!f || !f.key) c.fail(`I can't find ${id || 'that issue'} in this run.`, `See the list with: node scripts/verify.js list ${ref} --all`);
  return f.key;
};

if (action === 'list') {
  const review = V.readReview(dir);
  const todo = data.findings.filter((f) => f.key && (args.all || f.checked === 'not-checked'));
  const pairs = V.suggestions(data.findings.filter((f) => f.key), review);
  if (args.json) {
    console.log(JSON.stringify({ to_check: todo, possible_duplicates: pairs.map(([a, b]) => [a.id, b.id]) }, null, 2));
  } else {
    console.log(todo.length ? `${todo.length} to double-check:` : 'Nothing left to double-check.');
    for (const f of todo) console.log(`- ${f.id} [${f.severity}] ${f.issue} (${f.file_or_url}${f.line ? ':' + f.line : ''}, ${f.found_by})`);
    if (pairs.length) console.log('\nPossibly the same problem:');
    for (const [a, b] of pairs) console.log(`- ${a.id} + ${b.id}: "${a.issue}" / "${b.issue}"`);
  }
} else if (action === 'set') {
  const [id, result] = rest;
  const key = keysOf(id);
  if (!['confirmed', 'not-repeated', 'needs-person'].includes(result)) c.fail(`"${result || ''}" is not a result I know.`, 'Use confirmed, not-repeated or needs-person.');
  if (!args.note || args.note === true) c.fail('A double-check needs a note saying what happened.', 'Add --note "Tried it twice: the total stayed at £20".');
  if (args.severity && !SEVERITIES.includes(args.severity)) c.fail(`"${args.severity}" is not a severity.`, `Use ${SEVERITIES.join(', ')}.`);
  V.updateReview(dir, (r) => {
    r.checks[key] = { result, note: String(args.note), at: new Date().toISOString(), ...(args.severity ? { severity: args.severity } : {}) };
  });
  console.log(`${id}: ${V.CHECKS[result]}.`);
} else {
  const keys = [...new Set(rest.map(keysOf))];
  if (keys.length < 2) c.fail('I need at least two different issues.', `Example: node scripts/verify.js ${action} ${ref} F002 F005`);
  V.updateReview(dir, (r) => {
    if (action === 'same') r.groups.push(keys);
    else for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) r.separate.push(V.pairKey(keys[i], keys[j]));
  });
  console.log(action === 'same' ? `${rest.join(' + ')} will be shown as one issue.` : `${rest.join(' and ')} stay separate.`);
}
