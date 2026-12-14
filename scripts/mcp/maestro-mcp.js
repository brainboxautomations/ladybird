#!/usr/bin/env node
'use strict';
// Starts the Maestro MCP server (phone automation for Claude) on any OS.
// Claude Code launches this from .mcp.json. If Maestro isn't installed it
// exits with a plain message; everything else in Ladybird keeps working.

const path = require('path');
const { spawn } = require('child_process');
const { maestroPath } = require('../lib/maestro');
const { isWindows } = require('../lib/common');

const ROOT = path.resolve(__dirname, '..', '..');
const bin = maestroPath();
if (!bin) {
  process.stderr.write('Maestro is not installed, so phone testing is off. Type /qa-setup for the steps.\n');
  process.exit(1);
}

const args = ['mcp', '--no-viewer', '--working-dir', ROOT];
const child = isWindows
  ? spawn(`"${bin}" ${args.map((a) => `"${a}"`).join(' ')}`, { shell: true, stdio: 'inherit', windowsHide: true })
  : spawn(bin, args, { stdio: 'inherit' });

const stop = () => child.kill();
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
child.on('exit', (code) => process.exit(code || 0));
