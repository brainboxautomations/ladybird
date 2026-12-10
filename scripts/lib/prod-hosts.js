'use strict';
// Which web addresses count as PRODUCTION (live, real customers).
// Used by the prod-guard hook, the browser network guard and the test fixture.
// Must work even before `npm install`, so YAML parsing has a plain fallback.

const fs = require('fs');
const path = require('path');

const PROJECTS_FILE = path.resolve(__dirname, '..', '..', 'projects.yaml');

// Two-part public suffixes where the "site" is three labels (shop.co.uk).
const SHORT_SLD = /^(co|com|net|org|gov|edu|ac|or|ne|go)$/;

function baseDomain(host) {
  host = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!host || /^[\d.]+$/.test(host) || host.includes(':') || !host.includes('.')) return host;
  const parts = host.split('.');
  if (parts.length >= 3 && parts[parts.length - 1].length === 2 && SHORT_SLD.test(parts[parts.length - 2])) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function readProjects() {
  let text;
  try {
    text = fs.readFileSync(PROJECTS_FILE, 'utf8');
  } catch {
    return [];
  }
  try {
    const YAML = require('yaml');
    const data = YAML.parse(text) || {};
    return Array.isArray(data.projects) ? data.projects : [];
  } catch {
    // Fallback: pick up `prod:` and `prod_extra_hosts` lines without a parser.
    const prods = [];
    for (const m of text.matchAll(/^\s*prod:\s*["']?([^\s"'#]+)/gm)) prods.push({ urls: { prod: m[1] } });
    for (const m of text.matchAll(/^\s*-\s*["']?((?:https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,})["']?\s*$/gim)) {
      prods.push({ prod_extra_hosts: [m[1]] });
    }
    return prods;
  }
}

// Returns [{ project, host, base }]
function getProdHosts() {
  const out = [];
  for (const p of readProjects()) {
    const list = [];
    if (p.urls && p.urls.prod) list.push(p.urls.prod);
    for (const h of [].concat(p.prod_extra_hosts || [])) list.push(String(h).includes('://') ? h : `https://${h}`);
    for (const u of list) {
      const host = hostOf(u);
      if (host && host !== 'localhost' && !/^127\./.test(host)) out.push({ project: p.name, host, base: baseDomain(host) });
    }
  }
  return out;
}

// Is this URL part of a production site (same site or any subdomain of it)?
function matchProd(url, hosts = getProdHosts()) {
  const host = hostOf(url);
  if (!host) return null;
  const base = baseDomain(host);
  return hosts.find((h) => h.host === host || h.base === base) || null;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
function isUnsafeMethod(method) {
  return !SAFE_METHODS.has(String(method || 'GET').toUpperCase());
}

module.exports = { getProdHosts, matchProd, isUnsafeMethod, baseDomain, hostOf };
