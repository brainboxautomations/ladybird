'use strict';
// Decisions made about findings after the testers are done. Kept apart from
// parts/*.json, so rebuilding a report never loses them.
//
//   <run>/review.json     ids (so F003 stays F003), double-check results, groups
//   <run>/previous.json   last run's issues and what happened to them this time
//   <run>/coverage/*.json which journeys were tested, partly tested or skipped

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const c = require('./common');

const CHECKS = {
  confirmed: 'Confirmed',
  'not-repeated': "Couldn't repeat",
  'needs-person': 'Needs a person',
  'seen-by-person': 'Seen by a person',
  'not-checked': 'Not double-checked',
};
const SERIOUS = new Set(['critical', 'high']);

const file = (dir) => path.join(dir, 'review.json');

function readReview(dir) {
  const r = c.readJson(file(dir), {});
  return { ids: r.ids || {}, checks: r.checks || {}, groups: r.groups || [], separate: r.separate || [] };
}

function updateReview(dir, change) {
  return c.withLock('review', () => {
    const r = readReview(dir);
    const out = change(r);
    c.writeJson(file(dir), r);
    return out;
  });
}

// Same text + same place + same finder = same raw finding.
function keyOf(f) {
  const s = [f.found_by, f.issue, f.file_or_url, f.line || ''].map((x) => String(x || '').toLowerCase().trim()).join('|');
  return crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
}

const STOP = new Set('a an the is are was were be been to of in on at for and or with it its this that when while there you your user users page'.split(' '));
function words(text) {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w && !STOP.has(w))
      .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w))
  );
}

// /login?x=1#y and http://localhost:3000/login/ are the same place.
function place(f) {
  const s = String(f.file_or_url || '').trim();
  let out = s;
  try {
    const u = new URL(s);
    if (/^https?:$/.test(u.protocol)) out = u.pathname;
  } catch {}
  out = out.replace(/[?#].*$/, '').toLowerCase();
  return out.length > 1 ? out.replace(/\/+$/, '') : out;
}

const platformsFit = (a, b) => a.platform === b.platform || a.platform === 'all' || b.platform === 'all' || !a.platform || !b.platform;

function similarity(a, b) {
  const A = words(a.issue);
  const B = words(b.issue);
  const shared = [...A].filter((w) => B.has(w)).length;
  return { shared, score: shared / (A.size + B.size - shared || 1), inside: shared > 0 && (shared === A.size || shared === B.size) };
}

// Safe to join without asking: same place, and one sentence only adds words to
// the other. ("Email accepts…" and "Phone accepts…" each have their own word,
// so they stay apart.) Everything less certain is only suggested.
function surelySame(a, b) {
  if (!platformsFit(a, b) || place(a) !== place(b)) return false;
  if (a.line && b.line && String(a.line) !== String(b.line)) return false;
  const s = similarity(a, b);
  return s.inside && s.shared >= 3;
}

function maybeSame(a, b) {
  if (!platformsFit(a, b)) return false;
  const s = similarity(a, b);
  return s.shared >= 2 && s.score >= (place(a) === place(b) ? 0.25 : 0.4);
}

const pairKey = (a, b) => [a, b].sort().join('+');

// Join raw findings (each with .key) into groups. Returns arrays of findings.
function groupFindings(list, review) {
  const parent = new Map(list.map((f) => [f.key, f.key]));
  const root = (k) => (parent.get(k) === k ? k : root(parent.get(k)));
  const apart = new Set(review.separate);
  const join = (a, b) => parent.has(a) && parent.has(b) && parent.set(root(b), root(a));
  for (const g of review.groups) for (const k of g.slice(1)) join(g[0], k);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (!apart.has(pairKey(list[i].key, list[j].key)) && surelySame(list[i], list[j])) join(list[i].key, list[j].key);
    }
  }
  const groups = new Map();
  for (const f of list) {
    const r = root(f.key);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(f);
  }
  return [...groups.values()];
}

function suggestions(findings, review) {
  const apart = new Set(review.separate);
  const out = [];
  for (let i = 0; i < findings.length; i++) {
    for (let j = i + 1; j < findings.length; j++) {
      const [a, b] = [findings[i], findings[j]];
      if (!apart.has(pairKey(a.key, b.key)) && maybeSame(a, b)) out.push([a, b]);
    }
  }
  return out;
}

// ---------- journeys ----------

const STATUSES = ['tested', 'partly', 'skipped'];

function readCoverage(dir) {
  const d = path.join(dir, 'coverage');
  const errors = [];
  const seen = new Map();
  if (!fs.existsSync(d)) return { journeys: [], errors };
  const files = fs.readdirSync(d).filter((f) => f.endsWith('.json')).sort();
  const slug = (s) => [...words(s)].sort().join(' ');
  // The plan goes first; what testers report replaces it.
  for (const f of [...files.filter((x) => x === 'plan.json'), ...files.filter((x) => x !== 'plan.json')]) {
    const list = c.readJson(path.join(d, f), undefined);
    if (!Array.isArray(list)) {
      errors.push(`coverage/${f} is not a valid list`);
      continue;
    }
    for (const j of list) {
      if (!j || !j.journey) continue;
      const plan = f === 'plan.json';
      const platform = j.platform || (plan ? '' : 'web');
      let status = plan ? 'skipped' : String(j.status || '').toLowerCase();
      let reason = plan ? 'Planned, but no tester reported on it' : String(j.reason || '');
      if (!STATUSES.includes(status)) {
        errors.push(`"${j.journey}" has no clear status`);
        status = 'partly';
        reason = reason || 'The tester did not say how much was checked';
      }
      if (status !== 'tested' && !reason) {
        errors.push(`"${j.journey}" is ${status} but has no reason`);
        reason = 'No reason was recorded';
      }
      const name = slug(j.journey);
      if (!plan) seen.delete(`${name}|`);
      seen.set(`${name}|${platform}`, { journey: String(j.journey), platform, status, reason, checked: [].concat(j.checked || []).map(String) });
    }
  }
  const order = { skipped: 0, partly: 1, tested: 2 };
  return { journeys: [...seen.values()].sort((a, b) => order[a.status] - order[b.status]), errors };
}

module.exports = { CHECKS, SERIOUS, readReview, updateReview, keyOf, place, similarity, surelySame, maybeSame, groupFindings, suggestions, pairKey, readCoverage };
