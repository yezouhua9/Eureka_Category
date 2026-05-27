const DATA = window.APP_DATA;
const NA = DATA.meta.notAvailable;
const SCORE_SCALE = DATA.meta.scoreScale || 10;

const PRICE_BUCKETS = [
  { id: 'under_200', label: 'Under $200', min: 0, max: 200 },
  { id: '200_500', label: '$200-$500', min: 200, max: 500 },
  { id: '500_1000', label: '$500-$1,000', min: 500, max: 1000 },
  { id: '1000_2000', label: '$1,000-$2,000', min: 1000, max: 2000 },
  { id: '2000_5000', label: '$2,000-$5,000', min: 2000, max: 5000 },
  { id: '5000_plus', label: '$5,000+', min: 5000, max: Number.POSITIVE_INFINITY },
];

const state = {
  view: 'gallery',
  sort: 'score_desc',
  density: 'large',
  visibleLimit: 72,
  search: '',
  groupSearch: {},
  filters: {
    category: new Set(),
    subcategory: new Set(),
    brand: new Set(),
    brandScore: new Set(),
    price: new Set(),
    linePosition: new Set(),
    status: new Set(),
    material: new Set(),
    color: new Set(),
    availability: new Set(),
  },
  categoryOpen: new Set(['Seating']),
  compare: new Set(),
  modalProductId: null,
  modalProductIndex: 0,
  modalImageIndex: 0,
  currentProductIds: [],
  viewerProductIndex: 0,
  viewerImageIndex: 0,
  viewerInfoExpanded: false,
  viewerTouch: null,
  showMissing: false,
};

const els = {
  sidebarToggle: document.getElementById('sidebarToggle'),
  resetFilters: document.getElementById('resetFilters'),
  globalSearch: document.getElementById('globalSearch'),
  filterGroups: document.getElementById('filterGroups'),
  sortSelect: document.getElementById('sortSelect'),
  densityControl: document.getElementById('densityControl'),
  densitySelect: document.getElementById('densitySelect'),
  viewButtons: [...document.querySelectorAll('[data-view-target]')],
  summaryMetrics: document.getElementById('summaryMetrics'),
  resultCount: document.getElementById('resultCount'),
  insightList: document.getElementById('insightList'),
  galleryView: document.getElementById('galleryView'),
  pureView: document.getElementById('pureView'),
  compactView: document.getElementById('compactView'),
  decisionView: document.getElementById('decisionView'),
  loadMore: document.getElementById('loadMore'),
  missingToggle: document.getElementById('missingToggle'),
  missingPanel: document.getElementById('missingPanel'),
  missingList: document.getElementById('missingList'),
  compareBar: document.getElementById('compareBar'),
  compareCount: document.getElementById('compareCount'),
  clearCompare: document.getElementById('clearCompare'),
  openCompare: document.getElementById('openCompare'),
  compareDrawer: document.getElementById('compareDrawer'),
  compareTable: document.getElementById('compareTable'),
  modal: document.getElementById('productModal'),
  imageStage: document.querySelector('.image-stage'),
  modalImage: document.getElementById('modalImage'),
  modalThumbs: document.getElementById('modalThumbs'),
  modalCounter: document.getElementById('modalCounter'),
  prevImage: document.getElementById('prevImage'),
  nextImage: document.getElementById('nextImage'),
  modalBasic: document.getElementById('modalBasic'),
  modalAnalysis: document.getElementById('modalAnalysis'),
  imageViewer: document.getElementById('imageViewer'),
  viewerStage: document.querySelector('.viewer-stage'),
  viewerImage: document.getElementById('viewerImage'),
  viewerCounter: document.getElementById('viewerCounter'),
  viewerInfo: document.getElementById('viewerInfo'),
  viewerInfoToggle: document.getElementById('viewerInfoToggle'),
  viewerThumbs: document.getElementById('viewerThumbs'),
  viewerPrev: document.getElementById('viewerPrev'),
  viewerNext: document.getElementById('viewerNext'),
  viewerDetails: document.getElementById('viewerDetails'),
  viewerSource: document.getElementById('viewerSource'),
  closeViewer: document.getElementById('closeViewer'),
};

const productById = new Map(DATA.products.map((product) => [product.id, product]));
const recordById = new Map(DATA.records.map((record) => [record.id, record]));
const subcategoryById = new Map(DATA.subcategories.map((item) => [item.id, item]));
const subcategoriesByCategory = DATA.subcategories.reduce((map, item) => {
  if (!map.has(item.category)) map.set(item.category, []);
  map.get(item.category).push(item);
  return map;
}, new Map());

const FILTER_CONFIG = [
  { key: 'brand', title: 'Brand / 品牌', search: true, open: true, options: DATA.brands.map((brand) => ({ id: brand, label: brand })) },
  { key: 'brandScore', title: 'Brand Score / 品牌评分', search: false, open: false, options: DATA.meta.scoreBands.map((item) => ({ id: item.id, label: item.label })) },
  { key: 'price', title: 'Price Range / 价格区间', search: false, open: false, options: PRICE_BUCKETS.map((item) => ({ id: item.id, label: item.label })) },
  { key: 'linePosition', title: 'Product Line Position / 品线地位', search: false, open: false, options: [...DATA.meta.linePositions, NA].map((item) => ({ id: item, label: item })) },
  { key: 'status', title: 'Product Status / 产品状态', search: false, open: false, options: DATA.meta.statusTags.map((item) => ({ id: item, label: item })) },
  { key: 'material', title: 'Material / 材质', search: true, open: false, options: DATA.materials.map((item) => ({ id: item, label: item })) },
  { key: 'color', title: 'Color / 颜色', search: true, open: false, options: DATA.colors.map((item) => ({ id: item, label: item })) },
  { key: 'availability', title: 'Source Availability / 数据完整度', search: false, open: false, options: DATA.meta.sourceAvailability.map((item) => ({ id: item, label: item })) },
];

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function fmt(value) {
  return new Intl.NumberFormat('zh-CN').format(value || 0);
}

function display(value) {
  if (value == null) return NA;
  if (Array.isArray(value)) {
    const values = value.filter((item) => item && item !== NA);
    return values.length ? values.join(', ') : NA;
  }
  const text = String(value).trim();
  return text || NA;
}

function statusPillClass(tag) {
  if (tag === 'New') return 'blue';
  if (tag === 'Best Seller') return 'amber';
  if (tag === 'Award Winning') return 'violet';
  if (tag === 'Unknown') return 'rose';
  return '';
}

function recommendationRank(level) {
  return { 'Priority Reference': 4, 'Useful Reference': 3, 'Need Review': 2, 'Low Priority': 1 }[level] || 0;
}

function productSearchBlob(product) {
  return [
    product.name,
    product.brand,
    product.category,
    product.subcategory,
    product.sourceCategory,
    product.sourceSubcategory,
    product.productUrl,
    product.sourceUrl,
    product.priceLabel,
    product.linePosition,
    product.recommendationLevel,
    display(product.materials),
    display(product.colors),
    product.statusTags.join(' '),
  ].join(' ').toLowerCase();
}

function productAvailability(product) {
  const values = [];
  if (product.images?.length) values.push('Has Image');
  else values.push('Missing Image');
  if (product.priceMid == null) values.push('Missing Price');
  if (product.statusTags.includes('Unknown')) values.push('Status Unknown');
  if (product.images?.length && product.priceMid != null && !product.statusTags.includes('Unknown')) values.push('Complete');
  return values;
}

function intersectsPrice(product, bucketId) {
  const bucket = PRICE_BUCKETS.find((item) => item.id === bucketId);
  if (!bucket || product.priceMin == null || product.priceMax == null) return false;
  return product.priceMax >= bucket.min && product.priceMin < bucket.max;
}

function matchesSet(set, predicate) {
  if (!set.size) return true;
  return [...set].some(predicate);
}

function filteredProducts() {
  const q = state.search.trim().toLowerCase();
  return DATA.products.filter((product) => {
    if (q && !productSearchBlob(product).includes(q)) return false;
    if (!matchesSet(state.filters.category, (value) => product.category === value)) return false;
    if (!matchesSet(state.filters.subcategory, (value) => product.subcategory === value)) return false;
    if (!matchesSet(state.filters.brand, (value) => product.brand === value)) return false;
    if (!matchesSet(state.filters.brandScore, (value) => product.brandScoreBand === value)) return false;
    if (!matchesSet(state.filters.price, (value) => intersectsPrice(product, value))) return false;
    if (!matchesSet(state.filters.linePosition, (value) => product.linePosition === value)) return false;
    if (!matchesSet(state.filters.status, (value) => product.statusTags.includes(value))) return false;
    if (!matchesSet(state.filters.material, (value) => product.materials.includes(value))) return false;
    if (!matchesSet(state.filters.color, (value) => product.colors.includes(value))) return false;
    if (!matchesSet(state.filters.availability, (value) => productAvailability(product).includes(value))) return false;
    return true;
  });
}

function sortedProducts(products) {
  return [...products].sort((a, b) => {
    if (state.sort === 'priority') return recommendationRank(b.recommendationLevel) - recommendationRank(a.recommendationLevel) || (b.brandScore ?? -1) - (a.brandScore ?? -1);
    if (state.sort === 'name_asc') return a.name.localeCompare(b.name);
    if (state.sort === 'price_asc') return (a.priceMid ?? Number.POSITIVE_INFINITY) - (b.priceMid ?? Number.POSITIVE_INFINITY);
    if (state.sort === 'price_desc') return (b.priceMid ?? -1) - (a.priceMid ?? -1);
    return (b.brandScore ?? -1) - (a.brandScore ?? -1) || recommendationRank(b.recommendationLevel) - recommendationRank(a.recommendationLevel);
  });
}

function countForOption(key, optionId) {
  return DATA.products.reduce((sum, product) => {
    if (key === 'category') return sum + (product.category === optionId ? 1 : 0);
    if (key === 'subcategory') return sum + (product.subcategory === optionId ? 1 : 0);
    if (key === 'brand') return sum + (product.brand === optionId ? 1 : 0);
    if (key === 'brandScore') return sum + (product.brandScoreBand === optionId ? 1 : 0);
    if (key === 'price') return sum + (intersectsPrice(product, optionId) ? 1 : 0);
    if (key === 'linePosition') return sum + (product.linePosition === optionId ? 1 : 0);
    if (key === 'status') return sum + (product.statusTags.includes(optionId) ? 1 : 0);
    if (key === 'material') return sum + (product.materials.includes(optionId) ? 1 : 0);
    if (key === 'color') return sum + (product.colors.includes(optionId) ? 1 : 0);
    if (key === 'availability') return sum + (productAvailability(product).includes(optionId) ? 1 : 0);
    return sum;
  }, 0);
}

function renderCategoryTree() {
  const totalSelected = state.filters.category.size + state.filters.subcategory.size;
  const rows = DATA.categories.map((category) => {
    const subs = subcategoriesByCategory.get(category.id) || [];
    const open = state.categoryOpen.has(category.id) || state.filters.category.has(category.id) || subs.some((sub) => state.filters.subcategory.has(sub.id));
    const categoryCount = countForOption('category', category.id);
    const childRows = subs.map((sub) => {
      const count = countForOption('subcategory', sub.id);
      const checked = state.filters.subcategory.has(sub.id);
      return `<label class="tree-sub ${count === 0 ? 'disabled' : ''}">
        <input type="checkbox" data-filter="subcategory" value="${escapeHtml(sub.id)}" ${checked ? 'checked' : ''} ${count === 0 ? 'disabled' : ''} />
        <span>${escapeHtml(sub.label)}</span>
        <small>${fmt(count)}</small>
      </label>`;
    }).join('');
    return `<div class="tree-category ${open ? 'open' : ''}">
      <div class="tree-category-row">
        <button class="tree-toggle" data-category-toggle="${escapeHtml(category.id)}" type="button">${open ? '▾' : '▸'}</button>
        <input type="checkbox" data-filter="category" value="${escapeHtml(category.id)}" ${state.filters.category.has(category.id) ? 'checked' : ''} />
        <button class="tree-name" data-category-toggle="${escapeHtml(category.id)}" type="button">${escapeHtml(category.label)}</button>
        <small>${fmt(categoryCount)}</small>
      </div>
      <div class="tree-children">${childRows}</div>
    </div>`;
  }).join('');
  return `<details class="filter-group" open>
    <summary><span>Category / 品类</span><span class="filter-count">${totalSelected}</span></summary>
    <div class="filter-body category-tree">${rows}</div>
  </details>`;
}

function renderFilters() {
  const standardGroups = FILTER_CONFIG.map((group) => {
    const query = (state.groupSearch[group.key] || '').toLowerCase();
    const selectedCount = state.filters[group.key].size;
    const options = group.options
      .filter((option) => !query || option.label.toLowerCase().includes(query))
      .map((option) => {
        const count = countForOption(group.key, option.id);
        return `<label class="filter-option ${count === 0 ? 'disabled' : ''}">
          <input type="checkbox" data-filter="${group.key}" value="${escapeHtml(option.id)}" ${state.filters[group.key].has(option.id) ? 'checked' : ''} ${count === 0 ? 'disabled' : ''} />
          <span>${escapeHtml(option.label)}</span>
          <small>${fmt(count)}</small>
        </label>`;
      })
      .join('');
    return `<details class="filter-group" ${group.open ? 'open' : ''}>
      <summary><span>${escapeHtml(group.title)}</span><span class="filter-count">${selectedCount}</span></summary>
      <div class="filter-body">
        ${group.search ? `<input class="group-search" data-group-search="${group.key}" type="search" value="${escapeHtml(state.groupSearch[group.key] || '')}" placeholder="搜索" />` : ''}
        <div class="filter-options">${options || '<div class="muted">无匹配项</div>'}</div>
      </div>
    </details>`;
  }).join('');
  els.filterGroups.innerHTML = renderCategoryTree() + standardGroups;
}

function metric(label, value, hint = '') {
  return `<article class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong><span>${escapeHtml(hint)}</span></article>`;
}

function averageScore(products) {
  const scores = products.map((item) => item.brandScore).filter((score) => Number.isFinite(score));
  if (!scores.length) return NA;
  return `${(scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(1)} / ${SCORE_SCALE}`;
}

function selectedCategoryLabel() {
  if (state.filters.subcategory.size === 1) return [...state.filters.subcategory][0];
  if (state.filters.category.size === 1) {
    const id = [...state.filters.category][0];
    return DATA.categories.find((item) => item.id === id)?.label || id;
  }
  if (state.filters.category.size > 1) return `${state.filters.category.size} categories`;
  return 'All';
}

function renderSummary(products) {
  const brands = new Set(products.map((item) => item.brand));
  const bestConfirmed = products.filter((item) => item.statusSignals?.bestSeller === 'Confirmed').length;
  const bestPossible = products.filter((item) => item.statusSignals?.bestSeller === 'Possible').length;
  const bestUnknown = products.filter((item) => item.statusSignals?.bestSeller === 'Unknown').length;
  els.summaryMetrics.innerHTML = [
    metric('Total Brands / 品牌数量', brands.size, `source ${DATA.stats.sourceBrandCount}`),
    metric('Total Products / 产品数量', fmt(products.length), `all ${fmt(DATA.stats.productCount)}`),
    metric('Selected Category / 当前品类', selectedCategoryLabel()),
    metric('Avg Brand Score / 平均品牌评分', averageScore(products)),
    metric('Products with Price / 有价格产品', fmt(products.filter((item) => item.priceMid != null).length)),
    metric('New Products / 新品', fmt(products.filter((item) => item.statusTags.includes('New')).length)),
    metric('Best Sellers / 热销品', `${fmt(bestConfirmed)} confirmed`, `${fmt(bestPossible)} possible / ${fmt(bestUnknown)} unknown`),
    metric('Award Winning / 获奖产品', fmt(products.filter((item) => item.statusTags.includes('Award Winning')).length)),
  ].join('');
}

function topEntries(products, getter, limit = 4) {
  const map = new Map();
  products.forEach((product) => {
    const value = getter(product);
    if (!value || value === NA || value === 'unknown') return;
    map.set(value, (map.get(value) || 0) + 1);
  });
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}

function renderInsights(products) {
  const brands = new Set(products.map((item) => item.brand));
  const topBrands = topEntries(products, (item) => item.brand);
  const topPrice = topEntries(products, (item) => PRICE_BUCKETS.find((bucket) => bucket.id === item.priceBucket)?.label, 1)[0];
  const topColors = topEntries(products.flatMap((p) => p.colors.map((color) => ({ color }))), (item) => item.color);
  const topMaterials = topEntries(products.flatMap((p) => p.materials.map((material) => ({ material }))), (item) => item.material);
  const newCount = products.filter((p) => p.statusTags.includes('New')).length;
  const bestConfirmed = products.filter((p) => p.statusSignals?.bestSeller === 'Confirmed').length;
  const bestPossible = products.filter((p) => p.statusSignals?.bestSeller === 'Possible').length;
  const award = products.filter((p) => p.statusTags.includes('Award Winning')).length;
  const priority = products.filter((p) => p.recommendationLevel === 'Priority Reference').length;
  const useful = products.filter((p) => p.recommendationLevel === 'Useful Reference').length;
  const bullets = [
    `当前筛选下共有 ${fmt(brands.size)} 个品牌、${fmt(products.length)} 个产品。`,
    topBrands.length ? `主要参考品牌：${topBrands.map(([brand, count]) => `${brand} (${fmt(count)})`).join('、')}。` : '主要参考品牌：Not available。',
    topPrice ? `最常见价格带：${topPrice[0]} (${fmt(topPrice[1])} 个产品)。` : '最常见价格带：Not available。',
    topColors.length ? `常见颜色：${topColors.map(([name]) => name).join('、')}。` : '常见颜色：Not available。',
    topMaterials.length ? `常见材质：${topMaterials.map(([name]) => name).join('、')}。` : '常见材质：Not available。',
    `新品 ${fmt(newCount)} 个，热销 confirmed ${fmt(bestConfirmed)} / possible ${fmt(bestPossible)}，获奖 ${fmt(award)} 个。`,
    priority || useful
      ? `初步建议：优先看 ${fmt(priority)} 个 Priority Reference，并把 ${fmt(useful)} 个 Useful Reference 作为补充样本。`
      : '初步建议：当前筛选信息不足，建议先缩小到明确品类或高评分品牌。',
  ];
  els.insightList.innerHTML = bullets.map((text) => `<li>${escapeHtml(text)}</li>`).join('');
  els.resultCount.textContent = `${fmt(products.length)} products`;
}

function productPills(product, compact = false) {
  const tags = [
    `<span class="pill">${escapeHtml(product.linePosition)}</span>`,
    ...product.statusTags.slice(0, compact ? 2 : 3).map((tag) => `<span class="pill ${statusPillClass(tag)}">${escapeHtml(tag)}</span>`),
  ];
  return `<div class="pill-row">${tags.join('')}</div>`;
}

function compareButton(product) {
  const selected = state.compare.has(product.id);
  return `<button class="hover-action" data-compare="${escapeHtml(product.id)}" type="button">${selected ? 'Remove' : 'Add to Compare'}</button>`;
}

function imageTag(product, className = '') {
  return `<img class="${className}" src="${escapeHtml(product.primaryImage)}" alt="${escapeHtml(product.name)}" loading="lazy" referrerpolicy="no-referrer" />`;
}

function productCard(product) {
  return `<article class="product-card">
    <div class="product-media">
      <button class="product-image-button" data-open-product="${escapeHtml(product.id)}" type="button" title="View Details">
        ${imageTag(product)}
      </button>
      <div class="card-hover">
        <button class="hover-action" data-open-product="${escapeHtml(product.id)}" type="button">View Details</button>
        <a class="hover-action" href="${escapeHtml(product.productUrl || product.sourceUrl)}" target="_blank" rel="noreferrer">Open Source</a>
        ${compareButton(product)}
      </div>
    </div>
    <div class="product-info">
      <div class="card-topline"><strong>${escapeHtml(product.brand)}</strong><span>${escapeHtml(product.priceLabel)}</span></div>
      <h4 class="product-name">${escapeHtml(product.name)}</h4>
      <div class="product-meta">${escapeHtml(product.subcategory)}</div>
      ${productPills(product)}
      <a class="source-link" href="${escapeHtml(product.productUrl || product.sourceUrl)}" target="_blank" rel="noreferrer">Source link</a>
    </div>
  </article>`;
}

function renderGallery(products) {
  const visible = products.slice(0, state.visibleLimit);
  els.galleryView.innerHTML = visible.map(productCard).join('') || '<div class="empty">没有匹配产品。</div>';
}

function renderPure(products) {
  const visible = products.slice(0, state.visibleLimit);
  els.pureView.dataset.density = state.density;
  els.pureView.innerHTML = visible.map((product) => `<button class="pure-tile" data-open-viewer="${escapeHtml(product.id)}" type="button">
    ${imageTag(product)}
    <span class="pure-overlay"><strong>${escapeHtml(product.brand)}</strong><span>${escapeHtml(product.name)}</span><span>${escapeHtml(product.priceLabel)} · ${escapeHtml(product.subcategory)}</span></span>
  </button>`).join('') || '<div class="empty">没有匹配产品。</div>';
}

function linkButton(url) {
  return `<a class="source-link" href="${escapeHtml(url)}" target="_blank" rel="noreferrer">Open</a>`;
}

function renderCompact(products) {
  const visible = products.slice(0, state.visibleLimit);
  els.compactView.innerHTML = `<table>
    <thead><tr><th>Product</th><th>Brand</th><th>Subcategory</th><th>Price</th><th>Line Position</th><th>Brand Score</th><th>Status</th><th>Completeness</th><th>Link</th><th>Compare</th></tr></thead>
    <tbody>${visible.map((p) => `<tr>
      <td><button class="compact-product plain-cell" data-open-product="${escapeHtml(p.id)}" type="button">${imageTag(p, 'compact-thumb')}<span>${escapeHtml(p.name)}</span></button></td>
      <td><strong>${escapeHtml(p.brand)}</strong></td>
      <td>${escapeHtml(p.subcategory)}</td>
      <td><strong>${escapeHtml(p.priceLabel)}</strong></td>
      <td>${escapeHtml(p.linePosition)}</td>
      <td>${p.brandScore == null ? NA : `${p.brandScore} / ${SCORE_SCALE}`}</td>
      <td>${productPills(p, true)}</td>
      <td>${p.dataCompletenessScore || 0} / ${p.dataCompletenessMax || 7}</td>
      <td>${linkButton(p.productUrl || p.sourceUrl)}</td>
      <td><button class="outline-button" data-compare="${escapeHtml(p.id)}" type="button">${state.compare.has(p.id) ? 'Remove' : 'Add'}</button></td>
    </tr>`).join('')}</tbody>
  </table>`;
}

function yesNo(product, tag) {
  return product.statusTags.includes(tag) ? 'Yes' : 'No';
}

function renderDecision(products) {
  const visible = products.slice(0, state.visibleLimit);
  els.decisionView.innerHTML = `<table>
    <thead><tr><th>Brand Score</th><th>Brand</th><th>Subcategory</th><th>Price Range</th><th>Line Position</th><th>Status Tags</th><th>Reference Level</th><th>Product</th><th>Notes</th></tr></thead>
    <tbody>${visible.map((p) => `<tr>
      <td><strong>${p.brandScore == null ? NA : `${p.brandScore} / ${SCORE_SCALE}`}</strong></td>
      <td><strong>${escapeHtml(p.brand)}</strong></td>
      <td>${escapeHtml(p.subcategory)}</td>
      <td><strong>${escapeHtml(p.priceLabel)}</strong></td>
      <td>${escapeHtml(p.linePosition)}</td>
      <td>${productPills(p, true)}</td>
      <td><span class="pill ${p.recommendationLevel === 'Priority Reference' ? 'blue' : p.recommendationLevel === 'Useful Reference' ? '' : p.recommendationLevel === 'Low Priority' ? 'rose' : 'amber'}">${escapeHtml(p.recommendationLevel)}</span></td>
      <td><button class="plain-link muted-product" data-open-product="${escapeHtml(p.id)}" type="button">${escapeHtml(p.name)}</button></td>
      <td><button class="outline-button" data-open-product="${escapeHtml(p.id)}" type="button">Details</button></td>
    </tr>`).join('')}</tbody>
  </table>`;
}

function renderProducts(products) {
  const sorted = sortedProducts(products);
  state.currentProductIds = sorted.map((product) => product.id);
  els.loadMore.hidden = state.visibleLimit >= sorted.length;
  els.galleryView.classList.toggle('hidden', state.view !== 'gallery');
  els.pureView.classList.toggle('hidden', state.view !== 'pure');
  els.compactView.classList.toggle('hidden', state.view !== 'compact');
  els.decisionView.classList.toggle('hidden', state.view !== 'decision');
  els.densityControl.hidden = state.view !== 'pure';
  if (state.view === 'gallery') renderGallery(sorted);
  if (state.view === 'pure') renderPure(sorted);
  if (state.view === 'compact') renderCompact(sorted);
  if (state.view === 'decision') renderDecision(sorted);
}

function renderMissing(products) {
  if (!state.showMissing) {
    els.missingPanel.classList.add('hidden');
    return;
  }
  const allowedBrands = new Set(products.map((p) => p.brand));
  const rows = DATA.missingLinks.filter((link) => allowedBrands.has(link.brand)).slice(0, 180);
  els.missingPanel.classList.remove('hidden');
  els.missingList.innerHTML = rows.map((link) => `<div class="missing-item">
    <span class="pill ${link.blocked ? 'rose' : 'amber'}">${escapeHtml(link.column)}</span>
    <a href="${escapeHtml(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(link.brand)} / ${escapeHtml(link.category)} / ${escapeHtml(link.url)}</a>
    <span class="pill ${link.blocked ? 'rose' : 'amber'}">${link.blocked ? '受限' : `HTTP ${link.status || 0}`}</span>
  </div>`).join('') || '<div class="empty">当前筛选没有缺口链接。</div>';
}

function renderCompareBar() {
  els.compareBar.classList.toggle('hidden', state.compare.size === 0);
  els.compareCount.textContent = `${state.compare.size} / 4 selected`;
}

function render() {
  const products = filteredProducts();
  renderSummary(products);
  renderInsights(products);
  renderProducts(products);
  renderMissing(products);
  renderCompareBar();
}

function setSidebar(open) {
  document.body.classList.toggle('sidebar-open', open);
  document.body.classList.toggle('sidebar-collapsed', !open);
  els.sidebarToggle.setAttribute('aria-expanded', String(open));
}

function resetAll() {
  Object.values(state.filters).forEach((set) => set.clear());
  state.search = '';
  state.visibleLimit = 72;
  els.globalSearch.value = '';
  renderFilters();
  render();
}

function toggleCompare(id) {
  if (state.compare.has(id)) state.compare.delete(id);
  else if (state.compare.size < 4) state.compare.add(id);
  render();
}

function field(label, value) {
  return `<div class="field"><span>${escapeHtml(label)}</span><strong>${escapeHtml(display(value))}</strong></div>`;
}

function recordAnalysis(product) {
  const record = recordById.get(product.analysisRecordId);
  const a = record?.analysis || {};
  return {
    targetUser: a.targetUser || NA,
    useScenario: a.usageScenario || NA,
    designLanguage: a.designStyle || NA,
    styleJudgement: a.styleMatch || NA,
    pricePositioning: a.pricePositioning || product.priceLabel || NA,
    productOpportunity: a.opportunity || NA,
    riskPoint: a.risk || NA,
    eurekaFit: a.overallEvaluation || NA,
    recommendedAction: `${product.recommendationLevel}${product.priority !== NA ? ` / ${product.priority}` : ''}`,
    resourceInvestment: a.resourceInvestment || NA,
    resourceInvestmentReason: a.resourceInvestmentReason || NA,
    trustSignals: a.trustSignals || NA,
    coreBarrier: a.successFactors || NA,
  };
}

function currentModalProduct() {
  return productById.get(state.modalProductId);
}

function renderModal(product) {
  const images = product.images?.length ? product.images : [product.primaryImage];
  state.modalImageIndex = Math.min(state.modalImageIndex, images.length - 1);
  setModalImage(images[state.modalImageIndex], product.name);
  els.modalThumbs.innerHTML = images.map((src, index) => `<button class="modal-thumb ${index === state.modalImageIndex ? 'active' : ''}" data-modal-image="${index}" type="button"><img src="${escapeHtml(src)}" alt="" referrerpolicy="no-referrer" /></button>`).join('');
  els.prevImage.hidden = state.currentProductIds.length < 2;
  els.nextImage.hidden = state.currentProductIds.length < 2;
  const currentIndex = Math.max(0, state.currentProductIds.indexOf(product.id));
  els.modalCounter.textContent = `${fmt(currentIndex + 1)} / ${fmt(state.currentProductIds.length || 1)} products in current filter`;
  els.modalBasic.innerHTML = `<div class="modal-title-row"><div><p>${escapeHtml(product.brand)} · ${escapeHtml(product.priceLabel)}</p><h3>${escapeHtml(product.name)}</h3></div><button class="outline-button" data-refresh-product="${escapeHtml(product.id)}" type="button">Refresh Product Details / 补抓产品参数</button></div>
    <div class="refresh-status" data-refresh-status="${escapeHtml(product.id)}"></div>
    <div class="field-grid">
    ${field('Product Name / 产品名称', product.name)}
    ${field('Brand / 品牌', product.brand)}
    ${field('Category / 大品类', product.categoryLabel)}
    ${field('Subcategory / 细分品类', product.subcategory)}
    ${field('Category Confidence / 分类可信度', `${product.categoryConfidence || 'Low'} · ${product.categorySource || 'unknown'}`)}
    ${field('Price / 价格', product.priceLabel)}
    ${field('Product Line Position / 品线地位', product.linePosition)}
    ${field('Status Tags / 产品状态标签', product.statusTags.join(', '))}
    ${field('Source URL / 原始链接', product.productUrl || product.sourceUrl)}
    ${field('Awards / 获奖记录', product.awards)}
    ${field('Certifications / 认证', product.certifications)}
    ${field('Launch Time / 上线时间', product.launchTime)}
    ${field('Materials / 材质', product.materials)}
    ${field('Colors / 颜色', product.colors)}
    ${field('Finishes / 饰面', product.finishes)}
    ${field('Dimensions / 尺寸', product.dimensions)}
    ${field('Width / Depth / Height', [product.width, product.depth, product.height].filter((item) => item && item !== NA).join(' x ') || NA)}
    ${field('Seat Height / 座高', product.seatHeight)}
    ${field('Weight Capacity / 承重', product.weightCapacity)}
    ${field('Data Completeness / 数据完整度', `${product.dataCompletenessScore || 0} / ${product.dataCompletenessMax || 7}`)}
    ${field('Short Description / 简短描述', product.shortDescription)}
  </div>`;
  const a = recordAnalysis(product);
  els.modalAnalysis.innerHTML = `<h3>Analysis Details</h3><div class="field-grid">
    ${field('目标用户', a.targetUser)}
    ${field('使用场景', a.useScenario)}
    ${field('设计语言', a.designLanguage)}
    ${field('风格判断', a.styleJudgement)}
    ${field('价格定位', a.pricePositioning)}
    ${field('产品机会点', a.productOpportunity)}
    ${field('风险点', a.riskPoint)}
    ${field('是否适合 Eureka 参考', a.eurekaFit)}
    ${field('推荐动作', a.recommendedAction)}
    ${field('资源投入', a.resourceInvestment)}
    ${field('投入原因', a.resourceInvestmentReason)}
    ${field('信任背书', a.trustSignals)}
    ${field('核心门槛', a.coreBarrier)}
  </div>`;
}

function setModalImage(src, alt) {
  els.imageStage.classList.remove('failed');
  els.imageStage.classList.add('loading');
  els.modalImage.removeAttribute('src');
  els.modalImage.alt = alt;
  if (!src) {
    els.imageStage.classList.remove('loading');
    els.imageStage.classList.add('failed');
    return;
  }
  els.modalImage.onload = () => els.imageStage.classList.remove('loading', 'failed');
  els.modalImage.onerror = () => {
    els.imageStage.classList.remove('loading');
    els.imageStage.classList.add('failed');
  };
  els.modalImage.src = src;
  requestAnimationFrame(() => {
    if (!els.modalImage.complete) return;
    if (els.modalImage.naturalWidth > 0) els.modalImage.onload();
    else els.modalImage.onerror();
  });
}

function openProduct(id) {
  const product = productById.get(id);
  if (!product) return;
  const index = state.currentProductIds.indexOf(id);
  state.modalProductIndex = index >= 0 ? index : 0;
  state.modalProductId = id;
  state.modalImageIndex = 0;
  renderModal(product);
  els.modal.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  els.modal.classList.add('hidden');
  state.modalProductId = null;
  document.body.style.overflow = els.imageViewer.classList.contains('hidden') ? '' : document.body.style.overflow;
}

function changeModalProduct(delta) {
  if (els.modal.classList.contains('hidden')) return;
  const total = state.currentProductIds.length;
  if (!total) return;
  state.modalProductIndex = (state.modalProductIndex + delta + total) % total;
  state.modalProductId = state.currentProductIds[state.modalProductIndex];
  state.modalImageIndex = 0;
  const product = currentModalProduct();
  if (product) renderModal(product);
}

function isMobileViewport() {
  return window.matchMedia('(max-width: 760px)').matches;
}

function currentViewerProduct() {
  const id = state.currentProductIds[state.viewerProductIndex];
  return productById.get(id);
}

function setViewerImage(src, alt) {
  els.viewerStage.classList.remove('failed');
  els.viewerStage.classList.add('loading');
  els.viewerImage.removeAttribute('src');
  els.viewerImage.alt = alt;
  if (!src) {
    els.viewerStage.classList.remove('loading');
    els.viewerStage.classList.add('failed');
    return;
  }
  els.viewerImage.onload = () => els.viewerStage.classList.remove('loading', 'failed');
  els.viewerImage.onerror = () => {
    els.viewerStage.classList.remove('loading');
    els.viewerStage.classList.add('failed');
  };
  els.viewerImage.src = src;
  requestAnimationFrame(() => {
    if (!els.viewerImage.complete) return;
    if (els.viewerImage.naturalWidth > 0) els.viewerImage.onload();
    else els.viewerImage.onerror();
  });
}

function renderViewer() {
  const product = currentViewerProduct();
  if (!product) return;
  const images = product.images?.length ? product.images : [product.primaryImage];
  state.viewerImageIndex = Math.min(state.viewerImageIndex, images.length - 1);
  setViewerImage(images[state.viewerImageIndex], product.name);
  els.viewerCounter.textContent = `${fmt(state.viewerProductIndex + 1)} / ${fmt(state.currentProductIds.length)}`;
  els.viewerInfo.classList.toggle('expanded', state.viewerInfoExpanded);
  els.viewerInfoToggle.setAttribute('aria-expanded', String(state.viewerInfoExpanded));
  els.viewerInfoToggle.innerHTML = `<strong>${escapeHtml(product.name)}</strong>
    <span>${escapeHtml(product.brand)} · ${escapeHtml(product.subcategory)} · ${escapeHtml(product.priceLabel)}</span>
    <div class="pill-row">${product.statusTags.map((tag) => `<span class="pill ${statusPillClass(tag)}">${escapeHtml(tag)}</span>`).join('')}</div>
    <div class="viewer-info-extra">
      <span>Line Position: ${escapeHtml(product.linePosition)}</span>
      <span>Reference: ${escapeHtml(product.recommendationLevel)}</span>
      <span>Brand Score: ${escapeHtml(product.brandScore == null ? NA : `${product.brandScore} / ${SCORE_SCALE}`)}</span>
    </div>`;
  els.viewerSource.href = product.productUrl || product.sourceUrl;
  els.viewerThumbs.innerHTML = images.length > 1
    ? images.map((src, index) => `<button class="viewer-thumb ${index === state.viewerImageIndex ? 'active' : ''}" data-viewer-thumb="${index}" type="button"><img src="${escapeHtml(src)}" alt="" referrerpolicy="no-referrer" /></button>`).join('')
    : '';
}

function openImageViewer(id) {
  const index = state.currentProductIds.indexOf(id);
  if (index < 0) return openProduct(id);
  state.viewerProductIndex = index;
  state.viewerImageIndex = 0;
  state.viewerInfoExpanded = false;
  renderViewer();
  els.imageViewer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeImageViewer() {
  els.imageViewer.classList.add('hidden');
  document.body.style.overflow = els.modal.classList.contains('hidden') ? '' : document.body.style.overflow;
}

function changeViewerProduct(delta) {
  const total = state.currentProductIds.length;
  if (!total) return;
  state.viewerProductIndex = (state.viewerProductIndex + delta + total) % total;
  state.viewerImageIndex = 0;
  renderViewer();
}

function renderCompareDrawer() {
  const products = [...state.compare].map((id) => productById.get(id)).filter(Boolean);
  const rows = [
    ['图片', (p) => `<img class="compare-image" src="${escapeHtml(p.primaryImage)}" alt="" referrerpolicy="no-referrer" />`],
    ['产品名称', (p) => escapeHtml(p.name)],
    ['品牌', (p) => escapeHtml(p.brand)],
    ['品类', (p) => escapeHtml(p.subcategory)],
    ['价格', (p) => escapeHtml(p.priceLabel)],
    ['尺寸', (p) => escapeHtml(p.dimensions)],
    ['材质', (p) => escapeHtml(display(p.materials))],
    ['颜色', (p) => escapeHtml(display(p.colors))],
    ['饰面', (p) => escapeHtml(display(p.finishes))],
    ['品线地位', (p) => escapeHtml(p.linePosition)],
    ['热销', (p) => `${yesNo(p, 'Best Seller')} (${p.statusSignals?.bestSeller || 'Unknown'})`],
    ['新品', (p) => yesNo(p, 'New')],
    ['获奖', (p) => yesNo(p, 'Award Winning')],
    ['品牌评分', (p) => (p.brandScore == null ? NA : `${p.brandScore} / ${SCORE_SCALE}`)],
    ['推荐参考等级', (p) => escapeHtml(p.recommendationLevel)],
    ['数据完整度', (p) => `${p.dataCompletenessScore || 0} / ${p.dataCompletenessMax || 7}`],
    ['补抓参数', (p) => `<button class="outline-button" data-refresh-product="${escapeHtml(p.id)}" type="button">Refresh</button><div class="refresh-status" data-refresh-status="${escapeHtml(p.id)}"></div>`],
    ['来源链接', (p) => linkButton(p.productUrl || p.sourceUrl)],
  ];
  els.compareTable.innerHTML = products.length
    ? `<table><thead><tr><th>Field</th>${products.map((p) => `<th>${escapeHtml(p.brand)}<br><span>${escapeHtml(p.name)}</span></th>`).join('')}</tr></thead><tbody>${rows.map(([label, fn]) => `<tr><th>${escapeHtml(label)}</th>${products.map((p) => `<td>${fn(p)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<div class="empty">还没有选择对比产品。</div>';
}

function openCompareDrawer() {
  renderCompareDrawer();
  els.compareDrawer.classList.remove('hidden');
}

function closeCompareDrawer() {
  els.compareDrawer.classList.add('hidden');
}

function refreshProductDetails(productId) {
  const product = productById.get(productId);
  if (!product) return;
  const url = product.productUrl || product.sourceUrl;
  console.info('[Refresh Product Details]', { productId, productName: product.name, sourceUrl: url });
  document.querySelectorAll(`[data-refresh-status="${CSS.escape(productId)}"]`).forEach((node) => {
    node.textContent = `Static preview: queued ${url}`;
  });
}

els.sidebarToggle.addEventListener('click', () => setSidebar(!document.body.classList.contains('sidebar-open')));
els.resetFilters.addEventListener('click', resetAll);
els.globalSearch.addEventListener('input', (event) => {
  state.search = event.target.value;
  state.visibleLimit = 72;
  render();
});
els.sortSelect.addEventListener('change', (event) => {
  state.sort = event.target.value;
  render();
});
els.densitySelect.addEventListener('change', (event) => {
  state.density = event.target.value;
  render();
});
els.filterGroups.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-category-toggle]');
  if (!toggle) return;
  const id = toggle.dataset.categoryToggle;
  if (state.categoryOpen.has(id)) state.categoryOpen.delete(id);
  else state.categoryOpen.add(id);
  renderFilters();
});
els.filterGroups.addEventListener('input', (event) => {
  const search = event.target.closest('[data-group-search]');
  if (!search) return;
  state.groupSearch[search.dataset.groupSearch] = search.value;
  renderFilters();
});
els.filterGroups.addEventListener('change', (event) => {
  const input = event.target.closest('[data-filter]');
  if (!input) return;
  const key = input.dataset.filter;
  const set = state.filters[key];
  if (input.checked) set.add(input.value);
  else set.delete(input.value);
  if (key === 'category') {
    state.categoryOpen.add(input.value);
    if (!input.checked) {
      for (const sub of subcategoriesByCategory.get(input.value) || []) state.filters.subcategory.delete(sub.id);
    }
  }
  if (key === 'subcategory' && input.checked) {
    const category = subcategoryById.get(input.value)?.category;
    if (category) state.categoryOpen.add(category);
  }
  state.visibleLimit = 72;
  renderFilters();
  render();
});
els.viewButtons.forEach((button) => {
  button.addEventListener('click', () => {
    state.view = button.dataset.viewTarget;
    document.body.dataset.view = state.view;
    els.viewButtons.forEach((item) => item.classList.toggle('active', item === button));
    render();
  });
});
els.loadMore.addEventListener('click', () => {
  state.visibleLimit += 72;
  render();
});
els.missingToggle.addEventListener('click', () => {
  state.showMissing = !state.showMissing;
  els.missingToggle.textContent = state.showMissing ? '隐藏缺口' : '缺口链接';
  render();
});
document.addEventListener('click', (event) => {
  const viewer = event.target.closest('[data-open-viewer]');
  if (viewer) openImageViewer(viewer.dataset.openViewer);
  const open = event.target.closest('[data-open-product]');
  if (open) {
    const imageTap = open.classList.contains('product-image-button');
    if (imageTap && isMobileViewport()) openImageViewer(open.dataset.openProduct);
    else openProduct(open.dataset.openProduct);
  }
  const compare = event.target.closest('[data-compare]');
  if (compare) toggleCompare(compare.dataset.compare);
  const refresh = event.target.closest('[data-refresh-product]');
  if (refresh) refreshProductDetails(refresh.dataset.refreshProduct);
  if (event.target.closest('[data-close-modal]')) closeModal();
  if (event.target.closest('[data-close-compare]')) closeCompareDrawer();
});
els.prevImage.addEventListener('click', () => changeModalProduct(-1));
els.nextImage.addEventListener('click', () => changeModalProduct(1));
els.modalThumbs.addEventListener('click', (event) => {
  const thumb = event.target.closest('[data-modal-image]');
  if (!thumb) return;
  state.modalImageIndex = Number(thumb.dataset.modalImage);
  const product = currentModalProduct();
  if (product) renderModal(product);
});
document.querySelectorAll('.tab-button').forEach((button) => {
  button.addEventListener('click', () => {
    document.querySelectorAll('.tab-button').forEach((item) => item.classList.toggle('active', item === button));
    els.modalBasic.classList.toggle('hidden', button.dataset.tab !== 'basic');
    els.modalAnalysis.classList.toggle('hidden', button.dataset.tab !== 'analysis');
  });
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    closeImageViewer();
    closeModal();
    closeCompareDrawer();
  }
  if (event.key === 'ArrowLeft') {
    if (!els.imageViewer.classList.contains('hidden')) changeViewerProduct(-1);
    else if (!els.modal.classList.contains('hidden')) changeModalProduct(-1);
  }
  if (event.key === 'ArrowRight') {
    if (!els.imageViewer.classList.contains('hidden')) changeViewerProduct(1);
    else if (!els.modal.classList.contains('hidden')) changeModalProduct(1);
  }
});
els.clearCompare.addEventListener('click', () => {
  state.compare.clear();
  render();
});
els.openCompare.addEventListener('click', openCompareDrawer);
els.closeViewer.addEventListener('click', closeImageViewer);
els.viewerPrev.addEventListener('click', () => changeViewerProduct(-1));
els.viewerNext.addEventListener('click', () => changeViewerProduct(1));
els.viewerInfoToggle.addEventListener('click', () => {
  state.viewerInfoExpanded = !state.viewerInfoExpanded;
  renderViewer();
});
els.viewerDetails.addEventListener('click', () => {
  const product = currentViewerProduct();
  if (!product) return;
  closeImageViewer();
  openProduct(product.id);
});
els.viewerThumbs.addEventListener('click', (event) => {
  const thumb = event.target.closest('[data-viewer-thumb]');
  if (!thumb) return;
  state.viewerImageIndex = Number(thumb.dataset.viewerThumb);
  renderViewer();
});
els.imageViewer.addEventListener('touchstart', (event) => {
  const touch = event.touches[0];
  state.viewerTouch = { x: touch.clientX, y: touch.clientY };
}, { passive: true });
els.imageViewer.addEventListener('touchend', (event) => {
  if (!state.viewerTouch) return;
  const touch = event.changedTouches[0];
  const dx = touch.clientX - state.viewerTouch.x;
  const dy = touch.clientY - state.viewerTouch.y;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  state.viewerTouch = null;
  if (absY > 90 && dy > 0 && absY > absX * 1.2) {
    closeImageViewer();
    return;
  }
  if (absX > 56 && absX > absY * 1.1) changeViewerProduct(dx < 0 ? 1 : -1);
}, { passive: true });

renderFilters();
render();
