---
name: qa
description: Start a QA audit of a website or Android app project (add a new project, or test an existing one locally, on staging or on production). Asks a few multiple-choice questions, then installs, starts, tests, reports and stops everything. Shortcut - /qa <repo-or-name> [--env local|staging|prod] [--only e2e|code|coverage|android] [--quick] [--keep]
argument-hint: "[repo-or-name] [--env local|staging|prod] [--only e2e|code|coverage|android] [--quick] [--keep]"
---

# /qa — run an audit

Follow CLAUDE.md (plain language, hard rules). Keep the QA informed with short
lines: `Installing…` `Starting the app…` `Checking the code…` `Testing login…` `Done.`

Arguments given: `$ARGUMENTS`

## 0. Get ready (silently)
- `node scripts/platform.js --json` → what this computer can test
  (`caps.android` true = Android testing is ready here).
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
     (websites only; not for projects without code)
   - "Staging" — only if `urls.staging` is set, otherwise offer "Staging (I'll give you the address)".
     For an Android app, staging = a test build (APK) from the developers.
   - "Production (look-only)" — explain: "the live site/app: I'll only look, never submit anything"
3. **What should I test?** (multiSelect) — only what `platform.js` says is
   possible AND makes sense for the project type:
   - "The website (click through it)" → e2e (projects with a website)
   - "The Android app (tap through it)" → android — only if `caps.android` is
     true and the project is `android`/`mixed` (or has `app_id.android`)
   - "The code (read it for bugs)" → code (only projects with code)
   - "The project's own automated tests" → coverage (only if `test_command` is set and env is local)
   Never mention iPhones (on Windows/Linux, if the QA asks: "iPhone testing needs
   a Mac"). If the project is a phone app but `caps.android` is false, say what's
   missing in one line and offer "/qa-setup" or "Check the code only".
4. **How deep?**
   - "Full audit" (recommended, ~20–40 min)
   - "Quick smoke test" (~5 min: does it load, do the main pages/screens work)
   - "Code review only" (no browser, no phone)

Shortcut flags map directly: `--env`, `--only e2e|code|coverage|android` (comma
list allowed), `--quick` = smoke, `--keep` = keep it running afterwards.

## 2. New project (if "Add a new project" or an unknown repo/URL was given)
1. Ask "Is there code for it?" → "Yes, here's the GitHub/GitLab address" /
   "No — just the Android app (a build file or the Play Store app)".
2. **With code:** `Downloading…` → `node scripts/project.js add <url> [--name x] [--branch b]`.
   If it fails, relay the 👉 next step.
   **Without code:** ask for a short name and, if known, the Play Store link
   (the app id is the part after `id=`):
   `node scripts/project.js add-app <name> [--android-id com.company.app]`.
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

## 3. Secrets
- Local website runs: `node scripts/env.js defaults <name>` (fills harmless
  example values), then `node scripts/env.js check <name> --json`.
- For each missing setting, ask **one at a time** in plain words, e.g. "The app
  needs a **Stripe test key** (STRIPE_SECRET_KEY). Do you have it?" — options:
  "I'll paste it" / "Skip it" / "Ask a developer later". If they paste it:
  `node scripts/env.js set <name> KEY "value"`, reply only "Saved." Never repeat the value.
- If many (> 5) are missing, offer: "Paste them all at once" / "One at a time" / "Skip and test staging instead".
- **Test account** (website on staging/prod, or the Android app): if log-in
  journeys matter and `QA_TEST_EMAIL` / `QA_TEST_PASSWORD` are missing, ask for
  them the same way ("Skip — test without logging in" is always an option).

## 4. Prepare
- Make the run folder: `node scripts/run.js new <name> --env <env> --depth <full|smoke|code> [--url <staging/prod url>] [--platforms web,android] --json`
  → remember `dir`. Include `android` in `--platforms` when the Android app is tested.
- **Local + website check:**
  - `Installing…` → `node scripts/install.js <name>`
  - `Starting the app…` → `node scripts/start.js <name> --json` → URL.
    It registers itself in `.qa/running.json` before returning.
  - `node scripts/run.js set-url <dir> <url>`
  - If install/start fails: relay the 👉 step and offer "Test staging instead" /
    "Do a code review only" / "Stop here".
- **Staging/prod website:** check the URL answers (`browser_navigate` in the
  web-tester is enough). For prod, remind once: "Production is look-only. I won't submit anything."
- **Android app:** do section 4a.

## 4a. Android: phone and app
1. **Which phone?** `node scripts/android.js devices --json` and
   `node scripts/android.js avds --json`. Ask with AskUserQuestion:
   - each ready device: "<model> (virtual phone)" / "<model> (your phone)"
   - "Start a virtual phone: <AVD name>" (first one, Other = another name)
   - "I'll plug in a phone" → explain in 3 lines: Settings → About phone → tap
     "Build number" 7 times; Settings → Developer options → turn on "USB
     debugging"; plug in and tap "Allow" on the phone. Then check `devices` again.
   A device that isn't ready: relay its `problem` text as the next step.
2. Starting a virtual phone: `Starting the virtual phone… (1–3 minutes)` →
   `node scripts/android.js start-emulator <avd> --project <name> --json` → serial.
   (It registers itself; one the QA already had open is reused and never stopped.)
3. `node scripts/run.js set-device <dir> <serial>` — from now on only this
   device is used (a hook blocks the others).
4. **The app:**
   - **Staging (test build):** `node scripts/android.js builds <name> --json`.
     No build → tell the QA where to put it ("Ask the developers for an
     **APK** file and put it in `workspace/<name>/builds/`") and offer "I've
     added it" / "Test production instead" / "Stop here". An `.aab` or `.apks`
     file: explain it's a Play Store upload file and ask for an APK instead.
     Then `Installing the app…` → `node scripts/android.js install <name> --device <serial>`.
   - **Production (Play Store app):** you need the app id. If
     `app_id.android` is empty, ask for the Play Store link and save
     `node scripts/project.js set <name> app_id.android <id>`. Check
     `node scripts/android.js installed <name> --device <serial>`; if missing, ask
     the QA to install it from the Play Store on that phone ("I've installed it" / "Stop here").
     Then ask with AskUserQuestion: "On the live app I'll only look around (and
     log in with the test account if you gave one). I won't buy, post, delete or
     change anything. OK?" → "Yes, go ahead" / "No, use a test build instead".
     On yes: `node scripts/run.js confirm-prod <dir>`.
5. `Opening the app…` → `node scripts/android.js launch <name> --device <serial>`.

## 5. Audit (subagents)
Pass each agent: project name, run folder `dir`, environment, base URL, depth.
- **code** on → `code-auditor` first (it writes `notes/code-auditor-flows.md`
  that the testers use). Run `coverage-analyst` **in parallel** with it.
- **e2e** on → then `web-tester`. (If code is off, it explores on its own.)
- **android** on → `mobile-tester` (also pass the device serial and app id).
  It can run **in parallel** with the web-tester: they use different tools.
- Smoke depth: tell agents "quick smoke: top 3 journeys, happy paths only".
- Several projects at once: start each project's code-auditor/coverage-analyst
  in parallel (each has its own port and run folder); run web-testers one after
  another — they share one test browser. One mobile-tester per device.
While they work, relay their short progress lines.

## 6. Report
- `node scripts/report.js finalize <dir>` → merges `parts/`, writes
  findings.json, findings.csv, report.html and refreshes dashboard.html.
- Tell the QA in 3–6 lines: counts by severity, the top 3 issues in one line
  each, and where the report is (give the full path to `report.html` so it
  can be opened; offer to open it with `node scripts/open.js <path>`).

## 7. Clean up
- Unless the QA said keep it running (`--keep` or asked): `node scripts/stop.js <name>`
  (stops the app and a virtual phone qa-tool started for this project; phones
  and virtual phones the QA opened themselves are left alone), then say
  "Stopped the app. Nothing is running now." (use the script's last line).
- If kept: "The app is still running at <url>. Type /qa-exit when you're done."
