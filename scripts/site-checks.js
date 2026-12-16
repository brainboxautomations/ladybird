#!/usr/bin/env node
'use strict';
// Automatic accessibility and speed checks. Look-only: it opens pages and
// reads them, never clicks or submits, so it is safe on the live site.
//
//   node scripts/site-checks.js <run> [--pages /,/login,/products] [--max 8]
//
// Without --pages it starts at the home page and follows links on the same
// site. It isn't logged in, so private pages are not covered.
// Writes site-checks.json and parts/site-checks.json.

const path = require('path');
const c = require('./lib/common');
const { resolveRun } = require('./run');
const { installNetworkGuard } = require('./lib/net-guard');
const { RISKY_WEB } = require('./lib/risky');

const args = c.parseArgs();
const dir = resolveRun(args._[0]);
const run = c.readJson(path.join(dir, 'run.json'), {});
if (!run.base_url) c.fail('I don\'t know which address to check.', 'Start the app first (or pick staging/production), then try again.');
const local = run.environment === 'local';
const LOADS = 3;

let axeSource;
let chromium;
try {
  axeSource = require('axe-core').source;
  ({ chromium } = require('@playwright/test'));
} catch {
  c.fail('The accessibility helper is not installed.', 'Type /qa-setup and say "fix it".');
}

const median = (list) => {
  const s = list.filter((x) => x != null).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

// Start measuring before the page does anything.
function watch() {
  window.__qa = { lcp: null, cls: 0, session: 0, first: 0, last: 0 };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__qa.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      const q = window.__qa;
      if (e.startTime - q.last > 1000 || e.startTime - q.first > 5000) { q.session = 0; q.first = e.startTime; }
      q.last = e.startTime;
      q.session += e.value;
      q.cls = Math.max(q.cls, q.session);
    }
  }).observe({ type: 'layout-shift', buffered: true });
}

async function open(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await installNetworkGuard(context);
  const page = await context.newPage();
  await page.addInitScript(watch);
  const res = await page.goto(url, { waitUntil: 'load', timeout: 45000 });
  await page.waitForTimeout(1000);
  return { context, page, res };
}

(async () => {
  const origin = new URL(run.base_url).origin;
  const base = run.base_url.endsWith('/') ? run.base_url : run.base_url + '/';
  const max = Math.max(1, Number(args.max) || 8);
  const given = args.pages && args.pages !== true ? String(args.pages).split(',').map((p) => p.trim()).filter(Boolean) : null;
  const queue = [...new Set((given || [run.base_url]).map((p) => new URL(p, base).href))].filter((u) => new URL(u).origin === origin);
  if (!queue.length) c.fail('None of those pages are on the site being tested.', `Use pages of ${origin}, like --pages /,/login`);
  const seen = new Set(queue);
  const pages = [];
  const rules = new Map();
  const speed = [];

  const browser = await chromium.launch();
  try {
    while (queue.length && pages.length < (given ? seen.size : max)) {
      const url = queue.shift();
      const p = { url, path: new URL(url).pathname + new URL(url).search };
      console.log(`Checking ${p.path}…`);
      let first;
      try {
        const samples = [];
        for (let i = 0; i < LOADS; i++) {
          const o = await open(browser, url);
          samples.push(await o.page.evaluate(() => ({ lcp: window.__qa.lcp, cls: window.__qa.cls, ttfb: performance.getEntriesByType('navigation')[0].responseStart })));
          if (i === 0) first = o;
          else await o.context.close();
        }
        p.status = first.res ? first.res.status() : null;
        if (p.status >= 400) throw new Error(`The page answered with an error (status ${p.status})`);
        // A redirect means this is a different page (often the log-in page).
        const landed = new URL(first.page.url());
        if (landed.origin !== origin || landed.pathname.replace(/\/$/, '') !== new URL(url).pathname.replace(/\/$/, '')) throw new Error(`Sent to ${landed.origin === origin ? landed.pathname : landed.host} instead, so not checked`);
        p.ttfb = median(samples.map((s) => s.ttfb));
        p.lcp = median(samples.map((s) => s.lcp));
        p.cls = median(samples.map((s) => s.cls));
        speed.push(p);

        try {
          await first.page.evaluate(axeSource);
          const result = await first.page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], resultTypes: ['violations'] }));
          p.accessibility = result.violations.length;
          for (const v of result.violations) {
            if (!rules.has(v.id)) rules.set(v.id, { ...v, places: [] });
            rules.get(v.id).places.push({ url, path: p.path, count: v.nodes.length, example: v.nodes[0].html.replace(/\s+/g, ' ').slice(0, 160) });
          }
        } catch {
          p.accessibility = null;
        }

        if (!given) {
          const links = await first.page.$$eval('a[href]', (as) => as.map((a) => ({ href: a.href, text: a.textContent || '' })));
          for (const l of links) {
            let u;
            try { u = new URL(l.href); } catch { continue; }
            u.hash = '';
            // Some sites change things on a plain link: leave those alone.
            if (u.origin !== origin || seen.has(u.href) || /log-?out|sign-?out/i.test(u.href) || RISKY_WEB.test(l.text) || RISKY_WEB.test(u.pathname.replace(/[/_-]+/g, ' ')) || /\.(pdf|zip|csv|xml|png|jpe?g|svg|docx?|xlsx?)$/i.test(u.pathname)) continue;
            seen.add(u.href);
            queue.push(u.href);
          }
        }
      } catch (e) {
        p.error = /^(The page|Sent to)/.test(e.message) ? e.message : 'The page did not finish loading';
      } finally {
        if (first) await first.context.close().catch(() => {});
      }
      pages.push(p);
    }
  } finally {
    await browser.close();
  }

  const findings = [];
  const add = (f) => findings.push({ project: run.project, environment: run.environment, platform: 'web', line: null, screenshot: null, found_by: 'site-checks', ...f });
  for (const r of rules.values()) {
    const total = r.places.reduce((n, x) => n + x.count, 0);
    add({
      severity: ['critical', 'serious'].includes(r.impact) ? 'medium' : 'low',
      category: 'accessibility',
      file_or_url: r.places[0].url,
      issue: `${r.help} (${total} place${total === 1 ? '' : 's'} on ${r.places.length} page${r.places.length === 1 ? '' : 's'})`,
      steps: r.places.slice(0, 8).map((x) => `Open ${x.path} (${x.count} found)`),
      expected: r.description,
      actual: `For example: ${r.places[0].example}`,
      suggested_fix: `See ${r.helpUrl}`,
    });
  }
  const s = (ms) => `${(ms / 1000).toFixed(1)} seconds`;
  for (const p of speed) {
    const slow = (issue, severity, expected, actual, suggested_fix) => add({ severity, category: 'performance', file_or_url: p.url, issue, steps: [`Open ${p.path}`, `Measured ${LOADS} times; the middle result is used`], expected, actual, suggested_fix });
    if (p.ttfb > 2000) slow(`${p.path} is slow to start loading`, 'medium', 'The server answers within about 1 second', `It took ${s(p.ttfb)} to answer`, 'Check what the server does before it answers (slow queries, waiting on other services).');
    // A local development copy is slower than the real site: numbers only.
    else if (!local && p.lcp > 2500) slow(`${p.path} takes long to show its main content`, p.lcp > 4000 ? 'medium' : 'low', 'The main content shows within 2.5 seconds', `It took ${s(p.lcp)}`, 'Make the largest image or text block load earlier and smaller.');
    if (p.cls > 0.1) slow(`Content jumps around while ${p.path} loads`, p.cls > 0.25 ? 'medium' : 'low', 'The layout stays still (a score of 0.1 or less)', `Score ${p.cls.toFixed(2)}`, 'Reserve space for images, ads and late content.');
  }

  c.writeJson(path.join(dir, 'site-checks.json'), { ran_at: new Date().toISOString(), environment: run.environment, pages, not_visited: given ? 0 : queue.length });
  c.writeJson(path.join(dir, 'parts', 'site-checks.json'), findings);
  const bad = pages.filter((p) => p.error);
  console.log(`\nChecked ${pages.length - bad.length} page(s): ${findings.filter((f) => f.category === 'accessibility').length} kind(s) of accessibility problem, ${findings.filter((f) => f.category === 'performance').length} speed problem(s).`);
  for (const p of bad) console.log(`- ${p.path}: ${p.error}`);
  if (!given && queue.length) console.log(`${queue.length} more page(s) were found but not checked (use --max or --pages).`);
})().catch((e) => c.fail(`The accessibility and speed checks stopped: ${e.message.split('\n')[0]}`, 'Check that the site opens, then run this step again.'));
