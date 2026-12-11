'use strict';
// Which phone test is going on right now (project, place, app, device).
// The prod-guard hook reads this to decide how careful to be with Maestro.
// If it's missing, the hook assumes PRODUCTION (fails closed).

const fs = require('fs');
const path = require('path');

const FILE = path.resolve(__dirname, '..', '..', '.qa', 'mobile-session.json');

function read() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return null;
  }
}

function write(data) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...data, updated_at: new Date().toISOString() }, null, 2));
}

function update(patch) {
  const cur = read() || {};
  write({ ...cur, ...patch });
}

function clear() {
  fs.rmSync(FILE, { force: true });
}

module.exports = { read, write, update, clear, FILE };
