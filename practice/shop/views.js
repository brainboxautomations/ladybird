'use strict';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const money = (pence) => `£${(pence / 100).toFixed(2)}`;

function layout(page, s) {
  const count = [...s.cart.values()].reduce((a, b) => a + b, 0);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)} | Corner Kitchen</title><link rel="icon" href="/img/board.svg"><link rel="stylesheet" href="/style.css"></head>
<body><header><a class="brand" href="/">Corner Kitchen</a>
<nav aria-label="Main"><a href="/products">Products</a><a href="/offers">Offers</a><a href="/delivery">Delivery</a><a href="/contact">Contact</a><a href="${s.user ? '/account' : '/login'}">${s.user ? 'Account' : 'Log in'}</a><a href="/cart">Cart (${count})</a></nav>
<form action="/search" class="inline" role="search"><input name="q" aria-label="Search products"><button>Search</button></form></header>
<main>${page.body}</main>
<footer><form method="post" action="/newsletter" class="inline"><span>News and offers</span><input name="email" type="text"><button>Join</button></form>
<nav aria-label="Footer"><a href="/delivery">Delivery</a><a href="/returns">Returns</a><a href="/contact">Contact</a></nav><p class="small">Corner Kitchen, York</p></footer></body></html>`;
}

module.exports = { layout, esc, money };
