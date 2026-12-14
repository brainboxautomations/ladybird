---
name: qa-status
description: Show what Ladybird has running right now (apps, emulators, simulators, test runs) with their addresses and start times. Cleans up entries that already stopped.
---

# /qa-status

1. Run `node scripts/status.js`. It checks each process/port is really alive and
   removes dead entries itself.
2. Show its table as-is (project, what's running, address, started at) and its
   last line. Don't add technical detail (no PIDs).
3. If something is running, end with: "Type /qa-exit to stop everything, or
   /qa-exit <project> to stop one."
