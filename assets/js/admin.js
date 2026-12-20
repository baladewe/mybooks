/* =========================================================
   RUDI'S BOX — Panel Admin
   Dimuat hanya setelah logo diketuk 5x. Semua aksi divalidasi
   ulang di server dengan token sesi.
   ========================================================= */
(() => {
  'use strict';
  const RB = window.RB;
  if (!RB) return;
  const { api, esc, rupiah, fmtDate, icon, toast, openModal, confirmBox, promptBox } = RB;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = $('#adminRoot');

  let token = sessionStorage.getItem('rb_adm') || '';
  let tab = 'dashboard';
  const data = { books: null, bundles: null, vouchers: null, discounts: null, orders: null };
  let orderFilter = 'REVIEW', orderQuery = '', bookQuery = '';
  let idleT = null;

  const STATUS = {
    PENDING: ['Menunggu bayar', 'amber'], REVIEW: ['Perlu verifikasi', 'blue'], PAID: ['Lunas', 'green'],
    REJECTED: ['Ditolak', 'red'], EXPIRED: ['Kedaluwarsa', ''], CANCELLED: ['Dibatalkan', '']
  };
  const statusPill = s => { const [l, c] = STATUS[s] || [s, '']; return `<span class="pill ${c}">${esc(l)}</span>`; };

  /* ---------------- API dengan token ---------------- */
  async function call(action, payload = {}, opt = {}) {
    try { return await api(action, payload, Object.assign({ token }, opt)); }
    catch (e) {
      if (e.code === 'UNAUTHORIZED') { clearToken(); showLogin('Sesi berakhir. Silakan masuk lagi.'); }
      throw e;
    }
  }
  function setToken(t) { token = t; sessionStorage.setItem('rb_adm', t); }
  function clearToken() { token = ''; sessionStorage.removeItem('rb_adm'); }

  /* ---------------- Idle logout ---------------- */
  function armIdle() {
    clearTimeout(idleT);
    const min = (RB.CFG && RB.CFG.ADMIN_IDLE_MINUTES) || 30;
    idleT = setTimeout(async () => {
      if (!token) return;
      try { await call('adminLogout'); } catch (e) { }
      clearToken(); showLogin('Anda keluar otomatis karena tidak ada aktivitas.');
    }, min * 60000);
  }
  ['pointerdown', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { if (token && root.firstChild) armIdle(); }, { passive: true }));

  /* ---------------- Login ---------------- */
  function close() {
    root.innerHTML = '';
    document.body.classList.remove('no-scroll');
    clearTimeout(idleT);
  }
  function showLogin(msg) {
    document.body.classList.add('no-scroll');
    root.innerHTML = `<div class="adm-login">
      <button class="icon-btn adm-exit" id="admExit" aria-label="Kembali ke toko">${icon('x')}</button>
      <div class="adm-login-card">
        <img src="assets/img/logo.png" alt="">
        <h2>Panel Admin</h2><p class="muted small">Rudi's Box · khusus pemilik toko</p>
        ${msg ? `<div class="callout warn">${icon('info')}<span>${esc(msg)}</span></div>` : ''}
        <form id="admLogin" autocomplete="on">
          <input type="text" name="username" value="admin" autocomplete="username" hidden>
          <div class="field"><label for="admPw">Password</label>
            <div class="input-group"><input id="admPw" type="password" autocomplete="current-password" maxlength="200" required class="input" placeholder="••••••••••">
            </div></div>
          <label class="check"><input type="checkbox" id="admShow"><span>Tampilkan password</span></label>
          <button class="btn btn-block" id="admGo">${icon('lock')} Masuk</button>
          <p class="small muted center">${icon('shield')} Dilindungi enkripsi hash, penguncian otomatis, dan sesi berbatas waktu.</p>
        </form>
      </div></div>`;
    $('#admExit').onclick = close;
    $('#admShow').onchange = e => { $('#admPw').type = e.target.checked ? 'text' : 'password'; };
    setTimeout(() => $('#admPw').focus(), 80);
    $('#admLogin').addEventListener('submit', async e => {
      e.preventDefault();
      const pw = $('#admPw').value;
      if (!pw) return;
      const btn = $('#admGo'); btn.classList.add('loading');
      try {
        const r = await api('adminLogin', { password: pw });
        setToken(r.token);
        $('#admPw').value = '';
        renderShell();
        toast('Selamat datang kembali!', 'ok');
      } catch (x) {
        btn.classList.remove('loading');
        const card = $('.adm-login-card'); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
        toast(x.message, 'err', 4500);
        $('#admPw').select();
      }
    });
  }

  /* ---------------- Shell ---------------- */
  const TABS = [
    ['dashboard', 'grid', 'Dasbor'], ['orders', 'receipt', 'Pesanan'], ['books', 'book', 'Buku'], ['bundles', 'box', 'Paket'],
    ['vouchers', 'tag', 'Voucher'], ['discounts', 'percent', 'Diskon'], ['settings', 'settings', 'Pengaturan'], ['logs', 'list', 'Log aktivitas']
  ];
  function renderShell() {
    document.body.classList.add('no-scroll');
    root.innerHTML = `<div class="adm">
      <aside class="adm-side" id="admSide">
        <div class="adm-brand"><img src="assets/img/logo.png" alt=""><div><b>Rudi's Box</b><small>Panel Admin</small></div></div>
        ${TABS.map(([k, i, l]) => `<button class="adm-tab" data-tab="${k}">${icon(i)} ${l}${k === 'orders' ? '<span class="n" id="nReview" hidden></span>' : ''}</button>`).join('')}
        <div class="spacer"></div>
        <button class="adm-tab" id="admView">${icon('eye')} Lihat toko</button>
        <button class="adm-tab" id="admOut">${icon('logout')} Keluar</button>
      </aside>
      <div class="adm-main">
        <div class="adm-top"><button class="icon-btn adm-menu-btn" id="admMenu" aria-label="Menu">${icon('menu')}</button><h2 id="admTitle"></h2><div class="grow"></div><div id="admActions"></div><button class="icon-btn" id="admRefresh" aria-label="Muat ulang">${icon('refresh')}</button></div>
        <div class="adm-content" id="admContent"></div>
      </div></div>`;
    $$('.adm-tab[data-tab]').forEach(b => b.onclick = () => { $('#admSide').classList.remove('open'); go(b.dataset.tab); });
    $('#admView').onclick = close;
    $('#admOut').onclick = async () => { try { await call('adminLogout'); } catch (e) { } clearToken(); close(); toast('Anda telah keluar dari panel admin.', 'ok'); };
    $('#admMenu').onclick = () => $('#admSide').classList.toggle('open');
    $('#admRefresh').onclick = () => { Object.keys(data).forEach(k => data[k] = null); go(tab); };
    armIdle();
    go(tab);
  }

  async function go(t) {
    tab = t;
    $$('.adm-tab[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $('#admTitle').textContent = (TABS.find(x => x[0] === t) || [, , ''])[2];
    $('#admActions').innerHTML = '';
    const c = $('#admContent');
    c.innerHTML = `<div class="kpis">${'<div class="skel skel-kpi"></div>'.repeat(4)}</div><div class="skel skel-big"></div>`;
    try {
      await ({ dashboard, orders, books, bundles, vouchers, discounts, settings, logs }[t])(c);
      c.classList.remove('adm-content'); void c.offsetWidth; c.classList.add('adm-content');
      RB.paint(c);
    } catch (e) {
      if (e.code !== 'UNAUTHORIZED') c.innerHTML = `<div class="callout bad">${icon('alert')}<span>${esc(e.message)}</span></div>`;
    }
  }
  async function ensure(entity) {
    if (!data[entity]) data[entity] = await call('adminList', { entity });
    return data[entity];
  }
  function updateReviewBadge() {
    const n = (data.orders || []).filter(o => o.status === 'REVIEW').length;
    const el = $('#nReview'); if (!el) return;
    el.textContent = n; el.hidden = !n;
  }

  /* ---------------- Helper form ---------------- */
  function fld(k, label, o = {}) {
    const v = o.value ?? '';
    const id = 'f_' + k;
    let ctl;
    if (o.textarea) ctl = `<textarea id="${id}" data-k="${k}" maxlength="${o.max || 4000}" rows="${o.rows || 4}" placeholder="${esc(o.ph || '')}" ${o.required ? 'required' : ''}>${esc(v)}</textarea>`;
    else if (o.options) ctl = `<select id="${id}" data-k="${k}">${o.options.map(([val, l]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else ctl = `<input id="${id}" data-k="${k}" type="${o.type || 'text'}" value="${esc(v)}" ${o.type === 'number' ? `min="${o.min ?? 0}" step="${o.step || 1}"` : `maxlength="${o.max || 200}"`} placeholder="${esc(o.ph || '')}" ${o.required ? 'required' : ''} ${o.list ? `list="${o.list}"` : ''} ${o.inputmode ? `inputmode="${o.inputmode}"` : ''}>`;
    return `<div class="field ${o.cls || ''}"><label for="${id}">${esc(label)}${o.required ? ' *' : ''}</label>${ctl}${o.hint ? `<span class="hint">${o.hint}</span>` : ''}</div>`;
  }
  const tog = (k, label, on) => `<label class="toggle"><input type="checkbox" data-k="${k}" ${on ? 'checked' : ''}><span class="tr"></span>${esc(label)}</label>`;
  function collect(r) {
    const o = {};
    $$('[data-k]', r).forEach(el => {
      const k = el.dataset.k;
      if (el.type === 'checkbox') o[k] = el.checked;
      else if (el.type === 'number') o[k] = el.value === '' ? 0 : Number(el.value);
      else if (el.type === 'datetime-local') o[k] = el.value ? new Date(el.value).getTime() : '';
      else o[k] = el.value.trim();
    });
    return o;
  }
  const toLocal = ms => { if (!ms) return ''; const d = new Date(Number(ms)); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
  const thumb = b => `<div class="thumb">${RB.bookHTML(b)}</div>`;
  const bool = v => v === true || String(v).toUpperCase() === 'TRUE';
  function windowState(r) {
    const now = Date.now();
    if (!bool(r.active)) return ['Nonaktif', ''];
    if (r.start && now < r.start) return ['Terjadwal', 'blue'];
    if (r.end && now > r.end) return ['Berakhir', ''];
    return ['Aktif', 'green'];
  }
  const period = r => (r.start || r.end) ? `${r.start ? fmtDate(r.start, false) : '…'} – ${r.end ? fmtDate(r.end, false) : '…'}` : 'Tanpa batas';
  async function saveEntity(entity, d, btn) {
    if (btn) btn.classList.add('loading');
    try {
      const row = await call('adminSave', { entity, data: d });
      const list = data[entity] || [];
      const i = list.findIndex(x => x.id === row.id);
      if (i >= 0) list[i] = row; else list.unshift(row);
      data[entity] = list;
      toast('Tersimpan', 'ok');
      RB.refreshCatalog();
      return row;
    } catch (e) { toast(e.message, 'err', 5000); throw e; }
    finally { if (btn) btn.classList.remove('loading'); }
  }
  async function deleteEntity(entity, row, label) {
    if (!await confirmBox(`Hapus <b>${esc(label)}</b>? Tindakan ini tidak dapat dibatalkan.`, { ok: 'Hapus', danger: true })) return false;
    try {
      await call('adminDelete', { entity, id: row.id });
      data[entity] = (data[entity] || []).filter(x => x.id !== row.id);
      toast('Dihapus', 'ok'); RB.refreshCatalog();
      return true;
    } catch (e) { toast(e.message, 'err'); return false; }
  }
  function pickList(name, books, selected) {
    return `<div class="pick-list" data-pick="${name}">${books.map(b => `<label><input type="checkbox" value="${esc(b.id)}" ${selected.includes(String(b.id)) ? 'checked' : ''}><span>${esc(b.title)}</span><span class="pp">${rupiah(b.price)}</span></label>`).join('') || '<p class="muted small">Belum ada buku.</p>'}</div>`;
  }
  const picked = (r, name) => $$(`[data-pick="${name}"] input:checked`, r).map(i => i.value);
  const readFileB64 = file => RB.toBase64(file);

  /* ---------------- Dasbor ---------------- */
  async function dashboard(c) {
    const d = await call('adminDashboard');
    data.orders = null;
    const max = Math.max(1, ...d.days.map(x => x.total));
    const st = d.byStatus || {};
    $('#nReview').textContent = st.REVIEW || 0; $('#nReview').hidden = !st.REVIEW;
    c.innerHTML = `
      ${st.REVIEW ? `<div class="callout info">${icon('info')}<span>Ada <b>${st.REVIEW}</b> bukti pembayaran menunggu verifikasi.</span><button class="btn btn-sm btn-dark ml-auto" data-goto="orders">Verifikasi sekarang</button></div><p></p>` : ''}
      <div class="kpis">
        <div class="kpi">${icon('chart')}<small>Total pendapatan</small><b>${rupiah(d.revenue)}</b></div>
        <div class="kpi g">${icon('sparkle')}<small>30 hari terakhir</small><b>${rupiah(d.revenue30)}</b></div>
        <div class="kpi alt">${icon('clock')}<small>Perlu verifikasi</small><b>${st.REVIEW || 0}</b></div>
        <div class="kpi d">${icon('receipt')}<small>Pesanan lunas / total</small><b>${st.PAID || 0} / ${d.totalOrders}</b></div>
        <div class="kpi d">${icon('mail')}<small>Kuota email hari ini</small><b>${d.quota ?? '-'}</b></div>
      </div>
      <div class="adm-grid2">
        <div class="panel"><h3>${icon('chart')} Penjualan 14 hari terakhir</h3>
          <div class="bars">${d.days.map(x => `<div class="b"><i data-hgt="${Math.max(2, Math.round(x.total / max * 100))}" data-tip="${esc(x.label)}: ${esc(rupiah(x.total))} (${x.count})"></i>${esc(x.label.slice(0, 2))}</div>`).join('')}</div></div>
        <div class="panel"><h3>${icon('star')} Produk terlaris</h3>
          ${d.top.length ? `<div class="line-items">${d.top.map((t, i) => `<div class="order-meta"><div><span>${i + 1}. ${t.type === 'bundle' ? '📦' : '📘'} ${esc(t.title)}</span><b>${t.count}× · ${rupiah(t.revenue)}</b></div></div>`).join('')}</div>` : '<p class="muted">Belum ada penjualan.</p>'}
        </div>
      </div><p></p>
      <div class="panel"><h3>${icon('clock')} Antrean verifikasi</h3>
        ${d.review.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${d.review.map(o => `<tr class="click" data-order="${esc(o.id)}"><td class="mono">${esc(o.id)}</td><td>${esc(o.name)}</td><td><b>${rupiah(o.total)}</b></td><td class="muted hide-sm">${fmtDate(o.proofAt)}</td><td class="acts">${icon('arrow-r')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Tidak ada antrean. Semua beres! ✨</p>'}
      </div>
      <p class="small muted center">Rudi's Box v${esc(d.version)} · ${d.books} buku terdaftar</p>`;
    $$('[data-goto]', c).forEach(b => { b.onclick = () => { orderFilter = 'REVIEW'; go('orders'); }; });
    $$('[data-order]', c).forEach(r => r.onclick = async () => { await ensure('orders'); const o = data.orders.find(x => x.id === r.dataset.order); if (o) orderDetail(o); });
  }

  /* ---------------- Pesanan ---------------- */
  async function orders(c) {
    await Promise.all([ensure('orders'), ensure('books')]);
    updateReviewBadge();
    const counts = {};
    data.orders.forEach(o => counts[o.status] = (counts[o.status] || 0) + 1);
    const F = [['REVIEW', 'Perlu verifikasi'], ['PENDING', 'Menunggu bayar'], ['PAID', 'Lunas'], ['REJECTED', 'Ditolak'], ['CLOSED', 'Kedaluwarsa/Batal'], ['ALL', 'Semua']];
    c.innerHTML = `<div class="adm-filters">
        <div class="chips">${F.map(([k, l]) => `<button class="chip ${orderFilter === k ? 'on' : ''}" data-f="${k}">${l}${k === 'ALL' ? ` (${data.orders.length})` : k === 'CLOSED' ? ` (${(counts.EXPIRED || 0) + (counts.CANCELLED || 0)})` : ` (${counts[k] || 0})`}</button>`).join('')}</div>
        <label class="search">${icon('search')}<input id="oq" placeholder="Cari no. pesanan, nama, email, WA…" value="${esc(orderQuery)}"></label>
      </div><div id="oList"></div>`;
    $$('[data-f]', c).forEach(b => b.onclick = () => { orderFilter = b.dataset.f; orders(c); });
    $('#oq', c).addEventListener('input', RB.debounce(e => { orderQuery = e.target.value; list(); }, 200));
    const list = () => {
      const q = orderQuery.trim().toLowerCase();
      const rows = data.orders.filter(o => (orderFilter === 'ALL' || o.status === orderFilter || (orderFilter === 'CLOSED' && (o.status === 'EXPIRED' || o.status === 'CANCELLED'))) &&
        (!q || [o.id, o.name, o.email, o.wa, o.payerName].join(' ').toLowerCase().includes(q)));
      $('#oList', c).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>No. pesanan</th><th class="hide-sm">Tanggal</th><th>Pembeli</th><th>Total</th><th>Status</th><th></th></tr></thead><tbody>
        ${rows.slice(0, 300).map(o => `<tr class="click" data-id="${esc(o.id)}"><td class="mono"><b>${esc(o.id)}</b></td><td class="hide-sm small">${fmtDate(o.createdAt)}</td><td>${esc(o.name)}<div class="small muted">${esc(o.email)}</div></td><td><b>${rupiah(o.total)}</b>${o.voucherCode ? `<div class="small muted">${icon('tag')} ${esc(o.voucherCode)}</div>` : ''}</td><td>${statusPill(o.status)}</td><td class="acts">${o.proofFileId ? icon('image') : ''} ${icon('arrow-r')}</td></tr>`).join('')}
        </tbody></table></div>${rows.length > 300 ? '<p class="small muted">Menampilkan 300 pesanan terbaru. Gunakan pencarian untuk yang lebih lama.</p>' : ''}`
        : `<div class="empty"><div class="empty-art">${icon('receipt')}</div><b>Tidak ada pesanan</b><p class="small">Tidak ada pesanan dengan filter ini.</p></div>`;
      $$('tr[data-id]', c).forEach(r => r.onclick = () => orderDetail(data.orders.find(o => o.id === r.dataset.id)));
    };
    list();
  }

  function orderDetail(o) {
    const items = o.items || [];
    const books = data.books || [];
    const bookTitle = id => (books.find(b => b.id === id) || {}).title || id;
    const dl = o.downloads || {};
    const waMsg = {
      PENDING: `Halo ${o.name}, terima kasih sudah memesan di Rudi's Box (pesanan ${o.id}). Total pembayaran ${rupiah(o.total)}. Silakan unggah bukti bayar di halaman pesanan ya.`,
      REVIEW: `Halo ${o.name}, bukti pembayaran pesanan ${o.id} sudah kami terima dan sedang kami cek.`,
      PAID: `Halo ${o.name}, pembayaran pesanan ${o.id} sudah terverifikasi. Kode unduhan telah dikirim ke email ${o.email}. Selamat membaca!`,
      REJECTED: `Halo ${o.name}, bukti pembayaran pesanan ${o.id} belum dapat kami verifikasi: ${o.rejectReason}. Mohon unggah ulang ya.`
    }[o.status] || `Halo ${o.name}, terkait pesanan ${o.id} di Rudi's Box…`;
    const canVerify = ['REVIEW', 'PENDING', 'REJECTED', 'EXPIRED'].includes(o.status);
    const m = openModal({
      title: `${icon('receipt')} <span class="mono">${esc(o.id)}</span> ${statusPill(o.status)}`, size: 'xl',
      body: `<div class="order-grid">
        <div>
          <dl class="kv">
            <dt>Dibuat</dt><dd>${fmtDate(o.createdAt)}</dd>
            ${['PENDING', 'REJECTED'].includes(o.status) ? `<dt>Batas bayar</dt><dd>${fmtDate(o.expiresAt)}</dd>` : ''}
            <dt>Nama</dt><dd>${esc(o.name)}</dd>
            <dt>Email</dt><dd><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></dd>
            <dt>WhatsApp</dt><dd><a href="https://wa.me/${esc(o.wa)}?text=${encodeURIComponent(waMsg)}" target="_blank" rel="noopener noreferrer">${icon('wa')} +${esc(o.wa)}</a></dd>
            ${o.payerName ? `<dt>Nama pengirim</dt><dd>${esc(o.payerName)}</dd>` : ''}
            ${o.payerNote ? `<dt>Catatan pembeli</dt><dd>${esc(o.payerNote)}</dd>` : ''}
            ${o.proofAt ? `<dt>Bukti dikirim</dt><dd>${fmtDate(o.proofAt)}</dd>` : ''}
            ${o.verifiedAt ? `<dt>Diverifikasi</dt><dd>${fmtDate(o.verifiedAt)}</dd>` : ''}
            ${o.codeExpires ? `<dt>Kode berlaku s/d</dt><dd>${fmtDate(o.codeExpires)}</dd>` : ''}
            ${o.rejectReason ? `<dt>Alasan tolak</dt><dd>${esc(o.rejectReason)}</dd>` : ''}
          </dl><p></p>
          <div class="panel"><div class="line-items">${items.map(l => `<div class="order-meta"><div><span>${l.type === 'bundle' ? '📦' : '📘'} ${esc(l.title)}</span><b>${rupiah(l.price)}</b></div></div>`).join('')}</div>
            <div class="totals"><div><span>Subtotal</span><span>${rupiah(o.subtotal)}</span></div>
            ${o.voucherDiscount ? `<div class="disc"><span>Voucher ${esc(o.voucherCode)}</span><span>−${rupiah(o.voucherDiscount)}</span></div>` : ''}
            ${o.uniqueCode ? `<div><span>Kode unik</span><span>+${rupiah(o.uniqueCode)}</span></div>` : ''}
            <div class="grand"><span>Total harus diterima</span><span>${rupiah(o.total)}</span></div></div>
          </div>
          ${Object.keys(dl).length ? `<p></p><div class="panel"><h3>${icon('download')} Sisa jatah unduhan</h3>${Object.keys(dl).map(id => `<div class="order-meta"><div><span>${esc(bookTitle(id))}</span><b>${dl[id]}×</b></div></div>`).join('')}</div>` : ''}
          <p></p>${fld('adminNote', 'Catatan internal admin', { textarea: true, value: o.adminNote || '', rows: 2, max: 1000 })}
          <button class="btn btn-ghost btn-sm" id="odNote">${icon('edit')} Simpan catatan</button>
        </div>
        <div><h3>${icon('image')} Bukti pembayaran</h3><div class="proof-box" id="odProof">${o.proofFileId ? '<span class="spinner"></span>' : '<p class="muted">Belum ada bukti pembayaran.</p>'}</div>
          ${canVerify ? `<p></p><div class="callout warn">${icon('alert')}<span>Sebelum verifikasi, pastikan dana <b>${rupiah(o.total)}</b> benar-benar sudah masuk di aplikasi merchant QRIS Anda. Jangan hanya mengandalkan tangkapan layar.</span></div>` : ''}
        </div></div>`,
      foot: `${o.status !== 'PAID' && o.status !== 'CANCELLED' ? `<button class="btn btn-ghost btn-sm" data-a="cancel">${icon('x')} Batalkan pesanan</button>` : ''}
        ${['REVIEW', 'PENDING'].includes(o.status) ? `<button class="btn btn-sm" data-a="reject">${icon('alert')} Tolak bukti</button>` : ''}
        ${o.status === 'PAID' ? `<button class="btn btn-ghost btn-sm" data-a="extend">${icon('clock')} Perpanjang 30 hari</button><button class="btn btn-ghost btn-sm" data-a="reset">${icon('refresh')} Reset jatah & kirim ulang</button><button class="btn btn-dark btn-sm" data-a="resend">${icon('mail')} Kirim ulang kode</button>` : ''}
        ${canVerify ? `<button class="btn btn-green btn-sm" data-a="verify">${icon('check')} Verifikasi & kirim kode</button>` : ''}`
    });
    if (o.proofFileId) {
      call('adminProof', { orderId: o.id }).then(p => {
        const box = $('#odProof', m.el); if (!box) return;
        if (/^image\//.test(p.mime)) {
          const src = `data:${p.mime};base64,${p.data}`;
          box.innerHTML = `<img src="${src}" alt="Bukti pembayaran ${esc(o.id)}">`;
          $('img', box).onclick = () => RB.lightbox(src, 'Bukti pembayaran ' + o.id);
        } else {
          const url = URL.createObjectURL(RB.base64ToBlob(p.data, p.mime));
          box.innerHTML = `<div class="center"><div class="empty-art">${icon('file')}</div><a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">${icon('eye')} Buka PDF bukti</a></div>`;
        }
      }).catch(e => { const box = $('#odProof', m.el); if (box) box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; });
    }
    $('#odNote', m.el).onclick = async e => {
      e.target.classList.add('loading');
      try { const r = await call('adminOrderAction', { orderId: o.id, action: 'note', note: $('#f_adminNote', m.el).value }); replaceOrder(r.order); toast('Catatan disimpan', 'ok'); }
      catch (x) { toast(x.message, 'err'); }
      e.target.classList.remove('loading');
    };
    $$('[data-a]', m.el).forEach(b => b.onclick = () => orderAction(o, b.dataset.a, m, b));
  }
  function replaceOrder(n) {
    if (!data.orders) return;
    const i = data.orders.findIndex(x => x.id === n.id);
    if (i >= 0) data.orders[i] = n;
    updateReviewBadge();
  }
  async function orderAction(o, a, m, btn) {
    const p = { orderId: o.id, action: a };
    if (a === 'verify') {
      if (!await confirmBox(`Verifikasi pesanan <b>${esc(o.id)}</b> sebesar <b>${rupiah(o.total)}</b>?<br><span class="small muted">Kode unduhan akan dibuat dan dikirim ke ${esc(o.email)}.</span>`, { ok: 'Ya, sudah masuk' })) return;
    } else if (a === 'reject') {
      const r = await promptBox('Tolak bukti pembayaran', 'Alasan (akan dikirim ke pembeli)', { textarea: true, placeholder: 'mis. Nominal tidak sesuai, dana belum masuk, atau gambar tidak terbaca.', ok: 'Tolak & kirim email' });
      if (!r) return; p.reason = r;
    } else if (a === 'cancel') {
      if (!await confirmBox(`Batalkan pesanan <b>${esc(o.id)}</b>? Kuota voucher akan dikembalikan.`, { ok: 'Batalkan', danger: true })) return;
    } else if (a === 'resend') {
      if (!await confirmBox('Kirim ulang kode unduhan? <b>Kode baru akan dibuat</b> dan kode lama tidak berlaku lagi.', { ok: 'Kirim kode baru' })) return;
    } else if (a === 'reset') {
      if (!await confirmBox('Reset jatah unduhan ke nilai awal dan kirim kode baru ke pembeli?', { ok: 'Reset & kirim' })) return;
      p.action = 'resend'; p.resetQuota = true;
    } else if (a === 'extend') {
      p.days = 30;
    }
    btn.classList.add('loading');
    try {
      let r;
      try { r = await call('adminOrderAction', p, { timeout: 60000 }); }
      catch (e) {
        if (e.code === 'FILE_MISSING' && await confirmBox(esc(e.message) + '<br><br>Lanjutkan verifikasi? Pembeli belum bisa mengunduh buku yang filenya belum ada sampai Anda mengunggahnya.', { ok: 'Lanjutkan paksa' })) {
          r = await call('adminOrderAction', Object.assign(p, { force: true }), { timeout: 60000 });
        } else throw e;
      }
      replaceOrder(r.order);
      m.close();
      if (r.warning) {
        const code = (r.warning.match(/[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}/) || [])[0];
        openModal({ title: `${icon('alert')} Perlu tindakan manual`, body: `<p>${esc(r.warning.replace(/Kirim kode berikut manual:.*/, ''))}</p>${code ? `<p>Kirim kode ini ke pembeli secara manual (mis. via WhatsApp):</p><div class="code-reveal">${esc(code)}</div>` : ''}` });
      } else toast({ verify: 'Terverifikasi! Kode unduhan terkirim ke email pembeli.', reject: 'Bukti ditolak, pembeli diberi tahu.', cancel: 'Pesanan dibatalkan.', resend: 'Kode baru terkirim.', reset: 'Jatah direset & kode baru terkirim.', extend: 'Masa berlaku diperpanjang 30 hari.' }[a] || 'Berhasil', 'ok', 4000);
      if (tab === 'orders') orders($('#admContent'));
      else if (tab === 'dashboard') go('dashboard');
    } catch (e) { toast(e.message, 'err', 6000); btn.classList.remove('loading'); }
  }

  /* ---------------- Buku ---------------- */
  async function books(c) {
    await ensure('books');
    $('#admActions').innerHTML = `<button class="btn btn-sm" id="addBook">${icon('plus')} Tambah buku</button>`;
    $('#addBook').onclick = () => bookForm();
    const noFile = data.books.filter(b => bool(b.active) && !b.fileId).length;
    c.innerHTML = `${noFile ? `<div class="callout warn">${icon('alert')}<span><b>${noFile}</b> buku aktif belum memiliki file. Pembeli belum dapat mengunduhnya sampai file diunggah.</span></div><p></p>` : ''}
      <div class="adm-filters"><label class="search">${icon('search')}<input id="bq" placeholder="Cari judul…" value="${esc(bookQuery)}"></label></div><div id="bList"></div>`;
    const list = () => {
      const q = bookQuery.toLowerCase();
      const rows = data.books.filter(b => !q || [b.title, b.subtitle, b.category].join(' ').toLowerCase().includes(q));
      $('#bList', c).innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th></th><th>Judul</th><th class="hide-sm">Kategori</th><th>Harga</th><th class="hide-sm">File</th><th>Status</th><th class="hide-sm">Terjual</th><th></th></tr></thead><tbody>
        ${rows.map(b => `<tr class="click" data-id="${esc(b.id)}">
          <td>${thumb(b)}</td><td><b>${esc(b.title)}</b>${b.subtitle ? `<div class="small muted">${esc(b.subtitle)}</div>` : ''}</td>
          <td class="hide-sm">${esc(b.category || '-')}</td><td>${rupiah(b.price)}</td>
          <td class="hide-sm">${b.fileId ? `<span class="pill green">${icon('check')} ${esc(RB.fmtSize(b.fileSize) || 'Ada')}</span>` : `<span class="pill red">${icon('alert')} Belum ada</span>`}</td>
          <td>${bool(b.active) ? '<span class="pill green">Tampil</span>' : '<span class="pill">Draf</span>'} ${bool(b.featured) ? `<span class="pill amber">${icon('star')}</span>` : ''}</td>
          <td class="hide-sm">${Number(b.sold) || 0}</td>
          <td class="acts"><button class="mini-btn" data-edit="${esc(b.id)}" aria-label="Ubah">${icon('edit')}</button><button class="mini-btn danger" data-del="${esc(b.id)}" aria-label="Hapus">${icon('trash')}</button></td></tr>`).join('')}
        </tbody></table></div>` : `<div class="empty"><div class="empty-art">${icon('book')}</div><b>Belum ada buku</b><p><button class="btn btn-sm" id="addBook2">${icon('plus')} Tambah buku pertama</button></p></div>`;
      RB.paint($('#bList', c));
      $$('tr[data-id]', c).forEach(r => r.onclick = e => { if (!e.target.closest('[data-del]')) bookForm(data.books.find(b => b.id === r.dataset.id)); });
      $$('[data-del]', c).forEach(b => b.onclick = async e => { e.stopPropagation(); const row = data.books.find(x => x.id === b.dataset.del); if (await deleteEntity('books', row, row.title)) books(c); });
      const a2 = $('#addBook2', c); if (a2) a2.onclick = () => bookForm();
    };
    $('#bq', c).addEventListener('input', RB.debounce(e => { bookQuery = e.target.value; list(); }, 200));
    list();
  }

  function bookForm(b) {
    b = b || { author: 'Rudi Bahruddin', format: 'PDF', language: 'Indonesia', active: true, year: new Date().getFullYear() };
    const st = { coverUrl: b.coverUrl || '', coverFileId: b.coverFileId || '', fileId: b.fileId || '', fileName: b.fileName || '', fileSize: Number(b.fileSize) || 0 };
    const cats = [...new Set((data.books || []).map(x => x.category).filter(Boolean))];
    const m = openModal({
      title: `${icon('book')} ${b.id ? 'Ubah buku' : 'Tambah buku'}`, size: 'xl',
      body: `<datalist id="catList">${cats.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="order-grid">
          <div class="form-grid">
            ${fld('title', 'Judul', { value: b.title, required: true, max: 150 })}
            ${fld('subtitle', 'Subjudul', { value: b.subtitle, max: 200 })}
            <div class="form-grid two">${fld('author', 'Penulis', { value: b.author, max: 120 })}${fld('category', 'Kategori', { value: b.category, list: 'catList', max: 60, ph: 'mis. Pengembangan Diri' })}</div>
            ${fld('description', 'Deskripsi', { textarea: true, rows: 9, value: b.description, max: 20000, hint: 'Pisahkan paragraf dengan baris kosong. Gunakan **teks** untuk huruf tebal.' })}
            ${fld('tags', 'Kata kunci (pisahkan dengan koma)', { value: b.tags, max: 200, ph: 'motivasi, kebiasaan, keluarga' })}
            <datalist id="seriesList">${[...new Set((data.books || []).map(x => x.series).filter(Boolean))].map(x => `<option value="${esc(x)}">`).join('')}</datalist>
            <div class="form-grid two">${fld('series', 'Seri (opsional)', { value: b.series, list: 'seriesList', max: 60, ph: 'mis. DIXIGRAM', hint: 'Buku dengan seri sama dipajang bersama di Rak Seri.' })}${fld('level', 'Level / versi', { value: b.level, max: 24, ph: 'mis. A1, B2, Indonesia, English', hint: 'Level CEFR (A1–C2) tampil sebagai tangga.' })}</div>
          </div>
          <div class="form-grid">
            <div class="form-grid two">
              ${fld('price', 'Harga normal (Rp)', { type: 'number', value: b.price ?? '', required: true, inputmode: 'numeric', hint: 'Diskon diatur di menu Diskon.' })}
              ${fld('sort', 'Urutan tampil', { type: 'number', value: b.sort ?? '', hint: 'Angka kecil tampil lebih dulu.' })}
              ${fld('format', 'Format', { value: b.format, options: [['PDF', 'PDF'], ['EPUB', 'EPUB'], ['PDF + EPUB', 'PDF + EPUB (ZIP)'], ['ZIP', 'ZIP']] })}
              ${fld('pages', 'Jumlah halaman', { type: 'number', value: b.pages ?? '' })}
              ${fld('language', 'Bahasa', { value: b.language, max: 40 })}
              ${fld('year', 'Tahun terbit', { value: b.year, max: 10, inputmode: 'numeric' })}
            </div>
            ${fld('isbn', 'ISBN (opsional)', { value: b.isbn, max: 30 })}
            <div class="field"><label>Sampul</label><div class="upl"><div class="upl-thumb" id="bfThumb"></div>
              <div class="form-grid"><label class="btn btn-ghost btn-sm">${icon('image')} Unggah sampul<input type="file" id="bfCover" accept="image/jpeg,image/png,image/webp" hidden></label>
              <input class="input" id="bfCoverUrl" placeholder="…atau tempel URL gambar https://" value="${esc(st.coverUrl)}" maxlength="1500"></div></div>
              <span class="hint">Rasio ideal 2:3 (mis. 1000×1500 px). Gambar dikompres otomatis. Kosongkan untuk sampul otomatis.</span></div>
            <div class="field"><label>File buku (rahasia, hanya untuk pembeli)</label><div id="bfFile"></div>
              <div class="upl"><label class="btn btn-ghost btn-sm">${icon('upload')} Unggah file<input type="file" id="bfBook" accept=".pdf,.epub,.zip,application/pdf,application/epub+zip,application/zip" hidden></label>
              <div class="voucher-row"><input class="input" id="bfDrive" placeholder="…atau tautan/ID file Google Drive"><button class="btn btn-dark btn-sm" id="bfDriveBtn" type="button">Pakai</button></div></div>
              <span class="hint">PDF/EPUB/ZIP maks. 30 MB lewat unggah. File lebih besar: unggah manual ke Google Drive akun yang sama, lalu tempel tautannya. File tetap privat.</span></div>
            ${fld('previewUrl', 'Tautan cuplikan gratis (opsional)', { value: b.previewUrl, max: 1500, ph: 'https://…', hint: 'Mis. PDF contoh bab 1 yang dibagikan publik.' })}
            <div class="row">${tog('active', 'Tampilkan di toko', b.active !== false && String(b.active).toUpperCase() !== 'FALSE')} &nbsp; ${tog('featured', 'Jadikan unggulan', bool(b.featured))}</div>
          </div></div>`,
      foot: `<button class="btn btn-ghost btn-sm" data-close-m>Batal</button><button class="btn btn-sm" id="bfSave">${icon('check')} Simpan buku</button>`
    });
    const r = m.el;
    const drawThumb = () => { $('#bfThumb', r).innerHTML = RB.bookHTML({ title: $('#f_title', r).value || 'Judul', coverUrl: st.coverUrl, author: $('#f_author', r).value }); RB.paint($('#bfThumb', r)); };
    const drawFile = () => { $('#bfFile', r).innerHTML = st.fileId ? `<span class="file-chip">${icon('file')} ${esc(st.fileName || st.fileId)} ${st.fileSize ? '· ' + RB.fmtSize(st.fileSize) : ''}</span>` : `<span class="file-chip none">${icon('alert')} Belum ada file</span>`; };
    drawThumb(); drawFile();
    $('#f_title', r).addEventListener('input', RB.debounce(drawThumb, 300));
    $('#bfCoverUrl', r).addEventListener('change', e => { st.coverUrl = e.target.value.trim(); st.coverFileId = ''; drawThumb(); });
    $('[data-close-m]', r).onclick = () => m.close();
    $('#bfCover', r).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const lab = e.target.parentElement; lab.classList.add('loading');
      try {
        const img = await RB.prepareImage(f, { max: 1200, maxBytes: 1.5 * 1048576 });
        const res = await call('adminUpload', { kind: 'cover', file: { name: img.name, mime: img.mime, data: img.data } }, { timeout: 90000 });
        st.coverUrl = res.url; st.coverFileId = res.fileId; $('#bfCoverUrl', r).value = res.url; drawThumb();
        toast('Sampul terunggah', 'ok');
      } catch (x) { toast(x.message, 'err', 5000); }
      lab.classList.remove('loading'); e.target.value = '';
    };
    $('#bfBook', r).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const mime = { pdf: 'application/pdf', epub: 'application/epub+zip', zip: 'application/zip' }[ext];
      if (!mime) return toast('Format file harus PDF, EPUB, atau ZIP.', 'err');
      if (f.size > 30 * 1048576) return toast('File lebih dari 30 MB. Unggah manual ke Google Drive lalu tempel tautannya.', 'err', 6000);
      const lab = e.target.parentElement; lab.classList.add('loading');
      $('#bfFile', r).innerHTML = `<span class="file-chip"><span class="spinner"></span> Mengunggah ${esc(f.name)} (${RB.fmtSize(f.size)})… jangan tutup jendela ini</span>`;
      try {
        const res = await call('adminUpload', { kind: 'book', file: { name: f.name, mime, data: await readFileB64(f) } }, { timeout: 360000 });
        Object.assign(st, { fileId: res.fileId, fileName: res.name, fileSize: res.size });
        toast('File buku terunggah', 'ok');
      } catch (x) { toast(x.message, 'err', 6000); }
      lab.classList.remove('loading'); e.target.value = ''; drawFile();
    };
    $('#bfDriveBtn', r).onclick = async e => {
      const v = $('#bfDrive', r).value.trim(); if (!v) return;
      e.target.classList.add('loading');
      try { const res = await call('adminFileInfo', { fileId: v }); Object.assign(st, { fileId: res.fileId, fileName: res.name, fileSize: res.size }); drawFile(); toast('File Drive terhubung', 'ok'); }
      catch (x) { toast(x.message, 'err', 5000); }
      e.target.classList.remove('loading');
    };
    $('#bfSave', r).onclick = async e => {
      const d = Object.assign(collect(r), st, { id: b.id });
      d.coverUrl = $('#bfCoverUrl', r).value.trim();
      if (!d.title) return toast('Judul wajib diisi.', 'err');
      try { await saveEntity('books', d, e.currentTarget); m.close(); books($('#admContent')); } catch (x) { }
    };
  }

  /* ---------------- Paket ---------------- */
  async function bundles(c) {
    await Promise.all([ensure('bundles'), ensure('books')]);
    $('#admActions').innerHTML = `<button class="btn btn-sm" id="addBd">${icon('plus')} Buat paket</button>`;
    $('#addBd').onclick = () => bundleForm();
    const sumOf = ids => String(ids || '').split(',').filter(Boolean).reduce((a, id) => a + (Number((data.books.find(b => b.id === id) || {}).price) || 0), 0);
    c.innerHTML = data.bundles.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Paket</th><th>Isi</th><th>Harga paket</th><th class="hide-sm">Harga satuan</th><th>Status</th><th class="hide-sm">Terjual</th><th></th></tr></thead><tbody>
      ${data.bundles.map(p => { const n = String(p.bookIds).split(',').filter(Boolean).length, sum = sumOf(p.bookIds); return `<tr class="click" data-id="${esc(p.id)}"><td><b>${esc(p.name)}</b>${p.badge ? ` <span class="pill amber">${esc(p.badge)}</span>` : ''}</td><td>${n} buku</td><td><b>${rupiah(p.price)}</b></td><td class="hide-sm"><s class="muted">${rupiah(sum)}</s> <span class="pill green">−${sum ? Math.round((1 - p.price / sum) * 100) : 0}%</span></td><td>${bool(p.active) ? '<span class="pill green">Tampil</span>' : '<span class="pill">Draf</span>'}</td><td class="hide-sm">${Number(p.sold) || 0}</td><td class="acts"><button class="mini-btn danger" data-del="${esc(p.id)}" aria-label="Hapus">${icon('trash')}</button></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="empty"><div class="empty-art">${icon('box')}</div><b>Belum ada paket</b><p class="small">Gabungkan beberapa buku dengan harga lebih murah untuk mendorong pembelian.</p></div>`;
    $$('tr[data-id]', c).forEach(r => r.onclick = e => { if (!e.target.closest('[data-del]')) bundleForm(data.bundles.find(x => x.id === r.dataset.id)); });
    $$('[data-del]', c).forEach(b => b.onclick = async e => { e.stopPropagation(); const row = data.bundles.find(x => x.id === b.dataset.del); if (await deleteEntity('bundles', row, row.name)) bundles(c); });
  }
  function bundleForm(p) {
    p = p || { active: true };
    const sel = String(p.bookIds || '').split(',').filter(Boolean);
    const st = { coverUrl: p.coverUrl || '', coverFileId: p.coverFileId || '' };
    const m = openModal({
      title: `${icon('box')} ${p.id ? 'Ubah paket' : 'Buat paket'}`, size: 'wide',
      body: `<div class="form-grid">
        ${fld('name', 'Nama paket', { value: p.name, required: true, max: 150, ph: 'mis. Paket Trilogi Lentera' })}
        ${fld('description', 'Deskripsi singkat', { textarea: true, rows: 3, value: p.description, max: 4000 })}
        <div class="field"><label>Pilih buku (minimal 2)</label>${pickList('books', data.books, sel)}</div>
        <div class="form-grid two">${fld('price', 'Harga paket (Rp)', { type: 'number', value: p.price ?? '', required: true, inputmode: 'numeric' })}${fld('badge', 'Label (opsional)', { value: p.badge, max: 30, ph: 'mis. Paling hemat' })}</div>
        <div class="callout info" id="bdCalc"></div>
        <div class="form-grid two">${fld('sort', 'Urutan tampil', { type: 'number', value: p.sort ?? '' })}
          <div class="field"><label>Gambar paket (opsional)</label><div class="voucher-row"><input class="input" id="bdCover" value="${esc(st.coverUrl)}" placeholder="URL https:// atau unggah" maxlength="1500"><label class="btn btn-ghost btn-sm">${icon('image')}<input type="file" id="bdCoverF" accept="image/*" hidden></label></div><span class="hint">Kosongkan untuk tumpukan sampul otomatis.</span></div></div>
        ${tog('active', 'Tampilkan di toko', p.active !== false && String(p.active).toUpperCase() !== 'FALSE')}
      </div>`,
      foot: `<button class="btn btn-ghost btn-sm" data-close-m>Batal</button><button class="btn btn-sm" id="bdSave">${icon('check')} Simpan paket</button>`
    });
    const r = m.el;
    const calc = () => {
      const ids = picked(r, 'books');
      const sum = ids.reduce((a, id) => a + (Number((data.books.find(b => b.id === id) || {}).price) || 0), 0);
      const price = Number($('#f_price', r).value) || 0;
      $('#bdCalc', r).innerHTML = `${icon('info')}<span>${ids.length} buku · harga satuan <b>${rupiah(sum)}</b> · ${price && sum ? (price < sum ? `pembeli hemat <b>${rupiah(sum - price)}</b> (${Math.round((1 - price / sum) * 100)}%)` : '<b>harga paket belum lebih murah</b>') : 'isi harga paket'}</span>`;
    };
    calc();
    r.addEventListener('change', calc); $('#f_price', r).addEventListener('input', calc);
    $('[data-close-m]', r).onclick = () => m.close();
    $('#bdCoverF', r).onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const img = await RB.prepareImage(f, { max: 1400, maxBytes: 1.5 * 1048576 }); const res = await call('adminUpload', { kind: 'cover', file: { name: img.name, mime: img.mime, data: img.data } }, { timeout: 90000 }); st.coverUrl = res.url; st.coverFileId = res.fileId; $('#bdCover', r).value = res.url; toast('Gambar terunggah', 'ok'); }
      catch (x) { toast(x.message, 'err'); }
    };
    $('#bdSave', r).onclick = async e => {
      const d = Object.assign(collect(r), { id: p.id, bookIds: picked(r, 'books'), coverUrl: $('#bdCover', r).value.trim(), coverFileId: st.coverFileId });
      if (d.bookIds.length < 2) return toast('Pilih minimal 2 buku.', 'err');
      try { await saveEntity('bundles', d, e.currentTarget); m.close(); bundles($('#admContent')); } catch (x) { }
    };
  }

  /* ---------------- Voucher ---------------- */
  async function vouchers(c) {
    await ensure('vouchers');
    $('#admActions').innerHTML = `<button class="btn btn-sm" id="addVc">${icon('plus')} Buat voucher</button>`;
    $('#addVc').onclick = () => voucherForm();
    c.innerHTML = data.vouchers.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Kode</th><th>Potongan</th><th class="hide-sm">Min. belanja</th><th>Terpakai</th><th class="hide-sm">Periode</th><th>Status</th><th></th></tr></thead><tbody>
      ${data.vouchers.map(v => { const [l, col] = windowState(v); const full = Number(v.quota) > 0 && Number(v.used) >= Number(v.quota); return `<tr class="click" data-id="${esc(v.id)}"><td><b class="mono">${esc(v.code)}</b>${v.note ? `<div class="small muted">${esc(v.note)}</div>` : ''}</td><td>${v.type === 'percent' ? `${v.value}%${Number(v.maxDiscount) ? ` <span class="small muted">maks ${rupiah(v.maxDiscount)}</span>` : ''}` : rupiah(v.value)}</td><td class="hide-sm">${Number(v.minPurchase) ? rupiah(v.minPurchase) : '-'}</td><td>${Number(v.used) || 0}${Number(v.quota) ? ' / ' + v.quota : ' / ∞'}</td><td class="hide-sm small">${period(v)}</td><td>${full ? '<span class="pill red">Habis</span>' : `<span class="pill ${col}">${l}</span>`}</td><td class="acts"><button class="mini-btn" data-copy="${esc(v.code)}" aria-label="Salin">${icon('copy')}</button><button class="mini-btn danger" data-del="${esc(v.id)}" aria-label="Hapus">${icon('trash')}</button></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="empty"><div class="empty-art">${icon('tag')}</div><b>Belum ada voucher</b><p class="small">Buat kode promo untuk pembaca setia, peluncuran buku, atau kolaborasi.</p></div>`;
    $$('tr[data-id]', c).forEach(r => r.onclick = e => { if (!e.target.closest('[data-del],[data-copy]')) voucherForm(data.vouchers.find(x => x.id === r.dataset.id)); });
    $$('[data-copy]', c).forEach(b => b.onclick = e => { e.stopPropagation(); RB.copy(b.dataset.copy, 'Kode voucher disalin'); });
    $$('[data-del]', c).forEach(b => b.onclick = async e => { e.stopPropagation(); const row = data.vouchers.find(x => x.id === b.dataset.del); if (await deleteEntity('vouchers', row, row.code)) vouchers(c); });
  }
  function voucherForm(v) {
    v = v || { type: 'percent', perEmail: 1, active: true };
    const m = openModal({
      title: `${icon('tag')} ${v.id ? 'Ubah voucher' : 'Buat voucher'}`, size: 'wide',
      body: `<div class="form-grid">
        <div class="field"><label for="f_code">Kode voucher *</label><div class="voucher-row"><input id="f_code" data-k="code" class="input mono" maxlength="24" value="${esc(v.code || '')}" placeholder="RUDIBOX10"><button type="button" class="btn btn-ghost btn-sm" id="vcGen">${icon('sparkle')} Acak</button></div><span class="hint">Huruf, angka, - atau _. Tidak peka huruf besar/kecil.</span></div>
        <div class="form-grid two">${fld('type', 'Jenis potongan', { value: v.type, options: [['percent', 'Persentase (%)'], ['fixed', 'Nominal tetap (Rp)']] })}${fld('value', 'Nilai potongan', { type: 'number', value: v.value ?? '', required: true })}</div>
        <div class="form-grid two">${fld('minPurchase', 'Minimal belanja (Rp)', { type: 'number', value: v.minPurchase ?? 0 })}${fld('maxDiscount', 'Maksimal potongan (Rp)', { type: 'number', value: v.maxDiscount ?? 0, hint: '0 = tanpa batas (untuk persentase).' })}</div>
        <div class="form-grid two">${fld('quota', 'Kuota total', { type: 'number', value: v.quota ?? 0, hint: '0 = tanpa batas.' })}${fld('perEmail', 'Batas per email', { type: 'number', value: v.perEmail ?? 1, hint: '0 = tanpa batas.' })}</div>
        <div class="form-grid two">${fld('start', 'Mulai berlaku', { type: 'datetime-local', value: toLocal(v.start) })}${fld('end', 'Berakhir', { type: 'datetime-local', value: toLocal(v.end) })}</div>
        ${fld('note', 'Catatan internal', { value: v.note, max: 200, ph: 'mis. Promo peluncuran buku baru' })}
        ${tog('active', 'Voucher aktif', v.active !== false && String(v.active).toUpperCase() !== 'FALSE')}
        ${v.id ? `<p class="small muted">Sudah dipakai ${Number(v.used) || 0} kali.</p>` : ''}
      </div>`,
      foot: `<button class="btn btn-ghost btn-sm" data-close-m>Batal</button><button class="btn btn-sm" id="vcSave">${icon('check')} Simpan voucher</button>`
    });
    const r = m.el;
    $('#vcGen', r).onclick = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const b = new Uint8Array(6); crypto.getRandomValues(b); $('#f_code', r).value = 'RB' + Array.from(b, x => a[x % a.length]).join(''); };
    $('#f_code', r).addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''); });
    $('[data-close-m]', r).onclick = () => m.close();
    $('#vcSave', r).onclick = async e => {
      const d = Object.assign(collect(r), { id: v.id });
      if (!/^[A-Z0-9_-]{3,24}$/.test(d.code)) return toast('Kode voucher 3–24 karakter.', 'err');
      if (d.type === 'percent' && (d.value < 1 || d.value > 100)) return toast('Persentase harus 1–100.', 'err');
      try { await saveEntity('vouchers', d, e.currentTarget); m.close(); vouchers($('#admContent')); } catch (x) { }
    };
  }

  /* ---------------- Diskon ---------------- */
  async function discounts(c) {
    await Promise.all([ensure('discounts'), ensure('books')]);
    $('#admActions').innerHTML = `<button class="btn btn-sm" id="addDs">${icon('plus')} Buat diskon</button>`;
    $('#addDs').onclick = () => discountForm();
    c.innerHTML = `<div class="callout info">${icon('info')}<span>Diskon diterapkan otomatis ke harga buku satuan (tanpa kode). Bila beberapa diskon berlaku, sistem memakai potongan terbesar. Harga paket tidak terpengaruh diskon.</span></div><p></p>` +
      (data.discounts.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Nama</th><th>Potongan</th><th>Cakupan</th><th class="hide-sm">Periode</th><th>Status</th><th></th></tr></thead><tbody>
      ${data.discounts.map(d => { const [l, col] = windowState(d); const n = String(d.bookIds || '').split(',').filter(Boolean).length; return `<tr class="click" data-id="${esc(d.id)}"><td><b>${esc(d.name)}</b>${d.label ? `<div class="small muted">Label: ${esc(d.label)}</div>` : ''}</td><td>${d.type === 'percent' ? d.value + '%' : rupiah(d.value)}</td><td>${d.scope === 'books' ? n + ' buku' : 'Semua buku'}</td><td class="hide-sm small">${period(d)}</td><td><span class="pill ${col}">${l}</span></td><td class="acts"><button class="mini-btn danger" data-del="${esc(d.id)}" aria-label="Hapus">${icon('trash')}</button></td></tr>`; }).join('')}
      </tbody></table></div>` : `<div class="empty"><div class="empty-art">${icon('percent')}</div><b>Belum ada diskon</b><p class="small">Buat diskon musiman, flash sale, atau promo untuk buku tertentu.</p></div>`);
    $$('tr[data-id]', c).forEach(r => r.onclick = e => { if (!e.target.closest('[data-del]')) discountForm(data.discounts.find(x => x.id === r.dataset.id)); });
    $$('[data-del]', c).forEach(b => b.onclick = async e => { e.stopPropagation(); const row = data.discounts.find(x => x.id === b.dataset.del); if (await deleteEntity('discounts', row, row.name)) discounts(c); });
  }
  function discountForm(d) {
    d = d || { type: 'percent', scope: 'all', active: true };
    const sel = String(d.bookIds || '').split(',').filter(Boolean);
    const m = openModal({
      title: `${icon('percent')} ${d.id ? 'Ubah diskon' : 'Buat diskon'}`, size: 'wide',
      body: `<div class="form-grid">
        <div class="form-grid two">${fld('name', 'Nama diskon', { value: d.name, required: true, max: 100, ph: 'mis. Promo Akhir Tahun' })}${fld('label', 'Label di toko (opsional)', { value: d.label, max: 30, ph: 'mis. Akhir Tahun' })}</div>
        <div class="form-grid two">${fld('type', 'Jenis potongan', { value: d.type, options: [['percent', 'Persentase (%)'], ['fixed', 'Nominal tetap (Rp)']] })}${fld('value', 'Nilai potongan', { type: 'number', value: d.value ?? '', required: true })}</div>
        ${fld('scope', 'Berlaku untuk', { value: d.scope, options: [['all', 'Semua buku'], ['books', 'Buku tertentu']] })}
        <div class="field" id="dsPick" ${d.scope === 'books' ? '' : 'hidden'}><label>Pilih buku</label>${pickList('dbooks', data.books, sel)}</div>
        <div class="form-grid two">${fld('start', 'Mulai', { type: 'datetime-local', value: toLocal(d.start) })}${fld('end', 'Berakhir', { type: 'datetime-local', value: toLocal(d.end) })}</div>
        ${tog('active', 'Diskon aktif', d.active !== false && String(d.active).toUpperCase() !== 'FALSE')}
      </div>`,
      foot: `<button class="btn btn-ghost btn-sm" data-close-m>Batal</button><button class="btn btn-sm" id="dsSave">${icon('check')} Simpan diskon</button>`
    });
    const r = m.el;
    $('#f_scope', r).onchange = e => { $('#dsPick', r).hidden = e.target.value !== 'books'; };
    $('[data-close-m]', r).onclick = () => m.close();
    $('#dsSave', r).onclick = async e => {
      const x = Object.assign(collect(r), { id: d.id, bookIds: picked(r, 'dbooks') });
      if (x.scope === 'books' && !x.bookIds.length) return toast('Pilih minimal satu buku.', 'err');
      try { await saveEntity('discounts', x, e.currentTarget); m.close(); discounts($('#admContent')); } catch (y) { }
    };
  }

  /* ---------------- Pengaturan ---------------- */
  async function settings(c) {
    const { settings: s, quota } = await call('adminGetSettings');
    $('#admActions').innerHTML = `<button class="btn btn-sm" id="setSave">${icon('check')} Simpan pengaturan</button>`;
    const siteGuess = location.origin + location.pathname.replace(/[^/]*$/, '');
    c.innerHTML = `<form id="setForm" novalidate>
      <div class="set-group"><h3>${icon('book')} Identitas toko</h3><div class="form-grid">
        <div class="form-grid two">${fld('storeName', 'Nama toko', { value: s.storeName, max: 60 })}${fld('tagline', 'Tagline', { value: s.tagline, max: 140 })}</div>
        ${fld('heroTitle', 'Judul utama beranda', { value: s.heroTitle, max: 160, hint: 'Apit kata dengan *bintang* untuk penekanan, mis. Buku yang ditulis *dengan hati*.' })}
        ${fld('heroSubtitle', 'Subjudul beranda', { textarea: true, rows: 2, value: s.heroSubtitle, max: 400 })}
        ${fld('announcement', 'Pengumuman di bagian atas (opsional)', { value: s.announcement, max: 240, ph: 'mis. Diskon 20% semua buku sampai 31 Desember!' })}
      </div></div>
      <div class="set-group"><h3>${icon('user')} Tentang penulis</h3><div class="form-grid">
        ${fld('aboutTitle', 'Judul bagian', { value: s.aboutTitle, max: 80 })}
        ${fld('aboutText', 'Profil singkat', { textarea: true, rows: 5, value: s.aboutText, max: 4000 })}
        <div class="field"><label for="f_authorPhotoUrl">Foto penulis (URL https)</label><div class="voucher-row"><input id="f_authorPhotoUrl" data-k="authorPhotoUrl" class="input" value="${esc(s.authorPhotoUrl)}" maxlength="1500" placeholder="https://…"><label class="btn btn-ghost btn-sm">${icon('upload')} Unggah<input type="file" accept="image/*" hidden data-up="authorPhotoUrl"></label></div></div>
      </div></div>
      <div class="set-group"><h3>${icon('wa')} Kontak & notifikasi</h3><div class="form-grid">
        <div class="form-grid two">${fld('whatsapp', 'Nomor WhatsApp admin', { value: s.whatsapp, max: 16, ph: '0812xxxxxxx', hint: 'Tampil sebagai tombol bantuan di toko.' })}${fld('contactEmail', 'Email kontak publik (opsional)', { value: s.contactEmail, max: 120, hint: 'Dipakai sebagai alamat balasan email.' })}</div>
        ${fld('adminEmail', 'Email notifikasi admin', { value: s.adminEmail, max: 120, hint: 'Menerima pemberitahuan setiap ada bukti bayar baru.' })}
        <div class="field"><label for="f_siteUrl">Alamat website toko</label><div class="voucher-row"><input id="f_siteUrl" data-k="siteUrl" class="input" value="${esc(s.siteUrl)}" maxlength="300" placeholder="https://username.github.io/rudis-box/"><button type="button" class="btn btn-ghost btn-sm" id="siteFill">Pakai alamat ini</button></div><span class="hint">Wajib diisi agar tautan & logo di email berfungsi. Saat ini: ${esc(siteGuess)}</span></div>
      </div></div>
      <div class="set-group"><h3>${icon('qr')} Pembayaran QRIS</h3><div class="order-grid">
        <div class="form-grid">
          ${fld('merchantName', 'Nama merchant QRIS', { value: s.merchantName, max: 80 })}
          <div class="field"><label for="f_qrisUrl">Gambar QRIS (kosongkan = gambar bawaan)</label><div class="voucher-row"><input id="f_qrisUrl" data-k="qrisUrl" class="input" value="${esc(s.qrisUrl)}" maxlength="1500" placeholder="https://…"><label class="btn btn-ghost btn-sm">${icon('upload')} Unggah<input type="file" accept="image/png,image/jpeg" hidden data-up="qrisUrl"></label></div></div>
          ${tog('uniqueCodeEnabled', 'Tambahkan kode unik 3 digit pada nominal', s.uniqueCodeEnabled)}
          <div class="form-grid two">${fld('uniqueCodeMax', 'Kode unik maksimal', { type: 'number', value: s.uniqueCodeMax, min: 1 })}${fld('minPayment', 'Pembayaran minimal (Rp)', { type: 'number', value: s.minPayment, min: 1 })}</div>
          ${fld('orderExpiryHours', 'Batas waktu pembayaran (jam)', { type: 'number', value: s.orderExpiryHours, min: 1 })}
        </div>
        <div class="qris-frame"><img src="${esc(RB.safeUrl(s.qrisUrl) || RB.CFG.QRIS_IMAGE || 'assets/img/qris.png')}" alt="QRIS" id="qrisPrev" referrerpolicy="no-referrer"></div>
      </div></div>
      <div class="set-group"><h3>${icon('download')} Unduhan</h3><div class="form-grid two">
        ${fld('downloadMaxCount', 'Batas unduhan per buku', { type: 'number', value: s.downloadMaxCount, min: 1 })}${fld('downloadExpiryDays', 'Masa berlaku kode (hari)', { type: 'number', value: s.downloadExpiryDays, min: 1 })}
      </div></div>
      <div class="set-group"><h3>${icon('mail')} Email</h3><div class="form-grid">
        ${fld('emailFooter', 'Pesan penutup email', { value: s.emailFooter, max: 300 })}
        <div class="row"><button type="button" class="btn btn-ghost btn-sm" id="testMail">${icon('mail')} Kirim email uji coba</button> <span class="small muted">Sisa kuota email hari ini: <b id="quota">${quota ?? '-'}</b> (akun Gmail biasa ±100/hari).</span></div>
      </div></div>
      <div class="set-group"><h3>${icon('info')} FAQ</h3>${fld('faq', 'Satu pertanyaan per baris, format: Pertanyaan | Jawaban', { textarea: true, rows: 7, value: s.faq, max: 6000 })}</div>
      <div class="set-group"><h3>${icon('alert')} Mode perawatan</h3><div class="form-grid">
        ${tog('maintenance', 'Tutup toko sementara (panel admin tetap bisa diakses)', s.maintenance)}
        ${fld('maintenanceMessage', 'Pesan untuk pengunjung', { value: s.maintenanceMessage, max: 300 })}
      </div></div>
    </form>
    <div class="set-group"><h3>${icon('lock')} Keamanan</h3>
      <form id="pwForm" class="form-grid" autocomplete="off">
        <input type="text" autocomplete="username" value="admin" hidden>
        <div class="form-grid two"><div class="field"><label for="pwOld">Password lama</label><input id="pwOld" type="password" autocomplete="current-password" maxlength="200"></div><div></div>
        <div class="field"><label for="pwNew">Password baru</label><input id="pwNew" type="password" autocomplete="new-password" maxlength="128"><span class="hint" id="pwMeter">Min. 10 karakter, kombinasi huruf besar, kecil, dan angka.</span></div>
        <div class="field"><label for="pwNew2">Ulangi password baru</label><input id="pwNew2" type="password" autocomplete="new-password" maxlength="128"></div></div>
        <div class="row"><button class="btn btn-dark btn-sm">${icon('lock')} Ganti password</button> <button type="button" class="btn btn-ghost btn-sm" id="outAll">${icon('logout')} Keluarkan semua perangkat lain</button></div>
      </form></div>`;
    const f = $('#setForm', c);
    $('#siteFill', c).onclick = () => { $('#f_siteUrl', c).value = siteGuess; };
    $('#f_qrisUrl', c).addEventListener('change', e => { $('#qrisPrev', c).src = RB.safeUrl(e.target.value) || RB.CFG.QRIS_IMAGE || 'assets/img/qris.png'; });
    $$('[data-up]', c).forEach(inp => inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      const lab = inp.parentElement; lab.classList.add('loading');
      try {
        const isQr = inp.dataset.up === 'qrisUrl';
        const img = await RB.prepareImage(file, { max: isQr ? 1200 : 900, maxBytes: 2 * 1048576, type: isQr ? 'image/png' : 'image/jpeg' });
        const res = await call('adminUpload', { kind: 'image', file: { name: img.name, mime: img.mime, data: img.data } }, { timeout: 90000 });
        $('#f_' + inp.dataset.up, c).value = res.url;
        if (isQr) $('#qrisPrev', c).src = res.url;
        toast('Gambar terunggah. Jangan lupa Simpan pengaturan.', 'ok', 4000);
      } catch (x) { toast(x.message, 'err'); }
      lab.classList.remove('loading'); inp.value = '';
    });
    $('#setSave').onclick = async e => {
      const btn = e.currentTarget; btn.classList.add('loading');
      try { await call('adminSaveSettings', { settings: collect(f) }); toast('Pengaturan tersimpan', 'ok'); RB.refreshCatalog(); }
      catch (x) { toast(x.message, 'err', 5000); }
      btn.classList.remove('loading');
    };
    $('#testMail', c).onclick = async e => {
      const btn = e.currentTarget; btn.classList.add('loading');
      try { const r = await call('adminTestEmail'); $('#quota', c).textContent = r.quota ?? '-'; toast('Email uji terkirim ke email admin.', 'ok'); }
      catch (x) { toast(x.message, 'err', 5000); }
      btn.classList.remove('loading');
    };
    const meter = $('#pwMeter', c);
    $('#pwNew', c).addEventListener('input', e => {
      const v = e.target.value; let sc = 0;
      if (v.length >= 10) sc++; if (v.length >= 14) sc++; if (/[a-z]/.test(v) && /[A-Z]/.test(v)) sc++; if (/\d/.test(v)) sc++; if (/[^\w]/.test(v)) sc++;
      meter.textContent = ['Sangat lemah', 'Lemah', 'Cukup', 'Baik', 'Kuat', 'Sangat kuat'][sc] + ' · min. 10 karakter, huruf besar, kecil, dan angka.';
    });
    $('#pwForm', c).addEventListener('submit', async e => {
      e.preventDefault();
      const o = $('#pwOld', c).value, n = $('#pwNew', c).value, n2 = $('#pwNew2', c).value;
      if (n !== n2) return toast('Ulangan password baru tidak sama.', 'err');
      if (n.length < 10 || !/[a-z]/.test(n) || !/[A-Z]/.test(n) || !/\d/.test(n)) return toast('Password baru belum memenuhi syarat.', 'err');
      try { const r = await call('adminChangePassword', { oldPassword: o, newPassword: n }); setToken(r.token); e.target.reset(); toast('Password diganti. Sesi lain telah diakhiri.', 'ok', 4500); }
      catch (x) { toast(x.message, 'err'); }
    });
    $('#outAll', c).onclick = async () => {
      if (!await confirmBox('Akhiri semua sesi admin di perangkat lain? Anda tetap masuk di perangkat ini.', { ok: 'Akhiri sesi lain' })) return;
      try { const r = await call('adminLogoutAll'); setToken(r.token); toast('Semua sesi lain diakhiri.', 'ok'); } catch (x) { toast(x.message, 'err'); }
    };
  }

  /* ---------------- Log ---------------- */
  async function logs(c) {
    const rows = await call('adminLogs');
    c.innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Waktu</th><th>Pelaku</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="small">${fmtDate(r.ts)}</td><td><span class="pill ${r.actor === 'admin' ? 'dark' : r.actor === 'system' ? 'amber' : ''}">${esc(r.actor)}</span></td><td class="mono small">${esc(r.action)}</td><td class="small">${esc(r.detail)}</td></tr>`).join('')}
      </tbody></table></div><p class="small muted">Menampilkan 300 aktivitas terakhir.</p>` : '<p class="muted">Belum ada aktivitas.</p>';
  }

  /* ---------------- Ekspor ---------------- */
  window.RBAdmin = Object.freeze({
    open() {
      if (root.firstChild) return;
      if (token) {
        renderShell();
        call('adminMe').catch(() => { });
      } else showLogin();
    }
  });
})();
