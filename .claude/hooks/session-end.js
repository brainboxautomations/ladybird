#!/usr/bin/env node
'use strict';
// SessionEnd: stop everything Ladybird started, so nothing is left running.

const path = require('path');
const fs = require('fs');
const { spawnSync } = require('child_process');
const { ROOT, readInput } = require('./lib');

readInput();
spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'stop.js'), '--all', '--quiet'], { stdio: 'ignore', timeout: 50000, windowsHide: true });
try {
  fs.rmSync(path.join(ROOT, '.qa', 'browser-state.json'), { force: true });
  fs.rmSync(path.join(ROOT, '.qa', 'mobile-session.json'), { force: true });
  fs.rmSync(path.join(ROOT, '.qa', 'prod-access.json'), { force: true }); // full access on production ends with the session
} catch {}
process.exit(0);
