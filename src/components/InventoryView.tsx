import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Camera,
  Copy,
  Edit2,
  Trash2,
  SlidersHorizontal,
  X,
  Shirt,
  AlertCircle,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import {
  Garment,
  CategoryKey,
  Season,
  GarmentStatus,
  OccasionKey,
  FormalityLevel,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import {
  OCCASION_OPTIONS,
  FORMALITY_OPTIONS,
  GARMENT_STYLE_OPTIONS,
  normalizeStylesList,
  normalizeOccasionsList,
  normalizeFormalityLevels,
  formatFormalityLabel,
} from '../utils/garmentPrefill';
import {
  hasAtemporalSeason,
  UNIFIED_WARDROBE_COLORS,
  getUnifiedGarmentColorKeys,
} from '../utils/outfitRules';
import {
  getSortedCategoryKeys,
  groupAndSortGarmentsByCategory,
} from '../utils/personalPreferences';

interface InventoryViewProps {
  garments: Garment[];
  onOpenAddGarment: () => void;
  onOpenAiAnalysis: () => void;
  onEditGarment: (garment: Garment) => void;
  onDuplicateGarment: (id: string) => void;
  onToggleArchiveGarment: (id: string) => void;
  onDeleteGarment: (id: string) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
}

const FILTER_SEASONS: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];
const FILTER_STATUSES: GarmentStatus[] = ['owned', 'pending', 'archived', 'discarded'];
const FILTER_CATEGORIES: CategoryKey[] = [
  'tops',
  'bottoms',
  'one_piece',
  'outerwear',
  'footwear',
  'bags',
  'accessories',
];

interface FilterChipOption {
  value: string;
  label: string;
  swatchHex?: string;
}

interface FilterChipGroupProps {
  label: string;
  allLabel: string;
  selectedValues: string[];
  options: FilterChipOption[];
  onClear: () => void;
  onToggle: (value: string) => void;
  feminineCount?: boolean;
}

const FilterChipGroup: React.FC<FilterChipGroupProps> = ({
  label,
  allLabel,
  selectedValues,
  options,
  onClear,
  onToggle,
  feminineCount = false,
}) => {
  const countLabel =
    selectedValues.length === 0
      ? allLabel
      : `${selectedValues.length} ${
          selectedValues.length === 1
            ? feminineCount
              ? 'seleccionada'
              : 'seleccionat'
            : feminineCount
              ? 'seleccionades'
              : 'seleccionats'
        }`;

  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] font-medium text-[#5A524A]">
          {label} <span className="font-normal text-[#787067]">(multiselecció)</span>
        </label>
        <span className="text-[11px] text-[#787067] tabular-nums">{countLabel}</span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={onClear}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
            selectedValues.length === 0
              ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
              : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
          }`}
        >
          {allLabel}
        </button>
        {options.map((opt) => {
          const active = selectedValues.includes(opt.value);
          return (
            <button
              type="button"
              key={opt.value}
              onClick={() => onToggle(opt.value)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                active
                  ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                  : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
              }`}
            >
              {opt.swatchHex && (
                <span
                  className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                  style={{ backgroundColor: opt.swatchHex }}
                />
              )}
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

export const InventoryView: React.FC<InventoryViewProps> = ({
  garments,
  onOpenAddGarment,
  onOpenAiAnalysis,
  onEditGarment,
  onDuplicateGarment,
  onToggleArchiveGarment,
  onDeleteGarment,
  searchQuery,
  setSearchQuery,
}) => {
  const { t } = useI18n();

  const [archiveScope, setArchiveScope] = useState<'active' | 'archived'>('active');
  const [selectedCategories, setSelectedCategories] = useState<CategoryKey[]>([]);
  const [selectedColors, setSelectedColors] = useState<string[]>([]);
  const [selectedStyles, setSelectedStyles] = useState<string[]>([]);
  const [selectedSeasons, setSelectedSeasons] = useState<Season[]>([]);
  const [selectedOccasions, setSelectedOccasions] = useState<OccasionKey[]>([]);
  const [selectedFormalities, setSelectedFormalities] = useState<FormalityLevel[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<GarmentStatus[]>([]);
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const toggleInList = <T extends string>(
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    value: T
  ) => {
    setter((prev) =>
      prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value]
    );
  };

  const activeGarmentsCount = useMemo(
    () => garments.filter((g) => g.status !== 'archived').length,
    [garments]
  );

  const archivedGarmentsCount = useMemo(
    () => garments.filter((g) => g.status === 'archived').length,
    [garments]
  );

  const scopedGarments = useMemo(() => {
    if (selectedStatuses.length > 0) {
      return garments;
    }
    return archiveScope === 'archived'
      ? garments.filter((g) => g.status === 'archived')
      : garments.filter((g) => g.status !== 'archived');
  }, [garments, archiveScope, selectedStatuses]);

  const availableUnifiedColors = useMemo(() => {
    const presentKeys = new Set<string>();
    scopedGarments.forEach((g) => {
      getUnifiedGarmentColorKeys(g).forEach((k) => presentKeys.add(k));
    });
    return UNIFIED_WARDROBE_COLORS.filter((c) => presentKeys.has(c.key));
  }, [scopedGarments]);

  // Duplicate detection map (same subcategory + similar color among active wardrobe)
  const duplicateIds = useMemo(() => {
    const counts = new Map<string, string[]>();
    garments
      .filter((g) => g.status !== 'discarded' && g.status !== 'archived')
      .forEach((g) => {
        const key = `${g.category}:${g.subcategory}:${g.primaryColor.trim().toLowerCase()}`;
        const list = counts.get(key) || [];
        list.push(g.id);
        counts.set(key, list);
      });
    const flagged = new Set<string>();
    counts.forEach((ids) => {
      if (ids.length > 1) ids.forEach((id) => flagged.add(id));
    });
    return flagged;
  }, [garments]);

  const filteredGarments = useMemo(() => {
    return scopedGarments.filter((g) => {
      if (selectedCategories.length > 0 && !selectedCategories.includes(g.category)) {
        return false;
      }
      if (selectedColors.length > 0) {
        const garmentColorKeys = getUnifiedGarmentColorKeys(g);
        if (!selectedColors.some((c) => garmentColorKeys.includes(c))) {
          return false;
        }
      }
      if (selectedStyles.length > 0) {
        const garmentStyles = normalizeStylesList(g.style);
        if (!selectedStyles.some((st) => garmentStyles.includes(st))) {
          return false;
        }
      }
      if (
        selectedSeasons.length > 0 &&
        !hasAtemporalSeason(selectedSeasons) &&
        !hasAtemporalSeason(g.season) &&
        !selectedSeasons.some((s) => g.season?.includes(s))
      ) {
        return false;
      }
      if (selectedOccasions.length > 0) {
        const garmentOccasions = normalizeOccasionsList(g.occasions);
        if (!selectedOccasions.some((occ) => garmentOccasions.includes(occ))) {
          return false;
        }
      }
      if (selectedFormalities.length > 0) {
        const garmentFormalities = normalizeFormalityLevels(g.formality);
        if (!selectedFormalities.some((f) => garmentFormalities.includes(f))) {
          return false;
        }
      }
      if (selectedStatuses.length > 0 && !selectedStatuses.includes(g.status)) {
        return false;
      }

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const styleStr = Array.isArray(g.style) ? g.style.join(' ') : g.style || '';
        const occStr = (g.occasions || []).join(' ');
        const formStr = formatFormalityLabel(g.formality);
        return (
          g.name.toLowerCase().includes(query) ||
          (g.brand || '').toLowerCase().includes(query) ||
          (g.material || '').toLowerCase().includes(query) ||
          styleStr.toLowerCase().includes(query) ||
          occStr.toLowerCase().includes(query) ||
          formStr.toLowerCase().includes(query) ||
          g.primaryColor.toLowerCase().includes(query) ||
          (g.tags || []).some((tag) => tag.toLowerCase().includes(query))
        );
      }

      return true;
    });
  }, [
    scopedGarments,
    selectedCategories,
    selectedColors,
    selectedStyles,
    selectedSeasons,
    selectedOccasions,
    selectedFormalities,
    selectedStatuses,
    searchQuery,
  ]);

  const sortedFilterCategories = useMemo(
    () => getSortedCategoryKeys(FILTER_CATEGORIES, t.categories),
    [t.categories]
  );

  const groupedFilteredGarments = useMemo(
    () => groupAndSortGarmentsByCategory(filteredGarments, t.categories),
    [filteredGarments, t.categories]
  );

  const activePanelFilterCount =
    (selectedColors.length > 0 ? 1 : 0) +
    (selectedStyles.length > 0 ? 1 : 0) +
    (selectedSeasons.length > 0 ? 1 : 0) +
    (selectedOccasions.length > 0 ? 1 : 0) +
    (selectedFormalities.length > 0 ? 1 : 0) +
    (selectedStatuses.length > 0 ? 1 : 0);

  const hasActiveFilters =
    selectedCategories.length > 0 ||
    activePanelFilterCount > 0 ||
    searchQuery.trim() !== '';

  const clearAllFilters = () => {
    setSelectedCategories([]);
    setSelectedColors([]);
    setSelectedStyles([]);
    setSelectedSeasons([]);
    setSelectedOccasions([]);
    setSelectedFormalities([]);
    setSelectedStatuses([]);
    setSearchQuery('');
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* Active vs Archived Scope Switcher + Category Multi-select Filter Chips */}
      <div className="flex flex-col gap-3 pb-3 border-b border-[#E6DFD3]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-[#F4EFE8] border border-[#E4DDD2]">
            <button
              type="button"
              onClick={() => {
                setArchiveScope('active');
                setSelectedStatuses((prev) => prev.filter((s) => s !== 'archived'));
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                archiveScope === 'active' && !selectedStatuses.includes('archived')
                  ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                  : 'text-[#59524A] hover:text-[#1E1D1B]'
              }`}
            >
              <span>{t.inventory.viewActive}</span>
              <span className="text-[11px] opacity-75 tabular-nums">{activeGarmentsCount}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setArchiveScope('archived');
                setSelectedStatuses([]);
              }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer flex items-center gap-1.5 ${
                archiveScope === 'archived'
                  ? 'bg-[#78634B] text-[#FAF8F5]'
                  : 'text-[#59524A] hover:text-[#1E1D1B]'
              }`}
            >
              <Archive className="w-3.5 h-3.5" />
              <span>{t.inventory.viewArchived}</span>
              <span className="text-[11px] opacity-75 tabular-nums">{archivedGarmentsCount}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategories([])}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              selectedCategories.length === 0
                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
            }`}
          >
            <span>{t.inventory.filterAll}</span>
            <span className="text-[11px] opacity-75 tabular-nums">{scopedGarments.length}</span>
          </button>
          {sortedFilterCategories.map((catKey) => {
            const isSelected = selectedCategories.includes(catKey);
            const count = scopedGarments.filter((g) => g.category === catKey).length;

            return (
              <button
                type="button"
                key={catKey}
                onClick={() => toggleInList(setSelectedCategories, catKey)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                    : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:border-[#8C7B65]'
                }`}
              >
                <span>{t.categories[catKey]}</span>
                <span className="text-[11px] opacity-75 tabular-nums">{count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {archiveScope === 'archived' && archivedGarmentsCount > 0 && (
        <div className="p-3.5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] text-xs text-[#59524A] flex items-center gap-2.5">
          <Archive className="w-4 h-4 text-[#78634B] shrink-0" />
          <span>{t.inventory.archivedNotice}</span>
        </div>
      )}

      {/* Search & Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#857B72]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.inventory.searchPlaceholder}
            className="w-full pl-9 pr-8 py-2.5 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg focus:outline-none focus:border-[#78634B] text-[#1E1D1B]"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#857B72] hover:text-[#1E1D1B]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowFiltersPanel(!showFiltersPanel)}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showFiltersPanel || activePanelFilterCount > 0
                ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#C8BEB0]'
                : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:bg-[#F4EFE8]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              {activePanelFilterCount > 0 ? `Filtres (${activePanelFilterCount})` : 'Filtres'}
            </span>
          </button>

          {hasActiveFilters && (
            <button
              onClick={clearAllFilters}
              className="text-xs text-[#78634B] hover:text-[#1E1D1B] px-2 cursor-pointer"
            >
              Netejar
            </button>
          )}

          <button
            onClick={onOpenAiAnalysis}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-[#1E1D1B] text-[#FAF8F5] hover:bg-[#35332F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>{t.inventory.analyzePhoto}</span>
          </button>

          <button
            onClick={onOpenAddGarment}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium bg-[#F4EFE8] text-[#1E1D1B] hover:bg-[#EAE2D6] border border-[#DFD6C9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t.inventory.addGarment}</span>
          </button>
        </div>
      </div>

      {/* Unified Multi-select Filters Panel */}
      {showFiltersPanel && (
        <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4">
          <FilterChipGroup
            label={t.inventory.colorLabel}
            allLabel="Tots"
            selectedValues={selectedColors}
            options={availableUnifiedColors.map((col) => ({
              value: col.key,
              label: col.labelCa,
              swatchHex: col.hex,
            }))}
            onClear={() => setSelectedColors([])}
            onToggle={(val) => toggleInList(setSelectedColors, val)}
          />

          <div className="pt-3 border-t border-[#E4DDD2]">
            <FilterChipGroup
              label={t.inventory.styleLabel}
              allLabel="Tots"
              selectedValues={selectedStyles}
              options={GARMENT_STYLE_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.labelCa,
              }))}
              onClear={() => setSelectedStyles([])}
              onToggle={(val) => toggleInList(setSelectedStyles, val)}
            />
          </div>

          <div className="pt-3 border-t border-[#E4DDD2]">
            <FilterChipGroup
              label={t.inventory.seasonLabel}
              allLabel="Totes"
              feminineCount
              selectedValues={selectedSeasons}
              options={FILTER_SEASONS.map((s) => ({
                value: s,
                label: t.seasons[s],
              }))}
              onClear={() => setSelectedSeasons([])}
              onToggle={(val) => toggleInList(setSelectedSeasons, val as Season)}
            />
          </div>

          <div className="pt-3 border-t border-[#E4DDD2]">
            <FilterChipGroup
              label={t.inventory.occasionsLabel}
              allLabel="Totes"
              feminineCount
              selectedValues={selectedOccasions}
              options={OCCASION_OPTIONS.map((opt) => ({
                value: opt.value,
                label: opt.label,
              }))}
              onClear={() => setSelectedOccasions([])}
              onToggle={(val) => toggleInList(setSelectedOccasions, val as OccasionKey)}
            />
          </div>

          <div className="pt-3 border-t border-[#E4DDD2] grid grid-cols-1 md:grid-cols-2 gap-4">
            <FilterChipGroup
              label={t.inventory.formalityLabel}
              allLabel="Totes"
              feminineCount
              selectedValues={selectedFormalities}
              options={FORMALITY_OPTIONS.map((opt) => ({
                value: opt.value,
                label: `${opt.level}. ${opt.label}`,
              }))}
              onClear={() => setSelectedFormalities([])}
              onToggle={(val) => toggleInList(setSelectedFormalities, val as FormalityLevel)}
            />

            <FilterChipGroup
              label={t.inventory.statusLabel}
              allLabel="Tots"
              selectedValues={selectedStatuses}
              options={FILTER_STATUSES.map((st) => ({
                value: st,
                label: t.status[st],
              }))}
              onClear={() => setSelectedStatuses([])}
              onToggle={(val) => toggleInList(setSelectedStatuses, val as GarmentStatus)}
            />
          </div>
        </div>
      )}

      {/* Garments Grid */}
      {filteredGarments.length === 0 ? (
        <div className="p-12 text-center rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] max-w-lg mx-auto space-y-4">
          {archiveScope === 'archived' && archivedGarmentsCount === 0 ? (
            <>
              <Archive className="w-8 h-8 text-[#8C8378] mx-auto" />
              <p className="text-sm text-[#6B6258] break-words">{t.inventory.archivedEmpty}</p>
              <button
                type="button"
                onClick={() => setArchiveScope('active')}
                className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] border border-[#DFD6C9] text-[#1E1D1B] rounded-lg hover:bg-[#EDE6DB] cursor-pointer"
              >
                {t.inventory.viewActive}
              </button>
            </>
          ) : (
            <>
              <Shirt className="w-8 h-8 text-[#8C8378] mx-auto" />
              <p className="text-sm text-[#6B6258] break-words">
                {garments.length === 0 ? t.inventory.emptyWardrobe : t.inventory.emptyResults}
              </p>
              <div className="flex flex-wrap justify-center gap-2.5">
                {hasActiveFilters && (
                  <button
                    onClick={clearAllFilters}
                    className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] border border-[#DFD6C9] text-[#1E1D1B] rounded-lg hover:bg-[#EDE6DB] cursor-pointer"
                  >
                    Netejar filtres
                  </button>
                )}
                <button
                  onClick={onOpenAiAnalysis}
                  className="px-4 py-2 text-xs font-medium bg-[#1E1D1B] text-[#FAF8F5] rounded-lg hover:bg-[#35332F] cursor-pointer"
                >
                  {t.inventory.analyzePhoto}
                </button>
                <button
                  onClick={onOpenAddGarment}
                  className="px-4 py-2 text-xs font-medium bg-[#FAF8F5] border border-[#DFD6C9] text-[#1E1D1B] rounded-lg hover:bg-[#EDE6DB] cursor-pointer"
                >
                  {t.inventory.addGarment}
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {groupedFilteredGarments.map((group) => (
            <section key={group.category} className="space-y-4">
              <div className="flex items-baseline justify-between gap-2 pb-2 border-b border-[#E6DFD3]">
                <h3 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                  {group.label}
                </h3>
                <span className="text-xs text-[#787067] tabular-nums">
                  {group.items.length} {group.items.length === 1 ? 'peça' : 'peces'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
                {group.items.map((garment) => {
                  const isPossibleDup = duplicateIds.has(garment.id);
                  return (
                    <div
                      key={garment.id}
                      className="group flex flex-col rounded-xl overflow-hidden bg-[#FAF8F5] border border-[#E4DDD2] hover:border-[#C8BEB0] transition-colors"
                    >
                {/* Clean Photo Container without pill badge spam */}
                <div
                  onClick={() => onEditGarment(garment)}
                  className="relative aspect-3/4 overflow-hidden bg-[#EFEAE2] cursor-pointer flex items-center justify-center"
                >
                  {garment.imageUrl ? (
                    <img
                      src={garment.imageUrl}
                      alt={garment.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
                      loading="lazy"
                    />
                  ) : (
                    <div className="text-center p-4 text-[#8C8378]">
                      <Shirt className="w-7 h-7 mx-auto mb-1" />
                      <span className="text-[11px]">{garment.name}</span>
                    </div>
                  )}
                </div>

                {/* Unboxed Clean Editorial Metadata */}
                <div className="p-4 flex flex-col flex-1 justify-between min-w-0">
                  <div onClick={() => onEditGarment(garment)} className="cursor-pointer space-y-1 min-w-0">
                    <p className="text-[11px] text-[#787067] truncate">
                      {t.subcategories[garment.subcategory] || garment.subcategory}
                      {garment.status !== 'owned' ? ` · ${t.status[garment.status]}` : ''}
                    </p>

                    <h4 className="font-editorial text-lg text-[#1E1D1B] leading-snug truncate group-hover:text-[#78634B] transition-colors">
                      {garment.name}
                    </h4>

                    <p className="text-xs text-[#6B6258] truncate">
                      {garment.primaryColor}
                      {garment.material && garment.material !== 'No identificable'
                        ? ` · ${garment.material}`
                        : ''}
                    </p>

                    {(garment.brand || garment.condition) && (
                      <p className="text-[11px] text-[#8C8378] truncate">
                        {[garment.brand, garment.condition].filter(Boolean).join(' · ')}
                      </p>
                    )}

                    {(formatFormalityLabel(garment.formality) ||
                      (garment.occasions && garment.occasions.length > 0)) && (
                      <p className="text-[11px] text-[#78634B] truncate">
                        {[
                          formatFormalityLabel(garment.formality),
                          garment.occasions && garment.occasions.length > 0
                            ? garment.occasions.slice(0, 2).join(', ')
                            : undefined,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}

                    {isPossibleDup && (
                      <p className="text-[11px] text-[#8A5618] flex items-center gap-1 pt-0.5 min-w-0">
                        <AlertCircle className="w-3 h-3 shrink-0" />
                        <span className="truncate">Possible duplicat</span>
                      </p>
                    )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="flex items-center justify-between gap-2 pt-3 mt-3 border-t border-[#EFE9DF]">
                    {confirmDeleteId === garment.id ? (
                      <div
                        className="flex items-center justify-between w-full gap-2 min-w-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="text-[11px] text-[#9C3B2E] font-medium truncate">
                          Eliminar peça?
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteGarment(garment.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-1 text-[11px] font-medium bg-[#9C3B2E] text-white rounded hover:bg-[#7E2D22] cursor-pointer"
                          >
                            Sí
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(null);
                            }}
                            className="px-2 py-1 text-[11px] text-[#595148] hover:bg-[#EFE9DF] rounded cursor-pointer"
                          >
                            {t.inventory.cancel}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {garment.status === 'archived' ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleArchiveGarment(garment.id);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium bg-[#EFE9DF] text-[#1E1D1B] hover:bg-[#E4DDD2] transition-colors cursor-pointer"
                          >
                            <ArchiveRestore className="w-3 h-3 text-[#78634B]" />
                            <span>{t.inventory.unarchive}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#595148] tabular-nums">
                            {garment.price
                              ? `${garment.price} €`
                              : `${garment.wearCount || 0} ${t.dashboard.wearTimes}`}
                          </span>
                        )}

                        <div className="flex items-center gap-0.5">
                          {garment.status !== 'archived' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleArchiveGarment(garment.id);
                              }}
                              title={t.inventory.archive}
                              className="p-1.5 text-[#7D746A] hover:text-[#78634B] hover:bg-[#EFE9DF] rounded-md transition-colors cursor-pointer"
                            >
                              <Archive className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDuplicateGarment(garment.id);
                            }}
                            title={t.inventory.duplicate}
                            className="p-1.5 text-[#7D746A] hover:text-[#1E1D1B] hover:bg-[#EFE9DF] rounded-md transition-colors cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onEditGarment(garment);
                            }}
                            title={t.inventory.edit}
                            className="p-1.5 text-[#7D746A] hover:text-[#1E1D1B] hover:bg-[#EFE9DF] rounded-md transition-colors cursor-pointer"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(garment.id);
                            }}
                            title={t.inventory.delete}
                            className="p-1.5 text-[#7D746A] hover:text-[#9C3B2E] hover:bg-[#FBEBE8] rounded-md transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
