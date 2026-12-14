// Seller back office for the fictional demo store. State lives in localStorage until exported.
(async function () {
  const { rp, esc, imgSrc, roundTo500, validate } = Toko;
  const KEY = 'tokoDemo.v1';
  const $ = id => document.getElementById(id);
  let state;

  function store() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage blocked: keep in memory */ } }
  async function seed() {
    const doc = await (await fetch('../data/products.json', { cache: 'no-store' })).json();
    return { meta: doc.meta, products: doc.products, log: [] };
  }
  try { state = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { state = null; }
  if (!state || !Array.isArray(state.products)) { state = await seed(); store(); }

  function log(what) {
    state.log.push({ who: ($('actor').value || 'tanpa nama').trim(), when: new Date().toISOString(), what });
    store(); renderLog();
  }
  function renderLog() {
    $('log').innerHTML = state.log.slice().reverse().map(l =>
      '<li><b>' + esc(l.who) + '</b> · ' + esc(new Date(l.when).toLocaleString('id-ID')) + ' · ' + esc(l.what) + '</li>').join('') ||
      '<li class="mute">Belum ada perubahan.</li>';
  }
  function categories() { return [...new Set(state.products.map(p => p.category))]; }
  function renderCats() {
    $('catList').innerHTML = categories().map(c => '<option value="' + esc(c) + '">').join('');
    const sel = $('b-category'), cur = sel.value;
    sel.innerHTML = '<option value="">Semua kategori</option>' + categories().map(c => '<option value="' + esc(c) + '">' + esc(c) + '</option>').join('');
    sel.value = cur;
  }
  function renderTable() {
    const q = $('tq').value.trim().toLowerCase();
    const rows = state.products.filter(p => !q || (p.name + ' ' + p.sku).toLowerCase().includes(q));
    document.querySelector('#ptable tbody').innerHTML = rows.map(p => {
      const id = esc(p.id), arch = p.status === 'arsip';
      return '<tr data-id="' + id + '"' + (arch ? ' class="archived"' : '') + '>' +
        '<td><img src="' + esc(imgSrc(p.image, '../')) + '" alt="" width="36" height="36" style="vertical-align:middle;border-radius:6px"> ' + esc(p.name) + '</td>' +
        '<td>' + esc(p.sku) + '</td><td>' + esc(p.category) + '</td>' +
        '<td><input type="number" min="1" step="1" id="price-' + id + '" name="price-' + id + '" value="' + p.price + '" aria-label="Harga ' + esc(p.name) + '"></td>' +
        '<td><input type="number" min="0" step="1" id="stock-' + id + '" name="stock-' + id + '" value="' + p.stock + '" aria-label="Stok ' + esc(p.name) + '"></td>' +
        '<td id="status-' + id + '">' + esc(p.status) + '</td>' +
        '<td><button type="button" class="' + (arch ? 'ghost' : 'danger') + '" id="archive-' + id + '" aria-label="' + (arch ? 'Aktifkan ' : 'Arsipkan ') + esc(p.name) + '">' + (arch ? 'Aktifkan' : 'Arsipkan') + '</button></td></tr>';
    }).join('') || '<tr><td colspan="7" class="mute">Tidak ada produk yang cocok.</td></tr>';
  }
  function all() { renderCats(); renderTable(); renderLog(); }
  function msg(el, text, ok) { el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'err'); }
  function find(id) { return state.products.find(p => p.id === id); }

  // Inline edits: price, stock, archive.
  $('ptable').addEventListener('change', e => {
    const t = e.target, m = /^(price|stock)-(.+)$/.exec(t.id || ''); if (!m) return;
    const p = find(m[2]); if (!p) return;
    const v = Number(t.value);
    if (m[1] === 'price') {
      if (!Number.isInteger(v) || v <= 0) { msg($('listMsg'), 'Harga harus angka bulat lebih dari 0.', false); t.value = p.price; return; }
      const old = p.price; p.price = v; log('Harga ' + p.name + ': ' + rp(old) + ' → ' + rp(v));
    } else {
      if (!Number.isInteger(v) || v < 0) { msg($('listMsg'), 'Stok harus angka bulat 0 atau lebih.', false); t.value = p.stock; return; }
      const old = p.stock; p.stock = v; log('Stok ' + p.name + ': ' + old + ' → ' + v);
    }
    msg($('listMsg'), 'Tersimpan.', true);
  });
  $('ptable').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const m = /^archive-(.+)$/.exec(t.id || ''); if (!m) return;
    const p = find(m[1]); if (!p) return;
    p.status = p.status === 'arsip' ? 'aktif' : 'arsip';
    log((p.status === 'arsip' ? 'Arsipkan ' : 'Aktifkan ') + p.name);
    renderTable(); msg($('listMsg'), 'Status ' + p.name + ': ' + p.status + '.', true);
  });
  $('tq').addEventListener('input', renderTable);

  // Add product.
  let pendingImage = '';
  $('f-image').addEventListener('change', e => {
    const f = e.target.files[0]; pendingImage = ''; $('imgPreview').style.display = 'none';
    if (!f) return;
    if (f.size > 200 * 1024) { msg($('addMsg'), 'Foto lebih dari 200 KB; pakai foto lebih kecil.', false); e.target.value = ''; return; }
    const r = new FileReader();
    r.onload = () => { pendingImage = r.result; $('imgPreview').src = r.result; $('imgPreview').style.display = 'block'; };
    r.readAsDataURL(f);
  });
  function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'produk'; }
  function parseVariants(s) {
    const out = [];
    for (const part of (s || 'Satuan:0').split(';').map(x => x.trim()).filter(Boolean)) {
      const i = part.lastIndexOf(':');
      const label = (i < 0 ? part : part.slice(0, i)).trim(), add = i < 0 ? 0 : Number(part.slice(i + 1).trim());
      if (!label || !Number.isInteger(add)) return null;
      out.push({ label, price_add: add });
    }
    return out.length ? out : null;
  }
  $('addForm').addEventListener('submit', e => {
    e.preventDefault();
    const name = $('f-name').value.trim(), category = $('f-category').value.trim(), sku = $('f-sku').value.trim();
    const price = Number($('f-price').value), stock = Number($('f-stock').value), weight = Number($('f-weight').value);
    const variants = parseVariants($('f-variants').value);
    const errs = [];
    if (!name) errs.push('nama'); if (!category) errs.push('kategori'); if (!sku) errs.push('SKU');
    if (!Number.isInteger(price) || price <= 0) errs.push('harga'); if (!Number.isInteger(stock) || stock < 0) errs.push('stok');
    if (!Number.isInteger(weight) || weight <= 0) errs.push('berat'); if (!variants) errs.push('varian');
    if (state.products.some(p => p.sku.toLowerCase() === sku.toLowerCase())) errs.push('SKU sudah dipakai');
    if (errs.length) { msg($('addMsg'), 'Periksa: ' + errs.join(', ') + '.', false); return; }
    let id = slug(name), n = 2; while (find(id)) id = slug(name) + '-' + n++;
    state.products.push({ id, sku, name, category, price, stock, weight_g: weight, variants, description: $('f-desc').value.trim(), image: pendingImage || 'img/default.svg', status: 'aktif' });
    log('Tambah produk ' + name + ' (' + sku + ') ' + rp(price) + ', stok ' + stock);
    e.target.reset(); $('f-variants').value = 'Satuan:0'; pendingImage = ''; $('imgPreview').style.display = 'none';
    all(); msg($('addMsg'), 'Produk ' + name + ' tersimpan.', true);
  });

  // Bulk price change.
  $('b-apply').addEventListener('click', () => {
    const pct = Number($('b-percent').value), cat = $('b-category').value;
    if (!pct || !isFinite(pct) || pct <= -90 || pct > 500) { msg($('bulkMsg'), 'Isi persen antara -90 dan 500 (bukan 0).', false); return; }
    const hit = state.products.filter(p => !cat || p.category === cat);
    hit.forEach(p => { p.price = Math.max(500, roundTo500(p.price * (1 + pct / 100))); });
    log('Ubah harga massal ' + (pct > 0 ? '+' : '') + pct + '% untuk ' + (cat || 'semua kategori') + ' (' + hit.length + ' produk), dibulatkan ke Rp500');
    renderTable(); msg($('bulkMsg'), hit.length + ' harga diubah.', true);
  });
  $('b-csv-apply').addEventListener('click', () => {
    const lines = $('b-csv').value.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const bad = [], done = [];
    lines.forEach((l, i) => {
      const [sku, priceS] = l.split(',').map(x => (x || '').trim());
      if (i === 0 && /^sku$/i.test(sku)) return;
      const p = state.products.find(x => x.sku.toLowerCase() === (sku || '').toLowerCase()), v = Number(priceS);
      if (!p || !Number.isInteger(v) || v <= 0) { bad.push('baris ' + (i + 1)); return; }
      done.push(p.name + ' ' + rp(p.price) + ' → ' + rp(v)); p.price = v;
    });
    if (done.length) log('Ubah harga via CSV: ' + done.join('; '));
    renderTable();
    msg($('bulkMsg'), done.length + ' harga diubah' + (bad.length ? '; dilewati: ' + bad.join(', ') : '') + '.', !bad.length);
  });

  // Export.
  function exportDoc() {
    return { meta: Object.assign({}, state.meta, { fictional: true, updated: new Date().toISOString().slice(0, 10) }), products: state.products };
  }
  $('export').addEventListener('click', () => {
    const doc = exportDoc(), errs = validate(doc), text = JSON.stringify(doc, null, 2);
    $('exportJson').value = text;
    const a = $('exportDownload'); if (a.dataset.url) URL.revokeObjectURL(a.dataset.url);
    a.dataset.url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.href = a.dataset.url;
    msg($('exportMsg'), errs.length ? 'Tidak valid: ' + errs.join('; ') : 'Valid: ' + doc.products.length + ' produk siap diajukan sebagai pull request.', !errs.length);
    log('Ekspor products.json (' + doc.products.length + ' produk)');
  });
  $('exportCopy').addEventListener('click', async () => {
    if (!$('exportJson').value) $('export').click();
    try { await navigator.clipboard.writeText($('exportJson').value); msg($('exportMsg'), 'JSON disalin.', true); }
    catch (e) { $('exportJson').select(); msg($('exportMsg'), 'Salin manual: teks sudah dipilih.', true); }
  });
  $('reset').addEventListener('click', async () => {
    state = await seed(); store(); all(); msg($('listMsg'), 'Data awal dikembalikan.', true);
  });
  all();
  document.body.dataset.ready = '1';
})();
