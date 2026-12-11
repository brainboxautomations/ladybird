'use strict';
// Find the Maestro command on any OS.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { isWindows } = require('./common');

function maestroPath() {
  const home = os.homedir();
  const candidates = [
    process.env.MAESTRO_BIN,
    path.join(home, '.maestro', 'bin', isWindows ? 'maestro.bat' : 'maestro'),
    isWindows && 'C:\\maestro\\bin\\maestro.bat',
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) return found;
  const r = spawnSync(isWindows ? 'where' : 'which', ['maestro'], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : '';
}

function maestroVersion() {
  const bin = maestroPath();
  if (!bin) return '';
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 60000, shell: isWindows });
  const lines = (r.stdout || '').trim().split(/\r?\n/);
  return r.status === 0 ? lines[lines.length - 1] : '';
}

module.exports = { maestroPath, maestroVersion };
