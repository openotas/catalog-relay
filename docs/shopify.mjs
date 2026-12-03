import { assessCatalog, parseCatalog, exportCatalog } from './core.mjs';

const headings = ['Title', 'URL handle', 'Description', 'Published on online store', 'Status', 'SKU', 'Price',
  'Option1 name', 'Option1 value', 'Option2 name', 'Option2 value', 'Product image URL', 'Variant image URL'];

function publicImage(image, base) {
  let url;
  if (/^https:\/\//i.test(image)) {
    url = new URL(image);
  } else {
    if (!base || /[/\\]/.test(image) || image === '.' || image === '..') {
      throw new Error('Use an HTTPS image URL, or supply the public HTTPS folder containing your image files.');
    }
    const folder = new URL(base);
    if (folder.search || folder.hash) throw new Error('Use a public image folder URL without a query or fragment.');
    if (!folder.pathname.endsWith('/')) folder.pathname += '/';
    url = new URL(encodeURIComponent(image), folder);
  }
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use a public HTTPS image URL without credentials.');
  return url.href;
}

function handleFor(value) {
  const normalized = value.trim().toLowerCase().normalize('NFC');
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(normalized)) return 'cr-s-' + normalized;
  const bytes = new TextEncoder().encode(normalized);
  return 'cr-x-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function cell(value) {
  // A Shopify import must retain exact SKUs. Reject active spreadsheet syntax explicitly.
  if (/^\s*[=+@-]/u.test(value.normalize('NFKC'))) {
    throw new Error('A value starts with a spreadsheet formula marker. Edit it before exporting to Shopify.');
  }
  return '"' + value.replaceAll('"', '""') + '"';
}

export function exportShopify(input, imageBase = '', {groupByName = false} = {}) {
  if (!input.length) throw new Error('Choose at least one ready row.');
  const rows = parseCatalog(exportCatalog(input));
  const groups = new Map();
  for (const row of rows) {
    row.image = publicImage(row.image, imageBase);
    const key = groupByName ? row.name.trim() : row.sku.trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const reviews = assessCatalog(rows);
  const bad = reviews.findIndex(review => review.issues.length);
  if (bad !== -1) throw new Error('Row ' + (bad + 2) + ': ' + reviews[bad].issues.join(' '));
  const output = [headings.join(',')];
  const handles = new Set();
  for (const [key, group] of groups) {
    const handle = handleFor(key);
    if (handles.has(handle)) throw new Error('Two products would share a handle. Review the product titles or SKUs.');
    handles.add(handle);
    const dimensions = ['color', 'size'].filter(field => group.some(row => row[field]));
    const options = new Set();
    for (const [index, row] of group.entries()) {
      const missing = dimensions.some(field => !row[field]);
      const optionKey = JSON.stringify(dimensions.map(field => row[field].toLowerCase()));
      if (missing || options.has(optionKey)) throw new Error('Missing or duplicate option combination for ' + key + '.');
      if (groupByName && row.description !== group[0].description) throw new Error('Grouped rows need the same product description for ' + key + '.');
      options.add(optionKey);
      const opts = dimensions.flatMap(field => [field === 'color' ? 'Color' : 'Size', row[field]]);
      if (!opts.length) opts.push('Title', 'Default Title');
      while (opts.length < 4) opts.push('');
      const description = row.description.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      const fields = [index ? '' : row.name, handle, index ? '' : description, index ? '' : 'false',
        index ? '' : 'draft', row.sku, row.price, ...opts, row.image, row.image];
      output.push(fields.map(cell).join(','));
    }
  }
  return output.join('\r\n') + '\r\n';
}
