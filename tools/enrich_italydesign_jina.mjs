import fs from 'node:fs';

const scrapePath = 'data/scrape_results.json';
const scrape = JSON.parse(fs.readFileSync(scrapePath, 'utf8'));
const targets = scrape.results.filter((item) => item.brand === 'ItalyDesign');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shaish(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(hash).toString(36);
}

function cleanTitle(value = '') {
  return value
    .replace(/^Image\s+\d+\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+italydesign$/i, '')
    .trim();
}

function imageBad(url = '') {
  return /logo|footer|webstat|sprite|icon|placeholder|header/i.test(url);
}

function extract(markdown, pageUrl) {
  const products = [];
  const imgRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let match;
  while ((match = imgRe.exec(markdown))) {
    const image = match[2];
    if (!/cdn\.shopify\.com/i.test(image) || imageBad(image)) continue;
    const before = markdown.slice(Math.max(0, match.index - 800), match.index);
    const after = markdown.slice(match.index, Math.min(markdown.length, match.index + 800));
    const productUrl =
      after.match(/\]\((https:\/\/italydesign\.com\/products\/[^)]+)\)/)?.[1] ||
      before.match(/\]\((https:\/\/italydesign\.com\/products\/[^)]+)\)(?![\s\S]*\]\(https:\/\/italydesign\.com\/products\/)/)?.[1] ||
      pageUrl;
    const titleLink = after.match(/\[([^\]]{2,160})\]\(https:\/\/italydesign\.com\/products\/[^)]+\)/)?.[1] || '';
    const title = cleanTitle(match[1] || titleLink);
    if (!title || /^Image\s*\d*$/i.test(title)) continue;
    products.push({
      id: shaish(`${title}|${image}`),
      title,
      image,
      productUrl,
      source: 'italydesign-reader',
      score: 4,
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
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await fetch(readerUrl, { headers: { 'user-agent': 'Mozilla/5.0' } });
    const text = await res.text();
    if (res.status !== 429) return { status: res.status, text };
    let waitSeconds = 55;
    try {
      const parsed = JSON.parse(text);
      waitSeconds = Number(parsed.retryAfter) || waitSeconds;
    } catch {
      // Keep default wait.
    }
    console.log(`rate limited, waiting ${waitSeconds}s`);
    await sleep((waitSeconds + 2) * 1000);
  }
  return { status: 429, text: '' };
}

let enriched = 0;
for (let i = 0; i < targets.length; i += 1) {
  const item = targets[i];
  const { status, text } = await fetchReader(item.url);
  const products = extract(text, item.url);
  if (products.length) {
    item.products = products;
    item.pages = item.pages.map((page, index) =>
      index === 0 ? { ...page, status: page.status || status, blocked: true, productCount: products.length } : page
    );
    enriched += 1;
  }
  console.log(`${i + 1}/${targets.length} ${products.length} ${item.url}`);
  await sleep(900);
}

scrape.byUrl = Object.fromEntries(scrape.results.map((item) => [item.url, item]));
scrape.stats.totalProductRefs = scrape.results.reduce((sum, item) => sum + item.products.length, 0);
scrape.stats.urlsWithProducts = scrape.results.filter((item) => item.products.length > 0).length;
scrape.stats.failedUrls = scrape.results.filter((item) => item.pages.every((page) => page.status === 0)).length;
scrape.stats.generatedAt = new Date().toISOString();
fs.writeFileSync(scrapePath, JSON.stringify(scrape, null, 2), 'utf8');
fs.writeFileSync('data/scrape_stats.json', JSON.stringify(scrape.stats, null, 2), 'utf8');
console.log(JSON.stringify({ enriched, stats: scrape.stats }, null, 2));
