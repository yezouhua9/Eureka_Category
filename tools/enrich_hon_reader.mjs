import fs from 'node:fs';

const scrapePath = 'data/scrape_results.json';
const scrape = JSON.parse(fs.readFileSync(scrapePath, 'utf8'));
const targets = scrape.results.filter((item) => item.brand === 'HON');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanTitle(value = '') {
  return value
    .replace(/^Image\s+\d+\s*:?\s*/i, '')
    .replace(/^HON-/i, '')
    .replace(/-PLP$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function badImage(url = '') {
  return /logo|UnifiedSearch|NavTools|svg|favicon|placeholder/i.test(url);
}

function hash(value) {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 33 + value.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

function extract(markdown, pageUrl) {
  const products = [];
  const imageRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let match;
  while ((match = imageRe.exec(markdown))) {
    const title = cleanTitle(match[1]);
    const image = match[2];
    if (!title || badImage(image)) continue;
    if (!/res\.cloudinary\.com\/hni-corporation/i.test(image)) continue;
    products.push({
      id: hash(`${title}|${image}`),
      title,
      image,
      productUrl: pageUrl,
      source: 'hon-reader',
      score: 3,
    });
  }
  const byKey = new Map();
  for (const product of products) {
    const key = `${product.title.toLowerCase()}|${product.image.split('?')[0].toLowerCase()}`;
    if (!byKey.has(key)) byKey.set(key, product);
  }
  return [...byKey.values()];
}

async function fetchReader(url) {
  const readerUrl = `https://r.jina.ai/http://${url}`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const res = await fetch(readerUrl, { headers: { 'user-agent': 'Mozilla/5.0' } });
    const text = await res.text();
    if (res.status !== 429) return text;
    await sleep(30000);
  }
  return '';
}

let enriched = 0;
for (let i = 0; i < targets.length; i += 1) {
  const item = targets[i];
  const markdown = await fetchReader(item.url);
  const products = extract(markdown, item.url);
  if (products.length > item.products.length) {
    item.products = products;
    item.pages = item.pages.map((page, index) =>
      index === 0 ? { ...page, blocked: true, productCount: products.length } : page
    );
    enriched += 1;
  }
  console.log(`${i + 1}/${targets.length} ${products.length} ${item.url}`);
  await sleep(800);
}

scrape.byUrl = Object.fromEntries(scrape.results.map((item) => [item.url, item]));
scrape.stats.totalProductRefs = scrape.results.reduce((sum, item) => sum + item.products.length, 0);
scrape.stats.urlsWithProducts = scrape.results.filter((item) => item.products.length > 0).length;
scrape.stats.generatedAt = new Date().toISOString();
fs.writeFileSync(scrapePath, JSON.stringify(scrape, null, 2), 'utf8');
fs.writeFileSync('data/scrape_stats.json', JSON.stringify(scrape.stats, null, 2), 'utf8');
console.log(JSON.stringify({ enriched, stats: scrape.stats }, null, 2));
