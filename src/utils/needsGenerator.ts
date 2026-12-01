import {
  CategoryKey,
  Garment,
  GapSeverity,
  ReferenceCategoryKey,
  ReferenceWardrobeEntry,
  ShoppingItem,
  SubcategoryKey,
  WardrobeGapItem,
} from '../types/wardrobe';

const VALID_CATEGORIES = new Set<CategoryKey>([
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
]);

const VALID_SUBCATEGORIES = new Set<SubcategoryKey>([
  't_shirt',
  'shirt',
  'blouse',
  'shirt_blouse',
  'top',
  'sweater',
  'cardigan',
  'vest',
  'sweatshirt',
  'trousers',
  'jeans',
  'skirt',
  'shorts',
  'dress',
  'jumpsuit',
  'two_piece',
  'coat',
  'trench',
  'blazer',
  'jacket',
  'overshirt',
  'sneakers',
  'loafers',
  'ballerinas',
  'flats',
  'heels',
  'ankle_boots',
  'boots',
  'sandals',
  'handbag',
  'crossbody',
  'tote_bag',
  'mini_bag',
  'backpack',
  'raffia_bag',
  'belt',
  'scarf',
  'winter_scarf',
  'jewellery',
  'sunglasses',
  'hat',
  'socks',
  'tights',
]);

export function mapReferenceCategoryToCategoryKey(
  cat: ReferenceCategoryKey,
  subcategory?: string
): CategoryKey {
  if (VALID_CATEGORIES.has(cat as CategoryKey)) {
    return cat as CategoryKey;
  }
  const sub = String(subcategory || '').toLowerCase();
  if (cat === 'sportswear') {
    if (sub === 'sportswear_shoes') return 'footwear';
    if (sub === 'sportswear_outer') return 'outerwear';
    if (sub === 'sportswear_bottom') return 'bottoms';
    return 'tops';
  }
  if (cat === 'underwear') {
    if (sub === 'underwear_homewear') return 'tops';
    return 'accessories';
  }
  return 'tops';
}

export function mapReferenceSubcategoryToSubcategoryKey(
  cat: ReferenceCategoryKey,
  subcategory: string
): SubcategoryKey {
  const clean = String(subcategory || '').trim();
  if (VALID_SUBCATEGORIES.has(clean as SubcategoryKey)) {
    return clean as SubcategoryKey;
  }
  switch (clean) {
    case 'sportswear_top':
      return 'top';
    case 'sportswear_bottom':
      return 'trousers';
    case 'sportswear_outer':
      return 'jacket';
    case 'sportswear_shoes':
      return 'sneakers';
    case 'sportswear_set':
      return 'two_piece';
    case 'underwear_basics':
      return 'socks';
    case 'underwear_homewear':
      return 't_shirt';
    default:
      if (cat === 'bottoms') return 'trousers';
      if (cat === 'one_piece') return 'dress';
      if (cat === 'outerwear') return 'jacket';
      if (cat === 'footwear') return 'sneakers';
      if (cat === 'bags') return 'crossbody';
      if (cat === 'accessories') return 'belt';
      return 'top';
  }
}

export function sanitizeGapNeedId(entryId: string): string {
  const safe = String(entryId || 'gap')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 110);
  return `need_${safe || 'gap'}`;
}

export function findReferenceEntryForNeed(
  need: Pick<ShoppingItem, 'id' | 'source'>,
  entries: ReferenceWardrobeEntry[]
): ReferenceWardrobeEntry | undefined {
  if (!need.id || need.source !== 'capsule_gap') return undefined;
  return entries.find((entry) => sanitizeGapNeedId(entry.id) === need.id);
}

export function joinColorsWithinLimit(colors: string[], maxLen = 100): string {
  const clean = colors.map((c) => String(c || '').trim()).filter(Boolean);
  if (clean.length === 0) return '';
  let out = '';
  for (const c of clean) {
    const candidate = out ? `${out}, ${c}` : c;
    if (candidate.length <= maxLen) {
      out = candidate;
    } else if (!out) {
      out = c.slice(0, maxLen);
      break;
    } else {
      break;
    }
  }
  return out;
}

export interface GenerateNeedsResult {
  itemsToSave: ShoppingItem[];
  addedCount: number;
  updatedCount: number;
}

export function buildNeedsFromGaps(params: {
  gaps: WardrobeGapItem[];
  garments?: Garment[];
  existingItems: ShoppingItem[];
  includeSeverities?: GapSeverity[];
}): GenerateNeedsResult {
  const { gaps, existingItems, includeSeverities } = params;
  const allowedSeverities = includeSeverities ? new Set(includeSeverities) : null;

  const targetGaps = gaps.filter((g) =>
    allowedSeverities ? allowedSeverities.has(g.severity) : true
  );

  const existingById = new Map<string, ShoppingItem>();
  existingItems.forEach((item) => existingById.set(item.id, item));

  const nowBase = Date.now();
  const itemsToSave: ShoppingItem[] = [];
  let addedCount = 0;
  let updatedCount = 0;

  targetGaps.forEach((gap, index) => {
    const id = sanitizeGapNeedId(gap.entryId);
    const existing = existingById.get(id);

    const mappedCategory = mapReferenceCategoryToCategoryKey(gap.category, gap.subcategory);
    const mappedSubcategory = mapReferenceSubcategoryToSubcategoryKey(
      gap.category,
      gap.subcategory
    );

    const priority: ShoppingItem['priority'] =
      gap.severity === 'important'
        ? 'high'
        : gap.severity === 'moderate'
        ? 'medium'
        : 'low';

    const priorityColors =
      gap.missingReferenceColors.length > 0
        ? gap.missingReferenceColors
        : gap.recommendedColors;
    const recommendedColor = joinColorsWithinLimit(priorityColors, 100);

    const built: ShoppingItem = {
      id,
      title: gap.label.slice(0, 240),
      category: mappedCategory,
      subcategory: mappedSubcategory,
      recommendedColor,
      cutsAndFeatures: '',
      priority,
      maxBudget: existing?.maxBudget,
      unlockedCombosCount: existing?.unlockedCombosCount ?? 0,
      referenceImageUrl: gap.referenceImageUrl || existing?.referenceImageUrl,
      source: 'capsule_gap',
      verifiedProduct: existing?.verifiedProduct,
      createdAt:
        existing?.createdAt || new Date(nowBase - index * 1000).toISOString(),
    };

    if (existing) {
      updatedCount += 1;
    } else {
      addedCount += 1;
    }
    itemsToSave.push(built);
  });

  return {
    itemsToSave,
    addedCount,
    updatedCount,
  };
}
