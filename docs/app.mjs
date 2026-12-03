import { parseCatalog, assessCatalog, exportCatalog } from './core.mjs';

const byId = id => document.getElementById(id);
const fields = [...document.querySelectorAll('[data-field]')];
const sampleImage = 'COLLAR-RED-M.png';
const pageSize = 25;
const allowedImages = /\.(?:avif|bmp|gif|jpe?g|png|webp)$/i;
let rows = [];
let assessments = [];
let images = new Map();
let selected = -1;
let page = 0;
let issuesOnly = false;
let dataset = '';
let sampleLoaded = false;
let edited = false;
let loadVersion = 0;
let datasetVersion = 0;

function node(tag, className, label) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (label) el.textContent = label;
  return el;
}

function notice(message = '', error = false) {
  const box = byId('notice');
  box.textContent = message;
  box.classList.toggle('error', error);
  box.hidden = !message;
}

function statusLabel(element, issues) {
  element.className = 'status ' + (issues.length ? 'bad' : 'good');
  element.textContent = issues.length ? 'Review' : 'Ready';
}

function drawPhoto(container, imageName) {
  container.replaceChildren();
  const placeholder = () => {
    const fallback = node('span', 'pic-placeholder');
    fallback.setAttribute('aria-hidden', 'true');
    container.replaceChildren(fallback);
  };
  const image = images.get(imageName);
  container.title = image ? imageName : imageName ? 'External URL preserved. Preview disabled for privacy.' : 'No matching image';
  if (!image) return placeholder();
  const tag = new Image();
  tag.alt = '';
  tag.loading = 'lazy';
  tag.decoding = 'async';
  tag.onerror = placeholder;
  tag.src = image.url;
  container.append(tag);
}

function matchingRows() {
  const term = byId('search').value.trim().toLocaleLowerCase();
  return rows.map((row, index) => ({ row, index })).filter(({ row, index }) =>
    (!issuesOnly || assessments[index].issues.length > 0) &&
    (!term || [row.name, row.sku].some(value => value.toLocaleLowerCase().includes(term)))
  );
}

function drawList(matches = matchingRows()) {
  const result = document.createDocumentFragment();
  page = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1));
  for (const { row, index } of matches.slice(page * pageSize, (page + 1) * pageSize)) {
    const button = node('button', 'row');
    button.type = 'button';
    button.dataset.index = index;
    button.classList.toggle('selected', index === selected);
    button.setAttribute('aria-pressed', String(index === selected));
    const thumb = node('span', 'thumb');
    drawPhoto(thumb, assessments[index].matchedImage);
    const label = node('span');
    label.append(node('span', 'row-name', row.name || 'Unnamed product'), node('span', 'row-code', row.sku || 'Missing SKU'));
    const status = node('span');
    statusLabel(status, assessments[index].issues);
    button.append(thumb, label, status);
    result.append(button);
  }
  if (!matches.length) result.append(node('p', 'empty', rows.length ? 'No rows match this view.' : 'Open a CSV to start reviewing products.'));
  byId('rows').replaceChildren(result);
  byId('pager').hidden = matches.length <= pageSize;
  byId('prev').disabled = page === 0;
  byId('next').disabled = (page + 1) * pageSize >= matches.length;
  byId('range').textContent = (page * pageSize + 1) + '–' + Math.min((page + 1) * pageSize, matches.length) + ' of ' + matches.length;
}

function drawDetail(updateFields = true) {
  const hasSelection = selected >= 0 && selected < rows.length;
  byId('detail').hidden = !hasSelection;
  byId('empty-detail').hidden = hasSelection;
  byId('status').hidden = !hasSelection;
  if (!hasSelection) return;
  const row = rows[selected];
  const { issues, matchedImage } = assessments[selected];
  if (updateFields) for (const field of fields) field.value = row[field.dataset.field];
  byId('product-title').textContent = row.name || 'Unnamed product';
  byId('product-sku').textContent = row.sku || 'Missing SKU';
  statusLabel(byId('status'), issues);
  drawPhoto(byId('photo'), matchedImage);
  let imageHint = '';
  if (matchedImage && !images.has(matchedImage)) imageHint = 'External URL preserved. Image not fetched.';
  else if (matchedImage && !row.image.trim()) imageHint = 'Matched by SKU: ' + matchedImage;
  byId('image-hint').textContent = imageHint;
  byId('image-hint').hidden = !imageHint;
  byId('issues-box').hidden = !issues.length;
  byId('issue-list').replaceChildren(...issues.map(message => node('li', '', message)));
}

function review(updateFields = true) {
  assessments = assessCatalog(rows, [...images.keys()]);
  const ready = assessments.filter(item => !item.issues.length).length;
  byId('total-count').textContent = String(rows.length);
  byId('ready-count').textContent = String(ready);
  byId('issue-count').textContent = String(rows.length - ready);
  byId('save-work').disabled = !rows.length;
  byId('export').disabled = !ready;
  byId('export').title = 'Download all ' + ready + ' ready rows in this catalog';
  drawList();
  drawDetail(updateFields);
  showExportOptions();
}

function drawLibrary() {
  byId('images').replaceChildren(...[...images.keys()].map(name => {
    const option = node('option');
    option.value = name;
    return option;
  }));
  const count = images.size;
  byId('file-count').textContent = count
    ? count + (count === 1 ? ' image available. ' : ' images available. ') + 'Match by filename or SKU.'
    : 'Choose local image files to match by filename or SKU.';
}

function filter(selectFirst = false) {
  byId('filter-all').classList.toggle('active', !issuesOnly);
  byId('filter-all').setAttribute('aria-pressed', String(!issuesOnly));
  byId('filter-issues').classList.toggle('active', issuesOnly);
  byId('filter-issues').setAttribute('aria-pressed', String(issuesOnly));
  const matches = matchingRows();
  if (selectFirst && !matches.some(item => item.index === selected)) selected = matches[0]?.index ?? -1;
  drawList(matches);
  drawDetail();
}

function clearImages() {
  for (const item of images.values()) if (item.local) URL.revokeObjectURL(item.url);
  images.clear();
}

function setCatalog(data, label, isSample) {
  datasetVersion++;
  clearImages();
  if (isSample) images.set(sampleImage, {url: './sample/' + sampleImage, local: false});
  rows = data;
  dataset = label;
  sampleLoaded = isSample;
  byId('image-base').value = '';
  edited = false;
  selected = rows.length ? 0 : -1;
  page = 0;
  issuesOnly = false;
  byId('search').value = '';
  byId('dataset-label').textContent = label;
  drawLibrary();
  review();
  filter();
  notice();
}

function canReplace() {
  return !edited || window.confirm('Replace this catalog? Unsaved changes in this session will be lost.');
}

async function loadSample() {
  if (!canReplace()) return;
  const version = ++loadVersion;
  try {
    const response = await fetch('./sample/catalog.csv');
    if (!response.ok) throw new Error('Sample CSV could not be loaded.');
    const data = parseCatalog(await response.text());
    if (version === loadVersion) setCatalog(data, 'Sample catalog', true);
  } catch (error) {
    if (version === loadVersion) {
      if (!dataset) byId('dataset-label').textContent = 'No catalog loaded';
      notice('Could not open the sample. You can still open a local CSV. ' + error.message, true);
    }
  }
}

byId('demo').addEventListener('click', loadSample);

byId('csv-input').addEventListener('change', async event => {
  const [file] = event.target.files;
  event.target.value = '';
  if (!file || !canReplace()) return;
  const version = ++loadVersion;
  try {
    const data = parseCatalog(await file.text());
    if (!data.length) throw new Error('The CSV contains no product rows.');
    if (version === loadVersion) setCatalog(data, file.name + ' · Local CSV', false);
  } catch (error) {
    if (version === loadVersion) notice(error.message, true);
  }
});

byId('image-input').addEventListener('change', async event => {
  const files = Array.from(event.target.files);
  event.target.value = '';
  if (!files.length) return;
  const version = datasetVersion;
  const seen = new Set();
  const duplicates = new Set();
  for (const file of files) {
    if (seen.has(file.name)) duplicates.add(file.name);
    seen.add(file.name);
  }
  let added = 0;
  let skipped = 0;
  for (const file of files) {
    if (version !== datasetVersion) return;
    if (duplicates.has(file.name) || !allowedImages.test(file.name)) { skipped++; continue; }
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.src = url;
    try { await probe.decode(); } catch {
      URL.revokeObjectURL(url);
      skipped++;
      continue;
    }
    if (version !== datasetVersion) { URL.revokeObjectURL(url); return; }
    const previous = images.get(file.name);
    if (previous?.local) URL.revokeObjectURL(previous.url);
    images.set(file.name, {url, local: true});
    added++;
  }
  if (version !== datasetVersion) return;
  if (added) edited = true;
  drawLibrary();
  review();
  const skippedNote = skipped ? ' Skipped ' + skipped + ' unreadable or duplicate-name files.' : '';
  notice('Added ' + added + (added === 1 ? ' image.' : ' images.') + skippedNote, Boolean(skipped));
});

byId('rows').addEventListener('click', event => {
  const button = event.target.closest('button[data-index]');
  if (!button) return;
  selected = Number(button.dataset.index);
  drawList();
  drawDetail();
  if (window.matchMedia('(max-width: 665px)').matches) byId('detail-heading').scrollIntoView({block:'start'});
});

for (const field of fields) field.addEventListener('input', () => {
  if (selected < 0) return;
  rows[selected][field.dataset.field] = field.value;
  edited = true;
  notice();
  review(false);
});

byId('search').addEventListener('input', () => { page = 0; filter(true); });
for (const [id, issues] of [['filter-all', false], ['filter-issues', true]]) {
  byId(id).addEventListener('click', () => { issuesOnly = issues; page = 0; filter(true); });
}
for (const [id, delta] of [['prev', -1], ['next', 1]]) {
  byId(id).addEventListener('click', () => { page += delta; drawList(); byId('rows').scrollTop = 0; });
}

byId('recheck').addEventListener('click', () => {
  review();
  const count = assessments[selected]?.issues.length;
  notice(count ? 'Review the highlighted issues before exporting this row.' : 'This row is ready to export.', Boolean(count));
});

function useSampleFolder(ready) {
  return sampleLoaded && ready.every(row => /^https?:\/\//i.test(row.image) || (row.image === sampleImage && !images.get(sampleImage)?.local));
}

function exportRows() {
  return rows.flatMap((row, index) => assessments[index].issues.length ? [] : [{ ...row, image: assessments[index].matchedImage }]);
}

function showExportOptions() {
  const ready = exportRows();
  const needsFolder = ready.some(row => !/^https?:\/\//i.test(row.image));
  byId('shopify-options').hidden = byId('export-format').value !== 'shopify' || !needsFolder || useSampleFolder(ready);
}
byId('export-format').addEventListener('change', showExportOptions);

byId('export').addEventListener('click', async () => {
  review();
  const ready = exportRows();
  if (!ready.length) return;
  const shopify = byId('export-format').value === 'shopify';
  let csv;
  try {
    if (shopify) {
      const { exportShopify } = await import('./shopify.mjs');
      const sampleBase = location.protocol === 'https:' ? new URL('./sample/', location.href).href : 'https://openotas.github.io/catalog-relay/sample/';
      const base = useSampleFolder(ready) ? sampleBase : byId('image-base').value.trim();
      csv = exportShopify(ready, base);
    } else {
      csv = exportCatalog(ready);
    }
  } catch (error) {
    notice(error.message, true);
    if (!byId('shopify-options').hidden) byId('image-base').focus();
    return;
  }
  downloadCSV(csv, shopify ? 'shopify-drafts.csv' : 'catalog-ready.csv');
  notice('Exported ' + ready.length + (ready.length === 1 ? ' ready row.' : ' ready rows.') + (ready.length < rows.length ? ' Rows needing review were excluded.' : ''));
});

function downloadCSV(csv, filename) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = node('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

byId('save-work').addEventListener('click', () => {
  const workingRows = rows.map((row, index) => ({ ...row, image: assessments[index].matchedImage || row.image }));
  downloadCSV(exportCatalog(workingRows), 'catalog-working.csv');
  notice('Saved all rows, including those needing review. To resume, open the working CSV and reselect the local images.');
});

loadSample();
