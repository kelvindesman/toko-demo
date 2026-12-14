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
  // Validates the products.json shape the agent commits. Returns a list of errors (empty = valid).
  function validate(doc) {
    const errs = [];
    if (!doc || typeof doc !== 'object') return ['bukan objek JSON'];
    if (!doc.meta || doc.meta.fictional !== true) errs.push('meta.fictional harus true');
    if (!Array.isArray(doc.products)) return errs.concat('products harus array');
    const ids = new Set(), skus = new Set();
    doc.products.forEach((p, i) => {
      const at = 'produk #' + (i + 1);
      if (!/^[a-z0-9-]+$/.test(p.id || '')) errs.push(at + ': id tidak valid');
      if (ids.has(p.id)) errs.push(at + ': id ganda'); ids.add(p.id);
      if (!p.sku) errs.push(at + ': sku kosong');
      if (skus.has(p.sku)) errs.push(at + ': sku ganda'); skus.add(p.sku);
      if (!p.name) errs.push(at + ': nama kosong');
      if (!p.category) errs.push(at + ': kategori kosong');
      if (!Number.isInteger(p.price) || p.price <= 0) errs.push(at + ': harga harus bilangan bulat > 0');
      if (!Number.isInteger(p.stock) || p.stock < 0) errs.push(at + ': stok harus bilangan bulat >= 0');
      if (!Number.isInteger(p.weight_g) || p.weight_g <= 0) errs.push(at + ': berat harus bilangan bulat > 0');
      if (!Array.isArray(p.variants) || !p.variants.length) errs.push(at + ': minimal satu varian');
      else p.variants.forEach(v => { if (!v.label || !Number.isInteger(v.price_add)) errs.push(at + ': varian tidak valid'); });
      if (!['aktif', 'arsip'].includes(p.status)) errs.push(at + ': status harus aktif atau arsip');
    });
    return errs;
  }
  return { rp, esc, imgSrc, roundTo500, validate };
})();
