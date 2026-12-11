#!/usr/bin/env node
'use strict';
// Guided manual testing (real iPhones, or any phone the QA taps by hand).
// The QA's screenshots arrive in <run>/inbox/; Claude looks at them and
// attaches the useful ones to findings.
//
//   node scripts/manual.js inbox <run> [--open] [--json]   list new pictures (and open the folder)
//   node scripts/manual.js attach <run> <file> <short-name>  move a picture into screenshots/
//                                                            (iPhone HEIC photos become JPG)

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const c = require('./lib/common');
const { resolveRun, rel } = require('./run');

const args = c.parseArgs();
const [action, runRef, fileRef, shortName] = args._;
const IMG = /\.(png|jpe?g|heic|heif|webp|gif)$/i;

function openFolder(dir) {
  const cmd = c.isWindows ? 'explorer' : c.isMac ? 'open' : 'xdg-open';
  spawnSync(cmd, [dir], { windowsHide: true, timeout: 15000 });
}

switch (action) {
  case 'inbox': {
    const dir = resolveRun(runRef);
    const inbox = path.join(dir, 'inbox');
    c.ensureDir(inbox);
    const files = fs
      .readdirSync(inbox)
      .filter((f) => IMG.test(f))
      .map((f) => ({ name: f, path: rel(path.join(inbox, f)), added: fs.statSync(path.join(inbox, f)).mtime.toISOString() }))
      .sort((a, b) => a.added.localeCompare(b.added));
    if (args.open) openFolder(inbox);
    if (args.json) {
      console.log(JSON.stringify({ inbox: rel(inbox), files }, null, 2));
      break;
    }
    console.log(`Screenshot folder: ${inbox}`);
    console.log(files.length ? files.map((f) => `- ${f.name}`).join('\n') : 'No pictures yet.');
    break;
  }

  case 'attach': {
    if (!runRef || !fileRef || !shortName) c.fail('Missing details.', 'Use: node scripts/manual.js attach <run> <file> <short-name>');
    const dir = resolveRun(runRef);
    const inbox = path.join(dir, 'inbox');
    // A bare name means a file in the inbox; otherwise the path the QA gave.
    const src = fs.existsSync(path.join(inbox, fileRef)) ? path.join(inbox, fileRef) : path.resolve(fileRef);
    if (!fs.existsSync(src)) c.fail(`I can't find ${fileRef}.`, `Put the picture in ${inbox} and try again.`);
    if (!IMG.test(src)) c.fail('That is not a picture I can use.', 'Use a screenshot (PNG or JPG).');
    const shots = path.join(dir, 'screenshots');
    c.ensureDir(shots);
    const base = c.safeName(shortName) || 'screenshot';
    let ext = path.extname(src).toLowerCase().replace('.jpeg', '.jpg');
    let dest = path.join(shots, base + ext);
    if (/\.hei[cf]$/.test(ext)) {
      // iPhone photos: convert so every browser can show them in the report.
      dest = path.join(shots, base + '.jpg');
      if (!c.isMac) c.fail('This picture is in Apple\'s HEIC format, which the report can\'t show.', 'On the iPhone take a screenshot (side button + volume up) instead of a photo, or send it as JPG.');
      const r = spawnSync('sips', ['-s', 'format', 'jpeg', src, '--out', dest], { encoding: 'utf8', timeout: 60000 });
      if (r.status !== 0) c.fail('I could not convert the picture.', 'Send it as PNG or JPG instead.');
    } else {
      fs.copyFileSync(src, dest);
    }
    // Pictures from the inbox are moved (so the inbox shows only new ones).
    if (src.startsWith(inbox)) fs.rmSync(src, { force: true });
    console.log(`Attached ${path.relative(dir, dest).replace(/\\/g, '/')}`);
    break;
  }

  default:
    console.log('Use: inbox <run> [--open] | attach <run> <file> <short-name>');
}
