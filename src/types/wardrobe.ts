export type Language = 'es' | 'ca';

export type CategoryKey =
  | 'tops'
  | 'bottoms'
  | 'one_piece'
  | 'outerwear'
  | 'footwear'
  | 'bags'
  | 'accessories';

export type SubcategoryKey =
  // Tops
  | 't_shirt'
  | 'shirt'
  | 'blouse'
  | 'shirt_blouse' // Legacy compatibility for existing saved items
  | 'top'
  | 'sweater'
  | 'cardigan'
  | 'vest'
  | 'sweatshirt'
  // Bottoms
  | 'trousers'
  | 'jeans'
  | 'skirt'
  | 'shorts'
  // One piece
  | 'dress'
  | 'jumpsuit'
  | 'two_piece'
  // Outerwear
  | 'coat'
  | 'trench'
  | 'blazer'
  | 'jacket'
  | 'overshirt'
  // Footwear
  | 'sneakers'
  | 'loafers'
  | 'ballerinas'
  | 'flats'
  | 'heels'
  | 'ankle_boots'
  | 'boots'
  | 'sandals'
  // Bags
  | 'handbag'
  | 'crossbody'
  | 'tote_bag'
  | 'mini_bag'
  | 'backpack'
  | 'raffia_bag'
  // Accessories
  | 'belt'
  | 'scarf'
  | 'winter_scarf'
  | 'jewellery'
  | 'sunglasses'
  | 'hat'
  | 'socks'
  | 'tights';

export type Season = 'primavera' | 'estiu' | 'tardor' | 'hivern' | 'atemporal';

export type OccasionKey =
  | 'Diari'
  | 'Casual social'
  | 'Elegant / Formal'
  | 'Sortir'
  | 'Esdeveniments'
  | 'Esport / Activitat'
  | 'Viatge / Relax';

export type FormalityLevel = 'Esportiu' | 'Informal' | 'Smart casual' | 'Formal';

export type GarmentStatus = 'owned' | 'pending' | 'archived' | 'discarded';

export type GarmentCondition = 'nuevo' | 'excelente' | 'bueno' | 'desgastado';

export interface Garment {
  id: string;
  name: string;
  category: CategoryKey;
  subcategory: SubcategoryKey;
  primaryColor: string;
  secondaryColors: string[];
  pattern: string;
  material: string;
  style: string | string[];
  season: Season[];
  occasions?: OccasionKey[];
  formality?: FormalityLevel | FormalityLevel[];
  status: GarmentStatus;
  condition?: GarmentCondition | string;
  brand?: string;
  price?: number;
  acquisitionDate?: string;
  notes?: string;
  tags: string[];
  imageUrl: string;
  wearCount: number;
  lastWornDate?: string;
  createdAt: string;
  updatedAt: string;
  objectiveTraits?: GarmentObjectiveTraits;
  personalPreference?: GarmentPersonalPreference;
  garmentCompatibility?: GarmentCompatibilitySettings;
}

export type OutfitFeedback = 'like' | 'love' | 'dislike';

export type DislikeReasonCode =
  | 'color_clash'
  | 'formality_mismatch'
  | 'style_mismatch'
  | 'season_weather'
  | 'proportion_silhouette'
  | 'garment_pair_avoid'
  | 'specific_piece_avoid'
  | 'not_for_me'
  | 'other';

export interface DislikedProposalRecord {
  id?: string;
  exactSignature: string;
  coreSignature: string;
  title: string;
  createdAt: string;
  rejectionCount?: number;
  lastRejectedAt?: string;
  reasons?: DislikeReasonCode[];
  note?: string;
  occasion?: OccasionKey;
  style?: string;
  seasons?: Season[];
  itemIds?: string[];
  problematicGarmentIds?: string[];
  colorPairs?: string[];
  subcategoryPairs?: string[];
  summaryRule?: string;
}

export interface Outfit {
  id: string;
  name: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId: string; // Obligatory when available in wardrobe
  bagId?: string;     // Optional
  accessoryIds: string[];
  rating: number; // 1-5
  feedback?: OutfitFeedback;
  favorite: boolean;
  season: Season[];
  style: string;
  occasion?: OccasionKey;
  notes?: string;
  harmonyReason?: string;
  source?: 'ai_auto' | 'ai_inspiration' | 'manual';
  inspirationId?: string;
  wearCount: number;
  lastWornDate?: string;
  createdAt: string;
  referenceImage?: string;
}

export interface ProposedOutfit {
  tempId: string;
  title: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
  stylingNote: string;
  harmonyReason: string;
  style: string;
  season?: Season[];
  occasion?: OccasionKey;
  feedback?: OutfitFeedback;
  trace?: OutfitDiagnosticTrace;
  anchorGarmentIds?: string[];
  highlightReason?: string;
  creativityLevel?: OutfitCreativityLevel;
}

export interface InspirationPiece {
  detectedOutfitIndex?: number;
  role: 'top' | 'bottom' | 'one_piece' | 'outerwear' | 'footwear' | 'bag' | 'accessory';
  descriptionOriginal: string;
  color: string;
  hasEquivalentInWardrobe: boolean;
  matchedGarmentId?: string;
  matchedGarmentName?: string;
  equivalenceNotes?: string;
}

export interface MissingShoppingPiece {
  name: string;
  category: CategoryKey | string;
  subcategory?: SubcategoryKey | string;
  recommendedColor: string;
  keyFeatures: string;
  priority: 'high' | 'medium' | 'low';
  whyNeeded: string;
  gapCovered?: string;
  unlockedOutfitsEstimate?: number;
  compatibleGarmentIds?: string[];
  ownedAlternativeId?: string;
  ownedAlternativeNote?: string;
}

export interface AdaptedOutfitProposal {
  detectedOutfitIndex?: number;
  title: string;
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
  explanation: string;
}

export interface InspirationLook {
  id: string;
  title: string;
  imageUrl: string;
  aestheticStyle: string;
  stylingRule: string;
  compatibilityScore: number;
  detectedOutfitsCount?: number;
  deconstructedPieces: InspirationPiece[];
  missingPiecesShopping: MissingShoppingPiece[];
  adaptedOutfits?: AdaptedOutfitProposal[];
  createdAt: string;
}

export interface ProductVerificationDetails {
  domainMatchesBrand: boolean;
  imageBelongsToPage: boolean;
  missingFields: string[];
  method: 'url_metadata' | 'store_json' | 'url_grounding' | 'manual_verified';
}

export interface VerifiedProduct {
  productId?: string;
  brand: string;
  name: string;
  price: number | null;
  currency?: string;
  color: string;
  productUrl: string;
  imageUrl: string;
  availability?: string;
  checkedAt: string;
  verified: boolean;
  verificationDetails?: ProductVerificationDetails;
}

export interface AlternativeProductProposal {
  id: string;
  store: string;
  brand: string;
  name: string;
  price: number | null;
  currency: string;
  color: string;
  imageUrl: string;
  productUrl: string;
  visualSimilarityScore: number | null;
  matchReasonCa: string;
  sourceMethod: 'store_api' | 'google_grounding' | 'store_json';
}

export interface StoreSearchLink {
  store: string;
  searchKeywords: string;
  styleAngle?: string;
  directSearchUrl: string;
  groundedLinks?: Array<{ title: string; uri: string }>;
}

export interface ProductAlternativesResponse {
  referenceImageUsed: string;
  visualCriteriaCa: string;
  esQuery: string;
  enQuery: string;
  alternatives: AlternativeProductProposal[];
  stores: StoreSearchLink[];
}

export interface ShoppingItem {
  id: string;
  title: string;
  category: CategoryKey;
  subcategory: SubcategoryKey;
  recommendedColor: string;
  cutsAndFeatures: string;
  priority: 'high' | 'medium' | 'low';
  maxBudget?: number;
  unlockedCombosCount: number;
  whyNeeded?: string;
  gapCovered?: string;
  compatibleGarmentIds?: string[];
  ownedAlternativeId?: string;
  ownedAlternativeNote?: string;
  referenceImageUrl?: string;
  notes?: string;
  source: 'capsule_gap' | 'inspiration' | 'manual' | 'replacement';
  verifiedProduct?: VerifiedProduct;
  createdAt: string;
}

export interface StylePreferences {
  predominantStyle: string;
  exploreStyles?: string[];
  customStyles?: string[];
  favoriteColors: string[];
  avoidedColors: string[];
  preferredGarments: string[];
  preferredSilhouettes: string[];
  preferredSeasons: Season[];
  budgetLevel: string;
  favoriteStores: string[];
  clothingSize: string;
  shoeSize: string;
  footwearPrefs: string;
  bagAndAccessoryPrefs: string;
}

export interface VirtualTryOnAssessment {
  id: string;
  userPhotoUrl: string;
  outfitId: string;
  outfitName: string;
  stylingOptions: {
    tuckedIn: boolean;
    rolledSleeves: boolean;
    outerwearOpen: boolean;
    customNote: string;
  };
  fitAssessment: string;
  proportionNotes: string;
  stylingTips: string[];
  isAiAnalysis: true;
  createdAt: string;
}

export type AnalysisPriority = 'high' | 'medium' | 'optional';

export type WardrobeGapType = 'functional' | 'combination' | 'style' | 'experimentation';

export interface WardrobeAnalysisHighlight {
  id: string;
  title: string;
  description: string;
  category?: CategoryKey;
  garmentIds: string[];
  metricLabel?: string;
  priority: AnalysisPriority;
}

export interface WardrobeRedundancyGroup {
  id: string;
  title: string;
  kind: 'functional_duplicate' | 'useful_variant' | 'imbalance';
  summary: string;
  garmentIds: string[];
  suggestion: string;
  priority: AnalysisPriority;
}

export interface WardrobeIsolatedPiece {
  garmentId: string;
  compatibleCount: number;
  reason: string;
  stylingHint: string;
  suggestedPartnerIds: string[];
  priority: AnalysisPriority;
}

export interface WardrobeUnexploredCombo {
  id: string;
  title: string;
  kind: 'unexplored' | 'cross_style' | 'elevate_basic' | 'layering';
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
  garmentIds: string[];
  occasion?: OccasionKey;
  style: string;
  season: Season[];
  reason: string;
  stylingNote: string;
  priority: AnalysisPriority;
}

export interface WardrobeGapRecommendation {
  id: string;
  title: string;
  gapType: WardrobeGapType;
  priority: AnalysisPriority;
  category: CategoryKey;
  subcategory: SubcategoryKey;
  recommendedColor: string;
  cutsAndFeatures: string;
  whyNeeded: string;
  justificationGarmentIds: string[];
  compatibleGarmentIds: string[];
  unlockedCombosEstimate: number;
  existingSubstituteId?: string;
  existingSubstituteNote?: string;
  targetStyle?: string;
}

export interface WardrobeStyleProfileSummary {
  currentStyleLabel: string;
  detectedStyles: Array<{ style: string; count: number }>;
  exploreStyles: string[];
  multiStyleBridgeIds: string[];
  styleDiversityNote: string;
}

export interface WardrobeAnalysisReport {
  generatedAt: string;
  garmentCount: number;
  outfitCount: number;
  aiEnriched: boolean;
  headline: string;
  dailySummary: string;
  dataNotes: string[];
  styleProfile: WardrobeStyleProfileSummary;
  worksWell: {
    strongCategories: WardrobeAnalysisHighlight[];
    versatilePieces: WardrobeAnalysisHighlight[];
    balancedHighlights: WardrobeAnalysisHighlight[];
  };
  toOptimize: {
    redundancies: WardrobeRedundancyGroup[];
    imbalances: WardrobeRedundancyGroup[];
    isolatedPieces: WardrobeIsolatedPiece[];
  };
  betterUse: {
    unexploredCombos: WardrobeUnexploredCombo[];
    styleMixIdeas: WardrobeAnalysisHighlight[];
  };
  realGaps: WardrobeGapRecommendation[];
}

// --- Fons d'armari & Secció «Anàlisis» ---

export type ReferencePieceRole = 'basic' | 'versatile' | 'special' | 'experimental';

export type ReferenceCategoryKey = CategoryKey | 'underwear' | 'sportswear';

export type ReferenceOccasionKey =
  | 'Diari'
  | 'Feina'
  | 'Informal'
  | 'Formal'
  | 'Esdeveniments'
  | 'Esport'
  | 'Descans'
  | 'Vacances'
  | string;

export interface ReferenceWardrobeEntry {
  id: string;
  category: ReferenceCategoryKey;
  subcategory: string;
  label: string;
  targetQuantity: number;
  styles: string[];
  occasions: string[];
  seasons: Season[];
  role: ReferencePieceRole;
  recommendedColors?: string[];
  fitOrCut?: string;
  matchKeywords?: string[];
  referenceImageUrl?: string;
  notes?: string;
}

export interface ReferenceWardrobeProfile {
  id: string;
  baseStyleHeadline: string;
  customStyles: string[];
  customOccasions: string[];
  entries: ReferenceWardrobeEntry[];
  updatedAt: string;
}

export interface DismissedDuplicateRule {
  pairKey: string;
  garmentIds: [string, string];
  action: 'dismissed' | 'useful_variant';
  createdAt: string;
}

export type DuplicateClassification =
  | 'very_likely_duplicate'
  | 'functional_redundancy'
  | 'useful_variant';

export type ConfidenceLevel = 'Alta' | 'Mitjana' | 'Baixa';

export type GapSeverity = 'important' | 'moderate' | 'optional';

export interface WardrobeAnalyticsFilters {
  style: string;
  occasion: string;
  season: 'all' | Season;
  category: 'all' | ReferenceCategoryKey;
}

export interface CategoryComparisonRow {
  category: ReferenceCategoryKey;
  label: string;
  realCount: number;
  referenceTarget: number;
  coveragePercent: number;
  delta: number;
  status: 'balanced' | 'excess' | 'gap' | 'not_in_reference';
  garmentIds: string[];
}

export interface PieceColorCount {
  color: string;
  count: number;
  garmentIds: string[];
}

export interface PieceComparisonRow {
  entryId: string;
  category: ReferenceCategoryKey;
  subcategory: string;
  label: string;
  fitOrCut?: string;
  referenceImageUrl?: string;
  recommendedColors: string[];
  realCount: number;
  referenceTarget: number;
  delta: number;
  status: 'balanced' | 'excess' | 'gap';
  matchedReferenceColors: string[];
  missingReferenceColors: string[];
  colorBreakdown: PieceColorCount[];
  garmentIds: string[];
}

export interface StyleStatRow {
  style: string;
  uniqueCount: number;
  sharePercent: number;
  referenceTarget: number;
  delta: number;
  garmentIds: string[];
}

export interface OccasionStatRow {
  occasion: string;
  uniqueCount: number;
  assignmentSharePercent: number;
  referenceTarget: number;
  delta: number;
  subcategoryVariety: number;
  garmentIds: string[];
}

export interface SeasonStatRow {
  season: Season;
  label: string;
  uniqueCount: number;
  sharePercent: number;
  referenceTarget: number;
  delta: number;
  categoryVariety: number;
  garmentIds: string[];
}

export interface CategorySeasonMatrixRow {
  category: ReferenceCategoryKey;
  label: string;
  totalInCategory: number;
  bySeason: Record<Season, number>;
  missingSeasonCount: number;
  lowestSeason?: Season;
}

export interface DuplicateComparisonItem {
  pairKey: string;
  garmentAId: string;
  garmentBId: string;
  category: CategoryKey;
  classification: DuplicateClassification;
  reason: string;
  confidence: ConfidenceLevel;
  matchingSignals: string[];
  isUserReclassified?: boolean;
}

export interface WardrobeGapItem {
  id: string;
  severity: GapSeverity;
  entryId: string;
  category: ReferenceCategoryKey;
  subcategory: string;
  label: string;
  fitOrCut?: string;
  referenceImageUrl?: string;
  recommendedColors: string[];
  currentColors: string[];
  missingReferenceColors: string[];
  matchedGarmentIds: string[];
  currentCount: number;
  referenceCount: number;
  difference: number;
  affectedStyles: string[];
  affectedOccasions: string[];
  affectedSeasons: Season[];
  justification: string;
  existingSubstitutes: Array<{ garmentId: string; note: string }>;
  coverageNote?: string;
}

export interface ExcessImbalanceItem {
  id: string;
  kind:
    | 'piece_excess'
    | 'color_excess_in_piece'
    | 'unplanned_piece_type'
    | 'category_excess'
    | 'style_concentration'
    | 'similar_variants'
    | 'seasonal_imbalance'
    | 'occasion_imbalance';
  title: string;
  metric: string;
  summary: string;
  category?: ReferenceCategoryKey;
  subcategory?: string;
  pieceLabel?: string;
  referenceImageUrl?: string;
  colorBreakdown?: PieceColorCount[];
  garmentIds: string[];
}

export interface UnclassifiedGarmentSuggestion {
  garmentId: string;
  missingFields: Array<'style' | 'season' | 'occasions'>;
  suggestedStyle?: string[];
  suggestedSeason?: Season[];
  suggestedOccasions?: OccasionKey[];
  confidence: ConfidenceLevel;
  reason: string;
}

export interface WardrobeAnalyticsReport {
  generatedAt: string;
  filtersApplied: WardrobeAnalyticsFilters;
  summary: {
    totalOwnedGarments: number;
    filteredUniqueGarments: number;
    categoriesCovered: number;
    totalReferenceCategories: number;
    referenceTotalTarget: number;
    coveragePercent: number;
    categoriesWithExcess: number;
    categoriesWithGaps: number;
    possibleDuplicatesCount: number;
    pendingClassificationCount: number;
    missingStyleCount: number;
    missingSeasonCount: number;
    missingOccasionCount: number;
    categoryComparisons: CategoryComparisonRow[];
    pieceComparisons: PieceComparisonRow[];
  };
  styleStats: {
    totalUniqueInScope: number;
    multiStyleGarmentCount: number;
    pendingClassificationCount: number;
    predominantStyles: string[];
    underrepresentedStyles: string[];
    items: StyleStatRow[];
  };
  occasionStats: {
    totalUniqueInScope: number;
    totalAssignments: number;
    multiOccasionGarmentCount: number;
    pendingClassificationCount: number;
    wellCoveredOccasions: string[];
    lowVarietyOccasions: string[];
    gapOccasions: string[];
    items: OccasionStatRow[];
  };
  seasonStats: {
    totalUniqueInScope: number;
    pendingClassificationCount: number;
    lowestVarietySeasons: Season[];
    global: SeasonStatRow[];
    byCategory: CategorySeasonMatrixRow[];
  };
  duplicates: {
    items: DuplicateComparisonItem[];
    dismissedCount: number;
    reclassifiedCount: number;
  };
  gaps: {
    items: WardrobeGapItem[];
  };
  excessesAndImbalances: {
    items: ExcessImbalanceItem[];
  };
  unclassifiedSuggestions: {
    items: UnclassifiedGarmentSuggestion[];
  };
}

// --- Personal Preferences, Color Compatibility Matrix, Rotation & Diagnostics ---

export type PreferenceOrigin = 'manual' | 'outfit_feedback' | 'accumulated_learning';

export type PreferenceLevel = 'explicit_prohibition' | 'strong_preference' | 'exploratory';

export type PreferencePolarity = 'positive' | 'negative' | 'neutral';

export type ColorCompatibilityState =
  | 'preferred'
  | 'accepted'
  | 'neutral_unknown'
  | 'low_preference'
  | 'rejected'
  | 'explicitly_prohibited';

export interface ScoredPreferenceRule<T = string> {
  key: T;
  label?: string;
  polarity: PreferencePolarity;
  level: PreferenceLevel;
  origin: PreferenceOrigin;
  weight: number; // 0..1 intensity
  confidence: number; // 0..1 progressive confidence
  evidenceCount: number;
  updatedAt: string;
}

export interface ColorPairRule {
  pairKey: string; // sorted normalized pair: colorA|colorB
  colorA: string;
  colorB: string;
  state: ColorCompatibilityState;
  level: PreferenceLevel;
  origin: PreferenceOrigin;
  confidence: number; // 0..1
  evidenceCount: number;
  positiveCount?: number;
  negativeCount?: number;
  updatedAt: string;
}

export interface RecommendationScoreWeights {
  personalPreferences: number; // default 0.35
  personalColorHarmony: number; // default 0.25
  occasionAndStyleFit: number; // default 0.15
  silhouetteAndProportions: number; // default 0.10
  underusedGarmentRotation: number; // default 0.10
  proposalDiversity: number; // default 0.05
}

export interface OccasionPreferenceRule {
  occasion: OccasionKey;
  preferredStyles: string[];
  avoidedStyles: string[];
  preferredFormalities: FormalityLevel[];
  avoidedGarmentTypes: string[];
  origin: PreferenceOrigin;
  updatedAt: string;
}

export interface PersonalPreferencesProfile {
  version: number;
  updatedAt: string;
  colors: {
    preferredColors: ScoredPreferenceRule<string>[];
    dislikedColors: ScoredPreferenceRule<string>[];
    colorPairRules: ColorPairRule[];
    temperaturePref: 'warm' | 'cool' | 'neutral' | 'any';
    contrastPref: 'soft' | 'medium' | 'bold' | 'any';
    monochromeVsMulticolor: 'monochrome' | 'multicolor' | 'balanced' | 'any';
    saturationPref: 'muted' | 'medium' | 'vivid' | 'any';
    luminosityPref: 'light' | 'medium' | 'dark' | 'any';
    patternPref: 'plain_dominant' | 'balanced' | 'patterned_friendly' | 'any';
  };
  garmentsAndSilhouettes: {
    preferredGarmentTypes: ScoredPreferenceRule<string>[];
    dislikedGarmentTypes: ScoredPreferenceRule<string>[];
    dislikedGarmentIds: ScoredPreferenceRule<string>[];
    preferredSilhouettes: ScoredPreferenceRule<string>[];
    dislikedSilhouettes: ScoredPreferenceRule<string>[];
    preferredProportions: ScoredPreferenceRule<string>[];
    preferredCategoryPairings: ScoredPreferenceRule<string>[];
    rejectedCategoryPairings: ScoredPreferenceRule<string>[];
    rejectedGarmentPairings: ScoredPreferenceRule<string>[];
  };
  styleAndOccasion: {
    preferredStyles: ScoredPreferenceRule<string>[];
    avoidedStyles: ScoredPreferenceRule<string>[];
    usualFormality: FormalityLevel[];
    occasionPreferences: Partial<Record<OccasionKey, OccasionPreferenceRule>>;
  };
  scoringWeights?: RecommendationScoreWeights;
  compatibilityMatrix?: CompatibilityMatrixRule[];
  silhouettePrefs?: {
    cutRatings?: Record<string, PreferenceScale6>;
    volumePairRules?: SilhouetteVolumeRule[];
    fitNote?: string;
  };
  fabricPrefs?: {
    textureRatings?: Record<string, PreferenceScale6>;
    materialNotes?: string;
  };
  layeringPrefs?: {
    layerPreference?: 'minimal_layers' | 'balanced' | 'rich_layering' | 'any';
    comboStyleRatings?: Record<string, PreferenceScale6>;
    allowSocksOverTights?: boolean;
  };
  quizState?: VisualStyleQuizState;
  manualRatings?: Record<string, PreferenceScale6>;
  customStyles?: string[];
}

export type PreferenceScale6 =
  | 'love'
  | 'like'
  | 'neutral'
  | 'dislike'
  | 'never'
  | 'unknown';

export type LayerRoleKey = 'first_layer' | 'second_layer' | 'third_layer';

export type GarmentSilhouetteCut =
  | 'fitted'
  | 'straight'
  | 'relaxed'
  | 'oversize'
  | 'structured'
  | 'fluid';

export type GarmentVolumeProportion =
  | 'slim'
  | 'balanced'
  | 'voluminous'
  | 'cropped'
  | 'longline';

export type GarmentStructureLevel = 'unstructured' | 'medium' | 'structured';

export type GarmentWeight = 'light' | 'medium' | 'heavy';

export type ColorTemperature = 'warm' | 'cool' | 'neutral';
export type ColorLuminosity = 'light' | 'medium' | 'dark';
export type ColorSaturation = 'muted' | 'medium' | 'vivid';

export interface GarmentObjectiveTraits {
  colorTemperature?: ColorTemperature;
  undertone?: ColorTemperature;
  luminosity?: ColorLuminosity;
  saturation?: ColorSaturation;
  silhouette?: GarmentSilhouetteCut;
  volumeProportion?: GarmentVolumeProportion;
  structureLevel?: GarmentStructureLevel;
  garmentWeight?: GarmentWeight;
  primaryLayerRole?: LayerRoleKey;
  alternativeLayerRoles?: LayerRoleKey[];
}

export interface GarmentPersonalPreference {
  scale?: PreferenceScale6;
  note?: string;
  updatedAt?: string;
}

export interface GarmentExceptionRule {
  id: string;
  ruleType: 'compatibility_override' | 'style_override' | 'color_override';
  targetKey?: string;
  allowCombination: boolean;
  note?: string;
  updatedAt?: string;
}

export interface GarmentCompatibilitySettings {
  preferredPartnerColors?: string[];
  avoidedPartnerColors?: string[];
  compatibleCategories?: string[];
  incompatibleCategories?: string[];
  preferredPartnerIds?: string[];
  avoidedPartnerIds?: string[];
  allowDespiteGeneralRule?: boolean;
  restrictionsNote?: string;
  exceptions?: GarmentExceptionRule[];
}

export type CompatibilityMatrixState =
  | 'preferred'
  | 'compatible'
  | 'not_preferred'
  | 'prohibited'
  | 'undefined';

export interface CompatibilityRuleCondition {
  styles?: string[];
  occasions?: OccasionKey[];
  seasons?: Season[];
  formalities?: FormalityLevel[];
}

export interface CompatibilityMatrixRule {
  id: string;
  categoryA: string;
  categoryB: string;
  pairKey: string;
  state: CompatibilityMatrixState;
  conditions?: CompatibilityRuleCondition;
  note?: string;
  origin: PreferenceOrigin;
  updatedAt: string;
}

export interface CompatibilityRuleContradiction {
  id: string;
  severity: 'warning' | 'conflict';
  titleCa: string;
  descriptionCa: string;
  suggestionCa: string;
  affectedIds?: string[];
  ruleIds?: string[];
}

export interface SilhouetteVolumeRule {
  id: string;
  topVolume: string;
  bottomVolume: string;
  state: CompatibilityMatrixState;
  note?: string;
}

export interface VisualStyleQuizState {
  completedSteps: string[];
  skippedSteps: string[];
  currentStepIndex: number;
  moodboardIds: string[];
  completedAt?: string;
  updatedAt?: string;
}

export type OutfitCreativityLevel = 'safe' | 'balanced' | 'exploratory';

export interface AnchorCompatibilityCheckResult {
  valid: boolean;
  errorsCa: string[];
  warningsCa: string[];
  reasonCodes: string[];
}

export interface GarmentRotationStats {
  garmentId: string;
  appearancesInProposals: number;
  openProposalsCount: number;
  positiveRatings: number;
  negativeRatings: number;
  lastAppearedAt?: string;
  eligibleNotSelectedCount: number;
  savedOutfitsCount: number;
  lastUpdatedAt: string;
}

export type GarmentExposureStatus =
  | 'never_appeared'
  | 'rarely_appeared'
  | 'balanced'
  | 'over_exposed'
  | 'repeatedly_disliked'
  | 'no_valid_combinations';

export interface GarmentCoverageEntry {
  garmentId: string;
  name: string;
  category: CategoryKey;
  primaryColor: string;
  wearCount: number;
  appearancesInProposals: number;
  openProposalsCount: number;
  savedOutfitsCount: number;
  positiveRatings: number;
  negativeRatings: number;
  eligibleNotSelectedCount: number;
  status: GarmentExposureStatus;
  realLifeUnderworn: boolean;
  generatorUnderexposed: boolean;
  validCombosCount?: number;
  conflictReason?: string;
}

export interface WardrobeCoverageDiagnostics {
  generatedAt: string;
  totalOwnedGarments: number;
  eligibleGarmentsCount: number;
  candidatePoolSize: number;
  neverAppearedIds: string[];
  rarelyAppearedIds: string[];
  overExposedIds: string[];
  noValidCombosIds: string[];
  inRejectedOutfitsIds: string[];
  realLifeUnderwornIds: string[];
  underusedColors: Array<{ color: string; ownedCount: number; appearances: number }>;
  underusedCategories: Array<{ category: CategoryKey; ownedCount: number; appearances: number }>;
  entries: GarmentCoverageEntry[];
}

export interface OutfitDimensionScores {
  personalPreferences: number; // 0..100
  personalColorHarmony: number; // 0..100
  occasionAndStyleFit: number; // 0..100
  silhouetteAndProportions: number; // 0..100
  underusedGarmentRotation: number; // 0..100
  proposalDiversity: number; // 0..100
}

export interface DiscardedCandidateSummary {
  reasonCode:
    | 'phase_a_mandatory_rule'
    | 'explicit_prohibition'
    | 'below_quality_threshold'
    | 'semantic_duplicate'
    | 'disliked_signature';
  label: string;
  count: number;
  sampleTitle?: string;
}

export interface OutfitDiagnosticTrace {
  garmentIds: string[];
  passedMandatoryRules: string[];
  totalScore: number; // 0..100
  dimensionScores: OutfitDimensionScores;
  appliedPreferences: string[];
  penaltiesApplied: string[];
  selectionReason: string;
  discardedSummary?: DiscardedCandidateSummary[];
}


