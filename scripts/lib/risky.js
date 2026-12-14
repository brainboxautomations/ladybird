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

// FULL ACCESS on production still never spends money: no buying, paying,
// subscribing or upgrading. (For paid features, the QA gives an account that
// is already subscribed.) "Restore purchases" and "Manage subscription" are fine.
const PURCHASE =
  /\b(buy|purchase|pay|payment|checkout|check[\s-]?out|place (an |my )?order|order now|subscribe|upgrade|go (premium|pro)|get (premium|pro|plus)|start (a |your )?(free )?trial|try (it )?(for )?free|donate|tip|top[\s-]?up|add (a )?(card|payment method)|confirm (and|&) pay|complete (purchase|payment|order))\b/i;

// Card and bank fields: never typed into on production.
const PAYMENT_FIELD = /\b(card|cvc|cvv|security code|expir|iban|sort code|account number|routing|billing)\b/i;

// Payment providers: changing requests to them are always blocked on production.
const PAYMENT_HOSTS = [
  'stripe.com', 'stripe.network', 'paypal.com', 'paypalobjects.com', 'braintreegateway.com', 'braintree-api.com',
  'adyen.com', 'adyenpayments.com', 'checkout.com', 'squareup.com', 'square.com', 'razorpay.com', 'klarna.com',
  'afterpay.com', 'clearpay.co.uk', 'mollie.com', 'paddle.com', 'paddle.net', 'chargebee.com', 'recurly.com',
  'authorize.net', 'worldpay.com', '2checkout.com', 'gocardless.com', 'revolut.com', 'payu.com', 'paystack.co',
  'flutterwave.com', 'mercadopago.com', 'apple-pay-gateway.apple.com', 'pay.google.com', 'payments.google.com',
];
// Paths on the site's own servers that take money.
const PAYMENT_PATH = /\/(checkout|payments?|purchases?|subscribe|subscriptions?\/(create|new|start|upgrade)|billing|charges?|orders?\/(create|new|place|submit)|cart\/(checkout|pay))(\/|\?|$)/i;

function isPaymentRequest(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const host = u.hostname.toLowerCase();
  if (PAYMENT_HOSTS.some((h) => host === h || host.endsWith('.' + h))) return true;
  return PAYMENT_PATH.test(u.pathname);
}

module.exports = { RISKY_WEB, RISKY_MOBILE, PURCHASE, PAYMENT_FIELD, PAYMENT_HOSTS, isPaymentRequest };
