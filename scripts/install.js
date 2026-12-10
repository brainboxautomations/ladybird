#!/usr/bin/env node
'use strict';
// Install a project's dependencies with the project's own install command.
//   node scripts/install.js <name> [--force]
// Skips the work if everything is already installed (unless --force).

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const c = require('./lib/common');
const P = require('./lib/projects');
const { tailLog } = require('./lib/logs');

const args = c.parseArgs();
const name = args._[0];
if (!name) c.fail('Which project?', 'Use: node scripts/install.js <name>');
const p = P.getProject(name);
const app = c.appDir(p.name);
if (!fs.existsSync(app)) c.fail('This project has not been downloaded yet.', 'Run /qa and pick it: I will download it first.');
if (!p.install) {
  console.log('Nothing to install for this project.');
  process.exit(0);
}

function upToDate() {
  const nm = path.join(app, 'node_modules');
  if (!fs.existsSync(nm)) return false;
  const marker = path.join(c.projectDir(p.name), '.installed');
  if (!fs.existsSync(marker)) return false;
  const m = fs.statSync(marker).mtimeMs;
  for (const f of ['package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock']) {
    const fp = path.join(app, f);
    if (fs.existsSync(fp) && fs.statSync(fp).mtimeMs > m) return false;
  }
  return true;
}

if (!args.force && upToDate()) {
  console.log('Already installed.');
  process.exit(0);
}

c.ensureDir(c.LOG_DIR);
const logFile = path.join(c.LOG_DIR, `${p.name}-install.log`);
const out = fs.openSync(logFile, 'w');
console.log('Installing… (this can take a few minutes the first time)');

const env = {
  ...process.env,
  ...c.readEnvFile(c.envFile(p.name)),
  HUSKY: '0', // don't let install scripts touch the project's git hooks
  ADBLOCK: '1',
  DISABLE_OPENCOLLECTIVE: '1',
  npm_config_audit: 'false',
  npm_config_fund: 'false',
};
const child = spawn(p.install, { cwd: app, shell: true, env, stdio: ['ignore', out, out], windowsHide: true });
const started = Date.now();
const timer = setInterval(() => console.log(`Still installing… (${Math.round((Date.now() - started) / 60000)} min)`), 60000);

child.on('exit', (code) => {
  clearInterval(timer);
  if (code === 0) {
    fs.writeFileSync(path.join(c.projectDir(p.name), '.installed'), new Date().toISOString());
    console.log('Installed.');
    process.exit(0);
  }
  const tail = tailLog(logFile, 25, p.name);
  let next = 'Show this message to a developer on the project.';
  if (/ERESOLVE|peer dep/i.test(tail)) next = 'The project\'s packages conflict with each other. Ask a developer, or I can retry with a more forgiving install.';
  else if (/ENOTFOUND|ETIMEDOUT|ECONNRESET|network/i.test(tail)) next = 'Check your internet connection and try again.';
  else if (/(command not found|is not recognized).*(yarn|pnpm|bun)/i.test(tail)) next = 'This project needs a different installer. Ask me to "set up corepack" or ask a developer.';
  else if (/E401|E403|authentication|private/i.test(tail)) next = 'The project uses private packages. Ask a developer for an access token and I will add it to the secrets file.';
  console.log(`\nLast lines of the install log:\n${tail}\n`);
  c.fail('Installing the project failed.', next);
});
