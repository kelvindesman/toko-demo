// Shared helpers for the storefront and the seller back office. All data is fictional.
window.Toko = (function () {
  function rp(n) {
    const s = Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return 'Rp' + s;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function imgSrc(image, prefix) {
    if (!image) return prefix + 'img/default.svg';
    if (/^data:image\//.test(image)) return image;
    return prefix + image;
  }
  function roundTo500(n) { return Math.max(0, Math.round(n / 500) * 500); }
  // Highest price the back office accepts (Rp1.000.000.000); anything above is treated as a typo.
  const PRICE_MAX = 1000000000;
  // Parses a rupiah amount typed or pasted by a person or an agent.
  // Accepts "20000", "20.000", "Rp 20.000", "Rp20.000" (leading/trailing spaces and one space after "Rp" only).
  // Anything else (e.g. "20,000", "20 00", "1,5 juta", "abc", above PRICE_MAX) returns null,
  // so a malformed value is rejected instead of being written as a wrong price.
  function parsePrice(raw) {
    const s = String(raw == null ? '' : raw).trim().replace(/^rp\.?[ \u00a0]?/i, '');
    let n = null;
    if (/^\d+$/.test(s)) n = Number(s);
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) n = Number(s.replace(/\./g, ''));
    if (n === null || !Number.isSafeInteger(n) || n > PRICE_MAX) return null;
    return n;
  }
  // Returns the label of the first variant whose total (price + price_add) would be Rp0 or less, else null.
  function badVariant(variants, price) {
    const v = (Array.isArray(variants) ? variants : []).find(x => x && Number.isInteger(x.price_add) && price + x.price_add <= 0);
    return v ? v.label : null;
  }
  // Price for a variant; never below 0 even if data were bad.
  function variantPrice(p, i) {
    const v = Array.isArray(p.variants) && p.variants[i];
    return Math.max(0, p.price + (v && Number.isInteger(v.price_add) ? v.price_add : 0));
  }
  // Validates the products.json shape the agent commits. Returns a list of errors (empty = valid).
  function validate(doc) {
    const errs = [];
    if (!doc || typeof doc !== 'object') return ['bukan objek JSON'];
    if (!doc.meta || doc.meta.fictional !== true) errs.push('meta.fictional harus true');
    if (!Array.isArray(doc.products)) return errs.concat('products harus array');
    const ids = new Set(), skus = new Set();
    doc.products.forEach((p, i) => {
      const at = 'produk #' + (i + 1);
      if (!p || typeof p !== 'object') { errs.push(at + ': bukan objek'); return; }
      if (!/^[a-z0-9-]+$/.test(p.id || '')) errs.push(at + ': id tidak valid');
      if (ids.has(p.id)) errs.push(at + ': id ganda'); ids.add(p.id);
      if (typeof p.sku !== 'string' || !p.sku) errs.push(at + ': sku kosong');
      else { const k = p.sku.toLowerCase(); if (skus.has(k)) errs.push(at + ': sku ganda'); skus.add(k); }
      if (typeof p.name !== 'string' || !p.name) errs.push(at + ': nama kosong');
      if (typeof p.category !== 'string' || !p.category) errs.push(at + ': kategori kosong');
      if (!Number.isSafeInteger(p.price) || p.price <= 0 || p.price > PRICE_MAX) errs.push(at + ': harga harus bilangan bulat > 0 dan maksimal Rp1.000.000.000');
      if (!Number.isInteger(p.stock) || p.stock < 0) errs.push(at + ': stok harus bilangan bulat >= 0');
      if (!Number.isInteger(p.weight_g) || p.weight_g <= 0) errs.push(at + ': berat harus bilangan bulat > 0');
      if (!Array.isArray(p.variants) || !p.variants.length) errs.push(at + ': minimal satu varian');
      else p.variants.forEach(v => {
        if (!v || typeof v.label !== 'string' || !v.label || !Number.isInteger(v.price_add)) errs.push(at + ': varian tidak valid');
        else if (Number.isInteger(p.price) && p.price + v.price_add <= 0) errs.push(at + ': harga varian ' + v.label + ' harus > 0');
      });
      if (!['aktif', 'arsip'].includes(p.status)) errs.push(at + ': status harus aktif atau arsip');
    });
    return errs;
  }
  function localDate(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // Loads data/products.json for a storefront page; shows a readable error instead of a dead page.
  async function loadCatalogue(url, onError) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const doc = await r.json();
      if (!doc || !Array.isArray(doc.products)) throw new Error('format data tidak dikenal');
      return doc;
    } catch (e) {
      onError('Data toko gagal dimuat (' + e.message + '). Coba muat ulang halaman.');
      return null;
    }
  }
  return { rp, esc, imgSrc, roundTo500, parsePrice, badVariant, PRICE_MAX, variantPrice, validate, localDate, loadCatalogue };
})();
