---
name: qa-setup
description: Check that this computer has everything Ladybird needs (Node, Git, the test browser, and phone tools when available) and fix what can be fixed automatically. Prints a simple ✅ ready / ❌ missing checklist.
---

# /qa-setup

1. Say "Checking this computer…" and run `node scripts/setup-check.js`.
   (If even `node` is missing, the command fails: tell the QA to install the
   LTS version from https://nodejs.org, then close and reopen the Claude app.)
2. Show the checklist **as printed** (it already uses ✅ / ❌ and 👉 steps).
3. If anything ❌ can be fixed automatically (Ladybird helpers, test browser, phone connection tool), ask:
   "Want me to fix what I can?" → "Yes, fix it" / "Not now".
   On yes: `Installing…` then `node scripts/setup-check.js --fix` and show the new checklist.
4. For things only the QA can install (Node, Git, Java, Maestro; Android Studio or Xcode only for virtual phones), give
   the exact 👉 steps from the checklist, one per line, nothing more.
5. Finish with one line: "All set — type /qa to start." or
   "Fix the ❌ items above, then run /qa-setup again."

The checklist only lists phone tools for the phones saved by /qa-devices. If it
lists none, don't bring them up: never suggest Android Studio or Xcode to
someone testing websites or using their own phone.

Never mention phone tools the computer can't use (no iPhone talk on
Windows/Linux except "iPhone testing needs a Mac").
