import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Plus,
  ShieldAlert,
  Shirt,
  X,
} from 'lucide-react';
import {
  CompatibilityMatrixRule,
  CompatibilityMatrixState,
  FormalityLevel,
  Garment,
  OccasionKey,
  PersonalPreferencesProfile,
  Season,
} from '../types/wardrobe';
import {
  COMPATIBILITY_MATRIX_STATE_OPTIONS,
  detectCompatibilityRuleContradictions,
  getCompatibilityLabelCa,
  getGroupedMatchCategoryOptions,
  groupAndSortGarmentsByCategory,
  makeCompatibilityPairKey,
  normalizeCompatibilityToken,
  sortGarmentsAlphabetically,
} from '../utils/personalPreferences';
import { FORMALITY_OPTIONS, OCCASION_OPTIONS, getAllAvailableStyles } from '../utils/garmentPrefill';

interface CompatibilityMatrixEditorProps {
  profile: PersonalPreferencesProfile;
  garments: Garment[];
  onUpdateProfile: (
    updater: (prev: PersonalPreferencesProfile) => PersonalPreferencesProfile
  ) => void;
}

const SEASON_LABELS: Array<{ value: Season; label: string }> = [
  { value: 'primavera', label: 'Primavera' },
  { value: 'estiu', label: 'Estiu' },
  { value: 'tardor', label: 'Tardor' },
  { value: 'hivern', label: 'Hivern' },
];

export const CompatibilityMatrixEditor: React.FC<CompatibilityMatrixEditorProps> = ({
  profile,
  garments,
  onUpdateProfile,
}) => {
  const [catA, setCatA] = useState<string>('tights');
  const [catB, setCatB] = useState<string>('socks');
  const [state, setState] = useState<CompatibilityMatrixState>('preferred');
  const [condOccasions, setCondOccasions] = useState<OccasionKey[]>([]);
  const [condSeasons, setCondSeasons] = useState<Season[]>([]);
  const [condFormalities, setCondFormalities] = useState<FormalityLevel[]>([]);
  const [condStyles, setCondStyles] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [showConditions, setShowConditions] = useState(false);

  const ownedGarments = useMemo(
    () => garments.filter((g) => !g.status || g.status === 'owned'),
    [garments]
  );

  const availableStyles = useMemo(
    () => getAllAvailableStyles(undefined, ownedGarments),
    [ownedGarments]
  );

  const contradictions = useMemo(
    () => detectCompatibilityRuleContradictions(profile, ownedGarments),
    [profile, ownedGarments]
  );

  const activeMatrixRules = profile.compatibilityMatrix || [];

  const groupedCategoryOptions = useMemo(() => getGroupedMatchCategoryOptions(), []);

  const garmentsWithExceptions = useMemo(
    () =>
      ownedGarments.filter(
        (g) =>
          g.garmentCompatibility?.allowDespiteGeneralRule ||
          (g.garmentCompatibility?.preferredPartnerIds?.length || 0) > 0 ||
          (g.garmentCompatibility?.avoidedPartnerIds?.length || 0) > 0 ||
          (g.garmentCompatibility?.compatibleCategories?.length || 0) > 0 ||
          (g.garmentCompatibility?.incompatibleCategories?.length || 0) > 0 ||
          (g.garmentCompatibility?.preferredPartnerColors?.length || 0) > 0 ||
          (g.garmentCompatibility?.avoidedPartnerColors?.length || 0) > 0
      ),
    [ownedGarments]
  );

  const groupedGarmentsWithExceptions = useMemo(
    () => groupAndSortGarmentsByCategory(garmentsWithExceptions),
    [garmentsWithExceptions]
  );

  const matchingOwnedA = useMemo(
    () =>
      sortGarmentsAlphabetically(
        ownedGarments.filter(
          (g) => normalizeCompatibilityToken(g.subcategory || g.category) === normalizeCompatibilityToken(catA)
        )
      ),
    [ownedGarments, catA]
  );
  const matchingOwnedB = useMemo(
    () =>
      sortGarmentsAlphabetically(
        ownedGarments.filter(
          (g) => normalizeCompatibilityToken(g.subcategory || g.category) === normalizeCompatibilityToken(catB)
        )
      ),
    [ownedGarments, catB]
  );

  const handleSaveRule = () => {
    const aNorm = normalizeCompatibilityToken(catA);
    const bNorm = normalizeCompatibilityToken(catB);
    if (!aNorm || !bNorm || aNorm === bNorm) return;

    const pairKey = makeCompatibilityPairKey(aNorm, bNorm);
    const now = new Date().toISOString();

    if (state === 'undefined') {
      onUpdateProfile((prev) => ({
        ...prev,
        compatibilityMatrix: (prev.compatibilityMatrix || []).filter(
          (r) =>
            !(
              r.pairKey === pairKey &&
              JSON.stringify(r.conditions || {}) ===
                JSON.stringify({
                  ...(condStyles.length > 0 ? { styles: condStyles } : {}),
                  ...(condOccasions.length > 0 ? { occasions: condOccasions } : {}),
                  ...(condSeasons.length > 0 ? { seasons: condSeasons } : {}),
                  ...(condFormalities.length > 0 ? { formalities: condFormalities } : {}),
                })
            )
        ),
      }));
      return;
    }

    const conditions =
      condStyles.length > 0 ||
      condOccasions.length > 0 ||
      condSeasons.length > 0 ||
      condFormalities.length > 0
        ? {
            ...(condStyles.length > 0 ? { styles: condStyles } : {}),
            ...(condOccasions.length > 0 ? { occasions: condOccasions } : {}),
            ...(condSeasons.length > 0 ? { seasons: condSeasons } : {}),
            ...(condFormalities.length > 0 ? { formalities: condFormalities } : {}),
          }
        : undefined;

    const ruleId = `compat_${pairKey}_${Date.now()}`;
    const nextRule: CompatibilityMatrixRule = {
      id: ruleId,
      categoryA: aNorm,
      categoryB: bNorm,
      pairKey,
      state,
      ...(conditions ? { conditions } : {}),
      ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
      origin: 'manual',
      updatedAt: now,
    };

    onUpdateProfile((prev) => {
      const existing = prev.compatibilityMatrix || [];
      // Replace if unconditional match for same pairKey, otherwise append (capped at 200 per rules)
      const filtered = existing.filter((r) => {
        if (r.pairKey !== pairKey) return true;
        return JSON.stringify(r.conditions || {}) !== JSON.stringify(conditions || {});
      });
      return {
        ...prev,
        compatibilityMatrix: [nextRule, ...filtered].slice(0, 200),
      };
    });

    setNote('');
  };

  const handleDeleteRule = (ruleId: string) => {
    onUpdateProfile((prev) => ({
      ...prev,
      compatibilityMatrix: (prev.compatibilityMatrix || []).filter((r) => r.id !== ruleId),
    }));
  };

  const handleSetRuleState = (ruleId: string, nextState: CompatibilityMatrixState) => {
    if (nextState === 'undefined') {
      handleDeleteRule(ruleId);
      return;
    }
    const now = new Date().toISOString();
    onUpdateProfile((prev) => ({
      ...prev,
      compatibilityMatrix: (prev.compatibilityMatrix || []).map((r) =>
        r.id === ruleId ? { ...r, state: nextState, updatedAt: now } : r
      ),
    }));
  };

  const toggleArr = <T,>(arr: T[], item: T, setter: React.Dispatch<React.SetStateAction<T[]>>) => {
    setter(arr.includes(item) ? arr.filter((x) => x !== item) : [...arr, item]);
  };

  const currentPairKey = makeCompatibilityPairKey(catA, catB);
  const currentUnconditionalRule = activeMatrixRules.find(
    (r) => r.pairKey === currentPairKey && !r.conditions
  );

  return (
    <div className="space-y-6">
      {/* Live Contradictions & Conflicts Alert */}
      {contradictions.length > 0 && (
        <div className="p-4 rounded-xl bg-[#FAF2E4] border border-[#E6D4B5] space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#7A531C]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Possibles contradiccions detectades entre regles ({contradictions.length})
            </span>
          </div>
          <div className="space-y-2">
            {contradictions.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg bg-[#FAF8F5] border border-[#E4DDD2] space-y-1 text-xs"
              >
                <p className="font-semibold text-[#1E1D1B]">{c.titleCa}</p>
                <p className="text-[#595148]">{c.descriptionCa}</p>
                <p className="text-[11px] text-[#78634B]">Suggeriment: {c.suggestionCa}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Interactive 2-Category Pair Matrix Builder */}
      <div className="p-5 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h5 className="text-sm font-semibold text-[#1E1D1B]">
              Constructor visual de compatibilitat entre categories
            </h5>
            <p className="text-xs text-[#6B6258]">
              Tria dues peces o categories (ex: Mitges + Mitjons, Jersei + Camisa, Texà + Americana) i defineix com s’han de comportar.
            </p>
          </div>
          {currentUnconditionalRule && (
            <span className="text-[11px] text-[#78634B] font-medium">
              Estat actual:{' '}
              {COMPATIBILITY_MATRIX_STATE_OPTIONS.find(
                (o) => o.value === currentUnconditionalRule.state
              )?.labelCa || currentUnconditionalRule.state}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#1E1D1B]">Peça o categoria A</label>
              <span className="text-[11px] text-[#787067] tabular-nums">
                {matchingOwnedA.length} a l&apos;armari
              </span>
            </div>
            <select
              aria-label="Peça o categoria A"
              value={catA}
              onChange={(e) => setCatA(e.target.value)}
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            >
              {groupedCategoryOptions.map((group) => (
                <optgroup key={group.category} label={group.labelCa}>
                  {group.items.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.labelCa}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {matchingOwnedA.length > 0 && (
              <div className="flex items-center gap-1.5 pt-1 overflow-x-auto">
                {matchingOwnedA.slice(0, 5).map((g) => (
                  <div
                    key={g.id}
                    title={g.name}
                    className="w-9 h-9 rounded-md overflow-hidden bg-[#EFEAE2] border border-[#DFD6C9] shrink-0 flex items-center justify-center"
                  >
                    {g.imageUrl ? (
                      <img
                        src={g.imageUrl}
                        alt={g.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Shirt className="w-3.5 h-3.5 text-[#8C8378]" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#1E1D1B]">Peça o categoria B</label>
              <span className="text-[11px] text-[#787067] tabular-nums">
                {matchingOwnedB.length} a l&apos;armari
              </span>
            </div>
            <select
              aria-label="Peça o categoria B"
              value={catB}
              onChange={(e) => setCatB(e.target.value)}
              className="w-full text-xs px-3 py-2 bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
            >
              {groupedCategoryOptions.map((group) => (
                <optgroup key={group.category} label={group.labelCa}>
                  {group.items.map((g) => (
                    <option key={g.key} value={g.key}>
                      {g.labelCa}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {matchingOwnedB.length > 0 && (
              <div className="flex items-center gap-1.5 pt-1 overflow-x-auto">
                {matchingOwnedB.slice(0, 5).map((g) => (
                  <div
                    key={g.id}
                    title={g.name}
                    className="w-9 h-9 rounded-md overflow-hidden bg-[#EFEAE2] border border-[#DFD6C9] shrink-0 flex items-center justify-center"
                  >
                    {g.imageUrl ? (
                      <img
                        src={g.imageUrl}
                        alt={g.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Shirt className="w-3.5 h-3.5 text-[#8C8378]" />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* 5 Visual States */}
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-[#3D3833] block">
            Nivell de compatibilitat
          </span>
          <div className="flex flex-wrap gap-1.5">
            {COMPATIBILITY_MATRIX_STATE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setState(opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  state === opt.value
                    ? opt.toneClass
                    : 'bg-[#FAF8F5] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                }`}
              >
                {opt.labelCa}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Conditions */}
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowConditions((v) => !v)}
            className="text-xs font-medium text-[#78634B] hover:text-[#1E1D1B] underline-offset-2 hover:underline cursor-pointer"
          >
            {showConditions
              ? 'Amagar condicions opcionals (ocasió, temporada, estil)'
              : '+ Afegir condició opcional (només a una ocasió, temporada o estil concret)'}
          </button>

          {showConditions && (
            <div className="p-3.5 rounded-xl bg-[#FAF8F5] border border-[#DFD6C9] space-y-3">
              <div className="space-y-1">
                <span className="text-[11px] font-medium text-[#5A524A] block">
                  Ocasions (opcional)
                </span>
                <div className="flex flex-wrap gap-1">
                  {OCCASION_OPTIONS.map((o) => {
                    const active = condOccasions.includes(o.value);
                    return (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => toggleArr(condOccasions, o.value, setCondOccasions)}
                        className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-[#5A524A] block">
                  Temporades (opcional)
                </span>
                <div className="flex flex-wrap gap-1">
                  {SEASON_LABELS.map((s) => {
                    const active = condSeasons.includes(s.value);
                    return (
                      <button
                        key={s.value}
                        type="button"
                        onClick={() => toggleArr(condSeasons, s.value, setCondSeasons)}
                        className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                            : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-[#5A524A] block">
                  Formalitat (opcional)
                </span>
                <div className="flex flex-wrap gap-1">
                  {FORMALITY_OPTIONS.map((f) => {
                    const active = condFormalities.includes(f.value);
                    return (
                      <button
                        key={f.value}
                        type="button"
                        onClick={() => toggleArr(condFormalities, f.value, setCondFormalities)}
                        className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-[#78634B] text-[#FAF8F5] border-[#78634B]'
                            : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-[#5A524A] block">
                  Estils (opcional)
                </span>
                <div className="flex flex-wrap gap-1">
                  {availableStyles.map((st) => {
                    const active = condStyles.includes(st.value);
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => toggleArr(condStyles, st.value, setCondStyles)}
                        className={`px-2.5 py-1 rounded text-[11px] border cursor-pointer ${
                          active
                            ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                            : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                        }`}
                      >
                        {st.labelCa}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-2 pt-1">
          <input
            type="text"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Nota opcional (ex: només amb botes altes o jersei fi a sota)"
            className="flex-1 text-xs px-3 py-2 bg-[#FAF8F5] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
          />
          <button
            type="button"
            disabled={normalizeCompatibilityToken(catA) === normalizeCompatibilityToken(catB)}
            onClick={handleSaveRule}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {state === 'undefined' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>Deixar sense definir</span>
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar regla de compatibilitat</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active Matrix Rules List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-[#1E1D1B]">
            Regles actives de la matriu ({activeMatrixRules.length})
          </h5>
          <span className="text-[11px] text-[#787067]">
            Les excepcions concretes de cada peça prevalen sobre les regles generals (mai sobre seguretat física o Regles A–E).
          </span>
        </div>

        {activeMatrixRules.length === 0 ? (
          <p className="text-xs text-[#787067] p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2]">
            Encara no has definit cap regla personalitzada a la matriu. Pots crear-ne una a dalt per prioritzar o restringir parelles concretes.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {activeMatrixRules.map((rule) => {
              const condParts: string[] = [];
              if (rule.conditions?.occasions?.length)
                condParts.push(`Ocasions: ${rule.conditions.occasions.join(', ')}`);
              if (rule.conditions?.seasons?.length)
                condParts.push(`Temporades: ${rule.conditions.seasons.join(', ')}`);
              if (rule.conditions?.formalities?.length)
                condParts.push(`Formalitat: ${rule.conditions.formalities.join(', ')}`);
              if (rule.conditions?.styles?.length)
                condParts.push(`Estil: ${rule.conditions.styles.join(', ')}`);

              return (
                <div
                  key={rule.id}
                  className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-[#1E1D1B]">
                      {getCompatibilityLabelCa(rule.categoryA)} +{' '}
                      {getCompatibilityLabelCa(rule.categoryB)}
                    </p>
                    {condParts.length > 0 && (
                      <p className="text-[11px] text-[#78634B]">{condParts.join(' · ')}</p>
                    )}
                    {rule.note && <p className="text-[11px] text-[#595148]">{rule.note}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {COMPATIBILITY_MATRIX_STATE_OPTIONS.filter((o) => o.value !== 'undefined').map(
                      (opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleSetRuleState(rule.id, opt.value)}
                          className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer ${
                            rule.state === opt.value
                              ? opt.toneClass
                              : 'bg-[#FAF8F5] text-[#6B6258] border-[#DFD6C9]'
                          }`}
                        >
                          {opt.shortCa}
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label="Eliminar regla"
                      className="p-1.5 text-[#787067] hover:text-[#9C3B2E] cursor-pointer"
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

      {/* Per-Garment Exceptions Summary */}
      <div className="pt-4 border-t border-[#E6DFD3] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h5 className="text-xs font-semibold text-[#1E1D1B] flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-[#78634B]" />
            <span>
              Excepcions i preferències definides per peça ({garmentsWithExceptions.length})
            </span>
          </h5>
          <span className="text-[11px] text-[#787067]">
            S&apos;editen des de la fitxa de cada peça a «El Meu Armari»
          </span>
        </div>

        {garmentsWithExceptions.length === 0 ? (
          <p className="text-xs text-[#787067]">
            Cap peça té encara excepcions individuals o parelles fixes definides.
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto pr-1 space-y-3">
            {groupedGarmentsWithExceptions.map((group) => (
              <div key={group.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-1">
                  <span>{group.label}</span>
                  <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {group.items.map((g) => {
                    const comp = g.garmentCompatibility || {};
                    const details: string[] = [];
                    if (comp.allowDespiteGeneralRule) details.push('Pot saltar regles generals');
                    if (comp.preferredPartnerIds?.length)
                      details.push(`${comp.preferredPartnerIds.length} parelles estrella`);
                    if (comp.avoidedPartnerIds?.length)
                      details.push(`${comp.avoidedPartnerIds.length} peces a evitar`);
                    if (comp.incompatibleCategories?.length)
                      details.push(
                        `Evita: ${comp.incompatibleCategories.map(getCompatibilityLabelCa).join(', ')}`
                      );
                    if (comp.compatibleCategories?.length)
                      details.push(
                        `Prioritza: ${comp.compatibleCategories.map(getCompatibilityLabelCa).join(', ')}`
                      );

                    return (
                      <div
                        key={g.id}
                        className="p-3 rounded-xl bg-[#F4EFE8] border border-[#DFD6C9] flex items-center gap-3 min-w-0"
                      >
                        <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#EAE2D6] border border-[#DFD6C9] shrink-0 flex items-center justify-center">
                          {g.imageUrl ? (
                            <img
                              src={g.imageUrl}
                              alt={g.name}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Shirt className="w-4 h-4 text-[#8C8378]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[#1E1D1B] truncate">{g.name}</p>
                          <p className="text-[11px] text-[#6B6258] truncate">{details.join(' · ')}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
