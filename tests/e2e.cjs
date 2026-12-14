// E2E for the fictional demo store. It drives the seller back office the way an AI agent would
// (browser automation on stable ids), exports products.json, simulates the approved pull request by
// serving the exported file, and checks the public storefront. Negative tests cover the bugs found in
// the toko-demo review of 2026-12-14 (cited per test as "toko-demo review 2026-12-14 <id>").
// Run: PW=/path/to/node_modules/playwright [CHROME_PATH=...] node tests/e2e.cjs [liveBaseUrl]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const KEY = 'tokoDemo.v2';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

// Independent schema check (deliberately not the app's own Toko.validate).
function schemaErrors(doc) {
  const e = [];
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return ['root is not an object'];
  if (!doc.meta || doc.meta.fictional !== true) e.push('meta.fictional !== true');
  if (!doc.meta || !/^\d{4}-\d{2}-\d{2}$/.test(doc.meta.updated || '')) e.push('meta.updated not YYYY-MM-DD');
  if (!Array.isArray(doc.products) || !doc.products.length) return e.concat('products missing');
  const ids = new Set(), skus = new Set();
  for (const p of doc.products) {
    const at = (p && p.id) || '?';
    if (!p || typeof p !== 'object') { e.push('product not object'); continue; }
    if (typeof p.id !== 'string' || !/^[a-z0-9-]+$/.test(p.id) || ids.has(p.id)) e.push(at + ': bad or duplicate id'); ids.add(p.id);
    if (typeof p.sku !== 'string' || !p.sku || skus.has(p.sku.toLowerCase())) e.push(at + ': bad or duplicate sku'); skus.add(String(p.sku).toLowerCase());
    for (const k of ['name', 'category', 'description', 'image']) if (typeof p[k] !== 'string') e.push(at + ': ' + k + ' not string');
    if (!Number.isInteger(p.price) || p.price <= 0) e.push(at + ': price');
    if (!Number.isInteger(p.stock) || p.stock < 0) e.push(at + ': stock');
    if (!Number.isInteger(p.weight_g) || p.weight_g <= 0) e.push(at + ': weight_g');
    if (!['aktif', 'arsip'].includes(p.status)) e.push(at + ': status');
    if (!Array.isArray(p.variants) || !p.variants.length) e.push(at + ': variants');
    else for (const v of p.variants) if (typeof v.label !== 'string' || !v.label || !Number.isInteger(v.price_add) || p.price + v.price_add <= 0) e.push(at + ': variant ' + JSON.stringify(v));
    if (typeof p.image === 'string' && !/^data:image\//.test(p.image) && !fs.existsSync(path.join(ROOT, p.image))) e.push(at + ': image file missing ' + p.image);
    for (const k of Object.keys(p)) if (!['id', 'sku', 'name', 'category', 'price', 'stock', 'weight_g', 'variants', 'description', 'image', 'status'].includes(k)) e.push(at + ': unexpected key ' + k);
    if (/(rating|ulasan|terjual|review)/i.test(JSON.stringify(p))) e.push(at + ': social proof field');
  }
  return e;
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (['.git', 'tests', 'node_modules', '.claude'].includes(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
}
function serve(dir) {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(dir, p);
      if (!f.startsWith(dir) || !fs.existsSync(f)) { rsp.writeHead(404); return rsp.end('not found'); }
      rsp.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    }).listen(0, '127.0.0.1', () => res(srv));
  });
}

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('PASS', name); } else { failed++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 300)); }
}
function finish(browser, srv) {
  return browser.close().then(() => { if (srv) srv.close(); console.log(`\n${passed} passed, ${failed} failed`); process.exit(failed ? 1 : 0); });
}

(async () => {
  const live = process.argv[2];
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors = [];
  function watch(ctx) {
    ctx.on('page', p => {
      p.on('pageerror', e => errors.push(p.url() + ' ' + e.message));
      p.on('console', m => { if (m.type() === 'error') errors.push(p.url() + ' ' + m.text()); });
    });
  }

  // source: Kelvin chat 2026-12-14 ("proof agent can handle product upload add new product update price") and toko-demo review 2026-12-14 (no test validated the committed file).
  const committed = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'products.json'), 'utf8'));
  check('committed data/products.json passes independent schema', schemaErrors(committed).length === 0, schemaErrors(committed));

  if (live) {
    // source: toko-demo review 2026-12-14 (live smoke hardcoded 12 products) — count from the live JSON instead.
    const base = live.replace(/\/?$/, '/');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 860 } }); watch(ctx);
    const page = await ctx.newPage();
    const r = await page.goto(base);
    check('live storefront returns 200', r && r.status() === 200, r && r.status());
    const liveDoc = await (await page.request.get(base + 'data/products.json')).json();
    check('live products.json passes independent schema', schemaErrors(liveDoc).filter(x => !/image file missing/.test(x)).length === 0, schemaErrors(liveDoc));
    check('live products.json matches committed file', JSON.stringify(liveDoc) === JSON.stringify(committed));
    await page.waitForSelector('#grid .card');
    const active = liveDoc.products.filter(p => p.status === 'aktif').length;
    check('live storefront shows every active product (' + active + ')', (await page.locator('#grid .card').count()) === active);
    const s = await page.goto(base + 'seller/');
    check('live seller page returns 200', s && s.status() === 200);
    await page.waitForSelector('body[data-ready="1"]');
    check('live seller shows local-copy base line', /Salinan lokal berdasarkan/.test(await page.textContent('#baseInfo')));
    check('no console errors', errors.length === 0, errors);
    return finish(browser);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toko-demo-'));
  copyDir(ROOT, dir);
  const dataFile = path.join(dir, 'data', 'products.json');
  const originalData = fs.readFileSync(dataFile, 'utf8');
  const srv = await serve(dir);
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const ctx = await browser.newContext({ viewport: { width: 390, height: 860 } }); watch(ctx);
  const page = await ctx.newPage();
  const val = async id => Number(await page.inputValue('#price-' + id));
  const stock = async id => Number(await page.inputValue('#stock-' + id));

  // --- Seller back office -------------------------------------------------
  await page.goto(base + 'seller/');
  await page.waitForSelector('body[data-ready="1"]');
  await page.fill('#actor', 'Agen AI (uji)');
  // source: toko-demo review 2026-12-14 H2 (stale local copy) — the page states which repository data the local copy is based on.
  check('seller shows "Salinan lokal berdasarkan" with the data date', /Salinan lokal berdasarkan data toko tanggal \d{4}-\d{2}-\d{2}/.test(await page.textContent('#baseInfo')));

  // source: toko-demo review 2026-12-14 round 2 #1, #2, #4 — parsePrice itself: only well-formed whole rupiah up to Rp1.000.000.000; fails if it ever becomes lenient.
  const priceCases = [['20000', 20000], ['20.000', 20000], ['Rp 20.000', 20000], ['Rp20.000', 20000], ['Rp\u00a020.000', 20000], [' 20.000 ', 20000], ['1.000.000', 1000000],
    ['020000', 20000], ['1000000000', 1000000000], ['20,000', null], ['20 00', null], ['2 0 0', null], ['Rp  20.000', null], ['20.00', null],
    ['20.0000', null], ['1,5 juta', null], ['-5', null], ['', null], ['Rp', null], ['abc', null], ['1000000001', null], ['1.000.000.001', null],
    ['99999999999999999999999', null]];
  const priceGot = await page.evaluate(cs => cs.map(c => Toko.parsePrice(c[0])), priceCases);
  const priceBad = priceCases.filter((c, i) => priceGot[i] !== c[1]).map((c, i) => c[0]);
  check('parsePrice accepts only well-formed whole rupiah (' + priceCases.length + ' cases)', priceBad.length === 0, priceCases.map((c, i) => [c[0], c[1], priceGot[i]]).filter(x => x[1] !== x[2]));

  // source: toko-demo review 2026-12-14 M (photo type only checked via accept) — wrong MIME is rejected.
  await page.setInputFiles('#f-image', { name: 'catatan.txt', mimeType: 'text/plain', buffer: Buffer.from('bukan foto') });
  check('non-image file rejected', /Format foto/.test(await page.textContent('#addMsg')), await page.textContent('#addMsg'));
  // source: toko-demo review 2026-12-14 M (photo size) — a photo over 200 KB is rejected.
  await page.setInputFiles('#f-image', { name: 'besar.png', mimeType: 'image/png', buffer: Buffer.alloc(250 * 1024, 1) });
  check('photo over 200 KB rejected', /lebih dari 200 KB/.test(await page.textContent('#addMsg')), await page.textContent('#addMsg'));
  // source: toko-demo review 2026-12-14 M (submit before FileReader finishes saved the default image) — submit is blocked while reading.
  await page.evaluate(() => {
    const orig = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function (f) { setTimeout(() => orig.call(this, f), 1200); };
    window.__restoreFR = () => { FileReader.prototype.readAsDataURL = orig; };
  });
  await page.setInputFiles('#f-image', path.join(ROOT, 'img', 'default.svg'));
  check('submit button disabled while photo is read', await page.isDisabled('#f-submit'));
  await page.evaluate(() => document.getElementById('addForm').requestSubmit());
  check('submit during photo read is refused', /masih diproses/.test(await page.textContent('#addMsg')), await page.textContent('#addMsg'));
  await page.waitForSelector('#imgPreview', { state: 'visible' });
  check('submit re-enabled after photo is read', !(await page.isDisabled('#f-submit')));
  await page.evaluate(() => window.__restoreFR());

  // source: Kelvin chat 2026-12-14 ("add new product") — add a product through the seller form, price typed as "24.000".
  await page.fill('#f-name', 'Roti Pisang Keju');
  await page.fill('#f-category', 'Roti');
  await page.fill('#f-price', '24.000');
  await page.fill('#f-stock', '7');
  await page.fill('#f-sku', 'RT-004');
  await page.fill('#f-weight', '120');
  await page.fill('#f-variants', 'Satuan:0; Isi 3:46.000');
  await page.fill('#f-desc', 'Roti isi pisang dan keju (produk uji, fiktif).');
  await page.click('#f-submit');
  await page.waitForSelector('tr[data-id="roti-pisang-keju"]');
  check('new product appears in seller table with price 24000', (await val('roti-pisang-keju')) === 24000, await val('roti-pisang-keju'));

  // source: Kelvin chat 2026-12-14 — a duplicate SKU (any case) must be refused, not silently saved.
  await page.fill('#f-name', 'Duplikat'); await page.fill('#f-category', 'Roti'); await page.fill('#f-price', '1000');
  await page.fill('#f-stock', '1'); await page.fill('#f-sku', 'rt-004'); await page.fill('#f-weight', '10');
  await page.click('#f-submit');
  check('duplicate SKU rejected', /SKU sudah dipakai/.test(await page.textContent('#addMsg')) && (await page.locator('tr[data-id="duplikat"]').count()) === 0);

  // source: toko-demo review 2026-12-14 L (unescaped values) — a script-like product name renders as text.
  const XSS = '<img src=x onerror="window.__xss=1">';
  await page.fill('#f-name', XSS); await page.fill('#f-category', 'Uji'); await page.fill('#f-price', '1000');
  await page.fill('#f-stock', '1'); await page.fill('#f-sku', 'XS-001'); await page.fill('#f-weight', '10');
  await page.click('#f-submit');
  await page.waitForTimeout(200);
  check('script-like name shown as text in seller table', (await page.locator('#ptable tbody').innerText()).includes('<img src=x') &&
    (await page.locator('#ptable tbody img[src="x"]').count()) === 0 && !(await page.evaluate(() => window.__xss)));

  // source: toko-demo review 2026-12-14 round 2 #4 (add form never tried bad prices) — nothing is added for any of these.
  const before = await page.locator('#ptable tbody tr').count();
  async function addTry(price, weight, variants) {
    await page.evaluate(() => { document.getElementById('addForm').reset(); });
    await page.fill('#f-name', 'Uji Harga'); await page.fill('#f-category', 'Uji'); await page.fill('#f-sku', 'UH-001');
    await page.fill('#f-stock', '1'); await page.fill('#f-price', price); await page.fill('#f-weight', weight);
    await page.fill('#f-variants', variants);
    await page.click('#f-submit');
    return page.textContent('#addMsg');
  }
  check('add form "24,000" rejected as harga', (await addTry('24,000', '', 'Satuan:0')) === 'Periksa: harga, berat.');
  check('add form "1.000.000" accepted as a price (only berat missing)', (await addTry('1.000.000', '', 'Satuan:0')) === 'Periksa: berat.');
  check('add form huge number rejected as harga', (await addTry('99999999999999999999999', '', 'Satuan:0')) === 'Periksa: harga, berat.');
  const vComma = await addTry('20000', '10', 'Satuan:0; Isi 6:88,000');
  check('add form variant "Isi 6:88,000" rejected', /^Periksa: varian Isi 6: tambahan harga/.test(vComma), vComma);
  // source: toko-demo review 2026-12-14 round 2 #3 — a variant total of Rp0 or less is refused in the add form.
  const vNeg = await addTry('20000', '10', 'Satuan:0; Setengah:-21.000');
  check('add form negative variant total rejected', /^Periksa: varian Setengah: total harga harus lebih dari Rp0/.test(vNeg), vNeg);
  check('no product added by the rejected attempts', (await page.locator('#ptable tbody tr').count()) === before);
  await page.evaluate(() => { document.getElementById('addForm').reset(); document.getElementById('f-variants').value = 'Satuan:0'; });

  // source: Kelvin chat 2026-12-14 ("update price") and toko-demo review 2026-12-14 M (no preview) — bulk +10% on Pastry previews before it changes anything.
  await page.selectOption('#b-category', 'Pastry');
  await page.fill('#b-percent', '10');
  await page.click('#b-apply');
  check('bulk preview lists 3 Pastry changes', (await page.locator('#bulkList li').count()) === 3);
  check('bulk preview changes nothing before confirm', (await val('croissant-mentega')) === 18000);
  await page.click('#b-confirm');
  check('bulk +10% Pastry applied after confirm (18000→20000, 20000→22000, 19000→21000)',
    (await val('croissant-mentega')) === 20000 && (await val('pain-au-chocolat')) === 22000 && (await val('danish-keju')) === 21000,
    [await val('croissant-mentega'), await val('pain-au-chocolat'), await val('danish-keju')]);
  check('bulk leaves other categories alone', (await val('roti-tawar-gandum')) === 22000);

  // source: toko-demo review 2026-12-14 M (rounding: 15000 +1% = 15150 rounds back but was counted) — only real changes count.
  await page.selectOption('#b-category', 'Roti');
  await page.fill('#b-percent', '1');
  await page.click('#b-apply');
  const summary = await page.textContent('#bulkSummary');
  check('rounding preview: 1 change, 3 unchanged after rounding', /^1 harga akan berubah; 3 tidak berubah/.test(summary), summary);
  check('15000 +1% is not in the change list', (await page.locator('#bulkList li[data-id="roti-kopi-mentega"]').count()) === 0);
  await page.click('#b-confirm');
  check('15000 stays 15000 and 28000 becomes 28500', (await val('roti-kopi-mentega')) === 15000 && (await val('roti-sobek-cokelat')) === 28500);
  check('bulk log counts only changed prices', /Ubah harga massal \+1% untuk Roti \(1 harga berubah\)/.test(await page.textContent('#log')));

  // source: toko-demo review 2026-12-14 round 3 (bulk plan not re-validated) — a price edited inline after the preview makes the plan stale; confirm must refuse, not overwrite.
  await page.selectOption('#b-category', 'Roti');
  await page.fill('#b-percent', '10');
  await page.click('#b-apply');
  await page.fill('#price-roti-sobek-cokelat', '30000');
  await page.press('#price-roti-sobek-cokelat', 'Tab');
  await page.click('#b-confirm');
  check('stale bulk plan refused at confirm, inline edit kept', (await val('roti-sobek-cokelat')) === 30000 && /Harga berubah sejak pratinjau/.test(await page.textContent('#bulkMsg')), await page.textContent('#bulkMsg'));
  await page.fill('#price-roti-sobek-cokelat', '28500');
  await page.press('#price-roti-sobek-cokelat', 'Tab');

  // source: toko-demo review 2026-12-14 round 2 #3 — bulk -60% on Kue would push Bolu Pandan's "Setengah" variant (-21.000) to Rp0 or less: blocked in the preview.
  await page.selectOption('#b-category', 'Kue');
  await page.fill('#b-percent', '-60');
  await page.click('#b-apply');
  const blk = await page.textContent('#bulkSummary');
  check('bulk preview blocks a change that breaks a variant', /1 diblokir: Bolu Pandan \(varian Setengah/.test(blk) &&
    (await page.locator('#bulkList li[data-id="bolu-pandan"]').count()) === 0, blk);
  await page.click('#b-cancel');

  // source: Kelvin chat 2026-12-14 ("update price") — single inline price edit (verified after reload below).
  await page.fill('#price-bolu-pandan', '47000');
  await page.press('#price-bolu-pandan', 'Tab');
  // source: toko-demo review 2026-12-14 round 2 #3 — inline price that makes a variant Rp0 or less is refused and reverted.
  await page.fill('#price-bolu-pandan', '20000');
  await page.press('#price-bolu-pandan', 'Tab');
  check('inline price breaking a variant is refused', (await val('bolu-pandan')) === 47000 && /varian Setengah/.test(await page.textContent('#listMsg')), await page.textContent('#listMsg'));
  // source: toko-demo review 2026-12-14 round 2 #2 — inline price above Rp1.000.000.000 is refused and reverted.
  await page.fill('#price-lapis-legit', '99999999999999999999999');
  await page.press('#price-lapis-legit', 'Tab');
  check('inline huge price refused', (await val('lapis-legit')) === 185000 && /1\.000\.000\.000/.test(await page.textContent('#listMsg')), await page.textContent('#listMsg'));

  // source: toko-demo review 2026-12-14 H1 (CSV "20,000" became Rp20, "115.000" became Rp115) — malformed rows block the whole paste.
  await page.fill('#b-csv', 'sku,harga\nKR-002,20,000');
  await page.click('#b-csv-apply');
  check('CSV "20,000" (3 columns) rejected, price unchanged', (await val('kastengel')) === 110000 && /2 kolom/.test(await page.textContent('#csvErrors')));
  await page.fill('#b-csv', 'KR-002,abc');
  await page.click('#b-csv-apply');
  check('CSV non-number rejected', (await val('kastengel')) === 110000 && /harga tidak valid/.test(await page.textContent('#csvErrors')));
  // source: toko-demo review 2026-12-14 round 2 #4 — "20,000" behind a semicolon or tab reaches parsePrice (2 columns) and must still be rejected; so must "20 00" and huge numbers.
  for (const bad of ['KR-002;20,000', 'KR-002\t20,000', 'KR-002,20 00', 'KR-002;99999999999999999999999']) {
    await page.fill('#b-csv', bad);
    await page.click('#b-csv-apply');
    check('CSV ' + JSON.stringify(bad) + ' rejected, price unchanged', (await val('kastengel')) === 110000 && /harga tidak valid/.test(await page.textContent('#csvErrors')), await page.textContent('#csvErrors'));
  }
  // source: toko-demo review 2026-12-14 round 2 #3 — CSV price that makes a variant Rp0 or less is rejected.
  await page.fill('#b-csv', 'KU-001;20.000');
  await page.click('#b-csv-apply');
  check('CSV price breaking a variant rejected', (await val('bolu-pandan')) === 47000 && /varian Setengah/.test(await page.textContent('#csvErrors')), await page.textContent('#csvErrors'));
  await page.fill('#b-csv', 'sku,harga\nKR-002,115.000\nXX-999,1000');
  await page.click('#b-csv-apply');
  check('CSV with one unknown SKU changes nothing', (await val('kastengel')) === 110000 && /SKU tidak dikenal/.test(await page.textContent('#csvErrors')) &&
    /Tidak ada harga yang diubah/.test(await page.textContent('#bulkMsg')));
  // source: toko-demo review 2026-12-14 H1 — "115.000", "Rp 21.500" and tab/semicolon separators are read as whole rupiah.
  // source: toko-demo review 2026-12-14 round 2 #7 — header after leading blank lines is skipped; Excel-style quoted cells are unwrapped.
  await page.fill('#b-csv', '\n\nsku;harga\n"KR-002";"115.000"\nPS-003\tRp 21.500\nRT-002,Rp29.000');
  await page.click('#b-csv-apply');
  check('CSV "115.000" → 115000, tab "Rp 21.500" → 21500, "Rp29.000" → 29000',
    (await val('kastengel')) === 115000 && (await val('danish-keju')) === 21500 && (await val('roti-sobek-cokelat')) === 29000,
    [await val('kastengel'), await val('danish-keju'), await val('roti-sobek-cokelat')]);
  check('CSV error list cleared after a valid paste', (await page.locator('#csvErrors li').count()) === 0);
  check('CSV success notes the removed quotes', /Tanda kutip/.test(await page.textContent('#bulkMsg')), await page.textContent('#bulkMsg'));

  // source: Kelvin chat 2026-12-14 — stock adjustment (verified after reload, in the export and on the storefront below).
  await page.fill('#stock-nastar', '3');
  await page.press('#stock-nastar', 'Tab');

  // source: Kelvin chat 2026-12-14 and toko-demo review 2026-12-14 M (bulk included archived products) — archive, then bulk skips it.
  await page.click('#archive-putri-salju');
  check('archive sets status', (await page.textContent('#status-putri-salju')).trim() === 'arsip');
  await page.selectOption('#b-category', 'Kue Kering');
  await page.fill('#b-percent', '5');
  await page.click('#b-apply');
  check('bulk preview says 1 archived product skipped', /1 produk arsip dilewati/.test(await page.textContent('#bulkSummary')), await page.textContent('#bulkSummary'));
  await page.click('#b-confirm');
  check('bulk +5% Kue Kering: 120000→126000, 115000→121000, archived 95000 unchanged',
    (await val('nastar')) === 126000 && (await val('kastengel')) === 121000 && (await val('putri-salju')) === 95000,
    [await val('nastar'), await val('kastengel'), await val('putri-salju')]);

  // source: Kelvin chat 2026-12-14 — changes persist across reload with a change log.
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  check('after reload: price edit 47000, stock 3, new product kept',
    (await val('bolu-pandan')) === 47000 && (await stock('nastar')) === 3 && (await page.locator('tr[data-id="roti-pisang-keju"]').count()) === 1);
  const logText = await page.textContent('#log');
  check('change log records actor and actions', /Agen AI \(uji\)/.test(logText) && /Tambah produk Roti Pisang Keju/.test(logText) &&
    /Stok Nastar: 15 → 3/.test(logText) && /Harga Bolu Pandan: Rp45\.000 → Rp47\.000/.test(logText), logText.slice(0, 300));

  // source: toko-demo review 2026-12-14 H3 (quota errors swallowed, UI said "Tersimpan") — a failed save is visible.
  await page.evaluate(() => { window.__origSet = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); }; });
  await page.fill('#stock-lapis-legit', '2');
  await page.press('#stock-lapis-legit', 'Tab');
  check('storage failure shows an error, not "Tersimpan"', /Gagal menyimpan/.test(await page.textContent('#storageMsg')) &&
    !/Tersimpan/.test(await page.textContent('#listMsg')), [await page.textContent('#storageMsg'), await page.textContent('#listMsg')]);
  await page.evaluate(() => { Storage.prototype.setItem = window.__origSet; });
  await page.fill('#stock-lapis-legit', '3');
  await page.press('#stock-lapis-legit', 'Tab');
  check('error clears once saving works again', (await page.textContent('#storageMsg')) === '' && /Tersimpan/.test(await page.textContent('#listMsg')));

  // source: toko-demo review 2026-12-14 M (reset wiped edits with no confirmation) — reset needs a second click.
  check('reset confirmation hidden until reset is clicked', await page.isHidden('#resetConfirm'));
  await page.click('#reset');
  check('reset asks for confirmation and changes nothing yet', await page.isVisible('#resetConfirm') && (await val('bolu-pandan')) === 47000);
  await page.click('#resetNo');
  check('cancel hides the reset confirmation and keeps edits', await page.isHidden('#resetConfirm') && (await val('bolu-pandan')) === 47000);

  // source: toko-demo review 2026-12-14 L (download link before export) — no download link until a valid export.
  check('download link hidden before export', await page.isHidden('#exportDownload'));
  // source: Kelvin chat 2026-12-14 — export products.json for the pull request.
  await page.click('#export');
  check('export reports valid', /^Valid/.test(await page.textContent('#exportMsg')), await page.textContent('#exportMsg'));
  check('download link shown after export', await page.isVisible('#exportDownload'));
  const exported = JSON.parse(await page.inputValue('#exportJson'));
  check('exported JSON passes independent schema', schemaErrors(exported).length === 0, schemaErrors(exported));
  const ex = id => exported.products.find(p => p.id === id) || {};
  check('export contains new product, stock 3, edited prices, archive',
    exported.products.length === committed.products.length + 2 && ex('roti-pisang-keju').price === 24000 && ex('roti-pisang-keju').variants[1].price_add === 46000 &&
    ex('nastar').stock === 3 && ex('bolu-pandan').price === 47000 && ex('putri-salju').status === 'arsip' && ex('lapis-legit').stock === 3);
  const today = new Date(); const ymd = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
  check('export date is the local date', exported.meta.updated === ymd, exported.meta.updated);
  check('seller page no horizontal scroll at 390px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // --- Corrupt and stale local state (separate browser contexts) ------------
  // source: toko-demo review 2026-12-14 M (corrupt localStorage killed the page) — bad shapes fall back to the repository data.
  for (const bad of ['{', JSON.stringify({ meta: {}, base: 'x', log: [], products: [1, 2] })]) {
    const c = await browser.newContext(); watch(c);
    const p = await c.newPage();
    await p.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [KEY, bad]);
    await p.goto(base + 'seller/');
    await p.waitForSelector('body[data-ready="1"]');
    check('corrupt local copy ' + JSON.stringify(bad.slice(0, 20)) + ' recovers with a notice',
      /rusak/.test(await p.textContent('#listMsg')) && (await p.locator('#ptable tbody tr').count()) === committed.products.length);
    // source: toko-demo review 2026-12-14 round 2 #5 — the unreadable copy is kept under tokoDemo.v2.corrupt before being replaced.
    check('corrupt copy backed up before overwrite', (await p.evaluate(k => localStorage.getItem(k + '.corrupt'), KEY)) === bad && /\.corrupt/.test(await p.textContent('#listMsg')));
    await c.close();
  }
  // source: toko-demo review 2026-12-14 H2 — after the repository data changes, the seller is told and can reload it.
  {
    const c = await browser.newContext(); watch(c);
    const p = await c.newPage();
    await p.goto(base + 'seller/'); await p.waitForSelector('body[data-ready="1"]');
    check('fresh copy shows no stale warning', await p.isHidden('#staleBox'));
    const c2 = await browser.newContext(); watch(c2);
    const p2 = await c2.newPage();
    await p2.goto(base + 'seller/'); await p2.waitForSelector('body[data-ready="1"]');
    const changed = JSON.parse(originalData); changed.meta.updated = '2027-01-02';
    fs.writeFileSync(dataFile, JSON.stringify(changed, null, 2));
    // source: toko-demo review 2026-12-14 round 2 #6 — "Tetap pakai salinan lokal" stays dismissed for the session (it came back after the next action/reload).
    await p2.reload(); await p2.waitForSelector('body[data-ready="1"]');
    check('second copy sees the stale warning', await p2.isVisible('#staleBox'));
    await p2.click('#keepLocal');
    await p2.fill('#f-name', 'Tetap Lokal'); await p2.fill('#f-category', 'Uji'); await p2.fill('#f-price', '1000');
    await p2.fill('#f-stock', '1'); await p2.fill('#f-sku', 'TL-001'); await p2.fill('#f-weight', '10');
    await p2.click('#f-submit');
    await p2.waitForSelector('tr[data-id="tetap-lokal"]');
    check('stale warning stays dismissed after adding a product', await p2.isHidden('#staleBox'));
    await p2.reload(); await p2.waitForSelector('body[data-ready="1"]');
    check('stale warning stays dismissed after reload in the same session', await p2.isHidden('#staleBox'));
    await c2.close();
    await p.reload(); await p.waitForSelector('body[data-ready="1"]');
    check('stale warning shown after repository data changed', await p.isVisible('#staleBox'));
    check('reload confirmation hidden until asked', await p.isHidden('#reloadConfirm'));
    await p.click('#reloadSeed');
    check('reload asks for confirmation', await p.isVisible('#reloadConfirm'));
    await p.click('#reloadYes');
    check('reload replaces the local copy with the new data', /tanggal 2027-01-02/.test(await p.textContent('#baseInfo')) && await p.isHidden('#staleBox'));
    fs.writeFileSync(dataFile, originalData);
    await c.close();
  }
  // source: toko-demo review 2026-12-14 round 2 #8 — two tabs on the same local copy: the other tab is warned instead of silently overwritten.
  {
    const c = await browser.newContext(); watch(c);
    const a = await c.newPage(), b = await c.newPage();
    await a.goto(base + 'seller/'); await a.waitForSelector('body[data-ready="1"]');
    await b.goto(base + 'seller/'); await b.waitForSelector('body[data-ready="1"]');
    check('no other-tab warning at start', (await b.textContent('#tabMsg')) === '');
    await a.fill('#stock-nastar', '9'); await a.press('#stock-nastar', 'Tab');
    await b.waitForFunction(() => document.getElementById('tabMsg').textContent !== '', null, { timeout: 3000 }).catch(() => {});
    check('other tab warned after a change in the first tab', /tab lain/.test(await b.textContent('#tabMsg')), await b.textContent('#tabMsg'));
    await c.close();
  }

  // --- Simulate the approved pull request: serve the exported file ----------
  // source: Kelvin chat 2026-12-14 — the storefront shows the update after the PR is merged.
  fs.writeFileSync(dataFile, JSON.stringify(exported, null, 2));
  const shop = await ctx.newPage();
  await shop.goto(base);
  await shop.waitForSelector('#grid .card');
  const activeCount = exported.products.filter(p => p.status === 'aktif').length;
  check('storefront shows every active product (' + activeCount + ')', (await shop.locator('#grid .card').count()) === activeCount);
  check('archived product hidden from storefront', await shop.locator('.card[data-id="putri-salju"]').count() === 0);
  check('storefront shows updated stock for Nastar', /stok 3\b/.test(await shop.textContent('.card[data-id="nastar"]')));
  check('storefront shows updated price Rp20.000', /Rp20\.000/.test(await shop.textContent('.card[data-id="croissant-mentega"]')));
  check('script-like name renders as text on storefront', (await shop.locator('#grid').innerText()).includes('<img src=x') && !(await shop.evaluate(() => window.__xss)));
  await shop.fill('#q', 'pisang');
  check('storefront search finds new product', await shop.locator('.card[data-id="roti-pisang-keju"]').count() === 1 && (await shop.locator('#grid .card').count()) === 1);
  await shop.fill('#q', '');
  await shop.selectOption('#sort', 'asc');
  const prices = await shop.$$eval('#grid .price', els => els.map(e => Number(e.textContent.replace(/\D/g, ''))));
  check('sort by price ascending', prices.length === activeCount && prices.every((p, i) => !i || prices[i - 1] <= p), prices);
  check('storefront no horizontal scroll at 390px', await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shop.goto(base + 'produk.html?id=roti-pisang-keju');
  await shop.waitForSelector('#pname');
  check('product page renders new product', (await shop.textContent('#pname')) === 'Roti Pisang Keju' && /Rp24\.000/.test(await shop.textContent('#pprice')));
  await shop.check('input[name=variant][value="1"]');
  check('variant changes price to Rp70.000', /Rp70\.000/.test(await shop.textContent('#pprice')), await shop.textContent('#pprice'));
  check('product page no horizontal scroll at 390px', await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check('no console errors in the main flow', errors.length === 0, errors);

  // --- Storefront failure paths (own context; their expected network errors are not counted) ---
  {
    const c = await browser.newContext();
    const p = await c.newPage();
    // source: toko-demo review 2026-12-14 M (failed fetch left "Memuat…" forever) — a readable error instead.
    await p.route('**/data/products.json', r => r.fulfill({ status: 500, body: 'error' }));
    await p.goto(base);
    await p.waitForSelector('#grid [role=alert]');
    check('storefront shows an error when data fails to load', /gagal dimuat/.test(await p.textContent('#grid')));
    await p.goto(base + 'produk.html?id=nastar');
    await p.waitForSelector('#main [role=alert]');
    check('product page shows an error when data fails to load', /gagal dimuat/.test(await p.textContent('#main')));
    await p.unroute('**/data/products.json');
    // source: toko-demo review 2026-12-14 M (empty variants threw) — a product with no variants still renders its price.
    const noVar = JSON.parse(originalData); noVar.products[0].variants = [];
    await p.route('**/data/products.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(noVar) }));
    const perr = []; p.on('pageerror', e => perr.push(e.message));
    await p.goto(base + 'produk.html?id=' + noVar.products[0].id);
    await p.waitForSelector('#pprice');
    check('product with empty variants renders base price', /Rp22\.000/.test(await p.textContent('#pprice')) && perr.length === 0, perr);
    await c.close();
  }

  return finish(browser, srv);
})().catch(e => { console.error(e); process.exit(1); });
