---
name: qa-devices
description: Ask the QA which phones they have (Android, iPhone) and help them connect an Android phone by cable or Wi-Fi. Saves the answers so /qa only offers what they can really test. Runs automatically on the first /qa; type /qa-devices again after getting a new phone or computer.
---

# /qa-devices: what can you test with?

Follow CLAUDE.md (plain, friendly, short). Never ask about the computer: it is
detected. Use AskUserQuestion, recommended option first.

## 1. Look first (silently)
- `node scripts/platform.js --json` → `os`, `android`, `iphone` (simulators ready).
- `node scripts/devices.js show --json` → answers saved before (if any).

Say one line about the computer, e.g. "You're on a Mac, so I can test websites,
Android and iPhone apps here." On Windows/Linux: "You're on Windows: I can test
websites and Android apps here. For iPhones I can guide you while you tap."

## 2. Ask
**Which phones do you have for testing?** (multiSelect)
- "An Android phone"
- "An iPhone"
- "None: use virtual phones only" (on Windows/Linux: "None: use a virtual Android phone")

If "An iPhone" is chosen, explain in 2–3 lines:
- "I can't control a real iPhone myself (Apple doesn't allow it without developer
  setup). Instead I'll **guide you**: I tell you what to tap, you tell me what
  happened and send screenshots, and I write the report."
- On a Mac add: "I can also test iPhone apps fully automatically on a
  **simulator** (a virtual iPhone on this Mac) if the developers give you a
  simulator build."

Save: `node scripts/devices.js save --android-phone yes|no --iphone yes|no`
(add `--virtual-android no` / `--iphone-simulator no` only if the QA says they
don't want virtual phones).

## 3. Connect the Android phone (if they have one)
Ask: **How do you want to connect it?**
- "With a USB cable" (recommended: most reliable)
- "Over Wi-Fi (no cable, Android 11 or newer)"
- "Later": stop here; it's saved.

First, the same for both (send as a short numbered list, then ask "Done?"
with "Done" / "I'm stuck"):
1. On the phone: **Settings → About phone** → tap **Build number** 7 times
   (it says "You are now a developer"). On Samsung: Settings → About phone →
   Software information → Build number.
2. Go back to **Settings → System → Developer options** (Samsung: Settings →
   Developer options).

**USB cable:**
3. Turn on **USB debugging**.
4. Plug the phone into the computer.
→ Run `node scripts/devices.js watch-android --json` and relay each 👉 line it
  prints while it waits (e.g. tap **Allow** on the phone). On success: "I can see
  your <model> ✅". Then `node scripts/devices.js save --android-connection usb`.

**Wi-Fi:**
3. Make sure the phone and this computer are on the **same Wi-Fi**.
4. Turn on **Wireless debugging**, tap it, then **Pair device with pairing code**.
5. Ask the QA to type the **IP address & Port** and the **6-digit code** shown
   in that pop-up (one message is fine, e.g. `192.168.1.20:37123 482915`).
→ `node scripts/devices.js wifi-pair <ip:port> <code>`. Never repeat the code back.
  If it says "Paired, but not connected yet", ask for the address on the main
  Wireless debugging screen and run `node scripts/devices.js wifi-connect <ip:port>`.
  Then `node scripts/devices.js save --android-connection wifi`.
  Tell them: "Wi-Fi debugging switches off when the phone restarts or changes
  Wi-Fi; then we pair again (takes a minute)."

If stuck after two tries: offer "Use a virtual Android phone instead" (if
available) / "Try the cable" / "Skip for now".

Never connect to a phone the QA didn't pair or plug in themselves, and never
change, reset or uninstall anything on their phone.

## 4. Finish
`node scripts/devices.js show` → relay its "You can test: …" line in one
sentence. If something still needs installing on the computer (from
`platform.js` `notes`), add: "Type /qa-setup to finish setting up <thing>."
