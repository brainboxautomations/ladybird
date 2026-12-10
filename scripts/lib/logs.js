'use strict';
// Read the end of a log file with any saved secret values blanked out.

const fs = require('fs');
const { readEnvFile, envFile } = require('./common');

function tailLog(file, lines = 25, project) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return '(no log)';
  }
  // Strip terminal colours.
  text = text.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  if (project) {
    for (const v of Object.values(readEnvFile(envFile(project)))) {
      if (v && v.length >= 4) text = text.split(v).join('••••');
    }
  }
  return text.trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}

module.exports = { tailLog };
