# Catalog Relay

Turn a supplier spreadsheet and a folder of product photos into a reviewed catalog. Catalog Relay matches images to SKUs, flags missing prices and duplicate variants, and exports the rows you approve for a Shopify draft import or another catalog workflow.

**[Open the free workspace](https://openotas.github.io/catalog-relay/)** · [Download the sample CSV](https://openotas.github.io/catalog-relay/sample/catalog.csv) · [Report a problem](https://github.com/openotas/catalog-relay/issues)

![Catalog Relay showing the sample product queue and its editable variant details](docs/preview.png)

## Try it in a minute

1. Open the workspace. The sample has three variants. One is ready, one needs a price and one needs a photo.
2. Select `COLLAR-RED-L` and replace `check price` with `22.90`. The ready count moves from one to two.
3. Choose **Shopify draft CSV**, then **Export ready rows**. Open the file to inspect the two SKUs, image links and draft status. The walking lead stays in the review queue.

For your own catalog, choose **Open CSV** and **Add images**. Local photos match by exact filename or by a unique filename stem equal to the SKU. If two files match, choose the intended file in the editor. External image URLs are kept as references, and the workspace never fetches them for preview. Save your work before closing the tab.

## Catalog format

Use UTF-8 CSV with comma or semicolon delimiters. Common supplier headers such as `Product Name` and `Image URL` work in the browser. The portable export has seven columns:

```csv
sku,name,color,size,price,image,description
COLLAR-RED-M,Trail woven collar,Red,M,19.90,COLLAR-RED-M.png,Red woven collar with a black buckle.
```

A ready row needs a unique SKU, product name, positive unit price and image reference. Color, size and description are optional. A ready badge checks those fields; the reviewer still needs to confirm that the photo, variant and claims match the physical product. One currency per file. Enter a positive amount such as `19.90` or `1299.950` without a currency symbol. A bare dot marks decimals. An ambiguous amount such as `1,299` is flagged for clarification. The tool never converts currencies.

## Shopify draft export

The browser creates one draft product per SKU. Shopify fetches images from public HTTPS URLs. For local image filenames, upload the corresponding files to your own public image folder and supply its HTTPS URL when prompted. Catalog Relay only prepares the CSV. Preview it under **Products → Import** in Shopify before committing the import. Leave overwrite disabled for new products.

For variants that belong together, use the CLI with **Node.js 22+** and explicitly enable grouping by identical product name. Grouped rows must share a description and have distinct, complete color/size combinations. Starting without the flag keeps similar product names separate.

```sh
node tools/shopify.mjs catalog-ready.csv shopify-drafts.csv \
  --image-base https://assets.example.com/products/ --group-by-name
```

The CLI writes a new file and reports invalid rows. Shopify uses the store currency when importing prices. [Shopify's product CSV reference](https://help.shopify.com/en/manual/products/import-export/using-csv)

## Optional AI workflow

The browser works without an account, an API key or a backend. The Python CLI optionally sends product facts to Gemini for English description drafts and selected local images to Photoroom for background removal. Provider accounts and usage charges are separate. Keep credentials in your local environment, and review every suggestion before publication.

With Python 3.10+ and `GEMINI_API_KEY` configured, try the included sample on one SKU:

```sh
python3 tools/enrich.py docs/sample/catalog.csv work/first-run --sku COLLAR-RED-M
```

To attach that SKU's image to Gemini and also request a Photoroom cutout, configure `PHOTOROOM_API_KEY` and use a new output directory:

```sh
python3 tools/enrich.py docs/sample/catalog.csv work/photo-run \
  --images-dir docs/sample --sku COLLAR-RED-M --attach-images --cutout-sku COLLAR-RED-M
```

- `review.csv` contains original values, suggestions, cutout paths and any per-row errors.
- `catalog-draft.csv` can be opened in the browser workspace. It fills empty descriptions and preserves existing descriptions, prices and original image references.
- `cutouts/` contains successful PNG outputs for the selected SKUs. Choose a cutout manually if it should replace a catalog image.
- `--skip-description` with `--cutout-sku` runs only Photoroom. `--model` selects a Gemini model available to your account. Use `--help` for all options.

## Run locally or contribute

```sh
git clone https://github.com/openotas/catalog-relay.git
cd catalog-relay
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs
```

Open [localhost:8000](http://localhost:8000). The browser uses native JavaScript modules. Both CLIs use standard libraries. Run the test suite with:

```sh
node --test tests/*.test.mjs
python3 -B -m unittest discover -s tests
```

Corrections to supplier header handling, sample catalogs, and export adapters are welcome. Include a tiny **synthetic** input and the expected output in an issue or pull request. The repository's sample photo is an AI-generated illustration of a red woven collar. [MIT license](LICENSE)
