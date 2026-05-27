import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const input = process.argv[2] || 'excel_clipboard_sheet1.htmlclip';
const outDir = process.argv[3] || 'data';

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

function attrValue(attrs, name) {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const match = attrs.match(re);
  return match ? htmlDecode(match[1] ?? match[2] ?? match[3] ?? '') : '';
}

function intAttr(attrs, name, fallback = 1) {
  const n = Number.parseInt(attrValue(attrs, name), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function cellText(inner) {
  return htmlDecode(
    inner
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\r/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function extractLinks(inner) {
  const links = [];
  const linkRe = /<a\b([^>]*)>/gi;
  let match;
  while ((match = linkRe.exec(inner))) {
    const href = attrValue(match[1], 'href');
    if (href) links.push(href);
  }
  return [...new Set(links)];
}

function colName(index) {
  let n = index + 1;
  let name = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

function parseTable(html) {
  const tableMatch = html.match(/<table[\s\S]*?<\/table>/i);
  if (!tableMatch) throw new Error('No table found in clipboard HTML.');

  const rows = [];
  const rowSpans = new Map();
  const trRe = /<tr\b[^>]*>[\s\S]*?<\/tr>/gi;
  let trMatch;
  while ((trMatch = trRe.exec(tableMatch[0]))) {
    const tr = trMatch[0];
    const row = [];
    let col = 0;

    const occupyFromRowSpan = () => {
      while (rowSpans.has(col)) {
        const span = rowSpans.get(col);
        row[col] = { ...span.cell, fromMerge: true };
        span.remaining -= 1;
        if (span.remaining <= 0) rowSpans.delete(col);
        else rowSpans.set(col, span);
        col += 1;
      }
    };

    const cellRe = /<(td|th)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
    let cellMatch;
    while ((cellMatch = cellRe.exec(tr))) {
      occupyFromRowSpan();
      const attrs = cellMatch[2] || '';
      const inner = cellMatch[3] || '';
      const colspan = intAttr(attrs, 'colspan', 1);
      const rowspan = intAttr(attrs, 'rowspan', 1);
      const cell = {
        text: cellText(inner),
        links: extractLinks(inner),
        html: inner,
      };

      for (let c = 0; c < colspan; c += 1) {
        row[col + c] = c === 0 ? cell : { text: '', links: [], mergedAcross: true };
      }

      if (rowspan > 1) {
        for (let c = 0; c < colspan; c += 1) {
          rowSpans.set(col + c, {
            remaining: rowspan - 1,
            cell: c === 0 ? cell : { text: '', links: [], mergedAcross: true },
          });
        }
      }
      col += colspan;
    }
    occupyFromRowSpan();
    rows.push(row);
  }
  return rows;
}

function normalizeHeader(text) {
  return (text || '').replace(/\s+/g, '').replace(/[()"“”]/g, '');
}

function firstNonEmptyLink(cell) {
  return cell?.links?.find((link) => /^https?:\/\//i.test(link)) || '';
}

function allHttpLinks(cell) {
  return (cell?.links || []).filter((link) => /^https?:\/\//i.test(link));
}

function value(cell) {
  return cell?.text || '';
}

function buildRecords(rows) {
  const headerIndex = rows.findIndex((row) => row.some((cell) => normalizeHeader(cell?.text) === '品牌名'));
  if (headerIndex < 0) throw new Error('Could not find the header row containing 品牌名.');

  const headers = rows[headerIndex].map((cell, i) => ({
    index: i,
    letter: colName(i),
    text: value(cell),
    normalized: normalizeHeader(value(cell)),
  }));

  const records = [];
  const linkSources = [];
  let currentBrand = '';
  let currentBrandUrl = '';
  let currentEnglishPrimary = '';
  let currentChinesePrimary = '';

  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (!row || row.every((cell) => !value(cell) && !cell?.links?.length)) continue;

    const brand = value(row[0]) || currentBrand;
    const brandUrl = firstNonEmptyLink(row[1]) || (/^https?:\/\//i.test(value(row[1])) ? value(row[1]) : '') || currentBrandUrl;
    if (value(row[0])) currentBrand = value(row[0]);
    if (brandUrl) currentBrandUrl = brandUrl;

    const englishPrimary = value(row[3]) || currentEnglishPrimary;
    if (value(row[3])) currentEnglishPrimary = value(row[3]);

    const chinesePrimary = value(row[9]) || currentChinesePrimary;
    if (value(row[9])) currentChinesePrimary = value(row[9]);

    const englishSecondary = value(row[5]);
    const englishTertiary = value(row[6]);
    const englishQuaternary = value(row[7]);
    const aiSegment = value(row[8]);
    const chineseSecondary = value(row[10]);
    const chineseTertiary = value(row[11]);
    const chineseQuaternary = value(row[12]);

    const fLinks = allHttpLinks(row[5]);
    const gLinks = allHttpLinks(row[6]);
    const productLineLinks = [
      ...fLinks.map((url) => ({ column: 'F', url })),
      ...gLinks.map((url) => ({ column: 'G', url })),
    ];

    const analysis = {
      priceBand: value(row[13]),
      linePosition: value(row[14]),
      linePositionDetail: value(row[15]),
      resourceInvestment: value(row[16]),
      resourceInvestmentReason: value(row[17]),
      priority: value(row[18]),
      trustSignals: value(row[19]),
      successFactors: value(row[20]),
      painPointFit: value(row[21]),
      painPointFitUpdated: value(row[22]),
      overallEvaluation: value(row[23]),
      valueScore: value(row[24]),
    };

    const hasUsefulContent =
      brand ||
      englishPrimary ||
      englishSecondary ||
      englishTertiary ||
      chineseSecondary ||
      productLineLinks.length ||
      Object.values(analysis).some(Boolean);

    if (!hasUsefulContent) continue;

    const rowId = crypto
      .createHash('sha1')
      .update([r, brand, englishPrimary, englishSecondary, englishTertiary, productLineLinks.map((l) => l.url).join('|')].join('\t'))
      .digest('hex')
      .slice(0, 12);

    const record = {
      id: rowId,
      rowNumber: r + 1,
      brand,
      brandUrl,
      englishPrimary,
      englishSecondary,
      englishTertiary,
      englishQuaternary,
      aiSegment,
      chinesePrimary,
      chineseSecondary,
      chineseTertiary,
      chineseQuaternary,
      category:
        aiSegment ||
        chineseQuaternary ||
        chineseTertiary ||
        chineseSecondary ||
        englishQuaternary ||
        englishTertiary ||
        englishSecondary ||
        englishPrimary,
      analysis,
      productLineLinks,
      products: [],
    };
    records.push(record);

    for (const link of productLineLinks) {
      linkSources.push({
        recordId: rowId,
        rowNumber: r + 1,
        brand,
        category: record.category,
        englishPrimary,
        englishSecondary,
        englishTertiary,
        chinesePrimary,
        chineseSecondary,
        chineseTertiary,
        column: link.column,
        url: link.url,
      });
    }
  }

  return { headerIndex, headers, records, linkSources };
}

fs.mkdirSync(outDir, { recursive: true });
const html = fs.readFileSync(input, 'utf8');
const rows = parseTable(html);
const parsed = buildRecords(rows);

const workbook = {
  source: input,
  generatedAt: new Date().toISOString(),
  rowCount: rows.length,
  ...parsed,
};

fs.writeFileSync(path.join(outDir, 'workbook.json'), JSON.stringify(workbook, null, 2), 'utf8');
fs.writeFileSync(path.join(outDir, 'link_sources.json'), JSON.stringify(parsed.linkSources, null, 2), 'utf8');

const stats = {
  rowCount: rows.length,
  headerIndex: parsed.headerIndex,
  recordCount: parsed.records.length,
  linkSourceCount: parsed.linkSources.length,
  fLinkCount: parsed.linkSources.filter((item) => item.column === 'F').length,
  gLinkCount: parsed.linkSources.filter((item) => item.column === 'G').length,
  brandCount: new Set(parsed.records.map((item) => item.brand).filter(Boolean)).size,
  categoryCount: new Set(parsed.records.map((item) => item.category).filter(Boolean)).size,
  brands: [...new Set(parsed.records.map((item) => item.brand).filter(Boolean))].sort(),
};
fs.writeFileSync(path.join(outDir, 'parse_stats.json'), JSON.stringify(stats, null, 2), 'utf8');

console.log(JSON.stringify(stats, null, 2));
