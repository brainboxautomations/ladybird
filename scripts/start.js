#!/usr/bin/env node
'use strict';
// Start a project locally on a free port, register it in .qa/running.json
// straight away, then wait until it answers.
//
//   node scripts/start.js <name> [--port 3001] [--timeout 300] [--json]
//
// Prints the address when ready. If it doesn't come up, it stops whatever
// it started and explains what to do next.

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const c = require('./lib/common');
const P = require('./lib/projects');
const proc = require('./lib/proc');
const { tailLog } = require('./lib/logs');

const args = c.parseArgs();
const name = args._[0];
if (!name) c.fail('Which project?', 'Use: node scripts/start.js <name>');

(async () => {
  const p = P.getProject(name);
  const app = c.appDir(p.name);
  if (!fs.existsSync(app)) c.fail('This project has not been downloaded yet.', 'Run /qa and pick it: I will download it first.');
  if (!p.start) c.fail('I don\'t know how to start this project yet.', 'Ask a developer for the start command, then tell me and I will save it.');

  // Already running? Reuse it.
  const running = c.loadRunning().entries.filter((e) => e.project === p.name && e.type === 'web-server');
  for (const e of running) {
    if (proc.isAlive(e.pid) && (await proc.respondsOn(e.port))) {
      say(`Already running at ${e.url}`, { url: e.url, port: e.port, id: e.id, reused: true });
      return;
    }
  }

  const taken = c.loadRunning().entries.map((e) => e.port).filter(Boolean);
  const port = await proc.findFreePort(Number(args.port || p.port || 3000), taken);
  if (Number(p.port) && port !== Number(p.port)) console.log(`Port ${p.port} is busy, using ${port} instead.`);

  const command = String(p.start).replace(/\{port\}/g, String(port));
  c.ensureDir(c.LOG_DIR);
  const logFile = path.join(c.LOG_DIR, `${p.name}-server.log`);
  const out = fs.openSync(logFile, 'w');

  const env = {
    ...process.env,
    ...c.readEnvFile(c.envFile(p.name)),
    PORT: String(port),
    BROWSER: 'none', // don't pop open a browser tab
    HUSKY: '0',
    FORCE_COLOR: '0',
  };

  console.log('Starting the app…');
  const child = spawn(command, {
    cwd: app,
    shell: true,
    env,
    detached: true, // own process group, so we can stop the whole tree later
    stdio: ['ignore', out, out],
    windowsHide: true,
  });
  child.unref();

  // Register BEFORE doing anything else, so it can always be stopped.
  const entry = c.addRunning({
    project: p.name,
    type: 'web-server',
    pid: child.pid,
    port,
    url: `http://localhost:${port}`,
    command,
    cwd: app,
    logFile,
    env: 'local',
  });

  let exited = null;
  child.on('exit', (code) => (exited = code === null ? 'stopped' : code));

  const timeoutMs = Number(args.timeout || 300) * 1000;
  const t0 = Date.now();
  let lastNote = t0;
  let actualPort = port;

  while (Date.now() - t0 < timeoutMs) {
    if (await proc.respondsOn(actualPort)) {
      const url = `http://localhost:${actualPort}`;
      c.updateRunning(entry.id, { port: actualPort, url, readyAt: new Date().toISOString() });
      say(`The app is running at ${url}`, { url, port: actualPort, id: entry.id, reused: false });
      process.exit(0);
    }
    // Some apps ignore the port we give them: read the one they print.
    const seen = portFromLog(logFile);
    if (seen && seen !== actualPort && (await proc.respondsOn(seen))) {
      actualPort = seen;
      continue;
    }
    if (exited !== null) break;
    if (Date.now() - lastNote > 20000) {
      console.log('Still starting…');
      lastNote = Date.now();
    }
    await c.sleep(1000);
  }

  // Failed: clean up and explain.
  await proc.killTree(child.pid);
  c.removeRunning(entry.id);
  const tail = tailLog(logFile, 25, p.name);
  console.log(`\nLast lines from the app:\n${tail}\n`);
  c.fail(exited !== null ? 'The app stopped while starting.' : 'The app did not respond in time.', explain(tail));
})().catch((e) => c.fail(`Something went wrong while starting: ${e.message}`, 'Run /qa-exit, then try again.'));

function portFromLog(file) {
  try {
    const text = fs.readFileSync(file, 'utf8').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
    const ms = [...text.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])[:](\d{2,5})/g)];
    return ms.length ? Number(ms[ms.length - 1][1]) : 0;
  } catch {
    return 0;
  }
}

function explain(log) {
  if (/Cannot find module|command not found|is not recognized|ERR_MODULE_NOT_FOUND|sh: .*: not found/i.test(log)) {
    return 'Some parts are not installed. Ask me to install the project again, then retry.';
  }
  if (/EADDRINUSE|address already in use/i.test(log)) return 'The port is busy. Run /qa-exit to stop old apps, then try again.';
  if (/ECONNREFUSED.*(5432|3306|27017|6379)|database|prisma|P1001/i.test(log)) {
    return 'The app needs a database that isn\'t running on this computer. Test the staging site instead, or ask a developer how to run it locally.';
  }
  if (/(missing|required|undefined|not set|invalid).{0,40}(env|environment|variable|key|secret)/i.test(log) || /env.{0,30}(missing|required)/i.test(log)) {
    return 'A setting is missing. Ask me to check the project\'s settings (secrets file).';
  }
  if (/node.{0,20}version|engine|Unsupported engine|requires node/i.test(log)) {
    return 'The project needs a different version of Node.js. Ask a developer which version.';
  }
  return 'Show these lines to a developer on the project, or test the staging site instead.';
}

function say(text, data) {
  if (args.json) console.log(JSON.stringify(data));
  else console.log(text);
}
