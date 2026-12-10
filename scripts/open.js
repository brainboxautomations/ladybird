#!/usr/bin/env node
'use strict';
// Open a file (e.g. report.html) in the default app, on any OS.
//   node scripts/open.js <file>

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const c = require('./lib/common');

const file = path.resolve(c.ROOT, c.parseArgs()._[0] || 'dashboard.html');
if (!fs.existsSync(file)) c.fail(`I can't find ${path.relative(c.ROOT, file)}.`, 'Run /qa-report to build it first.');
const [cmd, args] = c.isWindows ? ['explorer.exe', [file]] : c.isMac ? ['open', [file]] : ['xdg-open', [file]];
spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref();
console.log(`Opened ${path.relative(c.ROOT, file)}.`);
