import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCatalog, assessCatalog, exportCatalog} from '../docs/core.mjs';

const product = {
  sku: 'COLLAR-RED-M', name: 'Red collar', color: '', size: '', price: '19.90',
  image: '', description: ''
};
const localImage = 'COLLAR-RED-M.png';

test('English supplier headers, BOM, semicolons, quoted fields, and newlines', () => {
  const text = '\uFEFFVariant SKU;Product title;Colour;Variant size;Unit price;Image filename;Short description\r\n' +
    'COLLAR-RED-M;"Collar; classic";Red;M;19,90;product.jpg;"Soft ""touch"", lightweight\nHand wash"\r\n';
  assert.deepEqual(parseCatalog(text), [{
    ...product, name: 'Collar; classic', color: 'Red', size: 'M', image: 'product.jpg',
    description: 'Soft "touch", lightweight\nHand wash'
  }]);
});

test('retains Vietnamese header compatibility for international catalogs', () => {
  const [row] = parseCatalog('Mã sản phẩm,Tên hàng,Giá bán (VNĐ),Ảnh,Mô tả\nCOLLAR-RED-M,Red collar,190000,COLLAR-RED-M.png,Hand wash');
  assert.deepEqual(row, {...product, price: '190000', image: localImage, description: 'Hand wash'});
});

test('accepts comma headers, incomplete rows and extra supplier-specific columns', () => {
  const [first, second] = parseCatalog('Supplier,SKU,NAME,price,image\nX,COLLAR-RED-M,Red collar,19.90\nY,COLLAR-BLUE-L');
  assert.deepEqual(first, product);
  assert.deepEqual(second, {...product, sku: 'COLLAR-BLUE-L', name: '', price: ''});
  assert.deepEqual(parseCatalog(' \t\n'), []);
  assert.deepEqual(parseCatalog('sku,price\n'), []);
});

test('rejects ambiguous headers, malformed records, and unclosed quotes', () => {
  assert.throws(() => parseCatalog('foo,bar\nA,B'), /No catalog headers/);
  assert.throws(() => parseCatalog('SKU,Variant SKU\nA,B'), /same catalog field/);
  assert.throws(() => parseCatalog('sku,price\nA,250,000'), /more cells/);
  assert.throws(() => parseCatalog('sku,name\nA,"test'), /closing quote/);
  assert.throws(() => parseCatalog('sku,name\nA,"test"x'), /closing quote/);
  assert.throws(() => parseCatalog('sku,name\nA,m"ore'), /quote inside/);
});

test('requires a SKU, name, positive currency-neutral amount, and image', () => {
  const [missing] = assessCatalog([{}]);
  assert.equal(missing.issues.length, 4);
  for (const invalid of ['1.23.400', '-120', '0', '00.000', '1e5', '1,23.00', '123abc', '$19.99', '19.9999']) {
    const row = {...product, price: invalid, image: 'https://example.org/media?id=1'};
    assert.match(assessCatalog([row])[0].issues.join(' '), /price/);
    assert.equal(parseCatalog(exportCatalog([row]))[0].price, invalid);
  }
});

test('normalizes only explicit prices without rounding, including edited cells', () => {
  const cases = [
    ['19', '19'], ['19.9', '19.9'], ['19.90', '19.90'], ['19.999', '19.999'],
    ['19,90', '19.90'], ['1,299.95', '1299.95'], ['1.299,95', '1299.95'],
    ['10,200.150', '10200.150'], ['0.001', '0.001'], ['009.000', '9.000'],
    ['1 299', '1299'], ['1\u202f299,900', '1299.900'], ['1.200.000', '1200000'],
    ['1,200,000', '1200000'], ['12345678901234567.999', '12345678901234567.999']
  ];
  for (const [input, expected] of cases) {
    const row = {...product, price: input, image: 'https://example.org/media?id=1'};
    assert.deepEqual(assessCatalog([row])[0].issues, []);
    assert.equal(parseCatalog(`sku;price\nX;${input}`)[0].price, expected);
    assert.equal(parseCatalog(exportCatalog([row]))[0].price, expected);
  }
  const [ambiguous] = parseCatalog('sku;price\nX;1,299');
  assert.equal(ambiguous.price, '1,299');
  assert.match(assessCatalog([ambiguous])[0].issues.join(' '), /Clarify the comma/);
});

test('flags every duplicate, including case and Unicode-equivalent identifiers', () => {
  const rows = [{...product, sku: ' Café01 '}, {...product, sku: 'café01'.normalize('NFD')}];
  for (const result of assessCatalog(rows, ['café01.jpeg'])) {
    assert.deepEqual(result.issues, ['Duplicate SKU. Give each variant a unique SKU.']);
    assert.equal(result.matchedImage, 'café01.jpeg');
  }
});

test('matches only explicit filenames or an unambiguous full SKU basename', () => {
  let [result] = assessCatalog([product], ['COLLAR-RED-M-front.jpg', 'COLLAR-RED-M0.png', localImage]);
  assert.deepEqual(result, {issues: [], matchedImage: localImage});
  [result] = assessCatalog([product], ['COLLAR-RED-M-front.jpg', 'COLLAR-RED-M0.png']);
  assert.equal(result.matchedImage, '');
  assert.equal(result.issues.length, 1);
  [result] = assessCatalog([product], ['collar-red-m.jpg', localImage]);
  assert.equal(result.matchedImage, '');
  assert.match(result.issues[0], /Multiple images/);
  [result] = assessCatalog([{...product, image: localImage}], ['collar-red-m.jpg', localImage]);
  assert.deepEqual(result, {issues: [], matchedImage: localImage});
  [result] = assessCatalog([{...product, image: 'other.jpg'}], [localImage]);
  assert.equal(result.matchedImage, '');
  assert.equal(result.issues.length, 1);
  [result] = assessCatalog([{...product, image: localImage}], [localImage, localImage]);
  assert.equal(result.matchedImage, '');
});

test('accepts HTTP and HTTPS image references and rejects unsupported protocols', () => {
  for (const image of ['https://example.org/media?ref=1', 'http://example.org/item.png']) {
    assert.deepEqual(assessCatalog([{...product, image}]), [{issues: [], matchedImage: image}]);
  }
  for (const image of ['javascript:alert(1)', '/local.jpg', 'https:foo', 'https://', 'data:image/png,abc']) {
    const [result] = assessCatalog([{...product, image}]);
    assert.equal(result.matchedImage, '');
    assert.equal(result.issues.length, 1);
  }
});

test('exports canonical BOM CSV, escapes special content and preserves leading-zero and long SKUs', () => {
  const rows = ['000123', '12345678901234567', '1E06'].map(sku => ({
    ...product, sku, name: 'Collar, "blue"', description: 'Line 1\r\nLine 2'
  }));
  const csv = exportCatalog(rows);
  assert.ok(csv.startsWith('\uFEFFsku,name,color,size,price,image,description\r\n'));
  assert.ok(csv.includes("'000123,"));
  assert.ok(csv.includes('"Collar, ""blue"""'));
  assert.deepEqual(parseCatalog(csv), rows);
});

test('protects formula-like data before spreadsheet import', () => {
  for (const name of ['=3+4', '+2+3', '@SUM(A1)', '-3+4', '  =2+3', '＝1+2', '\t=1+2']) {
    const csv = exportCatalog([{...product, name}]);
    assert.ok(csv.includes(",'" + name + ','));
    assert.equal(parseCatalog(csv)[0].name, name.trim());
  }
  const [literal] = parseCatalog(exportCatalog([{...product, name: "'Special edition"}]));
  assert.equal(literal.name, "'Special edition");
});
