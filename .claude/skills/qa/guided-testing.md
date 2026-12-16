# Guided testing (the QA taps on their own phone, you guide)

Used for real iPhones (they can't be automated), and for any phone when the QA
prefers it. You run this yourself in the main conversation (not a subagent):
it needs the QA's answers step by step.

## Set up
- Run folder: `node scripts/run.js new <name> --env <staging|prod> --depth <full|smoke> --platforms <ios|android> --mode manual --json`,
  then (after `confirm-prod` on prod) `node scripts/retest.js prepare <dir>`.
- **Prod** (the store app): ask "Look only, or full testing with a test
  account?" as in SKILL.md 4p. Look only: "we only look around (and log in with
  the test account if you have one), no posting, deleting or changing settings"
  → `node scripts/run.js confirm-prod <dir>`. Full: the QA logs in with the
  test account and does everything for real → `confirm-prod <dir> --full`.
  **Either way never include buying, paying, subscribing or upgrading steps**:
  paid features only with an account that's already subscribed.
- **Staging**: the QA needs the test build on their phone (iPhone: usually
  TestFlight; Android: the APK). If they don't have it: "Ask the developers to
  invite you to the TestFlight build" (iPhone) and offer "Test production
  instead" / "Stop here".
- Screenshots: `node scripts/manual.js inbox <dir> --open` opens the folder
  where screenshots go. Explain once how to get them there:
  - iPhone → Mac: take the screenshot (side button + volume up), then share it
    with **AirDrop** to this Mac and drag it into the folder.
  - iPhone → Windows: open the photo on the iPhone → Share → Mail/OneDrive/
    WhatsApp to yourself, save it, drag it into the folder. Or plug in the cable
    and copy it from "Apple iPhone → Internal Storage → DCIM" in File Explorer.
  - Android: plug in the cable ("File transfer" mode) and copy from
    Pictures/Screenshots, or share it to yourself.
  They can also just describe what they see if a screenshot is hard.

## Make the checklist
From `notes/code-auditor-flows.md` if the code was read, otherwise ask the QA
2 short questions: "What is the app for?" and "What are the 3 most important
things people do in it?". Build steps for those journeys:
- smoke: 6–10 steps (open the app, the 3 main journeys, happy path)
- full: 15–30 steps (also empty fields, wrong formats, long text, going back,
  leaving the app and coming back, rotating the phone, slow/no internet on
  staging only)
On prod (look only) never include risky steps (anything from
`scripts/lib/risky.js` `RISKY_MOBILE`: buy, pay, delete, post, send, share,
invite, follow, like, rate, report, change settings, allow permissions).
Logging in with the test account is fine. With full testing, everything is
fine except `PURCHASE` steps (buy, pay, subscribe, upgrade, trials).

Tell the QA the plan in one line ("12 short steps, about 15 minutes").

## Walk through it
For each step use AskUserQuestion, one step at a time:
- question: "Step 3 of 12: Tap **Log in** without typing an email. What happens?"
  (say what to do and what *should* happen in plain words)
- options: "As expected" / "Something's wrong" / "I couldn't do this step"
- "Something's wrong" → ask them to describe it in a sentence (Other is fine)
  and, if useful, take a screenshot. Then check the inbox
  (`node scripts/manual.js inbox <dir> --json`), look at new pictures with the
  Read tool, and attach the right one:
  `node scripts/manual.js attach <dir> <file> <short-name>` → use the printed
  `screenshots/...` path in the finding.
- "Couldn't do this step" → note why (e.g. button missing = possible finding;
  no test account = skip related steps).
Every 5 steps give a one-line progress update. Offer "Take a break" anywhere:
progress is in the notes file, so you can pick up later.

## Write it up
- Findings → `<dir>/parts/qa-manual.json` (schema in CLAUDE.md) with
  `found_by: "qa-manual"`, `platform: "ios"` or `"android"`,
  `file_or_url: "<app name> · <screen>"`, `line: null`, steps exactly as the QA
  did them, `actual` in the QA's words (tidied). Only what the QA actually saw:
  never guess.
- Notes → `<dir>/notes/qa-manual.md`: phone model and iOS/Android version (ask
  once: Settings → General → About on iPhone), app version if shown, and the
  checklist as a list with ✅ / ❌ / ⏭️ per step.
- Journeys → `<dir>/coverage/qa-manual.json`: every journey on the checklist as
  `{ "journey", "platform", "status": "tested|partly|skipped", "reason", "checked": [] }`
  (`reason` is needed for partly and skipped, e.g. "The QA had no test account").
- Tested before? `node scripts/retest.js list <dir>` shows last time's issues: put
  them on the checklist and save what the QA saw with
  `node scripts/retest.js set <dir> <P-id> fixed|still-there --note "…"`.
- Then the usual report step: `node scripts/report.js finalize <dir>`.
