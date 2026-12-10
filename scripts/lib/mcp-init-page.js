'use strict';
// Runs inside the Playwright MCP browser (the browser Claude drives), once
// for every new tab. Installs the production network guard on the whole
// browser context, so even if a click slips past the prod-guard hook,
// nothing on a production site can be submitted, bought, deleted or signed
// up for. If this file fails to load, the browser refuses to open pages
// (it fails closed).

const { installNetworkGuard } = require('./net-guard');

const installed = new WeakSet();

async function initPage({ page }) {
  const context = page.context();
  if (installed.has(context)) return;
  installed.add(context);
  await installNetworkGuard(context);
}

module.exports = { default: initPage };
