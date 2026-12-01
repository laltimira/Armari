import React, { useState } from 'react';
import {
  Upload,
  Sparkles,
  ShoppingBag,
  Check,
  Trash2,
  BookmarkCheck,
  AlertCircle,
} from 'lucide-react';
import {
  Garment,
  InspirationLook,
  ShoppingItem,
  Outfit,
  StylePreferences,
  AdaptedOutfitProposal,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { hasNavyBlackConflict } from '../utils/outfitRules';
import { compressUploadedImage } from '../utils/imageCrop';

interface InspirationViewProps {
  inspirations: InspirationLook[];
  garments: Garment[];
  preferences: StylePreferences;
  onSaveInspiration: (look: InspirationLook) => void;
  onDeleteInspiration: (id: string) => void;
  onAddShoppingItem: (item: ShoppingItem) => void;
  onSaveOutfit: (outfit: Outfit) => void;
}

export const InspirationView: React.FC<InspirationViewProps> = ({
  inspirations,
  garments,
  preferences,
  onSaveInspiration,
  onDeleteInspiration,
  onAddShoppingItem,
  onSaveOutfit,
}) => {
  const { t } = useI18n();

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentResult, setCurrentResult] = useState<InspirationLook | null>(null);
  const [activeTab, setActiveTab] = useState<'analyze' | 'history'>('analyze');
  const [addedShoppingMap, setAddedShoppingMap] = useState<Record<number, boolean>>({});
  const [savedAdaptedMap, setSavedAdaptedMap] = useState<Record<number, boolean>>({});

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = async (event) => {
        if (event.target?.result) {
          const rawDataUrl = event.target.result as string;
          const compressed = await compressUploadedImage(rawDataUrl, 960, 0.82);
          setMimeType(compressed.startsWith('data:image/jpeg') ? 'image/jpeg' : file.type || 'image/jpeg');
          setSelectedImage(compressed);
          setCurrentResult(null);
          setAddedShoppingMap({});
          setSavedAdaptedMap({});
          setError(null);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleAnalyzeInspiration = async () => {
    if (!selectedImage) return;
    setIsAnalyzing(true);
    setError(null);

    try {
      const lightweightInventory = garments
        .filter((g) => !g.status || g.status === 'owned')
        .map(({ imageUrl: _imageUrl, ...rest }) => rest);
      const response = await fetch('/api/gemini/analyze-inspiration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: selectedImage,
          mimeType,
          inventory: lightweightInventory,
          preferences,
          language: 'ca',
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await response.json() : null;

      if (!response.ok || !data) {
        if (response.status === 504) {
          throw new Error(
            'El servidor ha trigat massa a analitzar la inspiració (504). Torna-ho a provar en uns segons.'
          );
        }
        throw new Error(
          data?.error || `Error analitzant la inspiració (${response.status}).`
        );
      }

      const newLook: InspirationLook = {
        id: `insp_${Date.now()}`,
        title: data.lookTitle || 'Inspiració analitzada',
        imageUrl: selectedImage,
        aestheticStyle:
          data.aestheticStyle && String(data.aestheticStyle).toLowerCase() !== 'atemporal'
            ? data.aestheticStyle
            : 'Minimalista',
        stylingRule: data.stylingRule || '',
        compatibilityScore: data.compatibilityScore || 0,
        detectedOutfitsCount: data.detectedOutfitsCount || 1,
        deconstructedPieces: data.deconstructedPieces || [],
        missingPiecesShopping: data.missingPiecesShopping || [],
        adaptedOutfits: data.adaptedOutfits || [],
        createdAt: new Date().toISOString(),
      };

      setCurrentResult(newLook);
      onSaveInspiration(newLook);
    } catch (err: any) {
      setError(err.message || "No s'ha pogut analitzar la imatge d'inspiració.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAddMissingToShopping = (piece: any, idx: number) => {
    const item: ShoppingItem = {
      id: `shop_insp_${Date.now()}_${idx}`,
      title: piece.name,
      category: (piece.category || 'tops') as any,
      subcategory: (piece.subcategory || 'shirt') as any,
      recommendedColor: piece.recommendedColor || 'Neutre',
      cutsAndFeatures: piece.keyFeatures || '',
      whyNeeded: piece.whyNeeded,
      gapCovered: piece.gapCovered,
      compatibleGarmentIds: piece.compatibleGarmentIds || [],
      ownedAlternativeId: piece.ownedAlternativeId || undefined,
      ownedAlternativeNote: piece.ownedAlternativeNote || undefined,
      priority: piece.priority === 'high' ? 'high' : piece.priority === 'low' ? 'low' : 'medium',
      unlockedCombosCount: 0,
      referenceImageUrl: currentResult?.imageUrl,
      source: 'inspiration',
      notes: currentResult?.title ? `Inspiració: ${currentResult.title}` : undefined,
      createdAt: new Date().toISOString(),
    };
    onAddShoppingItem(item);
    setAddedShoppingMap((prev) => ({ ...prev, [idx]: true }));
  };

  const handleSaveAdaptedOutfit = (adapted: AdaptedOutfitProposal, idx: number) => {
    const items = [
      adapted.topId,
      adapted.bottomId,
      adapted.onePieceId,
      adapted.outerwearId,
      adapted.footwearId,
      adapted.bagId,
      ...(adapted.accessoryIds || []),
    ].map((id) => getGarment(id));

    if (hasNavyBlackConflict(items).conflict) {
      setError('El blau marí i el negre no es poden combinar (a excepció dels texans).');
      return;
    }

    const outfit: Outfit = {
      id: `outfit_insp_${Date.now()}_${idx}`,
      name: adapted.title,
      topId: adapted.topId || undefined,
      bottomId: adapted.bottomId || undefined,
      onePieceId: adapted.onePieceId || undefined,
      outerwearId: adapted.outerwearId || undefined,
      footwearId: adapted.footwearId || '',
      bagId: adapted.bagId || '',
      accessoryIds: adapted.accessoryIds || [],
      rating: 5,
      favorite: false,
      season: ['primavera', 'estiu', 'tardor', 'hivern'],
      style:
        currentResult?.aestheticStyle &&
        currentResult.aestheticStyle.toLowerCase() !== 'atemporal'
          ? currentResult.aestheticStyle
          : 'Minimalista',
      notes: adapted.explanation,
      harmonyReason: adapted.explanation,
      source: 'ai_inspiration',
      inspirationId: currentResult?.id,
      referenceImage: currentResult?.imageUrl,
      wearCount: 0,
      createdAt: new Date().toISOString(),
    };
    onSaveOutfit(outfit);
    setSavedAdaptedMap((prev) => ({ ...prev, [idx]: true }));
  };

  const getGarment = (id?: string) => (id ? garments.find((g) => g.id === id) : undefined);

  const ownedPieces =
    currentResult?.deconstructedPieces?.filter((p) => p.hasEquivalentInWardrobe) || [];
  const missingPieces = currentResult?.missingPiecesShopping || [];
  const adaptedOutfits = currentResult?.adaptedOutfits || [];

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E6DFD3] pb-4">
        <p className="text-xs sm:text-sm text-[#6B6258] max-w-2xl break-words">
          {t.inspiration.subtitle}
        </p>

        <div className="flex bg-[#EAE2D6] p-1 rounded-lg text-xs shrink-0 self-start sm:self-auto">
          <button
            onClick={() => setActiveTab('analyze')}
            className={`px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
              activeTab === 'analyze'
                ? 'bg-[#FAF8F5] text-[#1E1D1B]'
                : 'text-[#61584F] hover:text-[#1E1D1B]'
            }`}
          >
            Nova anàlisi
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`px-3.5 py-1.5 rounded-md font-medium whitespace-nowrap cursor-pointer ${
              activeTab === 'history'
                ? 'bg-[#FAF8F5] text-[#1E1D1B]'
                : 'text-[#61584F] hover:text-[#1E1D1B]'
            }`}
          >
            Guardades ({inspirations.length})
          </button>
        </div>
      </div>

      {activeTab === 'analyze' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Column: Real Photo Upload */}
          <div className="lg:col-span-4 space-y-4">
            <div className="relative border border-dashed border-[#CFC4B4] rounded-2xl p-8 text-center hover:border-[#78634B] transition-colors bg-[#F4EFE8]">
              <input
                type="file"
                accept="image/*"
                onChange={handleFileUpload}
                className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
              />
              <Upload className="w-6 h-6 mx-auto text-[#78634B] mb-2" />
              <h4 className="text-xs font-semibold text-[#1E1D1B] mb-1">
                {t.inspiration.uploadInspiration}
              </h4>
              <p className="text-[11px] text-[#787067]">
                Pinterest, revistes, looks d&apos;estil o collages
              </p>
            </div>

            {selectedImage && (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden border border-[#E4DDD2] bg-[#EFEAE2]">
                  <img
                    src={selectedImage}
                    alt="Inspiració seleccionada"
                    className="w-full max-h-96 object-contain"
                  />
                </div>

                <button
                  onClick={handleAnalyzeInspiration}
                  disabled={isAnalyzing}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isAnalyzing ? t.inspiration.analyzing : t.inspiration.analyzeBtn}
                  </span>
                </button>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{error}</span>
              </div>
            )}
          </div>

          {/* Right Column: 3 Required Structured Results */}
          <div className="lg:col-span-8 min-w-0">
            {!currentResult && !isAnalyzing && (
              <div className="h-full min-h-[320px] rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] flex flex-col items-center justify-center p-8 text-center space-y-2">
                <h4 className="font-editorial text-2xl text-[#1E1D1B]">
                  Comparació real amb el teu armari
                </h4>
                <p className="text-xs text-[#6B6258] max-w-md leading-relaxed">
                  Puja una imatge i veuràs tres blocs clars: peces que ja tens, peces que et falten i un outfit adaptat amb la teva roba.
                </p>
              </div>
            )}

            {isAnalyzing && (
              <div className="h-full min-h-[320px] rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] flex flex-col items-center justify-center p-8 text-center space-y-3">
                <div className="w-10 h-10 rounded-full border-2 border-[#DFD6C9] border-t-[#1E1D1B] animate-spin" />
                <h4 className="font-editorial text-2xl text-[#1E1D1B]">
                  {t.inspiration.analyzing}
                </h4>
              </div>
            )}

            {currentResult && !isAnalyzing && (
              <div className="space-y-8">
                {/* Summary Header */}
                <div className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#787067]">
                    <span>{currentResult.aestheticStyle}</span>
                    <span className="tabular-nums font-medium text-[#1E1D1B]">
                      {t.inspiration.compatibilityScoreLabel}: {currentResult.compatibilityScore}%
                    </span>
                  </div>
                  <h4 className="font-editorial text-2xl text-[#1E1D1B]">
                    {currentResult.title}
                  </h4>
                  {currentResult.stylingRule && (
                    <p className="text-xs text-[#595148] leading-relaxed">
                      <strong>{t.inspiration.stylingRuleTitle}:</strong> {currentResult.stylingRule}
                    </p>
                  )}
                </div>

                {/* BLOCK 1: PIEZAS QUE YA TENGO */}
                <section className="space-y-3">
                  <h5 className="font-editorial text-xl text-[#1E1D1B] border-b border-[#E6DFD3] pb-2">
                    1. {t.inspiration.ownedSectionTitle} ({ownedPieces.length})
                  </h5>

                  {ownedPieces.length === 0 ? (
                    <p className="text-xs text-[#787067]">
                      No s&apos;han detectat equivalents directes al teu armari actual.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {ownedPieces.map((piece, idx) => {
                        const matched = getGarment(piece.matchedGarmentId);
                        return (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] flex items-center gap-3 min-w-0"
                          >
                            {matched?.imageUrl && (
                              <img
                                src={matched.imageUrl}
                                alt={matched.name}
                                referrerPolicy="no-referrer"
                                className="w-12 h-14 object-cover rounded-lg border border-[#DFD6C9] shrink-0"
                              />
                            )}
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs font-semibold text-[#1E1D1B] truncate">
                                {matched?.name || piece.matchedGarmentName}
                              </p>
                              <p className="text-[11px] text-[#787067] truncate">
                                {piece.descriptionOriginal} · {piece.color}
                              </p>
                              {piece.equivalenceNotes && (
                                <p className="text-[11px] text-[#595148] line-clamp-2 break-words">
                                  {piece.equivalenceNotes}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* BLOCK 2: PECES QUE EM FALTEN */}
                <section className="space-y-3">
                  <h5 className="font-editorial text-xl text-[#1E1D1B] border-b border-[#E6DFD3] pb-2">
                    2. {t.inspiration.missingSectionTitle} ({missingPieces.length})
                  </h5>

                  {missingPieces.length === 0 ? (
                    <p className="text-xs text-[#787067]">
                      Ja tens totes les peces clau per reproduir aquest look.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {missingPieces.map((shop, idx) => {
                        const isAdded = addedShoppingMap[idx];
                        const ownedAlt = getGarment(shop.ownedAlternativeId);
                        return (
                          <div
                            key={idx}
                            className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="text-xs text-[#78634B] break-words">
                                {shop.recommendedColor} ·{' '}
                                {shop.priority === 'high'
                                  ? t.shopping.priorityHigh
                                  : shop.priority === 'low'
                                  ? t.shopping.priorityLow
                                  : t.shopping.priorityMedium}
                              </div>
                              <h6 className="text-sm font-medium text-[#1E1D1B] break-words">
                                {shop.name}
                              </h6>
                              <p className="text-xs text-[#6B6258] break-words">{shop.whyNeeded}</p>
                              {shop.keyFeatures && (
                                <p className="text-[11px] text-[#787067] break-words">{shop.keyFeatures}</p>
                              )}
                              {(ownedAlt || shop.ownedAlternativeNote) && (
                                <p className="text-[11px] text-[#78634B] break-words">
                                  Alternativa al teu armari:{' '}
                                  {ownedAlt ? `${ownedAlt.name}. ` : ''}
                                  {shop.ownedAlternativeNote || ''}
                                </p>
                              )}
                            </div>

                            <button
                              onClick={() => handleAddMissingToShopping(shop, idx)}
                              disabled={isAdded}
                              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                                isAdded
                                  ? 'bg-[#EFE9DF] text-[#595148]'
                                  : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                              }`}
                            >
                              {isAdded ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  <span>{t.inspiration.addedLabel}</span>
                                </>
                              ) : (
                                <>
                                  <ShoppingBag className="w-3.5 h-3.5" />
                                  <span>{t.inspiration.addToShoppingList}</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* BLOCK 3: OUTFIT ADAPTAT AL MEU ARMARI */}
                <section className="space-y-3">
                  <h5 className="font-editorial text-xl text-[#1E1D1B] border-b border-[#E6DFD3] pb-2">
                    3. {t.inspiration.adaptedSectionTitle}
                  </h5>

                  {adaptedOutfits.length === 0 ? (
                    <p className="text-xs text-[#787067]">
                      Afegeix més peces al teu armari per generar un outfit adaptat complet.
                    </p>
                  ) : (
                    <div className="space-y-4">
                      {adaptedOutfits.map((adapted, idx) => {
                        const slotIds = [
                          adapted.onePieceId,
                          adapted.topId,
                          adapted.bottomId,
                          adapted.outerwearId,
                          adapted.footwearId,
                          adapted.bagId,
                          ...(adapted.accessoryIds || []),
                        ].filter(Boolean) as string[];
                        const pieces = slotIds
                          .map((id) => getGarment(id))
                          .filter(Boolean) as Garment[];
                        const isSaved = savedAdaptedMap[idx];

                        return (
                          <div
                            key={idx}
                            className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4"
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="min-w-0">
                                <h6 className="font-editorial text-xl text-[#1E1D1B] break-words">
                                  {adapted.title}
                                </h6>
                                <p className="text-xs text-[#6B6258] mt-1 break-words">
                                  {adapted.explanation}
                                </p>
                              </div>

                              <button
                                onClick={() => handleSaveAdaptedOutfit(adapted, idx)}
                                disabled={isSaved || pieces.length === 0}
                                className={`px-4 py-2 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1.5 ${
                                  isSaved
                                    ? 'bg-[#EAE2D6] text-[#595148]'
                                    : 'bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F]'
                                }`}
                              >
                                <BookmarkCheck className="w-3.5 h-3.5" />
                                <span>
                                  {isSaved
                                    ? t.inspiration.addedLabel
                                    : t.inspiration.saveAdaptedOutfit}
                                </span>
                              </button>
                            </div>

                            {pieces.length > 0 && (
                              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                                {pieces.map((g) => (
                                  <div key={g.id} className="space-y-1">
                                    <div className="aspect-3/4 rounded-lg overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9]">
                                      {g.imageUrl && (
                                        <img
                                          src={g.imageUrl}
                                          alt={g.name}
                                          referrerPolicy="no-referrer"
                                          className="w-full h-full object-cover"
                                        />
                                      )}
                                    </div>
                                    <p className="text-[11px] text-[#1E1D1B] truncate">
                                      {g.name}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {inspirations.length === 0 ? (
            <div className="col-span-full p-12 text-center rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2]">
              <p className="text-sm text-[#6B6258]">
                Encara no hi ha anàlisis d&apos;inspiració guardades.
              </p>
            </div>
          ) : (
            inspirations.map((insp) => (
              <div
                key={insp.id}
                className="rounded-xl overflow-hidden bg-[#FAF8F5] border border-[#E4DDD2] flex flex-col justify-between min-w-0"
              >
                <div className="min-w-0">
                  <div className="aspect-4/3 overflow-hidden bg-[#EFEAE2]">
                    <img
                      src={insp.imageUrl}
                      alt={insp.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 space-y-1.5 min-w-0">
                    <p className="text-[11px] text-[#78634B] truncate">
                      {insp.aestheticStyle} · {insp.compatibilityScore}%
                    </p>
                    <h4 className="font-editorial text-xl text-[#1E1D1B] truncate">
                      {insp.title}
                    </h4>
                    {insp.stylingRule && (
                      <p className="text-xs text-[#6B6258] line-clamp-2 break-words">
                        {insp.stylingRule}
                      </p>
                    )}
                  </div>
                </div>

                <div className="px-4 py-3 border-t border-[#EFE9DF] flex items-center justify-between gap-2">
                  <button
                    onClick={() => {
                      setCurrentResult(insp);
                      setSelectedImage(insp.imageUrl);
                      setActiveTab('analyze');
                    }}
                    className="text-xs font-medium text-[#78634B] hover:text-[#1E1D1B] cursor-pointer"
                  >
                    Veure anàlisi
                  </button>
                  <button
                    onClick={() => onDeleteInspiration(insp.id)}
                    className="p-1.5 text-[#857B72] hover:text-[#9C3B2E] rounded-md cursor-pointer"
                    title="Eliminar"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
