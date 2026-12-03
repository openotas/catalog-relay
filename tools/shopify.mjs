import { readFile, writeFile } from 'node:fs/promises';
import { parseCatalog } from '../docs/core.mjs';
import { exportShopify } from '../docs/shopify.mjs';

const args = process.argv.slice(2);
const usage = 'node tools/shopify.mjs INPUT.csv OUTPUT.csv [--image-base https://store.example/photos/] [--group-by-name]';
if (args.includes('--help')) console.log(usage);
else {
  try {
    const [input, output, ...options] = args;
    if (!input || !output) throw new Error(usage);
    let base = '', groupByName = false;
    for (let i = 0; i < options.length; i++) {
      if (options[i] === '--group-by-name') groupByName = true;
      else if (options[i] === '--image-base' && options[i + 1]) base = options[++i];
      else throw new Error(usage);
    }
    const rows = parseCatalog(await readFile(input, 'utf8'));
    const csv = exportShopify(rows, base, {groupByName});
    await writeFile(output, csv, {flag: 'wx'});
    console.log('Wrote ' + rows.length + ' draft product or variant rows to ' + output);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
