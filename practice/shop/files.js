'use strict';

const css = `
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#22302b;background:#fbfaf6}
header,main,footer{max-width:1080px;margin:auto;padding:18px 20px}header{display:flex;flex-wrap:wrap;gap:14px 24px;align-items:center;border-bottom:1px solid #d8d5c8}
.brand{font-weight:700;font-size:21px;color:#174d3b;text-decoration:none}nav{display:flex;flex-wrap:wrap;gap:6px 18px}a{color:#174d3b}
.inline{display:flex;flex-wrap:wrap;gap:8px;align-items:center}input,select,textarea,button{font:inherit;padding:7px 10px;border:1px solid #7d897f;border-radius:5px;background:#fff;color:inherit;max-width:100%}
button,.button{cursor:pointer}.button{display:inline-block;background:#174d3b;color:#fff;border:0;border-radius:5px;padding:10px 18px;text-decoration:none}
main form:not(.inline) label{display:block;margin:0 0 14px}main form:not(.inline) label input:not([type=number]),textarea{display:block;width:420px}
.hero{background:#e4ecdf;padding:34px;border-radius:8px}.hero h1{margin:0}
.grid{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:22px}.card b{display:block}.card small{display:block}.card img,.product img{max-width:100%;background:#eeebdd;border-radius:6px}
.product{display:flex;flex-wrap:wrap;gap:28px}.price{font-size:22px}table{border-collapse:collapse;margin:16px 0}td,th{text-align:left;padding:8px 14px 8px 0;border-bottom:1px solid #d8d5c8}
.rates{width:860px}.totals{display:grid;grid-template-columns:200px 100px}.totals dd{margin:0}.message{background:#fbe4df;padding:10px 14px;border-radius:5px}
footer{border-top:1px solid #d8d5c8;margin-top:40px}.small{color:#59615b;font-size:13px}`;

const js = `
const note = document.getElementById('favourite-note');
const saved = JSON.parse(localStorage.getItem('favourites'));
const id = Number(location.pathname.split('/').pop());
if (saved.includes(id)) note.textContent = 'In your favourites';
document.getElementById('favourite').addEventListener('click', () => {
  saved.push(id);
  localStorage.setItem('favourites', JSON.stringify(saved));
  note.textContent = 'In your favourites';
});`;

const svg = (shape) => ({ type: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 160"><rect width="220" height="160" fill="#eeebdd"/>${shape}</svg>` });
const files = {
  '/style.css': { type: 'text/css', body: css },
  '/product.js': { type: 'text/javascript', body: js },
  '/img/board.svg': svg('<rect x="50" y="35" width="110" height="90" rx="10" fill="#b98250"/><circle cx="145" cy="50" r="6" fill="#eeebdd"/>'),
  '/img/pan.svg': svg('<circle cx="90" cy="80" r="42" fill="#333"/><rect x="128" y="73" width="62" height="14" rx="7" fill="#333"/>'),
  '/img/apron.svg': svg('<path d="M85 35h50l8 35h15v60H62V70h15z" fill="#7d9a8a"/>'),
  '/img/spoons.svg': svg('<g fill="#b98250"><ellipse cx="70" cy="50" rx="13" ry="19"/><rect x="67" y="65" width="6" height="65"/><ellipse cx="110" cy="50" rx="13" ry="19"/><rect x="107" y="65" width="6" height="65"/><ellipse cx="150" cy="50" rx="13" ry="19"/><rect x="147" y="65" width="6" height="65"/></g>'),
  '/img/mixer.svg': svg('<rect x="60" y="35" width="100" height="32" rx="16" fill="#c9553d"/><rect x="60" y="50" width="26" height="80" fill="#c9553d"/><path d="M105 80h55l-8 42h-39z" fill="#8f9692"/><rect x="55" y="124" width="115" height="10" fill="#c9553d"/>'),
};

module.exports = { files };
