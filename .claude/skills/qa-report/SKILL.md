---
name: qa-report
description: Rebuild findings.csv and report.html for a chosen audit run from its findings.json, and refresh dashboard.html. Use after editing findings, or to reopen an old report.
argument-hint: "[project] [run-folder]"
---

# /qa-report

Arguments: `$ARGUMENTS`

1. Pick the project: from the argument, or ask with AskUserQuestion using
   `node scripts/project.js list --json` (only projects that have results).
2. Pick the run: `node scripts/run.js list <project>`. Ask which one
   (newest first, recommended), showing date, place and issue count.
3. If the chosen run has no `findings.json` but has a `parts/` folder (an audit
   that stopped half-way), run `node scripts/report.js finalize <project>/<run>`.
   Otherwise run `node scripts/report.js build <project>/<run>`.
4. Relay the summary line and give the full path to `report.html` and
   `dashboard.html`; offer to open the report with `node scripts/open.js <file>`.

If the QA asks to change a finding (severity, wording, remove a false alarm),
edit `findings.json` in that run folder, then run `node scripts/report.js build`
again. Never edit report.html or findings.csv directly — they are rebuilt.
