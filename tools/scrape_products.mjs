import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const linkSourcesPath = process.argv[2] || 'data/link_sources.json';
const outDir = process.argv[3] || 'data';
const cacheDir = path.join(outDir, 'page_cache');
const apiCacheDir = path.join(outDir, 'api_cache');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const MAX_CONCURRENCY = 6;
const REQUEST_TIMEOUT_MS = 25000;
const MAX_PAGINATION_PAGES = 4;
const MAX_PRODUCTS_PER_PAGE = 180;

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(cacheDir, { recursive: true });
fs.mkdirSync(apiCacheDir, { recursive: true });

const linkSources = JSON.parse(fs.readFileSync(linkSourcesPath, 'utf8'));
const uniqueUrls = [...new Map(linkSources.map((item) => [item.url, item])).values()];

function sha(value) {
  return crypto.createHash('sha1').update(value).digest('hex');
}

function htmlDecode(value = '') {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16)));
}

function stripTags(value = '') {
  return htmlDecode(
    value
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function attrValue(attrs, name) {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = attrs.match(re);
  return match ? htmlDecode(match[1] ?? match[2] ?? match[3] ?? '') : '';
}

function allAttrs(tag = '') {
  const attrs = {};
  const match = tag.match(/^<\w+\b([^>]*)>/i);
  if (!match) return attrs;
  const attrRe = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let attrMatch;
  while ((attrMatch = attrRe.exec(match[1]))) {
    attrs[attrMatch[1].toLowerCase()] = htmlDecode(attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '');
  }
  return attrs;
}

function absolutize(url, base) {
  if (!url || /^(data:|javascript:|mailto:|tel:)/i.test(url)) return '';
  const clean = htmlDecode(String(url)).trim();
  if (!clean) return '';
  if (clean.startsWith('//')) return `https:${clean}`;
  try {
    return new URL(clean, base).href;
  } catch {
    return '';
  }
}

function cleanTitle(value = '') {
  return htmlDecode(String(value))
    .replace(/^Image\s+\d+\s*:?\s*/i, '')
    .replace(/\s*\|\s*.+$/g, '')
    .replace(/\s+-\s+(Official|Products?|Furniture|Office Furniture|Steelcase|Haworth|Herman Miller).*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanImageUrl(url = '') {
  return String(url)
    .replace(/\\u0026/g, '&')
    .replace(/\\/g, '/')
    .trim();
}

function bestFromSrcset(srcset = '') {
  if (!srcset) return '';
  const candidates = srcset
    .split(',')
    .map((part) => part.trim())
    .map((part) => {
      const [url, descriptor] = part.split(/\s+/);
      const width = Number.parseInt((descriptor || '').replace(/[^\d]/g, ''), 10) || 0;
      return { url, width };
    })
    .filter((item) => item.url);
  candidates.sort((a, b) => b.width - a.width);
  return candidates[0]?.url || '';
}

function imageFromValue(value, base) {
  if (!value) return '';
  if (Array.isArray(value)) return imageFromValue(value[0], base);
  if (typeof value === 'object') {
    if (value.url) return imageFromValue(value.url, base);
    if (value.src) return imageFromValue(value.src, base);
    if (value.full) return imageFromValue(value.full, base);
    if (value.sizes && typeof value.sizes === 'object') {
      const sizeOrder = ['full', 'large', 'post-thumbnail', 'steelcase-square-medium', 'medium'];
      for (const key of sizeOrder) {
        const url = imageFromValue(value.sizes[key], base);
        if (url) return url;
      }
      for (const item of Object.values(value.sizes)) {
        const url = imageFromValue(item, base);
        if (url) return url;
      }
    }
    return '';
  }
  return absolutize(cleanImageUrl(value), base);
}

function looksLikeBlocked(html = '', status = 0) {
  if (status === 403 || status === 429) return true;
  return /Just a moment|Incapsula|Request unsuccessful|Access Denied|captcha|cf-chl|akamai|bot detection/i.test(html);
}

function looksLikeBadImage(url = '') {
  return /logo|sprite|placeholder|no-image|no_image|loading|spinner|blank|transparent|favicon|avatar|payment|flag|country|trust|warranty|promo|banner/i.test(
    url
  );
}

function looksLikeBadTitle(title = '') {
  return (
    !title ||
    title.length < 2 ||
    /^(product image|image|photo|shop|learn more|view product|private offices|home office|country icon|my account icon)$/i.test(title) ||
    /logo|icon|sprite|placeholder|banner|promo|warranty|gift guide|black friday|sale$/i.test(title)
  );
}

function makeProduct({ title, image, productUrl, source = 'html', score = 1 }, pageUrl) {
  const resolvedImage = absolutize(image, pageUrl);
  if (!resolvedImage || looksLikeBadImage(resolvedImage)) return null;
  const clean = cleanTitle(title);
  if (looksLikeBadTitle(clean)) return null;
  return {
    id: sha(`${clean}\t${resolvedImage}`).slice(0, 14),
    title: clean,
    image: resolvedImage,
    productUrl: absolutize(productUrl, pageUrl) || pageUrl,
    source,
    score,
  };
}

function dedupeProducts(products) {
  const map = new Map();
  for (const product of products.filter(Boolean)) {
    const key = `${product.title.toLowerCase()}|${product.image.split('?')[0].toLowerCase()}`;
    const existing = map.get(key);
    if (!existing || product.score > existing.score) map.set(key, product);
  }
  return [...map.values()]
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, MAX_PRODUCTS_PER_PAGE);
}

async function fetchText(url, { cache = true, cacheFolder = cacheDir } = {}) {
  const cachePath = path.join(cacheFolder, `${sha(url)}.txt`);
  if (cache && fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    if (cached.status !== 0 && cached.text !== '') return { ...cached, fromCache: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9,zh-CN;q=0.8,zh;q=0.7',
      },
    });
    const text = await res.text();
    const payload = {
      url,
      finalUrl: res.url,
      status: res.status,
      contentType: res.headers.get('content-type') || '',
      text,
    };
    if (cache) fs.writeFileSync(cachePath, JSON.stringify(payload), 'utf8');
    return payload;
  } catch (error) {
    const payload = { url, finalUrl: url, status: 0, contentType: '', text: '', error: error.message };
    if (cache) fs.writeFileSync(cachePath, JSON.stringify(payload), 'utf8');
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonScripts(html, pageUrl) {
  const products = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html))) {
    const attrs = match[1] || '';
    const type = attrValue(attrs, 'type');
    const id = attrValue(attrs, 'id');
    const body = htmlDecode(match[2] || '').trim();
    if (!body || body.length > 8_000_000) continue;
    if (!/json|ld\+json/i.test(type) && id !== '__NEXT_DATA__' && !/^\s*[{[]/.test(body)) continue;
    try {
      const parsed = JSON.parse(body);
      products.push(...extractProductsFromJson(parsed, pageUrl, type.includes('ld') ? 'json-ld' : 'json'));
    } catch {
      // Script bodies often contain escaped fragments or assignments; ignore malformed JSON.
    }
  }
  return products;
}

function objectTypeIncludesProduct(value) {
  const type = value?.['@type'] ?? value?.type ?? value?.objectType ?? value?.post_type;
  if (Array.isArray(type)) return type.some((item) => /product/i.test(String(item)));
  return /product/i.test(String(type || ''));
}

function extractProductsFromJson(value, pageUrl, source = 'json', depth = 0, acc = []) {
  if (depth > 12 || value == null) return acc;
  if (Array.isArray(value)) {
    for (const item of value) extractProductsFromJson(item, pageUrl, source, depth + 1, acc);
    return acc;
  }
  if (typeof value !== 'object') return acc;

  const title =
    value.name ||
    value.title ||
    value.productName ||
    value.displayName ||
    value.attachment_title ||
    value.heading ||
    value.label;
  const image =
    value.image ||
    value.images ||
    value.featured_image ||
    value.alternate_image ||
    value.thumbnail ||
    value.thumb ||
    value.thumb_image ||
    value.src ||
    value.imageUrl ||
    value.image_url ||
    value.primaryImage;
  const productUrl = value.url || value.href || value.link || value.productUrl || value.product_url;
  const score =
    (objectTypeIncludesProduct(value) ? 4 : 0) +
    (value.featured_image || value.thumb_image ? 3 : 0) +
    (value.sku || value.pid || value.objectID || value.productId ? 1 : 0) +
    (source === 'json-ld' ? 3 : 0);
  const product = makeProduct(
    {
      title,
      image: imageFromValue(image, pageUrl),
      productUrl,
      source,
      score: Math.max(score, 2),
    },
    pageUrl
  );
  if (product) acc.push(product);

  for (const item of Object.values(value)) {
    if (item && typeof item === 'object') extractProductsFromJson(item, pageUrl, source, depth + 1, acc);
  }
  return acc;
}

function metaContent(html, name) {
  const re = new RegExp(`<meta\\b[^>]*(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0] || '';
  return attrValue(tag, 'content');
}

function pageTitle(html) {
  return stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
}

function parseImageProducts(html, pageUrl) {
  const products = [];
  const imgRe = /<img\b[^>]*>/gi;
  let match;
  while ((match = imgRe.exec(html))) {
    const tag = match[0];
    const attrs = allAttrs(tag);
    const src =
      attrs['data-src'] ||
      attrs['data-original'] ||
      attrs['data-lazy-src'] ||
      attrs['data-zoom-image'] ||
      bestFromSrcset(attrs['data-srcset'] || attrs.srcset) ||
      attrs.src;
    if (!src) continue;

    const start = Math.max(0, html.lastIndexOf('<a', match.index));
    const end = html.indexOf('</a>', match.index);
    const anchorChunk = start >= 0 && end > match.index && end - start < 6000 ? html.slice(start, end + 4) : '';
    const headingStart = Math.max(0, match.index - 3000);
    const headingEnd = Math.min(html.length, match.index + 3000);
    const around = html.slice(headingStart, headingEnd);
    const productUrl = attrValue(anchorChunk.match(/<a\b[^>]*>/i)?.[0] || '', 'href');
    const heading =
      anchorChunk.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1] ||
      around.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1] ||
      anchorChunk.match(/class=["'][^"']*(?:product|card|tile)[^"']*(?:title|name)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)?.[1] ||
      '';
    const aria = attrValue(anchorChunk.match(/<a\b[^>]*>/i)?.[0] || '', 'aria-label');
    const title = attrs.alt || attrs.title || stripTags(heading) || aria.replace(/^shop\s+/i, '');
    const width = Number.parseInt(attrs.width, 10) || 0;
    const height = Number.parseInt(attrs.height, 10) || 0;
    const score =
      1 +
      (anchorChunk && /product|tile|card|collection|grid|item/i.test(anchorChunk) ? 2 : 0) +
      (width >= 180 || height >= 180 ? 1 : 0) +
      (productUrl && /product|products|collections|shop|pdp|\.html/i.test(productUrl) ? 1 : 0);
    const product = makeProduct({ title, image: src, productUrl, source: 'html-img', score }, pageUrl);
    if (product) products.push(product);
  }

  const ogImage = metaContent(html, 'og:image');
  const ogTitle = metaContent(html, 'og:title') || pageTitle(html);
  const ogProduct = makeProduct({ title: ogTitle, image: ogImage, productUrl: pageUrl, source: 'og', score: 1 }, pageUrl);
  if (ogProduct) products.push(ogProduct);

  const bgRe = /background-image\s*:\s*url\((['"]?)(.*?)\1\)/gi;
  let bgMatch;
  while ((bgMatch = bgRe.exec(html))) {
    const image = bgMatch[2];
    const anchorStart = Math.max(0, html.lastIndexOf('<a', bgMatch.index));
    const anchorEnd = html.indexOf('</a>', bgMatch.index);
    const chunk = anchorStart >= 0 && anchorEnd > bgMatch.index && anchorEnd - anchorStart < 8000
      ? html.slice(anchorStart, anchorEnd + 4)
      : html.slice(Math.max(0, bgMatch.index - 2500), Math.min(html.length, bgMatch.index + 2500));
    const anchorTag = chunk.match(/<a\b[^>]*>/i)?.[0] || '';
    const productUrl = attrValue(anchorTag, 'href');
    const heading =
      chunk.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i)?.[1] ||
      chunk.match(/class=["'][^"']*(?:title|name|headline)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i)?.[1] ||
      '';
    const aria = attrValue(anchorTag, 'aria-label') || attrValue(anchorTag, 'title');
    const title = stripTags(heading) || stripTags(chunk).replace(/\s*(learn more|view product).*$/i, '') || aria;
    const product = makeProduct({ title, image, productUrl, source: 'css-bg', score: 3 }, pageUrl);
    if (product) products.push(product);
  }

  return products;
}

function parseMarkdownProducts(markdown, pageUrl) {
  const products = [];
  const imageRe = /!\[([^\]]*)\]\(([^)]+)\)/g;
  let match;
  while ((match = imageRe.exec(markdown))) {
    const before = markdown.slice(Math.max(0, match.index - 500), match.index);
    const linkTitle = before.match(/\[([^\]]{2,120})\]\(([^)]+)\)\s*$/);
    const heading = before.match(/#{1,4}\s+([^\n]{2,120})\s*$/m);
    const title = match[1] || linkTitle?.[1] || heading?.[1] || '';
    const productUrl = linkTitle?.[2] || pageUrl;
    const product = makeProduct({ title, image: match[2], productUrl, source: 'markdown', score: 1 }, pageUrl);
    if (product) products.push(product);
  }
  return products;
}

function extractNextPage(html, pageUrl) {
  const candidates = [];
  const linkNext = html.match(/<link\b[^>]*rel=["'][^"']*next[^"']*["'][^>]*>/i)?.[0];
  if (linkNext) candidates.push(attrValue(linkNext, 'href'));
  const anchorRe = /<a\b[^>]*>[\s\S]*?<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(html))) {
    const tag = match[0].match(/<a\b[^>]*>/i)?.[0] || '';
    const href = attrValue(tag, 'href');
    const text = stripTags(match[0]);
    const rel = attrValue(tag, 'rel');
    const cls = attrValue(tag, 'class');
    if (/next/i.test(rel) || /next/i.test(cls) || /^next$/i.test(text) || /下一页|下一頁/.test(text)) candidates.push(href);
  }
  return candidates.map((href) => absolutize(href, pageUrl)).find((href) => href && href !== pageUrl) || '';
}

function extractDivAttrs(html, id) {
  const match = html.match(new RegExp(`<[^>]+id=["']${id}["'][^>]*>`, 'i'));
  return match ? allAttrs(match[0]) : {};
}

async function extractHaworth(html, pageUrl) {
  if (!/haworth\.com/i.test(pageUrl) || !/core\.dxpapi\.com/i.test(html)) return [];
  const attrs = extractDivAttrs(html, 'listing-page');
  if (!attrs['data-account-id']) return [];
  const q = attrs['data-default-q'] || cleanTitle(pageTitle(html)).split('|')[0];
  if (!q) return [];
  const params = new URLSearchParams({
    account_id: attrs['data-account-id'],
    auth_key: attrs['data-auth-key'],
    domain_key: attrs['data-domain-key'],
    request_id: attrs['data-request-id'] || String(Date.now()),
    _br_uid_2: attrs['data-br-uid-2'] || 'uid=1',
    request_type: attrs['data-request-type'] || 'search',
    search_type: 'keyword',
    view_id: attrs['data-view-id'] || '',
    rows: '200',
    start: '0',
    q,
    fl:
      attrs['data-fl'] ||
      'pid,title,thumb_image,thumb_image_environmental,url,description,categories_id,subcategories_id,brand',
    url: pageUrl,
  });
  const apiUrl = `${attrs['data-results-base-url'] || 'https://core.dxpapi.com/api/v1/core/?'}${params}`;
  const res = await fetchText(apiUrl, { cacheFolder: apiCacheDir });
  try {
    const json = JSON.parse(res.text);
    const basePath = attrs['data-product-page-url'] || '/na/en/products';
    const origin = new URL(pageUrl).origin;
    return (json.response?.docs || []).map((doc) =>
      makeProduct(
        {
          title: doc.title,
          image: doc.thumb_image || doc.thumb_image_environmental,
          productUrl: doc.url?.startsWith('http') ? doc.url : `${origin}${basePath}/${doc.url}.html`,
          source: 'haworth-api',
          score: 6,
        },
        pageUrl
      )
    );
  } catch {
    return [];
  }
}

function parseSteelcaseConfig(html) {
  const marker = 'var steelcase_config = ';
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const jsonStart = html.indexOf('{', start);
  if (jsonStart < 0) return null;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = jsonStart; i < html.length; i += 1) {
    const ch = html[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\') {
      escape = true;
      continue;
    }
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === '{') depth += 1;
    if (ch === '}') depth -= 1;
    if (depth === 0) {
      try {
        return JSON.parse(html.slice(jsonStart, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

async function extractSteelcase(html, pageUrl) {
  if (!/steelcase\.com/i.test(pageUrl) || !/algolia/i.test(html)) return [];
  const url = new URL(pageUrl);
  const parts = url.pathname.split('/').filter(Boolean);
  const productIndex = parts.indexOf('products');
  if (productIndex < 0 || !parts[productIndex + 1] || parts[productIndex + 2]) return [];
  const categorySlug = parts[productIndex + 1];
  const config = parseSteelcaseConfig(html);
  const algolia = config?.algolia || config?.elasticsearch;
  if (!algolia?.app_id || !algolia?.api_key || !algolia?.index) return [];
  const body = {
    params: new URLSearchParams({
      hitsPerPage: '200',
      page: '0',
      filters: `post_type:product AND taxonomy.product_category.slug:${categorySlug}`,
    }).toString(),
  };
  const apiUrl = `https://${algolia.app_id}-dsn.algolia.net/1/indexes/${algolia.index}/query`;
  const cacheKey = `${apiUrl}?${body.params}`;
  const cachePath = path.join(apiCacheDir, `${sha(cacheKey)}.txt`);
  let text;
  if (fs.existsSync(cachePath)) {
    text = JSON.parse(fs.readFileSync(cachePath, 'utf8')).text;
  } else {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'x-algolia-application-id': algolia.app_id,
        'x-algolia-api-key': algolia.api_key,
        'content-type': 'application/json',
        'user-agent': USER_AGENT,
      },
      body: JSON.stringify(body),
    });
    text = await res.text();
    fs.writeFileSync(cachePath, JSON.stringify({ url: apiUrl, status: res.status, text }), 'utf8');
  }
  try {
    const json = JSON.parse(text);
    return (json.hits || []).map((hit) =>
      makeProduct(
        {
          title: hit.title,
          image: imageFromValue(hit.alternate_image || hit.featured_image, pageUrl),
          productUrl: hit.url,
          source: 'steelcase-algolia',
          score: 6,
        },
        pageUrl
      )
    );
  } catch {
    return [];
  }
}

async function scrapeSinglePage(pageUrl, depth = 0, visited = new Set()) {
  if (visited.has(pageUrl) || depth >= MAX_PAGINATION_PAGES) return { products: [], pages: [] };
  visited.add(pageUrl);
  const fetched = await fetchText(pageUrl);
  const products = [];
  const pages = [
    {
      url: pageUrl,
      finalUrl: fetched.finalUrl,
      status: fetched.status,
      error: fetched.error || '',
      blocked: looksLikeBlocked(fetched.text, fetched.status),
      productCount: 0,
      fromCache: Boolean(fetched.fromCache),
    },
  ];

  if (fetched.text) {
    products.push(...(await extractHaworth(fetched.text, fetched.finalUrl || pageUrl)));
    products.push(...(await extractSteelcase(fetched.text, fetched.finalUrl || pageUrl)));
    products.push(...parseJsonScripts(fetched.text, fetched.finalUrl || pageUrl));
    products.push(...parseImageProducts(fetched.text, fetched.finalUrl || pageUrl));
  }

  if ((!products.length || looksLikeBlocked(fetched.text, fetched.status)) && fetched.status !== 0) {
    const readerUrl = `https://r.jina.ai/http://${pageUrl}`;
    const reader = await fetchText(readerUrl, { cacheFolder: apiCacheDir });
    products.push(...parseMarkdownProducts(reader.text, pageUrl));
  }

  const deduped = dedupeProducts(products);
  pages[0].productCount = deduped.length;

  const nextUrl = fetched.text ? extractNextPage(fetched.text, fetched.finalUrl || pageUrl) : '';
  if (nextUrl && !visited.has(nextUrl) && deduped.length > 0) {
    const next = await scrapeSinglePage(nextUrl, depth + 1, visited);
    return { products: dedupeProducts([...deduped, ...next.products]), pages: [...pages, ...next.pages] };
  }
  return { products: deduped, pages };
}

async function worker(queue, results, index) {
  while (queue.length) {
    const item = queue.shift();
    const started = Date.now();
    const result = await scrapeSinglePage(item.url);
    results.push({
      ...item,
      products: result.products,
      pages: result.pages,
      elapsedMs: Date.now() - started,
    });
    if (results.length % 25 === 0 || results.length === uniqueUrls.length) {
      const products = results.reduce((sum, row) => sum + row.products.length, 0);
      const blocked = results.filter((row) => row.pages.some((page) => page.blocked)).length;
      console.log(
        `[${new Date().toLocaleTimeString()}] worker ${index}: ${results.length}/${uniqueUrls.length} urls, ${products} product refs, blocked ${blocked}`
      );
    }
  }
}

const queue = [...uniqueUrls];
const results = [];
await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENCY, queue.length) }, (_, i) => worker(queue, results, i + 1)));

results.sort((a, b) => a.url.localeCompare(b.url));

const byUrl = Object.fromEntries(results.map((item) => [item.url, item]));
const stats = {
  sourceCount: linkSources.length,
  uniqueUrlCount: uniqueUrls.length,
  scrapedUrlCount: results.length,
  totalProductRefs: results.reduce((sum, item) => sum + item.products.length, 0),
  urlsWithProducts: results.filter((item) => item.products.length > 0).length,
  blockedUrls: results.filter((item) => item.pages.some((page) => page.blocked)).length,
  failedUrls: results.filter((item) => item.pages.every((page) => page.status === 0)).length,
  generatedAt: new Date().toISOString(),
};

fs.writeFileSync(path.join(outDir, 'scrape_results.json'), JSON.stringify({ stats, results, byUrl }, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'scrape_stats.json'), JSON.stringify(stats, null, 2), 'utf8');
console.log(JSON.stringify(stats, null, 2));
