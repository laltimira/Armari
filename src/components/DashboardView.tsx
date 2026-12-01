import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus, Camera, Sparkles, Compass, ShoppingBag, Upload, Cloud, BarChart3, Download, RefreshCw } from 'lucide-react';
import { Garment, Outfit, ShoppingItem, CategoryKey } from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { useFirebase } from '../context/FirebaseContext';
import { storage } from '../services/storage';
import { isDevPreviewOrigin } from '../services/firestoreSync';
import { ActiveTab } from './Sidebar';
import { getSortedCategoryKeys } from '../utils/personalPreferences';

interface DashboardViewProps {
  garments: Garment[];
  outfits: Outfit[];
  shoppingItems: ShoppingItem[];
  setActiveTab: (tab: ActiveTab) => void;
  onOpenAddGarment: () => void;
  onOpenAiAnalysis: () => void;
  onGoToGenerateOutfits: () => void;
  onSelectGarment: (garment: Garment) => void;
  onDataChanged?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  garments,
  outfits,
  shoppingItems,
  setActiveTab,
  onOpenAddGarment,
  onOpenAiAnalysis,
  onGoToGenerateOutfits,
  onSelectGarment,
  onDataChanged,
}) => {
  const { t } = useI18n();
  const {
    user,
    authReady,
    signInWithGoogle,
    syncError,
    isPullingFromProd,
    lastDevPullAt,
    pullProductionToDevReadOnly,
  } = useFirebase();
  const isDevEnvironment = isDevPreviewOrigin();
  const [importError, setImportError] = useState<string | null>(null);
  const [devPullNotice, setDevPullNotice] = useState<string | null>(null);

  const handleQuickImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      const result = storage.importDataWithSummary(event.target?.result as string);
      if (result.success) {
        onDataChanged?.();
      } else {
        setImportError(
          result.error === 'quota_exceeded'
            ? "L'emmagatzematge del navegador és ple."
            : 'Fitxer JSON no vàlid.'
        );
      }
    };
    reader.readAsText(file);
  };

  const ownedGarments = useMemo(
    () => garments.filter((g) => g.status === 'owned'),
    [garments]
  );
  const pendingIncorporate = useMemo(
    () => garments.filter((g) => g.status === 'pending'),
    [garments]
  );

  // Percentage digitalized relative to core 28-piece timeless capsule baseline (or real progress)
  const targetBaseline = 28;
  const digitalizedPercent =
    ownedGarments.length === 0
      ? 0
      : Math.min(100, Math.round((ownedGarments.length / targetBaseline) * 100));

  const categoriesList = useMemo(
    () =>
      getSortedCategoryKeys(
        ['tops', 'bottoms', 'one_piece', 'outerwear', 'footwear', 'bags', 'accessories'],
        t.categories
      ),
    [t.categories]
  );

  const categoryCounts = useMemo(() => {
    return categoriesList.reduce((acc, cat) => {
      acc[cat] = ownedGarments.filter((g) => g.category === cat).length;
      return acc;
    }, {} as Record<CategoryKey, number>);
  }, [ownedGarments]);

  const categoriesWithGaps = useMemo(() => {
    const gaps: { category: CategoryKey; note: string }[] = [];
    if (ownedGarments.length === 0) return gaps;
    if ((categoryCounts.tops || 0) < 3) {
      gaps.push({
        category: 'tops',
        note: 'Poca base superior per rotació',
      });
    }
    if ((categoryCounts.bottoms || 0) + (categoryCounts.one_piece || 0) < 2) {
      gaps.push({
        category: 'bottoms',
        note: 'Falten parts inferiors o vestits',
      });
    }
    if ((categoryCounts.footwear || 0) < 2) {
      gaps.push({
        category: 'footwear',
        note: 'Calçat limitat per combinar',
      });
    }
    return gaps;
  }, [categoryCounts, ownedGarments.length]);

  // Basic realistic combinations count
  const possibleCombos = useMemo(() => {
    const tops = categoryCounts.tops || 0;
    const bottoms = categoryCounts.bottoms || 0;
    const onePieces = categoryCounts.one_piece || 0;
    const footwear = Math.max(1, categoryCounts.footwear || 0);
    const bags = Math.max(1, categoryCounts.bags || 0);
    const baseBodies = tops * bottoms + onePieces;
    if (baseBodies === 0) return 0;
    return baseBodies * footwear * bags;
  }, [categoryCounts]);

  // Approximate real wardrobe value only if user entered prices
  const wardrobeValueInfo = useMemo(() => {
    const priced = ownedGarments.filter((g) => typeof g.price === 'number' && g.price > 0);
    const total = priced.reduce((sum, g) => sum + (g.price || 0), 0);
    return { total, pricedCount: priced.length };
  }, [ownedGarments]);

  const latestGarments = useMemo(
    () =>
      [...ownedGarments]
        .sort(
          (a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        )
        .slice(0, 4),
    [ownedGarments]
  );

  const mostWorn = useMemo(
    () =>
      [...ownedGarments]
        .filter((g) => (g.wearCount || 0) > 0)
        .sort((a, b) => (b.wearCount || 0) - (a.wearCount || 0))
        .slice(0, 3),
    [ownedGarments]
  );

  const leastWorn = useMemo(
    () =>
      [...ownedGarments]
        .sort((a, b) => (a.wearCount || 0) - (b.wearCount || 0))
        .slice(0, 3),
    [ownedGarments]
  );

  const recommendedOutfits = useMemo(() => outfits.slice(0, 3), [outfits]);
  const getGarment = (id?: string) => garments.find((g) => g.id === id);

  return (
    <div className="space-y-10 max-w-6xl mx-auto pb-16">
      {/* Light Minimalist Scandinavian Editorial Intro */}
      <section className="p-6 sm:p-8 rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-xl space-y-2 min-w-0">
          <p className="text-xs text-[#78634B] font-medium tracking-wide break-words">
            {t.app.tagline}
          </p>
          <h1 className="font-editorial text-3xl sm:text-4xl font-normal text-[#1E1D1B] leading-tight break-words">
            El teu armari atemporal, ordenat i llest per vestir.
          </h1>
          <p className="text-xs sm:text-sm text-[#665E55] leading-relaxed break-words">
            {t.dashboard.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={onOpenAiAnalysis}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{t.nav.quickAnalyzeImage}</span>
          </button>

          <button
            onClick={onOpenAddGarment}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FAF8F5] text-[#1E1D1B] text-xs font-medium border border-[#DDD4C6] hover:bg-[#EDE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.nav.quickAddGarment}</span>
          </button>

          <button
            onClick={() => setActiveTab('inspiration')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FAF8F5] text-[#1E1D1B] text-xs font-medium border border-[#DDD4C6] hover:bg-[#EDE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{t.nav.inspiration}</span>
          </button>

          <button
            onClick={onGoToGenerateOutfits}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FAF8F5] text-[#1E1D1B] text-xs font-medium border border-[#DDD4C6] hover:bg-[#EDE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.nav.quickCreateOutfit}</span>
          </button>

          <button
            onClick={() => setActiveTab('analysis')}
            className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FAF8F5] text-[#1E1D1B] text-xs font-medium border border-[#DDD4C6] hover:bg-[#EDE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#78634B]" />
            <span>{t.nav.analysis}</span>
          </button>

          {garments.length === 0 && (
            <label className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#FAF8F5] text-[#78634B] text-xs font-medium border border-[#C9BFA9] hover:bg-[#EDE6DB] transition-colors whitespace-nowrap shrink-0 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{t.preferences.importJson}</span>
              <input
                type="file"
                onChange={handleQuickImportJson}
                className="hidden"
              />
            </label>
          )}
        </div>
      </section>

      {importError && (
        <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E]">
          {importError}
        </div>
      )}

      {authReady && (isDevEnvironment || !user) && (
        <section className="p-4 sm:p-5 rounded-2xl bg-[#FAF8F5] border border-[#DFD6C9] flex flex-col sm:flex-row sm:items-center justify-between gap-4 min-w-0">
          <div className="flex items-start gap-3 min-w-0">
            <div className="p-2 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2] text-[#78634B] shrink-0">
              <Cloud className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 min-w-0">
              <h3 className="text-sm font-medium text-[#1E1D1B] break-words">
                {isDevEnvironment
                  ? 'Entorn de desenvolupament · Còpia de producció (només lectura)'
                  : 'Sincronitza el teu armari entre ordinador i mòbil'}
              </h3>
              <p className="text-xs text-[#6B6258] leading-relaxed break-words">
                {isDevEnvironment
                  ? user
                    ? `Sessió iniciada com a ${user.email || user.displayName}. Les escriptures al núvol estan bloquejades; pots bolcar aquí les dades de producció en qualsevol moment sense modificar producció.${
                        lastDevPullAt
                          ? ` Última còpia: ${new Date(lastDevPullAt).toLocaleString('ca-ES')}.`
                          : ''
                      }`
                    : 'Connecta el teu compte de Google per bolcar automàticament les dades de producció en aquest entorn (només lectura, sense risc de modificar producció) o importa un fitxer JSON.'
                  : "Inicia sessió amb el teu compte de Google a l'ordinador i al mòbil per compartir automàticament totes les peces, outfits i preferències al núvol."}
              </p>
              {devPullNotice && (
                <p className="text-xs text-[#264D2C] font-medium pt-1 break-words">{devPullNotice}</p>
              )}
              {syncError && (
                <p className="text-xs text-[#9C3B2E] pt-1 break-words">{syncError}</p>
              )}
            </div>
          </div>
          {isDevEnvironment ? (
            <button
              type="button"
              disabled={isPullingFromProd}
              onClick={async () => {
                setDevPullNotice(null);
                const result = await pullProductionToDevReadOnly();
                if (result) {
                  onDataChanged?.();
                  setDevPullNotice(
                    `Bolcat de producció completat: ${result.garments} peces, ${result.outfits} outfits, ${result.proposedOutfits} propostes i ${result.shoppingItems} compres.`
                  );
                  setTimeout(() => setDevPullNotice(null), 6000);
                }
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPullingFromProd ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {isPullingFromProd
                  ? 'Bolcant dades...'
                  : user
                    ? 'Bolcar dades de producció'
                    : 'Connectar i bolcar producció'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Connectar amb Google</span>
            </button>
          )}
        </section>
      )}

      {/* Core & Basic Capsule Metrics Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <button
          onClick={() => setActiveTab('inventory')}
          className="text-left p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C9BFA9] transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.totalGarments}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {ownedGarments.length}
          </span>
          {garments.length !== ownedGarments.length && (
            <span className="text-[11px] text-[#787067] block mt-0.5 tabular-nums">
              {garments.length} en total
            </span>
          )}
        </button>

        <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2]">
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.capsuleCompleted}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {digitalizedPercent}%
          </span>
          <div className="mt-2 w-full bg-[#EBE4D8] h-1 rounded-full overflow-hidden">
            <div
              className="bg-[#78634B] h-full transition-all duration-300"
              style={{ width: `${digitalizedPercent}%` }}
            />
          </div>
        </div>

        <button
          onClick={() => setActiveTab('inventory')}
          className="text-left p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C9BFA9] transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.pendingIncorporate}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {pendingIncorporate.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('outfits')}
          className="text-left p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C9BFA9] transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.outfitsCount}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {outfits.length}
          </span>
        </button>

        <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2]">
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.possibleCombos}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {possibleCombos}
          </span>
        </div>

        <button
          onClick={() => setActiveTab('shopping')}
          className="text-left p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C9BFA9] transition-colors cursor-pointer"
        >
          <span className="text-[11px] text-[#787067] block mb-1">
            {t.dashboard.pendingPurchases}
          </span>
          <span className="font-editorial text-3xl text-[#1E1D1B] tabular-nums">
            {shoppingItems.length}
          </span>
        </button>
      </section>

      {/* Categories Breakdown & Gaps */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-[#E6DFD3] pb-2.5">
          <div>
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {t.dashboard.categoryBreakdown}
            </h3>
          </div>
          {wardrobeValueInfo.pricedCount > 0 && (
            <span className="text-xs text-[#6B6258] tabular-nums">
              {t.dashboard.approxValue}: <strong className="text-[#1E1D1B]">{wardrobeValueInfo.total.toFixed(0)} €</strong> ({wardrobeValueInfo.pricedCount} amb preu)
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {categoriesList.map((catKey) => (
            <button
              key={catKey}
              onClick={() => setActiveTab('inventory')}
              className="p-3.5 rounded-xl bg-[#F4EFE8] hover:bg-[#ECE5DA] border border-[#E4DDD2] text-left transition-colors cursor-pointer"
            >
              <span className="text-xs text-[#595148] block truncate">
                {t.categories[catKey]}
              </span>
              <span className="font-editorial text-2xl text-[#1E1D1B] tabular-nums block mt-1">
                {categoryCounts[catKey] || 0}
              </span>
            </button>
          ))}
        </div>

        {categoriesWithGaps.length > 0 && (
          <div className="pt-2 flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#78634B]">
            {categoriesWithGaps.map((g) => (
              <span key={g.category}>
                {t.categories[g.category]} · {g.note}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Recommended Outfits + Shopping Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Recommended Outfits */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#E6DFD3] pb-2.5">
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {t.dashboard.recommendedOutfits}
            </h3>
            <button
              onClick={onGoToGenerateOutfits}
              className="text-xs text-[#78634B] hover:text-[#1E1D1B] flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer"
            >
              <span>{t.outfits.generateAuto}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recommendedOutfits.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3">
              <p className="text-xs text-[#6B6258] leading-relaxed">
                {ownedGarments.length === 0
                  ? t.dashboard.noItemsYet
                  : t.outfits.noOutfits}
              </p>
              <button
                onClick={ownedGarments.length === 0 ? onOpenAddGarment : onGoToGenerateOutfits}
                className="px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] transition-colors cursor-pointer"
              >
                {ownedGarments.length === 0 ? t.nav.quickAddGarment : t.outfits.generateAuto}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {recommendedOutfits.map((outfit) => {
                const previewImgs = [
                  getGarment(outfit.onePieceId)?.imageUrl,
                  getGarment(outfit.topId)?.imageUrl,
                  getGarment(outfit.bottomId)?.imageUrl,
                  getGarment(outfit.footwearId)?.imageUrl,
                  getGarment(outfit.bagId)?.imageUrl,
                ].filter(Boolean) as string[];

                return (
                  <button
                    key={outfit.id}
                    onClick={() => setActiveTab('outfits')}
                    className="w-full text-left p-3.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-between gap-4 transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex -space-x-2 shrink-0">
                        {previewImgs.slice(0, 3).map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-10 h-12 object-contain p-0.5 rounded-md border border-[#E4DDD2] bg-[#F7F3EC]"
                          />
                        ))}
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-medium text-[#1E1D1B] truncate">
                          {outfit.name}
                        </h4>
                        <p className="text-xs text-[#787067] truncate">
                          {outfit.style ? `${outfit.style} · ` : ''}{outfit.wearCount} {t.dashboard.wearTimes}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-[#8C8378] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Shopping Items Needed */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#E6DFD3] pb-2.5">
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {t.dashboard.shoppingPreview}
            </h3>
            <button
              onClick={() => setActiveTab('shopping')}
              className="text-xs text-[#78634B] hover:text-[#1E1D1B] flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer"
            >
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {shoppingItems.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3">
              <p className="text-xs text-[#6B6258] leading-relaxed">
                {t.shopping.noShoppingItems}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setActiveTab('shopping')}
                  className="px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] transition-colors cursor-pointer"
                >
                  {t.nav.shoppingList}
                </button>
                <button
                  onClick={() => setActiveTab('analysis')}
                  className="px-4 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-[#1E1D1B] text-xs font-medium hover:bg-[#EDE6DB] transition-colors cursor-pointer"
                >
                  {t.nav.analysis}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {shoppingItems.slice(0, 3).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setActiveTab('shopping')}
                  className="w-full text-left p-3.5 rounded-xl bg-[#FAF8F5] hover:bg-[#F4EFE8] border border-[#E4DDD2] flex items-center justify-between gap-4 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-12 rounded-md bg-[#F0EAE0] border border-[#E4DDD2] flex items-center justify-center shrink-0 text-[#78634B]">
                      {item.verifiedProduct?.imageUrl ? (
                        <img
                          src={item.verifiedProduct.imageUrl}
                          alt={item.verifiedProduct.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover rounded-md"
                        />
                      ) : (
                        <ShoppingBag className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-sm font-medium text-[#1E1D1B] truncate">
                        {item.title}
                      </h4>
                      <p className="text-xs text-[#787067] truncate">
                        {[
                          item.recommendedColor,
                          item.verifiedProduct?.brand,
                          item.verifiedProduct?.price !== null &&
                          item.verifiedProduct?.price !== undefined
                            ? `${item.verifiedProduct.price} €`
                            : undefined,
                        ]
                          .filter(Boolean)
                          .join(' · ') || t.categories[item.category]}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#8C8378] shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Latest Additions & Wear Balance */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Latest Additions */}
        <section className="space-y-4">
          <div className="flex items-center justify-between border-b border-[#E6DFD3] pb-2.5">
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {t.dashboard.latestAdditions}
            </h3>
            <button
              onClick={() => setActiveTab('inventory')}
              className="text-xs text-[#78634B] hover:text-[#1E1D1B] flex items-center gap-1 font-medium whitespace-nowrap cursor-pointer"
            >
              <span>{t.dashboard.viewAll}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {latestGarments.length === 0 ? (
            <p className="text-xs text-[#787067] py-4">{t.dashboard.noItemsYet}</p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {latestGarments.map((garment) => (
                <button
                  key={garment.id}
                  onClick={() => onSelectGarment(garment)}
                  className="text-left group cursor-pointer"
                >
                  <div className="aspect-3/4 rounded-xl overflow-hidden bg-[#EFEAE2] border border-[#E4DDD2] mb-2">
                    {garment.imageUrl ? (
                      <img
                        src={garment.imageUrl}
                        alt={garment.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
                      />
                    ) : null}
                  </div>
                  <h4 className="text-xs font-medium text-[#1E1D1B] truncate">
                    {garment.name}
                  </h4>
                  <p className="text-[11px] text-[#787067] truncate">
                    {garment.primaryColor}
                    {garment.brand ? ` · ${garment.brand}` : ''}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Most & Least Worn */}
        <section className="space-y-4">
          <div className="border-b border-[#E6DFD3] pb-2.5">
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {t.dashboard.mostWorn} / {t.dashboard.leastWorn}
            </h3>
          </div>

          {ownedGarments.length === 0 ? (
            <p className="text-xs text-[#787067] py-4">{t.dashboard.noItemsYet}</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <span className="text-[11px] font-medium text-[#78634B] block">
                  {t.dashboard.mostWorn}
                </span>
                {mostWorn.length === 0 ? (
                  <p className="text-xs text-[#787067]">
                    Marca outfits com a utilitzats per veure dades.
                  </p>
                ) : (
                  mostWorn.map((g) => (
                    <button
                      key={g.id}
                      onClick={() => onSelectGarment(g)}
                      className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#F4EFE8] hover:bg-[#ECE5DA] text-left cursor-pointer transition-colors"
                    >
                      <span className="text-xs text-[#1E1D1B] truncate pr-2">{g.name}</span>
                      <span className="text-xs text-[#78634B] tabular-nums shrink-0">
                        {g.wearCount} {t.dashboard.wearTimes}
                      </span>
                    </button>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-medium text-[#78634B] block">
                  {t.dashboard.leastWorn}
                </span>
                {leastWorn.map((g) => (
                  <button
                    key={g.id}
                    onClick={() => onSelectGarment(g)}
                    className="w-full flex items-center justify-between p-2.5 rounded-lg bg-[#F4EFE8] hover:bg-[#ECE5DA] text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs text-[#1E1D1B] truncate pr-2">{g.name}</span>
                    <span className="text-xs text-[#787067] tabular-nums shrink-0">
                      {g.wearCount || 0} {t.dashboard.wearTimes}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
