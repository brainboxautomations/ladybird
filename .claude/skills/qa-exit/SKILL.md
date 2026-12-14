---
name: qa-exit
description: Stop everything Ladybird started (local apps and all their child processes, test browsers, Android emulators, iPhone simulators) and check the ports are free. /qa-exit <project> stops just one project.
argument-hint: "[project]"
---

# /qa-exit

Arguments: `$ARGUMENTS`

- **No argument (stop everything):**
  1. If the test browser was used in this session, call `mcp__playwright__browser_close`
     (ignore errors if it's already closed).
  2. Run `node scripts/stop.js --all`.
- **With a project name:** run `node scripts/stop.js <project>`.
  If the name doesn't match anything, run `node scripts/status.js` and show
  what *is* running.

Report with the script's last line only, e.g.
"Stopped 3 things. Nothing is running now."
Virtual phones and iPhone simulators Ladybird started are shut down; ones the QA
opened themselves are never stopped (say so if the QA asks why one is still open).
If it says a port is still busy, add: "Something else on this computer is using
that port — that's not from Ladybird, so I left it alone."
