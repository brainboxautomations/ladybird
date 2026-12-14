#!/usr/bin/env node
'use strict';
// /qa-status: what's running right now? Removes entries that already died.
//   node scripts/status.js [--json] [--quiet]

const c = require('./lib/common');
const proc = require('./lib/proc');

const args = c.parseArgs();

const LABEL = {
  'web-server': 'Website (local)',
  'android-emulator': 'Android emulator',
  'ios-simulator': 'iPhone simulator',
  browser: 'Test browser',
  process: 'Helper',
};

async function check(e) {
  switch (e.type) {
    case 'ios-simulator': {
      const r = proc.run('xcrun', ['simctl', 'list', 'devices', 'booted']);
      return r.ok && e.udid && r.out.includes(e.udid);
    }
    case 'android-emulator': {
      // The emulator process itself is what we started; if it's gone, so is our phone
      // (a different emulator on the same address must not be mistaken for ours).
      return proc.isAlive(e.pid);
    }
    default:
      return proc.isAlive(e.pid) || (e.port ? await proc.isPortInUse(e.port) : false);
  }
}

async function status() {
  const data = c.loadRunning();
  const alive = [];
  const dead = [];
  for (const e of data.entries) ((await check(e)) ? alive : dead).push(e);
  if (dead.length) c.removeRunning(dead.map((e) => e.id));
  return { alive, removed: dead.length };
}

if (require.main === module) {
  status().then(({ alive, removed }) => {
    const full = require('./lib/prod-access').active();
    if (args.json) return console.log(JSON.stringify({ running: alive, removed, prod_full_access: full }, null, 2));
    for (const g of full) {
      console.log(`⚠️  Full testing on the LIVE site/app of "${g.project}" is on until ${c.friendlyTime(g.expires_at)}. Type /qa-exit to end it.`);
    }
    if (args.quiet) return;
    if (!alive.length) {
      console.log(`Nothing is running.${removed ? ` (Cleaned up ${removed} old entr${removed === 1 ? 'y' : 'ies'}.)` : ''}`);
      return;
    }
    const rows = alive.map((e) => [e.project || '—', LABEL[e.type] || e.type, e.url || (e.avd ? `${e.avd.replace(/_/g, ' ')} (${e.serial})` : e.serial) || (e.udid && e.name ? `${e.name} (${e.udid.slice(0, 8)}…)` : e.udid) || e.command || '', c.friendlyTime(e.startedAt)]);
    const head = ['Project', 'What', 'Address', 'Started'];
    const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => String(r[i]).length)));
    const line = (r) => '| ' + r.map((v, i) => String(v).padEnd(w[i])).join(' | ') + ' |';
    console.log(line(head));
    console.log('|' + w.map((n) => '-'.repeat(n + 2)).join('|') + '|');
    rows.forEach((r) => console.log(line(r)));
    console.log(`\n${alive.length} thing${alive.length === 1 ? ' is' : 's are'} running. Type /qa-exit to stop everything.`);
    if (removed) console.log(`(Cleaned up ${removed} entr${removed === 1 ? 'y' : 'ies'} that had already stopped.)`);
  });
}

module.exports = { status };
