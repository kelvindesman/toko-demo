// Seller back office for the fictional demo store. State lives in localStorage until exported.
(async function () {
  const { rp, esc, imgSrc, roundTo500, parsePrice, badVariant, PRICE_MAX, validate, localDate } = Toko;
  const KEEP_KEY = 'tokoDemo.keepLocal'; // session: stale warning dismissed for this repository version
  const KEY = 'tokoDemo.v2';
  const LOG_MAX = 500;
  const IMG_MAX_BYTES = 200 * 1024;
  const IMG_MAX_URI = 280 * 1024; // base64 of 200 KB plus the data: header
  const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
  const $ = id => document.getElementById(id);
  let state, seedInfo = null;

  function msg(el, text, ok) { el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'err'); }
  // Returns true only when the state really reached localStorage.
  function store() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); msg($('storageMsg'), '', true); return true; }
    catch (e) {
      msg($('storageMsg'), 'Gagal menyimpan di browser ini (penyimpanan penuh atau diblokir). Perubahan terakhir belum tersimpan: ekspor sekarang atau pakai foto yang lebih kecil.', false);
      return false;
    }
  }
  function hash(s) { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(16); }
  async function fetchSeed() {
    const r = await fetch('../data/products.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const text = await r.text();
    const doc = JSON.parse(text);
    const errs = validate(doc);
    if (errs.length) throw new Error('data toko tidak valid: ' + errs[0]);
    return { doc, version: (doc.meta.updated || '?') + '#' + hash(text) };
  }
  function fromSeed(s) {
    return { meta: s.doc.meta, products: JSON.parse(JSON.stringify(s.doc.products)), log: [], base: s.version, baseDate: s.doc.meta.updated || '?' };
  }
  function validState(x) {
    return !!x && typeof x === 'object' && x.meta && typeof x.base === 'string' && Array.isArray(x.log) && Array.isArray(x.products) &&
      x.products.every(p => p && typeof p === 'object' && typeof p.id === 'string' && typeof p.sku === 'string' && typeof p.name === 'string' &&
        typeof p.category === 'string' && Number.isInteger(p.price) && Number.isInteger(p.stock) && Array.isArray(p.variants) && p.variants.length > 0);
  }
  function fatal(text) {
    document.querySelector('main').innerHTML = '<p class="empty" role="alert">' + esc(text) + '</p>';
    document.body.dataset.ready = 'error';
  }

  // --- Load: local copy if valid, otherwise the repository data. -----------------
  let seedErr = null;
  try { seedInfo = await fetchSeed(); } catch (e) { seedErr = e; }
  let raw = null, saved = null, corrupt = false;
  try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
  if (raw) { try { saved = JSON.parse(raw); } catch (e) { corrupt = true; } if (saved && !validState(saved)) { saved = null; corrupt = true; } }
  // Keep the unreadable copy so unexported edits can still be recovered by hand.
  let backedUp = false;
  if (corrupt && raw) { try { localStorage.setItem(KEY + '.corrupt', raw); backedUp = true; } catch (e) { backedUp = false; } }
  if (saved) state = saved;
  else if (seedInfo) { state = fromSeed(seedInfo); store(); }
  else { fatal('Data toko gagal dimuat (' + (seedErr ? seedErr.message : 'tidak diketahui') + '). Coba muat ulang halaman.'); return; }
  if (corrupt) msg($('listMsg'), 'Salinan lokal rusak, jadi data dimuat ulang dari data toko.' + (backedUp ? ' Salinan lama disimpan di kunci ' + KEY + '.corrupt.' : ''), false);
  if (saved && !seedInfo) msg($('listMsg'), 'Data toko tidak bisa dicek (' + (seedErr ? seedErr.message : '') + '); memakai salinan lokal.', false);

  function renderBase() {
    $('baseInfo').textContent = 'Salinan lokal berdasarkan data toko tanggal ' + state.baseDate + ' (versi ' + state.base + ').';
    let kept = null; try { kept = sessionStorage.getItem(KEEP_KEY); } catch (e) { kept = null; }
    $('staleBox').hidden = !(seedInfo && state.base !== seedInfo.version) || kept === (seedInfo && seedInfo.version);
    if (!$('staleBox').hidden) $('staleText').textContent = 'Data toko di repositori sudah berubah (versi ' + seedInfo.version + ') sejak salinan lokal ini dibuat (versi ' + state.base + '). Ekspor dari salinan lama bisa menimpa perubahan yang sudah digabung.';
  }

  function log(what) {
    state.log.push({ who: ($('actor').value || 'tanpa nama').trim(), when: new Date().toISOString(), what });
    if (state.log.length > LOG_MAX) state.log = state.log.slice(-LOG_MAX);
    const ok = store(); renderLog(); return ok;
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
        '<td><input type="number" min="1" step="1" id="price-' + id + '" name="price-' + id + '" value="' + esc(p.price) + '" aria-label="Harga ' + esc(p.name) + '"></td>' +
        '<td><input type="number" min="0" step="1" id="stock-' + id + '" name="stock-' + id + '" value="' + esc(p.stock) + '" aria-label="Stok ' + esc(p.name) + '"></td>' +
        '<td id="status-' + id + '">' + esc(p.status) + '</td>' +
        '<td><button type="button" class="' + (arch ? 'ghost' : 'danger') + '" id="archive-' + id + '" aria-label="' + (arch ? 'Aktifkan ' : 'Arsipkan ') + esc(p.name) + '">' + (arch ? 'Aktifkan' : 'Arsipkan') + '</button></td></tr>';
    }).join('') || '<tr><td colspan="7" class="mute">Tidak ada produk yang cocok.</td></tr>';
  }
  function all() { renderBase(); renderCats(); renderTable(); renderLog(); }
  function find(id) { return state.products.find(p => p.id === id); }
  function okMsg(el, text) { msg(el, text, true); }

  // Inline edits: price, stock, archive.
  $('ptable').addEventListener('change', e => {
    const t = e.target, m = /^(price|stock)-(.+)$/.exec(t.id || ''); if (!m) return;
    const p = find(m[2]); if (!p) return;
    const v = Number(t.value);
    let ok;
    if (m[1] === 'price') {
      if (!Number.isSafeInteger(v) || v <= 0 || v > PRICE_MAX) { msg($('listMsg'), 'Harga harus angka bulat antara 1 dan 1.000.000.000.', false); t.value = p.price; return; }
      if (v === p.price) return;
      const bad = badVariant(p.variants, v);
      if (bad) { msg($('listMsg'), 'Harga ' + p.name + ' tidak diubah: varian ' + bad + ' akan bernilai Rp0 atau kurang.', false); t.value = p.price; return; }
      const old = p.price; p.price = v; ok = log('Harga ' + p.name + ': ' + rp(old) + ' → ' + rp(v));
    } else {
      if (!Number.isInteger(v) || v < 0) { msg($('listMsg'), 'Stok harus angka bulat 0 atau lebih.', false); t.value = p.stock; return; }
      if (v === p.stock) return;
      const old = p.stock; p.stock = v; ok = log('Stok ' + p.name + ': ' + old + ' → ' + v);
    }
    if (ok) okMsg($('listMsg'), 'Tersimpan.'); else msg($('listMsg'), 'Belum tersimpan di browser (lihat pesan di atas).', false);
  });
  $('ptable').addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t) return;
    const m = /^archive-(.+)$/.exec(t.id || ''); if (!m) return;
    const p = find(m[1]); if (!p) return;
    p.status = p.status === 'arsip' ? 'aktif' : 'arsip';
    const ok = log((p.status === 'arsip' ? 'Arsipkan ' : 'Aktifkan ') + p.name);
    renderTable();
    if (ok) okMsg($('listMsg'), 'Status ' + p.name + ': ' + p.status + '.'); else msg($('listMsg'), 'Belum tersimpan di browser (lihat pesan di atas).', false);
  });
  $('tq').addEventListener('input', renderTable);

  // Add product. The photo must finish reading before the form can be saved.
  let pendingImage = '', readingImage = false;
  function setReading(on) {
    readingImage = on; $('f-submit').disabled = on;
    $('f-submit').textContent = on ? 'Memproses foto…' : 'Simpan produk';
  }
  $('f-image').addEventListener('change', e => {
    const input = e.target, f = input.files[0];
    pendingImage = ''; $('imgPreview').style.display = 'none';
    if (!f) return;
    if (!IMG_TYPES.includes(f.type)) { msg($('addMsg'), 'Format foto harus PNG, JPG, WebP atau SVG.', false); input.value = ''; return; }
    if (f.size > IMG_MAX_BYTES) { msg($('addMsg'), 'Foto lebih dari 200 KB; pakai foto lebih kecil.', false); input.value = ''; return; }
    setReading(true);
    const r = new FileReader();
    r.onload = () => {
      setReading(false);
      const uri = String(r.result || '');
      if (!/^data:image\//.test(uri) || uri.length > IMG_MAX_URI) { msg($('addMsg'), 'Foto tidak bisa dipakai (format atau ukuran).', false); input.value = ''; return; }
      pendingImage = uri; $('imgPreview').src = uri; $('imgPreview').style.display = 'block';
    };
    r.onerror = () => { setReading(false); msg($('addMsg'), 'Foto gagal dibaca.', false); input.value = ''; };
    r.readAsDataURL(f);
  });
  function slug(s) { return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'produk'; }
  // "Satuan:0; Isi 6:88.000; Setengah:-21.000" → { variants } or { error } naming the bad part.
  function parseVariants(s, price) {
    const out = [];
    for (const part of (s || 'Satuan:0').split(';').map(x => x.trim()).filter(Boolean)) {
      const i = part.lastIndexOf(':');
      const label = (i < 0 ? part : part.slice(0, i)).trim();
      let addS = i < 0 ? '0' : part.slice(i + 1).trim(), sign = 1;
      if (/^-/.test(addS)) { sign = -1; addS = addS.slice(1); }
      const amt = parsePrice(addS);
      if (!label) return { error: 'varian tanpa label' };
      if (amt === null) return { error: 'varian ' + label + ': tambahan harga harus angka seperti 88000 atau 88.000' };
      out.push({ label, price_add: sign * amt });
    }
    if (!out.length) return { error: 'minimal satu varian' };
    if (Number.isInteger(price)) { const bad = badVariant(out, price); if (bad) return { error: 'varian ' + bad + ': total harga harus lebih dari Rp0' }; }
    return { variants: out };
  }
  $('addForm').addEventListener('submit', e => {
    e.preventDefault();
    if (readingImage) { msg($('addMsg'), 'Tunggu: foto masih diproses.', false); return; }
    const name = $('f-name').value.trim(), category = $('f-category').value.trim(), sku = $('f-sku').value.trim();
    const price = parsePrice($('f-price').value), stock = Number($('f-stock').value), weight = Number($('f-weight').value);
    const pv = parseVariants($('f-variants').value, price), variants = pv.variants;
    const errs = [];
    if (!name) errs.push('nama'); if (!category) errs.push('kategori'); if (!sku) errs.push('SKU');
    if (!Number.isInteger(price) || price <= 0) errs.push('harga'); if (!Number.isInteger(stock) || stock < 0 || $('f-stock').value === '') errs.push('stok');
    if (!Number.isInteger(weight) || weight <= 0) errs.push('berat'); if (pv.error) errs.push(pv.error);
    if (sku && state.products.some(p => p.sku.toLowerCase() === sku.toLowerCase())) errs.push('SKU sudah dipakai');
    if (errs.length) { msg($('addMsg'), 'Periksa: ' + errs.join(', ') + '.', false); return; }
    let id = slug(name), n = 2; while (find(id)) id = slug(name) + '-' + n++;
    state.products.push({ id, sku, name, category, price, stock, weight_g: weight, variants, description: $('f-desc').value.trim(), image: pendingImage || 'img/default.svg', status: 'aktif' });
    const ok = log('Tambah produk ' + name + ' (' + sku + ') ' + rp(price) + ', stok ' + stock);
    e.target.reset(); $('f-variants').value = 'Satuan:0'; pendingImage = ''; $('imgPreview').style.display = 'none';
    all();
    if (ok) okMsg($('addMsg'), 'Produk ' + name + ' tersimpan.'); else msg($('addMsg'), 'Produk ditambahkan tetapi belum tersimpan di browser (lihat pesan di atas).', false);
  });

  // Bulk price change: preview first, apply on confirm. Only prices that really change are counted.
  let bulkPlan = null;
  $('b-apply').addEventListener('click', () => {
    const pct = Number($('b-percent').value), cat = $('b-category').value;
    $('bulkPreview').hidden = true; bulkPlan = null;
    if (!pct || !isFinite(pct) || pct <= -90 || pct > 500) { msg($('bulkMsg'), 'Isi persen antara -90 dan 500 (bukan 0).', false); return; }
    const inScope = state.products.filter(p => !cat || p.category === cat);
    const archived = inScope.filter(p => p.status === 'arsip').length;
    const changes = [], same = [], blocked = [];
    inScope.filter(p => p.status !== 'arsip').forEach(p => {
      const next = Math.max(500, roundTo500(p.price * (1 + pct / 100)));
      if (next === p.price) { same.push(p); return; }
      const bad = next > PRICE_MAX ? 'harga di atas Rp1.000.000.000' : (badVariant(p.variants, next) ? 'varian ' + badVariant(p.variants, next) + ' jadi Rp0 atau kurang' : null);
      if (bad) { blocked.push(p.name + ' (' + bad + ')'); return; }
      changes.push({ id: p.id, name: p.name, old: p.price, next });
    });
    bulkPlan = { pct, cat, changes };
    $('bulkSummary').textContent = changes.length + ' harga akan berubah' +
      (same.length ? '; ' + same.length + ' tidak berubah setelah pembulatan' : '') +
      (archived ? '; ' + archived + ' produk arsip dilewati' : '') +
      (blocked.length ? '; ' + blocked.length + ' diblokir: ' + blocked.join(', ') : '') + '.';
    $('bulkList').innerHTML = changes.map(c => '<li data-id="' + esc(c.id) + '">' + esc(c.name) + ': ' + rp(c.old) + ' → ' + rp(c.next) + '</li>').join('');
    $('b-confirm').disabled = !changes.length;
    $('bulkPreview').hidden = false; msg($('bulkMsg'), '', true);
  });
  $('b-cancel').addEventListener('click', () => { bulkPlan = null; $('bulkPreview').hidden = true; msg($('bulkMsg'), 'Dibatalkan.', true); });
  $('b-confirm').addEventListener('click', () => {
    if (!bulkPlan || !bulkPlan.changes.length) return;
    // Re-check at confirm time: a price edited inline after the preview makes the plan stale.
    const stale = bulkPlan.changes.filter(c => { const p = find(c.id); return !p || p.price !== c.old; });
    if (stale.length) { bulkPlan = null; $('bulkPreview').hidden = true; msg($('bulkMsg'), 'Harga berubah sejak pratinjau (' + stale.map(c => c.name).join(', ') + '). Buat pratinjau lagi.', false); return; }
    bulkPlan.changes.forEach(c => { const p = find(c.id); if (p) p.price = c.next; });
    const ok = log('Ubah harga massal ' + (bulkPlan.pct > 0 ? '+' : '') + bulkPlan.pct + '% untuk ' + (bulkPlan.cat || 'semua kategori') +
      ' (' + bulkPlan.changes.length + ' harga berubah), dibulatkan ke Rp500');
    const n = bulkPlan.changes.length; bulkPlan = null; $('bulkPreview').hidden = true;
    renderTable();
    if (ok) okMsg($('bulkMsg'), n + ' harga diubah.'); else msg($('bulkMsg'), 'Harga diubah tetapi belum tersimpan di browser (lihat pesan di atas).', false);
  });

  // CSV paste: all rows must be valid, otherwise nothing changes and every bad row is listed.
  $('b-csv-apply').addEventListener('click', () => {
    const lines = $('b-csv').value.split(/\r?\n/);
    const errs = [], plan = [];
    let seenRow = false, quoted = false;
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      // Spreadsheet exports may wrap cells in double quotes; they are removed before reading.
      // One separator per row: tab, else semicolon, else comma (so "KR-002;20,000" keeps "20,000" as one price cell and is rejected as a price).
      const sep = line.includes('\t') ? '\t' : line.includes(';') ? ';' : ',';
      const cols = line.split(sep).map(x => { const t = x.trim(), m = /^"(.*)"$/.exec(t); if (m) quoted = true; return m ? m[1].trim() : t; });
      const first = !seenRow; seenRow = true;
      if (first && /^sku$/i.test(cols[0])) return;
      const at = 'Baris ' + (i + 1) + ' (' + line.trim().slice(0, 40) + ')';
      if (cols.length !== 2) { errs.push(at + ': harus tepat 2 kolom (sku dan harga); tulis harga tanpa koma, misalnya 20000 atau 20.000'); return; }
      const p = state.products.find(x => x.sku.toLowerCase() === cols[0].toLowerCase());
      if (!p) { errs.push(at + ': SKU tidak dikenal'); return; }
      const v = parsePrice(cols[1]);
      if (v === null || v <= 0) { errs.push(at + ': harga tidak valid, pakai angka seperti 20000, 20.000 atau Rp 20.000 (maksimal 1.000.000.000)'); return; }
      const bad = badVariant(p.variants, v);
      if (bad) { errs.push(at + ': varian ' + bad + ' akan bernilai Rp0 atau kurang'); return; }
      if (plan.some(x => x.p === p)) { errs.push(at + ': SKU muncul dua kali'); return; }
      plan.push({ p, v });
    });
    if (errs.length && /"/.test($('b-csv').value)) errs.push('Catatan: tanda kutip ganda di sekitar sel dibuang otomatis; harga di dalam tanda kutip tetap tidak boleh memakai koma.');
    $('csvErrors').innerHTML = errs.map(e => '<li>' + esc(e) + '</li>').join('');
    if (errs.length) { msg($('bulkMsg'), 'Tidak ada harga yang diubah: ' + errs.length + ' baris perlu diperbaiki.', false); return; }
    const done = plan.filter(x => x.p.price !== x.v).map(x => { const s = x.p.name + ' ' + rp(x.p.price) + ' → ' + rp(x.v); x.p.price = x.v; return s; });
    let ok = true;
    if (done.length) ok = log('Ubah harga via CSV: ' + done.join('; '));
    renderTable();
    const note = quoted ? ' Tanda kutip di sekitar sel dibuang.' : '';
    if (ok) okMsg($('bulkMsg'), done.length + ' harga diubah.' + note); else msg($('bulkMsg'), 'Harga diubah tetapi belum tersimpan di browser (lihat pesan di atas).', false);
  });

  // Another tab of this page changed the same local copy: warn instead of silently overwriting each other.
  window.addEventListener('storage', e => {
    if (e.key !== KEY) return;
    msg($('tabMsg'), 'Data diubah di tab lain. Muat ulang halaman ini sebelum mengedit lagi, supaya perubahan tidak saling menimpa.', false);
  });

  // Export.
  function exportDoc() {
    return { meta: Object.assign({}, state.meta, { fictional: true, updated: localDate() }), products: state.products };
  }
  $('export').addEventListener('click', () => {
    const doc = exportDoc(), errs = validate(doc), text = JSON.stringify(doc, null, 2);
    $('exportJson').value = text;
    const a = $('exportDownload'); if (a.dataset.url) URL.revokeObjectURL(a.dataset.url);
    if (errs.length) { a.hidden = true; a.removeAttribute('href'); }
    else { a.dataset.url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.href = a.dataset.url; a.hidden = false; }
    msg($('exportMsg'), errs.length ? 'Tidak valid: ' + errs.join('; ') : 'Valid: ' + doc.products.length + ' produk siap diajukan sebagai pull request.', !errs.length);
    log('Ekspor products.json (' + doc.products.length + ' produk)');
  });
  $('exportCopy').addEventListener('click', async () => {
    if (!$('exportJson').value) $('export').click();
    try { await navigator.clipboard.writeText($('exportJson').value); okMsg($('exportMsg'), 'JSON disalin.'); }
    catch (e) { $('exportJson').select(); okMsg($('exportMsg'), 'Salin manual: teks sudah dipilih.'); }
  });

  // Reset and reload both need a second, explicit click.
  $('reset').addEventListener('click', () => { $('resetConfirm').hidden = false; });
  $('resetNo').addEventListener('click', () => { $('resetConfirm').hidden = true; });
  $('resetYes').addEventListener('click', async () => {
    $('resetConfirm').hidden = true;
    try { seedInfo = await fetchSeed(); } catch (e) { msg($('listMsg'), 'Data toko gagal dimuat (' + e.message + '); salinan lokal tidak diubah.', false); return; }
    state = fromSeed(seedInfo); store(); all(); okMsg($('listMsg'), 'Data awal dikembalikan.');
  });
  $('reloadSeed').addEventListener('click', () => { $('reloadConfirm').hidden = false; });
  $('reloadNo').addEventListener('click', () => { $('reloadConfirm').hidden = true; });
  $('keepLocal').addEventListener('click', () => { try { sessionStorage.setItem(KEEP_KEY, seedInfo ? seedInfo.version : ''); } catch (e) { /* hidden for this view only */ } $('staleBox').hidden = true; });
  $('reloadYes').addEventListener('click', () => {
    if (!seedInfo) return;
    $('reloadConfirm').hidden = true;
    state = fromSeed(seedInfo); store(); all(); okMsg($('listMsg'), 'Data terbaru dari toko dimuat.');
  });
  all();
  document.body.dataset.ready = '1';
})();
