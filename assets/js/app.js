/* =========================================================
   RUDI'S BOX — Aplikasi toko (frontend)
   Tanpa library eksternal. Semua teks dari server di-escape.
   ========================================================= */
(() => {
  'use strict';

  const CFG = window.RB_CONFIG || {};
  const VERSION = '1.0.0';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  /* ---------------- Util ---------------- */
  const esc = s => String(s ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
  const rupiah = n => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
  const fmtDate = (ms, withTime = true) => ms ? new Date(ms).toLocaleString('id-ID', Object.assign({ day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }, withTime ? { hour: '2-digit', minute: '2-digit' } : {})) : '-';
  const icon = (name, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const HUES = [4, 352, 18, 28, 200, 168, 222, 262, 140, 330];
  const hue = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
  const isEmail = s => /^[^\s@]+@[^\s@]+\.[a-z]{2,24}$/i.test(String(s).trim());
  const normWa = s => { let d = String(s).replace(/\D/g, ''); if (d.startsWith('0')) d = '62' + d.slice(1); else if (d.startsWith('8')) d = '62' + d; return d; };
  const isWa = s => /^62[1-9]\d{7,12}$/.test(normWa(s));
  const emph = s => esc(s).replace(/\*([^*]{1,80})\*/g, '<em>$1</em>');
  const richText = s => esc(s).split(/\n{2,}/).map(p => '<p>' + p.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>') + '</p>').join('');
  const safeUrl = u => { const v = String(u || ''); return /^https:\/\//i.test(v) || (/^assets\/img\/[\w\/.-]+$/.test(v) && !v.includes('..')) ? v : ''; };
  const CEFR = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const CEFR_NAME = { A1: 'Beginner', A2: 'Elementary', B1: 'Intermediate', B2: 'Upper Intermediate', C1: 'Advanced', C2: 'Proficiency' };
  const LEVEL_COLOR = { A1: '#1E8A5A', A2: '#14877A', B1: '#2B56C8', B2: '#3E40C4', C1: '#7B36C6', C2: '#C2183F' };
  const LANG_CODE = { indonesia: 'ID', indonesian: 'ID', english: 'EN', inggris: 'EN' };
  const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : b > 0 ? Math.round(b / 1024) + ' KB' : '';

  const store = {
    get(k, fb) { try { const v = localStorage.getItem('rb_' + k); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } },
    set(k, v) { try { localStorage.setItem('rb_' + k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem('rb_' + k); } catch (e) { } }
  };

  /* ---------------- API ---------------- */
  const apiReady = () => !!CFG.API_URL && /^https:\/\/script\.google(usercontent)?\.com\//.test(CFG.API_URL) && !/GANTI_DENGAN/.test(CFG.API_URL);
  function makeErr(message, code) { const e = new Error(message); e.code = code; return e; }

  async function api(action, payload = {}, opt = {}) {
    if (!apiReady()) throw makeErr('Toko belum terhubung ke server. Isi API_URL di assets/js/config.js.', 'NO_API');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), opt.timeout || 45000);
    let res;
    try {
      res = await fetch(CFG.API_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, payload, token: opt.token || undefined, v: VERSION }),
        signal: ctrl.signal, redirect: 'follow', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
      });
    } catch (e) {
      throw makeErr(e.name === 'AbortError' ? 'Koneksi terlalu lama. Periksa internet Anda lalu coba lagi.' : 'Tidak dapat terhubung ke server. Periksa koneksi internet Anda.', 'NETWORK');
    } finally { clearTimeout(timer); }
    let data;
    try { data = await res.json(); } catch (e) { throw makeErr('Respons server tidak valid. Pastikan Web App sudah di-deploy dengan akses "Anyone".', 'BAD_RESPONSE'); }
    if (!data || !data.ok) throw makeErr((data && data.message) || 'Terjadi kesalahan.', data && data.error);
    return data.data;
  }

  /* ---------------- State ---------------- */
  const state = {
    catalog: null,
    cart: store.get('cart', []).filter(x => x && (x.type === 'book' || x.type === 'bundle') && typeof x.id === 'string').slice(0, 30),
    voucher: null,
    filter: { q: '', cat: '' },
    cleanup: [],
    pendingScroll: null,
    dl: null
  };
  const S = () => (state.catalog && state.catalog.settings) || {};
  const bookById = id => state.catalog && state.catalog.books.find(b => b.id === id);
  const bundleById = id => state.catalog && state.catalog.bundles.find(b => b.id === id);

  async function loadCatalog(force) {
    const cached = store.get('cat', null);
    if (!force && cached && cached.v === VERSION && cached.d) {
      // tampilkan cache seketika, perbarui diam-diam di latar belakang
      state.catalog = cached.d;
      refreshCatalog(true);
      return;
    }
    await refreshCatalog(false);
  }
  async function refreshCatalog(silent) {
    try {
      const d = await api('catalog');
      const changed = JSON.stringify(d) !== JSON.stringify(state.catalog);
      state.catalog = d;
      store.set('cat', { t: Date.now(), v: VERSION, d });
      if (silent && changed) {
        applySettings(); syncCart();
        const h = location.hash || '#/';
        if (h === '#/' || /^#\/(book|bundle)\//.test(h) || S().maintenance) route(true);
      }
    } catch (e) {
      if (!silent) throw e;
    }
  }

  /* ---------------- Sampul & buku ---------------- */
  function genCover(b) {
    const sub = b.subtitle ? `<div class="cg-sub">${esc(b.subtitle)}</div>` : '';
    return `<div class="cover-gen" data-hue="${hue(b.title || b.name)}"><div class="cg-top">Rudi's Box</div><div><div class="cg-title">${esc(b.title || b.name)}</div>${sub}</div><div class="cg-author">${esc(b.author || 'Rudi Bahruddin')}</div><div class="cg-mark">rb</div></div>`;
  }
  function coverHTML(b) {
    const url = safeUrl(b.coverUrl);
    if (!url) return genCover(b);
    return `<img src="${esc(url)}" alt="Sampul ${esc(b.title || b.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" draggable="false" data-cover data-t="${esc(b.title || b.name)}" data-s="${esc(b.subtitle || '')}" data-a="${esc(b.author || '')}">`;
  }
  const bookHTML = (b, cls = '') => `<div class="book-wrap ${cls}"><div class="book">${coverHTML(b)}</div></div>`;

  // Sampul gagal dimuat → ganti dengan sampul otomatis
  document.addEventListener('error', e => {
    const img = e.target;
    if (img && img.tagName === 'IMG' && img.hasAttribute('data-cover')) {
      const tmp = document.createElement('div');
      tmp.innerHTML = genCover({ title: img.dataset.t, subtitle: img.dataset.s, author: img.dataset.a });
      const el = tmp.firstElementChild;
      img.replaceWith(el);
      paint(el.parentElement);
    }
  }, true);

  /** Terapkan nilai dinamis (CSP melarang atribut style inline). */
  function paint(root = document) {
    $$('[data-hue]', root).forEach(el => el.style.setProperty('--h', el.dataset.hue));
    $$('[data-hgt]', root).forEach(el => el.style.setProperty('--hgt', el.dataset.hgt + '%'));
    $$('[data-delay]', root).forEach(el => el.style.setProperty('--d', el.dataset.delay + 's'));
    $$('[data-i]', root).forEach(el => el.style.setProperty('--i', el.dataset.i));
    $$('[data-c]', root).forEach(el => { if (/^#[0-9a-f]{3,8}$/i.test(el.dataset.c)) el.style.setProperty('--c', el.dataset.c); });
  }

  let io;
  function reveal(root = document) {
    if (!('IntersectionObserver' in window)) { $$('.reveal', root).forEach(el => el.classList.add('in')); return; }
    io = io || new IntersectionObserver(entries => entries.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
    $$('.reveal:not(.in)', root).forEach(el => io.observe(el));
  }

  /* ---------------- Toast ---------------- */
  function toast(msg, type = 'info', ms = 3400) {
    const box = $('#toasts');
    const el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = icon(type === 'ok' ? 'check' : type === 'err' ? 'alert' : 'info') + '<span></span>';
    el.querySelector('span').textContent = msg;
    box.appendChild(el);
    while (box.children.length > 3) box.firstElementChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, ms);
  }

  /* ---------------- Modal (bisa bertumpuk) ---------------- */
  const modalStack = [];
  function openModal({ title = '', body = '', foot = '', size = '', onClose } = {}) {
    const root = document.createElement('div');
    root.className = 'modal-root';
    root.style.zIndex = String(80 + modalStack.length * 2);
    root.innerHTML = `<div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h3>${title}</h3><button class="icon-btn" data-close aria-label="Tutup">${icon('x')}</button></div>
      <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
    const prevFocus = document.activeElement;
    const m = {
      el: root, body: $('.modal-body', root), foot: $('.modal-foot', root),
      close() {
        const i = modalStack.indexOf(m);
        if (i >= 0) modalStack.splice(i, 1);
        root.remove();
        if (!modalStack.length && !$('#cartDrawer').classList.contains('open') && !$('.adm, .adm-login')) document.body.classList.remove('no-scroll');
        if (onClose) onClose();
        if (prevFocus && prevFocus.focus) try { prevFocus.focus({ preventScroll: true }); } catch (e) { }
      }
    };
    root.addEventListener('mousedown', e => { if (e.target === root) m.close(); });
    $('[data-close]', root).addEventListener('click', () => m.close());
    document.body.appendChild(root);
    document.body.classList.add('no-scroll');
    modalStack.push(m);
    paint(root);
    setTimeout(() => { const f = $('input:not([type=hidden]):not([type=file]), textarea, select', root) || $('[data-close]', root); if (f) f.focus(); }, 60);
    return m;
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (modalStack.length) { modalStack[modalStack.length - 1].close(); return; }
      if ($('#cartDrawer').classList.contains('open')) closeCart();
    }
  });
  function confirmBox(message, { ok = 'Ya, lanjutkan', danger = false, title = 'Konfirmasi' } = {}) {
    return new Promise(resolve => {
      let done = false;
      const m = openModal({
        title: esc(title), body: `<p>${message}</p>`,
        foot: `<button class="btn btn-ghost btn-sm" data-no>Batal</button><button class="btn btn-sm ${danger ? '' : 'btn-dark'}" data-yes>${esc(ok)}</button>`,
        onClose: () => { if (!done) resolve(false); }
      });
      $('[data-no]', m.el).onclick = () => m.close();
      $('[data-yes]', m.el).onclick = () => { done = true; m.close(); resolve(true); };
      setTimeout(() => $('[data-yes]', m.el).focus(), 80);
    });
  }
  function promptBox(title, label, { placeholder = '', value = '', textarea = false, required = true, ok = 'Simpan' } = {}) {
    return new Promise(resolve => {
      let done = false;
      const ctl = textarea ? `<textarea id="pbx" maxlength="1000" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input id="pbx" maxlength="300" placeholder="${esc(placeholder)}" value="${esc(value)}">`;
      const m = openModal({
        title: esc(title), body: `<div class="field"><label for="pbx">${esc(label)}</label>${ctl}</div>`,
        foot: `<button class="btn btn-ghost btn-sm" data-no>Batal</button><button class="btn btn-sm btn-dark" data-yes>${esc(ok)}</button>`,
        onClose: () => { if (!done) resolve(null); }
      });
      const go = () => {
        const v = $('#pbx', m.el).value.trim();
        if (required && !v) { $('#pbx', m.el).closest('.field').classList.add('invalid'); return; }
        done = true; m.close(); resolve(v);
      };
      $('[data-no]', m.el).onclick = () => m.close();
      $('[data-yes]', m.el).onclick = go;
      if (!textarea) $('#pbx', m.el).addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
    });
  }
  function lightbox(src, alt = '') {
    openModal({ title: esc(alt || 'Pratinjau'), size: 'wide', body: `<div class="lightbox"><img src="${esc(src)}" alt="${esc(alt)}"></div>` });
  }

  async function copy(text, label = 'Disalin') {
    try { await navigator.clipboard.writeText(text); }
    catch (e) {
      const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.className = 'hp';
      document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (x) { } t.remove();
    }
    toast(label, 'ok', 2000);
  }

  /* ---------------- File helpers ---------------- */
  const toBase64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = () => rej(makeErr('Gagal membaca file.')); r.readAsDataURL(blob); });
  const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(makeErr('Gambar tidak dapat dibaca. Gunakan JPG/PNG atau tangkapan layar.')); i.src = src; });
  async function prepareImage(file, { max = 1600, maxBytes = 2.6 * 1048576, type = 'image/jpeg' } = {}) {
    if (!file) throw makeErr('Pilih file terlebih dahulu.');
    if (file.size > 20 * 1048576) throw makeErr('Ukuran gambar terlalu besar (maks. 20 MB sebelum dikompres).');
    const url = URL.createObjectURL(file);
    try {
      const img = await loadImage(url);
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      let q = .86, blob;
      do { blob = await new Promise(r => c.toBlob(r, type, q)); q -= .12; } while (blob && blob.size > maxBytes && q > .3);
      if (!blob) throw makeErr('Gagal memproses gambar.');
      const base = (file.name || 'gambar').replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 60);
      return { name: base + (type === 'image/webp' ? '.webp' : '.jpg'), mime: type, data: await toBase64(blob), size: blob.size, preview: URL.createObjectURL(blob) };
    } finally { URL.revokeObjectURL(url); }
  }
  function base64ToBlob(b64, mime) {
    const bin = atob(b64);
    const len = bin.length, chunk = 1 << 16, parts = [];
    for (let i = 0; i < len; i += chunk) {
      const n = Math.min(chunk, len - i), arr = new Uint8Array(n);
      for (let j = 0; j < n; j++) arr[j] = bin.charCodeAt(i + j);
      parts.push(arr);
    }
    return new Blob(parts, { type: mime || 'application/octet-stream' });
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  /* ---------------- Keranjang ---------------- */
  const cartKey = x => x.type + ':' + x.id;
  function saveCart() { store.set('cart', state.cart); state.voucher = null; renderCart(); }
  function syncCart() {
    if (!state.catalog) return;
    const before = state.cart.length;
    state.cart = state.cart.filter(x => x.type === 'book' ? bookById(x.id) : bundleById(x.id));
    if (state.cart.length !== before) { store.set('cart', state.cart); toast('Beberapa item di keranjang sudah tidak tersedia dan dihapus.'); }
    renderCart();
  }
  function cartLines() {
    return state.cart.map(x => {
      if (x.type === 'book') { const b = bookById(x.id); return b && { key: cartKey(x), type: 'book', id: b.id, title: b.title, sub: b.author, price: b.price, normal: b.normalPrice, obj: b }; }
      const p = bundleById(x.id); return p && { key: cartKey(x), type: 'bundle', id: p.id, title: p.name, sub: p.bookIds.length + ' buku dalam paket', price: p.price, normal: p.normal, obj: p };
    }).filter(Boolean);
  }
  const cartSubtotal = () => cartLines().reduce((a, l) => a + l.price, 0);
  function inCart(type, id) { return state.cart.some(x => x.type === type && x.id === id); }

  function addToCart(type, id, quiet) {
    if (inCart(type, id)) { if (!quiet) toast('Sudah ada di keranjang.'); return true; }
    if (type === 'book') {
      const inBundle = state.cart.filter(x => x.type === 'bundle').map(x => bundleById(x.id)).find(p => p && p.bookIds.includes(id));
      if (inBundle) { toast(`Buku ini sudah termasuk dalam paket "${inBundle.name}".`); return true; }
      if (!bookById(id)) return false;
    } else {
      const p = bundleById(id);
      if (!p) return false;
      const covering = state.cart.filter(x => x.type === 'bundle').map(x => bundleById(x.id)).find(q => q && p.bookIds.every(b => q.bookIds.includes(b)));
      if (covering) { toast(`Semua buku di paket ini sudah termasuk dalam "${covering.name}".`); return true; }
      const overlap = state.cart.filter(x => x.type === 'bundle').map(x => bundleById(x.id)).filter(q => q && q.bookIds.some(b => p.bookIds.includes(b)));
      if (overlap.length) {
        state.cart = state.cart.filter(x => !(x.type === 'bundle' && overlap.some(q => q.id === x.id)));
        toast(`Paket "${overlap.map(q => q.name).join('", "')}" diganti dengan paket yang lebih lengkap.`, 'ok');
      }
      const removed = state.cart.filter(x => x.type === 'book' && p.bookIds.includes(x.id));
      if (removed.length) {
        state.cart = state.cart.filter(x => !(x.type === 'book' && p.bookIds.includes(x.id)));
        toast(`${removed.length} buku satuan diganti dengan paket — lebih hemat!`, 'ok');
      }
    }
    if (state.cart.length >= 30) { toast('Keranjang penuh.', 'err'); return false; }
    state.cart.push({ type, id });
    saveCart();
    const c = $('#cartCount'); c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    if (!quiet) toast('Ditambahkan ke keranjang', 'ok', 2200);
    $$(`[data-act="add"][data-type="${type}"][data-id="${CSS.escape(id)}"]`).forEach(b => { b.classList.add('in'); b.innerHTML = icon('check'); });
    return true;
  }
  function removeFromCart(key) { state.cart = state.cart.filter(x => cartKey(x) !== key); saveCart(); if (location.hash === '#/checkout') route(); }

  function bundleTips() {
    if (!state.catalog) return [];
    const books = state.cart.filter(x => x.type === 'book').map(x => x.id);
    return state.catalog.bundles.filter(p => !inCart('bundle', p.id)).map(p => {
      const have = p.bookIds.filter(id => books.includes(id));
      const paying = have.reduce((a, id) => a + ((bookById(id) || {}).price || 0), 0);
      return { p, have, paying };
    }).filter(t => t.have.length >= 2 || (t.have.length >= 1 && t.p.price <= t.paying + 1))
      .sort((a, b) => b.have.length / b.p.bookIds.length - a.have.length / a.p.bookIds.length || a.p.price - b.p.price).slice(0, 1);
  }

  function renderCart() {
    const lines = cartLines();
    const n = lines.length;
    const cnt = $('#cartCount');
    cnt.textContent = n; cnt.hidden = !n;
    const body = $('#cartBody'), foot = $('#cartFoot');
    if (!n) {
      body.innerHTML = `<div class="empty"><div class="empty-art">${icon('box')}</div><b>Keranjang masih kosong</b><p class="small">Yuk, pilih buku yang ingin Anda baca.</p><a href="#/" class="btn btn-sm" data-act="close-cart" data-scroll="koleksi">Lihat koleksi</a></div>`;
      foot.innerHTML = '';
      return;
    }
    const tips = bundleTips().map(t => `<div class="cart-tip"><div>${icon('sparkle')} <b>Lebih hemat dengan paket!</b></div><div>"${esc(t.p.name)}" berisi ${t.p.bookIds.length} buku hanya <b>${rupiah(t.p.price)}</b>.</div><button class="btn btn-sm btn-dark" data-act="add" data-type="bundle" data-id="${esc(t.p.id)}">Ganti ke paket</button></div>`).join('');
    body.innerHTML = lines.map(l => `<div class="cart-item">
        ${l.type === 'book' ? bookHTML(l.obj) : `<div class="book-wrap"><div class="book">${coverHTML(state.catalog.books.find(b => b.id === l.obj.bookIds[0]) || { title: l.title })}</div></div>`}
        <div><div class="line-title">${l.type === 'bundle' ? icon('box') + ' ' : ''}${esc(l.title)}</div><div class="line-sub">${esc(l.sub)}</div><div class="price"><b>${rupiah(l.price)}</b>${l.normal > l.price ? `<s>${rupiah(l.normal)}</s>` : ''}</div></div>
        <button class="rm" data-act="rm" data-key="${esc(l.key)}" aria-label="Hapus ${esc(l.title)}">${icon('trash')}</button>
      </div>`).join('') + tips;
    foot.innerHTML = `<div class="totals"><div class="grand"><span>Subtotal</span><span>${rupiah(cartSubtotal())}</span></div></div>
      <a href="#/checkout" class="btn btn-block" data-act="close-cart">Lanjut ke pembayaran ${icon('arrow-r')}</a>
      <div class="secure-note">${icon('shield')}<span>Voucher dapat dimasukkan di halaman berikutnya.</span></div>`;
    paint(body);
  }
  function openCart() {
    renderCart();
    $('#cartDrawer').classList.add('open'); $('#cartDrawer').setAttribute('aria-hidden', 'false');
    $('#scrim').hidden = false; document.body.classList.add('no-scroll');
    setTimeout(() => $('#cartDrawer [data-act="close-cart"]').focus(), 100);
  }
  function closeCart() {
    $('#cartDrawer').classList.remove('open'); $('#cartDrawer').setAttribute('aria-hidden', 'true');
    $('#scrim').hidden = true;
    if (!modalStack.length) document.body.classList.remove('no-scroll');
  }

  /* ---------------- Komponen ---------------- */
  function priceHTML(price, normal, cls = '') { return `<div class="price ${cls}"><b>${rupiah(price)}</b>${normal > price ? `<s>${rupiah(normal)}</s>` : ''}</div>`; }
  function bookCard(b, i = 0) {
    const pct = b.normalPrice > b.price ? Math.round((1 - b.price / b.normalPrice) * 100) : 0;
    const ribbon = pct ? `<span class="ribbon red">${esc(b.discountLabel || 'Diskon')} −${pct}%</span>` : b.featured ? `<span class="ribbon">${icon('star')} Pilihan</span>` : '';
    const added = inCart('book', b.id);
    return `<article class="card reveal" data-delay="${Math.min(i, 8) * 0.05}">
      ${ribbon}
      <a href="#/book/${esc(b.id)}" aria-label="${esc(b.title)}">${bookHTML(b)}</a>
      <div><h3><a href="#/book/${esc(b.id)}">${esc(b.title)}</a></h3><p class="by">${b.series ? `<span class="series-tag">${esc(b.series)}${b.level ? ' · ' + esc(levelShort(b.level)) : ''}</span>` : ''}${esc(b.author)}${b.category ? ' · ' + esc(b.category) : ''}</p></div>
      <div class="card-foot">${priceHTML(b.price, b.normalPrice)}
        <button class="add-btn ${added ? 'in' : ''}" data-act="add" data-type="book" data-id="${esc(b.id)}" aria-label="Tambah ${esc(b.title)} ke keranjang">${icon(added ? 'check' : 'plus')}</button>
      </div></article>`;
  }
  function bundleStack(p) {
    if (safeUrl(p.coverUrl)) return `<div class="bundle-cover"><img src="${esc(p.coverUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"></div>`;
    const all = p.bookIds.map(bookById).filter(Boolean);
    return `<div class="bundle-stack ${all.length > 4 ? 'many' : ''}">${all.slice(0, 7).map(b => bookHTML(b)).join('')}</div>`;
  }
  function bundleCard(p, i = 0) {
    const books = p.bookIds.map(bookById).filter(Boolean);
    return `<article class="bundle reveal" data-delay="${i * 0.08}">
      ${p.badge ? `<span class="ribbon">${icon('sparkle')} ${esc(p.badge)}</span>` : ''}
      ${bundleStack(p)}
      <div><span class="pill red">${icon('box')} ${books.length} buku</span></div>
      <h3><a href="#/bundle/${esc(p.id)}">${esc(p.name)}</a></h3>
      ${p.description ? `<p class="muted small">${esc(p.description)}</p>` : ''}
      <ul>${books.map(b => `<li>${icon('check')}<span>${esc(b.title)}</span></li>`).join('')}</ul>
      <div class="card-foot">${priceHTML(p.price, p.normal, 'big')}${p.save > 0 ? `<span class="save-tag">${icon('tag')} Hemat ${rupiah(p.save)}</span>` : ''}</div>
      <button class="btn btn-block" data-act="buy" data-type="bundle" data-id="${esc(p.id)}">${icon('cart')} Ambil paket ini</button>
    </article>`;
  }
  function skeletonGrid(n = 4) { return `<div class="grid">${Array.from({ length: n }, () => '<div class="skel skel-card"></div>').join('')}</div>`; }

  /* ---------------- Pajangan seri ---------------- */
  const levelShort = lv => LANG_CODE[String(lv).toLowerCase()] || lv;
  function seriesGroups() {
    const map = {};
    state.catalog.books.forEach(b => { if (b.series) (map[b.series] = map[b.series] || []).push(b); });
    return Object.keys(map).map(name => {
      const books = map[name].slice().sort((a, b) => ((CEFR.indexOf(a.level) + 1) || 99) - ((CEFR.indexOf(b.level) + 1) || 99) || a.sort - b.sort);
      const cefr = books.length >= 3 && books.every(b => CEFR.includes(b.level));
      const ids = books.map(b => b.id);
      const bundle = state.catalog.bundles.find(p => p.bookIds.length === ids.length && ids.every(id => p.bookIds.includes(id)));
      return { name, books, cefr, bundle };
    }).filter(g => g.books.length >= 2).sort((a, b) => b.books.length - a.books.length);
  }
  function shelfCta(g) {
    if (!g.bundle) return '';
    const p = g.bundle;
    return `<div class="shelf-cta"><small>${icon('box')} ${esc(p.name)}</small>${priceHTML(p.price, p.normal, 'big')}
      ${p.save ? `<span class="save-tag">${icon('tag')} Hemat ${rupiah(p.save)}</span>` : ''}
      <button class="btn btn-sm" data-act="buy" data-type="bundle" data-id="${esc(p.id)}">${icon('cart')} Ambil ${g.books.length} buku</button></div>`;
  }
  function shelvesHTML() {
    const groups = seriesGroups();
    if (!groups.length) return '';
    return `<section class="section" id="rak"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">Pajangan seri</span><h2>Rak buku Rudi's Box</h2><p>Pilih level atau versi yang paling pas, atau ambil satu seri sekaligus.</p></div></div>
      ${groups.map(g => g.cefr ? `
      <div class="shelf cefr reveal">
        <div class="shelf-head"><div><span class="pill dark">${icon('box')} Seri</span><h3>${esc(g.name)}</h3>
          <p>Naik level dari ${esc(g.books[0].level)} sampai ${esc(g.books[g.books.length - 1].level)}: ${g.books.length} buku materi ${esc(g.books[0].category || '')} berjenjang CEFR.</p></div>${shelfCta(g)}</div>
        <div class="stairs" role="list">${g.books.map((b, i) => `<a role="listitem" class="stair" href="#/book/${esc(b.id)}" data-i="${i}" data-c="${LEVEL_COLOR[b.level] || '#D7140F'}" aria-label="${esc(b.title)}">
          ${bookHTML(b, 'lift')}
          <span class="podium"><b>${esc(b.level)}</b><small>${esc(CEFR_NAME[b.level] || '')}</small><em>${rupiah(b.price)}${b.normalPrice > b.price ? ` <s>${rupiah(b.normalPrice)}</s>` : ''}</em></span></a>`).join('')}</div>
        <p class="stairs-hint small muted">${icon('arrow-r')} Geser untuk melihat semua level</p>
      </div>` : `
      <div class="shelf pair reveal">
        <div class="shelf-head"><div><span class="pill">${icon('book')} Seri</span><h3>${esc(g.name)}</h3>
          <p>Tersedia dalam ${g.books.length} versi: ${g.books.map(b => esc(b.level || b.title)).join(' · ')}.</p></div>${shelfCta(g)}</div>
        <div class="plank-row">${g.books.map(b => `<a class="on-plank" href="#/book/${esc(b.id)}" aria-label="${esc(b.title)}">${bookHTML(b, 'lift')}
          <span class="lv-chip"><b>${esc(levelShort(b.level))}</b><span class="lv-name">${esc(b.level || '')} · </span>${rupiah(b.price)}</span></a>`).join('')}</div>
        <div class="plank" aria-hidden="true"></div>
      </div>`).join('')}
    </div></section>`;
  }
  function seriesStrip(b) {
    if (!b.series) return '';
    const g = seriesGroups().find(x => x.name === b.series);
    if (!g) return '';
    return `<div class="series-strip">
      <div class="ss-head"><span>${icon('box')} Bagian dari seri <b>${esc(g.name)}</b></span>${g.bundle && g.bundle.save ? `<a href="#/bundle/${esc(g.bundle.id)}" class="link-btn">Paket ${g.books.length} buku · hemat ${rupiah(g.bundle.save)}</a>` : ''}</div>
      <div class="ss-row">${g.books.map(x => `<a href="#/book/${esc(x.id)}" class="ss-item ${x.id === b.id ? 'on' : ''}" data-c="${LEVEL_COLOR[x.level] || '#1D1412'}" ${x.id === b.id ? 'aria-current="page"' : ''}>${bookHTML(x)}<span>${esc(levelShort(x.level))}</span></a>`).join('')}</div>
    </div>`;
  }

  /* ---------------- Views ---------------- */
  function viewHome() {
    const s = S(), c = state.catalog;
    const feat = c.books.filter(b => b.featured);
    const stack = [], seen = new Set();
    for (const b of feat.concat(c.books)) { const k = b.series || b.id; if (!seen.has(k)) { seen.add(k); stack.push(b); } if (stack.length === 3) break; }
    const mid = stack.findIndex(b => !b.series); // buku tanpa seri tampil di tengah
    if (stack.length === 3 && mid >= 0 && mid !== 1) { const [m] = stack.splice(mid, 1); stack.splice(1, 0, m); }
    while (stack.length < 3) stack.push({ title: ['Cerita', 'Gagasan', 'Perjalanan'][stack.length], author: 'Rudi Bahruddin' });
    const faq = String(s.faq || '').split('\n').map(l => l.split('|')).filter(p => p.length >= 2 && p[0].trim());
    const photo = safeUrl(s.authorPhotoUrl);
    return `
    <section class="hero">
      <div class="wrap hero-in">
        <div>
          <span class="eyebrow">${icon('sparkle')} ${esc(s.tagline || 'Etalase buku Rudi Bahruddin')}</span>
          <h1>${emph(s.heroTitle || 'Buku yang ditulis *dengan hati*.')}</h1>
          <p class="lead">${esc(s.heroSubtitle || '')}</p>
          <div class="hero-cta">
            <a href="#/" class="btn" data-scroll="koleksi">${icon('book')} Jelajahi koleksi</a>
            ${c.bundles.length ? `<a href="#/" class="btn btn-ghost" data-scroll="paket">${icon('box')} Paket hemat</a>` : ''}
          </div>
          <div class="hero-trust"><span>${icon('qr')} Bayar via QRIS</span><span>${icon('mail')} Kode unduhan via email</span><span>${icon('shield')} Aman & terverifikasi</span></div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <span class="shape s1"></span><span class="shape s2"></span><span class="shape s3"></span><span class="shape s4"></span><span class="shape s5"></span>
          <div class="hero-stack">${stack.map(b => bookHTML(b)).join('')}</div>
        </div>
      </div>
    </section>
    ${feat.length ? `<section class="section"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">Pilihan penulis</span><h2>Mulai dari sini</h2></div></div>
      <div class="featured">${feat.slice(0, 4).map((b, i) => `<article class="feat reveal" data-delay="${i * .08}" data-href="#/book/${esc(b.id)}">
        ${bookHTML(b, 'lift')}
        <div><span class="pill amber">${icon('star')} Unggulan</span><h3>${esc(b.title)}</h3><p>${esc(b.subtitle || b.description)}</p>
        <div class="card-foot">${priceHTML(b.price, b.normalPrice)}<a class="btn btn-sm" href="#/book/${esc(b.id)}">Lihat buku ${icon('arrow-r')}</a></div></div>
      </article>`).join('')}</div></div></section>` : ''}
    ${shelvesHTML()}
    <section class="section" id="koleksi"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">Koleksi</span><h2>Semua buku</h2><p>${c.books.length} judul siap menemani waktu membaca Anda.</p></div></div>
      <div class="toolbar">
        <label class="search">${icon('search')}<input type="search" id="q" placeholder="Cari judul, topik, atau kata kunci…" value="${esc(state.filter.q)}" aria-label="Cari buku" maxlength="80"></label>
        ${c.categories.length > 1 ? `<div class="chips" role="group" aria-label="Kategori"><button class="chip ${!state.filter.cat ? 'on' : ''}" data-act="cat" data-cat="">Semua</button>${c.categories.map(k => `<button class="chip ${state.filter.cat === k ? 'on' : ''}" data-act="cat" data-cat="${esc(k)}">${esc(k)}</button>`).join('')}</div>` : ''}
      </div>
      <div id="bookGrid">${gridHTML()}</div>
    </div></section>
    ${c.bundles.length ? `<section class="section" id="paket"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">Paket hemat</span><h2>Beli sekaligus, lebih murah</h2><p>Harga spesial untuk pembelian beberapa buku sekaligus.</p></div></div>
      <div class="bundles">${c.bundles.map(bundleCard).join('')}</div></div></section>` : ''}
    <section class="section" id="cara"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">Cara membeli</span><h2>Empat langkah mudah</h2></div></div>
      <div class="steps">
        <div class="step reveal"><div class="step-ic">${icon('cart')}</div><h4>Pilih buku</h4><p>Masukkan buku atau paket ke keranjang, gunakan voucher bila ada.</p></div>
        <div class="step reveal" data-delay=".08"><div class="step-ic">${icon('qr')}</div><h4>Bayar via QRIS</h4><p>Pindai QRIS dari e-wallet atau m-banking, bayar sesuai nominal.</p></div>
        <div class="step reveal" data-delay=".16"><div class="step-ic">${icon('upload')}</div><h4>Kirim bukti</h4><p>Unggah tangkapan layar bukti pembayaran di halaman pesanan.</p></div>
        <div class="step reveal" data-delay=".24"><div class="step-ic">${icon('download')}</div><h4>Unduh buku</h4><p>Setelah diverifikasi, kode unduhan dikirim ke email Anda.</p></div>
      </div></div></section>
    ${s.aboutText ? `<section class="section"><div class="wrap"><div class="about reveal">
      <div class="about-photo ${photo ? '' : 'logo'}"><img src="${esc(photo || 'assets/img/logo.png')}" alt="" referrerpolicy="no-referrer" loading="lazy"></div>
      <div><span class="kicker">${esc(s.aboutTitle || 'Tentang penulis')}</span><h2>Rudi Bahruddin</h2><p>${esc(s.aboutText)}</p></div>
    </div></div></section>` : ''}
    ${faq.length ? `<section class="section" id="faq"><div class="wrap">
      <div class="section-head reveal"><div><span class="kicker">FAQ</span><h2>Pertanyaan yang sering diajukan</h2></div></div>
      <div class="faq">${faq.map(([q, ...a]) => `<details class="reveal"><summary>${esc(q.trim())}${icon('chev-d')}</summary><p>${esc(a.join('|').trim())}</p></details>`).join('')}</div>
    </div></section>` : ''}`;
  }
  function filteredBooks() {
    const q = state.filter.q.trim().toLowerCase();
    return state.catalog.books.filter(b => (!state.filter.cat || b.category === state.filter.cat) &&
      (!q || [b.title, b.subtitle, b.author, b.category, b.series, b.level, (b.tags || []).join(' '), b.description].join(' ').toLowerCase().includes(q)));
  }
  function gridHTML() {
    const list = filteredBooks();
    if (!list.length) return `<div class="empty"><div class="empty-art">${icon('search')}</div><b>Buku tidak ditemukan</b><p class="small">Coba kata kunci lain atau pilih kategori "Semua".</p></div>`;
    return `<div class="grid">${list.map(bookCard).join('')}</div>`;
  }
  function mountHome(root) {
    const q = $('#q', root);
    if (q) q.addEventListener('input', debounce(() => {
      state.filter.q = q.value;
      $('#bookGrid').innerHTML = gridHTML(); paint($('#bookGrid')); reveal($('#bookGrid'));
    }, 200));
    $$('.feat[data-href]', root).forEach(el => el.addEventListener('click', e => { if (!e.target.closest('a,button')) location.hash = el.dataset.href; }));
    if (state.pendingScroll) { const id = state.pendingScroll; state.pendingScroll = null; setTimeout(() => scrollToId(id), 80); }
  }

  function viewBook(id) {
    const b = bookById(id);
    if (!b) return view404();
    const bundles = state.catalog.bundles.filter(p => p.bookIds.includes(b.id)).sort((x, y) => x.bookIds.length - y.bookIds.length).slice(0, 2);
    const others = state.catalog.books.filter(x => x.id !== b.id).slice(0, 4);
    const pct = b.normalPrice > b.price ? Math.round((1 - b.price / b.normalPrice) * 100) : 0;
    const meta = [b.series && ['box', 'Seri ' + b.series], b.level && ['star', CEFR.includes(b.level) ? 'Level ' + b.level + ' · ' + CEFR_NAME[b.level] : 'Versi ' + b.level], b.category && ['tag', b.category], b.format && ['file', b.format], b.pages && ['book', b.pages + ' halaman'], b.language && ['info', b.language], b.year && ['clock', b.year]].filter(Boolean);
    document.title = b.title + " — Rudi's Box";
    return `<div class="wrap">
      <a href="#/" class="back" data-scroll="koleksi">${icon('arrow-l')} Kembali ke koleksi</a>
      <div class="detail">
        <div class="detail-art">${bookHTML(b, 'lift')}</div>
        <div>
          ${pct ? `<span class="pill red">${icon('percent')} ${esc(b.discountLabel || 'Diskon')} ${pct}%</span> ` : ''}${b.featured ? `<span class="pill amber">${icon('star')} Pilihan penulis</span>` : ''}
          <h1>${esc(b.title)}</h1>
          ${b.subtitle ? `<p class="subtitle">${esc(b.subtitle)}</p>` : ''}
          <p class="muted">oleh <b>${esc(b.author)}</b></p>
          <div class="meta">${meta.map(([i, t]) => `<span class="pill">${icon(i)} ${esc(t)}</span>`).join('')}${b.isbn ? `<span class="pill">ISBN ${esc(b.isbn)}</span>` : ''}</div>
          <div class="buybox">
            ${priceHTML(b.price, b.normalPrice, 'big')}
            <div class="row">
              <button class="btn" data-act="buy" data-type="book" data-id="${esc(b.id)}">${icon('cart')} Beli sekarang</button>
              <button class="btn btn-ghost" data-act="add" data-type="book" data-id="${esc(b.id)}">${icon('plus')} Tambah ke keranjang</button>
            </div>
            ${safeUrl(b.previewUrl) ? `<a href="${esc(b.previewUrl)}" target="_blank" rel="noopener noreferrer" class="link-btn">${icon('eye')} Baca cuplikan gratis</a>` : ''}
            <div class="secure-note">${icon('shield')}<span>Bayar via QRIS. File e-book dikirim lewat kode unduhan ke email Anda setelah pembayaran diverifikasi.</span></div>
          </div>
          ${seriesStrip(b)}
          <h3>Tentang buku ini</h3>
          <div class="desc">${richText(b.description || 'Deskripsi belum tersedia.')}</div>
          ${bundles.map(p => `<div class="upsell"><div><b>${icon('sparkle')} Lebih hemat dalam paket "${esc(p.name)}"</b><span class="small">${p.bookIds.length} buku hanya ${rupiah(p.price)}${p.save ? ` — hemat ${rupiah(p.save)}` : ''}</span></div><a class="btn btn-sm btn-dark" href="#/bundle/${esc(p.id)}">Lihat paket</a></div>`).join('')}
        </div>
      </div>
      ${others.length ? `<section class="section"><div class="section-head"><div><span class="kicker">Lainnya</span><h2>Buku lain dari Rudi's Box</h2></div></div><div class="grid">${others.map(bookCard).join('')}</div></section>` : ''}
    </div>`;
  }

  function viewBundle(id) {
    const p = bundleById(id);
    if (!p) return view404();
    const books = p.bookIds.map(bookById).filter(Boolean);
    document.title = p.name + " — Rudi's Box";
    return `<div class="wrap">
      <a href="#/" class="back" data-scroll="paket">${icon('arrow-l')} Kembali ke paket</a>
      <div class="detail">
        <div class="detail-art">${bundleStack(p)}</div>
        <div>
          <span class="pill red">${icon('box')} Paket ${books.length} buku</span> ${p.badge ? `<span class="pill amber">${esc(p.badge)}</span>` : ''}
          <h1>${esc(p.name)}</h1>
          ${p.description ? `<div class="desc">${richText(p.description)}</div>` : ''}
          <div class="buybox">
            <div class="card-foot">${priceHTML(p.price, p.normal, 'big')}${p.save ? `<span class="save-tag">${icon('tag')} Hemat ${rupiah(p.save)}</span>` : ''}</div>
            <div class="row">
              <button class="btn" data-act="buy" data-type="bundle" data-id="${esc(p.id)}">${icon('cart')} Beli paket</button>
              <button class="btn btn-ghost" data-act="add" data-type="bundle" data-id="${esc(p.id)}">${icon('plus')} Tambah ke keranjang</button>
            </div>
          </div>
          <h3>Isi paket</h3>
          <div class="line-items">${books.map(b => `<a class="line" href="#/book/${esc(b.id)}">${bookHTML(b)}<div><div class="line-title">${esc(b.title)}</div><div class="line-sub">${esc(b.author)}</div></div><div class="line-price">${b.normalPrice > b.price ? `<s>${rupiah(b.normalPrice)}</s>` : ''}${rupiah(b.price)}</div></a>`).join('')}</div>
        </div>
      </div></div>`;
  }

  function viewCheckout() {
    const lines = cartLines();
    document.title = "Checkout — Rudi's Box";
    if (!lines.length) return `<div class="wrap full-state"><div class="empty-art">${icon('cart')}</div><h1>Keranjang kosong</h1><p class="muted">Tambahkan buku terlebih dahulu sebelum checkout.</p><p><a href="#/" class="btn" data-scroll="koleksi">Lihat koleksi</a></p></div>`;
    const buyer = store.get('buyer', {});
    return `<div class="wrap">
      <div class="page-title"><span class="kicker">Checkout</span><h1>Selesaikan pesanan Anda</h1><p class="muted">Isi data dengan benar. Kode unduhan akan dikirim ke email Anda.</p></div>
      <div class="checkout">
        <form class="panel" id="coForm" novalidate autocomplete="on">
          <h3>${icon('user')} Data pembeli</h3>
          <div class="form-grid">
            <div class="field"><label for="coName">Nama lengkap</label><input id="coName" name="name" autocomplete="name" maxlength="80" required value="${esc(buyer.name || '')}" placeholder="Nama sesuai identitas"><span class="err"></span></div>
            <div class="form-grid two">
              <div class="field"><label for="coEmail">Alamat email</label><input id="coEmail" name="email" type="email" inputmode="email" autocomplete="email" maxlength="120" required value="${esc(buyer.email || '')}" placeholder="nama@email.com"><span class="hint">Kode unduhan dikirim ke sini.</span><span class="err"></span></div>
              <div class="field"><label for="coWa">No. WhatsApp</label><div class="input-group"><span class="addon">+62</span><input id="coWa" name="wa" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="16" required value="${esc(buyer.wa ? String(buyer.wa).replace(/^62/, '') : '')}" placeholder="812xxxxxxxx"></div><span class="err"></span></div>
            </div>
            <input class="hp" type="text" name="website" id="coWeb" tabindex="-1" autocomplete="off" aria-hidden="true">
            <label class="check"><input type="checkbox" id="coRemember" ${buyer.name ? 'checked' : ''}><span>Ingat data saya di perangkat ini untuk pembelian berikutnya.</span></label>
            <label class="check"><input type="checkbox" id="coAgree" required><span>Saya memahami bahwa produk berupa <b>file digital</b> untuk penggunaan pribadi, tidak dapat dikembalikan, dan <b>tidak boleh disebarluaskan</b>.</span></label>
            <button class="btn btn-block" type="submit" id="coSubmit">${icon('lock')} Buat pesanan &amp; bayar</button>
            <div class="secure-note">${icon('shield')}<span>Data Anda hanya digunakan untuk memproses pesanan dan mengirim kode unduhan. Harga dihitung ulang di server sehingga tidak dapat dimanipulasi.</span></div>
          </div>
        </form>
        <aside class="panel summary">
          <h3>${icon('receipt')} Ringkasan</h3>
          <div class="line-items">${lines.map(l => `<div class="line">${l.type === 'book' ? bookHTML(l.obj) : bookHTML(bookById(l.obj.bookIds[0]) || { title: l.title })}<div><div class="line-title">${esc(l.title)}</div><div class="line-sub">${esc(l.sub)}</div></div><div class="line-price">${l.normal > l.price ? `<s>${rupiah(l.normal)}</s>` : ''}${rupiah(l.price)}</div></div>`).join('')}</div>
          <div class="field" id="vBox"></div>
          <div class="totals" id="coTotals"></div>
        </aside>
      </div></div>`;
  }
  function mountCheckout(root) {
    const form = $('#coForm', root);
    if (!form) return;
    const renderVoucher = () => {
      const v = state.voucher;
      $('#vBox').innerHTML = v ? `<div class="voucher-ok"><span>${icon('tag')} ${esc(v.code)} — hemat ${rupiah(v.discount)}</span><button type="button" class="link-btn" id="vDel">Hapus</button></div>`
        : `<label for="vCode">Punya kode voucher?</label><div class="voucher-row"><input class="input" id="vCode" maxlength="24" placeholder="KODEVOUCHER" autocomplete="off"><button type="button" class="btn btn-dark btn-sm" id="vApply">Pakai</button></div><span class="err" id="vErr"></span>`;
      const sub = cartSubtotal(), disc = v ? v.discount : 0;
      $('#coTotals').innerHTML = `<div><span>Subtotal</span><span>${rupiah(sub)}</span></div>
        ${disc ? `<div class="disc"><span>Voucher ${esc(v.code)}</span><span>−${rupiah(disc)}</span></div>` : ''}
        ${S().uniqueCodeEnabled ? `<div class="muted small"><span>Kode unik verifikasi</span><span>+ otomatis</span></div>` : ''}
        <div class="grand"><span>Total</span><span>${rupiah(sub - disc)}${S().uniqueCodeEnabled ? '<small class="muted">*</small>' : ''}</span></div>
        ${S().uniqueCodeEnabled ? `<p class="small muted">*Ditambah kode unik 3 digit agar pembayaran Anda mudah dikenali.</p>` : ''}`;
      if (v) $('#vDel').onclick = () => { state.voucher = null; renderVoucher(); };
      else {
        const apply = async () => {
          const code = $('#vCode').value.trim().toUpperCase();
          const btn = $('#vApply');
          if (!/^[A-Z0-9_-]{3,24}$/.test(code)) { $('#vErr').textContent = 'Kode voucher tidak valid.'; return; }
          btn.classList.add('loading'); $('#vErr').textContent = '';
          try {
            const r = await api('checkVoucher', { code, items: state.cart, email: $('#coEmail').value.trim() });
            state.voucher = { code: r.code, discount: r.discount };
            renderVoucher(); toast(`Voucher ${r.code} dipakai: hemat ${rupiah(r.discount)}`, 'ok');
          } catch (e) { $('#vErr').textContent = e.message; btn.classList.remove('loading'); }
        };
        $('#vApply').onclick = apply;
        $('#vCode').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); apply(); } });
      }
    };
    renderVoucher();

    const setErr = (id, msg) => { const f = $(id).closest('.field'); f.classList.toggle('invalid', !!msg); $('.err', f).textContent = msg || ''; return !msg; };
    $$('input', form).forEach(i => i.addEventListener('input', () => { const f = i.closest('.field'); if (f) { f.classList.remove('invalid'); const e = $('.err', f); if (e) e.textContent = ''; } }));

    form.addEventListener('submit', async e => {
      e.preventDefault();
      const name = $('#coName').value.trim().replace(/\s+/g, ' ');
      const email = $('#coEmail').value.trim().toLowerCase();
      const wa = normWa($('#coWa').value);
      let ok = setErr('#coName', name.length < 3 ? 'Isi nama lengkap (min. 3 huruf).' : '');
      ok = setErr('#coEmail', !isEmail(email) ? 'Format email belum benar.' : '') && ok;
      ok = setErr('#coWa', !isWa(wa) ? 'Nomor WhatsApp belum benar. Contoh: 812xxxxxxxx' : '') && ok;
      if (!$('#coAgree').checked) { toast('Centang persetujuan pembelian terlebih dahulu.', 'err'); ok = false; }
      if (!ok) { const f = $('.field.invalid input', form); if (f) f.focus(); return; }
      const btn = $('#coSubmit');
      btn.classList.add('loading'); btn.innerHTML = icon('refresh') + ' Memproses pesanan…';
      try {
        const order = await api('createOrder', { name, email, wa, items: state.cart, voucher: state.voucher ? state.voucher.code : '', agree: true, website: $('#coWeb').value });
        if ($('#coRemember').checked) store.set('buyer', { name, email, wa }); else store.del('buyer');
        saveOrderRef(order.id, email);
        state.cart = []; saveCart();
        sessionStorage.setItem('rb_new_' + order.id, '1');
        location.hash = '#/order/' + order.id;
      } catch (err) {
        toast(err.message, 'err', 5000);
        btn.classList.remove('loading'); btn.innerHTML = icon('lock') + ' Buat pesanan &amp; bayar';
        if (/voucher/i.test(err.message)) { state.voucher = null; renderVoucher(); }
        if (err.code === 'ITEM_UNAVAILABLE') refreshCatalog(true);
      }
    });
  }

  function saveOrderRef(id, email) {
    const refs = store.get('orders', []).filter(r => r.id !== id);
    refs.unshift({ id, email, t: Date.now() });
    store.set('orders', refs.slice(0, 10));
  }
  const orderRef = id => store.get('orders', []).find(r => r.id === id);

  const STATUS_INFO = {
    PENDING: ['Menunggu pembayaran', 'amber'], REVIEW: ['Sedang diverifikasi', 'blue'], PAID: ['Lunas', 'green'],
    REJECTED: ['Perlu bukti ulang', 'red'], EXPIRED: ['Kedaluwarsa', ''], CANCELLED: ['Dibatalkan', '']
  };

  function viewOrder(id) {
    document.title = 'Pesanan ' + id + " — Rudi's Box";
    return `<div class="wrap"><div class="page-title"><span class="kicker">Pesanan</span><h1 class="order-id">${esc(id)}</h1></div><div id="orderBox"><div class="order-wrap"><div class="skel skel-card"></div><div class="skel skel-card"></div></div></div></div>`;
  }
  async function mountOrder(root, id) {
    const ref = orderRef(id);
    if (!ref) return askEmailForOrder(id);
    try { await loadOrder(id, ref.email); } catch (e) { /* sudah ditangani */ }
  }
  function askEmailForOrder(id) {
    $('#orderBox').innerHTML = `<div class="narrow"><form class="panel" id="oeForm"><h3>${icon('lock')} Verifikasi pemilik pesanan</h3><p class="muted small">Masukkan email yang digunakan saat memesan untuk membuka pesanan ini.</p><div class="field"><label for="oeEmail">Email</label><input id="oeEmail" type="email" required maxlength="120" autocomplete="email"></div><p></p><button class="btn btn-block">Buka pesanan</button></form></div>`;
    $('#oeForm').addEventListener('submit', async e => {
      e.preventDefault();
      const email = $('#oeEmail').value.trim().toLowerCase();
      if (!isEmail(email)) return toast('Format email belum benar.', 'err');
      try { await loadOrder(id, email); saveOrderRef(id, email); } catch (x) { }
    });
  }
  async function loadOrder(id, email, quiet) {
    let o;
    try { o = await api('getOrder', { orderId: id, email }); }
    catch (e) {
      if (!quiet) { if (e.code === 'NOT_FOUND') { askEmailForOrder(id); } toast(e.message, 'err', 5000); }
      throw e;
    }
    renderOrder(o, email);
    return o;
  }
  function renderOrder(o, email) {
    const box = $('#orderBox');
    if (!box) return;
    state.cleanup.forEach(f => f()); state.cleanup = [];
    const [label, color] = STATUS_INFO[o.status] || [o.status, ''];
    const stepIdx = { PENDING: 0, REJECTED: 0, REVIEW: 1, PAID: 2 }[o.status];
    const s = S();
    const qris = safeUrl(o.payment.qrisUrl) || CFG.QRIS_IMAGE || 'assets/img/qris.png';
    const totalStr = String(o.total);
    const amountHTML = o.uniqueCode ? rupiah(o.total).replace(/(\d{3})$/, '<em>$1</em>') : rupiah(o.total);
    const wa = s.whatsapp ? `https://wa.me/${encodeURIComponent(s.whatsapp)}?text=${encodeURIComponent(`Halo admin Rudi's Box, saya ingin bertanya tentang pesanan ${o.id}.`)}` : '';
    let main = '';
    if (o.status === 'PENDING' || o.status === 'REJECTED') {
      main = `${o.status === 'REJECTED' ? `<div class="callout bad">${icon('alert')}<div><b>Bukti pembayaran belum dapat diverifikasi.</b><br>Alasan: ${esc(o.rejectReason || '-')}<br>Silakan unggah ulang bukti yang benar.</div></div><p></p>` : ''}
        <div class="panel">
          <h3>${icon('qr')} Bayar dengan QRIS</h3>
          <div class="pay-card">
            <div class="qris-frame"><img src="${esc(qris)}" alt="Kode QRIS ${esc(o.payment.merchant)}" data-act="zoom" data-src="${esc(qris)}" referrerpolicy="no-referrer"><span class="scanline"></span></div>
            <div>
              <p class="muted small">Merchant: <b>${esc(o.payment.merchant || 'QRIS')}</b></p>
              <div class="amount-box"><div><small>Total yang harus dibayar</small><b>${amountHTML}</b></div><button class="icon-btn" data-act="copy" data-copy="${esc(totalStr)}" data-label="Nominal disalin" aria-label="Salin nominal">${icon('copy')}</button></div>
              ${o.uniqueCode ? `<p class="small muted">Mohon bayar <b>tepat sampai 3 digit terakhir</b> agar pembayaran mudah dicocokkan.</p>` : ''}
              <p><span class="countdown" id="cd">${icon('clock')} <span>--:--:--</span></span></p>
              <ol class="pay-steps"><li>Buka aplikasi e-wallet / m-banking yang mendukung QRIS.</li><li>Pindai kode QRIS di samping (ketuk untuk memperbesar).</li><li>Masukkan nominal <b>${rupiah(o.total)}</b>, lalu bayar.</li><li>Simpan tangkapan layar bukti bayar, lalu unggah di bawah.</li></ol>
            </div>
          </div>
        </div><p></p>
        ${uploadPanel(o)}`;
    } else if (o.status === 'REVIEW') {
      main = `<div class="panel state-card"><div class="state-art review">${icon('clock')}</div><h2>Bukti pembayaran sedang diverifikasi</h2>
        <p class="muted">Diterima ${fmtDate(o.proofAt)} WIB. Kode unduhan akan dikirim ke <b>${esc(o.email)}</b> setelah pembayaran diverifikasi admin. Halaman ini diperbarui otomatis.</p>
        <p><button class="btn btn-ghost btn-sm" id="reupBtn">${icon('upload')} Ganti bukti pembayaran</button></p><div id="reupBox"></div></div>`;
    } else if (o.status === 'PAID') {
      main = `<div class="panel state-card" id="paidCard"><div class="state-art paid">${icon('check')}</div><h2>Pembayaran terverifikasi! 🎉</h2>
        <p class="muted">Terima kasih, ${esc(o.name)}. Kode unduhan sudah dikirim ke <b>${esc(o.email)}</b>. Periksa juga folder Spam / Promosi.</p>
        <p><a href="#/download" class="btn">${icon('download')} Unduh buku sekarang</a></p>
        <p class="small muted">Kode berlaku sampai ${fmtDate(o.codeExpires)} WIB.</p></div>`;
    } else {
      main = `<div class="panel state-card"><div class="state-art gray">${icon(o.status === 'EXPIRED' ? 'clock' : 'x')}</div><h2>Pesanan ${o.status === 'EXPIRED' ? 'sudah kedaluwarsa' : 'dibatalkan'}</h2>
        <p class="muted">Pesanan ini tidak dapat dibayar lagi. Jika Anda sudah membayar, hubungi admin dengan menyertakan nomor pesanan.</p>
        <p><a href="#/" class="btn" data-scroll="koleksi">Belanja lagi</a></p></div>`;
    }
    box.innerHTML = `<div class="order-wrap view-enter">
      <div>
        <div class="stepper" aria-label="Status pesanan">
          <span class="bar" id="stBar"></span>
          ${['Pembayaran', 'Verifikasi', 'Unduh buku'].map((t, i) => `<div class="st ${stepIdx > i ? 'done' : stepIdx === i ? 'now' : ''}"><i>${stepIdx > i || (o.status === 'PAID' && i === 2) ? icon('check') : i + 1}</i>${t}</div>`).join('')}
        </div>
        ${main}
      </div>
      <aside class="panel summary">
        <h3>${icon('receipt')} Rincian pesanan</h3>
        <p><span class="pill ${color}">${esc(label)}</span></p>
        <div class="order-meta"><div><span>Tanggal</span><span>${fmtDate(o.createdAt)}</span></div><div><span>Nama</span><span>${esc(o.name)}</span></div><div><span>Email</span><span>${esc(o.email)}</span></div></div>
        <div class="line-items">${o.items.map(l => `<div class="line">${bookHTML(lineCoverObj(l))}<div><div class="line-title">${esc(l.title)}</div><div class="line-sub">${l.type === 'bundle' ? 'Paket ' + l.count + ' buku' : 'E-book'}</div></div><div class="line-price">${rupiah(l.price)}</div></div>`).join('')}</div>
        <div class="totals"><div><span>Subtotal</span><span>${rupiah(o.subtotal)}</span></div>
          ${o.voucherDiscount ? `<div class="disc"><span>Voucher ${esc(o.voucherCode)}</span><span>−${rupiah(o.voucherDiscount)}</span></div>` : ''}
          ${o.uniqueCode ? `<div class="muted"><span>Kode unik</span><span>+${rupiah(o.uniqueCode)}</span></div>` : ''}
          <div class="grand"><span>Total</span><span>${rupiah(o.total)}</span></div></div>
        <p></p>
        <button class="btn btn-ghost btn-sm btn-block" data-act="copy" data-copy="${esc(o.id)}" data-label="Nomor pesanan disalin">${icon('copy')} Salin nomor pesanan</button>
        ${wa ? `<p></p><a class="btn btn-ghost btn-sm btn-block" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">${icon('wa')} Tanya admin via WhatsApp</a>` : ''}
      </aside></div>`;
    paint(box);
    const bar = $('#stBar');
    if (bar) requestAnimationFrame(() => bar.style.width = (stepIdx === undefined ? 0 : stepIdx * 34) + '%');

    if (o.status === 'PENDING' || o.status === 'REJECTED') {
      const cd = $('#cd span');
      const tick = () => {
        const left = o.expiresAt - Date.now();
        if (left <= 0) { cd.textContent = 'Waktu habis'; clearInterval(t); return; }
        const h = Math.floor(left / 3600000), m = Math.floor(left % 3600000 / 60000), sec = Math.floor(left % 60000 / 1000);
        cd.textContent = `Bayar dalam ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
      };
      tick(); const t = setInterval(tick, 1000); state.cleanup.push(() => clearInterval(t));
      mountUpload(o, email, false);
      if (sessionStorage.getItem('rb_new_' + o.id)) { sessionStorage.removeItem('rb_new_' + o.id); toast('Pesanan dibuat! Detail juga dikirim ke email Anda.', 'ok', 4500); }
    }
    if (o.status === 'REVIEW') {
      const t = setInterval(() => loadOrder(o.id, email, true).catch(() => { }), 30000);
      state.cleanup.push(() => clearInterval(t));
      $('#reupBtn').onclick = () => { $('#reupBox').innerHTML = '<p></p>' + uploadPanel(o, true); $('#reupBtn').remove(); mountUpload(o, email, true); };
    }
    if (o.status === 'PAID' && sessionStorage.getItem('rb_cel_' + o.id) !== '1') { sessionStorage.setItem('rb_cel_' + o.id, '1'); confetti($('#paidCard')); }
  }
  function lineCoverObj(l) {
    if (l.type === 'book') return bookById(l.id) || { title: l.title };
    const p = bundleById(l.id);
    return (p && bookById(p.bookIds[0])) || { title: l.title };
  }
  function uploadPanel(o, replace) {
    return `<form class="panel" id="upForm" novalidate>
      <h3>${icon('upload')} ${replace ? 'Ganti' : 'Kirim'} bukti pembayaran</h3>
      <label class="dropzone" id="drop" for="upFile">${icon('image')}<b>Ketuk untuk memilih atau seret file ke sini</b><span class="small muted">JPG, PNG, WEBP, atau PDF · maks. 3 MB (gambar dikompres otomatis)</span><input type="file" id="upFile" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"></label>
      <div id="upPrev"></div><p></p>
      <div class="form-grid two">
        <div class="field"><label for="upPayer">Nama pengirim di aplikasi</label><input id="upPayer" maxlength="80" value="${esc(o.name)}" placeholder="Nama akun e-wallet/bank"></div>
        <div class="field"><label for="upNote">Catatan (opsional)</label><input id="upNote" maxlength="300" placeholder="mis. bayar via DANA"></div>
      </div><p></p>
      <button class="btn btn-block btn-green" id="upBtn" type="submit">${icon('check')} Kirim bukti pembayaran</button>
    </form>`;
  }
  function mountUpload(o, email, replace) {
    const form = $('#upForm'); if (!form) return;
    let prepared = null;
    const input = $('#upFile'), drop = $('#drop');
    const handle = async file => {
      if (!file) return;
      $('#upPrev').innerHTML = `<p class="small muted"><span class="spinner"></span> Menyiapkan file…</p>`;
      try {
        if (file.type === 'application/pdf') {
          if (file.size > 3 * 1048576) throw makeErr('PDF maksimal 3 MB.');
          prepared = { name: file.name.slice(0, 80), mime: 'application/pdf', data: await toBase64(file), size: file.size };
          $('#upPrev').innerHTML = `<p></p><div class="preview"><div class="file-ic">${icon('file')}</div><div><b>${esc(file.name)}</b><div class="small muted">${fmtSize(file.size)}</div></div></div>`;
        } else {
          prepared = await prepareImage(file);
          $('#upPrev').innerHTML = `<p></p><div class="preview"><img src="${esc(prepared.preview)}" alt="Pratinjau bukti"><div><b>${esc(prepared.name)}</b><div class="small muted">${fmtSize(prepared.size)} · siap dikirim</div></div></div>`;
        }
      } catch (e) { prepared = null; $('#upPrev').innerHTML = `<p></p><div class="callout bad">${icon('alert')}<span>${esc(e.message)}</span></div>`; }
    };
    input.addEventListener('change', () => handle(input.files[0]));
    ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('drag'); }));
    drop.addEventListener('drop', e => handle(e.dataTransfer.files[0]));
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!prepared) return toast('Pilih file bukti pembayaran terlebih dahulu.', 'err');
      const btn = $('#upBtn');
      btn.classList.add('loading'); btn.innerHTML = icon('refresh') + ' Mengirim…';
      try {
        const res = await api('uploadProof', { orderId: o.id, email, file: { name: prepared.name, mime: prepared.mime, data: prepared.data }, payerName: $('#upPayer').value, note: $('#upNote').value, replace: !!replace }, { timeout: 90000 });
        toast('Bukti pembayaran terkirim. Terima kasih!', 'ok', 4000);
        renderOrder(res, email);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) { toast(err.message, 'err', 5000); btn.classList.remove('loading'); btn.innerHTML = icon('check') + ' Kirim bukti pembayaran'; }
    });
  }

  function confetti(host) {
    if (!host || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const colors = ['#D7140F', '#FFB22E', '#1C9A5A', '#2563EB', '#1D1412'];
    const wrap = document.createElement('div'); wrap.className = 'confetti';
    for (let i = 0; i < 70; i++) {
      const p = document.createElement('i');
      p.style.setProperty('--x', (Math.random() * 2 - 1) * 260 + 'px');
      p.style.setProperty('--y', (-120 - Math.random() * 220) + 'px');
      p.style.setProperty('--r', Math.random() * 720 + 'deg');
      p.style.setProperty('--c', colors[i % colors.length]);
      p.style.setProperty('--t', (0.9 + Math.random() * 0.9) + 's');
      wrap.appendChild(p);
    }
    host.appendChild(wrap);
    setTimeout(() => wrap.remove(), 2200);
  }

  function viewStatus() {
    document.title = "Cek Pesanan — Rudi's Box";
    const refs = store.get('orders', []);
    return `<div class="narrow">
      <div class="page-title center"><span class="kicker">Cek pesanan</span><h1>Lacak status pesanan</h1><p class="muted">Masukkan nomor pesanan (contoh: RB241220-ABC123) dan email Anda.</p></div>
      <form class="panel" id="stForm" novalidate>
        <div class="form-grid">
          <div class="field"><label for="stId">Nomor pesanan</label><input id="stId" maxlength="20" required placeholder="RB______-______" class="mono" autocomplete="off"></div>
          <div class="field"><label for="stEmail">Email</label><input id="stEmail" type="email" maxlength="120" required autocomplete="email" value="${esc((store.get('buyer', {}) || {}).email || '')}"></div>
          <button class="btn btn-block">${icon('search')} Cek pesanan</button>
        </div>
      </form>
      ${refs.length ? `<p></p><div class="panel"><h3>${icon('list')} Pesanan di perangkat ini</h3><div class="my-orders">${refs.map(r => `<a href="#/order/${esc(r.id)}"><span class="order-id">${esc(r.id)}</span><span class="muted small">${fmtDate(r.t, false)} ${icon('arrow-r')}</span></a>`).join('')}</div></div>` : ''}
    </div>`;
  }
  function mountStatus() {
    const f = $('#stForm'); if (!f) return;
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const id = $('#stId').value.trim().toUpperCase(), email = $('#stEmail').value.trim().toLowerCase();
      if (!/^RB\d{6}-[A-Z0-9]{6}$/.test(id)) return toast('Format nomor pesanan belum benar.', 'err');
      if (!isEmail(email)) return toast('Format email belum benar.', 'err');
      const btn = $('button', f); btn.classList.add('loading');
      try { await api('getOrder', { orderId: id, email }); saveOrderRef(id, email); location.hash = '#/order/' + id; }
      catch (x) { toast(x.message, 'err', 5000); btn.classList.remove('loading'); }
    });
  }

  function viewDownload() {
    document.title = "Unduh Buku — Rudi's Box";
    return `<div class="narrow">
      <div class="page-title center"><span class="kicker">Unduh buku</span><h1>Ambil buku Anda</h1><p class="muted">Masukkan email pembelian dan kode unduhan yang kami kirim lewat email.</p></div>
      <form class="panel" id="dlForm" novalidate autocomplete="off">
        <div class="form-grid">
          <div class="field"><label for="dlEmail">Email pembelian</label><input id="dlEmail" type="email" maxlength="120" required autocomplete="email" value="${esc((store.get('buyer', {}) || {}).email || '')}"></div>
          <div class="field"><label for="dlCode">Kode unduhan</label><input id="dlCode" class="code-input" maxlength="14" required placeholder="XXXX-XXXX-XXXX" autocomplete="one-time-code" spellcheck="false"></div>
          <button class="btn btn-block">${icon('key')} Buka unduhan</button>
          <div class="secure-note">${icon('lock')}<span>Kode bersifat rahasia dan hanya berlaku bersama email Anda. Jangan bagikan kepada siapa pun.</span></div>
        </div>
      </form>
      <div id="dlList"></div>
    </div>`;
  }
  function mountDownload() {
    const f = $('#dlForm'); if (!f) return;
    const code = $('#dlCode');
    code.addEventListener('input', () => {
      const raw = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
      code.value = raw.match(/.{1,4}/g) ? raw.match(/.{1,4}/g).join('-') : '';
    });
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const email = $('#dlEmail').value.trim().toLowerCase(), c = code.value.replace(/[^A-Z0-9]/gi, '').toUpperCase();
      if (!isEmail(email)) return toast('Format email belum benar.', 'err');
      if (c.length !== 12) return toast('Kode unduhan terdiri dari 12 karakter.', 'err');
      const btn = $('button', f); btn.classList.add('loading');
      try {
        const r = await api('redeem', { email, code: c });
        state.dl = { email, code: c, data: r };
        renderDownloads();
        f.hidden = true;
      } catch (x) { toast(x.message, 'err', 5000); }
      btn.classList.remove('loading');
    });
    if (state.dl) { f.hidden = true; renderDownloads(); }
  }
  function renderDownloads() {
    const { data } = state.dl;
    $('#dlList').innerHTML = `<div class="callout ok">${icon('check')}<div>Halo <b>${esc(data.name)}</b>! Pesanan <b class="mono">${esc(data.orderId)}</b>. Kode berlaku sampai ${fmtDate(data.expiresAt)} WIB.</div></div>
      <div class="dl-list">${data.items.map((it, i) => `<div class="dl-item" data-delay="${i * .06}">
        ${bookHTML({ title: it.title, author: it.author, coverUrl: it.coverUrl })}
        <div><h4>${esc(it.title)}</h4><div class="small muted">${esc(it.format || 'E-book')}${it.fileSize ? ' · ' + fmtSize(it.fileSize) : ''} · sisa <b>${it.remaining}</b>× unduh</div><div class="progress" hidden><i></i></div></div>
        <button class="btn btn-sm ${it.remaining && it.ready ? '' : 'btn-ghost'}" data-dl="${esc(it.bookId)}" ${it.remaining && it.ready ? '' : 'disabled'}>${icon('download')} ${!it.ready ? 'Disiapkan admin' : it.remaining ? 'Unduh' : 'Batas habis'}</button>
      </div>`).join('')}</div>
      <p class="center small muted">Butuh bantuan? ${S().whatsapp ? `<a href="https://wa.me/${esc(S().whatsapp)}" target="_blank" rel="noopener noreferrer">Hubungi admin via WhatsApp</a>` : 'Balas email yang kami kirim.'}</p>
      <p class="center"><button class="link-btn" id="dlOut">${icon('logout')} Keluar dari halaman unduhan</button></p>`;
    paint($('#dlList'));
    $('#dlOut').onclick = () => { state.dl = null; route(); };
    $$('[data-dl]').forEach(b => b.addEventListener('click', async () => {
      const it = state.dl.data.items.find(x => x.bookId === b.dataset.dl);
      const row = b.closest('.dl-item'), prog = $('.progress', row);
      b.disabled = true; b.innerHTML = icon('refresh') + ' Menyiapkan…'; b.classList.add('loading'); prog.hidden = false;
      try {
        const r = await api('download', { email: state.dl.email, code: state.dl.code, bookId: it.bookId }, { timeout: 300000 });
        saveBlob(base64ToBlob(r.data, r.mime), r.fileName);
        it.remaining = r.remaining;
        toast('Unduhan dimulai. Selamat membaca! 📖', 'ok', 4000);
      } catch (e) { toast(e.message, 'err', 6000); }
      renderDownloads();
    }));
  }

  function view404() {
    document.title = "Tidak ditemukan — Rudi's Box";
    return `<div class="wrap full-state"><div class="big-num">404</div><h1>Halaman tidak ditemukan</h1><p class="muted">Mungkin buku ini sudah tidak dipajang.</p><p><a href="#/" class="btn">${icon('arrow-l')} Kembali ke beranda</a></p></div>`;
  }
  function viewMaintenance() {
    return `<div class="wrap full-state"><div class="boot-logo"><img src="assets/img/logo.png" alt="" width="96" height="96"></div><h1>Sebentar ya…</h1><p class="muted">${esc(S().maintenanceMessage || 'Toko sedang dalam perawatan.')}</p></div>`;
  }
  function viewSetup(err) {
    const noApi = err && err.code === 'NO_API';
    return `<div class="narrow"><div class="page-title center"><div class="boot-logo"><img src="assets/img/logo.png" alt="" width="80" height="80"></div><h1>${noApi ? 'Toko belum terhubung' : 'Gagal memuat toko'}</h1></div>
      <div class="panel">${noApi ? `<p>Halo pemilik toko! Satu langkah lagi: buka <b class="mono">assets/js/config.js</b>, isi <b class="mono">API_URL</b> dengan URL Web App Google Apps Script Anda (berakhiran <span class="mono">/exec</span>), lalu unggah ulang file tersebut ke GitHub.</p><p class="muted small">Panduan lengkap ada di file README.md.</p>`
        : `<div class="callout bad">${icon('alert')}<span>${esc(err ? err.message : 'Terjadi kesalahan.')}</span></div><p></p><button class="btn btn-block" id="retry">${icon('refresh')} Coba lagi</button>`}</div></div>`;
  }

  /* ---------------- Router ---------------- */
  const ROUTES = [
    [/^#?\/?$/, () => viewHome(), mountHome, 'home'],
    [/^#\/book\/([\w-]{1,40})$/, m => viewBook(m[1]), null, 'book'],
    [/^#\/bundle\/([\w-]{1,40})$/, m => viewBundle(m[1]), null, 'bundle'],
    [/^#\/checkout$/, () => viewCheckout(), mountCheckout, 'checkout'],
    [/^#\/order\/(RB\d{6}-[A-Z0-9]{6})$/, m => viewOrder(m[1]), (r, m) => mountOrder(r, m[1]), 'order'],
    [/^#\/status$/, () => viewStatus(), mountStatus, 'status'],
    [/^#\/download$/, () => viewDownload(), mountDownload, 'download']
  ];
  let lastHash = null;
  function route(soft) {
    state.cleanup.forEach(f => f()); state.cleanup = [];
    const hash = location.hash || '#/';
    const view = $('#view');
    if (!state.catalog) return;
    if (S().maintenance) { view.innerHTML = viewMaintenance(); return; }
    let html = null, mount = null, m = null, name = '';
    for (const [re, v, mt, nm] of ROUTES) { m = hash.match(re); if (m) { html = v(m); mount = mt; name = nm; break; } }
    if (html === null) html = view404();
    if (name === 'home') document.title = (S().storeName || "Rudi's Box") + ' — Etalase Buku Rudi Bahruddin';
    const keepScroll = soft && hash === lastHash;
    const y = window.scrollY;
    view.innerHTML = html;
    if (!keepScroll) { view.classList.remove('view-enter'); void view.offsetWidth; view.classList.add('view-enter'); }
    paint(view); reveal(view);
    if (mount) mount(view, m);
    if (keepScroll) window.scrollTo(0, y);
    else if (!state.pendingScroll) window.scrollTo({ top: 0 });
    lastHash = hash;
    $$('#mainNav a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === hash && !a.dataset.scroll));
    closeMenu();
  }
  function scrollToId(id) {
    const el = document.getElementById(id);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 80, behavior: 'smooth' });
  }

  /* ---------------- Global events ---------------- */
  document.addEventListener('click', e => {
    const sc = e.target.closest('[data-scroll]');
    if (sc) {
      e.preventDefault();
      const id = sc.dataset.scroll;
      if (sc.dataset.act === 'close-cart') closeCart();
      if ((location.hash || '#/') === '#/' || location.hash === '') scrollToId(id);
      else { state.pendingScroll = id; location.hash = '#/'; }
      closeMenu();
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const act = el.dataset.act;
    if (act === 'add') { e.preventDefault(); addToCart(el.dataset.type, el.dataset.id); }
    else if (act === 'buy') { e.preventDefault(); if (addToCart(el.dataset.type, el.dataset.id, true)) location.hash = '#/checkout'; }
    else if (act === 'rm') removeFromCart(el.dataset.key);
    else if (act === 'close-cart') closeCart();
    else if (act === 'copy') copy(el.dataset.copy, el.dataset.label || 'Disalin');
    else if (act === 'zoom') lightbox(el.dataset.src, el.getAttribute('alt'));
    else if (act === 'cat') {
      state.filter.cat = el.dataset.cat;
      $$('.chip').forEach(c => c.classList.toggle('on', c === el));
      $('#bookGrid').innerHTML = gridHTML(); paint($('#bookGrid')); reveal($('#bookGrid'));
    }
  });
  $('#cartBtn').addEventListener('click', openCart);
  $('#scrim').addEventListener('click', closeCart);
  const menuBtn = $('#menuBtn');
  function closeMenu() { $('#mainNav').classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
  menuBtn.addEventListener('click', () => { const o = $('#mainNav').classList.toggle('open'); menuBtn.setAttribute('aria-expanded', String(o)); });
  window.addEventListener('scroll', () => $('#topbar').classList.toggle('scrolled', window.scrollY > 10), { passive: true });
  window.addEventListener('hashchange', () => route());
  window.addEventListener('storage', e => { if (e.key === 'rb_cart') { state.cart = store.get('cart', []); renderCart(); } });

  /* ---------------- Akses admin: ketuk logo 5x ---------------- */
  const brand = $('#brandLogo');
  let taps = [];
  brand.addEventListener('click', e => {
    const now = performance.now();
    taps = taps.filter(t => now - t < 3000);
    taps.push(now);
    if (taps.length >= 5) {
      e.preventDefault(); taps = [];
      brand.classList.remove('unlock'); void brand.offsetWidth; brand.classList.add('unlock');
      openAdmin();
    }
  });
  brand.style.touchAction = 'manipulation';
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(makeErr('Gagal memuat panel admin.')); document.body.appendChild(s); });
  }
  async function openAdmin() {
    try {
      if (!window.RBAdmin) await loadScript('assets/js/admin.js?v=' + VERSION);
      window.RBAdmin.open();
    } catch (e) { toast(e.message, 'err'); }
  }

  /* ---------------- Terapkan pengaturan ---------------- */
  function applySettings() {
    const s = S();
    const ann = $('#announce');
    if (s.announcement) { ann.innerHTML = icon('sparkle') + ' <span></span>'; ann.querySelector('span').textContent = s.announcement; ann.hidden = false; }
    else ann.hidden = true;
    $('#brandTagline').textContent = s.tagline || 'Etalase buku Rudi Bahruddin';
    $('#footTag').textContent = s.tagline || '';
    $('#footName').textContent = s.storeName || "Rudi's Box";
    const wa = $('#waFloat');
    if (s.whatsapp) { wa.href = `https://wa.me/${encodeURIComponent(s.whatsapp)}?text=${encodeURIComponent("Halo admin Rudi's Box, saya ingin bertanya.")}`; wa.hidden = false; }
    else wa.hidden = true;
  }

  /* ---------------- Boot ---------------- */
  $('#copyYear').textContent = '© ' + new Date().getFullYear() + " Rudi's Box · Rudi Bahruddin";
  // Lepas dari iframe asing (anti-clickjacking)
  if (window.top !== window.self) { try { window.top.location = window.location; } catch (e) { document.body.innerHTML = ''; } }

  async function boot() {
    renderCart();
    try {
      await loadCatalog();
      applySettings(); syncCart(); route();
    } catch (e) {
      $('#view').innerHTML = viewSetup(e);
      const r = $('#retry'); if (r) r.onclick = () => { $('#view').innerHTML = '<div class="boot"><span class="spinner"></span></div>'; boot(); };
    }
  }

  window.RB = Object.freeze({
    api, esc, rupiah, fmtDate, icon, toast, openModal, confirmBox, promptBox, lightbox, copy, paint,
    bookHTML, coverHTML, genCover, prepareImage, toBase64, base64ToBlob, saveBlob, fmtSize, safeUrl, debounce, sleep,
    CFG, refreshCatalog: () => refreshCatalog(true).then(() => { applySettings(); route(true); }),
    state, makeErr
  });
  boot();
})();
