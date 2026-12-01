import React, { useMemo, useRef, useState } from 'react';
import {
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  Check,
  SlidersHorizontal,
  ImagePlus,
  Shirt,
  Sparkles,
} from 'lucide-react';
import {
  Garment,
  ReferenceCategoryKey,
  ReferencePieceRole,
  ReferenceWardrobeEntry,
  ReferenceWardrobeProfile,
  Season,
  StylePreferences,
} from '../types/wardrobe';
import {
  assignGarmentsToReferenceEntries,
  getAllReferenceOccasions,
  getAllReferenceStyles,
  getDefaultReferenceColorsForSubcategory,
  getDefaultReferenceImageForSubcategory,
  getReferenceCategoryLabel,
  getReferenceColorHex,
  REFERENCE_CATEGORY_ORDER,
  REFERENCE_COLOR_OPTIONS,
  REFERENCE_ROLE_LABELS,
  REFERENCE_SUBCATEGORY_SUGGESTIONS,
} from '../utils/referenceWardrobe';
import { compressUploadedImage } from '../utils/imageCrop';
import { groupAndSortGarmentsByCategory } from '../utils/personalPreferences';

interface ReferenceWardrobeEditorProps {
  profile: ReferenceWardrobeProfile;
  garments: Garment[];
  preferences: StylePreferences;
  onSaveProfile: (next: ReferenceWardrobeProfile) => void;
  onResetProfile: () => void;
}

const SEASON_SHORT: Array<{ key: Season; label: string }> = [
  { key: 'primavera', label: 'Primavera' },
  { key: 'estiu', label: 'Estiu' },
  { key: 'tardor', label: 'Tardor' },
  { key: 'hivern', label: 'Hivern' },
  { key: 'atemporal', label: "Tot l'any" },
];

const ROLE_OPTIONS: ReferencePieceRole[] = ['basic', 'versatile', 'special', 'experimental'];

const ReferenceThumb: React.FC<{
  src?: string;
  alt: string;
  sizeClass?: string;
  onClick?: () => void;
}> = ({ src, alt, sizeClass = 'w-20 h-24', onClick }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${sizeClass} rounded-xl bg-[#EFE9DF] border border-[#DDD4C6] flex flex-col items-center justify-center gap-1 shrink-0 text-[#9A8E81] ${
          onClick ? 'cursor-pointer hover:border-[#78634B]' : 'cursor-default'
        }`}
      >
        <Shirt className="w-5 h-5" />
        <span className="text-[9px] uppercase tracking-wider">Foto</span>
      </button>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      onClick={onClick}
      className={`${sizeClass} rounded-xl object-cover border border-[#DDD4C6] bg-white shrink-0 ${
        onClick ? 'cursor-pointer hover:border-[#78634B]' : ''
      }`}
    />
  );
};

export const ReferenceWardrobeEditor: React.FC<ReferenceWardrobeEditorProps> = ({
  profile,
  garments,
  preferences,
  onSaveProfile,
  onResetProfile,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'all' | ReferenceCategoryKey>('all');
  const [newStyleInput, setNewStyleInput] = useState('');
  const [newOccasionInput, setNewOccasionInput] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [wardrobePickerEntryId, setWardrobePickerEntryId] = useState<string | null>(null);
  const [customColorInputs, setCustomColorInputs] = useState<Record<string, string>>({});
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadTargetEntryId, setUploadTargetEntryId] = useState<string | null>(null);

  // Add-entry form state
  const [draftCategory, setDraftCategory] = useState<ReferenceCategoryKey>('tops');
  const [draftSubcategory, setDraftSubcategory] = useState<string>('t_shirt');
  const [draftLabel, setDraftLabel] = useState<string>('');
  const [draftFitOrCut, setDraftFitOrCut] = useState<string>('');
  const [draftTarget, setDraftTarget] = useState<number>(2);
  const [draftRole, setDraftRole] = useState<ReferencePieceRole>('versatile');
  const [draftColors, setDraftColors] = useState<string[]>(['Negre', 'Blanc trencat', 'Beix / Cru']);
  const [draftImageUrl, setDraftImageUrl] = useState<string>(
    getDefaultReferenceImageForSubcategory('tops', 't_shirt')
  );
  const [draftStyles, setDraftStyles] = useState<string[]>(['Minimalista', 'Casual']);
  const [draftOccasions, setDraftOccasions] = useState<string[]>(['Diari']);
  const [draftSeasons, setDraftSeasons] = useState<Season[]>(['atemporal']);

  const ownedGarments = useMemo(
    () => garments.filter((g) => g.status !== 'pending' && g.status !== 'discarded'),
    [garments]
  );

  const assignment = useMemo(
    () => assignGarmentsToReferenceEntries(ownedGarments, profile.entries),
    [ownedGarments, profile.entries]
  );

  const availableStyles = useMemo(
    () => getAllReferenceStyles(profile, ownedGarments, preferences),
    [profile, ownedGarments, preferences]
  );

  const availableOccasions = useMemo(
    () => getAllReferenceOccasions(profile, ownedGarments),
    [profile, ownedGarments]
  );

  const totalReferencePieces = useMemo(
    () => profile.entries.reduce((acc, e) => acc + Math.max(0, e.targetQuantity || 0), 0),
    [profile.entries]
  );

  const visibleEntries = useMemo(() => {
    if (selectedCategory === 'all') return profile.entries;
    return profile.entries.filter((e) => e.category === selectedCategory);
  }, [profile.entries, selectedCategory]);

  const updateEntries = (nextEntries: ReferenceWardrobeEntry[]) => {
    onSaveProfile({
      ...profile,
      entries: nextEntries,
    });
  };

  const handleQuantityChange = (id: string, delta: number) => {
    updateEntries(
      profile.entries.map((e) =>
        e.id === id
          ? { ...e, targetQuantity: Math.max(0, Math.min(99, (e.targetQuantity || 0) + delta)) }
          : e
      )
    );
  };

  const handleRoleChange = (id: string, role: ReferencePieceRole) => {
    updateEntries(profile.entries.map((e) => (e.id === id ? { ...e, role } : e)));
  };

  const handleFieldChange = (
    id: string,
    field: 'label' | 'fitOrCut' | 'referenceImageUrl',
    value: string
  ) => {
    updateEntries(profile.entries.map((e) => (e.id === id ? { ...e, [field]: value } : e)));
  };

  const handleToggleArrayTag = (
    id: string,
    field: 'styles' | 'occasions' | 'seasons' | 'recommendedColors',
    value: string
  ) => {
    updateEntries(
      profile.entries.map((e) => {
        if (e.id !== id) return e;
        const current = (e[field] || []) as string[];
        const exists = current.some((x) => x.toLowerCase() === value.toLowerCase());
        const next = exists
          ? current.filter((x) => x.toLowerCase() !== value.toLowerCase())
          : [...current, value];
        return {
          ...e,
          [field]: next,
        };
      })
    );
  };

  const handleAddCustomColorToEntry = (id: string) => {
    const raw = (customColorInputs[id] || '').trim();
    if (!raw) return;
    const formatted = raw.charAt(0).toUpperCase() + raw.slice(1);
    updateEntries(
      profile.entries.map((e) => {
        if (e.id !== id) return e;
        const current = e.recommendedColors || [];
        if (current.some((c) => c.toLowerCase() === formatted.toLowerCase())) return e;
        return {
          ...e,
          recommendedColors: [...current, formatted],
        };
      })
    );
    setCustomColorInputs((prev) => ({ ...prev, [id]: '' }));
  };

  const handleTriggerImageUpload = (targetId: string) => {
    setUploadTargetEntryId(targetId);
    if (uploadInputRef.current) {
      uploadInputRef.current.value = '';
      uploadInputRef.current.click();
    }
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTargetEntryId) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const raw = ev.target?.result as string;
      if (!raw) return;
      try {
        const compressed = await compressUploadedImage(raw, 360, 0.72);
        if (uploadTargetEntryId === '__draft__') {
          setDraftImageUrl(compressed);
        } else {
          handleFieldChange(uploadTargetEntryId, 'referenceImageUrl', compressed);
        }
      } catch {
        // Ignore invalid image files silently
      } finally {
        setUploadTargetEntryId(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleDeleteEntry = (id: string) => {
    updateEntries(profile.entries.filter((e) => e.id !== id));
    if (editingEntryId === id) setEditingEntryId(null);
  };

  const handleAddCustomStyle = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newStyleInput.trim();
    if (!clean) return;
    if (!availableStyles.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      onSaveProfile({
        ...profile,
        customStyles: [...(profile.customStyles || []), clean],
      });
    }
    setNewStyleInput('');
  };

  const handleAddCustomOccasion = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newOccasionInput.trim();
    if (!clean) return;
    if (!availableOccasions.some((o) => o.toLowerCase() === clean.toLowerCase())) {
      onSaveProfile({
        ...profile,
        customOccasions: [...(profile.customOccasions || []), clean],
      });
    }
    setNewOccasionInput('');
  };

  const handleCategoryDraftChange = (cat: ReferenceCategoryKey) => {
    setDraftCategory(cat);
    const firstSub = REFERENCE_SUBCATEGORY_SUGGESTIONS[cat]?.[0]?.value || 'all';
    setDraftSubcategory(firstSub);
    setDraftColors(getDefaultReferenceColorsForSubcategory(cat, firstSub));
    setDraftImageUrl(getDefaultReferenceImageForSubcategory(cat, firstSub));
  };

  const handleSubcategoryDraftChange = (sub: string) => {
    setDraftSubcategory(sub);
    setDraftColors(getDefaultReferenceColorsForSubcategory(draftCategory, sub));
    setDraftImageUrl(getDefaultReferenceImageForSubcategory(draftCategory, sub));
  };

  const handleCreateEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const subLabel =
      REFERENCE_SUBCATEGORY_SUGGESTIONS[draftCategory]?.find((s) => s.value === draftSubcategory)
        ?.label || draftSubcategory;
    const newEntry: ReferenceWardrobeEntry = {
      id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      category: draftCategory,
      subcategory: draftSubcategory,
      label: draftLabel.trim() || subLabel,
      fitOrCut: draftFitOrCut.trim() || undefined,
      recommendedColors:
        draftColors.length > 0
          ? draftColors
          : getDefaultReferenceColorsForSubcategory(draftCategory, draftSubcategory),
      referenceImageUrl:
        draftImageUrl || getDefaultReferenceImageForSubcategory(draftCategory, draftSubcategory),
      targetQuantity: Math.max(0, Math.min(99, draftTarget)),
      styles: draftStyles.length > 0 ? draftStyles : ['Minimalista'],
      occasions: draftOccasions.length > 0 ? draftOccasions : ['Diari'],
      seasons: draftSeasons.length > 0 ? draftSeasons : ['atemporal'],
      role: draftRole,
    };
    onSaveProfile({
      ...profile,
      entries: [newEntry, ...profile.entries],
    });
    setDraftLabel('');
    setDraftFitOrCut('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleImageFileSelected}
      />

      {/* Header & Style Definition */}
      <section className="p-5 sm:p-6 rounded-2xl bg-[#F4EFE8] border border-[#E2D9CB] space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 flex-1 min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-[#78634B] font-medium">
              Armari de referència detallat
            </p>
            <input
              type="text"
              value={profile.baseStyleHeadline}
              onChange={(e) =>
                onSaveProfile({
                  ...profile,
                  baseStyleHeadline: e.target.value,
                })
              }
              aria-label="Estil de partida del fons d'armari"
              className="w-full max-w-2xl bg-transparent font-editorial text-xl sm:text-2xl text-[#1E1D1B] border-b border-transparent focus:border-[#78634B] focus:outline-none py-0.5"
            />
            <p className="text-xs text-[#6B6258] max-w-3xl leading-relaxed">
              Cada tipologia inclou talls, colors recomanats i fotografia orientativa. Pots ajustar quantitats, colors, imatge pròpia o crear nous tipus de peça per comparar-ho amb precisió a Anàlisis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="px-3 py-2 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] text-right">
              <div className="text-[11px] text-[#78634B]">Referència orientativa</div>
              <div className="text-sm font-semibold text-[#1E1D1B] tabular-nums">
                {totalReferencePieces} peces · {profile.entries.length} tipus concrets
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Afegir tipus de peça</span>
            </button>

            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#59524A] hover:bg-[#EFE9DF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restablir proposta</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-[#FAF8F5] border border-[#D4B483] rounded-xl px-2.5 py-1.5">
                <span className="text-[11px] text-[#6B5434]">Restablir?</span>
                <button
                  type="button"
                  onClick={() => {
                    onResetProfile();
                    setConfirmReset(false);
                  }}
                  className="px-2 py-1 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-[11px] font-medium cursor-pointer"
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded-lg text-[11px] text-[#6B6258] hover:bg-[#EFE9DF] cursor-pointer"
                >
                  No
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Dynamic Styles & Occasions Extensibility */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#E2D9CB]">
          <form onSubmit={handleAddCustomStyle} className="flex items-center gap-2">
            <input
              type="text"
              value={newStyleInput}
              onChange={(e) => setNewStyleInput(e.target.value)}
              placeholder="Incorporar un estil nou (ex: Artístic, Avantguarda...)"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs text-[#1E1D1B] placeholder:text-[#9A8E81] focus:outline-none focus:border-[#78634B]"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Estil
            </button>
          </form>

          <form onSubmit={handleAddCustomOccasion} className="flex items-center gap-2">
            <input
              type="text"
              value={newOccasionInput}
              onChange={(e) => setNewOccasionInput(e.target.value)}
              placeholder="Afegir ocasió nova (ex: Concerts, Viatges feina...)"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs text-[#1E1D1B] placeholder:text-[#9A8E81] focus:outline-none focus:border-[#78634B]"
            />
            <button
              type="submit"
              className="px-3 py-2 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] whitespace-nowrap shrink-0 cursor-pointer"
            >
              + Ocasió
            </button>
          </form>
        </div>
      </section>

      {/* Add New Reference Entry Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateEntry}
          className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#C9BFA9] space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-editorial text-lg text-[#1E1D1B]">
              Nou tipus de peça al fons d&apos;armari
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-[#6B6258] hover:text-[#1E1D1B] cursor-pointer"
            >
              Tancar
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="flex flex-col items-center gap-1.5 shrink-0">
              <ReferenceThumb
                src={draftImageUrl}
                alt="Previsualització orientativa"
                sizeClass="w-24 h-28"
                onClick={() => handleTriggerImageUpload('__draft__')}
              />
              <button
                type="button"
                onClick={() => handleTriggerImageUpload('__draft__')}
                className="inline-flex items-center gap-1 text-[11px] text-[#78634B] hover:text-[#1E1D1B] underline cursor-pointer"
              >
                <ImagePlus className="w-3 h-3" />
                <span>Canviar foto</span>
              </button>
            </div>

            <div className="flex-1 w-full space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Categoria
                  </label>
                  <select
                    value={draftCategory}
                    onChange={(e) =>
                      handleCategoryDraftChange(e.target.value as ReferenceCategoryKey)
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                  >
                    {REFERENCE_CATEGORY_ORDER.map((cat) => (
                      <option key={cat} value={cat}>
                        {getReferenceCategoryLabel(cat)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Subcategoria
                  </label>
                  <select
                    value={draftSubcategory}
                    onChange={(e) => handleSubcategoryDraftChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                  >
                    {(REFERENCE_SUBCATEGORY_SUGGESTIONS[draftCategory] || []).map((sub) => (
                      <option key={sub.value} value={sub.value}>
                        {sub.label}
                      </option>
                    ))}
                    <option value="all">Qualsevol dins la categoria</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Quantitat orientativa
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={99}
                    value={draftTarget}
                    onChange={(e) => setDraftTarget(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B] tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Funció
                  </label>
                  <select
                    value={draftRole}
                    onChange={(e) => setDraftRole(e.target.value as ReferencePieceRole)}
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r} value={r}>
                        {REFERENCE_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Tipus de peça concret
                  </label>
                  <input
                    type="text"
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    placeholder="Ex: Jersei de punt gruixut amb textura o coll rodó"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#6B6258] mb-1">
                    Tall, silueta o material orientatiu
                  </label>
                  <input
                    type="text"
                    value={draftFitOrCut}
                    onChange={(e) => setDraftFitOrCut(e.target.value)}
                    placeholder="Ex: Tall recte oversize en llana o cotó gruixut"
                    className="w-full px-3 py-2 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#1E1D1B]"
                  />
                </div>
              </div>
            </div>
          </div>

          <div>
            <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Colors recomanats</p>
            <div className="flex flex-wrap gap-1.5">
              {REFERENCE_COLOR_OPTIONS.map((c) => {
                const active = draftColors.some(
                  (dc) => dc.toLowerCase() === c.label.toLowerCase()
                );
                return (
                  <button
                    key={c.label}
                    type="button"
                    onClick={() =>
                      setDraftColors((prev) =>
                        active
                          ? prev.filter((x) => x.toLowerCase() !== c.label.toLowerCase())
                          : [...prev, c.label]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                        : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                      style={{ backgroundColor: c.hex }}
                    />
                    <span>{c.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Estils</p>
              <div className="flex flex-wrap gap-1.5">
                {availableStyles.map((st) => {
                  const active = draftStyles.includes(st);
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() =>
                        setDraftStyles((prev) =>
                          active ? prev.filter((x) => x !== st) : [...prev, st]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                      }`}
                    >
                      {st}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Ocasions</p>
              <div className="flex flex-wrap gap-1.5">
                {availableOccasions.map((occ) => {
                  const active = draftOccasions.includes(occ);
                  return (
                    <button
                      key={occ}
                      type="button"
                      onClick={() =>
                        setDraftOccasions((prev) =>
                          active ? prev.filter((x) => x !== occ) : [...prev, occ]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                          : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                      }`}
                    >
                      {occ}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Temporades</p>
              <div className="flex flex-wrap gap-1.5">
                {SEASON_SHORT.map((s) => {
                  const active = draftSeasons.includes(s.key);
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() =>
                        setDraftSeasons((prev) =>
                          active ? prev.filter((x) => x !== s.key) : [...prev, s.key]
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#4E5B45] text-[#FAF8F5] border-[#4E5B45]'
                          : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                      }`}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 rounded-lg border border-[#DDD4C6] text-xs text-[#59524A] hover:bg-[#EFE9DF] cursor-pointer"
            >
              Cancel·lar
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Afegir al fons d&apos;armari</span>
            </button>
          </div>
        </form>
      )}

      {/* Category Navigation Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            selectedCategory === 'all'
              ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
              : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
          }`}
        >
          Totes ({profile.entries.length})
        </button>
        {REFERENCE_CATEGORY_ORDER.map((cat) => {
          const count = profile.entries.filter((e) => e.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedCategory === cat
                  ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                  : 'bg-[#FAF8F5] text-[#59524A] border-[#DFD6C9] hover:bg-[#EFE9DF]'
              }`}
            >
              {getReferenceCategoryLabel(cat)} ({count})
            </button>
          );
        })}
      </div>

      {/* Reference Entries List */}
      <div className="space-y-3">
        {visibleEntries.map((entry) => {
          const matchedGarments = assignment.garmentsByEntryId.get(entry.id) || [];
          const realCount = matchedGarments.length;
          const isEditing = editingEntryId === entry.id;
          const isPickerOpen = wardrobePickerEntryId === entry.id;
          const diff = realCount - (entry.targetQuantity || 0);
          const colors =
            Array.isArray(entry.recommendedColors) && entry.recommendedColors.length > 0
              ? entry.recommendedColors
              : getDefaultReferenceColorsForSubcategory(entry.category, entry.subcategory);
          const photoUrl =
            entry.referenceImageUrl ||
            getDefaultReferenceImageForSubcategory(entry.category, entry.subcategory);

          return (
            <div
              key={entry.id}
              className="rounded-xl bg-[#FAF8F5] border border-[#E2D9CB] p-4 transition-colors"
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <ReferenceThumb
                    src={photoUrl}
                    alt={entry.label}
                    sizeClass="w-20 h-24 sm:w-22 sm:h-26"
                    onClick={() => setEditingEntryId(isEditing ? null : entry.id)}
                  />

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#78634B]">
                      <span className="font-medium uppercase tracking-wide">
                        {getReferenceCategoryLabel(entry.category)}
                      </span>
                      <span>·</span>
                      <span>{REFERENCE_ROLE_LABELS[entry.role]}</span>
                      {entry.styles.length > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-[#59524A]">{entry.styles.join(', ')}</span>
                        </>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={entry.label}
                          onChange={(e) => handleFieldChange(entry.id, 'label', e.target.value)}
                          placeholder="Nom concret del tipus de peça"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#C9BFA9] text-sm font-medium text-[#1E1D1B] focus:outline-none"
                        />
                        <input
                          type="text"
                          value={entry.fitOrCut || ''}
                          onChange={(e) => handleFieldChange(entry.id, 'fitOrCut', e.target.value)}
                          placeholder="Tall, silueta o teixit orientatiu..."
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#DDD4C6] text-xs text-[#59524A] focus:outline-none"
                        />
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-[#1E1D1B] break-words">
                          {entry.label}
                        </p>
                        {entry.fitOrCut && (
                          <p className="text-xs text-[#59524A]">{entry.fitOrCut}</p>
                        )}
                      </>
                    )}

                    {/* Recommended Colors Swatches Row */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                      <span className="text-[11px] font-medium text-[#78634B]">
                        Colors orientatius:
                      </span>
                      {colors.map((colorName) => (
                        <span
                          key={colorName}
                          className="inline-flex items-center gap-1.5 text-[11px] text-[#1E1D1B]"
                        >
                          <span
                            className="w-3 h-3 rounded-full border border-[#B8AEA0] shrink-0"
                            style={{ backgroundColor: getReferenceColorHex(colorName) }}
                          />
                          <span>{colorName}</span>
                        </span>
                      ))}
                    </div>

                    <p className="text-[11px] text-[#6B6258]">
                      Ocasions: {entry.occasions.join(', ') || 'Sense assignar'} · Temporades:{' '}
                      {entry.seasons
                        .map((s) => SEASON_SHORT.find((o) => o.key === s)?.label || s)
                        .join(', ')}
                    </p>
                    {entry.notes && (
                      <p className="text-[11px] text-[#78634B] italic">{entry.notes}</p>
                    )}
                  </div>
                </div>

                {/* Right side controls: Real vs Target Stepper + Edit + Delete */}
                <div className="flex flex-wrap items-center gap-3 shrink-0 self-start md:self-center">
                  <div className="text-right pr-2 border-r border-[#E6DFD3]">
                    <div className="text-[11px] text-[#6B6258]">Real / Ref.</div>
                    <div className="text-sm font-semibold tabular-nums text-[#1E1D1B]">
                      {realCount} / {entry.targetQuantity}{' '}
                      <span
                        className={`text-xs font-medium ${
                          diff === 0
                            ? 'text-[#4E6B48]'
                            : diff > 0
                            ? 'text-[#8C6239]'
                            : 'text-[#9C4A3A]'
                        }`}
                      >
                        ({diff > 0 ? `+${diff}` : diff})
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 bg-white border border-[#DDD4C6] rounded-lg p-0.5">
                    <button
                      type="button"
                      onClick={() => handleQuantityChange(entry.id, -1)}
                      aria-label={`Reduir quantitat de ${entry.label}`}
                      className="p-1.5 rounded-md text-[#59524A] hover:bg-[#EFE9DF] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center text-xs font-semibold text-[#1E1D1B] tabular-nums">
                      {entry.targetQuantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleQuantityChange(entry.id, 1)}
                      aria-label={`Augmentar quantitat de ${entry.label}`}
                      className="p-1.5 rounded-md text-[#59524A] hover:bg-[#EFE9DF] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setEditingEntryId(isEditing ? null : entry.id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isEditing
                        ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                        : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>{isEditing ? 'Fet' : 'Ajustar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteEntry(entry.id)}
                    aria-label={`Eliminar ${entry.label}`}
                    className="p-1.5 rounded-lg text-[#8C7F70] hover:text-[#9C3B2E] hover:bg-[#FBEBE8] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Expanded Inline Editor */}
              {isEditing && (
                <div className="mt-4 pt-4 border-t border-[#E6DFD3] space-y-4">
                  {/* Photo Reference Controls */}
                  <div className="p-3 rounded-xl bg-white border border-[#E6DFD3] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#6B6258]">
                        Fotografia orientativa d&apos;aquest tipus de peça
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleTriggerImageUpload(entry.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-[11px] font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                        >
                          <ImagePlus className="w-3 h-3" />
                          <span>Pujar foto</span>
                        </button>
                        {ownedGarments.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setWardrobePickerEntryId(isPickerOpen ? null : entry.id)
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#FAF8F5] border border-[#DDD4C6] text-[11px] font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                          >
                            <Shirt className="w-3 h-3" />
                            <span>Triar del meu armari</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            handleFieldChange(
                              entry.id,
                              'referenceImageUrl',
                              getDefaultReferenceImageForSubcategory(
                                entry.category,
                                entry.subcategory
                              )
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] text-[#78634B] hover:text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Foto d&apos;estudi</span>
                        </button>
                      </div>
                    </div>

                    {isPickerOpen && (
                      <div className="pt-2 border-t border-[#EDE6DB]">
                        <p className="text-[11px] text-[#6B6258] mb-2">
                          Selecciona una foto del teu armari real per fer-la servir com a referència visual:
                        </p>
                        <div className="max-h-52 overflow-y-auto pr-1 space-y-2.5">
                          {groupAndSortGarmentsByCategory(
                            ownedGarments.filter(
                              (g) =>
                                Boolean(g.imageUrl) &&
                                (g.category === entry.category || entry.category === 'sportswear')
                            )
                          ).map((group) => (
                            <div key={group.category} className="space-y-1.5">
                              <div className="flex items-center justify-between text-[10px] font-medium text-[#78634B] border-b border-[#EDE6DB] pb-0.5">
                                <span>{group.label}</span>
                                <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {group.items.map((g) => (
                                  <button
                                    key={g.id}
                                    type="button"
                                    onClick={() => {
                                      handleFieldChange(entry.id, 'referenceImageUrl', g.imageUrl);
                                      setWardrobePickerEntryId(null);
                                    }}
                                    title={g.name}
                                    className="flex flex-col items-center gap-1 p-1 rounded-lg border border-[#DDD4C6] hover:border-[#1E1D1B] bg-[#FAF8F5] cursor-pointer w-16"
                                  >
                                    <img
                                      src={g.imageUrl}
                                      alt={g.name}
                                      loading="lazy"
                                      referrerPolicy="no-referrer"
                                      className="w-12 h-14 object-cover rounded"
                                    />
                                    <span className="text-[9px] text-[#1E1D1B] truncate w-full text-center">
                                      {g.name}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Colors Selector */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-medium text-[#6B6258]">
                        Colors recomanats per a aquesta tipologia
                      </p>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={customColorInputs[entry.id] || ''}
                          onChange={(e) =>
                            setCustomColorInputs((prev) => ({
                              ...prev,
                              [entry.id]: e.target.value,
                            }))
                          }
                          placeholder="Altre color..."
                          className="w-28 px-2 py-1 rounded-lg bg-white border border-[#DDD4C6] text-[11px] text-[#1E1D1B]"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddCustomColorToEntry(entry.id)}
                          className="px-2 py-1 rounded-lg bg-white border border-[#DDD4C6] text-[11px] font-medium text-[#1E1D1B] hover:bg-[#EFE9DF] cursor-pointer"
                        >
                          + Color
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {REFERENCE_COLOR_OPTIONS.map((c) => {
                        const active = colors.some(
                          (col) => col.toLowerCase() === c.label.toLowerCase()
                        );
                        return (
                          <button
                            key={c.label}
                            type="button"
                            onClick={() =>
                              handleToggleArrayTag(entry.id, 'recommendedColors', c.label)
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                            }`}
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                              style={{ backgroundColor: c.hex }}
                            />
                            <span>{c.label}</span>
                          </button>
                        );
                      })}
                      {/* Render any custom colors outside standard palette */}
                      {colors
                        .filter(
                          (c) =>
                            !REFERENCE_COLOR_OPTIONS.some(
                              (opt) => opt.label.toLowerCase() === c.toLowerCase()
                            )
                        )
                        .map((customCol) => (
                          <button
                            key={customCol}
                            type="button"
                            onClick={() =>
                              handleToggleArrayTag(entry.id, 'recommendedColors', customCol)
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] border bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B] cursor-pointer whitespace-nowrap"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/30 shrink-0"
                              style={{ backgroundColor: getReferenceColorHex(customCol) }}
                            />
                            <span>{customCol} ×</span>
                          </button>
                        ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#6B6258]">Funció:</span>
                    {ROLE_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => handleRoleChange(entry.id, r)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer ${
                          entry.role === r
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-white text-[#59524A] border-[#DDD4C6]'
                        }`}
                      >
                        {REFERENCE_ROLE_LABELS[r]}
                      </button>
                    ))}
                  </div>

                  <div>
                    <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Estils</p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableStyles.map((st) => {
                        const active = entry.styles.includes(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => handleToggleArrayTag(entry.id, 'styles', st)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                                : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                            }`}
                          >
                            {st}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Ocasions</p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableOccasions.map((occ) => {
                        const active = entry.occasions.includes(occ);
                        return (
                          <button
                            key={occ}
                            type="button"
                            onClick={() => handleToggleArrayTag(entry.id, 'occasions', occ)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                                : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                            }`}
                          >
                            {occ}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-medium text-[#6B6258] mb-1.5">Temporades</p>
                    <div className="flex flex-wrap gap-1.5">
                      {SEASON_SHORT.map((s) => {
                        const active = entry.seasons.includes(s.key);
                        return (
                          <button
                            key={s.key}
                            type="button"
                            onClick={() => handleToggleArrayTag(entry.id, 'seasons', s.key)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] border cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-[#4E5B45] text-[#FAF8F5] border-[#4E5B45]'
                                : 'bg-white text-[#59524A] border-[#DDD4C6] hover:bg-[#EFE9DF]'
                            }`}
                          >
                            {s.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
