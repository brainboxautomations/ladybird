#!/usr/bin/env node
'use strict';
// Port helpers.
//   node scripts/ports.js free [preferred]   print a free port (starting at preferred)
//   node scripts/ports.js check <port>       is it busy?
//   node scripts/ports.js who <port>         which program is using it

const c = require('./lib/common');
const proc = require('./lib/proc');

const [action, portArg] = c.parseArgs()._;
const port = Number(portArg);

(async () => {
  switch (action) {
    case 'free': {
      const taken = c.loadRunning().entries.map((e) => e.port).filter(Boolean);
      console.log(await proc.findFreePort(port || 3000, taken));
      break;
    }
    case 'check':
      if (!port) c.fail('Which port?', 'Use: node scripts/ports.js check 3000');
      console.log((await proc.isPortInUse(port)) ? `Port ${port} is busy.` : `Port ${port} is free.`);
      break;
    case 'who': {
      if (!port) c.fail('Which port?', 'Use: node scripts/ports.js who 3000');
      const pids = proc.pidsOnPort(port);
      if (!pids.length) return console.log(`Nothing is using port ${port}.`);
      const procs = proc.listProcesses();
      const ours = c.loadRunning().entries.find((e) => e.port === port);
      for (const pid of pids) {
        const info = procs.find((p) => p.pid === pid);
        console.log(`Port ${port}: process ${pid}${ours ? ` (Ladybird: ${ours.project})` : ' (not started by Ladybird)'} — ${(info && info.cmd.slice(0, 120)) || 'unknown'}`);
      }
      break;
    }
    default:
      console.log('Use: free [preferred] | check <port> | who <port>');
  }
})();
