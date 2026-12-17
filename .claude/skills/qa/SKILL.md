---
name: qa
description: Start a QA audit of a website, Android app or iPhone app project (add a new project, or test an existing one locally, on staging or on production). Asks a few multiple-choice questions, then installs, starts, tests, reports and stops everything. Shortcut - /qa <repo-or-name> [--env local|staging|prod] [--only e2e|code|coverage|android|ios] [--quick] [--keep]
argument-hint: "[repo-or-name] [--env local|staging|prod] [--only e2e|code|coverage|android|ios] [--quick] [--keep]"
---

# /qa — run an audit

Follow CLAUDE.md (plain language, hard rules). Keep the QA informed with short
lines: `Installing…` `Starting the app…` `Checking the code…` `Testing login…` `Done.`

Arguments given: `$ARGUMENTS`

## 0. Get ready (silently)
- `node scripts/platform.js --json` → what this computer can test
  (`caps.android` / `caps.iphone` true = Android / iPhone testing is ready here;
  `caps.iphone` is only ever true on a Mac).
- `node scripts/status.js --quiet` → clears out dead entries.
- `node scripts/devices.js show --json` → which phones the QA has (may be
  `profile: null`). **Don't ask about phones yet**: websites don't need them.
- If `node_modules/` is missing, say "One-time setup first…" and run
  `node scripts/setup-check.js --fix`.

## 1. Ask (skip any question the arguments already answer)
Use AskUserQuestion, short options, recommended first. Ask 1 and 2 together,
then 3 and 4 together.

**Phone app?** Only if the chosen project is `android`, `ios` or `mixed` and
`profile` is null: between 2 and 3, do the **/qa-devices** steps
(`.claude/skills/qa-devices/SKILL.md`), then run
`node scripts/setup-check.js` and show only its ❌ lines. Offer "Fix what you can" /
"I'll do it later" → `node scripts/setup-check.js --fix`. Never ask for Android Studio or
Xcode unless they chose a virtual phone.

1. **Which project?** — every project from `node scripts/project.js list --json`
   (up to 3 most recent) + **"Add a new project"**. (Other is always available.)
2. **Where should I test it?**
   - "On this computer (local)" — only if the project can start locally
     (websites with code only; never for a website added by its address)
   - "Staging" — only if `urls.staging` is set, otherwise offer "Staging (I'll give you the address)".
     For a phone app call it **"A test version"**: one already on the phone
     (Android test version, iPhone TestFlight), an APK, or a simulator build.
   - "Production (look-only)" — explain: "the live site/app: I'll only look, never submit anything".
     On an iPhone simulator, production means a simulator build of the live
     app (the App Store app can't run on a simulator). In guided testing on
     the QA's own phone it's simply the store app.
3. **What should I test?** (multiSelect) — only what `platform.js` says is
   possible AND makes sense for the project type:
   - "The website (click through it)" → e2e (projects with a website)
   - "The Android app (tap through it)" → android — if the project is
     `android`/`mixed` (or has `app_id.android`) and either `caps.android` is true
     or the only thing in `android_status.missing` is a phone and the saved
     answers say they have one (you connect it in step 4a)
   - "The iPhone app on a simulator (automatic)" → ios — only if
     `caps.iphone` is true and the project is `ios`/`mixed` (or has `app_id.ios`)
   - "The iPhone app on my iPhone (I guide, you tap)" → ios-guided — if the
     saved answers say they have an iPhone and the project is a phone app
     (any computer)
   - Android on their own phone is automatic ("The Android app") once it's
     connected; offer "…on my Android phone (I guide, you tap)" → android-guided
     only if they ask or connecting doesn't work.
   - "The code (read it for bugs)" → code (only projects with code)
   - "The project's own automated tests" → coverage (only if `test_command` is set and env is local)
   On Windows/Linux, iPhone means guided testing only: never offer simulators
   (if asked: "Automatic iPhone testing needs a Mac; I can guide you on your
   iPhone instead"). If the project is a
   phone app but the platform isn't ready, say what's missing in one line
   (from `notes`) and offer "/qa-setup" or "Check the code only".
4. **How deep?**
   - "Full audit" (recommended, ~20–40 min)
   - "Quick smoke test" (~5 min: does it load, do the main pages/screens work)
   - "Code review only" (no browser, no phone)

Shortcut flags map directly: `--env`, `--only e2e|code|coverage|android|ios|ios-guided|android-guided` (comma
list allowed), `--quick` = smoke, `--keep` = keep it running afterwards.

## 2. New project (if "Add a new project" or an unknown repo/URL was given)
1. Ask **"What do you want to test?"** →
   - "A website: I'll paste its address" (recommended: no GitHub needed)
   - "A website or app: I have its code address (GitHub/GitLab)"
   - "A phone app: it's on my phone, or I have a file" (no code needed)
   If they already pasted something, skip the question: a normal web address
   (https://shop.com, staging.shop.com/login) is a website; a github.com /
   gitlab.com / bitbucket.org "owner/project" address or one ending in .git is code.
2. **Website address:** ask "Is this the live site customers use, or a test
   copy?" → "A test copy (staging)" / "The live site". Then
   `Checking the website…` → `node scripts/project.js add-site <url> --env staging|prod [--name x]`.
   Say in one line what that means: "Without the code I can click through the
   website, take screenshots and check links, errors and layout. I can't run it
   on this computer or read its code." Ask for the other address too (staging
   or live, "Skip for now") and save it with `add-site <url2> --env … --name <name>`.
   If it says it couldn't open the site: "Does it need a VPN or the office
   network?" → "I'll connect and try again" / "Save it anyway".
3. **Code address:** `Downloading…` → `node scripts/project.js add <url> [--name x] [--branch b]`
   (to add code to a website already added by its address, use `--name <that project>`).
   If it fails:
   - output has `NEEDS: github-sign-in` → say "This project is private, so GitHub
     needs to know it's you. I'll open GitHub's sign-in page; you won't type a
     password here." → "Sign in to GitHub" / "Test the website by its address
     instead". On sign-in: `node scripts/github.js login` → tell them the
     one-time code (it's already copied) and to paste it on the page that
     opened, press Continue, then "Authorize GitHub CLI". Ask them to say when
     done ("Done" / "It didn't work"), then `node scripts/github.js wait` and
     run the `add` again. If `wait` fails, offer to start again (a fresh code).
   - output has `NEEDS: github-access` → "Your GitHub account <login> can't see
     this project." → "I'll ask a developer for access" / "Test the website by
     its address instead". (Developers: add that account with **Read** access.)
   - anything else: relay the 👉 next step.
4. **Phone app without code:** ask only for a short name. The app id is found
   later from the phone (4a) or the build: never ask the QA for one. If they
   paste a Play Store link, the id is the part after `id=`:
   `node scripts/project.js add-app <name> [--android-id com.company.app] [--ios-id com.company.app]`.
5. Explain what was detected in plain words and confirm with AskUserQuestion:
   "It's a Next.js website that starts with `npm run dev`. Is that right?"
   → "Yes, looks right" / "Something's wrong". Also ask for staging and
   production addresses (Other = type it; "Skip for now"). Save with
   `node scripts/project.js set <name> urls.staging <url>` etc. If the prod
   site calls other domains for its API/payments that you can see in the code,
   save them with `set <name> prod_extra_hosts "api.shop.com payments.shop.com"`.
   Ask where test accounts come from and save a note (never a password) in
   `test_accounts_note`. Then `node scripts/project.js confirm <name>`.
6. If it's a monorepo or the start command is unknown, ask which app/folder and
   how to start it (offer "Ask a developer — test staging for now").

## 3. Secrets
- Local website runs: `node scripts/env.js defaults <name>` (fills harmless
  example values), then `node scripts/env.js check <name> --json`.
- For each missing setting, ask **one at a time** in plain words, e.g. "The app
  needs a **Stripe test key** (STRIPE_SECRET_KEY). Do you have it?" — options:
  "I'll paste it" / "Skip it" / "Ask a developer later". If they paste it:
  `node scripts/env.js set <name> KEY "value"`, reply only "Saved." Never repeat the value.
- If many (> 5) are missing, offer: "Paste them all at once" / "One at a time" / "Skip and test staging instead".
- **Test account** (website on staging/prod, or a phone app): if log-in
  journeys matter and `QA_TEST_EMAIL` / `QA_TEST_PASSWORD` are missing, ask for
  them the same way ("Skip — test without logging in" is always an option).

## 4. Prepare
- Make the run folder: `node scripts/run.js new <name> --env <env> --depth <full|smoke|code> [--url <staging/prod url>] [--platforms web,android] --json`
  → remember `dir`. Include `android` or `ios` in `--platforms` when a phone app
  is tested. **One phone system per run**: if both Android and iPhone are
  chosen, make two runs — the first with `web,android` (or just `android`), the
  second with `--platforms ios` — and run sections 4a/4b and 5 for each.
- Look at what we learned last time: `node scripts/retest.js prepare <dir>`
  (on production: after `confirm-prod` in 4p/4a/4b). It copies last time's saved
  tests and issues, so the testers check them again. Tell the QA in one line
  ("I'll also check the 7 issues from last time.").
- **Full audit of a website:** if `node scripts/setup-check.js` shows the Firefox
  and Safari engines as not installed, offer once: "Also test in the engines
  behind Firefox and Safari? It's a one-time download." → "Yes" / "No, skip".
  On yes: `node scripts/setup-check.js --browsers`.
- **Local + website check:**
  - `Installing…` → `node scripts/install.js <name>`
  - `Starting the app…` → `node scripts/start.js <name> --json` → URL.
    It registers itself in `.qa/running.json` before returning.
  - `node scripts/run.js set-url <dir> <url>`
  - If install/start fails: relay the 👉 step and offer "Test staging instead" /
    "Do a code review only" / "Stop here".
- **Staging/prod website:** check the URL answers (`browser_navigate` in the
  web-tester is enough). For prod, remind once: "Production is look-only. I won't submit anything."
- **Android app:** do section 4a. **iPhone app:** do section 4b.

## 4p. Production: look only, or full testing?
Whenever the environment is **prod** (website, phone, or guided), ask once:
**"How should I test the live site/app?"**
- "Look only" (recommended when unsure): pages/screens, layout, errors. No log in on websites.
- "Full testing with a test account": like Apple's App Review login.
If full: explain in 2 lines: "I'll log in and really use it: forms, posting,
deleting. This changes real data on the live system, so use a dedicated test
account, never a real customer's. I will never buy or pay anything." Then ask:
1. **The account**: "Please give me the test account's email/username, then
   the password" (one at a time) → `node scripts/env.js set <name> QA_PROD_EMAIL "…"`
   and `QA_PROD_PASSWORD`. Reply only "Saved." Never repeat them. Ask for any
   extra sign-in step like Apple's review notes ("Is there a code, a PIN or
   2-step login? How do I get past it?"); save codes the same way
   (`QA_PROD_OTP` etc.), and note the rest in `test_accounts_note`.
2. **Paid features**: "Does the app have a subscription or paid features? If
   so, is this account already subscribed?" → "Yes, it's subscribed" / "No paid
   features" / "Not subscribed (I'll skip paid parts)". Note the answer in
   `notes/` for the testers. Never offer to buy one.
3. Confirm: "Full testing on the live <site/app> with this test account, no
   purchases. OK?" → "Yes, go ahead" / "No, look only". On yes:
   `node scripts/run.js confirm-prod <dir> --full` (for phones this replaces the
   confirmation in 4a/4b). Tell them it ends after 8 hours or with /qa-exit.

## 4a. Android: phone and app
1. **Which phone?** `node scripts/android.js devices --json` and
   `node scripts/android.js avds --json`. Ask with AskUserQuestion:
   - each ready device: "<model> (virtual phone)" / "<model> (your phone)"
   - "Start a virtual phone: <AVD name>" (first one, Other = another name)
   - "Connect my Android phone" → follow /qa-devices step 3 (cable or Wi-Fi,
     `node scripts/devices.js watch-android` / `wifi-pair`), then list again.
     If the saved answers say they connect over Wi-Fi and the phone isn't
     listed, say: "Wi-Fi debugging switched off (it does after a restart):
     let's pair again" and do the Wi-Fi steps.
   A device that isn't ready: relay its `problem` text as the next step.
2. Starting a virtual phone: `Starting the virtual phone… (1–3 minutes)` →
   `node scripts/android.js start-emulator <avd> --project <name> --json` → serial.
   (It registers itself; one the QA already had open is reused and never stopped.)
3. `node scripts/run.js set-device <dir> <serial>` — from now on only this
   device is used (a hook blocks the others).
4. **The app:**
   Ask **"Where is the app?"** → "Already on the phone" (recommended) /
   "I have an APK file" (test versions only; recommend it if `builds` has one).
   - **Already on the phone** (test version or live app, no code or file needed):
     1. "Open the app on your phone and leave it on the screen." → "It's open" /
        "It's not installed" (live: install it from the Play Store; test version:
        use the developers' invite link, or an APK).
     2. `node scripts/android.js open-app --device <serial> --json` → confirm:
        "I see **<app id>**, version <x>. Is that the one?" → "Yes" / "No, try again".
     3. Test version with `store: true`: the live app and a test version look the
        same here, so ask "Are you sure this is the **test version**, not the app
        real customers use?" → "Yes, test version" / "It's the live app" /
        "I'm not sure". For the last two make a new run with `--env prod` (and
        set the device again).
     4. `node scripts/android.js use-app <dir> <app id> --device <serial>`.
     5. Ask "Is the app logged in?" → "With a test account" / "Logged out" /
        "With my own account". Own account: say that Claude sees what's on the
        screen and that testing can change things there, and suggest logging out
        first. Go on only if they still want to.
     Its data is never cleared and it's never reinstalled (both are blocked).
   - **APK file (test version):** `node scripts/android.js builds <name> --json`.
     No build → tell the QA where to put it ("Ask the developers for an
     **APK** file and put it in `workspace/<name>/builds/`") and offer "I've
     added it" / "Test production instead" / "Stop here". An `.aab` or `.apks`
     file: explain it's a Play Store upload file and ask for an APK instead.
     Then `Installing the app…` → `node scripts/android.js install <name> --device <serial>`.
   - **Production (the live app):** always "Already on the phone" above.
     Then ask with AskUserQuestion: "On the live app I'll only look around (and
     log in with the test account if you gave one). I won't buy, post, delete or
     change anything. OK?" → "Yes, go ahead" / "No, use a test build instead".
     On yes: `node scripts/run.js confirm-prod <dir>`.
5. `Opening the app…` → `node scripts/android.js launch <app id> --device <serial>`.

## 4b. iPhone: simulator and app (Mac only)
1. **Which simulator?** `node scripts/ios.js devices --json`. Ask with
   AskUserQuestion (up to 3 + Other):
   - "Start <name> (iOS <version>)" for simulators that are off — recommend
     one that's off, so the QA's open simulators stay as they are
   - "<name> (already open)" for running ones
   Real iPhones are not an option (manual testing only).
2. `Starting the iPhone simulator…` →
   `node scripts/ios.js start-simulator <udid> --project <name> --json` → udid.
   (It registers itself; one that was already open is reused and never stopped.
   On some Macs it runs without a window: that's fine.)
3. `node scripts/run.js set-device <dir> <udid>`.
4. **The app** (staging and prod both need a build from the developers):
   `node scripts/ios.js builds <name> --json`. Only `sim-app` builds work.
   No usable build → explain where it goes and what to ask for: "Ask the
   developers for an iPhone **simulator** build (the zipped `.app`), and put it
   in `workspace/<name>/builds/`". An `.ipa` or a real-iPhone build: relay the
   👉 text from `install`. Options: "I've added it" / "Test Android/website
   instead" / "Stop here". Then `Installing the app…` →
   `node scripts/ios.js install <name> --device <udid>`.
   For **prod** (a simulator build of the live app) ask the same confirmation
   as Android 4a step 4, then `node scripts/run.js confirm-prod <dir>`.
5. `Opening the app…` → `node scripts/ios.js launch <name> --device <udid>`.

## 4c. Guided testing (ios-guided / android-guided)
Follow `.claude/skills/qa/guided-testing.md` (in this folder). It uses its own
run folder (`--mode manual`). Do it **after** the automatic checkers have been
started, so they work in the background while the QA taps; if code is on,
wait for the code-auditor's notes first to build a better checklist.

## 5. Audit (subagents)
Pass each agent: project name, run folder `dir`, environment, base URL, depth.
- **code** on → `code-auditor` first (it writes `notes/code-auditor-flows.md`
  that the testers use). Run `coverage-analyst` **in parallel** with it.
- **e2e** on → then `web-tester`. (If code is off, it explores on its own.)
- **android** / **ios** on → `mobile-tester` (pass the platform, device id and
  app id). It can run **in parallel** with the web-tester: they use different
  tools. An Android and an iPhone mobile-tester can also run in parallel
  (different devices and runs).
- Smoke depth: tell agents "quick smoke: top 3 journeys, happy paths only".
- Several projects at once: start each project's code-auditor/coverage-analyst
  in parallel (each has its own port and run folder); run web-testers one after
  another — they share one test browser. One mobile-tester per device.
While they work, relay their short progress lines.

## 5b. Double-check (skip for smoke tests)
When every tester is done:
1. `node scripts/report.js finalize <dir>` → merges the findings and gives them ids.
2. `node scripts/verify.js list <dir>`. If it lists anything: `Double-checking the
   serious issues…` → start **`finding-checker`** (same inputs as the testers). Never
   while a web-tester or mobile-tester is still using the browser or that phone.
   The app must still be running.
Guided testing doesn't need this: a person already saw those issues.

## 6. Report
- `node scripts/report.js finalize <dir>` → merges `parts/`, writes
  findings.json, findings.csv, report.html and refreshes dashboard.html.
- If it warns that a journey has no reason or status, fix the file in `coverage/`
  and run it again.
- Say what was **not** tested and why, in one line. Never call the app "fine" or
  "bug-free": say "I found no issues in what I tested".
- If it was tested before, say what's new, still there and fixed. Only use the
  word "fixed" for issues the report lists as fixed.
- Issues marked "couldn't repeat" aren't counted; "needs a person" means the QA
  should try it by hand: offer to guide them.
- Tell the QA in 3–8 lines: counts by severity, the top 3 issues in one line
  each, and where the report is (give the full path to `report.html` so it
  can be opened; offer to open it with `node scripts/open.js <path>`).

## 7. Clean up
- If full testing was on: say "Full testing on the live <site/app> is now off."
  (`node scripts/stop.js <name>` ends it; with --keep it stays until /qa-exit or 8 hours.)
- Unless the QA said keep it running (`--keep` or asked): `node scripts/stop.js <name>`
  (stops the app and any virtual phone / iPhone simulator Ladybird started for
  this project; ones the QA opened themselves are left alone), then say
  "Stopped the app. Nothing is running now." (use the script's last line).
- If kept: "The app is still running at <url>. Type /qa-exit when you're done."
