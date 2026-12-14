// E2E for the fictional demo store: drives the seller back office the way an AI agent would
// (browser automation on stable ids), exports products.json, simulates the approved pull request
// by serving the exported file, and checks the public storefront.
// Run: PW=/path/to/node_modules/playwright node tests/e2e.cjs [baseUrl]
const { chromium } = require(process.env.PW || 'playwright');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' };

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (['.git', 'tests', 'node_modules'].includes(e.name)) continue;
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
  if (cond) { passed++; console.log('PASS', name); } else { failed++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); }
}

(async () => {
  const live = process.argv[2];
  let srv, base, dir;
  if (live) { base = live.replace(/\/?$/, '/'); }
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toko-demo-'));
    copyDir(ROOT, dir);
    srv = await serve(dir);
    base = 'http://127.0.0.1:' + srv.address().port + '/';
  }
  const browser = await chromium.launch({ executablePath: CHROME });
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 390, height: 860 } });
  ctx.on('page', p => {
    p.on('pageerror', e => errors.push(p.url() + ' ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(p.url() + ' ' + m.text()); });
  });
  const page = await ctx.newPage();

  if (live) {
    // source: Kelvin 2026-12-14 request ("proof agent can handle product upload add new product update price") — live storefront must serve the catalogue.
    const r = await page.goto(base);
    check('live storefront returns 200', r && r.status() === 200, r && r.status());
    await page.waitForSelector('#grid .card');
    check('live storefront shows 12 products', (await page.locator('#grid .card').count()) === 12);
    const s = await page.goto(base + 'seller/');
    check('live seller page returns 200', s && s.status() === 200);
    check('no console errors', errors.length === 0, errors);
    await browser.close();
    console.log(`\n${passed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  }

  // --- Seller back office -------------------------------------------------
  await page.goto(base + 'seller/');
  await page.waitForSelector('body[data-ready="1"]');
  await page.fill('#actor', 'Agen AI (uji)');

  // source: Kelvin 2026-12-14 request ("proof agent can handle product upload add new product") — add a product through the seller form.
  await page.fill('#f-name', 'Roti Pisang Keju');
  await page.fill('#f-category', 'Roti');
  await page.fill('#f-price', '24000');
  await page.fill('#f-stock', '7');
  await page.fill('#f-sku', 'RT-004');
  await page.fill('#f-weight', '120');
  await page.fill('#f-variants', 'Satuan:0; Isi 3:46000');
  await page.fill('#f-desc', 'Roti isi pisang dan keju cheddar (produk uji, fiktif).');
  await page.setInputFiles('#f-image', path.join(ROOT, 'img', 'default.svg'));
  await page.waitForSelector('#imgPreview', { state: 'visible' });
  await page.click('#f-submit');
  await page.waitForSelector('tr[data-id="roti-pisang-keju"]');
  check('new product appears in seller table', await page.locator('tr[data-id="roti-pisang-keju"]').count() === 1);
  check('add form confirms save', /tersimpan/.test(await page.textContent('#addMsg')));

  // source: Kelvin 2026-12-14 request — duplicate SKU must be refused, not silently saved.
  await page.fill('#f-name', 'Duplikat');
  await page.fill('#f-category', 'Roti');
  await page.fill('#f-price', '1000');
  await page.fill('#f-stock', '1');
  await page.fill('#f-sku', 'RT-004');
  await page.fill('#f-weight', '10');
  await page.click('#f-submit');
  check('duplicate SKU rejected', /SKU sudah dipakai/.test(await page.textContent('#addMsg')));
  await page.fill('#f-name', ''); await page.fill('#f-sku', '');

  // source: Kelvin 2026-12-14 request ("update price") — bulk +10% on one category, rounded to Rp500.
  await page.selectOption('#b-category', 'Pastry');
  await page.fill('#b-percent', '10');
  await page.click('#b-apply');
  const val = async id => Number(await page.inputValue('#price-' + id));
  check('bulk +10% croissant 18000 -> 20000', (await val('croissant-mentega')) === 20000, await val('croissant-mentega'));
  check('bulk +10% pain au chocolat 20000 -> 22000', (await val('pain-au-chocolat')) === 22000, await val('pain-au-chocolat'));
  check('bulk +10% danish 19000 -> 21000', (await val('danish-keju')) === 21000, await val('danish-keju'));
  check('bulk leaves other categories alone', (await val('roti-tawar-gandum')) === 22000);

  // source: Kelvin 2026-12-14 request ("update price") — single inline price edit.
  await page.fill('#price-bolu-pandan', '47000');
  await page.press('#price-bolu-pandan', 'Tab');
  check('single price edit saved', (await val('bolu-pandan')) === 47000);

  // source: Kelvin 2026-12-14 request — CSV price paste by SKU.
  await page.fill('#b-csv', 'sku,harga\nKR-002,115000\nXX-999,1000');
  await page.click('#b-csv-apply');
  check('CSV updates known SKU', (await val('kastengel')) === 115000);
  check('CSV reports skipped unknown SKU', /dilewati/.test(await page.textContent('#bulkMsg')));

  // source: Kelvin 2026-12-14 request — stock adjustment.
  await page.fill('#stock-nastar', '3');
  await page.press('#stock-nastar', 'Tab');
  check('stock change saved', Number(await page.inputValue('#stock-nastar')) === 3);

  // source: Kelvin 2026-12-14 request — archive a product (hidden from storefront).
  await page.click('#archive-putri-salju');
  check('archive sets status', (await page.textContent('#status-putri-salju')).trim() === 'arsip');

  // source: Kelvin 2026-12-14 request — changes persist across reload (localStorage) with a change log.
  await page.reload();
  await page.waitForSelector('body[data-ready="1"]');
  check('changes persist after reload', (await val('bolu-pandan')) === 47000 && await page.locator('tr[data-id="roti-pisang-keju"]').count() === 1);
  const logText = await page.textContent('#log');
  check('change log records actor and actions', /Agen AI \(uji\)/.test(logText) && /Tambah produk Roti Pisang Keju/.test(logText) && /Ubah harga massal \+10%/.test(logText), logText.slice(0, 200));

  // source: Kelvin 2026-12-14 request — export products.json valid against the schema.
  await page.click('#export');
  check('export reports valid', /^Valid/.test(await page.textContent('#exportMsg')), await page.textContent('#exportMsg'));
  const exported = JSON.parse(await page.inputValue('#exportJson'));
  const schemaErrs = await page.evaluate(d => Toko.validate(d), exported);
  check('exported JSON passes schema', schemaErrs.length === 0, schemaErrs);
  check('exported JSON has 13 products incl. new one', exported.products.length === 13 && exported.products.some(p => p.id === 'roti-pisang-keju' && p.price === 24000 && p.stock === 7));
  check('exported JSON stays marked fictional', exported.meta.fictional === true);
  check('seller page no horizontal scroll at 390px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // --- Simulate the approved pull request: serve the exported file ----------
  // source: Kelvin 2026-12-14 request — storefront shows the update after the PR is merged.
  fs.writeFileSync(path.join(dir, 'data', 'products.json'), JSON.stringify(exported, null, 2));
  const shop = await ctx.newPage();
  await shop.goto(base);
  await shop.waitForSelector('#grid .card');
  check('storefront shows 12 active products (13 minus archived)', (await shop.locator('#grid .card').count()) === 12);
  check('archived product hidden from storefront', await shop.locator('.card[data-id="putri-salju"]').count() === 0);
  await shop.fill('#q', 'pisang');
  check('storefront search finds new product', await shop.locator('.card[data-id="roti-pisang-keju"]').count() === 1 && (await shop.locator('#grid .card').count()) === 1);
  await shop.fill('#q', '');
  check('storefront shows updated price Rp20.000', /Rp20\.000/.test(await shop.textContent('.card[data-id="croissant-mentega"]')));
  await shop.selectOption('#sort', 'asc');
  const prices = await shop.$$eval('#grid .price', els => els.map(e => Number(e.textContent.replace(/\D/g, ''))));
  check('sort by price ascending', prices.every((p, i) => !i || prices[i - 1] <= p), prices);
  check('storefront no horizontal scroll at 390px', await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shop.goto(base + 'produk.html?id=roti-pisang-keju');
  await shop.waitForSelector('#pname');
  check('product page renders new product', (await shop.textContent('#pname')) === 'Roti Pisang Keju' && /Rp24\.000/.test(await shop.textContent('#pprice')));
  await shop.check('input[name=variant][value="1"]');
  check('variant changes price', /Rp70\.000/.test(await shop.textContent('#pprice')), await shop.textContent('#pprice'));
  check('product page no horizontal scroll at 390px', await shop.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  check('no console errors', errors.length === 0, errors);
  await browser.close();
  srv.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
