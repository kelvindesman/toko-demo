# toko-demo

A mock online store for a fictional bakery, **Toko Roti Kenari**. It exists to prove that an AI "data admin" agent can manage a shop's product catalogue: add new products, upload a product photo, change prices one by one or in bulk, adjust stock and archive products.

**Everything here is fictional.** The shop, products, prices and stock are made up for demos (`data/products.json` carries `"fictional": true`). There are no customers, orders, ratings, reviews or sold counts. The design, name and wording are our own and do not copy any marketplace.

## What is in it

- **Storefront** (`/`, `/produk.html?id=`): product grid with search, category filter and sort by price; product page with variants, stock and weight. It reads `data/products.json` and shows only products with status `aktif`.
- **Seller back office** (`/seller/`), no login:
  - product table with inline price and stock edits, search, archive and restore
  - "Tambah produk" form: name, category, price, stock, SKU, weight, variants, description, photo with preview (max 200 KB)
  - "Ubah harga massal": a percentage change for one category or all, rounded to Rp500, or a pasted CSV of `sku,harga`
  - change log recording who changed what and when
  - "Ekspor perubahan": validates and exports a new `products.json` (download or copy)
  - every field has a stable `id`, `name` and `aria-label`, so a browser-automation agent can drive it

Seller changes are saved in that browser's localStorage only. The public storefront changes only when the exported `products.json` is committed.

## How the agent uses it

1. **Clickops proof.** The agent drives `/seller/` in a real browser: it fills the add-product form, applies a price change and adjusts stock, then exports. The change log shows each step under the agent's name.
2. **Public update.** The agent opens a pull request that replaces `data/products.json` with the export. A person reviews the diff and merges; GitHub Pages publishes the storefront.

## Run the e2e

The test serves a temporary copy of the site, drives the seller back office (add product with photo, duplicate-SKU refusal, bulk +10% on Pastry, single price edit, CSV prices, stock change, archive, reload persistence, change log, export plus schema check), writes the export as if the pull request were merged, then checks the storefront (search, archived product hidden, updated prices, sort, product page and variant price, no horizontal scroll at 390 px, no console errors).

```bash
PW=/path/to/node_modules/playwright node tests/e2e.cjs
# against the live site (smoke only):
PW=/path/to/node_modules/playwright node tests/e2e.cjs https://kelvindesman.github.io/toko-demo/
```

It launches system Chrome at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`; change `CHROME` in the test on other machines.
