import React, { useEffect, useMemo, useState } from 'react';
import {
  ShoppingBag,
  Plus,
  Trash2,
  ExternalLink,
  Link as LinkIcon,
  Link2,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Globe,
  Search,
  Store,
  Sparkles,
  ListChecks,
  RefreshCw,
  Shirt,
} from 'lucide-react';
import {
  ShoppingItem,
  VerifiedProduct,
  CategoryKey,
  SubcategoryKey,
  Garment,
  StylePreferences,
  AlternativeProductProposal,
  ProductAlternativesResponse,
  GapSeverity,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { inferGarmentFromName } from '../utils/garmentPrefill';
import { storage } from '../services/storage';
import { computeWardrobeAnalytics } from '../utils/wardrobeAnalytics';
import { buildNeedsFromGaps } from '../utils/needsGenerator';
import { getReferenceColorHex, getSubcategoryLabelCa } from '../utils/referenceWardrobe';
import {
  getSortedCategoryKeys,
  groupAndSortGarmentsByCategory,
} from '../utils/personalPreferences';

interface ShoppingListViewProps {
  items: ShoppingItem[];
  garments: Garment[];
  preferences: StylePreferences;
  onAddItem: (item: ShoppingItem) => void;
  onSaveItemsBatch?: (items: ShoppingItem[]) => void;
  onDeleteItem: (id: string) => void;
  onDeleteItemsBatch?: (ids: string[]) => void;
  onUpdateItem: (item: ShoppingItem) => void;
  onUpdatePreferences?: (prefs: StylePreferences) => void;
  onLinkNeedToGarment?: (need: ShoppingItem, garment: Garment) => void;
  onCreateGarmentFromNeed?: (need: ShoppingItem) => void;
}

const CATEGORY_FILTER_ORDER: CategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

export const ShoppingListView: React.FC<ShoppingListViewProps> = ({
  items,
  garments,
  preferences,
  onAddItem,
  onSaveItemsBatch,
  onDeleteItem,
  onDeleteItemsBatch,
  onUpdateItem,
  onUpdatePreferences,
  onLinkNeedToGarment,
  onCreateGarmentFromNeed,
}) => {
  const { t } = useI18n();

  const [referenceProfile, setReferenceProfile] = useState(() =>
    storage.getReferenceWardrobeProfile()
  );
  const [dismissedDuplicates, setDismissedDuplicates] = useState(() =>
    storage.getDismissedDuplicates()
  );

  useEffect(() => {
    const syncRef = () => {
      setReferenceProfile(storage.getReferenceWardrobeProfile());
      setDismissedDuplicates(storage.getDismissedDuplicates());
    };
    window.addEventListener('mcw_storage_updated', syncRef);
    return () => window.removeEventListener('mcw_storage_updated', syncRef);
  }, []);

  const detectedGaps = useMemo(() => {
    const report = computeWardrobeAnalytics({
      garments,
      referenceProfile,
      dismissedDuplicates,
      preferences,
    });
    return report.gaps.items;
  }, [garments, referenceProfile, dismissedDuplicates, preferences]);

  const gapsCounts = useMemo(
    () => ({
      total: detectedGaps.length,
      important: detectedGaps.filter((g) => g.severity === 'important').length,
      moderate: detectedGaps.filter((g) => g.severity === 'moderate').length,
      optional: detectedGaps.filter((g) => g.severity === 'optional').length,
    }),
    [detectedGaps]
  );

  const generatedNeedsItems = useMemo(
    () => items.filter((i) => i.source === 'capsule_gap'),
    [items]
  );

  const handleGenerateFromGaps = (severities?: GapSeverity[]) => {
    const res = buildNeedsFromGaps({
      gaps: detectedGaps,
      garments,
      existingItems: items,
      includeSeverities: severities,
    });
    if (res.itemsToSave.length === 0) return;
    if (onSaveItemsBatch) {
      onSaveItemsBatch(res.itemsToSave);
    } else {
      res.itemsToSave.forEach((it) => onAddItem(it));
    }
  };

  const handleClearGeneratedNeeds = () => {
    const ids = generatedNeedsItems.map((i) => i.id);
    if (ids.length === 0) return;
    if (onDeleteItemsBatch) {
      onDeleteItemsBatch(ids);
    } else {
      ids.forEach((id) => onDeleteItem(id));
    }
  };

  const coreStores = ['Zara', 'Mango', 'Massimo Dutti', 'ASOS', 'COS', 'Arket'];
  const userStores = preferences.favoriteStores?.length ? preferences.favoriteStores : [];
  const itemBrands = items
    .map((i) => i.verifiedProduct?.brand?.trim() || '')
    .filter((b) => b.length > 0 && b.toLowerCase() !== 'botiga');

  const brandMap = new Map<string, string>();
  for (const b of [...userStores, ...coreStores, ...itemBrands]) {
    const clean = b.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!brandMap.has(key)) {
      brandMap.set(key, clean);
    }
  }
  const favoriteBrands = Array.from(brandMap.values());

  const incorporateNewBrand = (rawBrand?: string) => {
    const cleanBrand = (rawBrand || '').trim();
    if (!cleanBrand || cleanBrand.toLowerCase() === 'botiga' || !onUpdatePreferences) return;
    const existing = preferences.favoriteStores || [];
    const alreadyExists = existing.some(
      (s) => s.trim().toLowerCase() === cleanBrand.toLowerCase()
    );
    if (!alreadyExists && existing.length < 50) {
      onUpdatePreferences({
        ...preferences,
        favoriteStores: [...existing, cleanBrand],
      });
    }
  };

  const [selectedBrandFilter, setSelectedBrandFilter] = useState<string>('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'all' | CategoryKey>('all');
  const [selectedPriorityFilter, setSelectedPriorityFilter] = useState<
    'all' | 'high' | 'medium' | 'low'
  >('all');
  const [showAddModal, setShowAddModal] = useState(false);

  // Add Need Modal State (URL-first smart loader + real fields only)
  const [modalProductUrl, setModalProductUrl] = useState('');
  const [isModalExtracting, setIsModalExtracting] = useState(false);
  const [modalExtractError, setModalExtractError] = useState<string | null>(null);
  const [modalVerifiedProduct, setModalVerifiedProduct] = useState<VerifiedProduct | null>(null);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<CategoryKey>('tops');
  const [subcategory, setSubcategory] = useState<SubcategoryKey>('shirt');
  const [recommendedColor, setRecommendedColor] = useState('');
  const [priority, setPriority] = useState<'high' | 'medium' | 'low'>('high');

  // Inline Real Product URL Verification State (for existing items)
  const [linkingItemId, setLinkingItemId] = useState<string | null>(null);
  const [productBrand, setProductBrand] = useState<string>('');
  const [productUrl, setProductUrl] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [draftVerified, setDraftVerified] = useState<VerifiedProduct | null>(null);

  // Inline Wardrobe Garment Manual Linking State (per Shopping Item)
  const [linkingWardrobeNeedId, setLinkingWardrobeNeedId] = useState<string | null>(null);
  const [wardrobeLinkSearch, setWardrobeLinkSearch] = useState('');
  const [wardrobeLinkOnlySameCategory, setWardrobeLinkOnlySameCategory] = useState(true);

  // Store Alternatives Visual Search State (per Shopping Item)
  const [openAltItemId, setOpenAltItemId] = useState<string | null>(null);
  const [altStoresByItem, setAltStoresByItem] = useState<Record<string, string[]>>({});
  const [loadingAltItemId, setLoadingAltItemId] = useState<string | null>(null);
  const [altErrorByItem, setAltErrorByItem] = useState<Record<string, string>>({});
  const [altResultsByItem, setAltResultsByItem] = useState<
    Record<string, ProductAlternativesResponse>
  >({});

  const activeWardrobeGarments = useMemo(
    () => garments.filter((g) => g.status !== 'discarded'),
    [garments]
  );

  const brandAndPriorityFilteredItems = items.filter((item) => {
    if (
      selectedBrandFilter !== 'all' &&
      item.verifiedProduct?.brand?.trim().toLowerCase() !== selectedBrandFilter.toLowerCase()
    ) {
      return false;
    }
    if (selectedPriorityFilter !== 'all' && item.priority !== selectedPriorityFilter) {
      return false;
    }
    return true;
  });

  const visibleItems = brandAndPriorityFilteredItems.filter((item) => {
    if (selectedCategoryFilter === 'all') return true;
    return item.category === selectedCategoryFilter;
  });

  const countByCategory = (cat: CategoryKey) =>
    brandAndPriorityFilteredItems.filter((item) => item.category === cat).length;

  const hasLinkedProducts = items.some((i) => Boolean(i.verifiedProduct));

  const hasActiveFilters =
    selectedBrandFilter !== 'all' ||
    selectedCategoryFilter !== 'all' ||
    selectedPriorityFilter !== 'all';

  const resetAddModal = () => {
    setModalProductUrl('');
    setIsModalExtracting(false);
    setModalExtractError(null);
    setModalVerifiedProduct(null);
    setTitle('');
    setCategory(selectedCategoryFilter !== 'all' ? selectedCategoryFilter : 'tops');
    setSubcategory('shirt');
    setRecommendedColor('');
    setPriority('high');
  };

  const handleLoadFromStoreUrl = async (rawUrl?: string) => {
    const targetUrl = (rawUrl ?? modalProductUrl).trim();
    if (!targetUrl) return;
    setIsModalExtracting(true);
    setModalExtractError(null);

    try {
      const response = await fetch('/api/products/extract-from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productUrl: targetUrl,
        }),
      });
      const data = await response.json();

      if (!response.ok || !data.fetched) {
        const detectedBrand = typeof data.brand === 'string' ? data.brand.trim() : '';
        if (detectedBrand) {
          incorporateNewBrand(detectedBrand);
        }
        setModalExtractError(
          data.error ||
            "No s'ha pogut llegir automàticament la fitxa d'aquesta botiga. Completa només les dades reals visibles a la web oficial."
        );
        setModalVerifiedProduct({
          brand: detectedBrand,
          name: title.trim(),
          price: null,
          color: recommendedColor.trim(),
          productUrl: data.productUrl || targetUrl,
          imageUrl: '',
          availability: '',
          checkedAt: new Date().toISOString().split('T')[0],
          verified: false,
          verificationDetails: {
            domainMatchesBrand: Boolean(detectedBrand),
            imageBelongsToPage: false,
            missingFields: ['name', 'imageUrl', 'price'],
            method: 'manual_verified',
          },
        });
        return;
      }

      const realName = typeof data.name === 'string' ? data.name.trim() : '';
      const realColor = typeof data.color === 'string' ? data.color.trim() : '';
      const realBrand = typeof data.brand === 'string' ? data.brand.trim() : '';
      const realImageUrl = typeof data.imageUrl === 'string' ? data.imageUrl.trim() : '';
      const realPrice = typeof data.price === 'number' && Number.isFinite(data.price) ? data.price : null;

      if (realBrand) {
        incorporateNewBrand(realBrand);
      }

      if (realName) {
        setTitle(realName);
        const inferred = inferGarmentFromName(realName);
        if (data.suggestedCategory || inferred.category) {
          setCategory((data.suggestedCategory || inferred.category) as CategoryKey);
        }
        if (data.suggestedSubcategory || inferred.subcategory) {
          setSubcategory((data.suggestedSubcategory || inferred.subcategory) as SubcategoryKey);
        }
      }
      if (realColor) {
        setRecommendedColor(realColor);
      }

      setModalVerifiedProduct({
        productId: data.productId,
        brand: realBrand,
        name: realName,
        price: realPrice,
        currency: data.currency || 'EUR',
        color: realColor,
        productUrl: data.productUrl || targetUrl,
        imageUrl: realImageUrl,
        availability: data.availability,
        checkedAt: data.checkedAt || new Date().toISOString().split('T')[0],
        verified: Boolean(data.verified),
        verificationDetails: data.verificationDetails,
      });

      const missingCount = data.verificationDetails?.missingFields?.length || 0;
      if (missingCount > 0) {
        setModalExtractError(
          "S'han carregat les dades reals disponibles a la fitxa. Alguns camps no eren visibles al codi de la pàgina; revisa'ls sense inventar informació."
        );
      }
    } catch (err: any) {
      setModalExtractError(err.message || "Error en carregar les dades de la URL.");
    } finally {
      setIsModalExtracting(false);
    }
  };

  const handleCreateShoppingItem = (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTitle = title.trim() || modalVerifiedProduct?.name?.trim() || '';
    if (!resolvedTitle) return;

    const resolvedBrand = modalVerifiedProduct?.brand?.trim() || '';
    if (resolvedBrand) {
      incorporateNewBrand(resolvedBrand);
    }

    const verifiedToAttach: VerifiedProduct | undefined =
      modalVerifiedProduct && (modalVerifiedProduct.productUrl || modalProductUrl.trim())
        ? {
            ...modalVerifiedProduct,
            brand: resolvedBrand,
            name: modalVerifiedProduct.name.trim() || resolvedTitle,
            color: recommendedColor.trim() || modalVerifiedProduct.color || '',
            productUrl: (modalVerifiedProduct.productUrl || modalProductUrl).trim(),
            verified: Boolean(
              (modalVerifiedProduct.productUrl || modalProductUrl.trim()) &&
                modalVerifiedProduct.imageUrl &&
                (modalVerifiedProduct.name.trim() || resolvedTitle)
            ),
          }
        : undefined;

    const newItem: ShoppingItem = {
      id: `shop_${Date.now()}`,
      title: resolvedTitle,
      category,
      subcategory: subcategory || 'shirt',
      recommendedColor: recommendedColor.trim() || modalVerifiedProduct?.color || '',
      cutsAndFeatures: '',
      priority,
      unlockedCombosCount: 0,
      verifiedProduct: verifiedToAttach,
      source: 'manual',
      createdAt: new Date().toISOString(),
    };

    onAddItem(newItem);
    setShowAddModal(false);
    resetAddModal();
  };

  const handleVerifyProductUrl = async () => {
    if (!productUrl.trim()) return;
    setIsExtracting(true);
    setExtractError(null);
    setDraftVerified(null);

    try {
      const response = await fetch('/api/products/extract-from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productUrl: productUrl.trim(),
          expectedBrand: productBrand.trim() || undefined,
        }),
      });
      const data = await response.json();

      const detectedBrand =
        (typeof data.brand === 'string' && data.brand.trim()) || productBrand.trim() || '';
      if (detectedBrand) {
        setProductBrand(detectedBrand);
        incorporateNewBrand(detectedBrand);
      }

      if (!response.ok || !data.fetched) {
        setExtractError(
          data.error ||
            "No s'ha pogut llegir la fitxa oficial automàticament. Pots introduir manualment les dades reals i la URL de la fotografia oficial del producte."
        );
        setDraftVerified({
          brand: detectedBrand,
          name: '',
          price: null,
          color: '',
          productUrl: data.productUrl || productUrl.trim(),
          imageUrl: '',
          availability: '',
          checkedAt: new Date().toISOString().split('T')[0],
          verified: false,
          verificationDetails: {
            domainMatchesBrand: Boolean(detectedBrand),
            imageBelongsToPage: false,
            missingFields: ['name', 'imageUrl', 'price'],
            method: 'manual_verified',
          },
        });
        return;
      }

      setDraftVerified({
        productId: data.productId,
        brand: detectedBrand,
        name: data.name || '',
        price: data.price,
        currency: data.currency || 'EUR',
        color: data.color || '',
        productUrl: data.productUrl,
        imageUrl: data.imageUrl || '',
        availability: data.availability,
        checkedAt: data.checkedAt,
        verified: Boolean(data.verified),
        verificationDetails: data.verificationDetails,
      });
    } catch (err: any) {
      setExtractError(err.message || 'Error en verificar la URL.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSaveVerifiedProduct = (itemId: string) => {
    const target = items.find((i) => i.id === itemId);
    if (!target || !draftVerified) return;

    if (!draftVerified.productUrl.trim() || !draftVerified.name.trim()) {
      setExtractError(
        "Cal el nom exacte i l'enllaç oficial del producte."
      );
      return;
    }

    const finalBrand = (draftVerified.brand || productBrand || '').trim();
    if (finalBrand) {
      incorporateNewBrand(finalBrand);
    }

    onUpdateItem({
      ...target,
      title: draftVerified.name.trim() || target.title,
      recommendedColor: draftVerified.color?.trim() || target.recommendedColor,
      verifiedProduct: {
        ...draftVerified,
        brand: finalBrand,
        verified: Boolean(
          draftVerified.productUrl.trim() &&
            draftVerified.imageUrl.trim() &&
            draftVerified.name.trim()
        ),
      },
    });
    setLinkingItemId(null);
    setDraftVerified(null);
    setProductUrl('');
    setExtractError(null);
  };

  const handleToggleAltStore = (itemId: string, storeName: string) => {
    setAltStoresByItem((prev) => {
      const current = prev[itemId] || [...favoriteBrands];
      const exists = current.includes(storeName);
      const next = exists ? current.filter((s) => s !== storeName) : [...current, storeName];
      return {
        ...prev,
        [itemId]: next.length > 0 ? next : [storeName],
      };
    });
  };

  const handleFindAlternativesForItem = async (item: ShoppingItem, storesOverride?: string[]) => {
    const selectedStores = storesOverride || altStoresByItem[item.id] || [...favoriteBrands];
    setOpenAltItemId(item.id);
    setLoadingAltItemId(item.id);
    setAltErrorByItem((prev) => ({ ...prev, [item.id]: '' }));

    try {
      const compatible = (item.compatibleGarmentIds || [])
        .map((gid) => garments.find((g) => g.id === gid))
        .filter(Boolean)
        .slice(0, 2) as Garment[];

      const response = await fetch('/api/products/find-alternatives', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.verifiedProduct?.name || item.title,
          category: item.category,
          subcategory: item.subcategory,
          color: item.verifiedProduct?.color || item.recommendedColor,
          cutsAndFeatures: item.cutsAndFeatures || item.whyNeeded || '',
          referenceImageUrl: item.verifiedProduct?.imageUrl || item.referenceImageUrl || '',
          productUrl: item.verifiedProduct?.productUrl || '',
          selectedStores,
          outfitGarments: compatible,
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

      setAltResultsByItem((prev) => ({
        ...prev,
        [item.id]: {
          referenceImageUsed: data.referenceImageUsed || '',
          visualCriteriaCa: data.visualCriteriaCa || '',
          esQuery: data.esQuery || '',
          enQuery: data.enQuery || '',
          alternatives: Array.isArray(data.alternatives) ? data.alternatives : [],
          stores: Array.isArray(data.stores) ? data.stores : [],
        },
      }));
    } catch (err: any) {
      setAltErrorByItem((prev) => ({
        ...prev,
        [item.id]: err.message || "No s'han pogut cercar alternatives reals.",
      }));
    } finally {
      setLoadingAltItemId(null);
    }
  };

  const handleSelectAlternativeForItem = (
    item: ShoppingItem,
    alt: AlternativeProductProposal
  ) => {
    onUpdateItem({
      ...item,
      title: alt.name || item.title,
      recommendedColor: alt.color || item.recommendedColor,
      referenceImageUrl: alt.imageUrl || item.referenceImageUrl,
      verifiedProduct: {
        brand: alt.brand || alt.store,
        name: alt.name,
        price: alt.price,
        currency: alt.currency || 'EUR',
        color: alt.color || item.recommendedColor || '',
        productUrl: alt.productUrl,
        imageUrl: alt.imageUrl,
        checkedAt: new Date().toISOString().split('T')[0],
        verified: Boolean(alt.productUrl && alt.name && alt.imageUrl),
      },
    });
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-16 min-w-0">
      {/* Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#E6DFD3] pb-4 min-w-0">
        <div className="min-w-0">
          <p className="text-xs sm:text-sm text-[#6B6258] break-words">{t.shopping.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {gapsCounts.total > 0 && (
            <button
              type="button"
              onClick={() => handleGenerateFromGaps()}
              className="flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {generatedNeedsItems.length > 0 ? (
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ListChecks className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {generatedNeedsItems.length > 0
                  ? `Actualitzar des de mancances (${gapsCounts.total})`
                  : `Generar des de mancances (${gapsCounts.total})`}
              </span>
            </button>
          )}

          {generatedNeedsItems.length > 0 && (
            <button
              type="button"
              onClick={handleClearGeneratedNeeds}
              className="px-3 py-2 text-xs text-[#787067] hover:text-[#9C3B2E] hover:bg-[#FBEBE8] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Netejar generades ({generatedNeedsItems.length})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              resetAddModal();
              setShowAddModal(true);
            }}
            className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#FAF8F5] text-[#1E1D1B] border border-[#DFD6C9] hover:bg-[#EFE9DF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{t.shopping.addNeed}</span>
          </button>
        </div>
      </div>

      {/* Priority, Category & Brand Filter Bar */}
      <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3 min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#787067] mr-1">Prioritat:</span>
          {(
            [
              ['all', `Totes (${items.length})`],
              ['high', `${t.shopping.priorityHigh} (${items.filter((i) => i.priority === 'high').length})`],
              ['medium', `${t.shopping.priorityMedium} (${items.filter((i) => i.priority === 'medium').length})`],
              ['low', `${t.shopping.priorityLow} (${items.filter((i) => i.priority === 'low').length})`],
            ] as Array<['all' | 'high' | 'medium' | 'low', string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSelectedPriorityFilter(key)}
              className={`px-2.5 py-1 rounded-md text-xs tabular-nums cursor-pointer ${
                selectedPriorityFilter === key
                  ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                  : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] hover:border-[#8C7B65]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="pt-3 border-t border-[#E4DDD2] flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#787067] mr-1">Categoria de peça:</span>
          <button
            type="button"
            onClick={() => setSelectedCategoryFilter('all')}
            className={`px-2.5 py-1 rounded-md text-xs tabular-nums cursor-pointer ${
              selectedCategoryFilter === 'all'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] hover:border-[#8C7B65]'
            }`}
          >
            Totes ({brandAndPriorityFilteredItems.length})
          </button>
          {getSortedCategoryKeys(CATEGORY_FILTER_ORDER, t.categories).map((cat) => (
            <button
              type="button"
              key={cat}
              onClick={() => setSelectedCategoryFilter(cat)}
              className={`px-2.5 py-1 rounded-md text-xs tabular-nums cursor-pointer ${
                selectedCategoryFilter === cat
                  ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                  : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] hover:border-[#8C7B65]'
              }`}
            >
              {t.categories[cat]} ({countByCategory(cat)})
            </button>
          ))}
        </div>

        {hasLinkedProducts && (
          <div className="pt-3 border-t border-[#E4DDD2] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#787067] mr-1">Marques vinculades:</span>
            <button
              type="button"
              onClick={() => setSelectedBrandFilter('all')}
              className={`px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                selectedBrandFilter === 'all'
                  ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                  : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] hover:border-[#8C7B65]'
              }`}
            >
              Totes
            </button>
            {favoriteBrands.map((brand) => (
              <button
                type="button"
                key={brand}
                onClick={() => setSelectedBrandFilter(brand)}
                className={`px-2.5 py-1 rounded-md text-xs cursor-pointer ${
                  selectedBrandFilter === brand
                    ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                    : 'bg-[#FAF8F5] text-[#595148] border border-[#DFD6C9] hover:border-[#8C7B65]'
                }`}
              >
                {brand}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Needs Items List */}
      {visibleItems.length === 0 ? (
        <div className="p-8 sm:p-12 text-center rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] max-w-xl mx-auto space-y-4">
          <ShoppingBag className="w-7 h-7 text-[#8C8378] mx-auto" />
          <p className="text-sm text-[#6B6258] break-words">
            {hasActiveFilters
              ? 'Cap necessitat coincideix amb els filtres seleccionats.'
              : t.shopping.noShoppingItems}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryFilter('all');
                  setSelectedBrandFilter('all');
                  setSelectedPriorityFilter('all');
                }}
                className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] text-[#1E1D1B] border border-[#DFD6C9] rounded-lg hover:bg-[#EAE2D6] cursor-pointer"
              >
                Netejar filtres
              </button>
            )}
            {!hasActiveFilters && gapsCounts.total > 0 && (
              <button
                type="button"
                onClick={() => handleGenerateFromGaps()}
                className="px-4 py-2 text-xs font-medium bg-[#1E1D1B] text-[#FAF8F5] rounded-lg hover:bg-[#35332F] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>Generar des de mancances ({gapsCounts.total})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                resetAddModal();
                setShowAddModal(true);
              }}
              className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] text-[#1E1D1B] border border-[#DFD6C9] rounded-lg hover:bg-[#EAE2D6] cursor-pointer"
            >
              {t.shopping.addNeed}
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleItems.map((item) => {
            const isLinkingThis = linkingItemId === item.id;
            const isLinkingWardrobeThis = linkingWardrobeNeedId === item.id;
            const colorList = (item.recommendedColor || '')
              .split(',')
              .map((c) => c.trim())
              .filter(Boolean);

            const groupedCandidateWardrobeGarments = isLinkingWardrobeThis
              ? groupAndSortGarmentsByCategory(
                  activeWardrobeGarments.filter((g) => {
                    if (wardrobeLinkOnlySameCategory && g.category !== item.category) {
                      return false;
                    }
                    const q = wardrobeLinkSearch.trim().toLowerCase();
                    if (!q) return true;
                    const blob = `${g.name} ${g.primaryColor} ${getSubcategoryLabelCa(
                      g.subcategory
                    )} ${t.categories[g.category]}`.toLowerCase();
                    return blob.includes(q);
                  }),
                  t.categories
                )
              : [];

            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-3.5 min-w-0 overflow-hidden"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 min-w-0">
                  <div className="flex items-start gap-3.5 flex-1 min-w-0">
                    {item.referenceImageUrl && (
                      <img
                        src={item.referenceImageUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-16 h-20 object-cover rounded-lg border border-[#DFD6C9] bg-white shrink-0"
                      />
                    )}

                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={`font-semibold uppercase tracking-wide ${
                            item.priority === 'high'
                              ? 'text-[#9C3B2E]'
                              : item.priority === 'low'
                              ? 'text-[#6B6258]'
                              : 'text-[#8C6239]'
                          }`}
                        >
                          {item.priority === 'high'
                            ? t.shopping.priorityHigh
                            : item.priority === 'low'
                            ? t.shopping.priorityLow
                            : t.shopping.priorityMedium}
                        </span>
                        <span className="text-[#78634B]">·</span>
                        <span className="text-[#78634B]">
                          {t.categories[item.category]}
                          {item.subcategory ? ` · ${getSubcategoryLabelCa(item.subcategory)}` : ''}
                        </span>
                      </div>

                      <h4 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B] break-words">
                        {item.title}
                      </h4>

                      {colorList.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#3D3833]">
                          <span className="text-[11px] text-[#6B6258]">
                            {colorList.length === 1 ? 'Color pendent:' : 'Colors pendents:'}
                          </span>
                          {colorList.map((col) => (
                            <span key={col} className="inline-flex items-center gap-1.5 font-medium">
                              <span
                                className="w-2.5 h-2.5 rounded-full border border-[#B8AEA0] shrink-0"
                                style={{ backgroundColor: getReferenceColorHex(col) }}
                              />
                              <span>{col}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1.5">
                        {onLinkNeedToGarment && (
                          <button
                            type="button"
                            onClick={() => {
                              if (isLinkingWardrobeThis) {
                                setLinkingWardrobeNeedId(null);
                              } else {
                                const hasSameCat = activeWardrobeGarments.some(
                                  (g) => g.category === item.category
                                );
                                setLinkingWardrobeNeedId(item.id);
                                setWardrobeLinkSearch('');
                                setWardrobeLinkOnlySameCategory(hasSameCat);
                              }
                            }}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                              isLinkingWardrobeThis
                                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                : 'bg-[#F4EFE8] text-[#1E1D1B] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                            }`}
                          >
                            <Link2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Relacionar amb peça de l&apos;armari</span>
                          </button>
                        )}

                        {onCreateGarmentFromNeed && (
                          <button
                            type="button"
                            onClick={() => onCreateGarmentFromNeed(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#FAF8F5] text-[#1E1D1B] border border-[#DFD6C9] hover:bg-[#EFE9DF] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0 text-[#78634B]" />
                            <span>Crear peça a l&apos;armari</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Store Product Link & Actions */}
                  <div className="w-full md:w-72 shrink-0 space-y-2 min-w-0">
                    {item.verifiedProduct ? (
                      <div className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] flex gap-3 min-w-0">
                        <div className="w-14 h-16 rounded-lg overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                          {item.verifiedProduct.imageUrl ? (
                            <img
                              src={item.verifiedProduct.imageUrl}
                              alt={item.verifiedProduct.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <ShoppingBag className="w-4 h-4 text-[#8C8378]" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-xs min-w-0">
                            <span className="font-semibold text-[#1E1D1B] truncate">
                              {item.verifiedProduct.brand || 'Botiga'}
                            </span>
                            <span className="font-semibold text-[#1E1D1B] tabular-nums shrink-0">
                              {item.verifiedProduct.price !== null &&
                              item.verifiedProduct.price !== undefined
                                ? `${item.verifiedProduct.price} €`
                                : 'Preu s/v'}
                            </span>
                          </div>

                          <p className="text-xs text-[#595148] line-clamp-1 break-words">
                            {item.verifiedProduct.name || item.title}
                          </p>

                          <div className="flex items-center justify-between gap-2 pt-0.5 min-w-0">
                            <button
                              type="button"
                              onClick={() => {
                                setLinkingItemId(item.id);
                                setProductUrl(item.verifiedProduct?.productUrl || '');
                                setProductBrand(item.verifiedProduct?.brand || '');
                                setDraftVerified(item.verifiedProduct || null);
                              }}
                              className="text-[11px] text-[#787067] hover:text-[#1E1D1B] cursor-pointer"
                            >
                              Actualitzar
                            </button>
                            {item.verifiedProduct.productUrl && (
                              <a
                                href={item.verifiedProduct.productUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-[#78634B] hover:text-[#1E1D1B] shrink-0"
                              >
                                <span>Veure a botiga</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setLinkingItemId(item.id);
                          setProductBrand('');
                          setProductUrl('');
                          setDraftVerified(null);
                          setExtractError(null);
                        }}
                        className="w-full py-2 px-3 rounded-lg bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <LinkIcon className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                        <span className="truncate">{t.shopping.verifyUrlBtn}</span>
                      </button>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (openAltItemId === item.id) {
                            setOpenAltItemId(null);
                          } else {
                            setOpenAltItemId(item.id);
                            if (!altResultsByItem[item.id]) {
                              void handleFindAlternativesForItem(item);
                            }
                          }
                        }}
                        className="text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] flex items-center gap-1 cursor-pointer"
                      >
                        <Search className="w-3 h-3" />
                        <span>
                          {openAltItemId === item.id
                            ? 'Amagar botigues'
                            : 'Cercar a botigues'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        className="text-[11px] text-[#857B72] hover:text-[#9C3B2E] flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t.inventory.delete}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Inline Wardrobe Garment Manual Linking Picker */}
                {isLinkingWardrobeThis && onLinkNeedToGarment && (
                  <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1E1D1B]">
                        Tria una peça ja existent del teu armari per relacionar-hi aquesta necessitat
                      </span>
                      <button
                        type="button"
                        onClick={() => setLinkingWardrobeNeedId(null)}
                        className="text-xs text-[#787067] hover:text-[#1E1D1B] self-start sm:self-auto cursor-pointer"
                      >
                        {t.inventory.cancel}
                      </button>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={wardrobeLinkSearch}
                        onChange={(e) => setWardrobeLinkSearch(e.target.value)}
                        placeholder="Cercar per nom, tipus o color..."
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setWardrobeLinkOnlySameCategory((prev) => !prev)
                        }
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap cursor-pointer ${
                          wardrobeLinkOnlySameCategory
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {wardrobeLinkOnlySameCategory
                          ? `Només ${t.categories[item.category]}`
                          : "Tot l'armari"}
                      </button>
                    </div>

                    {groupedCandidateWardrobeGarments.length === 0 ? (
                      <div className="py-4 text-center text-xs text-[#6B6258] space-y-2">
                        <p>No s&apos;han trobat peces en aquest filtre.</p>
                        {wardrobeLinkOnlySameCategory && (
                          <button
                            type="button"
                            onClick={() => setWardrobeLinkOnlySameCategory(false)}
                            className="text-xs font-medium text-[#78634B] underline cursor-pointer"
                          >
                            Cercar a tot l&apos;armari
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="max-h-64 overflow-y-auto pr-1 space-y-3">
                        {groupedCandidateWardrobeGarments.map((group) => (
                          <div key={group.category} className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-1">
                              <span>{group.label}</span>
                              <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                              {group.items.map((g) => (
                                <button
                                  key={g.id}
                                  type="button"
                                  onClick={() => {
                                    onLinkNeedToGarment(item, g);
                                    setLinkingWardrobeNeedId(null);
                                  }}
                                  className="p-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] hover:border-[#78634B] flex items-center gap-2.5 text-left cursor-pointer min-w-0 transition-colors"
                                >
                                  {g.imageUrl ? (
                                    <img
                                      src={g.imageUrl}
                                      alt={g.name}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="w-10 h-12 object-cover rounded border border-[#DFD6C9] shrink-0"
                                    />
                                  ) : (
                                    <div className="w-10 h-12 rounded bg-[#EFE9DF] border border-[#DFD6C9] flex items-center justify-center shrink-0">
                                      <Shirt className="w-4 h-4 text-[#9A8E81]" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <p className="text-xs font-medium text-[#1E1D1B] truncate">
                                      {g.name}
                                    </p>
                                    <p className="text-[11px] text-[#6B6258] truncate">
                                      {getSubcategoryLabelCa(g.subcategory)}
                                      {g.primaryColor ? ` · ${g.primaryColor}` : ''}
                                    </p>
                                  </div>
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Store Alternatives Visual Comparison Drawer */}
                {openAltItemId === item.id && (() => {
                  const chosenAltStores = altStoresByItem[item.id] || [...favoriteBrands];
                  const isSearchingAlt = loadingAltItemId === item.id;
                  const altError = altErrorByItem[item.id];
                  const altResult = altResultsByItem[item.id];

                  return (
                    <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-3.5 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h5 className="text-xs font-semibold text-[#1E1D1B] flex items-center gap-1.5">
                            <Sparkles className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                            <span>Alternatives reals comparades per imatge</span>
                          </h5>
                          {altResult?.visualCriteriaCa && (
                            <p className="text-[11px] text-[#6B6258] break-words mt-0.5">
                              {altResult.visualCriteriaCa}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={isSearchingAlt}
                          onClick={() => void handleFindAlternativesForItem(item, chosenAltStores)}
                          className="px-3.5 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5 shrink-0"
                        >
                          {isSearchingAlt && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{isSearchingAlt ? 'Comparant imatges...' : 'Tornar a cercar'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] text-[#787067] mr-1">Botigues:</span>
                        {favoriteBrands.map((brand) => {
                          const active = chosenAltStores.includes(brand);
                          return (
                            <button
                              key={brand}
                              type="button"
                              onClick={() => handleToggleAltStore(item.id, brand)}
                              className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                                active
                                  ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                  : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9]'
                              }`}
                            >
                              {brand}
                            </button>
                          );
                        })}
                      </div>

                      {altError && (
                        <div className="p-2.5 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] break-words">
                          {altError}
                        </div>
                      )}

                      {isSearchingAlt && !altResult && (
                        <div className="py-6 text-center text-xs text-[#6B6258] flex items-center justify-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-[#78634B]" />
                          <span>Cercant productes reals i comparant-ne les fotografies...</span>
                        </div>
                      )}

                      {altResult && (
                        <div className="space-y-3">
                          {(altResult.referenceImageUsed || altResult.esQuery) && (
                            <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-[#FAF8F5] border border-[#E4DDD2] text-[11px] text-[#6B6258]">
                              {altResult.referenceImageUsed && (
                                <div className="flex items-center gap-2">
                                  <img
                                    src={altResult.referenceImageUsed}
                                    alt="Referència visual"
                                    referrerPolicy="no-referrer"
                                    className="w-8 h-10 object-cover rounded border border-[#DFD6C9]"
                                  />
                                  <span>Imatge de referència per a la comparació</span>
                                </div>
                              )}
                              {altResult.esQuery && (
                                <span className="text-[11px] text-[#787067]">
                                  Cerca botigues: «{altResult.esQuery}»
                                  {altResult.enQuery && altResult.enQuery !== altResult.esQuery
                                    ? ` · «${altResult.enQuery}»`
                                    : ''}
                                </span>
                              )}
                            </div>
                          )}

                          {altResult.alternatives.length > 0 ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              {altResult.alternatives.map((alt) => {
                                const isCurrentChoice =
                                  item.verifiedProduct?.productUrl === alt.productUrl;
                                return (
                                  <div
                                    key={alt.id}
                                    className="p-3 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] flex flex-col justify-between gap-2.5 min-w-0"
                                  >
                                    <div className="flex gap-2.5 min-w-0">
                                      <div className="w-16 h-20 rounded-md overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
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
                                        <p className="text-xs font-medium text-[#3D3833] line-clamp-2 break-words">
                                          {alt.name}
                                        </p>
                                        {alt.color && (
                                          <p className="text-[10px] text-[#787067] truncate">
                                            Color: {alt.color}
                                          </p>
                                        )}
                                        {alt.visualSimilarityScore !== null && (
                                          <p className="text-[10px] font-medium text-[#264D2C]">
                                            {alt.visualSimilarityScore}% similitud visual
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    <p className="text-[11px] text-[#6B6258] leading-snug break-words">
                                      {alt.matchReasonCa}
                                    </p>

                                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#ECE4D8]">
                                      <button
                                        type="button"
                                        onClick={() => handleSelectAlternativeForItem(item, alt)}
                                        className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                                          isCurrentChoice
                                            ? 'bg-[#EDF4EE] text-[#264D2C] border border-[#C3DBC7]'
                                            : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                        }`}
                                      >
                                        {isCurrentChoice ? 'Seleccionada' : 'Triar aquesta opció'}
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
                          ) : (
                            <p className="text-xs text-[#6B6258]">
                              No s'han trobat propostes directes automàtiques per a aquesta combinació; pots obrir les cerques optimitzades a sota.
                            </p>
                          )}

                          {altResult.stores.length > 0 && (
                            <div className="pt-2 border-t border-[#E4DDD2] flex flex-wrap items-center gap-2">
                              <span className="text-[11px] text-[#787067]">Obrir cerca directa:</span>
                              {altResult.stores.map((s) => (
                                <a
                                  key={s.store}
                                  href={s.directSearchUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#FAF8F5] border border-[#DFD6C9] text-[11px] font-medium text-[#595148] hover:text-[#1E1D1B] hover:border-[#8C7B65]"
                                >
                                  <span>{s.store}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Real URL Product Verification Drawer */}
                {isLinkingThis && (
                  <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-4 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-semibold text-[#1E1D1B]">
                        Verificar producte real per URL oficial
                      </h5>
                      <button
                        type="button"
                        onClick={() => {
                          setLinkingItemId(null);
                          setDraftVerified(null);
                          setExtractError(null);
                        }}
                        className="text-xs text-[#787067] cursor-pointer"
                      >
                        {t.inventory.cancel}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block mb-1 text-[#595148]">Marca</label>
                        <select
                          value={productBrand}
                          onChange={(e) => setProductBrand(e.target.value)}
                          className="w-full p-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg"
                        >
                          <option value="">Detectar automàticament</option>
                          {favoriteBrands.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                          {productBrand &&
                            !favoriteBrands.some(
                              (b) => b.toLowerCase() === productBrand.toLowerCase()
                            ) && <option value={productBrand}>{productBrand}</option>}
                        </select>
                      </div>

                      <div className="sm:col-span-3 flex flex-col justify-end min-w-0">
                        <label className="block mb-1 text-[#595148]">
                          URL directa del producte ({productBrand || 'qualsevol botiga'})
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                          <input
                            type="url"
                            value={productUrl}
                            onChange={(e) => setProductUrl(e.target.value)}
                            placeholder="https://www.zara.com/... o qualsevol botiga online"
                            className="flex-1 min-w-0 p-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={isExtracting || !productUrl.trim()}
                            onClick={handleVerifyProductUrl}
                            className="px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            {isExtracting ? 'Llegint fitxa...' : 'Carregar dades'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {extractError && (
                      <div className="p-3 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] text-xs text-[#7A531C] flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span className="break-words">{extractError}</span>
                      </div>
                    )}

                    {draftVerified && (
                      <div className="p-4 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] space-y-3 text-xs min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium text-[#1E1D1B] flex items-center gap-1.5">
                            {draftVerified.verified ? (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-[#2C6E3B] shrink-0" />
                                <span>Fitxa verificada automàticament</span>
                              </>
                            ) : (
                              <span>Completa o confirma les dades reals de la fitxa oficial</span>
                            )}
                          </span>
                          {draftVerified.productId && (
                            <span className="text-[11px] text-[#787067] font-mono break-all">
                              ID: {draftVerified.productId}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                          <div>
                            <label className="block mb-1 text-[#787067]">Marca / Botiga</label>
                            <input
                              type="text"
                              value={draftVerified.brand}
                              onChange={(e) =>
                                setDraftVerified({ ...draftVerified, brand: e.target.value })
                              }
                              placeholder="Ex: eseOese, Zara..."
                              className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block mb-1 text-[#787067]">Nom exacte *</label>
                            <input
                              type="text"
                              value={draftVerified.name}
                              onChange={(e) =>
                                setDraftVerified({ ...draftVerified, name: e.target.value })
                              }
                              className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block mb-1 text-[#787067]">Preu actual (€)</label>
                            <input
                              type="number"
                              step="0.01"
                              value={draftVerified.price ?? ''}
                              onChange={(e) =>
                                setDraftVerified({
                                  ...draftVerified,
                                  price: e.target.value ? Number(e.target.value) : null,
                                })
                              }
                              className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block mb-1 text-[#787067]">Color</label>
                            <input
                              type="text"
                              value={draftVerified.color}
                              onChange={(e) =>
                                setDraftVerified({ ...draftVerified, color: e.target.value })
                              }
                              placeholder="Ex: Cru, Negre..."
                              className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block mb-1 text-[#787067]">URL de la foto oficial</label>
                            <input
                              type="url"
                              value={draftVerified.imageUrl}
                              onChange={(e) =>
                                setDraftVerified({ ...draftVerified, imageUrl: e.target.value })
                              }
                              placeholder="https://..."
                              className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                          <div className="flex items-center gap-3 min-w-0">
                            {draftVerified.imageUrl && (
                              <img
                                src={draftVerified.imageUrl}
                                alt={draftVerified.name || 'Vista prèvia oficial'}
                                referrerPolicy="no-referrer"
                                className="w-12 h-14 object-cover rounded border border-[#DFD6C9] shrink-0"
                              />
                            )}
                            <span className="text-[11px] text-[#787067] break-words">
                              {draftVerified.verificationDetails?.domainMatchesBrand
                                ? 'El domini coincideix amb la marca.'
                                : 'Comprova que la URL pertany a la botiga oficial.'}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleSaveVerifiedProduct(item.id)}
                            className="px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] font-medium cursor-pointer shrink-0"
                          >
                            Desar fitxa verificada
                          </button>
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

      {/* Add Need Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[92vh] bg-[#FAF8F5] rounded-2xl border border-[#E4DDD2] shadow-xl flex flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#E6DFD3] px-6 py-4 shrink-0">
              <h4 className="font-editorial text-2xl text-[#1E1D1B] truncate">
                {t.shopping.addNeed}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="p-1 text-[#787067] hover:text-[#1E1D1B] cursor-pointer shrink-0"
                aria-label="Tancar"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleCreateShoppingItem}
              className="p-6 space-y-4 text-xs overflow-y-auto"
            >
              {/* Smart Store URL Loader */}
              <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] space-y-2.5">
                <label className="flex items-center gap-1.5 font-medium text-[#1E1D1B]">
                  <Globe className="w-3.5 h-3.5 text-[#78634B] shrink-0" />
                  <span>URL de la peça a la botiga online</span>
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={modalProductUrl}
                    onChange={(e) => setModalProductUrl(e.target.value)}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData('text').trim();
                      if (/^https?:\/\//i.test(pasted)) {
                        e.preventDefault();
                        setModalProductUrl(pasted);
                        void handleLoadFromStoreUrl(pasted);
                      }
                    }}
                    placeholder="https://www.zara.com/... o https://shop.mango.com/..."
                    className="flex-1 min-w-0 p-2.5 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={isModalExtracting || !modalProductUrl.trim()}
                    onClick={() => void handleLoadFromStoreUrl()}
                    className="px-4 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] font-medium whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                  >
                    {isModalExtracting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {isModalExtracting ? 'Carregant...' : 'Carregar dades del producte'}
                    </span>
                  </button>
                </div>
                <p className="text-[11px] text-[#787067] leading-relaxed">
                  Enganxa l'enllaç directe del producte per carregar automàticament la fotografia, el preu i les dades reals de la botiga sense inventar res.
                </p>

                {modalExtractError && (
                  <div className="p-2.5 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] text-[11px] text-[#7A531C] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{modalExtractError}</span>
                  </div>
                )}

                {modalVerifiedProduct && (
                  <div className="p-3 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] space-y-2.5">
                    <div className="flex gap-3 items-start min-w-0">
                      <div className="w-16 h-20 rounded-md overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                        {modalVerifiedProduct.imageUrl ? (
                          <img
                            src={modalVerifiedProduct.imageUrl}
                            alt={modalVerifiedProduct.name || 'Producte'}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <ShoppingBag className="w-5 h-5 text-[#8C8378]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#1E1D1B] truncate">
                            {modalVerifiedProduct.brand || 'Botiga'}
                          </span>
                          <span className="font-semibold text-[#1E1D1B] tabular-nums shrink-0">
                            {modalVerifiedProduct.price !== null &&
                            modalVerifiedProduct.price !== undefined
                              ? `${modalVerifiedProduct.price} €`
                              : 'Preu no detectat'}
                          </span>
                        </div>
                        <p className="text-xs text-[#3D3833] break-words">
                          {modalVerifiedProduct.name || 'Nom pendent de confirmar'}
                        </p>
                        {modalVerifiedProduct.color && (
                          <p className="text-[11px] text-[#787067] truncate">
                            Color: {modalVerifiedProduct.color}
                          </p>
                        )}
                      </div>
                    </div>

                    {(!modalVerifiedProduct.imageUrl ||
                      modalVerifiedProduct.price === null ||
                      !modalVerifiedProduct.brand ||
                      !modalVerifiedProduct.verified) && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[#ECE4D8]">
                        <div>
                          <label className="block mb-1 text-[11px] text-[#787067]">
                            Marca / Botiga
                          </label>
                          <input
                            type="text"
                            value={modalVerifiedProduct.brand}
                            onChange={(e) =>
                              setModalVerifiedProduct({
                                ...modalVerifiedProduct,
                                brand: e.target.value,
                              })
                            }
                            placeholder="Ex: eseOese, Mango..."
                            className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block mb-1 text-[11px] text-[#787067]">
                            Preu real de la fitxa (€)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            value={modalVerifiedProduct.price ?? ''}
                            onChange={(e) =>
                              setModalVerifiedProduct({
                                ...modalVerifiedProduct,
                                price: e.target.value ? Number(e.target.value) : null,
                              })
                            }
                            placeholder="Ex: 49.95"
                            className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                          />
                        </div>
                        <div>
                          <label className="block mb-1 text-[11px] text-[#787067]">
                            URL real de la imatge del producte
                          </label>
                          <input
                            type="url"
                            value={modalVerifiedProduct.imageUrl}
                            onChange={(e) =>
                              setModalVerifiedProduct({
                                ...modalVerifiedProduct,
                                imageUrl: e.target.value,
                              })
                            }
                            placeholder="https://..."
                            className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block font-medium text-[#3D3833] mb-1">
                  Peça necessària *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Gavardina beix tall clàssic"
                  className="w-full p-2.5 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[#3D3833] mb-1">
                    {t.inventory.categoryLabel}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CategoryKey)}
                    className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                  >
                    <option value="tops">{t.categories.tops}</option>
                    <option value="bottoms">{t.categories.bottoms}</option>
                    <option value="one_piece">{t.categories.one_piece}</option>
                    <option value="outerwear">{t.categories.outerwear}</option>
                    <option value="footwear">{t.categories.footwear}</option>
                    <option value="bags">{t.categories.bags}</option>
                    <option value="accessories">{t.categories.accessories}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#3D3833] mb-1">
                    Color(s) pendent(s)
                  </label>
                  <input
                    type="text"
                    value={recommendedColor}
                    onChange={(e) => setRecommendedColor(e.target.value)}
                    placeholder="Ex: Camel, Negre"
                    className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#3D3833] mb-1">
                    Prioritat
                  </label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full p-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg"
                  >
                    <option value="high">{t.shopping.priorityHigh}</option>
                    <option value="medium">{t.shopping.priorityMedium}</option>
                    <option value="low">{t.shopping.priorityLow}</option>
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-[#E6DFD3]">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-lg text-[#6B6258] hover:bg-[#EFE9DF] cursor-pointer"
                >
                  {t.inventory.cancel}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] font-medium hover:bg-[#35332F] cursor-pointer"
                >
                  {t.inventory.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
