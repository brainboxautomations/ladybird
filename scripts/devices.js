#!/usr/bin/env node
'use strict';
// What can this QA test with? Their answers (which phones they have) plus what
// this computer can do, saved in .qa/devices.json (per computer, git-ignored).
// Also helps connect an Android phone: watch for a cable connection, or pair
// over Wi-Fi with a pairing code.
//
//   node scripts/devices.js show [--json]              saved answers + what's possible
//   node scripts/devices.js save --android-phone yes|no --iphone yes|no
//                                [--virtual-android yes|no] [--iphone-simulator yes|no]
//                                [--android-connection usb|wifi]
//   node scripts/devices.js watch-android [--timeout 180] [--json]
//                                waits until a real Android phone is ready (cable or Wi-Fi)
//   node scripts/devices.js wifi-pair <ip:port> <code>  pair with "Wireless debugging" (Android 11+)
//   node scripts/devices.js wifi-connect <ip:port>      connect after pairing (if not automatic)

const fs = require('fs');
const path = require('path');
const c = require('./lib/common');

const FILE = path.join(c.QA_DIR, 'devices.json');
const args = c.parseArgs();
const [action, a1, a2] = args._;

const yes = (v) => (v === undefined ? undefined : /^(y|yes|true|1)$/i.test(String(v)));

function load() {
  return c.readJson(FILE, null);
}

function summary(p, caps) {
  const can = [];
  const how = [];
  can.push('websites');
  if (p.phones.android) {
    can.push('your Android phone (automatic)');
    how.push(p.android_connection === 'wifi' ? 'Android phone over Wi-Fi' : 'Android phone with a USB cable');
  }
  if (p.virtual.android && caps.android) can.push('Android virtual phones (automatic)');
  if (p.virtual.iphone && caps.iphone) can.push('iPhone simulators (automatic)');
  if (p.phones.iphone) can.push('your iPhone (guided: you tap, I guide and write it up)');
  return { can, how };
}

(async () => {
  const { capabilities } = require('./platform');
  switch (action) {
    case 'show': {
      const p = load();
      const caps = capabilities();
      if (args.json) return console.log(JSON.stringify({ profile: p, computer: caps.os, android_ready: caps.android, iphone_simulator_ready: caps.iphone }, null, 2));
      if (!p) return console.log(`Computer: ${caps.os}\nNo device answers saved yet. Type /qa-devices to set them up.`);
      const s = summary(p, caps);
      console.log(`Computer: ${caps.os}\nYou can test: ${s.can.join(', ')}.${s.how.length ? `\nConnection: ${s.how.join(', ')}.` : ''}`);
      break;
    }

    case 'save': {
      const old = load() || { phones: {}, virtual: {} };
      const caps = capabilities();
      const p = {
        computer: caps.os,
        phones: {
          android: yes(args['android-phone']) ?? !!old.phones.android,
          iphone: yes(args.iphone) ?? !!old.phones.iphone,
        },
        virtual: {
          android: yes(args['virtual-android']) ?? (old.virtual.android ?? false),
          // Virtual phones need big installs, so only when the QA asks for one.
          // iPhone simulators only exist on a Mac.
          iphone: c.isMac ? yes(args['iphone-simulator']) ?? (old.virtual.iphone ?? false) : false,
        },
        android_connection: args['android-connection'] || old.android_connection || null,
        saved_at: new Date().toISOString(),
      };
      c.writeJson(FILE, p);
      const s = summary(p, caps);
      console.log(`Saved. You can test: ${s.can.join(', ')}.`);
      break;
    }

    case 'watch-android': {
      // Waits for a REAL phone (not an emulator) to appear and be ready,
      // explaining each state on the way. Never touches other devices.
      const A = require('./lib/android');
      if (!A.adbPath()) c.fail('The Android phone tools are not installed yet.', 'Type /qa-setup and say "fix it": I will download them for you.');
      const t0 = Date.now();
      const limit = Number(args.timeout || 180) * 1000;
      const said = new Set();
      const tell = (key, text) => {
        if (!said.has(key)) {
          console.log(text);
          said.add(key);
        }
      };
      tell('wait', 'Waiting for your phone… (plug it in, or finish the Wi-Fi pairing)');
      while (Date.now() - t0 < limit) {
        const phones = A.devices().filter((d) => d.kind === 'phone');
        const ready = phones.find((d) => d.ready);
        if (ready) {
          const name = (ready.model || 'Android phone').replace(/_/g, ' ');
          const wifi = /[:.]|_adb-tls/.test(ready.serial);
          if (args.json) return console.log(JSON.stringify({ serial: ready.serial, model: name, wifi }));
          return console.log(`I can see your ${name} ✅ (${wifi ? 'over Wi-Fi' : 'with the cable'}) [${ready.serial}]`);
        }
        for (const d of phones) {
          if (d.state === 'unauthorized') tell(`u${d.serial}`, '👉 Your phone is asking "Allow USB debugging?". Unlock it, tick "Always allow from this computer" and tap Allow.');
          else if (d.state === 'offline') tell(`o${d.serial}`, '👉 The phone is connected but not answering. Unplug it and plug it back in.');
          else if (/no permissions/.test(d.state)) tell(`p${d.serial}`, '👉 This computer may not use the phone yet. Try another cable or USB port.');
        }
        if (Date.now() - t0 > 30000 && !phones.length) {
          tell('hint', `Still nothing. Check: the cable carries data (some only charge), USB debugging is on, and on the phone's pop-up "USB" is set to "File transfer".${c.isWindows ? ' On Windows some phones need their USB driver: search "<phone brand> USB driver".' : ''}`);
        }
        await c.sleep(2000);
      }
      c.fail('I could not see your phone.', 'Check the steps again, try another cable or USB port, or use a virtual phone instead.');
      break;
    }

    case 'wifi-pair': {
      const A = require('./lib/android');
      if (!A.adbPath()) c.fail('The Android phone tools are not installed yet.', 'Type /qa-setup and say "fix it": I will download them for you.');
      const host = String(a1 || '').trim();
      const code = String(a2 || '').trim();
      if (!/^[\d.]+:\d+$/.test(host)) c.fail('That address doesn\'t look right.', 'On the phone: Wireless debugging → "Pair device with pairing code". Use the "IP address & Port" shown there, e.g. 192.168.1.20:37123.');
      if (!/^\d{6}$/.test(code)) c.fail('The pairing code should be 6 digits.', 'Use the "Wi-Fi pairing code" from the same pop-up on the phone (it changes each time).');
      console.log('Pairing with your phone…');
      const r = A.adb(['pair', host, code], { timeout: 30000 });
      const out = r.out + r.err;
      if (!/Successfully paired/i.test(out)) {
        let next = 'Open the pairing pop-up again on the phone (the code changes) and try once more. Phone and computer must be on the same Wi-Fi.';
        if (/ETIMEDOUT|timed out|unreachable|refused/i.test(out)) next = 'The computer could not reach the phone. Make sure both are on the same Wi-Fi (not a guest network), and that the pairing pop-up is still open.';
        c.fail('Pairing did not work.', next);
      }
      // After pairing, adb usually connects on its own. If not, find the
      // phone's connect address (same IP) and connect.
      const ip = host.split(':')[0];
      for (let i = 0; i < 10; i++) {
        const d = A.devices().find((x) => x.ready && (x.serial.startsWith(ip + ':') || /_adb-tls-connect/.test(x.serial)));
        if (d) return console.log(`Paired and connected ✅ (${(d.model || 'Android phone').replace(/_/g, ' ')} over Wi-Fi) [${d.serial}]`);
        const svc = A.adb(['mdns', 'services'], { timeout: 10000 }).out.split(/\r?\n/).find((l) => /_adb-tls-connect/.test(l) && l.includes(ip + ':'));
        const addr = svc && (svc.match(/(\d+\.\d+\.\d+\.\d+:\d+)/) || [])[1];
        if (addr) A.adb(['connect', addr], { timeout: 15000 });
        await c.sleep(1500);
      }
      console.log('Paired ✅, but not connected yet.\n👉 On the phone\'s Wireless debugging screen, look at "IP address & Port" (the main one, not the pairing one) and tell me that address.');
      break;
    }

    case 'wifi-connect': {
      const A = require('./lib/android');
      const host = String(a1 || '').trim();
      if (!/^[\d.]+:\d+$/.test(host)) c.fail('That address doesn\'t look right.', 'Use "IP address & Port" from the main Wireless debugging screen, e.g. 192.168.1.20:41234.');
      const r = A.adb(['connect', host], { timeout: 20000 });
      if (!/connected to/i.test(r.out + r.err) || /failed|unable/i.test(r.out + r.err)) {
        c.fail('I could not connect to the phone.', 'Check the address on the Wireless debugging screen (it changes when Wi-Fi reconnects) and that you paired first.');
      }
      for (let i = 0; i < 10; i++) {
        const d = A.devices().find((x) => x.serial === host);
        if (d && d.ready) return console.log(`Connected ✅ (${(d.model || 'Android phone').replace(/_/g, ' ')} over Wi-Fi) [${d.serial}]`);
        if (d && d.state === 'unauthorized') console.log('👉 Tap "Allow" on the phone.');
        await c.sleep(1500);
      }
      c.fail('The phone connected but is not ready.', 'Unlock the phone, check for an "Allow" pop-up, then try again.');
      break;
    }

    default:
      console.log('Use: show | save --android-phone yes|no --iphone yes|no [--virtual-android yes|no] [--iphone-simulator yes|no] [--android-connection usb|wifi] | watch-android | wifi-pair <ip:port> <code> | wifi-connect <ip:port>');
  }
})().catch((e) => c.fail(`Something went wrong: ${e.message}`, 'Try again, or type /qa-devices to start over.'));
