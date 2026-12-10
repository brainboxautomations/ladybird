'use strict';
// Network-level production guard for Playwright browser contexts.
// Any request that could CHANGE something (POST, PUT, PATCH, DELETE…) is
// blocked when it goes to a production site, or when it's sent from a page
// that is on a production site (this also catches payment providers).
// Safe requests (GET, HEAD, OPTIONS) pass through untouched.

const fs = require('fs');
const path = require('path');
const { getProdHosts, matchProd, isUnsafeMethod } = require('./prod-hosts');

const LOG = path.resolve(__dirname, '..', '..', '.qa', 'blocked-requests.log');

let cache = { at: 0, hosts: [] };
function prodHosts() {
  // Re-read projects.yaml at most every 5s so new projects are picked up.
  if (Date.now() - cache.at > 5000) cache = { at: Date.now(), hosts: getProdHosts() };
  return cache.hosts;
}

function pageUrlOf(request) {
  try {
    const frame = request.frame();
    return frame.page().url();
  } catch {
    return '';
  }
}

function record(line) {
  try {
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.appendFileSync(LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

async function installNetworkGuard(context, onBlock) {
  await context.route('**/*', async (route) => {
    const req = route.request();
    if (isUnsafeMethod(req.method())) {
      const hosts = prodHosts();
      const hit = matchProd(req.url(), hosts) || matchProd(pageUrlOf(req), hosts);
      if (hit) {
        const msg = `BLOCKED ${req.method()} ${req.url()} (production site of "${hit.project}" is read-only)`;
        record(msg);
        if (onBlock) onBlock(msg);
        return route.abort('blockedbyclient');
      }
    }
    return route.fallback();
  });
}

module.exports = { installNetworkGuard };
