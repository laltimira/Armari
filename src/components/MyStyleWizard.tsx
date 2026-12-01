import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  SkipForward,
  Sliders,
} from 'lucide-react';
import {
  PersonalPreferencesProfile,
  PreferenceScale6,
} from '../types/wardrobe';
import {
  COLOR_SWATCH_PRESETS,
  COMBO_ARCHETYPE_OPTIONS,
  FABRIC_TEXTURE_OPTIONS,
  MATCH_CATEGORY_GROUPS,
  PREFERENCE_SCALE_OPTIONS,
  SILHOUETTE_CUT_OPTIONS,
  StyleImageKey,
  VISUAL_STYLE_TAXONOMY,
  applyManualRatingToProfile,
  getManualPreferenceRating,
} from '../utils/personalPreferences';
import imgMinimalista from '../assets/images/style_minimalista_1795797785213.jpg';
import imgClassic from '../assets/images/style_classic_1795797785727.jpg';
import imgCasualChic from '../assets/images/style_classic_chic_1795794915309.jpg';
import imgElegant from '../assets/images/style_elegant_1795797785824.jpg';
import imgBohemi from '../assets/images/style_bohemi_1795797786693.jpg';
import imgBohemiFluid from '../assets/images/style_bohemi_fluid_1795794915849.jpg';
import imgUrba from '../assets/images/style_urba_1795797788016.jpg';
import imgContemporani from '../assets/images/style_urba_contemporani_1795794915655.jpg';
import imgEsportiuCasual from '../assets/images/style_esportiu_casual_1795797788489.jpg';
import imgSilhouetteGuide from '../assets/images/silhouette_proportions_guide_1795797786564.jpg';

export const STYLE_IMAGES: Record<StyleImageKey, string> = {
  minimalista: imgMinimalista,
  classic: imgClassic,
  casual_chic: imgCasualChic,
  elegant: imgElegant,
  bohemi: imgBohemi,
  urba: imgUrba,
  contemporani: imgContemporani,
  esportiu_casual: imgEsportiuCasual,
};

export const MOODBOARD_COLLECTIONS: Array<{
  id: string;
  titleCa: string;
  subtitleCa: string;
  imageUrl: string;
  swatches: string[];
  linkedStyles: string[];
}> = [
  {
    id: 'capsule_paris_minimal',
    titleCa: 'Càpsula arquitectònica i neutres càlids',
    subtitleCa: 'Sastreria neta, línies verticals i blancs trencats amb negre o camel.',
    imageUrl: imgMinimalista,
    swatches: ['#F4EFE6', '#DCCAB2', '#4D5055', '#1B1B1A'],
    linkedStyles: ['Minimalista', 'Contemporani'],
  },
  {
    id: 'quiet_luxury_chic',
    titleCa: 'Sastreria relaxada i casual chic',
    subtitleCa: 'Americana fluida, camisa impecable, mocassins i pantaló de pinces.',
    imageUrl: imgClassic,
    swatches: ['#FFFFFF', '#1F304A', '#C19A6B', '#B8B7B2'],
    linkedStyles: ['Clásico', 'Casual', 'Elegante'],
  },
  {
    id: 'organic_linen_earth',
    titleCa: 'Lli orgànic, terres i caiguda fluida',
    subtitleCa: 'Textures naturals, tons càlids i proporcions lleugeres amb moviment.',
    imageUrl: imgBohemiFluid,
    swatches: ['#F4EFE6', '#C19A6B', '#6B7449', '#5D4037'],
    linkedStyles: ['Bohemio'],
  },
  {
    id: 'urban_layered_city',
    titleCa: 'Ciutat en capes i confort polit',
    subtitleCa: 'Superposicions funcionals, caçadora de ciutat, punt fi i contrastos pràctics.',
    imageUrl: imgUrba,
    swatches: ['#1B1B1A', '#4B7299', '#6A2331', '#DCCAB2'],
    linkedStyles: ['Urbano', 'Deportivo'],
  },
];

interface WizardStepMeta {
  id: string;
  code: string;
  titleCa: string;
  subtitleCa: string;
}

const QUIZ_STEPS: WizardStepMeta[] = [
  {
    id: 'aesthetics',
    code: 'A',
    titleCa: 'La meva estètica',
    subtitleCa:
      'Valora les referències visuals que més et representen. Si alguna no l’has provada o no n’estàs segura, deixa-la en «No ho sé».',
  },
  {
    id: 'colors',
    code: 'B',
    titleCa: 'Els meus colors i harmonia',
    subtitleCa:
      'Tria mostres cromàtiques, temperatura i nivell de contrast. Mai penalitzarem els tons sense valorar.',
  },
  {
    id: 'silhouettes',
    code: 'C',
    titleCa: 'Peces i siluetes',
    subtitleCa:
      'Indica quines siluetes, teixits i categories clau t’afavoreixen més en el dia a dia.',
  },
  {
    id: 'combinations',
    code: 'D',
    titleCa: 'Com m’agrada combinar',
    subtitleCa:
      'Superposicions reals en 1a, 2a i 3a capa, contrast de volums i detalls com mitges amb mitjons.',
  },
  {
    id: 'inspirations',
    code: 'E',
    titleCa: 'Les meves inspiracions',
    subtitleCa:
      'Selecciona els moodboards que reflecteixin el teu rumb actual i ajusta l’equilibri final.',
  },
];

interface PreferenceScaleButtonsProps {
  value: PreferenceScale6;
  onChange: (next: PreferenceScale6) => void;
  compact?: boolean;
}

export const PreferenceScaleButtons: React.FC<PreferenceScaleButtonsProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="Nivell de preferència">
      {PREFERENCE_SCALE_OPTIONS.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            title={opt.labelCa}
            className={`inline-flex items-center gap-1 ${
              compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-[11px]'
            } rounded-md border font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? opt.toneClass
                : 'bg-[#FAF8F5] text-[#5C544B] border-[#DFD6C9] hover:border-[#8C7B65]'
            }`}
          >
            {active && <Check className="w-2.5 h-2.5 shrink-0" />}
            <span>{compact ? opt.shortLabelCa : opt.labelCa}</span>
          </button>
        );
      })}
    </div>
  );
};

interface MyStyleWizardProps {
  profile: PersonalPreferencesProfile;
  onUpdateProfile: (
    updater: (prev: PersonalPreferencesProfile) => PersonalPreferencesProfile
  ) => void;
  onOpenEditor: (initialSection?: string) => void;
}

export const MyStyleWizard: React.FC<MyStyleWizardProps> = ({
  profile,
  onUpdateProfile,
  onOpenEditor,
}) => {
  const initialIndex = Math.min(
    Math.max(0, profile.quizState?.currentStepIndex ?? 0),
    QUIZ_STEPS.length - 1
  );
  const [stepIndex, setStepIndex] = useState<number>(initialIndex);
  const hasNavigatedRef = useRef(false);

  useEffect(() => {
    if (hasNavigatedRef.current) return;
    const syncedIndex = profile.quizState?.currentStepIndex;
    if (typeof syncedIndex === 'number' && Number.isFinite(syncedIndex)) {
      const clamped = Math.min(Math.max(0, syncedIndex), QUIZ_STEPS.length - 1);
      setStepIndex(clamped);
    }
  }, [profile.quizState?.currentStepIndex]);

  const currentStep = QUIZ_STEPS[stepIndex] || QUIZ_STEPS[0];
  const completedSteps = profile.quizState?.completedSteps || [];
  const skippedSteps = profile.quizState?.skippedSteps || [];

  const getManualRating = (
    domain: 'style' | 'color' | 'garment_type' | 'silhouette' | 'fabric' | 'combo' | 'moodboard',
    rawKey: string,
    fallbackRawKey?: string
  ): PreferenceScale6 => getManualPreferenceRating(profile, domain, rawKey, fallbackRawKey);

  const progressRatio = useMemo(() => {
    const answeredCount = Object.values(profile.manualRatings || {}).filter(
      (v) => v && v !== 'unknown'
    ).length;
    const stepsDone = new Set([...completedSteps, ...skippedSteps]).size;
    return {
      answeredCount,
      stepsDone,
      totalSteps: QUIZ_STEPS.length,
    };
  }, [profile.manualRatings, completedSteps, skippedSteps]);

  const setQuizStepState = (
    targetIdx: number,
    markAction?: { stepId: string; status: 'completed' | 'skipped' }
  ) => {
    hasNavigatedRef.current = true;
    const clamped = Math.min(Math.max(0, targetIdx), QUIZ_STEPS.length - 1);
    setStepIndex(clamped);
    const now = new Date().toISOString();
    onUpdateProfile((prev) => {
      const curState = prev.quizState || {
        completedSteps: [],
        skippedSteps: [],
        currentStepIndex: 0,
        moodboardIds: [],
      };
      const nextCompleted = [...(curState.completedSteps || [])];
      let nextSkipped = [...(curState.skippedSteps || [])];
      if (markAction) {
        if (markAction.status === 'completed') {
          if (!nextCompleted.includes(markAction.stepId)) nextCompleted.push(markAction.stepId);
          nextSkipped = nextSkipped.filter((s) => s !== markAction.stepId);
        } else {
          if (!nextSkipped.includes(markAction.stepId) && !nextCompleted.includes(markAction.stepId)) {
            nextSkipped.push(markAction.stepId);
          }
        }
      }
      const isFinishingLast =
        markAction?.status === 'completed' && markAction.stepId === QUIZ_STEPS[QUIZ_STEPS.length - 1].id;
      return {
        ...prev,
        quizState: {
          ...curState,
          completedSteps: nextCompleted,
          skippedSteps: nextSkipped,
          currentStepIndex: clamped,
          updatedAt: now,
          ...(isFinishingLast ? { completedAt: now } : {}),
        },
      };
    });
  };

  const handleToggleMoodboard = (mbId: string, mbTitle: string, scale: PreferenceScale6) => {
    const now = new Date().toISOString();
    onUpdateProfile((prev) => {
      const updated = applyManualRatingToProfile(prev, 'moodboard', mbId, mbTitle, scale);
      const currentIds = new Set(updated.quizState?.moodboardIds || []);
      if (scale === 'love' || scale === 'like') {
        if (currentIds.size < 30) currentIds.add(mbId);
      } else {
        currentIds.delete(mbId);
      }
      return {
        ...updated,
        quizState: {
          ...(updated.quizState || {}),
          completedSteps: updated.quizState?.completedSteps || [],
          skippedSteps: updated.quizState?.skippedSteps || [],
          currentStepIndex: stepIndex,
          moodboardIds: Array.from(currentIds).slice(0, 30),
          updatedAt: now,
        },
      };
    });
  };

  return (
    <div className="space-y-6">
      {/* Stepper Header */}
      <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs text-[#78634B]">
              Pas {stepIndex + 1} de {QUIZ_STEPS.length} ·{' '}
              <span className="tabular-nums">{progressRatio.answeredCount}</span> valoracions guardades
            </p>
            <h3 className="font-editorial text-2xl text-[#1E1D1B]">
              {currentStep.code}. {currentStep.titleCa}
            </h3>
            <p className="text-xs text-[#6B6258] max-w-2xl leading-relaxed">
              {currentStep.subtitleCa}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onOpenEditor()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-[#78634B]" />
            <span>Anar a l&apos;editor complet</span>
          </button>
        </div>

        {/* Step Navigation Pills */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E6DFD3]">
          {QUIZ_STEPS.map((st, idx) => {
            const isCurrent = idx === stepIndex;
            const isDone = completedSteps.includes(st.id);
            const isSkipped = skippedSteps.includes(st.id);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setQuizStepState(idx)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isCurrent
                    ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                    : isDone
                    ? 'bg-[#EDF4EE] text-[#264D2C] border-[#C3DBC7]'
                    : isSkipped
                    ? 'bg-[#FAF2E4] text-[#7A531C] border-[#E6D4B5]'
                    : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:border-[#8C7B65]'
                }`}
              >
                <span>{st.code}.</span>
                <span>{st.titleCa}</span>
                {isDone && !isCurrent && <Check className="w-3 h-3" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Step Content */}
      {currentStep.id === 'aesthetics' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {VISUAL_STYLE_TAXONOMY.map((styleOpt) => {
            const currentVal = getManualRating('style', styleOpt.canonicalStyle, styleOpt.labelCa);
            const imgSrc = STYLE_IMAGES[styleOpt.imageKey];
            return (
              <div
                key={styleOpt.id}
                className="rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] overflow-hidden flex flex-col justify-between"
              >
                <div className="aspect-4/3 bg-[#EAE2D6] relative overflow-hidden">
                  <img
                    src={imgSrc}
                    alt={styleOpt.labelCa}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent p-4 text-white">
                    <h4 className="font-editorial text-xl leading-tight">{styleOpt.labelCa}</h4>
                    <p className="text-xs text-white/85 mt-0.5 line-clamp-2">
                      {styleOpt.subtitleCa}
                    </p>
                  </div>
                </div>
                <div className="p-4 space-y-3">
                  <p className="text-[11px] text-[#787067]">
                    {styleOpt.keywords.join(' · ')}
                  </p>
                  <PreferenceScaleButtons
                    value={currentVal}
                    compact
                    onChange={(nextScale) =>
                      onUpdateProfile((prev) =>
                        applyManualRatingToProfile(
                          prev,
                          'style',
                          styleOpt.canonicalStyle,
                          styleOpt.labelCa,
                          nextScale
                        )
                      )
                    }
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {currentStep.id === 'colors' && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
            <div>
              <h4 className="font-editorial text-xl text-[#1E1D1B]">
                Temperatura, contrast i combinació de tons
              </h4>
              <p className="text-xs text-[#6B6258]">
                Aquests tres criteris guien directament la priorització cromàtica del motor.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#3D3833] block">Temperatura</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['any', 'Indiferent'],
                      ['warm', 'Càlida'],
                      ['cool', 'Freda'],
                      ['neutral', 'Neutra'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={profile.colors.temperaturePref === val}
                      onClick={() =>
                        onUpdateProfile((prev) => ({
                          ...prev,
                          colors: { ...prev.colors, temperaturePref: val },
                        }))
                      }
                      className={`px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                        profile.colors.temperaturePref === val
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#3D3833] block">Contrast</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['any', 'Indiferent'],
                      ['soft', 'Suau / tonal'],
                      ['medium', 'Equilibrat'],
                      ['bold', 'Marcat'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={profile.colors.contrastPref === val}
                      onClick={() =>
                        onUpdateProfile((prev) => ({
                          ...prev,
                          colors: { ...prev.colors, contrastPref: val },
                        }))
                      }
                      className={`px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                        profile.colors.contrastPref === val
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#3D3833] block">
                  Monocrom vs Multicolor
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      ['any', 'Indiferent'],
                      ['monochrome', 'Monocrom'],
                      ['balanced', '2-3 tons'],
                      ['multicolor', 'Multicolor'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      aria-pressed={profile.colors.monochromeVsMulticolor === val}
                      onClick={() =>
                        onUpdateProfile((prev) => ({
                          ...prev,
                          colors: { ...prev.colors, monochromeVsMulticolor: val },
                        }))
                      }
                      className={`px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer ${
                        profile.colors.monochromeVsMulticolor === val
                          ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                          : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {COLOR_SWATCH_PRESETS.slice(0, 12).map((swatch) => {
              const currentVal = getManualRating('color', swatch.key, swatch.labelCa);
              return (
                <div
                  key={swatch.key}
                  className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-3"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="w-9 h-9 rounded-lg border border-black/15 shrink-0"
                      style={{ backgroundColor: swatch.hex }}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#1E1D1B] truncate">
                        {swatch.labelCa}
                      </p>
                      <p className="text-[11px] text-[#787067]">
                        {swatch.temp === 'warm'
                          ? 'Matís càlid'
                          : swatch.temp === 'cool'
                          ? 'Matís fred'
                          : 'Neutre pur'}
                      </p>
                    </div>
                  </div>
                  <PreferenceScaleButtons
                    value={currentVal}
                    compact
                    onChange={(nextScale) =>
                      onUpdateProfile((prev) =>
                        applyManualRatingToProfile(
                          prev,
                          'color',
                          swatch.key,
                          swatch.labelCa,
                          nextScale
                        )
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {currentStep.id === 'silhouettes' && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <div className="lg:col-span-5 aspect-4/3 lg:aspect-auto rounded-xl overflow-hidden bg-[#EAE2D6]">
              <img
                src={imgSilhouetteGuide}
                alt="Comparativa visual de siluetes i proporcions"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
            </div>
            <div className="lg:col-span-7 space-y-3">
              <h4 className="font-editorial text-xl text-[#1E1D1B]">
                Siluetes i caigudes de peça
              </h4>
              <div className="space-y-2.5">
                {SILHOUETTE_CUT_OPTIONS.map((cut) => {
                  const val = getManualRating('silhouette', cut.value, cut.labelCa);
                  return (
                    <div
                      key={cut.value}
                      className="p-3 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-2"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#1E1D1B]">{cut.labelCa}</span>
                        <span className="text-[11px] text-[#6B6258]">{cut.descriptionCa}</span>
                      </div>
                      <PreferenceScaleButtons
                        value={val}
                        compact
                        onChange={(nextScale) =>
                          onUpdateProfile((prev) =>
                            applyManualRatingToProfile(
                              prev,
                              'silhouette',
                              cut.value,
                              cut.labelCa,
                              nextScale
                            )
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Key Garment Categories + Fabrics */}
          <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
            <h4 className="font-editorial text-xl text-[#1E1D1B]">
              Teixits i categories principals
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {FABRIC_TEXTURE_OPTIONS.slice(0, 6).map((fab) => {
                const val = getManualRating('fabric', fab.key, fab.labelCa);
                return (
                  <div
                    key={fab.key}
                    className="p-3 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-2"
                  >
                    <span className="text-xs font-medium text-[#1E1D1B] block">{fab.labelCa}</span>
                    <PreferenceScaleButtons
                      value={val}
                      compact
                      onChange={(nextScale) =>
                        onUpdateProfile((prev) =>
                          applyManualRatingToProfile(
                            prev,
                            'fabric',
                            fab.key,
                            fab.labelCa,
                            nextScale
                          )
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-[#E6DFD3] grid grid-cols-1 md:grid-cols-2 gap-3">
              {MATCH_CATEGORY_GROUPS.filter((g) =>
                ['jeans', 'trousers', 'skirt', 'dress', 'blazer', 'cardigan', 'sneakers', 'loafers'].includes(
                  g.key
                )
              ).map((cat) => {
                const val = getManualRating('garment_type', cat.key, cat.labelCa);
                return (
                  <div
                    key={cat.key}
                    className="p-3 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-2"
                  >
                    <span className="text-xs font-medium text-[#1E1D1B] block">{cat.labelCa}</span>
                    <PreferenceScaleButtons
                      value={val}
                      compact
                      onChange={(nextScale) =>
                        onUpdateProfile((prev) =>
                          applyManualRatingToProfile(
                            prev,
                            'garment_type',
                            cat.key,
                            cat.labelCa,
                            nextScale
                          )
                        )
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {currentStep.id === 'combinations' && (
        <div className="space-y-5">
          <div className="p-5 rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-editorial text-xl text-[#1E1D1B]">
                  Estil de capes i superposicions
                </h4>
                <p className="text-xs text-[#6B6258]">
                  Controla si prefereixes looks directes o jocs de 2a i 3a capa (camisa + jersei, jersei fi + americana, etc.).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F4EFE8] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={profile.layeringPrefs?.allowSocksOverTights !== false}
                  onChange={(e) =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      layeringPrefs: {
                        ...(prev.layeringPrefs || {}),
                        allowSocksOverTights: e.target.checked,
                      },
                    }))
                  }
                  className="accent-[#1E1D1B]"
                />
                <span>Permetre mitjons sobre mitges</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(
                [
                  ['any', 'Flexible segons el dia', 'El motor adapta les capes a la temporada'],
                  ['minimal_layers', 'Capes mínimes', 'Peces directes sense gaire superposició'],
                  ['balanced', 'Capes equilibrades', '1a capa + 2a o 3a capa quan convé'],
                  ['rich_layering', 'M’encanta jugar amb capes', 'Camisa + jersei + abric o americana'],
                ] as const
              ).map(([val, title, desc]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={(profile.layeringPrefs?.layerPreference || 'any') === val}
                  onClick={() =>
                    onUpdateProfile((prev) => ({
                      ...prev,
                      layeringPrefs: {
                        ...(prev.layeringPrefs || {}),
                        layerPreference: val,
                      },
                    }))
                  }
                  className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    (profile.layeringPrefs?.layerPreference || 'any') === val
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#F4EFE8] text-[#1E1D1B] border-[#DFD6C9] hover:border-[#8C7B65]'
                  }`}
                >
                  <p className="text-xs font-semibold">{title}</p>
                  <p
                    className={`text-[11px] mt-0.5 ${
                      (profile.layeringPrefs?.layerPreference || 'any') === val
                        ? 'text-white/80'
                        : 'text-[#6B6258]'
                    }`}
                  >
                    {desc}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {COMBO_ARCHETYPE_OPTIONS.map((combo) => {
              const val = getManualRating('combo', combo.id, combo.labelCa);
              return (
                <div
                  key={combo.id}
                  className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-3"
                >
                  <div>
                    <h5 className="text-sm font-semibold text-[#1E1D1B]">{combo.labelCa}</h5>
                    <p className="text-xs text-[#6B6258] mt-0.5">{combo.descriptionCa}</p>
                  </div>
                  <PreferenceScaleButtons
                    value={val}
                    compact
                    onChange={(nextScale) =>
                      onUpdateProfile((prev) =>
                        applyManualRatingToProfile(
                          prev,
                          'combo',
                          combo.id,
                          combo.labelCa,
                          nextScale
                        )
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {currentStep.id === 'inspirations' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {MOODBOARD_COLLECTIONS.map((mb) => {
            const val = getManualRating('moodboard', mb.id, mb.titleCa);
            return (
              <div
                key={mb.id}
                className="rounded-2xl bg-[#FAF8F5] border border-[#E4DDD2] overflow-hidden flex flex-col justify-between"
              >
                <div className="aspect-16/10 bg-[#EAE2D6] relative overflow-hidden">
                  <img
                    src={mb.imageUrl}
                    alt={mb.titleCa}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                </div>
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h5 className="font-editorial text-lg text-[#1E1D1B]">{mb.titleCa}</h5>
                    <span className="flex items-center -space-x-1 shrink-0">
                      {mb.swatches.map((hex, i) => (
                        <span
                          key={i}
                          className="w-3.5 h-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                  </div>
                  <p className="text-xs text-[#6B6258]">{mb.subtitleCa}</p>
                  <PreferenceScaleButtons
                    value={val}
                    compact
                    onChange={(nextScale) => handleToggleMoodboard(mb.id, mb.titleCa, nextScale)}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Footer Navigation */}
      <div className="p-4 rounded-2xl bg-[#F4EFE8] border border-[#E4DDD2] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => setQuizStepState(stepIndex - 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#1E1D1B] hover:bg-[#EAE2D6] disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Anterior</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (stepIndex < QUIZ_STEPS.length - 1) {
                setQuizStepState(stepIndex + 1, { stepId: currentStep.id, status: 'skipped' });
              } else {
                setQuizStepState(stepIndex, { stepId: currentStep.id, status: 'skipped' });
                onOpenEditor('F');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-xs font-medium text-[#6B6258] hover:text-[#1E1D1B] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>Saltar pas</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {stepIndex < QUIZ_STEPS.length - 1 ? (
            <button
              type="button"
              onClick={() =>
                setQuizStepState(stepIndex + 1, { stepId: currentStep.id, status: 'completed' })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Desar i continuar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setQuizStepState(stepIndex, { stepId: currentStep.id, status: 'completed' });
                onOpenEditor('F');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-xs font-medium hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Completar i revisar compatibilitat</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
