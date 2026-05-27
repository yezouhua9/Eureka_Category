import fs from 'node:fs';

const scrape = JSON.parse(fs.readFileSync('data/scrape_results.json', 'utf8')).byUrl;

const byDomain = {};
const byBrand = {};

for (const item of Object.values(scrape)) {
  const domain = new URL(item.url).hostname.replace(/^www\./, '');
  const brand = item.brand || '';
  for (const [key, bucket] of [
    [domain, byDomain],
    [brand, byBrand],
  ]) {
    bucket[key] ??= { urls: 0, withProducts: 0, blocked: 0, failed: 0, products: 0 };
    bucket[key].urls += 1;
    if (item.products.length) bucket[key].withProducts += 1;
    if (item.pages.some((page) => page.blocked)) bucket[key].blocked += 1;
    if (item.pages.every((page) => page.status === 0)) bucket[key].failed += 1;
    bucket[key].products += item.products.length;
  }
}

function print(title, data) {
  console.log(title);
  console.log(
    Object.entries(data)
      .sort((a, b) => b[1].blocked - a[1].blocked || b[1].urls - a[1].urls || b[1].products - a[1].products)
      .map(
        ([key, value]) =>
          `${key}\turls=${value.urls}\twith=${value.withProducts}\tblocked=${value.blocked}\tfailed=${value.failed}\tproducts=${value.products}`
      )
      .join('\n')
  );
}

print('DOMAIN', byDomain);
console.log('');
print('BRAND', byBrand);
