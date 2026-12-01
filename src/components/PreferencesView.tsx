import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Plus,
  X,
  Download,
  Upload,
  RotateCcw,
  ExternalLink,
  Cloud,
  RefreshCw,
  Sliders,
  ShieldAlert,
} from 'lucide-react';
import {
  StylePreferences,
  Season,
  Garment,
  PersonalPreferencesProfile,
  ColorCompatibilityState,
  FormalityLevel,
  OccasionKey,
  PreferenceLevel,
  PreferenceScale6,
  ScoredPreferenceRule,
  RecommendationScoreWeights,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { useFirebase } from '../context/FirebaseContext';
import { storage } from '../services/storage';
import { isDevPreviewOrigin } from '../services/firestoreSync';
import { FORMALITY_OPTIONS, OCCASION_OPTIONS, getAllAvailableStyles } from '../utils/garmentPrefill';
import { hasAtemporalSeason, normalizeSeasonsForUi } from '../utils/outfitRules';
import {
  COLOR_SWATCH_PRESETS,
  COMBO_ARCHETYPE_OPTIONS,
  DEFAULT_RECOMMENDATION_WEIGHTS,
  FABRIC_TEXTURE_OPTIONS,
  MATCH_CATEGORY_GROUPS,
  ManualPreferenceDomain,
  SILHOUETTE_CUT_OPTIONS,
  VISUAL_STYLE_TAXONOMY,
  VOLUME_PROPORTION_OPTIONS,
  applyManualRatingToProfile,
  canonicalizeColorKey,
  deriveLegacyStylePreferencesFromProfile,
  getManualPreferenceRating,
  makeCanonicalColorPairKey,
  normalizePrefText,
} from '../utils/personalPreferences';
import { MyStyleWizard, MOODBOARD_COLLECTIONS, PreferenceScaleButtons, STYLE_IMAGES } from './MyStyleWizard';
import { CompatibilityMatrixEditor } from './CompatibilityMatrixEditor';

const PRODUCTION_IMPORT_URL =
  'https://ais-pre-mitbrdsnuacykngphkzbx7-516002755600.europe-west3.run.app/?tab=preferences';

interface PreferencesViewProps {
  preferences: StylePreferences;
  garments?: Garment[];
  onSavePreferences: (prefs: StylePreferences) => void;
  onDataChanged: () => void;
}

const ALL_SEASONS: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];
const CUSTOM_COLOR_OPTION = '__custom__';

export const PreferencesView: React.FC<PreferencesViewProps> = ({
  preferences,
  garments = [],
  onSavePreferences,
  onDataChanged,
}) => {
  const { t } = useI18n();
  const {
    user,
    signInWithGoogle,
    signOut,
    syncLocalToCloudNow,
    syncError,
    cloudGarmentsCount,
    pendingLocalGarmentsCount,
    discardLocalOnlyGarments,
    isPullingFromProd,
    lastDevPullAt,
    pullProductionToDevReadOnly,
  } = useFirebase();
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Non-redundant practical profile fields (stores, seasons, sizes, budget, practical notes)
  const [preferredSeasons, setPreferredSeasons] = useState<Season[]>(
    normalizeSeasonsForUi<Season>(preferences.preferredSeasons)
  );
  const [budgetLevel, setBudgetLevel] = useState(preferences.budgetLevel || '');
  const [favoriteStores, setFavoriteStores] = useState<string[]>(
    preferences.favoriteStores?.length ? preferences.favoriteStores : ['Zara', 'Mango', 'ASOS']
  );
  const [newStoreInput, setNewStoreInput] = useState('');
  const [clothingSize, setClothingSize] = useState(preferences.clothingSize || '');
  const [shoeSize, setShoeSize] = useState(preferences.shoeSize || '');
  const [footwearPrefs, setFootwearPrefs] = useState(preferences.footwearPrefs || '');
  const [bagAndAccessoryPrefs, setBagAndAccessoryPrefs] = useState(
    preferences.bagAndAccessoryPrefs || ''
  );

  const [savedNotice, setSavedNotice] = useState(false);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Unified PersonalPreferencesProfile state (single source of truth for style, colors, silhouettes, compatibility)
  const [personalProfile, setPersonalProfile] = useState<PersonalPreferencesProfile>(() =>
    storage.getPersonalPreferencesProfile()
  );
  const [newCustomStyleInput, setNewCustomStyleInput] = useState('');
  const [newCustomColorInput, setNewCustomColorInput] = useState('');
  const [newCustomColorScale, setNewCustomColorScale] = useState<PreferenceScale6>('like');
  const [colorSectionNotice, setColorSectionNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [pairColorA, setPairColorA] = useState('verd');
  const [pairColorB, setPairColorB] = useState('marro');
  const [customPairColorA, setCustomPairColorA] = useState('');
  const [customPairColorB, setCustomPairColorB] = useState('');
  const [pairState, setPairState] = useState<
    'preferred' | 'accepted' | 'explicitly_prohibited' | 'rejected'
  >('explicitly_prohibited');
  const [showAdvancedWeights, setShowAdvancedWeights] = useState(false);

  const [styleMode, setStyleMode] = useState<'discover' | 'edit' | 'practical'>('edit');
  const [activeEditorTab, setActiveEditorTab] = useState<'A' | 'B' | 'C' | 'D' | 'E' | 'F'>('A');
  const [volTop, setVolTop] = useState<string>('slim');
  const [volBottom, setVolBottom] = useState<string>('voluminous');
  const [volState, setVolState] = useState<'preferred' | 'not_preferred' | 'prohibited'>('preferred');

  useEffect(() => {
    const syncProfile = () => {
      const latest = storage.getPersonalPreferencesProfile();
      setPersonalProfile((prev) =>
        JSON.stringify(prev) === JSON.stringify(latest) ? prev : latest
      );
    };
    window.addEventListener('mcw_storage_updated', syncProfile);
    return () => window.removeEventListener('mcw_storage_updated', syncProfile);
  }, []);

  useEffect(() => {
    setPreferredSeasons(normalizeSeasonsForUi<Season>(preferences.preferredSeasons));
    setBudgetLevel(preferences.budgetLevel || '');
    setFavoriteStores(
      preferences.favoriteStores?.length ? preferences.favoriteStores : ['Zara', 'Mango', 'ASOS']
    );
    setClothingSize(preferences.clothingSize || '');
    setShoeSize(preferences.shoeSize || '');
    setFootwearPrefs(preferences.footwearPrefs || '');
    setBagAndAccessoryPrefs(preferences.bagAndAccessoryPrefs || '');
  }, [preferences]);

  const backupSummary = storage.getBackupSummary();
  const isDevEnvironment = isDevPreviewOrigin();

  const updatePersonalProfile = (
    updater: (prev: PersonalPreferencesProfile) => PersonalPreferencesProfile
  ) => {
    const next = updater(storage.getPersonalPreferencesProfile());
    const saved = storage.savePersonalPreferencesProfile(next, true);
    setPersonalProfile((prev) =>
      JSON.stringify(prev) === JSON.stringify(saved) ? prev : saved
    );
  };

  const getManualRating = (
    domain: ManualPreferenceDomain,
    rawKey: string,
    fallbackRawKey?: string
  ): PreferenceScale6 => getManualPreferenceRating(personalProfile, domain, rawKey, fallbackRawKey);

  // Build selectable color options (18 curated presets + any extra colors from wardrobe/profile)
  const colorSelectOptions = useMemo(() => {
    const byCanonKey = new Map<string, { value: string; label: string; hex?: string }>();
    for (const sw of COLOR_SWATCH_PRESETS) {
      const canonKey = canonicalizeColorKey(sw.key).key;
      byCanonKey.set(canonKey, {
        value: sw.key,
        label: sw.labelCa,
        hex: sw.hex,
      });
    }
    const registerExtraColor = (raw?: string | null) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const c = canonicalizeColorKey(clean);
      if (!c.key || byCanonKey.has(c.key)) return;
      byCanonKey.set(c.key, {
        value: c.key,
        label: c.label || clean,
      });
    };
    for (const g of garments) {
      registerExtraColor(g.primaryColor);
    }
    for (const r of personalProfile.colors.preferredColors) {
      registerExtraColor(r.label || r.key);
    }
    for (const r of personalProfile.colors.dislikedColors) {
      registerExtraColor(r.label || r.key);
    }
    return Array.from(byCanonKey.values());
  }, [garments, personalProfile.colors.preferredColors, personalProfile.colors.dislikedColors]);

  const presetColorKeysSet = useMemo(
    () => new Set(COLOR_SWATCH_PRESETS.map((sw) => canonicalizeColorKey(sw.key).key)),
    []
  );

  // Non-preset colors (custom or learned from feedback) so users can inspect/manage them in Tab B
  const extraColorEntries = useMemo(() => {
    const byKey = new Map<string, { key: string; label: string; origin: string }>();
    for (const r of [
      ...personalProfile.colors.preferredColors,
      ...personalProfile.colors.dislikedColors,
    ]) {
      const canon = canonicalizeColorKey(r.key).key;
      if (!canon || presetColorKeysSet.has(canon) || byKey.has(canon)) continue;
      byKey.set(canon, {
        key: canon,
        label: r.label || r.key,
        origin: r.origin,
      });
    }
    return Array.from(byKey.values());
  }, [
    personalProfile.colors.preferredColors,
    personalProfile.colors.dislikedColors,
    presetColorKeysSet,
  ]);

  const resolveColorSelectionLabel = (selectedVal: string, customInput: string): string => {
    if (selectedVal === CUSTOM_COLOR_OPTION) return customInput.trim();
    const found = colorSelectOptions.find((opt) => opt.value === selectedVal);
    return found ? found.label : selectedVal.trim();
  };

  const resolveSwatchHexForColor = (rawColor: string): string | undefined => {
    const canon = canonicalizeColorKey(rawColor).key;
    return COLOR_SWATCH_PRESETS.find((sw) => canonicalizeColorKey(sw.key).key === canon)?.hex;
  };

  const handleAddCustomColor = () => {
    const clean = newCustomColorInput.trim();
    if (!clean) return;
    const canon = canonicalizeColorKey(clean);
    updatePersonalProfile((prev) =>
      applyManualRatingToProfile(prev, 'color', canon.key, clean, newCustomColorScale)
    );
    setNewCustomColorInput('');
    setColorSectionNotice({
      type: 'success',
      text: `Color «${clean}» desat a les teves preferències cromàtiques.`,
    });
    setTimeout(() => setColorSectionNotice(null), 3500);
  };

  const handleAddColorPairRule = () => {
    const a = resolveColorSelectionLabel(pairColorA, customPairColorA);
    const b = resolveColorSelectionLabel(pairColorB, customPairColorB);
    if (!a || !b) {
      setColorSectionNotice({
        type: 'error',
        text: 'Escriu o selecciona dos colors vàlids per crear la parella.',
      });
      return;
    }
    const keyA = canonicalizeColorKey(a).key;
    const keyB = canonicalizeColorKey(b).key;
    if (keyA === keyB) {
      setColorSectionNotice({
        type: 'error',
        text: 'Selecciona dos colors diferents: una combinació requereix dos tons distints.',
      });
      return;
    }

    const pairKey = makeCanonicalColorPairKey(a, b);
    const now = new Date().toISOString();
    const level: PreferenceLevel =
      pairState === 'explicitly_prohibited'
        ? 'explicit_prohibition'
        : pairState === 'accepted'
          ? 'exploratory'
          : 'strong_preference';

    updatePersonalProfile((prev) => ({
      ...prev,
      colors: {
        ...prev.colors,
        colorPairRules: [
          {
            pairKey,
            colorA: a,
            colorB: b,
            state: pairState,
            level,
            origin: 'manual',
            confidence: 1,
            evidenceCount: 1,
            positiveCount: pairState === 'preferred' || pairState === 'accepted' ? 1 : 0,
            negativeCount: pairState === 'preferred' || pairState === 'accepted' ? 0 : 1,
            updatedAt: now,
          },
          ...prev.colors.colorPairRules.filter((r) => r.pairKey !== pairKey),
        ],
      },
    }));
    if (pairColorA === CUSTOM_COLOR_OPTION) setCustomPairColorA('');
    if (pairColorB === CUSTOM_COLOR_OPTION) setCustomPairColorB('');
    setColorSectionNotice({
      type: 'success',
      text: `Combinació «${a} + ${b}» afegida correctament.`,
    });
    setTimeout(() => setColorSectionNotice(null), 3500);
  };

  const handleRemoveColorPairRule = (pairKey: string) => {
    updatePersonalProfile((prev) => ({
      ...prev,
      colors: {
        ...prev.colors,
        colorPairRules: prev.colors.colorPairRules.filter((r) => r.pairKey !== pairKey),
      },
    }));
  };

  const handleUpdateColorPairState = (
    pairKey: string,
    nextState: 'preferred' | 'accepted' | 'rejected' | 'explicitly_prohibited'
  ) => {
    const now = new Date().toISOString();
    updatePersonalProfile((prev) => ({
      ...prev,
      colors: {
        ...prev.colors,
        colorPairRules: prev.colors.colorPairRules.map((r) => {
          if (r.pairKey !== pairKey) return r;
          return {
            ...r,
            state: nextState,
            level:
              nextState === 'explicitly_prohibited'
                ? 'explicit_prohibition'
                : nextState === 'accepted'
                  ? 'exploratory'
                  : 'strong_preference',
            origin: 'manual',
            confidence: 1,
            updatedAt: now,
          };
        }),
      },
    }));
  };

  const handleToggleUsualFormality = (level: FormalityLevel) => {
    updatePersonalProfile((prev) => {
      const current = prev.styleAndOccasion.usualFormality || [];
      const next = current.includes(level)
        ? current.filter((f) => f !== level)
        : [...current, level];
      return {
        ...prev,
        styleAndOccasion: {
          ...prev.styleAndOccasion,
          usualFormality: next,
        },
      };
    });
  };

  const handleRemoveRuleFromDomain = (
    domain:
      | 'dislikedGarmentTypes'
      | 'dislikedSilhouettes'
      | 'avoidedStyles'
      | 'dislikedColors'
      | 'dislikedGarmentIds',
    key: string
  ) => {
    updatePersonalProfile((prev) => {
      const nextManualRatings = { ...(prev.manualRatings || {}) };
      if (domain === 'dislikedColors') {
        const canon = canonicalizeColorKey(key).key;
        delete nextManualRatings[`color:${canon}`];
        delete nextManualRatings[`color:${normalizePrefText(key)}`];
        return {
          ...prev,
          manualRatings: nextManualRatings,
          colors: {
            ...prev.colors,
            dislikedColors: prev.colors.dislikedColors.filter(
              (r) => canonicalizeColorKey(r.key).key !== canon && r.key !== key
            ),
            preferredColors: prev.colors.preferredColors.filter(
              (r) => canonicalizeColorKey(r.key).key !== canon && r.key !== key
            ),
          },
        };
      }
      if (domain === 'avoidedStyles') {
        const norm = normalizePrefText(key);
        delete nextManualRatings[`style:${norm}`];
        return {
          ...prev,
          manualRatings: nextManualRatings,
          styleAndOccasion: {
            ...prev.styleAndOccasion,
            avoidedStyles: prev.styleAndOccasion.avoidedStyles.filter(
              (r) => normalizePrefText(r.key) !== norm && r.key !== key
            ),
          },
        };
      }
      if (domain === 'dislikedGarmentTypes') {
        delete nextManualRatings[`garment_type:${normalizePrefText(key)}`];
      } else if (domain === 'dislikedSilhouettes') {
        delete nextManualRatings[`silhouette:${normalizePrefText(key)}`];
      }
      return {
        ...prev,
        manualRatings: nextManualRatings,
        garmentsAndSilhouettes: {
          ...prev.garmentsAndSilhouettes,
          [domain]: prev.garmentsAndSilhouettes[domain].filter((r) => r.key !== key),
        },
      };
    });
  };

  const handleUpdateWeight = (key: keyof RecommendationScoreWeights, rawPct: number) => {
    const val = Math.max(0, Math.min(1, rawPct / 100));
    updatePersonalProfile((prev) => ({
      ...prev,
      scoringWeights: {
        ...(prev.scoringWeights || DEFAULT_RECOMMENDATION_WEIGHTS),
        [key]: Number(val.toFixed(2)),
      },
    }));
  };

  const formatOriginLabel = (origin: string) =>
    origin === 'manual' ? 'Manual' : origin === 'outfit_feedback' ? 'Valoració' : 'Aprenentatge';

  const formatLevelLabel = (level: PreferenceLevel) =>
    level === 'explicit_prohibition'
      ? 'Prohibit'
      : level === 'strong_preference'
        ? 'Forta'
        : 'Exploratòria';

  const formatPairStateLabel = (state: ColorCompatibilityState) => {
    switch (state) {
      case 'preferred':
        return 'Preferida';
      case 'accepted':
        return 'Acceptada';
      case 'low_preference':
        return 'Poc preferida';
      case 'rejected':
        return 'Rebutjada';
      case 'explicitly_prohibited':
        return 'Prohibició explícita';
      default:
        return 'Neutral';
    }
  };

  const handleAddStore = () => {
    const trimmed = newStoreInput.trim();
    if (!trimmed) return;
    if (!favoriteStores.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
      setFavoriteStores([...favoriteStores, trimmed]);
    }
    setNewStoreInput('');
  };

  const handleRemoveStore = (store: string) => {
    setFavoriteStores(favoriteStores.filter((s) => s !== store));
  };

  const toggleSeason = (s: Season) => {
    const clean = normalizeSeasonsForUi<Season>(preferredSeasons);
    if (clean.includes(s)) {
      if (clean.length > 1) {
        setPreferredSeasons(clean.filter((x) => x !== s));
      }
    } else {
      setPreferredSeasons([...clean, s]);
    }
  };

  // Custom styles managed purely inside the new PersonalPreferencesProfile
  const customStyleEntries = useMemo(() => {
    const canonicalSet = new Set(
      VISUAL_STYLE_TAXONOMY.map((v) => normalizePrefText(v.canonicalStyle))
    );
    const byNorm = new Map<string, string>();
    const register = (raw?: string) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const norm = normalizePrefText(clean);
      if (!norm || canonicalSet.has(norm) || byNorm.has(norm)) return;
      byNorm.set(norm, clean);
    };
    (personalProfile.customStyles || []).forEach(register);
    (preferences.customStyles || []).forEach(register);
    for (const r of personalProfile.styleAndOccasion.preferredStyles) {
      register(r.label || r.key);
    }
    for (const r of personalProfile.styleAndOccasion.avoidedStyles) {
      register(r.label || r.key);
    }
    return Array.from(byNorm.values());
  }, [
    personalProfile.customStyles,
    personalProfile.styleAndOccasion.preferredStyles,
    personalProfile.styleAndOccasion.avoidedStyles,
    preferences.customStyles,
  ]);

  const availableStyleOptions = useMemo(
    () =>
      getAllAvailableStyles(
        {
          predominantStyle: preferences.predominantStyle,
          exploreStyles: preferences.exploreStyles,
          customStyles: customStyleEntries,
        },
        garments.length > 0 ? garments : storage.getGarments()
      ),
    [
      preferences.predominantStyle,
      preferences.exploreStyles,
      customStyleEntries,
      garments,
    ]
  );

  const handleAddCustomStyle = () => {
    const clean = newCustomStyleInput.trim();
    if (!clean) return;
    const norm = normalizePrefText(clean);
    updatePersonalProfile((prev) => {
      const existingCustom = prev.customStyles || [];
      const nextCustom = existingCustom.some((s) => normalizePrefText(s) === norm)
        ? existingCustom
        : [...existingCustom, clean];
      const withStyleList = { ...prev, customStyles: nextCustom };
      return applyManualRatingToProfile(withStyleList, 'style', clean, clean, 'like');
    });
    setNewCustomStyleInput('');
  };

  const handleRemoveCustomStyle = (styleLabel: string) => {
    const norm = normalizePrefText(styleLabel);
    updatePersonalProfile((prev) => {
      const nextManual = { ...(prev.manualRatings || {}) };
      delete nextManual[`style:${norm}`];
      return {
        ...prev,
        manualRatings: nextManual,
        customStyles: (prev.customStyles || []).filter((s) => normalizePrefText(s) !== norm),
        styleAndOccasion: {
          ...prev.styleAndOccasion,
          preferredStyles: prev.styleAndOccasion.preferredStyles.filter(
            (r) => normalizePrefText(r.key) !== norm
          ),
          avoidedStyles: prev.styleAndOccasion.avoidedStyles.filter(
            (r) => normalizePrefText(r.key) !== norm
          ),
        },
      };
    });
  };

  const handleAddVolumePairRule = () => {
    const ruleId = `vol_${volTop}_${volBottom}`;
    updatePersonalProfile((prev) => {
      const existing = prev.silhouettePrefs?.volumePairRules || [];
      return {
        ...prev,
        silhouettePrefs: {
          ...(prev.silhouettePrefs || {}),
          volumePairRules: [
            { id: ruleId, topVolume: volTop, bottomVolume: volBottom, state: volState },
            ...existing.filter((r) => !(r.topVolume === volTop && r.bottomVolume === volBottom)),
          ],
        },
      };
    });
  };

  const handleToggleOccasionPrefStyle = (occ: OccasionKey, styleVal: string) => {
    const now = new Date().toISOString();
    updatePersonalProfile((prev) => {
      const cur = prev.styleAndOccasion.occasionPreferences?.[occ] || {
        occasion: occ,
        preferredStyles: [],
        avoidedStyles: [],
        preferredFormalities: [],
        avoidedGarmentTypes: [],
        origin: 'manual' as const,
        updatedAt: now,
      };
      const exists = cur.preferredStyles.includes(styleVal);
      const nextStyles = exists
        ? cur.preferredStyles.filter((s) => s !== styleVal)
        : [...cur.preferredStyles, styleVal];
      return {
        ...prev,
        styleAndOccasion: {
          ...prev.styleAndOccasion,
          occasionPreferences: {
            ...(prev.styleAndOccasion.occasionPreferences || {}),
            [occ]: { ...cur, preferredStyles: nextStyles, updatedAt: now },
          },
        },
      };
    });
  };

  const handleSubmitPracticalProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const practicalBase: StylePreferences = {
      ...preferences,
      preferredSeasons,
      budgetLevel: budgetLevel.trim(),
      favoriteStores,
      clothingSize: clothingSize.trim(),
      shoeSize: shoeSize.trim(),
      footwearPrefs: footwearPrefs.trim(),
      bagAndAccessoryPrefs: bagAndAccessoryPrefs.trim(),
    };
    const updated = deriveLegacyStylePreferencesFromProfile(
      storage.getPersonalPreferencesProfile(),
      practicalBase
    );
    onSavePreferences(updated);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  const handleExport = () => {
    const dataString = storage.exportData();
    const blob = new Blob([dataString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `my-capsule-wardrobe-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setBackupNotice({
      type: 'success',
      text: `Còpia completa descarregada (${backupSummary.garments} peces, ${backupSummary.outfits} outfits, ${backupSummary.proposedOutfits} propostes).`,
    });
    setTimeout(() => setBackupNotice(null), 5000);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = storage.importDataWithSummary(event.target?.result as string);
      if (result.success && result.counts) {
        onDataChanged();
        const c = result.counts;
        setBackupNotice({
          type: 'success',
          text: `Armari importat correctament: ${c.garments} peces, ${c.outfits} outfits, ${c.proposedOutfits} propostes, ${c.shoppingItems} ítems de compra i ${c.inspirations} inspiracions.`,
        });
      } else if (result.error === 'quota_exceeded') {
        setBackupNotice({
          type: 'error',
          text: "L'emmagatzematge del navegador és ple per importar totes les imatges.",
        });
      } else {
        setBackupNotice({
          type: 'error',
          text: 'Fitxer JSON no vàlid.',
        });
      }
      setTimeout(() => setBackupNotice(null), 6000);
    };
    reader.readAsText(file);
  };

  const handleResetWardrobe = () => {
    storage.resetUserWardrobe();
    onDataChanged();
    setConfirmReset(false);
    setBackupNotice({
      type: 'success',
      text: 'Armari personal reiniciat.',
    });
    setTimeout(() => setBackupNotice(null), 3000);
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto pb-16">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E6DFD3] pb-4">
        <p className="text-xs sm:text-sm text-[#6B6258] max-w-2xl">{t.preferences.subtitle}</p>
        <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EFEAE2] border border-[#E4DDD2] shrink-0">
          <button
            type="button"
            onClick={() => setStyleMode('discover')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              styleMode === 'discover'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'text-[#595148] hover:text-[#1E1D1B]'
            }`}
          >
            Descobrir el meu estil
          </button>
          <button
            type="button"
            onClick={() => setStyleMode('edit')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              styleMode === 'edit'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'text-[#595148] hover:text-[#1E1D1B]'
            }`}
          >
            Editar les meves preferències
          </button>
          <button
            type="button"
            onClick={() => setStyleMode('practical')}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              styleMode === 'practical'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'text-[#595148] hover:text-[#1E1D1B]'
            }`}
          >
            Perfil pràctic, talles i dades
          </button>
        </div>
      </div>

      {savedNotice && (
        <div className="p-3.5 rounded-lg bg-[#EDF4EE] border border-[#C3DBC7] text-xs text-[#264D2C] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{t.preferences.savedSuccess}</span>
        </div>
      )}

      {styleMode === 'discover' && (
        <MyStyleWizard
          profile={personalProfile}
          onUpdateProfile={updatePersonalProfile}
          onOpenEditor={(tab) => {
            setStyleMode('edit');
            if (tab === 'A' || tab === 'B' || tab === 'C' || tab === 'D' || tab === 'E' || tab === 'F') {
              setActiveEditorTab(tab);
            }
          }}
        />
      )}

      {styleMode === 'edit' && (
        <>
          {/* Section A-F Navigation Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['A', 'A. La meva estètica'],
                ['B', 'B. Els meus colors'],
                ['C', 'C. Les meves peces preferides'],
                ['D', 'D. Com m’agrada combinar'],
                ['E', 'E. Les meves inspiracions'],
                ['F', 'F. Compatibilitat entre peces'],
              ] as const
            ).map(([tabKey, label]) => (
              <button
                key={tabKey}
                type="button"
                onClick={() => setActiveEditorTab(tabKey)}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeEditorTab === tabKey
                    ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                    : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Interactive Visual Panels per Subsection A-F */}
          {activeEditorTab === 'A' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-6">
              <div>
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  A. La meva estètica visual i formalitat
                </h4>
                <p className="text-xs text-[#6B6258]">
                  Assigna el teu nivell d&apos;afinitat a cada estil. El nivell «No ho sé» mai penalitza cap proposta i tots els canvis es desen automàticament.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {VISUAL_STYLE_TAXONOMY.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] overflow-hidden flex flex-col justify-between"
                  >
                    <div className="flex gap-3 p-3.5 items-center">
                      <img
                        src={STYLE_IMAGES[st.imageKey]}
                        alt={st.labelCa}
                        referrerPolicy="no-referrer"
                        className="w-16 h-16 rounded-lg object-cover object-top shrink-0 border border-[#E4DDD2]"
                      />
                      <div className="min-w-0">
                        <h5 className="text-sm font-semibold text-[#1E1D1B]">{st.labelCa}</h5>
                        <p className="text-[11px] text-[#6B6258] line-clamp-2">{st.subtitleCa}</p>
                      </div>
                    </div>
                    <div className="px-3.5 pb-3.5">
                      <PreferenceScaleButtons
                        value={getManualRating('style', st.canonicalStyle, st.labelCa)}
                        compact
                        onChange={(next) =>
                          updatePersonalProfile((prev) =>
                            applyManualRatingToProfile(
                              prev,
                              'style',
                              st.canonicalStyle,
                              st.labelCa,
                              next
                            )
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>

              {/* Additional / Custom Styles */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h5 className="text-xs font-semibold text-[#1E1D1B]">
                      Altres estils personals (ex: Sastreria, Romàntic, Scandi, Workwear...)
                    </h5>
                    <p className="text-[11px] text-[#6B6258]">
                      Afegeix qualsevol estil fora de la graella principal i valora&apos;l amb la mateixa escala.
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 max-w-md">
                  <input
                    type="text"
                    value={newCustomStyleInput}
                    onChange={(e) => setNewCustomStyleInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomStyle();
                      }
                    }}
                    placeholder="Afegir estil nou (ex: Scandi, Workwear, Sastreria...)"
                    className="flex-1 min-w-0 text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomStyle}
                    className="px-3.5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Afegir</span>
                  </button>
                </div>

                {customStyleEntries.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {customStyleEntries.map((customLabel) => (
                      <div
                        key={customLabel}
                        className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1E1D1B]">{customLabel}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveCustomStyle(customLabel)}
                            aria-label={`Eliminar estil ${customLabel}`}
                            className="p-1 text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <PreferenceScaleButtons
                          value={getManualRating('style', customLabel)}
                          compact
                          onChange={(next) =>
                            updatePersonalProfile((prev) =>
                              applyManualRatingToProfile(prev, 'style', customLabel, customLabel, next)
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Usual Formality Multi-select */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-2">
                <label className="text-xs font-semibold text-[#1E1D1B] block">
                  Formalitat habitual preferida{' '}
                  <span className="font-normal text-[#787067]">(multiselecció · opcional)</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {FORMALITY_OPTIONS.map((opt) => {
                    const active = (personalProfile.styleAndOccasion.usualFormality || []).includes(
                      opt.value
                    );
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleToggleUsualFormality(opt.value)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {activeEditorTab === 'B' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-6">
              <div>
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  B. Els meus colors i harmonia cromàtica
                </h4>
                <p className="text-xs text-[#6B6258]">
                  Configura els criteris globals de color, les mostres individuals i les combinacions de parelles en un sol lloc.
                </p>
              </div>

              {colorSectionNotice && (
                <div
                  className={`p-3 rounded-lg text-xs font-medium border ${
                    colorSectionNotice.type === 'error'
                      ? 'bg-[#FBEBE8] border-[#E8C5BE] text-[#9C3B2E]'
                      : 'bg-[#EDF4EE] border-[#C3DBC7] text-[#264D2C]'
                  }`}
                >
                  {colorSectionNotice.text}
                </div>
              )}

              {/* All 6 Global Color Dropdowns Unified */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="pref-color-temp"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Temperatura cromàtica
                  </label>
                  <select
                    id="pref-color-temp"
                    value={personalProfile.colors.temperaturePref || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          temperaturePref:
                            e.target.value as PersonalPreferencesProfile['colors']['temperaturePref'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol (sense preferència)</option>
                    <option value="warm">Càlids (camel, terracota, crema)</option>
                    <option value="cool">Freds (blau marí, gris, blanc)</option>
                    <option value="neutral">Neutres dominants</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pref-color-contrast"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Contrast cromàtic
                  </label>
                  <select
                    id="pref-color-contrast"
                    value={personalProfile.colors.contrastPref || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          contrastPref:
                            e.target.value as PersonalPreferencesProfile['colors']['contrastPref'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol</option>
                    <option value="soft">Suau / tonal</option>
                    <option value="medium">Equilibrat</option>
                    <option value="bold">Marcat / alt contrast</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pref-color-mono"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Monocrom vs Multicolor
                  </label>
                  <select
                    id="pref-color-mono"
                    value={personalProfile.colors.monochromeVsMulticolor || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          monochromeVsMulticolor:
                            e.target.value as PersonalPreferencesProfile['colors']['monochromeVsMulticolor'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol</option>
                    <option value="monochrome">Monocromàtic / tonal</option>
                    <option value="balanced">Equilibrat (2-3 tons)</option>
                    <option value="multicolor">Multicolor / combinat</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pref-color-saturation"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Saturació preferida
                  </label>
                  <select
                    id="pref-color-saturation"
                    value={personalProfile.colors.saturationPref || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          saturationPref:
                            e.target.value as PersonalPreferencesProfile['colors']['saturationPref'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol</option>
                    <option value="muted">Suau / empolsada</option>
                    <option value="medium">Equilibrada</option>
                    <option value="vivid">Intensa / saturada</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pref-color-luminosity"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Lluminositat preferida
                  </label>
                  <select
                    id="pref-color-luminosity"
                    value={personalProfile.colors.luminosityPref || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          luminosityPref:
                            e.target.value as PersonalPreferencesProfile['colors']['luminosityPref'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol</option>
                    <option value="light">Lluminosa / clara</option>
                    <option value="medium">Mitjana</option>
                    <option value="dark">Fons fosc / profund</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="pref-color-pattern"
                    className="text-[11px] font-medium text-[#3D3833] block mb-1"
                  >
                    Estampats
                  </label>
                  <select
                    id="pref-color-pattern"
                    value={personalProfile.colors.patternPref || 'any'}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        colors: {
                          ...prev.colors,
                          patternPref:
                            e.target.value as PersonalPreferencesProfile['colors']['patternPref'],
                        },
                      }))
                    }
                    className="w-full text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="any">Qualsevol</option>
                    <option value="plain_dominant">Llises dominants</option>
                    <option value="balanced">Equilibrat</option>
                    <option value="patterned_friendly">Afeccionat a estampats</option>
                  </select>
                </div>
              </div>

              {/* 18 Curated Color Swatches */}
              <div className="space-y-3 pt-2 border-t border-[#E6DFD3]">
                <h5 className="text-xs font-semibold text-[#1E1D1B]">
                  Mostres cromàtiques individuals
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {COLOR_SWATCH_PRESETS.map((sw) => (
                    <div
                      key={sw.key}
                      className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="w-6 h-6 rounded-md border border-black/15 shrink-0"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <span className="text-xs font-semibold text-[#1E1D1B]">{sw.labelCa}</span>
                      </div>
                      <PreferenceScaleButtons
                        value={getManualRating('color', sw.key, sw.labelCa)}
                        compact
                        onChange={(next) =>
                          updatePersonalProfile((prev) =>
                            applyManualRatingToProfile(prev, 'color', sw.key, sw.labelCa, next)
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Custom / Non-Preset Colors */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <div>
                  <h5 className="text-xs font-semibold text-[#1E1D1B]">
                    Afegir un altre color específic (ex: Turquesa, Fúcsia, Neó, Terracota...)
                  </h5>
                  <p className="text-[11px] text-[#6B6258]">
                    Si hi ha un matís concret fora de les 18 mostres principals, afegeix-lo directament aquí.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={newCustomColorInput}
                    onChange={(e) => setNewCustomColorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomColor();
                      }
                    }}
                    placeholder="Nom del color (ex: Fúcsia, Turquesa, Neó...)"
                    className="flex-1 min-w-[200px] max-w-xs text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  />
                  <select
                    aria-label="Nivell de preferència del color personalitzat"
                    value={newCustomColorScale}
                    onChange={(e) => setNewCustomColorScale(e.target.value as PreferenceScale6)}
                    className="text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="love">M&apos;encanta</option>
                    <option value="like">M&apos;agrada</option>
                    <option value="dislike">No m&apos;agrada</option>
                    <option value="never">No m&apos;ho posaria mai</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddCustomColor}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Afegir color</span>
                  </button>
                </div>

                {extraColorEntries.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    {extraColorEntries.map((extra) => (
                      <div
                        key={extra.key}
                        className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#1E1D1B]">
                            {extra.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveRuleFromDomain('dislikedColors', extra.key)}
                            aria-label={`Eliminar color ${extra.label}`}
                            className="p-1 text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <PreferenceScaleButtons
                          value={getManualRating('color', extra.key, extra.label)}
                          compact
                          onChange={(next) =>
                            updatePersonalProfile((prev) =>
                              applyManualRatingToProfile(prev, 'color', extra.key, extra.label, next)
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Color Pair Compatibility Matrix Unified inside Tab B */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <div>
                  <h5 className="text-xs font-semibold text-[#1E1D1B]">
                    Matriu de combinacions de colors
                  </h5>
                  <p className="text-[11px] text-[#6B6258]">
                    Rebutjar o prohibir una parella (ex: Verd + Marró) no penalitza aquests colors per separat amb altres tons.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Primer color de la combinació"
                    value={pairColorA}
                    onChange={(e) => setPairColorA(e.target.value)}
                    className="text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    {colorSelectOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    <option value={CUSTOM_COLOR_OPTION}>Altre color...</option>
                  </select>
                  {pairColorA === CUSTOM_COLOR_OPTION && (
                    <input
                      type="text"
                      value={customPairColorA}
                      onChange={(e) => setCustomPairColorA(e.target.value)}
                      placeholder="Nom Color A"
                      className="w-32 text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    />
                  )}

                  <span className="text-xs text-[#787067]">+</span>

                  <select
                    aria-label="Segon color de la combinació"
                    value={pairColorB}
                    onChange={(e) => setPairColorB(e.target.value)}
                    className="text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    {colorSelectOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    <option value={CUSTOM_COLOR_OPTION}>Altre color...</option>
                  </select>
                  {pairColorB === CUSTOM_COLOR_OPTION && (
                    <input
                      type="text"
                      value={customPairColorB}
                      onChange={(e) => setCustomPairColorB(e.target.value)}
                      placeholder="Nom Color B"
                      className="w-32 text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    />
                  )}

                  <select
                    aria-label="Estat de compatibilitat de la parella de colors"
                    value={pairState}
                    onChange={(e) =>
                      setPairState(
                        e.target.value as
                          | 'preferred'
                          | 'accepted'
                          | 'explicitly_prohibited'
                          | 'rejected'
                      )
                    }
                    className="text-xs px-2.5 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="explicitly_prohibited">Prohibició explícita</option>
                    <option value="rejected">Evitar / Rebutjada</option>
                    <option value="preferred">Combinació preferida</option>
                    <option value="accepted">Combinació acceptada</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleAddColorPairRule}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Afegir parella</span>
                  </button>
                </div>

                {personalProfile.colors.colorPairRules.length > 0 && (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                    {personalProfile.colors.colorPairRules.map((pair) => {
                      const hexA = resolveSwatchHexForColor(pair.colorA);
                      const hexB = resolveSwatchHexForColor(pair.colorB);
                      return (
                        <div
                          key={pair.pairKey}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="inline-flex items-center -space-x-1 shrink-0">
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: hexA || '#D6CFC4' }}
                              />
                              <span
                                className="w-3.5 h-3.5 rounded-full border border-black/15"
                                style={{ backgroundColor: hexB || '#D6CFC4' }}
                              />
                            </span>
                            <span className="font-medium text-[#1E1D1B]">
                              {pair.colorA} + {pair.colorB}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                pair.state === 'explicitly_prohibited'
                                  ? 'bg-[#FBEBE8] text-[#9C3B2E] border border-[#E8C5BE]'
                                  : pair.state === 'preferred' || pair.state === 'accepted'
                                    ? 'bg-[#EDF4EE] text-[#264D2C] border border-[#C3DBC7]'
                                    : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9]'
                              }`}
                            >
                              {formatPairStateLabel(pair.state)}
                            </span>
                            <span className="text-[11px] text-[#787067]">
                              {formatOriginLabel(pair.origin)} · {formatLevelLabel(pair.level)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <select
                              aria-label={`Canviar estat de ${pair.colorA} + ${pair.colorB}`}
                              value={
                                pair.state === 'preferred' ||
                                pair.state === 'accepted' ||
                                pair.state === 'rejected' ||
                                pair.state === 'explicitly_prohibited'
                                  ? pair.state
                                  : 'rejected'
                              }
                              onChange={(e) =>
                                handleUpdateColorPairState(
                                  pair.pairKey,
                                  e.target.value as
                                    | 'preferred'
                                    | 'accepted'
                                    | 'rejected'
                                    | 'explicitly_prohibited'
                                )
                              }
                              className="text-[11px] px-2 py-1 rounded bg-[#FAF8F5] border border-[#DFD6C9] text-[#1E1D1B]"
                            >
                              <option value="explicitly_prohibited">Prohibir sempre</option>
                              <option value="rejected">Rebutjada</option>
                              <option value="preferred">Preferida</option>
                              <option value="accepted">Acceptada</option>
                            </select>
                            <button
                              type="button"
                              onClick={() => handleRemoveColorPairRule(pair.pairKey)}
                              aria-label={`Eliminar parella ${pair.colorA} + ${pair.colorB}`}
                              className="p-1 text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          )}

          {activeEditorTab === 'C' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-6">
              <div>
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  C. Peces, siluetes, volums i teixits preferits
                </h4>
                <p className="text-xs text-[#6B6258]">
                  Defineix quines categories, talls, combinacions de volums i textures prefereixes portar.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {SILHOUETTE_CUT_OPTIONS.map((cut) => (
                  <div
                    key={cut.value}
                    className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1E1D1B]">{cut.labelCa}</span>
                      <span className="text-[11px] text-[#6B6258] truncate">{cut.descriptionCa}</span>
                    </div>
                    <PreferenceScaleButtons
                      value={getManualRating('silhouette', cut.value, cut.labelCa)}
                      compact
                      onChange={(next) =>
                        updatePersonalProfile((prev) =>
                          applyManualRatingToProfile(prev, 'silhouette', cut.value, cut.labelCa, next)
                        )
                      }
                    />
                  </div>
                ))}
              </div>

              {/* Volume Pair Proportions */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <h5 className="text-xs font-semibold text-[#1E1D1B]">
                  Combinacions de volums (part superior + part inferior)
                </h5>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Volum part superior"
                    value={volTop}
                    onChange={(e) => setVolTop(e.target.value)}
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    {VOLUME_PROPORTION_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        Superior: {v.labelCa}
                      </option>
                    ))}
                  </select>
                  <span className="text-xs text-[#787067]">+</span>
                  <select
                    aria-label="Volum part inferior"
                    value={volBottom}
                    onChange={(e) => setVolBottom(e.target.value)}
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    {VOLUME_PROPORTION_OPTIONS.map((v) => (
                      <option key={v.value} value={v.value}>
                        Inferior: {v.labelCa}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Estat de la combinació de volums"
                    value={volState}
                    onChange={(e) =>
                      setVolState(e.target.value as 'preferred' | 'not_preferred' | 'prohibited')
                    }
                    className="text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                  >
                    <option value="preferred">M&apos;agrada molt</option>
                    <option value="not_preferred">Poc preferida</option>
                    <option value="prohibited">Prohibida</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddVolumePairRule}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Afegir</span>
                  </button>
                </div>
                {(personalProfile.silhouettePrefs?.volumePairRules || []).length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {(personalProfile.silhouettePrefs?.volumePairRules || []).map((vr) => (
                      <div
                        key={vr.id}
                        className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs"
                      >
                        <span>
                          {VOLUME_PROPORTION_OPTIONS.find((v) => v.value === vr.topVolume)?.labelCa ||
                            vr.topVolume}{' '}
                          +{' '}
                          {VOLUME_PROPORTION_OPTIONS.find((v) => v.value === vr.bottomVolume)
                            ?.labelCa || vr.bottomVolume}
                        </span>
                        <span className="text-[11px] text-[#78634B]">
                          {vr.state === 'preferred'
                            ? 'Preferida'
                            : vr.state === 'prohibited'
                              ? 'Prohibida'
                              : 'Evitar'}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updatePersonalProfile((prev) => ({
                              ...prev,
                              silhouettePrefs: {
                                ...(prev.silhouettePrefs || {}),
                                volumePairRules: (
                                  prev.silhouettePrefs?.volumePairRules || []
                                ).filter((x) => x.id !== vr.id),
                              },
                            }))
                          }
                          aria-label="Eliminar regla de volum"
                          className="text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Textures & Garment Types */}
              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <h5 className="text-xs font-semibold text-[#1E1D1B]">Teixits i textures</h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {FABRIC_TEXTURE_OPTIONS.map((fab) => (
                    <div
                      key={fab.key}
                      className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                    >
                      <span className="text-xs font-medium text-[#1E1D1B] block">{fab.labelCa}</span>
                      <PreferenceScaleButtons
                        value={getManualRating('fabric', fab.key, fab.labelCa)}
                        compact
                        onChange={(next) =>
                          updatePersonalProfile((prev) =>
                            applyManualRatingToProfile(prev, 'fabric', fab.key, fab.labelCa, next)
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <h5 className="text-xs font-semibold text-[#1E1D1B]">Tipus de peça</h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {MATCH_CATEGORY_GROUPS.map((cat) => (
                    <div
                      key={cat.key}
                      className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                    >
                      <span className="text-xs font-medium text-[#1E1D1B] block">{cat.labelCa}</span>
                      <PreferenceScaleButtons
                        value={getManualRating('garment_type', cat.key, cat.labelCa)}
                        compact
                        onChange={(next) =>
                          updatePersonalProfile((prev) =>
                            applyManualRatingToProfile(
                              prev,
                              'garment_type',
                              cat.key,
                              cat.labelCa,
                              next
                            )
                          )
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {activeEditorTab === 'D' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="font-editorial text-xl text-[#1E1D1B]">
                    D. Com m&apos;agrada combinar i superposar capes
                  </h4>
                  <p className="text-xs text-[#6B6258]">
                    Defineix el grau de superposició, combinacions habituals i preferències segons ocasió.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={personalProfile.layeringPrefs?.allowSocksOverTights !== false}
                    onChange={(e) =>
                      updatePersonalProfile((prev) => ({
                        ...prev,
                        layeringPrefs: {
                          ...(prev.layeringPrefs || {}),
                          allowSocksOverTights: e.target.checked,
                        },
                      }))
                    }
                    className="accent-[#1E1D1B]"
                  />
                  <span>Permetre mitjons sobre mitges</span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {COMBO_ARCHETYPE_OPTIONS.map((combo) => (
                  <div
                    key={combo.id}
                    className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                  >
                    <div>
                      <p className="text-xs font-semibold text-[#1E1D1B]">{combo.labelCa}</p>
                      <p className="text-[11px] text-[#6B6258]">{combo.descriptionCa}</p>
                    </div>
                    <PreferenceScaleButtons
                      value={getManualRating('combo', combo.id, combo.labelCa)}
                      compact
                      onChange={(next) =>
                        updatePersonalProfile((prev) =>
                          applyManualRatingToProfile(prev, 'combo', combo.id, combo.labelCa, next)
                        )
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                <h5 className="text-xs font-semibold text-[#1E1D1B]">
                  Estils preferits per ocasió
                </h5>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {OCCASION_OPTIONS.map((occ) => {
                    const chosen =
                      personalProfile.styleAndOccasion.occasionPreferences?.[occ.value]
                        ?.preferredStyles || [];
                    return (
                      <div
                        key={occ.value}
                        className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2"
                      >
                        <span className="text-xs font-medium text-[#1E1D1B] block">{occ.label}</span>
                        <div className="flex flex-wrap gap-1">
                          {availableStyleOptions.slice(0, 8).map((st) => {
                            const active = chosen.includes(st.value);
                            return (
                              <button
                                key={st.value}
                                type="button"
                                onClick={() => handleToggleOccasionPrefStyle(occ.value, st.value)}
                                className={`px-2 py-1 rounded text-[11px] border cursor-pointer ${
                                  active
                                    ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                    : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                                }`}
                              >
                                {st.labelCa}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {activeEditorTab === 'E' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-5">
              <div>
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  E. Les meves inspiracions i moodboards
                </h4>
                <p className="text-xs text-[#6B6258]">
                  Marca els universos visuals que t’inspiren per orientar futures combinacions.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {MOODBOARD_COLLECTIONS.map((mb) => (
                  <div
                    key={mb.id}
                    className="rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] overflow-hidden flex flex-col justify-between"
                  >
                    <img
                      src={mb.imageUrl}
                      alt={mb.titleCa}
                      referrerPolicy="no-referrer"
                      className="w-full h-36 object-cover object-top"
                    />
                    <div className="p-3.5 space-y-2.5">
                      <h5 className="text-sm font-semibold text-[#1E1D1B]">{mb.titleCa}</h5>
                      <p className="text-xs text-[#6B6258]">{mb.subtitleCa}</p>
                      <PreferenceScaleButtons
                        value={getManualRating('moodboard', mb.id, mb.titleCa)}
                        compact
                        onChange={(next) =>
                          updatePersonalProfile((prev) =>
                            applyManualRatingToProfile(prev, 'moodboard', mb.id, mb.titleCa, next)
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeEditorTab === 'F' && (
            <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h4 className="font-editorial text-xl text-[#1E1D1B]">
                    F. Compatibilitat entre peces i detecció de contradiccions
                  </h4>
                  <p className="text-xs text-[#6B6258]">
                    Configura quines categories es combinen bé entre si, afegeix excepcions condicionals per temporada o ocasió i resol possibles conflictes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedWeights((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer shrink-0"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#78634B]" />
                  <span>{showAdvancedWeights ? 'Amagar pesos' : 'Pesos de puntuació'}</span>
                </button>
              </div>

              <CompatibilityMatrixEditor
                profile={personalProfile}
                garments={garments}
                onUpdateProfile={updatePersonalProfile}
              />

              {/* Learned / Negative Rules & Specific Disliked Pieces Inspection */}
              {(() => {
                const combinedRules: Array<{
                  domain:
                    | 'dislikedGarmentTypes'
                    | 'dislikedSilhouettes'
                    | 'avoidedStyles'
                    | 'dislikedColors'
                    | 'dislikedGarmentIds';
                  domainLabel: string;
                  rule: ScoredPreferenceRule<string>;
                }> = [
                  ...personalProfile.garmentsAndSilhouettes.dislikedGarmentIds.map((rule) => ({
                    domain: 'dislikedGarmentIds' as const,
                    domainLabel: 'Peça concreta',
                    rule,
                  })),
                  ...personalProfile.garmentsAndSilhouettes.dislikedGarmentTypes.map((rule) => ({
                    domain: 'dislikedGarmentTypes' as const,
                    domainLabel: 'Tipus de peça',
                    rule,
                  })),
                  ...personalProfile.garmentsAndSilhouettes.dislikedSilhouettes.map((rule) => ({
                    domain: 'dislikedSilhouettes' as const,
                    domainLabel: 'Silueta',
                    rule,
                  })),
                  ...personalProfile.styleAndOccasion.avoidedStyles.map((rule) => ({
                    domain: 'avoidedStyles' as const,
                    domainLabel: 'Estil',
                    rule,
                  })),
                  ...personalProfile.colors.dislikedColors.map((rule) => ({
                    domain: 'dislikedColors' as const,
                    domainLabel: 'Color',
                    rule,
                  })),
                ];
                if (combinedRules.length === 0) return null;
                return (
                  <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                    <div>
                      <h5 className="text-xs font-semibold text-[#1E1D1B] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-[#78634B]" />
                        <span>Resum de regles negatives i aprenentatges actius</span>
                      </h5>
                      <p className="text-[11px] text-[#6B6258]">
                        Inclou les restriccions de les pestanyes A–C, peces concretes descartades i patrons apresos de les teves valoracions.
                      </p>
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {combinedRules.map(({ domain, domainLabel, rule }) => (
                        <div
                          key={`${domain}_${rule.key}`}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span className="text-[11px] text-[#78634B] font-medium">
                              {domainLabel}:
                            </span>
                            <span className="font-medium text-[#1E1D1B]">
                              {rule.label || rule.key}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-medium ${
                                rule.level === 'explicit_prohibition'
                                  ? 'bg-[#FBEBE8] text-[#9C3B2E] border border-[#E8C5BE]'
                                  : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9]'
                              }`}
                            >
                              {formatLevelLabel(rule.level)}
                            </span>
                            <span className="text-[11px] text-[#787067]">
                              {formatOriginLabel(rule.origin)} · {rule.evidenceCount} evid.
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveRuleFromDomain(domain, rule.key)}
                            className="p-1 text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                            aria-label={`Eliminar regla ${rule.label || rule.key}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Configurable Scoring Weights */}
              {showAdvancedWeights && (
                <div className="pt-4 border-t border-[#E6DFD3] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#1E1D1B]">
                      Pesos de puntuació de recomanació
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        updatePersonalProfile((prev) => ({
                          ...prev,
                          scoringWeights: { ...DEFAULT_RECOMMENDATION_WEIGHTS },
                        }))
                      }
                      className="text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline cursor-pointer"
                    >
                      Restaurar valors per defecte (35/25/15/10/10/5)
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(
                      [
                        ['personalPreferences', 'Preferències personals apreses'],
                        ['personalColorHarmony', 'Harmonia cromàtica personal'],
                        ['occasionAndStyleFit', 'Encaix amb ocasió i estil'],
                        ['silhouetteAndProportions', 'Silueta i proporcions'],
                        ['underusedGarmentRotation', 'Aprofitament peces infrautilitzades'],
                        ['proposalDiversity', 'Diversitat respecte altres propostes'],
                      ] as Array<[keyof RecommendationScoreWeights, string]>
                    ).map(([k, label]) => {
                      const w = personalProfile.scoringWeights || DEFAULT_RECOMMENDATION_WEIGHTS;
                      const pct = Math.round((w[k] ?? DEFAULT_RECOMMENDATION_WEIGHTS[k]) * 100);
                      return (
                        <div
                          key={k}
                          className="p-2.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] flex items-center justify-between gap-2"
                        >
                          <span className="text-[11px] text-[#3D3833]">{label}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={pct}
                              onChange={(e) => handleUpdateWeight(k, Number(e.target.value) || 0)}
                              className="w-14 text-xs text-right px-2 py-1 bg-[#FAF8F5] border border-[#DFD6C9] rounded text-[#1E1D1B] tabular-nums"
                            />
                            <span className="text-[11px] text-[#787067]">%</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {styleMode === 'practical' && (
        <div className="space-y-8">
          {/* Non-redundant Practical Profile: Stores, Seasons, Sizes, Budget & Accessory Notes */}
          <form
            onSubmit={handleSubmitPracticalProfile}
            className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-6"
          >
        <div className="space-y-1 border-b border-[#E6DFD3] pb-3">
          <h4 className="font-editorial text-xl text-[#1E1D1B]">
            Perfil pràctic, talles i botigues favorites
          </h4>
          <p className="text-xs text-[#6B6258]">
            Dades pràctiques per a cerques a botigues, llista de compres i context estacional. Els gustos d&apos;estil, colors i siluetes es gestionen exclusivament a «El meu estil».
          </p>
        </div>

        {/* Brands / Stores Editable List */}
        <div className="space-y-2.5">
          <label className="text-xs font-medium text-[#3D3833] block">
            {t.preferences.stores}
          </label>
          <div className="flex flex-wrap gap-2">
            {favoriteStores.map((store) => (
              <span
                key={store}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs text-[#1E1D1B]"
              >
                <span>{store}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveStore(store)}
                  className="text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
                  aria-label={`Eliminar ${store}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 max-w-md pt-1">
            <input
              type="text"
              value={newStoreInput}
              onChange={(e) => setNewStoreInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddStore();
                }
              }}
              placeholder="Afegir marca o botiga (ex: Massimo Dutti, COS...)"
              className="flex-1 min-w-0 text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
            <button
              type="button"
              onClick={handleAddStore}
              className="px-3.5 py-2 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Afegir</span>
            </button>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E6DFD3]">
          <label className="text-xs font-medium text-[#3D3833] block mb-2">
            {t.preferences.preferredSeasons}{' '}
            <span className="font-normal text-[#787067]">(multiselecció)</span>
            {hasAtemporalSeason(preferredSeasons) && (
              <span className="font-normal text-[#78634B] ml-1.5">
                · Atemporal (totes les temporades)
              </span>
            )}
          </label>
          <div className="flex flex-wrap gap-2">
            {ALL_SEASONS.map((s) => {
              const active = preferredSeasons.includes(s);
              return (
                <button
                  type="button"
                  key={s}
                  onClick={() => toggleSeason(s)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    active
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9]'
                  }`}
                >
                  {t.seasons[s]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sizes & Budget */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E6DFD3]">
          <div className="min-w-0">
            <label className="text-xs font-medium text-[#3D3833] block mb-1">
              {t.preferences.clothingSize}
            </label>
            <input
              type="text"
              value={clothingSize}
              onChange={(e) => setClothingSize(e.target.value)}
              placeholder="Ex: S / 36-38"
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
          </div>

          <div className="min-w-0">
            <label className="text-xs font-medium text-[#3D3833] block mb-1">
              {t.preferences.shoeSize}
            </label>
            <input
              type="text"
              value={shoeSize}
              onChange={(e) => setShoeSize(e.target.value)}
              placeholder="Ex: 38 EU"
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
          </div>

          <div className="min-w-0">
            <label className="text-xs font-medium text-[#3D3833] block mb-1">
              {t.preferences.budget}
            </label>
            <input
              type="text"
              value={budgetLevel}
              onChange={(e) => setBudgetLevel(e.target.value)}
              placeholder="Ex: Mitjà (50-150 € per peça)"
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
          </div>
        </div>

        {/* Footwear & Bag Practical Notes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E6DFD3]">
          <div className="min-w-0">
            <label className="text-xs font-medium text-[#3D3833] block mb-1">
              {t.preferences.footwearPrefs}
            </label>
            <input
              type="text"
              value={footwearPrefs}
              onChange={(e) => setFootwearPrefs(e.target.value)}
              placeholder="Ex: Mocassins, taló baix còmode, sabatilles netes..."
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
          </div>

          <div className="min-w-0">
            <label className="text-xs font-medium text-[#3D3833] block mb-1">
              {t.preferences.bagPrefs}
            </label>
            <input
              type="text"
              value={bagAndAccessoryPrefs}
              onChange={(e) => setBagAndAccessoryPrefs(e.target.value)}
              placeholder="Ex: Bosses de pell estructurades, joieria daurada discreta..."
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            />
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-[#E6DFD3]">
          <button
            type="submit"
            className="flex items-center gap-1.5 px-6 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Guardar perfil pràctic</span>
          </button>
        </div>
      </form>

      {/* Cloud Sync Account Section */}
      <section className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h4 className="font-editorial text-xl text-[#1E1D1B] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#78634B] shrink-0" />
              <span>Sincronització al núvol</span>
            </h4>
            <p className="text-xs text-[#6B6258] leading-relaxed break-words">
              {isDevEnvironment
                ? user
                  ? `Connectat com a ${user.email || user.displayName} en mode desenvolupament (només lectura). Les escriptures al núvol estan bloquejades, però pots bolcar aquí una còpia exacta de les dades de producció en qualsevol moment.`
                  : 'Entorn de desenvolupament (només lectura): totes les escriptures al núvol estan bloquejades per protegir producció. Connecta el teu compte de Google per bolcar aquí una còpia de les dades de producció.'
                : user
                  ? `Connectat com a ${user.email || user.displayName}. Les publicacions de l’app i la sincronització llegeixen directament del núvol i mai sobreescriuen automàticament les peces ja existents a producció.`
                  : 'Connecta el teu compte de Google per guardar el teu armari al núvol i veure’l igual des de l’ordinador, el mòbil i producció.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isDevEnvironment ? (
              <>
                <button
                  type="button"
                  disabled={isPullingFromProd}
                  onClick={async () => {
                    setCloudNotice(null);
                    const result = await pullProductionToDevReadOnly();
                    if (result) {
                      onDataChanged();
                      setCloudNotice(
                        `Dades de producció bolcades a desenvolupament (només lectura): ${result.garments} peces, ${result.outfits} outfits, ${result.proposedOutfits} propostes, ${result.shoppingItems} compres i ${result.inspirations} inspiracions.`
                      );
                      setTimeout(() => setCloudNotice(null), 7000);
                    }
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 cursor-pointer"
                >
                  <Download className={`w-3.5 h-3.5 ${isPullingFromProd ? 'animate-bounce' : ''}`} />
                  <span>
                    {isPullingFromProd
                      ? 'Bolcant dades...'
                      : user
                        ? 'Bolcar dades de producció aquí (només lectura)'
                        : 'Connectar i bolcar de producció'}
                  </span>
                </button>
                {user && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium text-[#9C3B2E] hover:bg-[#FBEBE8] cursor-pointer"
                  >
                    Tancar sessió
                  </button>
                )}
              </>
            ) : user ? (
              <>
                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={async () => {
                    setIsSyncingCloud(true);
                    setCloudNotice(null);
                    const count = await syncLocalToCloudNow();
                    onDataChanged();
                    setIsSyncingCloud(false);
                    setCloudNotice(
                      count > 0
                        ? `S'han afegit ${count} elements nous locals al núvol (sense sobreescriure les peces existents).`
                        : 'El teu armari ja està totalment sincronitzat al núvol sense sobreescriure cap peça existent.'
                    );
                    setTimeout(() => setCloudNotice(null), 5000);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                  <span>Afegir còpia local al núvol</span>
                </button>
                {pendingLocalGarmentsCount > 0 && (
                  <button
                    type="button"
                    disabled={isSyncingCloud}
                    onClick={() => {
                      const removed = discardLocalOnlyGarments();
                      onDataChanged();
                      if (removed > 0) {
                        setCloudNotice(
                          `S'han descartat ${removed} peces locals per coincidir amb el núvol (${cloudGarmentsCount ?? ''} peces).`
                        );
                        setTimeout(() => setCloudNotice(null), 5000);
                      }
                    }}
                    className="px-3.5 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#59524A] hover:bg-[#EAE2D6] cursor-pointer"
                  >
                    Usar només les {cloudGarmentsCount ?? ''} del núvol
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="px-3.5 py-2 rounded-lg text-xs font-medium text-[#9C3B2E] hover:bg-[#FBEBE8] cursor-pointer"
                >
                  Tancar sessió
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
              >
                <Cloud className="w-3.5 h-3.5" />
                <span>Connectar amb Google</span>
              </button>
            )}
          </div>
        </div>

        {isDevEnvironment && lastDevPullAt && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#595148] bg-[#F4EFE8] border border-[#E4DDD2] rounded-xl px-3.5 py-2.5">
            <span>
              Última còpia bolcada de producció:{' '}
              <strong className="text-[#1E1D1B]">
                {new Date(lastDevPullAt).toLocaleString('ca-ES')}
              </strong>
            </span>
            <span>·</span>
            <span>Mode només lectura (sense afectació a producció)</span>
          </div>
        )}

        {user && !isDevEnvironment && cloudGarmentsCount !== null && (
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#595148] bg-[#F4EFE8] border border-[#E4DDD2] rounded-xl px-3.5 py-2.5">
            <span>
              En aquest dispositiu:{' '}
              <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.garments}</strong> peces
            </span>
            <span>·</span>
            <span>
              Al núvol:{' '}
              <strong className="text-[#1E1D1B] tabular-nums">{cloudGarmentsCount}</strong> peces
            </span>
            {pendingLocalGarmentsCount > 0 && (
              <>
                <span>·</span>
                <span className="text-[#8A5618] font-medium tabular-nums">
                  {pendingLocalGarmentsCount} pendents de pujar
                </span>
              </>
            )}
          </div>
        )}

        {cloudNotice && (
          <div className="p-3 rounded-lg bg-[#EDF4EE] border border-[#C3DBC7] text-xs font-medium text-[#264D2C] break-words">
            {cloudNotice}
          </div>
        )}
        {syncError && (
          <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] break-words">
            {syncError}
          </div>
        )}
      </section>

      {/* Clean Data Backup, Production Migration & Reset Section */}
      <section className="p-6 rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4">
        <div className="space-y-1">
          <h4 className="font-editorial text-xl text-[#1E1D1B]">
            {t.preferences.backupTitle}
          </h4>
          <p className="text-xs text-[#6B6258] leading-relaxed break-words">
            {isDevEnvironment
              ? 'Pots importar aquí un fitxer JSON exportat des de producció per bolcar totes les peces, outfits, valoracions i preferències en desenvolupament, o exportar una còpia d’aquest entorn per restaurar-la a producció.'
              : 'Exporta una còpia completa del teu armari o importa un fitxer JSON generat a desenvolupament per restaurar-hi totes les peces i outfits.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-3 text-[11px] text-[#595148] bg-[#FAF8F5] border border-[#E4DDD2] rounded-xl px-3.5 py-2.5">
          <span>
            <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.garments}</strong>{' '}
            peces
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.outfits}</strong>{' '}
            outfits
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.proposedOutfits}</strong>{' '}
            propostes
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.shoppingItems}</strong>{' '}
            compres
          </span>
          <span>·</span>
          <span>
            <strong className="text-[#1E1D1B] tabular-nums">{backupSummary.inspirations}</strong>{' '}
            inspiracions
          </span>
        </div>

        {backupNotice && (
          <div
            className={`p-3 rounded-lg text-xs font-medium border break-words ${
              backupNotice.type === 'error'
                ? 'bg-[#FBEBE8] border-[#E8C5BE] text-[#9C3B2E]'
                : 'bg-[#EDF4EE] border-[#C3DBC7] text-[#264D2C]'
            }`}
          >
            {backupNotice.text}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.preferences.exportJson}</span>
          </button>

          <label className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{t.preferences.importJson}</span>
            <input type="file" onChange={handleImportFile} className="hidden" />
          </label>

          {isDevEnvironment && (
            <a
              href={PRODUCTION_IMPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FAF8F5] border border-[#C9BFA9] text-xs font-medium text-[#78634B] hover:bg-[#EAE2D6]"
            >
              <span>Obrir producció</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          {confirmReset ? (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#9C3B2E] font-medium">
                Esborrar tot l’armari?
              </span>
              <button
                type="button"
                onClick={handleResetWardrobe}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#9C3B2E] text-white hover:bg-[#7E2D22] cursor-pointer"
              >
                Sí, reiniciar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-[#59524A] hover:bg-[#EAE2D6] cursor-pointer"
              >
                Cancel·lar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="ml-auto flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium text-[#9C3B2E] hover:bg-[#FBEBE8] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.preferences.resetWardrobe}</span>
            </button>
          )}
        </div>
      </section>
        </div>
      )}
    </div>
  );
};
