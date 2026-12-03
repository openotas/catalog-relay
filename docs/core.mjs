const columns = ['sku', 'name', 'color', 'size', 'price', 'image', 'description'];

const aliases = {
  sku: ['stock keeping unit', 'product sku', 'variant sku', 'item sku', 'item code', 'product code', 'mã sku', 'mã hàng', 'mã hàng hóa', 'mã sp', 'mã sản phẩm', 'mã biến thể', 'seller sku'],
  name: ['title', 'item name', 'product title', 'product name', 'tên', 'tên sp', 'tên hàng', 'tên sản phẩm', 'tên hàng hóa'],
  color: ['product color', 'variant color', 'product colour', 'variant colour', 'màu', 'màu sắc', 'colour'],
  size: ['product size', 'variant size', 'cỡ', 'kích cỡ', 'kích thước'],
  price: ['unit price', 'retail price', 'selling price', 'regular price', 'variant price', 'giá', 'giá bán', 'đơn giá', 'giá tiền', 'giá vnd', 'giá vnđ', 'giá bán vnd', 'giá bán vnđ', 'giá đ', 'giá bán đ', 'đơn giá vnd', 'đơn giá vnđ', 'đơn giá đ', 'price vnd'],
  image: ['image filename', 'image file', 'image name', 'photo', 'photo url', 'image src', 'main image', 'ảnh', 'hình', 'hình ảnh', 'ảnh chính', 'tên file', 'tên ảnh', 'ảnh sản phẩm', 'tên file ảnh', 'tệp ảnh', 'link ảnh', 'url ảnh', 'ảnh url', 'đường dẫn ảnh', 'image url', 'filename'],
  description: ['product description', 'short description', 'details', 'mô tả', 'mô tả sản phẩm', 'mô tả ngắn', 'chi tiết']
};

function headerKey(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');
}

const headers = new Map(columns.flatMap(column =>
  [column, ...aliases[column]].map(label => [headerKey(label), column])
));

function delimiterOf(text) {
  let quoted = false;
  let commas = 0;
  let semicolons = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted) {
      if (ch === '\r' || ch === '\n') break;
      if (ch === ',') commas++;
      if (ch === ';') semicolons++;
    }
  }
  return semicolons > commas ? ';' : ',';
}

function csvRecords(text, delimiter) {
  const records = [];
  let record = [];
  let field = '';
  let quoted = false;
  let closed = false;
  function finishField() {
    record.push(field);
    field = '';
    closed = false;
  }
  function finishRecord() {
    finishField();
    if (record.some(value => value.trim() !== '')) records.push(record);
    record = [];
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (ch === delimiter) {
      finishField();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      finishRecord();
    } else if (closed) {
      if (!/[ \t]/.test(ch)) throw new Error('Unexpected characters after a closing quote in the CSV.');
    } else if (ch === '"') {
      if (field) throw new Error('A quote inside a CSV cell must be escaped and the cell enclosed in quotes.');
      quoted = true;
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error('A quoted CSV cell is missing its closing quote.');
  finishRecord();
  return records;
}

// A bare dot explicitly marks decimals. A lone comma with three trailing digits
// could be a decimal or grouping separator, so the user must clarify that form.
// Keep decimal strings intact: floating-point conversion can round prices.
function priceAmount(value) {
  const raw = String(value ?? '').trim().replace(/[\u00A0\u202F]/g, ' ');
  let amount = raw;
  if (/^\d{1,3}(?:,\d{3})+\.\d{1,3}$/.test(raw)) {
    amount = raw.replaceAll(',', '');
  } else if (/^\d{1,3}(?:\.\d{3})+,\d{1,3}$/.test(raw)) {
    amount = raw.replaceAll('.', '').replace(',', '.');
  } else if (/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,3})?$/.test(raw)) {
    amount = raw.replaceAll(' ', '').replace(',', '.');
  } else if (/^\d{1,3}([.,])\d{3}(?:\1\d{3})+$/.test(raw)) {
    amount = raw.replace(/[.,]/g, '');
  } else if (/^\d+,\d{1,2}$/.test(raw)) {
    amount = raw.replace(',', '.');
  }
  if (!/^\d+(?:\.\d{1,3})?$/.test(amount) || !/[1-9]/.test(amount)) return null;
  return amount.replace(/^0+(?=\d)/, '');
}

function formulaRisk(value) {
  return /^[\t\r\n]|^\s*[=+@-]/u.test(value.normalize('NFKC'));
}

function identifierNeedsText(value) {
  return /^(?:0\d+|\d{16,}|\d+(?:\.\d+)?e[+-]?\d+)$/i.test(value);
}

function unwrapSpreadsheetText(value, column) {
  if (!value.startsWith("'")) return value;
  const raw = value.slice(1);
  return formulaRisk(raw) || (column === 'sku' && identifierNeedsText(raw)) ? raw : value;
}

export function parseCatalog(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '').replace(/^(?:[ \t]*\r?\n)+/, '');
  if (!source.trim()) return [];
  const [header, ...records] = csvRecords(source, delimiterOf(source));
  if (!header) return [];
  const mapping = header.map(value => headers.get(headerKey(value)));
  const recognized = mapping.filter(Boolean);
  if (!recognized.length) throw new Error('No catalog headers recognized. Use SKU, name, price, or the headers in the sample file.');
  if (new Set(recognized).size !== recognized.length) throw new Error('Two headers map to the same catalog field. Rename or remove the duplicate column.');
  return records.map((record, index) => {
    if (record.slice(mapping.length).some(value => value.trim())) {
      throw new Error(`Record ${index + 2} has more cells than the header. Enclose values containing a delimiter in quotes.`);
    }
    const row = Object.fromEntries(columns.map(column => [column, '']));
    mapping.forEach((column, position) => {
      if (!column) return;
      const value = unwrapSpreadsheetText(record[position] ?? '', column).trim();
      row[column] = column === 'price' ? priceAmount(value) ?? value : value;
    });
    return row;
  });
}

function skuKey(value) {
  return String(value ?? '').normalize('NFC').trim().toLowerCase();
}

function isWebImage(value) {
  if (!/^https?:\/\//i.test(value) || /[\s\\]/u.test(value)) return false;
  try {
    return Boolean(new URL(value).hostname);
  } catch {
    return false;
  }
}

function indexItem(map, key, value) {
  if (map.has(key)) map.get(key).push(value);
  else map.set(key, [value]);
}

export function assessCatalog(rows, imageNames = []) {
  const byFilename = new Map();
  const byStem = new Map();
  for (const filename of imageNames) {
    if (typeof filename !== 'string' || !filename) continue;
    indexItem(byFilename, filename.normalize('NFC'), filename);
    indexItem(byStem, skuKey(filename.replace(/\.[^.]+$/, '')), filename);
  }
  const skuCounts = new Map();
  for (const row of rows) {
    const key = skuKey(row.sku);
    skuCounts.set(key, (skuCounts.get(key) ?? 0) + 1);
  }
  return rows.map(row => {
    const issues = [];
    const sku = skuKey(row.sku);
    if (!sku) issues.push('Add a SKU.');
    else if (skuCounts.get(sku) > 1) issues.push('Duplicate SKU. Give each variant a unique SKU.');
    if (!String(row.name ?? '').trim()) issues.push('Add a product name.');
    if (priceAmount(row.price) === null) {
      const typedPrice = String(row.price ?? '').trim();
      if (/^\d+,\d{3}$/.test(typedPrice)) {
        issues.push('Clarify the comma in the price. Remove it for thousands or replace it with a decimal point.');
      } else {
        issues.push('Enter a positive price with up to 3 decimal places, such as 1299 or 19.950. Use a dot for decimals and omit currency symbols.');
      }
    }
    const reference = String(row.image ?? '').trim();
    let matchedImage = '';
    if (isWebImage(reference)) {
      matchedImage = reference;
    } else {
      const candidates = reference ? byFilename.get(reference.normalize('NFC')) : byStem.get(sku);
      if (candidates?.length === 1) matchedImage = candidates[0];
      else if (candidates?.length > 1) issues.push('Multiple images match. Enter a unique filename.');
      else if (reference) issues.push('Use an exact filename from the selected images or a valid HTTP(S) URL.');
      else issues.push('Add a product image.');
    }
    return {issues, matchedImage};
  });
}

function csvCell(value, column) {
  let text = String(value ?? '');
  if (column === 'price') text = priceAmount(text) ?? text;
  if (formulaRisk(text) || (column === 'sku' && identifierNeedsText(text))) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function exportCatalog(rows) {
  const records = rows.map(row => columns.map(column => csvCell(row[column], column)).join(','));
  return '\uFEFF' + [columns.join(','), ...records].join('\r\n') + '\r\n';
}
