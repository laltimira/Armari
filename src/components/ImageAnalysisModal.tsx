import React, { useState } from 'react';
import {
  X,
  Upload,
  Check,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  Info,
  Plus,
} from 'lucide-react';
import {
  Garment,
  GarmentObjectiveTraits,
  CategoryKey,
  SubcategoryKey,
  Season,
  ShoppingItem,
  OccasionKey,
  FormalityLevel,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { cropImageByBoundingBox, compressUploadedImage } from '../utils/imageCrop';
import {
  GARMENT_STYLE_OPTIONS,
  OCCASION_OPTIONS,
  FORMALITY_OPTIONS,
  inferGarmentFields,
  inferGarmentFromName,
  mapSeasonsFromAi,
  normalizeStylesList,
  normalizeOccasionsList,
  normalizeFormalityLevels,
} from '../utils/garmentPrefill';
import { hasAtemporalSeason, normalizeSeasonsForUi } from '../utils/outfitRules';

interface UploadedImageEntry {
  id: string;
  dataUrl: string;
  mimeType: string;
  fileName: string;
}

interface DetectedItemCandidate {
  sourceImageId: string;
  sourceImageIndex: number;
  detectedOutfitIndex?: number;
  name: string;
  category: CategoryKey;
  subcategory: SubcategoryKey;
  primaryColor: string;
  secondaryColors?: string[];
  pattern?: string;
  materialApparent?: string;
  visibleBrand?: string;
  style?: string;
  seasonRecommended?: string[];
  confidence: 'high' | 'medium' | 'low';
  confidenceReason?: string;
  possibleDuplicateWithId?: string;
  stylingTips?: string;
  boundingBox?: number[];
  croppedImageUrl: string;
  selected: boolean;
  destination: 'wardrobe' | 'shopping' | 'discard';
  editedName: string;
  editedCategory: CategoryKey;
  editedSubcategory: SubcategoryKey;
  editedColor: string;
  editedMaterial: string;
  editedBrand: string;
  editedStyles: string[];
  editedSeasons: Season[];
  editedOccasions: OccasionKey[];
  editedFormality: FormalityLevel[];
  objectiveTraits?: GarmentObjectiveTraits;
  manualStyleTouched?: boolean;
  manualSeasonTouched?: boolean;
}

interface ImageAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingGarments: Garment[];
  onAddGarments: (garments: Garment[]) => void;
  onAddShoppingItems: (items: ShoppingItem[]) => void;
}

const ALL_CATEGORIES: CategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

const CATEGORY_SUBCATEGORIES: Record<CategoryKey, SubcategoryKey[]> = {
  tops: ['t_shirt', 'shirt', 'blouse', 'top', 'sweater', 'cardigan', 'vest', 'sweatshirt'],
  bottoms: ['trousers', 'jeans', 'skirt', 'shorts'],
  one_piece: ['dress', 'jumpsuit', 'two_piece'],
  outerwear: ['coat', 'trench', 'blazer', 'jacket', 'overshirt'],
  footwear: ['sneakers', 'loafers', 'ballerinas', 'flats', 'heels', 'ankle_boots', 'boots', 'sandals'],
  bags: ['handbag', 'crossbody', 'tote_bag', 'mini_bag', 'backpack', 'raffia_bag'],
  accessories: ['belt', 'scarf', 'winter_scarf', 'jewellery', 'sunglasses', 'hat', 'socks', 'tights'],
};

const SEASONS: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];

export const ImageAnalysisModal: React.FC<ImageAnalysisModalProps> = ({
  isOpen,
  onClose,
  existingGarments,
  onAddGarments,
  onAddShoppingItems,
}) => {
  const { t } = useI18n();

  const [uploadedImages, setUploadedImages] = useState<UploadedImageEntry[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [detectedItems, setDetectedItems] = useState<DetectedItemCandidate[]>([]);
  const [overallDescriptions, setOverallDescriptions] = useState<string[]>([]);
  const [activeImageFilter, setActiveImageFilter] = useState<number | 'all'>('all');
  const [successNotice, setSuccessNotice] = useState(false);

  if (!isOpen) return null;

  const readFileAsDataUrl = (file: File): Promise<UploadedImageEntry | null> =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result) {
          const rawDataUrl = event.target.result as string;
          const compressed = await compressUploadedImage(rawDataUrl, 960, 0.82);
          resolve({
            id: `img_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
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

  const handleFilesUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const files = Array.from(fileList);
    const loaded = (await Promise.all(files.map(readFileAsDataUrl))).filter(
      Boolean
    ) as UploadedImageEntry[];

    if (loaded.length > 0) {
      setUploadedImages((prev) => [...prev, ...loaded]);
      setDetectedItems([]);
      setAnalysisError(null);
    }
    e.target.value = '';
  };

  const handleRemoveQueuedImage = (id: string) => {
    setUploadedImages((prev) => prev.filter((img) => img.id !== id));
  };

  const runGeminiAnalysis = async () => {
    if (uploadedImages.length === 0) return;

    setIsAnalyzing(true);
    setAnalysisError(null);
    setAnalysisProgress({ current: 0, total: uploadedImages.length });

    const allCandidates: DetectedItemCandidate[] = [];
    const descriptions: string[] = [];
    const failedNames: string[] = [];

    try {
      const lightweightInventory = existingGarments.slice(0, 80).map((g) => ({
        id: g.id,
        name: g.name,
        category: g.category,
        subcategory: g.subcategory,
        primaryColor: g.primaryColor,
      }));
      for (let i = 0; i < uploadedImages.length; i++) {
        const imgEntry = uploadedImages[i];
        setAnalysisProgress({ current: i + 1, total: uploadedImages.length });

        try {
          const response = await fetch('/api/gemini/analyze-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imageBase64: imgEntry.dataUrl,
              mimeType: imgEntry.mimeType,
              existingInventory: lightweightInventory,
              language: 'ca',
            }),
          });

          const contentType = response.headers.get('content-type') || '';
          const data = contentType.includes('application/json') ? await response.json() : null;

          if (!response.ok || !data) {
            throw new Error(
              data?.error || `Error analitzant ${imgEntry.fileName} (${response.status}).`
            );
          }

          if (data.overallDescription) {
            descriptions.push(data.overallDescription);
          }

          const rawItems = Array.isArray(data.items) ? data.items : [];
          const croppedForImage = await Promise.all(
            rawItems.map(async (item: any) => {
              const croppedImageUrl = await cropImageByBoundingBox(
                imgEntry.dataUrl,
                item.boundingBox
              );
              const inferred = inferGarmentFromName(item.name || '');

              const catCandidate = (item.category || inferred.category || 'tops') as CategoryKey;
              const safeCategory: CategoryKey = CATEGORY_SUBCATEGORIES[catCandidate]
                ? catCandidate
                : 'tops';
              const subList = CATEGORY_SUBCATEGORIES[safeCategory];
              const rawSub = (item.subcategory || inferred.subcategory || subList[0]) as SubcategoryKey;
              const safeSubcategory: SubcategoryKey =
                subList.includes(rawSub) || rawSub === 'shirt_blouse' ? rawSub : subList[0];

              const recognizedMaterial =
                item.materialApparent &&
                item.materialApparent.toLowerCase() !== 'no identificable'
                  ? item.materialApparent
                  : inferred.material || '';

              const combined = inferGarmentFields({
                name: item.name || '',
                category: safeCategory,
                subcategory: safeSubcategory,
                material: recognizedMaterial,
              });

              const aiStyles = normalizeStylesList(item.style);
              const mergedStyles = aiStyles.length > 0 ? aiStyles : combined.styles;

              const aiSeasons =
                Array.isArray(item.seasonRecommended) && item.seasonRecommended.length > 0
                  ? mapSeasonsFromAi(item.seasonRecommended)
                  : combined.season;

              return {
                ...item,
                sourceImageId: imgEntry.id,
                sourceImageIndex: i + 1,
                category: safeCategory,
                subcategory: safeSubcategory,
                croppedImageUrl,
                selected: true,
                destination: 'wardrobe' as const,
                editedName: item.name || '',
                editedCategory: safeCategory,
                editedSubcategory: safeSubcategory,
                editedColor: item.primaryColor || inferred.primaryColor || 'Neutre',
                editedMaterial: recognizedMaterial,
                editedBrand: item.visibleBrand || '',
                editedStyles: mergedStyles,
                editedSeasons: aiSeasons,
                editedOccasions: normalizeOccasionsList(item.occasions),
                editedFormality: normalizeFormalityLevels(item.formality),
                objectiveTraits: item.objectiveTraits || undefined,
              } as DetectedItemCandidate;
            })
          );

          allCandidates.push(...croppedForImage);
        } catch {
          failedNames.push(imgEntry.fileName);
        }
      }

      setOverallDescriptions(descriptions);
      setDetectedItems(allCandidates);
      setActiveImageFilter('all');

      if (failedNames.length > 0) {
        setAnalysisError(`No s'han pogut analitzar: ${failedNames.join(', ')}`);
      } else if (allCandidates.length === 0) {
        setAnalysisError('No s’han detectat peces recognoscibles en aquestes imatges.');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const prepareDirectBatchWithoutAi = () => {
    if (uploadedImages.length === 0) return;
    const directCandidates: DetectedItemCandidate[] = uploadedImages.map((imgEntry, idx) => {
      const base = imgEntry.fileName.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
      const isGeneric =
        !base ||
        /^(img|dsc|pxl|photo|image|screenshot|whatsapp|capture|foto)[\s_-]*\d*$/i.test(base) ||
        /^[\d\s]+$/.test(base) ||
        base.length < 3;
      const cleanName = isGeneric ? '' : base.charAt(0).toUpperCase() + base.slice(1);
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
        sourceImageId: imgEntry.id,
        sourceImageIndex: idx + 1,
        name: cleanName || `Peça ${idx + 1}`,
        category: cat,
        subcategory: sub,
        primaryColor: inferred.primaryColor || '',
        pattern: inferred.pattern || 'Llis',
        confidence: 'high',
        croppedImageUrl: imgEntry.dataUrl,
        selected: true,
        destination: 'wardrobe',
        editedName: cleanName,
        editedCategory: cat,
        editedSubcategory: sub,
        editedColor: inferred.primaryColor || '',
        editedMaterial: inferred.material || '',
        editedBrand: '',
        editedStyles: combined.styles,
        editedSeasons: combined.season,
        editedOccasions: [],
        editedFormality: [],
      };
    });

    setOverallDescriptions(['Alta directa de peces per revisar i guardar']);
    setDetectedItems(directCandidates);
    setActiveImageFilter('all');
    setAnalysisError(null);
  };

  const handleReplaceCandidateImage = (
    targetIndex: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      if (event.target?.result) {
        const updatedUrl = await compressUploadedImage(event.target.result as string, 960, 0.82);
        setDetectedItems((prev) =>
          prev.map((it, idx) => (idx === targetIndex ? { ...it, croppedImageUrl: updatedUrl } : it))
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const toggleCandidateStyle = (targetIndex: number, styleVal: string) => {
    setDetectedItems((prev) =>
      prev.map((it, idx) => {
        if (idx !== targetIndex) return it;
        const exists = it.editedStyles.some((s) => s.toLowerCase() === styleVal.toLowerCase());
        const nextStyles = exists
          ? it.editedStyles.length > 1
            ? it.editedStyles.filter((s) => s.toLowerCase() !== styleVal.toLowerCase())
            : it.editedStyles
          : [...it.editedStyles, styleVal];
        return { ...it, editedStyles: nextStyles, manualStyleTouched: true };
      })
    );
  };

  const toggleCandidateOccasion = (targetIndex: number, occVal: OccasionKey) => {
    setDetectedItems((prev) =>
      prev.map((it, idx) => {
        if (idx !== targetIndex) return it;
        const exists = it.editedOccasions.includes(occVal);
        const nextOccs = exists
          ? it.editedOccasions.filter((o) => o !== occVal)
          : [...it.editedOccasions, occVal];
        return { ...it, editedOccasions: nextOccs };
      })
    );
  };

  const toggleCandidateFormality = (targetIndex: number, level: FormalityLevel) => {
    setDetectedItems((prev) =>
      prev.map((it, idx) => {
        if (idx !== targetIndex) return it;
        const exists = it.editedFormality.includes(level);
        const nextFormalities = exists
          ? it.editedFormality.filter((f) => f !== level)
          : [...it.editedFormality, level];
        return { ...it, editedFormality: nextFormalities };
      })
    );
  };

  const handleConfirmIncorporation = () => {
    const toWardrobe: Garment[] = [];
    const toShopping: ShoppingItem[] = [];

    detectedItems.forEach((cand, idx) => {
      if (!cand.selected || cand.destination === 'discard') return;
      const sourceImg = uploadedImages.find((u) => u.id === cand.sourceImageId)?.dataUrl || '';
      const itemImage = cand.croppedImageUrl || sourceImg;

      if (cand.destination === 'wardrobe') {
        toWardrobe.push({
          id: `garment_ai_${Date.now()}_${idx}`,
          name: cand.editedName.trim() || cand.name,
          category: cand.editedCategory,
          subcategory: cand.editedSubcategory,
          primaryColor: cand.editedColor.trim() || 'Neutre',
          secondaryColors: cand.secondaryColors || [],
          pattern: cand.pattern || 'Llis',
          material: cand.editedMaterial.trim(),
          brand: cand.editedBrand.trim() || undefined,
          style: cand.editedStyles.length > 0 ? [...cand.editedStyles] : ['Minimalista'],
          season:
            cand.editedSeasons.length > 0
              ? normalizeSeasonsForUi<Season>(cand.editedSeasons)
              : ['primavera', 'estiu', 'tardor', 'hivern'],
          occasions: cand.editedOccasions.length > 0 ? cand.editedOccasions : undefined,
          formality: cand.editedFormality.length > 0 ? cand.editedFormality : undefined,
          status: 'owned',
          notes: cand.stylingTips || undefined,
          tags: [cand.editedSubcategory],
          imageUrl: itemImage,
          wearCount: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          ...(cand.objectiveTraits ? { objectiveTraits: cand.objectiveTraits } : {}),
        });
      } else if (cand.destination === 'shopping') {
        toShopping.push({
          id: `shop_ai_${Date.now()}_${idx}`,
          title: cand.editedName.trim() || cand.name,
          category: cand.editedCategory,
          subcategory: cand.editedSubcategory,
          recommendedColor: cand.editedColor.trim() || 'Neutre',
          cutsAndFeatures: cand.editedMaterial.trim() || cand.stylingTips || '',
          whyNeeded: cand.stylingTips || 'Identificada a la imatge pujada.',
          priority: cand.confidence === 'high' ? 'high' : 'medium',
          unlockedCombosCount: 0,
          referenceImageUrl: itemImage,
          source: 'inspiration',
          createdAt: new Date().toISOString(),
        });
      }
    });

    if (toWardrobe.length === 0 && toShopping.length === 0) {
      setAnalysisError('Selecciona almenys una peça per guardar a l’armari o a compres.');
      return;
    }

    try {
      if (toWardrobe.length > 0) onAddGarments(toWardrobe);
      if (toShopping.length > 0) onAddShoppingItems(toShopping);

      setSuccessNotice(false);
      setDetectedItems([]);
      setUploadedImages([]);
      setOverallDescriptions([]);
      setAnalysisError(null);
      onClose();
    } catch (err: any) {
      setAnalysisError(err?.message || 'No s’han pogut guardar les peces.');
    }
  };

  const getDuplicateMatch = (item: DetectedItemCandidate) => {
    if (item.possibleDuplicateWithId) {
      const found = existingGarments.find((g) => g.id === item.possibleDuplicateWithId);
      if (found) return found;
    }
    const normColor = item.editedColor.trim().toLowerCase();
    return existingGarments.find(
      (g) =>
        g.status !== 'discarded' &&
        g.status !== 'archived' &&
        g.category === item.editedCategory &&
        g.subcategory === item.editedSubcategory &&
        g.primaryColor.trim().toLowerCase() === normColor
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-[#FAF8F5] rounded-2xl border border-[#E4DDD2] shadow-xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E4DDD2] bg-[#F4EFE8]">
          <div className="min-w-0">
            <h3 className="font-editorial text-2xl font-normal text-[#1E1D1B] truncate">
              {t.aiAnalysis.title}
            </h3>
            <p className="text-xs text-[#787067] break-words">{t.aiAnalysis.subtitle}</p>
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

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!detectedItems.length && !isAnalyzing && (
            <div className="space-y-5">
              <div className="relative border border-dashed border-[#CFC4B4] rounded-2xl p-10 text-center hover:border-[#78634B] transition-colors bg-[#F4EFE8]">
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={handleFilesUpload}
                  className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                />
                <div className="flex flex-col items-center">
                  <Upload className="w-7 h-7 text-[#78634B] mb-2" />
                  <h4 className="text-sm font-medium text-[#1E1D1B] mb-1">
                    Fes clic o arrossega una o vàries fotografies reals
                  </h4>
                  <p className="text-xs text-[#787067] max-w-md">
                    {t.aiAnalysis.formatHint}
                  </p>
                </div>
              </div>

              {uploadedImages.length > 0 && (
                <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h5 className="text-xs font-semibold text-[#1E1D1B]">
                        {uploadedImages.length}{' '}
                        {uploadedImages.length === 1 ? 'imatge preparada' : 'imatges preparades'}
                      </h5>
                      <p className="text-xs text-[#787067] mt-0.5 break-words">
                        Cada peça es retallarà individualment i podràs editar-ne el material, estil i detalls.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <label className="px-3 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer flex items-center gap-1.5 whitespace-nowrap">
                        <Plus className="w-3.5 h-3.5" />
                        <span>Afegir més</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          onChange={handleFilesUpload}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={prepareDirectBatchWithoutAi}
                        className="px-3.5 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] cursor-pointer whitespace-nowrap"
                      >
                        Alta directa (1 per foto)
                      </button>

                      <button
                        type="button"
                        onClick={runGeminiAnalysis}
                        className="px-5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>
                          {uploadedImages.length > 1
                            ? `Analitzar ${uploadedImages.length} imatges`
                            : 'Analitzar imatge'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                    {uploadedImages.map((img, idx) => (
                      <div
                        key={img.id}
                        className="relative aspect-3/4 rounded-lg overflow-hidden bg-[#EFEAE2] border border-[#DFD6C9] group"
                      >
                        <img
                          src={img.dataUrl}
                          alt={img.fileName || `Foto ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveQueuedImage(img.id)}
                          className="absolute top-1 right-1 p-1 rounded-full bg-black/65 text-white hover:bg-black cursor-pointer"
                          title="Treure imatge"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {analysisError && (
                <div className="p-4 rounded-xl bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{analysisError}</span>
                </div>
              )}
            </div>
          )}

          {isAnalyzing && (
            <div className="py-16 text-center space-y-3">
              <div className="w-12 h-12 rounded-full border-2 border-[#DFD6C9] border-t-[#1E1D1B] animate-spin mx-auto" />
              <h4 className="font-editorial text-2xl text-[#1E1D1B]">
                {t.aiAnalysis.analyzing}
              </h4>
              {analysisProgress.total > 1 && (
                <p className="text-xs font-medium text-[#78634B] tabular-nums">
                  Imatge {analysisProgress.current} de {analysisProgress.total}
                </p>
              )}
              <p className="text-xs text-[#787067] max-w-md mx-auto">
                {t.aiAnalysis.analyzingHint}
              </p>
            </div>
          )}

          {detectedItems.length > 0 && !isAnalyzing && (
            <div className="space-y-6">
              {analysisError && (
                <div className="p-3.5 rounded-xl bg-[#FAF2E4] border border-[#E6D4B5] text-xs text-[#7A531C] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{analysisError}</span>
                </div>
              )}

              <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex -space-x-2 shrink-0">
                    {uploadedImages.slice(0, 4).map((img) => (
                      <img
                        key={img.id}
                        src={img.dataUrl}
                        alt={img.fileName}
                        className="w-11 h-14 object-cover rounded-lg border-2 border-[#FAF8F5]"
                      />
                    ))}
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-xs font-semibold text-[#1E1D1B] truncate">
                      {overallDescriptions[0] || 'Anàlisi completada'}
                    </h4>
                    <span className="text-xs text-[#787067] block truncate">
                      {detectedItems.length} {t.aiAnalysis.detectedCount} · {uploadedImages.length}{' '}
                      {uploadedImages.length === 1 ? 'imatge' : 'imatges'}
                    </span>
                  </div>
                </div>

                {uploadedImages.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1 bg-[#EAE2D6] p-1 rounded-lg text-xs">
                    <button
                      type="button"
                      onClick={() => setActiveImageFilter('all')}
                      className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                        activeImageFilter === 'all'
                          ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                          : 'text-[#59524A]'
                      }`}
                    >
                      Totes
                    </button>
                    {uploadedImages.map((img, idx) => (
                      <button
                        type="button"
                        key={img.id}
                        onClick={() => setActiveImageFilter(idx + 1)}
                        className={`px-2.5 py-1 rounded text-xs cursor-pointer ${
                          activeImageFilter === idx + 1
                            ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                            : 'text-[#59524A]'
                        }`}
                      >
                        Foto {idx + 1}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                {detectedItems
                  .map((item, realIndex) => ({ item, realIndex }))
                  .filter(({ item }) =>
                    activeImageFilter === 'all'
                      ? true
                      : item.sourceImageIndex === activeImageFilter
                  )
                  .map(({ item, realIndex }) => {
                    const dupMatch = getDuplicateMatch(item);
                    const subcats = CATEGORY_SUBCATEGORIES[item.editedCategory] || [];
                    return (
                      <div
                        key={realIndex}
                        className={`p-4 rounded-xl border transition-opacity ${
                          item.selected
                            ? 'bg-[#FAF8F5] border-[#DFD6C9]'
                            : 'bg-[#F4EFE8]/60 border-[#E6DFD3] opacity-60'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-3 pb-3 border-b border-[#EFE9DF]">
                          <label className="flex items-center gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) => {
                                const updated = [...detectedItems];
                                updated[realIndex].selected = e.target.checked;
                                setDetectedItems(updated);
                              }}
                              className="w-4 h-4 accent-[#1E1D1B]"
                            />
                            <span className="text-xs text-[#6B6258]">
                              {uploadedImages.length > 1 ? `Foto ${item.sourceImageIndex} · ` : ''}
                              {t.categories[item.editedCategory] || item.editedCategory} ·{' '}
                              {item.confidence === 'high' || String(item.confidence).toLowerCase() === 'alta'
                                ? t.aiAnalysis.confidenceHigh
                                : t.aiAnalysis.confidenceMedium}
                            </span>
                          </label>

                          <div className="flex items-center gap-1 bg-[#EFE9DF] p-0.5 rounded-lg text-xs">
                            <button
                              type="button"
                              onClick={() => {
                                const updated = [...detectedItems];
                                updated[realIndex].destination = 'wardrobe';
                                setDetectedItems(updated);
                              }}
                              className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                item.destination === 'wardrobe'
                                  ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                                  : 'text-[#615A52]'
                              }`}
                            >
                              {t.aiAnalysis.addToWardrobe}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const updated = [...detectedItems];
                                updated[realIndex].destination = 'shopping';
                                setDetectedItems(updated);
                              }}
                              className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                item.destination === 'shopping'
                                  ? 'bg-[#78634B] text-[#FAF8F5]'
                                  : 'text-[#615A52]'
                              }`}
                            >
                              {t.aiAnalysis.addToShopping}
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-4 items-start">
                          {/* Cropped Single-Garment Preview */}
                          <div className="relative w-24 h-32 shrink-0 rounded-lg overflow-hidden bg-[#EFEAE2] border border-[#DFD6C9] group">
                            <img
                              src={item.croppedImageUrl}
                              alt={item.editedName}
                              className="w-full h-full object-cover"
                            />
                            <label className="absolute inset-0 bg-black/45 text-white opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] font-medium text-center px-1 cursor-pointer transition-opacity">
                              Canviar foto
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleReplaceCandidateImage(realIndex, e)}
                                className="hidden"
                              />
                            </label>
                          </div>

                          <div className="flex-1 w-full min-w-0 space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.nameLabel}
                                </label>
                                <input
                                  type="text"
                                  value={item.editedName}
                                  onChange={(e) => {
                                    const updated = [...detectedItems];
                                    updated[realIndex].editedName = e.target.value;
                                    setDetectedItems(updated);
                                  }}
                                  className="w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                />
                              </div>

                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.colorLabel}
                                </label>
                                <input
                                  type="text"
                                  value={item.editedColor}
                                  onChange={(e) => {
                                    const updated = [...detectedItems];
                                    updated[realIndex].editedColor = e.target.value;
                                    setDetectedItems(updated);
                                  }}
                                  className="w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                />
                              </div>

                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.materialLabel}
                                </label>
                                <input
                                  type="text"
                                  value={item.editedMaterial}
                                  onChange={(e) => {
                                    const newMat = e.target.value;
                                    const updated = [...detectedItems];
                                    const cur = updated[realIndex];
                                    cur.editedMaterial = newMat;
                                    if (!cur.manualSeasonTouched) {
                                      const combined = inferGarmentFields({
                                        name: cur.editedName,
                                        category: cur.editedCategory,
                                        subcategory: cur.editedSubcategory,
                                        material: newMat,
                                      });
                                      if (combined.materialSeason) {
                                        cur.editedSeasons = combined.materialSeason;
                                      }
                                    }
                                    setDetectedItems(updated);
                                  }}
                                  placeholder="No detectat: introdueix material..."
                                  className={`w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border rounded-lg text-[#1E1D1B] ${
                                    !item.editedMaterial
                                      ? 'border-[#C9B396]'
                                      : 'border-[#DFD6C9]'
                                  }`}
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.categoryLabel}
                                </label>
                                <select
                                  value={item.editedCategory}
                                  onChange={(e) => {
                                    const newCat = e.target.value as CategoryKey;
                                    const newSub = CATEGORY_SUBCATEGORIES[newCat][0];
                                    const updated = [...detectedItems];
                                    const cur = updated[realIndex];
                                    cur.editedCategory = newCat;
                                    cur.editedSubcategory = newSub;
                                    const combined = inferGarmentFields({
                                      name: cur.editedName,
                                      category: newCat,
                                      subcategory: newSub,
                                      material: cur.editedMaterial,
                                    });
                                    if (!cur.manualStyleTouched) cur.editedStyles = combined.styles;
                                    if (!cur.manualSeasonTouched) cur.editedSeasons = combined.season;
                                    setDetectedItems(updated);
                                  }}
                                  className="w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                >
                                  {ALL_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {t.categories[cat]}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.subcategoryLabel}
                                </label>
                                <select
                                  value={item.editedSubcategory}
                                  onChange={(e) => {
                                    const newSub = e.target.value as SubcategoryKey;
                                    const updated = [...detectedItems];
                                    const cur = updated[realIndex];
                                    cur.editedSubcategory = newSub;
                                    const combined = inferGarmentFields({
                                      name: cur.editedName,
                                      category: cur.editedCategory,
                                      subcategory: newSub,
                                      material: cur.editedMaterial,
                                    });
                                    if (!cur.manualStyleTouched) cur.editedStyles = combined.styles;
                                    if (!cur.manualSeasonTouched) cur.editedSeasons = combined.season;
                                    setDetectedItems(updated);
                                  }}
                                  className="w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                >
                                  {subcats.map((sub) => (
                                    <option key={sub} value={sub}>
                                      {t.subcategories[sub] || sub}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div className="min-w-0">
                                <label className="text-[11px] text-[#736B63] block mb-1">
                                  {t.inventory.brandLabel}
                                </label>
                                <input
                                  type="text"
                                  value={item.editedBrand}
                                  onChange={(e) => {
                                    const updated = [...detectedItems];
                                    updated[realIndex].editedBrand = e.target.value;
                                    setDetectedItems(updated);
                                  }}
                                  placeholder="Opcional"
                                  className="w-full text-xs px-2.5 py-1.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
                                />
                              </div>
                            </div>

                            {/* Multi-select Styles + Season pills */}
                            <div className="space-y-1.5">
                              <label className="text-[11px] text-[#736B63] block">
                                {t.inventory.styleLabel}{' '}
                                <span className="opacity-75">(multiselecció)</span>
                              </label>
                              <div className="flex flex-wrap gap-1">
                                {GARMENT_STYLE_OPTIONS.map((opt) => {
                                  const active = item.editedStyles.some(
                                    (s) => s.toLowerCase() === opt.value.toLowerCase()
                                  );
                                  return (
                                    <button
                                      type="button"
                                      key={opt.value}
                                      onClick={() => toggleCandidateStyle(realIndex, opt.value)}
                                      className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                                        active
                                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                          : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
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
                                {hasAtemporalSeason(item.editedSeasons) ? ' · Atemporal (totes les temporades)' : ''}:
                              </span>
                              {SEASONS.map((s) => {
                                const active = item.editedSeasons.includes(s);
                                return (
                                  <button
                                    type="button"
                                    key={s}
                                    onClick={() => {
                                      const updated = [...detectedItems];
                                      const current = updated[realIndex].editedSeasons;
                                      updated[realIndex].manualSeasonTouched = true;
                                      if (current.includes(s)) {
                                        if (current.length > 1) {
                                          updated[realIndex].editedSeasons = current.filter(
                                            (x) => x !== s
                                          );
                                        }
                                      } else {
                                        updated[realIndex].editedSeasons = [...current, s];
                                      }
                                      setDetectedItems(updated);
                                    }}
                                    className={`px-2 py-0.5 rounded text-[11px] border cursor-pointer ${
                                      active
                                        ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                                        : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9]'
                                    }`}
                                  >
                                    {t.seasons[s]}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Ocasions (multiselecció) + Formalitat (multiselecció) */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                              <div className="space-y-1.5">
                                <label className="text-[11px] text-[#736B63] block">
                                  {t.inventory.occasionsLabel}{' '}
                                  <span className="opacity-75">(multiselecció)</span>
                                </label>
                                <div className="flex flex-wrap gap-1">
                                  {OCCASION_OPTIONS.map((opt) => {
                                    const active = item.editedOccasions.includes(opt.value);
                                    return (
                                      <button
                                        type="button"
                                        key={opt.value}
                                        title={opt.descriptionCa}
                                        onClick={() =>
                                          toggleCandidateOccasion(realIndex, opt.value)
                                        }
                                        className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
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

                              <div className="space-y-1.5 min-w-0">
                                <label className="text-[11px] text-[#736B63] block">
                                  {t.inventory.formalityLabel}{' '}
                                  <span className="opacity-75">({t.inventory.formalityHint})</span>
                                </label>
                                <div className="flex flex-wrap gap-1">
                                  {FORMALITY_OPTIONS.map((opt) => {
                                    const active = item.editedFormality.includes(opt.value);
                                    return (
                                      <button
                                        type="button"
                                        key={opt.value}
                                        title={opt.descriptionCa}
                                        onClick={() =>
                                          toggleCandidateFormality(realIndex, opt.value)
                                        }
                                        className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                                          active
                                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                                            : 'bg-[#F4EFE8] text-[#59524A] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                                        }`}
                                      >
                                        {opt.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>

                        {dupMatch && (
                          <div className="mt-3 p-2.5 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] text-xs text-[#7A531C] flex items-center gap-1.5">
                            <Info className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {t.aiAnalysis.duplicateWarning} <strong>{dupMatch.name}</strong> (
                              {dupMatch.primaryColor})
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E6DFD3]">
                <button
                  type="button"
                  onClick={() => {
                    setDetectedItems([]);
                    setUploadedImages([]);
                    setOverallDescriptions([]);
                    setAnalysisError(null);
                  }}
                  className="text-xs text-[#736B63] hover:text-[#1E1D1B] cursor-pointer"
                >
                  Analitzar altres imatges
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
                    type="button"
                    onClick={handleConfirmIncorporation}
                    className="flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-[#FAF8F5] bg-[#1E1D1B] hover:bg-[#35332F] rounded-lg cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t.aiAnalysis.confirmIncorporation}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {successNotice && (
            <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] shadow-lg flex items-center gap-2 text-xs">
              <CheckCircle2 className="w-4 h-4" />
              <span>{t.aiAnalysis.successMessage}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
