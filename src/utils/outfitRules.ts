import type {
  AnchorCompatibilityCheckResult,
  DiscardedCandidateSummary,
  Garment,
  GarmentCompatibilitySettings,
  GarmentObjectiveTraits,
  GarmentPersonalPreference,
  GarmentRotationStats,
  GarmentStructureLevel,
  GarmentVolumeProportion,
  GarmentWeight,
  LayerRoleKey,
  OutfitCreativityLevel,
  OutfitDiagnosticTrace,
  OutfitDimensionScores,
  PersonalPreferencesProfile,
  RecommendationScoreWeights,
  WardrobeCoverageDiagnostics,
} from '../types/wardrobe.ts';
import {
  canonicalizeColorKey,
  DEFAULT_RECOMMENDATION_WEIGHTS,
  evaluateGarmentCompatibilityMatrix,
  evaluatePersonalColorCompatibility,
  makeCanonicalColorPairKey,
  normalizePrefText,
} from './personalPreferences.ts';
import {
  computeWardrobeCoverageDiagnostics,
  getOutfitRotationScore0to100,
  selectStratifiedCandidatePool,
} from './wardrobeRotation.ts';

export const RECOMMENDATION_SCORE_WEIGHTS: RecommendationScoreWeights = {
  ...DEFAULT_RECOMMENDATION_WEIGHTS,
};
export const DEFAULT_QUALITY_THRESHOLD = 46;

export interface OutfitColorItem {
  id?: string;
  name?: string;
  category?: string;
  subcategory?: string;
  primaryColor?: string;
  color?: string;
  secondaryColors?: string[];
  pattern?: string;
  season?: string[];
  style?: string | string[];
  occasions?: string[];
  formality?: string | string[];
  material?: string;
  notes?: string;
  tags?: string[];
  wearCount?: number;
  status?: string;
  objectiveTraits?: GarmentObjectiveTraits;
  personalPreference?: GarmentPersonalPreference;
  garmentCompatibility?: GarmentCompatibilitySettings;
}

const DENIM_GARMENT_REGEX =
  /(?:^|[^\p{L}\p{N}])(texans?|tex[àa]|texan[ea]s?|vaqueros?|vaquer[ao]s?|jeans?|denim|chambray)(?=$|[^\p{L}\p{N}])/iu;
const NAVY_PRIMARY_REGEX =
  /(?:^|[^\p{L}\p{N}])(blau\s+mar[íi]|azul\s+marino|mar[íi]|marino|navy(?:\s+blue)?)(?=$|[^\p{L}\p{N}])/iu;
const NAVY_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(blau\s+mar[íi]|azul\s+marino|navy(?:\s+blue)?)(?=$|[^\p{L}\p{N}])/iu;
const BLACK_REGEX =
  /(?:^|[^\p{L}\p{N}])(negres?|negr[ao]s?|black|azabache|jet)(?=$|[^\p{L}\p{N}])/iu;

export function isDenimGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (item.subcategory === 'jeans') return true;
  const fields = [
    item.name || '',
    item.primaryColor || '',
    item.color || '',
    item.material || '',
    ...(Array.isArray(item.secondaryColors) ? item.secondaryColors : []),
    ...(Array.isArray(item.tags) ? item.tags : []),
  ]
    .filter(Boolean)
    .join(' ');
  return Boolean(fields && DENIM_GARMENT_REGEX.test(fields));
}

export function isJeansGarment(item?: OutfitColorItem | null): boolean {
  return isDenimGarment(item);
}

export function isNavyColor(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const colorFields = [
    item.primaryColor || '',
    item.color || '',
    ...(Array.isArray(item.secondaryColors) ? item.secondaryColors : []),
  ]
    .join(' ')
    .trim();

  if (colorFields && NAVY_PRIMARY_REGEX.test(colorFields)) {
    return true;
  }
  if (item.name && NAVY_NAME_REGEX.test(item.name)) {
    return true;
  }
  return false;
}

export function isBlackColor(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const colorFields = [
    item.primaryColor || '',
    item.color || '',
    ...(Array.isArray(item.secondaryColors) ? item.secondaryColors : []),
  ]
    .join(' ')
    .trim();

  if (colorFields && BLACK_REGEX.test(colorFields)) {
    return true;
  }
  if (item.name && BLACK_REGEX.test(item.name)) {
    return true;
  }
  return false;
}

export interface NavyBlackConflictResult {
  conflict: boolean;
  navyItems: OutfitColorItem[];
  blackItems: OutfitColorItem[];
}

/**
 * Rule: Navy blue ("blau marí" / "azul marino") and black ("negre" / "negro")
 * cannot be combined in the same outfit, except for denim garments or denim-colored pieces ("texà" / "denim").
 */
export function hasNavyBlackConflict(
  items: Array<OutfitColorItem | null | undefined>
): NavyBlackConflictResult {
  const validItems = items.filter((item): item is OutfitColorItem => Boolean(item));
  const nonJeansItems = validItems.filter((item) => !isJeansGarment(item));

  const navyItems = nonJeansItems.filter((item) => isNavyColor(item));
  const blackItems = nonJeansItems.filter((item) => isBlackColor(item));

  const distinctPairConflict =
    navyItems.length > 0 &&
    blackItems.length > 0 &&
    navyItems.some((n) => blackItems.some((b) => n !== b));

  return {
    conflict: distinctPairConflict,
    navyItems,
    blackItems,
  };
}

export function canCombineWithOutfit(
  candidate: OutfitColorItem | null | undefined,
  currentItems: Array<OutfitColorItem | null | undefined>
): boolean {
  if (!candidate) return true;
  return !hasNavyBlackConflict([...currentItems, candidate]).conflict;
}

export interface OutfitSignatureInput {
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
}

export function getOutfitExactSignature(outfit: OutfitSignatureInput): string {
  const parts = [
    `1p:${outfit.onePieceId || ''}`,
    `t:${outfit.topId || ''}`,
    `b:${outfit.bottomId || ''}`,
    ...(outfit.midLayerId ? [`ml:${outfit.midLayerId}`] : []),
    `ow:${outfit.outerwearId || ''}`,
    `fw:${outfit.footwearId || ''}`,
    `bg:${outfit.bagId || ''}`,
  ];
  return parts.join('|');
}

export function getOutfitCoreSignature(outfit: OutfitSignatureInput): string {
  const parts = [
    `1p:${outfit.onePieceId || ''}`,
    `t:${outfit.topId || ''}`,
    `b:${outfit.bottomId || ''}`,
    ...(outfit.midLayerId ? [`ml:${outfit.midLayerId}`] : []),
    `fw:${outfit.footwearId || ''}`,
    `bg:${outfit.bagId || ''}`,
  ];
  return parts.join('|');
}

export function isOutfitInDislikedList(
  outfit: OutfitSignatureInput,
  dislikedSignatures: Set<string>
): boolean {
  if (dislikedSignatures.size === 0) return false;
  return (
    dislikedSignatures.has(getOutfitExactSignature(outfit)) ||
    dislikedSignatures.has(getOutfitCoreSignature(outfit))
  );
}

const TIGHTS_REQUIRED_SUBCATS = new Set(['shorts', 'skirt', 'dress']);
const SKIRT_OR_SHORTS_SUBCATS = new Set(['shorts', 'skirt']);
const PANTS_SUBCATS = new Set(['trousers', 'jeans', 'jumpsuit']);

const TIGHTS_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(mit(?:ja|ges|jes)|medi(?:a|as)|pant[iy]e?s?|leotards?|leotardos?|collants?|tights|calces)(?=$|[^\p{L}\p{N}])/iu;
const SKIRT_OR_SHORTS_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(shorts?|bermud[ae]s?|faldilla|falda|skirt)(?=$|[^\p{L}\p{N}])/iu;
const DRESS_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(vestits?|vestidos?|dress)(?=$|[^\p{L}\p{N}])/iu;
const SHORT_SKIRT_DRESS_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(shorts?|bermud[ae]s?|faldilla|falda|skirt|vestits?|vestidos?|dress|pichis?|pinafores?)(?=$|[^\p{L}\p{N}])/iu;
const PANTS_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(pantal[oó]n?s?|texans?|tex[àa]|vaqueros?|jeans|trousers?|pants?|leggings?|culottes?|granota|mono|jumpsuit|cargo|chino|palazzo|jogger|xandall|ch[aá]ndal|malles?|mallas?|wide\s*leg|petos?|dungarees?|overalls?)(?=$|[^\p{L}\p{N}])/iu;
const PETO_PICHI_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(petos?|pichis?|dungarees?|overalls?|pinafores?)(?=$|[^\p{L}\p{N}])/iu;
const PICHI_SKIRT_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(pichis?|pinafores?)(?=$|[^\p{L}\p{N}])/iu;
const DENIM_TEXT_REGEX =
  /(?:^|[^\p{L}\p{N}])(denim|texan[ao]?s?|tex[àa]|vaquer[ao]?s?|chambray)(?=$|[^\p{L}\p{N}])/iu;
const SHIRT_TEXT_REGEX =
  /(?:^|[^\p{L}\p{N}])(camis[ae]s?|blus[ae]s?|shirts?)(?=$|[^\p{L}\p{N}])/iu;
const TSHIRT_TEXT_REGEX =
  /(?:^|[^\p{L}\p{N}])(samarret[ae]s?|camiset[ae]s?|t[\s-]?shirts?)(?=$|[^\p{L}\p{N}])/iu;
const OVERSHIRT_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(sobrecamis[ae]s?|overshirts?|shackets?)(?=$|[^\p{L}\p{N}])/iu;
const WINTER_SECOND_LAYER_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(jerseis?|jerseys?|sweaters?|pullovers?|c[àa]rdigans?|cardigans?|rebec(?:a|ques)?)(?=$|[^\p{L}\p{N}])/iu;
const WINTER_THIRD_LAYER_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(abrics?|abrigos?|coats?|jaquet(?:a|es)|chaquet(?:a|as)|jackets?|plumas|plum[íi]fer|parka|anorak|cazadora|biker|perfecto)(?=$|[^\p{L}\p{N}])/iu;

export function getSeasonFromDate(date: Date = new Date()): 'primavera' | 'estiu' | 'tardor' | 'hivern' {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  if ((month === 3 && day >= 20) || month === 4 || month === 5 || (month === 6 && day <= 20)) {
    return 'primavera';
  }
  if ((month === 6 && day >= 21) || month === 7 || month === 8 || (month === 9 && day <= 22)) {
    return 'estiu';
  }
  if ((month === 9 && day >= 23) || month === 10 || month === 11 || (month === 12 && day <= 20)) {
    return 'tardor';
  }
  return 'hivern';
}

export function isWinterOutfitMode(seasons?: string[] | string | null): boolean {
  if (!seasons) return false;
  const list = (Array.isArray(seasons) ? seasons : String(seasons).split(/[,;]+/))
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean);
  if (list.length === 0) return false;
  if (hasAtemporalSeason(list)) return false;
  return list.includes('hivern') && !list.includes('estiu') && !list.includes('primavera');
}

export function isPichiSkirtGarment(item?: OutfitColorItem | null): boolean {
  if (!item || !item.name) return false;
  return PICHI_SKIRT_NAME_REGEX.test(item.name);
}

export function isPetoOrPichiGarment(item?: OutfitColorItem | null): boolean {
  if (!item || !item.name) return false;
  return PETO_PICHI_NAME_REGEX.test(item.name);
}

export function isDenimShirtGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const sub = (item.subcategory || '').toLowerCase();
  if (item.category !== 'tops' && sub !== 'shirt' && sub !== 'shirt_blouse') return false;
  if (sub === 't_shirt' || sub === 'top' || sub === 'sweater' || sub === 'cardigan' || sub === 'sweatshirt') {
    return false;
  }
  const isShirt = sub === 'shirt' || sub === 'shirt_blouse' || Boolean(item.name && SHIRT_TEXT_REGEX.test(item.name));
  if (!isShirt) return false;
  const haystack = `${item.name || ''} ${item.material || ''}`.trim();
  return Boolean(haystack) && DENIM_TEXT_REGEX.test(haystack);
}

export function isOvershirtLayerGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (item.subcategory === 'overshirt') return true;
  if (item.name && OVERSHIRT_NAME_REGEX.test(item.name)) return true;
  return isDenimShirtGarment(item);
}

const SWEATSHIRT_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(dessuador[ae]s?|sudader[ae]s?|hoodies?|sweatshirts?)(?=$|[^\p{L}\p{N}])/iu;
const THIN_LIGHT_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(fi|fina|fins|fines|lleuger[ae]?|liger[ao]?|thin|fine|lightweight|punt fi|punto fino|canal[eé])(?=$|[^\p{L}\p{N}])/iu;
const HEAVY_THICK_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(gruixu[td][ae]?s?|grues[ao]s?|thick|heavy|chunky|oversize|plum[íi]fer|parka|llana gruixuda)(?=$|[^\p{L}\p{N}])/iu;
const BLAZER_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(blazers?|american[ae]s?)(?=$|[^\p{L}\p{N}])/iu;
const TRENCH_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(gabardin[ae]s?|gavardin[ae]s?|trench(?:es)?)(?=$|[^\p{L}\p{N}])/iu;

export interface ContextualLayerCapabilities {
  primaryRole: LayerRoleKey | 'none';
  alternativeRoles: LayerRoleKey[];
  allRoles: LayerRoleKey[];
  effectiveWeight: GarmentWeight;
  volume: GarmentVolumeProportion;
  structure: GarmentStructureLevel;
}

export function getContextualLayerCapabilities(
  item?: OutfitColorItem | null
): ContextualLayerCapabilities {
  if (!item) {
    return {
      primaryRole: 'none',
      alternativeRoles: [],
      allRoles: [],
      effectiveWeight: 'medium',
      volume: 'balanced',
      structure: 'medium',
    };
  }

  const sub = (item.subcategory || '').toLowerCase();
  const cat = (item.category || '').toLowerCase();
  const name = item.name || '';
  const text = `${name} ${item.material || ''} ${item.notes || ''}`.trim();

  // Infer physical weight, volume, and structure from explicit objectiveTraits or safe heuristics
  let effectiveWeight: GarmentWeight = item.objectiveTraits?.garmentWeight || 'medium';
  if (!item.objectiveTraits?.garmentWeight) {
    if (
      sub === 't_shirt' ||
      sub === 'top' ||
      sub === 'shirt' ||
      sub === 'blouse' ||
      sub === 'shirt_blouse' ||
      THIN_LIGHT_NAME_REGEX.test(text)
    ) {
      effectiveWeight = 'light';
    } else if (sub === 'coat' || HEAVY_THICK_NAME_REGEX.test(text)) {
      effectiveWeight = 'heavy';
    }
  }

  let volume: GarmentVolumeProportion = item.objectiveTraits?.volumeProportion || 'balanced';
  if (!item.objectiveTraits?.volumeProportion) {
    if (item.objectiveTraits?.silhouette === 'fitted') volume = 'slim';
    else if (item.objectiveTraits?.silhouette === 'oversize' || /\boversize\b/i.test(text)) {
      volume = 'voluminous';
    }
  }

  let structure: GarmentStructureLevel = item.objectiveTraits?.structureLevel || 'medium';
  if (!item.objectiveTraits?.structureLevel) {
    if (sub === 'blazer' || sub === 'coat' || sub === 'trench') structure = 'structured';
    else if (sub === 'cardigan' || sub === 't_shirt' || sub === 'top') structure = 'unstructured';
  }

  // Strictly forbid sweater / sweatshirt / cardigan from EVER classifying as first_layer
  const isStrictMidOnlyBase =
    sub === 'sweater' ||
    sub === 'cardigan' ||
    sub === 'sweatshirt' ||
    (name && (WINTER_SECOND_LAYER_NAME_REGEX.test(name) || SWEATSHIRT_NAME_REGEX.test(name)));

  let primaryRole: LayerRoleKey | 'none' = 'none';
  const altSet = new Set<LayerRoleKey>();

  if (cat === 'tops' || cat === 'outerwear') {
    if (sub === 'coat' || sub === 'trench' || TRENCH_NAME_REGEX.test(name)) {
      primaryRole = 'third_layer';
    } else if (sub === 'jacket') {
      primaryRole = 'third_layer';
    } else if (sub === 'blazer' || BLAZER_NAME_REGEX.test(name)) {
      primaryRole = 'third_layer';
      altSet.add('second_layer');
    } else if (sub === 'overshirt' || isDenimShirtGarment(item) || OVERSHIRT_NAME_REGEX.test(name)) {
      primaryRole = 'second_layer';
      altSet.add('third_layer');
    } else if (sub === 'cardigan' || (name && /\b(càrdigan|cardigan|rebeca)\b/i.test(name))) {
      primaryRole = 'second_layer';
      altSet.add('third_layer');
    } else if (sub === 'sweater' || sub === 'sweatshirt' || sub === 'vest' || isStrictMidOnlyBase) {
      primaryRole = 'second_layer';
    } else if (
      sub === 't_shirt' ||
      sub === 'top' ||
      sub === 'shirt' ||
      sub === 'blouse' ||
      sub === 'shirt_blouse' ||
      cat === 'tops'
    ) {
      primaryRole = 'first_layer';
    }
  }

  // Respect user's explicit objectiveTraits role overrides, while preserving the hard rule that
  // sweaters/sweatshirts/cardigans/coats/jackets never become first_layer.
  if (item.objectiveTraits?.primaryLayerRole) {
    const reqPrimary = item.objectiveTraits.primaryLayerRole;
    if (!(reqPrimary === 'first_layer' && (isStrictMidOnlyBase || cat === 'outerwear'))) {
      if (primaryRole !== 'none' && primaryRole !== reqPrimary) {
        altSet.add(primaryRole);
      }
      primaryRole = reqPrimary;
    }
  }
  for (const r of item.objectiveTraits?.alternativeLayerRoles || []) {
    if (r === 'first_layer' && (isStrictMidOnlyBase || cat === 'outerwear')) continue;
    if (r !== primaryRole) altSet.add(r);
  }

  const allRoles =
    primaryRole === 'none'
      ? Array.from(altSet)
      : [primaryRole, ...Array.from(altSet).filter((r) => r !== primaryRole)];

  return {
    primaryRole,
    alternativeRoles: Array.from(altSet),
    allRoles,
    effectiveWeight,
    volume,
    structure,
  };
}

export function canGarmentServeLayerRole(
  item: OutfitColorItem | null | undefined,
  role: LayerRoleKey
): boolean {
  if (!item) return false;
  return getContextualLayerCapabilities(item).allRoles.includes(role);
}

export function isWinterFirstLayerGarment(item?: OutfitColorItem | null): boolean {
  if (!item || item.category !== 'tops') return false;
  const sub = (item.subcategory || '').toLowerCase();
  if (
    sub === 'overshirt' ||
    sub === 'sweater' ||
    sub === 'cardigan' ||
    sub === 'sweatshirt' ||
    sub === 'vest'
  ) {
    return false;
  }
  if (
    item.name &&
    (OVERSHIRT_NAME_REGEX.test(item.name) ||
      WINTER_SECOND_LAYER_NAME_REGEX.test(item.name) ||
      SWEATSHIRT_NAME_REGEX.test(item.name))
  ) {
    return false;
  }
  if (sub === 't_shirt' || sub === 'shirt' || sub === 'blouse' || sub === 'shirt_blouse' || sub === 'top') {
    return canGarmentServeLayerRole(item, 'first_layer');
  }
  if (item.name && (SHIRT_TEXT_REGEX.test(item.name) || TSHIRT_TEXT_REGEX.test(item.name))) {
    return true;
  }
  return canGarmentServeLayerRole(item, 'first_layer');
}

export function isWinterSecondLayerGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const sub = (item.subcategory || '').toLowerCase();
  if (sub === 'coat' || sub === 'trench' || sub === 'jacket') return false;
  if (sub === 'sweater' || sub === 'cardigan' || sub === 'sweatshirt' || sub === 'vest') {
    return true;
  }
  return canGarmentServeLayerRole(item, 'second_layer');
}

export function isWinterThirdLayerGarment(
  item?: OutfitColorItem | null,
  midLayer?: OutfitColorItem | null
): boolean {
  if (!item) return false;
  const sub = (item.subcategory || '').toLowerCase();
  // Coat, jacket, trench, blazer are native winter 3rd layers
  if (item.category === 'outerwear') {
    if (sub === 'overshirt') {
      return canGarmentServeLayerRole(item, 'third_layer') && (!midLayer || getContextualLayerCapabilities(midLayer).effectiveWeight === 'light');
    }
    if (sub === 'jacket' || sub === 'coat' || sub === 'trench' || sub === 'blazer') {
      if (sub === 'blazer' && midLayer) {
        const midCaps = getContextualLayerCapabilities(midLayer);
        if (midCaps.effectiveWeight === 'heavy' || midCaps.volume === 'voluminous') {
          return false;
        }
      }
      return true;
    }
    if (item.name && WINTER_THIRD_LAYER_NAME_REGEX.test(item.name)) return true;
  }
  // Contextual multi-role: Cardigan worn as 3rd layer over a light/thin intermediate layer (e.g. shirt + fine sweater + cardigan)
  if (
    canGarmentServeLayerRole(item, 'third_layer') &&
    (sub === 'cardigan' || (item.name && /\b(càrdigan|cardigan|rebeca)\b/i.test(item.name)))
  ) {
    if (!midLayer) {
      return item.objectiveTraits?.primaryLayerRole === 'third_layer' ||
        (item.objectiveTraits?.alternativeLayerRoles || []).includes('third_layer');
    }
    const midSub = (midLayer.subcategory || '').toLowerCase();
    const midCaps = getContextualLayerCapabilities(midLayer);
    return (
      midLayer.id !== item.id &&
      (midSub === 'sweater' || midSub === 'vest' || midSub === 'top') &&
      midCaps.effectiveWeight !== 'heavy' &&
      midCaps.volume !== 'voluminous'
    );
  }
  return false;
}

export function isValidMidLayerGarment(
  item?: OutfitColorItem | null,
  seasons?: string[] | string | null
): boolean {
  if (!item) return false;
  if (isWinterOutfitMode(seasons)) {
    return isWinterSecondLayerGarment(item);
  }
  return isOvershirtLayerGarment(item) || isWinterSecondLayerGarment(item) || canGarmentServeLayerRole(item, 'second_layer');
}

export function isLightBaseTopForLayering(item?: OutfitColorItem | null): boolean {
  if (!item || item.category !== 'tops') return false;
  if (isOvershirtLayerGarment(item)) return false;
  const sub = (item.subcategory || '').toLowerCase();
  if (sub === 'cardigan' || sub === 'vest' || sub === 'sweater' || sub === 'sweatshirt') {
    return false;
  }
  return true;
}

export function validateContextualLayering(
  slots: {
    top?: OutfitColorItem | null;
    midLayer?: OutfitColorItem | null;
    outerwear?: OutfitColorItem | null;
    onePiece?: OutfitColorItem | null;
  } | undefined,
  items: OutfitColorItem[],
  winterMode: boolean
): { valid: boolean; reasonCode?: string } {
  const validItems = items.filter(Boolean);
  // 1. Check duplicate piece across slots
  if (slots) {
    const slotIds = [slots.onePiece?.id, slots.top?.id, slots.midLayer?.id, slots.outerwear?.id].filter(
      (id): id is string => Boolean(id)
    );
    if (new Set(slotIds).size !== slotIds.length) {
      return { valid: false, reasonCode: 'rule_b_duplicate_layer_piece' };
    }

    // 2. Sweaters/sweatshirts/cardigans/outerwear must NEVER sit in first_layer (`top` slot)
    if (slots.top && !isWinterFirstLayerGarment(slots.top)) {
      const sub = (slots.top.subcategory || '').toLowerCase();
      if (
        sub === 'sweater' ||
        sub === 'sweatshirt' ||
        sub === 'cardigan' ||
        slots.top.category === 'outerwear'
      ) {
        return { valid: false, reasonCode: 'rule_b_invalid_first_layer' };
      }
    }

    // 3. Physical compatibility between 2nd and 3rd layer
    if (slots.midLayer) {
      const midSub = (slots.midLayer.subcategory || '').toLowerCase();
      if (midSub === 'coat' || midSub === 'trench') {
        return { valid: false, reasonCode: 'rule_b_coat_in_mid_layer' };
      }
      if (!canGarmentServeLayerRole(slots.midLayer, 'second_layer') && !isWinterSecondLayerGarment(slots.midLayer)) {
        return { valid: false, reasonCode: 'rule_b_invalid_second_layer' };
      }
    }

    if (slots.outerwear) {
      const owSub = (slots.outerwear.subcategory || '').toLowerCase();
      if (!canGarmentServeLayerRole(slots.outerwear, 'third_layer') && !isWinterThirdLayerGarment(slots.outerwear, slots.midLayer)) {
        return { valid: false, reasonCode: 'rule_b_invalid_third_layer' };
      }
      if (slots.midLayer) {
        const midCaps = getContextualLayerCapabilities(slots.midLayer);
        const owCaps = getContextualLayerCapabilities(slots.outerwear);
        // Fitted/light outer layer (e.g. fitted blazer or cardigan) cannot go over heavy or voluminous mid-layer
        if (
          (owSub === 'blazer' || owSub === 'cardigan' || owCaps.volume === 'slim') &&
          (midCaps.effectiveWeight === 'heavy' || midCaps.volume === 'voluminous')
        ) {
          return { valid: false, reasonCode: 'rule_b_layer_volume_clash' };
        }
        // Coat/jacket outer shouldn't be lighter + tighter than a heavy coat midLayer
        if (midCaps.effectiveWeight === 'heavy' && owCaps.effectiveWeight === 'light') {
          return { valid: false, reasonCode: 'rule_b_layer_weight_order' };
        }
      }
    }
  }

  // 4. Winter mode 3-layer warmth check (supports peto/pichi + 1st/2nd/3rd and contextual 3rd layers)
  if (winterMode) {
    if (slots) {
      if (
        !isWinterFirstLayerGarment(slots.top) ||
        !isWinterSecondLayerGarment(slots.midLayer) ||
        !isWinterThirdLayerGarment(slots.outerwear, slots.midLayer)
      ) {
        return { valid: false, reasonCode: 'rule_b_winter_3_layers' };
      }
    } else {
      const hasL1 = validItems.some((g) => isWinterFirstLayerGarment(g));
      const l2Items = validItems.filter((g) => isWinterSecondLayerGarment(g));
      const hasL2 = l2Items.length > 0;
      const hasL3 = validItems.some((g) =>
        isWinterThirdLayerGarment(
          g,
          l2Items.find((m) => m.id !== g.id)
        )
      );
      if (!hasL1 || !hasL2 || !hasL3) {
        return { valid: false, reasonCode: 'rule_b_winter_3_layers' };
      }
    }
  }

  return { valid: true };
}

const PLAIN_PATTERN_REGEX =
  /^(?:llis|llisa|llises|llisos|liso|lisa|lisos|lisas|plain|solid|unicolor|monocolor|sense\s+estampat|sin\s+estampado|b[àa]sic[ao]?s?|neutr[eo]s?|opac[ao]?s?|opaque|transparents?|semitransparents?|sheer|tupida?s?|cristall?|mate|matte|canal[eé]|ribbed|plisat|plisada|plisades|plisats|plisado|plisados|plisadas|pleated|tul|tulle|gasa|set[íi]|sat[ée]n|vellut|terciopelo|cuir|pell|efecte\s+pell|polipell|punt|textura|texturitzat|texturada)$/i;

const PLEATED_PATTERN_REGEX =
  /(?:^|[^\p{L}\p{N}])(plisat|plisada|plisades|plisats|plisado|plisados|plisadas|pleated)(?=$|[^\p{L}\p{N}])/iu;

const PATTERN_KEYWORDS_REGEX =
  /(?:^|[^\p{L}\p{N}])(estampa(?:t|da|ts|des|do|dos|das)?|printed?|pattern(?:ed)?|ratll(?:a|es)|raya(?:s)?|strip(?:e|ed|es)|quadr(?:e|es)|cuadr(?:o|os)|vichy|gingham|tart[àa]n?|pr[íi]ncep\s+de\s+gal|pota\s+de\s+gall|pata\s+de\s+gallo|houndstooth|pied\s+de\s+poule|llunar(?:s)?|lunar(?:es)?|topos?|polka|dots?|flor(?:s|es|al)?|bot[àa]nic[ao]?|animal\s*print|leopard(?:o)?|zebra|cebra|serp(?:iente)?|snake|tigre|paisley|cachemir|caixmir|geom[èe]tric[ao]?|espiga|herringbone|reixeta|rejilla|fishnet|plumet(?:i|is)?|encaix|encaje|lace|calat|calada|brodat|bordado|jacquard|tie[\s-]?dye|camuflatge|camuflaje|rombes|rombos|argyle|fantasia|fantas[íi]a|cors|corazones|estrelles|estrellas|tweed|xadrez)(?=$|[^\p{L}\p{N}])/iu;

export function isTightsGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (item.subcategory === 'tights') return true;
  if (
    item.category !== 'bottoms' &&
    item.category !== 'tops' &&
    item.category !== 'outerwear' &&
    item.category !== 'one_piece' &&
    item.category !== 'footwear' &&
    item.category !== 'bags'
  ) {
    if (item.name && TIGHTS_NAME_REGEX.test(item.name)) {
      return true;
    }
  }
  return false;
}

export function hasTightsInOutfit(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  return items.some((item) => isTightsGarment(item));
}

export function isPantsGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (isPichiSkirtGarment(item)) return false;
  if (item.subcategory && SKIRT_OR_SHORTS_SUBCATS.has(item.subcategory)) return false;
  if (item.subcategory === 'dress') return false;
  if (item.subcategory && PANTS_SUBCATS.has(item.subcategory)) return true;
  if (
    item.category === 'bottoms' &&
    !(item.name && SKIRT_OR_SHORTS_NAME_REGEX.test(item.name))
  ) {
    return true;
  }
  if (
    (item.category === 'bottoms' || item.category === 'one_piece') &&
    item.name &&
    !SKIRT_OR_SHORTS_NAME_REGEX.test(item.name) &&
    !DRESS_NAME_REGEX.test(item.name) &&
    PANTS_NAME_REGEX.test(item.name)
  ) {
    return true;
  }
  return false;
}

export function hasPantsInOutfit(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  return items.some((item) => isPantsGarment(item));
}

export function isSkirtOrShortsGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (isPichiSkirtGarment(item)) return true;
  if (item.subcategory && SKIRT_OR_SHORTS_SUBCATS.has(item.subcategory)) return true;
  if (item.category === 'bottoms' && item.name && SKIRT_OR_SHORTS_NAME_REGEX.test(item.name)) {
    return true;
  }
  return false;
}

export function isDressGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (isPichiSkirtGarment(item)) return true;
  if (item.subcategory === 'dress') return true;
  if (item.category === 'one_piece' && item.name && DRESS_NAME_REGEX.test(item.name)) {
    return true;
  }
  return false;
}

export function hasSkirtOrShorts(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  return items.some((item) => isSkirtOrShortsGarment(item));
}

export function hasShortSkirtOrDress(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  return items.some((item) => {
    if (!item) return false;
    if (isPantsGarment(item)) return false;
    if (isPichiSkirtGarment(item)) return true;
    if (item.subcategory && TIGHTS_REQUIRED_SUBCATS.has(item.subcategory)) {
      return true;
    }
    if (
      (item.category === 'bottoms' || item.category === 'one_piece') &&
      item.name &&
      SHORT_SKIRT_DRESS_NAME_REGEX.test(item.name)
    ) {
      return true;
    }
    return false;
  });
}

export function isPleatedGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const text = `${item.pattern || ''} ${item.name || ''}`.trim();
  return Boolean(text) && PLEATED_PATTERN_REGEX.test(text);
}

export function isPatternedGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const rawPattern = (item.pattern || '').trim();
  if (rawPattern) {
    const normPattern = rawPattern
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
    if (PATTERN_KEYWORDS_REGEX.test(rawPattern) || PATTERN_KEYWORDS_REGEX.test(normPattern)) {
      return true;
    }
    if (!PLAIN_PATTERN_REGEX.test(rawPattern) && !PLAIN_PATTERN_REGEX.test(normPattern)) {
      return true;
    }
  }
  if (item.name && PATTERN_KEYWORDS_REGEX.test(item.name)) {
    return true;
  }
  return false;
}

export const ALL_SEASON_KEYS = ['primavera', 'estiu', 'tardor', 'hivern', 'atemporal'] as const;
export const REAL_SEASONS = ['primavera', 'estiu', 'tardor', 'hivern'] as const;

export function hasAtemporalSeason(seasons?: string[] | string | null): boolean {
  if (!seasons) return false;
  const list = (Array.isArray(seasons) ? seasons : String(seasons).split(/[,;]+/))
    .map((s) => String(s).toLowerCase().trim())
    .filter(Boolean);
  if (list.some((s) => s.includes('atemporal'))) return true;
  return REAL_SEASONS.every((rs) => list.some((s) => s === rs));
}

/**
 * Normalizes stored season arrays for UI selectors where "atemporal" is removed
 * and represented by selecting all 4 seasons (primavera, estiu, tardor, hivern).
 */
export function normalizeSeasonsForUi<T extends string = string>(
  seasons?: string[] | string | null
): T[] {
  const list = Array.isArray(seasons)
    ? seasons.map((s) => String(s).toLowerCase().trim()).filter(Boolean)
    : typeof seasons === 'string'
    ? seasons
        .split(/[,;]+/)
        .map((s) => s.toLowerCase().trim())
        .filter(Boolean)
    : [];

  if (list.length === 0 || list.some((s) => s.includes('atemporal'))) {
    return [...REAL_SEASONS] as unknown as T[];
  }
  const real = REAL_SEASONS.filter((rs) => list.includes(rs));
  return (real.length > 0 ? real : [...REAL_SEASONS]) as unknown as T[];
}

/**
 * When "atemporal" or all 4 seasons are selected, it must take ALL seasons into account
 * (primavera, estiu, tardor, hivern, plus legacy 'atemporal' stored on garments).
 */
export function expandSelectedSeasons(seasons?: string[] | string | null): string[] {
  const list = Array.isArray(seasons)
    ? seasons.map((s) => String(s).trim()).filter(Boolean)
    : typeof seasons === 'string'
    ? seasons
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  if (list.length === 0 || hasAtemporalSeason(list)) {
    return ['primavera', 'estiu', 'tardor', 'hivern', 'atemporal'];
  }
  return list;
}

export function isAutumnOrWinterSeason(seasons?: string[] | string | null): boolean {
  if (!seasons) return false;
  const list = Array.isArray(seasons) ? seasons : [seasons];
  return list.some((s) => {
    const low = String(s).toLowerCase();
    return (
      low.includes('tardor') ||
      low.includes('hivern') ||
      low.includes('otoño') ||
      low.includes('invierno') ||
      low.includes('autumn') ||
      low.includes('fall') ||
      low.includes('winter')
    );
  });
}

export function isSummerOnlySeason(seasons?: string[] | string | null): boolean {
  if (!seasons) return false;
  if (hasAtemporalSeason(seasons)) return false;
  const list = (Array.isArray(seasons) ? seasons : [seasons])
    .map((s) => String(s).toLowerCase().trim())
    .filter(Boolean);
  return list.length > 0 && list.every((s) => s.includes('estiu') || s.includes('verano') || s.includes('summer'));
}

function outfitHasWinterIndicators(items: Array<OutfitColorItem | null | undefined>): boolean {
  const valid = items.filter((item): item is OutfitColorItem => Boolean(item) && !isTightsGarment(item));
  const hasSummerFootwearOrBag = valid.some(
    (item) => item.subcategory === 'sandals' || item.subcategory === 'raffia_bag'
  );
  if (hasSummerFootwearOrBag) return false;

  return valid.some((item) => {
    if (
      item.subcategory === 'coat' ||
      item.subcategory === 'winter_scarf' ||
      item.subcategory === 'boots' ||
      item.subcategory === 'ankle_boots' ||
      item.subcategory === 'sweater'
    ) {
      return true;
    }
    if (Array.isArray(item.season)) {
      const onlySummerSpring =
        item.season.length > 0 &&
        item.season.every((s) => s === 'estiu' || s === 'primavera');
      if (!onlySummerSpring && item.season.some((s) => s === 'hivern' || s === 'tardor')) {
        return true;
      }
    }
    return false;
  });
}

/**
 * Rule: Tights are NEVER allowed when the lower piece is trousers/jeans/jumpsuit.
 * They are only allowed for skirts or shorts (or dresses in autumn/winter).
 */
export function areTightsAllowedForOutfit(
  items: Array<OutfitColorItem | null | undefined>,
  seasons?: string[] | string | null
): boolean {
  const valid = items.filter((item): item is OutfitColorItem => Boolean(item) && !isTightsGarment(item));
  if (hasPantsInOutfit(valid)) return false;
  if (isSummerOnlySeason(seasons)) return false;
  if (valid.some((item) => item.subcategory === 'sandals')) return false;
  if (hasSkirtOrShorts(valid)) return true;
  const effectiveAutumnWinter =
    isAutumnOrWinterSeason(seasons) ||
    (hasAtemporalSeason(seasons) && outfitHasWinterIndicators(valid));
  if (effectiveAutumnWinter && valid.some((item) => isDressGarment(item))) {
    return true;
  }
  return false;
}

/**
 * Rule: Never mix patterns between skirt/shorts/dress and tights.
 * If the skirt/shorts/dress is patterned, tights MUST be plain (Llis).
 * If the skirt/shorts/dress is plain, tights can be plain OR patterned.
 * Exception: A black skirt (even if pleated / textured) CAN mix with patterned tights.
 */
export function isTightsPatternCompatible(
  tights: OutfitColorItem | null | undefined,
  currentItems: Array<OutfitColorItem | null | undefined>
): boolean {
  if (!tights || !isTightsGarment(tights)) return false;
  const tightsArePatterned = isPatternedGarment(tights);
  if (!tightsArePatterned) return true;

  const baseLowerOrDress = currentItems.filter(
    (item): item is OutfitColorItem =>
      Boolean(item) && (isSkirtOrShortsGarment(item) || isDressGarment(item))
  );

  for (const piece of baseLowerOrDress) {
    // A black skirt (including black pleated skirts) can combine freely with patterned tights
    if (isSkirtOrShortsGarment(piece) && isBlackColor(piece)) {
      const hasStrongPrint =
        (piece.name && PATTERN_KEYWORDS_REGEX.test(piece.name)) ||
        (piece.pattern && PATTERN_KEYWORDS_REGEX.test(piece.pattern));
      if (!hasStrongPrint || isPleatedGarment(piece)) {
        continue;
      }
    }
    if (isPatternedGarment(piece)) {
      return false;
    }
  }
  return true;
}

export function areTightsCompatibleWithOutfit(
  tights: OutfitColorItem | null | undefined,
  currentItems: Array<OutfitColorItem | null | undefined>,
  seasons?: string[] | string | null
): boolean {
  if (!tights || !isTightsGarment(tights)) return false;
  if (!areTightsAllowedForOutfit(currentItems, seasons)) return false;
  if (!isTightsPatternCompatible(tights, currentItems)) return false;
  if (!canCombineWithOutfit(tights, currentItems)) return false;
  return true;
}

/**
 * Rule: Outfits with shorts, skirts, or dresses in autumn ("tardor") or winter ("hivern")
 * must include tights ("Accessoris > Mitges"). Never for trousers/jeans.
 * When "atemporal" (all seasons) is selected, auto-require tights for looks with autumn/winter pieces.
 */
export function needsTightsForOutfit(
  items: Array<OutfitColorItem | null | undefined>,
  seasons?: string[] | string | null
): boolean {
  if (hasPantsInOutfit(items)) return false;
  if (!hasShortSkirtOrDress(items)) return false;
  if (items.some((item) => item?.subcategory === 'sandals')) return false;
  if (hasAtemporalSeason(seasons)) {
    return outfitHasWinterIndicators(items);
  }
  return isAutumnOrWinterSeason(seasons);
}

export function findCompatibleTights<T extends OutfitColorItem & { status?: string }>(
  inventory: T[],
  currentItems: Array<OutfitColorItem | null | undefined>,
  seasons?: string[] | string | null,
  rotationOffset = 0
): T | undefined {
  if (!areTightsAllowedForOutfit(currentItems, seasons)) return undefined;
  const candidates = inventory.filter(
    (g) =>
      (!g.status || g.status === 'owned') &&
      isTightsGarment(g) &&
      areTightsCompatibleWithOutfit(g, currentItems, seasons)
  );
  if (candidates.length === 0) return undefined;
  const idx = Math.abs(rotationOffset) % candidates.length;
  return candidates[idx] || candidates[0];
}

export function isSocksGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (item.subcategory === 'socks') return true;
  if (item.category === 'accessories' && item.name && /\b(mitj[oó]n?s?|calcet[íi]n|socks?)\b/i.test(item.name)) {
    return true;
  }
  return false;
}

const SOCKS_COMPATIBLE_FOOTWEAR = new Set(['boots', 'ankle_boots', 'loafers', 'sneakers', 'flats', 'ballerinas']);

export function canWearSocksWithOutfit(
  socks: OutfitColorItem | null | undefined,
  currentItems: Array<OutfitColorItem | null | undefined>
): boolean {
  if (!socks || !isSocksGarment(socks)) return false;
  const valid = currentItems.filter((g): g is OutfitColorItem => Boolean(g));
  const fw = valid.find((g) => g.category === 'footwear');
  if (fw?.subcategory === 'sandals') return false;
  // Wearing socks over tights with skirt/dress/shorts is explicitly supported for compatible shoes!
  if (hasTightsInOutfit(valid) && fw?.subcategory && !SOCKS_COMPATIBLE_FOOTWEAR.has(fw.subcategory)) {
    return false;
  }
  return canCombineWithOutfit(socks, valid);
}

export function sanitizeOutfitAccessoryTights<
  T extends OutfitColorItem & { id: string; status?: string },
  O extends {
    topId?: string;
    bottomId?: string;
    onePieceId?: string;
    midLayerId?: string;
    outerwearId?: string;
    footwearId?: string;
    bagId?: string;
    accessoryIds?: string[];
    stylingNote?: string;
  }
>(
  outfit: O,
  inventory: T[],
  seasons?: string[] | string | null,
  rotationOffset = 0,
  allowSocksOverTights = true
): O {
  const byId = new Map<string, T>(inventory.map((g) => [g.id, g]));
  const currentAccessories = (outfit.accessoryIds || [])
    .map((id) => byId.get(id))
    .filter((g): g is T => Boolean(g));
  const rawNonTightsIds = currentAccessories.filter((g) => !isTightsGarment(g)).map((g) => g.id);
  const existingTights = currentAccessories.filter((g) => isTightsGarment(g));

  const coreItemsPre = [
    outfit.topId ? byId.get(outfit.topId) : undefined,
    outfit.bottomId ? byId.get(outfit.bottomId) : undefined,
    outfit.onePieceId ? byId.get(outfit.onePieceId) : undefined,
    outfit.midLayerId ? byId.get(outfit.midLayerId) : undefined,
    outfit.outerwearId ? byId.get(outfit.outerwearId) : undefined,
    outfit.footwearId ? byId.get(outfit.footwearId) : undefined,
    outfit.bagId ? byId.get(outfit.bagId) : undefined,
    ...rawNonTightsIds.map((id) => byId.get(id)),
  ].filter((g): g is T => Boolean(g));

  const tightsAllowed = areTightsAllowedForOutfit(coreItemsPre, seasons);
  const nonTightsIds =
    !allowSocksOverTights && tightsAllowed && (existingTights.length > 0 || needsTightsForOutfit(coreItemsPre, seasons))
      ? rawNonTightsIds.filter((id) => {
          const item = byId.get(id);
          return !item || !isSocksGarment(item);
        })
      : rawNonTightsIds;
  const coreItems = coreItemsPre.filter((g) => nonTightsIds.includes(g.id) || !isSocksGarment(g));

  if (!tightsAllowed) {
    return {
      ...outfit,
      accessoryIds: nonTightsIds,
    };
  }

  const validExistingTights = existingTights.filter((t) =>
    areTightsCompatibleWithOutfit(t, coreItems, seasons)
  );

  if (validExistingTights.length > 0) {
    return {
      ...outfit,
      accessoryIds: Array.from(new Set([...nonTightsIds, validExistingTights[0].id])),
    };
  }

  if (needsTightsForOutfit(coreItems, seasons)) {
    const replacement = findCompatibleTights(inventory, coreItems, seasons, rotationOffset);
    if (replacement) {
      return {
        ...outfit,
        accessoryIds: Array.from(new Set([...nonTightsIds, replacement.id])),
      };
    }

    const basePatterned = coreItems.some(
      (item) => (isSkirtOrShortsGarment(item) || isDressGarment(item)) && isPatternedGarment(item)
    );
    const missingNote = basePatterned
      ? 'Cal afegir mitges llises en Accessoris > Mitges (faldilla o peça estampada).'
      : 'Cal afegir mitges en Accessoris > Mitges.';
    const nextNote =
      outfit.stylingNote && outfit.stylingNote.toLowerCase().includes('mitges')
        ? outfit.stylingNote
        : outfit.stylingNote
        ? `${outfit.stylingNote} ${missingNote}`
        : missingNote;
    return {
      ...outfit,
      accessoryIds: nonTightsIds,
      stylingNote: nextNote,
    };
  }

  return {
    ...outfit,
    accessoryIds: nonTightsIds,
  };
}

export function normalizeColorText(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_COLOR_SYNONYM_GROUPS: string[][] = [
  ['blanc', 'blanco', 'blanca', 'white'],
  ['marro', 'marron', 'brown', 'terra', 'tierra'],
  ['gris', 'grey', 'gray', 'plom', 'plomo'],
  ['blau', 'azul', 'blue', 'indigo', 'indi', 'denim', 'texa', 'blau texa', 'color texa', 'vaquero'],
  ['verd', 'verde', 'green'],
  ['vermell', 'rojo', 'roja', 'red'],
  ['rosa', 'pink', 'rose'],
  ['groc', 'amarillo', 'yellow'],
];

const SPECIFIC_COLOR_SYNONYM_GROUPS: string[][] = [
  ['blanc trencat', 'blanco roto', 'off white', 'offwhite', 'marfil', 'ivori', 'ivory', 'hueso', 'blanc os'],
  ['blanc pur', 'blanco puro', 'blanc optic', 'blanco optico', 'snow', 'neu'],
  ['crema', 'cream', 'cru', 'crudo', 'ecru', 'avena', 'oat', 'natural', 'vainilla'],
  ['beix fosc', 'beige oscuro', 'sorra fosc', 'pedra calida'],
  ['beix clar', 'beige claro'],
  ['beix', 'beige', 'sorra', 'arena', 'sand'],
  ['camel', 'camell', 'tan', 'torrat', 'tostado', 'bisque', 'galeta', 'galleta', 'cammello'],
  ['xocolata', 'chocolate', 'marro xocolata', 'marron chocolate', 'espresso', 'cafe sol', 'cacao', 'marro fosc', 'marron oscuro', 'dark brown', 'moka fosc', 'tierra oscuro'],
  ['cognac', 'conyac', 'tabac', 'tabaco', 'cuero', 'cuir', 'caramel', 'caramelo', 'siena', 'bronce', 'bronze', 'toffee', 'marro tabac'],
  ['castany', 'castano', 'avellana', 'hazelnut', 'moca', 'mocha', 'nou', 'nuez', 'noguera', 'nogal', 'roure', 'roble', 'cafe', 'cafè'],
  ['marro clar', 'marron claro', 'light brown', 'cafe amb llet', 'cafe con leche', 'latte', 'canyella', 'canela', 'cinnamon', 'nougat', 'torrat clar', 'caputxino', 'cappuccino'],
  ['caoba', 'mahogany', 'garrova', 'algarroba', 'marro vermellos', 'marron rojizo'],
  ['talp', 'taupe', 'topo', 'vison', 'greige', 'bolet', 'seta'],
  ['marengo', 'antracita', 'charcoal', 'gris fosc', 'gris oscuro', 'dark grey', 'dark gray', 'grafito', 'grafit'],
  ['gris clar', 'gris claro', 'light grey', 'light gray', 'gris pedra', 'gris piedra', 'pedra', 'piedra', 'plata', 'platejat', 'plateado', 'silver', 'perla'],
  ['negre', 'negro', 'negra', 'black', 'azabache', 'jet', 'carbo', 'carbon'],
  ['blau mari', 'azul marino', 'navy', 'navy blue', 'mari', 'marino', 'blau fosc', 'azul oscuro'],
  ['blau cel', 'azul cielo', 'celeste', 'sky blue', 'light blue', 'blau clar', 'azul claro', 'baby blue'],
  ['cobalt', 'cobalto', 'klein', 'blau electric', 'azul electrico', 'royal blue'],
  ['turquesa', 'aiguamarina', 'aguamarina', 'blau petroli', 'azul petroleo', 'petroli'],
  ['verd oliva', 'verde oliva', 'oliva', 'olive'],
  ['caqui', 'kaki', 'khaki', 'militar'],
  ['salvia', 'sage', 'menta', 'mint', 'verd clar', 'verde claro', 'pistatxo', 'pistacho'],
  ['botella', 'ampolla', 'verd fosc', 'verde oscuro', 'bosc', 'bosque', 'musgo', 'molsa', 'esmeralda', 'emerald'],
  ['bordeus', 'burdeos', 'granate', 'burgundy', 'maroon', 'vi', 'vino', 'wine', 'bordo', 'pruna', 'ciruela', 'plum', 'oxblood'],
  ['vermell fosc', 'rojo oscuro', 'cirera', 'cereza', 'cherry', 'carmesi'],
  ['terracota', 'terracotta', 'teula', 'teja', 'oxid', 'oxido', 'rust', 'caldera', 'coure', 'cobre', 'copper'],
  ['taronja', 'naranja', 'orange', 'coral', 'albercoc', 'albaricoque', 'salmo', 'salmon'],
  ['fucsia', 'magenta', 'rosa fort', 'rosa fuerte', 'hot pink', 'xiclet', 'chicle'],
  ['rosa suau', 'rosa suave', 'rosa palo', 'rosa pal', 'rosa clar', 'rosa claro', 'blush', 'maquillatge', 'maquillaje', 'nude', 'empolsat', 'empolvado'],
  ['mostassa', 'mostaza', 'mustard', 'daurat', 'dorado', 'gold', 'ocre'],
  ['llimona', 'limon', 'mantega', 'mantequilla', 'butter'],
  ['lila', 'lilac', 'lavanda', 'lavender', 'malva'],
  ['morat', 'morado', 'purple', 'violeta', 'violet', 'alberginia', 'berenjena'],
];

const COLOR_SYNONYM_GROUPS: string[][] = [
  ...SPECIFIC_COLOR_SYNONYM_GROUPS,
  ...GENERIC_COLOR_SYNONYM_GROUPS,
];

function containsColorToken(haystackNorm: string, tokenNorm: string): boolean {
  if (!haystackNorm || !tokenNorm) return false;
  if (haystackNorm === tokenNorm) return true;
  const escaped = tokenNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?=$|\\s)`).test(haystackNorm);
}

function expandColorTerms(targetColor: string): string[] {
  const norm = normalizeColorText(targetColor);
  if (!norm) return [];
  const terms = new Set<string>([norm]);

  // 1. Exact group match (prefer specific groups first)
  const exactSpecific = SPECIFIC_COLOR_SYNONYM_GROUPS.filter((group) => group.includes(norm));
  if (exactSpecific.length > 0) {
    for (const group of exactSpecific) {
      for (const alias of group) terms.add(alias);
    }
    return Array.from(terms);
  }

  const exactGeneric = GENERIC_COLOR_SYNONYM_GROUPS.filter((group) => group.includes(norm));
  if (exactGeneric.length > 0) {
    for (const group of exactGeneric) {
      for (const alias of group) terms.add(alias);
    }
    return Array.from(terms);
  }

  // 2. Token match: if any specific shade matches (e.g. "marro xocolata"), DO NOT broaden to generic "marro"
  const matchedSpecific = SPECIFIC_COLOR_SYNONYM_GROUPS.filter((group) =>
    group.some((alias) => containsColorToken(norm, alias))
  );
  if (matchedSpecific.length > 0) {
    for (const group of matchedSpecific) {
      for (const alias of group) terms.add(alias);
    }
    return Array.from(terms);
  }

  for (const group of GENERIC_COLOR_SYNONYM_GROUPS) {
    if (group.some((alias) => containsColorToken(norm, alias))) {
      for (const alias of group) terms.add(alias);
    }
  }
  return Array.from(terms);
}

export function doesColorTextMatchTarget(candidateText: string, targetColor: string): boolean {
  const candidateNorm = normalizeColorText(candidateText);
  const targetNorm = normalizeColorText(targetColor);
  if (!candidateNorm || !targetNorm) return false;

  if (candidateNorm === targetNorm) return true;

  const targetRule = matchToneRule(targetNorm);
  const candidateRule = matchToneRule(candidateNorm);

  // If the target specifies an exact shade (e.g. "Marró xocolata", "Cognac", "Blanc trencat", "Blau marí"),
  // never match a different shade in the same family or an unqualified generic label.
  if (targetRule && !targetRule.generic) {
    if (candidateRule && candidateRule.family === targetRule.family && candidateRule.exactTone !== targetRule.exactTone) {
      return false;
    }
  }

  const targetTerms = expandColorTerms(targetColor);
  for (const term of targetTerms) {
    if (containsColorToken(candidateNorm, term)) {
      return true;
    }
  }

  // Only allow reverse generic expansion if the target itself is generic
  if (!targetRule || targetRule.generic) {
    const candidateTokens = expandColorTerms(candidateText);
    if (candidateTokens.includes(targetNorm)) {
      return true;
    }
  }
  return false;
}

export function areSameColorSwatch(colorA: string, colorB: string): boolean {
  const normA = normalizeColorText(colorA);
  const normB = normalizeColorText(colorB);
  if (!normA || !normB) return false;
  if (normA === normB) return true;

  const ruleA = matchToneRule(normA);
  const ruleB = matchToneRule(normB);
  if (ruleA && ruleB) {
    return ruleA.family === ruleB.family && ruleA.exactTone === ruleB.exactTone && Boolean(ruleA.generic) === Boolean(ruleB.generic);
  }
  return false;
}

export function getMatchedSelectedColorsForItem(
  item: OutfitColorItem | null | undefined,
  selectedColors: string[]
): string[] {
  if (!item || !Array.isArray(selectedColors) || selectedColors.length === 0) return [];
  const colorFields = [
    item.primaryColor || '',
    item.color || '',
    ...(Array.isArray(item.secondaryColors) ? item.secondaryColors : []),
  ]
    .filter(Boolean)
    .join(' ');
  const combinedWithName = [colorFields, item.name || ''].filter(Boolean).join(' ');

  return selectedColors.filter(
    (target) =>
      (colorFields && doesColorTextMatchTarget(colorFields, target)) ||
      (combinedWithName && doesColorTextMatchTarget(combinedWithName, target))
  );
}

export function doesItemMatchSelectedColors(
  item: OutfitColorItem | null | undefined,
  selectedColors: string[]
): boolean {
  return getMatchedSelectedColorsForItem(item, selectedColors).length > 0;
}

export interface OutfitColorMatchStats {
  matchedItemsCount: number;
  matchedCoreCount: number;
  matchedDistinctColors: string[];
}

export function getOutfitColorMatchStats(
  items: Array<OutfitColorItem | null | undefined>,
  selectedColors: string[]
): OutfitColorMatchStats {
  const distinct = new Set<string>();
  let matchedItemsCount = 0;
  let matchedCoreCount = 0;

  for (const item of items) {
    if (!item) continue;
    const matched = getMatchedSelectedColorsForItem(item, selectedColors);
    if (matched.length > 0) {
      matchedItemsCount += 1;
      if (item.category !== 'accessories') {
        matchedCoreCount += 1;
      }
      matched.forEach((c) => distinct.add(c));
    }
  }

  return {
    matchedItemsCount,
    matchedCoreCount,
    matchedDistinctColors: Array.from(distinct),
  };
}

// --- Exact Tone & Undertone Harmony Helpers ---

export interface ColorToneDescriptor {
  family: string;
  exactTone: string;
  undertone: 'warm' | 'cool' | 'neutral';
  rawNorm: string;
}

const TONE_RULES: Array<{
  regex: RegExp;
  family: string;
  exactTone: string;
  undertone: 'warm' | 'cool' | 'neutral';
  generic?: boolean;
}> = [
  { regex: /\b(blanc trencat|blanco roto|off\s*white|marfil|ivori|ivory|hueso|blanc os)\b/i, family: 'white', exactTone: 'off_white', undertone: 'warm' },
  { regex: /\b(blanc pur|blanco puro|blanc optic|blanco optico|snow|neu)\b/i, family: 'white', exactTone: 'pure_white', undertone: 'cool' },
  { regex: /\b(blanc|blanco|blanca|white)\b/i, family: 'white', exactTone: 'pure_white', undertone: 'cool', generic: true },
  { regex: /\b(crema|cream|cru|crudo|ecru|avena|oat|natural|vainilla)\b/i, family: 'cream_beige', exactTone: 'cream', undertone: 'warm' },
  { regex: /\b(beix fosc|beige oscuro|sorra fosc|pedra calida)\b/i, family: 'cream_beige', exactTone: 'dark_beige', undertone: 'warm' },
  { regex: /\b(beix clar|beige claro)\b/i, family: 'cream_beige', exactTone: 'light_beige', undertone: 'warm' },
  { regex: /\b(beix|beige|sorra|arena|sand)\b/i, family: 'cream_beige', exactTone: 'beige', undertone: 'warm', generic: true },

  // Fine-grained Brown & Earth spectrum: all share `family: 'brown'` so mismatched brown variants are always caught!
  { regex: /\b(xocolata|chocolate|espresso|cacao|cafe sol|marro fosc|marron oscuro|dark brown|moka fosc|tierra oscuro|ebano|eban|bitter|brownie)\b/i, family: 'brown', exactTone: 'chocolate_brown', undertone: 'cool' },
  { regex: /\b(caoba|mahogany|garrova|algarroba|marro vermellos|marron rojizo|teula fosc|marro rogenc|castany fosc|castano oscuro|auburn)\b/i, family: 'brown', exactTone: 'mahogany_brown', undertone: 'warm' },
  { regex: /\b(cognac|conyac|cuero|cuir|tabac|tabaco|caramel|caramelo|siena|bronce|bronze|marro tabac|marro cuir|toffee|ambre|ambar)\b/i, family: 'brown', exactTone: 'cognac_brown', undertone: 'warm' },
  { regex: /\b(castany|castano|avellana|hazelnut|moca|mocha|nou|nuez|noguera|nogal|roure|roble|fusta|madera|cafe|cafè)\b/i, family: 'brown', exactTone: 'chestnut_brown', undertone: 'warm' },
  { regex: /\b(marro clar|marron claro|light brown|cafe amb llet|cafe con leche|latte|caputxino|cappuccino|canyella|canela|cinnamon|nougat|torrat clar|marro suau|marron suave)\b/i, family: 'brown', exactTone: 'light_brown', undertone: 'warm' },
  { regex: /\b(camel|camell|tan|torrat|tostado|bisque|galeta|galleta|ocel|cammello)\b/i, family: 'brown', exactTone: 'camel_tan', undertone: 'warm' },
  { regex: /\b(talp|taupe|topo|vison|greige|bolet|seta|marro grisenc|marron grisaceo|marro fred)\b/i, family: 'brown', exactTone: 'taupe_brown', undertone: 'neutral' },
  { regex: /\b(marro|marron|brown|terra|tierra)\b/i, family: 'brown', exactTone: 'mid_brown', undertone: 'warm', generic: true },

  // Greys
  { regex: /\b(marengo|antracita|charcoal|gris fosc|gris oscuro|dark gr[ae]y|grafito|grafit)\b/i, family: 'grey', exactTone: 'dark_grey', undertone: 'cool' },
  { regex: /\b(gris clar|gris claro|light gr[ae]y|perla|plata|platejat|plateado|silver|gris pedra|gris piedra)\b/i, family: 'grey', exactTone: 'light_grey', undertone: 'cool' },
  { regex: /\b(gris|gr[ae]y|plom|plomo)\b/i, family: 'grey', exactTone: 'mid_grey', undertone: 'cool', generic: true },

  { regex: /\b(negre|negro|negra|black|azabache|jet|carbo|carbon)\b/i, family: 'black', exactTone: 'black', undertone: 'neutral' },

  // Blues & Denim
  { regex: /\b(blau texa|azul vaquero|color texa|texa|texana|texans|texanes|vaquero|vaquera|denim|chambray)\b/i, family: 'blue', exactTone: 'denim_blue', undertone: 'cool' },
  { regex: /\b(blau mari|azul marino|navy|navy blue|mari|marino|blau fosc|azul oscuro)\b/i, family: 'navy', exactTone: 'navy', undertone: 'cool' },
  { regex: /\b(blau cel|azul cielo|celeste|sky blue|light blue|blau clar|azul claro|baby blue)\b/i, family: 'blue', exactTone: 'light_blue', undertone: 'cool' },
  { regex: /\b(cobalt|cobalto|klein|blau electric|azul electrico|royal blue)\b/i, family: 'blue', exactTone: 'bright_blue', undertone: 'cool' },
  { regex: /\b(turquesa|aiguamarina|aguamarina|blau petroli|azul petroleo|petroli)\b/i, family: 'blue', exactTone: 'teal_blue', undertone: 'cool' },
  { regex: /\b(blau|azul|blue|indigo|indi)\b/i, family: 'blue', exactTone: 'mid_blue', undertone: 'cool', generic: true },

  // Greens
  { regex: /\b(verd oliva|verde oliva|oliva|olive)\b/i, family: 'green', exactTone: 'olive', undertone: 'warm' },
  { regex: /\b(caqui|kaki|khaki|militar)\b/i, family: 'green', exactTone: 'khaki', undertone: 'warm' },
  { regex: /\b(salvia|sage|menta|mint|verd clar|verde claro|pistatxo|pistacho)\b/i, family: 'green', exactTone: 'light_green', undertone: 'cool' },
  { regex: /\b(botella|ampolla|verd fosc|verde oscuro|bosc|bosque|musgo|molsa|esmeralda|emerald)\b/i, family: 'green', exactTone: 'dark_green', undertone: 'cool' },
  { regex: /\b(verd|verde|green)\b/i, family: 'green', exactTone: 'mid_green', undertone: 'neutral', generic: true },

  // Reds / Burgundy
  { regex: /\b(bordeus|burdeos|granate|burgundy|maroon|vi|vino|wine|bordo|pruna|ciruela|plum|oxblood)\b/i, family: 'burgundy', exactTone: 'burgundy', undertone: 'cool' },
  { regex: /\b(vermell fosc|rojo oscuro|cirera|cereza|cherry|carmesi)\b/i, family: 'red', exactTone: 'deep_red', undertone: 'cool' },
  { regex: /\b(vermell|rojo|roja|red|escarlata|corall vermell)\b/i, family: 'red', exactTone: 'red', undertone: 'neutral', generic: true },

  // Terracotta / Orange
  { regex: /\b(terracota|terracotta|teula|teja|oxid|oxido|rust|caldera|coure|cobre|copper)\b/i, family: 'terracotta_orange', exactTone: 'terracotta', undertone: 'warm' },
  { regex: /\b(taronja|naranja|orange|coral|albercoc|albaricoque|salmo|salmon)\b/i, family: 'terracotta_orange', exactTone: 'orange_coral', undertone: 'warm' },

  // Pinks
  { regex: /\b(fucsia|magenta|rosa fort|rosa fuerte|hot pink|xiclet|chicle)\b/i, family: 'pink', exactTone: 'bright_pink', undertone: 'cool' },
  { regex: /\b(rosa suau|rosa suave|rosa palo|rosa pal|rosa clar|rosa claro|blush|nude|maquillatge|maquillaje|empolsat|empolvado)\b/i, family: 'pink', exactTone: 'soft_pink', undertone: 'warm' },
  { regex: /\b(rosa|pink|rose)\b/i, family: 'pink', exactTone: 'mid_pink', undertone: 'neutral', generic: true },

  // Yellows
  { regex: /\b(mostassa|mostaza|mustard|ocre|daurat|dorado|gold)\b/i, family: 'yellow', exactTone: 'mustard_gold', undertone: 'warm' },
  { regex: /\b(groc|amarillo|yellow|llimona|limon|mantega|mantequilla|butter)\b/i, family: 'yellow', exactTone: 'light_yellow', undertone: 'warm', generic: true },

  // Purples
  { regex: /\b(lila|lilac|lavanda|lavender|malva)\b/i, family: 'purple', exactTone: 'lilac', undertone: 'cool' },
  { regex: /\b(morat|morado|purple|violeta|violet|alberginia|berenjena)\b/i, family: 'purple', exactTone: 'dark_purple', undertone: 'cool' },
];

function matchToneRule(text: string) {
  for (const rule of TONE_RULES) {
    if (rule.regex.test(text)) {
      return rule;
    }
  }
  return null;
}

export interface UnifiedColorOption {
  key: string;
  labelCa: string;
  hex: string;
}

export const UNIFIED_WARDROBE_COLORS: UnifiedColorOption[] = [
  { key: 'blanc', labelCa: 'Blanc', hex: '#FFFFFF' },
  { key: 'beix_cru', labelCa: 'Beix / Cru', hex: '#EDE4D3' },
  { key: 'camel', labelCa: 'Camel', hex: '#C19A6B' },
  { key: 'marro', labelCa: 'Marró', hex: '#6B4423' },
  { key: 'gris', labelCa: 'Gris', hex: '#8E9299' },
  { key: 'negre', labelCa: 'Negre', hex: '#1E1D1B' },
  { key: 'blau_mari', labelCa: 'Blau marí', hex: '#1B2A4A' },
  { key: 'blau', labelCa: 'Blau', hex: '#4A76A8' },
  { key: 'verd', labelCa: 'Verd', hex: '#5D6B4A' },
  { key: 'bordeus', labelCa: 'Bordeus', hex: '#6D2332' },
  { key: 'vermell', labelCa: 'Vermell', hex: '#B9382C' },
  { key: 'terracota_taronja', labelCa: 'Terracota / Taronja', hex: '#C86442' },
  { key: 'rosa', labelCa: 'Rosa', hex: '#DFABB3' },
  { key: 'groc_mostassa', labelCa: 'Groc / Mostassa', hex: '#D4A017' },
  { key: 'lila_morat', labelCa: 'Lila / Morat', hex: '#8866A6' },
  { key: 'metallic', labelCa: 'Metàl·lic', hex: '#B8BDC4' },
  { key: 'multicolor_neutre', labelCa: 'Multicolor / Neutre', hex: '#C8BEB0' },
  { key: 'altres', labelCa: 'Altres', hex: '#D6CFC4' },
];

function classifyColorSegmentToUnifiedKey(segment: string): string | null {
  const norm = normalizeColorText(segment);
  if (!norm) return null;

  if (/\b(daurat|dorado|gold|platejat|plateado|silver|metal\s*lic|metalico|metall)\b/i.test(norm)) {
    return 'metallic';
  }
  if (/\b(multicolor|estampat|estampado|printed?|neutre|neutro|animal\s*print|leopard|zebra|cebra)\b/i.test(norm)) {
    return 'multicolor_neutre';
  }
  if (/\bgranat\b/i.test(norm)) {
    return 'bordeus';
  }
  if (/\bteal\b/i.test(norm)) {
    return 'blau';
  }

  const rule = matchToneRule(norm);
  if (rule) {
    switch (rule.family) {
      case 'white':
        return 'blanc';
      case 'cream_beige':
        return 'beix_cru';
      case 'brown':
        return rule.exactTone === 'camel_tan' ? 'camel' : 'marro';
      case 'grey':
        return 'gris';
      case 'black':
        return 'negre';
      case 'navy':
        return 'blau_mari';
      case 'blue':
        return 'blau';
      case 'green':
        return 'verd';
      case 'burgundy':
        return 'bordeus';
      case 'red':
        return 'vermell';
      case 'terracotta_orange':
        return 'terracota_taronja';
      case 'pink':
        return 'rosa';
      case 'yellow':
        return 'groc_mostassa';
      case 'purple':
        return 'lila_morat';
      default:
        return 'altres';
    }
  }

  return 'altres';
}

export function getUnifiedColorKeysForText(colorText?: string | null): string[] {
  const raw = String(colorText || '').trim();
  if (!raw) return [];

  const hasCompoundDelimiter =
    /[,;/+&|]/.test(raw) || /\s+(?:i|y|and)\s+/i.test(raw);

  if (hasCompoundDelimiter) {
    const parts = raw
      .split(/[,;/+&|]+|\s+(?:i|y|and)\s+/i)
      .map((p) => p.trim())
      .filter(Boolean);
    const keys = new Set<string>();
    for (const part of parts) {
      const k = classifyColorSegmentToUnifiedKey(part);
      if (k) keys.add(k);
    }
    if (keys.size > 0) return Array.from(keys);
  }

  const single = classifyColorSegmentToUnifiedKey(raw);
  return single ? [single] : [];
}

export function getUnifiedGarmentColorKeys(item?: OutfitColorItem | null): string[] {
  if (!item) return [];
  return getUnifiedColorKeysForText(item.primaryColor || item.color || '');
}


const TONE_DESCRIPTOR_CACHE = new Map<string, ColorToneDescriptor | null>();

export function getItemColorToneDescriptor(
  item?: OutfitColorItem | null
): ColorToneDescriptor | null {
  if (!item) return null;
  const rawColor = normalizeColorText(item.primaryColor || item.color || '');
  const rawName = normalizeColorText(item.name || '');
  const cacheKey = `${rawColor}|${rawName}`;
  if (TONE_DESCRIPTOR_CACHE.has(cacheKey)) {
    return TONE_DESCRIPTOR_CACHE.get(cacheKey) ?? null;
  }
  if (TONE_DESCRIPTOR_CACHE.size > 600) {
    TONE_DESCRIPTOR_CACHE.clear();
  }

  const isNeutralPlaceholder = /^(neutre|neutro|multicolor|estampat|estampado)$/.test(rawColor);

  const primaryRule =
    rawColor && !isNeutralPlaceholder ? matchToneRule(rawColor) : null;

  let resolved: ColorToneDescriptor | null = null;
  if (primaryRule) {
    // If primaryColor only gave a generic label (e.g. "Marró", "Gris", "Blau"),
    // check item.name for a more specific variant within the same color family!
    if (primaryRule.generic && rawName) {
      const nameRule = matchToneRule(rawName);
      if (nameRule && nameRule.family === primaryRule.family && !nameRule.generic) {
        resolved = {
          family: nameRule.family,
          exactTone: nameRule.exactTone,
          undertone: nameRule.undertone,
          rawNorm: `${rawColor} (${rawName})`,
        };
      }
    }
    if (!resolved) {
      resolved = {
        family: primaryRule.family,
        exactTone: primaryRule.exactTone,
        undertone: primaryRule.undertone,
        rawNorm: rawColor,
      };
    }
  } else if (rawName) {
    const nameRule = matchToneRule(rawName);
    if (nameRule) {
      resolved = {
        family: nameRule.family,
        exactTone: nameRule.exactTone,
        undertone: nameRule.undertone,
        rawNorm: rawName,
      };
    }
  }

  TONE_DESCRIPTOR_CACHE.set(cacheKey, resolved);
  return resolved;
}

const MAIN_GARMENT_CATS = new Set(['tops', 'bottoms', 'one_piece', 'outerwear']);

export interface OutfitToneEvaluation {
  scoreDelta: number;
  exactSameTonePairs: number;
  mainToneMismatchCount: number;
  secondaryToneMismatchCount: number;
}

export function evaluateOutfitToneHarmony(
  items: Array<OutfitColorItem | null | undefined>
): OutfitToneEvaluation {
  const valid = items.filter(
    (g): g is OutfitColorItem =>
      Boolean(g) && g?.subcategory !== 'jewellery' && g?.subcategory !== 'socks'
  );

  let scoreDelta = 0;
  let sameToneBonus = 0;
  let exactSameTonePairs = 0;
  let mainToneMismatchCount = 0;
  let secondaryToneMismatchCount = 0;

  for (let i = 0; i < valid.length; i++) {
    for (let j = i + 1; j < valid.length; j++) {
      const a = valid[i];
      const b = valid[j];
      const dA = getItemColorToneDescriptor(a);
      const dB = getItemColorToneDescriptor(b);
      if (!dA || !dB) continue;

      const aIsJeans = isJeansGarment(a);
      const bIsJeans = isJeansGarment(b);
      const bothMain =
        MAIN_GARMENT_CATS.has(a.category || '') &&
        MAIN_GARMENT_CATS.has(b.category || '');

      // Denim acts as a neutral staple against navy or light blue shirts unless double denim
      if ((aIsJeans !== bIsJeans) && (dA.family === 'blue' || dA.family === 'navy') && (dB.family === 'blue' || dB.family === 'navy')) {
        continue;
      }

      // Check pure optical white vs warm cream/off-white near-clash
      if (
        (dA.exactTone === 'pure_white' && (dB.exactTone === 'off_white' || dB.exactTone === 'cream')) ||
        (dB.exactTone === 'pure_white' && (dA.exactTone === 'off_white' || dA.exactTone === 'cream'))
      ) {
        if (bothMain) {
          mainToneMismatchCount += 1;
          scoreDelta -= 80;
        } else {
          secondaryToneMismatchCount += 1;
          scoreDelta -= 55;
        }
        continue;
      }

      // Burgundy vs bright red clash
      if (
        (dA.family === 'burgundy' && dB.family === 'red') ||
        (dB.family === 'burgundy' && dA.family === 'red')
      ) {
        if (bothMain) {
          mainToneMismatchCount += 1;
          scoreDelta -= 75;
        } else {
          secondaryToneMismatchCount += 1;
          scoreDelta -= 50;
        }
        continue;
      }

      if (dA.family === dB.family) {
        // Guard against subtle shade words inside the same generic family (e.g. "marro clar" vs "marro fosc" if unmatched)
        const aLight = /\b(clar|claro|light|suau|suave|pal|palo|pastell?)\b/.test(dA.rawNorm);
        const bLight = /\b(clar|claro|light|suau|suave|pal|palo|pastell?)\b/.test(dB.rawNorm);
        const aDark = /\b(fosc|oscuro|dark|intens|deep|xocolata|marengo|antracita)\b/.test(dA.rawNorm);
        const bDark = /\b(fosc|oscuro|dark|intens|deep|xocolata|marengo|antracita)\b/.test(dB.rawNorm);
        const lightDarkClash = (aLight && bDark) || (bLight && aDark);

        if (dA.exactTone === dB.exactTone && !lightDarkClash) {
          const identicalRaw = dA.rawNorm === dB.rawNorm;
          exactSameTonePairs += 1;
          // Cap tonal bonus so monochromatic outfits (especially all-black) don't overwhelmingly outscore multi-color palettes
          const pairGain =
            dA.family === 'black' ? (identicalRaw ? 4 : 3) : identicalRaw ? 6 : 4;
          const applied = Math.min(pairGain, Math.max(0, 10 - sameToneBonus));
          sameToneBonus += applied;
          scoreDelta += applied;
        } else {
          // Same color family (e.g. browns, greys, blues, greens, pinks, whites), DIFFERENT shade/variant!
          if (bothMain) {
            mainToneMismatchCount += 1;
            scoreDelta -= 95;
          } else {
            secondaryToneMismatchCount += 1;
            scoreDelta -= 75;
          }
        }
      } else {
        // Different families: reward consistent warm or cool undertones on neutrals
        if (dA.undertone !== 'neutral' && dA.undertone === dB.undertone) {
          scoreDelta += 4;
        }
      }
    }
  }

  return {
    scoreDelta,
    exactSameTonePairs,
    mainToneMismatchCount,
    secondaryToneMismatchCount,
  };
}

export interface OutfitPaletteSummary {
  paletteBucket: string;
  colorKeys: string[];
  nonBlackKeys: string[];
  isBlackDominant: boolean;
}

function resolvePrimaryColorKeyForDiversity(item: OutfitColorItem): string {
  const keys = getUnifiedGarmentColorKeys(item);
  if (keys.length > 0 && keys[0] !== 'altres') return keys[0];
  const desc = getItemColorToneDescriptor(item);
  if (desc) {
    if (desc.family === 'black') return 'negre';
    if (desc.family === 'white') return 'blanc';
    if (desc.family === 'cream_beige') return 'beix_cru';
    if (desc.family === 'brown') return desc.exactTone === 'camel_tan' ? 'camel' : 'marro';
    if (desc.family === 'grey') return 'gris';
    if (desc.family === 'navy') return 'blau_mari';
    if (desc.family === 'blue') return 'blau';
    if (desc.family === 'green') return 'verd';
    if (desc.family === 'burgundy') return 'bordeus';
    if (desc.family === 'red') return 'vermell';
    if (desc.family === 'terracotta_orange') return 'terracota_taronja';
    if (desc.family === 'pink') return 'rosa';
    if (desc.family === 'yellow') return 'groc_mostassa';
    if (desc.family === 'purple') return 'lila_morat';
  }
  return keys[0] || 'altres';
}

export function interleaveByColorFamily<T extends OutfitColorItem>(items: T[]): T[] {
  if (items.length <= 2) return items;
  const buckets = new Map<string, T[]>();
  for (const item of items) {
    const key = resolvePrimaryColorKeyForDiversity(item);
    const list = buckets.get(key) || [];
    list.push(item);
    buckets.set(key, list);
  }
  // Order buckets deterministically with non-black color families ahead of 'negre' in the first round
  const bucketKeys = Array.from(buckets.keys()).sort((a, b) => {
    if (a === 'negre' && b !== 'negre') return 1;
    if (b === 'negre' && a !== 'negre') return -1;
    return a.localeCompare(b);
  });
  const result: T[] = [];
  let idx = 0;
  let added = true;
  while (added) {
    added = false;
    for (const key of bucketKeys) {
      const list = buckets.get(key)!;
      if (idx < list.length) {
        result.push(list[idx]);
        added = true;
      }
    }
    idx++;
  }
  return result;
}

export function getOutfitPaletteSummary(
  items: Array<OutfitColorItem | null | undefined>
): OutfitPaletteSummary {
  const visible = items.filter(
    (g): g is OutfitColorItem =>
      Boolean(g) && g?.subcategory !== 'jewellery' && g?.subcategory !== 'socks'
  );
  if (visible.length === 0) {
    return {
      paletteBucket: 'neutre',
      colorKeys: [],
      nonBlackKeys: [],
      isBlackDominant: false,
    };
  }

  const mainItems = visible.filter((g) => MAIN_GARMENT_CATS.has(g.category || ''));
  const allKeySet = new Set<string>();
  const mainKeySet = new Set<string>();
  let visibleBlackCount = 0;
  let mainBlackCount = 0;

  for (const item of visible) {
    const key = resolvePrimaryColorKeyForDiversity(item);
    allKeySet.add(key);
    const isMain = MAIN_GARMENT_CATS.has(item.category || '');
    if (isMain) mainKeySet.add(key);
    if (key === 'negre') {
      visibleBlackCount += 1;
      if (isMain) mainBlackCount += 1;
    }
  }

  const colorKeys = Array.from(allKeySet);
  const nonBlackKeys = colorKeys.filter((k) => k !== 'negre');
  const nonBlackMain = Array.from(mainKeySet)
    .filter((k) => k !== 'negre')
    .sort();

  const isBlackDominant =
    (mainItems.length > 0 && mainBlackCount / mainItems.length >= 0.6) ||
    visibleBlackCount / visible.length >= 0.65;

  let paletteBucket = 'neutre';
  if (isBlackDominant) {
    paletteBucket = nonBlackMain.length > 0 ? `negre+${nonBlackMain[0]}` : 'negre';
  } else if (nonBlackMain.length > 0) {
    paletteBucket = nonBlackMain.slice(0, 2).join('+');
  } else {
    const nonBlackAllSorted = [...nonBlackKeys].sort();
    paletteBucket = nonBlackAllSorted.length > 0 ? nonBlackAllSorted.slice(0, 2).join('+') : 'negre';
  }

  return {
    paletteBucket,
    colorKeys,
    nonBlackKeys,
    isBlackDominant,
  };
}

export function hasSameColorToneMismatch(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  const res = evaluateOutfitToneHarmony(items);
  return res.mainToneMismatchCount > 0 || res.secondaryToneMismatchCount > 0;
}

// --- Occasion, Style Matrix, Formality & Coherence Engine ---

export const CANONICAL_OCCASIONS = [
  'Diari',
  'Casual social',
  'Elegant / Formal',
  'Sortir',
  'Esdeveniments',
  'Esport / Activitat',
  'Viatge / Relax',
] as const;

export type CanonicalOccasion = (typeof CANONICAL_OCCASIONS)[number];

export const FORMALITY_RANK: Record<'Esportiu' | 'Informal' | 'Smart casual' | 'Formal', number> = {
  Esportiu: 1,
  Informal: 2,
  'Smart casual': 3,
  Formal: 4,
};

export const STYLE_OCCASION_MATRIX: Record<
  CanonicalOccasion,
  { primary: string[]; secondary: string[] }
> = {
  Diari: {
    primary: ['Minimalista', 'Casual', 'Clásico', 'Urbano'],
    secondary: ['Deportivo'],
  },
  'Casual social': {
    primary: ['Casual', 'Minimalista', 'Romántico', 'Bohemio', 'Clásico', 'Urbano'],
    secondary: ['Elegante'],
  },
  'Elegant / Formal': {
    primary: ['Elegante', 'Sastrería', 'Clásico', 'Minimalista'],
    secondary: ['Romántico'],
  },
  Sortir: {
    primary: ['Elegante', 'Urbano', 'Romántico'],
    secondary: ['Casual', 'Bohemio'],
  },
  Esdeveniments: {
    primary: ['Elegante', 'Clásico', 'Romántico', 'Sastrería'],
    secondary: ['Minimalista'],
  },
  'Esport / Activitat': {
    primary: ['Deportivo'],
    secondary: ['Casual'],
  },
  'Viatge / Relax': {
    primary: ['Casual', 'Minimalista', 'Bohemio'],
    secondary: ['Deportivo', 'Clásico'],
  },
};

export const STYLE_COMPLEMENTARY_PAIRS: Record<string, string[]> = {
  Minimalista: ['Clásico', 'Sastrería', 'Casual', 'Elegante', 'Urbano'],
  Clásico: ['Minimalista', 'Sastrería', 'Elegante', 'Casual', 'Romántico'],
  Sastrería: ['Minimalista', 'Clásico', 'Elegante', 'Urbano'],
  Casual: ['Minimalista', 'Urbano', 'Bohemio', 'Clásico', 'Deportivo', 'Romántico'],
  Elegante: ['Minimalista', 'Clásico', 'Sastrería', 'Romántico'],
  Romántico: ['Elegante', 'Bohemio', 'Clásico', 'Casual', 'Minimalista'],
  Bohemio: ['Casual', 'Romántico', 'Minimalista'],
  Urbano: ['Minimalista', 'Casual', 'Sastrería', 'Deportivo', 'Elegante'],
  Deportivo: ['Casual', 'Urbano'],
};

export function normalizeCanonicalOccasion(raw?: string | null): CanonicalOccasion {
  const low = String(raw || '').toLowerCase().trim();
  if (!low) return 'Diari';
  for (const occ of CANONICAL_OCCASIONS) {
    if (occ.toLowerCase() === low) return occ;
  }
  if (/esport|deport|gimn|activit|camin|sport/.test(low)) return 'Esport / Activitat';
  if (/esdeveniment|evento|celebraci|boda|bateig|comuni|aniversari|festa/.test(low)) {
    return 'Esdeveniments';
  }
  if (/elegant|formal|acte|sofistica/.test(low)) return 'Elegant / Formal';
  if (/sortir|salir|nit|nocturn|copes|cita|sopar/.test(low)) return 'Sortir';
  if (/viatge|viaje|relax|escapad|vacan|cap de setmana/.test(low)) return 'Viatge / Relax';
  if (/casual\s*social|caf[eè]|dinar|amistat|trobada/.test(low)) return 'Casual social';
  return 'Diari';
}

export function normalizeCanonicalOccasions(
  rawOccasions?: string | string[] | null,
  fallbackOccasion?: string | null
): CanonicalOccasion[] {
  const rawList = Array.isArray(rawOccasions)
    ? rawOccasions
    : typeof rawOccasions === 'string' && rawOccasions.trim()
    ? rawOccasions.split(/[,;]+/)
    : [];

  const result: CanonicalOccasion[] = [];
  for (const entry of rawList) {
    const trimmed = String(entry || '').trim();
    if (!trimmed) continue;
    const norm = normalizeCanonicalOccasion(trimmed);
    if (!result.includes(norm)) {
      result.push(norm);
    }
  }
  if (result.length > 0) return result;
  return [normalizeCanonicalOccasion(fallbackOccasion)];
}

const CANONICAL_STYLES_CACHE = new Map<string, string[]>();

export function normalizeCanonicalStyles(style?: string | string[] | null): string[] {
  if (!style) return [];
  const rawKey = Array.isArray(style) ? style.join(',') : String(style);
  const cached = CANONICAL_STYLES_CACHE.get(rawKey);
  if (cached) return cached;
  if (CANONICAL_STYLES_CACHE.size > 300) {
    CANONICAL_STYLES_CACHE.clear();
  }

  const rawList = (Array.isArray(style) ? style : [style])
    .flatMap((entry) => String(entry || '').split(/[,;]+/))
    .map((s) => s.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const entry of rawList) {
    const low = entry.toLowerCase().trim();
    if (!low || low === 'atemporal' || low === 'preppy') continue;
    let canonical = '';
    if (low.includes('minimal')) canonical = 'Minimalista';
    else if (
      low.includes('clásic') ||
      low.includes('clàssic') ||
      low.includes('clasic') ||
      low.includes('clássic')
    ) {
      canonical = 'Clásico';
    } else if (low.includes('sastrer') || low.includes('sastrer')) canonical = 'Sastrería';
    else if (low.includes('casual')) canonical = 'Casual';
    else if (low.includes('elegant')) canonical = 'Elegante';
    else if (low.includes('romàntic') || low.includes('romantic')) canonical = 'Romántico';
    else if (low.includes('bohem') || low.includes('boho')) canonical = 'Bohemio';
    else if (low.includes('modern') || low.includes('urb')) canonical = 'Urbano';
    else if (low.includes('esport') || low.includes('deport') || low.includes('sport')) {
      canonical = 'Deportivo';
    } else if (entry.trim().length > 1) {
      canonical = entry.trim();
    }

    if (canonical && !result.some((r) => r.toLowerCase() === canonical.toLowerCase())) {
      result.push(canonical);
    }
  }
  CANONICAL_STYLES_CACHE.set(rawKey, result);
  return result;
}

const FORMALITY_ORDER_LIST: Array<'Esportiu' | 'Informal' | 'Smart casual' | 'Formal'> = [
  'Esportiu',
  'Informal',
  'Smart casual',
  'Formal',
];

function normalizeSingleFormalityToken(
  raw?: string | null
): 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal' | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const low = raw.toLowerCase().trim();
  if (!low) return undefined;
  if (low === 'esportiu' || /esport|deport|sport/.test(low)) return 'Esportiu';
  if (low === 'smart casual' || /smart/.test(low)) return 'Smart casual';
  if (low === 'formal' && !/informal/.test(low)) return 'Formal';
  if (low === 'informal' || /informal/.test(low)) return 'Informal';
  return undefined;
}

export function normalizeFormalityKeys(
  raw?: string | string[] | null
): Array<'Esportiu' | 'Informal' | 'Smart casual' | 'Formal'> {
  if (!raw) return [];
  const tokens = Array.isArray(raw)
    ? raw.flatMap((entry) => (typeof entry === 'string' ? entry.split(/[,;]+/) : []))
    : typeof raw === 'string'
      ? raw.split(/[,;]+/)
      : [];
  const seen = new Set<'Esportiu' | 'Informal' | 'Smart casual' | 'Formal'>();
  for (const tok of tokens) {
    const mapped = normalizeSingleFormalityToken(tok);
    if (mapped) seen.add(mapped);
  }
  return FORMALITY_ORDER_LIST.filter((level) => seen.has(level));
}

export function normalizeFormalityKey(
  raw?: string | string[] | null
): 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal' | undefined {
  return normalizeFormalityKeys(raw)[0];
}

const SPORT_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(xandall|ch[aá]ndal|tracksuit|running|gimn[aà]s|gym|fitness|sport|esporti(?:u|va|us|ves)|deportiv[ao]s?|jogger|leggings?\s+esport|sudadera|dessuadora|hoodie)(?=$|[^\p{L}\p{N}])/iu;
const FORMAL_NAME_REGEX =
  /(?:^|[^\p{L}\p{N}])(c[òo]ctel|cocktail|cerim[òo]nia|ceremonia|gala|festa|fiesta|esmoquin|smoking|stiletto|seda|set[íi]|sat[ée]n|vellut|terciopelo)(?=$|[^\p{L}\p{N}])/iu;

/**
 * Computes a soft formality estimate ONLY during runtime compatibility checks
 * when a legacy garment has no explicit `formality` assigned.
 * Never mutates stored garment records.
 */
const FORMALITY_CACHE = new Map<string, 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal'>();

export function inferSoftFormality(
  item?: OutfitColorItem | null
): 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal' {
  const explicit = normalizeFormalityKey(item?.formality);
  if (explicit) return explicit;
  if (!item) return 'Informal';

  const sub = (item.subcategory || '').toLowerCase();
  const styleKey = Array.isArray(item.style) ? item.style.join(',') : item.style || '';
  const cacheKey = `${sub}|${styleKey}|${item.name || ''}|${item.material || ''}`;
  const cached = FORMALITY_CACHE.get(cacheKey);
  if (cached) return cached;
  if (FORMALITY_CACHE.size > 600) {
    FORMALITY_CACHE.clear();
  }

  const styles = normalizeCanonicalStyles(item.style);
  const nameAndMat = `${item.name || ''} ${item.material || ''}`;

  let resolved: 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal' = 'Informal';
  if (
    sub === 'sweatshirt' ||
    sub === 'backpack' ||
    SPORT_NAME_REGEX.test(nameAndMat) ||
    (styles.includes('Deportivo') && !styles.includes('Casual') && !styles.includes('Urbano'))
  ) {
    resolved = 'Esportiu';
  } else if (sub === 'sneakers') {
    resolved =
      styles.includes('Deportivo') && !styles.includes('Minimalista') ? 'Esportiu' : 'Informal';
  } else if (
    sub === 'heels' ||
    FORMAL_NAME_REGEX.test(nameAndMat) ||
    (styles.includes('Elegante') &&
      !styles.includes('Casual') &&
      (sub === 'dress' || sub === 'two_piece' || sub === 'jumpsuit' || sub === 'mini_bag'))
  ) {
    resolved = 'Formal';
  } else if (
    sub === 'blazer' ||
    sub === 'shirt' ||
    sub === 'blouse' ||
    sub === 'shirt_blouse' ||
    sub === 'trousers' ||
    sub === 'vest' ||
    sub === 'loafers' ||
    sub === 'coat' ||
    sub === 'trench' ||
    sub === 'handbag' ||
    styles.includes('Sastrería') ||
    styles.includes('Elegante')
  ) {
    resolved = 'Smart casual';
  }

  FORMALITY_CACHE.set(cacheKey, resolved);
  return resolved;
}

export function inferSoftFormalities(
  item?: OutfitColorItem | null
): Array<'Esportiu' | 'Informal' | 'Smart casual' | 'Formal'> {
  const explicit = normalizeFormalityKeys(item?.formality);
  if (explicit.length > 0) return explicit;
  return [inferSoftFormality(item)];
}

export function getItemFormalityRank(item?: OutfitColorItem | null): number {
  return FORMALITY_RANK[inferSoftFormality(item)];
}

export function getItemFormalityRanks(item?: OutfitColorItem | null): number[] {
  return Array.from(new Set(inferSoftFormalities(item).map((f) => FORMALITY_RANK[f]))).sort(
    (a, b) => a - b
  );
}

export function isSportswearGarment(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  const explicitList = normalizeFormalityKeys(item.formality);
  if (explicitList.length === 1 && explicitList[0] === 'Esportiu') return true;
  const sub = (item.subcategory || '').toLowerCase();
  if (sub === 'sweatshirt' || sub === 'sneakers' || sub === 'backpack') return true;
  const styles = normalizeCanonicalStyles(item.style);
  if (styles.includes('Deportivo')) return true;
  if (item.name && SPORT_NAME_REGEX.test(item.name)) return true;
  return false;
}

export function isClearlyCompatibleFormalAccessory(item?: OutfitColorItem | null): boolean {
  if (!item) return false;
  if (item.category !== 'accessories' && item.category !== 'bags') return false;
  const explicitList = normalizeFormalityKeys(item.formality);
  if (
    explicitList.includes('Esportiu') &&
    !explicitList.some((f) => f === 'Smart casual' || f === 'Formal')
  ) {
    return false;
  }
  const sub = (item.subcategory || '').toLowerCase();
  if (sub === 'backpack' || sub === 'socks' || sub === 'raffia_bag') return false;
  const styles = normalizeCanonicalStyles(item.style);
  if (styles.includes('Deportivo')) return false;
  if (item.name && SPORT_NAME_REGEX.test(item.name)) return false;
  return true;
}

/**
 * Rule A: Occasion suitability guard.
 * Blocks sportswear on formal occasions (except clearly compatible accessories),
 * and blocks strictly formal pieces on sport/activity occasions.
 */
export function isGarmentForbiddenForOccasion(
  item: OutfitColorItem | null | undefined,
  occasionRaw?: string | null
): boolean {
  if (!item) return false;
  const occasion = normalizeCanonicalOccasion(occasionRaw);
  const explicitList = normalizeFormalityKeys(item.formality);
  const hasSmartOrFormal = explicitList.includes('Smart casual') || explicitList.includes('Formal');
  const sub = (item.subcategory || '').toLowerCase();
  const styles = normalizeCanonicalStyles(item.style);

  if (occasion === 'Elegant / Formal' || occasion === 'Esdeveniments') {
    if (isSportswearGarment(item) && !isClearlyCompatibleFormalAccessory(item)) {
      return true;
    }
    if (explicitList.includes('Esportiu') && !hasSmartOrFormal) return true;
    if (sub === 'sweatshirt' || sub === 'sneakers' || sub === 'backpack' || sub === 'shorts') {
      return true;
    }
    if (occasion === 'Elegant / Formal') {
      if (sub === 'jeans' || sub === 'raffia_bag' || sub === 't_shirt') {
        if (!hasSmartOrFormal) {
          return true;
        }
      }
      if (explicitList.length > 0 && !hasSmartOrFormal && item.category !== 'accessories') {
        return true;
      }
    }
  }

  if (occasion === 'Esport / Activitat') {
    if (explicitList.length > 0 && explicitList.every((f) => f === 'Formal')) return true;
    if (
      sub === 'heels' ||
      sub === 'two_piece' ||
      sub === 'blazer' ||
      sub === 'loafers' ||
      sub === 'mini_bag'
    ) {
      return true;
    }
    if (
      (styles.includes('Elegante') || styles.includes('Sastrería')) &&
      !styles.includes('Deportivo') &&
      !styles.includes('Casual')
    ) {
      return true;
    }
  }

  if (occasion === 'Sortir') {
    if (
      (explicitList.length > 0 && explicitList.every((f) => f === 'Esportiu')) ||
      sub === 'sweatshirt' ||
      sub === 'backpack'
    ) {
      return true;
    }
    if (styles.includes('Deportivo') && !styles.includes('Urbano') && !styles.includes('Casual')) {
      return true;
    }
  }

  return false;
}

function areConcreteRanksCoherent(
  core: OutfitColorItem[],
  ranks: number[],
  occasion: string
): boolean {
  const minRank = Math.min(...ranks);
  const maxRank = Math.max(...ranks);
  const diff = maxRank - minRank;

  if (diff >= 3) return false;
  if (diff <= 1) return true;

  // diff === 2: check if it is an acceptable bridge (e.g., clean Minimalista/Casual sneakers + blazer in Diari)
  if (minRank === 1 && maxRank === 3) {
    if (occasion === 'Elegant / Formal' || occasion === 'Esdeveniments' || occasion === 'Sortir') {
      return false;
    }
    const rank1Items = core.filter((_, idx) => ranks[idx] === 1);
    return rank1Items.every((g) => {
      const explicitList = normalizeFormalityKeys(g.formality);
      const isPureSport = explicitList.length === 1 && explicitList[0] === 'Esportiu';
      return (g.subcategory || '').toLowerCase() === 'sneakers' && !isPureSport;
    });
  }

  // minRank === 2 (Informal) && maxRank === 4 (Formal)
  if (minRank === 2 && maxRank === 4) {
    if (occasion === 'Esport / Activitat') return false;
    if (occasion === 'Elegant / Formal') return false;
    return true;
  }

  return false;
}

function getMinFormalitySpread(core: OutfitColorItem[]): number {
  if (core.length <= 1) return 0;
  const rankSets = core.map((g) => getItemFormalityRanks(g));
  for (const r of [1, 2, 3, 4]) {
    if (rankSets.every((set) => set.includes(r))) return 0;
  }
  for (const r of [1, 2, 3]) {
    if (rankSets.every((set) => set.includes(r) || set.includes(r + 1))) return 1;
  }
  return 2;
}

/**
 * Rule C: Formality coherence across all items in an outfit.
 * Allows same formality or 1-step difference freely; supports multi-formality items
 * by checking whether a coherent assignment of formality ranks exists across all core items.
 */
export function areFormalitiesCoherent(
  items: Array<OutfitColorItem | null | undefined>,
  occasionRaw?: string | null
): boolean {
  const occasion = normalizeCanonicalOccasion(occasionRaw);
  const core = items.filter(
    (g): g is OutfitColorItem =>
      Boolean(g) && g?.category !== 'accessories'
  );
  if (core.length <= 1) return true;

  const rankSets = core.map((g) => getItemFormalityRanks(g));
  if (rankSets.every((s) => s.length === 1)) {
    return areConcreteRanksCoherent(
      core,
      rankSets.map((s) => s[0]),
      occasion
    );
  }

  // Fast path for spread <= 1
  if (getMinFormalitySpread(core) <= 1) return true;

  // Backtrack combinations (core.length <= ~6, sets <= 4)
  const chosen: number[] = new Array(core.length);
  const search = (idx: number): boolean => {
    if (idx === core.length) {
      return areConcreteRanksCoherent(core, chosen, occasion);
    }
    for (const r of rankSets[idx]) {
      chosen[idx] = r;
      if (search(idx + 1)) return true;
    }
    return false;
  };
  return search(0);
}

const WINTER_ONLY_SUBCATS = new Set(['coat', 'winter_scarf', 'boots', 'tights']);
const SUMMER_ONLY_SUBCATS = new Set(['sandals', 'raffia_bag']);

function isWinterOnlyGarment(item: OutfitColorItem): boolean {
  const sub = (item.subcategory || '').toLowerCase();
  const seasons = Array.isArray(item.season) ? item.season : [];
  if (hasAtemporalSeason(seasons)) return false;
  const hasWarmSeason = seasons.includes('estiu') || seasons.includes('primavera');
  if (WINTER_ONLY_SUBCATS.has(sub) && !hasWarmSeason) return true;
  if (
    seasons.length > 0 &&
    !hasWarmSeason &&
    (seasons.includes('hivern') || seasons.includes('tardor')) &&
    (sub === 'coat' || sub === 'winter_scarf' || sub === 'sweater' || sub === 'boots' || sub === 'ankle_boots')
  ) {
    return true;
  }
  return false;
}

function isSummerOnlyGarment(item: OutfitColorItem): boolean {
  const sub = (item.subcategory || '').toLowerCase();
  const seasons = Array.isArray(item.season) ? item.season : [];
  if (hasAtemporalSeason(seasons)) return false;
  const hasColdSeason = seasons.includes('hivern') || seasons.includes('tardor');
  if (SUMMER_ONLY_SUBCATS.has(sub) && !hasColdSeason) return true;
  if (seasons.length === 1 && seasons[0] === 'estiu') return true;
  return false;
}

/**
 * Rule D: Prevents incompatible temperature/weather clashes inside the same outfit
 * (e.g. wool winter coat + summer sandals or strictly-winter sweater + strictly-summer raffia bag)
 * and checks eligibility against the active season selection.
 */
export function hasSeasonalWeatherClash(
  items: Array<OutfitColorItem | null | undefined>
): boolean {
  const valid = items.filter((g): g is OutfitColorItem => Boolean(g));
  if (valid.length <= 1) return false;
  const hasWinterOnly = valid.some((g) => isWinterOnlyGarment(g));
  const hasSummerOnly = valid.some((g) => isSummerOnlyGarment(g));
  return hasWinterOnly && hasSummerOnly;
}

export function isGarmentSeasonEligible(
  item: OutfitColorItem | null | undefined,
  effectiveSeasons: string[]
): boolean {
  if (!item) return false;
  const seasons = Array.isArray(item.season) ? item.season : [];
  if (seasons.length === 0 || hasAtemporalSeason(effectiveSeasons)) return true;
  return hasAtemporalSeason(seasons) || effectiveSeasons.some((s) => seasons.includes(s));
}

export function getOccasionStyleWeight(
  item: OutfitColorItem,
  occasionRaw?: string | null
): number {
  const occasion = normalizeCanonicalOccasion(occasionRaw);
  const matrix = STYLE_OCCASION_MATRIX[occasion];
  const itemOccasions = Array.isArray(item.occasions) ? item.occasions : [];
  const itemStyles = normalizeCanonicalStyles(item.style);

  let score = 0;
  if (itemOccasions.includes(occasion)) {
    score += 32;
  } else if (itemOccasions.length > 0) {
    // Has explicit occasions assigned, and none matches target occasion
    score -= 6;
  }

  let styleBonus = 0;
  for (const st of itemStyles) {
    if (matrix.primary.includes(st)) {
      styleBonus = Math.max(styleBonus, 18);
    } else if (matrix.secondary.includes(st)) {
      styleBonus = Math.max(styleBonus, 8);
    }
  }
  score += styleBonus;

  // Formality suitability bonus for target occasion (picks best matching selected formality)
  const ranks = getItemFormalityRanks(item);
  let formalityBonus = 0;
  for (const rank of ranks) {
    if (occasion === 'Elegant / Formal' || occasion === 'Esdeveniments') {
      if (rank === 4) formalityBonus = Math.max(formalityBonus, 12);
      else if (rank === 3) formalityBonus = Math.max(formalityBonus, 7);
    } else if (occasion === 'Esport / Activitat') {
      if (rank === 1) formalityBonus = Math.max(formalityBonus, 16);
      else if (rank === 2) formalityBonus = Math.max(formalityBonus, 4);
    } else if (occasion === 'Sortir') {
      if (rank === 3 || rank === 4) formalityBonus = Math.max(formalityBonus, 8);
    } else if (occasion === 'Viatge / Relax' || occasion === 'Diari' || occasion === 'Casual social') {
      if (rank === 2 || rank === 3) formalityBonus = Math.max(formalityBonus, 8);
    }
  }
  score += formalityBonus;

  return score;
}

export type DislikeReasonCodeRule =
  | 'color_clash'
  | 'formality_mismatch'
  | 'style_mismatch'
  | 'season_weather'
  | 'proportion_silhouette'
  | 'garment_pair_avoid'
  | 'specific_piece_avoid'
  | 'not_for_me'
  | 'other';

export const DISLIKE_REASON_OPTIONS: {
  code: DislikeReasonCodeRule;
  labelCa: string;
  hintCa: string;
}[] = [
  {
    code: 'color_clash',
    labelCa: 'Combinació de colors',
    hintCa: 'Evitar aquesta combinació de tons',
  },
  {
    code: 'garment_pair_avoid',
    labelCa: 'No combinen aquestes peces',
    hintCa: 'No tornar a ajuntar aquestes peces',
  },
  {
    code: 'specific_piece_avoid',
    labelCa: 'Peça concreta no em convenç',
    hintCa: 'Reduir la prioritat d’aquesta peça',
  },
  {
    code: 'formality_mismatch',
    labelCa: 'Formalitat / ocasió',
    hintCa: 'Massa formal o massa informal per a l’ocasió',
  },
  {
    code: 'style_mismatch',
    labelCa: "Estil no m'encaixa",
    hintCa: 'Evitar aquest estil en aquesta ocasió',
  },
  {
    code: 'season_weather',
    labelCa: 'Clima / temporada',
    hintCa: 'No adequada per aquesta temporada',
  },
  {
    code: 'proportion_silhouette',
    labelCa: 'Silueta o proporció',
    hintCa: 'Evitar aquesta barreja de talls o volums',
  },
  {
    code: 'not_for_me',
    labelCa: 'No em veig portant aquest conjunt',
    hintCa: 'No encaixa amb com em sento còmoda',
  },
  {
    code: 'other',
    labelCa: 'Altres',
    hintCa: 'Motiu personalitzat a la nota',
  },
];

export interface LearnedDislikeInput {
  exactSignature: string;
  coreSignature: string;
  title: string;
  createdAt?: string;
  rejectionCount?: number;
  lastRejectedAt?: string;
  reasons?: string[];
  note?: string;
  occasion?: string;
  style?: string;
  seasons?: string[];
  itemIds?: string[];
  problematicGarmentIds?: string[];
  colorPairs?: string[];
  subcategoryPairs?: string[];
  summaryRule?: string;
}

export interface LearnedPositiveOutfitInput {
  id?: string;
  name?: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
  feedback?: string;
  favorite?: boolean;
  style?: string;
  occasion?: string;
}

export interface LearnedFeedbackProfile {
  avoidedGarmentIds: Map<string, number>;
  avoidedGarmentOccasions: Map<string, number>;
  avoidedGarmentSeasons: Map<string, number>;
  avoidedGarmentPairs: Map<string, number>;
  avoidedColorPairs: Map<string, number>;
  avoidedStyleOccasions: Map<string, number>;
  avoidedSubcategoryPairs: Map<string, number>;
  preferredGarmentPairs: Map<string, number>;
  preferredStyleOccasions: Map<string, number>;
  preferredColorPairs: Map<string, number>;
  promptRulesSummary: string[];
  positiveInsightsSummary: string[];
}

export function getItemToneKey(item?: OutfitColorItem | null): string | null {
  const desc = getItemColorToneDescriptor(item);
  if (desc) return `${desc.family}:${desc.exactTone}`;
  const raw = normalizeColorText(item?.primaryColor || item?.color || '');
  return raw ? `raw:${raw}` : null;
}

function makeSortedPairKey(a: string, b: string): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

function bumpMapScore(map: Map<string, number>, key: string, delta: number, cap: number): void {
  if (!key) return;
  const next = Math.min(cap, (map.get(key) || 0) + delta);
  map.set(key, next);
}

export function buildDislikedFeedbackMetadata(params: {
  items: Array<OutfitColorItem & { id: string; name?: string }>;
  reasons: DislikeReasonCodeRule[];
  note?: string;
  occasion?: string;
  style?: string;
  seasons?: string[];
  problematicGarmentIds?: string[];
}): {
  itemIds: string[];
  problematicGarmentIds: string[];
  colorPairs: string[];
  subcategoryPairs: string[];
  summaryRule: string;
} {
  const { items, reasons, note, occasion, style, seasons, problematicGarmentIds = [] } = params;
  const itemIds = items.map((g) => g.id).filter(Boolean);
  const probSet = new Set(problematicGarmentIds);
  const focusItems =
    probSet.size > 0
      ? items.filter((g) => probSet.has(g.id))
      : items.filter((g) => g.category !== 'accessories');

  const colorPairKeys = new Set<string>();
  const subcatPairKeys = new Set<string>();

  if (reasons.includes('color_clash')) {
    const comparePool = items.filter((g) => g.subcategory !== 'jewellery' && g.subcategory !== 'socks');
    for (let i = 0; i < focusItems.length; i++) {
      const tA = getItemToneKey(focusItems[i]);
      if (!tA) continue;
      const partners = probSet.size === 1 ? comparePool : focusItems;
      for (const p of partners) {
        if (p.id === focusItems[i].id) continue;
        const tB = getItemToneKey(p);
        if (!tB || tA === tB) continue;
        colorPairKeys.add(makeSortedPairKey(tA, tB));
      }
    }
  }

  if (reasons.includes('proportion_silhouette') || reasons.includes('garment_pair_avoid')) {
    const corePool = items.filter((g) => g.category !== 'accessories');
    for (let i = 0; i < focusItems.length; i++) {
      const sA = (focusItems[i].subcategory || '').trim();
      if (!sA) continue;
      const partners = probSet.size === 1 ? corePool : focusItems;
      for (const p of partners) {
        if (p.id === focusItems[i].id) continue;
        const sB = (p.subcategory || '').trim();
        if (!sB) continue;
        subcatPairKeys.add(makeSortedPairKey(sA, sB));
      }
    }
  }

  const summaryRule = formatDislikeSummaryCa({
    title: '',
    reasons,
    note,
    occasion,
    style,
    seasons,
    problematicNames: items.filter((g) => probSet.has(g.id)).map((g) => g.name || ''),
    items,
  });

  return {
    itemIds,
    problematicGarmentIds,
    colorPairs: Array.from(colorPairKeys).slice(0, 20),
    subcategoryPairs: Array.from(subcatPairKeys).slice(0, 20),
    summaryRule,
  };
}

export function formatDislikeSummaryCa(input: {
  title?: string;
  reasons?: string[];
  note?: string;
  occasion?: string;
  style?: string;
  seasons?: string[];
  problematicNames?: string[];
  items?: Array<OutfitColorItem & { name?: string }>;
}): string {
  const reasonLabels = (input.reasons || [])
    .map((code) => DISLIKE_REASON_OPTIONS.find((opt) => opt.code === code)?.labelCa || '')
    .filter(Boolean);

  const piecesText =
    input.problematicNames && input.problematicNames.length > 0
      ? input.problematicNames.filter(Boolean).join(' + ')
      : '';

  const colorList = Array.from(
    new Set(
      (input.items || [])
        .map((g) => (g.primaryColor || g.color || '').trim())
        .filter(Boolean)
    )
  );

  const chunks: string[] = [];
  if (reasonLabels.length > 0) {
    chunks.push(reasonLabels.join(', '));
  }
  if (piecesText) {
    chunks.push(`Peces: ${piecesText}`);
  } else if (input.reasons?.includes('color_clash') && colorList.length >= 2) {
    chunks.push(`Colors: ${colorList.slice(0, 3).join(' + ')}`);
  }
  if (input.occasion) {
    chunks.push(`Ocasió: ${input.occasion}`);
  }
  if (input.reasons?.includes('style_mismatch') && input.style) {
    chunks.push(`Estil: ${input.style}`);
  }
  if (input.reasons?.includes('season_weather') && input.seasons && input.seasons.length > 0) {
    chunks.push(`Temporada: ${input.seasons.join(', ')}`);
  }
  if (input.note && input.note.trim()) {
    chunks.push(`«${input.note.trim()}»`);
  }

  if (chunks.length === 0) {
    return input.title ? `Descartat: ${input.title}` : 'Combinació descartada per l’usuària';
  }
  return chunks.join(' · ');
}

export function buildLearnedFeedbackProfile<T extends OutfitColorItem & { id: string; name?: string }>(
  dislikedRecords: LearnedDislikeInput[] = [],
  savedOutfits: LearnedPositiveOutfitInput[] = [],
  garments: T[] = []
): LearnedFeedbackProfile {
  const profile: LearnedFeedbackProfile = {
    avoidedGarmentIds: new Map(),
    avoidedGarmentOccasions: new Map(),
    avoidedGarmentSeasons: new Map(),
    avoidedGarmentPairs: new Map(),
    avoidedColorPairs: new Map(),
    avoidedStyleOccasions: new Map(),
    avoidedSubcategoryPairs: new Map(),
    preferredGarmentPairs: new Map(),
    preferredStyleOccasions: new Map(),
    preferredColorPairs: new Map(),
    promptRulesSummary: [],
    positiveInsightsSummary: [],
  };

  const byId = new Map<string, T>(garments.map((g) => [g.id, g]));
  const ruleLines = new Set<string>();

  for (const rec of dislikedRecords) {
    const reasons = Array.isArray(rec.reasons) ? rec.reasons : [];
    const itemIds = Array.isArray(rec.itemIds) ? rec.itemIds.filter(Boolean) : [];
    const probIds = Array.isArray(rec.problematicGarmentIds)
      ? rec.problematicGarmentIds.filter(Boolean)
      : [];
    const items = itemIds.map((id) => byId.get(id)).filter((g): g is T => Boolean(g));
    const coreItems = items.filter((g) => g.category !== 'accessories');
    const coreIds = coreItems.length > 0 ? coreItems.map((g) => g.id) : itemIds;
    const focusIds = probIds.length > 0 ? probIds : coreIds;
    const normOcc = rec.occasion ? normalizeCanonicalOccasion(rec.occasion) : undefined;
    // Progressive scaling: 1st rejection stays gentle (exploratory); repeated rejections escalate smoothly
    const repeatMult = Math.min(3, Math.max(1, Number(rec.rejectionCount) || 1));

    // 1. Specific piece avoidance (ONLY targets flagged problematic pieces — never penalizes entire outfit indiscriminately)
    if (reasons.includes('specific_piece_avoid')) {
      if (probIds.length > 0) {
        for (const gid of probIds) {
          bumpMapScore(profile.avoidedGarmentIds, gid, 14 * repeatMult, 75);
          if (normOcc) {
            bumpMapScore(profile.avoidedGarmentOccasions, `${gid}|${normOcc}`, 10 * repeatMult, 55);
          }
        }
      } else if (normOcc) {
        for (const gid of coreIds) {
          bumpMapScore(profile.avoidedGarmentOccasions, `${gid}|${normOcc}`, 5 * repeatMult, 30);
        }
      }
    }

    // 2. Garment pair avoidance
    if (reasons.includes('garment_pair_avoid')) {
      if (probIds.length >= 2) {
        for (let i = 0; i < probIds.length; i++) {
          for (let j = i + 1; j < probIds.length; j++) {
            bumpMapScore(
              profile.avoidedGarmentPairs,
              makeSortedPairKey(probIds[i], probIds[j]),
              20 * repeatMult,
              110
            );
          }
        }
      } else if (probIds.length === 1) {
        const targetId = probIds[0];
        for (const otherId of coreIds) {
          if (otherId !== targetId) {
            bumpMapScore(
              profile.avoidedGarmentPairs,
              makeSortedPairKey(targetId, otherId),
              12 * repeatMult,
              75
            );
          }
        }
      } else if (coreIds.length >= 2) {
        for (let i = 0; i < coreIds.length; i++) {
          for (let j = i + 1; j < coreIds.length; j++) {
            bumpMapScore(
              profile.avoidedGarmentPairs,
              makeSortedPairKey(coreIds[i], coreIds[j]),
              8 * repeatMult,
              55
            );
          }
        }
      }
    }

    // 3. Color clash avoidance (targets specific color pairs, never single colors)
    if (reasons.includes('color_clash')) {
      if (Array.isArray(rec.colorPairs) && rec.colorPairs.length > 0) {
        for (const cp of rec.colorPairs) {
          bumpMapScore(profile.avoidedColorPairs, cp, 15 * repeatMult, 80);
        }
      } else if (items.length >= 2) {
        const focusColorItems =
          probIds.length > 0 ? items.filter((g) => probIds.includes(g.id)) : coreItems;
        for (const a of focusColorItems) {
          const tA = getItemToneKey(a);
          if (!tA) continue;
          const partners = probIds.length === 1 ? items : focusColorItems;
          for (const b of partners) {
            if (a.id === b.id) continue;
            const tB = getItemToneKey(b);
            if (!tB || tA === tB) continue;
            bumpMapScore(profile.avoidedColorPairs, makeSortedPairKey(tA, tB), 14 * repeatMult, 75);
          }
        }
      }
    }

    // 4. Formality / occasion mismatch
    if (reasons.includes('formality_mismatch') && normOcc) {
      const targetFormalityIds = probIds.length > 0 ? probIds : focusIds.slice(0, 2);
      for (const gid of targetFormalityIds) {
        bumpMapScore(profile.avoidedGarmentOccasions, `${gid}|${normOcc}`, 14 * repeatMult, 65);
      }
    }

    // 5. Style mismatch
    if (reasons.includes('style_mismatch')) {
      if (rec.style && normOcc) {
        for (const st of normalizeCanonicalStyles(rec.style)) {
          bumpMapScore(profile.avoidedStyleOccasions, `${st}|${normOcc}`, 14 * repeatMult, 60);
        }
      }
      if (probIds.length > 0 && normOcc) {
        for (const gid of probIds) {
          bumpMapScore(profile.avoidedGarmentOccasions, `${gid}|${normOcc}`, 10 * repeatMult, 50);
        }
      }
    }

    // 6. Season / weather mismatch
    if (reasons.includes('season_weather') && Array.isArray(rec.seasons)) {
      for (const s of rec.seasons) {
        const normSeason = String(s).toLowerCase().trim();
        if (!normSeason || normSeason === 'atemporal') continue;
        for (const gid of probIds.length > 0 ? probIds : focusIds.slice(0, 2)) {
          bumpMapScore(profile.avoidedGarmentSeasons, `${gid}|${normSeason}`, 16 * repeatMult, 70);
        }
      }
    }

    // 7. Proportion / silhouette clash
    if (reasons.includes('proportion_silhouette')) {
      if (Array.isArray(rec.subcategoryPairs) && rec.subcategoryPairs.length > 0) {
        for (const sp of rec.subcategoryPairs) {
          bumpMapScore(profile.avoidedSubcategoryPairs, sp, 12 * repeatMult, 55);
        }
      }
      if (probIds.length >= 2) {
        for (let i = 0; i < probIds.length; i++) {
          for (let j = i + 1; j < probIds.length; j++) {
            bumpMapScore(
              profile.avoidedGarmentPairs,
              makeSortedPairKey(probIds[i], probIds[j]),
              14 * repeatMult,
              70
            );
          }
        }
      }
    }

    // 8. "not_for_me" ("No em veig portant aquest conjunt") -> gentle style+occasion hint only
    if (reasons.includes('not_for_me') && rec.style && normOcc) {
      for (const st of normalizeCanonicalStyles(rec.style)) {
        bumpMapScore(profile.avoidedStyleOccasions, `${st}|${normOcc}`, 8 * repeatMult, 40);
      }
    }

    const hasActionableDetails =
      reasons.length > 0 || (typeof rec.note === 'string' && rec.note.trim().length > 0);
    if (hasActionableDetails) {
      const formatted =
        rec.summaryRule ||
        formatDislikeSummaryCa({
          title: rec.title,
          reasons,
          note: rec.note,
          occasion: rec.occasion,
          style: rec.style,
          seasons: rec.seasons,
          problematicNames: probIds.map((id) => byId.get(id)?.name || '').filter(Boolean),
          items,
        });
      if (formatted) {
        ruleLines.add(formatted);
      }
    }
  }

  profile.promptRulesSummary = Array.from(ruleLines).slice(0, 15);

  // Learn positive affinities from loved / liked saved outfits
  const positiveSummaryLines = new Set<string>();
  for (const outfit of savedOutfits) {
    const isLoved = outfit.feedback === 'love' || outfit.favorite;
    const isLiked = outfit.feedback === 'like';
    if (!isLoved && !isLiked) continue;

    const weight = isLoved ? 10 : 5;
    const normOcc = outfit.occasion ? normalizeCanonicalOccasion(outfit.occasion) : undefined;
    if (normOcc && outfit.style) {
      for (const st of normalizeCanonicalStyles(outfit.style)) {
        bumpMapScore(profile.preferredStyleOccasions, `${st}|${normOcc}`, weight, 24);
      }
    }

    const ids = [
      outfit.onePieceId,
      outfit.topId,
      outfit.bottomId,
      outfit.midLayerId,
      outfit.outerwearId,
      outfit.footwearId,
      outfit.bagId,
    ].filter((id): id is string => Boolean(id));

    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        bumpMapScore(profile.preferredGarmentPairs, makeSortedPairKey(ids[i], ids[j]), weight / 2, 16);
      }
    }

    const items = ids.map((id) => byId.get(id)).filter((g): g is T => Boolean(g));
    for (let i = 0; i < items.length; i++) {
      const tA = getItemToneKey(items[i]);
      if (!tA) continue;
      for (let j = i + 1; j < items.length; j++) {
        const tB = getItemToneKey(items[j]);
        if (!tB) continue;
        bumpMapScore(profile.preferredColorPairs, makeSortedPairKey(tA, tB), weight / 2, 14);
      }
    }

    if (isLoved && outfit.name) {
      const parts = [outfit.name];
      if (outfit.style) parts.push(outfit.style);
      if (normOcc) parts.push(normOcc);
      positiveSummaryLines.add(parts.join(' · '));
    }
  }

  profile.positiveInsightsSummary = Array.from(positiveSummaryLines).slice(0, 8);
  return profile;
}

export interface PhaseAValidationResult {
  valid: boolean;
  hasExplicitProhibition: boolean;
  failedRules: string[];
  passedRules: string[];
}

function getItemTextForSilhouette(item: OutfitColorItem): string {
  return normalizePrefText(
    [item.name || '', item.subcategory || '', item.notes || '', ...(item.tags || [])].join(' ')
  );
}

/**
 * PHASE A: Mandatory Hard Validation (Eliminatory).
 * Any outfit failing Rules A-E or an explicit user prohibition CANNOT be rescued
 * by a high Phase B score.
 */
export function validateOutfitMandatoryRules(params: {
  items: Array<OutfitColorItem | null | undefined>;
  occasion?: string | null;
  effectiveSeasons?: string[];
  selectedColors?: string[];
  isSpecificColorMode?: boolean;
  personalPreferences?: PersonalPreferencesProfile | null;
  outfitSignature?: OutfitSignatureInput;
  dislikedSet?: Set<string>;
  winterMode?: boolean;
  slots?: {
    top?: OutfitColorItem;
    bottom?: OutfitColorItem;
    onePiece?: OutfitColorItem;
    midLayer?: OutfitColorItem;
    outerwear?: OutfitColorItem;
  };
}): PhaseAValidationResult {
  const {
    items,
    occasion: rawOccasion,
    effectiveSeasons = ['primavera', 'estiu', 'tardor', 'hivern'],
    selectedColors = [],
    isSpecificColorMode = false,
    personalPreferences = null,
    outfitSignature,
    dislikedSet,
    winterMode = isWinterOutfitMode(effectiveSeasons),
    slots,
  } = params;

  const validItems = items.filter((g): g is OutfitColorItem => Boolean(g));
  const failedRules: string[] = [];
  const passedRules: string[] = [];
  let hasExplicitProhibition = false;

  if (validItems.length === 0) {
    return {
      valid: false,
      hasExplicitProhibition: false,
      failedRules: ['empty_outfit'],
      passedRules: [],
    };
  }

  // Rule A: Occasion suitability
  if (validItems.some((g) => isGarmentForbiddenForOccasion(g, rawOccasion))) {
    failedRules.push('rule_a_occasion_forbidden');
  } else {
    passedRules.push('Regla A (Ocasió)');
  }

  // Rule B: Layering & structural invariants (Peto + top, contextual layering & winter 3 layers)
  let ruleBFailed = false;
  if (slots?.onePiece && isPetoOrPichiGarment(slots.onePiece) && !slots.top) {
    failedRules.push('rule_b_peto_missing_top');
    ruleBFailed = true;
  }
  const layeringRes = validateContextualLayering(slots, validItems, winterMode);
  if (!layeringRes.valid) {
    failedRules.push(layeringRes.reasonCode || 'rule_b_winter_3_layers');
    ruleBFailed = true;
  }
  if (!ruleBFailed) {
    passedRules.push('Regla B (Estructura i capes)');
  }

  // Rule C: Formality coherence
  if (!areFormalitiesCoherent(validItems, rawOccasion)) {
    failedRules.push('rule_c_formality_incoherent');
  } else {
    passedRules.push('Regla C (Formalitat)');
  }

  // Rule D: Season & weather coherence
  const seasonConflict =
    hasSeasonalWeatherClash(validItems) ||
    (!hasAtemporalSeason(effectiveSeasons) &&
      validItems.some((g) => !isGarmentSeasonEligible(g, effectiveSeasons)));
  if (seasonConflict) {
    failedRules.push('rule_d_season_weather_clash');
  } else {
    passedRules.push('Regla D (Clima i temporada)');
  }

  // Rule E: Navy + Black (except denim) & Tights with pants & Specific color requirement
  let ruleEFailed = false;
  if (hasNavyBlackConflict(validItems).conflict) {
    failedRules.push('rule_e_navy_black_conflict');
    ruleEFailed = true;
  }
  if (hasPantsInOutfit(validItems) && hasTightsInOutfit(validItems)) {
    failedRules.push('rule_e_tights_with_pants');
    ruleEFailed = true;
  }
  if (
    isSpecificColorMode &&
    selectedColors.length > 0 &&
    getOutfitColorMatchStats(validItems, selectedColors).matchedItemsCount === 0
  ) {
    failedRules.push('rule_e_specific_color_missing');
    ruleEFailed = true;
  }
  if (!ruleEFailed) {
    passedRules.push('Regla E (Harmonia bàsica)');
  }

  // Disliked signature exact/core filter
  if (outfitSignature && dislikedSet && isOutfitInDislikedList(outfitSignature, dislikedSet)) {
    failedRules.push('disliked_signature');
  }

  // Explicit user prohibitions (PersonalPreferencesProfile) — ALWAYS prevail!
  if (personalPreferences) {
    const colorEval = evaluatePersonalColorCompatibility(
      validItems.map((g, i) => ({ ...g, id: g.id || `item_${i}` })),
      personalPreferences
    );
    if (colorEval.hasExplicitProhibition) {
      hasExplicitProhibition = true;
      failedRules.push('explicit_color_prohibition');
    }

    // Explicit garment ID prohibitions
    const prohibitedGarmentIds = new Set(
      (personalPreferences.garmentsAndSilhouettes.dislikedGarmentIds || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => r.key)
    );
    if (validItems.some((g) => g.id && prohibitedGarmentIds.has(g.id))) {
      hasExplicitProhibition = true;
      failedRules.push('explicit_garment_prohibition');
    }

    // Explicit garment type / subcategory prohibitions
    const prohibitedTypes = (
      personalPreferences.garmentsAndSilhouettes.dislikedGarmentTypes || []
    ).filter((r) => r.level === 'explicit_prohibition');
    if (prohibitedTypes.length > 0) {
      for (const g of validItems) {
        const subNorm = normalizePrefText(g.subcategory);
        const nameNorm = normalizePrefText(g.name);
        if (
          prohibitedTypes.some(
            (r) =>
              r.key === subNorm ||
              (r.label && nameNorm.includes(normalizePrefText(r.label))) ||
              nameNorm.includes(r.key)
          )
        ) {
          hasExplicitProhibition = true;
          failedRules.push('explicit_garment_type_prohibition');
          break;
        }
      }
    }

    // Explicit garment pair prohibitions
    const prohibitedPairs = new Set(
      (personalPreferences.garmentsAndSilhouettes.rejectedGarmentPairings || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => r.key)
    );
    if (prohibitedPairs.size > 0) {
      const ids = validItems.map((g) => g.id).filter((id): id is string => Boolean(id));
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          if (prohibitedPairs.has(makeSortedPairKey(ids[i], ids[j]))) {
            hasExplicitProhibition = true;
            failedRules.push('explicit_garment_pair_prohibition');
          }
        }
      }
    }

    // Explicit silhouette prohibitions
    const prohibitedSilhouettes = (
      personalPreferences.garmentsAndSilhouettes.dislikedSilhouettes || []
    ).filter((r) => r.level === 'explicit_prohibition');
    if (prohibitedSilhouettes.length > 0) {
      for (const g of validItems) {
        const txt = getItemTextForSilhouette(g);
        if (prohibitedSilhouettes.some((r) => txt.includes(r.key))) {
          hasExplicitProhibition = true;
          failedRules.push('explicit_silhouette_prohibition');
          break;
        }
      }
    }

    // Explicit style prohibitions
    const prohibitedStyles = new Set(
      (personalPreferences.styleAndOccasion.avoidedStyles || [])
        .filter((r) => r.level === 'explicit_prohibition')
        .map((r) => r.key)
    );
    if (prohibitedStyles.size > 0) {
      for (const g of validItems) {
        const gStyles = normalizeCanonicalStyles(g.style).map((s) => normalizePrefText(s));
        if (gStyles.some((s) => prohibitedStyles.has(s))) {
          hasExplicitProhibition = true;
          failedRules.push('explicit_style_prohibition');
          break;
        }
      }
    }

    // Explicit garment compatibility matrix & per-piece prohibitions (Tier 2 vs Tier 3 exceptions)
    const matrixEval = evaluateGarmentCompatibilityMatrix(
      validItems as Garment[],
      personalPreferences,
      {
        occasion: normalizeCanonicalOccasion(rawOccasion),
        seasons: effectiveSeasons as any[],
      }
    );
    if (matrixEval.hasExplicitProhibition) {
      hasExplicitProhibition = true;
      failedRules.push('explicit_compatibility_prohibition');
    }

    if (!hasExplicitProhibition) {
      passedRules.push('Sense prohibicions explícites');
    }
  }

  return {
    valid: failedRules.length === 0,
    hasExplicitProhibition,
    failedRules: Array.from(new Set(failedRules)),
    passedRules,
  };
}

export interface OutfitScoringResult {
  valid: boolean;
  totalScore: number; // 0..100 or -999 if Phase A invalid
  dimensionScores: OutfitDimensionScores;
  trace: OutfitDiagnosticTrace;
}

function getNormalizedRuleImpact(weight: number, confidence: number, origin: string): number {
  const originFactor = origin === 'manual' ? 1.0 : origin === 'outfit_feedback' ? 0.78 : 0.72;
  return weight * Math.max(0.3, confidence) * originFactor;
}

/**
 * PHASE B: Normalized Multi-Dimensional Personalized Scoring.
 * Zero double-counting across dimensions:
 * 1. personalPreferences (35%): garment types/IDs, pairs, silhouettes, style preferences, occasion prefs
 * 2. personalColorHarmony (25%): personal color matrix + tone harmony + selected palette match
 * 3. occasionAndStyleFit (15%): occasion matrix fit, styleFilter, pairwise style & formality tightness
 * 4. silhouetteAndProportions (10%): category pairings, layer architecture, pattern restraint
 * 5. underusedGarmentRotation (10%): generator underexposure + balanced wearCount
 * 6. proposalDiversity (5%): semantic diversity vs already selected looks
 */
export function scoreOutfitRecommendation(params: {
  items: Array<OutfitColorItem | null | undefined>;
  occasion?: string | null;
  effectiveSeasons?: string[];
  selectedColors?: string[];
  isSpecificColorMode?: boolean;
  styleFilter?: string | string[];
  learnedProfile?: LearnedFeedbackProfile | null;
  personalPreferences?: PersonalPreferencesProfile | null;
  rotationStats?: Record<string, GarmentRotationStats> | null;
  diversityScore0to100?: number;
  outfitSignature?: OutfitSignatureInput;
  dislikedSet?: Set<string>;
  winterMode?: boolean;
  slots?: {
    top?: OutfitColorItem;
    bottom?: OutfitColorItem;
    onePiece?: OutfitColorItem;
    midLayer?: OutfitColorItem;
    outerwear?: OutfitColorItem;
  };
  selectionReason?: string;
  creativityLevel?: OutfitCreativityLevel;
}): OutfitScoringResult {
  const {
    items,
    occasion: rawOccasion,
    effectiveSeasons = ['primavera', 'estiu', 'tardor', 'hivern'],
    selectedColors = [],
    isSpecificColorMode = false,
    styleFilter = 'all',
    learnedProfile = null,
    personalPreferences = null,
    rotationStats = null,
    diversityScore0to100 = 85,
    outfitSignature,
    dislikedSet,
    winterMode = isWinterOutfitMode(effectiveSeasons),
    slots,
    selectionReason = 'Coherència i personalització combinades',
    creativityLevel = 'balanced',
  } = params;

  const valid = items.filter((g): g is OutfitColorItem => Boolean(g));
  const phaseA = validateOutfitMandatoryRules({
    items: valid,
    occasion: rawOccasion,
    effectiveSeasons,
    selectedColors,
    isSpecificColorMode,
    personalPreferences,
    outfitSignature,
    dislikedSet,
    winterMode,
    slots,
  });

  if (!phaseA.valid) {
    return {
      valid: false,
      totalScore: -999,
      dimensionScores: {
        personalPreferences: 0,
        personalColorHarmony: 0,
        occasionAndStyleFit: 0,
        silhouetteAndProportions: 0,
        underusedGarmentRotation: 0,
        proposalDiversity: 0,
      },
      trace: {
        garmentIds: valid.map((g) => g.id || '').filter(Boolean),
        passedMandatoryRules: phaseA.passedRules,
        totalScore: 0,
        dimensionScores: {
          personalPreferences: 0,
          personalColorHarmony: 0,
          occasionAndStyleFit: 0,
          silhouetteAndProportions: 0,
          underusedGarmentRotation: 0,
          proposalDiversity: 0,
        },
        appliedPreferences: [],
        penaltiesApplied: phaseA.failedRules,
        selectionReason: `Descartat a Fase A: ${phaseA.failedRules.join(', ')}`,
      },
    };
  }

  const occasion = normalizeCanonicalOccasion(rawOccasion);
  const coreItems = valid.filter((g) => g.category !== 'accessories');
  const activeCore = coreItems.length > 0 ? coreItems : valid;
  const appliedPreferences: string[] = [];
  const penaltiesApplied: string[] = [];

  // --- Dimension 1: Personal Preferences (0..100, neutral = 55) ---
  let prefDelta = 0;
  const itemIds = valid.map((g) => g.id).filter((id): id is string => Boolean(id));

  if (personalPreferences) {
    const gPrefs = personalPreferences.garmentsAndSilhouettes;
    const sPrefs = personalPreferences.styleAndOccasion;

    // Garment types preferred / disliked
    for (const g of activeCore) {
      const subNorm = normalizePrefText(g.subcategory);
      const nameNorm = normalizePrefText(g.name);
      for (const r of gPrefs.preferredGarmentTypes) {
        if (r.key === subNorm || nameNorm.includes(r.key)) {
          const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 14);
          prefDelta += pts;
          appliedPreferences.push(`Tipus preferit (${r.label || r.key}): +${pts}`);
        }
      }
      for (const r of gPrefs.dislikedGarmentTypes) {
        if (r.key === subNorm || nameNorm.includes(r.key)) {
          const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 24);
          prefDelta -= pts;
          penaltiesApplied.push(`Tipus poc preferit (${r.label || r.key}): -${pts}`);
        }
      }

      // Specific garment IDs (only non-explicit ones reach here)
      if (g.id) {
        const idRule = gPrefs.dislikedGarmentIds.find((r) => r.key === g.id);
        if (idRule) {
          const pts = Math.round(
            getNormalizedRuleImpact(idRule.weight, idRule.confidence, idRule.origin) * 28
          );
          prefDelta -= pts;
          penaltiesApplied.push(`Peça amb valoració negativa (${g.name || g.id}): -${pts}`);
        }
      }

      // Silhouettes
      const silTxt = getItemTextForSilhouette(g);
      for (const r of gPrefs.preferredSilhouettes) {
        if (silTxt.includes(r.key)) {
          const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 10);
          prefDelta += pts;
          appliedPreferences.push(`Silueta preferida (${r.label || r.key}): +${pts}`);
        }
      }
      for (const r of gPrefs.dislikedSilhouettes) {
        if (silTxt.includes(r.key)) {
          const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 20);
          prefDelta -= pts;
          penaltiesApplied.push(`Silueta rebutjada (${r.label || r.key}): -${pts}`);
        }
      }
    }

    // Rejected garment pairings
    for (let i = 0; i < itemIds.length; i++) {
      for (let j = i + 1; j < itemIds.length; j++) {
        const pk = makeSortedPairKey(itemIds[i], itemIds[j]);
        const pairRule = gPrefs.rejectedGarmentPairings.find((r) => r.key === pk);
        if (pairRule) {
          const pts = Math.round(
            getNormalizedRuleImpact(pairRule.weight, pairRule.confidence, pairRule.origin) * 32
          );
          prefDelta -= pts;
          penaltiesApplied.push(`Parella de peces evitada: -${pts}`);
        }
      }
    }

    // Styles preferred / avoided
    const outfitStyleSet = new Set(
      activeCore.flatMap((g) => normalizeCanonicalStyles(g.style)).map((s) => normalizePrefText(s))
    );
    for (const r of sPrefs.preferredStyles) {
      if (outfitStyleSet.has(r.key)) {
        const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 14);
        prefDelta += pts;
        appliedPreferences.push(`Estil personal (${r.label || r.key}): +${pts}`);
      }
    }
    for (const r of sPrefs.avoidedStyles) {
      if (outfitStyleSet.has(r.key)) {
        const pts = Math.round(getNormalizedRuleImpact(r.weight, r.confidence, r.origin) * 22);
        prefDelta -= pts;
        penaltiesApplied.push(`Estil que no encaixa (${r.label || r.key}): -${pts}`);
      }
    }

    // Usual formality alignment
    if (sPrefs.usualFormality && sPrefs.usualFormality.length > 0) {
      const usualSet = new Set(sPrefs.usualFormality);
      const matchCount = activeCore.filter((g) =>
        inferSoftFormalities(g).some((f) => usualSet.has(f))
      ).length;
      if (matchCount === activeCore.length) {
        prefDelta += 7;
        appliedPreferences.push('Formalitat habitual alineada (+7)');
      }
    }

    // Per-occasion custom preferences
    const occRule = sPrefs.occasionPreferences?.[occasion];
    if (occRule) {
      const occPrefStyleNorms = new Set(occRule.preferredStyles.map((s) => normalizePrefText(s)));
      const occAvoidStyleNorms = new Set(occRule.avoidedStyles.map((s) => normalizePrefText(s)));
      for (const st of outfitStyleSet) {
        if (occPrefStyleNorms.has(st)) prefDelta += 8;
        if (occAvoidStyleNorms.has(st)) prefDelta -= 12;
      }
      if (occRule.avoidedGarmentTypes.length > 0) {
        const avoidSubSet = new Set(occRule.avoidedGarmentTypes.map((t) => normalizePrefText(t)));
        for (const g of activeCore) {
          if (avoidSubSet.has(normalizePrefText(g.subcategory))) {
            prefDelta -= 14;
            penaltiesApplied.push(`Tipus evitat per a ${occasion} (${g.subcategory}): -14`);
          }
        }
      }
    }
    // Per-piece preferences, starred partners & Visual Compatibility Matrix (Tiers 3 & 4)
    const matrixEval = evaluateGarmentCompatibilityMatrix(
      valid as Garment[],
      personalPreferences,
      {
        occasion,
        seasons: effectiveSeasons as any[],
      }
    );
    prefDelta += matrixEval.scoreDelta;
    appliedPreferences.push(
      ...matrixEval.exceptionAppliedNotes,
      ...matrixEval.positiveNotes
    );
    penaltiesApplied.push(...matrixEval.negativeNotes);

    // Creativity level modifier ('safe' vs 'balanced' vs 'exploratory')
    if (creativityLevel === 'safe') {
      prefDelta += matrixEval.positiveNotes.length * 4;
      prefDelta -= matrixEval.negativeNotes.length * 5;
    } else if (creativityLevel === 'exploratory') {
      const unknownCount = valid.filter(
        (g) => !g.personalPreference?.scale || g.personalPreference.scale === 'unknown'
      ).length;
      if (unknownCount > 0) {
        prefDelta += Math.min(10, unknownCount * 3);
      }
    }
  }

  // Also integrate learned feedback signals (non-color so zero double-counting with Dimension 2)
  if (learnedProfile) {
    for (const id of itemIds) {
      const idPen = learnedProfile.avoidedGarmentIds.get(id) || 0;
      const occPen = learnedProfile.avoidedGarmentOccasions.get(`${id}|${occasion}`) || 0;
      if (idPen > 0 && !personalPreferences?.garmentsAndSilhouettes.dislikedGarmentIds.some((r) => r.key === id)) {
        prefDelta -= Math.min(24, idPen * 0.6);
      }
      if (occPen > 0) {
        prefDelta -= Math.min(18, occPen * 0.55);
      }
      if (Array.isArray(effectiveSeasons) && !hasAtemporalSeason(effectiveSeasons)) {
        for (const s of effectiveSeasons) {
          const seaPen = learnedProfile.avoidedGarmentSeasons.get(`${id}|${String(s).toLowerCase()}`) || 0;
          if (seaPen > 0) prefDelta -= Math.min(14, seaPen * 0.45);
        }
      }
    }
    for (let i = 0; i < itemIds.length; i++) {
      for (let j = i + 1; j < itemIds.length; j++) {
        const pk = makeSortedPairKey(itemIds[i], itemIds[j]);
        const avoidPair = learnedProfile.avoidedGarmentPairs.get(pk) || 0;
        const prefPair = learnedProfile.preferredGarmentPairs.get(pk) || 0;
        if (avoidPair > 0 && !personalPreferences?.garmentsAndSilhouettes.rejectedGarmentPairings.some((r) => r.key === pk)) {
          prefDelta -= Math.min(26, avoidPair * 0.6);
        }
        if (prefPair > 0) {
          prefDelta += Math.min(14, prefPair * 0.9);
          appliedPreferences.push('Combinació de peces amb feedback positiu');
        }
      }
    }
    for (const st of new Set(activeCore.flatMap((g) => normalizeCanonicalStyles(g.style)))) {
      const stAvoid = learnedProfile.avoidedStyleOccasions.get(`${st}|${occasion}`) || 0;
      const stPref = learnedProfile.preferredStyleOccasions.get(`${st}|${occasion}`) || 0;
      if (stAvoid > 0) prefDelta -= Math.min(16, stAvoid * 0.55);
      if (stPref > 0) prefDelta += Math.min(12, stPref * 0.6);
    }
  }

  const personalPreferencesScore = Math.max(0, Math.min(100, Math.round(55 + prefDelta)));

  // --- Dimension 2: Personal Color Harmony (0..100) ---
  const personalColorEval = evaluatePersonalColorCompatibility(
    valid.map((g, i) => ({ ...g, id: g.id || `item_${i}` })),
    personalPreferences,
    learnedProfile
  );
  appliedPreferences.push(...personalColorEval.appliedNotes);
  penaltiesApplied.push(...personalColorEval.penaltyNotes);

  const toneEval = evaluateOutfitToneHarmony(valid);
  let colorScore = personalColorEval.score0to100;
  if (toneEval.mainToneMismatchCount > 0 || toneEval.secondaryToneMismatchCount > 0) {
    colorScore -= Math.min(28, toneEval.mainToneMismatchCount * 18 + toneEval.secondaryToneMismatchCount * 10);
    penaltiesApplied.push('Conflicte fi de subtons del mateix color');
  } else if (toneEval.exactSameTonePairs > 0) {
    colorScore += Math.min(10, toneEval.exactSameTonePairs * 5);
  }

  if (selectedColors.length > 0) {
    const stats = getOutfitColorMatchStats(valid, selectedColors);
    colorScore += Math.min(18, stats.matchedDistinctColors.length * 8 + stats.matchedCoreCount * 4);
  }
  const personalColorHarmonyScore = Math.max(0, Math.min(100, Math.round(colorScore)));

  // --- Dimension 3: Occasion & Style Fit (0..100) ---
  const avgOccWeight =
    valid.reduce((sum, g) => sum + getOccasionStyleWeight(g, occasion), 0) / Math.max(1, valid.length);
  let occStyleScore = 42 + avgOccWeight * 0.9;

  // Pairwise style affinity
  let pairHits = 0;
  let pairTotal = 0;
  for (let i = 0; i < activeCore.length; i++) {
    for (let j = i + 1; j < activeCore.length; j++) {
      const sA = normalizeCanonicalStyles(activeCore[i].style);
      const sB = normalizeCanonicalStyles(activeCore[j].style);
      if (sA.length === 0 || sB.length === 0) continue;
      pairTotal++;
      if (sA.some((a) => sB.includes(a))) pairHits += 1;
      else if (sA.some((a) => sB.some((b) => STYLE_COMPLEMENTARY_PAIRS[a]?.includes(b)))) {
        pairHits += 0.6;
      } else {
        pairHits -= 0.4;
      }
    }
  }
  if (pairTotal > 0) {
    occStyleScore += (pairHits / pairTotal) * 16;
  }

  // Optional active styleFilter match
  const filterStyles = Array.isArray(styleFilter)
    ? normalizeCanonicalStyles(styleFilter)
    : styleFilter && styleFilter !== 'all'
    ? normalizeCanonicalStyles(styleFilter)
    : [];
  if (filterStyles.length > 0) {
    const matchCount = activeCore.filter((g) =>
      normalizeCanonicalStyles(g.style).some((st) => filterStyles.includes(st))
    ).length;
    occStyleScore += (matchCount / Math.max(1, activeCore.length)) * 18;
  }

  const spread = getMinFormalitySpread(activeCore);
  if (spread === 0) occStyleScore += 8;
  else if (spread === 1) occStyleScore += 4;
  else occStyleScore -= 6;

  const occasionAndStyleFitScore = Math.max(0, Math.min(100, Math.round(occStyleScore)));

  // --- Dimension 4: Silhouette & Proportions (0..100) ---
  let silScore = 60;
  const patternedMain = activeCore.filter(
    (g) =>
      (g.category === 'tops' ||
        g.category === 'bottoms' ||
        g.category === 'one_piece' ||
        g.category === 'outerwear') &&
      isPatternedGarment(g)
  );
  if (patternedMain.length >= 2) {
    silScore -= 18;
    penaltiesApplied.push('Múltiples estampats protagonistes (-18 silueta)');
  } else if (patternedMain.length === 1) {
    silScore += 6;
  }

  // Preferred/rejected category pairings
  const subcats = Array.from(
    new Set(activeCore.map((g) => g.subcategory).filter((s): s is string => Boolean(s)))
  );
  if (personalPreferences || learnedProfile) {
    for (let i = 0; i < subcats.length; i++) {
      for (let j = i + 1; j < subcats.length; j++) {
        const pairKey = makeSortedPairKey(subcats[i], subcats[j]);
        const prefCat = personalPreferences?.garmentsAndSilhouettes.preferredCategoryPairings.find(
          (r) => r.key === pairKey
        );
        const rejCat = personalPreferences?.garmentsAndSilhouettes.rejectedCategoryPairings.find(
          (r) => r.key === pairKey
        );
        if (prefCat) silScore += Math.round(prefCat.weight * 16);
        if (rejCat) {
          const pts = Math.round(getNormalizedRuleImpact(rejCat.weight, rejCat.confidence, rejCat.origin) * 24);
          silScore -= pts;
          penaltiesApplied.push(`Proporció/combinació evitada (${subcats[i]} + ${subcats[j]}): -${pts}`);
        } else if (learnedProfile) {
          const subAvoid = learnedProfile.avoidedSubcategoryPairs.get(pairKey) || 0;
          if (subAvoid > 0) silScore -= Math.min(18, subAvoid * 0.5);
        }
      }
    }
  }

  // Bonus for complete balanced composition (footwear present, clean layering)
  if (valid.some((g) => g.category === 'footwear')) silScore += 6;
  if (valid.some((g) => g.category === 'outerwear')) silScore += 4;

  const silhouetteAndProportionsScore = Math.max(0, Math.min(100, Math.round(silScore)));

  // --- Dimension 5: Underused Garment Rotation (0..100) ---
  let underusedGarmentRotationScore = getOutfitRotationScore0to100(
    valid.map((g, i) => ({
      id: g.id || `item_${i}`,
      name: g.name || '',
      category: g.category || 'tops',
      primaryColor: g.primaryColor || g.color,
      wearCount: g.wearCount,
    })),
    rotationStats
  );
  if (creativityLevel === 'exploratory') {
    underusedGarmentRotationScore = Math.min(100, Math.round(underusedGarmentRotationScore * 1.12 + 4));
  }

  // --- Dimension 6: Proposal Diversity (0..100) ---
  const proposalDiversityScore = Math.max(0, Math.min(100, Math.round(diversityScore0to100)));

  const weights = personalPreferences?.scoringWeights || RECOMMENDATION_SCORE_WEIGHTS;
  const weightSum =
    weights.personalPreferences +
    weights.personalColorHarmony +
    weights.occasionAndStyleFit +
    weights.silhouetteAndProportions +
    weights.underusedGarmentRotation +
    weights.proposalDiversity;
  const norm = weightSum > 0 ? 1 / weightSum : 1;

  const totalScore = Math.round(
    (personalPreferencesScore * weights.personalPreferences +
      personalColorHarmonyScore * weights.personalColorHarmony +
      occasionAndStyleFitScore * weights.occasionAndStyleFit +
      silhouetteAndProportionsScore * weights.silhouetteAndProportions +
      underusedGarmentRotationScore * weights.underusedGarmentRotation +
      proposalDiversityScore * weights.proposalDiversity) *
      norm *
      10
  ) / 10;

  const dimensionScores: OutfitDimensionScores = {
    personalPreferences: personalPreferencesScore,
    personalColorHarmony: personalColorHarmonyScore,
    occasionAndStyleFit: occasionAndStyleFitScore,
    silhouetteAndProportions: silhouetteAndProportionsScore,
    underusedGarmentRotation: underusedGarmentRotationScore,
    proposalDiversity: proposalDiversityScore,
  };

  return {
    valid: true,
    totalScore,
    dimensionScores,
    trace: {
      garmentIds: itemIds,
      passedMandatoryRules: phaseA.passedRules,
      totalScore,
      dimensionScores,
      appliedPreferences: Array.from(new Set(appliedPreferences)).slice(0, 8),
      penaltiesApplied: Array.from(new Set(penaltiesApplied)).slice(0, 8),
      selectionReason,
    },
  };
}

/**
 * Legacy-compatible wrapper returning a raw score (or -999 if Phase A invalid)
 * used by mismatch/swap helpers and backward-compatible callers.
 */
export function scoreOutfitCoherence(
  items: Array<OutfitColorItem | null | undefined>,
  occasionRaw?: string | null,
  selectedColors: string[] = [],
  styleFilter: string | string[] = 'all',
  learnedProfile?: LearnedFeedbackProfile | null,
  activeSeasons?: string[],
  personalPreferences?: PersonalPreferencesProfile | null,
  rotationStats?: Record<string, GarmentRotationStats> | null
): number {
  const res = scoreOutfitRecommendation({
    items,
    occasion: occasionRaw,
    effectiveSeasons: activeSeasons || ['primavera', 'estiu', 'tardor', 'hivern'],
    selectedColors,
    styleFilter,
    learnedProfile,
    personalPreferences,
    rotationStats,
  });
  return res.valid ? res.totalScore : -999;
}

export interface OutfitSimilarityProfile {
  exactSig: string;
  coreSig: string;
  coreIds: string[];
  clothingCoreIds: string[];
  subcatStructure: string;
  colorPairSet: Set<string>;
  layerSignature: string;
  styleKey: string;
}

export function buildOutfitSimilarityProfile(
  outfit: OutfitSignatureInput & { style?: string; onePieceId?: string; topId?: string; bottomId?: string; midLayerId?: string; outerwearId?: string; footwearId?: string; bagId?: string },
  items: OutfitColorItem[]
): OutfitSimilarityProfile {
  const nonAccessory = items.filter((g) => g.category !== 'accessories');
  const coreIds = Array.from(
    new Set(nonAccessory.map((g) => g.id).filter((id): id is string => Boolean(id)))
  );
  const clothingCoreIds = Array.from(
    new Set(
      nonAccessory
        .filter((g) => g.category !== 'bags')
        .map((g) => g.id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const subcatStructure = nonAccessory
    .filter((g) => g.category !== 'bags')
    .map((g) => g.subcategory || g.category || '')
    .filter(Boolean)
    .sort()
    .join('|');
  const colorKeys = Array.from(
    new Set(
      nonAccessory
        .map((g) => canonicalizeColorKey(g.primaryColor || g.color).key)
        .filter(Boolean)
    )
  ).sort();
  const colorPairSet = new Set<string>();
  for (let i = 0; i < colorKeys.length; i++) {
    colorPairSet.add(colorKeys[i]);
    for (let j = i + 1; j < colorKeys.length; j++) {
      colorPairSet.add(makeCanonicalColorPairKey(colorKeys[i], colorKeys[j]));
    }
  }
  const layerSignature = [
    outfit.onePieceId ? '1p' : '2p',
    outfit.midLayerId ? 'mid' : 'nomid',
    outfit.outerwearId ? 'ow' : 'noow',
  ].join(':');
  return {
    exactSig: getOutfitExactSignature(outfit),
    coreSig: getOutfitCoreSignature(outfit),
    coreIds,
    clothingCoreIds,
    subcatStructure,
    colorPairSet,
    layerSignature,
    styleKey: normalizePrefText(outfit.style || ''),
  };
}

/**
 * Multi-axis semantic similarity between two outfits:
 * Compares shared pieces, category structure, color combinations, layering, and style.
 */
export function computeOutfitSemanticSimilarity(
  a: OutfitSimilarityProfile,
  b: OutfitSimilarityProfile,
  ignoreIds?: Set<string>
): { similarity: number; tooSimilar: boolean; reason?: string } {
  if (a.exactSig === b.exactSig) {
    return { similarity: 1, tooSimilar: true, reason: 'exact_duplicate' };
  }
  if (a.coreSig === b.coreSig) {
    return { similarity: 0.94, tooSimilar: true, reason: 'core_pieces_identical' };
  }

  const filterIds = (ids: string[]) =>
    ignoreIds && ignoreIds.size > 0 ? ids.filter((id) => !ignoreIds.has(id)) : ids;

  const aCore = filterIds(a.coreIds);
  const bCore = filterIds(b.coreIds);
  const setA = new Set(aCore);
  const setB = new Set(bCore);
  const intersection = aCore.filter((id) => setB.has(id)).length;
  const union = new Set([...setA, ...setB]).size;
  const pieceJaccard = union > 0 ? intersection / union : 0;

  const aCloth = filterIds(a.clothingCoreIds);
  const bCloth = filterIds(b.clothingCoreIds);
  const clothSetA = new Set(aCloth);
  const clothSetB = new Set(bCloth);
  const clothInter = aCloth.filter((id) => clothSetB.has(id)).length;
  const clothUnion = new Set([...clothSetA, ...clothSetB]).size;
  const clothJaccard = clothUnion > 0 ? clothInter / clothUnion : 0;

  let colorOverlap = 0;
  if (a.colorPairSet.size > 0 && b.colorPairSet.size > 0) {
    let sharedColors = 0;
    for (const c of a.colorPairSet) {
      if (b.colorPairSet.has(c)) sharedColors++;
    }
    const colorUnion = new Set([...a.colorPairSet, ...b.colorPairSet]).size;
    colorOverlap = colorUnion > 0 ? sharedColors / colorUnion : 0;
  }

  const sameSubcats = a.subcatStructure === b.subcatStructure ? 1 : 0;
  const sameLayers = a.layerSignature === b.layerSignature ? 1 : 0;
  const sameStyle = a.styleKey && a.styleKey === b.styleKey ? 1 : 0;

  const similarity =
    Math.max(pieceJaccard, clothJaccard * 0.92) * 0.55 +
    colorOverlap * 0.2 +
    sameSubcats * 0.1 +
    sameLayers * 0.1 +
    sameStyle * 0.05;

  // Identical clothing+footwear (only bag/accessories changed)
  if (clothUnion > 0 && clothJaccard >= 0.99 && sameLayers === 1) {
    return { similarity: Math.max(similarity, 0.9), tooSimilar: true, reason: 'same_clothing_only_bag_diff' };
  }

  // Reject near-identical variants (72%+ shared non-anchor items + same layers)
  const jaccardCutoff = ignoreIds && ignoreIds.size > 0 ? 0.86 : 0.72;
  if (Math.max(pieceJaccard, clothJaccard) >= jaccardCutoff && sameLayers === 1) {
    return { similarity, tooSimilar: true, reason: 'near_identical_pieces_and_layers' };
  }
  if (
    (!ignoreIds || ignoreIds.size === 0) &&
    pieceJaccard >= 0.58 &&
    colorOverlap >= 0.75 &&
    sameSubcats === 1 &&
    sameLayers === 1
  ) {
    return { similarity, tooSimilar: true, reason: 'near_identical_silhouette_and_palette' };
  }

  return { similarity, tooSimilar: false };
}

export interface RankAndSelectInputCandidate<O extends OutfitSignatureInput & { style: string; occasion: CanonicalOccasion }> {
  outfit: O;
  items: OutfitColorItem[];
  matchedStyles?: string[];
  selectionReason?: string;
}

export function rankAndSelectCoherentOutfits<
  O extends OutfitSignatureInput & { title: string; style: string; occasion: CanonicalOccasion; accessoryIds?: string[] }
>(params: {
  candidates: RankAndSelectInputCandidate<O>[];
  occasion?: string | null;
  occasions?: string[];
  effectiveSeasons: string[];
  styleFilter?: string | string[];
  selectedColors?: string[];
  isSpecificColorMode?: boolean;
  dislikedSet?: Set<string>;
  learnedProfile?: LearnedFeedbackProfile | null;
  personalPreferences?: PersonalPreferencesProfile | null;
  rotationStats?: Record<string, GarmentRotationStats> | null;
  qualityThreshold?: number;
  count?: number;
  anchorGarmentIds?: string[];
  creativityLevel?: OutfitCreativityLevel;
}): {
  selected: Array<{ outfit: O; trace: OutfitDiagnosticTrace; score: number }>;
  discardedSummary: DiscardedCandidateSummary[];
} {
  const {
    candidates,
    occasions: rawOccasions,
    occasion: rawOccasion,
    effectiveSeasons,
    styleFilter = 'all',
    selectedColors = [],
    isSpecificColorMode = false,
    dislikedSet,
    learnedProfile = null,
    personalPreferences = null,
    rotationStats = null,
    qualityThreshold = DEFAULT_QUALITY_THRESHOLD,
    count = 10,
    anchorGarmentIds = [],
    creativityLevel = 'balanced',
  } = params;

  const anchorSet = new Set(anchorGarmentIds.filter(Boolean));
  const targetOccasions = normalizeCanonicalOccasions(rawOccasions, rawOccasion);
  const normalizedFilterStyles = Array.isArray(styleFilter)
    ? normalizeCanonicalStyles(styleFilter)
    : styleFilter && styleFilter !== 'all'
    ? normalizeCanonicalStyles(styleFilter)
    : [];
  const isAllPalettesMode = selectedColors.length === 0;

  const discardCounts = new Map<
    DiscardedCandidateSummary['reasonCode'],
    { label: string; count: number; sampleTitle?: string }
  >();
  const recordDiscard = (
    reasonCode: DiscardedCandidateSummary['reasonCode'],
    label: string,
    title?: string
  ) => {
    const prev = discardCounts.get(reasonCode);
    if (prev) {
      prev.count += 1;
    } else {
      discardCounts.set(reasonCode, { label, count: 1, sampleTitle: title });
    }
  };

  interface ValidScored {
    candidate: RankAndSelectInputCandidate<O>;
    scoring: OutfitScoringResult;
    simProfile: OutfitSimilarityProfile;
    paletteInfo: ReturnType<typeof getOutfitPaletteSummary>;
    coreIds: string[];
    matchedStyles: string[];
  }

  const validScored: ValidScored[] = [];
  const seenExact = new Set<string>();

  for (const cand of candidates) {
    const exactSig = getOutfitExactSignature(cand.outfit);
    if (seenExact.has(exactSig)) {
      recordDiscard('semantic_duplicate', 'Combinació exacta repetida', cand.outfit.title);
      continue;
    }

    if (anchorSet.size > 0) {
      const presentIds = new Set(
        [
          cand.outfit.topId,
          cand.outfit.bottomId,
          cand.outfit.onePieceId,
          cand.outfit.midLayerId,
          cand.outfit.outerwearId,
          cand.outfit.footwearId,
          cand.outfit.bagId,
          ...(cand.outfit.accessoryIds || []),
          ...cand.items.map((i) => i.id).filter((id): id is string => Boolean(id)),
        ].filter((id): id is string => Boolean(id))
      );
      let missingAnchor = false;
      for (const aId of anchorSet) {
        if (!presentIds.has(aId)) {
          missingAnchor = true;
          break;
        }
      }
      if (missingAnchor) {
        recordDiscard('phase_a_mandatory_rule', 'No inclou totes les peces seleccionades', cand.outfit.title);
        continue;
      }
    }

    const scoring = scoreOutfitRecommendation({
      items: cand.items,
      occasion: cand.outfit.occasion,
      effectiveSeasons,
      selectedColors,
      isSpecificColorMode,
      styleFilter,
      learnedProfile,
      personalPreferences,
      rotationStats,
      outfitSignature: cand.outfit,
      dislikedSet,
      selectionReason: cand.selectionReason || 'Selecció per puntuació personalitzada i coherència',
      creativityLevel,
    });

    if (!scoring.valid) {
      if (scoring.trace.penaltiesApplied.some((p) => p.startsWith('explicit_'))) {
        recordDiscard('explicit_prohibition', 'Incompleix prohibició explícita', cand.outfit.title);
      } else if (scoring.trace.penaltiesApplied.includes('disliked_signature')) {
        recordDiscard('disliked_signature', 'Combinació marcada prèviament com a no desitjada', cand.outfit.title);
      } else {
        recordDiscard('phase_a_mandatory_rule', 'Incompleix regla obligatòria (A–E o hivern 3 capes)', cand.outfit.title);
      }
      continue;
    }

    if (scoring.totalScore < qualityThreshold) {
      recordDiscard(
        'below_quality_threshold',
        `Per sota del llindar de qualitat (${scoring.totalScore} < ${qualityThreshold})`,
        cand.outfit.title
      );
      continue;
    }

    seenExact.add(exactSig);
    const simProfile = buildOutfitSimilarityProfile(cand.outfit, cand.items);
    const paletteInfo = getOutfitPaletteSummary(cand.items);
    const matchedStyles =
      cand.matchedStyles && cand.matchedStyles.length > 0
        ? cand.matchedStyles
        : Array.from(
            new Set([
              cand.outfit.style,
              ...cand.items
                .filter((i) => i.category !== 'accessories')
                .flatMap((i) => normalizeCanonicalStyles(i.style)),
            ])
          );

    validScored.push({
      candidate: cand,
      scoring,
      simProfile,
      paletteInfo,
      coreIds: cand.items.map((i) => i.id || '').filter(Boolean),
      matchedStyles,
    });
  }

  validScored.sort((a, b) => b.scoring.totalScore - a.scoring.totalScore);

  // Proportional targets when multiple occasions or styles are selected
  const availableOccs = targetOccasions.filter((occ) =>
    validScored.some((v) => v.candidate.outfit.occasion === occ)
  );
  const occTargets = new Map<string, number>();
  if (availableOccs.length > 1) {
    const baseShare = Math.floor(count / availableOccs.length);
    let rem = count % availableOccs.length;
    for (const occ of availableOccs) {
      occTargets.set(occ, baseShare + (rem > 0 ? 1 : 0));
      if (rem > 0) rem--;
    }
  }

  const activeStyles =
    normalizedFilterStyles.length > 1
      ? normalizedFilterStyles.filter((st) =>
          validScored.some((v) => v.candidate.outfit.style === st || v.matchedStyles.includes(st))
        )
      : [];
  const styleTargets = new Map<string, number>();
  if (activeStyles.length > 1) {
    const baseStShare = Math.floor(count / activeStyles.length);
    let rem = count % activeStyles.length;
    for (const st of activeStyles) {
      styleTargets.set(st, baseStShare + (rem > 0 ? 1 : 0));
      if (rem > 0) rem--;
    }
  }

  const selected: Array<{ outfit: O; trace: OutfitDiagnosticTrace; score: number }> = [];
  const selectedProfiles: OutfitSimilarityProfile[] = [];
  const usedGarmentCounts = new Map<string, number>();
  const usedOccasionCounts = new Map<string, number>();
  const usedStyleCounts = new Map<string, number>();
  const usedPaletteBucketCounts = new Map<string, number>();
  const usedPaletteColorCounts = new Map<string, number>();
  let blackDominantSelectedCount = 0;

  const remaining = [...validScored];
  const diversityWeight =
    (personalPreferences?.scoringWeights?.proposalDiversity ??
      RECOMMENDATION_SCORE_WEIGHTS.proposalDiversity) * 100;

  while (selected.length < count && remaining.length > 0) {
    let bestIdx = -1;
    let bestCombined = -Infinity;
    let bestDivScore = 100;

    const searchLimit = Math.min(remaining.length, 320);
    for (let i = 0; i < searchLimit; i++) {
      const entry = remaining[i];
      // Multi-axis semantic deduplication check against already selected outfits
      let maxSim = 0;
      let isDuplicate = false;
      for (const prevProf of selectedProfiles) {
        const simRes = computeOutfitSemanticSimilarity(entry.simProfile, prevProf, anchorSet);
        if (simRes.similarity > maxSim) maxSim = simRes.similarity;
        if (simRes.tooSimilar) {
          isDuplicate = true;
          break;
        }
      }
      if (isDuplicate) continue;

      // Dynamic diversity dimension score (0..100)
      let divScore = Math.round((1 - maxSim) * 100);
      const repeatPenalty = entry.coreIds.reduce(
        (sum, id) => sum + (usedGarmentCounts.get(id) || 0) * 6,
        0
      );
      divScore = Math.max(0, Math.min(100, divScore - repeatPenalty));

      // Gentle palette exploration bonus in "Qualsevol paleta" mode (still respects preference priority!)
      let balanceDelta = 0;
      if (occTargets.size > 1) {
        const occTarget = occTargets.get(entry.candidate.outfit.occasion) || 1;
        const occUsed = usedOccasionCounts.get(entry.candidate.outfit.occasion) || 0;
        balanceDelta += occUsed < occTarget ? (occTarget - occUsed) * 6 : -(occUsed - occTarget + 1) * 5;
      }
      if (styleTargets.size > 1) {
        const matchingStyleQuota = activeStyles.find(
          (st) => entry.candidate.outfit.style === st || entry.matchedStyles.includes(st)
        );
        if (matchingStyleQuota) {
          const stTarget = styleTargets.get(matchingStyleQuota) || 1;
          const stUsed = usedStyleCounts.get(matchingStyleQuota) || 0;
          balanceDelta += stUsed < stTarget ? (stTarget - stUsed) * 5 : -(stUsed - stTarget + 1) * 4;
        }
      }
      if (isAllPalettesMode) {
        const pal = entry.paletteInfo;
        const bucketUsed = usedPaletteBucketCounts.get(pal.paletteBucket) || 0;
        balanceDelta += bucketUsed === 0 ? 5.5 : -bucketUsed * 4.5;
        const keysToTrack = pal.nonBlackKeys.length > 0 ? pal.nonBlackKeys : pal.colorKeys;
        let freshColors = 0;
        for (const ck of keysToTrack) {
          if ((usedPaletteColorCounts.get(ck) || 0) === 0) {
            freshColors += ck === 'negre' ? 2 : 4;
          }
        }
        balanceDelta += Math.min(8, freshColors);
        if (pal.isBlackDominant && blackDominantSelectedCount > 0) {
          balanceDelta -= blackDominantSelectedCount * 7;
        }
      }

      // Personal preference ALWAYS prevails over artificial diversity
      const baseWithoutPlaceholderDiv =
        entry.scoring.totalScore -
        (entry.scoring.dimensionScores.proposalDiversity * diversityWeight) / 100;
      const adjustedScore =
        baseWithoutPlaceholderDiv +
        (divScore * diversityWeight) / 100 +
        balanceDelta;

      if (adjustedScore > bestCombined) {
        bestCombined = adjustedScore;
        bestIdx = i;
        bestDivScore = divScore;
      }
    }

    if (bestIdx < 0) {
      // Remaining candidates were all semantic duplicates of selected ones
      recordDiscard(
        'semantic_duplicate',
        'Descartat per similitud alta amb una proposta millor puntuada',
        remaining[0]?.candidate.outfit.title
      );
      break;
    }

    const chosen = remaining.splice(bestIdx, 1)[0];
    const finalTotal =
      Math.round(
        (chosen.scoring.totalScore -
          (chosen.scoring.dimensionScores.proposalDiversity * diversityWeight) / 100 +
          (bestDivScore * diversityWeight) / 100) *
          10
      ) / 10;

    // Never emit below quality threshold even after diversity adjustment
    if (finalTotal < qualityThreshold) {
      recordDiscard(
        'below_quality_threshold',
        `Per sota del llindar de qualitat (${finalTotal} < ${qualityThreshold})`,
        chosen.candidate.outfit.title
      );
      continue;
    }

    const updatedTrace: OutfitDiagnosticTrace = {
      ...chosen.scoring.trace,
      totalScore: finalTotal,
      dimensionScores: {
        ...chosen.scoring.dimensionScores,
        proposalDiversity: bestDivScore,
      },
    };

    selected.push({
      outfit: chosen.candidate.outfit,
      trace: updatedTrace,
      score: finalTotal,
    });
    selectedProfiles.push(chosen.simProfile);

    usedOccasionCounts.set(
      chosen.candidate.outfit.occasion,
      (usedOccasionCounts.get(chosen.candidate.outfit.occasion) || 0) + 1
    );
    if (isAllPalettesMode) {
      const pal = chosen.paletteInfo;
      usedPaletteBucketCounts.set(
        pal.paletteBucket,
        (usedPaletteBucketCounts.get(pal.paletteBucket) || 0) + 1
      );
      const keysToTrack = pal.nonBlackKeys.length > 0 ? pal.nonBlackKeys : pal.colorKeys;
      for (const ck of keysToTrack) {
        usedPaletteColorCounts.set(ck, (usedPaletteColorCounts.get(ck) || 0) + 1);
      }
      if (pal.isBlackDominant) blackDominantSelectedCount += 1;
    }
    if (styleTargets.size > 1) {
      const matchedQuotaStyle = activeStyles.find(
        (st) => chosen.candidate.outfit.style === st || chosen.matchedStyles.includes(st)
      );
      if (matchedQuotaStyle) {
        usedStyleCounts.set(
          matchedQuotaStyle,
          (usedStyleCounts.get(matchedQuotaStyle) || 0) + 1
        );
      }
    }
    for (const id of chosen.coreIds) {
      usedGarmentCounts.set(id, (usedGarmentCounts.get(id) || 0) + 1);
    }
  }

  const discardedSummary: DiscardedCandidateSummary[] = Array.from(discardCounts.entries()).map(
    ([reasonCode, info]) => ({
      reasonCode,
      label: info.label,
      count: info.count,
      sampleTitle: info.sampleTitle,
    })
  );

  // Attach batch-level discardedSummary to each trace for easy diagnostic inspection
  for (const s of selected) {
    s.trace.discardedSummary = discardedSummary;
  }

  return { selected, discardedSummary };
}

export interface GeneratedCoherentOutfit {
  title: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds: string[];
  style: string;
  occasion: CanonicalOccasion;
  stylingNote: string;
  harmonyReason: string;
  trace?: OutfitDiagnosticTrace;
}

export interface BuildCoherentOutfitsParams<T extends OutfitColorItem & { id: string; name: string }> {
  ownedItems: T[];
  occasion?: string | null;
  occasions?: string[];
  effectiveSeasons: string[];
  styleFilter?: string | string[];
  selectedColors?: string[];
  isSpecificColorMode?: boolean;
  dislikedSet?: Set<string>;
  existingSignatures?: Set<string>;
  preferredStyle?: string;
  count?: number;
  allowToneMismatchFallback?: boolean;
  learnedProfile?: LearnedFeedbackProfile | null;
  personalPreferences?: PersonalPreferencesProfile | null;
  rotationStats?: Record<string, GarmentRotationStats> | null;
  qualityThreshold?: number;
  includeDiagnostics?: boolean;
  anchorGarmentIds?: string[];
  creativityLevel?: OutfitCreativityLevel;
}

export function validateAnchorGarmentsCompatibility<
  T extends OutfitColorItem & { id: string; name: string }
>(
  anchorGarments: T[],
  context: {
    occasion?: string | null;
    occasions?: string[];
    effectiveSeasons: string[];
    personalPreferences?: PersonalPreferencesProfile | null;
  }
): AnchorCompatibilityCheckResult {
  const errorsCa: string[] = [];
  const warningsCa: string[] = [];
  const reasonCodes: string[] = [];

  if (anchorGarments.length === 0) {
    return { valid: true, errorsCa, warningsCa, reasonCodes };
  }

  const targetOccasions = normalizeCanonicalOccasions(context.occasions, context.occasion);

  // 1. Archive / status check
  const nonOwned = anchorGarments.filter((g) => g.status && g.status !== 'owned');
  if (nonOwned.length > 0) {
    reasonCodes.push('anchor_not_owned');
    errorsCa.push(
      `Les peces seleccionades han d’estar actives a l’armari: ${nonOwned.map((g) => g.name).join(', ')}.`
    );
  }

  // 2. Exclusive slot conflicts across anchors
  const bottoms = anchorGarments.filter((g) => g.category === 'bottoms');
  const onePieces = anchorGarments.filter((g) => g.category === 'one_piece');
  const nonPetoOnePieces = onePieces.filter((g) => !isPetoOrPichiGarment(g));
  const footwears = anchorGarments.filter((g) => g.category === 'footwear');
  const bags = anchorGarments.filter((g) => g.category === 'bags');

  if (onePieces.length > 1) {
    reasonCodes.push('anchor_multiple_one_piece');
    errorsCa.push('No es poden combinar dues peces senceres (vestit/mono) al mateix outfit.');
  }
  if (bottoms.length > 1) {
    reasonCodes.push('anchor_multiple_bottoms');
    errorsCa.push('No es poden combinar dues parts inferiors (pantalons/faldilla/shorts) al mateix outfit.');
  }
  if (nonPetoOnePieces.length > 0 && bottoms.length > 0) {
    reasonCodes.push('anchor_one_piece_and_bottom');
    errorsCa.push('Un vestit o mono no es pot combinar amb una part inferior independent.');
  }
  if (footwears.length > 1) {
    reasonCodes.push('anchor_multiple_footwear');
    errorsCa.push('Només pots seleccionar un parell de calçat per outfit.');
  }
  if (bags.length > 1) {
    reasonCodes.push('anchor_multiple_bags');
    errorsCa.push('Només pots seleccionar una bossa per outfit.');
  }

  // 3. Layering conflicts across anchors
  const firstLayersOnly = anchorGarments.filter(
    (g) => g.category === 'tops' && isWinterFirstLayerGarment(g) && !isWinterSecondLayerGarment(g)
  );
  if (firstLayersOnly.length > 1) {
    reasonCodes.push('anchor_multiple_first_layers');
    errorsCa.push('Has seleccionat més d’una primera capa base que no es poden superposar.');
  }
  const coatsOrTrench = anchorGarments.filter(
    (g) => g.subcategory === 'coat' || g.subcategory === 'trench'
  );
  if (coatsOrTrench.length > 1) {
    reasonCodes.push('anchor_multiple_outer_coats');
    errorsCa.push('No es poden combinar dos abrics o gabardines al mateix outfit.');
  }
  const outerHeavyOrMid = anchorGarments.filter(
    (g) => g.category === 'outerwear' || isWinterSecondLayerGarment(g)
  );
  if (outerHeavyOrMid.length > 2) {
    reasonCodes.push('anchor_too_many_layers');
    errorsCa.push('Has seleccionat massa capes superiors o exteriors incompatibles alhora.');
  }
  // Check two mid/outer anchors can actually stack cleanly
  if (outerHeavyOrMid.length === 2) {
    const [a, b] = outerHeavyOrMid;
    const okAB = validateContextualLayering(
      { midLayer: a, outerwear: b },
      [a, b],
      false
    ).valid;
    const okBA = validateContextualLayering(
      { midLayer: b, outerwear: a },
      [a, b],
      false
    ).valid;
    if (!okAB && !okBA) {
      reasonCodes.push('anchor_layer_order_clash');
      errorsCa.push(
        `Les peces de capes seleccionades («${a.name}» i «${b.name}») no admeten superposició coherent.`
      );
    }
  }

  // 4. Rules A, C, D, E across anchors
  for (const g of anchorGarments) {
    if (!targetOccasions.some((occ) => !isGarmentForbiddenForOccasion(g, occ))) {
      reasonCodes.push('rule_a_occasion');
      errorsCa.push(`«${g.name}» no encaixa amb l’ocasió seleccionada.`);
    }
    if (!isGarmentSeasonEligible(g, context.effectiveSeasons)) {
      reasonCodes.push('rule_d_season');
      errorsCa.push(`«${g.name}» no correspon a la temporada seleccionada.`);
    }
  }
  if (!targetOccasions.some((occ) => areFormalitiesCoherent(anchorGarments, occ))) {
    reasonCodes.push('rule_c_formality');
    errorsCa.push('Les peces seleccionades tenen nivells de formalitat massa allunyats entre si.');
  }
  if (hasSeasonalWeatherClash(anchorGarments)) {
    reasonCodes.push('rule_d_weather_clash');
    errorsCa.push('Hi ha un xoc climàtic entre peces seleccionades (p. ex. peça molt hivernal amb peça d’estiu).');
  }
  if (hasNavyBlackConflict(anchorGarments).conflict) {
    reasonCodes.push('rule_e_navy_black');
    errorsCa.push('Blau marí i negre (fora de texans) són incompatibles segons la regla cromàtica.');
  }
  if (hasPantsInOutfit(anchorGarments) && hasTightsInOutfit(anchorGarments)) {
    reasonCodes.push('rule_e_pants_tights');
    errorsCa.push('No es poden combinar mitges amb pantalons o texans.');
  }

  // 5. Explicit user prohibitions (Tier 2 vs Tier 3 exceptions)
  if (context.personalPreferences) {
    const colorEval = evaluatePersonalColorCompatibility(
      anchorGarments.map((g, i) => ({ ...g, id: g.id || `a_${i}` })),
      context.personalPreferences
    );
    if (colorEval.hasExplicitProhibition) {
      reasonCodes.push('explicit_color_prohibition');
      errorsCa.push(...colorEval.prohibitionReasons);
    }

    const matrixEval = evaluateGarmentCompatibilityMatrix(
      anchorGarments as unknown as Garment[],
      context.personalPreferences,
      {
        occasion: targetOccasions[0],
        seasons: context.effectiveSeasons as any[],
      }
    );
    if (matrixEval.hasExplicitProhibition) {
      reasonCodes.push('explicit_matrix_prohibition');
      errorsCa.push(...matrixEval.prohibitionReasons);
    }
    warningsCa.push(...matrixEval.exceptionAppliedNotes);
  }

  if (hasSameColorToneMismatch(anchorGarments)) {
    warningsCa.push('Hi ha una lleugera diferència de subtons dins d’un mateix color entre les peces seleccionades.');
  }

  return {
    valid: errorsCa.length === 0,
    errorsCa: Array.from(new Set(errorsCa)),
    warningsCa: Array.from(new Set(warningsCa)),
    reasonCodes: Array.from(new Set(reasonCodes)),
  };
}

export type OutfitReplaceableSlot =
  | 'top'
  | 'bottom'
  | 'one_piece'
  | 'mid_layer'
  | 'outerwear'
  | 'footwear'
  | 'bag'
  | 'accessory'
  | 'tights';

export interface OutfitPieceMismatchSuggestion {
  slot: OutfitReplaceableSlot;
  garmentId: string;
  garmentName: string;
  reasonCode:
    | 'tone_mismatch'
    | 'formality_gap'
    | 'style_friction'
    | 'learned_friction'
    | 'pattern_clash';
  reasonCa: string;
  suggestedAlternativeSpecsCa: string;
  severity: 'high' | 'medium';
  noWardrobeAlternative: boolean;
}

export interface WardrobeGapSuggestion {
  slot: OutfitReplaceableSlot;
  reasonCa: string;
  suggestedTitleCa: string;
}

export interface BuildCoherentOutfitsResult {
  outfits: GeneratedCoherentOutfit[];
  insufficientReasonCa?: string;
  suggestedGap?: WardrobeGapSuggestion;
  discardedSummary?: DiscardedCandidateSummary[];
  coverageDiagnostics?: WardrobeCoverageDiagnostics;
}

function resolveDominantStyleLabel(
  items: OutfitColorItem[],
  occasion: CanonicalOccasion,
  styleFilter: string | string[],
  preferredStyle?: string
): string {
  const filterStyles = Array.isArray(styleFilter)
    ? normalizeCanonicalStyles(styleFilter)
    : styleFilter && styleFilter !== 'all'
    ? normalizeCanonicalStyles(styleFilter)
    : [];

  const counts = new Map<string, number>();
  for (const item of items) {
    for (const st of normalizeCanonicalStyles(item.style)) {
      counts.set(st, (counts.get(st) || 0) + 1);
    }
  }

  if (filterStyles.length > 0) {
    const matchedFilter = filterStyles
      .filter((fs) => counts.has(fs))
      .sort((a, b) => (counts.get(b) || 0) - (counts.get(a) || 0));
    if (matchedFilter.length > 0) return matchedFilter[0];
    return filterStyles[0];
  }

  const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  if (sorted.length > 0) return sorted[0][0];
  return (
    STYLE_OCCASION_MATRIX[occasion].primary[0] ||
    normalizeCanonicalStyles(preferredStyle)[0] ||
    'Minimalista'
  );
}

export interface GenerateOutfitNotesOptions {
  occasion?: string | null;
  style?: string | null;
  seasons?: string[] | null;
  midLayer?: OutfitColorItem | null;
  outerwear?: OutfitColorItem | null;
}

/**
 * Generates concise, accurate Catalan styling notes referencing the current pieces in the outfit.
 * Used when garments are added, removed, or swapped so notes never go stale.
 */
export function generateOutfitStylingNotes(
  items: Array<OutfitColorItem | null | undefined>,
  options: GenerateOutfitNotesOptions = {}
): string {
  const valid = items.filter((g): g is OutfitColorItem => Boolean(g));
  if (valid.length === 0) return '';

  const onePiece = valid.find((g) => g.category === 'one_piece');
  const explicitMidLayer = options.midLayer || undefined;
  const topCandidates = valid.filter(
    (g) => g.category === 'tops' && (!explicitMidLayer || g.id !== explicitMidLayer.id)
  );
  const inferredMidLayer =
    explicitMidLayer ||
    (topCandidates.length > 1
      ? topCandidates.find((g) => isWinterSecondLayerGarment(g)) ||
        topCandidates.find((g) => isOvershirtLayerGarment(g))
      : undefined);
  const top =
    inferredMidLayer
      ? topCandidates.find((g) => g.id !== inferredMidLayer.id)
      : topCandidates[0];
  const effectiveTop = top;
  const bottom = valid.find((g) => g.category === 'bottoms');
  const outerwear =
    options.outerwear !== undefined
      ? options.outerwear || undefined
      : valid.find(
          (g) => g.category === 'outerwear' && (!inferredMidLayer || g.id !== inferredMidLayer.id)
        );
  const footwear = valid.find((g) => g.category === 'footwear');
  const bag = valid.find((g) => g.category === 'bags');
  const tights = valid.find((g) => isTightsGarment(g));
  const otherAccessories = valid.filter(
    (g) => g.category === 'accessories' && !isTightsGarment(g)
  );

  const labelWithColor = (g: OutfitColorItem) => {
    const name = (g.name || '').trim();
    const col = (g.primaryColor || g.color || '').trim();
    if (!col || name.toLowerCase().includes(col.toLowerCase())) return name;
    return `${name} (${col})`;
  };

  const midIsSecondLayer = inferredMidLayer ? isWinterSecondLayerGarment(inferredMidLayer) : false;
  const parts: string[] = [];

  // 1. Core silhouette & layering
  let coreSentence = '';
  if (onePiece) {
    coreSentence = effectiveTop
      ? `Base amb ${labelWithColor(onePiece)} combinat amb ${labelWithColor(effectiveTop)} a sota`
      : `Base amb ${labelWithColor(onePiece)}`;
  } else if (effectiveTop && bottom) {
    coreSentence = inferredMidLayer
      ? midIsSecondLayer
        ? `Combina ${labelWithColor(effectiveTop)} com a primera capa, ${labelWithColor(inferredMidLayer)} de segona capa i ${labelWithColor(bottom)}`
        : `Combina ${labelWithColor(effectiveTop)} amb ${labelWithColor(inferredMidLayer)} oberta com a sobrecamisa i ${labelWithColor(bottom)}`
      : `Combina ${labelWithColor(effectiveTop)} amb ${labelWithColor(bottom)}`;
  } else if (effectiveTop) {
    coreSentence = inferredMidLayer
      ? midIsSecondLayer
        ? `Primera capa amb ${labelWithColor(effectiveTop)} i ${labelWithColor(inferredMidLayer)} a sobre`
        : `Part superior amb ${labelWithColor(effectiveTop)} i ${labelWithColor(inferredMidLayer)} de sobrecamisa`
      : `Part superior amb ${labelWithColor(effectiveTop)}`;
  } else if (bottom) {
    coreSentence = `Part inferior amb ${labelWithColor(bottom)}`;
  }

  if (coreSentence) {
    if (inferredMidLayer && onePiece) {
      coreSentence += midIsSecondLayer
        ? `, amb ${labelWithColor(inferredMidLayer)} de segona capa`
        : `, amb ${labelWithColor(inferredMidLayer)} com a sobrecamisa`;
    }
    if (outerwear) {
      coreSentence += `, completat amb ${labelWithColor(outerwear)} com a capa exterior.`;
    } else {
      coreSentence += '.';
    }
    parts.push(coreSentence);
  } else if (inferredMidLayer || outerwear) {
    const layers = [inferredMidLayer, outerwear]
      .filter((l): l is OutfitColorItem => Boolean(l))
      .map(labelWithColor);
    parts.push(`Capes amb ${layers.join(' i ')}.`);
  }

  // 2. Footwear, bag, tights & accessories
  const finishing: string[] = [];
  if (footwear) finishing.push(labelWithColor(footwear));
  if (bag) finishing.push(labelWithColor(bag));
  if (tights) finishing.push(labelWithColor(tights));
  for (const acc of otherAccessories) {
    finishing.push(labelWithColor(acc));
  }
  if (finishing.length > 0) {
    if (finishing.length === 1) {
      parts.push(`Completa el conjunt amb ${finishing[0]}.`);
    } else {
      const last = finishing[finishing.length - 1];
      const rest = finishing.slice(0, -1);
      parts.push(`Completa el conjunt amb ${rest.join(', ')} i ${last}.`);
    }
  }

  // 3. Tone harmony, occasion & tights guidance
  const toneEval = evaluateOutfitToneHarmony(valid);
  const occasionLabel = options.occasion ? String(options.occasion).trim() : '';
  if (toneEval.exactSameTonePairs > 0 && occasionLabel) {
    parts.push(
      `Manté una coherència exacta de tons i formalitat adequada per a ${occasionLabel}.`
    );
  } else if (occasionLabel) {
    parts.push(`Equilibri de proporcions i cromatisme pensat per a ${occasionLabel}.`);
  } else if (toneEval.exactSameTonePairs > 0) {
    parts.push('Manté una harmonia exacta de tons entre les peces.');
  }

  if (needsTightsForOutfit(valid, options.seasons) && !hasTightsInOutfit(valid)) {
    const basePatterned = valid.some(
      (item) => (isSkirtOrShortsGarment(item) || isDressGarment(item)) && isPatternedGarment(item)
    );
    parts.push(
      basePatterned
        ? 'Cal afegir mitges llises en Accessoris > Mitges.'
        : 'Cal afegir mitges en Accessoris > Mitges.'
    );
  }

  return parts.join(' ');
}

export interface SavedOutfitOccasionInput {
  occasion?: string;
  style?: string;
  name?: string;
  notes?: string;
  harmonyReason?: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
}

const OCCASION_TEXT_HINTS: Record<CanonicalOccasion, RegExp> = {
  Diari: /\b(diari|oficina|treball|rutina|passeig|compres|quotidi[aà])\b/i,
  'Casual social': /\b(casual\s*social|caf[eè]|dinar|amic|amistat|vermut|trobada|informal)\b/i,
  'Elegant / Formal': /\b(elegant|formal|reuni[oó]|acte|sofistica|sopar\s+elegant|galeria|teatre)\b/i,
  Sortir: /\b(sortir|copes|cita|nocturn|nit|sopar|cocktail|còctel)\b/i,
  Esdeveniments: /\b(esdeveniment|celebraci[oó]|boda|casament|aniversari|bateig|comuni[oó]|festa|gala)\b/i,
  'Esport / Activitat': /\b(esport|gimn[aà]s|activitat|caminada|ioga|running|sport)\b/i,
  'Viatge / Relax': /\b(viatge|escapada|relax|vacances|cap\s+de\s+setmana|aeroport|avi[oó])\b/i,
};

/**
 * Resolves effective canonical occasion(s) for a saved outfit.
 * - If `outfit.occasion` is explicitly set, returns `[normalizeCanonicalOccasion(outfit.occasion)]`.
 * - For legacy saved outfits without `outfit.occasion`, infers compatible occasions from
 *   the outfit's garments (`garment.occasions`), `outfit.style`, and `outfit.name`/`notes`.
 */
export function inferSavedOutfitOccasions<T extends OutfitColorItem & { id: string }>(
  outfit: SavedOutfitOccasionInput,
  garments: T[]
): CanonicalOccasion[] {
  if (outfit.occasion && String(outfit.occasion).trim()) {
    return [normalizeCanonicalOccasion(outfit.occasion)];
  }

  const byId = new Map<string, T>(garments.map((g) => [g.id, g]));
  const itemIds = [
    outfit.onePieceId,
    outfit.topId,
    outfit.bottomId,
    outfit.midLayerId,
    outfit.outerwearId,
    outfit.footwearId,
    outfit.bagId,
    ...(outfit.accessoryIds || []),
  ].filter(Boolean) as string[];
  const items = itemIds.map((id) => byId.get(id)).filter((g): g is T => Boolean(g));
  const coreItems = items.filter((g) => g.category !== 'accessories');
  const itemsWithExplicitOccasions = coreItems.filter(
    (g) => Array.isArray(g.occasions) && g.occasions.length > 0
  );

  const outfitStyles = normalizeCanonicalStyles(outfit.style);
  const textToScan = `${outfit.name || ''} ${outfit.notes || ''} ${outfit.harmonyReason || ''}`;

  const matched: CanonicalOccasion[] = [];
  const scored: { occ: CanonicalOccasion; score: number }[] = [];

  for (const occ of CANONICAL_OCCASIONS) {
    const forbidden = items.some((g) => isGarmentForbiddenForOccasion(g, occ));
    const formalityOk = areFormalitiesCoherent(items, occ);
    if (forbidden || !formalityOk) continue;

    const garmentOccCount = coreItems.filter(
      (g) => Array.isArray(g.occasions) && g.occasions.includes(occ)
    ).length;
    const stylePrimary = outfitStyles.some((st) => STYLE_OCCASION_MATRIX[occ].primary.includes(st));
    const styleSecondary = outfitStyles.some((st) =>
      STYLE_OCCASION_MATRIX[occ].secondary.includes(st)
    );
    const textHint = OCCASION_TEXT_HINTS[occ].test(textToScan);

    const avgWeight =
      coreItems.length > 0
        ? coreItems.reduce((sum, g) => sum + getOccasionStyleWeight(g, occ), 0) / coreItems.length
        : 0;

    let totalScore = garmentOccCount * 20 + avgWeight;
    if (stylePrimary) totalScore += 18;
    else if (styleSecondary) totalScore += 8;
    if (textHint) totalScore += 15;

    scored.push({ occ, score: totalScore });

    const requiredExplicitMatches = itemsWithExplicitOccasions.length >= 2 ? 2 : 1;
    if (
      garmentOccCount >= requiredExplicitMatches ||
      (itemsWithExplicitOccasions.length === 0 && stylePrimary) ||
      textHint ||
      (garmentOccCount >= 1 && (stylePrimary || styleSecondary))
    ) {
      matched.push(occ);
    }
  }

  if (matched.length > 0) {
    return matched;
  }

  if (scored.length > 0) {
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 2).map((s) => s.occ);
  }

  return ['Diari'];
}

/**
 * Generates coherent, complete outfits strictly from the user's real owned garments
 * applying the Style-Occasion compatibility matrix and Rules A-E.
 * Never invents missing pieces; returns an honest `insufficientReasonCa` if incompatible.
 */
export function buildCoherentOutfits<T extends OutfitColorItem & { id: string; name: string }>(
  params: BuildCoherentOutfitsParams<T>
): BuildCoherentOutfitsResult {
  const {
    ownedItems,
    occasion: rawOccasion,
    occasions: rawOccasions,
    effectiveSeasons,
    styleFilter = 'all',
    selectedColors = [],
    isSpecificColorMode = false,
    dislikedSet = new Set<string>(),
    existingSignatures = new Set<string>(),
    preferredStyle,
    count = 10,
    allowToneMismatchFallback = true,
    learnedProfile = null,
    personalPreferences = null,
    rotationStats = null,
    qualityThreshold = DEFAULT_QUALITY_THRESHOLD,
    includeDiagnostics = false,
    anchorGarmentIds = [],
    creativityLevel = 'balanced',
  } = params;

  const cleanAnchorIds = Array.from(new Set((anchorGarmentIds || []).filter(Boolean)));
  const targetOccasions = normalizeCanonicalOccasions(rawOccasions, rawOccasion);
  const primaryOccasion = targetOccasions[0] || 'Diari';
  const occasionLabel = targetOccasions.join(', ');
  const owned = ownedItems.filter((g) => !g.status || g.status === 'owned');

  if (owned.length === 0) {
    return {
      outfits: [],
      insufficientReasonCa: "No tens peces disponibles al teu armari per generar combinacions.",
    };
  }

  const ownedById = new Map<string, T>(owned.map((g) => [g.id, g]));
  const anchorGarments: T[] = [];
  for (const aId of cleanAnchorIds) {
    const found = ownedById.get(aId);
    if (!found) {
      return {
        outfits: [],
        insufficientReasonCa:
          "Alguna de les peces seleccionades no està disponible o està arxivada a l'armari.",
      };
    }
    anchorGarments.push(found);
  }

  if (anchorGarments.length > 0) {
    const anchorCheck = validateAnchorGarmentsCompatibility(anchorGarments, {
      occasion: rawOccasion,
      occasions: rawOccasions,
      effectiveSeasons,
      personalPreferences,
    });
    if (!anchorCheck.valid) {
      return {
        outfits: [],
        insufficientReasonCa: anchorCheck.errorsCa.join(' '),
      };
    }
  }

  const normalizedFilterStyles = Array.isArray(styleFilter)
    ? normalizeCanonicalStyles(styleFilter)
    : styleFilter && styleFilter !== 'all'
    ? normalizeCanonicalStyles(styleFilter)
    : [];

  // Track conflict reasons for diagnostics on ineligible garments
  const conflictReasonsByGarmentId = new Map<string, string>();
  const validCombosCountByGarmentId = new Map<string, number>();

  // Filter eligible garments for Occasions + Season + Explicit individual prohibitions (anchors already validated!)
  const anchorSet = new Set(cleanAnchorIds);
  const eligible = owned.filter((g) => {
    if (anchorSet.has(g.id)) return true;
    const occOk = targetOccasions.some((occ) => !isGarmentForbiddenForOccasion(g, occ));
    if (!occOk) {
      conflictReasonsByGarmentId.set(g.id, `No apta per a l'ocasió (${occasionLabel})`);
      return false;
    }
    const seaOk = isGarmentSeasonEligible(g, effectiveSeasons);
    if (!seaOk) {
      conflictReasonsByGarmentId.set(g.id, `Temporada incompatible`);
      return false;
    }
    if (personalPreferences) {
      const singleCheck = validateOutfitMandatoryRules({
        items: [g],
        occasion: primaryOccasion,
        effectiveSeasons,
        personalPreferences,
      });
      if (singleCheck.hasExplicitProhibition) {
        conflictReasonsByGarmentId.set(g.id, `Prohibició explícita personal`);
        return false;
      }
    }
    return true;
  });

  const relevanceScorer = (item: T) => {
    const bestOccWeight = Math.max(...targetOccasions.map((occ) => getOccasionStyleWeight(item, occ)));
    const styleMatch =
      normalizedFilterStyles.length > 0 &&
      normalizeCanonicalStyles(item.style).some((st) => normalizedFilterStyles.includes(st))
        ? 14
        : 0;
    const colorMatch =
      selectedColors.length > 0 && doesItemMatchSelectedColors(item, selectedColors) ? 20 : 0;
    return bestOccWeight + styleMatch + colorMatch;
  };

  // Use stratified prioritization rather than truncating purely by global wear/occasion rank
  const isWinterMode = isWinterOutfitMode(effectiveSeasons);
  const stratifiedPool = selectStratifiedCandidatePool({
    eligibleItems: eligible.map((e) => ({
      ...e,
      category: e.category || 'tops',
      primaryColor: e.primaryColor || e.color,
    })),
    rotationStats,
    selectedColors,
    isWinterMode,
    isFirstLayerCheck: (g) => isWinterFirstLayerGarment(g as T),
    isSecondLayerCheck: (g) => isWinterSecondLayerGarment(g as T),
    isThirdLayerCheck: (g) => isWinterThirdLayerGarment(g as T),
    relevanceScorer: (g) => relevanceScorer(g as T),
    maxCandidates: Math.max(eligible.length, 96),
  }) as unknown as T[];

  // Preserve stratified order inside category buckets while slightly mixing underexposed items
  const sortWithRotationPriority = (itemsList: T[]) => {
    const idxMap = new Map<string, number>(stratifiedPool.map((x, idx) => [x.id, idx]));
    return [...itemsList].sort((a, b) => (idxMap.get(a.id) ?? 999) - (idxMap.get(b.id) ?? 999));
  };

  const tops = sortWithRotationPriority(eligible.filter((g) => g.category === 'tops'));
  const firstLayerTops = sortWithRotationPriority(tops.filter((g) => isWinterFirstLayerGarment(g)));
  const bottoms = sortWithRotationPriority(eligible.filter((g) => g.category === 'bottoms'));
  const onePieces = sortWithRotationPriority(eligible.filter((g) => g.category === 'one_piece'));
  const outerwears = sortWithRotationPriority(eligible.filter((g) => g.category === 'outerwear'));
  const midLayerCandidates = isWinterMode
    ? sortWithRotationPriority(eligible.filter((g) => isWinterSecondLayerGarment(g)))
    : sortWithRotationPriority(
        eligible.filter((g) => isOvershirtLayerGarment(g) || isWinterSecondLayerGarment(g))
      );
  const thirdLayerOuterwears = sortWithRotationPriority(
    eligible.filter((g) => isWinterThirdLayerGarment(g))
  );
  const topCoatOuterwears = isWinterMode
    ? thirdLayerOuterwears
    : sortWithRotationPriority(
        eligible.filter(
          (g) => (g.category === 'outerwear' && g.subcategory !== 'overshirt') || isWinterThirdLayerGarment(g)
        )
      );
  const footwears = sortWithRotationPriority(eligible.filter((g) => g.category === 'footwear'));
  const bags = sortWithRotationPriority(eligible.filter((g) => g.category === 'bags'));
  const accessories = sortWithRotationPriority(
    eligible.filter((g) => g.category === 'accessories' && !isTightsGarment(g))
  );
  const socksAccessories = accessories.filter((g) => isSocksGarment(g));

  const nonPetoOnePieces = onePieces.filter((op) => !isPetoOrPichiGarment(op));
  const petoOnePieces = onePieces.filter((op) => isPetoOrPichiGarment(op));

  if (isWinterMode && anchorGarments.length === 0) {
    const missingWinterParts: string[] = [];
    let gapSlot: OutfitReplaceableSlot = 'top';
    let gapTitle = `Primera capa d'hivern (camisa o samarreta) per a ${occasionLabel}`;
    if (firstLayerTops.length === 0) {
      missingWinterParts.push('primera capa (camisa o samarreta)');
      gapSlot = 'top';
      gapTitle = `Camisa o samarreta per a 1a capa d'hivern`;
    } else if (midLayerCandidates.length === 0) {
      missingWinterParts.push('segona capa (jersei, dessuadora o càrdigan)');
      gapSlot = 'mid_layer';
      gapTitle = `Jersei o càrdigan per a 2a capa d'hivern`;
    } else if (thirdLayerOuterwears.length === 0) {
      missingWinterParts.push('tercera capa (jaqueta, abric o càrdigan exterior)');
      gapSlot = 'outerwear';
      gapTitle = `Jaqueta o abric per a 3a capa d'hivern`;
    } else if (bottoms.length === 0 && petoOnePieces.length === 0) {
      missingWinterParts.push('parts inferiors compatibles');
      gapSlot = 'bottom';
      gapTitle = `Part inferior coherent per a ${occasionLabel}`;
    }

    if (missingWinterParts.length > 0) {
      const insufficientText = `Les propostes d'hivern requereixen 1a capa (camisa o samarreta), 2a capa (jersei, dessuadora o càrdigan) i 3a capa (jaqueta, abric o americana). Falta: ${missingWinterParts.join(', ')}.`;
      return {
        outfits: [],
        insufficientReasonCa: insufficientText,
        suggestedGap: {
          slot: gapSlot,
          reasonCa: insufficientText,
          suggestedTitleCa: gapTitle,
        },
      };
    }
  } else if (!isWinterMode && anchorGarments.length === 0) {
    const hasTwoPieceBase = firstLayerTops.length > 0 && bottoms.length > 0;
    const hasOnePieceBase =
      nonPetoOnePieces.length > 0 || (petoOnePieces.length > 0 && firstLayerTops.length > 0);

    if (!hasTwoPieceBase && !hasOnePieceBase) {
      const reasonParts: string[] = [];
      let gapSlot: OutfitReplaceableSlot = 'top';
      let gapTitle = 'Part superior bàsica i versàtil';
      if (firstLayerTops.length === 0 && nonPetoOnePieces.length === 0) {
        reasonParts.push(
          petoOnePieces.length > 0
            ? 'parts superiors per portar sota el peto/pichi o altres peces senceres'
            : 'parts superiors o vestits/granotes compatibles'
        );
        gapSlot = 'top';
        gapTitle = `Part superior coherent per a ${occasionLabel}`;
      } else if (bottoms.length === 0 && nonPetoOnePieces.length === 0) {
        reasonParts.push('parts inferiors compatibles');
        gapSlot = 'bottom';
        gapTitle = `Part inferior coherent per a ${occasionLabel}`;
      }
      const insufficientText = `No hi ha prou peces compatibles a l'armari per a «${occasionLabel}» (${reasonParts.join(' i ')}). Afegeix noves peces o prova una altra ocasió o temporada.`;
      return {
        outfits: [],
        insufficientReasonCa: insufficientText,
        suggestedGap: {
          slot: gapSlot,
          reasonCa: insufficientText,
          suggestedTitleCa: gapTitle,
        },
      };
    }
  }

  interface RawBuiltCandidate {
    outfit: GeneratedCoherentOutfit;
    items: T[];
    matchedStyles: string[];
    toneClean: boolean;
  }

  const rawCandidates: RawBuiltCandidate[] = [];
  const seenExact = new Set<string>(existingSignatures);

  const evaluateAndPush = (
    title: string,
    coreSlots: {
      top?: T;
      bottom?: T;
      onePiece?: T;
      midLayer?: T;
      outerwear?: T;
      footwear?: T;
      bag?: T;
      acc?: T[];
    },
    preferredOccasion?: CanonicalOccasion,
    targetStyleHint?: string
  ) => {
    const baseItems: T[] = [
      coreSlots.onePiece,
      coreSlots.top,
      coreSlots.bottom,
      coreSlots.midLayer,
      coreSlots.outerwear,
      coreSlots.footwear,
      coreSlots.bag,
      ...(coreSlots.acc || []),
    ].filter((x): x is T => Boolean(x));

    // Strict anchor invariant: EVERY anchor garment MUST appear in baseItems
    if (anchorSet.size > 0) {
      const present = new Set(baseItems.map((i) => i.id));
      for (const aId of anchorSet) {
        if (!present.has(aId)) return;
      }
    }

    const effectiveStyleArg = targetStyleHint ? [targetStyleHint] : styleFilter;

    // Pick best valid occasion across targetOccasions using Phase A+B
    let bestOccasion: CanonicalOccasion = preferredOccasion || primaryOccasion;
    let bestResult: OutfitScoringResult | null = null;

    const occsToCheck = preferredOccasion
      ? [preferredOccasion, ...targetOccasions.filter((o) => o !== preferredOccasion)]
      : targetOccasions;

    for (const occ of occsToCheck) {
      const res = scoreOutfitRecommendation({
        items: baseItems,
        occasion: occ,
        effectiveSeasons,
        selectedColors,
        isSpecificColorMode,
        styleFilter: effectiveStyleArg,
        learnedProfile,
        personalPreferences,
        rotationStats,
        winterMode: isWinterMode,
        slots: coreSlots,
        creativityLevel,
      });
      if (res.valid && (!bestResult || res.totalScore > bestResult.totalScore)) {
        bestResult = res;
        bestOccasion = occ;
        if (preferredOccasion && occ === preferredOccasion) break;
      }
    }

    if (!bestResult || !bestResult.valid) return;

    const rawObj = {
      topId: coreSlots.top?.id,
      bottomId: coreSlots.bottom?.id,
      onePieceId: coreSlots.onePiece?.id,
      midLayerId: coreSlots.midLayer?.id,
      outerwearId: coreSlots.outerwear?.id,
      footwearId: coreSlots.footwear?.id,
      bagId: coreSlots.bag?.id,
      accessoryIds: (coreSlots.acc || []).map((a) => a.id),
    };

    const exactSig = getOutfitExactSignature(rawObj);
    if (seenExact.has(exactSig) || isOutfitInDislikedList(rawObj, dislikedSet)) return;

    const resolvedStyle =
      targetStyleHint &&
      baseItems.some((item) => normalizeCanonicalStyles(item.style).includes(targetStyleHint))
        ? targetStyleHint
        : resolveDominantStyleLabel(baseItems, bestOccasion, styleFilter, preferredStyle);
    const sanitized = sanitizeOutfitAccessoryTights(
      {
        ...rawObj,
        title,
        style: resolvedStyle,
        occasion: bestOccasion,
        stylingNote: generateOutfitStylingNotes(baseItems, {
          occasion: bestOccasion,
          style: resolvedStyle,
          seasons: effectiveSeasons,
          midLayer: coreSlots.midLayer,
          outerwear: coreSlots.outerwear,
        }),
        harmonyReason:
          anchorGarments.length > 0
            ? `Combinació creada a partir de ${anchorGarments.map((a) => a.name).join(' + ')} amb coherència per a ${bestOccasion}.`
            : `Combinació coherent per a ${bestOccasion} amb harmonia cromàtica i formalitat adequada.`,
      },
      owned,
      effectiveSeasons,
      rawCandidates.length
    );

    const outfitStyles = Array.from(
      new Set([
        resolvedStyle,
        ...baseItems
          .filter((item) => item.category !== 'accessories')
          .flatMap((item) => normalizeCanonicalStyles(item.style)),
      ])
    );

    // Record valid combo count per garment for coverage diagnostics
    for (const item of baseItems) {
      validCombosCountByGarmentId.set(item.id, (validCombosCountByGarmentId.get(item.id) || 0) + 1);
    }

    seenExact.add(exactSig);
    rawCandidates.push({
      outfit: sanitized,
      items: baseItems,
      matchedStyles: outfitStyles,
      toneClean: !hasSameColorToneMismatch(baseItems),
    });
  };

  // Helper to select best compatible slot items for a base & target occasion
  const pickCompatibleSlots = (
    base: T[],
    seedIdx: number,
    occ: CanonicalOccasion,
    targetStyleHint?: string,
    options: {
      allowMidLayer?: boolean;
      preferMidLayer?: boolean;
      lockedMidLayer?: T;
      lockedOuterwear?: T;
      lockedFootwear?: T;
      lockedBag?: T;
      lockedAcc?: T[];
    } = {}
  ) => {
    const effectiveStyleArg = targetStyleHint ? [targetStyleHint] : styleFilter;

    const scoreAndSelect = (
      pool: T[],
      current: T[],
      broadenMargin = 8
    ) => {
      const scored: Array<{ item: T; score: number; toneClean: boolean }> = [];
      const currentIds = new Set(current.map((c) => c.id));
      for (const item of pool) {
        if (currentIds.has(item.id)) continue;
        const cand = [...current, item];
        const phaseA = validateOutfitMandatoryRules({
          items: cand,
          occasion: occ,
          effectiveSeasons,
          personalPreferences,
          winterMode: false, // slot-by-slot incremental check
        });
        if (!phaseA.valid) continue;
        const toneClean = !hasSameColorToneMismatch(cand);
        const evalRes = scoreOutfitRecommendation({
          items: cand,
          occasion: occ,
          effectiveSeasons,
          selectedColors,
          styleFilter: effectiveStyleArg,
          learnedProfile,
          personalPreferences,
          rotationStats,
          winterMode: false,
          creativityLevel,
        });
        const s = (evalRes.valid ? evalRes.totalScore : -400) - (toneClean ? 0 : 40);
        scored.push({ item, score: s, toneClean });
      }
      if (scored.length === 0) return { chosen: undefined as T | undefined, topScore: -Infinity, clean: false };
      const clean = scored.filter((e) => e.toneClean);
      const activePool = clean.length > 0 ? clean : scored;
      activePool.sort((a, b) => b.score - a.score);
      const topScore = activePool[0].score;
      const creativityMarginBonus = creativityLevel === 'exploratory' ? 8 : creativityLevel === 'safe' ? -3 : 0;
      const effectiveMargin = Math.max(
        4,
        (selectedColors.length === 0 ? Math.max(broadenMargin, 10) : broadenMargin) + creativityMarginBonus
      );
      const nearBest = activePool.filter((e) => e.score >= topScore - effectiveMargin);
      if (selectedColors.length === 0 && nearBest.length > 1) {
        const seenColor = new Set<string>();
        const colorReps: typeof nearBest = [];
        for (const entry of nearBest) {
          const cKey = resolvePrimaryColorKeyForDiversity(entry.item);
          if (!seenColor.has(cKey)) {
            seenColor.add(cKey);
            colorReps.push(entry);
          }
        }
        return {
          chosen: colorReps[seedIdx % colorReps.length]?.item,
          topScore,
          clean: clean.length > 0,
        };
      }
      return {
        chosen: nearBest[seedIdx % nearBest.length]?.item,
        topScore,
        clean: clean.length > 0,
      };
    };

    const fw = options.lockedFootwear || scoreAndSelect(footwears, base).chosen;
    const withShoe = fw && !base.some((b) => b.id === fw.id) ? [...base, fw] : base;

    let bg = options.lockedBag;
    if (!bg) {
      const bagEval = scoreAndSelect(bags, withShoe);
      const shouldIncludeBag =
        Boolean(bagEval.chosen) &&
        bagEval.clean &&
        bagEval.topScore > 25 &&
        (seedIdx % 4 !== 3);
      bg = shouldIncludeBag ? bagEval.chosen : undefined;
    }
    const withBag = bg && !withShoe.some((b) => b.id === bg!.id) ? [...withShoe, bg] : withShoe;

    let midLayer: T | undefined = options.lockedMidLayer;
    const baseTop = base.find((g) => g.category === 'tops');
    if (!midLayer) {
      if (isWinterMode) {
        const mlPool = midLayerCandidates.filter(
          (m) =>
            !withBag.some((b) => b.id === m.id) &&
            (!options.lockedOuterwear ||
              isWinterThirdLayerGarment(options.lockedOuterwear, m))
        );
        const mlMargin = seedIdx % 2 === 1 ? 14 : 6;
        const mlEval = scoreAndSelect(mlPool, withBag, mlMargin);
        if (mlEval.chosen) {
          midLayer = mlEval.chosen;
        }
      } else {
        const canLayerMidLayer =
          Boolean(options.allowMidLayer) &&
          midLayerCandidates.length > 0 &&
          (!baseTop || isLightBaseTopForLayering(baseTop)) &&
          (options.preferMidLayer || seedIdx % 3 === 1);
        if (canLayerMidLayer) {
          const mlPool = midLayerCandidates.filter(
            (m) =>
              !withBag.some((b) => b.id === m.id) &&
              !(baseTop && isDenimShirtGarment(baseTop)) &&
              (!options.lockedOuterwear ||
                validateContextualLayering({ midLayer: m, outerwear: options.lockedOuterwear }, [m, options.lockedOuterwear], false).valid)
          );
          const mlEval = scoreAndSelect(mlPool, withBag);
          if (mlEval.chosen && mlEval.clean && mlEval.topScore > 25) {
            midLayer = mlEval.chosen;
          }
        }
      }
    }
    const withMidLayer =
      midLayer && !withBag.some((b) => b.id === midLayer!.id) ? [...withBag, midLayer] : withBag;

    const needsColdOuterwear =
      effectiveSeasons.includes('hivern') || effectiveSeasons.includes('tardor');
    let ow = options.lockedOuterwear;
    if (!ow) {
      const owPool = isWinterMode
        ? thirdLayerOuterwears.filter(
            (o) => (!midLayer || (o.id !== midLayer.id && isWinterThirdLayerGarment(o, midLayer))) && !withMidLayer.some((b) => b.id === o.id)
          )
        : midLayer
        ? topCoatOuterwears.filter(
            (o) =>
              o.id !== midLayer!.id &&
              !withMidLayer.some((b) => b.id === o.id) &&
              validateContextualLayering({ midLayer, outerwear: o }, [midLayer!, o], false).valid
          )
        : outerwears.filter((o) => !withMidLayer.some((b) => b.id === o.id));
      const owMargin = isWinterMode && seedIdx % 2 === 1 ? 14 : 6;
      const owEval = scoreAndSelect(owPool, withMidLayer, owMargin);
      ow = isWinterMode
        ? owEval.chosen
        : owEval.chosen &&
          (needsColdOuterwear || seedIdx % 2 === 0 || owEval.chosen.occasions?.includes(occ))
        ? owEval.chosen
        : undefined;
    }
    const withOw = ow && !withMidLayer.some((b) => b.id === ow!.id) ? [...withMidLayer, ow] : withMidLayer;

    const lockedAcc = options.lockedAcc ? [...options.lockedAcc] : [];
    const lockedAccIds = new Set(lockedAcc.map((a) => a.id));
    const validAcc = accessories.filter(
      (a) =>
        !lockedAccIds.has(a.id) &&
        !withOw.some((b) => b.id === a.id) &&
        !isGarmentForbiddenForOccasion(a, occ) &&
        (!isTightsGarment(a) || areTightsCompatibleWithOutfit(a, withOw, effectiveSeasons)) &&
        (!isSocksGarment(a) || canWearSocksWithOutfit(a, withOw)) &&
        canCombineWithOutfit(a, withOw) &&
        !hasSeasonalWeatherClash([...withOw, a]) &&
        !hasSameColorToneMismatch([...withOw, a]) &&
        validateOutfitMandatoryRules({
          items: [...withOw, ...lockedAcc, a],
          occasion: occ,
          effectiveSeasons,
          personalPreferences,
          winterMode: false,
        }).valid
    );

    const acc = [...lockedAcc];
    // Explicitly support pairing socks over tights in skirt/dress/shorts outfits when desired
    if (
      personalPreferences?.layeringPrefs?.allowSocksOverTights !== false &&
      (hasSkirtOrShorts(withOw) || hasShortSkirtOrDress(withOw)) &&
      socksAccessories.length > 0 &&
      seedIdx % 4 === 2
    ) {
      const compatSocks = validAcc.find((a) => isSocksGarment(a));
      if (compatSocks) acc.push(compatSocks);
    } else if (validAcc.length > 0 && seedIdx % 2 === 1) {
      acc.push(validAcc[seedIdx % validAcc.length]);
    }

    return { fw, bg, midLayer, ow, acc };
  };

  const isAllPalettesMode = selectedColors.length === 0;
  const targetCandidateCap = Math.max(count * 24, 240);
  const topPool = isAllPalettesMode ? interleaveByColorFamily(firstLayerTops) : firstLayerTops;
  const bottomPool = isAllPalettesMode ? interleaveByColorFamily(bottoms) : bottoms;
  const onePiecePool = isAllPalettesMode ? interleaveByColorFamily(onePieces) : onePieces;
  const styleHints: Array<string | undefined> =
    normalizedFilterStyles.length > 1 ? normalizedFilterStyles : [normalizedFilterStyles[0]];
  let seedCounter = 0;

  // --- MODE A: ANCHOR GARMENT(S) GENERATION ---
  if (anchorGarments.length > 0) {
    interface AnchorSlotPreset {
      onePiece?: T;
      top?: T;
      bottom?: T;
      midLayer?: T;
      outerwear?: T;
      footwear?: T;
      bag?: T;
      acc: T[];
    }

    const assignAnchorsToConfigs = (anchors: T[]): AnchorSlotPreset[] => {
      const basePreset: AnchorSlotPreset = { acc: [] };
      const multiRoleItems: T[] = [];

      for (const a of anchors) {
        if (a.category === 'one_piece') basePreset.onePiece = a;
        else if (a.category === 'bottoms') basePreset.bottom = a;
        else if (a.category === 'footwear') basePreset.footwear = a;
        else if (a.category === 'bags') basePreset.bag = a;
        else if (a.category === 'accessories') basePreset.acc.push(a);
        else if (isWinterFirstLayerGarment(a) && !isWinterSecondLayerGarment(a)) basePreset.top = a;
        else multiRoleItems.push(a);
      }

      let configs: AnchorSlotPreset[] = [basePreset];
      for (const item of multiRoleItems) {
        const caps = getContextualLayerCapabilities(item);
        const nextConfigs: AnchorSlotPreset[] = [];
        for (const cfg of configs) {
          const canMid =
            !cfg.midLayer &&
            (caps.allRoles.includes('second_layer') || isWinterSecondLayerGarment(item));
          const canOw =
            !cfg.outerwear &&
            (caps.allRoles.includes('third_layer') || isWinterThirdLayerGarment(item));

          if (canMid) {
            nextConfigs.push({ ...cfg, acc: [...cfg.acc], midLayer: item });
          }
          if (canOw) {
            nextConfigs.push({ ...cfg, acc: [...cfg.acc], outerwear: item });
          }
          // Fallback if item is a non-standard top that didn't match first/second/third cleanly
          if (!canMid && !canOw && !cfg.top) {
            nextConfigs.push({ ...cfg, acc: [...cfg.acc], top: item });
          }
        }
        configs = nextConfigs;
      }
      return configs;
    };

    const anchorConfigs = assignAnchorsToConfigs(anchorGarments);

    for (const cfg of anchorConfigs) {
      if (rawCandidates.length >= targetCandidateCap) break;

      const fixedAcc = cfg.acc;
      const needsSkirtOrDressForTights = fixedAcc.some((a) => isTightsGarment(a));

      // Case 1: OnePiece already fixed by anchor
      if (cfg.onePiece) {
        const isPeto = isPetoOrPichiGarment(cfg.onePiece);
        const validOccs = targetOccasions.filter(
          (occ) => !isGarmentForbiddenForOccasion(cfg.onePiece!, occ)
        );
        const underTopList = cfg.top
          ? [cfg.top]
          : isPeto
          ? topPool.filter(
              (t) =>
                !anchorSet.has(t.id) &&
                canCombineWithOutfit(t, [cfg.onePiece!, ...anchorGarments]) &&
                !hasSeasonalWeatherClash([cfg.onePiece!, t])
            ).slice(0, 12)
          : [undefined];

        for (const uTop of underTopList) {
          for (const occ of validOccs) {
            for (let variant = 0; variant < 6; variant++) {
              if (rawCandidates.length >= targetCandidateCap) break;
              const styleHint = styleHints[seedCounter % styleHints.length];
              const coreSeed = [
                cfg.onePiece!,
                uTop,
                cfg.midLayer,
                cfg.outerwear,
                cfg.footwear,
                cfg.bag,
                ...fixedAcc,
              ].filter((x): x is T => Boolean(x));
              const slots = pickCompatibleSlots(coreSeed, seedCounter++, occ, styleHint, {
                allowMidLayer: isWinterMode || Boolean(cfg.midLayer) || midLayerCandidates.length > 0,
                preferMidLayer: isWinterMode || variant % 2 === 0,
                lockedMidLayer: cfg.midLayer,
                lockedOuterwear: cfg.outerwear,
                lockedFootwear: cfg.footwear,
                lockedBag: cfg.bag,
                lockedAcc: fixedAcc,
              });
              evaluateAndPush(
                `${cfg.onePiece!.name}${uTop ? ` amb ${uTop.name}` : ''}${slots.midLayer ? `, ${slots.midLayer.name}` : ''}${slots.ow ? ` i ${slots.ow.name}` : ''}`,
                {
                  onePiece: cfg.onePiece,
                  top: uTop,
                  midLayer: slots.midLayer,
                  outerwear: slots.ow,
                  footwear: slots.fw,
                  bag: slots.bg,
                  acc: slots.acc,
                },
                occ,
                styleHint
              );
            }
          }
        }
        continue;
      }

      // Case 2: Two-piece combinations built around anchored top/bottom/midLayer/outerwear/footwear/bag/accessories
      const candTops = cfg.top ? [cfg.top] : topPool.slice(0, 24);
      const rawCandBottoms = cfg.bottom ? [cfg.bottom] : bottomPool.slice(0, 24);
      const candBottoms = needsSkirtOrDressForTights
        ? rawCandBottoms.filter((b) => isSkirtOrShortsGarment(b))
        : rawCandBottoms;

      for (const top of candTops) {
        if (rawCandidates.length >= targetCandidateCap) break;
        if (cfg.midLayer && cfg.midLayer.id === top.id) continue;
        if (cfg.outerwear && cfg.outerwear.id === top.id) continue;
        for (const bottom of candBottoms) {
          if (rawCandidates.length >= targetCandidateCap) break;
          if (bottom.id === top.id) continue;
          const fixedSeed = [
            top,
            bottom,
            cfg.midLayer,
            cfg.outerwear,
            cfg.footwear,
            cfg.bag,
            ...fixedAcc,
          ].filter((x): x is T => Boolean(x));
          if (!canCombineWithOutfit(bottom, fixedSeed.filter((x) => x.id !== bottom.id))) continue;
          if (hasSeasonalWeatherClash(fixedSeed)) continue;

          const validOccs = targetOccasions.filter(
            (occ) =>
              fixedSeed.every((item) => !isGarmentForbiddenForOccasion(item, occ)) &&
              areFormalitiesCoherent(fixedSeed, occ)
          );
          if (validOccs.length === 0) continue;

          const allowMid =
            isWinterMode ||
            Boolean(cfg.midLayer) ||
            Boolean(cfg.outerwear && canGarmentServeLayerRole(cfg.outerwear, 'third_layer')) ||
            (isLightBaseTopForLayering(top) && midLayerCandidates.length > 0);

          for (const occ of validOccs) {
            if (rawCandidates.length >= targetCandidateCap) break;
            const styleHint = styleHints[seedCounter % styleHints.length];
            const slots = pickCompatibleSlots(fixedSeed, seedCounter++, occ, styleHint, {
              allowMidLayer: allowMid,
              preferMidLayer: isWinterMode || Boolean(cfg.midLayer) || seedCounter % 3 === 1,
              lockedMidLayer: cfg.midLayer,
              lockedOuterwear: cfg.outerwear,
              lockedFootwear: cfg.footwear,
              lockedBag: cfg.bag,
              lockedAcc: fixedAcc,
            });
            const title = slots.midLayer
              ? `${top.name} amb ${slots.midLayer.name} i ${bottom.name}`
              : `${top.name} amb ${bottom.name}`;
            evaluateAndPush(
              title,
              {
                top,
                bottom,
                midLayer: slots.midLayer,
                outerwear: slots.ow,
                footwear: slots.fw,
                bag: slots.bg,
                acc: slots.acc,
              },
              occ,
              styleHint
            );
          }
        }
      }

      // Also consider non-peto OnePiece combinations when anchor has NO top/bottom/peto (e.g. anchor is coat/footwear/tights)
      if (!cfg.top && !cfg.bottom && !isWinterMode) {
        const opCands = needsSkirtOrDressForTights
          ? nonPetoOnePieces.filter((op) => isDressGarment(op))
          : nonPetoOnePieces;
        for (const op of opCands.slice(0, 14)) {
          if (rawCandidates.length >= targetCandidateCap) break;
          const fixedSeed = [op, cfg.midLayer, cfg.outerwear, cfg.footwear, cfg.bag, ...fixedAcc].filter(
            (x): x is T => Boolean(x)
          );
          if (hasNavyBlackConflict(fixedSeed).conflict || hasSeasonalWeatherClash(fixedSeed)) continue;
          const validOccs = targetOccasions.filter(
            (occ) =>
              fixedSeed.every((item) => !isGarmentForbiddenForOccasion(item, occ)) &&
              areFormalitiesCoherent(fixedSeed, occ)
          );
          for (const occ of validOccs) {
            const styleHint = styleHints[seedCounter % styleHints.length];
            const slots = pickCompatibleSlots(fixedSeed, seedCounter++, occ, styleHint, {
              allowMidLayer: Boolean(cfg.midLayer) || midLayerCandidates.length > 0,
              lockedMidLayer: cfg.midLayer,
              lockedOuterwear: cfg.outerwear,
              lockedFootwear: cfg.footwear,
              lockedBag: cfg.bag,
              lockedAcc: fixedAcc,
            });
            evaluateAndPush(
              `${op.name}${slots.midLayer ? ` amb ${slots.midLayer.name}` : slots.ow ? ` amb ${slots.ow.name}` : ''}`,
              {
                onePiece: op,
                midLayer: slots.midLayer,
                outerwear: slots.ow,
                footwear: slots.fw,
                bag: slots.bg,
                acc: slots.acc,
              },
              occ,
              styleHint
            );
          }
        }
      }
    }
  } else {
    // --- MODE B: STANDARD EXPLORATION ---
    const topLimit = topPool.slice(0, 28);
    const bottomLimit = bottomPool.slice(0, 24);

    for (const top of topLimit) {
      if (rawCandidates.length >= targetCandidateCap) break;
      for (const bottom of bottomLimit) {
        if (rawCandidates.length >= targetCandidateCap) break;
        if (!canCombineWithOutfit(bottom, [top])) continue;
        if (hasSeasonalWeatherClash([top, bottom])) continue;
        const validOccs = targetOccasions.filter(
          (occ) =>
            !isGarmentForbiddenForOccasion(top, occ) &&
            !isGarmentForbiddenForOccasion(bottom, occ) &&
            areFormalitiesCoherent([top, bottom], occ)
        );
        if (validOccs.length === 0) continue;

        const allowMidLayer = isWinterMode
          ? midLayerCandidates.length > 0
          : isLightBaseTopForLayering(top) && midLayerCandidates.length > 0;
        for (const occ of validOccs) {
          if (rawCandidates.length >= targetCandidateCap) break;
          const styleHint = styleHints[seedCounter % styleHints.length];
          const slots = pickCompatibleSlots([top, bottom], seedCounter++, occ, styleHint, {
            allowMidLayer,
            preferMidLayer: isWinterMode || (allowMidLayer && seedCounter % 4 === 2),
          });
          const title = slots.midLayer
            ? `${top.name} amb ${slots.midLayer.name} i ${bottom.name}`
            : `${top.name} amb ${bottom.name}`;
          evaluateAndPush(
            title,
            {
              top,
              bottom,
              midLayer: slots.midLayer,
              outerwear: slots.ow,
              footwear: slots.fw,
              bag: slots.bg,
              acc: slots.acc,
            },
            occ,
            styleHint
          );
        }
      }
    }

    for (const onePiece of onePiecePool.slice(0, 20)) {
      if (rawCandidates.length >= targetCandidateCap + 30) break;
      const isPeto = isPetoOrPichiGarment(onePiece);
      if (isWinterMode && !isPeto) continue;

      const validOccs = targetOccasions.filter(
        (occ) => !isGarmentForbiddenForOccasion(onePiece, occ) && areFormalitiesCoherent([onePiece], occ)
      );
      if (validOccs.length === 0) continue;

      if (isPeto) {
        const compatibleUnderTops = firstLayerTops.filter(
          (t) =>
            (isWinterMode ? isWinterFirstLayerGarment(t) : isLightBaseTopForLayering(t)) &&
            canCombineWithOutfit(t, [onePiece]) &&
            !hasSeasonalWeatherClash([onePiece, t])
        );
        for (const underTop of compatibleUnderTops.slice(0, 6)) {
          for (const occ of validOccs) {
            if (
              isGarmentForbiddenForOccasion(underTop, occ) ||
              !areFormalitiesCoherent([onePiece, underTop], occ)
            ) {
              continue;
            }
            const styleHint = styleHints[seedCounter % styleHints.length];
            const slots = pickCompatibleSlots([onePiece, underTop], seedCounter++, occ, styleHint, {
              allowMidLayer: isWinterMode,
              preferMidLayer: isWinterMode,
            });
            evaluateAndPush(
              `${onePiece.name} amb ${underTop.name}${slots.midLayer ? `, ${slots.midLayer.name}` : ''}${slots.ow ? ` i ${slots.ow.name}` : ''}`,
              {
                onePiece,
                top: underTop,
                midLayer: slots.midLayer,
                outerwear: slots.ow,
                footwear: slots.fw,
                bag: slots.bg,
                acc: slots.acc,
              },
              occ,
              styleHint
            );
          }
        }
      } else {
        for (const occ of validOccs) {
          const styleHint = styleHints[seedCounter % styleHints.length];
          const slots = pickCompatibleSlots([onePiece], seedCounter++, occ, styleHint, {
            allowMidLayer: midLayerCandidates.length > 0 && seedCounter % 4 === 0,
          });
          evaluateAndPush(
            `${onePiece.name}${slots.midLayer ? ` amb ${slots.midLayer.name}` : slots.ow ? ` amb ${slots.ow.name}` : ''}`,
            {
              onePiece,
              midLayer: slots.midLayer,
              outerwear: slots.ow,
              footwear: slots.fw,
              bag: slots.bg,
              acc: slots.acc,
            },
            occ,
            styleHint
          );
        }
      }
    }
  }

  for (const g of eligible) {
    if (!validCombosCountByGarmentId.has(g.id)) {
      validCombosCountByGarmentId.set(g.id, 0);
      conflictReasonsByGarmentId.set(
        g.id,
        'Sense combinacions vàlides amb altres peces compatibles en aquesta cerca'
      );
    }
  }

  const coverageDiagnostics = includeDiagnostics
    ? computeWardrobeCoverageDiagnostics({
        ownedGarments: owned.map((g) => ({
          id: g.id,
          name: g.name,
          category: (g.category || 'tops') as any,
          subcategory: g.subcategory,
          primaryColor: g.primaryColor || g.color,
          wearCount: g.wearCount,
          status: g.status,
        })),
        eligibleGarments: eligible.map((g) => ({
          id: g.id,
          name: g.name,
          category: (g.category || 'tops') as any,
          subcategory: g.subcategory,
          primaryColor: g.primaryColor || g.color,
          wearCount: g.wearCount,
          status: g.status,
        })),
        candidatePoolSize: stratifiedPool.length,
        rotationStats,
        validCombosCountByGarmentId,
        conflictReasonsByGarmentId,
      })
    : undefined;

  if (rawCandidates.length === 0) {
    const fallbackGapSlot: OutfitReplaceableSlot =
      footwears.length === 0
        ? 'footwear'
        : isWinterMode && midLayerCandidates.length === 0
        ? 'mid_layer'
        : isWinterMode && thirdLayerOuterwears.length === 0
        ? 'outerwear'
        : bottoms.length === 0 && nonPetoOnePieces.length === 0
        ? 'bottom'
        : 'top';
    const insufficientMsg =
      anchorGarments.length > 0
        ? `No s’han trobat prou peces compatibles a l’armari per combinar amb «${anchorGarments.map((a) => a.name).join(' + ')}» en «${occasionLabel}» respectant totes les regles i preferències.`
        : isSpecificColorMode && selectedColors.length > 0
        ? `No s'han trobat combinacions coherents per a «${occasionLabel}» que incloguin els colors seleccionats (${selectedColors.join(', ')}).`
        : isWinterMode
        ? `No s'han trobat combinacions d'hivern coherents en 3 capes (1a capa + 2a capa + 3a capa) per a «${occasionLabel}».`
        : `No s'han trobat combinacions coherents per a «${occasionLabel}» amb les peces i temporades disponibles.`;
    return {
      outfits: [],
      insufficientReasonCa: insufficientMsg,
      suggestedGap: {
        slot: fallbackGapSlot,
        reasonCa: insufficientMsg,
        suggestedTitleCa:
          fallbackGapSlot === 'footwear'
            ? `Calçat alternatiu per a ${occasionLabel}`
            : fallbackGapSlot === 'bottom'
            ? `Part inferior alternativa per a ${occasionLabel}`
            : `Part superior alternativa per a ${occasionLabel}`,
      },
      ...(coverageDiagnostics ? { coverageDiagnostics } : {}),
    };
  }

  const cleanToneCandidates = rawCandidates.filter((c) => c.toneClean);
  const candidatePool =
    cleanToneCandidates.length > 0
      ? cleanToneCandidates
      : allowToneMismatchFallback
      ? rawCandidates
      : [];

  const ranked = rankAndSelectCoherentOutfits({
    candidates: candidatePool.map((c) => ({
      outfit: c.outfit,
      items: c.items,
      matchedStyles: c.matchedStyles,
      selectionReason:
        anchorGarments.length > 0
          ? `Creat a partir de: ${anchorGarments.map((a) => a.name).join(' + ')}`
          : 'Combinació generada pel motor determinista personalitzat',
    })),
    occasion: rawOccasion,
    occasions: rawOccasions,
    effectiveSeasons,
    styleFilter,
    selectedColors,
    isSpecificColorMode,
    dislikedSet,
    learnedProfile,
    personalPreferences,
    rotationStats,
    qualityThreshold: anchorGarments.length > 0 ? Math.min(qualityThreshold, 36) : qualityThreshold,
    count,
    anchorGarmentIds: cleanAnchorIds,
    creativityLevel,
  });

  const finalOutfits: GeneratedCoherentOutfit[] = ranked.selected.map((s) =>
    includeDiagnostics ? { ...s.outfit, trace: s.trace } : s.outfit
  );

  return {
    outfits: finalOutfits,
    ...(finalOutfits.length === 0 && anchorGarments.length > 0
      ? {
          insufficientReasonCa: `Cap combinació amb «${anchorGarments.map((a) => a.name).join(' + ')}» arriba al llindar de qualitat i coherència per a «${occasionLabel}».`,
        }
      : {}),
    ...(includeDiagnostics
      ? {
          discardedSummary: ranked.discardedSummary,
          coverageDiagnostics,
        }
      : {}),
  };
}

const SLOT_ANCHOR_PRIORITY: Record<OutfitReplaceableSlot, number> = {
  one_piece: 5,
  bottom: 4,
  top: 3,
  mid_layer: 2,
  outerwear: 2,
  footwear: 1,
  bag: 0,
  accessory: 0,
  tights: 0,
};

function doesGarmentMatchReplaceableSlot(
  g: OutfitColorItem,
  slot: OutfitReplaceableSlot
): boolean {
  switch (slot) {
    case 'top':
      return g.category === 'tops';
    case 'bottom':
      return g.category === 'bottoms';
    case 'one_piece':
      return g.category === 'one_piece';
    case 'mid_layer':
      return isOvershirtLayerGarment(g) || isWinterSecondLayerGarment(g);
    case 'outerwear':
      return g.category === 'outerwear';
    case 'footwear':
      return g.category === 'footwear';
    case 'bag':
      return g.category === 'bags';
    case 'tights':
      return isTightsGarment(g);
    case 'accessory':
      return g.category === 'accessories' && !isTightsGarment(g);
  }
}

/**
 * Inspects an outfit's assigned pieces and identifies if any piece doesn't quite fit
 * (tone clash, formality gap, learned user aversion, competing patterns, or style friction)
 * and whether the wardrobe lacks a clean replacement — recommending an online store alternative search.
 */
export function detectOutfitMismatchSuggestions<
  T extends OutfitColorItem & { id: string; name: string },
>(params: {
  slots: Array<{ slot: OutfitReplaceableSlot; item: T | undefined }>;
  occasion?: string | null;
  effectiveSeasons?: string[];
  wardrobeGarments?: T[];
  learnedProfile?: LearnedFeedbackProfile | null;
}): OutfitPieceMismatchSuggestion[] {
  const {
    slots,
    occasion: rawOccasion,
    effectiveSeasons = ['primavera', 'estiu', 'tardor', 'hivern'],
    wardrobeGarments = [],
    learnedProfile = null,
  } = params;

  const validSlots = slots.filter(
    (s): s is { slot: OutfitReplaceableSlot; item: T } => Boolean(s.item)
  );
  if (validSlots.length < 2) return [];

  const occasion = normalizeCanonicalOccasion(rawOccasion);
  const allItems = validSlots.map((s) => s.item);
  const ownedPool = wardrobeGarments.filter((g) => !g.status || g.status === 'owned');
  const currentScore = scoreOutfitCoherence(
    allItems,
    occasion,
    [],
    'all',
    learnedProfile,
    effectiveSeasons
  );

  interface RawMismatch {
    slot: OutfitReplaceableSlot;
    item: T;
    reasonCode: OutfitPieceMismatchSuggestion['reasonCode'];
    reasonCa: string;
    specsCa: string;
    severity: 'high' | 'medium';
    priorityScore: number;
  }

  const foundByItemId = new Map<string, RawMismatch>();

  const registerMismatch = (candidate: RawMismatch) => {
    const prev = foundByItemId.get(candidate.item.id);
    if (!prev || candidate.priorityScore > prev.priorityScore) {
      foundByItemId.set(candidate.item.id, candidate);
    }
  };

  // 1. Same-color tone mismatch detection
  for (let i = 0; i < validSlots.length; i++) {
    for (let j = i + 1; j < validSlots.length; j++) {
      const sA = validSlots[i];
      const sB = validSlots[j];
      const toneEval = evaluateOutfitToneHarmony([sA.item, sB.item]);
      if (toneEval.mainToneMismatchCount > 0 || toneEval.secondaryToneMismatchCount > 0) {
        const aPrio = SLOT_ANCHOR_PRIORITY[sA.slot];
        const bPrio = SLOT_ANCHOR_PRIORITY[sB.slot];
        const target = aPrio <= bPrio ? sA : sB;
        const partner = target === sA ? sB : sA;
        const targetColor = target.item.primaryColor || target.item.color || 'aquest to';
        const partnerColor = partner.item.primaryColor || partner.item.color || 'el conjunt';
        registerMismatch({
          slot: target.slot,
          item: target.item,
          reasonCode: 'tone_mismatch',
          reasonCa: `El to de «${target.item.name}» (${targetColor}) no coincideix exactament amb «${partner.item.name}» (${partnerColor}).`,
          specsCa: `Peça alternativa d'un neutre compatible o del to exacte de ${partnerColor}`,
          severity: 'high',
          priorityScore: 100 - SLOT_ANCHOR_PRIORITY[target.slot],
        });
      }
    }
  }

  // 2. Formality gap detection (outlier formality or forbidden formality for the occasion)
  const coreSlots = validSlots.filter((s) => s.item.category !== 'accessories');
  if (coreSlots.length >= 2) {
    const rankCounts = new Map<number, number>();
    for (const s of coreSlots) {
      for (const r of getItemFormalityRanks(s.item)) {
        rankCounts.set(r, (rankCounts.get(r) || 0) + 1);
      }
    }
    const sortedPrimaryRanks = coreSlots
      .map((s) => getItemFormalityRank(s.item))
      .sort((a, b) => a - b);
    const defaultMedian = sortedPrimaryRanks[Math.floor(sortedPrimaryRanks.length / 2)];
    let medianRank = defaultMedian;
    let bestCount = -1;
    for (const [r, cnt] of rankCounts.entries()) {
      if (cnt > bestCount || (cnt === bestCount && Math.abs(r - defaultMedian) < Math.abs(medianRank - defaultMedian))) {
        bestCount = cnt;
        medianRank = r;
      }
    }
    const rankLabels: Record<number, string> = {
      1: 'Esportiu',
      2: 'Informal',
      3: 'Smart casual',
      4: 'Formal',
    };
    const targetRankLabel = rankLabels[medianRank] || 'Smart casual';

    for (const s of coreSlots) {
      const itemRanks = getItemFormalityRanks(s.item);
      const forbiddenForOcc = isGarmentForbiddenForOccasion(s.item, occasion);
      const minDiffFromMedian = Math.min(...itemRanks.map((r) => Math.abs(r - medianRank)));
      const closestRank = itemRanks.reduce((best, r) =>
        Math.abs(r - medianRank) < Math.abs(best - medianRank) ? r : best
      , itemRanks[0]);
      if (forbiddenForOcc || minDiffFromMedian >= 2) {
        const directionText = closestRank < medianRank ? 'massa informal' : 'massa formal';
        registerMismatch({
          slot: s.slot,
          item: s.item,
          reasonCode: 'formality_gap',
          reasonCa: forbiddenForOcc
            ? `«${s.item.name}» no encaixa pel nivell de formalitat amb l'ocasió «${occasion}».`
            : `«${s.item.name}» queda ${directionText} respecte a la resta de l'outfit.`,
          specsCa: `Alternativa amb formalitat ${targetRankLabel} per a ${occasion}`,
          severity: 'high',
          priorityScore: 90 - SLOT_ANCHOR_PRIORITY[s.slot],
        });
      }
    }
  }

  // 3. Learned user feedback friction (when the outfit still had to use a flagged piece/pair)
  if (learnedProfile) {
    for (const s of validSlots) {
      const itemPen =
        (learnedProfile.avoidedGarmentIds.get(s.item.id) || 0) +
        (learnedProfile.avoidedGarmentOccasions.get(`${s.item.id}|${occasion}`) || 0);
      if (itemPen >= 18) {
        registerMismatch({
          slot: s.slot,
          item: s.item,
          reasonCode: 'learned_friction',
          reasonCa: `Segons el teu feedback anterior, «${s.item.name}» no t'acaba de convèncer per a aquest tipus de look.`,
          specsCa: `Alternativa coherent amb l'estil del conjunt per a ${occasion}`,
          severity: 'high',
          priorityScore: 85 - SLOT_ANCHOR_PRIORITY[s.slot],
        });
      }
    }
  }

  // 4. Competing patterns across main garments
  const patternedMainSlots = validSlots.filter(
    (s) =>
      (s.item.category === 'tops' ||
        s.item.category === 'bottoms' ||
        s.item.category === 'one_piece' ||
        s.item.category === 'outerwear') &&
      isPatternedGarment(s.item)
  );
  if (patternedMainSlots.length >= 2) {
    const sorted = [...patternedMainSlots].sort(
      (a, b) => SLOT_ANCHOR_PRIORITY[a.slot] - SLOT_ANCHOR_PRIORITY[b.slot]
    );
    const target = sorted[0];
    registerMismatch({
      slot: target.slot,
      item: target.item,
      reasonCode: 'pattern_clash',
      reasonCa: `Hi ha més d'un estampat protagonista: canviar «${target.item.name}» per una opció llisa equilibrarà el conjunt.`,
      specsCa: `Versió llisa sense estampat en to neutre o a joc amb la peça principal`,
      severity: 'medium',
      priorityScore: 70 - SLOT_ANCHOR_PRIORITY[target.slot],
    });
  }

  // 5. Severe style disconnect (only when item shares neither identical nor complementary style with >=2 other core items)
  if (coreSlots.length >= 3) {
    for (const s of coreSlots) {
      const sStyles = normalizeCanonicalStyles(s.item.style);
      if (sStyles.length === 0) continue;
      const othersWithStyles = coreSlots.filter(
        (o) => o.item.id !== s.item.id && normalizeCanonicalStyles(o.item.style).length > 0
      );
      if (othersWithStyles.length < 2) continue;
      const fitsAny = othersWithStyles.some((o) => {
        const oStyles = normalizeCanonicalStyles(o.item.style);
        return sStyles.some(
          (st) =>
            oStyles.includes(st) ||
            oStyles.some((ost) => STYLE_COMPLEMENTARY_PAIRS[st]?.includes(ost))
        );
      });
      if (!fitsAny) {
        registerMismatch({
          slot: s.slot,
          item: s.item,
          reasonCode: 'style_friction',
          reasonCa: `L'estil de «${s.item.name}» desentona lleugerament amb la resta del conjunt.`,
          specsCa: `Alternativa més alineada amb l'estil del conjunt`,
          severity: 'medium',
          priorityScore: 60 - SLOT_ANCHOR_PRIORITY[s.slot],
        });
      }
    }
  }

  // Check whether the user's wardrobe already holds a clean replacement for each flagged piece
  const results: OutfitPieceMismatchSuggestion[] = [];
  for (const m of foundByItemId.values()) {
    const otherItems = allItems.filter((g) => g.id !== m.item.id);
    const cleanReplacementExists = ownedPool.some((cand) => {
      if (cand.id === m.item.id) return false;
      if (!doesGarmentMatchReplaceableSlot(cand, m.slot)) return false;
      if (effectiveSeasons.length > 0 && !isGarmentSeasonEligible(cand, effectiveSeasons)) {
        return false;
      }
      if (isGarmentForbiddenForOccasion(cand, occasion)) return false;
      if (!canCombineWithOutfit(cand, otherItems)) return false;
      if (hasSeasonalWeatherClash([...otherItems, cand])) return false;
      if (hasSameColorToneMismatch([...otherItems, cand])) return false;
      if (!areFormalitiesCoherent([...otherItems, cand], occasion)) return false;
      const candScore = scoreOutfitCoherence(
        [...otherItems, cand],
        occasion,
        [],
        'all',
        learnedProfile,
        effectiveSeasons
      );
      return candScore > currentScore + 10;
    });

    const noWardrobeAlternative = !cleanReplacementExists;
    // Surface when there is no clean wardrobe replacement OR severity is high
    if (noWardrobeAlternative || m.severity === 'high') {
      results.push({
        slot: m.slot,
        garmentId: m.item.id,
        garmentName: m.item.name,
        reasonCode: m.reasonCode,
        reasonCa: noWardrobeAlternative
          ? `${m.reasonCa} No tens cap alternativa millor a l'armari.`
          : m.reasonCa,
        suggestedAlternativeSpecsCa: m.specsCa,
        severity: m.severity,
        noWardrobeAlternative,
      });
    }
  }

  return results
    .sort((a, b) => Number(b.noWardrobeAlternative) - Number(a.noWardrobeAlternative))
    .slice(0, 3);
}

export interface SavedOutfitFilterCriteria {
  feedbackFilter?: 'all' | 'love' | 'like' | 'dislike';
  selectedOccasions?: string[];
  selectedSeasons?: string[];
  selectedStyles?: string[];
  selectedColors?: string[];
  selectedGarmentIds?: string[];
}

export interface SavedOutfitFilterInput extends SavedOutfitOccasionInput {
  id: string;
  season?: string[];
  feedback?: 'love' | 'like' | 'dislike';
  favorite?: boolean;
}

export function getSavedOutfitEffectiveFeedback(
  outfit: Pick<SavedOutfitFilterInput, 'feedback' | 'favorite'>
): 'love' | 'like' | 'dislike' | undefined {
  if (outfit.feedback) return outfit.feedback;
  if (outfit.favorite) return 'love';
  return undefined;
}

export function doesSavedOutfitMatchFilters<
  T extends OutfitColorItem & { id: string }
>(
  outfit: SavedOutfitFilterInput,
  garments: T[],
  criteria: SavedOutfitFilterCriteria
): boolean {
  const {
    feedbackFilter = 'all',
    selectedOccasions = [],
    selectedSeasons = [],
    selectedStyles = [],
    selectedColors = [],
    selectedGarmentIds = [],
  } = criteria;

  // 1. Feedback filter
  if (feedbackFilter && feedbackFilter !== 'all') {
    if (getSavedOutfitEffectiveFeedback(outfit) !== feedbackFilter) {
      return false;
    }
  }

  const byId = new Map<string, T>(garments.map((g) => [g.id, g]));
  const outfitItemIds = [
    outfit.onePieceId,
    outfit.topId,
    outfit.bottomId,
    outfit.midLayerId,
    outfit.outerwearId,
    outfit.footwearId,
    outfit.bagId,
    ...(outfit.accessoryIds || []),
  ].filter(Boolean) as string[];

  // 2. Garment / piece filter (must contain every selected garment)
  const cleanGarmentIds = selectedGarmentIds.filter(Boolean);
  if (cleanGarmentIds.length > 0) {
    const idSet = new Set(outfitItemIds);
    for (const reqId of cleanGarmentIds) {
      if (!idSet.has(reqId)) return false;
    }
  }

  const outfitItems = outfitItemIds
    .map((id) => byId.get(id))
    .filter((g): g is T => Boolean(g));

  // 3. Occasions filter (multi-select OR)
  if (selectedOccasions.length > 0) {
    const targetOccs = new Set(selectedOccasions.map((o) => normalizeCanonicalOccasion(o)));
    const inferredOccs = inferSavedOutfitOccasions(outfit, garments);
    if (!inferredOccs.some((occ) => targetOccs.has(occ))) {
      return false;
    }
  }

  // 4. Seasons filter (multi-select OR; empty or all 4 = all seasons)
  if (selectedSeasons.length > 0 && !hasAtemporalSeason(selectedSeasons)) {
    const normFilterSeasons = normalizeSeasonsForUi(selectedSeasons);
    const rawOutfitSeasons = Array.isArray(outfit.season) ? outfit.season : [];
    let expandedOutfitSeasons: string[];
    if (rawOutfitSeasons.length > 0) {
      expandedOutfitSeasons = expandSelectedSeasons(rawOutfitSeasons);
    } else {
      const coreItems = outfitItems.filter((g) => g.category !== 'accessories');
      const itemSeasons = coreItems.flatMap((g) =>
        Array.isArray(g.season) ? g.season : typeof g.season === 'string' ? [g.season] : []
      );
      expandedOutfitSeasons =
        itemSeasons.length === 0 || hasAtemporalSeason(itemSeasons)
          ? [...REAL_SEASONS]
          : expandSelectedSeasons(itemSeasons);
    }
    if (!normFilterSeasons.some((s) => expandedOutfitSeasons.includes(s))) {
      return false;
    }
  }

  // 5. Styles filter (multi-select OR; supports canonical and custom styles)
  const cleanStyles = selectedStyles.map((s) => String(s || '').trim()).filter(Boolean);
  if (cleanStyles.length > 0) {
    const filterTokens = new Set<string>();
    for (const st of cleanStyles) {
      filterTokens.add(normalizePrefText(st));
      for (const canon of normalizeCanonicalStyles(st)) {
        filterTokens.add(normalizePrefText(canon));
      }
    }

    const outfitStyleTokens = new Set<string>();
    if (outfit.style && outfit.style.toLowerCase() !== 'atemporal') {
      outfitStyleTokens.add(normalizePrefText(outfit.style));
      for (const canon of normalizeCanonicalStyles(outfit.style)) {
        outfitStyleTokens.add(normalizePrefText(canon));
      }
    }
    for (const item of outfitItems) {
      if (item.category === 'accessories') continue;
      const itemStyles = Array.isArray(item.style)
        ? item.style
        : typeof item.style === 'string'
        ? [item.style]
        : [];
      for (const rawSt of itemStyles) {
        outfitStyleTokens.add(normalizePrefText(rawSt));
        for (const canon of normalizeCanonicalStyles(rawSt)) {
          outfitStyleTokens.add(normalizePrefText(canon));
        }
      }
    }

    const styleMatches = Array.from(filterTokens).some((tok) => outfitStyleTokens.has(tok));
    if (!styleMatches) return false;
  }

  // 6. Colors filter (palette / exact swatches; matches if any garment in the outfit matches selected colors)
  const cleanColors = selectedColors.map((c) => String(c || '').trim()).filter(Boolean);
  if (cleanColors.length > 0) {
    const colorMatches = outfitItems.some((item) => doesItemMatchSelectedColors(item, cleanColors));
    if (!colorMatches) return false;
  }

  return true;
}

export function filterSavedOutfits<
  O extends SavedOutfitFilterInput,
  T extends OutfitColorItem & { id: string }
>(
  outfits: O[],
  garments: T[],
  criteria: SavedOutfitFilterCriteria
): O[] {
  return outfits.filter((o) => doesSavedOutfitMatchFilters(o, garments, criteria));
}




