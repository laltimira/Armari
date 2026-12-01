import React, { useState, useEffect } from 'react';
import { Cloud, RefreshCw, AlertTriangle } from 'lucide-react';
import { I18nProvider } from './context/I18nContext';
import { FirebaseProvider, useFirebase } from './context/FirebaseContext';
import { storage } from './services/storage';
import { isDevPreviewOrigin } from './services/firestoreSync';
import { Sidebar, ActiveTab } from './components/Sidebar';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { InventoryView } from './components/InventoryView';
import { InspirationView } from './components/InspirationView';
import { OutfitsView } from './components/OutfitsView';
import { ShoppingListView } from './components/ShoppingListView';
import { PreferencesView } from './components/PreferencesView';
import { WardrobeAnalysisView } from './components/WardrobeAnalysisView';
import { GarmentModal } from './components/GarmentModal';
import { ImageAnalysisModal } from './components/ImageAnalysisModal';
import { OutfitBuilderModal } from './components/OutfitBuilderModal';
import {
  Garment,
  Outfit,
  ProposedOutfit,
  ShoppingItem,
  InspirationLook,
  StylePreferences,
  WardrobeGapItem,
} from './types/wardrobe';
import { isOutfitInDislikedList } from './utils/outfitRules';
import { buildNeedsFromGaps, findReferenceEntryForNeed } from './utils/needsGenerator';
import { computeWardrobeAnalytics } from './utils/wardrobeAnalytics';
import { extractGarmentIdsFromLook } from './utils/wardrobeRotation';

function MainLayout() {
  const [activeTab, setActiveTab] = useState<ActiveTab>(() => {
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      const validTabs: ActiveTab[] = [
        'dashboard',
        'inventory',
        'analysis',
        'inspiration',
        'outfits',
        'shopping',
        'preferences',
      ];
      if (tabParam && validTabs.includes(tabParam as ActiveTab)) {
        return tabParam as ActiveTab;
      }
    } catch {
      // Ignore invalid URL query params
    }
    return 'dashboard';
  });
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mcw_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [isReconcilingSync, setIsReconcilingSync] = useState(false);
  const {
    user,
    syncError,
    cloudGarmentsCount,
    pendingLocalGarmentsCount,
    syncLocalToCloudNow,
    discardLocalOnlyGarments,
  } = useFirebase();

  const handleToggleSidebarCollapse = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('mcw_sidebar_collapsed', String(next));
      } catch {
        // Ignore storage error
      }
      return next;
    });
  };

  const filterDislikedProposals = (list: ProposedOutfit[]): ProposedOutfit[] => {
    const dislikedRecords = storage.getDislikedProposals();
    if (dislikedRecords.length === 0) return list;
    const dislikedSet = new Set<string>();
    dislikedRecords.forEach((d) => {
      if (d.exactSignature) dislikedSet.add(d.exactSignature);
      if (d.coreSignature) dislikedSet.add(d.coreSignature);
    });
    return list.filter((p) => !isOutfitInDislikedList(p, dislikedSet));
  };

  const [garments, setGarments] = useState<Garment[]>(storage.getGarments());
  const [outfits, setOutfits] = useState<Outfit[]>(storage.getOutfits());
  const [proposals, setProposals] = useState<ProposedOutfit[]>(() =>
    filterDislikedProposals(storage.getProposedOutfits())
  );
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>(
    storage.getShoppingItems()
  );
  const [inspirations, setInspirations] = useState<InspirationLook[]>(
    storage.getInspirations()
  );
  const [preferences, setPreferences] = useState<StylePreferences>(
    storage.getPreferences()
  );

  const [isGarmentModalOpen, setIsGarmentModalOpen] = useState(false);
  const [selectedGarmentForEdit, setSelectedGarmentForEdit] =
    useState<Garment | null>(null);
  const [prefillGarmentForNew, setPrefillGarmentForNew] =
    useState<Partial<Garment> | null>(null);
  const [pendingNeedForNewGarment, setPendingNeedForNewGarment] =
    useState<ShoppingItem | null>(null);
  const [isAiAnalysisModalOpen, setIsAiAnalysisModalOpen] = useState(false);
  const [isOutfitBuilderModalOpen, setIsOutfitBuilderModalOpen] = useState(false);
  const [selectedOutfitForEdit, setSelectedOutfitForEdit] =
    useState<Outfit | null>(null);
  const [selectedProposalForEdit, setSelectedProposalForEdit] =
    useState<ProposedOutfit | null>(null);

  const refreshDataFromStorage = () => {
    setGarments(storage.getGarments());
    setOutfits(storage.getOutfits());
    setProposals(filterDislikedProposals(storage.getProposedOutfits()));
    setShoppingItems(storage.getShoppingItems());
    setInspirations(storage.getInspirations());
    const nextPrefs = storage.getPreferences();
    setPreferences((prev) =>
      JSON.stringify(prev) === JSON.stringify(nextPrefs) ? prev : nextPrefs
    );
  };

  useEffect(() => {
    window.addEventListener('mcw_storage_updated', refreshDataFromStorage);
    return () =>
      window.removeEventListener('mcw_storage_updated', refreshDataFromStorage);
  }, []);

  const reconcileNeedAfterGarmentMatch = (need: ShoppingItem, latestGarments: Garment[]) => {
    if (need.source !== 'capsule_gap') {
      storage.deleteShoppingItem(need.id);
      return;
    }

    const referenceProfile = storage.getReferenceWardrobeProfile();
    const entry = findReferenceEntryForNeed(need, referenceProfile.entries);
    if (!entry) {
      storage.deleteShoppingItem(need.id);
      return;
    }

    const report = computeWardrobeAnalytics({
      garments: latestGarments,
      referenceProfile,
      dismissedDuplicates: storage.getDismissedDuplicates(),
      preferences: storage.getPreferences(),
    });
    const remainingGap = report.gaps.items.find((g) => g.entryId === entry.id);

    if (!remainingGap) {
      storage.deleteShoppingItem(need.id);
      return;
    }

    const updated = buildNeedsFromGaps({
      gaps: [remainingGap],
      existingItems: storage.getShoppingItems(),
    });
    if (updated.itemsToSave.length > 0) {
      storage.saveShoppingItemsBatch(updated.itemsToSave);
    }
  };

  const attachReferenceTagToGarment = (garment: Garment, entryId: string): Garment => {
    const refTag = `ref:${entryId}`;
    const currentTags = Array.isArray(garment.tags) ? garment.tags : [];
    if (currentTags.includes(refTag)) return garment;
    const nextTags =
      currentTags.length >= 30
        ? [...currentTags.slice(0, 29), refTag]
        : [...currentTags, refTag];
    return {
      ...garment,
      tags: nextTags,
      updatedAt: new Date().toISOString(),
    };
  };

  const handleSaveGarment = (garment: Garment) => {
    const linkedNeed = !selectedGarmentForEdit ? pendingNeedForNewGarment : null;
    let garmentToSave = garment;

    if (linkedNeed && linkedNeed.source === 'capsule_gap') {
      const entry = findReferenceEntryForNeed(
        linkedNeed,
        storage.getReferenceWardrobeProfile().entries
      );
      if (entry) {
        garmentToSave = attachReferenceTagToGarment(garmentToSave, entry.id);
      }
    }

    storage.saveGarment(garmentToSave);

    if (linkedNeed) {
      reconcileNeedAfterGarmentMatch(linkedNeed, storage.getGarments());
      setPendingNeedForNewGarment(null);
      setPrefillGarmentForNew(null);
    }

    refreshDataFromStorage();
  };

  const handleSaveGarmentsBatch = (newGarments: Garment[]) => {
    newGarments.forEach((g) => storage.saveGarment(g));
    refreshDataFromStorage();
    setActiveTab('inventory');
  };

  const handleDeleteGarment = (id: string) => {
    storage.deleteGarment(id);
    refreshDataFromStorage();
  };

  const handleDuplicateGarment = (id: string) => {
    storage.duplicateGarment(id);
    refreshDataFromStorage();
  };

  const handleToggleArchiveGarment = (id: string) => {
    const target = storage.getGarments().find((g) => g.id === id);
    if (!target) return;
    const nextStatus = target.status === 'archived' ? 'owned' : 'archived';
    storage.saveGarment({
      ...target,
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });
    refreshDataFromStorage();
  };

  const handleEditGarment = (garment: Garment) => {
    setPrefillGarmentForNew(null);
    setPendingNeedForNewGarment(null);
    setSelectedGarmentForEdit(garment);
    setIsGarmentModalOpen(true);
  };

  const handleOpenNewGarmentModal = () => {
    setSelectedGarmentForEdit(null);
    setPrefillGarmentForNew(null);
    setPendingNeedForNewGarment(null);
    setIsGarmentModalOpen(true);
  };

  const handleLinkNeedToGarment = (need: ShoppingItem, garment: Garment) => {
    if (need.source === 'capsule_gap') {
      const entry = findReferenceEntryForNeed(
        need,
        storage.getReferenceWardrobeProfile().entries
      );
      if (entry) {
        const updatedGarment = attachReferenceTagToGarment(garment, entry.id);
        storage.saveGarment(updatedGarment);
      }
    }
    reconcileNeedAfterGarmentMatch(need, storage.getGarments());
    refreshDataFromStorage();
  };

  const handleCreateGarmentFromNeed = (need: ShoppingItem) => {
    const firstColor =
      (need.recommendedColor || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean)[0] || '';
    setSelectedGarmentForEdit(null);
    setPrefillGarmentForNew({
      name: need.title,
      category: need.category,
      subcategory: need.subcategory,
      primaryColor: firstColor,
      status: 'owned',
    });
    setPendingNeedForNewGarment(need);
    setIsGarmentModalOpen(true);
  };

  const handleAddGarmentsFromAi = (newGarments: Garment[]) => {
    newGarments.forEach((g) => storage.saveGarment(g));
    refreshDataFromStorage();
    setActiveTab('inventory');
  };

  const handleAddShoppingItemsFromAi = (newItems: ShoppingItem[]) => {
    newItems.forEach((item) => storage.saveShoppingItem(item));
    refreshDataFromStorage();
  };

  const handleSaveOutfit = (outfit: Outfit) => {
    storage.saveOutfit(outfit);
    refreshDataFromStorage();
  };

  const handleDeleteOutfit = (id: string) => {
    storage.deleteOutfit(id);
    refreshDataFromStorage();
  };

  const handleDuplicateOutfit = (id: string) => {
    storage.duplicateOutfit(id);
    refreshDataFromStorage();
  };

  const handleEditOutfit = (outfit: Outfit) => {
    setSelectedProposalForEdit(null);
    setSelectedOutfitForEdit(outfit);
    setIsOutfitBuilderModalOpen(true);
  };

  const handleOpenNewOutfitModal = () => {
    setSelectedProposalForEdit(null);
    setSelectedOutfitForEdit(null);
    setIsOutfitBuilderModalOpen(true);
  };

  const handleUpdateProposals = (next: ProposedOutfit[]) => {
    storage.saveProposedOutfits(next);
    refreshDataFromStorage();
  };

  const handleEditProposal = (proposal: ProposedOutfit) => {
    setSelectedOutfitForEdit(null);
    setSelectedProposalForEdit(proposal);
    setIsOutfitBuilderModalOpen(true);
  };

  const handleSaveProposal = (updated: ProposedOutfit) => {
    const current = storage.getProposedOutfits();
    const prev = current.find((p) => p.tempId === updated.tempId);
    if (updated.feedback === 'dislike') {
      storage.addDislikedProposal(updated);
      const remaining = current.filter((p) => p.tempId !== updated.tempId);
      storage.saveProposedOutfits(remaining);
      refreshDataFromStorage();
      return;
    }
    const exists = Boolean(prev);
    const next = exists
      ? current.map((p) => (p.tempId === updated.tempId ? updated : p))
      : [updated, ...current];
    storage.saveProposedOutfits(next);

    if (
      (updated.feedback === 'like' || updated.feedback === 'love') &&
      prev?.feedback !== updated.feedback
    ) {
      const garmentIds = extractGarmentIdsFromLook(updated);
      const allGarments = storage.getGarments();
      const items = garmentIds
        .map((id) => allGarments.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      storage.recordProposalFeedbackStats(garmentIds, updated.feedback);
      if (items.length > 0) {
        storage.recordPositiveOutfitLearning({
          items,
          style: updated.style,
          occasion: updated.occasion,
          strength: updated.feedback,
        });
      }
    }

    refreshDataFromStorage();
  };

  const handleAcceptProposalToOutfits = (prop: ProposedOutfit) => {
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
      accessoryIds: prop.accessoryIds || [],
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
      season:
        prop.season && prop.season.length > 0
          ? prop.season
          : ['primavera', 'estiu', 'tardor', 'hivern'],
      style:
        prop.style && prop.style.toLowerCase() !== 'atemporal'
          ? prop.style
          : preferences.predominantStyle || 'Minimalista',
      occasion: prop.occasion,
      notes: prop.stylingNote,
      harmonyReason: prop.harmonyReason,
      source: 'ai_auto',
      wearCount: 0,
      createdAt: new Date().toISOString(),
    };
    storage.saveOutfit(newOutfit);
    if (prop.feedback === 'like' || prop.feedback === 'love' || newOutfit.favorite) {
      const garmentIds = extractGarmentIdsFromLook(newOutfit);
      const allGarments = storage.getGarments();
      const items = garmentIds
        .map((id) => allGarments.find((g) => g.id === id))
        .filter((g): g is Garment => Boolean(g));
      const strength: 'like' | 'love' = prop.feedback === 'like' ? 'like' : 'love';
      storage.recordProposalFeedbackStats(garmentIds, strength);
      if (items.length > 0) {
        storage.recordPositiveOutfitLearning({
          items,
          style: newOutfit.style,
          occasion: newOutfit.occasion,
          strength,
        });
      }
    }
    const next = storage.getProposedOutfits().filter((p) => p.tempId !== prop.tempId);
    storage.saveProposedOutfits(next);
    refreshDataFromStorage();
  };

  const handleRecordOutfitWorn = (outfitId: string) => {
    storage.recordOutfitWorn(outfitId);
    refreshDataFromStorage();
  };

  const handleToggleOutfitFavorite = (outfit: Outfit) => {
    const nextFav = !outfit.favorite;
    storage.saveOutfit({
      ...outfit,
      favorite: nextFav,
      feedback: nextFav
        ? 'love'
        : outfit.feedback === 'love'
        ? undefined
        : outfit.feedback,
      rating: nextFav ? 5 : outfit.feedback === 'like' ? 4 : outfit.feedback === 'dislike' ? 1 : 3,
    });
    refreshDataFromStorage();
  };

  const handleSaveInspiration = (look: InspirationLook) => {
    storage.saveInspiration(look);
    refreshDataFromStorage();
  };

  const handleDeleteInspiration = (id: string) => {
    storage.deleteInspiration(id);
    refreshDataFromStorage();
  };

  const handleAddShoppingItem = (item: ShoppingItem) => {
    storage.saveShoppingItem(item);
    refreshDataFromStorage();
  };

  const handleDeleteShoppingItem = (id: string) => {
    storage.deleteShoppingItem(id);
    refreshDataFromStorage();
  };

  const handleUpdateShoppingItem = (item: ShoppingItem) => {
    storage.saveShoppingItem(item);
    refreshDataFromStorage();
  };

  const handleSaveShoppingItemsBatch = (items: ShoppingItem[]) => {
    storage.saveShoppingItemsBatch(items);
    refreshDataFromStorage();
  };

  const handleDeleteShoppingItemsBatch = (ids: string[]) => {
    storage.deleteShoppingItemsBatch(ids);
    refreshDataFromStorage();
  };

  const handleGenerateNeedsFromGaps = (gaps: WardrobeGapItem[]) => {
    const result = buildNeedsFromGaps({
      gaps,
      garments,
      existingItems: storage.getShoppingItems(),
    });
    if (result.itemsToSave.length > 0) {
      storage.saveShoppingItemsBatch(result.itemsToSave);
      refreshDataFromStorage();
    }
    return { added: result.addedCount, updated: result.updatedCount };
  };

  const handleSavePreferences = (prefs: StylePreferences) => {
    storage.savePreferences(prefs);
    refreshDataFromStorage();
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1E1D1B] flex">
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={handleToggleSidebarCollapse}
        onOpenAddGarment={handleOpenNewGarmentModal}
        onOpenAiAnalysis={() => setIsAiAnalysisModalOpen(true)}
        garmentsCount={garments.filter((g) => g.status !== 'archived').length}
        outfitsCount={outfits.length}
        shoppingCount={shoppingItems.length}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-[padding] duration-200 ${
          isSidebarCollapsed ? 'lg:pl-20' : 'lg:pl-68'
        }`}
      >
        <Header
          activeTab={activeTab}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onOpenAddGarment={handleOpenNewGarmentModal}
          onOpenAiAnalysis={() => setIsAiAnalysisModalOpen(true)}
          onGenerateOutfits={() => setActiveTab('outfits')}
        />

        <main className="flex-1 p-5 sm:p-8 overflow-y-auto">
          {((!isDevPreviewOrigin() && user && pendingLocalGarmentsCount > 0) ||
            (user && syncError)) && (
            <div className="max-w-6xl mx-auto mb-6 space-y-2">
              {!isDevPreviewOrigin() && pendingLocalGarmentsCount > 0 && (
                <div className="p-4 rounded-xl bg-[#FAF2E4] border border-[#E6D4B5] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Cloud className="w-4 h-4 text-[#78634B] shrink-0 mt-0.5" />
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-medium text-[#1E1D1B] break-words">
                        Hi ha {pendingLocalGarmentsCount}{' '}
                        {pendingLocalGarmentsCount === 1
                          ? 'peça guardada només en aquest dispositiu'
                          : 'peces guardades només en aquest dispositiu'}{' '}
                        que encara no són al núvol ({garments.length} en local ·{' '}
                        {cloudGarmentsCount ?? '—'} al núvol).
                      </p>
                      <p className="text-[11px] text-[#6B6258] break-words">
                        Pots pujar-les al núvol sense sobreescriure les peces existents o quedar-te només amb les del núvol perquè tots els dispositius mostrin el mateix comptador.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isReconcilingSync}
                      onClick={async () => {
                        setIsReconcilingSync(true);
                        await syncLocalToCloudNow();
                        refreshDataFromStorage();
                        setIsReconcilingSync(false);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isReconcilingSync ? 'animate-spin' : ''}`}
                      />
                      <span>Pujar al núvol</span>
                    </button>
                    <button
                      type="button"
                      disabled={isReconcilingSync}
                      onClick={() => {
                        discardLocalOnlyGarments();
                        refreshDataFromStorage();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#59524A] hover:bg-[#EFE9DF] disabled:opacity-50 cursor-pointer"
                    >
                      Usar només les {cloudGarmentsCount ?? ''} del núvol
                    </button>
                  </div>
                </div>
              )}

              {syncError && (
                <div className="p-3.5 rounded-xl bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">{syncError}</span>
                </div>
              )}
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              garments={garments}
              outfits={outfits}
              shoppingItems={shoppingItems}
              setActiveTab={setActiveTab}
              onOpenAddGarment={handleOpenNewGarmentModal}
              onOpenAiAnalysis={() => setIsAiAnalysisModalOpen(true)}
              onGoToGenerateOutfits={() => setActiveTab('outfits')}
              onSelectGarment={handleEditGarment}
              onDataChanged={refreshDataFromStorage}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              garments={garments}
              onOpenAddGarment={handleOpenNewGarmentModal}
              onOpenAiAnalysis={() => setIsAiAnalysisModalOpen(true)}
              onEditGarment={handleEditGarment}
              onDuplicateGarment={handleDuplicateGarment}
              onToggleArchiveGarment={handleToggleArchiveGarment}
              onDeleteGarment={handleDeleteGarment}
              searchQuery={searchQuery}
              setSearchQuery={setSearchQuery}
            />
          )}

          {activeTab === 'analysis' && (
            <WardrobeAnalysisView
              garments={garments}
              preferences={preferences}
              onEditGarment={handleEditGarment}
              onSaveGarment={handleSaveGarment}
              onOpenAddGarment={handleOpenNewGarmentModal}
              onNavigate={setActiveTab}
              onGenerateNeedsFromGaps={handleGenerateNeedsFromGaps}
            />
          )}

          {activeTab === 'inspiration' && (
            <InspirationView
              inspirations={inspirations}
              garments={garments}
              preferences={preferences}
              onSaveInspiration={handleSaveInspiration}
              onDeleteInspiration={handleDeleteInspiration}
              onAddShoppingItem={handleAddShoppingItem}
              onSaveOutfit={handleSaveOutfit}
            />
          )}

          {activeTab === 'outfits' && (
            <OutfitsView
              outfits={outfits}
              proposals={proposals}
              garments={garments}
              preferences={preferences}
              inspirations={inspirations}
              onOpenCreateOutfit={handleOpenNewOutfitModal}
              onEditOutfit={handleEditOutfit}
              onEditProposal={handleEditProposal}
              onUpdateProposals={handleUpdateProposals}
              onSaveOutfit={handleSaveOutfit}
              onDuplicateOutfit={handleDuplicateOutfit}
              onDeleteOutfit={handleDeleteOutfit}
              onRecordWorn={handleRecordOutfitWorn}
              onToggleFavorite={handleToggleOutfitFavorite}
              onAddShoppingItem={handleAddShoppingItem}
            />
          )}

          {activeTab === 'shopping' && (
            <ShoppingListView
              items={shoppingItems}
              garments={garments}
              preferences={preferences}
              onAddItem={handleAddShoppingItem}
              onSaveItemsBatch={handleSaveShoppingItemsBatch}
              onDeleteItem={handleDeleteShoppingItem}
              onDeleteItemsBatch={handleDeleteShoppingItemsBatch}
              onUpdateItem={handleUpdateShoppingItem}
              onUpdatePreferences={handleSavePreferences}
              onLinkNeedToGarment={handleLinkNeedToGarment}
              onCreateGarmentFromNeed={handleCreateGarmentFromNeed}
            />
          )}

          {activeTab === 'preferences' && (
            <PreferencesView
              preferences={preferences}
              garments={garments}
              onSavePreferences={handleSavePreferences}
              onDataChanged={refreshDataFromStorage}
            />
          )}
        </main>
      </div>

      <GarmentModal
        isOpen={isGarmentModalOpen}
        onClose={() => {
          setIsGarmentModalOpen(false);
          setPrefillGarmentForNew(null);
          setPendingNeedForNewGarment(null);
        }}
        onSave={handleSaveGarment}
        onSaveBatch={handleSaveGarmentsBatch}
        onDelete={handleDeleteGarment}
        initialGarment={selectedGarmentForEdit}
        prefillGarment={prefillGarmentForNew}
        existingGarments={garments}
      />

      <ImageAnalysisModal
        isOpen={isAiAnalysisModalOpen}
        onClose={() => setIsAiAnalysisModalOpen(false)}
        existingGarments={garments}
        onAddGarments={handleAddGarmentsFromAi}
        onAddShoppingItems={handleAddShoppingItemsFromAi}
      />

      <OutfitBuilderModal
        isOpen={isOutfitBuilderModalOpen}
        onClose={() => {
          setIsOutfitBuilderModalOpen(false);
          setSelectedProposalForEdit(null);
        }}
        garments={garments}
        onSaveOutfit={handleSaveOutfit}
        initialOutfit={selectedOutfitForEdit}
        initialProposal={selectedProposalForEdit}
        onSaveProposal={handleSaveProposal}
        onAcceptProposal={handleAcceptProposalToOutfits}
      />
    </div>
  );
}

export default function App() {
  return (
    <I18nProvider>
      <FirebaseProvider>
        <MainLayout />
      </FirebaseProvider>
    </I18nProvider>
  );
}
