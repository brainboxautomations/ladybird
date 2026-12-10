'use strict';
// Shared bits for hooks. Hooks read one JSON object on stdin and answer on stdout.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');

function readInput() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return {};
  }
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
    })
  );
  process.exit(0);
}

function allow() {
  process.exit(0);
}

module.exports = { ROOT, readInput, deny, allow };
