import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const outDir = 'data';
const workbook = JSON.parse(fs.readFileSync(path.join(outDir, 'workbook.json'), 'utf8'));
const scrape = JSON.parse(fs.readFileSync(path.join(outDir, 'scrape_results.json'), 'utf8'));

const NOT_AVAILABLE = 'Not available';

const CATEGORY_DEFS = [
  { id: 'Seating', label: 'Seating / 坐具' },
  { id: 'Tables', label: 'Tables / 桌类' },
  { id: 'Desks', label: 'Desks / 办公桌类' },
  { id: 'Storage', label: 'Storage / 储物类' },
  { id: 'Workstations', label: 'Workstations / 工位系统' },
  { id: 'Accessories', label: 'Accessories / 配件' },
  { id: 'Lounge', label: 'Lounge / 休闲空间' },
  { id: 'Other', label: 'Other / 其他' },
];

const SUBCATEGORY_DEFS = {
  Seating: [
    'Executive Chair / 总裁椅',
    'Task Chair / 任务椅',
    'Conference Chair / 会议椅',
    'Guest Chair / 来宾椅',
    'Lounge Chair / 休闲椅',
    'Sofa / 沙发',
    'Modular Sofa / 模块沙发',
    'Bench / 长凳',
    'Stool / 凳子',
    'Ottoman / 脚凳',
    'Dining Chair / 餐椅',
    'Outdoor Seating / 户外坐具',
    'Other Seating / 其他坐具',
  ],
  Tables: [
    'Conference Table / 会议桌',
    'Meeting Table / 洽谈桌',
    'Coffee Table / 茶几',
    'Side Table / 边几',
    'Dining Table / 餐桌',
    'Training Table / 培训桌',
    'Collaborative Table / 协作桌',
    'Occasional Table / 休闲桌',
    'Outdoor Table / 户外桌',
    'Other Table / 其他桌类',
  ],
  Desks: [
    'Executive Desk / 总裁办公桌',
    'Height Adjustable Desk / 升降桌',
    'Writing Desk / 书桌',
    'Reception Desk / 前台桌',
    'Work Desk / 工作桌',
    'Desk with Storage / 带储物办公桌',
    'L-Shaped Desk / L型桌',
    'U-Shaped Desk / U型桌',
    'Other Desk / 其他办公桌',
  ],
  Storage: [
    'Credenza / 背柜',
    'Cabinet / 柜子',
    'File Cabinet / 文件柜',
    'Bookcase / 书柜',
    'Sideboard / 餐边柜',
    'Locker / 储物柜',
    'Pedestal / 活动柜',
    'Wardrobe / 衣柜',
    'Wall Storage / 墙面储物',
    'Open Shelf / 开放架',
    'Other Storage / 其他储物',
  ],
  Workstations: [
    'Workstation System / 工位系统',
    'Private Office System / 独立办公室系统',
    'Bench System / Bench工位',
    'Panel System / 屏风系统',
    'Modular Office System / 模块办公系统',
  ],
  Accessories: [
    'Lighting / 灯具',
    'Rug / 地毯',
    'Screen & Acoustic / 屏风声学',
    'Power & Data / 电源数据',
    'Monitor & Tool / 显示器与工具',
    'Decor / 装饰',
    'Other Accessories / 其他配件',
  ],
  Lounge: ['Lounge Setting / 休闲场景', 'Outdoor Lounge / 户外休闲', 'Other Lounge / 其他休闲空间'],
  Other: ['Other / 其他'],
};

const PRICE_BUCKETS = [
  { id: 'under_200', label: 'Under $200', min: 0, max: 200 },
  { id: '200_500', label: '$200-$500', min: 200, max: 500 },
  { id: '500_1000', label: '$500-$1,000', min: 500, max: 1000 },
  { id: '1000_2000', label: '$1,000-$2,000', min: 1000, max: 2000 },
  { id: '2000_5000', label: '$2,000-$5,000', min: 2000, max: 5000 },
  { id: '5000_plus', label: '$5,000+', min: 5000, max: Infinity },
];

const LINE_POSITIONS = ['防御线', '核心战场', '护城河', '品牌旗舰'];
const STATUS_TAGS = ['Best Seller', 'New', 'Award Winning', 'Sustainable', 'Quick Ship', 'Clearance', 'Unknown'];
const SCORE_BANDS = [
  { id: 'score_8_plus', label: '8分以上：重点参考品牌' },
  { id: 'score_6_8', label: '6-8分：可参考品牌' },
  { id: 'score_4_6', label: '4-6分：谨慎参考' },
  { id: 'score_under_4', label: '4分以下：低优先级' },
  { id: 'score_na', label: '无评分：未评估' },
];

function hash(value) {
  return crypto.createHash('sha1').update(value).digest('hex').slice(0, 14);
}

function sha(value) {
  return crypto.createHash('sha1').update(value).digest('hex');
}

function tidy(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function htmlDecode(value = '') {
  return String(value)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripTags(value = '') {
  return htmlDecode(
    String(value)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ').trim();
}

function attrValue(tag = '', name = '') {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = String(tag).match(re);
  return match ? htmlDecode(match[1] ?? match[2] ?? match[3] ?? '') : '';
}

const pageCache = new Map();
const htmlAnalysisCache = new Map();

function cacheTextForUrl(url) {
  if (!url) return '';
  if (pageCache.has(url)) return pageCache.get(url);
  const cachePath = path.join(outDir, 'page_cache', `${sha(url)}.txt`);
  let text = '';
  try {
    if (fs.existsSync(cachePath)) {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      text = cached.text || '';
    }
  } catch {
    text = '';
  }
  pageCache.set(url, text);
  return text;
}

function htmlAnalysis(html, baseUrl = '') {
  if (!html) return { text: '', nodes: [], downloads: [], ogDescription: '' };
  const key = sha(`${html.length}:${html.slice(0, 4096)}`);
  if (htmlAnalysisCache.has(key)) return htmlAnalysisCache.get(key);
  const analysis = {
    text: stripTags(html),
    nodes: jsonScripts(html).flatMap((value) => collectProductNodes(value)),
    downloads: extractDownloads(html, baseUrl),
    ogDescription: metaContent(html, 'og:description') || metaContent(html, 'description'),
  };
  htmlAnalysisCache.set(key, analysis);
  return analysis;
}

function cleanTitle(value) {
  return tidy(value)
    .replace(/^Image\s+\d+\s*:?\s*/i, '')
    .replace(/^HON-/i, '')
    .replace(/-PLP$/i, '')
    .replace(/\.(?:jpg|jpeg|png|webp|tiff?).*$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeProductName(title, brand) {
  let name = cleanTitle(title);
  if (brand) {
    const escapedBrand = escapeRegExp(brand);
    name = name
      .replace(new RegExp(`^Shop\\s+${escapedBrand}\\s+`, 'i'), '')
      .replace(new RegExp(`^${escapedBrand}\\s+${escapedBrand}\\s+`, 'i'), `${brand} `);
  }
  return name
    .replace(/,\s*Image\s*\d+.*$/i, '')
    .replace(/\s+Image\s*\d+.*$/i, '')
    .replace(/\s+#color\b.*$/i, '')
    .replace(/\b(?:default|fallback)\b$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function badProduct(product) {
  const title = cleanTitle(product.title);
  const image = String(product.image || '');
  const productUrl = String(product.productUrl || '');
  const joined = `${product.title || ''} ${title} ${image}`;
  const normalizedTitle = title.toLowerCase();
  const genericTitles = [
    /^popular categories?$/,
    /^featured categories?$/,
    /^shop by (category|room|space|type)$/,
    /^all (products|categories|collections)$/,
    /^view all$/,
    /^see all$/,
    /^shop all$/,
    /^shop now$/,
    /^learn more$/,
    /^explore$/,
    /^explore (products|collections)$/,
    /^related products?$/,
    /^you may also like$/,
    /^recently viewed$/,
    /^assembly overview$/,
    /^details?$/,
    /^features?$/,
    /^specifications?$/,
    /^downloads?$/,
    /^reviews?$/,
    /^customer reviews?$/,
    /^newsletter$/,
    /^behind the design$/,
    /^design stories?$/,
    /^case stud(?:y|ies)$/,
    /^press$/,
    /^blog$/,
    /^news$/,
    /^customer review$/,
    /^color(s)? of .+$/,
    /^frame(?: overview)?$/,
    /^product assembly$/,
    /^.+\s+specs$/,
    /^pod (layer|qr code|setup)$/,
    /^see .+ in ar$/,
    /^video\b.*$/,
    /^single outdoor cable$/,
    /^.+\s+app$/,
    /^.+\s+flag$/,
    /^branch furniture(?: business)?$/,
    /^.+\s+overview$/,
    /^.+\s+collections$/,
    /^.+\s+in the press$/,
    /^.+\s+installations$/,
    /^.+\s+our story$/,
    /^.+\s+showrooms$/,
    /^.+\s+videos$/,
    /^.+\s+new products$/,
    /^new \+ notable .+$/,
    /^.+\s+planning ideas$/,
    /^.+\s+web\s+16\s+9$/,
    /^close up .+$/,
    /^overlay image .+$/,
    /^professionals? .+$/,
    /^two individuals .+$/,
    /^gift wrapped .+$/,
    /^find your fit$/,
    /^for the .+$/,
    /^not sure .+help!?$/,
    /^(office chairs?|chairs?|desks?|standing desks?|tables?|storage|accessories)$/,
    /^(cafe chairs|guest chairs|lounge|lounge chairs|mobile lounge|modular lounge|ottomans|outdoor lounge|privacy lounge|sofas|stacking chairs|swivel chairs|wire management)$/,
    /^ergonomic chair for .+$/,
  ];
  if (!title || !image) return true;
  if (/^https?:\/\//i.test(title)) return true;
  if (title.length > 120) return true;
  if (/<|>|<\/|\b(class|src|button|swatch)\b/i.test(title)) return true;
  if (/resource-center|showrooms|bbb\.org|ccpa|dsar|privacy/i.test(productUrl)) return true;
  if (genericTitles.some((pattern) => pattern.test(normalizedTitle))) return true;
  if (/^(color|color & material|frame color|size|back|seat|seat color|top color|leg color|desk size)\s*:/i.test(title))
    return true;
  if (/:.*;/.test(title)) return true;
  if (/;\s*(user groups|toggle category|hide from|dimensions overlay view|excluded addon handle)\s*:/i.test(title)) return true;
  if (/[${}]/.test(joined)) return true;
  if (/data\.post|srcset|sizes=|%2F|left:0|top:0|^\s*w=\d|^\s*jpg&w/i.test(joined)) return true;
  if (/placeholder|no-image|sprite|swatch|webstat|footer-logo|UnifiedSearch|NavTools|chatbot|star-white|\.svg(?:$|[?#])/i.test(image))
    return true;
  if (/^(image|product image|home|search|account|cart)$/i.test(title)) return true;
  return false;
}

function textFor(record, product = {}, sourceUrl = '') {
  return [
    product.title,
    product.productUrl,
    sourceUrl,
    record.brand,
    record.category,
    record.englishPrimary,
    record.englishSecondary,
    record.englishTertiary,
    record.englishQuaternary,
    record.chinesePrimary,
    record.chineseSecondary,
    record.chineseTertiary,
    record.chineseQuaternary,
    record.aiSegment,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function hasAny(text, patterns) {
  return patterns.some((pattern) => (pattern instanceof RegExp ? pattern.test(text) : text.includes(pattern)));
}

function subLabel(category, englishName) {
  return SUBCATEGORY_DEFS[category].find((label) => label.toLowerCase().startsWith(`${englishName.toLowerCase()} /`)) ||
    SUBCATEGORY_DEFS[category].at(-1);
}

const CLASSIFICATION_RULES = [
  { category: 'Seating', sub: 'Conference Chair', source: [/conference chairs?\b/, /conference seating\b/, /visitor and conference chairs?\b/, /executive\s*(?:&|and|-)\s*conference/], url: [/conference[-/](?:chairs?|seating)/, /executive-and-conference-seating/, /visitor-and-conference-chairs/], name: [/conference chair/, /meeting chair/, /boardroom chair/, /conference seating/] },
  { category: 'Seating', sub: 'Task Chair', source: [/office chairs?\b/, /task chairs?\b/, /ergonomic office chairs?\b/, /ergochair/], url: [/task[-/](?:chairs?)?/, /office[-/]chairs?/, /ergonomic[-/]chairs?/, /ergochair/], name: [/task chair/, /work chair/, /operator chair/, /ergonomic chair/, /\bergochair\b/, /office chair/] },
  { category: 'Seating', sub: 'Executive Chair', source: [/executive chairs?\b/, /manager chairs?\b/], url: [/executive[-/]chairs?/], name: [/executive chair/, /manager chair/, /high back executive/, /eames executive/] },
  { category: 'Seating', sub: 'Guest Chair', source: [/guest (?:&|and )?side chairs?\b/, /guest chairs?\b/, /side chairs?\b/, /visitor chairs?\b/, /stacking chairs?\b/, /nesting chairs?\b/, /multi-purpose seating/, /classroom chairs?/], url: [/guest[-/](?:side[-/])?chairs?/, /side[-/]chairs?/, /visitor[-/]chairs?/, /stacking[-/]chairs?/, /nesting[-/]chairs?/, /multi-purpose-seating/, /guest-and-multi-purpose-seating/, /classroom-chairs/], name: [/guest chair/, /visitor chair/, /side chair/, /guest seating/, /stacking chair/, /nesting chair/, /multi-purpose chair/] },
  { category: 'Seating', sub: 'Lounge Chair', source: [/lounge chairs?\b/, /lounge seating\b/, /patient seating/, /sleep seating/, /easy access seating/], url: [/lounge[-/]chairs?/, /lounge[-/]seating/, /patient-seating/, /sleep-seating/, /easy-access-seating/], name: [/lounge chair/, /club chair/, /accent chair/, /armchair/, /recliner/, /lounge seating/] },
  { category: 'Seating', sub: 'Modular Sofa', source: [/modular seating\b/, /sectionals?\b/], url: [/modular[-/]seating/, /sectionals?/], name: [/modular sofa/, /sectional/, /modular seating/] },
  { category: 'Seating', sub: 'Sofa', source: [/sofas?\b/], url: [/sofas?/], name: [/sofa/, /loveseat/, /settee/, /couch/] },
  { category: 'Seating', sub: 'Bench', source: [/benches?\b/], url: [/benches?/], name: [/\bbench\b/] },
  { category: 'Seating', sub: 'Ottoman', source: [/ottomans?\b/, /poufs?\b/], url: [/ottomans?/, /poufs?/], name: [/ottoman/, /pouf/] },
  { category: 'Seating', sub: 'Stool', source: [/stools?\b/, /active seating\b/], url: [/stools?/, /active-seating/], name: [/stool/, /bar stool/, /counter stool/, /active seat/] },
  { category: 'Seating', sub: 'Dining Chair', source: [/dining chairs?\b/], url: [/dining[-/]chairs?/], name: [/dining chair/] },
  { category: 'Seating', sub: 'Outdoor Seating', source: [/outdoor seating\b/, /outdoor lounge\b/], url: [/outdoor[-/](?:seating|lounge)/], name: [/outdoor.*(?:seat|chair|sofa|lounger)/, /patio.*chair/, /pool lounger/] },
  { category: 'Tables', sub: 'Conference Table', source: [/conference tables?\b/, /boardroom tables?\b/, /conference\s*(?:&|and|-)\s*collaborative/], url: [/conference[-/]tables?/, /boardroom[-/]tables?/, /conference-collaborative-tables/], name: [/conference table/, /boardroom table/] },
  { category: 'Tables', sub: 'Meeting Table', source: [/meeting tables?\b/, /collaborative tables?\b/, /collaboration tables?\b/], url: [/meeting[-/]tables?/, /collaborative[-/]tables?/, /collaboration[-/]tables?/], name: [/meeting table/, /collaboration table/, /collaborative table/] },
  { category: 'Tables', sub: 'Coffee Table', source: [/coffee tables?\b/, /cocktail tables?\b/], url: [/coffee[-/]tables?/, /cocktail[-/]tables?/], name: [/coffee table/, /cocktail table/] },
  { category: 'Tables', sub: 'Side Table', source: [/side (?:&|and )?occasional tables?\b/, /side tables?\b/, /occasional tables?\b/, /end tables?\b/], url: [/side[-/]tables?/, /side-and-occasional-tables/, /occasional[-/]tables?/, /end[-/]tables?/], name: [/side table/, /end table/, /occasional table/] },
  { category: 'Tables', sub: 'Dining Table', source: [/dining tables?\b/], url: [/dining[-/]tables?/], name: [/dining table/] },
  { category: 'Tables', sub: 'Training Table', source: [/training tables?\b/, /folding nesting tables?\b/], url: [/training[-/]tables?/, /folding-nesting-tables/], name: [/training table/, /folding table/, /nesting table/] },
  { category: 'Tables', sub: 'Outdoor Table', source: [/outdoor tables?\b/, /patio tables?\b/], url: [/outdoor[-/]tables?/, /patio[-/]tables?/], name: [/outdoor table/, /patio table/] },
  { category: 'Desks', sub: 'Executive Desk', source: [/executive desks?\b/, /private office desks?\b/], url: [/executive[-/]desks?/, /private-office-desks?/], name: [/executive desk/, /president desk/, /private office desk/] },
  { category: 'Desks', sub: 'Height Adjustable Desk', source: [/height adjustable\b/, /standing desks?\b/, /sit stand\b/], url: [/height-adjustable/, /standing[-/]desks?/, /sit-stand/], name: [/height adjustable desk/, /standing desk/, /sit stand desk/, /electric standing desk/] },
  { category: 'Desks', sub: 'Writing Desk', source: [/writing desks?\b/], url: [/writing[-/]desks?/], name: [/writing desk/] },
  { category: 'Desks', sub: 'Reception Desk', source: [/reception desks?\b/], url: [/reception[-/]desks?/], name: [/reception desk/] },
  { category: 'Desks', sub: 'L-Shaped Desk', source: [/l shaped desks?\b/, /l-shape desks?\b/], url: [/l[-/]?shaped?[-/]desks?/, /l-shape-desks?/], name: [/l-shaped desk/, /l shape desk/, /\bl shaped desk/] },
  { category: 'Desks', sub: 'U-Shaped Desk', source: [/u shaped desks?\b/, /u-shape desks?\b/], url: [/u[-/]?shaped?[-/]desks?/, /u-shape-desks?/], name: [/u-shaped desk/, /u shape desk/, /\bu shaped desk/] },
  { category: 'Desks', sub: 'Desk with Storage', source: [/desks? with hutches?\b/, /desk hutches?\b/], url: [/desks?-with-hutches?/, /desk-hutches?/], name: [/desk with storage/, /desk with cabinet/, /desk with credenza/, /desk hutch/] },
  { category: 'Storage', sub: 'Credenza', source: [/credenzas?\b/], url: [/credenzas?/], name: [/credenza/] },
  { category: 'Storage', sub: 'File Cabinet', source: [/file cabinets?\b/, /filing cabinets?\b/, /lateral files?\b/, /mobile files?\b/, /filing storage\b/], url: [/file[-/]cabinets?/, /filing[-/]cabinets?/, /lateral[-/]files?/, /mobile[-/]files?/, /filing-storage/], name: [/file cabinet/, /filing cabinet/, /lateral file/, /mobile file/] },
  { category: 'Storage', sub: 'Bookcase', source: [/bookcases?\b/, /bookshelves?\b/], url: [/bookcases?/, /bookshelves?/], name: [/bookcase/, /bookshelf/] },
  { category: 'Storage', sub: 'Pedestal', source: [/pedestals?\b/, /mobile ped(?:estal)?s?\b/], url: [/pedestals?/, /mobile-peds?/], name: [/pedestal/, /mobile pedestal/, /mobile ped/] },
  { category: 'Storage', sub: 'Locker', source: [/lockers?\b/], url: [/lockers?/], name: [/locker/] },
  { category: 'Storage', sub: 'Sideboard', source: [/sideboards?\b/, /buffets?\b/], url: [/sideboards?/, /buffets?/], name: [/sideboard/, /buffet/] },
  { category: 'Storage', sub: 'Open Shelf', source: [/shelves?\b/, /shelving\b/, /open storage\b/], url: [/shelves?/, /shelving/, /open-storage/], name: [/\bshelf\b/, /shelving/, /open storage/] },
  { category: 'Storage', sub: 'Cabinet', source: [/storage cabinets?\b/, /cabinets?\b/, /casegoods?\b/, /personal storage\b/, /specialty storage\b/], url: [/storage[-/]cabinets?/, /cabinets?/, /casegoods?/, /personal-storage/, /specialty-storage/], name: [/storage cabinet/, /\bcabinet\b/] },
  { category: 'Workstations', sub: 'Bench System', source: [/bench systems?\b/, /benching\b/], url: [/bench-systems?/, /benching/], name: [/bench system/, /bench workstation/, /benching/] },
  { category: 'Workstations', sub: 'Private Office System', source: [/private office\b/], url: [/private-office/], name: [/private office system/] },
  { category: 'Workstations', sub: 'Panel System', source: [/panel systems?\b/, /screens? and dividers?\b/], url: [/panel-systems?/, /screens?-and-dividers?/], name: [/panel system/, /screen system/] },
  { category: 'Workstations', sub: 'Modular Office System', source: [/modular office\b/, /quickflex cubes?\b/], url: [/modular-office/, /quickflex/], name: [/modular office system/, /quickflex cubes?/] },
  { category: 'Workstations', sub: 'Workstation System', source: [/workstations?\b/, /cubicles?\b/], url: [/workstations?/, /cubicles?/], name: [/workstation/, /cubicle/] },
];

function ruleLabel(rule) {
  return subLabel(rule.category, rule.sub);
}

function ruleMatches(rule, field, text) {
  return (rule[field] || []).some((pattern) => pattern.test(text));
}

function findRule(field, text, allowed = CLASSIFICATION_RULES) {
  return allowed.find((rule) => ruleMatches(rule, field, text));
}

function classifyProduct(record, product, sourceUrl) {
  const sourceCategoryText = [
    record.englishPrimary,
    record.englishSecondary,
    record.englishTertiary,
    record.englishQuaternary,
    record.chinesePrimary,
    record.chineseSecondary,
    record.chineseTertiary,
    record.chineseQuaternary,
    record.category,
  ].filter(Boolean).join(' ').toLowerCase();
  const urlText = decodeURIComponent([sourceUrl, product.productUrl].filter(Boolean).join(' ')).toLowerCase();
  const titleText = cleanTitle(product.title).toLowerCase();
  const sourceMatches = CLASSIFICATION_RULES.filter((rule) => ruleMatches(rule, 'source', sourceCategoryText));
  const urlMatches = CLASSIFICATION_RULES.filter((rule) => ruleMatches(rule, 'url', urlText));
  const uniqueSourceOrUrl = [...new Map([...sourceMatches, ...urlMatches].map((rule) => [`${rule.category}|${rule.sub}`, rule])).values()];

  let rule = null;
  let categorySource = 'unknown';
  let categoryConfidence = 'Low';

  if (uniqueSourceOrUrl.length === 1) {
    rule = uniqueSourceOrUrl[0];
    categorySource = sourceMatches.includes(rule) ? 'website_category' : 'url';
    categoryConfidence = 'High';
  } else if (uniqueSourceOrUrl.length > 1) {
    rule = findRule('name', titleText, uniqueSourceOrUrl) || uniqueSourceOrUrl[0];
    categorySource = ruleMatches(rule, 'name', titleText) ? 'product_name' : 'website_category';
    categoryConfidence = ruleMatches(rule, 'name', titleText) ? 'High' : 'Medium';
  }

  if (!rule) {
    rule = findRule('name', titleText);
    if (rule) {
      categorySource = 'product_name';
      categoryConfidence = 'Medium';
    }
  }

  if (!rule) {
    const combined = `${sourceCategoryText} ${urlText} ${titleText}`;
    if (/chair|seating|座椅|坐具/.test(combined)) {
      rule = { category: 'Seating', sub: /lounge|休闲/.test(combined) ? 'Lounge Chair' : 'Other Seating' };
      categorySource = 'manual_rule';
    } else if (/desk|办公桌/.test(combined)) {
      rule = { category: 'Desks', sub: 'Work Desk' };
      categorySource = 'manual_rule';
    } else if (/table|桌/.test(combined)) {
      rule = { category: 'Tables', sub: 'Other Table' };
      categorySource = 'manual_rule';
    } else if (/storage|cabinet|filing|casegood|储物|柜/.test(combined)) {
      rule = { category: 'Storage', sub: 'Cabinet' };
      categorySource = 'manual_rule';
    } else if (/workstation|benching|panel|系统|工位/.test(combined)) {
      rule = { category: 'Workstations', sub: 'Workstation System' };
      categorySource = 'manual_rule';
    } else if (/lamp|lighting|chandelier|rug|accessor|power|monitor|marker board|whiteboard|配件|灯|地毯/.test(combined)) {
      const sub = /lamp|lighting|chandelier|灯/.test(combined)
        ? 'Lighting'
        : /rug|carpet|地毯/.test(combined)
          ? 'Rug'
          : /power|电源/.test(combined)
            ? 'Power & Data'
            : /monitor|marker board|whiteboard/.test(combined)
              ? 'Monitor & Tool'
              : 'Other Accessories';
      rule = { category: 'Accessories', sub };
      categorySource = 'manual_rule';
    }
  }

  const category = rule?.category || 'Other';
  const subcategory = rule ? ruleLabel(rule) : subLabel('Other', 'Other');
  return {
    category,
    categoryLabel: CATEGORY_DEFS.find((item) => item.id === category)?.label || CATEGORY_DEFS.at(-1).label,
    subcategory,
    categoryConfidence: rule ? categoryConfidence : 'Low',
    categorySource: rule ? categorySource : 'unknown',
  };
}

function parsePrice(priceBand) {
  const raw = tidy(priceBand);
  if (!raw) return { priceLabel: NOT_AVAILABLE, priceMin: null, priceMax: null, priceMid: null, priceBucket: 'unknown' };
  const values = [...raw.matchAll(/\$?\s*([\d,]+(?:\.\d+)?)(?:\s*k)?/gi)].map((match) => {
    let value = Number(match[1].replace(/,/g, ''));
    if (/k\b/i.test(match[0])) value *= 1000;
    return value;
  });
  if (!values.length) return { priceLabel: raw, priceMin: null, priceMax: null, priceMid: null, priceBucket: 'unknown' };
  const min = Math.min(...values);
  const max = values.length > 1 ? Math.max(...values) : min;
  const mid = (min + max) / 2;
  const bucket = PRICE_BUCKETS.find((item) => mid >= item.min && mid < item.max)?.id || '5000_plus';
  return { priceLabel: raw, priceMin: min, priceMax: max, priceMid: mid, priceBucket: bucket };
}

function scoreFromRecord(record) {
  const value = Number.parseFloat(String(record.analysis?.valueScore || '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(value)) return { brandScore: null, brandScoreBand: 'score_na', brandAccessDecision: '未评估' };
  if (value >= 8) return { brandScore: value, brandScoreBand: 'score_8_plus', brandAccessDecision: '重点参考品牌' };
  if (value >= 6) return { brandScore: value, brandScoreBand: 'score_6_8', brandAccessDecision: '可参考品牌' };
  if (value >= 4) return { brandScore: value, brandScoreBand: 'score_4_6', brandAccessDecision: '谨慎参考' };
  return { brandScore: value, brandScoreBand: 'score_under_4', brandAccessDecision: '低优先级' };
}

function normalizeLinePosition(value = '') {
  const text = tidy(value);
  if (/旗舰|形象/.test(text)) return '品牌旗舰';
  if (/护城河|壁垒/.test(text)) return '护城河';
  if (/核心|主力|战场/.test(text)) return '核心战场';
  if (/防御|基础|补充/.test(text)) return '防御线';
  return text || NOT_AVAILABLE;
}

function metaContent(html, name) {
  const re = new RegExp(`<meta\\b[^>]*(?:property|name)=["']${name}["'][^>]*>`, 'i');
  return attrValue(html.match(re)?.[0] || '', 'content');
}

function jsonScripts(html) {
  const values = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html))) {
    const type = attrValue(match[1] || '', 'type');
    const body = htmlDecode(match[2] || '').trim();
    if (!body || !/json|ld\+json/i.test(type) || body.length > 5_000_000) continue;
    try {
      values.push(JSON.parse(body));
    } catch {
      // Ignore malformed JSON-LD.
    }
  }
  return values;
}

function collectProductNodes(value, acc = []) {
  if (!value) return acc;
  if (Array.isArray(value)) {
    value.forEach((item) => collectProductNodes(item, acc));
    return acc;
  }
  if (typeof value !== 'object') return acc;
  const type = value['@type'] || value.type;
  const isProduct = Array.isArray(type)
    ? type.some((item) => /product/i.test(String(item)))
    : /product/i.test(String(type || ''));
  if (isProduct || value.offers || value.sku || value.material || value.color) acc.push(value);
  Object.values(value).forEach((item) => {
    if (item && typeof item === 'object') collectProductNodes(item, acc);
  });
  return acc;
}

function simpleSimilarity(a = '', b = '') {
  const aWords = new Set(String(a).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
  const bWords = new Set(String(b).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
  if (!aWords.size || !bWords.size) return 0;
  return [...aWords].filter((word) => bWords.has(word)).length / Math.max(aWords.size, bWords.size);
}

function valueList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.flatMap(valueList);
  if (typeof value === 'object') return valueList(value.name || value.label || value.value || '');
  return [tidy(value)].filter(Boolean);
}

function firstOfferPrice(offers) {
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  const values = list.flatMap((offer) => [offer.price, offer.lowPrice, offer.highPrice, offer.priceSpecification?.price]).filter(Boolean);
  return values.length ? values.join(' - ') : '';
}

function structuredDetailFor(product, html) {
  const nodes = htmlAnalysis(html, product.productUrl).nodes;
  if (!nodes.length) return {};
  const productUrl = String(product.productUrl || '').split('?')[0].toLowerCase();
  const productName = cleanTitle(product.title);
  const scored = nodes.map((node) => {
    const nodeUrl = String(node.url || node['@id'] || '').split('?')[0].toLowerCase();
    const nameScore = simpleSimilarity(productName, node.name || node.title || '');
    const urlScore = productUrl && nodeUrl && (productUrl === nodeUrl || nodeUrl.includes(productUrl) || productUrl.includes(nodeUrl)) ? 1 : 0;
    return { node, score: urlScore * 2 + nameScore };
  }).sort((a, b) => b.score - a.score);
  const node = scored[0]?.score > 0.18 ? scored[0].node : nodes[0];
  return {
    price: firstOfferPrice(node.offers),
    description: tidy(node.description),
    materials: valueList(node.material),
    colors: valueList(node.color),
    sku: tidy(node.sku),
    image: valueList(node.image)[0] || '',
  };
}

function extractDownloads(html, baseUrl) {
  const links = [];
  const linkRe = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = linkRe.exec(html))) {
    const href = htmlDecode(match[1] || match[2] || match[3] || '');
    const label = stripTags(match[4] || '');
    if (!/pdf|spec|specification|download|sheet|cad|revit|3d|brochure/i.test(`${href} ${label}`)) continue;
    try {
      links.push({ label: label || href, url: new URL(href, baseUrl).href });
    } catch {
      // Ignore invalid links.
    }
    if (links.length >= 5) break;
  }
  return links;
}

function parseDetailPrice(text) {
  const match = text.match(/(?:starting at|from|list price|price)?\s*\$[\d,]+(?:\.\d+)?(?:\s*(?:-|to|–|—)\s*\$[\d,]+(?:\.\d+)?)?/i);
  return match ? parsePrice(match[0]) : null;
}

function extractDimensionParts(text) {
  const get = (label) => {
    const re = new RegExp(`(?:${label})\\s*[:=]?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:in|inch|\\\")?`, 'i');
    return text.match(re)?.[1] || NOT_AVAILABLE;
  };
  return {
    width: get('width|w'),
    depth: get('depth|d'),
    height: get('height|h'),
    seatHeight: get('seat height'),
  };
}

function extractProductDetail(record, product, sourceUrl, sourceHtml, detailHtml, fallbackPrice) {
  const html = detailHtml || sourceHtml || '';
  const analysis = htmlAnalysis(html, product.productUrl || sourceUrl);
  const fullText = analysis.text;
  const title = cleanTitle(product.title);
  const lower = fullText.toLowerCase();
  const idx = title ? lower.indexOf(title.toLowerCase().slice(0, 40)) : -1;
  const focusedText = idx >= 0 ? fullText.slice(Math.max(0, idx - 800), idx + 5000) : fullText.slice(0, 12000);
  const structured = structuredDetailFor(product, html);
  const priceParsed = structured.price ? parsePrice(structured.price) : parseDetailPrice(focusedText);
  const materials = [...new Set([...valueList(structured.materials), ...extractMaterials(focusedText)])];
  const colors = [...new Set([...valueList(structured.colors), ...extractColors(focusedText)])];
  const dimensions = extractDimensions(focusedText);
  const dimensionParts = extractDimensionParts(focusedText);
  const description = structured.description || analysis.ogDescription || NOT_AVAILABLE;
  const awards = /red dot|if design|good design|best of neocon|neocon|award[- ]winning/i.test(focusedText)
    ? (focusedText.match(/(?:Red Dot|iF Design|Good Design|Best of NeoCon|NeoCon|award[- ]winning)[^.;,]{0,80}/i)?.[0] || 'Award evidence detected')
    : NOT_AVAILABLE;
  const certifications = /greenguard|bifma|fsc|leed|level certified|intertek/i.test(focusedText)
    ? [...new Set(focusedText.match(/Greenguard|BIFMA|FSC|LEED|LEVEL Certified|Intertek/gi) || [])].join(', ')
    : NOT_AVAILABLE;
  const detail = {
    price: priceParsed?.priceLabel || fallbackPrice.priceLabel,
    priceMin: priceParsed?.priceMin ?? fallbackPrice.priceMin,
    priceMax: priceParsed?.priceMax ?? fallbackPrice.priceMax,
    priceMid: priceParsed?.priceMid ?? fallbackPrice.priceMid,
    dimensions,
    ...dimensionParts,
    materials: materials.length ? materials : [NOT_AVAILABLE],
    colors: colors.length ? colors : [NOT_AVAILABLE],
    finishes: [...new Set((focusedText.match(/finish(?:es)?[:\s]+[^.;]{3,100}/gi) || []).map(tidy))].slice(0, 3),
    upholstery: /upholstery|upholstered/i.test(focusedText) ? 'Detected' : NOT_AVAILABLE,
    weightCapacity: focusedText.match(/\b\d{2,4}\s*(?:lb|lbs|pounds)\b/i)?.[0] || NOT_AVAILABLE,
    awards,
    certifications,
    launchTime: focusedText.match(/\b20\d{2}\b/)?.[0] || NOT_AVAILABLE,
    description,
    specs: dimensions !== NOT_AVAILABLE ? dimensions : NOT_AVAILABLE,
    downloads: analysis.downloads,
    sku: structured.sku || NOT_AVAILABLE,
    _pageText: idx >= 0 ? focusedText : '',
  };
  return detail;
}

function completenessScore(product) {
  const checks = [
    product.priceMid != null,
    product.dimensions && product.dimensions !== NOT_AVAILABLE,
    product.materials?.some((item) => item !== NOT_AVAILABLE),
    product.colors?.some((item) => item !== NOT_AVAILABLE),
    product.images?.length > 0,
    Boolean(product.sourceUrl || product.productUrl),
    product.shortDescription && product.shortDescription !== NOT_AVAILABLE,
  ];
  return checks.filter(Boolean).length;
}

function detectStatus(record, product, sourceUrl, pageText = '') {
  const text = [product.title, product.productUrl, sourceUrl, product.source, pageText.slice(0, 60000)].filter(Boolean).join(' ').toLowerCase();
  const lineText = [record.analysis?.trustSignals, record.analysis?.successFactors].filter(Boolean).join(' ').toLowerCase();
  const tags = [];
  const statusSignals = {
    bestSeller: 'Unknown',
    new: 'Unknown',
    award: 'Unknown',
  };
  if (/\b(best seller|bestseller|best-selling|best selling)\b/.test(text)) {
    tags.push('Best Seller');
    statusSignals.bestSeller = 'Confirmed';
  } else if (/\b(popular|most popular|top rated|customer favorite|featured)\b/.test(text)) {
    statusSignals.bestSeller = 'Possible';
  }
  if (/\b(new arrival|new product|new collection|latest)\b/.test(text) || /\bnew\b/i.test(cleanTitle(product.title))) {
    tags.push('New');
    statusSignals.new = 'Confirmed';
  }
  if (/award|award-winning|red dot|neocon|if design|good design/i.test(text)) tags.push('Award Winning');
  if (tags.includes('Award Winning')) statusSignals.award = 'Confirmed';
  if (/sustainable|sustainability|greenguard|bifma|fsc|leed|recycled|carbonneutral/i.test(`${text} ${lineText}`))
    tags.push('Sustainable');
  if (/quick[\s-]?ship|quickship|ready to ship/i.test(text)) tags.push('Quick Ship');
  if (/clearance|closeout|sale|outlet|deals/i.test(text)) tags.push('Clearance');
  return {
    statusTags: tags.length ? [...new Set(tags)] : ['Unknown'],
    statusSignals,
  };
}

function extractMaterials(text) {
  const defs = [
    ['Leather', /leather|皮/i],
    ['Fabric', /fabric|upholstered|textile|布/i],
    ['Mesh', /mesh|网布/i],
    ['Wood', /wood|walnut|oak|ash|veneer|木|胡桃|橡木/i],
    ['Laminate', /laminate|层压/i],
    ['Metal', /metal|steel|aluminum|aluminium|chrome|金属|钢|铝/i],
    ['Glass', /glass|玻璃/i],
    ['Marble / Stone', /marble|stone|travertine|ceramic|大理石|石/i],
    ['Plastic', /plastic|polypropylene|塑料/i],
  ];
  return defs.filter(([, re]) => re.test(text)).map(([label]) => label);
}

function extractColors(text) {
  const defs = [
    ['Black', /black|charcoal|graphite|黑/i],
    ['White', /white|ivory|cream|白|象牙/i],
    ['Gray', /gray|grey|silver|slate|灰|银/i],
    ['Brown', /brown|walnut|espresso|chocolate|棕|胡桃/i],
    ['Beige', /beige|sand|taupe|米|沙/i],
    ['Blue', /blue|navy|azure|蓝/i],
    ['Green', /green|olive|绿色/i],
    ['Red', /red|burgundy|红/i],
    ['Orange', /orange|橙/i],
    ['Yellow', /yellow|gold|黄|金/i],
    ['Pink', /pink|rose|粉/i],
    ['Purple', /purple|violet|紫/i],
    ['Natural', /natural|oak|ash|自然/i],
  ];
  return defs.filter(([, re]) => re.test(text)).map(([label]) => label);
}

function extractDimensions(text) {
  const matches = [
    ...text.matchAll(/\b\d{2,3}\s*(?:x|×)\s*\d{2,3}(?:\s*(?:x|×)\s*\d{2,3})?\s*(?:in|inch|cm|mm|")?\b/gi),
    ...text.matchAll(/\b\d{1,2}'\s*(?:x|×)\s*\d{1,2}'\b/gi),
  ].map((match) => match[0]);
  return [...new Set(matches)].slice(0, 3).join(', ') || NOT_AVAILABLE;
}

function recommendation({ brandScore, linePosition, statusTags }) {
  const high = Number.isFinite(brandScore) && brandScore >= 8;
  const medium = Number.isFinite(brandScore) && brandScore >= 6;
  const strategic = ['核心战场', '品牌旗舰', '护城河'].includes(linePosition);
  const hasSignal = statusTags.some((tag) => ['Best Seller', 'New', 'Award Winning'].includes(tag));
  if (high && strategic && hasSignal) return 'Priority Reference';
  if (medium && linePosition === '核心战场') return 'Useful Reference';
  if (Number.isFinite(brandScore) && brandScore < 6 && ['防御线', NOT_AVAILABLE].includes(linePosition)) return 'Low Priority';
  return 'Need Review';
}

function scoreForMerge(product) {
  const statusWeight = product.statusTags.includes('Unknown') ? 0 : product.statusTags.length;
  return (product.images?.length || 0) + (product.brandScore || 0) + statusWeight + (product.dataCompletenessScore || 0);
}

function strongerSignal(a = 'Unknown', b = 'Unknown') {
  const rank = { Unknown: 0, Possible: 1, Confirmed: 2 };
  return (rank[b] || 0) > (rank[a] || 0) ? b : a;
}

const rawProducts = [];
const missingLinks = [];

for (const record of workbook.records) {
  const { brandScore, brandScoreBand, brandAccessDecision } = scoreFromRecord(record);
  const price = parsePrice(record.analysis?.priceBand);
  const linePosition = normalizeLinePosition(record.analysis?.linePosition);
  const brandCategory = tidy(record.analysis?.brandCategory) || NOT_AVAILABLE;

  for (const link of record.productLineLinks || []) {
    const scraped = scrape.byUrl[link.url];
    const sourceHtml = cacheTextForUrl(link.url);
    const scrapedProducts = (scraped?.products || []).filter((product) => !badProduct(product));
    if (!scrapedProducts.length) {
      missingLinks.push({
        recordId: record.id,
        rowNumber: record.rowNumber,
        brand: record.brand,
        category: record.category,
        column: link.column,
        url: link.url,
        status: scraped?.pages?.[0]?.status || 0,
        blocked: Boolean(scraped?.pages?.some((page) => page.blocked)),
      });
    }

    for (const product of scrapedProducts) {
      const name = normalizeProductName(product.title, record.brand);
      const classed = classifyProduct(record, product, link.url);
      const sourceText = textFor(record, product, link.url);
      const detailHtml = product.productUrl && product.productUrl !== link.url ? cacheTextForUrl(product.productUrl) : '';
      const detail = extractProductDetail(record, product, link.url, sourceHtml, detailHtml, price);
      const { _pageText, ...detailPublic } = detail;
      const { statusTags, statusSignals } = detectStatus(record, product, link.url, _pageText || '');
      const lineAnalysis = record.analysis || {};
      const productItem = {
        id: hash(`${record.brand}|${name}|${product.productUrl || link.url}`),
        name,
        sourceBrand: record.brand || NOT_AVAILABLE,
        brand: record.brand || NOT_AVAILABLE,
        brandUrl: record.brandUrl || '',
        brandCategory,
        brandScore,
        brandScoreBand,
        brandAccessDecision,
        category: classed.category,
        categoryLabel: classed.categoryLabel,
        subcategory: classed.subcategory,
        categoryConfidence: classed.categoryConfidence,
        categorySource: classed.categorySource,
        sourceCategory:
          [record.englishPrimary, record.englishSecondary, record.englishTertiary, record.englishQuaternary]
            .filter(Boolean)
            .join(' / ') || NOT_AVAILABLE,
        sourceSubcategory:
          [record.chinesePrimary, record.chineseSecondary, record.chineseTertiary, record.chineseQuaternary]
            .filter(Boolean)
            .join(' / ') || NOT_AVAILABLE,
        priceLabel: detail.price,
        priceMin: detail.priceMin,
        priceMax: detail.priceMax,
        priceMid: detail.priceMid,
        priceBucket: PRICE_BUCKETS.find((item) => detail.priceMid != null && detail.priceMid >= item.min && detail.priceMid < item.max)?.id || price.priceBucket,
        linePosition,
        linePositionDetail: tidy(lineAnalysis.linePositionDetail) || NOT_AVAILABLE,
        priority: tidy(lineAnalysis.priority) || NOT_AVAILABLE,
        statusTags,
        statusSignals,
        awards: detail.awards !== NOT_AVAILABLE ? detail.awards : statusTags.includes('Award Winning') ? 'Detected from source/title keywords' : NOT_AVAILABLE,
        certifications: detail.certifications,
        launchTime: detail.launchTime,
        materials: detail.materials?.some((item) => item !== NOT_AVAILABLE) ? detail.materials : (extractMaterials(sourceText).length ? extractMaterials(sourceText) : [NOT_AVAILABLE]),
        colors: detail.colors?.some((item) => item !== NOT_AVAILABLE) ? detail.colors : (extractColors(sourceText).length ? extractColors(sourceText) : [NOT_AVAILABLE]),
        dimensions: detail.dimensions,
        width: detail.width,
        depth: detail.depth,
        height: detail.height,
        seatHeight: detail.seatHeight,
        finishes: detail.finishes?.length ? detail.finishes : [NOT_AVAILABLE],
        upholstery: detail.upholstery,
        weightCapacity: detail.weightCapacity,
        specs: detail.specs,
        downloads: detail.downloads,
        sku: detail.sku,
        shortDescription: detail.description,
        productDetail: detailPublic,
        primaryImage: product.image,
        images: [product.image],
        productUrl: product.productUrl || link.url,
        sourceUrl: link.url,
        sourceColumn: link.column,
        sourceRecordIds: [record.id],
        analysisRecordId: record.id,
        sourceRows: [record.rowNumber],
        sourceUrls: [link.url],
        extractionSource: product.source || NOT_AVAILABLE,
      };
      productItem.recommendationLevel = recommendation(productItem);
      productItem.dataCompletenessScore = completenessScore(productItem);
      productItem.dataCompletenessMax = 7;
      productItem.productDetail.dataCompletenessScore = productItem.dataCompletenessScore;
      productItem.productDetail.dataCompletenessMax = 7;
      productItem.completeness = [
        productItem.images.length > 0 ? 'Has Image' : 'Missing Image',
        productItem.priceMid != null ? 'Has Price' : 'Missing Price',
        productItem.statusTags.includes('Unknown') ? 'Status Unknown' : 'Status Tagged',
      ];
      rawProducts.push(productItem);
    }
  }
}

const byProduct = new Map();
for (const product of rawProducts) {
  const key = `${product.brand.toLowerCase()}|${product.name.toLowerCase()}|${(product.productUrl || '').split('?')[0].toLowerCase()}`;
  const existing = byProduct.get(key);
  if (!existing) {
    byProduct.set(key, product);
    continue;
  }
  existing.images = [...new Set([...existing.images, ...product.images])].slice(0, 5);
  existing.primaryImage = existing.images[0];
  existing.sourceRecordIds = [...new Set([...existing.sourceRecordIds, ...product.sourceRecordIds])];
  existing.sourceRows = [...new Set([...existing.sourceRows, ...product.sourceRows])];
  existing.sourceUrls = [...new Set([...existing.sourceUrls, ...product.sourceUrls])];
  existing.statusTags = [...new Set([...existing.statusTags.filter((tag) => tag !== 'Unknown'), ...product.statusTags.filter((tag) => tag !== 'Unknown')])];
  if (!existing.statusTags.length) existing.statusTags = ['Unknown'];
  existing.statusSignals = {
    bestSeller: strongerSignal(existing.statusSignals?.bestSeller, product.statusSignals?.bestSeller),
    new: strongerSignal(existing.statusSignals?.new, product.statusSignals?.new),
    award: strongerSignal(existing.statusSignals?.award, product.statusSignals?.award),
  };
  existing.materials = [...new Set([...existing.materials, ...product.materials].filter((item) => item !== NOT_AVAILABLE))];
  if (!existing.materials.length) existing.materials = [NOT_AVAILABLE];
  existing.colors = [...new Set([...existing.colors, ...product.colors].filter((item) => item !== NOT_AVAILABLE))];
  if (!existing.colors.length) existing.colors = [NOT_AVAILABLE];
  if (scoreForMerge(product) > scoreForMerge(existing)) {
    for (const field of ['category', 'categoryLabel', 'subcategory', 'categoryConfidence', 'categorySource', 'sourceCategory', 'sourceSubcategory', 'linePosition', 'linePositionDetail', 'priceLabel', 'priceMin', 'priceMax', 'priceMid', 'priceBucket', 'dimensions', 'width', 'depth', 'height', 'seatHeight', 'finishes', 'upholstery', 'weightCapacity', 'specs', 'downloads', 'sku', 'shortDescription', 'awards', 'certifications', 'launchTime', 'productDetail']) {
      existing[field] = product[field];
    }
  }
  existing.dataCompletenessScore = completenessScore(existing);
  existing.dataCompletenessMax = 7;
  if (existing.productDetail) {
    existing.productDetail.dataCompletenessScore = existing.dataCompletenessScore;
    existing.productDetail.dataCompletenessMax = 7;
  }
  existing.recommendationLevel = recommendation(existing);
}

const products = [...byProduct.values()].sort((a, b) => {
  const scoreA = a.brandScore ?? -1;
  const scoreB = b.brandScore ?? -1;
  return scoreB - scoreA || a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name);
});

const brands = [...new Set(products.map((product) => product.brand))].sort((a, b) => a.localeCompare(b));
const categories = CATEGORY_DEFS;
const subcategories = Object.entries(SUBCATEGORY_DEFS).flatMap(([category, values]) =>
  values.map((label) => ({ id: label, label, category }))
);
const materials = [...new Set(products.flatMap((product) => product.materials).filter((item) => item !== NOT_AVAILABLE))].sort();
const colors = [...new Set(products.flatMap((product) => product.colors).filter((item) => item !== NOT_AVAILABLE))].sort();

const records = workbook.records.map((record) => ({
  id: record.id,
  rowNumber: record.rowNumber,
  brand: record.brand,
  category: record.category,
  sourceCategory:
    [record.englishPrimary, record.englishSecondary, record.englishTertiary, record.englishQuaternary]
      .filter(Boolean)
      .join(' / ') || NOT_AVAILABLE,
  sourceSubcategory:
    [record.chinesePrimary, record.chineseSecondary, record.chineseTertiary, record.chineseQuaternary]
      .filter(Boolean)
      .join(' / ') || NOT_AVAILABLE,
  analysis: record.analysis,
  links: record.productLineLinks || [],
}));

const maxBrandScore = Math.max(...products.map((product) => product.brandScore).filter((score) => Number.isFinite(score)), 10);
const scoreScale = maxBrandScore <= 10 ? 10 : 100;
const bestSellerConfirmed = products.filter((product) => product.statusSignals?.bestSeller === 'Confirmed').length;
const bestSellerPossible = products.filter((product) => product.statusSignals?.bestSeller === 'Possible').length;
const bestSellerUnknown = products.filter((product) => product.statusSignals?.bestSeller === 'Unknown').length;

const stats = {
  generatedAt: new Date().toISOString(),
  workbookRows: workbook.records.length,
  sourceBrandCount: new Set(workbook.records.map((record) => record.brand).filter(Boolean)).size,
  brandCount: brands.length,
  productCount: products.length,
  categoryCount: categories.length,
  subcategoryCount: subcategories.length,
  linkSourceCount: workbook.linkSources.length,
  uniqueUrlCount: scrape.stats.uniqueUrlCount,
  urlsWithProducts: scrape.stats.urlsWithProducts,
  productsWithPrice: products.filter((product) => product.priceMid != null).length,
  newProducts: products.filter((product) => product.statusTags.includes('New')).length,
  bestSellers: bestSellerConfirmed,
  bestSellerConfirmed,
  bestSellerPossible,
  bestSellerUnknown,
  awardWinning: products.filter((product) => product.statusTags.includes('Award Winning')).length,
  avgDataCompleteness: products.length ? (products.reduce((sum, product) => sum + (product.dataCompletenessScore || 0), 0) / products.length).toFixed(1) : '0.0',
  missingLinkCount: missingLinks.length,
};

const appData = {
  meta: {
    notAvailable: NOT_AVAILABLE,
    categoryDefs: CATEGORY_DEFS,
    subcategoryDefs: SUBCATEGORY_DEFS,
    priceBuckets: PRICE_BUCKETS.map(({ id, label }) => ({ id, label })),
    scoreBands: SCORE_BANDS,
    scoreScale,
    linePositions: LINE_POSITIONS,
    statusTags: STATUS_TAGS,
    sourceAvailability: ['Complete', 'Has Image', 'Missing Price', 'Missing Image', 'Status Unknown'],
  },
  stats,
  brands,
  categories,
  subcategories,
  materials,
  colors,
  products,
  records,
  missingLinks,
};

fs.writeFileSync(path.join(outDir, 'app_data.json'), JSON.stringify(appData, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'app_data.js'), `window.APP_DATA = ${JSON.stringify(appData)};\n`, 'utf8');
console.log(JSON.stringify(stats, null, 2));
