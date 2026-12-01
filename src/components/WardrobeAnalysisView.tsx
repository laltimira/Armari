import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Check,
  ChevronDown,
  ChevronUp,
  CopyCheck,
  Edit3,
  EyeOff,
  Filter,
  Layers,
  Plus,
  RotateCcw,
  Shirt,
  ShoppingBag,
  Sliders,
} from 'lucide-react';
import { useI18n } from '../context/I18nContext';
import {
  DismissedDuplicateRule,
  DuplicateClassification,
  GapSeverity,
  Garment,
  ReferenceCategoryKey,
  ReferenceWardrobeProfile,
  Season,
  StylePreferences,
  UnclassifiedGarmentSuggestion,
  WardrobeAnalyticsFilters,
  WardrobeGapItem,
} from '../types/wardrobe';
import { ActiveTab } from './Sidebar';
import { storage } from '../services/storage';
import {
  getAllReferenceOccasions,
  getAllReferenceStyles,
  getGarmentNormalizedStyles,
  getReferenceCategoryLabel,
  getReferenceColorHex,
  getSubcategoryLabelCa,
  REFERENCE_CATEGORY_ORDER,
} from '../utils/referenceWardrobe';
import { computeWardrobeAnalytics } from '../utils/wardrobeAnalytics';
import { ReferenceWardrobeEditor } from './ReferenceWardrobeEditor';

interface WardrobeAnalysisViewProps {
  garments: Garment[];
  preferences: StylePreferences;
  onEditGarment: (garment: Garment) => void;
  onSaveGarment: (garment: Garment) => void;
  onOpenAddGarment: () => void;
  onNavigate?: (tab: ActiveTab) => void;
  onGenerateNeedsFromGaps?: (gaps: WardrobeGapItem[]) => {
    added: number;
    updated: number;
  };
}

const DEFAULT_FILTERS: WardrobeAnalyticsFilters = {
  style: 'all',
  occasion: 'all',
  season: 'all',
  category: 'all',
};

const SEASON_FILTER_OPTIONS: Array<{ value: 'all' | Season; label: string }> = [
  { value: 'all', label: 'Totes les temporades' },
  { value: 'primavera', label: 'Primavera' },
  { value: 'estiu', label: 'Estiu' },
  { value: 'tardor', label: 'Tardor' },
  { value: 'hivern', label: 'Hivern' },
  { value: 'atemporal', label: "Tot l'any" },
];

const DUPLICATE_LABELS: Record<DuplicateClassification, string> = {
  very_likely_duplicate: 'Duplicat molt probable',
  functional_redundancy: 'Redundància funcional',
  useful_variant: 'Variant útil',
};

const GAP_LABELS: Record<GapSeverity, string> = {
  important: 'Mancança important',
  moderate: 'Mancança moderada',
  optional: 'Mancança opcional',
};

const GarmentThumb: React.FC<{ garment?: Garment; sizeClass?: string }> = ({
  garment,
  sizeClass = 'w-16 h-20',
}) => {
  const [imgError, setImgError] = useState(false);

  if (!garment || !garment.imageUrl || imgError) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-[#EFE9DF] border border-[#DDD4C6] flex items-center justify-center shrink-0`}
      >
        <Shirt className="w-5 h-5 text-[#9A8E81]" />
      </div>
    );
  }

  return (
    <img
      src={garment.imageUrl}
      alt={garment.name}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${sizeClass} rounded-lg object-cover border border-[#DDD4C6] bg-[#FAF8F5] shrink-0`}
    />
  );
};

const ReferencePhotoThumb: React.FC<{
  src?: string;
  alt: string;
  sizeClass?: string;
}> = ({ src, alt, sizeClass = 'w-14 h-18' }) => {
  const [imgError, setImgError] = useState(false);

  if (!src || imgError) {
    return (
      <div
        className={`${sizeClass} rounded-lg bg-[#EFE9DF] border border-[#DDD4C6] flex items-center justify-center shrink-0`}
      >
        <Shirt className="w-4 h-4 text-[#9A8E81]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`${sizeClass} rounded-lg object-cover border border-[#DDD4C6] bg-white shrink-0`}
    />
  );
};

export const WardrobeAnalysisView: React.FC<WardrobeAnalysisViewProps> = ({
  garments,
  preferences,
  onEditGarment,
  onSaveGarment,
  onOpenAddGarment,
  onNavigate,
  onGenerateNeedsFromGaps,
}) => {
  const { t } = useI18n();
  const [workspaceTab, setWorkspaceTab] = useState<'analytics' | 'reference'>('analytics');
  const [referenceProfile, setReferenceProfile] = useState<ReferenceWardrobeProfile>(() =>
    storage.getReferenceWardrobeProfile()
  );
  const [dismissedDuplicates, setDismissedDuplicates] = useState<DismissedDuplicateRule[]>(() =>
    storage.getDismissedDuplicates()
  );

  const [filters, setFilters] = useState<WardrobeAnalyticsFilters>(DEFAULT_FILTERS);
  const [pieceDetailFilter, setPieceDetailFilter] = useState<
    'all' | 'gap' | 'excess' | 'balanced'
  >('all');
  const [seasonViewMode, setSeasonViewMode] = useState<'global' | 'by_category'>('global');
  const [duplicateFilter, setDuplicateFilter] = useState<'all' | DuplicateClassification>('all');
  const [gapFilter, setGapFilter] = useState<'all' | GapSeverity>('all');
  const [excessFilter, setExcessFilter] = useState<
    'all' | 'piece_excess' | 'color_excess_in_piece' | 'structural'
  >('all');
  const [showUnclassifiedPanel, setShowUnclassifiedPanel] = useState(false);

  useEffect(() => {
    const syncFromStorage = () => {
      setReferenceProfile(storage.getReferenceWardrobeProfile());
      setDismissedDuplicates(storage.getDismissedDuplicates());
    };
    window.addEventListener('mcw_storage_updated', syncFromStorage);
    return () => window.removeEventListener('mcw_storage_updated', syncFromStorage);
  }, []);

  const ownedGarments = useMemo(
    () => garments.filter((g) => g.status !== 'pending' && g.status !== 'discarded'),
    [garments]
  );

  const garmentById = useMemo(() => {
    const map = new Map<string, Garment>();
    ownedGarments.forEach((g) => map.set(g.id, g));
    return map;
  }, [ownedGarments]);

  const availableStyles = useMemo(
    () => getAllReferenceStyles(referenceProfile, ownedGarments, preferences),
    [referenceProfile, ownedGarments, preferences]
  );

  const availableOccasions = useMemo(
    () => getAllReferenceOccasions(referenceProfile, ownedGarments),
    [referenceProfile, ownedGarments]
  );

  const report = useMemo(
    () =>
      computeWardrobeAnalytics({
        garments: ownedGarments,
        referenceProfile,
        dismissedDuplicates,
        preferences,
        filters,
      }),
    [ownedGarments, referenceProfile, dismissedDuplicates, preferences, filters]
  );

  const hasActiveFilters =
    filters.style !== 'all' ||
    filters.occasion !== 'all' ||
    filters.season !== 'all' ||
    filters.category !== 'all';

  const handleSaveReferenceProfile = (next: ReferenceWardrobeProfile) => {
    const saved = storage.saveReferenceWardrobeProfile(next);
    setReferenceProfile(saved);
  };

  const handleResetReferenceProfile = () => {
    const reset = storage.resetReferenceWardrobeProfile();
    setReferenceProfile(reset);
  };

  const handleMarkDuplicateRule = (
    pairKey: string,
    garmentIds: [string, string],
    action: 'dismissed' | 'useful_variant'
  ) => {
    const next = storage.setDuplicateRule({
      pairKey,
      garmentIds,
      action,
      createdAt: new Date().toISOString(),
    });
    setDismissedDuplicates(next);
  };

  const handleRestoreAllDismissed = () => {
    const onlyDismissed = dismissedDuplicates.filter((d) => d.action === 'dismissed');
    let next = dismissedDuplicates;
    for (const item of onlyDismissed) {
      next = storage.restoreDuplicateRule(item.pairKey);
    }
    setDismissedDuplicates(next);
  };

  const handleConfirmUnclassifiedSuggestion = (sug: UnclassifiedGarmentSuggestion) => {
    const target = garmentById.get(sug.garmentId);
    if (!target) return;
    const currentStyles = getGarmentNormalizedStyles(target);
    const updated: Garment = {
      ...target,
      style:
        currentStyles.length === 0 && sug.suggestedStyle && sug.suggestedStyle.length > 0
          ? sug.suggestedStyle
          : target.style,
      season:
        (!target.season || target.season.length === 0) &&
        sug.suggestedSeason &&
        sug.suggestedSeason.length > 0
          ? sug.suggestedSeason
          : target.season,
      occasions:
        (!target.occasions || target.occasions.length === 0) &&
        sug.suggestedOccasions &&
        sug.suggestedOccasions.length > 0
          ? sug.suggestedOccasions
          : target.occasions,
      updatedAt: new Date().toISOString(),
    };
    onSaveGarment(updated);
  };

  const visiblePieceComparisons = useMemo(() => {
    const all = report.summary.pieceComparisons || [];
    if (pieceDetailFilter === 'all') return all;
    return all.filter((p) => p.status === pieceDetailFilter);
  }, [report.summary.pieceComparisons, pieceDetailFilter]);

  const visibleDuplicates = useMemo(() => {
    if (duplicateFilter === 'all') return report.duplicates.items;
    return report.duplicates.items.filter((d) => d.classification === duplicateFilter);
  }, [report.duplicates.items, duplicateFilter]);

  const visibleGaps = useMemo(() => {
    if (gapFilter === 'all') return report.gaps.items;
    return report.gaps.items.filter((g) => g.severity === gapFilter);
  }, [report.gaps.items, gapFilter]);

  const visibleExcesses = useMemo(() => {
    const all = report.excessesAndImbalances.items;
    if (excessFilter === 'all') return all;
    if (excessFilter === 'piece_excess') {
      return all.filter((x) => x.kind === 'piece_excess' || x.kind === 'unplanned_piece_type');
    }
    if (excessFilter === 'color_excess_in_piece') {
      return all.filter((x) => x.kind === 'color_excess_in_piece');
    }
    return all.filter(
      (x) =>
        x.kind !== 'piece_excess' &&
        x.kind !== 'unplanned_piece_type' &&
        x.kind !== 'color_excess_in_piece'
    );
  }, [report.excessesAndImbalances.items, excessFilter]);

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Top Section Header & Workspace Switch */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#E2D9CB]">
        <div className="space-y-1">
          <h1 className="font-editorial text-2xl sm:text-3xl text-[#1E1D1B]">
            {t.analysis.title}
          </h1>
          <p className="text-xs sm:text-sm text-[#6B6258] max-w-2xl">
            {t.analysis.subtitle}
          </p>
          <p className="text-[11px] text-[#78634B] pt-0.5">
            Fons d&apos;armari actiu: <span className="font-medium text-[#1E1D1B]">{referenceProfile.baseStyleHeadline}</span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-[#EFE9DF] p-1 rounded-xl border border-[#DFD6C9] shrink-0 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setWorkspaceTab('analytics')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceTab === 'analytics'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'text-[#59524A] hover:text-[#1E1D1B]'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Anàlisis</span>
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceTab('reference')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              workspaceTab === 'reference'
                ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                : 'text-[#59524A] hover:text-[#1E1D1B]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Fons d&apos;armari</span>
          </button>
        </div>
      </header>

      {workspaceTab === 'reference' ? (
        <ReferenceWardrobeEditor
          profile={referenceProfile}
          garments={ownedGarments}
          preferences={preferences}
          onSaveProfile={handleSaveReferenceProfile}
          onResetProfile={handleResetReferenceProfile}
        />
      ) : ownedGarments.length === 0 ? (
        <section className="p-8 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] text-center space-y-4">
          <p className="font-editorial text-xl text-[#1E1D1B]">
            Encara no tens peces digitalitzades per comparar amb el fons d&apos;armari
          </p>
          <p className="text-xs sm:text-sm text-[#6B6258] max-w-lg mx-auto">
            Afegeix les teves peces reals o revisa i personalitza el teu fons d&apos;armari de referència mentre vas digitalitzant l&apos;inventari.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5">
            <button
              type="button"
              onClick={onOpenAddGarment}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Afegir peça real</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('reference')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Configurar fons d&apos;armari</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="space-y-8">
          {/* Global Filter Bar */}
          <section className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-[#1E1D1B]">
                <Filter className="w-3.5 h-3.5 text-[#78634B]" />
                <span>Filtres globals de comparació</span>
                <span className="text-[#6B6258] font-normal tabular-nums">
                  · {report.summary.filteredUniqueGarments} de {report.summary.totalOwnedGarments} peces úniques
                </span>
              </div>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_FILTERS)}
                  className="text-xs text-[#78634B] hover:text-[#1E1D1B] underline cursor-pointer"
                >
                  Netejar filtres
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#6B6258] mb-1">Estil</label>
                <select
                  value={filters.style}
                  onChange={(e) => setFilters((f) => ({ ...f, style: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                >
                  <option value="all">Tots els estils</option>
                  {availableStyles.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#6B6258] mb-1">Ocasió</label>
                <select
                  value={filters.occasion}
                  onChange={(e) => setFilters((f) => ({ ...f, occasion: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                >
                  <option value="all">Totes les ocasions</option>
                  {availableOccasions.map((occ) => (
                    <option key={occ} value={occ}>
                      {occ}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#6B6258] mb-1">Temporada</label>
                <select
                  value={filters.season}
                  onChange={(e) =>
                    setFilters((f) => ({ ...f, season: e.target.value as 'all' | Season }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                >
                  {SEASON_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#6B6258] mb-1">Categoria</label>
                <select
                  value={filters.category}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      category: e.target.value as 'all' | ReferenceCategoryKey,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                >
                  <option value="all">Totes les categories</option>
                  {REFERENCE_CATEGORY_ORDER.map((cat) => (
                    <option key={cat} value={cat}>
                      {getReferenceCategoryLabel(cat)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Optional Banner for Unclassified Pieces (Pendent de classificar) */}
          {report.summary.pendingClassificationCount > 0 && (
            <section className="rounded-2xl bg-[#FAF2E4]/70 border border-[#E6D4B5] p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-[#78634B] shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-medium text-[#1E1D1B] tabular-nums">
                      {report.summary.pendingClassificationCount} peces estan marcades com a «Pendent de classificar»
                    </p>
                    <p className="text-[11px] text-[#6B6258]">
                      Falta informació explícita a la fitxa (estil: {report.summary.missingStyleCount}, temporada: {report.summary.missingSeasonCount}, ocasió: {report.summary.missingOccasionCount}). No s&apos;inventen dades: pots revisar suggeriments opcionals o editar-les quan vulguis.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUnclassifiedPanel((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{showUnclassifiedPanel ? 'Amagar pendents' : 'Revisar suggeriments'}</span>
                  {showUnclassifiedPanel ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              {showUnclassifiedPanel && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-[#E6D4B5]">
                  {report.unclassifiedSuggestions.items.slice(0, 12).map((sug) => {
                    const g = garmentById.get(sug.garmentId);
                    if (!g) return null;
                    return (
                      <div
                        key={sug.garmentId}
                        className="p-3 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB] flex items-start gap-3"
                      >
                        <GarmentThumb garment={g} sizeClass="w-12 h-14" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-medium text-[#1E1D1B] truncate">{g.name}</p>
                            <span className="text-[10px] text-[#78634B] shrink-0">
                              Confiança {sug.confidence.toLowerCase()}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6B6258] leading-snug">
                            Classificació suggerida:{' '}
                            {[
                              sug.suggestedStyle ? `Estil (${sug.suggestedStyle.join(', ')})` : null,
                              sug.suggestedSeason ? `Temporada (${sug.suggestedSeason.join(', ')})` : null,
                              sug.suggestedOccasions ? `Ocasió (${sug.suggestedOccasions.join(', ')})` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleConfirmUnclassifiedSuggestion(sug)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#1E1D1B] text-[#FAF8F5] text-[11px] font-medium hover:bg-[#35332F] cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Confirmar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditGarment(g)}
                              className="px-2.5 py-1 rounded-md border border-[#DDD4C6] text-[11px] text-[#59524A] hover:bg-[#EFE9DF] cursor-pointer"
                            >
                              Editar fitxa
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* BLOCK A: RESUM GENERAL */}
          <section className="space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                A. Resum general
              </h2>
              <span className="text-xs text-[#6B6258] tabular-nums">
                Objectiu orientatiu filtrat: {report.summary.referenceTotalTarget} peces
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Peces úniques</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  {report.summary.filteredUniqueGarments}
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5 tabular-nums">
                  de {report.summary.totalOwnedGarments} totals
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Cobertura referència</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  {report.summary.coveragePercent}%
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5">
                  sense compensar mancances
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Categories cobertes</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  {report.summary.categoriesCovered}/{report.summary.totalReferenceCategories}
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5">amb peces reals</div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Categories excés / manc.</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  +{report.summary.categoriesWithExcess} / -{report.summary.categoriesWithGaps}
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5">respecte a referència</div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Possibles duplicats</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  {report.summary.possibleDuplicatesCount}
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5">duplicats o redundants</div>
              </div>

              <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB]">
                <div className="text-[11px] text-[#6B6258]">Pendent de classificar</div>
                <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums mt-1">
                  {report.summary.pendingClassificationCount}
                </div>
                <div className="text-[11px] text-[#78634B] mt-0.5">amb camps incomplets</div>
              </div>
            </div>

            {/* Category Comparison Table */}
            <div className="rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2D9CB] text-[11px] uppercase tracking-wider text-[#78634B]">
                    <th className="py-3 px-4 font-medium">Categoria</th>
                    <th className="py-3 px-4 font-medium text-right">Reals</th>
                    <th className="py-3 px-4 font-medium text-right">Referència</th>
                    <th className="py-3 px-4 font-medium text-right">Diferència</th>
                    <th className="py-3 px-4 font-medium w-44">Cobertura</th>
                    <th className="py-3 px-4 font-medium">Lectura</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDE6DB] text-xs">
                  {report.summary.categoryComparisons.map((row) => (
                    <tr key={row.category} className="hover:bg-[#F4EFE8]/60">
                      <td className="py-3 px-4 font-medium text-[#1E1D1B]">{row.label}</td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#1E1D1B]">
                        {row.realCount}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums text-[#6B6258]">
                        {row.referenceTarget}
                      </td>
                      <td
                        className={`py-3 px-4 text-right tabular-nums font-medium ${
                          row.delta === 0
                            ? 'text-[#4E6B48]'
                            : row.delta > 0
                            ? 'text-[#8C6239]'
                            : 'text-[#9C4A3A]'
                        }`}
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-[#EAE2D6] overflow-hidden">
                            <div
                              className="h-full bg-[#78634B] rounded-full"
                              style={{ width: `${Math.min(100, row.coveragePercent)}%` }}
                            />
                          </div>
                          <span className="w-9 text-right tabular-nums text-[11px] text-[#59524A]">
                            {row.coveragePercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[11px] text-[#6B6258]">
                        {row.status === 'balanced' && 'Equilibrada'}
                        {row.status === 'excess' && 'Per sobre de referència'}
                        {row.status === 'gap' && 'Per sota de referència'}
                        {row.status === 'not_in_reference' && 'Sense objectiu al fons'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Granular Piece-Type & Color Detail Table */}
            <div className="space-y-3 pt-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-editorial text-lg text-[#1E1D1B]">
                    Detall per tipus de peça i color
                  </h3>
                  <p className="text-xs text-[#6B6258]">
                    Comparació directa peça a peça amb fotografia orientativa i cobertura cromàtica.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['all', `Totes (${report.summary.pieceComparisons.length})`],
                      [
                        'gap',
                        `Mancances (${
                          report.summary.pieceComparisons.filter((p) => p.status === 'gap').length
                        })`,
                      ],
                      [
                        'excess',
                        `Sobreexistències (${
                          report.summary.pieceComparisons.filter((p) => p.status === 'excess').length
                        })`,
                      ],
                      [
                        'balanced',
                        `Equilibrades (${
                          report.summary.pieceComparisons.filter((p) => p.status === 'balanced').length
                        })`,
                      ],
                    ] as Array<['all' | 'gap' | 'excess' | 'balanced', string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setPieceDetailFilter(key)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        pieceDetailFilter === key
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {visiblePieceComparisons.map((row) => (
                  <div
                    key={row.entryId}
                    className="p-3.5 sm:p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB] flex flex-col lg:flex-row lg:items-center justify-between gap-3.5"
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <ReferencePhotoThumb
                        src={row.referenceImageUrl}
                        alt={row.label}
                        sizeClass="w-14 h-18"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#78634B]">
                          <span className="font-medium uppercase tracking-wide">
                            {getReferenceCategoryLabel(row.category)}
                          </span>
                          <span>·</span>
                          <span>{getSubcategoryLabelCa(row.subcategory)}</span>
                          <span>·</span>
                          <span
                            className={`font-semibold ${
                              row.status === 'balanced'
                                ? 'text-[#4E6B48]'
                                : row.status === 'excess'
                                ? 'text-[#8C6239]'
                                : 'text-[#9C4A3A]'
                            }`}
                          >
                            {row.status === 'balanced' && 'Equilibrat'}
                            {row.status === 'excess' && `Sobreexistència (+${row.delta})`}
                            {row.status === 'gap' && `Mancança (${row.delta})`}
                          </span>
                        </div>

                        <p className="text-sm font-medium text-[#1E1D1B]">{row.label}</p>
                        {row.fitOrCut && (
                          <p className="text-[11px] text-[#6B6258]">{row.fitOrCut}</p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                          <span className="text-[#6B6258]">Colors ref.:</span>
                          {row.recommendedColors.map((col) => {
                            const covered = row.matchedReferenceColors.includes(col);
                            return (
                              <span
                                key={col}
                                className={`inline-flex items-center gap-1 ${
                                  covered
                                    ? 'text-[#1E1D1B] font-medium'
                                    : 'text-[#9C4A3A]'
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-[#B8AEA0] shrink-0"
                                  style={{ backgroundColor: getReferenceColorHex(col) }}
                                />
                                <span>
                                  {col}
                                  {covered ? ' ✓' : ''}
                                </span>
                              </span>
                            );
                          })}
                        </div>

                        {row.colorBreakdown.length > 0 && (
                          <p className="text-[11px] text-[#59524A] tabular-nums">
                            Al teu armari:{' '}
                            {row.colorBreakdown.map((c) => `${c.color} (${c.count})`).join(' · ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0 justify-between lg:justify-end">
                      {row.garmentIds.length > 0 && (
                        <div className="flex items-center gap-1.5">
                          {row.garmentIds.slice(0, 4).map((id) => {
                            const g = garmentById.get(id);
                            if (!g) return null;
                            return (
                              <button
                                key={id}
                                type="button"
                                onClick={() => onEditGarment(g)}
                                title={g.name}
                                className="rounded-lg border border-[#DDD4C6] overflow-hidden hover:border-[#78634B] cursor-pointer"
                              >
                                <GarmentThumb garment={g} sizeClass="w-9 h-11" />
                              </button>
                            );
                          })}
                          {row.garmentIds.length > 4 && (
                            <span className="text-[11px] font-medium text-[#78634B] tabular-nums pl-0.5">
                              +{row.garmentIds.length - 4}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="text-right tabular-nums pl-2 border-l border-[#E6DFD3]">
                        <div className="text-[11px] text-[#6B6258]">Reals / Ref.</div>
                        <div className="text-sm font-semibold text-[#1E1D1B]">
                          {row.realCount} / {row.referenceTarget}{' '}
                          <span
                            className={`text-xs ${
                              row.delta === 0
                                ? 'text-[#4E6B48]'
                                : row.delta > 0
                                ? 'text-[#8C6239]'
                                : 'text-[#9C4A3A]'
                            }`}
                          >
                            ({row.delta > 0 ? `+${row.delta}` : row.delta})
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* BLOCK B: ESTADÍSTIQUES PER ESTIL */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                B. Estadístiques per estil
              </h2>
              <p className="text-xs text-[#6B6258] tabular-nums">
                {report.styleStats.multiStyleGarmentCount} peces tenen més d&apos;un estil ·{' '}
                {report.styleStats.pendingClassificationCount} pendents de classificar (sense doble recompte al total de {report.styleStats.totalUniqueInScope} peces)
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-4">
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs pb-3 border-b border-[#EDE6DB]">
                <div>
                  <span className="text-[#6B6258]">Estils predominants: </span>
                  <span className="font-medium text-[#1E1D1B]">
                    {report.styleStats.predominantStyles.join(', ') || 'Sense dades'}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B6258]">Estils infrarepresentats vs referència: </span>
                  <span className="font-medium text-[#9C4A3A]">
                    {report.styleStats.underrepresentedStyles.join(', ') || 'Cap'}
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {report.styleStats.items.map((row) => {
                  const maxVal = Math.max(
                    1,
                    ...report.styleStats.items.map((x) => Math.max(x.uniqueCount, x.referenceTarget))
                  );
                  const realWidth = Math.round((row.uniqueCount / maxVal) * 100);
                  const refWidth = Math.round((row.referenceTarget / maxVal) * 100);
                  return (
                    <div key={row.style} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-[#1E1D1B]">{row.style}</span>
                        <span className="text-[#59524A] tabular-nums">
                          {row.uniqueCount} peces ({row.sharePercent}%) · Ref. {row.referenceTarget}{' '}
                          <span
                            className={
                              row.delta >= 0 ? 'text-[#4E6B48]' : 'text-[#9C4A3A]'
                            }
                          >
                            ({row.delta > 0 ? `+${row.delta}` : row.delta})
                          </span>
                        </span>
                      </div>
                      <div className="space-y-1">
                        <div className="h-2 rounded-full bg-[#EFE9DF] overflow-hidden">
                          <div
                            className="h-full bg-[#1E1D1B] rounded-full"
                            style={{ width: `${realWidth}%` }}
                          />
                        </div>
                        <div className="h-1.5 rounded-full bg-[#F5F1EB] overflow-hidden">
                          <div
                            className="h-full bg-[#B9A894] rounded-full"
                            style={{ width: `${refWidth}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-[11px] text-[#6B6258] pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-2 rounded-full bg-[#1E1D1B]" /> Inventari real
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-1.5 rounded-full bg-[#B9A894]" /> Referència del fons d&apos;armari
                </span>
              </div>
            </div>
          </section>

          {/* BLOCK C: ESTADÍSTIQUES PER OCASIÓ */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                C. Estadístiques per ocasió
              </h2>
              <p className="text-xs text-[#6B6258] tabular-nums">
                {report.occasionStats.totalUniqueInScope} peces úniques ·{' '}
                {report.occasionStats.totalAssignments} assignacions totals ({report.occasionStats.multiOccasionGarmentCount} peces polivalents) ·{' '}
                {report.occasionStats.pendingClassificationCount} pendents de classificar
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs pb-3 border-b border-[#EDE6DB]">
                <div>
                  <span className="text-[#6B6258] block text-[11px]">Ben cobertes</span>
                  <span className="font-medium text-[#4E6B48]">
                    {report.occasionStats.wellCoveredOccasions.join(', ') || 'En desenvolupament'}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B6258] block text-[11px]">Poca varietat</span>
                  <span className="font-medium text-[#8C6239]">
                    {report.occasionStats.lowVarietyOccasions.join(', ') || 'Cap'}
                  </span>
                </div>
                <div>
                  <span className="text-[#6B6258] block text-[11px]">Possibles mancances</span>
                  <span className="font-medium text-[#9C4A3A]">
                    {report.occasionStats.gapOccasions.join(', ') || 'Cap'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {report.occasionStats.items.map((row) => (
                  <div
                    key={row.occasion}
                    className="p-3.5 rounded-xl bg-white border border-[#E6DFD3] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#1E1D1B] truncate">
                        {row.occasion}
                      </span>
                      <span className="text-[11px] text-[#78634B] tabular-nums shrink-0">
                        {row.assignmentSharePercent}% assig.
                      </span>
                    </div>
                    <div className="text-lg font-editorial text-[#1E1D1B] tabular-nums">
                      {row.uniqueCount}{' '}
                      <span className="text-xs font-sans text-[#6B6258]">
                        / {row.referenceTarget} ref.
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6B6258] tabular-nums">
                      <span>{row.subcategoryVariety} tipologies</span>
                      <span
                        className={
                          row.delta >= 0 ? 'text-[#4E6B48]' : 'text-[#9C4A3A]'
                        }
                      >
                        {row.delta > 0 ? `+${row.delta}` : row.delta}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* BLOCK D: ESTADÍSTIQUES PER TEMPORADA */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                  D. Estadístiques per temporada
                </h2>
                <p className="text-xs text-[#6B6258] tabular-nums">
                  {report.seasonStats.pendingClassificationCount} peces pendents de classificar per temporada ·{' '}
                  {report.seasonStats.lowestVarietySeasons.length > 0
                    ? `Menys cobertura a: ${report.seasonStats.lowestVarietySeasons.join(', ')}`
                    : 'Cobertura estacional equilibrada'}
                </p>
              </div>

              <div className="flex items-center gap-1 bg-[#EFE9DF] p-1 rounded-xl border border-[#DFD6C9] self-start">
                <button
                  type="button"
                  onClick={() => setSeasonViewMode('global')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    seasonViewMode === 'global'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                      : 'text-[#59524A]'
                  }`}
                >
                  Vista global
                </button>
                <button
                  type="button"
                  onClick={() => setSeasonViewMode('by_category')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    seasonViewMode === 'by_category'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                      : 'text-[#59524A]'
                  }`}
                >
                  Per categoria
                </button>
              </div>
            </div>

            {seasonViewMode === 'global' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {report.seasonStats.global.map((row) => (
                  <div
                    key={row.season}
                    className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-1.5"
                  >
                    <div className="text-xs font-medium text-[#1E1D1B]">{row.label}</div>
                    <div className="text-2xl font-editorial text-[#1E1D1B] tabular-nums">
                      {row.uniqueCount}{' '}
                      <span className="text-xs font-sans text-[#6B6258]">({row.sharePercent}%)</span>
                    </div>
                    <div className="text-[11px] text-[#6B6258] tabular-nums">
                      Ref. orientativa: {row.referenceTarget} ({row.delta > 0 ? `+${row.delta}` : row.delta})
                    </div>
                    <div className="text-[11px] text-[#78634B] tabular-nums">
                      {row.categoryVariety} categories representades
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E2D9CB] text-[11px] uppercase tracking-wider text-[#78634B]">
                      <th className="py-3 px-4 font-medium">Categoria</th>
                      <th className="py-3 px-4 font-medium text-right">Total</th>
                      <th className="py-3 px-4 font-medium text-right">Primavera</th>
                      <th className="py-3 px-4 font-medium text-right">Estiu</th>
                      <th className="py-3 px-4 font-medium text-right">Tardor</th>
                      <th className="py-3 px-4 font-medium text-right">Hivern</th>
                      <th className="py-3 px-4 font-medium text-right">Tot l&apos;any</th>
                      <th className="py-3 px-4 font-medium text-right">Sense dades</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDE6DB] text-xs">
                    {report.seasonStats.byCategory.map((row) => (
                      <tr key={row.category} className="hover:bg-[#F4EFE8]/60">
                        <td className="py-3 px-4 font-medium text-[#1E1D1B]">{row.label}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.totalInCategory}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.bySeason.primavera}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.bySeason.estiu}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.bySeason.tardor}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.bySeason.hivern}</td>
                        <td className="py-3 px-4 text-right tabular-nums">{row.bySeason.atemporal}</td>
                        <td className="py-3 px-4 text-right tabular-nums text-[#6B6258]">
                          {row.missingSeasonCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* BLOCK E: DUPLICATS I REDUNDÀNCIES (Galeria visual comparativa) */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                  E. Duplicats i redundàncies
                </h2>
                <p className="text-xs text-[#6B6258]">
                  Comparació visual de peces similars. Diferencia duplicats probables de variants útils; mai recomana eliminar automàticament.
                </p>
              </div>

              {report.duplicates.dismissedCount > 0 && (
                <button
                  type="button"
                  onClick={handleRestoreAllDismissed}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDD4C6] bg-[#FAF8F5] text-xs text-[#59524A] hover:bg-[#EFE9DF] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restaurar {report.duplicates.dismissedCount} descartats</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Tots (${report.duplicates.items.length})`],
                  [
                    'very_likely_duplicate',
                    `Duplicat molt probable (${
                      report.duplicates.items.filter(
                        (d) => d.classification === 'very_likely_duplicate'
                      ).length
                    })`,
                  ],
                  [
                    'functional_redundancy',
                    `Redundància funcional (${
                      report.duplicates.items.filter(
                        (d) => d.classification === 'functional_redundancy'
                      ).length
                    })`,
                  ],
                  [
                    'useful_variant',
                    `Variant útil (${
                      report.duplicates.items.filter(
                        (d) => d.classification === 'useful_variant'
                      ).length
                    })`,
                  ],
                ] as Array<['all' | DuplicateClassification, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDuplicateFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    duplicateFilter === key
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {visibleDuplicates.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] text-xs text-[#6B6258]">
                No s&apos;han detectat coincidències en aquest criteri dins la selecció actual.
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {visibleDuplicates.map((dup) => {
                  const gA = garmentById.get(dup.garmentAId);
                  const gB = garmentById.get(dup.garmentBId);
                  if (!gA || !gB) return null;

                  return (
                    <article
                      key={dup.pairKey}
                      className="p-4 sm:p-5 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`font-semibold uppercase tracking-wide ${
                            dup.classification === 'very_likely_duplicate'
                              ? 'text-[#9C3B2E]'
                              : dup.classification === 'functional_redundancy'
                              ? 'text-[#8C6239]'
                              : 'text-[#4E6B48]'
                          }`}
                        >
                          {DUPLICATE_LABELS[dup.classification]}
                        </span>
                        <span className="text-[#6B6258]">
                          Confiança {dup.confidence.toLowerCase()} ·{' '}
                          {getReferenceCategoryLabel(dup.category)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        {[gA, gB].map((item) => (
                          <div
                            key={item.id}
                            className="p-2.5 rounded-xl bg-white border border-[#E6DFD3] flex items-start gap-2.5 min-w-0"
                          >
                            <GarmentThumb garment={item} sizeClass="w-14 h-18" />
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <p className="text-xs font-medium text-[#1E1D1B] line-clamp-2">
                                {item.name}
                              </p>
                              <p className="text-[11px] text-[#6B6258] truncate">
                                {item.primaryColor || 'Color sense definir'}
                                {item.material ? ` · ${item.material}` : ''}
                              </p>
                              <p className="text-[10px] text-[#78634B] truncate">
                                {getSubcategoryLabelCa(item.subcategory)}
                              </p>
                              <button
                                type="button"
                                onClick={() => onEditGarment(item)}
                                className="inline-flex items-center gap-1 text-[11px] text-[#59524A] hover:text-[#1E1D1B] underline pt-0.5 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                <span>Editar</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <p className="text-xs text-[#1E1D1B] leading-relaxed">{dup.reason}</p>
                      <p className="text-[11px] text-[#6B6258]">
                        Senyals: {dup.matchingSignals.join(' · ')}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#EDE6DB]">
                        {dup.classification !== 'useful_variant' && (
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkDuplicateRule(
                                dup.pairKey,
                                [gA.id, gB.id],
                                'useful_variant'
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                          >
                            <CopyCheck className="w-3.5 h-3.5 text-[#4E6B48]" />
                            <span>Són variants útils</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleMarkDuplicateRule(dup.pairKey, [gA.id, gB.id], 'dismissed')
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-[#6B6258] hover:text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Descartar comparació</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* BLOCK F: MANCANCES */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                  F. Mancances concretes per tipus de peça i color
                </h2>
                <p className="text-xs text-[#6B6258]">
                  Detall exacte de tipologies i tons pendents respecte al fons d&apos;armari, comprovant sempre peces existents que ja cobreixen parcialment la funció. Sense enllaços comercials.
                </p>
              </div>

              {onGenerateNeedsFromGaps && visibleGaps.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    onGenerateNeedsFromGaps(visibleGaps);
                    onNavigate?.('shopping');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ShoppingBag className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Generar llista de necessitats ({visibleGaps.length})
                  </span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Totes (${report.gaps.items.length})`],
                  [
                    'important',
                    `Importants (${
                      report.gaps.items.filter((g) => g.severity === 'important').length
                    })`,
                  ],
                  [
                    'moderate',
                    `Moderades (${
                      report.gaps.items.filter((g) => g.severity === 'moderate').length
                    })`,
                  ],
                  [
                    'optional',
                    `Opcionals (${
                      report.gaps.items.filter((g) => g.severity === 'optional').length
                    })`,
                  ],
                ] as Array<['all' | GapSeverity, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGapFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    gapFilter === key
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {visibleGaps.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] text-xs text-[#6B6258]">
                No hi ha mancances detectades dins d&apos;aquest filtre respecte al teu fons d&apos;armari.
              </div>
            ) : (
              <div className="space-y-3">
                {visibleGaps.map((gap) => (
                  <article
                    key={gap.id}
                    className="p-4 sm:p-5 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <ReferencePhotoThumb
                          src={gap.referenceImageUrl}
                          alt={gap.label}
                          sizeClass="w-16 h-20"
                        />
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                              className={`font-semibold uppercase tracking-wide ${
                                gap.severity === 'important'
                                  ? 'text-[#9C3B2E]'
                                  : gap.severity === 'moderate'
                                  ? 'text-[#8C6239]'
                                  : 'text-[#6B6258]'
                              }`}
                            >
                              {GAP_LABELS[gap.severity]}
                            </span>
                            <span className="text-[#78634B]">·</span>
                            <span className="text-[#78634B]">
                              {getReferenceCategoryLabel(gap.category)} ·{' '}
                              {getSubcategoryLabelCa(gap.subcategory)}
                            </span>
                          </div>
                          <h3 className="text-sm font-medium text-[#1E1D1B]">{gap.label}</h3>
                          {gap.fitOrCut && (
                            <p className="text-xs text-[#6B6258]">{gap.fitOrCut}</p>
                          )}

                          {/* Recommended vs Missing Colors */}
                          {gap.recommendedColors.length > 0 && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[11px]">
                              <span className="text-[#6B6258]">Colors recomanats:</span>
                              {gap.recommendedColors.map((col) => {
                                const isMissing = gap.missingReferenceColors.includes(col);
                                return (
                                  <span
                                    key={col}
                                    className={`inline-flex items-center gap-1 ${
                                      isMissing
                                        ? 'text-[#9C4A3A] font-medium'
                                        : 'text-[#4E6B48]'
                                    }`}
                                  >
                                    <span
                                      className="w-2.5 h-2.5 rounded-full border border-[#B8AEA0] shrink-0"
                                      style={{ backgroundColor: getReferenceColorHex(col) }}
                                    />
                                    <span>
                                      {col}
                                      {isMissing ? ' (pendent)' : ' ✓'}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {gap.currentColors.length > 0 && (
                            <p className="text-[11px] text-[#59524A]">
                              Tens en aquesta tipologia: {gap.currentColors.join(', ')}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-semibold text-[#1E1D1B]">
                          Actual: {gap.currentCount} · Referència: {gap.referenceCount}
                        </div>
                        <div className="text-[11px] font-medium text-[#9C4A3A]">
                          Diferència: {gap.difference}
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#59524A] leading-relaxed">{gap.justification}</p>

                    {gap.coverageNote && (
                      <div className="p-3 rounded-xl bg-white border border-[#E6DFD3] space-y-2">
                        <p className="text-[11px] font-medium text-[#4E6B48]">
                          Cobertura parcial amb peces existents: {gap.coverageNote}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {gap.existingSubstitutes.map((sub) => {
                            const g = garmentById.get(sub.garmentId);
                            if (!g) return null;
                            return (
                              <button
                                key={sub.garmentId}
                                type="button"
                                onClick={() => onEditGarment(g)}
                                className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-[11px] text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                              >
                                <GarmentThumb garment={g} sizeClass="w-6 h-7" />
                                <span className="truncate max-w-[180px]">{g.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* BLOCK G: EXCESSOS I DESEQUILIBRIS */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-editorial text-xl sm:text-2xl text-[#1E1D1B]">
                  G. Sobreexistències i desequilibris detallats
                </h2>
                <p className="text-xs text-[#6B6258]">
                  Desglossament per tipus de peça concret i concentració cromàtica respecte al fons d&apos;armari, per revisar amb criteri propi.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Tots (${report.excessesAndImbalances.items.length})`],
                  [
                    'piece_excess',
                    `Per tipus de peça (${
                      report.excessesAndImbalances.items.filter(
                        (x) => x.kind === 'piece_excess' || x.kind === 'unplanned_piece_type'
                      ).length
                    })`,
                  ],
                  [
                    'color_excess_in_piece',
                    `Concentració de color (${
                      report.excessesAndImbalances.items.filter(
                        (x) => x.kind === 'color_excess_in_piece'
                      ).length
                    })`,
                  ],
                  [
                    'structural',
                    `Desequilibris globals (${
                      report.excessesAndImbalances.items.filter(
                        (x) =>
                          x.kind !== 'piece_excess' &&
                          x.kind !== 'unplanned_piece_type' &&
                          x.kind !== 'color_excess_in_piece'
                      ).length
                    })`,
                  ],
                ] as Array<
                  ['all' | 'piece_excess' | 'color_excess_in_piece' | 'structural', string]
                >
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setExcessFilter(key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    excessFilter === key
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {visibleExcesses.length === 0 ? (
              <div className="p-6 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] text-xs text-[#6B6258]">
                No s&apos;observen sobreexistències ni desequilibris destacables en aquesta selecció.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {visibleExcesses.map((item) => (
                  <article
                    key={item.id}
                    className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#E2D9CB] space-y-2.5"
                  >
                    <div className="flex items-start gap-3">
                      {item.referenceImageUrl ? (
                        <ReferencePhotoThumb
                          src={item.referenceImageUrl}
                          alt={item.title}
                          sizeClass="w-12 h-15"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-[#EFE9DF] flex items-center justify-center shrink-0">
                          <Layers className="w-4 h-4 text-[#78634B]" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] uppercase tracking-wider font-medium text-[#78634B]">
                            {item.kind === 'piece_excess' && 'Sobreexistència per tipus de peça'}
                            {item.kind === 'color_excess_in_piece' && 'Concentració de color'}
                            {item.kind === 'unplanned_piece_type' && "Fora del fons d'armari"}
                            {item.kind === 'category_excess' && 'Total de categoria'}
                            {item.kind === 'style_concentration' && "Concentració d'estil"}
                            {item.kind === 'seasonal_imbalance' && 'Balanç estacional'}
                            {item.kind === 'occasion_imbalance' && "Balanç d'ocasions"}
                            {item.kind === 'similar_variants' && 'Variants similars'}
                          </span>
                          <span className="text-[11px] font-semibold text-[#8C6239] tabular-nums">
                            {item.metric}
                          </span>
                        </div>
                        <h3 className="text-sm font-medium text-[#1E1D1B] leading-snug">
                          {item.title}
                        </h3>
                      </div>
                    </div>

                    {item.colorBreakdown && item.colorBreakdown.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#59524A]">
                        {item.colorBreakdown.map((cb) => (
                          <span key={cb.color} className="inline-flex items-center gap-1 tabular-nums">
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-[#B8AEA0] shrink-0"
                              style={{ backgroundColor: getReferenceColorHex(cb.color) }}
                            />
                            <span>
                              {cb.color}: {cb.count}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    <p className="text-xs text-[#59524A] leading-relaxed">{item.summary}</p>
                    {item.garmentIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.garmentIds.slice(0, 8).map((id) => {
                          const g = garmentById.get(id);
                          if (!g) return null;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onEditGarment(g)}
                              title={g.name}
                              className="rounded-lg border border-[#DDD4C6] overflow-hidden hover:border-[#78634B] cursor-pointer"
                            >
                              <GarmentThumb garment={g} sizeClass="w-10 h-12" />
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
