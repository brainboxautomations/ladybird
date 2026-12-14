'use strict';
// Processes and ports, the same way on Windows, macOS and Linux.

const { spawnSync } = require('child_process');
const net = require('net');
const http = require('http');
const { isWindows, sleep } = require('./common');

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 15000, ...opts });
  return { ok: r.status === 0, out: r.stdout || '', err: r.stderr || '', status: r.status };
}

function isAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// Every process with its parent and command line.
function listProcesses() {
  if (isWindows) {
    const r = run('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress',
    ]);
    try {
      const arr = [].concat(JSON.parse(r.out || '[]'));
      return arr.map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, cmd: p.CommandLine || '' }));
    } catch {
      return [];
    }
  }
  const r = run('ps', ['-A', '-o', 'pid=,ppid=,command=']);
  return r.out
    .split('\n')
    .map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), cmd: m[3] }));
}

function descendants(pid, procs = listProcesses()) {
  const kids = new Map();
  for (const p of procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(p.pid);
  }
  const out = [];
  const stack = [pid];
  while (stack.length) {
    const cur = stack.pop();
    for (const k of kids.get(cur) || []) {
      if (!out.includes(k)) {
        out.push(k);
        stack.push(k);
      }
    }
  }
  return out;
}

// Stop a process and everything it started. Returns true if all are gone.
async function killTree(pid) {
  if (!pid) return true;
  if (isWindows) {
    run('taskkill', ['/PID', String(pid), '/T', '/F']);
    await sleep(500);
    return !isAlive(pid);
  }
  const all = [pid, ...descendants(pid)];
  // Our servers are started in their own process group: signal the group first.
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {}
  for (const p of all) {
    try {
      process.kill(p, 'SIGTERM');
    } catch {}
  }
  for (let i = 0; i < 25 && all.some(isAlive); i++) await sleep(200);
  const left = all.filter(isAlive);
  for (const p of left) {
    try {
      process.kill(p, 'SIGKILL');
    } catch {}
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {}
  await sleep(200);
  return !all.some(isAlive);
}

// PIDs listening on a TCP port.
function pidsOnPort(port) {
  if (!port) return [];
  if (isWindows) {
    const r = run('netstat', ['-ano', '-p', 'tcp']);
    const pids = new Set();
    for (const line of r.out.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 5 && /LISTEN/i.test(cols[3]) && cols[1].endsWith(':' + port)) pids.add(Number(cols[4]));
    }
    // netstat -p tcp skips IPv6 on some versions
    const r6 = run('netstat', ['-ano', '-p', 'tcpv6']);
    for (const line of r6.out.split(/\r?\n/)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 5 && /LISTEN/i.test(cols[3]) && cols[1].endsWith(':' + port)) pids.add(Number(cols[4]));
    }
    return [...pids].filter(Boolean);
  }
  const r = run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t']);
  return [...new Set(r.out.split(/\s+/).filter(Boolean).map(Number))];
}

// Working directory of a process (macOS/Linux only; '' if unknown).
function processCwd(pid) {
  if (isWindows) return '';
  if (process.platform === 'linux') {
    try {
      return require('fs').readlinkSync(`/proc/${pid}/cwd`);
    } catch {
      return '';
    }
  }
  const r = run('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
  const m = r.out.match(/^n(.*)$/m);
  return m ? m[1] : '';
}

function canConnect(port, host, timeout = 600) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host });
    const done = (v) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(timeout, () => done(false));
    s.once('connect', () => done(true));
    s.once('error', () => done(false));
  });
}

function canBind(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', (e) => resolve(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT'));
    srv.listen({ port, host, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

async function isPortInUse(port) {
  if (await canConnect(port, '127.0.0.1')) return true;
  if (await canConnect(port, '::1')) return true;
  if (!(await canBind(port, '0.0.0.0'))) return true;
  if (!(await canBind(port, '::'))) return true;
  return false;
}

async function findFreePort(preferred = 3000, avoid = []) {
  const start = Number(preferred) || 3000;
  for (let p = start; p < start + 200; p++) {
    if (avoid.includes(p)) continue;
    if (!(await isPortInUse(p))) return p;
  }
  for (let p = 4100; p < 4999; p++) {
    if (!avoid.includes(p) && !(await isPortInUse(p))) return p;
  }
  throw new Error('No free port found');
}

// Resolves with the HTTP status once anything answers on the port.
function httpPing(port, host, timeout = 3000, path = '/') {
  return new Promise((resolve) => {
    const req = http.get({ host, port, path, timeout, headers: { 'user-agent': 'ladybird' } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(0);
    });
    req.on('error', () => resolve(0));
  });
}

async function respondsOn(port) {
  return (await httpPing(port, '127.0.0.1')) || (await httpPing(port, '::1'));
}

module.exports = {
  run,
  isAlive,
  listProcesses,
  descendants,
  killTree,
  pidsOnPort,
  processCwd,
  isPortInUse,
  findFreePort,
  httpPing,
  respondsOn,
};
