import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Heart,
  ThumbsUp,
  ThumbsDown,
  Copy,
  Trash2,
  CalendarCheck,
  CheckCircle2,
  Shuffle,
  RefreshCw,
  Check,
  X,
  Upload,
  Plus,
  AlertCircle,
  Edit3,
  Store,
  ExternalLink,
  ShoppingBag,
  Palette,
  Shirt,
  ChevronDown,
  ChevronUp,
  Activity,
  ShieldBan,
  Lock,
  Search,
} from 'lucide-react';
import {
  Outfit,
  OutfitFeedback,
  ProposedOutfit,
  Garment,
  StylePreferences,
  InspirationLook,
  Season,
  VirtualTryOnAssessment,
  ShoppingItem,
  CategoryKey,
  SubcategoryKey,
  AlternativeProductProposal,
  OccasionKey,
  DislikeReasonCode,
  DislikedProposalRecord,
  PersonalPreferencesProfile,
  GarmentRotationStats,
  WardrobeCoverageDiagnostics,
  DiscardedCandidateSummary,
  OutfitCreativityLevel,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { storage } from '../services/storage';
import { compressUploadedImage } from '../utils/imageCrop';
import { OCCASION_OPTIONS, getAllAvailableStyles } from '../utils/garmentPrefill';
import { computeWardrobeCoverageDiagnostics, extractGarmentIdsFromLook } from '../utils/wardrobeRotation';
import {
  DISLIKE_REASON_OPTIONS,
  OutfitPieceMismatchSuggestion,
  OutfitReplaceableSlot,
  WardrobeGapSuggestion,
  areSameColorSwatch,
  buildDislikedFeedbackMetadata,
  buildLearnedFeedbackProfile,
  detectOutfitMismatchSuggestions,
  doesItemMatchSelectedColors,
  filterSavedOutfits,
  formatDislikeSummaryCa,
  generateOutfitStylingNotes,
  getOutfitCoreSignature,
  getOutfitExactSignature,
  getSeasonFromDate,
  hasAtemporalSeason,
  hasNavyBlackConflict,
  hasPantsInOutfit,
  hasTightsInOutfit,
  inferSavedOutfitOccasions,
  isOutfitInDislikedList,
  isPetoOrPichiGarment,
  isTightsGarment,
  isWinterOutfitMode,
  needsTightsForOutfit,
  normalizeCanonicalOccasion,
  normalizeSeasonsForUi,
  sanitizeOutfitAccessoryTights,
  validateAnchorGarmentsCompatibility,
} from '../utils/outfitRules';
import {
  WARDROBE_CATEGORY_KEYS,
  getSortedCategoryKeys,
  groupAndSortGarmentsByCategory,
} from '../utils/personalPreferences';

function inferExtraColorHex(colorName: string): string {
  const low = colorName.toLowerCase();
  if (/mostassa|mostaza|mustard|groc|amarillo|or\b|daurat|dorado/.test(low)) return '#D4A017';
  if (/vermell|rojo|roja|red|cirera/.test(low)) return '#B9382C';
  if (/lila|lavanda|morat|morado|violet|malva|alberginia/.test(low)) return '#9B7BB8';
  if (/verd|verde|green|esmeralda|menta/.test(low)) return '#4A7C59';
  if (/blau|azul|blue|cobalt|indigo/.test(low)) return '#3B6EA5';
  if (/taronja|naranja|orange|coral/.test(low)) return '#D97336';
  if (/talp|taupe|topo|vison/.test(low)) return '#8E7F74';
  if (/platej|plata|silver/.test(low)) return '#B8BDC4';
  return '#C8BEB0';
}

type MissingSlotKey = OutfitReplaceableSlot;

interface StoreTargetSelection {
  key: string;
  mode: 'missing' | 'replace';
  slot: MissingSlotKey;
  garmentId?: string;
  mismatchReason?: string;
}

interface StoreTargetOption extends StoreTargetSelection {
  label: string;
}

interface StoreInspirationLink {
  store: string;
  searchKeywords: string;
  styleAngle?: string;
  directSearchUrl: string;
  groundedLinks?: { title: string; uri: string }[];
}

interface StoreInspirationResult {
  missingSlot: MissingSlotKey;
  mode?: 'missing' | 'replace';
  replacingGarmentId?: string;
  replacingGarmentName?: string;
  mismatchReason?: string;
  recommendedPieceName: string;
  category: CategoryKey | string;
  recommendedColor: string;
  keyFeatures: string;
  searchQuery: string;
  enQuery?: string;
  referenceImageUsed?: string;
  whyItCompletesOutfit: string;
  alternatives?: AlternativeProductProposal[];
  stores: StoreInspirationLink[];
  addedToShopping?: boolean;
  addedAlternativeIds?: string[];
}

const TARGET_STORES = ['Zara', 'Mango', 'Massimo Dutti', 'ASOS', 'COS', 'Arket'] as const;

const PRESET_PALETTES: {
  id: string;
  labelEs: string;
  labelCa: string;
  colors: string[];
  swatches: string[];
}[] = [
  {
    id: 'all',
    labelEs: 'Cualquier paleta',
    labelCa: 'Qualsevol paleta',
    colors: [],
    swatches: ['#FAF8F5', '#D6C8B4', '#6E655B', '#1E1D1B'],
  },
  {
    id: 'warm_neutrals',
    labelEs: 'Neutros cálidos',
    labelCa: 'Neutres càlids',
    colors: ['Blanco roto', 'Beige', 'Arena', 'Camel', 'Marrón'],
    swatches: ['#F7F3EC', '#E3D5C1', '#C5A47E', '#6B4830'],
  },
  {
    id: 'cool_monochrome',
    labelEs: 'Monocromo frío',
    labelCa: 'Monocrom fred',
    colors: ['Blanco', 'Gris', 'Negro'],
    swatches: ['#FFFFFF', '#D1D5DB', '#4B5563', '#1E1D1B'],
  },
  {
    id: 'navy_cream',
    labelEs: 'Marino y crema',
    labelCa: 'Blau marí i crema',
    colors: ['Azul marino', 'Crudo', 'Beige', 'Camel'],
    swatches: ['#1B2A4A', '#F5EFE4', '#DFCFAF', '#B68A59'],
  },
  {
    id: 'earth_olive',
    labelEs: 'Tierra y oliva',
    labelCa: 'Terra i oliva',
    colors: ['Verde oliva', 'Caqui', 'Terracota', 'Crudo', 'Marrón'],
    swatches: ['#5F6B4E', '#A89F81', '#B56345', '#F3ECE0'],
  },
  {
    id: 'soft_accents',
    labelEs: 'Tonos suaves',
    labelCa: 'Tocs suaus',
    colors: ['Rosa suave', 'Azul cielo', 'Crudo', 'Gris'],
    swatches: ['#E2BFC4', '#A7C3D9', '#F5EFE4', '#B5B0A8'],
  },
];

const CUSTOM_PALETTE_COLORS: {
  value: string;
  labelEs: string;
  labelCa: string;
  hex: string;
}[] = [
  { value: 'Blanco', labelEs: 'Blanco', labelCa: 'Blanc', hex: '#FFFFFF' },
  { value: 'Crudo', labelEs: 'Crudo / Beige', labelCa: 'Cru / Beix', hex: '#EDE4D3' },
  { value: 'Camel', labelEs: 'Camel', labelCa: 'Camel', hex: '#C19A6B' },
  { value: 'Marrón', labelEs: 'Marrón', labelCa: 'Marró', hex: '#6B4423' },
  { value: 'Gris', labelEs: 'Gris', labelCa: 'Gris', hex: '#8E9299' },
  { value: 'Negro', labelEs: 'Negro', labelCa: 'Negre', hex: '#1E1D1B' },
  { value: 'Azul marino', labelEs: 'Azul marino', labelCa: 'Blau marí', hex: '#1B2A4A' },
  { value: 'Azul cielo', labelEs: 'Azul cielo', labelCa: 'Blau cel', hex: '#9BBCD6' },
  { value: 'Verde oliva', labelEs: 'Verde oliva', labelCa: 'Verd oliva', hex: '#5D6B4A' },
  { value: 'Burdeos', labelEs: 'Burdeos', labelCa: 'Bordeus', hex: '#6D2332' },
  { value: 'Terracota', labelEs: 'Terracota', labelCa: 'Terracota', hex: '#B85D43' },
  { value: 'Rosa suave', labelEs: 'Rosa suave', labelCa: 'Rosa suau', hex: '#E4BFC4' },
];

interface OutfitsViewProps {
  outfits: Outfit[];
  proposals: ProposedOutfit[];
  garments: Garment[];
  preferences: StylePreferences;
  inspirations: InspirationLook[];
  onOpenCreateOutfit: () => void;
  onEditOutfit: (outfit: Outfit) => void;
  onEditProposal: (proposal: ProposedOutfit) => void;
  onUpdateProposals: (next: ProposedOutfit[]) => void;
  onSaveOutfit: (outfit: Outfit) => void;
  onDuplicateOutfit: (id: string) => void;
  onDeleteOutfit: (id: string) => void;
  onRecordWorn: (id: string) => void;
  onToggleFavorite: (outfit: Outfit) => void;
  onAddShoppingItem: (item: ShoppingItem) => void;
}

export const OutfitsView: React.FC<OutfitsViewProps> = ({
  outfits,
  proposals,
  garments,
  preferences,
  inspirations,
  onOpenCreateOutfit,
  onEditOutfit,
  onEditProposal,
  onUpdateProposals,
  onSaveOutfit,
  onDuplicateOutfit,
  onDeleteOutfit,
  onRecordWorn,
  onToggleFavorite,
  onAddShoppingItem,
}) => {
  const { t } = useI18n();

  const [subView, setSubView] = useState<'stylist' | 'saved' | 'tryon'>('stylist');
  const [feedbackFilter, setFeedbackFilter] = useState<'all' | OutfitFeedback>('all');
  const [savedOccasions, setSavedOccasions] = useState<OccasionKey[]>([]);
  const [savedSeasons, setSavedSeasons] = useState<Season[]>([]);
  const [savedStyles, setSavedStyles] = useState<string[]>([]);
  const [savedPaletteIds, setSavedPaletteIds] = useState<string[]>([]);
  const [savedCustomColors, setSavedCustomColors] = useState<string[]>([]);
  const [savedAnchorGarmentIds, setSavedAnchorGarmentIds] = useState<string[]>([]);
  const [showSavedPiecePicker, setShowSavedPiecePicker] = useState(false);
  const [savedPieceSearchQuery, setSavedPieceSearchQuery] = useState('');
  const [savedPieceCategoryFilter, setSavedPieceCategoryFilter] = useState<'all' | CategoryKey>('all');
  const [justWornOutfitId, setJustWornOutfitId] = useState<string | null>(null);
  const [confirmDeleteOutfitId, setConfirmDeleteOutfitId] = useState<string | null>(null);

  // Notes inline draft state
  const [savedNoteDrafts, setSavedNoteDrafts] = useState<Record<string, string>>({});
  const [proposalNoteDrafts, setProposalNoteDrafts] = useState<Record<string, string>>({});

  // Automatic AI Stylist State (defaults to current season by date)
  const [selectedSeasons, setSelectedSeasons] = useState<Season[]>(() => [
    getSeasonFromDate(),
  ]);
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [selectedOccasions, setSelectedOccasions] = useState<OccasionKey[]>(['Diari']);
  const [selectedPaletteIds, setSelectedPaletteIds] = useState<string[]>([]);
  const [customPaletteColors, setCustomPaletteColors] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [adaptingProposalId, setAdaptingProposalId] = useState<string | null>(null);
  const [stylistError, setStylistError] = useState<string | null>(null);

  // Garment-anchored generation controls
  const [generatorMode, setGeneratorMode] = useState<'free' | 'anchor'>('free');
  const [anchorGarmentIds, setAnchorGarmentIds] = useState<string[]>([]);
  const [anchorSearchQuery, setAnchorSearchQuery] = useState('');
  const [anchorCategoryFilter, setAnchorCategoryFilter] = useState<'all' | CategoryKey>('all');
  const [anchorColorFilter, setAnchorColorFilter] = useState<string>('all');
  const [anchorSeasonFilter, setAnchorSeasonFilter] = useState<'all' | Season>('all');
  const [creativityLevel, setCreativityLevel] = useState<OutfitCreativityLevel>('balanced');
  const [proposalCount, setProposalCount] = useState<number>(10);

  // Store Inspiration & Alternative Piece Search State
  const [openStoreDrawerForId, setOpenStoreDrawerForId] = useState<string | null>(null);
  const [selectedStoreTargetByProp, setSelectedStoreTargetByProp] = useState<
    Record<string, StoreTargetSelection>
  >({});
  const [selectedStoresByProp, setSelectedStoresByProp] = useState<
    Record<string, string[]>
  >({});
  const [searchingStoreForPropId, setSearchingStoreForPropId] = useState<string | null>(null);
  const [storeResultsByProp, setStoreResultsByProp] = useState<
    Record<string, StoreInspirationResult>
  >({});
  const [storeErrorByProp, setStoreErrorByProp] = useState<Record<string, string>>({});
  const [suggestedWardrobeGap, setSuggestedWardrobeGap] =
    useState<WardrobeGapSuggestion | null>(null);
  const [gapStoreResult, setGapStoreResult] = useState<StoreInspirationResult | null>(null);
  const [isSearchingGapStore, setIsSearchingGapStore] = useState(false);
  const [gapStoreError, setGapStoreError] = useState('');

  // Virtual Try-On State
  const [userPhoto, setUserPhoto] = useState<string | null>(null);
  const [selectedTryOnOutfitId, setSelectedTryOnOutfitId] = useState<string>('');
  const [tuckedIn, setTuckedIn] = useState(true);
  const [rolledSleeves, setRolledSleeves] = useState(false);
  const [outerwearOpen, setOuterwearOpen] = useState(true);
  const [tryOnCustomNote, setTryOnCustomNote] = useState('');
  const [isAssessingTryOn, setIsAssessingTryOn] = useState(false);
  const [tryOnError, setTryOnError] = useState<string | null>(null);
  const [tryOnResult, setTryOnResult] = useState<VirtualTryOnAssessment | null>(
    () => storage.getTryOnHistory()[0] || null
  );

  // Learned Dislike Feedback State
  const [dislikedRecords, setDislikedRecords] = useState<DislikedProposalRecord[]>(() =>
    storage.getDislikedProposals()
  );
  const [dislikeDraftForId, setDislikeDraftForId] = useState<string | null>(null);
  const [dislikeReasons, setDislikeReasons] = useState<DislikeReasonCode[]>([]);
  const [dislikeProblemIds, setDislikeProblemIds] = useState<string[]>([]);
  const [dislikeNote, setDislikeNote] = useState('');
  const [dislikeErrorHint, setDislikeErrorHint] = useState<string | null>(null);

  const [savedDislikePromptId, setSavedDislikePromptId] = useState<string | null>(null);
  const [savedDislikeReasons, setSavedDislikeReasons] = useState<DislikeReasonCode[]>([]);
  const [savedDislikeProblemIds, setSavedDislikeProblemIds] = useState<string[]>([]);
  const [savedDislikeNote, setSavedDislikeNote] = useState('');
  const [showLearnedRules, setShowLearnedRules] = useState(false);

  // Personal Preferences, Rotation & Optional Diagnostic Mode State
  const [diagnosticMode, setDiagnosticMode] = useState(false);
  const [coverageDiagnostics, setCoverageDiagnostics] =
    useState<WardrobeCoverageDiagnostics | null>(null);
  const [discardedSummary, setDiscardedSummary] = useState<DiscardedCandidateSummary[]>([]);
  const [personalProfile, setPersonalProfile] = useState<PersonalPreferencesProfile>(() =>
    storage.getPersonalPreferencesProfile()
  );
  const [rotationStats, setRotationStats] = useState<Record<string, GarmentRotationStats>>(() =>
    storage.getGarmentRotationStats()
  );

  useEffect(() => {
    const syncStorage = () => {
      setDislikedRecords(storage.getDislikedProposals());
      setPersonalProfile(storage.getPersonalPreferencesProfile());
      setRotationStats(storage.getGarmentRotationStats());
    };
    window.addEventListener('mcw_storage_updated', syncStorage);
    return () => window.removeEventListener('mcw_storage_updated', syncStorage);
  }, []);

  const ownedGarments = garments.filter((g) => g.status === 'owned');
  const getGarment = (id?: string) => (id ? garments.find((g) => g.id === id) : undefined);

  const selectedAnchorGarments = React.useMemo(
    () =>
      anchorGarmentIds
        .map((id) => ownedGarments.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g)),
    [anchorGarmentIds, ownedGarments]
  );

  const anchorValidation = React.useMemo(() => {
    if (generatorMode !== 'anchor' || selectedAnchorGarments.length === 0) {
      return { valid: true, errorsCa: [] as string[], warningsCa: [] as string[], reasonCodes: [] as string[] };
    }
    const effSeasons = hasAtemporalSeason(selectedSeasons)
      ? ['primavera', 'estiu', 'tardor', 'hivern']
      : selectedSeasons;
    return validateAnchorGarmentsCompatibility(selectedAnchorGarments, {
      occasion: selectedOccasions[0] || 'Diari',
      occasions: selectedOccasions,
      effectiveSeasons: effSeasons,
      personalPreferences: personalProfile,
    });
  }, [generatorMode, selectedAnchorGarments, selectedOccasions, selectedSeasons, personalProfile]);

  const anchorFilterColors = React.useMemo(() => {
    const set = new Set<string>();
    ownedGarments.forEach((g) => {
      if (g.primaryColor?.trim()) set.add(g.primaryColor.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ca'));
  }, [ownedGarments]);

  const filteredAnchorPickerGarments = React.useMemo(() => {
    const q = anchorSearchQuery.trim().toLowerCase();
    return ownedGarments.filter((g) => {
      if (anchorCategoryFilter !== 'all' && g.category !== anchorCategoryFilter) return false;
      if (
        anchorColorFilter !== 'all' &&
        (g.primaryColor || '').trim().toLowerCase() !== anchorColorFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        anchorSeasonFilter !== 'all' &&
        Array.isArray(g.season) &&
        !g.season.includes(anchorSeasonFilter) &&
        !g.season.includes('atemporal')
      ) {
        return false;
      }
      if (q) {
        const hay = `${g.name} ${g.primaryColor} ${g.subcategory} ${g.material || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [ownedGarments, anchorSearchQuery, anchorCategoryFilter, anchorColorFilter, anchorSeasonFilter]);

  const sortedWardrobeCategoryKeys = React.useMemo(
    () => getSortedCategoryKeys(WARDROBE_CATEGORY_KEYS, t.categories),
    [t.categories]
  );

  const groupedAnchorPickerGarments = React.useMemo(
    () => groupAndSortGarmentsByCategory(filteredAnchorPickerGarments, t.categories),
    [filteredAnchorPickerGarments, t.categories]
  );

  const handleToggleAnchorGarment = (id: string) => {
    setAnchorGarmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const liveCoverageDiagnostics = React.useMemo(() => {
    if (!diagnosticMode) return null;
    if (coverageDiagnostics) return coverageDiagnostics;
    return computeWardrobeCoverageDiagnostics({
      ownedGarments: ownedGarments.map((g) => ({
        id: g.id,
        name: g.name,
        category: g.category,
        subcategory: g.subcategory,
        primaryColor: g.primaryColor,
        wearCount: g.wearCount,
        status: g.status,
      })),
      rotationStats,
      savedOutfits: outfits,
      openProposals: proposals,
      dislikedRecords,
    });
  }, [
    diagnosticMode,
    coverageDiagnostics,
    ownedGarments,
    rotationStats,
    outfits,
    proposals,
    dislikedRecords,
  ]);

  const learnedProfile = React.useMemo(
    () => buildLearnedFeedbackProfile(dislikedRecords, outfits, ownedGarments),
    [dislikedRecords, outfits, ownedGarments]
  );

  const availableStoreChoices = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const s of [...TARGET_STORES, ...(preferences.favoriteStores || [])]) {
      const clean = String(s || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values());
  }, [preferences.favoriteStores]);

  const availableStyleOptions = React.useMemo(
    () => getAllAvailableStyles(preferences, ownedGarments),
    [preferences, ownedGarments]
  );

  const extractOutfitItems = (o: {
    onePieceId?: string;
    topId?: string;
    bottomId?: string;
    midLayerId?: string;
    outerwearId?: string;
    footwearId?: string;
    bagId?: string;
    accessoryIds?: string[];
  }): Garment[] =>
    [
      o.onePieceId,
      o.topId,
      o.bottomId,
      o.midLayerId,
      o.outerwearId,
      o.footwearId,
      o.bagId,
      ...(o.accessoryIds || []),
    ]
      .map((id) => getGarment(id))
      .filter((g): g is Garment => Boolean(g));

  const getEffectiveFeedback = (outfit: Outfit): OutfitFeedback | undefined => {
    if (outfit.feedback) return outfit.feedback;
    if (outfit.favorite) return 'love';
    return undefined;
  };

  const activeSavedPresets = React.useMemo(
    () => PRESET_PALETTES.filter((p) => p.id !== 'all' && savedPaletteIds.includes(p.id)),
    [savedPaletteIds]
  );

  const combinedSavedPaletteColors = React.useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    const pushUnique = (color: string) => {
      const clean = color.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    };
    activeSavedPresets.forEach((preset) => preset.colors.forEach(pushUnique));
    savedCustomColors.forEach(pushUnique);
    return result;
  }, [activeSavedPresets, savedCustomColors]);

  const savedBaseFilterCriteria = React.useMemo(
    () => ({
      selectedOccasions: savedOccasions,
      selectedSeasons: savedSeasons,
      selectedStyles: savedStyles,
      selectedColors: combinedSavedPaletteColors,
      selectedGarmentIds: savedAnchorGarmentIds,
    }),
    [savedOccasions, savedSeasons, savedStyles, combinedSavedPaletteColors, savedAnchorGarmentIds]
  );

  const outfitsWithoutFeedbackFilter = React.useMemo(
    () => filterSavedOutfits(outfits, garments, { ...savedBaseFilterCriteria, feedbackFilter: 'all' }),
    [outfits, garments, savedBaseFilterCriteria]
  );

  const outfitsWithoutOccasionFilter = React.useMemo(
    () =>
      filterSavedOutfits(outfits, garments, {
        ...savedBaseFilterCriteria,
        feedbackFilter,
        selectedOccasions: [],
      }),
    [outfits, garments, savedBaseFilterCriteria, feedbackFilter]
  );

  const displayedOutfits = React.useMemo(
    () =>
      filterSavedOutfits(outfits, garments, {
        ...savedBaseFilterCriteria,
        feedbackFilter,
      }),
    [outfits, garments, savedBaseFilterCriteria, feedbackFilter]
  );

  const hasActiveSavedFilters =
    feedbackFilter !== 'all' ||
    savedOccasions.length > 0 ||
    savedSeasons.length > 0 ||
    savedStyles.length > 0 ||
    savedPaletteIds.length > 0 ||
    savedCustomColors.length > 0 ||
    savedAnchorGarmentIds.length > 0;

  const handleResetSavedFilters = () => {
    setFeedbackFilter('all');
    setSavedOccasions([]);
    setSavedSeasons([]);
    setSavedStyles([]);
    setSavedPaletteIds([]);
    setSavedCustomColors([]);
    setSavedAnchorGarmentIds([]);
  };

  const handleToggleSavedOccasion = (occ: OccasionKey) => {
    setSavedOccasions((prev) =>
      prev.includes(occ) ? prev.filter((item) => item !== occ) : [...prev, occ]
    );
  };

  const handleToggleSavedSeason = (s: Season) => {
    setSavedSeasons((prev) =>
      prev.includes(s) ? prev.filter((item) => item !== s) : [...prev, s]
    );
  };

  const handleToggleSavedStyle = (styleValue: string) => {
    setSavedStyles((prev) =>
      prev.includes(styleValue) ? prev.filter((s) => s !== styleValue) : [...prev, styleValue]
    );
  };

  const handleSelectSavedPresetPalette = (paletteId: string) => {
    if (paletteId === 'all') {
      setSavedPaletteIds([]);
      setSavedCustomColors([]);
      return;
    }
    setSavedPaletteIds((prev) =>
      prev.includes(paletteId) ? prev.filter((id) => id !== paletteId) : [...prev, paletteId]
    );
  };

  const handleToggleSavedCustomColor = (colorValue: string) => {
    setSavedCustomColors((prev) =>
      prev.includes(colorValue) ? prev.filter((c) => c !== colorValue) : [...prev, colorValue]
    );
  };

  const handleToggleSavedGarmentFilter = (id: string) => {
    setSavedAnchorGarmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const savedFilterGarmentsPool = React.useMemo(() => {
    const usedIds = new Set<string>();
    outfits.forEach((o) => {
      [
        o.onePieceId,
        o.topId,
        o.bottomId,
        o.midLayerId,
        o.outerwearId,
        o.footwearId,
        o.bagId,
        ...(o.accessoryIds || []),
      ]
        .filter(Boolean)
        .forEach((id) => usedIds.add(id as string));
    });
    return garments
      .filter((g) => usedIds.has(g.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'ca'));
  }, [outfits, garments]);

  const selectedSavedGarmentObjects = React.useMemo(
    () =>
      savedAnchorGarmentIds
        .map((id) => garments.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g)),
    [savedAnchorGarmentIds, garments]
  );

  const filteredSavedPiecePicker = React.useMemo(() => {
    const q = savedPieceSearchQuery.trim().toLowerCase();
    return savedFilterGarmentsPool.filter((g) => {
      if (savedPieceCategoryFilter !== 'all' && g.category !== savedPieceCategoryFilter) return false;
      if (q) {
        const hay = `${g.name} ${g.primaryColor} ${g.subcategory} ${g.material || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [savedFilterGarmentsPool, savedPieceSearchQuery, savedPieceCategoryFilter]);

  const groupedSavedPiecePicker = React.useMemo(
    () => groupAndSortGarmentsByCategory(filteredSavedPiecePicker, t.categories),
    [filteredSavedPiecePicker, t.categories]
  );

  const availableColorSwatches = React.useMemo(() => {
    const list = [...CUSTOM_PALETTE_COLORS];
    ownedGarments.forEach((g) => {
      const col = (g.primaryColor || '').trim();
      if (!col || /^(neutre|neutro|multicolor|estampat|estampado)$/i.test(col)) return;
      const alreadyCovered = list.some((sw) => areSameColorSwatch(sw.value, col));
      if (!alreadyCovered) {
        list.push({
          value: col,
          labelEs: col,
          labelCa: col,
          hex: inferExtraColorHex(col),
        });
      }
    });
    return list;
  }, [ownedGarments]);

  const activePresets = React.useMemo(
    () => PRESET_PALETTES.filter((p) => p.id !== 'all' && selectedPaletteIds.includes(p.id)),
    [selectedPaletteIds]
  );

  const combinedPaletteColors = React.useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    const pushUnique = (color: string) => {
      const clean = color.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    };
    activePresets.forEach((preset) => preset.colors.forEach(pushUnique));
    customPaletteColors.forEach(pushUnique);
    return result;
  }, [activePresets, customPaletteColors]);

  const effectivePalettePayload = React.useMemo(() => {
    if (activePresets.length === 0 && customPaletteColors.length === 0) {
      return {
        mode: 'all_palettes' as const,
        label: 'Qualsevol paleta',
        colors: [] as string[],
      };
    }
    const labelParts: string[] = activePresets.map((p) => p.labelCa);
    if (customPaletteColors.length > 0) {
      const customLabels = customPaletteColors.map(
        (val) => availableColorSwatches.find((c) => c.value === val)?.labelCa || val
      );
      labelParts.push(`Colors específics (${customLabels.join(', ')})`);
    }
    return {
      mode:
        customPaletteColors.length > 0
          ? ('specific_colors' as const)
          : ('preset_palette' as const),
      label: labelParts.join(' + '),
      colors: combinedPaletteColors,
    };
  }, [activePresets, customPaletteColors, availableColorSwatches, combinedPaletteColors]);

  const specificColorMissingWarning =
    customPaletteColors.length > 0
      ? customPaletteColors.filter(
          (col) => !ownedGarments.some((g) => doesItemMatchSelectedColors(g, [col]))
        )
      : [];

  const handleToggleSeason = (s: Season) => {
    setSelectedSeasons((prev) => {
      const cleanPrev = normalizeSeasonsForUi<Season>(prev);
      if (cleanPrev.includes(s)) {
        return cleanPrev.length > 1 ? cleanPrev.filter((item) => item !== s) : cleanPrev;
      }
      return [...cleanPrev, s];
    });
  };

  const handleToggleOccasion = (occ: OccasionKey) => {
    setSelectedOccasions((prev) => {
      if (prev.includes(occ)) {
        return prev.length > 1 ? prev.filter((item) => item !== occ) : prev;
      }
      return [...prev, occ];
    });
  };

  const handleToggleStyleFilter = (styleValue: string) => {
    setSelectedStyles((prev) =>
      prev.includes(styleValue)
        ? prev.filter((s) => s !== styleValue)
        : [...prev, styleValue]
    );
  };

  const handleSelectPresetPalette = (paletteId: string) => {
    if (paletteId === 'all') {
      setSelectedPaletteIds([]);
      setCustomPaletteColors([]);
      return;
    }
    setSelectedPaletteIds((prev) =>
      prev.includes(paletteId)
        ? prev.filter((id) => id !== paletteId)
        : [...prev, paletteId]
    );
  };

  const handleToggleCustomColor = (colorValue: string) => {
    setCustomPaletteColors((prev) =>
      prev.includes(colorValue)
        ? prev.filter((c) => c !== colorValue)
        : [...prev, colorValue]
    );
  };

  const getDislikedSignatureSet = (): Set<string> => {
    const set = new Set<string>();
    storage.getDislikedProposals().forEach((d) => {
      if (d.exactSignature) set.add(d.exactSignature);
      if (d.coreSignature) set.add(d.coreSignature);
    });
    outfits
      .filter((o) => getEffectiveFeedback(o) === 'dislike')
      .forEach((o) => {
        set.add(getOutfitExactSignature(o));
        set.add(getOutfitCoreSignature(o));
      });
    return set;
  };

  const buildFeedbackHistoryPayload = () => {
    const loved = outfits
      .filter((o) => {
        const fb = getEffectiveFeedback(o);
        return fb === 'love' || fb === 'like';
      })
      .slice(0, 5)
      .map((o) => o.name);
    const dislikedSaved = outfits
      .filter((o) => getEffectiveFeedback(o) === 'dislike')
      .slice(0, 5)
      .map((o) => o.name);
    const currentDisliked = storage.getDislikedProposals();
    const dislikedProposals = currentDisliked
      .slice(0, 15)
      .map((d) => d.summaryRule || d.title)
      .filter(Boolean);
    const dislikedRecordsPayload = currentDisliked.slice(0, 120).map((d) => ({
      exactSignature: d.exactSignature,
      coreSignature: d.coreSignature,
      title: d.title,
      createdAt: d.createdAt,
      rejectionCount: d.rejectionCount,
      lastRejectedAt: d.lastRejectedAt,
      reasons: d.reasons,
      note: d.note,
      occasion: d.occasion,
      style: d.style,
      seasons: d.seasons,
      itemIds: d.itemIds,
      problematicGarmentIds: d.problematicGarmentIds,
      colorPairs: d.colorPairs,
      subcategoryPairs: d.subcategoryPairs,
      summaryRule: d.summaryRule,
    }));
    const positiveOutfits = outfits
      .filter((o) => {
        const fb = getEffectiveFeedback(o);
        return fb === 'love' || fb === 'like' || Boolean(o.favorite);
      })
      .slice(0, 60)
      .map((o) => ({
        id: o.id,
        name: o.name,
        topId: o.topId,
        bottomId: o.bottomId,
        onePieceId: o.onePieceId,
        midLayerId: o.midLayerId,
        outerwearId: o.outerwearId,
        footwearId: o.footwearId,
        bagId: o.bagId,
        accessoryIds: o.accessoryIds,
        feedback: getEffectiveFeedback(o),
        favorite: o.favorite,
        style: o.style,
        occasion: o.occasion || inferSavedOutfitOccasions(o, garments)[0],
      }));
    return {
      loved,
      disliked: Array.from(new Set([...dislikedSaved, ...dislikedProposals])).slice(0, 15),
      dislikedRecords: dislikedRecordsPayload,
      positiveOutfits,
    };
  };

  const buildLightweightInventory = (items: Garment[]) =>
    items.map(({ imageUrl: _imageUrl, ...rest }) => rest);

  const buildLightweightInspirations = (looks: InspirationLook[]) =>
    looks.slice(0, 8).map(({ imageUrl: _imageUrl, ...rest }) => rest);

  const handleGenerateProposals = async () => {
    if (ownedGarments.length === 0) {
      setStylistError('Afegeix primer peces reals al teu armari per generar propostes.');
      return;
    }

    if (generatorMode === 'anchor') {
      if (selectedAnchorGarments.length === 0) {
        setStylistError('Selecciona almenys una peça del teu armari per construir els outfits al seu voltant.');
        return;
      }
      if (!anchorValidation.valid) {
        setStylistError(
          anchorValidation.errorsCa[0] ||
            'Les peces seleccionades no es poden combinar entre si en un mateix outfit.'
        );
        return;
      }
    }

    setIsGenerating(true);
    setStylistError(null);
    setSuggestedWardrobeGap(null);
    setGapStoreResult(null);
    setGapStoreError('');

    try {
      const dislikedSet = getDislikedSignatureSet();
      const signatures = [
        ...outfits.map((o) =>
          [o.topId, o.bottomId, o.onePieceId, o.midLayerId, o.footwearId].filter(Boolean).join('|')
        ),
        ...proposals.map((p) =>
          [p.topId, p.bottomId, p.onePieceId, p.midLayerId, p.footwearId].filter(Boolean).join('|')
        ),
      ];

      const currentPersonalPrefs = storage.getPersonalPreferencesProfile();
      const currentRotationStats = storage.getGarmentRotationStats();
      const activeAnchorIds =
        generatorMode === 'anchor' ? selectedAnchorGarments.map((g) => g.id) : undefined;

      const response = await fetch('/api/gemini/suggest-outfits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inventory: buildLightweightInventory(ownedGarments),
          preferences,
          personalPreferences: currentPersonalPrefs,
          rotationStats: currentRotationStats,
          includeDiagnostics: true,
          inspirations: buildLightweightInspirations(inspirations),
          season: selectedSeasons.join(', '),
          seasons: selectedSeasons,
          styleFilter: selectedStyles.length > 0 ? selectedStyles : 'all',
          occasion: selectedOccasions[0] || 'Diari',
          occasions: selectedOccasions,
          colorPalette: effectivePalettePayload,
          feedbackHistory: buildFeedbackHistoryPayload(),
          count: proposalCount,
          existingOutfitSignatures: signatures,
          dislikedSignatures: Array.from(dislikedSet),
          ...(activeAnchorIds && activeAnchorIds.length > 0
            ? { anchorGarmentIds: activeAnchorIds, creativityLevel }
            : {}),
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;

      if (!response.ok || !data) {
        if (response.status === 504) {
          throw new Error(
            'El servidor ha trigat massa a generar les propostes (504). Torna-ho a provar en uns segons.'
          );
        }
        throw new Error(data?.error || `Error generant propostes (${response.status}).`);
      }

      const mapped: ProposedOutfit[] = (data.outfits || [])
        .map((o: any, idx: number) => {
          const baseProp: ProposedOutfit = {
            tempId: `prop_${Date.now()}_${idx}`,
            title: o.title || "Proposta d'estil",
            topId: o.topId || undefined,
            bottomId: o.bottomId || undefined,
            onePieceId: o.onePieceId || undefined,
            midLayerId: o.midLayerId || undefined,
            outerwearId: o.outerwearId || undefined,
            footwearId: o.footwearId || undefined,
            bagId: o.bagId || undefined,
            accessoryIds: o.accessoryIds || [],
            stylingNote: o.stylingNote || '',
            harmonyReason: o.harmonyReason || '',
            style:
              o.style && String(o.style).toLowerCase() !== 'atemporal'
                ? o.style
                : selectedStyles.length > 0
                ? selectedStyles.join(', ')
                : preferences.predominantStyle || 'Minimalista',
            occasion: o.occasion
              ? normalizeCanonicalOccasion(o.occasion)
              : selectedOccasions[0] || 'Diari',
            season: [...selectedSeasons],
            trace: o.trace || undefined,
            anchorGarmentIds: Array.isArray(o.anchorGarmentIds)
              ? o.anchorGarmentIds
              : activeAnchorIds,
            highlightReason: o.highlightReason || undefined,
            creativityLevel: o.creativityLevel || (activeAnchorIds ? creativityLevel : undefined),
          };

          return sanitizeOutfitAccessoryTights(baseProp, ownedGarments, selectedSeasons, idx);
        })
        .filter((p: ProposedOutfit) => {
          if (isOutfitInDislikedList(p, dislikedSet)) return false;
          const items = [
            p.topId,
            p.bottomId,
            p.onePieceId,
            p.midLayerId,
            p.outerwearId,
            p.footwearId,
            p.bagId,
            ...(p.accessoryIds || []),
          ].map((id) => getGarment(id));
          return !hasNavyBlackConflict(items).conflict;
        });

      setCoverageDiagnostics(data.coverageDiagnostics || null);
      setDiscardedSummary(Array.isArray(data.discardedSummary) ? data.discardedSummary : []);

      if (data.insufficientGarmentsNotice) {
        setStylistError(data.insufficientGarmentsNotice);
        setSuggestedWardrobeGap(
          data.suggestedGap || {
            slot: 'top',
            reasonCa: data.insufficientGarmentsNotice,
            suggestedTitleCa: `Peça bàsica per a ${selectedOccasions[0] || 'Diari'}`,
          }
        );
      } else if (data.noMatchingColorNotice) {
        setStylistError(data.noMatchingColorNotice);
      } else if (mapped.length === 0) {
        setStylistError(t.outfits.insufficientGarments);
        setSuggestedWardrobeGap({
          slot: 'footwear',
          reasonCa: t.outfits.insufficientGarments,
          suggestedTitleCa: `Alternativa per a ${selectedOccasions[0] || 'Diari'}`,
        });
      }

      onUpdateProposals(mapped);
      storage.recordGeneratedProposalsStats(
        ownedGarments.map((g) => g.id),
        mapped,
        mapped
      );
    } catch (err: any) {
      setStylistError(err.message || "No s'han pogut generar propostes.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSwapAndAdapt = async (
    proposal: ProposedOutfit,
    swapSlot: 'footwear' | 'bag' | 'top' | 'bottom' | 'one_piece' | 'mid_layer' | 'outerwear'
  ) => {
    setAdaptingProposalId(proposal.tempId);
    setStylistError(null);

    try {
      const dislikedSet = getDislikedSignatureSet();
      const propSeasons =
        proposal.season && proposal.season.length > 0 ? proposal.season : selectedSeasons;
      const response = await fetch('/api/gemini/suggest-outfits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inventory: buildLightweightInventory(ownedGarments),
          preferences,
          personalPreferences: storage.getPersonalPreferencesProfile(),
          rotationStats: storage.getGarmentRotationStats(),
          includeDiagnostics: true,
          inspirations: buildLightweightInspirations(inspirations),
          season: propSeasons.join(', '),
          seasons: propSeasons,
          styleFilter: proposal.style,
          occasion: proposal.occasion || selectedOccasions[0] || 'Diari',
          occasions: proposal.occasion ? [proposal.occasion] : selectedOccasions,
          colorPalette: effectivePalettePayload,
          feedbackHistory: buildFeedbackHistoryPayload(),
          lockedOutfit: proposal,
          swapSlot,
          ...(proposal.anchorGarmentIds?.length
            ? {
                anchorGarmentIds: proposal.anchorGarmentIds,
                creativityLevel: proposal.creativityLevel || 'balanced',
              }
            : {}),
          dislikedSignatures: Array.from(dislikedSet),
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;

      if (!response.ok || !data?.outfits?.[0]) {
        throw new Error(
          data?.error ||
            (response.status === 504
              ? 'El servidor ha trigat massa a adaptar aquesta combinació (504). Torna-ho a provar.'
              : "No s'ha pogut adaptar aquesta combinació.")
        );
      }

      const updated = data.outfits[0];
      const nextProposal: ProposedOutfit = {
        ...proposal,
        title: updated.title || proposal.title,
        topId: updated.topId || undefined,
        bottomId: updated.bottomId || undefined,
        onePieceId: updated.onePieceId || undefined,
        midLayerId: updated.midLayerId || undefined,
        outerwearId: updated.outerwearId || undefined,
        footwearId: updated.footwearId || undefined,
        bagId: updated.bagId || undefined,
        accessoryIds: updated.accessoryIds || [],
        stylingNote: updated.stylingNote || proposal.stylingNote,
        harmonyReason: updated.harmonyReason || proposal.harmonyReason,
        style: updated.style || proposal.style,
        occasion: updated.occasion
          ? normalizeCanonicalOccasion(updated.occasion)
          : proposal.occasion || selectedOccasions[0] || 'Diari',
        trace: updated.trace || proposal.trace,
        anchorGarmentIds: updated.anchorGarmentIds || proposal.anchorGarmentIds,
        highlightReason: updated.highlightReason || proposal.highlightReason,
        creativityLevel: updated.creativityLevel || proposal.creativityLevel,
      };

      if (isOutfitInDislikedList(nextProposal, dislikedSet)) {
        throw new Error(
          "La combinació suggerida ja havia estat marcada com a «No m'agrada». Prova un altre canvi o edita les peces manualment."
        );
      }

      const candidateItems = [
        nextProposal.topId,
        nextProposal.bottomId,
        nextProposal.onePieceId,
        nextProposal.midLayerId,
        nextProposal.outerwearId,
        nextProposal.footwearId,
        nextProposal.bagId,
        ...(nextProposal.accessoryIds || []),
      ]
        .map((id) => getGarment(id))
        .filter(Boolean) as Garment[];

      if (hasNavyBlackConflict(candidateItems).conflict) {
        throw new Error(
          "La combinació suggerida barrejava blau marí i negre. Prova d'editar les peces manualment."
        );
      }

      const sanitizedProposal = sanitizeOutfitAccessoryTights(
        nextProposal,
        ownedGarments,
        propSeasons
      );

      const finalItems = [
        sanitizedProposal.onePieceId,
        sanitizedProposal.topId,
        sanitizedProposal.bottomId,
        sanitizedProposal.midLayerId,
        sanitizedProposal.outerwearId,
        sanitizedProposal.footwearId,
        sanitizedProposal.bagId,
        ...(sanitizedProposal.accessoryIds || []),
      ]
        .map((id) => getGarment(id))
        .filter(Boolean) as Garment[];

      const piecesChanged =
        getOutfitExactSignature(proposal) !== getOutfitExactSignature(sanitizedProposal) ||
        (proposal.accessoryIds || []).join(',') !== (sanitizedProposal.accessoryIds || []).join(',');

      const noteUnchangedOrStale =
        !sanitizedProposal.stylingNote ||
        sanitizedProposal.stylingNote.trim() === (proposal.stylingNote || '').trim() ||
        (proposal.accessoryIds || []).join(',') !== (sanitizedProposal.accessoryIds || []).join(',');

      const finalProposal: ProposedOutfit =
        piecesChanged && noteUnchangedOrStale
          ? {
              ...sanitizedProposal,
              stylingNote: generateOutfitStylingNotes(finalItems, {
                occasion: sanitizedProposal.occasion || selectedOccasions[0] || 'Diari',
                style: sanitizedProposal.style,
                seasons: propSeasons,
              }),
            }
          : sanitizedProposal;

      setProposalNoteDrafts((prev) => {
        if (!(proposal.tempId in prev)) return prev;
        const next = { ...prev };
        delete next[proposal.tempId];
        return next;
      });

      onUpdateProposals(
        proposals.map((p) => (p.tempId === proposal.tempId ? finalProposal : p))
      );
    } catch (err: any) {
      setStylistError(err.message || "Error en adaptar la proposta.");
    } finally {
      setAdaptingProposalId(null);
    }
  };

  const handleRateProposal = (prop: ProposedOutfit, next: OutfitFeedback) => {
    if (next === 'dislike') {
      if (dislikeDraftForId === prop.tempId) {
        setDislikeDraftForId(null);
        setDislikeErrorHint(null);
      } else {
        setDislikeDraftForId(prop.tempId);
        setDislikeReasons([]);
        setDislikeProblemIds([]);
        setDislikeNote('');
        setDislikeErrorHint(null);
      }
      return;
    }

    if (dislikeDraftForId === prop.tempId) {
      setDislikeDraftForId(null);
      setDislikeErrorHint(null);
    }

    const resolvedFeedback = prop.feedback === next ? undefined : next;
    onUpdateProposals(
      proposals.map((p) =>
        p.tempId === prop.tempId ? { ...p, feedback: resolvedFeedback } : p
      )
    );
    if (resolvedFeedback === 'like' || resolvedFeedback === 'love') {
      const propItems = extractOutfitItems(prop);
      const ids = extractGarmentIdsFromLook(prop);
      storage.recordProposalFeedbackStats(ids, resolvedFeedback);
      if (propItems.length > 0) {
        storage.recordPositiveOutfitLearning({
          items: propItems,
          style: prop.style,
          occasion: prop.occasion,
          strength: resolvedFeedback,
        });
      }
    }
  };

  const handleToggleDislikeReason = (code: DislikeReasonCode) => {
    setDislikeErrorHint(null);
    setDislikeReasons((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleToggleDislikeProblemGarment = (id: string) => {
    setDislikeErrorHint(null);
    setDislikeProblemIds((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]
    );
  };

  const handleSubmitProposalDislike = (prop: ProposedOutfit, skipDetails = false) => {
    const propItems = extractOutfitItems(prop);
    const propSeasons =
      prop.season && prop.season.length > 0 ? prop.season : selectedSeasons;
    const trimmedNote = dislikeNote.trim();

    if (!skipDetails) {
      if (
        dislikeReasons.length === 0 &&
        dislikeProblemIds.length === 0 &&
        trimmedNote.length === 0
      ) {
        setDislikeErrorHint(
          'Selecciona almenys un motiu, una peça o escriu un detall breu, o bé prem «Descartar sense detall».'
        );
        return;
      }

      const effectiveReasons: DislikeReasonCode[] =
        dislikeReasons.length > 0
          ? dislikeReasons
          : trimmedNote.length > 0
          ? ['other']
          : ['specific_piece_avoid'];

      const meta = buildDislikedFeedbackMetadata({
        items: propItems,
        reasons: effectiveReasons,
        note: trimmedNote || undefined,
        occasion: prop.occasion,
        style: prop.style,
        seasons: propSeasons,
        problematicGarmentIds: dislikeProblemIds,
      });

      storage.addDislikedProposal(prop, {
        reasons: effectiveReasons,
        note: trimmedNote || undefined,
        occasion: prop.occasion,
        style: prop.style,
        seasons: propSeasons,
        ...meta,
      });
    } else {
      storage.addDislikedProposal(prop, {
        occasion: prop.occasion,
        style: prop.style,
        seasons: propSeasons,
        itemIds: propItems.map((g) => g.id),
      });
    }

    setDislikeDraftForId(null);
    setDislikeReasons([]);
    setDislikeProblemIds([]);
    setDislikeNote('');
    setDislikeErrorHint(null);
    if (openStoreDrawerForId === prop.tempId) {
      setOpenStoreDrawerForId(null);
    }
    onUpdateProposals(proposals.filter((p) => p.tempId !== prop.tempId));
  };

  const handleRateSavedOutfit = (outfit: Outfit, next: OutfitFeedback) => {
    const current = getEffectiveFeedback(outfit);
    const resolved = current === next ? undefined : next;
    onSaveOutfit({
      ...outfit,
      feedback: resolved,
      favorite: resolved === 'love',
      rating: resolved === 'love' ? 5 : resolved === 'like' ? 4 : resolved === 'dislike' ? 1 : 3,
    });

    if (resolved === 'like' || resolved === 'love') {
      const outfitItems = extractOutfitItems(outfit);
      const ids = extractGarmentIdsFromLook(outfit);
      storage.recordProposalFeedbackStats(ids, resolved);
      if (outfitItems.length > 0) {
        storage.recordPositiveOutfitLearning({
          items: outfitItems,
          style: outfit.style,
          occasion: outfit.occasion || inferSavedOutfitOccasions(outfit, garments)[0],
          strength: resolved,
        });
      }
    }

    if (resolved === 'dislike') {
      setSavedDislikePromptId(outfit.id);
      setSavedDislikeReasons([]);
      setSavedDislikeProblemIds([]);
      setSavedDislikeNote('');
    } else if (savedDislikePromptId === outfit.id) {
      setSavedDislikePromptId(null);
    }
  };

  const handleToggleSavedDislikeReason = (code: DislikeReasonCode) => {
    setSavedDislikeReasons((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const handleToggleSavedDislikeProblemGarment = (id: string) => {
    setSavedDislikeProblemIds((prev) =>
      prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]
    );
  };

  const handleSubmitSavedOutfitDislike = (outfit: Outfit) => {
    const outfitItems = extractOutfitItems(outfit);
    const outfitOccasion =
      outfit.occasion || inferSavedOutfitOccasions(outfit, garments)[0];
    const trimmedNote = savedDislikeNote.trim();
    const effectiveReasons: DislikeReasonCode[] =
      savedDislikeReasons.length > 0
        ? savedDislikeReasons
        : trimmedNote.length > 0
        ? ['other']
        : savedDislikeProblemIds.length > 0
        ? ['specific_piece_avoid']
        : ['other'];

    const meta = buildDislikedFeedbackMetadata({
      items: outfitItems,
      reasons: effectiveReasons,
      note: trimmedNote || undefined,
      occasion: outfitOccasion,
      style: outfit.style,
      seasons: outfit.season,
      problematicGarmentIds: savedDislikeProblemIds,
    });

    storage.addDislikedProposal(outfit, {
      reasons: effectiveReasons,
      note: trimmedNote || undefined,
      occasion: outfitOccasion,
      style: outfit.style,
      seasons: outfit.season,
      ...meta,
    });

    setSavedDislikePromptId(null);
    setSavedDislikeReasons([]);
    setSavedDislikeProblemIds([]);
    setSavedDislikeNote('');
  };

  const handleCommitSavedNote = (outfit: Outfit) => {
    const draft = savedNoteDrafts[outfit.id];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    if ((outfit.notes || '') !== trimmed) {
      onSaveOutfit({ ...outfit, notes: trimmed || undefined });
    }
  };

  const handleCommitProposalNote = (prop: ProposedOutfit) => {
    const draft = proposalNoteDrafts[prop.tempId];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    if ((prop.stylingNote || '') !== trimmed) {
      onUpdateProposals(
        proposals.map((p) =>
          p.tempId === prop.tempId ? { ...p, stylingNote: trimmed } : p
        )
      );
    }
  };

  const handleAcceptProposal = (rawProp: ProposedOutfit) => {
    const propSeasons =
      rawProp.season && rawProp.season.length > 0 ? rawProp.season : selectedSeasons;
    const prop = sanitizeOutfitAccessoryTights(rawProp, ownedGarments, propSeasons);
    const items = [
      prop.topId,
      prop.bottomId,
      prop.onePieceId,
      prop.midLayerId,
      prop.outerwearId,
      prop.footwearId,
      prop.bagId,
      ...(prop.accessoryIds || []),
    ].map((id) => getGarment(id));

    if (hasNavyBlackConflict(items).conflict) {
      setStylistError('El blau marí i el negre no es poden combinar (a excepció dels texans).');
      return;
    }

    const safeAccessoryIds = hasPantsInOutfit(items)
      ? (prop.accessoryIds || []).filter((id) => !isTightsGarment(getGarment(id)))
      : prop.accessoryIds || [];

    const noteText =
      proposalNoteDrafts[prop.tempId] !== undefined
        ? proposalNoteDrafts[prop.tempId].trim()
        : prop.stylingNote;

    const newOutfit: Outfit = {
      id: `outfit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: prop.title,
      topId: prop.topId,
      bottomId: prop.bottomId,
      onePieceId: prop.onePieceId,
      midLayerId: prop.midLayerId,
      outerwearId: prop.outerwearId,
      footwearId: prop.footwearId || '',
      bagId: prop.bagId || '',
      accessoryIds: safeAccessoryIds,
      rating:
        prop.feedback === 'love'
          ? 5
          : prop.feedback === 'like'
          ? 4
          : prop.feedback === 'dislike'
          ? 1
          : 5,
      feedback: prop.feedback,
      favorite: prop.feedback === 'love',
      season: prop.season && prop.season.length > 0 ? prop.season : selectedSeasons,
      style:
        prop.style && prop.style.toLowerCase() !== 'atemporal'
          ? prop.style
          : preferences.predominantStyle || 'Minimalista',
      occasion: prop.occasion,
      notes: noteText,
      harmonyReason: prop.harmonyReason,
      source: 'ai_auto',
      wearCount: 0,
      createdAt: new Date().toISOString(),
    };
    onSaveOutfit(newOutfit);
    if (prop.feedback === 'like' || prop.feedback === 'love' || newOutfit.favorite) {
      const acceptedItems = extractOutfitItems(newOutfit);
      const ids = extractGarmentIdsFromLook(newOutfit);
      const strength: 'like' | 'love' = prop.feedback === 'like' ? 'like' : 'love';
      storage.recordProposalFeedbackStats(ids, strength);
      if (acceptedItems.length > 0) {
        storage.recordPositiveOutfitLearning({
          items: acceptedItems,
          style: newOutfit.style,
          occasion: newOutfit.occasion,
          strength,
        });
      }
    }
    onUpdateProposals(proposals.filter((p) => p.tempId !== prop.tempId));
  };

  const handleCloseProposal = (tempId: string) => {
    if (openStoreDrawerForId === tempId) {
      setOpenStoreDrawerForId(null);
    }
    setProposalNoteDrafts((prev) => {
      if (!(tempId in prev)) return prev;
      const next = { ...prev };
      delete next[tempId];
      return next;
    });
    onUpdateProposals(proposals.filter((p) => p.tempId !== tempId));
  };

  const getProposalItems = (prop: ProposedOutfit): Garment[] =>
    [
      prop.onePieceId,
      prop.topId,
      prop.bottomId,
      prop.midLayerId,
      prop.outerwearId,
      prop.footwearId,
      prop.bagId,
      ...(prop.accessoryIds || []),
    ]
      .map((id) => getGarment(id))
      .filter(Boolean) as Garment[];

  const getMissingSlotsForProposal = (prop: ProposedOutfit): MissingSlotKey[] => {
    const missing: MissingSlotKey[] = [];
    const propItems = getProposalItems(prop);
    const propSeasons =
      prop.season && prop.season.length > 0 ? prop.season : selectedSeasons;
    const onePiece = getGarment(prop.onePieceId);

    if (needsTightsForOutfit(propItems, propSeasons) && !hasTightsInOutfit(propItems)) {
      missing.push('tights');
    }
    if (!prop.onePieceId && !prop.topId) missing.push('top');
    if (prop.onePieceId && isPetoOrPichiGarment(onePiece) && !prop.topId) missing.push('top');
    if (!prop.onePieceId && !prop.bottomId) missing.push('bottom');
    if (isWinterOutfitMode(propSeasons) && !prop.midLayerId) missing.push('mid_layer');
    if (!prop.footwearId) missing.push('footwear');
    if (!prop.outerwearId) missing.push('outerwear');
    if (!prop.accessoryIds || prop.accessoryIds.length === 0) missing.push('accessory');
    return missing;
  };

  const getMissingSlotLabel = (slot: MissingSlotKey): string => {
    switch (slot) {
      case 'tights':
        return 'Accessoris > Mitges';
      case 'one_piece':
        return t.outfits.slots.onePiece;
      case 'top':
        return t.outfits.slots.top;
      case 'bottom':
        return t.outfits.slots.bottom;
      case 'mid_layer':
        return t.outfits.slots.midLayer;
      case 'outerwear':
        return t.outfits.slots.outerwear;
      case 'footwear':
        return 'Calçat';
      case 'bag':
        return 'Bossa';
      case 'accessory':
        return t.outfits.slots.accessories;
    }
  };

  interface OutfitSlotsSource {
    title: string;
    style: string;
    occasion?: OccasionKey;
    onePieceId?: string;
    topId?: string;
    bottomId?: string;
    midLayerId?: string;
    outerwearId?: string;
    footwearId?: string;
    bagId?: string;
    accessoryIds?: string[];
  }

  const getOutfitSlotAssignments = (
    o: OutfitSlotsSource
  ): Array<{ slot: MissingSlotKey; item: Garment | undefined }> => {
    const firstAcc = (o.accessoryIds || [])
      .map((id) => getGarment(id))
      .find((g): g is Garment => Boolean(g));
    return [
      { slot: 'one_piece', item: getGarment(o.onePieceId) },
      { slot: 'top', item: getGarment(o.topId) },
      { slot: 'bottom', item: getGarment(o.bottomId) },
      { slot: 'mid_layer', item: getGarment(o.midLayerId) },
      { slot: 'outerwear', item: getGarment(o.outerwearId) },
      { slot: 'footwear', item: getGarment(o.footwearId) },
      { slot: 'bag', item: getGarment(o.bagId) },
      ...(firstAcc
        ? [
            {
              slot: (isTightsGarment(firstAcc) ? 'tights' : 'accessory') as MissingSlotKey,
              item: firstAcc,
            },
          ]
        : []),
    ];
  };

  const buildStoreTargetOptions = (
    o: OutfitSlotsSource,
    missingSlots: MissingSlotKey[],
    mismatchSuggestions: OutfitPieceMismatchSuggestion[]
  ): StoreTargetOption[] => {
    const options: StoreTargetOption[] = [];
    const addedReplaceKeys = new Set<string>();

    for (const m of mismatchSuggestions) {
      const key = `replace:${m.slot}:${m.garmentId}`;
      addedReplaceKeys.add(key);
      options.push({
        key,
        mode: 'replace',
        slot: m.slot,
        garmentId: m.garmentId,
        mismatchReason: m.reasonCa,
        label: `Substituir (no encaixa): ${m.garmentName} (${getMissingSlotLabel(m.slot)})`,
      });
    }

    for (const slot of missingSlots) {
      options.push({
        key: `missing:${slot}`,
        mode: 'missing',
        slot,
        label: `Falta: ${getMissingSlotLabel(slot)}`,
      });
    }

    for (const entry of getOutfitSlotAssignments(o)) {
      if (!entry.item) continue;
      const key = `replace:${entry.slot}:${entry.item.id}`;
      if (addedReplaceKeys.has(key)) continue;
      addedReplaceKeys.add(key);
      options.push({
        key,
        mode: 'replace',
        slot: entry.slot,
        garmentId: entry.item.id,
        label: `Alternativa a: ${entry.item.name} (${getMissingSlotLabel(entry.slot)})`,
      });
    }

    return options;
  };

  const handleOpenStoreDrawer = (
    drawerId: string,
    defaultOptions: StoreTargetOption[]
  ) => {
    if (openStoreDrawerForId === drawerId) {
      setOpenStoreDrawerForId(null);
      return;
    }
    setOpenStoreDrawerForId(drawerId);
    if (!selectedStoreTargetByProp[drawerId] && defaultOptions.length > 0) {
      setSelectedStoreTargetByProp((prev) => ({
        ...prev,
        [drawerId]: defaultOptions[0],
      }));
    }
    if (!selectedStoresByProp[drawerId]) {
      setSelectedStoresByProp((prev) => ({
        ...prev,
        [drawerId]: availableStoreChoices.slice(0, 6),
      }));
    }
  };

  const handleToggleStoreForProp = (drawerId: string, storeName: string) => {
    setSelectedStoresByProp((prev) => {
      const current = prev[drawerId] || availableStoreChoices.slice(0, 6);
      const next = current.includes(storeName)
        ? current.length > 1
          ? current.filter((s) => s !== storeName)
          : current
        : [...current, storeName];
      return { ...prev, [drawerId]: next };
    });
  };

  const handleSearchStoreInspiration = async (
    drawerId: string,
    outfitData: OutfitSlotsSource,
    overrideTarget?: StoreTargetSelection
  ) => {
    const target = overrideTarget || selectedStoreTargetByProp[drawerId] || {
      key: 'missing:footwear',
      mode: 'missing' as const,
      slot: 'footwear' as MissingSlotKey,
    };
    const chosenSlot = target.slot;
    const chosenStores =
      selectedStoresByProp[drawerId] || availableStoreChoices.slice(0, 6);

    const outfitGarments = extractOutfitItems(outfitData);
    const replacingGarment =
      target.mode === 'replace' && target.garmentId
        ? getGarment(target.garmentId) || null
        : null;

    setSearchingStoreForPropId(drawerId);
    setStoreErrorByProp((prev) => ({ ...prev, [drawerId]: '' }));

    try {
      const response = await fetch('/api/gemini/inspiration-store-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposalTitle: outfitData.title,
          proposalStyle: outfitData.style,
          occasion: outfitData.occasion || selectedOccasions[0] || 'Diari',
          missingSlot: chosenSlot,
          mode: target.mode,
          replacingGarment,
          mismatchReason: target.mismatchReason || '',
          outfitGarments: outfitGarments.slice(0, 3),
          selectedStores: chosenStores,
          preferences,
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;
      if (!response.ok || !data) {
        if (response.status === 504) {
          throw new Error('La cerca a botigues ha superat el temps d’espera (504). Torna-ho a provar.');
        }
        throw new Error(data?.error || 'Error cercant alternatives a botigues.');
      }

      setStoreResultsByProp((prev) => ({
        ...prev,
        [drawerId]: {
          missingSlot: chosenSlot,
          mode: target.mode,
          replacingGarmentId: replacingGarment?.id,
          replacingGarmentName: replacingGarment?.name,
          mismatchReason: target.mismatchReason,
          recommendedPieceName: data.recommendedPieceName,
          category: data.category,
          recommendedColor: data.recommendedColor,
          keyFeatures: data.keyFeatures,
          searchQuery: data.searchQuery,
          enQuery: data.enQuery,
          referenceImageUsed: data.referenceImageUsed,
          whyItCompletesOutfit: data.whyItCompletesOutfit,
          alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
          stores: data.stores || [],
          addedToShopping: false,
          addedAlternativeIds: [],
        },
      }));
    } catch (err: any) {
      setStoreErrorByProp((prev) => ({
        ...prev,
        [drawerId]: err.message || "No s'han pogut cercar alternatives a botigues.",
      }));
    } finally {
      setSearchingStoreForPropId(null);
    }
  };

  const handleOpenAndSearchAlternative = (
    drawerId: string,
    outfitData: OutfitSlotsSource,
    target: StoreTargetSelection
  ) => {
    setOpenStoreDrawerForId(drawerId);
    setSelectedStoreTargetByProp((prev) => ({
      ...prev,
      [drawerId]: target,
    }));
    if (!selectedStoresByProp[drawerId]) {
      setSelectedStoresByProp((prev) => ({
        ...prev,
        [drawerId]: availableStoreChoices.slice(0, 6),
      }));
    }
    void handleSearchStoreInspiration(drawerId, outfitData, target);
  };

  const handleSearchWardrobeGapOnline = async (gap: WardrobeGapSuggestion) => {
    setIsSearchingGapStore(true);
    setGapStoreError('');
    try {
      const sampleCompatible = ownedGarments
        .filter((g) =>
          selectedOccasions.some((occ) => (g.occasions || []).includes(occ))
        )
        .slice(0, 4);
      const response = await fetch('/api/gemini/inspiration-store-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposalTitle: gap.suggestedTitleCa,
          proposalStyle:
            selectedStyles.length > 0
              ? selectedStyles.join(', ')
              : preferences.predominantStyle || 'Minimalista',
          occasion: selectedOccasions[0] || 'Diari',
          missingSlot: gap.slot,
          mode: 'missing',
          mismatchReason: gap.reasonCa,
          outfitGarments: sampleCompatible,
          selectedStores: availableStoreChoices.slice(0, 6),
          preferences,
          language: 'ca',
        }),
      });
      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;
      if (!response.ok || !data) {
        if (response.status === 504) {
          throw new Error('La cerca a botigues ha superat el temps d’espera (504). Torna-ho a provar.');
        }
        throw new Error(data?.error || 'Error cercant alternatives a botigues.');
      }
      setGapStoreResult({
        missingSlot: gap.slot,
        mode: 'missing',
        mismatchReason: gap.reasonCa,
        recommendedPieceName: data.recommendedPieceName,
        category: data.category,
        recommendedColor: data.recommendedColor,
        keyFeatures: data.keyFeatures,
        searchQuery: data.searchQuery,
        enQuery: data.enQuery,
        referenceImageUsed: data.referenceImageUsed,
        whyItCompletesOutfit: data.whyItCompletesOutfit,
        alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
        stores: data.stores || [],
        addedToShopping: false,
        addedAlternativeIds: [],
      });
    } catch (err: any) {
      setGapStoreError(err.message || "No s'han pogut cercar alternatives a botigues.");
    } finally {
      setIsSearchingGapStore(false);
    }
  };

  const handleAddStoreIdeaToShopping = (
    drawerId: string,
    outfitData: OutfitSlotsSource,
    res: StoreInspirationResult,
    alt?: AlternativeProductProposal
  ) => {
    const slotToCategory: Record<MissingSlotKey, { cat: CategoryKey; sub: SubcategoryKey }> = {
      top: { cat: 'tops', sub: 'shirt' },
      bottom: { cat: 'bottoms', sub: 'trousers' },
      one_piece: { cat: 'one_piece', sub: 'dress' },
      mid_layer: { cat: 'outerwear', sub: 'overshirt' },
      outerwear: { cat: 'outerwear', sub: 'blazer' },
      footwear: { cat: 'footwear', sub: 'loafers' },
      bag: { cat: 'bags', sub: 'handbag' },
      accessory: { cat: 'accessories', sub: 'belt' },
      tights: { cat: 'accessories', sub: 'tights' },
    };
    const mapped = slotToCategory[res.missingSlot] || { cat: 'accessories', sub: 'belt' };

    const compatibleIds = [
      outfitData.onePieceId,
      outfitData.topId,
      outfitData.bottomId,
      outfitData.midLayerId,
      outfitData.outerwearId,
      outfitData.footwearId,
      outfitData.bagId,
    ].filter((id): id is string => Boolean(id) && id !== res.replacingGarmentId);

    const gapLabel =
      res.mode === 'replace' && res.replacingGarmentName
        ? `${outfitData.title} (substitueix ${res.replacingGarmentName})`
        : `${outfitData.title} (${getMissingSlotLabel(res.missingSlot)})`;

    const newItem: ShoppingItem = {
      id: `shop_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      title: alt ? alt.name : res.recommendedPieceName,
      category: mapped.cat,
      subcategory: mapped.sub,
      recommendedColor: alt?.color || res.recommendedColor || 'Neutre',
      cutsAndFeatures: alt?.matchReasonCa || res.keyFeatures,
      whyNeeded: res.whyItCompletesOutfit || res.mismatchReason || '',
      gapCovered: gapLabel,
      priority:
        res.mode === 'replace' ||
        res.missingSlot === 'footwear' ||
        res.missingSlot === 'bag' ||
        res.missingSlot === 'top' ||
        res.missingSlot === 'bottom' ||
        res.missingSlot === 'tights'
          ? 'high'
          : 'medium',
      unlockedCombosCount: 0,
      compatibleGarmentIds: compatibleIds,
      referenceImageUrl: alt?.imageUrl || res.referenceImageUsed || undefined,
      verifiedProduct: alt
        ? {
            brand: alt.brand || alt.store,
            name: alt.name,
            price: alt.price,
            currency: alt.currency || 'EUR',
            color: alt.color || res.recommendedColor || '',
            productUrl: alt.productUrl,
            imageUrl: alt.imageUrl,
            checkedAt: new Date().toISOString().split('T')[0],
            verified: Boolean(alt.productUrl && alt.name && alt.imageUrl),
          }
        : undefined,
      source: 'capsule_gap',
      notes: `Cerca botiga: ${res.searchQuery}`,
      createdAt: new Date().toISOString(),
    };

    onAddShoppingItem(newItem);
    if (drawerId === '__gap__') {
      setGapStoreResult((prev) =>
        prev
          ? {
              ...prev,
              addedToShopping: alt ? prev.addedToShopping : true,
              addedAlternativeIds: alt
                ? [...(prev.addedAlternativeIds || []), alt.id]
                : prev.addedAlternativeIds,
            }
          : prev
      );
      return;
    }

    setStoreResultsByProp((prev) => ({
      ...prev,
      [drawerId]: {
        ...res,
        addedToShopping: alt ? res.addedToShopping : true,
        addedAlternativeIds: alt
          ? [...(res.addedAlternativeIds || []), alt.id]
          : res.addedAlternativeIds,
      },
    }));
  };

  const handleMarkWorn = (outfitId: string) => {
    onRecordWorn(outfitId);
    setJustWornOutfitId(outfitId);
    setTimeout(() => setJustWornOutfitId(null), 2500);
  };

  // Virtual Try-On Handlers
  const handleUserPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        if (ev.target?.result) {
          const compressed = await compressUploadedImage(ev.target.result as string, 960, 0.82);
          setUserPhoto(compressed);
          setTryOnError(null);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const allSelectableOutfits: { id: string; name: string; items: Garment[] }[] = [
    ...proposals.map((rawP) => {
      const p = sanitizeOutfitAccessoryTights(
        rawP,
        ownedGarments,
        rawP.season && rawP.season.length > 0 ? rawP.season : selectedSeasons
      );
      return {
        id: p.tempId,
        name: `${p.title} (Proposta)`,
        items: [
          p.onePieceId,
          p.topId,
          p.bottomId,
          p.midLayerId,
          p.outerwearId,
          p.footwearId,
          p.bagId,
          ...(p.accessoryIds || []),
        ]
          .map((id) => getGarment(id))
          .filter(Boolean) as Garment[],
      };
    }),
    ...outfits.map((o) => ({
      id: o.id,
      name: o.name,
      items: [
        o.onePieceId,
        o.topId,
        o.bottomId,
        o.midLayerId,
        o.outerwearId,
        o.footwearId,
        o.bagId,
        ...(o.accessoryIds || []),
      ]
        .map((id) => getGarment(id))
        .filter(Boolean) as Garment[],
    })),
  ];

  const activeTryOnOutfit =
    allSelectableOutfits.find((o) => o.id === selectedTryOnOutfitId) ||
    allSelectableOutfits[0];

  const handleRunTryOnAssessment = async () => {
    if (!userPhoto || !activeTryOnOutfit) return;
    setIsAssessingTryOn(true);
    setTryOnError(null);

    try {
      const response = await fetch('/api/gemini/virtual-try-on-assessment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userPhotoBase64: userPhoto,
          outfitName: activeTryOnOutfit.name,
          garmentsSummary: activeTryOnOutfit.items.map((g) => ({
            name: g.name,
            category: g.category,
            color: g.primaryColor,
            material: g.material,
            style: g.style,
          })),
          stylingOptions: {
            tuckedIn,
            rolledSleeves,
            outerwearOpen,
            customNote: tryOnCustomNote,
          },
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;

      if (!response.ok || !data) {
        if (response.status === 504) {
          throw new Error('L’avaluació ha superat el temps d’espera (504). Torna-ho a provar.');
        }
        throw new Error(data?.error || 'Error avaluant el Virtual Try-On.');
      }

      const entry: VirtualTryOnAssessment = {
        id: `tryon_${Date.now()}`,
        userPhotoUrl: userPhoto,
        outfitId: activeTryOnOutfit.id,
        outfitName: activeTryOnOutfit.name,
        stylingOptions: {
          tuckedIn,
          rolledSleeves,
          outerwearOpen,
          customNote: tryOnCustomNote,
        },
        fitAssessment: data.fitAssessment,
        proportionNotes: data.proportionNotes,
        stylingTips: data.stylingTips || [],
        isAiAnalysis: true,
        createdAt: new Date().toISOString(),
      };
      storage.saveTryOnAssessment(entry);
      setTryOnResult(entry);
    } catch (err: any) {
      setTryOnError(err.message || "No s'ha pogut completar l'anàlisi.");
    } finally {
      setIsAssessingTryOn(false);
    }
  };

  const countByFeedback = (fb: OutfitFeedback) =>
    outfitsWithoutFeedbackFilter.filter((o) => getEffectiveFeedback(o) === fb).length;

  const countBySavedOccasion = (occ: OccasionKey) =>
    filterSavedOutfits(outfitsWithoutOccasionFilter, garments, {
      selectedOccasions: [occ],
    }).length;

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-16 min-w-0">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E6DFD3] pb-4 min-w-0">
        <div className="flex flex-wrap bg-[#EAE2D6] p-1 rounded-lg text-xs">
          <button
            onClick={() => setSubView('stylist')}
            className={`px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
              subView === 'stylist'
                ? 'bg-[#FAF8F5] text-[#1E1D1B]'
                : 'text-[#61584F] hover:text-[#1E1D1B]'
            }`}
          >
            Propostes IA ({proposals.length})
          </button>
          <button
            onClick={() => setSubView('saved')}
            className={`px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
              subView === 'saved'
                ? 'bg-[#FAF8F5] text-[#1E1D1B]'
                : 'text-[#61584F] hover:text-[#1E1D1B]'
            }`}
          >
            Desats ({outfits.length})
          </button>
          <button
            onClick={() => setSubView('tryon')}
            className={`px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
              subView === 'tryon'
                ? 'bg-[#FAF8F5] text-[#1E1D1B]'
                : 'text-[#61584F] hover:text-[#1E1D1B]'
            }`}
          >
            {t.outfits.tryOnTab}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {subView === 'stylist' && (
            <button
              type="button"
              onClick={() => setDiagnosticMode((prev) => !prev)}
              className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                diagnosticMode
                  ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                  : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
              }`}
              title="Activa la traçabilitat de puntuació i diagnòstic de cobertura de l'armari"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Mode diagnòstic</span>
            </button>
          )}
          <button
            onClick={onOpenCreateOutfit}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#F4EFE8] text-[#1E1D1B] hover:bg-[#EAE2D6] border border-[#DFD6C9] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.outfits.createManual}</span>
          </button>
        </div>
      </div>

      {/* 1. AI STYLIST AUTOMATIC PROPOSALS */}
      {subView === 'stylist' && (
        <div className="space-y-6">
          <div className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4 min-w-0">
            {/* Generator Mode Toggle: Free vs Garment-Anchored */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#E4DDD2]">
              <div className="inline-flex items-center p-1 rounded-xl bg-[#EAE2D6] border border-[#DFD6C9] w-fit">
                <button
                  type="button"
                  onClick={() => setGeneratorMode('free')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    generatorMode === 'free'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                      : 'text-[#595148] hover:text-[#1E1D1B]'
                  }`}
                >
                  Generació lliure
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratorMode('anchor')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    generatorMode === 'anchor'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                      : 'text-[#595148] hover:text-[#1E1D1B]'
                  }`}
                >
                  Crear outfits a partir d&apos;una peça
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[11px] text-[#787067]">Nombre de propostes:</span>
                {[3, 5, 8, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setProposalCount(n)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer tabular-nums ${
                      proposalCount === n
                        ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                        : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Garment-Anchored Wardrobe Selector Panel */}
            {generatorMode === 'anchor' && (
              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <h4 className="text-xs font-semibold text-[#1E1D1B]">
                      Selecciona 1 o més peces protagonistes del teu armari
                    </h4>
                    <p className="text-[11px] text-[#6B6258]">
                      Totes les propostes inclouran obligatòriament les peces marcades i s&apos;hi construiran al voltant amb la resta de l&apos;armari.
                    </p>
                  </div>

                  {/* Creativity Level Selector */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span className="text-[11px] text-[#787067] mr-1">Creativitat:</span>
                    {(
                      [
                        ['safe', 'Més segur'],
                        ['balanced', 'Equilibrat'],
                        ['exploratory', 'Creatiu'],
                      ] as const
                    ).map(([lvl, label]) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setCreativityLevel(lvl)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                          creativityLevel === lvl
                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                            : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Selected Anchor Chips */}
                {selectedAnchorGarments.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {selectedAnchorGarments.map((ag) => (
                      <div
                        key={ag.id}
                        className="inline-flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs"
                      >
                        {ag.imageUrl && (
                          <img
                            src={ag.imageUrl}
                            alt={ag.name}
                            referrerPolicy="no-referrer"
                            className="w-5 h-5 rounded object-cover shrink-0"
                          />
                        )}
                        <span className="truncate max-w-[160px]">{ag.name}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleAnchorGarment(ag.id)}
                          aria-label={`Treure ${ag.name}`}
                          className="text-white/75 hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setAnchorGarmentIds([])}
                      className="text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline cursor-pointer"
                    >
                      Netejar selecció
                    </button>
                  </div>
                )}

                {/* Live Anchor Compatibility Feedback */}
                {selectedAnchorGarments.length > 0 && !anchorValidation.valid && (
                  <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] space-y-1">
                    {anchorValidation.errorsCa.map((err, i) => (
                      <p key={i} className="flex items-start gap-2">
                        <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>{err}</span>
                      </p>
                    ))}
                  </div>
                )}
                {selectedAnchorGarments.length > 0 &&
                  anchorValidation.valid &&
                  anchorValidation.warningsCa.length > 0 && (
                    <div className="p-3 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] text-xs text-[#7A531C] space-y-1">
                      {anchorValidation.warningsCa.map((w, i) => (
                        <p key={i}>{w}</p>
                      ))}
                    </div>
                  )}

                {/* Filterable Wardrobe Picker */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-[#8C8378] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={anchorSearchQuery}
                      onChange={(e) => setAnchorSearchQuery(e.target.value)}
                      placeholder="Cercar peça per nom, color o material..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    />
                  </div>
                  <select
                    value={anchorCategoryFilter}
                    onChange={(e) => setAnchorCategoryFilter(e.target.value as 'all' | CategoryKey)}
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="all">Totes les categories</option>
                    {sortedWardrobeCategoryKeys.map((catKey) => (
                      <option key={catKey} value={catKey}>
                        {t.categories[catKey]}
                      </option>
                    ))}
                  </select>
                  <select
                    value={anchorColorFilter}
                    onChange={(e) => setAnchorColorFilter(e.target.value)}
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="all">Tots els colors</option>
                    {anchorFilterColors.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={anchorSeasonFilter}
                    onChange={(e) => setAnchorSeasonFilter(e.target.value as 'all' | Season)}
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="all">Qualsevol temporada</option>
                    <option value="primavera">Primavera</option>
                    <option value="estiu">Estiu</option>
                    <option value="tardor">Tardor</option>
                    <option value="hivern">Hivern</option>
                  </select>
                </div>

                <div className="max-h-72 overflow-y-auto pr-1 space-y-3">
                  {groupedAnchorPickerGarments.map((group) => (
                    <div key={group.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-1">
                        <span>{group.label}</span>
                        <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
                        {group.items.map((g) => {
                          const isSelected = anchorGarmentIds.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              onClick={() => handleToggleAnchorGarment(g.id)}
                              className={`p-2 rounded-xl border text-left transition-colors cursor-pointer space-y-1.5 min-w-0 ${
                                isSelected
                                  ? 'bg-[#EAE2D6] border-[#1E1D1B] ring-1 ring-[#1E1D1B]'
                                  : 'bg-[#F4EFE8] border-[#DFD6C9] hover:border-[#8C7B65]'
                              }`}
                            >
                              <div className="aspect-square rounded-lg overflow-hidden bg-[#FAF8F5] flex items-center justify-center relative">
                                {g.imageUrl ? (
                                  <img
                                    src={g.imageUrl}
                                    alt={g.name}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-contain p-0.5"
                                  />
                                ) : (
                                  <Shirt className="w-5 h-5 text-[#8C8378]" />
                                )}
                                {isSelected && (
                                  <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#1E1D1B] text-white flex items-center justify-center">
                                    <Check className="w-3 h-3" />
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-medium text-[#1E1D1B] truncate">{g.name}</p>
                              <p className="text-[10px] text-[#787067] truncate">{g.primaryColor}</p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Primary 1-Step Generator: Multi-select Occasions + Generate */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="space-y-2 flex-1 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="text-xs font-medium text-[#1E1D1B]">
                      {t.outfits.occasionLabel}{' '}
                      <span className="font-normal text-[#787067]">(multiselecció)</span>
                    </label>
                    <p className="text-[11px] text-[#787067]">
                      Tria una o diverses ocasions i combinarem automàticament peces coherents segons estil, temporada i formalitat.
                    </p>
                  </div>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {selectedOccasions.length} {selectedOccasions.length === 1 ? 'seleccionada' : 'seleccionades'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {OCCASION_OPTIONS.map((opt) => {
                    const active = selectedOccasions.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleToggleOccasion(opt.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <p className="text-[11px] text-[#6B6258]">
                  {OCCASION_OPTIONS.filter((o) => selectedOccasions.includes(o.value))
                    .map((o) => (selectedOccasions.length > 1 ? `${o.label}: ${o.descriptionCa}` : o.descriptionCa))
                    .join(' · ')}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleGenerateProposals}
                  disabled={
                    isGenerating ||
                    (generatorMode === 'anchor' &&
                      (selectedAnchorGarments.length === 0 || !anchorValidation.valid))
                  }
                  className="px-5 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isGenerating
                      ? 'Creant propostes...'
                      : generatorMode === 'anchor'
                      ? `Crear outfits amb ${selectedAnchorGarments.length || 1} peça`
                      : t.outfits.generateAuto}
                  </span>
                </button>
              </div>
            </div>

            {/* Filters Always Visible Upfront (Matching Garment Card Selectors) */}
            <div className="pt-4 border-t border-[#E4DDD2] space-y-4">
              {/* Multi-select Seasons (4 seasons; all 4 = Atemporal) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-[#5A524A]">
                    {t.inventory.seasonLabel}{' '}
                    <span className="font-normal text-[#787067]">(multiselecció)</span>
                    {hasAtemporalSeason(selectedSeasons) && (
                      <span className="font-normal text-[#78634B] ml-1.5">
                        · Atemporal (totes les temporades)
                      </span>
                    )}
                  </label>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {selectedSeasons.length} seleccionades
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['primavera', 'estiu', 'tardor', 'hivern'] as Season[]).map((s) => {
                    const active = selectedSeasons.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleToggleSeason(s)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {t.seasons[s]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Styles (same chip control as GarmentModal) */}
              <div className="pt-3 border-t border-[#E4DDD2] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-[#5A524A]">
                    {t.inventory.styleLabel}{' '}
                    <span className="font-normal text-[#787067]">(multiselecció)</span>
                  </label>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {selectedStyles.length === 0
                      ? 'Automàtic segons ocasió'
                      : `${selectedStyles.length} seleccionats`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStyles([])}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      selectedStyles.length === 0
                        ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                        : 'bg-[#FAF8F5] text-[#787067] border-[#DFD6C9] hover:border-[#8C7B65]'
                    }`}
                  >
                    Automàtic
                  </button>
                  {availableStyleOptions.map((opt) => {
                    const active = selectedStyles.includes(opt.value);
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => handleToggleStyleFilter(opt.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {opt.labelCa}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Color Palette Selection (Always Multi-select) */}
              <div className="pt-3 border-t border-[#E4DDD2] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#5A524A] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                    <span>
                      {t.outfits.colorPaletteLabel}{' '}
                      <span className="font-normal text-[#787067]">(multiselecció)</span>
                    </span>
                  </span>
                  {(() => {
                    const totalSelectedCount =
                      selectedPaletteIds.length + customPaletteColors.length;
                    return (
                      <div className="flex items-center gap-2.5">
                        <span className="text-[11px] text-[#787067] tabular-nums">
                          {totalSelectedCount === 0
                            ? 'Qualsevol paleta'
                            : `${totalSelectedCount} ${
                                totalSelectedCount === 1 ? 'seleccionada' : 'seleccionades'
                              }`}
                        </span>
                        {totalSelectedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSelectPresetPalette('all')}
                            className="text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline-offset-2 hover:underline cursor-pointer"
                          >
                            Reiniciar paleta
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Preset Palettes */}
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_PALETTES.map((palette) => {
                    const isAllPalette = palette.id === 'all';
                    const isActive = isAllPalette
                      ? selectedPaletteIds.length === 0 && customPaletteColors.length === 0
                      : selectedPaletteIds.includes(palette.id);
                    return (
                      <button
                        key={palette.id}
                        type="button"
                        onClick={() => handleSelectPresetPalette(palette.id)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          isActive
                            ? isAllPalette
                              ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                              : 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        <span className="flex items-center -space-x-1">
                          {palette.swatches.map((hex, i) => (
                            <span
                              key={i}
                              className={`w-3 h-3 rounded-full border ${
                                isActive && !isAllPalette
                                  ? 'border-white/30'
                                  : 'border-black/15'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                        <span>{palette.labelCa}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Individual Color Swatches */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#787067] mr-1">
                    Colors exactes <span className="text-[#8C8379]">(multiselecció)</span>:
                  </span>
                  {availableColorSwatches.map((c) => {
                    const selected = customPaletteColors.includes(c.value);
                    return (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => handleToggleCustomColor(c.value)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#1E1D1B] border-[#1E1D1B] text-[#FAF8F5]'
                            : 'bg-[#FAF8F5] border-[#DFD6C9] text-[#595148] hover:border-[#8C7B65]'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                            selected ? 'border-white/30' : 'border-black/20'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                        <span>{c.labelCa}</span>
                      </button>
                    );
                  })}
                </div>
                {specificColorMissingWarning.length > 0 && (
                  <p className="text-[11px] text-[#7A531C]">
                    Nota: ara mateix no tens peces a l&apos;armari amb color{' '}
                    {specificColorMissingWarning
                      .map((val) => availableColorSwatches.find((c) => c.value === val)?.labelCa || val)
                      .join(', ')}
                    .
                  </p>
                )}
              </div>
            </div>

            {stylistError && (
              <div className="p-3.5 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span className="break-words">{stylistError}</span>
                  </div>
                  {suggestedWardrobeGap && (
                    <button
                      type="button"
                      disabled={isSearchingGapStore}
                      onClick={() => handleSearchWardrobeGapOnline(suggestedWardrobeGap)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Store className="w-3.5 h-3.5" />
                      <span>
                        {isSearchingGapStore
                          ? 'Cercant alternatives...'
                          : 'Buscar alternativa a botigues online'}
                      </span>
                    </button>
                  )}
                </div>

                {gapStoreError && (
                  <p className="text-xs text-[#9C3B2E] break-words">{gapStoreError}</p>
                )}

                {gapStoreResult && (
                  <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] text-[#1E1D1B] space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-[11px] text-[#78634B] font-medium">
                          Peça recomanada a adquirir · {getMissingSlotLabel(gapStoreResult.missingSlot)}{' '}
                          {gapStoreResult.recommendedColor ? `· ${gapStoreResult.recommendedColor}` : ''}
                        </p>
                        <h5 className="font-editorial text-xl text-[#1E1D1B]">
                          {gapStoreResult.recommendedPieceName}
                        </h5>
                        <p className="text-xs text-[#595148]">{gapStoreResult.keyFeatures}</p>
                        <p className="text-xs text-[#787067]">{gapStoreResult.whyItCompletesOutfit}</p>
                      </div>
                      <button
                        type="button"
                        disabled={gapStoreResult.addedToShopping}
                        onClick={() =>
                          handleAddStoreIdeaToShopping(
                            '__gap__',
                            {
                              title: suggestedWardrobeGap?.suggestedTitleCa || 'Fons d\'armari',
                              style: selectedStyles[0] || preferences.predominantStyle || 'Minimalista',
                              occasion: selectedOccasions[0] || 'Diari',
                            },
                            gapStoreResult
                          )
                        }
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                          gapStoreResult.addedToShopping
                            ? 'bg-[#EDF4EE] text-[#264D2C] border border-[#C3DBC7]'
                            : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                        }`}
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        <span>{gapStoreResult.addedToShopping ? 'Afegit a compres' : 'Afegir a compres'}</span>
                      </button>
                    </div>

                    {gapStoreResult.alternatives && gapStoreResult.alternatives.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[#EFE9DF]">
                        {gapStoreResult.alternatives.map((alt) => {
                          const isAdded = gapStoreResult.addedAlternativeIds?.includes(alt.id);
                          return (
                            <div
                              key={alt.id}
                              className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] flex flex-col justify-between gap-2 min-w-0"
                            >
                              <div className="flex gap-2.5 min-w-0">
                                <div className="w-14 h-18 rounded overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                                  {alt.imageUrl ? (
                                    <img
                                      src={alt.imageUrl}
                                      alt={alt.name}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <Store className="w-4 h-4 text-[#8C8378]" />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center justify-between gap-1 text-[11px]">
                                    <span className="font-semibold text-[#1E1D1B] truncate">
                                      {alt.store}
                                    </span>
                                    <span className="font-semibold text-[#1E1D1B] tabular-nums shrink-0">
                                      {alt.price !== null ? `${alt.price} €` : 'Veure preu'}
                                    </span>
                                  </div>
                                  <p className="text-xs text-[#3D3833] line-clamp-2 break-words">
                                    {alt.name}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4DDD2]">
                                <button
                                  type="button"
                                  disabled={isAdded}
                                  onClick={() =>
                                    handleAddStoreIdeaToShopping(
                                      '__gap__',
                                      {
                                        title: suggestedWardrobeGap?.suggestedTitleCa || 'Fons d\'armari',
                                        style: selectedStyles[0] || 'Minimalista',
                                        occasion: selectedOccasions[0] || 'Diari',
                                      },
                                      gapStoreResult,
                                      alt
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                    isAdded
                                      ? 'bg-[#EDF4EE] text-[#264D2C]'
                                      : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                  }`}
                                >
                                  {isAdded ? 'Afegida' : 'Afegir'}
                                </button>
                                <a
                                  href={alt.productUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                                >
                                  <span>Veure fitxa</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-[#EFE9DF]">
                      {gapStoreResult.stores.map((s) => (
                        <div
                          key={s.store}
                          className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1E1D1B] truncate">{s.store}</p>
                            <p className="text-[11px] text-[#595148] truncate">«{s.searchKeywords}»</p>
                          </div>
                          <a
                            href={s.directSearchUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                          >
                            <span>Cercar</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Collapsible Learned Preferences Strip */}
            {(dislikedRecords.length > 0 ||
              personalProfile.colors.colorPairRules.length > 0 ||
              personalProfile.garmentsAndSilhouettes.dislikedGarmentIds.length > 0 ||
              personalProfile.styleAndOccasion.avoidedStyles.length > 0) && (
              <div className="pt-3 border-t border-[#E4DDD2] space-y-2.5">
                <button
                  type="button"
                  onClick={() => setShowLearnedRules((prev) => !prev)}
                  className="w-full flex items-center justify-between gap-2 text-left text-xs text-[#595148] hover:text-[#1E1D1B] cursor-pointer"
                >
                  <span className="font-medium">
                    Aprenentatge dels teus gusts{' '}
                    <span className="font-normal text-[#787067] tabular-nums">
                      ({dislikedRecords.length} valoracions ·{' '}
                      {personalProfile.colors.colorPairRules.length +
                        personalProfile.garmentsAndSilhouettes.dislikedGarmentIds.length +
                        personalProfile.styleAndOccasion.avoidedStyles.length +
                        personalProfile.garmentsAndSilhouettes.dislikedGarmentTypes.length}{' '}
                      regles actives)
                    </span>
                  </span>
                  {showLearnedRules ? (
                    <ChevronUp className="w-4 h-4 text-[#787067] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#787067] shrink-0" />
                  )}
                </button>

                {showLearnedRules && (
                  <div className="space-y-2 pt-1 max-h-72 overflow-y-auto pr-1">
                    {personalProfile.colors.colorPairRules.map((pair) => (
                      <div
                        key={`pair_${pair.pairKey}`}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-lg bg-[#FAF8F5] border border-[#E4DDD2]"
                      >
                        <div className="min-w-0 flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-medium text-[#1E1D1B]">
                            Color: {pair.colorA} + {pair.colorB}
                          </span>
                          <span className="text-[11px] text-[#78634B]">
                            {pair.state === 'explicitly_prohibited'
                              ? 'Prohibició explícita'
                              : pair.state === 'preferred'
                              ? 'Preferida'
                              : pair.state === 'rejected'
                              ? 'Rebutjada'
                              : pair.state === 'low_preference'
                              ? 'Poc preferida'
                              : 'Acceptada'}{' '}
                            · {pair.origin === 'manual' ? 'Manual' : 'Valoració'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const current = storage.getPersonalPreferencesProfile();
                            storage.savePersonalPreferencesProfile({
                              ...current,
                              colors: {
                                ...current.colors,
                                colorPairRules: current.colors.colorPairRules.filter(
                                  (r) => r.pairKey !== pair.pairKey
                                ),
                              },
                            });
                          }}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium text-[#7D746A] hover:text-[#9C3B2E] hover:bg-[#F4EFE8] border border-[#DFD6C9] shrink-0 cursor-pointer"
                        >
                          Oblidar
                        </button>
                      </div>
                    ))}
                    {dislikedRecords.map((rec, idx) => {
                      const summaryText =
                        rec.summaryRule ||
                        formatDislikeSummaryCa({
                          title: rec.title,
                          reasons: rec.reasons,
                          note: rec.note,
                          occasion: rec.occasion,
                          style: rec.style,
                          seasons: rec.seasons,
                          problematicNames: (rec.problematicGarmentIds || [])
                            .map((id) => getGarment(id)?.name || '')
                            .filter(Boolean),
                          items: (rec.itemIds || [])
                            .map((id) => getGarment(id))
                            .filter((g): g is Garment => Boolean(g)),
                        });
                      return (
                        <div
                          key={`${rec.exactSignature}_${idx}`}
                          className="flex items-start justify-between gap-3 p-2.5 rounded-lg bg-[#FAF8F5] border border-[#E4DDD2]"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs text-[#1E1D1B] break-words leading-snug">
                              {summaryText}
                              {(rec.rejectionCount || 1) > 1 && (
                                <span className="ml-1.5 text-[11px] text-[#9C3B2E] font-medium">
                                  (×{rec.rejectionCount})
                                </span>
                              )}
                            </p>
                            {rec.title && (
                              <p className="text-[11px] text-[#787067] truncate">
                                Proposta: {rec.title}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => storage.removeDislikedProposal(rec)}
                            className="px-2.5 py-1 rounded-md text-[11px] font-medium text-[#7D746A] hover:text-[#9C3B2E] hover:bg-[#F4EFE8] border border-[#DFD6C9] shrink-0 cursor-pointer transition-colors"
                          >
                            Oblidar
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Optional Diagnostic Mode Coverage Panel */}
          {diagnosticMode && liveCoverageDiagnostics && (
            <div className="p-5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD3] pb-3">
                <div className="space-y-0.5">
                  <h4 className="font-editorial text-lg text-[#1E1D1B] flex items-center gap-2">
                    <Activity className="w-4 h-4 text-[#78634B]" />
                    <span>Diagnòstic de cobertura i rotació de l&apos;armari</span>
                  </h4>
                  <p className="text-[11px] text-[#6B6258]">
                    Separa l&apos;ús real a la vida diària (wearCount) de l&apos;exposició al generador.
                  </p>
                </div>
                <span className="text-[11px] text-[#787067] tabular-nums">
                  Pool candidat: {liveCoverageDiagnostics.candidatePoolSize} / {liveCoverageDiagnostics.eligibleGarmentsCount} elegibles ({liveCoverageDiagnostics.totalOwnedGarments} actives)
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  ['Mai proposades', liveCoverageDiagnostics.neverAppearedIds.length],
                  ['Poc mostrades', liveCoverageDiagnostics.rarelyAppearedIds.length],
                  ['Sobreexposades', liveCoverageDiagnostics.overExposedIds.length],
                  ['Sense combos vàlids', liveCoverageDiagnostics.noValidCombosIds.length],
                  ['En outfits rebutjats', liveCoverageDiagnostics.inRejectedOutfitsIds.length],
                  ['Poc usades (real)', liveCoverageDiagnostics.realLifeUnderwornIds.length],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] space-y-0.5"
                  >
                    <p className="text-[11px] text-[#6B6258]">{label}</p>
                    <p className="text-base font-semibold text-[#1E1D1B] tabular-nums">{val}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {liveCoverageDiagnostics.neverAppearedIds.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] space-y-1">
                    <p className="font-medium text-[#1E1D1B]">
                      Peces que encara no han aparegut ({liveCoverageDiagnostics.neverAppearedIds.length})
                    </p>
                    <p className="text-[11px] text-[#595148] break-words">
                      {liveCoverageDiagnostics.neverAppearedIds
                        .slice(0, 10)
                        .map((id) => getGarment(id)?.name || id)
                        .join(' · ')}
                      {liveCoverageDiagnostics.neverAppearedIds.length > 10 ? ' ...' : ''}
                    </p>
                  </div>
                )}

                {liveCoverageDiagnostics.noValidCombosIds.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] space-y-1">
                    <p className="font-medium text-[#9C3B2E]">
                      Peces sense combinacions vàlides en aquesta generació ({liveCoverageDiagnostics.noValidCombosIds.length})
                    </p>
                    <div className="space-y-1 max-h-28 overflow-y-auto">
                      {liveCoverageDiagnostics.entries
                        .filter((e) => e.status === 'no_valid_combinations')
                        .slice(0, 8)
                        .map((e) => (
                          <p key={e.garmentId} className="text-[11px] text-[#6B2D25]">
                            <strong>{e.name}</strong>: {e.conflictReason || 'Sense combinació coherent'}
                          </p>
                        ))}
                    </div>
                  </div>
                )}

                {liveCoverageDiagnostics.overExposedIds.length > 0 && (
                  <div className="p-3 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] space-y-1">
                    <p className="font-medium text-[#1E1D1B]">
                      Peces que apareixen amb molta freqüència
                    </p>
                    <p className="text-[11px] text-[#595148]">
                      {liveCoverageDiagnostics.entries
                        .filter((e) => e.status === 'over_exposed')
                        .slice(0, 8)
                        .map((e) => `${e.name} (${e.appearancesInProposals}× gen / ${e.wearCount}× real)`)
                        .join(' · ')}
                    </p>
                  </div>
                )}

                {(liveCoverageDiagnostics.underusedColors.length > 0 ||
                  liveCoverageDiagnostics.underusedCategories.length > 0) && (
                  <div className="p-3 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] space-y-1">
                    <p className="font-medium text-[#1E1D1B]">
                      Colors i categories menys representats
                    </p>
                    <p className="text-[11px] text-[#595148]">
                      Colors:{' '}
                      {liveCoverageDiagnostics.underusedColors
                        .slice(0, 5)
                        .map((c) => `${c.color} (${c.appearances}/${c.ownedCount})`)
                        .join(', ') || 'Equilibrats'}
                    </p>
                    <p className="text-[11px] text-[#595148]">
                      Categories:{' '}
                      {liveCoverageDiagnostics.underusedCategories
                        .slice(0, 5)
                        .map((c) => `${c.category} (${c.appearances}/${c.ownedCount})`)
                        .join(', ') || 'Equilibrades'}
                    </p>
                  </div>
                )}
              </div>

              {discardedSummary.length > 0 && (
                <div className="pt-2 border-t border-[#E6DFD3] flex flex-wrap items-center gap-2 text-[11px] text-[#595148]">
                  <span className="font-medium text-[#1E1D1B] flex items-center gap-1">
                    <ShieldBan className="w-3.5 h-3.5 text-[#78634B]" />
                    Candidats descartats:
                  </span>
                  {discardedSummary.map((d) => (
                    <span
                      key={d.reasonCode}
                      className="px-2 py-0.5 rounded bg-[#F4EFE8] border border-[#DFD6C9]"
                    >
                      {d.label}: <strong className="tabular-nums">{d.count}</strong>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {proposals.length === 0 && !isGenerating ? (
            <div className="p-8 sm:p-12 text-center rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3">
              <p className="text-sm text-[#6B6258] max-w-lg mx-auto break-words">
                La IA analitzarà les teves peces reals, preferències i inspiracions per presentar-te 10 outfits complets llestos per aprovar o ajustar.
              </p>
              <button
                onClick={handleGenerateProposals}
                className="px-5 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
              >
                {t.outfits.generateAuto}
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {proposals.map((rawProp, propIdx) => {
                const prop = sanitizeOutfitAccessoryTights(
                  rawProp,
                  ownedGarments,
                  rawProp.season && rawProp.season.length > 0 ? rawProp.season : selectedSeasons,
                  propIdx
                );
                const isAdapting = adaptingProposalId === prop.tempId;
                const coreItemsForTightsCheck = [
                  getGarment(prop.onePieceId),
                  getGarment(prop.topId),
                  getGarment(prop.bottomId),
                ];
                const hasPants = hasPantsInOutfit(coreItemsForTightsCheck);
                const pieces = [
                  { label: t.outfits.slots.onePiece, item: getGarment(prop.onePieceId) },
                  { label: t.outfits.slots.top, item: getGarment(prop.topId) },
                  { label: t.outfits.slots.bottom, item: getGarment(prop.bottomId) },
                  { label: t.outfits.slots.midLayer, item: getGarment(prop.midLayerId) },
                  { label: t.outfits.slots.outerwear, item: getGarment(prop.outerwearId) },
                  { label: t.outfits.slots.footwear, item: getGarment(prop.footwearId) },
                  { label: t.outfits.slots.bag, item: getGarment(prop.bagId) },
                  ...(prop.accessoryIds || []).map((id) => ({
                    label: t.outfits.slots.accessories,
                    item: getGarment(id),
                  })),
                ].filter(
                  (slot) =>
                    Boolean(slot.item) && !(hasPants && isTightsGarment(slot.item))
                );

                const propSeasons =
                  rawProp.season && rawProp.season.length > 0 ? rawProp.season : selectedSeasons;
                const propSlotAssignments = getOutfitSlotAssignments(prop);
                const mismatchSuggestions = detectOutfitMismatchSuggestions({
                  slots: propSlotAssignments,
                  occasion: prop.occasion || selectedOccasions[0] || 'Diari',
                  effectiveSeasons: propSeasons,
                  wardrobeGarments: ownedGarments,
                  learnedProfile,
                });
                const missingSlots = getMissingSlotsForProposal(prop);
                const storeTargetOptions = buildStoreTargetOptions(
                  prop,
                  missingSlots,
                  mismatchSuggestions
                );
                const isStoreDrawerOpen = openStoreDrawerForId === prop.tempId;
                const currentStoreTarget =
                  selectedStoreTargetByProp[prop.tempId] ||
                  storeTargetOptions[0] || {
                    key: 'missing:footwear',
                    mode: 'missing' as const,
                    slot: 'footwear' as MissingSlotKey,
                  };
                const currentStores =
                  selectedStoresByProp[prop.tempId] || availableStoreChoices.slice(0, 6);
                const storeResult = storeResultsByProp[prop.tempId];
                const storeError = storeErrorByProp[prop.tempId];
                const isSearchingStore = searchingStoreForPropId === prop.tempId;
                const propNoteValue =
                  proposalNoteDrafts[prop.tempId] !== undefined
                    ? proposalNoteDrafts[prop.tempId]
                    : prop.stylingNote || '';

                return (
                  <div
                    key={prop.tempId}
                    className={`p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-5 transition-opacity ${
                      isAdapting ? 'opacity-60' : ''
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-2 flex-1 max-w-2xl">
                        <p className="text-xs text-[#78634B]">
                          {[
                            prop.occasion,
                            prop.style,
                            prop.anchorGarmentIds?.length
                              ? 'Creat a partir de peça protagonista'
                              : undefined,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <h4 className="font-editorial text-2xl text-[#1E1D1B]">
                          {prop.title}
                        </h4>
                        <p className="text-xs text-[#595148] leading-relaxed">
                          {prop.harmonyReason}
                        </p>
                        {prop.highlightReason && (
                          <p className="text-[11px] text-[#78634B] leading-relaxed">
                            {prop.highlightReason}
                          </p>
                        )}

                        {/* Complete Styling Notes Textarea */}
                        <div className="pt-1">
                          <label className="text-[11px] font-medium text-[#787067] block mb-1">
                            {t.outfits.notesLabel}
                          </label>
                          <textarea
                            rows={3}
                            value={propNoteValue}
                            onChange={(e) =>
                              setProposalNoteDrafts((prev) => ({
                                ...prev,
                                [prop.tempId]: e.target.value,
                              }))
                            }
                            onBlur={() => handleCommitProposalNote(prop)}
                            placeholder="Afegeix notes d'estil..."
                            className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B] leading-relaxed resize-y min-h-[72px]"
                          />
                        </div>
                      </div>

                      <div className="flex flex-col items-start lg:items-end gap-3 shrink-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            onClick={() => handleAcceptProposal(prop)}
                            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] whitespace-nowrap cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.outfits.acceptProposal}</span>
                          </button>
                          <button
                            onClick={() => {
                              setSelectedTryOnOutfitId(prop.tempId);
                              setSubView('tryon');
                            }}
                            className="px-3.5 py-2 rounded-lg bg-[#F4EFE8] text-[#1E1D1B] border border-[#DFD6C9] text-xs font-medium hover:bg-[#EAE2D6] whitespace-nowrap cursor-pointer"
                          >
                            {t.outfits.tryOnTab}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCloseProposal(prop.tempId)}
                            className="p-2 rounded-lg text-[#7D746A] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer"
                            title="Tancar proposta (es podrà tornar a proposar)"
                            aria-label={t.outfits.discardProposal}
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>

                        {/* Proposal Rating Controls */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRateProposal(prop, 'like')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              prop.feedback === 'like'
                                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>{t.outfits.feedback.like}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRateProposal(prop, 'love')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              prop.feedback === 'love'
                                ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <Heart
                              className={`w-3 h-3 ${prop.feedback === 'love' ? 'fill-current' : ''}`}
                            />
                            <span>{t.outfits.feedback.love}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRateProposal(prop, 'dislike')}
                            title="Indica per què no t'agrada perquè el sistema n'aprengui"
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              dislikeDraftForId === prop.tempId || prop.feedback === 'dislike'
                                ? 'bg-[#5A524A] text-[#FAF8F5] border-[#5A524A]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>{t.outfits.feedback.dislike}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Inline Structured Dislike Feedback Drawer */}
                    {dislikeDraftForId === prop.tempId && (
                      <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <h5 className="text-xs font-semibold text-[#1E1D1B]">
                              Per què no et convenç aquesta proposta?
                            </h5>
                            <p className="text-[11px] text-[#6B6258]">
                              El sistema guardarà el criteri i l&apos;aplicarà en futures combinacions.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDislikeDraftForId(null);
                              setDislikeErrorHint(null);
                            }}
                            aria-label="Tancar feedback"
                            className="p-1 rounded-md text-[#787067] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[11px] font-medium text-[#5A524A] block">
                            Motius principals (multiselecció)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {DISLIKE_REASON_OPTIONS.map((opt) => {
                              const active = dislikeReasons.includes(opt.code);
                              return (
                                <button
                                  key={opt.code}
                                  type="button"
                                  title={opt.hintCa}
                                  onClick={() => handleToggleDislikeReason(opt.code)}
                                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                      : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                                  }`}
                                >
                                  {opt.labelCa}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {pieces.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-medium text-[#5A524A] block">
                              Quina peça o peces han fallat? (opcional)
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {pieces.map((slot) => {
                                const g = slot.item!;
                                const selected = dislikeProblemIds.includes(g.id);
                                return (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => handleToggleDislikeProblemGarment(g.id)}
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                                      selected
                                        ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E] font-medium'
                                        : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                                    }`}
                                  >
                                    {g.imageUrl && (
                                      <img
                                        src={g.imageUrl}
                                        alt=""
                                        referrerPolicy="no-referrer"
                                        className="w-4 h-4 rounded object-contain bg-white/80 shrink-0"
                                      />
                                    )}
                                    <span className="truncate max-w-[160px]">{g.name}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-[#5A524A] block">
                            Detall addicional (opcional)
                          </label>
                          <input
                            type="text"
                            value={dislikeNote}
                            onChange={(e) => {
                              setDislikeErrorHint(null);
                              setDislikeNote(e.target.value);
                            }}
                            placeholder="Ex: Aquest marró no lliga amb el negre, o busco un calçat més còmode..."
                            className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B] placeholder:text-[#9A9085]"
                          />
                        </div>

                        {dislikeErrorHint && (
                          <p className="text-[11px] text-[#9C3B2E]">{dislikeErrorHint}</p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSubmitProposalDislike(prop, false)}
                              className="px-3.5 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
                            >
                              Guardar motiu i descartar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const targetSlotEntry =
                                  (dislikeProblemIds.length > 0 &&
                                    propSlotAssignments.find(
                                      (s) => s.item && dislikeProblemIds.includes(s.item.id)
                                    )) ||
                                  propSlotAssignments.find(
                                    (s) =>
                                      s.item &&
                                      (s.slot === 'footwear' ||
                                        s.slot === 'bag' ||
                                        s.slot === 'outerwear' ||
                                        s.slot === 'top' ||
                                        s.slot === 'bottom')
                                  );
                                if (targetSlotEntry?.item) {
                                  const reasonText =
                                    dislikeNote.trim() ||
                                    dislikeReasons
                                      .map(
                                        (code) =>
                                          DISLIKE_REASON_OPTIONS.find((o) => o.code === code)
                                            ?.labelCa
                                      )
                                      .filter(Boolean)
                                      .join(', ') ||
                                    `La peça «${targetSlotEntry.item.name}» no acaba d'encaixar`;
                                  setDislikeDraftForId(null);
                                  setDislikeErrorHint(null);
                                  handleOpenAndSearchAlternative(prop.tempId, prop, {
                                    key: `replace:${targetSlotEntry.slot}:${targetSlotEntry.item.id}`,
                                    mode: 'replace',
                                    slot: targetSlotEntry.slot,
                                    garmentId: targetSlotEntry.item.id,
                                    mismatchReason: reasonText,
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAF8F5] text-[#1E1D1B] border border-[#8C7B65] text-xs font-medium hover:bg-[#EAE2D6] cursor-pointer"
                            >
                              <Store className="w-3.5 h-3.5 text-[#78634B]" />
                              <span>Buscar alternativa a botigues</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSubmitProposalDislike(prop, true)}
                              className="px-3 py-1.5 rounded-lg bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] text-xs font-medium hover:bg-[#EAE2D6] cursor-pointer"
                            >
                              Descartar sense detall
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setDislikeDraftForId(null);
                              setDislikeErrorHint(null);
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs text-[#787067] hover:text-[#1E1D1B] cursor-pointer"
                          >
                            Cancel·lar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Visual Real Garments Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
                      {pieces.map((slot, i) => {
                        const isAnchorPiece = Boolean(
                          slot.item && prop.anchorGarmentIds?.includes(slot.item.id)
                        );
                        return (
                          <div key={i} className="space-y-1.5 min-w-0">
                            <div
                              className={`aspect-3/4 rounded-xl overflow-hidden flex items-center justify-center ${
                                isAnchorPiece
                                  ? 'bg-[#F4EFE8] border-2 border-[#78634B]'
                                  : 'bg-[#F7F3EC] border border-[#E4DDD2]'
                              }`}
                            >
                              {slot.item?.imageUrl ? (
                                <img
                                  src={slot.item.imageUrl}
                                  alt={slot.item.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-contain p-1"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center gap-1 p-2 text-center text-[#8C8378]">
                                  <Shirt className="w-5 h-5" />
                                  <span className="text-[10px] leading-tight line-clamp-2">
                                    {slot.item?.name || slot.label}
                                  </span>
                                </div>
                              )}
                            </div>
                            <p
                              className={`text-[11px] truncate ${
                                isAnchorPiece ? 'text-[#78634B] font-semibold' : 'text-[#787067]'
                              }`}
                            >
                              {isAnchorPiece ? `Peça protagonista · ${slot.label}` : slot.label}
                            </p>
                            <p className="text-xs text-[#1E1D1B] font-medium truncate">
                              {slot.item?.name}
                            </p>
                          </div>
                        );
                      })}
                    </div>

                    {/* Mismatch & Missing Piece Store Alternatives Drawer */}
                    {(mismatchSuggestions.length > 0 ||
                      missingSlots.length > 0 ||
                      isStoreDrawerOpen) && (
                      <div className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3 min-w-0">
                        {mismatchSuggestions.length > 0 && (
                          <div className="space-y-2 pb-2.5 border-b border-[#E4DDD2]">
                            <p className="text-xs font-medium text-[#1E1D1B]">
                              Peces que no acaben d&apos;encaixar · Alternatives recomanades
                            </p>
                            <div className="space-y-2">
                              {mismatchSuggestions.map((m) => (
                                <div
                                  key={`${m.slot}_${m.garmentId}`}
                                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <p className="text-[#3D3833] break-words">{m.reasonCa}</p>
                                    <p className="text-[11px] text-[#78634B] break-words">
                                      Recomanació: {m.suggestedAlternativeSpecsCa}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={isSearchingStore}
                                    onClick={() =>
                                      handleOpenAndSearchAlternative(prop.tempId, prop, {
                                        key: `replace:${m.slot}:${m.garmentId}`,
                                        mode: 'replace',
                                        slot: m.slot,
                                        garmentId: m.garmentId,
                                        mismatchReason: m.reasonCa,
                                      })
                                    }
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <Store className="w-3.5 h-3.5" />
                                    <span>Buscar alternativa a botigues</span>
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                          <div className="text-xs text-[#595148] break-words min-w-0">
                            {missingSlots.length > 0 ? (
                              <>
                                <span className="font-medium text-[#1E1D1B]">
                                  Peces pendents de completar:
                                </span>{' '}
                                {missingSlots.map((s) => getMissingSlotLabel(s)).join(', ')}
                              </>
                            ) : (
                              <span>
                                Pots cercar una peça alternativa a botigues online per millorar qualsevol bloc d&apos;aquest conjunt.
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenStoreDrawer(prop.tempId, storeTargetOptions)}
                            className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAF8F5] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Store className="w-3.5 h-3.5 text-[#78634B]" />
                            <span>
                              {isStoreDrawerOpen
                                ? 'Amagar cercador'
                                : missingSlots.length > 0
                                ? t.outfits.storeInspirationBtn
                                : 'Cercar alternatives a botigues'}
                            </span>
                          </button>
                        </div>

                        {isStoreDrawerOpen && (
                          <div className="pt-3 border-t border-[#E4DDD2] space-y-3">
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                              <div className="md:col-span-4">
                                <label className="text-[11px] font-medium text-[#5A524A] block mb-1">
                                  Peça a cercar o substituir
                                </label>
                                <select
                                  value={currentStoreTarget.key}
                                  onChange={(e) => {
                                    const found = storeTargetOptions.find(
                                      (opt) => opt.key === e.target.value
                                    );
                                    if (found) {
                                      setSelectedStoreTargetByProp((prev) => ({
                                        ...prev,
                                        [prop.tempId]: found,
                                      }));
                                    }
                                  }}
                                  className="w-full text-xs px-2.5 py-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                >
                                  {storeTargetOptions.map((opt) => (
                                    <option key={opt.key} value={opt.key}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="md:col-span-5">
                                <label className="text-[11px] font-medium text-[#5A524A] block mb-1">
                                  Botigues online on cercar
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                  {availableStoreChoices.map((storeName) => {
                                    const active = currentStores.includes(storeName);
                                    return (
                                      <button
                                        key={storeName}
                                        type="button"
                                        onClick={() =>
                                          handleToggleStoreForProp(prop.tempId, storeName)
                                        }
                                        className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                                          active
                                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                                        }`}
                                      >
                                        {storeName}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="md:col-span-3 flex justify-end">
                                <button
                                  type="button"
                                  disabled={isSearchingStore}
                                  onClick={() => handleSearchStoreInspiration(prop.tempId, prop)}
                                  className="w-full px-3.5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 cursor-pointer flex items-center justify-center gap-1.5"
                                >
                                  <Sparkles className="w-3.5 h-3.5" />
                                  <span>
                                    {isSearchingStore
                                      ? 'Cercant...'
                                      : currentStoreTarget.mode === 'replace'
                                      ? 'Cercar alternatives'
                                      : 'Demanar inspiració'}
                                  </span>
                                </button>
                              </div>
                            </div>

                            {currentStoreTarget.mismatchReason && (
                              <p className="text-[11px] text-[#78634B]">
                                Criteri de millora: {currentStoreTarget.mismatchReason}
                              </p>
                            )}

                            {storeError && (
                              <div className="p-2.5 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] break-words">
                                {storeError}
                              </div>
                            )}

                            {storeResult && (
                              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                  <div className="space-y-1">
                                    <p className="text-[11px] text-[#78634B] font-medium">
                                      {storeResult.mode === 'replace' &&
                                      storeResult.replacingGarmentName
                                        ? `Alternativa per substituir «${storeResult.replacingGarmentName}» · `
                                        : ''}
                                      {getMissingSlotLabel(storeResult.missingSlot)} ·{' '}
                                      {storeResult.recommendedColor}
                                    </p>
                                    <h5 className="font-editorial text-xl text-[#1E1D1B]">
                                      {storeResult.recommendedPieceName}
                                    </h5>
                                    <p className="text-xs text-[#595148]">
                                      {storeResult.keyFeatures}
                                    </p>
                                    <p className="text-xs text-[#787067] italic">
                                      {storeResult.whyItCompletesOutfit}
                                    </p>
                                  </div>

                                  <button
                                    type="button"
                                    disabled={storeResult.addedToShopping}
                                    onClick={() =>
                                      handleAddStoreIdeaToShopping(prop.tempId, prop, storeResult)
                                    }
                                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                                      storeResult.addedToShopping
                                        ? 'bg-[#EDF4EE] text-[#264D2C] border border-[#C3DBC7]'
                                        : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                    }`}
                                  >
                                    <ShoppingBag className="w-3.5 h-3.5" />
                                    <span>
                                      {storeResult.addedToShopping
                                        ? 'Afegit a compres'
                                        : 'Afegir a compres'}
                                    </span>
                                  </button>
                                </div>

                                {storeResult.alternatives && storeResult.alternatives.length > 0 && (
                                  <div className="pt-3 border-t border-[#EFE9DF] space-y-2.5">
                                    <p className="text-[11px] font-medium text-[#78634B]">
                                      Propostes reals comparades visualment amb el conjunt
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                      {storeResult.alternatives.map((alt) => {
                                        const isAdded = storeResult.addedAlternativeIds?.includes(
                                          alt.id
                                        );
                                        return (
                                          <div
                                            key={alt.id}
                                            className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] flex flex-col justify-between gap-2 min-w-0"
                                          >
                                            <div className="flex gap-2.5 min-w-0">
                                              <div className="w-14 h-18 rounded overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                                                {alt.imageUrl ? (
                                                  <img
                                                    src={alt.imageUrl}
                                                    alt={alt.name}
                                                    referrerPolicy="no-referrer"
                                                    className="w-full h-full object-cover"
                                                  />
                                                ) : (
                                                  <Store className="w-4 h-4 text-[#8C8378]" />
                                                )}
                                              </div>
                                              <div className="min-w-0 flex-1 space-y-0.5">
                                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                                  <span className="font-semibold text-[#1E1D1B] truncate">
                                                    {alt.store}
                                                  </span>
                                                  <span className="font-semibold text-[#1E1D1B] tabular-nums shrink-0">
                                                    {alt.price !== null ? `${alt.price} €` : 'Veure preu'}
                                                  </span>
                                                </div>
                                                <p className="text-xs text-[#3D3833] line-clamp-2 break-words">
                                                  {alt.name}
                                                </p>
                                                {alt.visualSimilarityScore !== null && (
                                                  <p className="text-[10px] font-medium text-[#264D2C]">
                                                    {alt.visualSimilarityScore}% compatibilitat visual
                                                  </p>
                                                )}
                                              </div>
                                            </div>
                                            <p className="text-[11px] text-[#6B6258] leading-snug break-words">
                                              {alt.matchReasonCa}
                                            </p>
                                            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4DDD2]">
                                              <button
                                                type="button"
                                                disabled={isAdded}
                                                onClick={() =>
                                                  handleAddStoreIdeaToShopping(
                                                    prop.tempId,
                                                    prop,
                                                    storeResult,
                                                    alt
                                                  )
                                                }
                                                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                                  isAdded
                                                    ? 'bg-[#EDF4EE] text-[#264D2C]'
                                                    : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                                }`}
                                              >
                                                {isAdded ? 'Afegida' : 'Afegir'}
                                              </button>
                                              <a
                                                href={alt.productUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                                              >
                                                <span>Veure fitxa</span>
                                                <ExternalLink className="w-3 h-3" />
                                              </a>
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[#EFE9DF]">
                                  {storeResult.stores.map((s) => (
                                    <div
                                      key={s.store}
                                      className="p-3 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] flex flex-col justify-between gap-2 min-w-0"
                                    >
                                      <div className="space-y-1 min-w-0">
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="text-xs font-semibold text-[#1E1D1B] truncate">
                                            {s.store}
                                          </span>
                                          <a
                                            href={s.directSearchUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                                          >
                                            <span>Cercar</span>
                                            <ExternalLink className="w-3 h-3" />
                                          </a>
                                        </div>
                                        <p className="text-[11px] text-[#595148] break-words">
                                          «{s.searchKeywords}»
                                        </p>
                                        {s.styleAngle && (
                                          <p className="text-[11px] text-[#787067] break-words">
                                            {s.styleAngle}
                                          </p>
                                        )}
                                      </div>

                                      {s.groundedLinks && s.groundedLinks.length > 0 && (
                                        <div className="pt-1.5 border-t border-[#E4DDD2] space-y-1 min-w-0">
                                          {s.groundedLinks.map((lnk, idx) => (
                                            <a
                                              key={idx}
                                              href={lnk.uri}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="block text-[11px] text-[#78634B] hover:text-[#1E1D1B] truncate underline"
                                            >
                                              {lnk.title}
                                            </a>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Diagnostic Traceability Panel (Only when Mode diagnòstic is ON) */}
                    {diagnosticMode && prop.trace && (
                      <div className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#1E1D1B] flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-[#78634B]" />
                            Traça de recomanació · Puntuació total:{' '}
                            <span className="tabular-nums">{prop.trace.totalScore}/100</span>
                          </span>
                          <span className="text-[11px] text-[#6B6258]">
                            {prop.trace.selectionReason}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Preferències (35%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.personalPreferences}
                            </strong>
                          </div>
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Color personal (25%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.personalColorHarmony}
                            </strong>
                          </div>
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Ocasió/estil (15%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.occasionAndStyleFit}
                            </strong>
                          </div>
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Silueta (10%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.silhouetteAndProportions}
                            </strong>
                          </div>
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Rotació (10%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.underusedGarmentRotation}
                            </strong>
                          </div>
                          <div className="px-2 py-1 rounded bg-[#FAF8F5] border border-[#E4DDD2]">
                            Diversitat (5%):{' '}
                            <strong className="tabular-nums">
                              {prop.trace.dimensionScores.proposalDiversity}
                            </strong>
                          </div>
                        </div>
                        {prop.trace.appliedPreferences.length > 0 && (
                          <p className="text-[11px] text-[#264D2C]">
                            <strong>Preferències aplicades:</strong>{' '}
                            {prop.trace.appliedPreferences.join(' · ')}
                          </p>
                        )}
                        {prop.trace.penaltiesApplied.length > 0 && (
                          <p className="text-[11px] text-[#8A5618]">
                            <strong>Penalitzacions:</strong>{' '}
                            {prop.trace.penaltiesApplied.join(' · ')}
                          </p>
                        )}
                        {prop.trace.passedMandatoryRules.length > 0 && (
                          <p className="text-[11px] text-[#595148]">
                            <strong>Regles obligatòries superades:</strong>{' '}
                            {prop.trace.passedMandatoryRules.join(' · ')}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Easy One-Click Modification Controls */}
                    <div className="pt-4 border-t border-[#EFE9DF] flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isAdapting}
                        onClick={() => {
                          setProposalNoteDrafts((prev) => {
                            if (!(prop.tempId in prev)) return prev;
                            const next = { ...prev };
                            delete next[prop.tempId];
                            return next;
                          });
                          onEditProposal(prop);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1D1B] hover:bg-[#35332F] text-xs font-medium text-[#FAF8F5] whitespace-nowrap cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Modificar peces</span>
                      </button>

                      {(() => {
                        const anchorSet = new Set(prop.anchorGarmentIds || []);
                        const footwearLocked = Boolean(
                          prop.footwearId && anchorSet.has(prop.footwearId)
                        );
                        const bagLocked = Boolean(prop.bagId && anchorSet.has(prop.bagId));
                        const mainSlotKey = prop.onePieceId ? 'one_piece' : 'top';
                        const mainSlotId = prop.onePieceId || prop.topId;
                        const mainLocked = Boolean(mainSlotId && anchorSet.has(mainSlotId));

                        return (
                          <>
                            <button
                              disabled={isAdapting || footwearLocked}
                              title={
                                footwearLocked
                                  ? 'Peça protagonista fixa en aquesta generació'
                                  : undefined
                              }
                              onClick={() => handleSwapAndAdapt(prop, 'footwear')}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs text-[#1E1D1B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              {footwearLocked ? (
                                <Lock className="w-3 h-3 text-[#78634B]" />
                              ) : (
                                <Shuffle className="w-3 h-3 text-[#78634B]" />
                              )}
                              <span>{t.outfits.swapShoes}</span>
                            </button>

                            <button
                              disabled={isAdapting || bagLocked}
                              title={
                                bagLocked
                                  ? 'Peça protagonista fixa en aquesta generació'
                                  : undefined
                              }
                              onClick={() => handleSwapAndAdapt(prop, 'bag')}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs text-[#1E1D1B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              {bagLocked ? (
                                <Lock className="w-3 h-3 text-[#78634B]" />
                              ) : (
                                <Shuffle className="w-3 h-3 text-[#78634B]" />
                              )}
                              <span>{t.outfits.swapBag}</span>
                            </button>

                            <button
                              disabled={isAdapting || mainLocked}
                              title={
                                mainLocked
                                  ? 'Peça protagonista fixa en aquesta generació'
                                  : undefined
                              }
                              onClick={() => handleSwapAndAdapt(prop, mainSlotKey)}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs text-[#1E1D1B] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              {mainLocked ? (
                                <Lock className="w-3 h-3 text-[#78634B]" />
                              ) : (
                                <RefreshCw className="w-3 h-3 text-[#78634B]" />
                              )}
                              <span>{t.outfits.swapGarment}</span>
                            </button>
                          </>
                        );
                      })()}

                      <button
                        disabled={isGenerating}
                        onClick={handleGenerateProposals}
                        className="ml-auto text-xs font-medium text-[#78634B] hover:text-[#1E1D1B] cursor-pointer"
                      >
                        {t.outfits.requestAnother}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. SAVED OUTFITS */}
      {subView === 'saved' && (
        <div className="space-y-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Rating Filter Bar */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFeedbackFilter('all')}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    feedbackFilter === 'all'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  {t.outfits.allOutfits} ({outfitsWithoutFeedbackFilter.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackFilter('love')}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    feedbackFilter === 'love'
                      ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${feedbackFilter === 'love' ? 'fill-current' : ''}`} />
                  <span>
                    {t.outfits.feedback.love} ({countByFeedback('love')})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackFilter('like')}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    feedbackFilter === 'like'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                  <span>
                    {t.outfits.feedback.like} ({countByFeedback('like')})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackFilter('dislike')}
                  className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ${
                    feedbackFilter === 'dislike'
                      ? 'bg-[#5A524A] text-[#FAF8F5] border-[#5A524A]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                  <span>
                    {t.outfits.feedback.dislike} ({countByFeedback('dislike')})
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSubView('stylist');
                  handleGenerateProposals();
                }}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F] cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t.outfits.generateAuto}</span>
              </button>
            </div>

            {/* Replicated Stylist Generation Filters for Saved Outfits */}
            <div className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4 min-w-0">
              {/* Garment / Piece Filter */}
              <div className="space-y-2 pb-3 border-b border-[#E4DDD2]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSavedPiecePicker((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        showSavedPiecePicker || savedAnchorGarmentIds.length > 0
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                      }`}
                    >
                      <Shirt className="w-3.5 h-3.5" />
                      <span>
                        Filtrar per peça
                        {savedAnchorGarmentIds.length > 0
                          ? ` (${savedAnchorGarmentIds.length})`
                          : ''}
                      </span>
                      {showSavedPiecePicker ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {selectedSavedGarmentObjects.map((sg) => (
                      <div
                        key={sg.id}
                        className="inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg bg-[#EAE2D6] border border-[#8C7B65] text-xs text-[#1E1D1B]"
                      >
                        {sg.imageUrl && (
                          <img
                            src={sg.imageUrl}
                            alt={sg.name}
                            referrerPolicy="no-referrer"
                            className="w-4 h-4 rounded object-cover shrink-0"
                          />
                        )}
                        <span className="truncate max-w-[140px]">{sg.name}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleSavedGarmentFilter(sg.id)}
                          aria-label={`Treure filtre ${sg.name}`}
                          className="text-[#595148] hover:text-[#1E1D1B] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center gap-3 text-[11px] text-[#787067] tabular-nums">
                    <span>
                      Mostrant {displayedOutfits.length} de {outfits.length} outfits
                    </span>
                    {hasActiveSavedFilters && (
                      <button
                        type="button"
                        onClick={handleResetSavedFilters}
                        className="text-[#78634B] hover:text-[#1E1D1B] font-medium underline underline-offset-2 cursor-pointer"
                      >
                        Netejar filtres
                      </button>
                    )}
                  </div>
                </div>

                {showSavedPiecePicker && (
                  <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative flex-1 min-w-[180px]">
                        <Search className="w-3.5 h-3.5 text-[#8C8378] absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={savedPieceSearchQuery}
                          onChange={(e) => setSavedPieceSearchQuery(e.target.value)}
                          placeholder="Cercar peça present als outfits desats..."
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        />
                      </div>
                      <select
                        value={savedPieceCategoryFilter}
                        onChange={(e) =>
                          setSavedPieceCategoryFilter(e.target.value as 'all' | CategoryKey)
                        }
                        className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                      >
                        <option value="all">Totes les categories</option>
                        {sortedWardrobeCategoryKeys.map((catKey) => (
                          <option key={catKey} value={catKey}>
                            {t.categories[catKey]}
                          </option>
                        ))}
                      </select>
                      {savedAnchorGarmentIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSavedAnchorGarmentIds([])}
                          className="text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline cursor-pointer"
                        >
                          Netejar peces
                        </button>
                      )}
                    </div>

                    {filteredSavedPiecePicker.length === 0 ? (
                      <p className="text-xs text-[#6B6258] py-2">
                        Cap peça trobada als outfits guardats amb aquesta cerca.
                      </p>
                    ) : (
                      <div className="max-h-60 overflow-y-auto pr-1 space-y-3">
                        {groupedSavedPiecePicker.map((group) => (
                          <div key={group.category} className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-1">
                              <span>{group.label}</span>
                              <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2">
                              {group.items.map((g) => {
                                const isSelected = savedAnchorGarmentIds.includes(g.id);
                                return (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => handleToggleSavedGarmentFilter(g.id)}
                                    className={`p-2 rounded-xl border text-left transition-colors cursor-pointer space-y-1 min-w-0 ${
                                      isSelected
                                        ? 'bg-[#EAE2D6] border-[#1E1D1B] ring-1 ring-[#1E1D1B]'
                                        : 'bg-[#F4EFE8] border-[#DFD6C9] hover:border-[#8C7B65]'
                                    }`}
                                  >
                                    <div className="aspect-square rounded-lg overflow-hidden bg-[#FAF8F5] flex items-center justify-center relative">
                                      {g.imageUrl ? (
                                        <img
                                          src={g.imageUrl}
                                          alt={g.name}
                                          loading="lazy"
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-contain p-0.5"
                                        />
                                      ) : (
                                        <Shirt className="w-4 h-4 text-[#8C8378]" />
                                      )}
                                      {isSelected && (
                                        <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#1E1D1B] text-white flex items-center justify-center">
                                          <Check className="w-2.5 h-2.5" />
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] font-medium text-[#1E1D1B] truncate">
                                      {g.name}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Multi-select Occasions */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-[#5A524A]">
                    {t.outfits.occasionLabel}{' '}
                    <span className="font-normal text-[#787067]">(multiselecció)</span>
                  </label>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {savedOccasions.length === 0
                      ? 'Totes les ocasions'
                      : `${savedOccasions.length} ${
                          savedOccasions.length === 1 ? 'seleccionada' : 'seleccionades'
                        }`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSavedOccasions([])}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      savedOccasions.length === 0
                        ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                        : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                    }`}
                  >
                    Totes ({outfitsWithoutOccasionFilter.length})
                  </button>
                  {OCCASION_OPTIONS.map((opt) => {
                    const active = savedOccasions.includes(opt.value);
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => handleToggleSavedOccasion(opt.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {opt.label} ({countBySavedOccasion(opt.value)})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Seasons */}
              <div className="pt-3 border-t border-[#E4DDD2] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-[#5A524A]">
                    {t.inventory.seasonLabel}{' '}
                    <span className="font-normal text-[#787067]">(multiselecció)</span>
                    {hasAtemporalSeason(savedSeasons) && (
                      <span className="font-normal text-[#78634B] ml-1.5">
                        · Atemporal (totes les temporades)
                      </span>
                    )}
                  </label>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {savedSeasons.length === 0
                      ? 'Qualsevol temporada'
                      : `${savedSeasons.length} seleccionades`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSavedSeasons([])}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      savedSeasons.length === 0
                        ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                        : 'bg-[#FAF8F5] text-[#787067] border-[#DFD6C9] hover:border-[#8C7B65]'
                    }`}
                  >
                    Totes
                  </button>
                  {(['primavera', 'estiu', 'tardor', 'hivern'] as Season[]).map((s) => {
                    const active = savedSeasons.includes(s);
                    return (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleToggleSavedSeason(s)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {t.seasons[s]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Styles */}
              <div className="pt-3 border-t border-[#E4DDD2] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[11px] font-medium text-[#5A524A]">
                    {t.inventory.styleLabel}{' '}
                    <span className="font-normal text-[#787067]">(multiselecció)</span>
                  </label>
                  <span className="text-[11px] text-[#787067] tabular-nums">
                    {savedStyles.length === 0
                      ? 'Tots els estils'
                      : `${savedStyles.length} seleccionats`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSavedStyles([])}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      savedStyles.length === 0
                        ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                        : 'bg-[#FAF8F5] text-[#787067] border-[#DFD6C9] hover:border-[#8C7B65]'
                    }`}
                  >
                    Tots
                  </button>
                  {availableStyleOptions.map((opt) => {
                    const active = savedStyles.includes(opt.value);
                    return (
                      <button
                        type="button"
                        key={opt.value}
                        onClick={() => handleToggleSavedStyle(opt.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        {opt.labelCa}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-select Color Palettes & Exact Swatches */}
              <div className="pt-3 border-t border-[#E4DDD2] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#5A524A] flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                    <span>
                      {t.outfits.colorPaletteLabel}{' '}
                      <span className="font-normal text-[#787067]">(multiselecció)</span>
                    </span>
                  </span>
                  {(() => {
                    const totalSelectedCount =
                      savedPaletteIds.length + savedCustomColors.length;
                    return (
                      <div className="flex items-center gap-2.5">
                        <span className="text-[11px] text-[#787067] tabular-nums">
                          {totalSelectedCount === 0
                            ? 'Qualsevol paleta'
                            : `${totalSelectedCount} ${
                                totalSelectedCount === 1 ? 'seleccionada' : 'seleccionades'
                              }`}
                        </span>
                        {totalSelectedCount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSelectSavedPresetPalette('all')}
                            className="text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline-offset-2 hover:underline cursor-pointer"
                          >
                            Reiniciar paleta
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {PRESET_PALETTES.map((palette) => {
                    const isAllPalette = palette.id === 'all';
                    const isActive = isAllPalette
                      ? savedPaletteIds.length === 0 && savedCustomColors.length === 0
                      : savedPaletteIds.includes(palette.id);
                    return (
                      <button
                        key={palette.id}
                        type="button"
                        onClick={() => handleSelectSavedPresetPalette(palette.id)}
                        className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          isActive
                            ? isAllPalette
                              ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                              : 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                        }`}
                      >
                        <span className="flex items-center -space-x-1">
                          {palette.swatches.map((hex, i) => (
                            <span
                              key={i}
                              className={`w-3 h-3 rounded-full border ${
                                isActive && !isAllPalette
                                  ? 'border-white/30'
                                  : 'border-black/15'
                              }`}
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </span>
                        <span>{palette.labelCa}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-[#787067] mr-1">
                    Colors exactes <span className="text-[#8C8379]">(multiselecció)</span>:
                  </span>
                  {availableColorSwatches.map((c) => {
                    const selected = savedCustomColors.includes(c.value);
                    return (
                      <button
                        key={c.value}
                        type="button"
                        onClick={() => handleToggleSavedCustomColor(c.value)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                          selected
                            ? 'bg-[#1E1D1B] border-[#1E1D1B] text-[#FAF8F5]'
                            : 'bg-[#FAF8F5] border-[#DFD6C9] text-[#595148] hover:border-[#8C7B65]'
                        }`}
                      >
                        <span
                          className={`w-2.5 h-2.5 rounded-full border shrink-0 ${
                            selected ? 'border-white/30' : 'border-black/20'
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                        <span>{c.labelCa}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {justWornOutfitId && (
            <div className="p-3 rounded-lg bg-[#EDF4EE] border border-[#C3DBC7] text-xs text-[#264D2C] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.outfits.markWornSuccess}</span>
            </div>
          )}

          {displayedOutfits.length === 0 ? (
            <div className="p-12 text-center rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] max-w-lg mx-auto space-y-3">
              <p className="text-sm text-[#6B6258]">
                {hasActiveSavedFilters
                  ? 'Cap outfit guardat coincideix amb els filtres seleccionats.'
                  : t.outfits.noOutfits}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {hasActiveSavedFilters && (
                  <button
                    type="button"
                    onClick={handleResetSavedFilters}
                    className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] text-[#1E1D1B] border border-[#DFD6C9] rounded-lg hover:bg-[#EAE2D6] cursor-pointer"
                  >
                    Netejar filtres
                  </button>
                )}
                <button
                  onClick={() => setSubView('stylist')}
                  className="px-4 py-2 text-xs font-medium bg-[#1E1D1B] text-[#FAF8F5] rounded-lg cursor-pointer"
                >
                  {t.outfits.generateAuto}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {displayedOutfits.map((outfit) => {
                const top = getGarment(outfit.topId);
                const bottom = getGarment(outfit.bottomId);
                const onePiece = getGarment(outfit.onePieceId);
                const midLayer = getGarment(outfit.midLayerId);
                const outerwear = getGarment(outfit.outerwearId);
                const footwear = getGarment(outfit.footwearId);
                const bag = getGarment(outfit.bagId);
                const savedPieces = [
                  { label: t.outfits.slots.onePiece, item: onePiece },
                  { label: t.outfits.slots.top, item: top },
                  { label: t.outfits.slots.bottom, item: bottom },
                  { label: t.outfits.slots.midLayer, item: midLayer },
                  { label: t.outfits.slots.outerwear, item: outerwear },
                  { label: t.outfits.slots.footwear, item: footwear },
                  { label: t.outfits.slots.bag, item: bag },
                  ...(outfit.accessoryIds || []).map((id) => ({
                    label: t.outfits.slots.accessories,
                    item: getGarment(id),
                  })),
                ].filter((slot) => Boolean(slot.item));
                const currentFeedback = getEffectiveFeedback(outfit);
                const noteValue =
                  savedNoteDrafts[outfit.id] !== undefined
                    ? savedNoteDrafts[outfit.id]
                    : outfit.notes || '';
                const seasonText = hasAtemporalSeason(outfit.season)
                  ? 'Atemporal (totes les temporades)'
                  : (outfit.season || [])
                      .map((s) => t.seasons[s] || s)
                      .join(', ');

                const effectiveOccasionLabel =
                  outfit.occasion || inferSavedOutfitOccasions(outfit, garments)[0];

                const savedOutfitSource: OutfitSlotsSource = {
                  title: outfit.name,
                  style: outfit.style || 'Minimalista',
                  occasion: effectiveOccasionLabel,
                  onePieceId: outfit.onePieceId,
                  topId: outfit.topId,
                  bottomId: outfit.bottomId,
                  midLayerId: outfit.midLayerId,
                  outerwearId: outfit.outerwearId,
                  footwearId: outfit.footwearId,
                  bagId: outfit.bagId,
                  accessoryIds: outfit.accessoryIds,
                };
                const savedDrawerId = `saved:${outfit.id}`;
                const savedMismatchSuggestions = detectOutfitMismatchSuggestions({
                  slots: getOutfitSlotAssignments(savedOutfitSource),
                  occasion: effectiveOccasionLabel,
                  effectiveSeasons:
                    outfit.season && outfit.season.length > 0 ? outfit.season : selectedSeasons,
                  wardrobeGarments: ownedGarments,
                  learnedProfile,
                });
                const savedStoreResult = storeResultsByProp[savedDrawerId];
                const savedStoreError = storeErrorByProp[savedDrawerId];
                const isSavedStoreOpen = openStoreDrawerForId === savedDrawerId;
                const isSearchingSavedStore = searchingStoreForPropId === savedDrawerId;

                return (
                  <div
                    key={outfit.id}
                    className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C8BEB0] space-y-5 transition-colors"
                  >
                    {/* Header: Metadata, Title & Actions */}
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 flex-1 max-w-2xl min-w-0">
                        <p className="text-xs text-[#78634B] truncate">
                          {[
                            effectiveOccasionLabel,
                            outfit.style && outfit.style.toLowerCase() !== 'atemporal'
                              ? outfit.style
                              : 'Minimalista',
                            seasonText,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                        <h4
                          onClick={() => {
                            setSavedNoteDrafts((prev) => {
                              if (!(outfit.id in prev)) return prev;
                              const next = { ...prev };
                              delete next[outfit.id];
                              return next;
                            });
                            onEditOutfit(outfit);
                          }}
                          className="font-editorial text-2xl text-[#1E1D1B] hover:text-[#78634B] transition-colors cursor-pointer break-words"
                        >
                          {outfit.name}
                        </h4>
                        {outfit.harmonyReason && (
                          <p className="text-xs text-[#595148] leading-relaxed break-words">
                            {outfit.harmonyReason}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-start lg:items-end gap-2.5 shrink-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleMarkWorn(outfit.id)}
                            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F] whitespace-nowrap cursor-pointer"
                          >
                            <CalendarCheck className="w-3.5 h-3.5" />
                            <span className="tabular-nums">
                              {t.outfits.markWorn} ({outfit.wearCount || 0})
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSavedNoteDrafts((prev) => {
                                if (!(outfit.id in prev)) return prev;
                                const next = { ...prev };
                                delete next[outfit.id];
                                return next;
                              });
                              onEditOutfit(outfit);
                            }}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] whitespace-nowrap cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-[#78634B]" />
                            <span>Modificar peces</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedTryOnOutfitId(outfit.id);
                              setSubView('tryon');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] whitespace-nowrap cursor-pointer"
                          >
                            {t.outfits.tryOnTab}
                          </button>

                          <button
                            type="button"
                            onClick={() => onToggleFavorite(outfit)}
                            title={
                              currentFeedback === 'love' || outfit.favorite
                                ? 'Treure de favorits'
                                : 'Marcar com a favorit'
                            }
                            className="p-2 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-[#524B43] hover:text-[#9C3B2E] cursor-pointer transition-colors"
                          >
                            <Heart
                              className={`w-3.5 h-3.5 ${
                                currentFeedback === 'love' || outfit.favorite
                                  ? 'fill-[#9C3B2E] text-[#9C3B2E]'
                                  : ''
                              }`}
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDuplicateOutfit(outfit.id)}
                            title="Duplicar"
                            className="p-2 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-[#7D746A] hover:text-[#1E1D1B] cursor-pointer transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>

                          {confirmDeleteOutfitId === outfit.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteOutfit(outfit.id);
                                  setConfirmDeleteOutfitId(null);
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium bg-[#9C3B2E] text-white rounded-lg hover:bg-[#7E2D22] cursor-pointer"
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOutfitId(null)}
                                className="px-2.5 py-1.5 text-xs text-[#595148] hover:bg-[#EFE9DF] rounded-lg cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteOutfitId(outfit.id)}
                              title="Eliminar"
                              className="p-2 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-[#7D746A] hover:text-[#9C3B2E] cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {/* Outfit Rating Buttons */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRateSavedOutfit(outfit, 'like')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              currentFeedback === 'like'
                                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <ThumbsUp className="w-3 h-3" />
                            <span>{t.outfits.feedback.like}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRateSavedOutfit(outfit, 'love')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              currentFeedback === 'love'
                                ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <Heart
                              className={`w-3 h-3 ${
                                currentFeedback === 'love' ? 'fill-current' : ''
                              }`}
                            />
                            <span>{t.outfits.feedback.love}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRateSavedOutfit(outfit, 'dislike')}
                            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors ${
                              currentFeedback === 'dislike'
                                ? 'bg-[#5A524A] text-[#FAF8F5] border-[#5A524A]'
                                : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>{t.outfits.feedback.dislike}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Inline Structured Dislike Learning Prompt for Saved Outfits */}
                    {savedDislikePromptId === outfit.id && (
                      <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="space-y-0.5">
                            <h5 className="text-xs font-semibold text-[#1E1D1B]">
                              Vols indicar per què no t&apos;agrada aquest outfit?
                            </h5>
                            <p className="text-[11px] text-[#6B6258]">
                              Així l&apos;estilista evitarà aquest patró en noves propostes.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSavedDislikePromptId(null)}
                            aria-label="Tancar"
                            className="p-1 rounded-md text-[#787067] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {DISLIKE_REASON_OPTIONS.map((opt) => {
                            const active = savedDislikeReasons.includes(opt.code);
                            return (
                              <button
                                key={opt.code}
                                type="button"
                                onClick={() => handleToggleSavedDislikeReason(opt.code)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                    : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                                }`}
                              >
                                {opt.labelCa}
                              </button>
                            );
                          })}
                        </div>

                        {savedPieces.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {savedPieces.map((slot) => {
                              const g = slot.item!;
                              const selected = savedDislikeProblemIds.includes(g.id);
                              return (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => handleToggleSavedDislikeProblemGarment(g.id)}
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E] font-medium'
                                      : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                                  }`}
                                >
                                  <span className="truncate max-w-[160px]">{g.name}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        <input
                          type="text"
                          value={savedDislikeNote}
                          onChange={(e) => setSavedDislikeNote(e.target.value)}
                          placeholder="Detall opcional (ex: no m'agrada aquesta combinació de colors)..."
                          className="w-full px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B] placeholder:text-[#9A9085]"
                        />

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSubmitSavedOutfitDislike(outfit)}
                            className="px-3.5 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
                          >
                            Guardar aprenentatge
                          </button>
                          <button
                            type="button"
                            onClick={() => setSavedDislikePromptId(null)}
                            className="px-3 py-1.5 rounded-lg text-xs text-[#787067] hover:text-[#1E1D1B] cursor-pointer"
                          >
                            Ara no
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Visual Real Garments Strip (replicated from Proposals, uncropped) */}
                    {savedPieces.length > 0 && (
                      <div
                        onClick={() => onEditOutfit(outfit)}
                        className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3 cursor-pointer"
                      >
                        {savedPieces.map((slot, i) => (
                          <div key={slot.item?.id || i} className="space-y-1.5 min-w-0">
                            <div className="aspect-3/4 rounded-xl overflow-hidden bg-[#F7F3EC] border border-[#E4DDD2] flex items-center justify-center">
                              {slot.item?.imageUrl ? (
                                <img
                                  src={slot.item.imageUrl}
                                  alt={slot.item.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-contain p-1"
                                />
                              ) : (
                                <div className="flex flex-col items-center justify-center gap-1 p-2 text-center text-[#8C8378]">
                                  <Shirt className="w-5 h-5" />
                                  <span className="text-[10px] leading-tight line-clamp-2">
                                    {slot.item?.name || slot.label}
                                  </span>
                                </div>
                              )}
                            </div>
                            <p className="text-[11px] text-[#787067] truncate">{slot.label}</p>
                            <p className="text-xs text-[#1E1D1B] font-medium truncate">
                              {slot.item?.name}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Complete Outfit Notes */}
                    <div className="pt-3 border-t border-[#EFE9DF]">
                      <label className="text-[11px] font-medium text-[#787067] block mb-1">
                        {t.outfits.notesLabel}
                      </label>
                      <textarea
                        rows={2}
                        value={noteValue}
                        onChange={(e) =>
                          setSavedNoteDrafts((prev) => ({
                            ...prev,
                            [outfit.id]: e.target.value,
                          }))
                        }
                        onBlur={() => handleCommitSavedNote(outfit)}
                        placeholder="Afegeix notes d'aquest outfit..."
                        className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B] leading-relaxed resize-y min-h-[60px]"
                      />
                    </div>

                    {/* Mismatch / Alternative Piece Suggestion for Saved Outfits */}
                    {(savedMismatchSuggestions.length > 0 || isSavedStoreOpen) && (
                      <div className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3 min-w-0">
                        {savedMismatchSuggestions.map((m) => (
                          <div
                            key={`${m.slot}_${m.garmentId}`}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="font-medium text-[#1E1D1B] break-words">
                                {m.reasonCa}
                              </p>
                              <p className="text-[11px] text-[#78634B] break-words">
                                Alternativa recomanada: {m.suggestedAlternativeSpecsCa}
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={isSearchingSavedStore}
                              onClick={() =>
                                handleOpenAndSearchAlternative(
                                  savedDrawerId,
                                  savedOutfitSource,
                                  {
                                    key: `replace:${m.slot}:${m.garmentId}`,
                                    mode: 'replace',
                                    slot: m.slot,
                                    garmentId: m.garmentId,
                                    mismatchReason: m.reasonCa,
                                  }
                                )
                              }
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Store className="w-3.5 h-3.5" />
                              <span>
                                {isSearchingSavedStore
                                  ? 'Cercant...'
                                  : 'Buscar alternativa a botigues'}
                              </span>
                            </button>
                          </div>
                        ))}

                        {savedStoreError && (
                          <p className="text-xs text-[#9C3B2E] break-words">{savedStoreError}</p>
                        )}

                        {isSavedStoreOpen && savedStoreResult && (
                          <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="space-y-1">
                                <p className="text-[11px] text-[#78634B] font-medium">
                                  Alternativa per substituir «{savedStoreResult.replacingGarmentName}» ·{' '}
                                  {savedStoreResult.recommendedColor}
                                </p>
                                <h5 className="font-editorial text-lg text-[#1E1D1B]">
                                  {savedStoreResult.recommendedPieceName}
                                </h5>
                                <p className="text-xs text-[#595148]">
                                  {savedStoreResult.keyFeatures}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={savedStoreResult.addedToShopping}
                                  onClick={() =>
                                    handleAddStoreIdeaToShopping(
                                      savedDrawerId,
                                      savedOutfitSource,
                                      savedStoreResult
                                    )
                                  }
                                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                                    savedStoreResult.addedToShopping
                                      ? 'bg-[#EDF4EE] text-[#264D2C] border border-[#C3DBC7]'
                                      : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                  }`}
                                >
                                  <ShoppingBag className="w-3.5 h-3.5" />
                                  <span>
                                    {savedStoreResult.addedToShopping
                                      ? 'Afegit a compres'
                                      : 'Afegir a compres'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setOpenStoreDrawerForId(null)}
                                  className="p-1.5 rounded-md text-[#787067] hover:text-[#1E1D1B] cursor-pointer"
                                  aria-label="Tancar alternatives"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {savedStoreResult.alternatives &&
                              savedStoreResult.alternatives.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-2 border-t border-[#EFE9DF]">
                                  {savedStoreResult.alternatives.map((alt) => {
                                    const isAdded = savedStoreResult.addedAlternativeIds?.includes(
                                      alt.id
                                    );
                                    return (
                                      <div
                                        key={alt.id}
                                        className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] flex flex-col justify-between gap-2 min-w-0"
                                      >
                                        <div className="flex gap-2.5 min-w-0">
                                          <div className="w-14 h-18 rounded overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                                            {alt.imageUrl ? (
                                              <img
                                                src={alt.imageUrl}
                                                alt={alt.name}
                                                referrerPolicy="no-referrer"
                                                className="w-full h-full object-cover"
                                              />
                                            ) : (
                                              <Store className="w-4 h-4 text-[#8C8378]" />
                                            )}
                                          </div>
                                          <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="flex items-center justify-between gap-1 text-[11px]">
                                              <span className="font-semibold text-[#1E1D1B] truncate">
                                                {alt.store}
                                              </span>
                                              <span className="font-semibold text-[#1E1D1B] tabular-nums shrink-0">
                                                {alt.price !== null ? `${alt.price} €` : 'Veure preu'}
                                              </span>
                                            </div>
                                            <p className="text-xs text-[#3D3833] line-clamp-2 break-words">
                                              {alt.name}
                                            </p>
                                          </div>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#E4DDD2]">
                                          <button
                                            type="button"
                                            disabled={isAdded}
                                            onClick={() =>
                                              handleAddStoreIdeaToShopping(
                                                savedDrawerId,
                                                savedOutfitSource,
                                                savedStoreResult,
                                                alt
                                              )
                                            }
                                            className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                              isAdded
                                                ? 'bg-[#EDF4EE] text-[#264D2C]'
                                                : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                            }`}
                                          >
                                            {isAdded ? 'Afegida' : 'Afegir'}
                                          </button>
                                          <a
                                            href={alt.productUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                                          >
                                            <span>Veure fitxa</span>
                                            <ExternalLink className="w-3 h-3" />
                                          </a>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-[#EFE9DF]">
                              {savedStoreResult.stores.map((s) => (
                                <div
                                  key={s.store}
                                  className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-between gap-2"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#1E1D1B] truncate">
                                      {s.store}
                                    </p>
                                    <p className="text-[11px] text-[#595148] truncate">
                                      «{s.searchKeywords}»
                                    </p>
                                  </div>
                                  <a
                                    href={s.directSearchUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                                  >
                                    <span>Cercar</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. VIRTUAL TRY-ON STUDIO */}
      {subView === 'tryon' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 min-w-0">
          <div className="lg:col-span-5 space-y-5 min-w-0">
            <div className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4">
              <h4 className="font-editorial text-xl text-[#1E1D1B]">
                Configuració del Virtual Try-On
              </h4>

              {/* Personal Photo Upload */}
              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1.5">
                  1. Puja la teva fotografia personal
                </label>
                <div className="relative border border-dashed border-[#CFC4B4] rounded-xl p-4 text-center bg-[#FAF8F5] hover:border-[#78634B] transition-colors">
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleUserPhotoUpload}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                  {userPhoto ? (
                    <img
                      src={userPhoto}
                      alt="Foto personal original"
                      className="w-full max-h-56 object-contain rounded-lg mx-auto"
                    />
                  ) : (
                    <div className="py-6 text-xs text-[#6B6258] flex flex-col items-center gap-1.5">
                      <Upload className="w-5 h-5 text-[#78634B]" />
                      <span>Selecciona una foto de cos sencer o mig cos</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Outfit Selector */}
              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1.5">
                  2. Selecciona una proposta o outfit
                </label>
                <select
                  value={activeTryOnOutfit?.id || ''}
                  onChange={(e) => setSelectedTryOnOutfitId(e.target.value)}
                  className="w-full text-xs px-3 py-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                >
                  {allSelectableOutfits.length === 0 ? (
                    <option value="">Genera o desa un outfit primer</option>
                  ) : (
                    allSelectableOutfits.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* Styling Options */}
              <div className="space-y-2">
                <label className="text-xs font-medium text-[#3D3833] block">
                  3. Opcions d&apos;estilisme
                </label>
                <label className="flex items-center gap-2 text-xs text-[#595148] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tuckedIn}
                    onChange={(e) => setTuckedIn(e.target.checked)}
                    className="accent-[#1E1D1B]"
                  />
                  <span>Part superior per dins</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#595148] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rolledSleeves}
                    onChange={(e) => setRolledSleeves(e.target.checked)}
                    className="accent-[#1E1D1B]"
                  />
                  <span>Mànigues arromangades</span>
                </label>
                <label className="flex items-center gap-2 text-xs text-[#595148] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={outerwearOpen}
                    onChange={(e) => setOuterwearOpen(e.target.checked)}
                    className="accent-[#1E1D1B]"
                  />
                  <span>Tercera peça oberta</span>
                </label>
                <input
                  type="text"
                  value={tryOnCustomNote}
                  onChange={(e) => setTryOnCustomNote(e.target.value)}
                  placeholder="Nota addicional (ex: cinturó marcat)"
                  className="w-full text-xs px-3 py-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>

              <button
                onClick={handleRunTryOnAssessment}
                disabled={!userPhoto || !activeTryOnOutfit || isAssessingTryOn}
                className="w-full py-2.5 px-4 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 cursor-pointer"
              >
                {isAssessingTryOn
                  ? 'Avaluant silueta i estil...'
                  : 'Visualitzar combinació i avaluació IA'}
              </button>

              {tryOnError && (
                <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] break-words">
                  {tryOnError}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5 min-w-0">
            <div className="p-5 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE9DF] pb-3">
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  Tauler de prova i proporcions
                </h4>
                <span className="text-[11px] text-[#787067]">
                  Fotos originals vs anàlisi IA
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-[#787067] block">
                    Foto personal original
                  </span>
                  <div className="aspect-3/4 rounded-xl overflow-hidden bg-[#EFEAE2] border border-[#E4DDD2] flex items-center justify-center">
                    {tryOnResult?.userPhotoUrl || userPhoto ? (
                      <img
                        src={tryOnResult?.userPhotoUrl || userPhoto || ''}
                        alt="Fotografia personal original"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs text-[#8C8378] px-4 text-center">
                        Puja una foto a l&apos;esquerra per començar
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-[#787067] block">
                    Peces reals seleccionades
                  </span>
                  {activeTryOnOutfit && activeTryOnOutfit.items.length > 0 ? (
                    <div className="grid grid-cols-2 gap-2">
                      {activeTryOnOutfit.items.slice(0, 4).map((g) => (
                        <div
                          key={g.id}
                          className="aspect-3/4 rounded-lg overflow-hidden bg-[#F7F3EC] border border-[#E4DDD2] flex items-center justify-center"
                        >
                          {g.imageUrl && (
                            <img
                              src={g.imageUrl}
                              alt={g.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain p-1"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="aspect-3/4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-center text-xs text-[#8C8378]">
                      Cap outfit seleccionat
                    </div>
                  )}
                </div>
              </div>

              {tryOnResult && (
                <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78634B]">
                    <span>
                      Avaluació generada per IA (respectant la teva foto original)
                    </span>
                    <span className="font-medium truncate">{tryOnResult.outfitName}</span>
                  </div>
                  <p className="text-xs text-[#1E1D1B] leading-relaxed break-words">
                    {tryOnResult.fitAssessment}
                  </p>
                  <p className="text-xs text-[#595148] leading-relaxed break-words">
                    {tryOnResult.proportionNotes}
                  </p>
                  {tryOnResult.stylingTips?.length > 0 && (
                    <ul className="space-y-1 text-xs text-[#595148] list-disc pl-4">
                      {tryOnResult.stylingTips.map((tip, i) => (
                        <li key={i} className="break-words">{tip}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <p className="text-[11px] text-[#8C8378] leading-relaxed break-words">
                Nota de transparència: La renderització fotorrealista sobre la imatge requereix activar una clau de generació d&apos;imatges de pagament. Mentrestant, l&apos;estilista IA avalua proporcions i harmonia real sense generar muntatges ficticis.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
