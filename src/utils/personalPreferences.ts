import type {
  CategoryKey,
  ColorCompatibilityState,
  ColorPairRule,
  CompatibilityMatrixRule,
  CompatibilityMatrixState,
  CompatibilityRuleCondition,
  CompatibilityRuleContradiction,
  DislikeReasonCode,
  DislikedProposalRecord,
  FormalityLevel,
  Garment,
  GarmentSilhouetteCut,
  GarmentStructureLevel,
  GarmentVolumeProportion,
  GarmentWeight,
  LayerRoleKey,
  OccasionKey,
  OccasionPreferenceRule,
  PersonalPreferencesProfile,
  PreferenceLevel,
  PreferenceOrigin,
  PreferenceScale6,
  RecommendationScoreWeights,
  ScoredPreferenceRule,
  Season,
  StylePreferences,
  SubcategoryKey,
} from '../types/wardrobe.ts';

export const DEFAULT_RECOMMENDATION_WEIGHTS: RecommendationScoreWeights = {
  personalPreferences: 0.35,
  personalColorHarmony: 0.25,
  occasionAndStyleFit: 0.15,
  silhouetteAndProportions: 0.10,
  underusedGarmentRotation: 0.10,
  proposalDiversity: 0.05,
};

/**
 * Legacy seed colors from early app versions; used ONLY to avoid silently
 * attributing unexpressed manual color preferences (like "Negre") on migration.
 */
const LEGACY_SEED_FAVORITE_COLORS = [
  'Blanc trencat',
  'Beix',
  'Sorra',
  'Gris pedra',
  'Negre',
  'Camel',
];
const LEGACY_SEED_SILHOUETTES = ['Tall recte', 'Línies netes'];
const LEGACY_SEED_STYLE = 'Minimalista';

export interface ColorFeatureGarment {
  id: string;
  name?: string;
  category?: string;
  subcategory?: string;
  primaryColor?: string;
  color?: string;
  secondaryColors?: string[];
  pattern?: string;
  material?: string;
  style?: string | string[];
  season?: string[];
  occasions?: string[];
  formality?: string | string[];
  notes?: string;
  tags?: string[];
}

export interface ColorTraits {
  colorKey: string;
  displayLabel: string;
  family: string;
  undertone: 'warm' | 'cool' | 'neutral';
  temperature: 'warm' | 'cool' | 'neutral';
  saturation: 'muted' | 'medium' | 'vivid';
  luminosity: 'light' | 'medium' | 'dark';
  luminosityValue: number; // 0 (black) .. 1 (white)
  isNeutral: boolean;
  isPatterned: boolean;
}

export function normalizePrefText(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const COLOR_FAMILY_ALIAS_RULES: Array<{
  regex: RegExp;
  key: string;
  label: string;
  family: string;
  undertone: 'warm' | 'cool' | 'neutral';
  temperature: 'warm' | 'cool' | 'neutral';
  saturation: 'muted' | 'medium' | 'vivid';
  luminosity: 'light' | 'medium' | 'dark';
  luminosityValue: number;
  isNeutral: boolean;
}> = [
  {
    regex: /\b(negre|negro|negra|black|azabache|jet|carbo|carbon)\b/i,
    key: 'negre',
    label: 'Negre',
    family: 'black',
    undertone: 'neutral',
    temperature: 'neutral',
    saturation: 'muted',
    luminosity: 'dark',
    luminosityValue: 0.08,
    isNeutral: true,
  },
  {
    regex: /\b(blanc trencat|blanco roto|off\s*white|marfil|ivori|ivory|hueso|blanc os)\b/i,
    key: 'blanc_trencat',
    label: 'Blanc trencat',
    family: 'white',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.92,
    isNeutral: true,
  },
  {
    regex: /\b(blanc|blanco|blanca|white|optic|neu)\b/i,
    key: 'blanc',
    label: 'Blanc',
    family: 'white',
    undertone: 'cool',
    temperature: 'neutral',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.96,
    isNeutral: true,
  },
  {
    regex: /\b(crema|cream|cru|crudo|ecru|avena|oat|vainilla|natural)\b/i,
    key: 'crema',
    label: 'Crema / Cru',
    family: 'cream_beige',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.84,
    isNeutral: true,
  },
  {
    regex: /\b(beix|beige|sorra|arena|sand)\b/i,
    key: 'beix',
    label: 'Beix',
    family: 'cream_beige',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.78,
    isNeutral: true,
  },
  {
    regex: /\b(camel|camell|tan|torrat|tostado|bisque|galeta|galleta|cammello)\b/i,
    key: 'camel',
    label: 'Camel',
    family: 'brown',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.56,
    isNeutral: true,
  },
  {
    regex: /\b(cognac|conyac|cuero|cuir|tabac|tabaco|caramel|caramelo|siena|bronce|toffee)\b/i,
    key: 'cognac',
    label: 'Cognac',
    family: 'brown',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.44,
    isNeutral: true,
  },
  {
    regex: /\b(talp|taupe|topo|vison|greige)\b/i,
    key: 'talp',
    label: 'Talp',
    family: 'brown',
    undertone: 'neutral',
    temperature: 'neutral',
    saturation: 'muted',
    luminosity: 'medium',
    luminosityValue: 0.52,
    isNeutral: true,
  },
  {
    regex: /\b(xocolata|chocolate|espresso|cacao|marro fosc|dark brown|ebano)\b/i,
    key: 'marro_xocolata',
    label: 'Marró xocolata',
    family: 'brown',
    undertone: 'cool',
    temperature: 'neutral',
    saturation: 'muted',
    luminosity: 'dark',
    luminosityValue: 0.24,
    isNeutral: true,
  },
  {
    regex: /\b(marro|marron|brown|castany|castano|avellana|moca|mocha|cafe|terra|tierra|caoba|canyella|latte)\b/i,
    key: 'marro',
    label: 'Marró',
    family: 'brown',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'medium',
    luminosityValue: 0.38,
    isNeutral: true,
  },
  {
    regex: /\b(marengo|antracita|charcoal|gris fosc|dark gr[ae]y|grafito|grafit)\b/i,
    key: 'gris_fosc',
    label: 'Gris marengo',
    family: 'grey',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'dark',
    luminosityValue: 0.28,
    isNeutral: true,
  },
  {
    regex: /\b(gris clar|light gr[ae]y|perla|plata|silver|gris pedra|pedra|piedra)\b/i,
    key: 'gris_clar',
    label: 'Gris clar',
    family: 'grey',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.72,
    isNeutral: true,
  },
  {
    regex: /\b(gris|gr[ae]y|plom|plomo)\b/i,
    key: 'gris',
    label: 'Gris',
    family: 'grey',
    undertone: 'cool',
    temperature: 'neutral',
    saturation: 'muted',
    luminosity: 'medium',
    luminosityValue: 0.5,
    isNeutral: true,
  },
  {
    regex: /\b(blau mari|azul marino|navy|marino|mari)\b/i,
    key: 'blau_mari',
    label: 'Blau marí',
    family: 'navy',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'dark',
    luminosityValue: 0.18,
    isNeutral: true,
  },
  {
    regex: /\b(texa|vaquero|denim|chambray)\b/i,
    key: 'blau_texa',
    label: 'Blau texà',
    family: 'blue',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.48,
    isNeutral: false,
  },
  {
    regex: /\b(cobalt|cobalto|klein|blau electric|royal blue)\b/i,
    key: 'blau_electric',
    label: 'Blau elèctric',
    family: 'blue',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'vivid',
    luminosity: 'medium',
    luminosityValue: 0.45,
    isNeutral: false,
  },
  {
    regex: /\b(blau cel|azul cielo|celeste|sky blue|blau clar|light blue|baby blue)\b/i,
    key: 'blau_cel',
    label: 'Blau cel',
    family: 'blue',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.75,
    isNeutral: false,
  },
  {
    regex: /\b(blau|azul|blue|turquesa|petroli|indigo)\b/i,
    key: 'blau',
    label: 'Blau',
    family: 'blue',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.48,
    isNeutral: false,
  },
  {
    regex: /\b(verd oliva|verde oliva|oliva|olive|caqui|kaki|khaki|militar)\b/i,
    key: 'verd_oliva',
    label: 'Verd oliva / Caqui',
    family: 'green',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'medium',
    luminosityValue: 0.42,
    isNeutral: false,
  },
  {
    regex: /\b(salvia|sage|menta|mint|verd clar|pistatxo)\b/i,
    key: 'verd_clar',
    label: 'Verd sàlvia / Menta',
    family: 'green',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.68,
    isNeutral: false,
  },
  {
    regex: /\b(verd|verde|green|botella|ampolla|bosc|esmeralda|musgo)\b/i,
    key: 'verd',
    label: 'Verd',
    family: 'green',
    undertone: 'neutral',
    temperature: 'cool',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.4,
    isNeutral: false,
  },
  {
    regex: /\b(bordeus|burdeos|granate|burgundy|maroon|vino|vi|bordo|oxblood|pruna|plum)\b/i,
    key: 'bordeus',
    label: 'Bordeus',
    family: 'burgundy',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'medium',
    luminosity: 'dark',
    luminosityValue: 0.25,
    isNeutral: false,
  },
  {
    regex: /\b(vermell|rojo|roja|red|cirera|cereza|escarlata|carmesi)\b/i,
    key: 'vermell',
    label: 'Vermell',
    family: 'red',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'vivid',
    luminosity: 'medium',
    luminosityValue: 0.45,
    isNeutral: false,
  },
  {
    regex: /\b(terracota|terracotta|teula|teja|oxid|oxido|rust|caldera|coure|cobre|copper)\b/i,
    key: 'terracota',
    label: 'Terracota',
    family: 'terracotta_orange',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.48,
    isNeutral: false,
  },
  {
    regex: /\b(taronja|naranja|orange|coral|salmo|albercoc)\b/i,
    key: 'taronja',
    label: 'Taronja / Coral',
    family: 'terracotta_orange',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'vivid',
    luminosity: 'medium',
    luminosityValue: 0.58,
    isNeutral: false,
  },
  {
    regex: /\b(fucsia|magenta|hot pink|rosa fort)\b/i,
    key: 'fucsia',
    label: 'Fúcsia',
    family: 'pink',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'vivid',
    luminosity: 'medium',
    luminosityValue: 0.52,
    isNeutral: false,
  },
  {
    regex: /\b(rosa|pink|rose|blush|nude|empolsat|maquillatge)\b/i,
    key: 'rosa',
    label: 'Rosa',
    family: 'pink',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.74,
    isNeutral: false,
  },
  {
    regex: /\b(mostassa|mostaza|mustard|ocre|daurat|dorado|gold)\b/i,
    key: 'mostassa',
    label: 'Mostassa / Daurat',
    family: 'yellow',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.62,
    isNeutral: false,
  },
  {
    regex: /\b(groc|amarillo|yellow|llimona|mantega|butter)\b/i,
    key: 'groc',
    label: 'Groc',
    family: 'yellow',
    undertone: 'warm',
    temperature: 'warm',
    saturation: 'vivid',
    luminosity: 'light',
    luminosityValue: 0.78,
    isNeutral: false,
  },
  {
    regex: /\b(lila|lilac|lavanda|malva)\b/i,
    key: 'lila',
    label: 'Lila',
    family: 'purple',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'muted',
    luminosity: 'light',
    luminosityValue: 0.68,
    isNeutral: false,
  },
  {
    regex: /\b(morat|morado|purple|violeta|alberginia)\b/i,
    key: 'morat',
    label: 'Morat',
    family: 'purple',
    undertone: 'cool',
    temperature: 'cool',
    saturation: 'medium',
    luminosity: 'dark',
    luminosityValue: 0.34,
    isNeutral: false,
  },
];

export function canonicalizeColorKey(rawColor?: string | null): {
  key: string;
  label: string;
  family: string;
} {
  const norm = normalizePrefText(rawColor);
  if (!norm) {
    return { key: 'neutre', label: 'Neutre', family: 'neutral' };
  }
  for (const rule of COLOR_FAMILY_ALIAS_RULES) {
    if (rule.regex.test(norm)) {
      return { key: rule.key, label: rule.label, family: rule.family };
    }
  }
  return {
    key: norm.replace(/\s+/g, '_'),
    label: String(rawColor || '').trim(),
    family: norm.split(' ')[0] || norm,
  };
}

/**
 * Returns the broad semantic family token used for family-level pair matching
 * (e.g. if user prohibits "Verd + Marró", "Verd oliva" + "Marró xocolata" shares broad family "verd|marro").
 */
export function getBroadColorFamilyKey(rawColor?: string | null): string {
  const canon = canonicalizeColorKey(rawColor);
  switch (canon.family) {
    case 'black':
      return 'negre';
    case 'white':
      return 'blanc';
    case 'cream_beige':
      return 'beix';
    case 'brown':
      return 'marro';
    case 'grey':
      return 'gris';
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
      return 'taronja';
    case 'pink':
      return 'rosa';
    case 'yellow':
      return 'groc';
    case 'purple':
      return 'lila';
    default:
      return canon.key;
  }
}

export function extractColorTraits(item?: ColorFeatureGarment | null): ColorTraits {
  const raw = item?.primaryColor || item?.color || '';
  const norm = normalizePrefText(raw);
  const patternNorm = normalizePrefText(item?.pattern);
  const isPatterned =
    Boolean(patternNorm) &&
    !/^(liso|llisa|llis|solid|plain|llisos|llises)$/.test(patternNorm);

  for (const rule of COLOR_FAMILY_ALIAS_RULES) {
    if (rule.regex.test(norm)) {
      return {
        colorKey: rule.key,
        displayLabel: String(raw || rule.label).trim() || rule.label,
        family: rule.family,
        undertone: rule.undertone,
        temperature: rule.temperature,
        saturation: rule.saturation,
        luminosity: rule.luminosity,
        luminosityValue: rule.luminosityValue,
        isNeutral: rule.isNeutral,
        isPatterned,
      };
    }
  }

  const fallback = canonicalizeColorKey(raw);
  return {
    colorKey: fallback.key,
    displayLabel: fallback.label,
    family: fallback.family,
    undertone: 'neutral',
    temperature: 'neutral',
    saturation: 'medium',
    luminosity: 'medium',
    luminosityValue: 0.5,
    isNeutral: false,
    isPatterned,
  };
}

export function makeCanonicalColorPairKey(colorA: string, colorB: string): string {
  const kA = canonicalizeColorKey(colorA).key;
  const kB = canonicalizeColorKey(colorB).key;
  return kA <= kB ? `${kA}|${kB}` : `${kB}|${kA}`;
}

export function makeBroadColorPairKey(colorA: string, colorB: string): string {
  const bA = getBroadColorFamilyKey(colorA);
  const bB = getBroadColorFamilyKey(colorB);
  return bA <= bB ? `${bA}|${bB}` : `${bB}|${bA}`;
}

export function makeSortedPairId(a: string, b: string): string {
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

export function createEmptyPersonalPreferencesProfile(): PersonalPreferencesProfile {
  return {
    version: 2,
    updatedAt: new Date().toISOString(),
    colors: {
      preferredColors: [],
      dislikedColors: [],
      colorPairRules: [],
      temperaturePref: 'any',
      contrastPref: 'any',
      monochromeVsMulticolor: 'any',
      saturationPref: 'any',
      luminosityPref: 'any',
      patternPref: 'any',
    },
    garmentsAndSilhouettes: {
      preferredGarmentTypes: [],
      dislikedGarmentTypes: [],
      dislikedGarmentIds: [],
      preferredSilhouettes: [],
      dislikedSilhouettes: [],
      preferredProportions: [],
      preferredCategoryPairings: [],
      rejectedCategoryPairings: [],
      rejectedGarmentPairings: [],
    },
    styleAndOccasion: {
      preferredStyles: [],
      avoidedStyles: [],
      usualFormality: [],
      occasionPreferences: {},
    },
    scoringWeights: { ...DEFAULT_RECOMMENDATION_WEIGHTS },
    compatibilityMatrix: [],
    silhouettePrefs: {
      cutRatings: {},
      volumePairRules: [],
      fitNote: '',
    },
    fabricPrefs: {
      textureRatings: {},
      materialNotes: '',
    },
    layeringPrefs: {
      layerPreference: 'any',
      comboStyleRatings: {},
      allowSocksOverTights: true,
    },
    quizState: {
      completedSteps: [],
      skippedSteps: [],
      currentStepIndex: 0,
      moodboardIds: [],
    },
    manualRatings: {},
  };
}

function isExactLegacySeedList(actual: string[] | undefined, seed: string[]): boolean {
  if (!Array.isArray(actual) || actual.length !== seed.length) return false;
  const aNorm = actual.map((s) => normalizePrefText(s)).sort().join('|');
  const sNorm = seed.map((s) => normalizePrefText(s)).sort().join('|');
  return aNorm === sNorm;
}

function mergeManualRuleList(
  existing: ScoredPreferenceRule<string>[],
  manualTokens: string[],
  polarity: 'positive' | 'negative',
  now: string,
  keyTransform: (raw: string) => { key: string; label: string }
): ScoredPreferenceRule<string>[] {
  // Keep non-manual (feedback / accumulated) rules intact unless overridden manually
  const nonManual = existing.filter((r) => r.origin !== 'manual');
  // Keep explicit_prohibition manual rules even if not in the comma-separated StylePreferences input
  const existingManualExplicitProhibitions = existing.filter(
    (r) => r.origin === 'manual' && r.level === 'explicit_prohibition'
  );

  const manualMap = new Map<string, ScoredPreferenceRule<string>>();
  for (const r of existingManualExplicitProhibitions) {
    manualMap.set(r.key, r);
  }

  for (const raw of manualTokens) {
    const clean = String(raw || '').trim();
    if (!clean) continue;
    const { key, label } = keyTransform(clean);
    if (!key) continue;
    const prev = existing.find((r) => r.key === key && r.origin === 'manual');
    manualMap.set(key, {
      key,
      label,
      polarity,
      level: prev?.level === 'explicit_prohibition' ? 'explicit_prohibition' : 'strong_preference',
      origin: 'manual',
      weight: prev?.level === 'explicit_prohibition' ? 1 : 0.85,
      confidence: 1,
      evidenceCount: Math.max(1, prev?.evidenceCount || 1),
      updatedAt: now,
    });
  }

  const combined = [...manualMap.values()];
  for (const r of nonManual) {
    if (!manualMap.has(r.key)) {
      combined.push(r);
    }
  }
  return combined;
}

/**
 * Synchronizes manual StylePreferences fields into PersonalPreferencesProfile without
 * inventing unexpressed preferences (and ignores unedited legacy seed defaults).
 */
export function syncManualStylePreferencesIntoProfile(
  stylePrefs: Partial<StylePreferences> | null | undefined,
  existingProfile?: PersonalPreferencesProfile | null,
  options: { isExplicitUserSave?: boolean } = {}
): PersonalPreferencesProfile {
  const base = existingProfile
    ? cloneProfile(existingProfile)
    : createEmptyPersonalPreferencesProfile();

  if (!stylePrefs) return base;
  const now = new Date().toISOString();
  const isExplicit = Boolean(options.isExplicitUserSave);

  const favColorsRaw = Array.isArray(stylePrefs.favoriteColors) ? stylePrefs.favoriteColors : [];
  const favColorsToSync =
    !isExplicit &&
    base.colors.preferredColors.filter((r) => r.origin === 'manual').length === 0 &&
    isExactLegacySeedList(favColorsRaw, LEGACY_SEED_FAVORITE_COLORS)
      ? []
      : favColorsRaw;

  const avoidedColorsRaw = Array.isArray(stylePrefs.avoidedColors) ? stylePrefs.avoidedColors : [];
  const preferredGarmentsRaw = Array.isArray(stylePrefs.preferredGarments)
    ? stylePrefs.preferredGarments
    : [];
  const silhouettesRaw = Array.isArray(stylePrefs.preferredSilhouettes)
    ? stylePrefs.preferredSilhouettes
    : [];
  const silhouettesToSync =
    !isExplicit &&
    base.garmentsAndSilhouettes.preferredSilhouettes.filter((r) => r.origin === 'manual').length ===
      0 &&
    isExactLegacySeedList(silhouettesRaw, LEGACY_SEED_SILHOUETTES)
      ? []
      : silhouettesRaw;

  const manualStylesRaw: string[] = [];
  if (
    typeof stylePrefs.predominantStyle === 'string' &&
    stylePrefs.predominantStyle.trim() &&
    (isExplicit ||
      base.styleAndOccasion.preferredStyles.filter((r) => r.origin === 'manual').length > 0 ||
      normalizePrefText(stylePrefs.predominantStyle) !== normalizePrefText(LEGACY_SEED_STYLE))
  ) {
    manualStylesRaw.push(stylePrefs.predominantStyle.trim());
  }
  if (Array.isArray(stylePrefs.exploreStyles)) {
    for (const s of stylePrefs.exploreStyles) {
      if (s && s.trim() && !manualStylesRaw.some((m) => normalizePrefText(m) === normalizePrefText(s))) {
        manualStylesRaw.push(s.trim());
      }
    }
  }

  if (isExplicit || favColorsToSync.length > 0) {
    base.colors.preferredColors = mergeManualRuleList(
      base.colors.preferredColors,
      favColorsToSync,
      'positive',
      now,
      (raw) => {
        const c = canonicalizeColorKey(raw);
        return { key: c.key, label: raw.trim() };
      }
    );
  }

  if (isExplicit || avoidedColorsRaw.length > 0) {
    base.colors.dislikedColors = mergeManualRuleList(
      base.colors.dislikedColors,
      avoidedColorsRaw,
      'negative',
      now,
      (raw) => {
        const c = canonicalizeColorKey(raw);
        return { key: c.key, label: raw.trim() };
      }
    );
  }

  if (isExplicit || preferredGarmentsRaw.length > 0) {
    base.garmentsAndSilhouettes.preferredGarmentTypes = mergeManualRuleList(
      base.garmentsAndSilhouettes.preferredGarmentTypes,
      preferredGarmentsRaw,
      'positive',
      now,
      (raw) => ({ key: normalizePrefText(raw), label: raw.trim() })
    );
  }

  if (isExplicit || silhouettesToSync.length > 0) {
    base.garmentsAndSilhouettes.preferredSilhouettes = mergeManualRuleList(
      base.garmentsAndSilhouettes.preferredSilhouettes,
      silhouettesToSync,
      'positive',
      now,
      (raw) => ({ key: normalizePrefText(raw), label: raw.trim() })
    );
  }

  if (isExplicit || manualStylesRaw.length > 0) {
    base.styleAndOccasion.preferredStyles = mergeManualRuleList(
      base.styleAndOccasion.preferredStyles,
      manualStylesRaw,
      'positive',
      now,
      (raw) => ({ key: normalizePrefText(raw), label: raw.trim() })
    );
  }

  base.updatedAt = now;
  return base;
}

export function cloneProfile(p: PersonalPreferencesProfile): PersonalPreferencesProfile {
  return {
    version: p.version || 2,
    updatedAt: p.updatedAt || new Date().toISOString(),
    colors: {
      preferredColors: [...(p.colors?.preferredColors || [])],
      dislikedColors: [...(p.colors?.dislikedColors || [])],
      colorPairRules: [...(p.colors?.colorPairRules || [])],
      temperaturePref: p.colors?.temperaturePref || 'any',
      contrastPref: p.colors?.contrastPref || 'any',
      monochromeVsMulticolor: p.colors?.monochromeVsMulticolor || 'any',
      saturationPref: p.colors?.saturationPref || 'any',
      luminosityPref: p.colors?.luminosityPref || 'any',
      patternPref: p.colors?.patternPref || 'any',
    },
    garmentsAndSilhouettes: {
      preferredGarmentTypes: [...(p.garmentsAndSilhouettes?.preferredGarmentTypes || [])],
      dislikedGarmentTypes: [...(p.garmentsAndSilhouettes?.dislikedGarmentTypes || [])],
      dislikedGarmentIds: [...(p.garmentsAndSilhouettes?.dislikedGarmentIds || [])],
      preferredSilhouettes: [...(p.garmentsAndSilhouettes?.preferredSilhouettes || [])],
      dislikedSilhouettes: [...(p.garmentsAndSilhouettes?.dislikedSilhouettes || [])],
      preferredProportions: [...(p.garmentsAndSilhouettes?.preferredProportions || [])],
      preferredCategoryPairings: [...(p.garmentsAndSilhouettes?.preferredCategoryPairings || [])],
      rejectedCategoryPairings: [...(p.garmentsAndSilhouettes?.rejectedCategoryPairings || [])],
      rejectedGarmentPairings: [...(p.garmentsAndSilhouettes?.rejectedGarmentPairings || [])],
    },
    styleAndOccasion: {
      preferredStyles: [...(p.styleAndOccasion?.preferredStyles || [])],
      avoidedStyles: [...(p.styleAndOccasion?.avoidedStyles || [])],
      usualFormality: [...(p.styleAndOccasion?.usualFormality || [])],
      occasionPreferences: { ...(p.styleAndOccasion?.occasionPreferences || {}) },
    },
    scoringWeights: {
      ...DEFAULT_RECOMMENDATION_WEIGHTS,
      ...(p.scoringWeights || {}),
    },
    compatibilityMatrix: (p.compatibilityMatrix || []).map((rule) => ({
      ...rule,
      conditions: rule.conditions ? { ...rule.conditions } : undefined,
    })),
    silhouettePrefs: {
      cutRatings: { ...(p.silhouettePrefs?.cutRatings || {}) },
      volumePairRules: [...(p.silhouettePrefs?.volumePairRules || [])],
      fitNote: p.silhouettePrefs?.fitNote || '',
    },
    fabricPrefs: {
      textureRatings: { ...(p.fabricPrefs?.textureRatings || {}) },
      materialNotes: p.fabricPrefs?.materialNotes || '',
    },
    layeringPrefs: {
      layerPreference: p.layeringPrefs?.layerPreference || 'any',
      comboStyleRatings: { ...(p.layeringPrefs?.comboStyleRatings || {}) },
      allowSocksOverTights:
        p.layeringPrefs?.allowSocksOverTights !== undefined
          ? p.layeringPrefs.allowSocksOverTights
          : true,
    },
    quizState: p.quizState
      ? {
          completedSteps: [...(p.quizState.completedSteps || [])],
          skippedSteps: [...(p.quizState.skippedSteps || [])],
          currentStepIndex: p.quizState.currentStepIndex || 0,
          moodboardIds: [...(p.quizState.moodboardIds || [])],
          completedAt: p.quizState.completedAt,
          updatedAt: p.quizState.updatedAt,
        }
      : {
          completedSteps: [],
          skippedSteps: [],
          currentStepIndex: 0,
          moodboardIds: [],
        },
    manualRatings: { ...(p.manualRatings || {}) },
    ...(Array.isArray(p.customStyles) ? { customStyles: [...p.customStyles] } : {}),
  };
}

// --- Personal Color Compatibility Matrix ---

export interface EvaluatedColorPair {
  pairKey: string;
  colorALabel: string;
  colorBLabel: string;
  state: ColorCompatibilityState;
  origin?: PreferenceOrigin;
  level?: PreferenceLevel;
  scoreDelta: number;
}

export interface PersonalColorEvaluationResult {
  score0to100: number;
  hasExplicitProhibition: boolean;
  prohibitionReasons: string[];
  pairEvaluations: EvaluatedColorPair[];
  appliedNotes: string[];
  penaltyNotes: string[];
}

function findMatchingColorRule(
  traits: ColorTraits,
  rules: ScoredPreferenceRule<string>[]
): ScoredPreferenceRule<string> | undefined {
  if (!rules || rules.length === 0) return undefined;
  const broad = getBroadColorFamilyKey(traits.displayLabel);
  // Exact match first, manual priority first
  const exact = rules
    .filter((r) => {
      const rk = canonicalizeColorKey(r.key).key;
      return rk === traits.colorKey;
    })
    .sort((a, b) => (a.origin === 'manual' ? -1 : 1) - (b.origin === 'manual' ? -1 : 1))[0];
  if (exact) return exact;

  // Broad family match ONLY if the rule itself is a generic family rule (e.g. "marro", "verd")
  return rules
    .filter((r) => {
      const rk = canonicalizeColorKey(r.key).key;
      const rBroad = getBroadColorFamilyKey(r.key);
      return rk === rBroad && rBroad === broad;
    })
    .sort((a, b) => (a.origin === 'manual' ? -1 : 1) - (b.origin === 'manual' ? -1 : 1))[0];
}

function findMatchingColorPairRule(
  tA: ColorTraits,
  tB: ColorTraits,
  rules: ColorPairRule[]
): ColorPairRule | undefined {
  if (!rules || rules.length === 0) return undefined;
  const exactPair = makeCanonicalColorPairKey(tA.displayLabel, tB.displayLabel);
  const broadPair = makeBroadColorPairKey(tA.displayLabel, tB.displayLabel);

  // Manual rules always prevail over inferred ones
  const sorted = [...rules].sort((a, b) => {
    if (a.origin === 'manual' && b.origin !== 'manual') return -1;
    if (b.origin === 'manual' && a.origin !== 'manual') return 1;
    if (a.level === 'explicit_prohibition' && b.level !== 'explicit_prohibition') return -1;
    if (b.level === 'explicit_prohibition' && a.level !== 'explicit_prohibition') return 1;
    return b.confidence - a.confidence;
  });

  const exactMatch = sorted.find((r) => r.pairKey === exactPair);
  if (exactMatch) return exactMatch;

  // Match broad family pair if the stored rule is specified in broad terms (e.g. "marro|verd")
  return sorted.find((r) => {
    const rBroad = makeBroadColorPairKey(r.colorA, r.colorB);
    return r.pairKey === rBroad && rBroad === broadPair;
  });
}

function getEffectiveColorRulePriorityWeight(rule: ScoredPreferenceRule<string>): number {
  const originMult =
    rule.origin === 'manual'
      ? 1.0
      : rule.origin === 'outfit_feedback'
      ? 0.72
      : 0.65;
  const levelMult =
    rule.level === 'explicit_prohibition'
      ? 1.5
      : rule.level === 'strong_preference'
      ? 1.0
      : 0.5;
  return rule.weight * Math.max(0.25, rule.confidence) * originMult * levelMult;
}

/**
 * Personal Color Compatibility Matrix:
 * Evaluates primary colors, undertones, temperature, saturation, luminosity contrast,
 * monochrome vs multicolor, patterns, and 2+ color combinations against the user's
 * personal preferences profile.
 *
 * CRITICAL INVARIANTS:
 * - Rejecting a color pair (e.g. Verd + Marró) NEVER rejects Verd alone or Marró alone.
 * - Unknown pairs stay neutral_unknown (score impact = 0).
 * - Explicit prohibitions flag `hasExplicitProhibition = true` for Phase A elimination.
 */
export function evaluatePersonalColorCompatibility(
  items: Array<ColorFeatureGarment | null | undefined>,
  profile?: PersonalPreferencesProfile | null,
  learnedColorPairScores?: {
    avoidedColorPairs?: Map<string, number>;
    preferredColorPairs?: Map<string, number>;
  } | null
): PersonalColorEvaluationResult {
  const valid = items.filter((g): g is ColorFeatureGarment => Boolean(g));
  if (valid.length === 0) {
    return {
      score0to100: 50,
      hasExplicitProhibition: false,
      prohibitionReasons: [],
      pairEvaluations: [],
      appliedNotes: [],
      penaltyNotes: [],
    };
  }

  const traitsList = valid.map((g) => ({ item: g, traits: extractColorTraits(g) }));
  const appliedNotes: string[] = [];
  const penaltyNotes: string[] = [];
  const prohibitionReasons: string[] = [];
  const pairEvaluations: EvaluatedColorPair[] = [];
  let hasExplicitProhibition = false;

  // Baseline neutral score: unknown combinations stay neutral (55/100)
  let delta = 0;

  // 1. Individual color rules (strictly separate from pair rules)
  if (profile) {
    const seenCheckedColor = new Set<string>();
    for (const { traits } of traitsList) {
      if (seenCheckedColor.has(traits.colorKey)) continue;
      seenCheckedColor.add(traits.colorKey);

      const dislikeRule = findMatchingColorRule(traits, profile.colors.dislikedColors);
      if (dislikeRule) {
        if (dislikeRule.level === 'explicit_prohibition') {
          hasExplicitProhibition = true;
          prohibitionReasons.push(`Color prohibit explícitament: ${traits.displayLabel}`);
        } else {
          const pen = Math.round(getEffectiveColorRulePriorityWeight(dislikeRule) * 26);
          delta -= pen;
          penaltyNotes.push(`Color poc preferit (${traits.displayLabel}): -${pen}`);
        }
        continue;
      }

      const prefRule = findMatchingColorRule(traits, profile.colors.preferredColors);
      if (prefRule) {
        const boost = Math.round(getEffectiveColorRulePriorityWeight(prefRule) * 14);
        delta += boost;
        appliedNotes.push(`Color preferit (${traits.displayLabel}): +${boost}`);
      }
    }
  }

  // 2. Pairwise Color Compatibility Matrix (2+ colors)
  const evaluatedPairKeys = new Set<string>();
  for (let i = 0; i < traitsList.length; i++) {
    for (let j = i + 1; j < traitsList.length; j++) {
      const a = traitsList[i].traits;
      const b = traitsList[j].traits;
      if (a.colorKey === b.colorKey) continue;

      const pairKey = makeCanonicalColorPairKey(a.displayLabel, b.displayLabel);
      if (evaluatedPairKeys.has(pairKey)) continue;
      evaluatedPairKeys.add(pairKey);

      const rule = profile
        ? findMatchingColorPairRule(a, b, profile.colors.colorPairRules)
        : undefined;

      if (rule) {
        let pairDelta = 0;
        const originFactor = rule.origin === 'manual' ? 1.0 : 0.78;
        const confFactor = Math.max(0.3, rule.confidence);

        if (
          rule.state === 'explicitly_prohibited' ||
          rule.level === 'explicit_prohibition'
        ) {
          hasExplicitProhibition = true;
          prohibitionReasons.push(
            `Combinació cromàtica prohibida: ${a.displayLabel} + ${b.displayLabel}`
          );
          pairDelta = -100;
        } else if (rule.state === 'rejected') {
          pairDelta = -Math.round(28 * originFactor * confFactor);
          penaltyNotes.push(`Combinació rebutjada (${a.displayLabel} + ${b.displayLabel}): ${pairDelta}`);
        } else if (rule.state === 'low_preference') {
          pairDelta = -Math.round(14 * originFactor * confFactor);
          penaltyNotes.push(`Combinació poc preferida (${a.displayLabel} + ${b.displayLabel}): ${pairDelta}`);
        } else if (rule.state === 'preferred') {
          pairDelta = Math.round(18 * originFactor * confFactor);
          appliedNotes.push(`Combinació cromàtica preferida (${a.displayLabel} + ${b.displayLabel}): +${pairDelta}`);
        } else if (rule.state === 'accepted') {
          pairDelta = Math.round(9 * originFactor * confFactor);
          appliedNotes.push(`Combinació cromàtica acceptada (${a.displayLabel} + ${b.displayLabel}): +${pairDelta}`);
        }

        delta += pairDelta;
        pairEvaluations.push({
          pairKey,
          colorALabel: a.displayLabel,
          colorBLabel: b.displayLabel,
          state: rule.state,
          origin: rule.origin,
          level: rule.level,
          scoreDelta: pairDelta,
        });
      } else {
        // Fallback check on legacy tone-key map ONLY if not already in profile.colors.colorPairRules
        let legacyDelta = 0;
        if (learnedColorPairScores) {
          const famA = `${a.family}:${a.colorKey}`;
          const famB = `${b.family}:${b.colorKey}`;
          const legacyKey = makeSortedPairId(famA, famB);
          const avoidLegacy = learnedColorPairScores.avoidedColorPairs?.get(legacyKey) || 0;
          const prefLegacy = learnedColorPairScores.preferredColorPairs?.get(legacyKey) || 0;
          if (avoidLegacy > 0) legacyDelta -= Math.min(20, avoidLegacy * 0.35);
          if (prefLegacy > 0) legacyDelta += Math.min(12, prefLegacy * 0.7);
        }
        delta += legacyDelta;
        pairEvaluations.push({
          pairKey,
          colorALabel: a.displayLabel,
          colorBLabel: b.displayLabel,
          state:
            legacyDelta < -5
              ? 'low_preference'
              : legacyDelta > 4
              ? 'accepted'
              : 'neutral_unknown',
          scoreDelta: legacyDelta,
        });
      }
    }
  }

  // 3. Temperature, saturation, luminosity, contrast, monochrome vs multicolor & pattern preferences
  if (profile) {
    const coreTraits = traitsList
      .filter((t) => t.item.category !== 'accessories')
      .map((t) => t.traits);
    const activeTraits = coreTraits.length > 0 ? coreTraits : traitsList.map((t) => t.traits);

    // Temperature preference
    if (profile.colors.temperaturePref !== 'any') {
      const targetTemp = profile.colors.temperaturePref;
      if (targetTemp === 'neutral') {
        const neutralRatio =
          activeTraits.filter((t) => t.isNeutral || t.temperature === 'neutral').length /
          activeTraits.length;
        if (neutralRatio >= 0.65) {
          delta += 8;
          appliedNotes.push('Neutres dominants alineats (+8)');
        } else if (neutralRatio === 0) {
          delta -= 8;
          penaltyNotes.push('Pocs neutres per a preferència neutra dominant (-8)');
        }
      } else {
        const nonNeutralTemps = activeTraits.filter((t) => t.temperature !== 'neutral');
        if (nonNeutralTemps.length > 0) {
          const matchRatio =
            nonNeutralTemps.filter((t) => t.temperature === targetTemp).length /
            nonNeutralTemps.length;
          if (matchRatio >= 0.65) {
            delta += 8;
            appliedNotes.push(`Temperatura ${targetTemp} alineada (+8)`);
          } else if (matchRatio === 0) {
            delta -= 8;
            penaltyNotes.push(`Temperatura allunyada de preferència ${targetTemp} (-8)`);
          }
        }
      }
    }

    // Contrast preference (luminosity spread across main garments)
    if (profile.colors.contrastPref !== 'any' && activeTraits.length >= 2) {
      const lumVals = activeTraits.map((t) => t.luminosityValue);
      const spread = Math.max(...lumVals) - Math.min(...lumVals);
      if (profile.colors.contrastPref === 'soft') {
        if (spread <= 0.38) {
          delta += 7;
          appliedNotes.push('Contrast suau alineat (+7)');
        } else if (spread >= 0.72) {
          delta -= 7;
          penaltyNotes.push('Contrast massa marcat per a preferència suau (-7)');
        }
      } else if (profile.colors.contrastPref === 'bold') {
        if (spread >= 0.58) {
          delta += 7;
          appliedNotes.push('Contrast marcat alineat (+7)');
        } else if (spread <= 0.25) {
          delta -= 6;
          penaltyNotes.push('Contrast massa baix per a preferència marcada (-6)');
        }
      } else if (profile.colors.contrastPref === 'medium') {
        if (spread > 0.25 && spread < 0.72) {
          delta += 5;
        }
      }
    }

    // Saturation & Luminosity preferences
    if (profile.colors.saturationPref !== 'any') {
      const satMatches = activeTraits.filter(
        (t) => t.saturation === profile.colors.saturationPref
      ).length;
      if (satMatches / activeTraits.length >= 0.6) delta += 5;
    }
    if (profile.colors.luminosityPref !== 'any') {
      const lumMatches = activeTraits.filter(
        (t) => t.luminosity === profile.colors.luminosityPref
      ).length;
      if (lumMatches / activeTraits.length >= 0.6) delta += 5;
    }

    // Monochrome vs Multicolor preference
    if (profile.colors.monochromeVsMulticolor !== 'any' && activeTraits.length >= 2) {
      const distinctFamilies = new Set(activeTraits.map((t) => t.family));
      const chromaticFamilies = new Set(
        activeTraits.filter((t) => !t.isNeutral).map((t) => t.family)
      );
      if (profile.colors.monochromeVsMulticolor === 'monochrome') {
        if (distinctFamilies.size === 1 || chromaticFamilies.size <= 1) {
          delta += 8;
          appliedNotes.push('Estètica monocromàtica / tonal (+8)');
        } else if (chromaticFamilies.size >= 2) {
          delta -= 8;
        }
      } else if (profile.colors.monochromeVsMulticolor === 'balanced') {
        if (distinctFamilies.size >= 2 && distinctFamilies.size <= 3) {
          delta += 5;
          appliedNotes.push('Equilibri de 2-3 tons alineat (+5)');
        }
      } else if (profile.colors.monochromeVsMulticolor === 'multicolor') {
        if (chromaticFamilies.size >= 2 || distinctFamilies.size >= 3) {
          delta += 8;
          appliedNotes.push('Combinació multicolor preferida (+8)');
        } else if (distinctFamilies.size === 1) {
          delta -= 5;
        }
      }
    }

    // Pattern preference
    const patternedCount = activeTraits.filter((t) => t.isPatterned).length;
    if (profile.colors.patternPref === 'plain_dominant') {
      if (patternedCount === 0) delta += 6;
      else if (patternedCount >= 2) delta -= 12;
    } else if (profile.colors.patternPref === 'patterned_friendly') {
      if (patternedCount === 1) delta += 7;
    } else if (profile.colors.patternPref === 'balanced') {
      if (patternedCount <= 1) delta += 4;
    }
  }

  // Undertone consistency subtle nudge (max +/- 5 so personal rules always dominate)
  const warmCount = traitsList.filter((t) => t.traits.undertone === 'warm').length;
  const coolCount = traitsList.filter((t) => t.traits.undertone === 'cool').length;
  if (warmCount >= 2 && coolCount === 0) delta += 4;
  else if (coolCount >= 2 && warmCount === 0) delta += 4;

  const score0to100 = Math.max(0, Math.min(100, Math.round(55 + delta)));
  return {
    score0to100,
    hasExplicitProhibition,
    prohibitionReasons,
    pairEvaluations,
    appliedNotes,
    penaltyNotes,
  };
}

// --- Progressive Feedback Learning (Dislike & Positive Ratings) ---

function upsertNegativeRule(
  list: ScoredPreferenceRule<string>[],
  key: string,
  label: string,
  baseIncrementWeight: number,
  origin: PreferenceOrigin,
  now: string
): ScoredPreferenceRule<string>[] {
  if (!key) return list;
  const idx = list.findIndex((r) => r.key === key);
  if (idx >= 0) {
    const existing = list[idx];
    // Manual preferences ALWAYS prevail over feedback-inferred ones
    if (existing.origin === 'manual') return list;
    const nextEvidence = existing.evidenceCount + 1;
    const nextConfidence = Math.min(0.95, 0.35 + (nextEvidence - 1) * 0.25);
    const nextLevel: PreferenceLevel =
      nextEvidence >= 2 ? 'strong_preference' : 'exploratory';
    const nextWeight = Math.min(0.95, existing.weight + baseIncrementWeight);
    const copy = [...list];
    copy[idx] = {
      ...existing,
      polarity: 'negative',
      level: nextLevel,
      origin: nextEvidence >= 2 ? 'accumulated_learning' : origin,
      weight: nextWeight,
      confidence: nextConfidence,
      evidenceCount: nextEvidence,
      updatedAt: now,
    };
    return copy;
  }

  // First negative observation is NEVER a permanent prohibition — exploratory only!
  return [
    ...list,
    {
      key,
      label,
      polarity: 'negative',
      level: 'exploratory',
      origin,
      weight: Math.min(0.42, baseIncrementWeight),
      confidence: 0.35,
      evidenceCount: 1,
      updatedAt: now,
    },
  ];
}

function upsertPositiveRule(
  list: ScoredPreferenceRule<string>[],
  key: string,
  label: string,
  weightDelta: number,
  origin: PreferenceOrigin,
  now: string
): ScoredPreferenceRule<string>[] {
  if (!key) return list;
  const idx = list.findIndex((r) => r.key === key);
  if (idx >= 0) {
    const existing = list[idx];
    if (existing.origin === 'manual' || existing.level === 'explicit_prohibition') {
      return list;
    }
    if (existing.polarity === 'negative' && existing.level === 'strong_preference') {
      // Gently reduce confidence if user later likes it, without erasing strong negative outright
      return list;
    }
    const nextEvidence = existing.evidenceCount + 1;
    const copy = [...list];
    copy[idx] = {
      ...existing,
      polarity: 'positive',
      level: nextEvidence >= 2 ? 'strong_preference' : 'exploratory',
      origin: nextEvidence >= 2 ? 'accumulated_learning' : origin,
      weight: Math.min(0.9, existing.weight + weightDelta),
      confidence: Math.min(0.95, 0.35 + (nextEvidence - 1) * 0.22),
      evidenceCount: nextEvidence,
      updatedAt: now,
    };
    return copy;
  }

  return [
    ...list,
    {
      key,
      label,
      polarity: 'positive',
      level: 'exploratory',
      origin,
      weight: Math.min(0.45, weightDelta),
      confidence: 0.35,
      evidenceCount: 1,
      updatedAt: now,
    },
  ];
}

function upsertColorPairFeedback(
  rules: ColorPairRule[],
  colorA: string,
  colorB: string,
  kind: 'positive' | 'negative',
  origin: PreferenceOrigin,
  now: string
): ColorPairRule[] {
  const canonA = canonicalizeColorKey(colorA);
  const canonB = canonicalizeColorKey(colorB);
  if (canonA.key === canonB.key) return rules;
  const pairKey = makeCanonicalColorPairKey(colorA, colorB);
  const [sortedA, sortedB] =
    canonA.key <= canonB.key ? [canonA.label, canonB.label] : [canonB.label, canonA.label];

  const idx = rules.findIndex((r) => r.pairKey === pairKey);
  if (idx >= 0) {
    const existing = rules[idx];
    // Explicit manual rule ALWAYS prevails!
    if (existing.origin === 'manual') return rules;
    if (existing.level === 'explicit_prohibition' || existing.state === 'explicitly_prohibited') {
      return rules;
    }

    const pos = (existing.positiveCount || 0) + (kind === 'positive' ? 1 : 0);
    const neg = (existing.negativeCount || 0) + (kind === 'negative' ? 1 : 0);
    const total = pos + neg;
    const net = pos - neg;

    let nextState: ColorCompatibilityState = 'neutral_unknown';
    let nextLevel: PreferenceLevel = 'exploratory';
    if (neg >= 2 && net <= -2) {
      nextState = 'rejected';
      nextLevel = 'strong_preference';
    } else if (net === -1 || (neg === 1 && pos === 0)) {
      nextState = 'low_preference';
      nextLevel = 'exploratory';
    } else if (pos >= 2 && net >= 2) {
      nextState = 'preferred';
      nextLevel = 'strong_preference';
    } else if (net >= 1) {
      nextState = 'accepted';
      nextLevel = 'exploratory';
    }

    const copy = [...rules];
    copy[idx] = {
      ...existing,
      state: nextState,
      level: nextLevel,
      origin: total >= 2 ? 'accumulated_learning' : origin,
      confidence: Math.min(0.95, 0.35 + (Math.max(pos, neg) - 1) * 0.25),
      evidenceCount: total,
      positiveCount: pos,
      negativeCount: neg,
      updatedAt: now,
    };
    return copy;
  }

  return [
    ...rules,
    {
      pairKey,
      colorA: sortedA,
      colorB: sortedB,
      state: kind === 'negative' ? 'low_preference' : 'accepted',
      level: 'exploratory',
      origin,
      confidence: 0.35,
      evidenceCount: 1,
      positiveCount: kind === 'positive' ? 1 : 0,
      negativeCount: kind === 'negative' ? 1 : 0,
      updatedAt: now,
    },
  ];
}

export interface DislikeLearningInput {
  reasons?: DislikeReasonCode[] | string[];
  items: ColorFeatureGarment[];
  problematicGarmentIds?: string[];
  occasion?: OccasionKey | string;
  style?: string;
}

/**
 * Updates ONLY the targeted dimension(s) expressed by the rejection reason.
 * - Never punishes all pieces of an outfit indiscriminately.
 * - Never converts a single negative rating into a permanent prohibition.
 * - Manual rules always prevail over learned rules.
 */
export function applyDislikeLearningToProfile(
  profile: PersonalPreferencesProfile,
  input: DislikeLearningInput
): PersonalPreferencesProfile {
  const next = cloneProfile(profile);
  const now = new Date().toISOString();
  const reasons = (input.reasons || []) as string[];
  const items = input.items || [];
  const coreItems = items.filter((g) => g.category !== 'accessories');
  const probIds = (input.problematicGarmentIds || []).filter(Boolean);
  const focusItems =
    probIds.length > 0
      ? items.filter((g) => probIds.includes(g.id))
      : coreItems.length > 0
      ? coreItems
      : items;

  // 1. Color combination rejection -> ONLY updates colorPairRules (NEVER dislikes individual colors!)
  if (reasons.includes('color_clash')) {
    const comparePool = items.filter(
      (g) => g.subcategory !== 'jewellery' && g.subcategory !== 'socks'
    );
    const seenPairs = new Set<string>();
    for (const a of focusItems) {
      const colA = a.primaryColor || a.color || '';
      if (!colA) continue;
      const partners = probIds.length === 1 ? comparePool : focusItems;
      for (const b of partners) {
        if (a.id === b.id) continue;
        const colB = b.primaryColor || b.color || '';
        if (!colB) continue;
        const pk = makeCanonicalColorPairKey(colA, colB);
        if (seenPairs.has(pk)) continue;
        seenPairs.add(pk);
        next.colors.colorPairRules = upsertColorPairFeedback(
          next.colors.colorPairRules,
          colA,
          colB,
          'negative',
          'outfit_feedback',
          now
        );
      }
    }
  }

  // 2. Specific piece rejection -> ONLY penalizes selected problematicGarmentIds (not entire outfit!)
  if (reasons.includes('specific_piece_avoid')) {
    if (probIds.length > 0) {
      for (const gid of probIds) {
        const garment = items.find((g) => g.id === gid);
        next.garmentsAndSilhouettes.dislikedGarmentIds = upsertNegativeRule(
          next.garmentsAndSilhouettes.dislikedGarmentIds,
          gid,
          garment?.name || gid,
          0.32,
          'outfit_feedback',
          now
        );
      }
    }
  }

  // 3. Garment pair rejection -> updates rejectedGarmentPairings (not individual items globally)
  if (reasons.includes('garment_pair_avoid')) {
    if (probIds.length >= 2) {
      for (let i = 0; i < probIds.length; i++) {
        for (let j = i + 1; j < probIds.length; j++) {
          const pk = makeSortedPairId(probIds[i], probIds[j]);
          const nameA = items.find((g) => g.id === probIds[i])?.name || probIds[i];
          const nameB = items.find((g) => g.id === probIds[j])?.name || probIds[j];
          next.garmentsAndSilhouettes.rejectedGarmentPairings = upsertNegativeRule(
            next.garmentsAndSilhouettes.rejectedGarmentPairings,
            pk,
            `${nameA} + ${nameB}`,
            0.35,
            'outfit_feedback',
            now
          );
        }
      }
    } else if (probIds.length === 1) {
      const target = items.find((g) => g.id === probIds[0]);
      if (target) {
        for (const other of coreItems) {
          if (other.id === target.id) continue;
          const pk = makeSortedPairId(target.id, other.id);
          next.garmentsAndSilhouettes.rejectedGarmentPairings = upsertNegativeRule(
            next.garmentsAndSilhouettes.rejectedGarmentPairings,
            pk,
            `${target.name || target.id} + ${other.name || other.id}`,
            0.25,
            'outfit_feedback',
            now
          );
        }
      }
    } else if (coreItems.length >= 2) {
      const topOrOnePiece = coreItems.find(
        (g) => g.category === 'tops' || g.category === 'one_piece'
      );
      const partner = coreItems.find(
        (g) => g.category === 'bottoms' || g.category === 'outerwear'
      );
      if (topOrOnePiece && partner) {
        const pk = makeSortedPairId(topOrOnePiece.id, partner.id);
        next.garmentsAndSilhouettes.rejectedGarmentPairings = upsertNegativeRule(
          next.garmentsAndSilhouettes.rejectedGarmentPairings,
          pk,
          `${topOrOnePiece.name || topOrOnePiece.id} + ${partner.name || partner.id}`,
          0.25,
          'outfit_feedback',
          now
        );
      }
    }
  }

  // 4. Silhouette / proportion rejection
  if (reasons.includes('proportion_silhouette')) {
    const subcats = Array.from(
      new Set(focusItems.map((g) => g.subcategory).filter((s): s is string => Boolean(s)))
    );
    for (let i = 0; i < subcats.length; i++) {
      for (let j = i + 1; j < subcats.length; j++) {
        const pair = makeSortedPairId(subcats[i], subcats[j]);
        next.garmentsAndSilhouettes.rejectedCategoryPairings = upsertNegativeRule(
          next.garmentsAndSilhouettes.rejectedCategoryPairings,
          pair,
          `${subcats[i]} + ${subcats[j]}`,
          0.28,
          'outfit_feedback',
          now
        );
      }
    }
  }

  // 5. Style mismatch
  if (reasons.includes('style_mismatch') && input.style) {
    const normStyle = normalizePrefText(input.style);
    if (normStyle) {
      next.styleAndOccasion.avoidedStyles = upsertNegativeRule(
        next.styleAndOccasion.avoidedStyles,
        normStyle,
        input.style.trim(),
        0.28,
        'outfit_feedback',
        now
      );
    }
    if (input.occasion) {
      const occ = input.occasion as OccasionKey;
      const prevOcc = next.styleAndOccasion.occasionPreferences[occ] || {
        occasion: occ,
        preferredStyles: [],
        avoidedStyles: [],
        preferredFormalities: [],
        avoidedGarmentTypes: [],
        origin: 'outfit_feedback' as PreferenceOrigin,
        updatedAt: now,
      };
      if (prevOcc.origin !== 'manual' && !prevOcc.avoidedStyles.includes(input.style)) {
        next.styleAndOccasion.occasionPreferences[occ] = {
          ...prevOcc,
          avoidedStyles: [...prevOcc.avoidedStyles, input.style].slice(0, 10),
          updatedAt: now,
        };
      }
    }
  }

  // 6. Formality mismatch
  if (reasons.includes('formality_mismatch') && input.occasion && focusItems.length > 0) {
    const occ = input.occasion as OccasionKey;
    const prevOcc: OccasionPreferenceRule = next.styleAndOccasion.occasionPreferences[occ] || {
      occasion: occ,
      preferredStyles: [],
      avoidedStyles: [],
      preferredFormalities: [],
      avoidedGarmentTypes: [],
      origin: 'outfit_feedback',
      updatedAt: now,
    };
    if (prevOcc.origin !== 'manual' && probIds.length > 0) {
      const typesToAvoid = focusItems
        .map((g) => g.subcategory)
        .filter((s): s is string => Boolean(s));
      next.styleAndOccasion.occasionPreferences[occ] = {
        ...prevOcc,
        avoidedGarmentTypes: Array.from(
          new Set([...prevOcc.avoidedGarmentTypes, ...typesToAvoid])
        ).slice(0, 12),
        updatedAt: now,
      };
    }
  }

  // 7. "No em veig portant aquest conjunt" (not_for_me) -> gentle exploratory signal only on the style or pair, never harsh global ban
  if (reasons.includes('not_for_me')) {
    if (input.style) {
      const normStyle = normalizePrefText(input.style);
      if (normStyle) {
        next.styleAndOccasion.avoidedStyles = upsertNegativeRule(
          next.styleAndOccasion.avoidedStyles,
          normStyle,
          input.style.trim(),
          0.16,
          'outfit_feedback',
          now
        );
      }
    }
  }

  next.updatedAt = now;
  return next;
}

export function applyPositiveFeedbackToProfile(
  profile: PersonalPreferencesProfile,
  input: {
    items: ColorFeatureGarment[];
    style?: string;
    occasion?: OccasionKey | string;
    strength?: 'like' | 'love';
  }
): PersonalPreferencesProfile {
  const next = cloneProfile(profile);
  const now = new Date().toISOString();
  const isLove = input.strength === 'love';
  const weightDelta = isLove ? 0.35 : 0.2;
  const items = (input.items || []).filter((g) => g.category !== 'accessories');

  // 1. Color pairs seen together in a liked/loved outfit
  const seenPairs = new Set<string>();
  for (let i = 0; i < items.length; i++) {
    const cA = items[i].primaryColor || items[i].color || '';
    if (!cA) continue;
    for (let j = i + 1; j < items.length; j++) {
      const cB = items[j].primaryColor || items[j].color || '';
      if (!cB) continue;
      const pk = makeCanonicalColorPairKey(cA, cB);
      if (seenPairs.has(pk)) continue;
      seenPairs.add(pk);
      next.colors.colorPairRules = upsertColorPairFeedback(
        next.colors.colorPairRules,
        cA,
        cB,
        'positive',
        'outfit_feedback',
        now
      );
      if (isLove) {
        // Love counts slightly stronger in evidence accumulation
        next.colors.colorPairRules = upsertColorPairFeedback(
          next.colors.colorPairRules,
          cA,
          cB,
          'positive',
          'accumulated_learning',
          now
        );
      }
    }
  }

  // 2. Style affinity
  if (input.style) {
    const norm = normalizePrefText(input.style);
    if (norm) {
      next.styleAndOccasion.preferredStyles = upsertPositiveRule(
        next.styleAndOccasion.preferredStyles,
        norm,
        input.style.trim(),
        weightDelta,
        'outfit_feedback',
        now
      );
    }
  }

  // 3. Category pairings
  const subcats = Array.from(
    new Set(items.map((g) => g.subcategory).filter((s): s is string => Boolean(s)))
  );
  for (let i = 0; i < subcats.length; i++) {
    for (let j = i + 1; j < subcats.length; j++) {
      const pair = makeSortedPairId(subcats[i], subcats[j]);
      next.garmentsAndSilhouettes.preferredCategoryPairings = upsertPositiveRule(
        next.garmentsAndSilhouettes.preferredCategoryPairings,
        pair,
        `${subcats[i]} + ${subcats[j]}`,
        weightDelta * 0.8,
        'outfit_feedback',
        now
      );
    }
  }

  next.updatedAt = now;
  return next;
}

/**
 * Rebuilds feedback-derived rules cleanly from dislikedRecords + positive outfits while
 * preserving ALL manual rules intact. Useful when user clicks "Oblidar" on a disliked record.
 */
export function rebuildFeedbackRulesPreservingManual(
  currentProfile: PersonalPreferencesProfile,
  dislikedRecords: DislikedProposalRecord[],
  positiveOutfits: Array<{
    items: ColorFeatureGarment[];
    style?: string;
    occasion?: OccasionKey | string;
    strength?: 'like' | 'love';
  }>,
  garments: ColorFeatureGarment[]
): PersonalPreferencesProfile {
  const byId = new Map<string, ColorFeatureGarment>(garments.map((g) => [g.id, g]));
  let working = cloneProfile(currentProfile);

  // Strip non-manual rules so rebuild reflects exact current feedback history
  const keepManual = <T>(arr: ScoredPreferenceRule<T>[]) =>
    arr.filter((r) => r.origin === 'manual');
  working.colors.preferredColors = keepManual(working.colors.preferredColors);
  working.colors.dislikedColors = keepManual(working.colors.dislikedColors);
  working.colors.colorPairRules = working.colors.colorPairRules.filter(
    (r) => r.origin === 'manual'
  );
  working.garmentsAndSilhouettes.preferredGarmentTypes = keepManual(
    working.garmentsAndSilhouettes.preferredGarmentTypes
  );
  working.garmentsAndSilhouettes.dislikedGarmentTypes = keepManual(
    working.garmentsAndSilhouettes.dislikedGarmentTypes
  );
  working.garmentsAndSilhouettes.dislikedGarmentIds = keepManual(
    working.garmentsAndSilhouettes.dislikedGarmentIds
  );
  working.garmentsAndSilhouettes.preferredSilhouettes = keepManual(
    working.garmentsAndSilhouettes.preferredSilhouettes
  );
  working.garmentsAndSilhouettes.dislikedSilhouettes = keepManual(
    working.garmentsAndSilhouettes.dislikedSilhouettes
  );
  working.garmentsAndSilhouettes.preferredCategoryPairings = keepManual(
    working.garmentsAndSilhouettes.preferredCategoryPairings
  );
  working.garmentsAndSilhouettes.rejectedCategoryPairings = keepManual(
    working.garmentsAndSilhouettes.rejectedCategoryPairings
  );
  working.garmentsAndSilhouettes.rejectedGarmentPairings = keepManual(
    working.garmentsAndSilhouettes.rejectedGarmentPairings
  );
  working.styleAndOccasion.preferredStyles = keepManual(working.styleAndOccasion.preferredStyles);
  working.styleAndOccasion.avoidedStyles = keepManual(working.styleAndOccasion.avoidedStyles);

  for (const pos of positiveOutfits) {
    working = applyPositiveFeedbackToProfile(working, pos);
  }

  for (const rec of dislikedRecords) {
    const items = (rec.itemIds || [])
      .map((id) => byId.get(id))
      .filter((g): g is ColorFeatureGarment => Boolean(g));
    const repeatCount = Math.max(1, rec.rejectionCount || 1);
    for (let c = 0; c < repeatCount; c++) {
      working = applyDislikeLearningToProfile(working, {
        reasons: rec.reasons,
        items,
        problematicGarmentIds: rec.problematicGarmentIds,
        occasion: rec.occasion,
        style: rec.style,
      });
    }
  }

  return working;
}

// --- 3-Level Visual Preference Options, Compatibility Matrix & Hierarchy ---

export interface PreferenceScaleOptionMeta {
  value: PreferenceScale6;
  labelCa: string;
  shortLabelCa: string;
  scoreDelta: number;
  isProhibited: boolean;
  toneClass: string;
}

export const PREFERENCE_SCALE_OPTIONS: PreferenceScaleOptionMeta[] = [
  {
    value: 'love',
    labelCa: "M'encanta",
    shortLabelCa: "M'encanta",
    scoreDelta: 18,
    isProhibited: false,
    toneClass: 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B] ring-1 ring-[#1E1D1B]',
  },
  {
    value: 'like',
    labelCa: "M'agrada",
    shortLabelCa: "M'agrada",
    scoreDelta: 9,
    isProhibited: false,
    toneClass: 'bg-[#78634B] text-[#FAF8F5] border-[#78634B] ring-1 ring-[#78634B]',
  },
  {
    value: 'neutral',
    labelCa: 'Indiferent',
    shortLabelCa: 'Indiferent',
    scoreDelta: 0,
    isProhibited: false,
    toneClass: 'bg-[#6B6258] text-[#FAF8F5] border-[#6B6258] ring-1 ring-[#6B6258]',
  },
  {
    value: 'dislike',
    labelCa: "No m'agrada",
    shortLabelCa: "No m'agrada",
    scoreDelta: -16,
    isProhibited: false,
    toneClass: 'bg-[#B45309] text-[#FAF8F5] border-[#B45309] ring-1 ring-[#B45309]',
  },
  {
    value: 'never',
    labelCa: "No m'ho posaria mai",
    shortLabelCa: 'Mai',
    scoreDelta: -100,
    isProhibited: true,
    toneClass: 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E] ring-1 ring-[#9C3B2E]',
  },
  {
    value: 'unknown',
    labelCa: 'No ho sé / No ho he provat',
    shortLabelCa: 'No ho sé',
    scoreDelta: 0,
    isProhibited: false,
    toneClass: 'bg-[#DDD4C5] text-[#1E1D1B] border-[#78634B] ring-1 ring-[#78634B]',
  },
];

export type StyleImageKey =
  | 'minimalista'
  | 'classic'
  | 'casual_chic'
  | 'elegant'
  | 'bohemi'
  | 'urba'
  | 'contemporani'
  | 'esportiu_casual';

export interface VisualStyleOptionMeta {
  id: string;
  labelCa: string;
  canonicalStyle: string;
  subtitleCa: string;
  keywords: string[];
  imageKey: StyleImageKey;
}

export const VISUAL_STYLE_TAXONOMY: VisualStyleOptionMeta[] = [
  {
    id: 'minimalista',
    labelCa: 'Minimalista',
    canonicalStyle: 'Minimalista',
    subtitleCa: 'Línies netes, neutres equilibrats i peces atemporals sense excés.',
    keywords: ['línies pures', 'neutres', 'armari càpsula'],
    imageKey: 'minimalista',
  },
  {
    id: 'classic',
    labelCa: 'Clàssic',
    canonicalStyle: 'Clásico',
    subtitleCa: 'Talls tradicionals, sastreria refinada i proporcions sempre elegants.',
    keywords: ['americana', 'camisa', 'mocassins'],
    imageKey: 'classic',
  },
  {
    id: 'casual_chic',
    labelCa: 'Casual chic',
    canonicalStyle: 'Casual',
    subtitleCa: 'Equilibri relaxat entre comoditat quotidiana i detalls polits.',
    keywords: ['texans polits', 'punt fi', 'trench'],
    imageKey: 'casual_chic',
  },
  {
    id: 'elegant',
    labelCa: 'Elegant',
    canonicalStyle: 'Elegante',
    subtitleCa: 'Teixits fluids, caiguda cuidada i presència sofisticada.',
    keywords: ['setí', 'vestit midi', 'talons'],
    imageKey: 'elegant',
  },
  {
    id: 'bohemi',
    labelCa: 'Bohemi',
    canonicalStyle: 'Bohemio',
    subtitleCa: 'Textures naturals, tons càlids, caiguda fluida i lleugeresa orgànica.',
    keywords: ['lli', 'ant', 'moviment'],
    imageKey: 'bohemi',
  },
  {
    id: 'urba',
    labelCa: 'Urbà',
    canonicalStyle: 'Urbano',
    subtitleCa: 'Actitud funcional de ciutat, capes pràctiques i contrast contemporani.',
    keywords: ['caçadora', 'botins', 'capes'],
    imageKey: 'urba',
  },
  {
    id: 'contemporani',
    labelCa: 'Contemporani',
    canonicalStyle: 'Contemporani',
    subtitleCa: 'Proporcions actuals, volums estudiats i contrastos arquitectònics.',
    keywords: ['oversize controlat', 'pinces', 'silueta actual'],
    imageKey: 'contemporani',
  },
  {
    id: 'esportiu_casual',
    labelCa: 'Esportiu casual',
    canonicalStyle: 'Deportivo',
    subtitleCa: 'Peces còmodes, dessuadores netes i sabatilles combinades amb criteri.',
    keywords: ['sabatilles', 'dessuadora', 'confort'],
    imageKey: 'esportiu_casual',
  },
];

export const SILHOUETTE_CUT_OPTIONS: Array<{
  value: GarmentSilhouetteCut;
  labelCa: string;
  descriptionCa: string;
}> = [
  { value: 'fitted', labelCa: 'Ajustada', descriptionCa: 'Segueix la silueta natural amb poc marge d’aire.' },
  { value: 'straight', labelCa: 'Recta', descriptionCa: 'Caiguda vertical neta i equilibrada.' },
  { value: 'relaxed', labelCa: 'Ampla / Relaxada', descriptionCa: 'Volum còmode amb moviment natural.' },
  { value: 'oversize', labelCa: 'Oversize', descriptionCa: 'Volum intencionadament generós i caigut.' },
  { value: 'structured', labelCa: 'Estructurada', descriptionCa: 'Espatlles o teixit amb forma definida.' },
  { value: 'fluid', labelCa: 'Fluida', descriptionCa: 'Teixit lleuger amb moviment i caiguda suau.' },
];

export const VOLUME_PROPORTION_OPTIONS: Array<{
  value: GarmentVolumeProportion;
  labelCa: string;
}> = [
  { value: 'slim', labelCa: 'Estreta / Entallada' },
  { value: 'balanced', labelCa: 'Equilibrada' },
  { value: 'voluminous', labelCa: 'Voluminosa / Ampla' },
  { value: 'cropped', labelCa: 'Curta / Cropped' },
  { value: 'longline', labelCa: 'Llarga / Estilitzada' },
];

export const STRUCTURE_LEVEL_OPTIONS: Array<{
  value: GarmentStructureLevel;
  labelCa: string;
}> = [
  { value: 'unstructured', labelCa: 'Sense estructura (suau)' },
  { value: 'medium', labelCa: 'Estructura mitjana' },
  { value: 'structured', labelCa: 'Estructurada / Rígida' },
];

export const GARMENT_WEIGHT_OPTIONS: Array<{
  value: GarmentWeight;
  labelCa: string;
  hintCa: string;
}> = [
  { value: 'light', labelCa: 'Lleugera / Fina', hintCa: 'Ideal com a base o capa intermèdia fina' },
  { value: 'medium', labelCa: 'Mitjana', hintCa: 'Útil gairebé tot l’any i com a segona capa' },
  { value: 'heavy', labelCa: 'Gruixuda / D’hivern', hintCa: 'Calidesa i volum exterior principal' },
];

export const LAYER_ROLE_OPTIONS: Array<{
  value: LayerRoleKey;
  labelCa: string;
  descriptionCa: string;
}> = [
  { value: 'first_layer', labelCa: '1a capa (base sobre el cos)', descriptionCa: 'Samarretes, tops, camises o bruses.' },
  { value: 'second_layer', labelCa: '2a capa (intermèdia)', descriptionCa: 'Jerseis, dessuadores, càrdigans, armilles o americanes sobre base.' },
  { value: 'third_layer', labelCa: '3a capa (exterior / abric)', descriptionCa: 'Abrics, jaquetes, gabardines, americanes o càrdigans sobre jersei fi.' },
];

export const FABRIC_TEXTURE_OPTIONS: Array<{ key: string; labelCa: string }> = [
  { key: 'coto', labelCa: 'Cotó' },
  { key: 'lli', labelCa: 'Lli' },
  { key: 'llana', labelCa: 'Llana / Caixmir' },
  { key: 'punt', labelCa: 'Punt / Canalé' },
  { key: 'seda_seti', labelCa: 'Seda / Setí' },
  { key: 'denim', labelCa: 'Denim / Texà' },
  { key: 'pell_ant', labelCa: 'Pell / Ant' },
  { key: 'felpa', labelCa: 'Felpa / Cotó gruixut' },
  { key: 'tweed', labelCa: 'Tweed / Sastreria' },
];

export const COLOR_SWATCH_PRESETS: Array<{ key: string; labelCa: string; hex: string; temp: 'warm' | 'cool' | 'neutral' }> = [
  { key: 'blanc_trencat', labelCa: 'Blanc trencat', hex: '#F4EFE6', temp: 'warm' },
  { key: 'blanc', labelCa: 'Blanc', hex: '#FFFFFF', temp: 'neutral' },
  { key: 'beix', labelCa: 'Beix / Sorra', hex: '#DCCAB2', temp: 'warm' },
  { key: 'camel', labelCa: 'Camel', hex: '#C19A6B', temp: 'warm' },
  { key: 'marro', labelCa: 'Marró / Xocolata', hex: '#5D4037', temp: 'warm' },
  { key: 'gris_clar', labelCa: 'Gris pedra', hex: '#B8B7B2', temp: 'cool' },
  { key: 'gris_fosc', labelCa: 'Gris marengo', hex: '#4D5055', temp: 'cool' },
  { key: 'negre', labelCa: 'Negre', hex: '#1B1B1A', temp: 'neutral' },
  { key: 'blau_mari', labelCa: 'Blau marí', hex: '#1F304A', temp: 'cool' },
  { key: 'blau_texa', labelCa: 'Blau texà', hex: '#4B7299', temp: 'cool' },
  { key: 'blau_cel', labelCa: 'Blau cel', hex: '#9EC1DB', temp: 'cool' },
  { key: 'verd_oliva', labelCa: 'Verd oliva / Caqui', hex: '#6B7449', temp: 'warm' },
  { key: 'verd', labelCa: 'Verd bosc / Sàlvia', hex: '#456D57', temp: 'cool' },
  { key: 'bordeus', labelCa: 'Bordeus', hex: '#6A2331', temp: 'cool' },
  { key: 'vermell', labelCa: 'Vermell / Terracota', hex: '#A94438', temp: 'warm' },
  { key: 'rosa', labelCa: 'Rosa suau', hex: '#DDA7A5', temp: 'warm' },
  { key: 'mostassa', labelCa: 'Mostassa / Ocre', hex: '#C99833', temp: 'warm' },
  { key: 'lila', labelCa: 'Lila / Morat', hex: '#8A73A8', temp: 'cool' },
];

export const COMBO_ARCHETYPE_OPTIONS: Array<{
  id: string;
  labelCa: string;
  descriptionCa: string;
}> = [
  { id: 'shirt_sweater', labelCa: 'Camisa sota jersei', descriptionCa: 'Coll i punys visibles amb punt fi o mitjà.' },
  { id: 'tee_cardigan_coat', labelCa: 'Samarreta + càrdigan + abric', descriptionCa: 'Capes càlides desestructurades i modulables.' },
  { id: 'tee_sweatshirt', labelCa: 'Samarreta + dessuadora', descriptionCa: 'Base neta sota dessuadora urbana o esportiva.' },
  { id: 'fine_knit_blazer', labelCa: 'Jersei fi + americana', descriptionCa: 'Segona capa fina amb jaqueta estructurada al damunt.' },
  { id: 'tight_top_wide_bottom', labelCa: 'Part superior ajustada + pantalon ample', descriptionCa: 'Contrast clàssic de volums.' },
  { id: 'oversize_top_straight_bottom', labelCa: 'Part superior ampla + base recta', descriptionCa: 'Proporció relaxada però controlada.' },
  { id: 'skirt_tights_socks', labelCa: 'Faldilla/vestit + mitges + mitjons', descriptionCa: 'Mitjons visibles per sobre de mitges amb bota o mocassí.' },
  { id: 'monochrome_tonal', labelCa: 'Monocrom o tonal', descriptionCa: 'Matisos d’una mateixa gamma de color.' },
];

export interface MatchCategoryItemMeta {
  key: SubcategoryKey | CategoryKey | string;
  labelCa: string;
  category: CategoryKey;
}

export const MATCH_CATEGORY_GROUPS: MatchCategoryItemMeta[] = [
  { key: 't_shirt', labelCa: 'Samarretes', category: 'tops' },
  { key: 'top', labelCa: 'Tops', category: 'tops' },
  { key: 'shirt', labelCa: 'Camises', category: 'tops' },
  { key: 'blouse', labelCa: 'Bruses', category: 'tops' },
  { key: 'sweater', labelCa: 'Jerseis', category: 'tops' },
  { key: 'cardigan', labelCa: 'Càrdigans', category: 'tops' },
  { key: 'sweatshirt', labelCa: 'Dessuadores', category: 'tops' },
  { key: 'vest', labelCa: 'Armilles', category: 'tops' },
  { key: 'jeans', labelCa: 'Texans', category: 'bottoms' },
  { key: 'trousers', labelCa: 'Pantalons de vestir', category: 'bottoms' },
  { key: 'skirt', labelCa: 'Faldilles', category: 'bottoms' },
  { key: 'shorts', labelCa: 'Shorts', category: 'bottoms' },
  { key: 'dress', labelCa: 'Vestits', category: 'one_piece' },
  { key: 'jumpsuit', labelCa: 'Monos', category: 'one_piece' },
  { key: 'blazer', labelCa: 'Americanes / Blazers', category: 'outerwear' },
  { key: 'jacket', labelCa: 'Jaquetes', category: 'outerwear' },
  { key: 'trench', labelCa: 'Gabardines', category: 'outerwear' },
  { key: 'coat', labelCa: 'Abrics', category: 'outerwear' },
  { key: 'overshirt', labelCa: 'Sobrecamises', category: 'outerwear' },
  { key: 'sneakers', labelCa: 'Sabatilles', category: 'footwear' },
  { key: 'loafers', labelCa: 'Mocassins', category: 'footwear' },
  { key: 'ankle_boots', labelCa: 'Botins', category: 'footwear' },
  { key: 'boots', labelCa: 'Botes', category: 'footwear' },
  { key: 'heels', labelCa: 'Talons', category: 'footwear' },
  { key: 'sandals', labelCa: 'Sandàlies', category: 'footwear' },
  { key: 'tights', labelCa: 'Mitges', category: 'accessories' },
  { key: 'socks', labelCa: 'Mitjons', category: 'accessories' },
];

export const COMPATIBILITY_CATEGORY_LABELS_CA: Record<CategoryKey, string> = {
  tops: 'Part superior',
  bottoms: 'Part inferior',
  one_piece: 'Peces completes',
  outerwear: 'Abrics i jaquetes',
  footwear: 'Calçat',
  bags: 'Bosses',
  accessories: 'Accessoris',
};

export interface CompatibilityCategoryGroup {
  category: CategoryKey;
  labelCa: string;
  items: MatchCategoryItemMeta[];
}

export function getGroupedMatchCategoryOptions(
  items: MatchCategoryItemMeta[] = MATCH_CATEGORY_GROUPS
): CompatibilityCategoryGroup[] {
  const byCategory = new Map<CategoryKey, MatchCategoryItemMeta[]>();
  for (const item of items) {
    const bucket = byCategory.get(item.category);
    if (bucket) {
      bucket.push(item);
    } else {
      byCategory.set(item.category, [item]);
    }
  }
  return Array.from(byCategory.entries())
    .map(([category, groupItems]) => ({
      category,
      labelCa: COMPATIBILITY_CATEGORY_LABELS_CA[category] || category,
      items: [...groupItems].sort((a, b) =>
        a.labelCa.localeCompare(b.labelCa, 'ca', { sensitivity: 'base' })
      ),
    }))
    .sort((a, b) => a.labelCa.localeCompare(b.labelCa, 'ca', { sensitivity: 'base' }));
}

export const WARDROBE_CATEGORY_KEYS: CategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

export interface WardrobeCategoryGroup<
  T extends Pick<Garment, 'id' | 'name' | 'category'> = Garment,
> {
  category: CategoryKey;
  label: string;
  items: T[];
}

export function sortGarmentsAlphabetically<T extends Pick<Garment, 'id' | 'name'>>(
  items: readonly T[]
): T[] {
  return [...items].sort((a, b) => {
    const byName = (a.name || '').localeCompare(b.name || '', 'ca', { sensitivity: 'base' });
    if (byName !== 0) return byName;
    return (a.id || '').localeCompare(b.id || '', 'ca', { sensitivity: 'base' });
  });
}

export function getSortedCategoryKeys(
  categories: readonly CategoryKey[] = WARDROBE_CATEGORY_KEYS,
  categoryLabels?: Partial<Record<CategoryKey, string>>
): CategoryKey[] {
  return [...categories].sort((a, b) => {
    const labelA = categoryLabels?.[a] || COMPATIBILITY_CATEGORY_LABELS_CA[a] || a;
    const labelB = categoryLabels?.[b] || COMPATIBILITY_CATEGORY_LABELS_CA[b] || b;
    return labelA.localeCompare(labelB, 'ca', { sensitivity: 'base' });
  });
}

export function groupAndSortGarmentsByCategory<
  T extends Pick<Garment, 'id' | 'name' | 'category'>,
>(
  garments: readonly T[],
  categoryLabels?: Partial<Record<CategoryKey, string>>
): WardrobeCategoryGroup<T>[] {
  const byCategory = new Map<CategoryKey, T[]>();
  for (const garment of garments) {
    const category = garment.category || 'tops';
    const bucket = byCategory.get(category);
    if (bucket) {
      bucket.push(garment);
    } else {
      byCategory.set(category, [garment]);
    }
  }
  return Array.from(byCategory.entries())
    .map(([category, items]) => ({
      category,
      label: categoryLabels?.[category] || COMPATIBILITY_CATEGORY_LABELS_CA[category] || category,
      items: sortGarmentsAlphabetically(items),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ca', { sensitivity: 'base' }));
}

export const COMPATIBILITY_MATRIX_STATE_OPTIONS: Array<{
  value: CompatibilityMatrixState;
  labelCa: string;
  shortCa: string;
  toneClass: string;
}> = [
  {
    value: 'preferred',
    labelCa: 'PREFERIDA',
    shortCa: 'Preferida',
    toneClass: 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]',
  },
  {
    value: 'compatible',
    labelCa: 'COMPATIBLE',
    shortCa: 'Compatible',
    toneClass: 'bg-[#5F7161]/15 text-[#344E37] border-[#5F7161]/40',
  },
  {
    value: 'not_preferred',
    labelCa: 'NO PREFERIDA',
    shortCa: 'No preferida',
    toneClass: 'bg-[#B45309]/10 text-[#92400E] border-[#B45309]/35',
  },
  {
    value: 'prohibited',
    labelCa: 'PROHIBIDA',
    shortCa: 'Prohibida',
    toneClass: 'bg-[#9C3B2E]/15 text-[#9C3B2E] border-[#9C3B2E]/45',
  },
  {
    value: 'undefined',
    labelCa: 'SENSE DEFINIR',
    shortCa: 'Sense definir',
    toneClass: 'bg-[#FAF8F5] text-[#7D7870] border-[#E4DDD2]',
  },
];

export function makeCompatibilityPairKey(catA: string, catB: string): string {
  const a = normalizeCompatibilityToken(catA);
  const b = normalizeCompatibilityToken(catB);
  return a <= b ? `${a}|${b}` : `${b}|${a}`;
}

export function normalizeCompatibilityToken(raw?: string | null): string {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'shirt_blouse') return 'shirt';
  return s;
}

export function getCompatibilityLabelCa(token: string): string {
  const norm = normalizeCompatibilityToken(token);
  const found = MATCH_CATEGORY_GROUPS.find((g) => g.key === norm);
  return found ? found.labelCa : token;
}

function doesConditionMatchContext(
  conditions: CompatibilityRuleCondition | undefined,
  context?: {
    style?: string;
    occasion?: OccasionKey;
    seasons?: Season[];
    formalities?: FormalityLevel[];
  }
): boolean {
  if (!conditions) return true;
  if (conditions.styles && conditions.styles.length > 0 && context?.style) {
    const styleNorm = normalizePrefText(context.style);
    if (!conditions.styles.some((s) => normalizePrefText(s) === styleNorm)) return false;
  }
  if (conditions.occasions && conditions.occasions.length > 0 && context?.occasion) {
    if (!conditions.occasions.includes(context.occasion)) return false;
  }
  if (conditions.seasons && conditions.seasons.length > 0 && context?.seasons && context.seasons.length > 0) {
    if (!conditions.seasons.some((s) => context.seasons!.includes(s))) return false;
  }
  if (conditions.formalities && conditions.formalities.length > 0 && context?.formalities && context.formalities.length > 0) {
    if (!conditions.formalities.some((f) => context.formalities!.includes(f))) return false;
  }
  return true;
}

export interface MatrixEvaluationResult {
  scoreDelta: number;
  hasExplicitProhibition: boolean;
  prohibitionReasons: string[];
  exceptionAppliedNotes: string[];
  positiveNotes: string[];
  negativeNotes: string[];
}

function hasPerGarmentPairException(a: Garment, b: Garment): boolean {
  const aCompat = a.garmentCompatibility;
  const bCompat = b.garmentCompatibility;
  if (aCompat?.allowDespiteGeneralRule || bCompat?.allowDespiteGeneralRule) {
    return true;
  }
  if (aCompat?.preferredPartnerIds?.includes(b.id) || bCompat?.preferredPartnerIds?.includes(a.id)) {
    return true;
  }
  const aEx = (aCompat?.exceptions || []).some(
    (ex) =>
      ex.allowCombination &&
      (!ex.targetKey ||
        ex.targetKey === b.id ||
        normalizeCompatibilityToken(ex.targetKey) === normalizeCompatibilityToken(b.subcategory) ||
        normalizeCompatibilityToken(ex.targetKey) === normalizeCompatibilityToken(b.category))
  );
  const bEx = (bCompat?.exceptions || []).some(
    (ex) =>
      ex.allowCombination &&
      (!ex.targetKey ||
        ex.targetKey === a.id ||
        normalizeCompatibilityToken(ex.targetKey) === normalizeCompatibilityToken(a.subcategory) ||
        normalizeCompatibilityToken(ex.targetKey) === normalizeCompatibilityToken(a.category))
  );
  return aEx || bEx;
}

/**
 * Evaluates Tiers 2, 3, and 4 across individual garments, per-garment exceptions,
 * silhouette/fabric preferences, and the Visual Compatibility Matrix.
 * Tier 1 (mandatory Rules A-E & physical layering) is always checked separately and CANNOT be bypassed here.
 */
export function evaluateGarmentCompatibilityMatrix(
  items: Garment[],
  profile?: PersonalPreferencesProfile | null,
  context?: {
    style?: string;
    occasion?: OccasionKey;
    seasons?: Season[];
    formalities?: FormalityLevel[];
  }
): MatrixEvaluationResult {
  let scoreDelta = 0;
  let hasExplicitProhibition = false;
  const prohibitionReasons: string[] = [];
  const exceptionAppliedNotes: string[] = [];
  const positiveNotes: string[] = [];
  const negativeNotes: string[] = [];

  if (!items || items.length === 0) {
    return {
      scoreDelta: 0,
      hasExplicitProhibition: false,
      prohibitionReasons,
      exceptionAppliedNotes,
      positiveNotes,
      negativeNotes,
    };
  }

  // 1. Individual garment scale (never -> Tier 2 explicit prohibition; unknown -> strictly 0 neutral)
  for (const g of items) {
    const scale = g.personalPreference?.scale;
    if (scale === 'never') {
      hasExplicitProhibition = true;
      prohibitionReasons.push(`Peça marcada com «No m'ho posaria mai»: ${g.name}`);
    } else if (scale === 'love') {
      scoreDelta += 14;
      positiveNotes.push(`Peça preferida («M'encanta»): ${g.name}`);
    } else if (scale === 'like') {
      scoreDelta += 7;
    } else if (scale === 'dislike') {
      scoreDelta -= 14;
      negativeNotes.push(`Peça marcada amb «No m'agrada»: ${g.name}`);
    }

    // Check individual cut / fabric ratings from profile (only if user expressed them; 'unknown' is 0)
    const cut = g.objectiveTraits?.silhouette;
    if (cut && profile?.silhouettePrefs?.cutRatings?.[cut]) {
      const cutScale = profile.silhouettePrefs.cutRatings[cut];
      const meta = PREFERENCE_SCALE_OPTIONS.find((m) => m.value === cutScale);
      if (meta) {
        if (meta.isProhibited && !g.garmentCompatibility?.allowDespiteGeneralRule) {
          hasExplicitProhibition = true;
          prohibitionReasons.push(`Silueta «${cut}» marcada com a prohibida (${g.name})`);
        } else if (!meta.isProhibited) {
          scoreDelta += Math.round(meta.scoreDelta * 0.45);
        }
      }
    }
  }

  // 2. Pairwise checks: Tier 2 (explicit partner avoid / matrix prohibited) vs Tier 3 (per-garment exceptions)
  const matrixRules = profile?.compatibilityMatrix || [];
  const seenMatrixPairs = new Set<string>();

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];
      const pairException = hasPerGarmentPairException(a, b);

      // Direct per-garment ID partner rules
      const directAvoid =
        a.garmentCompatibility?.avoidedPartnerIds?.includes(b.id) ||
        b.garmentCompatibility?.avoidedPartnerIds?.includes(a.id);
      if (directAvoid) {
        hasExplicitProhibition = true;
        prohibitionReasons.push(`Incompatibilitat explícita de peces: ${a.name} + ${b.name}`);
        continue;
      }

      const directStar =
        a.garmentCompatibility?.preferredPartnerIds?.includes(b.id) ||
        b.garmentCompatibility?.preferredPartnerIds?.includes(a.id);
      if (directStar) {
        scoreDelta += 16;
        positiveNotes.push(`Parella estrella de peça: ${a.name} + ${b.name}`);
      }

      // Per-garment avoided/compatible categories
      const aSub = normalizeCompatibilityToken(a.subcategory);
      const bSub = normalizeCompatibilityToken(b.subcategory);
      const aCat = normalizeCompatibilityToken(a.category);
      const bCat = normalizeCompatibilityToken(b.category);

      if (
        a.garmentCompatibility?.incompatibleCategories?.some(
          (c) => normalizeCompatibilityToken(c) === bSub || normalizeCompatibilityToken(c) === bCat
        ) ||
        b.garmentCompatibility?.incompatibleCategories?.some(
          (c) => normalizeCompatibilityToken(c) === aSub || normalizeCompatibilityToken(c) === aCat
        )
      ) {
        hasExplicitProhibition = true;
        prohibitionReasons.push(`Categoria incompatible definida a la fitxa: ${a.name} + ${b.name}`);
        continue;
      }

      if (
        a.garmentCompatibility?.compatibleCategories?.some(
          (c) => normalizeCompatibilityToken(c) === bSub || normalizeCompatibilityToken(c) === bCat
        ) ||
        b.garmentCompatibility?.compatibleCategories?.some(
          (c) => normalizeCompatibilityToken(c) === aSub || normalizeCompatibilityToken(c) === aCat
        )
      ) {
        scoreDelta += 8;
      }

      // Per-garment partner colors
      const colAK = canonicalizeColorKey(a.primaryColor).key;
      const colBK = canonicalizeColorKey(b.primaryColor).key;
      if (
        a.garmentCompatibility?.avoidedPartnerColors?.some((c) => canonicalizeColorKey(c).key === colBK) ||
        b.garmentCompatibility?.avoidedPartnerColors?.some((c) => canonicalizeColorKey(c).key === colAK)
      ) {
        hasExplicitProhibition = true;
        prohibitionReasons.push(`Color evitat a la fitxa individual (${a.primaryColor} + ${b.primaryColor})`);
        continue;
      }
      if (
        a.garmentCompatibility?.preferredPartnerColors?.some((c) => canonicalizeColorKey(c).key === colBK) ||
        b.garmentCompatibility?.preferredPartnerColors?.some((c) => canonicalizeColorKey(c).key === colAK)
      ) {
        scoreDelta += 8;
      }

      // General Compatibility Matrix rules (Tier 4, escalated to Tier 2 if 'prohibited' unless Tier 3 exception applies)
      const pairKey = makeCompatibilityPairKey(aSub, bSub);
      if (seenMatrixPairs.has(pairKey)) continue;
      seenMatrixPairs.add(pairKey);

      const catPairKey = makeCompatibilityPairKey(aCat, bCat);
      const matchingRules = matrixRules.filter(
        (r) =>
          (r.pairKey === pairKey || r.pairKey === catPairKey) &&
          r.state !== 'undefined' &&
          doesConditionMatchContext(r.conditions, context)
      );

      // Prefer specific subcategory rule over broad category rule, and conditional over unconditional
      const bestRule = matchingRules.sort((r1, r2) => {
        const spec1 = r1.pairKey === pairKey ? 2 : 0;
        const spec2 = r2.pairKey === pairKey ? 2 : 0;
        const cond1 = r1.conditions ? 1 : 0;
        const cond2 = r2.conditions ? 1 : 0;
        return spec2 + cond2 - (spec1 + cond1);
      })[0];

      if (!bestRule) continue;

      if (bestRule.state === 'prohibited') {
        if (pairException) {
          exceptionAppliedNotes.push(
            `Excepció de peça aplicada sobre regla general (${getCompatibilityLabelCa(bestRule.categoryA)} + ${getCompatibilityLabelCa(bestRule.categoryB)})`
          );
          scoreDelta += 4;
        } else {
          hasExplicitProhibition = true;
          prohibitionReasons.push(
            `Combinació prohibida a la matriu: ${getCompatibilityLabelCa(bestRule.categoryA)} + ${getCompatibilityLabelCa(bestRule.categoryB)}`
          );
        }
      } else if (bestRule.state === 'not_preferred') {
        if (pairException) {
          exceptionAppliedNotes.push(
            `Excepció de peça aplicada (${getCompatibilityLabelCa(bestRule.categoryA)} + ${getCompatibilityLabelCa(bestRule.categoryB)})`
          );
        } else {
          scoreDelta -= 15;
          negativeNotes.push(
            `Combinació no preferida: ${getCompatibilityLabelCa(bestRule.categoryA)} + ${getCompatibilityLabelCa(bestRule.categoryB)}`
          );
        }
      } else if (bestRule.state === 'preferred') {
        scoreDelta += 14;
        positiveNotes.push(
          `Combinació preferida a la matriu: ${getCompatibilityLabelCa(bestRule.categoryA)} + ${getCompatibilityLabelCa(bestRule.categoryB)}`
        );
      } else if (bestRule.state === 'compatible') {
        scoreDelta += 6;
      }
    }
  }

  return {
    scoreDelta,
    hasExplicitProhibition,
    prohibitionReasons,
    exceptionAppliedNotes,
    positiveNotes,
    negativeNotes,
  };
}

/**
 * Live contradiction detector between general preferences, compatibility matrix rules,
 * and individual garment preferences/exceptions.
 */
export function detectCompatibilityRuleContradictions(
  profile?: PersonalPreferencesProfile | null,
  garments: Garment[] = []
): CompatibilityRuleContradiction[] {
  const contradictions: CompatibilityRuleContradiction[] = [];
  if (!profile) return contradictions;

  const matrix = profile.compatibilityMatrix || [];

  // 1. Duplicate/conflicting matrix rules on the same pair
  const byPair = new Map<string, CompatibilityMatrixRule[]>();
  for (const r of matrix) {
    if (r.state === 'undefined') continue;
    const list = byPair.get(r.pairKey) || [];
    list.push(r);
    byPair.set(r.pairKey, list);
  }
  for (const [pairKey, list] of byPair.entries()) {
    if (list.length < 2) continue;
    const hasPositive = list.some((r) => r.state === 'preferred' || r.state === 'compatible');
    const hasNegative = list.some((r) => r.state === 'prohibited' || r.state === 'not_preferred');
    const unconditionalConflict = list.filter((r) => !r.conditions).length >= 2;
    if (hasPositive && hasNegative && unconditionalConflict) {
      contradictions.push({
        id: `matrix_dup_${pairKey}`,
        severity: 'conflict',
        titleCa: `Regles oposades per a ${getCompatibilityLabelCa(list[0].categoryA)} + ${getCompatibilityLabelCa(list[0].categoryB)}`,
        descriptionCa:
          'Hi ha més d’una regla general sense condicions amb estats contradictoris (una positiva i una altra negativa).',
        suggestionCa: 'Deixa una sola regla base o afegeix condicions (p. ex. segons estil o ocasió) a les excepcions.',
        ruleIds: list.map((r) => r.id),
      });
    }
  }

  // 2. General matrix prohibits a pair, yet a garment explicitly stars or allows that partner
  const garmentById = new Map(garments.map((g) => [g.id, g]));
  for (const rule of matrix) {
    if (rule.state !== 'prohibited') continue;
    for (const g of garments) {
      const gSub = normalizeCompatibilityToken(g.subcategory);
      const gCat = normalizeCompatibilityToken(g.category);
      const matchesA = normalizeCompatibilityToken(rule.categoryA) === gSub || normalizeCompatibilityToken(rule.categoryA) === gCat;
      const matchesB = normalizeCompatibilityToken(rule.categoryB) === gSub || normalizeCompatibilityToken(rule.categoryB) === gCat;
      if (!matchesA && !matchesB) continue;

      const partnerToken = matchesA ? normalizeCompatibilityToken(rule.categoryB) : normalizeCompatibilityToken(rule.categoryA);
      const starredPartners = (g.garmentCompatibility?.preferredPartnerIds || [])
        .map((id) => garmentById.get(id))
        .filter((p): p is Garment => Boolean(p))
        .filter(
          (p) =>
            normalizeCompatibilityToken(p.subcategory) === partnerToken ||
            normalizeCompatibilityToken(p.category) === partnerToken
        );

      if (starredPartners.length > 0) {
        contradictions.push({
          id: `matrix_vs_star_${rule.id}_${g.id}`,
          severity: 'warning',
          titleCa: `Excepció de peça vs. matriu: ${g.name}`,
          descriptionCa: `La matriu general prohibeix ${getCompatibilityLabelCa(rule.categoryA)} + ${getCompatibilityLabelCa(rule.categoryB)}, però «${g.name}» té marcada com a parella estrella «${starredPartners[0].name}».`,
          suggestionCa:
            'El motor prioritzarà l’excepció individual de la peça; si vols coherència visual, canvia la matriu a «No preferida» o confirma l’excepció.',
          affectedIds: [g.id, starredPartners[0].id],
          ruleIds: [rule.id],
        });
      }
    }
  }

  // 3. Same piece rated both preferred partner and avoided partner, or rated 'never' while starred
  for (const g of garments) {
    const compat = g.garmentCompatibility;
    if (!compat) continue;
    const overlap = (compat.preferredPartnerIds || []).filter((id) =>
      (compat.avoidedPartnerIds || []).includes(id)
    );
    if (overlap.length > 0) {
      contradictions.push({
        id: `garment_overlap_${g.id}`,
        severity: 'conflict',
        titleCa: `Conflicte intern a «${g.name}»`,
        descriptionCa: 'Una mateixa peça apareix alhora com a parella estrella i com a parella evitada.',
        suggestionCa: 'Obre la fitxa de la peça i deixa-la només en una de les dues llistes.',
        affectedIds: [g.id, ...overlap],
      });
    }
    for (const starId of compat.preferredPartnerIds || []) {
      const partner = garmentById.get(starId);
      if (partner?.personalPreference?.scale === 'never') {
        contradictions.push({
          id: `star_never_${g.id}_${partner.id}`,
          severity: 'warning',
          titleCa: `Parella estrella marcada com a «No m'ho posaria mai»`,
          descriptionCa: `«${g.name}» té com a parella estrella «${partner.name}», però aquesta peça té la preferència «No m'ho posaria mai».`,
          suggestionCa: 'Actualitza la preferència personal de la peça o treu-la de parelles estrella.',
          affectedIds: [g.id, partner.id],
        });
      }
    }
  }

  // 4. Same style or color present in both positive & negative profile rules
  const prefStyles = new Set(profile.styleAndOccasion.preferredStyles.map((s) => normalizePrefText(s.key)));
  for (const av of profile.styleAndOccasion.avoidedStyles) {
    if (prefStyles.has(normalizePrefText(av.key))) {
      contradictions.push({
        id: `style_conflict_${av.key}`,
        severity: 'conflict',
        titleCa: `Estil contradictori: ${av.label || av.key}`,
        descriptionCa: `L’estil «${av.label || av.key}» figura alhora com a preferit i com a rebutjat.`,
        suggestionCa: 'Decideix un sol estat a la pestanya A (La meva estètica).',
      });
    }
  }

  const prefColors = new Set(profile.colors.preferredColors.map((c) => canonicalizeColorKey(c.key).key));
  for (const dc of profile.colors.dislikedColors) {
    if (prefColors.has(canonicalizeColorKey(dc.key).key)) {
      contradictions.push({
        id: `color_conflict_${dc.key}`,
        severity: 'conflict',
        titleCa: `Color contradictori: ${dc.label || dc.key}`,
        descriptionCa: `El color «${dc.label || dc.key}» apareix alhora com a preferit i rebutjat.`,
        suggestionCa: 'Ajusta aquest color a la pestanya B (Els meus colors).',
      });
    }
  }

  return contradictions;
}

export type ManualPreferenceDomain =
  | 'style'
  | 'color'
  | 'garment_type'
  | 'silhouette'
  | 'fabric'
  | 'combo'
  | 'moodboard';

function normalizeDomainRatingKey(domain: ManualPreferenceDomain, rawKey: string): string {
  return domain === 'color' ? canonicalizeColorKey(rawKey).key : normalizePrefText(rawKey);
}

/**
 * Resolves the current 6-level preference scale for any domain consistently,
 * matching canonical color keys, legacy label aliases, and structured manual rules.
 */
export function getManualPreferenceRating(
  profile: PersonalPreferencesProfile | null | undefined,
  domain: ManualPreferenceDomain,
  rawKey: string,
  fallbackRawKey?: string
): PreferenceScale6 {
  if (!profile) return 'unknown';
  const ratings = profile.manualRatings || {};
  const canonKey = normalizeDomainRatingKey(domain, rawKey);

  const candidates = new Set<string>();
  if (canonKey) candidates.add(`${domain}:${canonKey}`);
  const normRaw = normalizePrefText(rawKey);
  if (normRaw) candidates.add(`${domain}:${normRaw}`);
  if (rawKey) candidates.add(`${domain}:${rawKey}`);

  if (fallbackRawKey) {
    const fbCanon = normalizeDomainRatingKey(domain, fallbackRawKey);
    if (fbCanon) candidates.add(`${domain}:${fbCanon}`);
    const fbNorm = normalizePrefText(fallbackRawKey);
    if (fbNorm) candidates.add(`${domain}:${fbNorm}`);
    candidates.add(`${domain}:${fallbackRawKey}`);
  }

  for (const k of candidates) {
    const v = ratings[k];
    if (v) return v;
  }

  // Fallback to structured fields if manualRatings didn't record the entry yet
  if (domain === 'silhouette') {
    const cutVal = profile.silhouettePrefs?.cutRatings?.[rawKey];
    if (cutVal) return cutVal;
    const neg = profile.garmentsAndSilhouettes.dislikedSilhouettes.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (neg) return neg.level === 'explicit_prohibition' ? 'never' : 'dislike';
    const pos = profile.garmentsAndSilhouettes.preferredSilhouettes.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (pos) return pos.weight >= 0.88 ? 'love' : 'like';
  } else if (domain === 'fabric') {
    const fabVal = profile.fabricPrefs?.textureRatings?.[rawKey];
    if (fabVal) return fabVal;
  } else if (domain === 'combo') {
    const comboVal = profile.layeringPrefs?.comboStyleRatings?.[rawKey];
    if (comboVal) return comboVal;
  } else if (domain === 'color') {
    const neg = profile.colors.dislikedColors.find(
      (r) => r.origin === 'manual' && canonicalizeColorKey(r.key).key === canonKey
    );
    if (neg) return neg.level === 'explicit_prohibition' ? 'never' : 'dislike';
    const pos = profile.colors.preferredColors.find(
      (r) => r.origin === 'manual' && canonicalizeColorKey(r.key).key === canonKey
    );
    if (pos) return pos.weight >= 0.88 ? 'love' : 'like';
  } else if (domain === 'style') {
    const neg = profile.styleAndOccasion.avoidedStyles.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (neg) return neg.level === 'explicit_prohibition' ? 'never' : 'dislike';
    const pos = profile.styleAndOccasion.preferredStyles.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (pos) return pos.weight >= 0.88 ? 'love' : 'like';
  } else if (domain === 'garment_type') {
    const neg = profile.garmentsAndSilhouettes.dislikedGarmentTypes.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (neg) return neg.level === 'explicit_prohibition' ? 'never' : 'dislike';
    const pos = profile.garmentsAndSilhouettes.preferredGarmentTypes.find(
      (r) => r.origin === 'manual' && normalizePrefText(r.key) === canonKey
    );
    if (pos) return pos.weight >= 0.88 ? 'love' : 'like';
  }

  return 'unknown';
}

/**
 * Applies a 6-level preference rating from visual cards ("Descobrir el meu estil" or
 * "Editar les meves preferències") cleanly into the single unified PersonalPreferencesProfile.
 */
export function applyManualRatingToProfile(
  profile: PersonalPreferencesProfile,
  domain: ManualPreferenceDomain,
  rawKey: string,
  label: string,
  scale: PreferenceScale6
): PersonalPreferencesProfile {
  const next = cloneProfile(profile);
  const now = new Date().toISOString();
  const normKey = normalizeDomainRatingKey(domain, rawKey);
  const ratingMapKey = `${domain}:${normKey}`;

  if (!next.manualRatings) next.manualRatings = {};
  next.manualRatings[ratingMapKey] = scale;

  // Clean up any stale label-alias key left over from earlier multi-word swatch labels (e.g. "Verd bosc / Sàlvia")
  if (domain === 'color' && label) {
    const labelNorm = normalizePrefText(label);
    if (labelNorm && labelNorm !== normKey && next.manualRatings[`color:${labelNorm}`]) {
      delete next.manualRatings[`color:${labelNorm}`];
    }
    const labelCanon = canonicalizeColorKey(label).key;
    if (labelCanon && labelCanon !== normKey) {
      const hasMatchingLabelRule =
        next.colors.preferredColors.some((r) => r.key === labelCanon && r.label === label) ||
        next.colors.dislikedColors.some((r) => r.key === labelCanon && r.label === label);
      if (hasMatchingLabelRule) {
        delete next.manualRatings[`color:${labelCanon}`];
        next.colors.preferredColors = next.colors.preferredColors.filter(
          (r) => !(r.key === labelCanon && r.label === label)
        );
        next.colors.dislikedColors = next.colors.dislikedColors.filter(
          (r) => !(r.key === labelCanon && r.label === label)
        );
      }
    }
  }

  const removeFrom = (list: ScoredPreferenceRule<string>[], targetKey: string) =>
    list.filter(
      (r) => (domain === 'color' ? canonicalizeColorKey(r.key).key : normalizePrefText(r.key)) !== targetKey
    );

  const upsertRated = (
    list: ScoredPreferenceRule<string>[],
    polarity: 'positive' | 'negative',
    level: PreferenceLevel,
    weight: number
  ): ScoredPreferenceRule<string>[] => {
    const clean = removeFrom(list, normKey);
    return [
      ...clean,
      {
        key: normKey,
        label,
        polarity,
        level,
        origin: 'manual',
        weight,
        confidence: 1,
        evidenceCount: 1,
        updatedAt: now,
      },
    ];
  };

  if (domain === 'style') {
    next.styleAndOccasion.preferredStyles = removeFrom(next.styleAndOccasion.preferredStyles, normKey);
    next.styleAndOccasion.avoidedStyles = removeFrom(next.styleAndOccasion.avoidedStyles, normKey);
    if (scale === 'love' || scale === 'like') {
      next.styleAndOccasion.preferredStyles = upsertRated(
        next.styleAndOccasion.preferredStyles,
        'positive',
        'strong_preference',
        scale === 'love' ? 0.95 : 0.75
      );
    } else if (scale === 'dislike' || scale === 'never') {
      next.styleAndOccasion.avoidedStyles = upsertRated(
        next.styleAndOccasion.avoidedStyles,
        'negative',
        scale === 'never' ? 'explicit_prohibition' : 'strong_preference',
        scale === 'never' ? 1 : 0.75
      );
    }
  } else if (domain === 'color') {
    next.colors.preferredColors = removeFrom(next.colors.preferredColors, normKey);
    next.colors.dislikedColors = removeFrom(next.colors.dislikedColors, normKey);
    if (scale === 'love' || scale === 'like') {
      next.colors.preferredColors = upsertRated(
        next.colors.preferredColors,
        'positive',
        'strong_preference',
        scale === 'love' ? 0.95 : 0.75
      );
    } else if (scale === 'dislike' || scale === 'never') {
      next.colors.dislikedColors = upsertRated(
        next.colors.dislikedColors,
        'negative',
        scale === 'never' ? 'explicit_prohibition' : 'strong_preference',
        scale === 'never' ? 1 : 0.75
      );
    }
  } else if (domain === 'garment_type') {
    next.garmentsAndSilhouettes.preferredGarmentTypes = removeFrom(
      next.garmentsAndSilhouettes.preferredGarmentTypes,
      normKey
    );
    next.garmentsAndSilhouettes.dislikedGarmentTypes = removeFrom(
      next.garmentsAndSilhouettes.dislikedGarmentTypes,
      normKey
    );
    if (scale === 'love' || scale === 'like') {
      next.garmentsAndSilhouettes.preferredGarmentTypes = upsertRated(
        next.garmentsAndSilhouettes.preferredGarmentTypes,
        'positive',
        'strong_preference',
        scale === 'love' ? 0.95 : 0.75
      );
    } else if (scale === 'dislike' || scale === 'never') {
      next.garmentsAndSilhouettes.dislikedGarmentTypes = upsertRated(
        next.garmentsAndSilhouettes.dislikedGarmentTypes,
        'negative',
        scale === 'never' ? 'explicit_prohibition' : 'strong_preference',
        scale === 'never' ? 1 : 0.75
      );
    }
  } else if (domain === 'silhouette') {
    if (!next.silhouettePrefs) next.silhouettePrefs = { cutRatings: {}, volumePairRules: [] };
    if (!next.silhouettePrefs.cutRatings) next.silhouettePrefs.cutRatings = {};
    next.silhouettePrefs.cutRatings[rawKey] = scale;

    next.garmentsAndSilhouettes.preferredSilhouettes = removeFrom(
      next.garmentsAndSilhouettes.preferredSilhouettes,
      normKey
    );
    next.garmentsAndSilhouettes.dislikedSilhouettes = removeFrom(
      next.garmentsAndSilhouettes.dislikedSilhouettes,
      normKey
    );
    if (scale === 'love' || scale === 'like') {
      next.garmentsAndSilhouettes.preferredSilhouettes = upsertRated(
        next.garmentsAndSilhouettes.preferredSilhouettes,
        'positive',
        'strong_preference',
        scale === 'love' ? 0.95 : 0.75
      );
    } else if (scale === 'dislike' || scale === 'never') {
      next.garmentsAndSilhouettes.dislikedSilhouettes = upsertRated(
        next.garmentsAndSilhouettes.dislikedSilhouettes,
        'negative',
        scale === 'never' ? 'explicit_prohibition' : 'strong_preference',
        scale === 'never' ? 1 : 0.75
      );
    }
  } else if (domain === 'fabric') {
    if (!next.fabricPrefs) next.fabricPrefs = { textureRatings: {} };
    if (!next.fabricPrefs.textureRatings) next.fabricPrefs.textureRatings = {};
    next.fabricPrefs.textureRatings[rawKey] = scale;
  } else if (domain === 'combo') {
    if (!next.layeringPrefs) next.layeringPrefs = { comboStyleRatings: {}, allowSocksOverTights: true };
    if (!next.layeringPrefs.comboStyleRatings) next.layeringPrefs.comboStyleRatings = {};
    next.layeringPrefs.comboStyleRatings[rawKey] = scale;
  } else if (domain === 'moodboard') {
    if (!next.quizState) {
      next.quizState = { completedSteps: [], skippedSteps: [], currentStepIndex: 0, moodboardIds: [] };
    }
    const ids = new Set(next.quizState.moodboardIds || []);
    if (scale === 'love' || scale === 'like') {
      if (ids.size < 30) ids.add(rawKey);
    } else {
      ids.delete(rawKey);
    }
    next.quizState.moodboardIds = Array.from(ids).slice(0, 30);
    next.quizState.updatedAt = now;
  }

  next.updatedAt = now;
  return next;
}

/**
 * Derives compatibility fields on legacy StylePreferences strictly from the unified
 * PersonalPreferencesProfile so consumers (analytics, prompts, cloud backup) stay in sync
 * without redundant manual forms.
 */
export function deriveLegacyStylePreferencesFromProfile(
  profile: PersonalPreferencesProfile,
  basePrefs: StylePreferences
): StylePreferences {
  const ratingsEntries = Object.entries(profile.manualRatings || {});
  const hasStyleRatings = ratingsEntries.some(([k]) => k.startsWith('style:'));
  const hasColorRatings = ratingsEntries.some(([k]) => k.startsWith('color:'));
  const hasGarmentRatings = ratingsEntries.some(([k]) => k.startsWith('garment_type:'));
  const hasSilhouetteRatings = ratingsEntries.some(([k]) => k.startsWith('silhouette:'));

  const manualStyles = profile.styleAndOccasion.preferredStyles
    .filter((r) => r.origin === 'manual')
    .sort((a, b) => b.weight - a.weight);
  const manualFavColors = profile.colors.preferredColors
    .filter((r) => r.origin === 'manual')
    .map((r) => r.label || r.key);
  const manualAvoidColors = profile.colors.dislikedColors
    .filter((r) => r.origin === 'manual')
    .map((r) => r.label || r.key);
  const manualGarments = profile.garmentsAndSilhouettes.preferredGarmentTypes
    .filter((r) => r.origin === 'manual')
    .map((r) => r.label || r.key);
  const manualSilhouettes = profile.garmentsAndSilhouettes.preferredSilhouettes
    .filter((r) => r.origin === 'manual')
    .map((r) => r.label || r.key);

  const topStyles = manualStyles.map((r) => r.label || r.key);
  const nextCustomStyles = Array.from(
    new Set([...(profile.customStyles || []), ...(basePrefs.customStyles || [])])
  ).filter(
    (st) =>
      !profile.styleAndOccasion.avoidedStyles.some(
        (av) => normalizePrefText(av.key) === normalizePrefText(st)
      )
  );

  return {
    ...basePrefs,
    predominantStyle:
      topStyles.length > 0
        ? topStyles[0]
        : hasStyleRatings
          ? ''
          : basePrefs.predominantStyle,
    exploreStyles:
      topStyles.length > 1
        ? topStyles.slice(1)
        : hasStyleRatings
          ? []
          : basePrefs.exploreStyles || [],
    customStyles: nextCustomStyles,
    favoriteColors:
      manualFavColors.length > 0 || hasColorRatings
        ? manualFavColors
        : basePrefs.favoriteColors,
    avoidedColors:
      manualAvoidColors.length > 0 || hasColorRatings
        ? manualAvoidColors
        : basePrefs.avoidedColors,
    preferredGarments:
      manualGarments.length > 0 || hasGarmentRatings
        ? manualGarments
        : basePrefs.preferredGarments,
    preferredSilhouettes:
      manualSilhouettes.length > 0 || hasSilhouetteRatings
        ? manualSilhouettes
        : basePrefs.preferredSilhouettes,
  };
}

const VALID_SCALE6_SET = new Set<PreferenceScale6>([
  'love',
  'like',
  'neutral',
  'dislike',
  'never',
  'unknown',
]);

const VALID_FORMALITY_SET = new Set<FormalityLevel>([
  'Esportiu',
  'Informal',
  'Smart casual',
  'Formal',
]);

export function prioritizeScaleRecordEntries(
  rec: Record<string, PreferenceScale6> | undefined,
  maxItems = 80
): Array<{ key: string; scale: PreferenceScale6 }> {
  if (!rec || typeof rec !== 'object') return [];
  const prioritized: Array<{ key: string; scale: PreferenceScale6 }> = [];
  const unknownEntries: Array<{ key: string; scale: PreferenceScale6 }> = [];
  for (const [k, v] of Object.entries(rec)) {
    if (!k || typeof v !== 'string' || !VALID_SCALE6_SET.has(v as PreferenceScale6)) continue;
    const item = { key: k.slice(0, 120), scale: v as PreferenceScale6 };
    if (item.scale === 'unknown') {
      unknownEntries.push(item);
    } else {
      prioritized.push(item);
    }
  }
  return [...prioritized, ...unknownEntries].slice(0, maxItems);
}

export function sanitizeUsualFormalityList(raw: unknown): FormalityLevel[] {
  if (!Array.isArray(raw)) return [];
  const out: FormalityLevel[] = [];
  const seen = new Set<FormalityLevel>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const mapped: FormalityLevel | null =
      trimmed === 'Esportiu' || trimmed.toLowerCase() === 'deportivo'
        ? 'Esportiu'
        : trimmed === 'Informal' || trimmed.toLowerCase() === 'casual'
          ? 'Informal'
          : trimmed === 'Smart casual' || trimmed.toLowerCase() === 'smart casual'
            ? 'Smart casual'
            : trimmed === 'Formal' || trimmed.toLowerCase() === 'elegante'
              ? 'Formal'
              : null;
    if (mapped && VALID_FORMALITY_SET.has(mapped) && !seen.has(mapped)) {
      seen.add(mapped);
      out.push(mapped);
      if (out.length >= 4) break;
    }
  }
  return out;
}

export function sanitizeColorPreferenceEnums(colors?: Partial<PersonalPreferencesProfile['colors']>) {
  const pickEnum = <T extends string>(val: unknown, allowed: readonly T[], fallback: T): T =>
    typeof val === 'string' && (allowed as readonly string[]).includes(val)
      ? (val as T)
      : fallback;
  return {
    temperaturePref: pickEnum(colors?.temperaturePref, ['warm', 'cool', 'neutral', 'any'] as const, 'any'),
    contrastPref: pickEnum(colors?.contrastPref, ['soft', 'medium', 'bold', 'any'] as const, 'any'),
    monochromeVsMulticolor: pickEnum(
      colors?.monochromeVsMulticolor,
      ['monochrome', 'multicolor', 'balanced', 'any'] as const,
      'any'
    ),
    saturationPref: pickEnum(colors?.saturationPref, ['muted', 'medium', 'vivid', 'any'] as const, 'any'),
    luminosityPref: pickEnum(colors?.luminosityPref, ['light', 'medium', 'dark', 'any'] as const, 'any'),
    patternPref: pickEnum(
      colors?.patternPref,
      ['plain_dominant', 'balanced', 'patterned_friendly', 'any'] as const,
      'any'
    ),
  };
}

export function stripUndefinedDeep<T>(input: T, isLeafObject?: (obj: unknown) => boolean): T {
  if (input === undefined || input === null) return input;
  if (Array.isArray(input)) {
    return input
      .map((item) => stripUndefinedDeep(item, isLeafObject))
      .filter((item) => item !== undefined && item !== null) as unknown as T;
  }
  if (typeof input === 'object') {
    if (input instanceof Date || isLeafObject?.(input)) {
      return input;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v === undefined || v === null) continue;
      const cleaned = stripUndefinedDeep(v, isLeafObject);
      if (cleaned !== undefined && cleaned !== null) {
        out[k] = cleaned;
      }
    }
    return out as T;
  }
  return input;
}

export function reconcileCloudPersonalProfile(params: {
  existingRaw: string | null;
  existingProfile: PersonalPreferencesProfile | null;
  cloudProfile: PersonalPreferencesProfile;
  isDirty: boolean;
  lastLocalSaveMs: number;
  nowMs?: number;
}): { action: 'ignore' | 'noop' | 'adopt'; nextJson?: string } {
  const {
    existingRaw,
    existingProfile,
    cloudProfile,
    isDirty,
    lastLocalSaveMs,
    nowMs = Date.now(),
  } = params;

  if (existingRaw && isDirty) {
    return { action: 'ignore' };
  }

  if (existingRaw && nowMs - lastLocalSaveMs < 15_000) {
    const localMs = existingProfile?.updatedAt ? Date.parse(existingProfile.updatedAt) : NaN;
    const cloudMs = cloudProfile?.updatedAt ? Date.parse(cloudProfile.updatedAt) : NaN;
    if (Number.isFinite(localMs) && (!Number.isFinite(cloudMs) || localMs > cloudMs)) {
      return { action: 'ignore' };
    }
  }

  const nextJson = JSON.stringify(cloneProfile(cloudProfile));
  if (existingRaw === nextJson) {
    return { action: 'noop', nextJson };
  }
  return { action: 'adopt', nextJson };
}



