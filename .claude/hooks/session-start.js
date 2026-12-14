#!/usr/bin/env node
'use strict';
// SessionStart: warn if anything from a previous session is still running.
// Tells the QA (systemMessage) and Claude (additionalContext).

const path = require('path');
const fs = require('fs');
const { ROOT, readInput } = require('./lib');

readInput();

(async () => {
  // A new session starts with no known browser page.
  try {
    fs.rmSync(path.join(ROOT, '.qa', 'browser-state.json'), { force: true });
  } catch {}

  let alive = [];
  try {
    const { status } = require(path.join(ROOT, 'scripts', 'status.js'));
    alive = (await status()).alive;
  } catch {}

  const helpersMissing = !fs.existsSync(path.join(ROOT, 'node_modules', 'yaml'));
  const msgs = [];
  if (alive.length) {
    const projects = [...new Set(alive.map((e) => e.project))].join(', ');
    msgs.push(
      `${alive.length} thing${alive.length === 1 ? '' : 's'} from last time ${alive.length === 1 ? 'is' : 'are'} still running (${projects}). Type /qa-exit to stop ${alive.length === 1 ? 'it' : 'them'}.`
    );
  }
  if (helpersMissing) msgs.push('First time here? Type /qa-setup to get this computer ready.');

  if (!msgs.length) process.exit(0);
  process.stdout.write(
    JSON.stringify({
      systemMessage: msgs.join(' '),
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `Ladybird session notice for the QA: ${msgs.join(' ')}` },
    })
  );
})();
