import test from 'node:test';
import assert from 'node:assert/strict';
import { exportShopify } from '../docs/shopify.mjs';
const item = {sku:'00014',name:'Collar',color:'Red',size:'M',price:'19.90',image:'https://assets.example/red.png',description:'Woven collar.'};
test('Shopify draft export retains exact SKUs, prices and HTTPS image references', () => {
  const result = exportShopify([item]);
  assert.match(result,/"Collar","cr-s-00014","Woven collar\.","false","draft","00014","19.90","Color","Red","Size","M"/);
  assert.ok(result.includes('Variant image URL'));
});
test('local files need a public image folder and unsafe references fail', () => {
  const row = {...item,image:'red stamp.png'};
  assert.throws(() => exportShopify([row]));
  assert.match(exportShopify([row], 'https://cdn.example/images'), /images\/red%20stamp\.png/);
  for (const image of ['../a.png','http://example.org/a.png','https://user:pass@example.org/a']) {
    assert.throws(() => exportShopify([{...item,image}], 'https://cdn.example'));
  }
});
test('grouping is opt-in and checks for duplicate options and conflicting product facts', () => {
  const blue = {...item, sku:'B',color:'Blue'};
  assert.match(exportShopify([item,blue]), /cr-s-b/);
  const grouped = exportShopify([item,blue],'',{groupByName:true});
  assert.equal(grouped.match(/cr-s-collar/g).length, 2);
  for (const row of [{...blue,color:'Red'},{...blue,size:''},{...blue,description:'Other.'}]) {
    assert.throws(() => exportShopify([item,row],'',{groupByName:true}));
  }
});
test('invalid rows or formula-like content cannot silently reach the platform export', () => {
  for (const row of [{...item,price:'oops'}, {...item,sku:'=1+4'}]) assert.throws(() => exportShopify([row]));
  assert.throws(() => exportShopify([item,item]));
});
