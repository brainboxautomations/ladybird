#!/usr/bin/env node
'use strict';
// Manage a project's secrets file (workspace/<name>/.env.qa) WITHOUT ever printing values.
//
//   node scripts/env.js check <name> [--json]   which settings are missing (names only)
//   node scripts/env.js set <name> KEY "value"  save one setting (value is never shown)
//   node scripts/env.js defaults <name>         copy harmless example values (ports, flags) as-is
//   node scripts/env.js keys <name>             list the names already saved

const fs = require('fs');
const path = require('path');
const c = require('./lib/common');
const P = require('./lib/projects');

const args = c.parseArgs();
const [action, name, key, ...valueParts] = args._;

const SECRET_WORDS = /(SECRET|TOKEN|PASSWORD|PASS|PWD|KEY|PRIVATE|CREDENTIAL|AUTH|DSN|SALT|SIGNING|WEBHOOK)/i;

function exampleFile(p) {
  const app = c.appDir(p.name);
  const candidates = [p.env_example, '.env.example', '.env.sample', '.env.template', '.env.local.example', '.env.development.example', 'example.env', '.env.dist'].filter(Boolean);
  for (const f of candidates) if (fs.existsSync(path.join(app, f))) return path.join(app, f);
  return '';
}

function loadBoth(p) {
  const ex = exampleFile(p);
  const example = ex ? c.parseEnv(fs.readFileSync(ex, 'utf8')) : { values: {}, comments: {} };
  const current = c.readEnvFile(c.envFile(p.name));
  return { ex, example, current };
}

function isHarmlessDefault(k, v) {
  if (!v || SECRET_WORDS.test(k)) return false;
  if (/^(your|change|replace|xxx|<|\.\.\.|todo|example)/i.test(v)) return false;
  return /^(\d+|true|false|development|dev|test|local|localhost|https?:\/\/(localhost|127\.0\.0\.1)[^\s]*)$/i.test(v);
}

function writeEnv(file, values) {
  const lines = ['# Secrets for QA testing. Never share or commit this file.'];
  for (const [k, v] of Object.entries(values)) {
    const needsQuotes = /[\s#"'=]/.test(v);
    lines.push(`${k}=${needsQuotes ? JSON.stringify(v) : v}`);
  }
  c.ensureDir(path.dirname(file));
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 });
}

switch (action) {
  case 'check': {
    const p = P.getProject(name);
    const { ex, example, current } = loadBoth(p);
    const missing = Object.keys(example.values)
      .filter((k) => !(k in current))
      .map((k) => ({
        key: k,
        hint: example.comments[k] || '',
        looks_secret: SECRET_WORDS.test(k),
        harmless_default: isHarmlessDefault(k, example.values[k]) ? example.values[k] : null,
      }));
    const result = { example_file: ex ? path.basename(ex) : null, saved: Object.keys(current), missing };
    if (args.json) {
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    if (!ex) {
      console.log('This project has no example settings file, so there is nothing to fill in (ask a developer if the app needs any).');
      break;
    }
    if (!missing.length) {
      console.log(`All ${Object.keys(example.values).length} settings are filled in.`);
      break;
    }
    console.log(`${missing.length} setting(s) still needed:`);
    for (const m of missing) {
      console.log(`- ${m.key}${m.hint ? ` — ${m.hint}` : ''}${m.harmless_default !== null ? ` (example value: ${m.harmless_default})` : ''}`);
    }
    break;
  }

  case 'set': {
    const p = P.getProject(name);
    if (!key || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) c.fail('That setting name is not valid.', 'Use the exact name from the list, e.g. DATABASE_URL.');
    const value = valueParts.join(' ');
    const current = c.readEnvFile(c.envFile(p.name));
    current[key] = value;
    writeEnv(c.envFile(p.name), current);
    console.log(`Saved ${key}.`);
    break;
  }

  case 'defaults': {
    const p = P.getProject(name);
    const { example, current } = loadBoth(p);
    const added = [];
    for (const [k, v] of Object.entries(example.values)) {
      if (!(k in current) && isHarmlessDefault(k, v)) {
        current[k] = v;
        added.push(k);
      }
    }
    writeEnv(c.envFile(p.name), current);
    console.log(added.length ? `Filled in ${added.length} simple setting(s) with their example values: ${added.join(', ')}.` : 'No simple settings to fill in.');
    break;
  }

  case 'keys': {
    const p = P.getProject(name);
    const keys = Object.keys(c.readEnvFile(c.envFile(p.name)));
    console.log(keys.length ? keys.join('\n') : 'No settings saved yet.');
    break;
  }

  default:
    console.log('Use: check <name> | set <name> KEY "value" | defaults <name> | keys <name>');
}
