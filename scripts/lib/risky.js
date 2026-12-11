'use strict';
// Words on buttons that mean "this changes something real".
// Shared by the web prod-guard hook and the mobile flow guard.

// Web production: look only, so logging in is blocked too.
const RISKY_WEB =
  /\b(submit|send|save|buy|purchase|pay|payment|checkout|check[\s-]?out|order|subscribe|sign[\s-]?up|register|create (an )?account|join|delete|remove|destroy|erase|cancel|unsubscribe|confirm|book|reserve|donate|transfer|withdraw|deposit|apply|post|publish|upload|log[\s-]?in|sign[\s-]?in|update|add to (cart|bag|basket)|complete|finish|reset|verify|accept|agree|claim|redeem|refund|archive|deactivate|close account)\b/i;

// Mobile production: navigation + logging in with a TEST account is allowed,
// everything that creates, changes, buys or deletes is not.
const RISKY_MOBILE =
  /\b(submit|send|save|buy|purchase|pay|payment|checkout|check[\s-]?out|order|subscribe|sign[\s-]?up|register|create (an )?account|join|delete|remove|destroy|erase|unsubscribe|confirm|book|reserve|donate|transfer|withdraw|deposit|apply|post|publish|upload|update|add to (cart|bag|basket)|complete|finish|reset|accept|agree|claim|redeem|refund|archive|deactivate|close account|install|allow|rate|review|share|invite|follow|like|report|block)\b/i;

module.exports = { RISKY_WEB, RISKY_MOBILE };
