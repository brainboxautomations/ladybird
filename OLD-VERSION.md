# Ladybird

*A guide and toolkit for QA testers.*

**Guide website:** https://brainboxautomations.github.io/ladybird/

Test websites, Android apps and iPhone apps by chatting with Claude. You don't need
to write or change any code.

You pick a project, say where to test it, and Claude:
downloads it → starts it → reads the code → clicks through it in a test
browser (or taps through the app on a phone) → writes a report with
screenshots → stops everything again.

---

## 1. One-time setup (about 15 minutes)

You need three things on your computer:

| What | Where to get it |
|---|---|
| **Claude desktop app** | https://claude.ai/download, then sign in |
| **Node.js** (runs the helpers) | https://nodejs.org: download the **LTS** version and install with the default options |
| **Git** (downloads projects) | **Mac:** open the Terminal app, type `xcode-select --install`, press Enter, and follow the pop-up. **Windows:** https://git-scm.com/download/win, default options |

Then:

1. Get the `ladybird` folder onto your computer: on
   https://github.com/brainboxautomations/ladybird click **Code → Download ZIP**,
   then unzip it, for example into your Documents folder. (It unzips as
   `ladybird-main`; you can rename it to `ladybird` or leave it.)
2. Open the Claude app, go to **Code**, and choose the `ladybird` folder.
3. Type **`/qa-setup`** and press Enter. Claude checks everything and shows a
   list:
   - ✅ means ready
   - ❌ means missing. Claude tells you exactly what to do, or offers to fix it for you.

Claude may ask your permission before it runs some commands. For the helpers
in this folder that's safe: choose **Allow**.

### For phone apps (optional)

Type **`/qa-devices`** and pick the phone you have. Then **`/qa-setup`** lists
only what that phone needs:

| You have | What it needs |
|---|---|
| **An Android phone** (easiest) | A cable or Wi-Fi. Claude downloads the small connection tool for you. You install two free tools: **Java 17** (https://adoptium.net) and **Maestro** (taps through the app; **Mac:** in the Terminal app: `curl -fsSL "https://get.maestro.mobile.dev" \| bash`, **Windows:** see https://docs.maestro.dev). |
| **An iPhone** | Nothing. You tap, Claude guides you and writes the report. Works with TestFlight and App Store apps. |
| **No Android phone** | **Android Studio** for a virtual phone: https://developer.android.com/studio. Install, open it once and let it finish setting up. Then **Device Manager → +** → pick a phone (e.g. Pixel) → Next → Finish. Plus Java 17 and Maestro, as above. |

You don't need the app's code. On Android, open the app that's already on your
phone (store app or test version) and Claude tests it: no build file needed.

### For iPhone simulators (Mac only, optional, large install)

| What | Where to get it |
|---|---|
| **Xcode** (gives the iPhone simulators) | Mac App Store. It's large, so allow an hour. Open it once, agree to the license, and when it offers iOS, click **Get**. |
| **Java 17** and **Maestro** | Same as for Android above. |

iPhone apps are tested on a **simulator** (a virtual iPhone on your Mac).
On a real iPhone, you tap and Claude guides you: that works on Windows too and
needs no setup. Only the automatic simulator testing needs a Mac.

> **No GitHub access? No problem.** To test a website you only need its
> address: paste it, and Claude clicks through it like a visitor.
>
> **Private GitHub projects:** if you do have access, Claude opens GitHub's
> sign-in page for you. You paste a one-time code there and click
> *Authorize*: no password is typed in the chat. If your account can't see the
> project, ask a developer to add you with **Read** access.

---

## 2. Testing something

Type **`/qa`** and answer the questions. You click on the answers.

The first time you test a phone app, Claude also asks **which phones you have** (an Android
phone, an iPhone, or none) and helps you connect them. It remembers your
answers and only offers what you can really test. To change them later (new
phone, new computer), type **`/qa-devices`**.

### Connecting your phone
- **Android phone, with a cable:** Claude walks you through turning on
  *Developer options* and *USB debugging* (tap *Build number* 7 times), then
  tells you when it can see your phone ✅.
- **Android phone, over Wi‑Fi** (Android 11+, no cable): on the phone open
  *Developer options → Wireless debugging → Pair device with pairing code*
  and type the address and the 6-digit code into the chat. After the phone
  restarts you pair again; it takes a minute.
- **iPhone:** a real iPhone can't be controlled automatically. Instead
  Claude **guides you**: it tells you what to tap, you say what happened and
  send screenshots, and Claude writes the report. This works on Windows too.
  On a Mac, iPhone apps can also be tested automatically on a simulator.

1. **Which project?** Pick one, or choose *Add a new project* and paste
   **the website's address** (easiest), or its GitHub/GitLab address if you
   have code access. For a phone app, choose *A phone app*: it can already be on
   your phone, no code needed. Without code, Claude can't run the site on your
   computer or read its code, but it can test everything a visitor can.
2. **Where?**
   - *On this computer (local)*: Claude runs the project itself.
   - *Staging*: the test version of the site that developers share.
   - *Production*: the live site/app real customers use. By default Claude
     **only looks**. If you give it a **dedicated test account** (like the
     demo login Apple asks for in App Review), you can choose **full testing**:
     Claude logs in and really uses it. It **never buys or pays**: for paid
     features, give an account that is already subscribed.
3. **What?** Click through the website, tap through the Android or iPhone
   app, read the code for bugs, and/or run the project's own automated tests.
4. **How deep?** Full audit (20–40 min), quick smoke test (about 5 min), or
   code review only.

While it works you'll see short updates like *Installing… Starting the app…
Testing login… Done.*

When it finishes, Claude tells you how many issues it found and where the
report is.

**Shortcut for later:** `/qa shop --env staging --quick`

### Adding a new project
The first time, Claude works out what kind of project it is and checks the
details with you in plain words (for example "It's a Next.js website.
Is that right?"). It also asks for the staging and production addresses.

If the project needs secret settings (API keys and similar), Claude asks
for them **one at a time**. Ask the project's developers for them. Claude
saves them on your computer only and never shows them again.

### Testing an Android app
- **Which phone?** Claude lists the phones and virtual phones it can see.
  It can start a virtual phone for you (1–3 minutes), or you plug in a real
  phone: Settings → About phone → tap *Build number* 7 times, then
  Settings → Developer options → turn on *USB debugging*, plug it in and tap
  *Allow* on the phone. Claude only uses the phone you pick.
- **The app is already on the phone?** Just open it. Claude sees which app it
  is and asks you to confirm: no code, no files. It never removes the app or
  clears its data. Log in with a test account, not your own.
- **Not on the phone yet?** Real app: install it from the Play Store. Test
  version: use the developers' invite link, or ask for an **APK** file (not an
  AAB: that's only for uploading to the Play Store) and put it in
  `workspace/<project>/builds/`. Claude installs it.
- **Staging** = a test version. **Production** = the real app from the store.
  Claude asks you to confirm first, then only looks around (and logs in with
  the test account if you gave one). It never buys, posts, deletes or
  changes settings.

### Testing an iPhone app on a simulator (Mac only)
- **Which simulator?** Claude lists the iPhone simulators on your Mac and
  starts one (under a minute). On some Macs it runs without a window: that's
  normal, screenshots still show everything. Simulators you already had open
  are never closed.
- **The app:** ask the developers for an iPhone **simulator build** (a zipped
  `.app` file). An `.ipa` file is for real iPhones and won't work. Put it in
  `workspace/<project>/builds/`.
- **Production:** the App Store app can't run on a simulator, so production
  means a simulator build of the live app from the developers. Same rules as
  Android: Claude asks first, then only looks around.
- If an app is on both Android and iPhone, Claude tests them one after the
  other and you get one report for each.

### Guided testing (your own phone)
Claude gives you short steps one at a time ("Step 3 of 12: tap Log in
without an email. What happens?") and you answer *As expected*, *Something's
wrong* or *I couldn't do this step*. When something's wrong, take a
screenshot and put it in the folder Claude opens for you:
- iPhone → Mac: AirDrop it to the Mac, drag it into the folder.
- iPhone → Windows: send it to yourself (Mail, OneDrive, WhatsApp), save it, drag it in.
- Android: copy it over the cable (Pictures → Screenshots) or send it to yourself.

You can take a break any time; Claude picks up where you left off.

---

## 3. The report

Each run creates a **report.html** you can open in any browser, even offline:

- a summary of how many issues were found at each severity: critical, high, medium, low
- filters by severity, category and platform
- serious issues are tried twice: *Confirmed*, *Couldn't repeat* or *Needs a person*
- what was tested, what wasn't, and why
- if you tested it before: what's new, still there and fixed
- each issue with steps to reproduce, expected vs actual, and a screenshot
- for apps, which phone flows passed or failed
- a **Copy as ticket** button. Paste the result straight into Jira, Linear and similar tools.
- a **Download CSV** button for Excel or Google Sheets

**dashboard.html** in the `ladybird` folder lists every project and its
latest reports.

To rebuild a report after you've asked Claude to change something (for
example "mark F003 as low" or "remove F007, it's not a bug"), type
**`/qa-report`**.

---

## 4. Other commands (and stopping things)

| Command | What it does |
|---|---|
| `/qa-devices` | Change which phones you have and connect them |
| `/qa-practice` | Measure how good Ladybird is, on a practice shop with 20 planted bugs |
| `/qa-status` | Shows what's running right now |
| `/qa-exit` | Stops **everything** Ladybird started (virtual phones you opened yourself are left alone) |
| `/qa-exit shop` | Stops just one project |

Claude stops the app automatically at the end of each `/qa` unless you said
"keep it running". When you close Claude, everything is stopped too. If
something was left over (for example after a crash), Claude tells you the
next time you open it.

---

## 5. Safety rules (built in)

- **The projects you test are never changed.** Claude can read their code
  but can't edit, delete, commit or push anything.
- **Production is look-only unless you choose full testing.** By default,
  submitting forms, logging in, buying, paying, deleting, signing up and
  uploading are blocked on production addresses, both in the chat and inside
  the test browser itself. With **full testing** (you agree, and give a
  dedicated test account) Claude may log in, fill forms, post and delete for
  that project, for up to 8 hours (it ends with /qa-exit). **Buying, paying,
  subscribing and typing card details stay blocked, always.**
- **Phones:** Claude only uses the phone you picked, never uninstalls apps
  or clears data, and on the live app only looks around after you've said OK.
- **Secrets stay secret.** They're stored in `workspace/<project>/.env.qa`
  on your computer only. They're never shown in the chat or uploaded.

---

## 6. When something goes wrong

Every error message ends with a 👉 telling you what to do next. Common ones:

| Message | What to do |
|---|---|
| *I could not download the project* | Check the address. Private GitHub project: let Claude open the GitHub sign-in. Still no access: ask a developer for Read access, or test the website by its address. |
| *The app needs a database…* | Test **staging** instead, or ask a developer how to run it locally. |
| *A setting is missing* | Ask Claude to "check the project's settings" and get the value from a developer. |
| *Port … is busy* | Type `/qa-exit`, then try again. |
| *…is a Play Store upload file (AAB)* | Ask the developers for an **APK** instead. |
| *The virtual phone did not start* | Open Android Studio → Device Manager and start it there once to see what's wrong. |
| *Pairing did not work* (Wi‑Fi) | Phone and computer on the same Wi‑Fi (not a guest network), open the pairing pop-up again (the code changes), try once more. |
| *I could not see your phone* (cable) | Use a cable that carries data, check USB debugging is on, tap Allow on the phone. On Windows some phones need their USB driver. |
| *…is a build for real iPhones (.ipa)* | Ask the developers for an iPhone **simulator** build (zipped `.app`). |
| *The device is too busy to answer* | A new virtual phone keeps setting itself up for a few minutes. Wait 2–3 minutes and try again. |
| *Tap "Allow" on the "Allow USB debugging?" pop-up* | Unlock the phone and tap Allow (tick "Always allow"). |
| Anything else | Copy the message to a developer, or try staging instead. |

---

## For developers maintaining Ladybird

- Guide website: `docs/` (8 linked pages sharing `docs/assets/`: styles, script, search list, fonts and logos; nothing loaded from other websites). Publish it with GitHub Pages: **Settings → Pages → Deploy from a branch → main, `/docs`**. Keep it in step with this README when features change.
- Rules and tone for Claude: `CLAUDE.md`.
- Slash commands: `.claude/skills/*/SKILL.md`. Checkers (subagents): `.claude/agents/*.md`.
- Hooks (`.claude/hooks/`):
  - `prod-guard.js` blocks risky browser actions and `curl` writes on production; for phones it
    blocks Maestro Cloud, raw `maestro test`, risky `adb` commands and wiping/deleting/shutting down
    simulators (`simctl`), locks flows to the chosen
    device, and on production lets only flows that pass `scripts/lib/flow-guard.js` run (after the QA confirmed).
  - Full testing on production: `run.js confirm-prod <run> --full` writes a grant to
    `.qa/prod-access.json` (`scripts/lib/prod-access.js`, 8 hours, removed by `stop.js` and at session end).
    With a grant, the guards allow everything except purchases (`PURCHASE`, `PAYMENT_FIELD`,
    `isPaymentRequest` in `scripts/lib/risky.js`).
  - `app-guard.js` keeps `workspace/*/app` read-only and secrets hidden.
  - `session-start.js` warns about leftovers. `session-end.js` stops everything.
- GitHub sign-in: `scripts/github.js` + `scripts/lib/github.js`. Uses `gh` if installed, else downloads a private copy to `.qa/tools/gh` (checksum verified). Login is the browser device flow; the token stays in gh's own store. Ladybird passes it to its own `git clone`/`fetch` with `-c credential.https://github.com.helper=…` and never changes the QA's Git config.
- Websites without code: `project.js add-site <url>` saves a `web` project with no repo (click-through only; local runs are refused).
- Network guard: `scripts/lib/net-guard.js` blocks POST/PUT/PATCH/DELETE to
  production hosts (and from production pages). It's installed in the Playwright
  MCP browser (`scripts/lib/mcp-init-page.js` via `scripts/config/playwright-mcp.json`)
  and in generated tests (`scripts/lib/qa-fixture.js`). If the init page fails to
  load, the MCP browser refuses to open pages, so it fails closed.
- Helpers in `scripts/` are plain Node with one dependency (`yaml`) and work on Windows and macOS.
- Live state: `.qa/running.json`. Logs: `.qa/logs/`. Both are git-ignored, as are `workspace/` and `dashboard.html`.
- Phones: `scripts/platform.js` → `FEATURES` turns Android and iPhone (Mac only) on.
  Android helpers: `scripts/android.js` (devices, virtual phones, install, launch, screenshot),
  `scripts/run-flows.js` (runs Maestro flows, writes `mobile-summary.json`), iPhone helpers:
  `scripts/ios.js` + `scripts/lib/ios.js` (`xcrun simctl`; never erases/deletes simulators), Maestro MCP via
  `scripts/mcp/maestro-mcp.js`. The current phone test lives in `.qa/mobile-session.json`.
  Risky button words: `scripts/lib/risky.js`.
