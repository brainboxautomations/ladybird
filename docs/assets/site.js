/* Ladybird guide: copy buttons, tabs, menu, scroll reveal, search across pages.
   Plain JavaScript, no libraries. Everything works without it too (just less lively). */
(function () {
  var doc = document.documentElement;
  doc.classList.add('js');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  // ---- copy buttons on command blocks ----
  $$('.cmd').forEach(function (el) {
    if (el.classList.contains('block')) return;
    var b = document.createElement('button');
    b.className = 'copy'; b.type = 'button'; b.textContent = 'Copy';
    b.addEventListener('click', function () {
      var clone = el.cloneNode(true);
      $$('.copy,.c', clone).forEach(function (n) { n.remove(); });
      var text = clone.textContent.trim();
      var done = function () { b.textContent = 'Copied ✓'; setTimeout(function () { b.textContent = 'Copy'; }, 1400); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, done);
      else { var t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) {} t.remove(); done(); }
    });
    el.appendChild(b);
  });

  // ---- tabs (keyboard friendly) ----
  $$('.tabs').forEach(function (box) {
    var tabs = $$('[role=tab]', box);
    function select(tab) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
      });
    }
    tabs.forEach(function (t, i) {
      t.addEventListener('click', function () { select(t); });
      t.addEventListener('keydown', function (e) {
        var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (n) { var next = tabs[(i + n + tabs.length) % tabs.length]; select(next); next.focus(); }
      });
    });
    // Show the visitor's own computer first.
    if (box.hasAttribute('data-os-tabs') && /Win/i.test(navigator.platform || navigator.userAgent)) select(tabs[1]);
  });

  // ---- mobile menu ----
  var nav = document.getElementById('nav'), menuBtn = document.getElementById('menuBtn');
  if (menuBtn && nav) menuBtn.addEventListener('click', function () {
    var open = nav.classList.toggle('open'); menuBtn.setAttribute('aria-expanded', open);
  });

  // ---- sticky menu gets a line under it once it sticks ----
  var bar = document.querySelector('.navbar');
  if (bar && 'IntersectionObserver' in window) {
    var sentinel = document.createElement('div'); sentinel.style.height = '1px';
    bar.parentNode.insertBefore(sentinel, bar);
    new IntersectionObserver(function (es) { bar.classList.toggle('stuck', !es[0].isIntersecting); }).observe(sentinel);
  }

  // ---- scroll reveal: fade up 24px, 80 ms stagger between siblings ----
  var targets = $$('main .card, main .step3, main .note, main .tbl, main ol.steps > li, main details, main .cmd, main .next a, main .flow, main .mock, main .tabs, main .sec-title');
  targets.forEach(function (el) {
    var sibs = Array.prototype.filter.call(el.parentNode.children, function (s) { return s.tagName === el.tagName; });
    el.style.setProperty('--i', Math.min(sibs.indexOf(el), 6));
    el.classList.add('reveal');
  });
  if (!reduced && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    targets.forEach(function (el) { io.observe(el); });
  } else targets.forEach(function (el) { el.classList.add('in'); });

  // ---- hero graphic follows the mouse a little ----
  var art = document.querySelector('.hero .art');
  if (art && !reduced) {
    var hero = art.closest('.hero');
    hero.addEventListener('mousemove', function (e) {
      var r = hero.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      art.style.transform = 'translate(' + (x * 14).toFixed(1) + 'px,' + (y * 10).toFixed(1) + 'px)';
    });
    hero.addEventListener('mouseleave', function () { art.style.transform = ''; });
    art.style.transition = 'transform .3s cubic-bezier(.2,.7,.2,1)';
  }

  // ---- search across every page (index in assets/search-index.js) ----
  var dlg = document.getElementById('search'), input = document.getElementById('q'), list = document.getElementById('results');
  var index = window.QA_INDEX || [], cur = -1, lastFocus = null;
  function esc(s) { return s.replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function mark(text, words) {
    var out = esc(text);
    words.forEach(function (w) { if (w.length > 1) out = out.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); });
    return out;
  }
  function snippet(text, w) {
    var i = text.toLowerCase().indexOf(w); if (i < 0) return text.slice(0, 140);
    var s = Math.max(0, i - 50); return (s ? '…' : '') + text.slice(s, s + 150) + '…';
  }
  function render() {
    var q = input.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
    cur = -1;
    if (!words.length) { list.innerHTML = '<li class="empty">Type a word, like “iPhone”, “staging” or “report”.</li>'; return; }
    var hits = index.map(function (e) {
      var hay = (e.t + ' ' + e.x).toLowerCase(), score = 0;
      for (var i = 0; i < words.length; i++) { if (hay.indexOf(words[i]) < 0) return null; score += e.t.toLowerCase().indexOf(words[i]) >= 0 ? 5 : 1; }
      return { e: e, s: score };
    }).filter(Boolean).sort(function (a, b) { return b.s - a.s; }).slice(0, 12);
    list.innerHTML = hits.length ? hits.map(function (h) {
      return '<li><a href="' + h.e.u + '"><small>' + esc(h.e.p) + '</small><b>' + mark(h.e.t, words) + '</b><span>' + mark(snippet(h.e.x, words[0]), words) + '</span></a></li>';
    }).join('') : '<li class="empty">Nothing found for “' + esc(q) + '”. Try another word.</li>';
  }
  function open() { if (!dlg) return; lastFocus = document.activeElement; dlg.classList.add('open'); input.value = ''; render(); input.focus(); }
  function close() { dlg.classList.remove('open'); if (lastFocus) lastFocus.focus(); }
  $$('[data-search]').forEach(function (b) { b.addEventListener('click', open); });
  if (dlg) {
    input.addEventListener('input', render);
    list.addEventListener('click', function (e) { if (e.target.closest('a')) dlg.classList.remove('open'); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg || e.target.closest('.close')) close(); });
    dlg.addEventListener('keydown', function (e) {
      var links = $$('a', list);
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); if (!links.length) return;
        cur = (cur + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
        links.forEach(function (l, i) { l.classList.toggle('on', i === cur); }); links[cur].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && cur >= 0 && links[cur]) { links[cur].click(); }
    });
  }
  document.addEventListener('keydown', function (e) {
    var typing = /input|textarea|select/i.test((e.target.tagName || '')) || e.target.isContentEditable;
    if ((e.key === '/' && !typing) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); open(); }
  });

  // Open a FAQ answer when its link is followed (help.html#faq-…).
  function openHash() { var t = location.hash && document.getElementById(location.hash.slice(1)); if (t && t.tagName === 'DETAILS') t.open = true; }
  window.addEventListener('hashchange', openHash); openHash();
})();
