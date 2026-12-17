# Ladybird

Connect your phone, tell Claude what to test, and get an honest answer:
**Does it work? Is it easy? How do similar apps do it?**

**Guide:** https://brainboxautomations.github.io/ladybird/ · **[Sample report](https://brainboxautomations.github.io/ladybird/sample-report.html)**

It works in the Claude desktop app (the Code tab). You don't need the app's code, Android Studio or a simulator.

## What you need

| | |
|---|---|
| Claude desktop app | on a Mac or Windows computer |
| [Node](https://nodejs.org) 18 or newer | a free tool Ladybird runs on |
| **Android phone** | a cable, or the same Wi-Fi. Works on Mac and Windows |
| **iPhone** | Claude can tap on it from a Mac with an Apple chip and macOS 15 or newer. On other computers Claude guides you and you tap |

## Install (no terminal)

1. Install the [Claude desktop app](https://claude.ai/download) and sign in.
2. Install [Node](https://nodejs.org): the **LTS** version, with the default options.
3. Download **[ladybird.zip](https://brainboxautomations.github.io/ladybird/download/ladybird.zip)**. Don't unzip it.
4. In Claude: **Plugins → Add → Upload plugin**, and choose the zip.
5. Close Claude completely and open it again.

The [guide](https://brainboxautomations.github.io/ladybird/get-started.html) has the same steps for Mac and Windows, and help if something goes wrong.

<details><summary>For developers: from the terminal</summary>

```
claude plugin marketplace add <folder with the unzipped plugin>
claude plugin install ladybird@yarkhan706
```
</details>

## Your first test

1. Click **`</>`** at the top left of Claude and start a new session in any folder.
2. Connect your phone and open your app.
3. Say: **"Test my app, my phone is connected."**

## Where it works

| | Advice (ease of use, similar apps) | Seeing and tapping your phone |
|---|---|---|
| Claude desktop app, Code tab (`</>`) | yes | yes |
| Cowork, running on your own computer | yes | should work, not tried yet |
| Normal chat | yes, from screenshots you send | no |
| claude.ai website and the phone app | yes, from screenshots you send | no |

## Use

Just say it:

- "Test my app. My phone is connected."
- "Is our sign-up too complicated?"
- "How do other apps do this feature?"
- "What do people complain about in apps like ours?"
- "Compare it with this other app on my phone."
- "Is it fixed?"

Claude helps you connect the phone, works out who the app is for, chooses what to check, and gets a second opinion on what it found. Then it makes a report you can send to anyone. It remembers your app for next time. Reports are in the `Ladybird` folder in your home folder.

## What it never does

- Buy or pay for anything.
- Look at or tap in other Android apps while it tests yours, except one you agree to compare with (look-only). (On an iPhone it can't tell for certain which app is open, so stay near.)
- Remove your app or clear its data.
- Change things in a live app, unless you agree and give it a test account.

Screenshots of the tested app go to Claude, as with any picture you share in a chat. Use a test account, not your own.

## Good to know

On iPhones it uses [mirroir-mcp](https://mirroir.dev) (open source, Apache-2.0), downloaded only after you say yes.

## In this repository

- `docs/`: the guide website, with the plugin to download in `docs/download/`. Published with GitHub Pages (main, `/docs`).
- Everything else is the first Ladybird: a folder with `/qa` commands, simulators and code checks. How to use it: [OLD-VERSION.md](OLD-VERSION.md).

Made by Asfand Yar Khan ([@yarkhan706](https://github.com/yarkhan706)).
