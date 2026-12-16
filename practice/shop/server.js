'use strict';
const http = require('http');
const crypto = require('crypto');
const { layout, esc, money } = require('./views');
const { products, stars } = require('./catalogue');

const PORT = Number(process.env.PORT || 3000);

const hash = (password, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(password, salt, 32).toString('hex')}`;
const matches = (password, stored) => {
  const [salt, value] = stored.split(':');
  return crypto.timingSafeEqual(Buffer.from(value, 'hex'), crypto.scryptSync(password, salt, 32));
};

const users = new Map();
const addUser = (email, name, password, staff = false) => users.set(email, { email, name, password: hash(password), staff });
addUser(process.env.SHOP_EMAIL || 'sam@example.test', 'Sam Taylor', process.env.SHOP_PASSWORD || crypto.randomUUID());
addUser('priya@example.test', 'Priya Shah', crypto.randomUUID());
addUser('staff@example.test', 'Shop staff', crypto.randomUUID(), true);

const orders = [
  { id: 1001, email: 'priya@example.test', name: 'Priya Shah', address: '14 Mill Lane, Leeds', lines: [{ id: 2, qty: 1 }], total: 2400 },
  { id: 1002, email: process.env.SHOP_EMAIL || 'sam@example.test', name: 'Sam Taylor', address: '3 Park Road, York', lines: [{ id: 5, qty: 2 }], total: 2200 },
];

const sessions = new Map();
function session(req, res) {
  const id = (req.headers.cookie || '').match(/(?:^|;\s*)sid=([\w-]+)/)?.[1];
  if (id && sessions.has(id)) return sessions.get(id);
  return startSession(res, { cart: new Map(), coupon: '', user: null });
}
function startSession(res, data) {
  const id = crypto.randomUUID();
  const s = { ...data, id };
  sessions.set(id, s);
  res.setHeader('Set-Cookie', `sid=${id}; HttpOnly; SameSite=Lax; Path=/`);
  return s;
}

function totals(s) {
  const lines = [...s.cart].map(([id, qty]) => ({ product: products.find((p) => p.id === id), qty }));
  const items = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const discount = s.coupon === 'SAVE10' ? Math.min(1000, items) : 0;
  const delivery = lines.length && items < 5000 ? 400 : 0;
  return { lines, items, discount, delivery, total: items - discount + delivery };
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (d) => {
      body += d;
      if (body.length > 1e5) req.destroy();
    });
    req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(body))));
    req.on('error', reject);
  });
}

const card = (p) => `<li class="card"><a href="/product/${p.id}"><img src="/img/${p.image}" ${p.alt === undefined ? '' : `alt="${esc(p.alt)}"`} width="220" height="160"><b>${esc(p.name)}</b></a><span>${money(p.price)}</span></li>`;
const grid = (list) => `<ul class="grid">${list.map(card).join('')}</ul>`;
const field = (label, name, type = 'text', value = '', more = '') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${more}></label>`;
const message = (text) => (text ? `<p class="message" role="alert">${esc(text)}</p>` : '');

const pages = {
  'GET /': () => ({ title: 'Home', body: `<section class="hero"><h1>Good tools for small kitchens</h1><p>Free delivery when you spend ${money(5000)} or more.</p><a class="button" href="/products">Shop all products</a></section><h2>Popular now</h2>${grid(products.slice(0, 3))}` }),

  'GET /products': ({ query }) => {
    const sort = query.get('sort') || '';
    const list = [...products];
    if (sort === 'price') list.sort((a, b) => String(a.price).localeCompare(String(b.price)));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    const option = (v, t) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${t}</option>`;
    return { title: 'All products', body: `<h1>All products</h1><form class="inline"><label>Sort by <select name="sort">${option('', 'Newest')}${option('price', 'Price, low to high')}${option('name', 'Name')}</select></label><button>Sort</button></form>${grid(list)}` };
  },

  'GET /search': ({ query }) => {
    const q = query.get('q') || '';
    const found = products.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
    return { title: 'Search', body: `<h1>Search</h1><p>${found.length} result${found.length === 1 ? '' : 's'} for "${q}"</p>${found.length ? grid(found) : '<p>Try a shorter word, or <a href="/products">see all products</a>.</p>'}` };
  },

  'GET /offers': async () => {
    const rated = [];
    for (const p of products.filter((x) => x.offer)) rated.push({ ...p, stars: await stars(p.id) });
    return { title: 'Offers', body: `<h1>Offers</h1><ul class="grid">${rated.map((p) => card(p).replace('</li>', `<small>Rated ${p.stars} out of 5</small></li>`)).join('')}</ul>` };
  },

  'GET /delivery': () => ({
    title: 'Delivery',
    body: `<h1>Delivery</h1><p>Orders arrive in 2 to 4 working days.</p><table class="rates"><tr><th>Area</th><th>Items under ${money(5000)}</th><th>Items ${money(5000)} or more</th><th>Working days</th></tr><tr><td>England and Wales</td><td>${money(400)}</td><td>Free</td><td>2 to 3</td></tr><tr><td>Scotland and Northern Ireland</td><td>${money(400)}</td><td>Free</td><td>3 to 4</td></tr></table>`,
  }),

  'GET /cart': ({ s, query }) => {
    const t = totals(s);
    if (!t.lines.length) return { title: 'Your cart', body: '<h1>Your cart</h1><p>Your cart is empty.</p><a class="button" href="/products">Shop all products</a>' };
    const rows = t.lines.map(({ product: p, qty }) => `<tr><td><a href="/product/${p.id}">${esc(p.name)}</a></td><td><form method="post" action="/cart/update" class="inline"><input type="hidden" name="id" value="${p.id}"><input name="qty" type="text" inputmode="numeric" value="${qty}" aria-label="Quantity of ${esc(p.name)}" size="3"><button>Update</button></form></td><td>${money(p.price * qty)}</td></tr>`).join('');
    return {
      title: 'Your cart',
      body: `<h1>Your cart</h1>${message(query.get('code') === 'wrong' ? 'That code is not valid.' : '')}${message(query.get('qty') === 'wrong' ? 'Please choose between 1 and 20.' : '')}<table><tr><th>Product</th><th>Quantity</th><th>Price</th></tr>${rows}</table>
<form method="post" action="/cart/coupon" class="inline"><label>Discount code <input name="code" value="${esc(s.coupon)}"></label><button>Apply</button></form>
<dl class="totals"><dt>Items</dt><dd>${money(t.items)}</dd>${t.discount ? `<dt>SAVE10 (10% off)</dt><dd>-${money(t.discount)}</dd>` : ''}<dt>Delivery</dt><dd>${t.delivery ? money(t.delivery) : 'Free'}</dd><dt>Total</dt><dd><b>${money(t.total)}</b></dd></dl><a class="button" href="/checkout">Go to chekout</a>`,
    };
  },

  'POST /cart/add': ({ s, form }) => {
    const p = products.find((x) => x.id === Number(form.id));
    const qty = Number(form.qty);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 20) return { status: 400, title: 'Sorry', body: '<h1>Please choose between 1 and 20</h1><a href="/products">Back to products</a>' };
    s.cart.set(p.id, Math.min(20, (s.cart.get(p.id) || 0) + qty));
    return { go: '/cart' };
  },

  'POST /cart/update': ({ s, form }) => {
    const id = Number(form.id);
    const qty = parseInt(form.qty, 10);
    if (!s.cart.has(id)) return { go: '/cart' };
    if (Number.isNaN(qty) || qty > 20) return { go: '/cart?qty=wrong' };
    if (qty === 0) s.cart.delete(id);
    else s.cart.set(id, qty);
    return { go: '/cart' };
  },

  'POST /cart/coupon': ({ s, form }) => {
    const code = String(form.code || '').trim().toUpperCase();
    s.coupon = code === 'SAVE10' ? code : '';
    return { go: code && !s.coupon ? '/cart?code=wrong' : '/cart' };
  },

  'GET /checkout': ({ s }) => {
    if (!s.cart.size) return { go: '/cart' };
    if (!s.user) return { go: '/login?next=/checkout' };
    return checkoutPage(s, {}, '');
  },

  'POST /checkout': ({ s, form }) => {
    if (!s.user) return { go: '/login?next=/checkout' };
    if (!s.cart.size) return { go: '/cart' };
    if (!String(form.name || '').trim() || !String(form.address || '').trim()) return checkoutPage(s, form, 'Please fill in your name and address.');
    const t = totals(s);
    const order = { id: 1001 + orders.length, email: s.user.email, name: form.name.trim().slice(0, 100), address: form.address.trim().slice(0, 300), lines: [...s.cart].map(([id, qty]) => ({ id, qty })), total: t.items - t.discount };
    orders.push(order);
    s.cart.clear();
    s.coupon = '';
    return { go: `/order/${order.id}?thanks=1` };
  },

  'GET /login': ({ s, query }) => (s.user ? { go: '/account' } : { title: 'Log in', body: `<h1>Log in</h1><form method="post" action="/login"><input type="hidden" name="next" value="${esc(query.get('next') || '')}">${field('Email', 'email', 'email', '', 'required autocomplete="email"')}${field('Password', 'password', 'password', '', 'required autocomplete="current-password"')}<button class="button">Log in</button></form><p>New here? <a href="/signup">Create an account</a></p>` }),

  'POST /login': ({ s, form, res }) => {
    const user = users.get(String(form.email || '').trim().toLowerCase());
    if (!user || !matches(String(form.password || ''), user.password)) return { go: '/login' };
    startSession(res, { cart: s.cart, coupon: s.coupon, user });
    return { go: form.next === '/checkout' ? '/checkout' : '/account' };
  },

  'GET /signup': () => signupPage({}, ''),

  'POST /signup': ({ s, form, res }) => {
    const email = String(form.email || '').trim().toLowerCase();
    const name = String(form.name || '').trim().slice(0, 100);
    const password = String(form.password || '');
    if (!name || !email || !password) return signupPage(form, 'Please fill in every box.');
    if (password.length < 4) return signupPage(form, 'Your password is too short.');
    if (users.has(email)) return signupPage(form, 'There is already an account with this email.');
    addUser(email, name, password);
    startSession(res, { cart: s.cart, coupon: s.coupon, user: users.get(email) });
    return { go: '/account' };
  },

  'POST /logout': ({ s }) => {
    s.cart.clear();
    return { title: 'Logged out', body: '<h1>You are logged out</h1><p>See you soon.</p><a href="/">Back to the shop</a>' };
  },

  'GET /account': ({ s }) => {
    if (!s.user) return { go: '/login' };
    const mine = orders.filter((o) => o.email === s.user.email);
    return { title: 'Your account', body: `<h1>Hello, ${esc(s.user.name)}</h1><h2>Your orders</h2>${mine.length ? `<ul>${mine.map((o) => `<li><a href="/order/${o.id}">Order ${o.id}</a> (${money(o.total)})</li>`).join('')}</ul>` : '<p>No orders yet.</p>'}<form method="post" action="/logout"><button>Log out</button></form>` };
  },

  'GET /admin': () => ({ title: 'All orders', body: `<h1>All orders</h1><table><tr><th>Order</th><th>Customer</th><th>Address</th><th>Total</th></tr>${orders.map((o) => `<tr><td>${o.id}</td><td>${esc(o.name)} (${esc(o.email)})</td><td>${esc(o.address)}</td><td>${money(o.total)}</td></tr>`).join('')}</table>` }),

  'GET /contact': () => contactPage({}, ''),

  'POST /contact': ({ form }) => {
    const text = String(form.message || '').trim();
    if (!String(form.name || '').trim() || !text) return contactPage(form, 'Please fill in your name and message.');
    const parts = text.match(/^[\s\S]{1,500}$/)[0].split('\n');
    return { title: 'Thank you', body: `<h1>Thank you</h1><p>We got your message (${parts.length} line${parts.length === 1 ? '' : 's'}) and will reply within 2 working days.</p>` };
  },

  'POST /newsletter': ({ form }) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(form.email || '').trim())
      ? { title: 'Thank you', body: '<h1>Thank you</h1><p>You are on the list.</p>' }
      : { status: 400, title: 'Sorry', body: '<h1>That email address does not look right</h1><a href="/">Back to the shop</a>' },
};

function checkoutPage(s, form, error) {
  const t = totals(s);
  return { title: 'Checkout', body: `<h1>Checkout</h1>${message(error)}<p>Total to pay on delivery: <b>${money(t.total)}</b></p><form method="post" action="/checkout">${field('Full name', 'name', 'text', form.name ?? s.user.name, 'maxlength="100"')}${field('Address', 'address', 'text', form.address || '', 'maxlength="300"')}<button class="button">Place order</button></form>` };
}
function signupPage(form, error) {
  return { title: 'Create an account', body: `<h1>Create an account</h1>${message(error)}<form method="post" action="/signup">${field('Name', 'name', 'text', form.name || '', 'maxlength="100"')}${field('Email', 'email', 'text', form.email || '', 'autocomplete="email"')}${field('Password (at least 8 characters)', 'password', 'password', '', 'autocomplete="new-password"')}<button class="button">Create account</button></form>` };
}
function contactPage(form, error) {
  return { title: 'Contact us', body: `<h1>Contact us</h1>${message(error)}<form method="post" action="/contact">${field('Name', 'name', 'text', form.name || '', 'maxlength="100"')}<label>Message<textarea name="message" rows="6">${esc(form.message || '')}</textarea></label><button class="button">Send</button></form>` };
}

function productPage(id) {
  const p = products.find((x) => x.id === id);
  if (!p) return null;
  return {
    title: p.name,
    body: `<article class="product"><img src="/img/${p.image}" ${p.alt === undefined ? '' : `alt="${esc(p.alt)}"`} width="440" height="320"><div><h1>${esc(p.name)}</h1><p class="price">${money(p.price)}</p><p>${esc(p.text)}</p><form method="post" action="/cart/add"><input type="hidden" name="id" value="${p.id}"><label>Quantity <input name="qty" type="number" min="1" max="20" value="1"></label><button class="button">Add to cart</button></form><button id="favourite" type="button">Add to favourites</button><p id="favourite-note" role="status"></p></div></article><script src="/product.js"></script>`,
  };
}

function orderPage(id, s, query) {
  if (!s.user) return { go: '/login' };
  const o = orders.find((x) => x.id === id);
  if (!o) return null;
  return { title: `Order ${o.id}`, body: `${query.get('thanks') ? '<h1>Thank you for your order</h1>' : ''}<h2>Order ${o.id}</h2><ul>${o.lines.map((l) => `<li>${l.qty} × ${esc(products.find((p) => p.id === l.id).name)}</li>`).join('')}</ul><p>Deliver to: ${esc(o.name)}, ${esc(o.address)}</p><p>Total: <b>${money(o.total)}</b></p>` };
}

const { files } = require('./files');

http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = url.pathname.replace(/(.)\/+$/, '$1');
      if (req.method === 'GET' && files[route]) {
        res.writeHead(200, { 'Content-Type': files[route].type });
        return res.end(files[route].body);
      }
      const s = session(req, res);
      const ctx = { s, res, query: url.searchParams, form: req.method === 'POST' ? await readForm(req) : {} };
      const handler = Object.hasOwn(pages, `${req.method} ${route}`) ? pages[`${req.method} ${route}`] : null;
      let m;
      let page = null;
      if (handler) page = await handler(ctx);
      else if (req.method === 'GET' && (m = route.match(/^\/product\/(\d+)$/))) page = productPage(Number(m[1]));
      else if (req.method === 'GET' && (m = route.match(/^\/order\/(\d+)$/))) page = orderPage(Number(m[1]), s, url.searchParams);
      if (page && page.go) {
        res.writeHead(303, { Location: page.go });
        return res.end();
      }
      const out = page || { status: 404, title: 'Page not found', body: '<h1>Page not found</h1><a href="/">Back to the shop</a>' };
      res.writeHead(out.status || 200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(layout(out, s));
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('Internal Server Error');
    }
  })
  .listen(PORT, () => console.log(`Corner Kitchen is open at http://localhost:${PORT}`));
