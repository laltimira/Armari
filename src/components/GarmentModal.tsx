import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Upload,
  Camera,
  Trash2,
  Check,
  AlertCircle,
  Sparkles,
  Plus,
  Crop,
  RotateCcw,
  Images,
} from 'lucide-react';
import {
  Garment,
  GarmentObjectiveTraits,
  GarmentPersonalPreference,
  GarmentCompatibilitySettings,
  GarmentSilhouetteCut,
  GarmentVolumeProportion,
  GarmentStructureLevel,
  GarmentWeight,
  ColorTemperature,
  ColorLuminosity,
  ColorSaturation,
  LayerRoleKey,
  PreferenceScale6,
  CategoryKey,
  SubcategoryKey,
  Season,
  GarmentStatus,
  OccasionKey,
  FormalityLevel,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import {
  FORMALITY_OPTIONS,
  OCCASION_OPTIONS,
  getAllAvailableStyles,
  inferDefaultsFromPieceType,
  inferGarmentFields,
  inferGarmentFromName,
  mapSeasonsFromAi,
  normalizeFormalityLevels,
  normalizeOccasionsList,
  normalizeStylesList,
} from '../utils/garmentPrefill';
import { storage } from '../services/storage';
import { hasAtemporalSeason, normalizeSeasonsForUi } from '../utils/outfitRules';
import { cropImageByBoundingBox, compressUploadedImage } from '../utils/imageCrop';
import {
  GARMENT_WEIGHT_OPTIONS,
  LAYER_ROLE_OPTIONS,
  PREFERENCE_SCALE_OPTIONS,
  SILHOUETTE_CUT_OPTIONS,
  STRUCTURE_LEVEL_OPTIONS,
  VOLUME_PROPORTION_OPTIONS,
  getGroupedMatchCategoryOptions,
  getSortedCategoryKeys,
  groupAndSortGarmentsByCategory,
} from '../utils/personalPreferences';

interface GarmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (garment: Garment) => void;
  onSaveBatch?: (garments: Garment[]) => void;
  onDelete?: (id: string) => void;
  initialGarment?: Garment | null;
  prefillGarment?: Partial<Garment> | null;
  existingGarments: Garment[];
}

interface BatchGarmentDraft {
  tempId: string;
  imageUrl: string;
  originalImageUrl: string;
  mimeType: string;
  name: string;
  category: CategoryKey;
  subcategory: SubcategoryKey;
  primaryColor: string;
  secondaryColors: string[];
  pattern: string;
  material: string;
  styles: string[];
  season: Season[];
  occasions: OccasionKey[];
  formality: FormalityLevel[];
  status: GarmentStatus;
  condition: string;
  brand: string;
  price: string;
  notes: string;
  objectiveTraits?: GarmentObjectiveTraits;
  isDetecting: boolean;
  aiDetected: boolean;
  extraDetectedItems?: any[];
  touchedFields: string[];
}

const CATEGORY_SUBCATEGORIES: Record<CategoryKey, SubcategoryKey[]> = {
  tops: [
    't_shirt',
    'shirt',
    'blouse',
    'top',
    'sweater',
    'cardigan',
    'vest',
    'sweatshirt',
  ],
  bottoms: ['trousers', 'jeans', 'skirt', 'shorts'],
  one_piece: ['dress', 'jumpsuit', 'two_piece'],
  outerwear: ['coat', 'trench', 'blazer', 'jacket', 'overshirt'],
  footwear: [
    'sneakers',
    'loafers',
    'ballerinas',
    'flats',
    'heels',
    'ankle_boots',
    'boots',
    'sandals',
  ],
  bags: [
    'handbag',
    'crossbody',
    'tote_bag',
    'mini_bag',
    'backpack',
    'raffia_bag',
  ],
  accessories: [
    'belt',
    'scarf',
    'winter_scarf',
    'jewellery',
    'sunglasses',
    'hat',
    'socks',
    'tights',
  ],
};

const SEASONS: Season[] = [
  'primavera',
  'estiu',
  'tardor',
  'hivern',
];

const STATUSES: GarmentStatus[] = ['owned', 'pending', 'archived', 'discarded'];

export function extractDescriptiveNameFromFilename(fileName: string): string {
  const base = fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  if (!base) return '';
  if (/^(img|dsc|pxl|photo|image|screenshot|whatsapp|capture|foto)[\s_-]*\d*$/i.test(base)) {
    return '';
  }
  if (/^[\d\s]+$/.test(base) || base.length < 3) return '';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export const GarmentModal: React.FC<GarmentModalProps> = ({
  isOpen,
  onClose,
  onSave,
  onSaveBatch,
  onDelete,
  initialGarment,
  prefillGarment,
  existingGarments,
}) => {
  const { t } = useI18n();

  // Single-garment mode state
  const [name, setName] = useState('');
  const [category, setCategory] = useState<CategoryKey>('tops');
  const [subcategory, setSubcategory] = useState<SubcategoryKey>('shirt');
  const [primaryColor, setPrimaryColor] = useState('');
  const [secondaryColorsInput, setSecondaryColorsInput] = useState('');
  const [pattern, setPattern] = useState('Llis');
  const [material, setMaterial] = useState('');
  const [selectedStyles, setSelectedStyles] = useState<string[]>(['Minimalista']);
  const [customStyleInput, setCustomStyleInput] = useState('');
  const [season, setSeason] = useState<Season[]>(['primavera', 'estiu', 'tardor', 'hivern']);
  const [occasions, setOccasions] = useState<OccasionKey[]>([]);
  const [formality, setFormality] = useState<FormalityLevel[]>([]);
  const [status, setStatus] = useState<GarmentStatus>('owned');
  const [condition, setCondition] = useState('Excelente');
  const [brand, setBrand] = useState('');
  const [price, setPrice] = useState<string>('');
  const [acquisitionDate, setAcquisitionDate] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [originalImageUrl, setOriginalImageUrl] = useState('');

  // Objective traits vs Personal preference & compatibility (clearly separated)
  const [objectiveTraits, setObjectiveTraits] = useState<GarmentObjectiveTraits>({});
  const [personalPreference, setPersonalPreference] = useState<GarmentPersonalPreference>({
    scale: 'unknown',
    note: '',
  });
  const [garmentCompat, setGarmentCompat] = useState<GarmentCompatibilitySettings>({
    preferredPartnerColors: [],
    avoidedPartnerColors: [],
    compatibleCategories: [],
    incompatibleCategories: [],
    preferredPartnerIds: [],
    avoidedPartnerIds: [],
    allowDespiteGeneralRule: false,
    restrictionsNote: '',
  });
  const [prefPartnerColorInput, setPrefPartnerColorInput] = useState('');
  const [avoidPartnerColorInput, setAvoidPartnerColorInput] = useState('');
  const [partnerSearchQuery, setPartnerSearchQuery] = useState('');
  const [showAdvancedTraitsSheet, setShowAdvancedTraitsSheet] = useState(false);

  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [isDetectingPhoto, setIsDetectingPhoto] = useState(false);
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [detectedPhotoItems, setDetectedPhotoItems] = useState<any[]>([]);
  const [selectedDetectedIdx, setSelectedDetectedIdx] = useState<number>(0);

  // Multi-image batch mode state (when >= 2 images selected at once)
  const [batchDrafts, setBatchDrafts] = useState<BatchGarmentDraft[]>([]);
  const [batchDetectProgress, setBatchDetectProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  // Track which fields were manually edited so auto-prefill doesn't overwrite user edits
  const touchedRef = useRef<Set<string>>(new Set());
  const batchFormRef = useRef<HTMLFormElement>(null);
  const singleFormRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    setFormError(null);
    setConfirmDelete(false);
    setPrefillNotice(null);
    setDetectedPhotoItems([]);
    setSelectedDetectedIdx(0);
    setCustomStyleInput('');
    setBatchDrafts([]);
    setBatchDetectProgress(null);
    touchedRef.current = new Set();

    if (initialGarment) {
      setName(initialGarment.name);
      setCategory(initialGarment.category);
      setSubcategory(initialGarment.subcategory);
      setPrimaryColor(initialGarment.primaryColor);
      setSecondaryColorsInput((initialGarment.secondaryColors || []).join(', '));
      setPattern(initialGarment.pattern || 'Llis');
      setMaterial(initialGarment.material || '');
      const parsedStyles = normalizeStylesList(initialGarment.style);
      setSelectedStyles(parsedStyles.length > 0 ? parsedStyles : ['Minimalista']);
      setSeason(normalizeSeasonsForUi<Season>(initialGarment.season));
      setOccasions(normalizeOccasionsList(initialGarment.occasions));
      setFormality(normalizeFormalityLevels(initialGarment.formality));
      setStatus(initialGarment.status || 'owned');
      setCondition(initialGarment.condition || 'Excelente');
      setBrand(initialGarment.brand || '');
      setPrice(initialGarment.price !== undefined ? String(initialGarment.price) : '');
      setAcquisitionDate(initialGarment.acquisitionDate || '');
      setNotes(initialGarment.notes || '');
      setTagsInput((initialGarment.tags || []).join(', '));
      setImageUrl(initialGarment.imageUrl || '');
      setOriginalImageUrl(initialGarment.imageUrl || '');
      setObjectiveTraits(initialGarment.objectiveTraits || {});
      setPersonalPreference({
        scale: initialGarment.personalPreference?.scale || 'unknown',
        note: initialGarment.personalPreference?.note || '',
        updatedAt: initialGarment.personalPreference?.updatedAt,
      });
      setGarmentCompat({
        preferredPartnerColors: initialGarment.garmentCompatibility?.preferredPartnerColors || [],
        avoidedPartnerColors: initialGarment.garmentCompatibility?.avoidedPartnerColors || [],
        compatibleCategories: initialGarment.garmentCompatibility?.compatibleCategories || [],
        incompatibleCategories: initialGarment.garmentCompatibility?.incompatibleCategories || [],
        preferredPartnerIds: initialGarment.garmentCompatibility?.preferredPartnerIds || [],
        avoidedPartnerIds: initialGarment.garmentCompatibility?.avoidedPartnerIds || [],
        allowDespiteGeneralRule: Boolean(initialGarment.garmentCompatibility?.allowDespiteGeneralRule),
        restrictionsNote: initialGarment.garmentCompatibility?.restrictionsNote || '',
      });
      setPrefPartnerColorInput('');
      setAvoidPartnerColorInput('');
      setPartnerSearchQuery('');
      setShowAdvancedTraitsSheet(false);
    } else if (prefillGarment) {
      const targetCat: CategoryKey = prefillGarment.category || 'tops';
      const targetSub: SubcategoryKey = prefillGarment.subcategory || 'shirt';
      const inferredDefaults = inferDefaultsFromPieceType(targetCat, targetSub);
      const parsedStyles = prefillGarment.style
        ? normalizeStylesList(prefillGarment.style)
        : [];
      setName(prefillGarment.name || '');
      setCategory(targetCat);
      setSubcategory(targetSub);
      setPrimaryColor(prefillGarment.primaryColor || '');
      setSecondaryColorsInput((prefillGarment.secondaryColors || []).join(', '));
      setPattern(prefillGarment.pattern || 'Llis');
      setMaterial(prefillGarment.material || '');
      setSelectedStyles(parsedStyles.length > 0 ? parsedStyles : inferredDefaults.styles);
      setSeason(
        prefillGarment.season && prefillGarment.season.length > 0
          ? normalizeSeasonsForUi<Season>(prefillGarment.season)
          : inferredDefaults.season
      );
      setOccasions(
        prefillGarment.occasions
          ? normalizeOccasionsList(prefillGarment.occasions)
          : []
      );
      setFormality(normalizeFormalityLevels(prefillGarment.formality));
      setStatus(prefillGarment.status || 'owned');
      setCondition('Excelente');
      setBrand(prefillGarment.brand || '');
      setPrice('');
      setAcquisitionDate('');
      setNotes(prefillGarment.notes || '');
      setTagsInput((prefillGarment.tags || []).join(', '));
      setImageUrl('');
      setOriginalImageUrl('');
      setObjectiveTraits(prefillGarment.objectiveTraits || {});
      setPersonalPreference({ scale: 'unknown', note: '' });
      setGarmentCompat({
        preferredPartnerColors: [],
        avoidedPartnerColors: [],
        compatibleCategories: [],
        incompatibleCategories: [],
        preferredPartnerIds: [],
        avoidedPartnerIds: [],
        allowDespiteGeneralRule: false,
        restrictionsNote: '',
      });
      setPrefPartnerColorInput('');
      setAvoidPartnerColorInput('');
      setPartnerSearchQuery('');
      setShowAdvancedTraitsSheet(false);
    } else {
      const initialDefaults = inferDefaultsFromPieceType('tops', 'shirt');
      setName('');
      setCategory('tops');
      setSubcategory('shirt');
      setPrimaryColor('');
      setSecondaryColorsInput('');
      setPattern('Llis');
      setMaterial('');
      setSelectedStyles(initialDefaults.styles);
      setSeason(initialDefaults.season);
      setOccasions([]);
      setFormality([]);
      setStatus('owned');
      setCondition('Excelente');
      setBrand('');
      setPrice('');
      setAcquisitionDate('');
      setNotes('');
      setTagsInput('');
      setImageUrl('');
      setOriginalImageUrl('');
      setObjectiveTraits({});
      setPersonalPreference({ scale: 'unknown', note: '' });
      setGarmentCompat({
        preferredPartnerColors: [],
        avoidedPartnerColors: [],
        compatibleCategories: [],
        incompatibleCategories: [],
        preferredPartnerIds: [],
        avoidedPartnerIds: [],
        allowDespiteGeneralRule: false,
        restrictionsNote: '',
      });
      setPrefPartnerColorInput('');
      setAvoidPartnerColorInput('');
      setPartnerSearchQuery('');
      setShowAdvancedTraitsSheet(false);
    }
  }, [initialGarment, prefillGarment, isOpen]);

  const potentialDuplicate = useMemo(() => {
    if (!primaryColor.trim()) return null;
    const normColor = primaryColor.trim().toLowerCase();
    return existingGarments.find(
      (g) =>
        g.id !== initialGarment?.id &&
        g.status !== 'discarded' &&
        g.status !== 'archived' &&
        g.category === category &&
        g.subcategory === subcategory &&
        g.primaryColor.trim().toLowerCase() === normColor
    );
  }, [existingGarments, initialGarment?.id, category, subcategory, primaryColor]);

  const availableStyleOptions = useMemo(
    () => getAllAvailableStyles(storage.getPreferences(), existingGarments),
    [existingGarments, isOpen]
  );

  if (!isOpen) return null;

  const markTouched = (field: string) => {
    touchedRef.current.add(field);
  };

  const readFileDataUrl = (
    file: File
  ): Promise<{ dataUrl: string; mimeType: string; fileName: string } | null> =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result) {
          const rawDataUrl = event.target.result as string;
          const compressed = await compressUploadedImage(rawDataUrl, 960, 0.82);
          resolve({
            dataUrl: compressed,
            mimeType: compressed.startsWith('data:image/jpeg')
              ? 'image/jpeg'
              : file.type || 'image/jpeg',
            fileName: file.name,
          });
        } else {
          resolve(null);
        }
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });

  const applyDetectedItemToForm = async (
    item: any,
    sourceDataUrl: string,
    forceOverwrite = false
  ) => {
    const inferred = inferGarmentFromName(item.name || '');

    if (forceOverwrite || !touchedRef.current.has('name')) {
      if (item.name) {
        setName(item.name);
      }
    }

    const nextCategory = (item.category || inferred.category) as CategoryKey | undefined;
    const nextSubcategory = (item.subcategory || inferred.subcategory) as SubcategoryKey | undefined;
    let resolvedCat = category;
    let resolvedSub = subcategory;
    if (nextCategory && CATEGORY_SUBCATEGORIES[nextCategory]) {
      resolvedCat = nextCategory;
      resolvedSub =
        nextSubcategory &&
        (CATEGORY_SUBCATEGORIES[nextCategory].includes(nextSubcategory) ||
          nextSubcategory === 'shirt_blouse')
          ? nextSubcategory
          : CATEGORY_SUBCATEGORIES[nextCategory][0];
      if (forceOverwrite || !touchedRef.current.has('category')) {
        setCategory(resolvedCat);
        setSubcategory(resolvedSub);
      }
    }

    const detectedColor = item.primaryColor || inferred.primaryColor;
    if (detectedColor && (forceOverwrite || !touchedRef.current.has('primaryColor'))) {
      setPrimaryColor(detectedColor);
    }

    if (
      Array.isArray(item.secondaryColors) &&
      item.secondaryColors.length > 0 &&
      (forceOverwrite || !touchedRef.current.has('secondaryColors'))
    ) {
      setSecondaryColorsInput(item.secondaryColors.join(', '));
    }

    const detectedPattern = item.pattern || inferred.pattern;
    if (detectedPattern && (forceOverwrite || !touchedRef.current.has('pattern'))) {
      setPattern(detectedPattern);
    }

    const detectedMaterial =
      item.materialApparent && item.materialApparent !== 'No identificable'
        ? item.materialApparent
        : inferred.material;
    if (detectedMaterial && (forceOverwrite || !touchedRef.current.has('material'))) {
      setMaterial(detectedMaterial);
    }

    if (item.visibleBrand && (forceOverwrite || !touchedRef.current.has('brand'))) {
      setBrand(item.visibleBrand);
    }

    const combined = inferGarmentFields({
      name: item.name || '',
      category: resolvedCat,
      subcategory: resolvedSub,
      material: detectedMaterial || '',
    });

    const aiStyles = normalizeStylesList(item.style);
    const mergedStyles = aiStyles.length > 0 ? aiStyles : combined.styles;
    if (mergedStyles.length > 0 && (forceOverwrite || !touchedRef.current.has('styles'))) {
      setSelectedStyles(mergedStyles);
    }

    const aiSeasons =
      Array.isArray(item.seasonRecommended) && item.seasonRecommended.length > 0
        ? mapSeasonsFromAi(item.seasonRecommended)
        : combined.season;
    if (aiSeasons && aiSeasons.length > 0 && (forceOverwrite || !touchedRef.current.has('season'))) {
      setSeason(aiSeasons);
    }

    const aiOccasions = normalizeOccasionsList(item.occasions);
    if (aiOccasions.length > 0 && (forceOverwrite || !touchedRef.current.has('occasions'))) {
      setOccasions(aiOccasions);
    }

    const aiFormalities = normalizeFormalityLevels(item.formality);
    if (aiFormalities.length > 0 && (forceOverwrite || !touchedRef.current.has('formality'))) {
      setFormality(aiFormalities);
    }

    if (item.stylingTips && (forceOverwrite || !touchedRef.current.has('notes'))) {
      setNotes(item.stylingTips);
    }

    if (item.objectiveTraits && (forceOverwrite || !touchedRef.current.has('objectiveTraits'))) {
      setObjectiveTraits(item.objectiveTraits);
    }

    if (Array.isArray(item.boundingBox) && item.boundingBox.length === 4) {
      const cropped = await cropImageByBoundingBox(sourceDataUrl, item.boundingBox);
      setImageUrl(cropped);
    }
  };

  const detectDetailsFromImage = async (
    dataUrl: string,
    mimeType: string,
    forceOverwrite = false
  ) => {
    setIsDetectingPhoto(true);
    setPrefillNotice(null);

    try {
      const lightweightInventory = existingGarments.slice(0, 80).map((g) => ({
        id: g.id,
        name: g.name,
        category: g.category,
        subcategory: g.subcategory,
        primaryColor: g.primaryColor,
      }));
      const response = await fetch('/api/gemini/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType,
          existingInventory: lightweightInventory,
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;
      if (!response.ok || !data || !Array.isArray(data.items) || data.items.length === 0) {
        return;
      }

      setDetectedPhotoItems(data.items);
      setSelectedDetectedIdx(0);
      await applyDetectedItemToForm(data.items[0], dataUrl, forceOverwrite);

      setPrefillNotice(
        data.items.length > 1
          ? `S'han detectat ${data.items.length} peces a la foto. S'ha preomplert i retallat la primera; pots triar-ne una altra a sota.`
          : 'Fitxa preomplerta automàticament amb la informació detectada a la imatge.'
      );
    } catch {
      // Silent graceful fallback
    } finally {
      setIsDetectingPhoto(false);
    }
  };

  const analyzeBatchDrafts = async (draftsToAnalyze: BatchGarmentDraft[]) => {
    if (draftsToAnalyze.length === 0) return;
    setBatchDetectProgress({ current: 0, total: draftsToAnalyze.length });

    for (let i = 0; i < draftsToAnalyze.length; i++) {
      const target = draftsToAnalyze[i];
      setBatchDetectProgress({ current: i + 1, total: draftsToAnalyze.length });

      try {
        const lightweightInventory = existingGarments.slice(0, 80).map((g) => ({
          id: g.id,
          name: g.name,
          category: g.category,
          subcategory: g.subcategory,
          primaryColor: g.primaryColor,
        }));
        const response = await fetch('/api/gemini/analyze-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: target.originalImageUrl,
            mimeType: target.mimeType,
            existingInventory: lightweightInventory,
            language: 'ca',
          }),
        });

        const contentType = response.headers.get('content-type') || '';
        const data = contentType.includes('application/json') ? await response.json() : null;
        if (!response.ok || !data || !Array.isArray(data.items) || data.items.length === 0) {
          setBatchDrafts((prev) =>
            prev.map((d) => (d.tempId === target.tempId ? { ...d, isDetecting: false } : d))
          );
          continue;
        }

        const primaryItem = data.items[0];
        const inferred = inferGarmentFromName(primaryItem.name || '');
        const cropped = Array.isArray(primaryItem.boundingBox)
          ? await cropImageByBoundingBox(target.originalImageUrl, primaryItem.boundingBox)
          : target.originalImageUrl;

        const nextCat = (primaryItem.category || inferred.category || target.category) as CategoryKey;
        const safeCat: CategoryKey = CATEGORY_SUBCATEGORIES[nextCat] ? nextCat : target.category;
        const subList = CATEGORY_SUBCATEGORIES[safeCat];
        const rawSub = (primaryItem.subcategory || inferred.subcategory || subList[0]) as SubcategoryKey;
        const safeSub: SubcategoryKey =
          subList.includes(rawSub) || rawSub === 'shirt_blouse' ? rawSub : subList[0];

        const detectedMat =
          primaryItem.materialApparent &&
          primaryItem.materialApparent.toLowerCase() !== 'no identificable'
            ? primaryItem.materialApparent
            : inferred.material || '';

        const combined = inferGarmentFields({
          name: primaryItem.name || '',
          category: safeCat,
          subcategory: safeSub,
          material: detectedMat,
        });

        const aiStyles = normalizeStylesList(primaryItem.style);
        const mergedStyles = aiStyles.length > 0 ? aiStyles : combined.styles;

        const aiSeasons =
          Array.isArray(primaryItem.seasonRecommended) && primaryItem.seasonRecommended.length > 0
            ? mapSeasonsFromAi(primaryItem.seasonRecommended)
            : combined.season;

        setBatchDrafts((prev) =>
          prev.map((d) => {
            if (d.tempId !== target.tempId) return d;
            const touched = new Set(d.touchedFields);
            return {
              ...d,
              imageUrl: cropped,
              name: !touched.has('name') && primaryItem.name ? primaryItem.name : d.name,
              category: !touched.has('category') ? safeCat : d.category,
              subcategory: !touched.has('category') ? safeSub : d.subcategory,
              primaryColor:
                !touched.has('primaryColor') && (primaryItem.primaryColor || inferred.primaryColor)
                  ? primaryItem.primaryColor || inferred.primaryColor || d.primaryColor
                  : d.primaryColor,
              secondaryColors: primaryItem.secondaryColors || d.secondaryColors,
              pattern: primaryItem.pattern || inferred.pattern || d.pattern,
              material: !touched.has('material') && detectedMat ? detectedMat : d.material,
              brand: !touched.has('brand') && primaryItem.visibleBrand ? primaryItem.visibleBrand : d.brand,
              styles: !touched.has('styles') ? mergedStyles : d.styles,
              season: !touched.has('season') ? aiSeasons : d.season,
              occasions:
                !touched.has('occasions') && normalizeOccasionsList(primaryItem.occasions).length > 0
                  ? normalizeOccasionsList(primaryItem.occasions)
                  : d.occasions,
              formality: (() => {
                if (touched.has('formality')) return d.formality;
                const aiF = normalizeFormalityLevels(primaryItem.formality);
                return aiF.length > 0 ? aiF : d.formality;
              })(),
              notes: !touched.has('notes') && primaryItem.stylingTips ? primaryItem.stylingTips : d.notes,
              objectiveTraits: primaryItem.objectiveTraits || d.objectiveTraits,
              isDetecting: false,
              aiDetected: true,
              extraDetectedItems: data.items.length > 1 ? data.items : undefined,
            };
          })
        );
      } catch {
        setBatchDrafts((prev) =>
          prev.map((d) => (d.tempId === target.tempId ? { ...d, isDetecting: false } : d))
        );
      }
    }

    setBatchDetectProgress(null);
  };

  const buildDraftFromFile = (loaded: {
    dataUrl: string;
    mimeType: string;
    fileName: string;
  }): BatchGarmentDraft => {
    const cleanName = extractDescriptiveNameFromFilename(loaded.fileName);
    const inferred = inferGarmentFromName(cleanName);
    const cat = inferred.category || 'tops';
    const sub = inferred.subcategory || CATEGORY_SUBCATEGORIES[cat][0];
    const combined = inferGarmentFields({
      name: cleanName,
      category: cat,
      subcategory: sub,
      material: inferred.material,
    });
    return {
      tempId: `draft_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      imageUrl: loaded.dataUrl,
      originalImageUrl: loaded.dataUrl,
      mimeType: loaded.mimeType,
      name: cleanName,
      category: cat,
      subcategory: sub,
      primaryColor: inferred.primaryColor || '',
      secondaryColors: [],
      pattern: inferred.pattern || 'Llis',
      material: inferred.material || '',
      styles: combined.styles,
      season: combined.season,
      occasions: [],
      formality: [],
      status: 'owned',
      condition: 'Excelente',
      brand: '',
      price: '',
      notes: '',
      isDetecting: true,
      aiDetected: false,
      touchedFields: [],
    };
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    const loadedFiles = (await Promise.all(files.map(readFileDataUrl))).filter(Boolean) as {
      dataUrl: string;
      mimeType: string;
      fileName: string;
    }[];
    e.target.value = '';

    if (loadedFiles.length === 0) return;

    // If editing an existing garment, only replace its single photo
    if (initialGarment) {
      setImageUrl(loadedFiles[0].dataUrl);
      setOriginalImageUrl(loadedFiles[0].dataUrl);
      setFormError(null);
      return;
    }

    // Already in batch mode -> append all newly selected files as drafts
    if (batchDrafts.length > 0) {
      const newDrafts = loadedFiles.map(buildDraftFromFile);
      setBatchDrafts((prev) => [...prev, ...newDrafts]);
      setFormError(null);
      void analyzeBatchDrafts(newDrafts);
      return;
    }

    // Adding more files when 1 photo was already in the single form -> convert single + new files into batch mode
    if (loadedFiles.length === 1 && imageUrl) {
      const existingAsDraft: BatchGarmentDraft = {
        tempId: `draft_existing_${Date.now()}`,
        imageUrl,
        originalImageUrl: originalImageUrl || imageUrl,
        mimeType: 'image/jpeg',
        name,
        category,
        subcategory,
        primaryColor,
        secondaryColors: secondaryColorsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        pattern,
        material,
        styles: selectedStyles,
        season,
        occasions,
        formality,
        status,
        condition,
        brand,
        price,
        notes,
        isDetecting: false,
        aiDetected: true,
        touchedFields: Array.from(touchedRef.current),
      };
      const addedDrafts = loadedFiles.map(buildDraftFromFile);
      setBatchDrafts([existingAsDraft, ...addedDrafts]);
      setFormError(null);
      void analyzeBatchDrafts(addedDrafts);
      return;
    }

    // User selected multiple files at once -> launch multi-garment batch mode
    if (loadedFiles.length > 1) {
      const newDrafts = loadedFiles.map(buildDraftFromFile);
      setBatchDrafts(newDrafts);
      setFormError(null);
      void analyzeBatchDrafts(newDrafts);
      return;
    }

    // Single new photo -> stay in single-garment sheet and auto-prefill
    const single = loadedFiles[0];
    setImageUrl(single.dataUrl);
    setOriginalImageUrl(single.dataUrl);
    setFormError(null);
    const descriptive = extractDescriptiveNameFromFilename(single.fileName);
    if (descriptive && !name.trim()) {
      handleNameChange(descriptive);
    }
    void detectDetailsFromImage(single.dataUrl, single.mimeType, false);
  };

  const handleNameChange = (newName: string) => {
    setName(newName);
    markTouched('name');

    if (initialGarment) return;

    const inferred = inferGarmentFromName(newName);
    let appliedAny = false;

    const nextCat =
      inferred.category && !touchedRef.current.has('category') ? inferred.category : category;
    const nextSub =
      inferred.subcategory && !touchedRef.current.has('category')
        ? inferred.subcategory
        : subcategory;
    const nextMat =
      inferred.material && !touchedRef.current.has('material') ? inferred.material : material;

    if (inferred.category && inferred.subcategory && !touchedRef.current.has('category')) {
      setCategory(inferred.category);
      setSubcategory(inferred.subcategory);
      appliedAny = true;
    }
    if (inferred.primaryColor && !touchedRef.current.has('primaryColor')) {
      setPrimaryColor(inferred.primaryColor);
      appliedAny = true;
    }
    if (inferred.material && !touchedRef.current.has('material')) {
      setMaterial(inferred.material);
      appliedAny = true;
    }
    if (inferred.pattern && !touchedRef.current.has('pattern')) {
      setPattern(inferred.pattern);
      appliedAny = true;
    }

    const combined = inferGarmentFields({
      name: newName,
      category: nextCat,
      subcategory: nextSub,
      material: nextMat,
    });

    if (!touchedRef.current.has('styles') && combined.styles.length > 0) {
      setSelectedStyles(combined.styles);
      if (inferred.styles?.length || inferred.subcategory) appliedAny = true;
    }
    if (!touchedRef.current.has('season') && combined.season.length > 0) {
      setSeason(combined.season);
      if (inferred.season?.length || inferred.subcategory) appliedAny = true;
    }

    if (appliedAny && !isDetectingPhoto) {
      setPrefillNotice('Fitxa preomplerta automàticament a partir del nom i tipus de peça.');
    }
  };

  const applyPieceTypeAutoDetection = (nextCat: CategoryKey, nextSub: SubcategoryKey) => {
    if (initialGarment) return;
    const combined = inferGarmentFields({
      name,
      category: nextCat,
      subcategory: nextSub,
      material,
    });
    if (!touchedRef.current.has('styles')) {
      setSelectedStyles(combined.styles);
    }
    if (!touchedRef.current.has('season')) {
      setSeason(combined.season);
    }
  };

  const handleCategoryChange = (newCat: CategoryKey) => {
    markTouched('category');
    setCategory(newCat);
    const subcats = CATEGORY_SUBCATEGORIES[newCat];
    const nextSub = subcats && subcats.length > 0 ? subcats[0] : subcategory;
    if (subcats && subcats.length > 0) {
      setSubcategory(nextSub);
    }
    applyPieceTypeAutoDetection(newCat, nextSub);
  };

  const handleSubcategoryChange = (newSub: SubcategoryKey) => {
    markTouched('category');
    setSubcategory(newSub);
    applyPieceTypeAutoDetection(category, newSub);
  };

  const handleMaterialChange = (newMat: string) => {
    markTouched('material');
    setMaterial(newMat);
    if (!initialGarment && !touchedRef.current.has('season')) {
      const combined = inferGarmentFields({
        name,
        category,
        subcategory,
        material: newMat,
      });
      if (combined.materialSeason) {
        setSeason(combined.materialSeason);
      }
    }
  };

  const toggleStyle = (styleValue: string) => {
    markTouched('styles');
    setSelectedStyles((prev) => {
      const exists = prev.some((s) => s.toLowerCase() === styleValue.toLowerCase());
      if (exists) {
        return prev.filter((s) => s.toLowerCase() !== styleValue.toLowerCase());
      }
      return [...prev, styleValue];
    });
  };

  const handleAddCustomStyle = () => {
    const entries = customStyleInput
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    markTouched('styles');
    setSelectedStyles((prev) => {
      const next = [...prev];
      for (const entry of entries) {
        if (!next.some((s) => s.toLowerCase() === entry.toLowerCase())) {
          next.push(entry);
        }
      }
      return next;
    });
    setCustomStyleInput('');
  };

  const toggleSeason = (s: Season) => {
    markTouched('season');
    if (season.includes(s)) {
      if (season.length > 1) {
        setSeason(season.filter((item) => item !== s));
      }
    } else {
      setSeason([...season, s]);
    }
  };

  const toggleOccasion = (occ: OccasionKey) => {
    markTouched('occasions');
    setOccasions((prev) =>
      prev.includes(occ) ? prev.filter((item) => item !== occ) : [...prev, occ]
    );
  };

  const toggleFormality = (level: FormalityLevel) => {
    markTouched('formality');
    setFormality((prev) =>
      prev.includes(level) ? prev.filter((item) => item !== level) : [...prev, level]
    );
  };

  // Batch draft helpers
  const updateBatchDraft = (
    tempId: string,
    updater: (draft: BatchGarmentDraft) => BatchGarmentDraft
  ) => {
    setBatchDrafts((prev) => prev.map((d) => (d.tempId === tempId ? updater(d) : d)));
  };

  const handleBatchDraftNameChange = (tempId: string, newName: string) => {
    updateBatchDraft(tempId, (d) => {
      const touched = new Set(d.touchedFields);
      touched.add('name');
      const inferred = inferGarmentFromName(newName);
      const nextCat = !touched.has('category') && inferred.category ? inferred.category : d.category;
      const nextSub =
        !touched.has('category') && inferred.subcategory ? inferred.subcategory : d.subcategory;
      const nextMat = !touched.has('material') && inferred.material ? inferred.material : d.material;
      const combined = inferGarmentFields({
        name: newName,
        category: nextCat,
        subcategory: nextSub,
        material: nextMat,
      });
      return {
        ...d,
        name: newName,
        touchedFields: Array.from(touched),
        category: nextCat,
        subcategory: nextSub,
        primaryColor:
          !touched.has('primaryColor') && inferred.primaryColor
            ? inferred.primaryColor
            : d.primaryColor,
        material: nextMat,
        pattern: inferred.pattern || d.pattern,
        styles: !touched.has('styles') ? combined.styles : d.styles,
        season: !touched.has('season') ? combined.season : d.season,
      };
    });
  };

  const handleSplitBatchDraftPieces = async (draft: BatchGarmentDraft) => {
    if (!draft.extraDetectedItems || draft.extraDetectedItems.length <= 1) return;
    const expanded: BatchGarmentDraft[] = await Promise.all(
      draft.extraDetectedItems.map(async (item: any, idx: number) => {
        const inferred = inferGarmentFromName(item.name || '');
        const cropped = Array.isArray(item.boundingBox)
          ? await cropImageByBoundingBox(draft.originalImageUrl, item.boundingBox)
          : draft.originalImageUrl;
        const nextCat = (item.category || inferred.category || 'tops') as CategoryKey;
        const safeCat: CategoryKey = CATEGORY_SUBCATEGORIES[nextCat] ? nextCat : 'tops';
        const subList = CATEGORY_SUBCATEGORIES[safeCat];
        const rawSub = (item.subcategory || inferred.subcategory || subList[0]) as SubcategoryKey;
        const safeSub: SubcategoryKey =
          subList.includes(rawSub) || rawSub === 'shirt_blouse' ? rawSub : subList[0];
        const detMat =
          item.materialApparent && item.materialApparent.toLowerCase() !== 'no identificable'
            ? item.materialApparent
            : inferred.material || '';
        const combined = inferGarmentFields({
          name: item.name || '',
          category: safeCat,
          subcategory: safeSub,
          material: detMat,
        });
        const aiStyles = normalizeStylesList(item.style);

        return {
          tempId: `split_${draft.tempId}_${idx}_${Date.now()}`,
          imageUrl: cropped,
          originalImageUrl: draft.originalImageUrl,
          mimeType: draft.mimeType,
          name: item.name || '',
          category: safeCat,
          subcategory: safeSub,
          primaryColor: item.primaryColor || inferred.primaryColor || 'Neutre',
          secondaryColors: item.secondaryColors || [],
          pattern: item.pattern || inferred.pattern || 'Llis',
          material: detMat,
          styles: aiStyles.length > 0 ? aiStyles : combined.styles,
          season:
            Array.isArray(item.seasonRecommended) && item.seasonRecommended.length > 0
              ? mapSeasonsFromAi(item.seasonRecommended)
              : combined.season,
          occasions: normalizeOccasionsList(item.occasions),
          formality: normalizeFormalityLevels(item.formality),
          status: draft.status,
          condition: draft.condition,
          brand: item.visibleBrand || '',
          price: '',
          notes: item.stylingTips || '',
          isDetecting: false,
          aiDetected: true,
          touchedFields: [],
        } as BatchGarmentDraft;
      })
    );

    setBatchDrafts((prev) => {
      const idx = prev.findIndex((d) => d.tempId === draft.tempId);
      if (idx === -1) return prev;
      const next = [...prev];
      next.splice(idx, 1, ...expanded);
      return next;
    });
  };

  const showBatchError = (message: string) => {
    setFormError(message);
    batchFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const showSingleError = (message: string) => {
    setFormError(message);
    singleFormRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (batchDrafts.length === 0) {
      onClose();
      return;
    }

    const missingName = batchDrafts.some((d) => !d.name.trim());
    if (missingName) {
      showBatchError('Introdueix un nom per a totes les peces seleccionades abans de guardar.');
      return;
    }

    const missingStyle = batchDrafts.some((d) => d.styles.length === 0);
    if (missingStyle) {
      showBatchError('Selecciona almenys un estil per a totes les peces abans de guardar.');
      return;
    }

    const now = new Date().toISOString();
    const newGarments: Garment[] = batchDrafts.map((d, idx) => ({
      id: `garment_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
      name: d.name.trim(),
      category: d.category,
      subcategory: d.subcategory,
      primaryColor: d.primaryColor.trim() || 'Neutre',
      secondaryColors: d.secondaryColors,
      pattern: d.pattern.trim() || 'Llis',
      material: d.material.trim(),
      style: [...d.styles],
      season:
        d.season.length > 0
          ? normalizeSeasonsForUi<Season>(d.season)
          : ['primavera', 'estiu', 'tardor', 'hivern'],
      occasions: d.occasions.length > 0 ? d.occasions : undefined,
      formality: d.formality.length > 0 ? d.formality : undefined,
      status: d.status,
      condition: d.condition.trim() || undefined,
      brand: d.brand.trim() || undefined,
      price: d.price.trim() ? parseFloat(d.price) : undefined,
      notes: d.notes.trim() || undefined,
      tags: [d.subcategory],
      imageUrl: d.imageUrl,
      wearCount: 0,
      createdAt: now,
      updatedAt: now,
      ...(d.objectiveTraits ? { objectiveTraits: d.objectiveTraits } : {}),
    }));

    try {
      if (onSaveBatch) {
        onSaveBatch(newGarments);
      } else {
        newGarments.forEach((g) => onSave(g));
      }
      onClose();
    } catch (err: any) {
      showBatchError(err?.message || 'No s’han pogut guardar les peces.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showSingleError('Introdueix el nom de la peça abans de guardar.');
      return;
    }
    if (!imageUrl.trim()) {
      showSingleError(t.inventory.photoRequiredAlert);
      return;
    }

    const parsedPrice = price.trim() ? parseFloat(price) : undefined;
    const secondaryColors = secondaryColorsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const tags = tagsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const pendingCustomStyles = customStyleInput
      .split(/[,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const finalStyles = [...selectedStyles];
    for (const customEntry of pendingCustomStyles) {
      if (!finalStyles.some((s) => s.toLowerCase() === customEntry.toLowerCase())) {
        finalStyles.push(customEntry);
      }
    }
    if (finalStyles.length === 0) {
      showSingleError('Selecciona almenys un estil per a la peça.');
      return;
    }

    const cleanObjectiveTraits: GarmentObjectiveTraits = {
      ...(objectiveTraits.colorTemperature ? { colorTemperature: objectiveTraits.colorTemperature } : {}),
      ...(objectiveTraits.undertone ? { undertone: objectiveTraits.undertone } : {}),
      ...(objectiveTraits.luminosity ? { luminosity: objectiveTraits.luminosity } : {}),
      ...(objectiveTraits.saturation ? { saturation: objectiveTraits.saturation } : {}),
      ...(objectiveTraits.silhouette ? { silhouette: objectiveTraits.silhouette } : {}),
      ...(objectiveTraits.volumeProportion ? { volumeProportion: objectiveTraits.volumeProportion } : {}),
      ...(objectiveTraits.structureLevel ? { structureLevel: objectiveTraits.structureLevel } : {}),
      ...(objectiveTraits.garmentWeight ? { garmentWeight: objectiveTraits.garmentWeight } : {}),
      ...(objectiveTraits.primaryLayerRole ? { primaryLayerRole: objectiveTraits.primaryLayerRole } : {}),
      ...(objectiveTraits.alternativeLayerRoles?.length
        ? { alternativeLayerRoles: objectiveTraits.alternativeLayerRoles }
        : {}),
    };

    const hasObjectiveTraits = Object.keys(cleanObjectiveTraits).length > 0;
    const hasPersonalPref =
      (personalPreference.scale && personalPreference.scale !== 'unknown') ||
      Boolean(personalPreference.note?.trim());

    const cleanCompat: GarmentCompatibilitySettings = {
      ...(garmentCompat.preferredPartnerColors?.length
        ? { preferredPartnerColors: garmentCompat.preferredPartnerColors }
        : {}),
      ...(garmentCompat.avoidedPartnerColors?.length
        ? { avoidedPartnerColors: garmentCompat.avoidedPartnerColors }
        : {}),
      ...(garmentCompat.compatibleCategories?.length
        ? { compatibleCategories: garmentCompat.compatibleCategories }
        : {}),
      ...(garmentCompat.incompatibleCategories?.length
        ? { incompatibleCategories: garmentCompat.incompatibleCategories }
        : {}),
      ...(garmentCompat.preferredPartnerIds?.length
        ? { preferredPartnerIds: garmentCompat.preferredPartnerIds }
        : {}),
      ...(garmentCompat.avoidedPartnerIds?.length
        ? { avoidedPartnerIds: garmentCompat.avoidedPartnerIds }
        : {}),
      ...(garmentCompat.allowDespiteGeneralRule ? { allowDespiteGeneralRule: true } : {}),
      ...(garmentCompat.restrictionsNote?.trim()
        ? { restrictionsNote: garmentCompat.restrictionsNote.trim().slice(0, 500) }
        : {}),
    };
    const hasCompat = Object.keys(cleanCompat).length > 0;

    const garmentData: Garment = {
      id:
        initialGarment?.id ||
        `garment_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: name.trim(),
      category,
      subcategory,
      primaryColor: primaryColor.trim() || 'Neutre',
      secondaryColors,
      pattern: pattern.trim(),
      material: material.trim(),
      style: finalStyles,
      season,
      occasions: occasions.length > 0 ? occasions : undefined,
      formality: formality.length > 0 ? formality : undefined,
      status,
      condition: condition.trim() || undefined,
      brand: brand.trim() || undefined,
      price: Number.isFinite(parsedPrice) ? parsedPrice : undefined,
      acquisitionDate: acquisitionDate.trim() || undefined,
      notes: notes.trim() || undefined,
      tags,
      imageUrl: imageUrl.trim(),
      wearCount: initialGarment?.wearCount || 0,
      lastWornDate: initialGarment?.lastWornDate,
      createdAt: initialGarment?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      ...(hasObjectiveTraits ? { objectiveTraits: cleanObjectiveTraits } : {}),
      ...(hasPersonalPref
        ? {
            personalPreference: {
              ...(personalPreference.scale ? { scale: personalPreference.scale } : {}),
              ...(personalPreference.note?.trim()
                ? { note: personalPreference.note.trim().slice(0, 500) }
                : {}),
              updatedAt: new Date().toISOString(),
            },
          }
        : {}),
      ...(hasCompat ? { garmentCompatibility: cleanCompat } : {}),
    };

    try {
      onSave(garmentData);
      onClose();
    } catch (err: any) {
      showSingleError(err?.message || 'No s’ha pogut guardar la peça.');
    }
  };

  const availableSubcats = CATEGORY_SUBCATEGORIES[category] || [];
  const subcatOptions =
    subcategory && !availableSubcats.includes(subcategory)
      ? [subcategory, ...availableSubcats]
      : availableSubcats;

  const customSelectedStyles = selectedStyles.filter(
    (s) => !availableStyleOptions.some((opt) => opt.value.toLowerCase() === s.toLowerCase())
  );

  const isBatchMode = !initialGarment && batchDrafts.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-xs overflow-y-auto">
      <div
        className={`relative w-full ${
          isBatchMode ? 'max-w-4xl' : 'max-w-3xl'
        } bg-[#FAF8F5] rounded-2xl border border-[#E4DDD2] shadow-xl overflow-hidden my-auto max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E4DDD2] bg-[#F4EFE8]">
          <div className="min-w-0">
            <h3 className="font-editorial text-2xl font-normal text-[#1E1D1B] truncate">
              {isBatchMode
                ? `Alta múltiple de peces (${batchDrafts.length})`
                : initialGarment
                ? t.inventory.modalEdit
                : t.inventory.modalNew}
            </h3>
            <p className="text-xs text-[#787067] break-words">
              {isBatchMode
                ? 'Revisa i completa les fitxes preomplertes abans de guardar totes les peces alhora.'
                : `${t.categories[category]} · ${t.subcategories[subcategory] || subcategory}`}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tancar"
            className="p-1.5 shrink-0 text-[#736B63] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {isBatchMode ? (
          <form
            ref={batchFormRef}
            noValidate
            onSubmit={handleSaveBatchSubmit}
            className="flex-1 overflow-y-auto p-6 space-y-5"
          >
            {formError && (
              <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-words">{formError}</span>
              </div>
            )}

            {batchDetectProgress && (
              <div className="p-3 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs text-[#595148] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#78634B] animate-pulse shrink-0" />
                <span className="break-words">
                  Analitzant i preomplint imatge {batchDetectProgress.current} de{' '}
                  {batchDetectProgress.total}...
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-[#E6DFD3]">
              <span className="text-xs text-[#6B6258]">
                {batchDrafts.length}{' '}
                {batchDrafts.length === 1 ? 'peça preparada' : 'peces preparades'}
              </span>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer">
                <Plus className="w-3.5 h-3.5" />
                <span>Afegir més imatges</span>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={handleImageUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-4">
              {batchDrafts.map((draft, idx) => {
                const subcats = CATEGORY_SUBCATEGORIES[draft.category] || [];
                const subOptions =
                  draft.subcategory && !subcats.includes(draft.subcategory)
                    ? [draft.subcategory, ...subcats]
                    : subcats;
                return (
                  <div
                    key={draft.tempId}
                    className="p-4 rounded-xl bg-[#F4EFE8]/70 border border-[#E4DDD2] space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6DFD3]">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-xs font-semibold text-[#1E1D1B]">
                          #{idx + 1}
                        </span>
                        {draft.isDetecting && (
                          <span className="text-[11px] text-[#78634B] flex items-center gap-1">
                            <Sparkles className="w-3 h-3 animate-pulse" />
                            Detectant...
                          </span>
                        )}
                        {draft.extraDetectedItems && draft.extraDetectedItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => void handleSplitBatchDraftPieces(draft)}
                            className="text-[11px] px-2 py-0.5 rounded bg-[#EAE2D6] text-[#595148] hover:text-[#1E1D1B] cursor-pointer"
                          >
                            Separar {draft.extraDetectedItems.length} peces detectades
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setBatchDrafts((prev) => prev.filter((d) => d.tempId !== draft.tempId))
                        }
                        className="p-1.5 text-[#7D746A] hover:text-[#9C3B2E] hover:bg-[#FBEBE8] rounded-md cursor-pointer"
                        title={t.inventory.delete}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 items-start">
                      <div className="space-y-1.5 shrink-0">
                        <div className="relative w-24 h-32 rounded-lg overflow-hidden bg-[#EFEAE2] border border-[#DFD6C9] group">
                          <img
                            src={draft.imageUrl}
                            alt={draft.name || `Peça ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <label className="absolute inset-0 bg-black/45 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-medium text-center px-1 cursor-pointer transition-opacity">
                            {t.inventory.changePhoto}
                            <input
                              type="file"
                              accept="image/*"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                const loaded = await readFileDataUrl(file);
                                if (!loaded) return;
                                updateBatchDraft(draft.tempId, (d) => ({
                                  ...d,
                                  imageUrl: loaded.dataUrl,
                                  originalImageUrl: loaded.dataUrl,
                                  mimeType: loaded.mimeType,
                                }));
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>

                        {draft.originalImageUrl && draft.imageUrl !== draft.originalImageUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              updateBatchDraft(draft.tempId, (d) => ({
                                ...d,
                                imageUrl: d.originalImageUrl,
                              }))
                            }
                            className="w-full flex items-center justify-center gap-1 py-1 text-[10px] text-[#59524A] hover:text-[#1E1D1B] bg-[#FAF8F5] border border-[#DFD6C9] rounded cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Original</span>
                          </button>
                        )}
                      </div>

                      <div className="flex-1 w-full min-w-0 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="min-w-0">
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.nameLabel} *
                            </label>
                            <input
                              type="text"
                              value={draft.name}
                              onChange={(e) =>
                                handleBatchDraftNameChange(draft.tempId, e.target.value)
                              }
                              placeholder="Nom de la peça..."
                              className={`w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border rounded-lg text-[#1E1D1B] ${
                                formError && !draft.name.trim()
                                  ? 'border-[#C96B5E]'
                                  : 'border-[#DFD6C9]'
                              }`}
                            />
                          </div>

                          <div className="min-w-0">
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.colorLabel}
                            </label>
                            <input
                              type="text"
                              value={draft.primaryColor}
                              onChange={(e) =>
                                updateBatchDraft(draft.tempId, (d) => ({
                                  ...d,
                                  primaryColor: e.target.value,
                                  touchedFields: Array.from(
                                    new Set([...d.touchedFields, 'primaryColor'])
                                  ),
                                }))
                              }
                              placeholder="Ex: Beix, Negre..."
                              className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            />
                          </div>

                          <div className="min-w-0">
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.materialLabel}
                            </label>
                            <input
                              type="text"
                              value={draft.material}
                              onChange={(e) => {
                                const newMat = e.target.value;
                                updateBatchDraft(draft.tempId, (d) => {
                                  const touched = new Set(d.touchedFields);
                                  touched.add('material');
                                  const combined = inferGarmentFields({
                                    name: d.name,
                                    category: d.category,
                                    subcategory: d.subcategory,
                                    material: newMat,
                                  });
                                  return {
                                    ...d,
                                    material: newMat,
                                    season:
                                      !touched.has('season') && combined.materialSeason
                                        ? combined.materialSeason
                                        : d.season,
                                    touchedFields: Array.from(touched),
                                  };
                                });
                              }}
                              placeholder="Introduir material..."
                              className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div>
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.categoryLabel}
                            </label>
                            <select
                              value={draft.category}
                              onChange={(e) => {
                                const newCat = e.target.value as CategoryKey;
                                const newSub = CATEGORY_SUBCATEGORIES[newCat][0];
                                updateBatchDraft(draft.tempId, (d) => {
                                  const touched = new Set(d.touchedFields);
                                  touched.add('category');
                                  const combined = inferGarmentFields({
                                    name: d.name,
                                    category: newCat,
                                    subcategory: newSub,
                                    material: d.material,
                                  });
                                  return {
                                    ...d,
                                    category: newCat,
                                    subcategory: newSub,
                                    styles: !touched.has('styles') ? combined.styles : d.styles,
                                    season: !touched.has('season') ? combined.season : d.season,
                                    touchedFields: Array.from(touched),
                                  };
                                });
                              }}
                              className="w-full text-xs px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            >
                              {getSortedCategoryKeys(
                                Object.keys(CATEGORY_SUBCATEGORIES) as CategoryKey[],
                                t.categories
                              ).map((cat) => (
                                <option key={cat} value={cat}>
                                  {t.categories[cat]}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.subcategoryLabel}
                            </label>
                            <select
                              value={draft.subcategory}
                              onChange={(e) => {
                                const newSub = e.target.value as SubcategoryKey;
                                updateBatchDraft(draft.tempId, (d) => {
                                  const touched = new Set(d.touchedFields);
                                  touched.add('category');
                                  const combined = inferGarmentFields({
                                    name: d.name,
                                    category: d.category,
                                    subcategory: newSub,
                                    material: d.material,
                                  });
                                  return {
                                    ...d,
                                    subcategory: newSub,
                                    styles: !touched.has('styles') ? combined.styles : d.styles,
                                    season: !touched.has('season') ? combined.season : d.season,
                                    touchedFields: Array.from(touched),
                                  };
                                });
                              }}
                              className="w-full text-xs px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            >
                              {subOptions.map((sub) => (
                                <option key={sub} value={sub}>
                                  {t.subcategories[sub] || sub}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.brandLabel}
                            </label>
                            <input
                              type="text"
                              value={draft.brand}
                              onChange={(e) =>
                                updateBatchDraft(draft.tempId, (d) => ({
                                  ...d,
                                  brand: e.target.value,
                                  touchedFields: Array.from(new Set([...d.touchedFields, 'brand'])),
                                }))
                              }
                              placeholder="Opcional"
                              className="w-full text-xs px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            />
                          </div>

                          <div>
                            <label className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.priceLabel}
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              value={draft.price}
                              onChange={(e) =>
                                updateBatchDraft(draft.tempId, (d) => ({
                                  ...d,
                                  price: e.target.value,
                                }))
                              }
                              placeholder="Opcional"
                              className="w-full text-xs px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                            />
                          </div>
                        </div>

                        {/* Multi-select Styles per draft */}
                        <div className="space-y-1">
                          <span className="text-[11px] text-[#736B63] block">
                            {t.inventory.styleLabel} (multiselecció)
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {availableStyleOptions.map((opt) => {
                              const active = draft.styles.some(
                                (s) => s.toLowerCase() === opt.value.toLowerCase()
                              );
                              return (
                                <button
                                  type="button"
                                  key={opt.value}
                                  onClick={() =>
                                    updateBatchDraft(draft.tempId, (d) => {
                                      const exists = d.styles.some(
                                        (s) => s.toLowerCase() === opt.value.toLowerCase()
                                      );
                                      const nextStyles = exists
                                        ? d.styles.filter(
                                            (s) => s.toLowerCase() !== opt.value.toLowerCase()
                                          )
                                        : [...d.styles, opt.value];
                                      return {
                                        ...d,
                                        styles: nextStyles,
                                        touchedFields: Array.from(
                                          new Set([...d.touchedFields, 'styles'])
                                        ),
                                      };
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                    active
                                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                      : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9]'
                                  }`}
                                >
                                  {opt.labelCa}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-[#736B63] mr-1">
                            {t.inventory.seasonLabel} (multiselecció)
                            {hasAtemporalSeason(draft.season) ? ' · Atemporal (totes les temporades)' : ''}:
                          </span>
                          {SEASONS.map((s) => {
                            const active = draft.season.includes(s);
                            return (
                              <button
                                type="button"
                                key={s}
                                onClick={() =>
                                  updateBatchDraft(draft.tempId, (d) => {
                                    const nextSeason = d.season.includes(s)
                                      ? d.season.length > 1
                                        ? d.season.filter((x) => x !== s)
                                        : d.season
                                      : [...d.season, s];
                                    return {
                                      ...d,
                                      season: nextSeason,
                                      touchedFields: Array.from(
                                        new Set([...d.touchedFields, 'season'])
                                      ),
                                    };
                                  })
                                }
                                className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                  active
                                    ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                                    : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9]'
                                }`}
                              >
                                {t.seasons[s]}
                              </button>
                            );
                          })}
                        </div>

                        {/* Ocasions + Formalitat per draft */}
                        <div className="space-y-2 pt-2 border-t border-[#E6DFD3]">
                          <div>
                            <span className="text-[11px] text-[#736B63] block mb-1">
                              {t.inventory.occasionsLabel} (multiselecció)
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {OCCASION_OPTIONS.map((occ) => {
                                const active = draft.occasions.includes(occ.value);
                                return (
                                  <button
                                    type="button"
                                    key={occ.value}
                                    title={occ.descriptionCa}
                                    onClick={() =>
                                      updateBatchDraft(draft.tempId, (d) => {
                                        const nextOcc = d.occasions.includes(occ.value)
                                          ? d.occasions.filter((x) => x !== occ.value)
                                          : [...d.occasions, occ.value];
                                        return {
                                          ...d,
                                          occasions: nextOcc,
                                          touchedFields: Array.from(
                                            new Set([...d.touchedFields, 'occasions'])
                                          ),
                                        };
                                      })
                                    }
                                    className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                      active
                                        ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                        : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9]'
                                    }`}
                                  >
                                    {occ.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-[#736B63] mr-1">
                              {t.inventory.formalityLabel} ({t.inventory.formalityHint}):
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateBatchDraft(draft.tempId, (d) => ({
                                  ...d,
                                  formality: [],
                                  touchedFields: Array.from(
                                    new Set([...d.touchedFields, 'formality'])
                                  ),
                                }))
                              }
                              className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                draft.formality.length === 0
                                  ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65] font-medium'
                                  : 'bg-[#FAF8F5] text-[#787067] border-[#DFD6C9]'
                              }`}
                            >
                              {t.inventory.formalityUnassigned}
                            </button>
                            {FORMALITY_OPTIONS.map((fOpt) => {
                              const active = draft.formality.includes(fOpt.value);
                              return (
                                <button
                                  type="button"
                                  key={fOpt.value}
                                  title={fOpt.descriptionCa}
                                  onClick={() =>
                                    updateBatchDraft(draft.tempId, (d) => {
                                      const nextFormality = d.formality.includes(fOpt.value)
                                        ? d.formality.filter((x) => x !== fOpt.value)
                                        : [...d.formality, fOpt.value];
                                      return {
                                        ...d,
                                        formality: nextFormality,
                                        touchedFields: Array.from(
                                          new Set([...d.touchedFields, 'formality'])
                                        ),
                                      };
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                    active
                                      ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                                      : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9]'
                                  }`}
                                >
                                  {fOpt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E6DFD3]">
              <button
                type="button"
                onClick={() => setBatchDrafts([])}
                className="text-xs text-[#736B63] hover:text-[#1E1D1B] cursor-pointer"
              >
                Tornar a fitxa individual
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#59524A] hover:bg-[#EFE9DF] rounded-lg cursor-pointer"
                >
                  {t.inventory.cancel}
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-[#FAF8F5] bg-[#1E1D1B] hover:bg-[#35332F] rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Guardar {batchDrafts.length} peces</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form
            ref={singleFormRef}
            noValidate
            onSubmit={handleSubmit}
            className="flex-1 overflow-y-auto p-6 space-y-6"
          >
            {formError && (
              <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-words">{formError}</span>
              </div>
            )}

            {isDetectingPhoto && (
              <div className="p-3 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs text-[#595148] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#78634B] animate-pulse shrink-0" />
                <span className="break-words">
                  Detectant automàticament les dades i retallant la peça de la imatge...
                </span>
              </div>
            )}

            {prefillNotice && !isDetectingPhoto && (
              <div className="p-3 rounded-lg bg-[#EDF4EE] border border-[#C3DBC7] text-xs text-[#264D2C] flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 min-w-0">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="break-words">{prefillNotice}</span>
                </span>
              </div>
            )}

            {detectedPhotoItems.length > 1 && (
              <div className="p-3 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-2">
                <p className="text-[11px] font-medium text-[#595148]">
                  Peces detectades a la foto (selecciona la que vols desar):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {detectedPhotoItems.map((det, idx) => (
                    <button
                      type="button"
                      key={idx}
                      onClick={() => {
                        setSelectedDetectedIdx(idx);
                        void applyDetectedItemToForm(det, originalImageUrl || imageUrl, true);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        selectedDetectedIdx === idx
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                      }`}
                    >
                      {det.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {potentialDuplicate && (
              <div className="p-3 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] text-xs text-[#7A531C] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span className="break-words">
                  {t.inventory.duplicateAlert}{' '}
                  <strong>{potentialDuplicate.name}</strong> ({potentialDuplicate.primaryColor})
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Real Image Upload (supports 1 or multiple files when creating) */}
              <div className="md:col-span-1 space-y-2.5">
                <label className="text-xs font-medium text-[#3D3833] block">
                  {t.inventory.imageLabel} *
                </label>

                <div className="relative aspect-3/4 rounded-xl overflow-hidden bg-[#EFEAE2] border border-dashed border-[#CFC4B4] flex flex-col items-center justify-center group">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={name || 'Peça'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-4">
                      <Camera className="w-7 h-7 mx-auto text-[#8C8378] mb-2" />
                      <span className="text-xs text-[#6B6258] block">
                        {!initialGarment ? 'Pujar 1 o vàries fotos' : t.inventory.uploadPhoto}
                      </span>
                    </div>
                  )}

                  <label className="absolute inset-0 bg-black/45 text-white opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center cursor-pointer transition-opacity">
                    <Upload className="w-5 h-5 mb-1" />
                    <span className="text-xs font-medium text-center px-2">
                      {imageUrl
                        ? t.inventory.changePhoto
                        : !initialGarment
                        ? 'Seleccionar 1 o vàries fotos'
                        : t.inventory.uploadPhoto}
                    </span>
                    <input
                      type="file"
                      multiple={!initialGarment}
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {!initialGarment && (
                  <label className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-[11px] font-medium text-[#595148] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer">
                    <Images className="w-3.5 h-3.5 text-[#78634B]" />
                    <span>Pujar vàries fotos alhora</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                )}

                {imageUrl && (
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={isDetectingPhoto}
                      onClick={() =>
                        void detectDetailsFromImage(
                          originalImageUrl || imageUrl,
                          'image/jpeg',
                          true
                        )
                      }
                      className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-[11px] font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3 h-3 text-[#78634B]" />
                      <span>Detectar de la foto</span>
                    </button>

                    {originalImageUrl && imageUrl !== originalImageUrl && (
                      <button
                        type="button"
                        onClick={() => setImageUrl(originalImageUrl)}
                        title="Restaurar foto original"
                        className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-[11px] text-[#59524A] hover:bg-[#EAE2D6] cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                    )}

                    {detectedPhotoItems[selectedDetectedIdx]?.boundingBox &&
                      originalImageUrl &&
                      imageUrl === originalImageUrl && (
                        <button
                          type="button"
                          onClick={async () => {
                            const cropped = await cropImageByBoundingBox(
                              originalImageUrl,
                              detectedPhotoItems[selectedDetectedIdx].boundingBox
                            );
                            setImageUrl(cropped);
                          }}
                          className="flex items-center gap-1 px-2 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-[11px] text-[#59524A] hover:bg-[#EAE2D6] cursor-pointer"
                        >
                          <Crop className="w-3 h-3" />
                          <span>Retallar peça</span>
                        </button>
                      )}
                  </div>
                )}
              </div>

              {/* Main Info */}
              <div className="md:col-span-2 min-w-0 space-y-4">
                <div>
                  <label className="text-xs font-medium text-[#3D3833] block mb-1">
                    {t.inventory.nameLabel} *
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Ex: Camisa blanca de lli tall recte (preomple la fitxa)"
                    className={`w-full px-3.5 py-2 text-sm bg-[#F4EFE8] border rounded-lg focus:outline-none focus:border-[#78634B] text-[#1E1D1B] ${
                      formError && !name.trim() ? 'border-[#C96B5E]' : 'border-[#DFD6C9]'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-[#3D3833] block mb-1">
                      {t.inventory.categoryLabel}
                    </label>
                    <select
                      value={category}
                      onChange={(e) => handleCategoryChange(e.target.value as CategoryKey)}
                      className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    >
                      {getSortedCategoryKeys(
                        Object.keys(CATEGORY_SUBCATEGORIES) as CategoryKey[],
                        t.categories
                      ).map((cat) => (
                        <option key={cat} value={cat}>
                          {t.categories[cat]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-medium text-[#3D3833] block mb-1">
                      {t.inventory.subcategoryLabel}
                    </label>
                    <select
                      value={subcategory}
                      onChange={(e) => handleSubcategoryChange(e.target.value as SubcategoryKey)}
                      className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    >
                      {subcatOptions.map((sub) => (
                        <option key={sub} value={sub}>
                          {t.subcategories[sub] || sub}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-medium text-[#3D3833] block mb-1">
                      {t.inventory.colorLabel}
                    </label>
                    <input
                      type="text"
                      value={primaryColor}
                      onChange={(e) => {
                        markTouched('primaryColor');
                        setPrimaryColor(e.target.value);
                      }}
                      placeholder="Ex: Beix, Negre, Blanc trencat"
                      className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-medium text-[#3D3833] block mb-1">
                      {t.inventory.conditionLabel}
                    </label>
                    <select
                      value={condition}
                      onChange={(e) => setCondition(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                    >
                      <option value="Nuevo">{t.conditions.nuevo}</option>
                      <option value="Excelente">{t.conditions.excelente}</option>
                      <option value="Bueno">{t.conditions.bueno}</option>
                      <option value="Desgastado">{t.conditions.desgastado}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-medium text-[#3D3833] block mb-1.5">
                    {t.inventory.statusLabel}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {STATUSES.map((st) => (
                      <button
                        type="button"
                        key={st}
                        onClick={() => setStatus(st)}
                        className={`py-2 px-3 rounded-lg text-xs font-medium border text-center transition-colors cursor-pointer ${
                          status === st
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                        }`}
                      >
                        {t.status[st]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E6DFD3]">
              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.materialLabel}
                </label>
                <input
                  type="text"
                  value={material}
                  onChange={(e) => handleMaterialChange(e.target.value)}
                  placeholder={t.inventory.materialPlaceholder}
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.patternLabel}
                </label>
                <input
                  type="text"
                  value={pattern}
                  onChange={(e) => {
                    markTouched('pattern');
                    setPattern(e.target.value);
                  }}
                  placeholder="Ex: Llis, Ratlles, Quadres..."
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.brandLabel}
                </label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => {
                    markTouched('brand');
                    setBrand(e.target.value);
                  }}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>
            </div>

            {/* Multi-Select Styles */}
            <div className="pt-4 border-t border-[#E6DFD3] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#3D3833]">
                  {t.inventory.styleLabel}{' '}
                  <span className="text-[11px] font-normal text-[#787067]">
                    (multiselecció)
                  </span>
                </label>
                <span className="text-[11px] text-[#787067] tabular-nums">
                  {selectedStyles.length} seleccionats
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {availableStyleOptions.map((opt) => {
                  const isSelected = selectedStyles.some(
                    (s) => s.toLowerCase() === opt.value.toLowerCase()
                  );
                  return (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => toggleStyle(opt.value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                      }`}
                    >
                      {opt.labelCa}
                    </button>
                  );
                })}

                {customSelectedStyles.map((customStyle) => (
                  <button
                    type="button"
                    key={customStyle}
                    onClick={() => toggleStyle(customStyle)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border bg-[#78634B] text-[#FAF8F5] border-[#78634B] cursor-pointer flex items-center gap-1"
                  >
                    <span>{customStyle}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 max-w-xs pt-1">
                <input
                  type="text"
                  value={customStyleInput}
                  onChange={(e) => setCustomStyleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomStyle();
                    }
                  }}
                  placeholder="Afegir estil personalitzat..."
                  className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
                <button
                  type="button"
                  onClick={handleAddCustomStyle}
                  className="px-2.5 py-1.5 text-xs bg-[#EAE2D6] hover:bg-[#DFD6C9] text-[#1E1D1B] rounded-lg cursor-pointer shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E6DFD3]">
              <label className="text-xs font-medium text-[#3D3833] block mb-2">
                {t.inventory.seasonLabel}{' '}
                <span className="text-[11px] font-normal text-[#787067]">(multiselecció)</span>
                {hasAtemporalSeason(season) && (
                  <span className="text-[11px] font-normal text-[#78634B] ml-1.5">
                    · Atemporal (totes les temporades)
                  </span>
                )}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {SEASONS.map((s) => {
                  const isSelected = season.includes(s);
                  return (
                    <button
                      type="button"
                      key={s}
                      onClick={() => toggleSeason(s)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                          : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                      }`}
                    >
                      {t.seasons[s]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Multi-select Ocasions */}
            <div className="pt-4 border-t border-[#E6DFD3] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#3D3833]">
                  {t.inventory.occasionsLabel}{' '}
                  <span className="text-[11px] font-normal text-[#787067]">
                    ({t.inventory.occasionsHint})
                  </span>
                </label>
                <span className="text-[11px] text-[#787067] tabular-nums">
                  {occasions.length} seleccionades
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {OCCASION_OPTIONS.map((occ) => {
                  const isSelected = occasions.includes(occ.value);
                  return (
                    <button
                      type="button"
                      key={occ.value}
                      title={occ.descriptionCa}
                      onClick={() => toggleOccasion(occ.value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                      }`}
                    >
                      {occ.label}
                    </button>
                  );
                })}
              </div>
              {occasions.length > 0 && (
                <p className="text-[11px] text-[#787067] leading-relaxed">
                  {OCCASION_OPTIONS.filter((o) => occasions.includes(o.value))
                    .map((o) => `${o.label}: ${o.descriptionCa}`)
                    .join(' · ')}
                </p>
              )}
            </div>

            {/* Multi-select Formalitat */}
            <div className="pt-4 border-t border-[#E6DFD3] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#3D3833]">
                  {t.inventory.formalityLabel}{' '}
                  <span className="text-[11px] font-normal text-[#787067]">
                    ({t.inventory.formalityHint})
                  </span>
                </label>
                <span className="text-[11px] text-[#787067] tabular-nums">
                  {formality.length} seleccionades
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    markTouched('formality');
                    setFormality([]);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    formality.length === 0
                      ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                      : 'bg-[#F4EFE8] text-[#787067] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  {t.inventory.formalityUnassigned}
                </button>
                {FORMALITY_OPTIONS.map((fOpt) => {
                  const isSelected = formality.includes(fOpt.value);
                  return (
                    <button
                      type="button"
                      key={fOpt.value}
                      title={fOpt.descriptionCa}
                      onClick={() => toggleFormality(fOpt.value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                          : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                      }`}
                    >
                      {fOpt.label}
                    </button>
                  );
                })}
              </div>
              {formality.length > 0 && (
                <p className="text-[11px] text-[#787067] leading-relaxed">
                  {FORMALITY_OPTIONS.filter((f) => formality.includes(f.value))
                    .map((f) => `${f.label}: ${f.descriptionCa}`)
                    .join(' · ')}
                </p>
              )}
            </div>

            {/* Level 2 Garment Sheet: Objective Traits vs Personal Preferences & Compatibility */}
            <div className="pt-4 border-t border-[#E6DFD3] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-[#1E1D1B]">
                    Fitxa tècnica de capes, silueta i preferència d&apos;aquesta peça
                  </h4>
                  <p className="text-[11px] text-[#6B6258]">
                    Separem les dades objectives (detectables per la imatge) de les teves preferències personals i excepcions de compatibilitat.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedTraitsSheet((v) => !v)}
                  className="px-3 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {showAdvancedTraitsSheet ? 'Amagar fitxa avançada' : 'Editar característiques i compatibilitat'}
                </button>
              </div>

              {showAdvancedTraitsSheet && (
                <div className="space-y-5">
                  {/* A. Objective Traits */}
                  <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-4">
                    <div>
                      <h5 className="text-xs font-semibold text-[#1E1D1B]">
                        1. Característiques objectives
                      </h5>
                      <p className="text-[11px] text-[#6B6258]">
                        Descriuen la peça objectivament (silueta, gruix, temperatura cromàtica i rol de capa). La IA no inventa gustos personals.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Temperatura del color
                        </label>
                        <select
                          value={objectiveTraits.colorTemperature || ''}
                          onChange={(e) => {
                            markTouched('objectiveTraits');
                            setObjectiveTraits((p) => ({
                              ...p,
                              colorTemperature: (e.target.value || undefined) as ColorTemperature | undefined,
                            }));
                          }}
                          className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        >
                          <option value="">Sense especificar</option>
                          <option value="warm">Càlida</option>
                          <option value="cool">Freda</option>
                          <option value="neutral">Neutra</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Lluminositat
                        </label>
                        <select
                          value={objectiveTraits.luminosity || ''}
                          onChange={(e) => {
                            markTouched('objectiveTraits');
                            setObjectiveTraits((p) => ({
                              ...p,
                              luminosity: (e.target.value || undefined) as ColorLuminosity | undefined,
                            }));
                          }}
                          className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        >
                          <option value="">Sense especificar</option>
                          <option value="light">Clara / Lluminosa</option>
                          <option value="medium">Mitjana</option>
                          <option value="dark">Fosca / Profunda</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Saturació
                        </label>
                        <select
                          value={objectiveTraits.saturation || ''}
                          onChange={(e) => {
                            markTouched('objectiveTraits');
                            setObjectiveTraits((p) => ({
                              ...p,
                              saturation: (e.target.value || undefined) as ColorSaturation | undefined,
                            }));
                          }}
                          className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        >
                          <option value="">Sense especificar</option>
                          <option value="muted">Suau / Apagada</option>
                          <option value="medium">Mitjana</option>
                          <option value="vivid">Intensa / Viva</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Silueta / Tall
                        </label>
                        <select
                          value={objectiveTraits.silhouette || ''}
                          onChange={(e) => {
                            markTouched('objectiveTraits');
                            setObjectiveTraits((p) => ({
                              ...p,
                              silhouette: (e.target.value || undefined) as GarmentSilhouetteCut | undefined,
                            }));
                          }}
                          className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        >
                          <option value="">Sense especificar</option>
                          {SILHOUETTE_CUT_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.labelCa}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Volum / Proporció
                        </label>
                        <select
                          value={objectiveTraits.volumeProportion || ''}
                          onChange={(e) => {
                            markTouched('objectiveTraits');
                            setObjectiveTraits((p) => ({
                              ...p,
                              volumeProportion: (e.target.value || undefined) as GarmentVolumeProportion | undefined,
                            }));
                          }}
                          className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                        >
                          <option value="">Sense especificar</option>
                          {VOLUME_PROPORTION_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.labelCa}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Estructura i pes tèxtil
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <select
                            value={objectiveTraits.structureLevel || ''}
                            onChange={(e) => {
                              markTouched('objectiveTraits');
                              setObjectiveTraits((p) => ({
                                ...p,
                                structureLevel: (e.target.value || undefined) as GarmentStructureLevel | undefined,
                              }));
                            }}
                            className="w-full text-[11px] px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                          >
                            <option value="">Estructura</option>
                            {STRUCTURE_LEVEL_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.labelCa}
                              </option>
                            ))}
                          </select>
                          <select
                            value={objectiveTraits.garmentWeight || ''}
                            onChange={(e) => {
                              markTouched('objectiveTraits');
                              setObjectiveTraits((p) => ({
                                ...p,
                                garmentWeight: (e.target.value || undefined) as GarmentWeight | undefined,
                              }));
                            }}
                            className="w-full text-[11px] px-2 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                          >
                            <option value="">Gruix</option>
                            {GARMENT_WEIGHT_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.labelCa}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Layer Roles (Primary + Alternative) */}
                    <div className="pt-2 border-t border-[#DFD6C9] space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-[11px] font-medium text-[#3D3833] block mb-1">
                            Funció de capa habitual
                          </label>
                          <select
                            value={objectiveTraits.primaryLayerRole || ''}
                            onChange={(e) => {
                              markTouched('objectiveTraits');
                              setObjectiveTraits((p) => ({
                                ...p,
                                primaryLayerRole: (e.target.value || undefined) as LayerRoleKey | undefined,
                              }));
                            }}
                            className="w-full text-xs px-2.5 py-1.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                          >
                            <option value="">Automàtica segons subcategoria</option>
                            {LAYER_ROLE_OPTIONS.map((lr) => (
                              <option key={lr.value} value={lr.value}>
                                {lr.labelCa}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <span className="text-[11px] font-medium text-[#3D3833] block mb-1">
                            Funcions alternatives (multiselecció)
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {LAYER_ROLE_OPTIONS.map((lr) => {
                              const active = (objectiveTraits.alternativeLayerRoles || []).includes(
                                lr.value
                              );
                              return (
                                <button
                                  key={lr.value}
                                  type="button"
                                  onClick={() => {
                                    markTouched('objectiveTraits');
                                    setObjectiveTraits((p) => {
                                      const cur = p.alternativeLayerRoles || [];
                                      return {
                                        ...p,
                                        alternativeLayerRoles: cur.includes(lr.value)
                                          ? cur.filter((x) => x !== lr.value)
                                          : [...cur, lr.value],
                                      };
                                    });
                                  }}
                                  className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                                    active
                                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                      : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                                  }`}
                                >
                                  {lr.value === 'first_layer'
                                    ? '1a capa'
                                    : lr.value === 'second_layer'
                                    ? '2a capa'
                                    : '3a capa'}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* B. Personal Preference & Compatibility of This Garment */}
                  <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-4">
                    <div>
                      <h5 className="text-xs font-semibold text-[#1E1D1B]">
                        2. Preferència personal i compatibilitat de la peça
                      </h5>
                      <p className="text-[11px] text-[#6B6258]">
                        Valoració subjectiva i regles pròpies d&apos;aquesta peça. Les excepcions concretes poden passar per davant de les regles generals (mai de la seguretat física).
                      </p>
                    </div>

                    <div className="space-y-2">
                      <span className="text-[11px] font-medium text-[#3D3833] block">
                        Què et sembla aquesta peça?
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {PREFERENCE_SCALE_OPTIONS.map((opt) => {
                          const active = (personalPreference.scale || 'unknown') === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                setPersonalPreference((p) => ({ ...p, scale: opt.value }))
                              }
                              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                                active
                                  ? opt.toneClass
                                  : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                              }`}
                            >
                              {opt.labelCa}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        maxLength={500}
                        value={personalPreference.note || ''}
                        onChange={(e) =>
                          setPersonalPreference((p) => ({ ...p, note: e.target.value }))
                        }
                        placeholder="Nota personal (ex: M'encanta per la caiguda, prefereixo portar-la oberta)"
                        className="w-full text-xs px-3 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                      />
                    </div>

                    {/* Partner Colors */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E6DFD3]">
                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[#3D3833] block">
                          Colors amb què t&apos;agrada combinar-la
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={prefPartnerColorInput}
                            onChange={(e) => setPrefPartnerColorInput(e.target.value)}
                            placeholder="Ex: Blanc trencat, Camel..."
                            className="flex-1 text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const c = prefPartnerColorInput.trim();
                              if (!c) return;
                              setGarmentCompat((g) => ({
                                ...g,
                                preferredPartnerColors: Array.from(
                                  new Set([...(g.preferredPartnerColors || []), c])
                                ),
                              }));
                              setPrefPartnerColorInput('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(garmentCompat.preferredPartnerColors || []).map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() =>
                                setGarmentCompat((g) => ({
                                  ...g,
                                  preferredPartnerColors: (g.preferredPartnerColors || []).filter(
                                    (x) => x !== c
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EDF4EE] border border-[#C3DBC7] text-[11px] text-[#264D2C] cursor-pointer"
                            >
                              <span>{c}</span>
                              <X className="w-2.5 h-2.5" />
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-[11px] font-medium text-[#3D3833] block">
                          Colors amb què NO la vols combinar
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={avoidPartnerColorInput}
                            onChange={(e) => setAvoidPartnerColorInput(e.target.value)}
                            placeholder="Ex: Negre, Rosa..."
                            className="flex-1 text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const c = avoidPartnerColorInput.trim();
                              if (!c) return;
                              setGarmentCompat((g) => ({
                                ...g,
                                avoidedPartnerColors: Array.from(
                                  new Set([...(g.avoidedPartnerColors || []), c])
                                ),
                              }));
                              setAvoidPartnerColorInput('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(garmentCompat.avoidedPartnerColors || []).map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() =>
                                setGarmentCompat((g) => ({
                                  ...g,
                                  avoidedPartnerColors: (g.avoidedPartnerColors || []).filter(
                                    (x) => x !== c
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FBEBE8] border border-[#E8C5BE] text-[11px] text-[#9C3B2E] cursor-pointer"
                            >
                              <span>{c}</span>
                              <X className="w-2.5 h-2.5" />
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Compatible / Incompatible Categories */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E6DFD3]">
                      <div>
                        <span className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Prioritzar amb categories
                        </span>
                        <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                          {getGroupedMatchCategoryOptions().map((group) => (
                            <div key={group.category} className="space-y-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#787067] block">
                                {group.labelCa}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {group.items.map((cat) => {
                                  const active = (garmentCompat.compatibleCategories || []).includes(
                                    cat.key
                                  );
                                  return (
                                    <button
                                      key={cat.key}
                                      type="button"
                                      onClick={() =>
                                        setGarmentCompat((g) => {
                                          const cur = g.compatibleCategories || [];
                                          return {
                                            ...g,
                                            compatibleCategories: cur.includes(cat.key)
                                              ? cur.filter((x) => x !== cat.key)
                                              : [...cur, cat.key],
                                          };
                                        })
                                      }
                                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                                        active
                                          ? 'bg-[#264D2C] text-white border-[#264D2C]'
                                          : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                                      }`}
                                    >
                                      {cat.labelCa}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <span className="text-[11px] font-medium text-[#3D3833] block mb-1">
                          Evitar amb categories
                        </span>
                        <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                          {getGroupedMatchCategoryOptions().map((group) => (
                            <div key={group.category} className="space-y-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wide text-[#787067] block">
                                {group.labelCa}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {group.items.map((cat) => {
                                  const active = (
                                    garmentCompat.incompatibleCategories || []
                                  ).includes(cat.key);
                                  return (
                                    <button
                                      key={cat.key}
                                      type="button"
                                      onClick={() =>
                                        setGarmentCompat((g) => {
                                          const cur = g.incompatibleCategories || [];
                                          return {
                                            ...g,
                                            incompatibleCategories: cur.includes(cat.key)
                                              ? cur.filter((x) => x !== cat.key)
                                              : [...cur, cat.key],
                                          };
                                        })
                                      }
                                      className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                                        active
                                          ? 'bg-[#9C3B2E] text-white border-[#9C3B2E]'
                                          : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                                      }`}
                                    >
                                      {cat.labelCa}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Specific Wardrobe Partner Pieces (Searchable) */}
                    {existingGarments.length > 0 && (
                      <div className="pt-2 border-t border-[#E6DFD3] space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#3D3833]">
                            Peces concretes del meu armari (parelles estrella o peces a evitar)
                          </span>
                          <input
                            type="text"
                            value={partnerSearchQuery}
                            onChange={(e) => setPartnerSearchQuery(e.target.value)}
                            placeholder="Cercar peça de l'armari..."
                            className="text-[11px] px-2.5 py-1 bg-[#F4EFE8] border border-[#DFD6C9] rounded-md w-48"
                          />
                        </div>
                        <div className="max-h-56 overflow-y-auto pr-1 space-y-2.5">
                          {groupAndSortGarmentsByCategory(
                            existingGarments.filter(
                              (eg) =>
                                eg.id !== initialGarment?.id &&
                                (!eg.status || eg.status === 'owned') &&
                                (!partnerSearchQuery.trim() ||
                                  eg.name.toLowerCase().includes(partnerSearchQuery.toLowerCase()) ||
                                  eg.primaryColor
                                    .toLowerCase()
                                    .includes(partnerSearchQuery.toLowerCase()))
                            ),
                            t.categories
                          ).map((group) => (
                            <div key={group.category} className="space-y-1">
                              <div className="flex items-center justify-between text-[10px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-0.5">
                                <span>{group.label}</span>
                                <span className="tabular-nums text-[#787067]">
                                  {group.items.length}
                                </span>
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {group.items.map((eg) => {
                                  const isPref = (garmentCompat.preferredPartnerIds || []).includes(
                                    eg.id
                                  );
                                  const isAvoid = (garmentCompat.avoidedPartnerIds || []).includes(
                                    eg.id
                                  );
                                  return (
                                    <div
                                      key={eg.id}
                                      className="px-2.5 py-1.5 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-between gap-2 text-[11px]"
                                    >
                                      <span className="truncate text-[#1E1D1B]">{eg.name}</span>
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setGarmentCompat((g) => {
                                              const curPref = g.preferredPartnerIds || [];
                                              const curAvoid = (g.avoidedPartnerIds || []).filter(
                                                (id) => id !== eg.id
                                              );
                                              return {
                                                ...g,
                                                preferredPartnerIds: curPref.includes(eg.id)
                                                  ? curPref.filter((id) => id !== eg.id)
                                                  : [...curPref, eg.id],
                                                avoidedPartnerIds: curAvoid,
                                              };
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                                            isPref
                                              ? 'bg-[#264D2C] text-white border-[#264D2C]'
                                              : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                                          }`}
                                        >
                                          Estrella
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setGarmentCompat((g) => {
                                              const curAvoid = g.avoidedPartnerIds || [];
                                              const curPref = (g.preferredPartnerIds || []).filter(
                                                (id) => id !== eg.id
                                              );
                                              return {
                                                ...g,
                                                avoidedPartnerIds: curAvoid.includes(eg.id)
                                                  ? curAvoid.filter((id) => id !== eg.id)
                                                  : [...curAvoid, eg.id],
                                                preferredPartnerIds: curPref,
                                              };
                                            })
                                          }
                                          className={`px-1.5 py-0.5 rounded border cursor-pointer ${
                                            isAvoid
                                              ? 'bg-[#9C3B2E] text-white border-[#9C3B2E]'
                                              : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                                          }`}
                                        >
                                          Evitar
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Exception Override & Restrictions Note */}
                    <div className="pt-2 border-t border-[#E6DFD3] space-y-2">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1E1D1B] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(garmentCompat.allowDespiteGeneralRule)}
                          onChange={(e) =>
                            setGarmentCompat((g) => ({
                              ...g,
                              allowDespiteGeneralRule: e.target.checked,
                            }))
                          }
                          className="accent-[#1E1D1B]"
                        />
                        <span>
                          Permetre combinar aquesta peça encara que xocarà amb una regla general de preferència
                        </span>
                      </label>
                      <input
                        type="text"
                        maxLength={500}
                        value={garmentCompat.restrictionsNote || ''}
                        onChange={(e) =>
                          setGarmentCompat((g) => ({ ...g, restrictionsNote: e.target.value }))
                        }
                        placeholder="Nota sobre restriccions o excepcions d'aquesta peça..."
                        className="w-full text-xs px-3 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[#E6DFD3]">
              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.priceLabel}
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Opcional"
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.acquisitionDateLabel}
                </label>
                <input
                  type="date"
                  value={acquisitionDate}
                  onChange={(e) => setAcquisitionDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-[#3D3833] block mb-1">
                  {t.inventory.notesLabel}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => {
                    markTouched('notes');
                    setNotes(e.target.value);
                  }}
                  placeholder="Notes breus..."
                  className="w-full px-3 py-2 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-4 border-t border-[#E6DFD3]">
              {initialGarment && onDelete ? (
                confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-[#9C3B2E] font-medium">
                      {t.inventory.deleteConfirm}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onDelete(initialGarment.id);
                        setConfirmDelete(false);
                        onClose();
                      }}
                      className="px-3 py-1.5 text-xs font-medium bg-[#9C3B2E] text-white rounded-lg hover:bg-[#7E2D22] cursor-pointer"
                    >
                      {t.inventory.delete}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1.5 text-xs text-[#59524A] hover:bg-[#EFE9DF] rounded-lg cursor-pointer"
                    >
                      {t.inventory.cancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs text-[#9C3B2E] hover:bg-[#FBEBE8] rounded-lg transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t.inventory.delete}</span>
                  </button>
                )
              ) : (
                <div />
              )}

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-[#59524A] hover:bg-[#EFE9DF] rounded-lg transition-colors cursor-pointer"
                >
                  {t.inventory.cancel}
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-[#FAF8F5] bg-[#1E1D1B] hover:bg-[#35332F] rounded-lg transition-colors cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{t.inventory.save}</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
