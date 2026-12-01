import {
  CategoryComparisonRow,
  CategoryKey,
  CategorySeasonMatrixRow,
  ConfidenceLevel,
  DismissedDuplicateRule,
  DuplicateClassification,
  DuplicateComparisonItem,
  ExcessImbalanceItem,
  GapSeverity,
  Garment,
  OccasionKey,
  OccasionStatRow,
  PieceColorCount,
  PieceComparisonRow,
  ReferenceCategoryKey,
  ReferenceWardrobeEntry,
  ReferenceWardrobeProfile,
  Season,
  SeasonStatRow,
  StylePreferences,
  StyleStatRow,
  UnclassifiedGarmentSuggestion,
  WardrobeAnalyticsFilters,
  WardrobeAnalyticsReport,
  WardrobeGapItem,
} from '../types/wardrobe';
import {
  assignGarmentsToReferenceEntries,
  doesGarmentMatchReferenceColor,
  garmentMatchesReferenceEntry,
  garmentMatchesReferenceOccasion,
  getAllReferenceOccasions,
  getAllReferenceStyles,
  getDefaultReferenceColorsForSubcategory,
  getDefaultReferenceImageForSubcategory,
  getGarmentNormalizedStyles,
  getGarmentReferenceOccasions,
  getReferenceCategoryLabel,
  getSubcategoryLabelCa,
  isSportswearGarment,
  isUnderwearOrHomewearGarment,
  normalizeGarmentColorLabelForStats,
  normalizeReferenceStyleLabel,
  REFERENCE_CATEGORY_ORDER,
} from './referenceWardrobe';
import { formatFormalityLabel, normalizeFormalityLevels } from './garmentPrefill';
import {
  areSameColorSwatch,
  getItemColorToneDescriptor,
} from './outfitRules';
import { inferGarmentFields } from './garmentPrefill';

const SEASON_ORDER: Season[] = ['primavera', 'estiu', 'tardor', 'hivern', 'atemporal'];
const FOUR_SEASONS: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];
const SEASON_LABELS: Record<Season, string> = {
  primavera: 'Primavera',
  estiu: 'Estiu',
  tardor: 'Tardor',
  hivern: 'Hivern',
  atemporal: "Tot l'any / Atemporal",
};

const CORE_CATEGORIES: CategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

export function makeDuplicatePairKey(idA: string, idB: string): string {
  return [idA, idB].sort().join('__');
}

function normalizeText(raw?: string | null): string {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function getGarmentSeasonsNormalized(g: Garment): Season[] {
  if (!Array.isArray(g.season) || g.season.length === 0) return [];
  const valid = new Set<Season>();
  for (const s of g.season) {
    if (SEASON_ORDER.includes(s)) valid.add(s);
  }
  return Array.from(valid);
}

function garmentMatchesSeasonFilter(g: Garment, filterSeason: 'all' | Season): boolean {
  if (filterSeason === 'all') return true;
  const seasons = getGarmentSeasonsNormalized(g);
  if (seasons.length === 0) return false;
  if (filterSeason === 'atemporal') {
    return (
      seasons.includes('atemporal') ||
      FOUR_SEASONS.every((s) => seasons.includes(s))
    );
  }
  return seasons.includes(filterSeason) || seasons.includes('atemporal');
}

function garmentMatchesCategoryFilter(
  g: Garment,
  filterCat: 'all' | ReferenceCategoryKey
): boolean {
  if (filterCat === 'all') return true;
  if (filterCat === 'sportswear') return isSportswearGarment(g);
  if (filterCat === 'underwear') return isUnderwearOrHomewearGarment(g);
  return g.category === filterCat;
}

function garmentMatchesFilters(g: Garment, filters: WardrobeAnalyticsFilters): boolean {
  if (filters.category !== 'all' && !garmentMatchesCategoryFilter(g, filters.category)) {
    return false;
  }
  if (filters.style !== 'all') {
    const targetStyle = normalizeReferenceStyleLabel(filters.style).toLowerCase();
    const gStyles = getGarmentNormalizedStyles(g).map((s) => s.toLowerCase());
    if (!gStyles.includes(targetStyle)) return false;
  }
  if (filters.occasion !== 'all' && !garmentMatchesReferenceOccasion(g, filters.occasion)) {
    return false;
  }
  if (!garmentMatchesSeasonFilter(g, filters.season)) {
    return false;
  }
  return true;
}

function entryMatchesFilters(
  entry: ReferenceWardrobeEntry,
  filters: WardrobeAnalyticsFilters
): boolean {
  if (filters.category !== 'all' && entry.category !== filters.category) return false;
  if (filters.style !== 'all') {
    const target = normalizeReferenceStyleLabel(filters.style).toLowerCase();
    const hasStyle = (entry.styles || []).some(
      (s) => normalizeReferenceStyleLabel(s).toLowerCase() === target
    );
    if (!hasStyle) return false;
  }
  if (filters.occasion !== 'all') {
    const targetOcc = filters.occasion.toLowerCase().trim();
    const hasOcc = (entry.occasions || []).some((o) => o.toLowerCase().trim() === targetOcc);
    if (!hasOcc) return false;
  }
  if (filters.season !== 'all') {
    const seasons = entry.seasons || [];
    if (filters.season === 'atemporal') {
      if (
        !seasons.includes('atemporal') &&
        !FOUR_SEASONS.every((s) => seasons.includes(s))
      ) {
        return false;
      }
    } else if (!seasons.includes(filters.season) && !seasons.includes('atemporal')) {
      return false;
    }
  }
  return true;
}

function extractSilhouetteTokens(g: Garment): Set<string> {
  const text = normalizeText(
    `${g.name || ''} ${g.notes || ''} ${(g.tags || []).join(' ')}`
  );
  const tokens = new Set<string>();
  const patterns: Array<[string, RegExp]> = [
    ['oversize', /\b(oversize|ample|ampla|fluix|relaxed|boxy)\b/],
    ['entallat', /\b(entallat|entallada|ajustat|ajustada|slim|skinny|cenyit|fitted)\b/],
    ['recte', /\b(recte|recto|straight)\b/],
    ['wide', /\b(wide|acampanat|palazzo|culotte|flare|ampla)\b/],
    ['crop', /\b(crop|cropped|curt|curta|mini)\b/],
    ['midi', /\b(midi)\b/],
    ['llarg', /\b(llarg|llarga|maxi|long)\b/],
    ['sense_manigues', /\b(tirants|sense manigues|halter|strapless|sleeveless)\b/],
    ['maniga_llarga', /\b(maniga llarga|manga larga|long sleeve)\b/],
    ['maniga_curta', /\b(maniga curta|manga corta|short sleeve)\b/],
    ['coll_alt', /\b(coll alt|cuello alto|cigne|turtleneck|mock neck)\b/],
    ['escot_v', /\b(coll bec|pico|v neck|escot en v)\b/],
  ];
  for (const [key, rx] of patterns) {
    if (rx.test(text)) tokens.add(key);
  }
  return tokens;
}

function setsOverlap<T>(a: T[], b: T[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const setB = new Set(b);
  return a.filter((x) => setB.has(x)).length;
}

function subcategoriesCompatibleForDuplicate(a: Garment, b: Garment): boolean {
  if (a.category !== b.category) return false;
  if (a.subcategory === b.subcategory) return true;
  if (
    (a.subcategory === 'shirt_blouse' && (b.subcategory === 'shirt' || b.subcategory === 'blouse')) ||
    (b.subcategory === 'shirt_blouse' && (a.subcategory === 'shirt' || a.subcategory === 'blouse'))
  ) {
    return true;
  }
  return false;
}

function evaluateDuplicatePair(
  a: Garment,
  b: Garment
): Omit<DuplicateComparisonItem, 'pairKey' | 'isUserReclassified'> | null {
  if (!subcategoriesCompatibleForDuplicate(a, b)) return null;

  const toneA = getItemColorToneDescriptor(a);
  const toneB = getItemColorToneDescriptor(b);
  const rawColorA = normalizeText(a.primaryColor);
  const rawColorB = normalizeText(b.primaryColor);

  const exactColorMatch =
    Boolean(rawColorA && rawColorB && areSameColorSwatch(a.primaryColor, b.primaryColor)) ||
    Boolean(toneA && toneB && toneA.family === toneB.family && toneA.exactTone === toneB.exactTone);

  const familyColorMatch =
    exactColorMatch ||
    Boolean(toneA && toneB && toneA.family === toneB.family);

  if (!familyColorMatch) {
    return null;
  }

  const patternA = normalizeText(a.pattern || 'llis');
  const patternB = normalizeText(b.pattern || 'llis');
  const samePattern = !patternA || !patternB || patternA === patternB;

  const matA = normalizeText(a.material);
  const matB = normalizeText(b.material);
  const bothHaveMaterial = Boolean(matA && matB);
  const differentMaterial = bothHaveMaterial && matA !== matB && !matA.includes(matB) && !matB.includes(matA);

  const silA = extractSilhouetteTokens(a);
  const silB = extractSilhouetteTokens(b);
  const silConflict =
    silA.size > 0 &&
    silB.size > 0 &&
    Array.from(silA).some((t) => !silB.has(t)) &&
    Array.from(silB).some((t) => !silA.has(t));

  const stylesA = getGarmentNormalizedStyles(a);
  const stylesB = getGarmentNormalizedStyles(b);
  const sharedStyles = setsOverlap(stylesA, stylesB);
  const distinctStyles =
    stylesA.length > 0 && stylesB.length > 0 && sharedStyles === 0;

  const occA = getGarmentReferenceOccasions(a);
  const occB = getGarmentReferenceOccasions(b);
  const sharedOcc = setsOverlap(occA, occB);
  const distinctOcc = occA.length > 0 && occB.length > 0 && sharedOcc === 0;

  const seasA = getGarmentSeasonsNormalized(a);
  const seasB = getGarmentSeasonsNormalized(b);
  const sharedSeasons = setsOverlap(seasA, seasB);
  const distinctSeasons = seasA.length > 0 && seasB.length > 0 && sharedSeasons === 0;

  const formA = normalizeFormalityLevels(a.formality);
  const formB = normalizeFormalityLevels(b.formality);
  const sharedForms = formA.filter((f) => formB.includes(f)).length;
  const formDiff = formA.length > 0 && formB.length > 0 && sharedForms === 0;

  const signals: string[] = [];
  signals.push(`Mateixa subcategoria (${getSubcategoryLabelCa(a.subcategory)})`);
  if (exactColorMatch) {
    signals.push(`Color pràcticament idèntic (${a.primaryColor || b.primaryColor})`);
  } else {
    signals.push(`Mateixa gamma cromàtica (${a.primaryColor} / ${b.primaryColor})`);
  }
  if (samePattern && a.pattern) {
    signals.push(`Mateix estampat (${a.pattern})`);
  }

  const differentiationReasons: string[] = [];
  if (differentMaterial) differentiationReasons.push(`teixit diferent (${a.material} vs ${b.material})`);
  if (silConflict) differentiationReasons.push('silueta o tall diferent');
  if (formDiff) {
    differentiationReasons.push(
      `formalitat diferent (${formatFormalityLabel(formA)} vs ${formatFormalityLabel(formB)})`
    );
  }
  if (distinctOcc) differentiationReasons.push('cobreixen ocasions diferents');
  if (distinctSeasons) differentiationReasons.push('temporades diferents');
  if (distinctStyles) differentiationReasons.push('aporten estils diferents');
  if (!samePattern) differentiationReasons.push(`estampat diferent (${a.pattern} vs ${b.pattern})`);

  if (differentiationReasons.length >= 2 || (differentMaterial && (silConflict || formDiff || distinctSeasons))) {
    return {
      garmentAId: a.id,
      garmentBId: b.id,
      category: a.category,
      classification: 'useful_variant',
      reason: `Comparteixen tipologia i gamma de color, però funcionen com a variants útils perquè tenen ${differentiationReasons.slice(0, 2).join(' i ')}.`,
      confidence: bothHaveMaterial && stylesA.length > 0 && stylesB.length > 0 ? 'Alta' : 'Mitjana',
      matchingSignals: [...signals, ...differentiationReasons],
    };
  }

  if (
    exactColorMatch &&
    samePattern &&
    !differentMaterial &&
    !silConflict &&
    !distinctOcc &&
    !distinctSeasons &&
    (sharedStyles > 0 || stylesA.length === 0 || stylesB.length === 0)
  ) {
    const knownMetadataCount =
      (bothHaveMaterial ? 1 : 0) +
      (stylesA.length > 0 && stylesB.length > 0 ? 1 : 0) +
      (occA.length > 0 && occB.length > 0 ? 1 : 0) +
      (seasA.length > 0 && seasB.length > 0 ? 1 : 0);
    const confidence: ConfidenceLevel =
      knownMetadataCount >= 3 ? 'Alta' : knownMetadataCount >= 1 ? 'Mitjana' : 'Baixa';

    if (sharedOcc > 0) signals.push('Mateixes ocasions');
    if (sharedSeasons > 0) signals.push('Mateixes temporades');
    if (bothHaveMaterial && matA === matB) signals.push(`Mateix material (${a.material})`);

    return {
      garmentAId: a.id,
      garmentBId: b.id,
      category: a.category,
      classification: 'very_likely_duplicate',
      reason:
        'Mateixa tipologia, to de color molt proper i solapament d’estil, ocasió i temporada sense diferències clares de tall o teixit.',
      confidence,
      matchingSignals: signals,
    };
  }

  if (sharedOcc > 0 || (occA.length === 0 && occB.length === 0)) {
    if (sharedOcc > 0) signals.push('Cobreixen la mateixa funció/ocasió');
    if (differentiationReasons.length === 1) {
      signals.push(`Diferència menor: ${differentiationReasons[0]}`);
    }
    return {
      garmentAId: a.id,
      garmentBId: b.id,
      category: a.category,
      classification: 'functional_redundancy',
      reason:
        differentiationReasons.length === 1
          ? `Compleixen pràcticament la mateixa funció dins l’armari, tot i una petita variació (${differentiationReasons[0]}).`
          : 'Compleixen una funció equivalent en les mateixes ocasions i gamma cromàtica.',
      confidence: sharedOcc > 0 && sharedSeasons > 0 ? 'Alta' : 'Mitjana',
      matchingSignals: signals,
    };
  }

  return {
    garmentAId: a.id,
    garmentBId: b.id,
    category: a.category,
    classification: 'useful_variant',
    reason:
      differentiationReasons.length > 0
        ? `Mateixa família cromàtica i tipologia, però aporten usos diferenciats (${differentiationReasons[0]}).`
        : 'Peces similars en gamma cromàtica que encaixen en usos complementaris.',
    confidence: 'Baixa',
    matchingSignals: signals,
  };
}

const COMPLEMENTARY_SUBCATEGORY_SUBSTITUTES: Record<string, string[]> = {
  t_shirt: ['top', 'blouse', 'shirt'],
  top: ['t_shirt', 'blouse'],
  shirt: ['blouse', 'shirt_blouse', 'overshirt'],
  blouse: ['shirt', 'shirt_blouse', 'top'],
  sweater: ['cardigan', 'sweatshirt'],
  cardigan: ['sweater', 'blazer', 'overshirt'],
  vest: ['cardigan', 'blazer'],
  sweatshirt: ['sweater'],
  trousers: ['jeans', 'skirt'],
  jeans: ['trousers'],
  skirt: ['dress', 'trousers'],
  shorts: ['skirt'],
  dress: ['jumpsuit', 'two_piece', 'skirt'],
  jumpsuit: ['dress', 'two_piece'],
  two_piece: ['dress', 'jumpsuit'],
  blazer: ['jacket', 'overshirt', 'cardigan'],
  coat: ['trench', 'jacket'],
  trench: ['coat', 'jacket', 'overshirt'],
  jacket: ['overshirt', 'blazer', 'trench'],
  overshirt: ['jacket', 'shirt', 'cardigan'],
  sneakers: ['flats', 'loafers'],
  loafers: ['ballerinas', 'flats', 'ankle_boots'],
  ballerinas: ['loafers', 'flats', 'sandals'],
  flats: ['loafers', 'ballerinas'],
  heels: ['sandals', 'boots', 'ankle_boots'],
  ankle_boots: ['boots', 'loafers'],
  boots: ['ankle_boots'],
  sandals: ['ballerinas', 'flats'],
  crossbody: ['handbag', 'mini_bag'],
  tote_bag: ['handbag', 'backpack'],
  handbag: ['crossbody', 'mini_bag', 'tote_bag'],
  raffia_bag: ['tote_bag', 'crossbody'],
};

function findExistingSubstitutes(
  entry: ReferenceWardrobeEntry,
  ownedGarments: Garment[],
  alreadyAssignedIds: Set<string>
): Array<{ garmentId: string; note: string }> {
  const subs: Array<{ garmentId: string; note: string }> = [];
  const altSubs = COMPLEMENTARY_SUBCATEGORY_SUBSTITUTES[entry.subcategory] || [];

  for (const g of ownedGarments) {
    if (alreadyAssignedIds.has(g.id) || garmentMatchesReferenceEntry(g, entry)) continue;

    const isComplementarySub =
      altSubs.includes(g.subcategory) ||
      (entry.category === 'sportswear' &&
        (g.subcategory === 'sweatshirt' || g.subcategory === 'sneakers' || g.subcategory === 't_shirt'));

    if (isComplementarySub) {
      const gOccs = getGarmentReferenceOccasions(g);
      const sharedOcc =
        gOccs.length === 0 ||
        (entry.occasions || []).length === 0 ||
        (entry.occasions || []).some((o) => garmentMatchesReferenceOccasion(g, o));
      if (sharedOcc) {
        subs.push({
          garmentId: g.id,
          note: `${g.name} (${getSubcategoryLabelCa(g.subcategory)}) pot cobrir parcialment aquest ús.`,
        });
      }
    }
    if (subs.length >= 3) break;
  }

  return subs;
}

function buildColorBreakdown(garments: Garment[]): PieceColorCount[] {
  const map = new Map<string, string[]>();
  for (const g of garments) {
    const label = normalizeGarmentColorLabelForStats(g);
    const list = map.get(label) || [];
    list.push(g.id);
    map.set(label, list);
  }
  return Array.from(map.entries())
    .map(([color, garmentIds]) => ({
      color,
      count: garmentIds.length,
      garmentIds,
    }))
    .sort((a, b) => b.count - a.count || a.color.localeCompare(b.color));
}

function buildUnclassifiedSuggestion(g: Garment): UnclassifiedGarmentSuggestion | null {
  const styles = getGarmentNormalizedStyles(g);
  const seasons = getGarmentSeasonsNormalized(g);
  const occs = getGarmentReferenceOccasions(g);

  const missingFields: Array<'style' | 'season' | 'occasions'> = [];
  if (styles.length === 0) missingFields.push('style');
  if (seasons.length === 0) missingFields.push('season');
  if (occs.length === 0) missingFields.push('occasions');

  if (missingFields.length === 0) return null;

  const inferred = inferGarmentFields({
    name: g.name,
    category: g.category,
    subcategory: g.subcategory,
    material: g.material,
  });

  const suggestedOccasions: OccasionKey[] = [];
  if (missingFields.includes('occasions')) {
    const gForms = normalizeFormalityLevels(g.formality);
    if (
      (gForms.length === 1 && gForms[0] === 'Esportiu') ||
      g.subcategory === 'sneakers' ||
      g.subcategory === 'sweatshirt'
    ) {
      suggestedOccasions.push('Diari', 'Casual social');
    } else if (gForms.includes('Formal') || g.subcategory === 'heels') {
      suggestedOccasions.push('Elegant / Formal', 'Esdeveniments');
    } else {
      suggestedOccasions.push('Diari', 'Casual social');
    }
  }

  const normalizedSuggestedStyles = inferred.styles.map(normalizeReferenceStyleLabel);
  const hasMaterialOrNameSignal = Boolean(g.material || g.name.trim().split(/\s+/).length >= 2);
  const confidence: ConfidenceLevel =
    hasMaterialOrNameSignal && missingFields.length <= 2 ? 'Mitjana' : 'Baixa';

  return {
    garmentId: g.id,
    missingFields,
    suggestedStyle: missingFields.includes('style') ? normalizedSuggestedStyles : undefined,
    suggestedSeason: missingFields.includes('season') ? inferred.season : undefined,
    suggestedOccasions: missingFields.includes('occasions') ? suggestedOccasions : undefined,
    confidence,
    reason: `Inferit de manera orientativa segons tipologia (${getSubcategoryLabelCa(g.subcategory)})${
      g.material ? ` i material (${g.material})` : ''
    }. Confiança ${confidence.toLowerCase()} perquè falta informació explícita a la fitxa.`,
  };
}

export function computeWardrobeAnalytics(params: {
  garments: Garment[];
  referenceProfile: ReferenceWardrobeProfile;
  dismissedDuplicates?: DismissedDuplicateRule[];
  preferences?: StylePreferences;
  filters?: WardrobeAnalyticsFilters;
}): WardrobeAnalyticsReport {
  const filters: WardrobeAnalyticsFilters = params.filters || {
    style: 'all',
    occasion: 'all',
    season: 'all',
    category: 'all',
  };

  const owned = (params.garments || []).filter(
    (g) => g.status !== 'pending' && g.status !== 'archived' && g.status !== 'discarded'
  );

  const scopedGarments = owned.filter((g) => garmentMatchesFilters(g, filters));
  const scopedEntries = (params.referenceProfile.entries || []).filter((e) =>
    entryMatchesFilters(e, filters)
  );

  // Deterministic 1-to-1 best-fit assignment of garments to specific piece-type entries
  const { garmentsByEntryId, unmatchedGarments } = assignGarmentsToReferenceEntries(
    scopedGarments,
    scopedEntries
  );

  // --- Classification completeness ---
  let missingStyleCount = 0;
  let missingSeasonCount = 0;
  let missingOccasionCount = 0;
  let pendingClassificationCount = 0;
  const unclassifiedSuggestions: UnclassifiedGarmentSuggestion[] = [];

  for (const g of scopedGarments) {
    const sMissing = getGarmentNormalizedStyles(g).length === 0;
    const seaMissing = getGarmentSeasonsNormalized(g).length === 0;
    const oMissing = getGarmentReferenceOccasions(g).length === 0;
    if (sMissing) missingStyleCount += 1;
    if (seaMissing) missingSeasonCount += 1;
    if (oMissing) missingOccasionCount += 1;
    if (sMissing || seaMissing || oMissing) {
      pendingClassificationCount += 1;
      const sug = buildUnclassifiedSuggestion(g);
      if (sug) unclassifiedSuggestions.push(sug);
    }
  }

  // --- Granular Piece-by-Piece Comparisons + Capped Coverage ---
  let totalTargetAcrossEntries = 0;
  let totalCappedCovered = 0;
  const pieceComparisons: PieceComparisonRow[] = [];

  for (const entry of scopedEntries) {
    const qty = Math.max(0, Number(entry.targetQuantity) || 0);
    const matched = garmentsByEntryId.get(entry.id) || [];

    if ((entry.category === 'sportswear' || entry.category === 'underwear') && qty === 0 && matched.length === 0) {
      continue;
    }

    if (qty > 0) {
      totalTargetAcrossEntries += qty;
      totalCappedCovered += Math.min(matched.length, qty);
    }

    const recommendedColors =
      Array.isArray(entry.recommendedColors) && entry.recommendedColors.length > 0
        ? entry.recommendedColors
        : getDefaultReferenceColorsForSubcategory(entry.category, entry.subcategory);

    const matchedReferenceColors = recommendedColors.filter((rc) =>
      matched.some((g) => doesGarmentMatchReferenceColor(g, rc))
    );
    const missingReferenceColors = recommendedColors.filter(
      (rc) => !matchedReferenceColors.includes(rc)
    );
    const colorBreakdown = buildColorBreakdown(matched);
    const delta = matched.length - qty;
    const status: PieceComparisonRow['status'] =
      delta === 0 ? 'balanced' : delta > 0 ? 'excess' : 'gap';

    pieceComparisons.push({
      entryId: entry.id,
      category: entry.category,
      subcategory: entry.subcategory,
      label: entry.label,
      fitOrCut: entry.fitOrCut,
      referenceImageUrl:
        entry.referenceImageUrl ||
        getDefaultReferenceImageForSubcategory(entry.category, entry.subcategory),
      recommendedColors,
      realCount: matched.length,
      referenceTarget: qty,
      delta,
      status,
      matchedReferenceColors,
      missingReferenceColors,
      colorBreakdown,
      garmentIds: matched.map((g) => g.id),
    });
  }

  const coveragePercent =
    totalTargetAcrossEntries > 0
      ? Math.round((totalCappedCovered / totalTargetAcrossEntries) * 100)
      : scopedGarments.length > 0
      ? 100
      : 0;

  // --- Category comparisons (Block A summary) ---
  const activeCategoryOrder =
    filters.category === 'all' ? REFERENCE_CATEGORY_ORDER : [filters.category];

  const categoryComparisons: CategoryComparisonRow[] = [];
  let categoriesCovered = 0;
  let categoriesWithExcess = 0;
  let categoriesWithGaps = 0;

  for (const cat of activeCategoryOrder) {
    const realInCat = scopedGarments.filter((g) => garmentMatchesCategoryFilter(g, cat));
    const refInCat = scopedEntries.filter((e) => e.category === cat);
    const refTarget = refInCat.reduce((acc, e) => acc + Math.max(0, e.targetQuantity || 0), 0);

    if ((cat === 'sportswear' || cat === 'underwear') && realInCat.length === 0 && refTarget === 0) {
      continue;
    }

    const delta = realInCat.length - refTarget;
    let entryCappedInCat = 0;
    if (refInCat.length > 0 && refTarget > 0) {
      for (const e of refInCat) {
        const matchedCount = (garmentsByEntryId.get(e.id) || []).length;
        entryCappedInCat += Math.min(matchedCount, Math.max(0, e.targetQuantity || 0));
      }
    }
    const catCoverage =
      refTarget > 0
        ? Math.round((entryCappedInCat / refTarget) * 100)
        : realInCat.length > 0
        ? 100
        : 0;

    let status: CategoryComparisonRow['status'] = 'balanced';
    if (refTarget === 0 && realInCat.length > 0) {
      status = 'not_in_reference';
    } else if (delta > 0) {
      status = 'excess';
      if (CORE_CATEGORIES.includes(cat as CategoryKey) || realInCat.length > 0) {
        categoriesWithExcess += 1;
      }
    } else if (delta < 0) {
      status = 'gap';
      if (CORE_CATEGORIES.includes(cat as CategoryKey) || realInCat.length > 0) {
        categoriesWithGaps += 1;
      }
    }

    if (realInCat.length > 0) {
      categoriesCovered += 1;
    }

    categoryComparisons.push({
      category: cat,
      label: getReferenceCategoryLabel(cat),
      realCount: realInCat.length,
      referenceTarget: refTarget,
      coveragePercent: catCoverage,
      delta,
      status,
      garmentIds: realInCat.map((g) => g.id),
    });
  }

  // --- Block B: Style Statistics ---
  const allStyles = getAllReferenceStyles(params.referenceProfile, scopedGarments, params.preferences);
  const styleRows: StyleStatRow[] = [];
  let multiStyleGarmentCount = 0;
  for (const g of scopedGarments) {
    if (getGarmentNormalizedStyles(g).length >= 2) multiStyleGarmentCount += 1;
  }

  for (const styleName of allStyles) {
    const low = styleName.toLowerCase();
    const matchedGarments = scopedGarments.filter((g) =>
      getGarmentNormalizedStyles(g).some((s) => s.toLowerCase() === low)
    );
    const refTarget = scopedEntries
      .filter((e) =>
        (e.styles || []).some((s) => normalizeReferenceStyleLabel(s).toLowerCase() === low)
      )
      .reduce((acc, e) => acc + Math.max(0, e.targetQuantity || 0), 0);

    if (matchedGarments.length === 0 && refTarget === 0) continue;

    const sharePercent =
      scopedGarments.length > 0
        ? Math.round((matchedGarments.length / scopedGarments.length) * 100)
        : 0;

    styleRows.push({
      style: styleName,
      uniqueCount: matchedGarments.length,
      sharePercent,
      referenceTarget: refTarget,
      delta: matchedGarments.length - refTarget,
      garmentIds: matchedGarments.map((g) => g.id),
    });
  }
  styleRows.sort((a, b) => b.uniqueCount - a.uniqueCount || b.referenceTarget - a.referenceTarget);

  const predominantStyles = styleRows
    .filter((s) => s.uniqueCount > 0)
    .slice(0, 3)
    .map((s) => s.style);

  const underrepresentedStyles = styleRows
    .filter(
      (s) =>
        s.referenceTarget > 0 &&
        (s.uniqueCount === 0 || s.uniqueCount < Math.ceil(s.referenceTarget * 0.45))
    )
    .map((s) => s.style);

  // --- Block C: Occasion Statistics ---
  const allOccasions = getAllReferenceOccasions(params.referenceProfile, scopedGarments);
  const occasionRows: OccasionStatRow[] = [];
  let totalOccasionAssignments = 0;
  let multiOccasionGarmentCount = 0;

  for (const g of scopedGarments) {
    const occs = getGarmentReferenceOccasions(g);
    totalOccasionAssignments += occs.length;
    if (occs.length >= 2) multiOccasionGarmentCount += 1;
  }

  for (const occName of allOccasions) {
    const matchedGarments = scopedGarments.filter((g) =>
      garmentMatchesReferenceOccasion(g, occName)
    );
    const low = occName.toLowerCase().trim();
    const refTarget = scopedEntries
      .filter((e) => (e.occasions || []).some((o) => o.toLowerCase().trim() === low))
      .reduce((acc, e) => acc + Math.max(0, e.targetQuantity || 0), 0);

    if (matchedGarments.length === 0 && refTarget === 0) continue;

    const subcategoryVariety = new Set(matchedGarments.map((g) => g.subcategory)).size;
    const assignmentSharePercent =
      totalOccasionAssignments > 0
        ? Math.round((matchedGarments.length / totalOccasionAssignments) * 100)
        : 0;

    occasionRows.push({
      occasion: occName,
      uniqueCount: matchedGarments.length,
      assignmentSharePercent,
      referenceTarget: refTarget,
      delta: matchedGarments.length - refTarget,
      subcategoryVariety,
      garmentIds: matchedGarments.map((g) => g.id),
    });
  }
  occasionRows.sort((a, b) => b.uniqueCount - a.uniqueCount || b.referenceTarget - a.referenceTarget);

  const wellCoveredOccasions = occasionRows
    .filter(
      (o) =>
        o.uniqueCount > 0 &&
        (o.referenceTarget === 0 || o.uniqueCount >= Math.ceil(o.referenceTarget * 0.7)) &&
        o.subcategoryVariety >= 2
    )
    .map((o) => o.occasion);

  const lowVarietyOccasions = occasionRows
    .filter((o) => o.uniqueCount > 0 && o.subcategoryVariety <= 2 && o.uniqueCount < o.referenceTarget)
    .map((o) => o.occasion);

  const gapOccasions = occasionRows
    .filter((o) => o.referenceTarget > 0 && (o.uniqueCount === 0 || o.uniqueCount < Math.ceil(o.referenceTarget * 0.3)))
    .map((o) => o.occasion);

  // --- Block D: Season Statistics ---
  const seasonGlobalRows: SeasonStatRow[] = SEASON_ORDER.map((seasonKey) => {
    const matchedGarments = scopedGarments.filter((g) => {
      const s = getGarmentSeasonsNormalized(g);
      if (seasonKey === 'atemporal') {
        return s.includes('atemporal') || FOUR_SEASONS.every((fs) => s.includes(fs));
      }
      return s.includes(seasonKey);
    });
    const refTarget = scopedEntries
      .filter((e) => {
        const es = e.seasons || [];
        if (seasonKey === 'atemporal') {
          return es.includes('atemporal') || FOUR_SEASONS.every((fs) => es.includes(fs));
        }
        return es.includes(seasonKey);
      })
      .reduce((acc, e) => acc + Math.max(0, e.targetQuantity || 0), 0);

    const categoryVariety = new Set(matchedGarments.map((g) => g.category)).size;
    const sharePercent =
      scopedGarments.length > 0
        ? Math.round((matchedGarments.length / scopedGarments.length) * 100)
        : 0;

    return {
      season: seasonKey,
      label: SEASON_LABELS[seasonKey],
      uniqueCount: matchedGarments.length,
      sharePercent,
      referenceTarget: refTarget,
      delta: matchedGarments.length - refTarget,
      categoryVariety,
      garmentIds: matchedGarments.map((g) => g.id),
    };
  });

  const fourSeasonRows = seasonGlobalRows.filter((r) => FOUR_SEASONS.includes(r.season));
  const minSeasonVar =
    fourSeasonRows.length > 0 ? Math.min(...fourSeasonRows.map((r) => r.uniqueCount)) : 0;
  const maxSeasonVar =
    fourSeasonRows.length > 0 ? Math.max(...fourSeasonRows.map((r) => r.uniqueCount)) : 0;
  const lowestVarietySeasons =
    maxSeasonVar > minSeasonVar
      ? fourSeasonRows.filter((r) => r.uniqueCount <= minSeasonVar + 1).map((r) => r.season)
      : [];

  const byCategorySeasonMatrix: CategorySeasonMatrixRow[] = CORE_CATEGORIES.filter(
    (c) => filters.category === 'all' || filters.category === c
  ).map((cat) => {
    const inCat = scopedGarments.filter((g) => g.category === cat);
    const bySeason: Record<Season, number> = {
      primavera: 0,
      estiu: 0,
      tardor: 0,
      hivern: 0,
      atemporal: 0,
    };
    let missingSeasonInCat = 0;

    for (const g of inCat) {
      const s = getGarmentSeasonsNormalized(g);
      if (s.length === 0) {
        missingSeasonInCat += 1;
        continue;
      }
      if (s.includes('atemporal') || FOUR_SEASONS.every((fs) => s.includes(fs))) {
        bySeason.atemporal += 1;
      }
      for (const fs of FOUR_SEASONS) {
        if (s.includes(fs) || s.includes('atemporal')) {
          bySeason[fs] += 1;
        }
      }
    }

    let lowestSeason: Season | undefined;
    if (inCat.length > 0) {
      const sortedSeasons = [...FOUR_SEASONS].sort((a, b) => bySeason[a] - bySeason[b]);
      if (bySeason[sortedSeasons[0]] < bySeason[sortedSeasons[sortedSeasons.length - 1]]) {
        lowestSeason = sortedSeasons[0];
      }
    }

    return {
      category: cat,
      label: getReferenceCategoryLabel(cat),
      totalInCategory: inCat.length,
      bySeason,
      missingSeasonCount: missingSeasonInCat,
      lowestSeason,
    };
  });

  // --- Block E: Duplicates & Redundancies ---
  const dismissedMap = new Map<string, DismissedDuplicateRule>();
  (params.dismissedDuplicates || []).forEach((rule) => {
    dismissedMap.set(rule.pairKey, rule);
  });

  const duplicateItems: DuplicateComparisonItem[] = [];
  let dismissedCount = 0;
  let reclassifiedCount = 0;

  for (let i = 0; i < scopedGarments.length; i++) {
    for (let j = i + 1; j < scopedGarments.length; j++) {
      const a = scopedGarments[i];
      const b = scopedGarments[j];
      const evalRes = evaluateDuplicatePair(a, b);
      if (!evalRes) continue;

      const pairKey = makeDuplicatePairKey(a.id, b.id);
      const override = dismissedMap.get(pairKey);
      if (override?.action === 'dismissed') {
        dismissedCount += 1;
        continue;
      }

      if (override?.action === 'useful_variant') {
        reclassifiedCount += 1;
        duplicateItems.push({
          ...evalRes,
          pairKey,
          classification: 'useful_variant',
          reason: `Marcada manualment com a variant útil (${evalRes.matchingSignals[0] || ''}).`,
          isUserReclassified: true,
        });
        continue;
      }

      duplicateItems.push({
        ...evalRes,
        pairKey,
      });
    }
  }

  const classPriority: Record<DuplicateClassification, number> = {
    very_likely_duplicate: 0,
    functional_redundancy: 1,
    useful_variant: 2,
  };
  duplicateItems.sort((a, b) => classPriority[a.classification] - classPriority[b.classification]);

  const possibleDuplicatesCount = duplicateItems.filter(
    (d) =>
      d.classification === 'very_likely_duplicate' ||
      d.classification === 'functional_redundancy'
  ).length;

  // --- Block F: Granular Mancances by Piece Type + Color Coverage ---
  const gapItems: WardrobeGapItem[] = [];
  const pieceRowById = new Map(pieceComparisons.map((p) => [p.entryId, p]));

  for (const entry of scopedEntries) {
    const refQty = Math.max(0, Number(entry.targetQuantity) || 0);
    if (refQty === 0) continue;

    const currentMatched = garmentsByEntryId.get(entry.id) || [];
    const currentCount = currentMatched.length;
    const diff = currentCount - refQty;

    if (diff >= 0) continue;

    const assignedSet = new Set(currentMatched.map((g) => g.id));
    const existingSubstitutes = findExistingSubstitutes(entry, scopedGarments, assignedSet);
    const isOptionalNonCore =
      (entry.category === 'sportswear' || entry.category === 'underwear') &&
      currentCount === 0;

    let severity: GapSeverity = 'moderate';
    if (
      isOptionalNonCore ||
      entry.role === 'experimental' ||
      (currentCount >= 1 && diff === -1) ||
      (existingSubstitutes.length >= 2 && diff === -1)
    ) {
      severity = 'optional';
    } else if (
      currentCount === 0 &&
      refQty >= 2 &&
      existingSubstitutes.length === 0 &&
      entry.role !== 'special'
    ) {
      severity = 'important';
    } else if (
      currentCount === 0 &&
      refQty >= 3 &&
      entry.role === 'special' &&
      existingSubstitutes.length === 0
    ) {
      severity = 'important';
    }

    const rowMeta = pieceRowById.get(entry.id);
    const recommendedColors = rowMeta?.recommendedColors || [];
    const missingReferenceColors = rowMeta?.missingReferenceColors || [];
    const currentColors = rowMeta?.colorBreakdown.map((c) => `${c.color} (${c.count})`) || [];

    const absMissing = Math.abs(diff);
    const occText = (entry.occasions || []).slice(0, 3).join(', ');
    const styleText = (entry.styles || []).slice(0, 3).join(', ');
    const seasonText = (entry.seasons || []).map((s) => SEASON_LABELS[s]).slice(0, 3).join(', ');

    let justification = `Al fons d’armari es preveuen ${refQty} peces d’aquest tipus i en tens ${currentCount} (-${absMissing}).`;
    if (missingReferenceColors.length > 0) {
      justification += ` Tons orientatius pendents: ${missingReferenceColors.join(', ')}.`;
    }
    if (occText) {
      justification += ` Ocasions clau: ${occText.toLowerCase()}.`;
    }
    if (styleText) {
      justification += ` Estils: ${styleText.toLowerCase()}.`;
    }
    if (seasonText) {
      justification += ` Temporades: ${seasonText.toLowerCase()}.`;
    }

    const coverageNote =
      existingSubstitutes.length > 0
        ? `Ja tens ${existingSubstitutes.length} ${
            existingSubstitutes.length === 1 ? 'peça existent' : 'peces existents'
          } que poden assumir parcialment aquesta funció abans d’incorporar res de nou.`
        : undefined;

    gapItems.push({
      id: `gap_${entry.id}`,
      severity,
      entryId: entry.id,
      category: entry.category,
      subcategory: entry.subcategory,
      label: entry.label,
      fitOrCut: entry.fitOrCut,
      referenceImageUrl:
        rowMeta?.referenceImageUrl ||
        getDefaultReferenceImageForSubcategory(entry.category, entry.subcategory),
      recommendedColors,
      currentColors,
      missingReferenceColors,
      matchedGarmentIds: currentMatched.map((g) => g.id),
      currentCount,
      referenceCount: refQty,
      difference: diff,
      affectedStyles: entry.styles || [],
      affectedOccasions: entry.occasions || [],
      affectedSeasons: entry.seasons || [],
      justification,
      existingSubstitutes,
      coverageNote,
    });
  }

  const sevOrder: Record<GapSeverity, number> = { important: 0, moderate: 1, optional: 2 };
  gapItems.sort(
    (a, b) =>
      sevOrder[a.severity] - sevOrder[b.severity] ||
      a.difference - b.difference
  );

  // --- Block G: Granular Sobreexistències by Piece Type + Color Accumulation + Structural Imbalances ---
  const excessesAndImbalances: ExcessImbalanceItem[] = [];

  // 1. Exact Piece-Type Overstock (piece_excess) - most specific & actionable
  const overstockPieces = pieceComparisons
    .filter((p) => p.referenceTarget > 0 && p.delta >= 1)
    .sort((a, b) => b.delta - a.delta || b.realCount - a.realCount);

  for (const p of overstockPieces) {
    const colorSummary = p.colorBreakdown.map((c) => `${c.color} (${c.count})`).join(', ');
    const missingHint =
      p.missingReferenceColors.length > 0
        ? ` Tot i l’excés en quantitat, no hi apareixen aquests tons previstos: ${p.missingReferenceColors.slice(0, 3).join(', ')}.`
        : '';
    excessesAndImbalances.push({
      id: `exc_piece_${p.entryId}`,
      kind: 'piece_excess',
      title: p.label,
      metric: `${p.realCount} reals vs ${p.referenceTarget} ref. (+${p.delta})`,
      summary: `Supera en ${p.delta} ${
        p.delta === 1 ? 'peça' : 'peces'
      } la referència d’aquest tipus concret. Colors actuals: ${colorSummary}.${missingHint}`,
      category: p.category,
      subcategory: p.subcategory,
      pieceLabel: p.label,
      referenceImageUrl: p.referenceImageUrl,
      colorBreakdown: p.colorBreakdown,
      garmentIds: p.garmentIds,
    });
  }

  // 2. Color Concentration inside a specific Piece Type (color_excess_in_piece)
  for (const p of pieceComparisons) {
    if (p.colorBreakdown.length === 0) continue;
    const topColor = p.colorBreakdown[0];
    const hasHeavySameColor =
      topColor.count >= 3 ||
      (topColor.count >= 2 && p.realCount >= 2 && p.missingReferenceColors.length > 0 && p.delta <= 0);
    if (!hasHeavySameColor) continue;

    // Avoid redundant noise if piece_excess already says it's all one single color and realCount === topColor.count
    if (p.delta >= 1 && p.colorBreakdown.length === 1 && p.missingReferenceColors.length === 0) {
      continue;
    }

    excessesAndImbalances.push({
      id: `exc_color_${p.entryId}_${topColor.color}`,
      kind: 'color_excess_in_piece',
      title: `Concentració en ${topColor.color.toLowerCase()} dins de «${p.label}»`,
      metric: `${topColor.count} de ${p.realCount} peces en ${topColor.color}`,
      summary: `${topColor.count} peces d’aquesta mateixa tipologia comparteixen el color ${topColor.color.toLowerCase()}.${
        p.missingReferenceColors.length > 0
          ? ` Mentrestant falten tons complementaris previstos (${p.missingReferenceColors.slice(0, 3).join(', ')}).`
          : ' Revisa si es diferencien prou per teixit o tall.'
      }`,
      category: p.category,
      subcategory: p.subcategory,
      pieceLabel: p.label,
      referenceImageUrl: p.referenceImageUrl,
      colorBreakdown: p.colorBreakdown,
      garmentIds: topColor.garmentIds,
    });
  }

  // 3. Unplanned Piece Types (owned garments matching 0 active reference entries)
  const unmatchedBySub = new Map<string, Garment[]>();
  for (const g of unmatchedGarments) {
    const key = `${g.category}::${g.subcategory}`;
    const list = unmatchedBySub.get(key) || [];
    list.push(g);
    unmatchedBySub.set(key, list);
  }
  for (const [key, list] of unmatchedBySub.entries()) {
    if (list.length < 2) continue;
    const [cat, sub] = key.split('::');
    const breakdown = buildColorBreakdown(list);
    excessesAndImbalances.push({
      id: `exc_unplanned_${key}`,
      kind: 'unplanned_piece_type',
      title: `${getSubcategoryLabelCa(sub)}: fora del fons d'armari`,
      metric: `${list.length} peces sense objectiu definit`,
      summary: `Tens ${list.length} peces de tipus ${getSubcategoryLabelCa(sub).toLowerCase()} que no figuren al teu fons d’armari actiu (${breakdown
        .map((b) => `${b.color}: ${b.count}`)
        .join(', ')}). Pots afegir-ne el tipus al fons d’armari o revisar-ne l’acumulació.`,
      category: cat as ReferenceCategoryKey,
      subcategory: sub,
      referenceImageUrl: getDefaultReferenceImageForSubcategory(cat as ReferenceCategoryKey, sub),
      colorBreakdown: breakdown,
      garmentIds: list.map((g) => g.id),
    });
  }

  // 4. Broad Category excess (only when >= 2 above category sum)
  for (const catRow of categoryComparisons) {
    if (catRow.status === 'excess' && catRow.delta >= 2) {
      excessesAndImbalances.push({
        id: `exc_cat_${catRow.category}`,
        kind: 'category_excess',
        title: `Total de categoria «${catRow.label}» per sobre de la referència`,
        metric: `${catRow.realCount} reals vs ${catRow.referenceTarget} ref. (+${catRow.delta})`,
        summary: `En conjunt, aquesta categoria supera en ${catRow.delta} peces el volum global definit.`,
        category: catRow.category,
        garmentIds: catRow.garmentIds,
      });
    }
  }

  // 5. Excessive style concentration
  if (scopedGarments.length >= 6 && styleRows.length >= 2) {
    const topStyle = styleRows[0];
    if (topStyle && topStyle.sharePercent >= 65 && topStyle.referenceTarget < topStyle.uniqueCount) {
      excessesAndImbalances.push({
        id: `imb_style_${topStyle.style}`,
        kind: 'style_concentration',
        title: `Alta concentració en estil ${topStyle.style}`,
        metric: `${topStyle.sharePercent}% de les peces (${topStyle.uniqueCount}/${scopedGarments.length})`,
        summary: `Més de dos terços de les peces analitzades pertanyen a l’estil ${topStyle.style}, mentre que altres estils del teu fons d’armari tenen menys presència.`,
        garmentIds: topStyle.garmentIds,
      });
    }
  }

  // 6. Seasonal imbalance
  if (fourSeasonRows.length === 4 && scopedGarments.length >= 6) {
    const sorted = [...fourSeasonRows].sort((a, b) => b.uniqueCount - a.uniqueCount);
    const highest = sorted[0];
    const lowest = sorted[sorted.length - 1];
    if (highest.uniqueCount >= Math.max(4, lowest.uniqueCount * 2)) {
      excessesAndImbalances.push({
        id: `imb_season_${lowest.season}`,
        kind: 'seasonal_imbalance',
        title: `Desequilibri entre ${highest.label} i ${lowest.label}`,
        metric: `${highest.uniqueCount} peces a ${highest.label} vs ${lowest.uniqueCount} a ${lowest.label}`,
        summary: `L’armari concentra molt més volum a ${highest.label.toLowerCase()} que a ${lowest.label.toLowerCase()} respecte al fons d’armari.`,
        garmentIds: lowest.garmentIds,
      });
    }
  }

  // 7. Occasion imbalance
  if (occasionRows.length >= 3 && scopedGarments.length >= 6) {
    const topOcc = occasionRows[0];
    const lowOcc = occasionRows.find((o) => o.referenceTarget >= 2 && o.uniqueCount <= 1);
    if (topOcc && lowOcc && topOcc.uniqueCount >= lowOcc.uniqueCount * 4) {
      excessesAndImbalances.push({
        id: `imb_occ_${lowOcc.occasion}`,
        kind: 'occasion_imbalance',
        title: `Desequilibri cap a ${topOcc.occasion} enfront de ${lowOcc.occasion}`,
        metric: `${topOcc.uniqueCount} peces per a ${topOcc.occasion} vs ${lowOcc.uniqueCount} per a ${lowOcc.occasion}`,
        summary: `La majoria de peces cobreixen ${topOcc.occasion.toLowerCase()}, mentre que ${lowOcc.occasion.toLowerCase()} té molt poca varietat disponible.`,
        garmentIds: lowOcc.garmentIds,
      });
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    filtersApplied: filters,
    summary: {
      totalOwnedGarments: owned.length,
      filteredUniqueGarments: scopedGarments.length,
      categoriesCovered,
      totalReferenceCategories: categoryComparisons.length,
      referenceTotalTarget: totalTargetAcrossEntries,
      coveragePercent,
      categoriesWithExcess,
      categoriesWithGaps,
      possibleDuplicatesCount,
      pendingClassificationCount,
      missingStyleCount,
      missingSeasonCount,
      missingOccasionCount,
      categoryComparisons,
      pieceComparisons,
    },
    styleStats: {
      totalUniqueInScope: scopedGarments.length,
      multiStyleGarmentCount,
      pendingClassificationCount: missingStyleCount,
      predominantStyles,
      underrepresentedStyles,
      items: styleRows,
    },
    occasionStats: {
      totalUniqueInScope: scopedGarments.length,
      totalAssignments: totalOccasionAssignments,
      multiOccasionGarmentCount,
      pendingClassificationCount: missingOccasionCount,
      wellCoveredOccasions,
      lowVarietyOccasions,
      gapOccasions,
      items: occasionRows,
    },
    seasonStats: {
      totalUniqueInScope: scopedGarments.length,
      pendingClassificationCount: missingSeasonCount,
      lowestVarietySeasons,
      global: seasonGlobalRows,
      byCategory: byCategorySeasonMatrix,
    },
    duplicates: {
      items: duplicateItems,
      dismissedCount,
      reclassifiedCount,
    },
    gaps: {
      items: gapItems,
    },
    excessesAndImbalances: {
      items: excessesAndImbalances,
    },
    unclassifiedSuggestions: {
      items: unclassifiedSuggestions,
    },
  };
}
