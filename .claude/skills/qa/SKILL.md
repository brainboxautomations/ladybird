---
name: qa
description: Start a QA audit of a website project (add a new project, or test an existing one locally, on staging or on production). Asks a few multiple-choice questions, then installs, starts, tests, reports and stops everything. Shortcut - /qa <repo-or-name> [--env local|staging|prod] [--only e2e|code|coverage] [--quick] [--keep]
argument-hint: "[repo-or-name] [--env local|staging|prod] [--only e2e|code|coverage] [--quick] [--keep]"
---

# /qa — run an audit

Follow CLAUDE.md (plain language, hard rules). Keep the QA informed with short
lines: `Installing…` `Starting the app…` `Checking the code…` `Testing login…` `Done.`

Arguments given: `$ARGUMENTS`

## 0. Get ready (silently)
- `node scripts/platform.js --json` → what this computer can test.
- `node scripts/status.js --quiet` → clears out dead entries.
- If `node_modules/` is missing, say "One-time setup first…" and run
  `node scripts/setup-check.js --fix`.

## 1. Ask (skip any question the arguments already answer)
Use AskUserQuestion, short options, recommended first. Ask 1 and 2 together,
then 3 and 4 together.

1. **Which project?** — every project from `node scripts/project.js list --json`
   (up to 3 most recent) + **"Add a new project"**. (Other is always available.)
2. **Where should I test it?**
   - "On this computer (local)" — only if the project can start locally
   - "Staging" — only if `urls.staging` is set, otherwise offer "Staging (I'll give you the address)"
   - "Production (look-only)" — explain: "the live site: I'll only look, never submit anything"
3. **What should I test?** (multiSelect) — only what `platform.js` says is
   possible AND makes sense for the project type:
   - "The website (click through it)" → e2e
   - "The code (read it for bugs)" → code (not offered for prod-only projects without code)
   - "The project's own automated tests" → coverage (only if `test_command` is set and env is local)
   Never mention Android/iPhone unless `platform.js` says they are available
   (on Windows/Linux, if the QA asks about iPhones: "iPhone testing needs a Mac").
4. **How deep?**
   - "Full audit" (recommended, ~20–40 min)
   - "Quick smoke test" (~5 min: does it load, do the main pages work)
   - "Code review only" (no browser)

Shortcut flags map directly: `--env`, `--only e2e|code|coverage` (comma list
allowed), `--quick` = smoke, `--keep` = keep it running afterwards.

## 2. New project (if "Add a new project" or an unknown repo/URL was given)
1. Ask for the git address if not given ("Paste the project's GitHub/GitLab address").
2. `Downloading…` → `node scripts/project.js add <url> [--name x] [--branch b]`.
   If it fails, relay the 👉 next step.
3. Explain what was detected in plain words and confirm with AskUserQuestion:
   "It's a Next.js website that starts with `npm run dev`. Is that right?"
   → "Yes, looks right" / "Something's wrong". Also ask for staging and
   production addresses (Other = type it; "Skip for now"). Save with
   `node scripts/project.js set <name> urls.staging <url>` etc. If the prod
   site calls other domains for its API/payments that you can see in the code,
   save them with `set <name> prod_extra_hosts "api.shop.com payments.shop.com"`.
   Ask where test accounts come from and save a note (never a password) in
   `test_accounts_note`. Then `node scripts/project.js confirm <name>`.
4. If it's a monorepo or the start command is unknown, ask which app/folder and
   how to start it (offer "Ask a developer — test staging for now").

## 3. Secrets (local runs only)
- `node scripts/env.js defaults <name>` (fills harmless example values).
- `node scripts/env.js check <name> --json`. For each missing setting, ask
  **one at a time** in plain words, e.g. "The app needs a **Stripe test key**
  (STRIPE_SECRET_KEY). Do you have it?" — options: "I'll paste it" / "Skip it" /
  "Ask a developer later". If they paste it: `node scripts/env.js set <name> KEY "value"`,
  reply only "Saved." Never repeat the value.
- If many (> 5) are missing, offer: "Paste them all at once" / "One at a time" / "Skip and test staging instead".

## 4. Prepare
- Make the run folder: `node scripts/run.js new <name> --env <env> --depth <full|smoke|code> [--url <staging/prod url>] --json` → remember `dir`.
- **Local + website check:**
  - `Installing…` → `node scripts/install.js <name>`
  - `Starting the app…` → `node scripts/start.js <name> --json` → URL.
    It registers itself in `.qa/running.json` before returning.
  - `node scripts/run.js set-url <dir> <url>`
  - If install/start fails: relay the 👉 step and offer "Test staging instead" /
    "Do a code review only" / "Stop here".
- **Staging/prod:** check the URL answers (`browser_navigate` in the web-tester is
  enough). For prod, remind once: "Production is look-only. I won't submit anything."

## 5. Audit (subagents)
Pass each agent: project name, run folder `dir`, environment, base URL, depth.
- **code** on → `code-auditor` first (it writes `notes/code-auditor-flows.md`
  that the web-tester uses). Run `coverage-analyst` **in parallel** with it.
- **e2e** on → then `web-tester`. (If code is off, the web-tester explores on its own.)
- Smoke depth: tell agents "quick smoke: top 3 journeys, happy paths only".
- Several projects at once: start each project's code-auditor/coverage-analyst
  in parallel (each has its own port and run folder); run web-testers one after
  another — they share one test browser.
While they work, relay their short progress lines.

## 6. Report
- `node scripts/report.js finalize <dir>` → merges `parts/`, writes
  findings.json, findings.csv, report.html and refreshes dashboard.html.
- Tell the QA in 3–6 lines: counts by severity, the top 3 issues in one line
  each, and where the report is (give the full path to `report.html` so it
  can be opened; offer to open it with `node scripts/open.js <path>`).

## 7. Clean up
- Unless the QA said keep it running (`--keep` or asked): `node scripts/stop.js <name>`,
  then say "Stopped the app. Nothing is running now." (use the script's last line).
- If kept: "The app is still running at <url>. Type /qa-exit when you're done."
