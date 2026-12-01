import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Check,
  Shuffle,
  Sparkles,
  Ban,
  Plus,
  ThumbsUp,
  Heart,
  ThumbsDown,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import {
  Garment,
  Outfit,
  ProposedOutfit,
  OutfitFeedback,
  Season,
  OccasionKey,
} from '../types/wardrobe';
import { useI18n } from '../context/I18nContext';
import { storage } from '../services/storage';
import { OCCASION_OPTIONS, getAllAvailableStyles } from '../utils/garmentPrefill';
import {
  areTightsCompatibleWithOutfit,
  canCombineWithOutfit,
  findCompatibleTights,
  generateOutfitStylingNotes,
  hasAtemporalSeason,
  hasNavyBlackConflict,
  hasPantsInOutfit,
  hasTightsInOutfit,
  isOvershirtLayerGarment,
  isPetoOrPichiGarment,
  isTightsGarment,
  isTightsPatternCompatible,
  isWinterSecondLayerGarment,
  needsTightsForOutfit,
  normalizeCanonicalOccasion,
  normalizeCanonicalStyles,
  normalizeSeasonsForUi,
  sanitizeOutfitAccessoryTights,
} from '../utils/outfitRules';
import {
  groupAndSortGarmentsByCategory,
  sortGarmentsAlphabetically,
} from '../utils/personalPreferences';

type SlotKey =
  | 'top'
  | 'bottom'
  | 'onePiece'
  | 'midLayer'
  | 'outerwear'
  | 'footwear'
  | 'bag'
  | 'accessory';

interface OutfitBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  garments: Garment[];
  onSaveOutfit: (outfit: Outfit) => void;
  initialOutfit?: Outfit | null;
  initialProposal?: ProposedOutfit | null;
  onSaveProposal?: (proposal: ProposedOutfit) => void;
  onAcceptProposal?: (proposal: ProposedOutfit) => void;
}

export const OutfitBuilderModal: React.FC<OutfitBuilderModalProps> = ({
  isOpen,
  onClose,
  garments,
  onSaveOutfit,
  initialOutfit,
  initialProposal,
  onSaveProposal,
  onAcceptProposal,
}) => {
  const { t } = useI18n();

  const [name, setName] = useState('');
  const [isOnePieceMode, setIsOnePieceMode] = useState(false);
  const [topId, setTopId] = useState<string>('');
  const [bottomId, setBottomId] = useState<string>('');
  const [onePieceId, setOnePieceId] = useState<string>('');
  const [midLayerId, setMidLayerId] = useState<string>('');
  const [outerwearId, setOuterwearId] = useState<string>('');
  const [footwearId, setFootwearId] = useState<string>('');
  const [bagId, setBagId] = useState<string>('');
  const [accessoryIds, setAccessoryIds] = useState<string[]>([]);
  const [selectedSeasons, setSelectedSeasons] = useState<Season[]>([
    'primavera',
    'estiu',
    'tardor',
    'hivern',
  ]);
  const [style, setStyle] = useState<string>('Minimalista');
  const [occasion, setOccasion] = useState<OccasionKey | ''>('');
  const [feedback, setFeedback] = useState<OutfitFeedback | undefined>(undefined);
  const [notes, setNotes] = useState('');
  const [activeSlot, setActiveSlot] = useState<SlotKey>('top');
  const [formError, setFormError] = useState<string | null>(null);

  const owned = useMemo(
    () => garments.filter((g) => g.status !== 'discarded' && g.status !== 'archived'),
    [garments]
  );
  const availableStyleOptions = useMemo(
    () => getAllAvailableStyles(storage.getPreferences(), owned),
    [owned, isOpen]
  );
  const tops = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'tops')),
    [owned]
  );
  const bottoms = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'bottoms')),
    [owned]
  );
  const onePieces = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'one_piece')),
    [owned]
  );
  const midLayers = useMemo(
    () =>
      sortGarmentsAlphabetically(
        owned.filter(
          (g) =>
            (isOvershirtLayerGarment(g) || isWinterSecondLayerGarment(g)) &&
            g.id !== topId &&
            g.id !== outerwearId
        )
      ),
    [owned, topId, outerwearId]
  );
  const outerwears = useMemo(
    () =>
      sortGarmentsAlphabetically(
        owned.filter((g) => g.category === 'outerwear' && g.id !== midLayerId)
      ),
    [owned, midLayerId]
  );
  const footwears = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'footwear')),
    [owned]
  );
  const bags = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'bags')),
    [owned]
  );
  const accessories = useMemo(
    () => sortGarmentsAlphabetically(owned.filter((g) => g.category === 'accessories')),
    [owned]
  );

  useEffect(() => {
    setFormError(null);
    if (initialProposal) {
      const onePieceMode = Boolean(initialProposal.onePieceId);
      setName(initialProposal.title || '');
      setIsOnePieceMode(onePieceMode);
      setTopId(initialProposal.topId || '');
      setBottomId(initialProposal.bottomId || '');
      setOnePieceId(initialProposal.onePieceId || '');
      setMidLayerId(initialProposal.midLayerId || '');
      setOuterwearId(initialProposal.outerwearId || '');
      setFootwearId(initialProposal.footwearId || '');
      setBagId(initialProposal.bagId || '');
      const initSeasons = normalizeSeasonsForUi<Season>(initialProposal.season);
      const sanitizedProposal = sanitizeOutfitAccessoryTights(
        initialProposal,
        owned,
        initSeasons
      );
      setAccessoryIds(sanitizedProposal.accessoryIds || []);
      setSelectedSeasons(initSeasons);
      setStyle(
        initialProposal.style && initialProposal.style.toLowerCase() !== 'atemporal'
          ? initialProposal.style
          : 'Minimalista'
      );
      setOccasion(
        initialProposal.occasion ? normalizeCanonicalOccasion(initialProposal.occasion) : ''
      );
      setFeedback(initialProposal.feedback);
      setNotes(initialProposal.stylingNote || '');
      setActiveSlot(onePieceMode ? 'onePiece' : 'top');
    } else if (initialOutfit) {
      const onePieceMode = Boolean(initialOutfit.onePieceId);
      setName(initialOutfit.name);
      setIsOnePieceMode(onePieceMode);
      setTopId(initialOutfit.topId || '');
      setBottomId(initialOutfit.bottomId || '');
      setOnePieceId(initialOutfit.onePieceId || '');
      setMidLayerId(initialOutfit.midLayerId || '');
      setOuterwearId(initialOutfit.outerwearId || '');
      setFootwearId(initialOutfit.footwearId || '');
      setBagId(initialOutfit.bagId || '');
      setAccessoryIds(initialOutfit.accessoryIds || []);
      setSelectedSeasons(normalizeSeasonsForUi<Season>(initialOutfit.season));
      setStyle(
        initialOutfit.style && initialOutfit.style.toLowerCase() !== 'atemporal'
          ? initialOutfit.style
          : 'Minimalista'
      );
      setOccasion(initialOutfit.occasion ? normalizeCanonicalOccasion(initialOutfit.occasion) : '');
      setFeedback(
        initialOutfit.feedback || (initialOutfit.favorite ? 'love' : undefined)
      );
      setNotes(initialOutfit.notes || '');
      setActiveSlot(onePieceMode ? 'onePiece' : 'top');
    } else {
      setName('');
      setIsOnePieceMode(false);
      const initTop = tops[0];
      const initBottom =
        bottoms.find((b) => canCombineWithOutfit(b, [initTop])) || bottoms[0];
      const initFootwear =
        footwears.find((f) => canCombineWithOutfit(f, [initTop, initBottom])) ||
        footwears[0];
      const initBag =
        bags.find((b) => canCombineWithOutfit(b, [initTop, initBottom, initFootwear])) ||
        bags[0];

      setTopId(initTop?.id || '');
      setBottomId(initBottom?.id || '');
      setOnePieceId(onePieces[0]?.id || '');
      setMidLayerId('');
      setOuterwearId('');
      setFootwearId(initFootwear?.id || '');
      setBagId(initBag?.id || '');
      setAccessoryIds([]);
      const defaultAllSeasons: Season[] = ['primavera', 'estiu', 'tardor', 'hivern'];
      setSelectedSeasons(defaultAllSeasons);
      setStyle('Minimalista');
      setOccasion('');
      setFeedback(undefined);
      setNotes(
        generateOutfitStylingNotes([initTop, initBottom, initFootwear, initBag], {
          occasion: '',
          style: 'Minimalista',
          seasons: defaultAllSeasons,
        })
      );
      setActiveSlot('top');
    }
  }, [initialOutfit, initialProposal, isOpen]);

  const getGarmentById = (id?: string) => (id ? owned.find((g) => g.id === id) : undefined);
  const selectedOnePieceGarment = getGarmentById(onePieceId);
  const isPetoOnePiece = isOnePieceMode && isPetoOrPichiGarment(selectedOnePieceGarment);

  useEffect(() => {
    if (isOnePieceMode && (activeSlot === 'bottom' || (activeSlot === 'top' && !isPetoOnePiece))) {
      setActiveSlot('onePiece');
    } else if (!isOnePieceMode && activeSlot === 'onePiece') {
      setActiveSlot('top');
    }
  }, [isOnePieceMode, isPetoOnePiece, activeSlot]);

  if (!isOpen) return null;

  const isProposalEdit = Boolean(initialProposal && onSaveProposal);

  const getSelectedItemsExcluding = (exclude: SlotKey) => {
    const list: (Garment | undefined)[] = [];
    if (!isOnePieceMode) {
      if (exclude !== 'top') list.push(getGarmentById(topId));
      if (exclude !== 'bottom') list.push(getGarmentById(bottomId));
    } else {
      if (exclude !== 'onePiece') list.push(getGarmentById(onePieceId));
      if (isPetoOnePiece && exclude !== 'top') list.push(getGarmentById(topId));
    }
    if (exclude !== 'midLayer') list.push(getGarmentById(midLayerId));
    if (exclude !== 'outerwear') list.push(getGarmentById(outerwearId));
    if (exclude !== 'footwear') list.push(getGarmentById(footwearId));
    if (exclude !== 'bag') list.push(getGarmentById(bagId));
    if (exclude !== 'accessory') {
      accessoryIds.forEach((id) => list.push(getGarmentById(id)));
    }
    return list;
  };

  const allSelectedItems = [
    ...(isOnePieceMode
      ? [getGarmentById(onePieceId), ...(isPetoOnePiece ? [getGarmentById(topId)] : [])]
      : [getGarmentById(topId), getGarmentById(bottomId)]),
    getGarmentById(midLayerId),
    getGarmentById(outerwearId),
    getGarmentById(footwearId),
    getGarmentById(bagId),
    ...accessoryIds.map(getGarmentById),
  ];

  const currentColorConflict = hasNavyBlackConflict(allSelectedItems);
  const missingTights =
    needsTightsForOutfit(allSelectedItems, selectedSeasons) &&
    !hasTightsInOutfit(allSelectedItems);
  const compatibleTights = missingTights
    ? findCompatibleTights(owned, allSelectedItems, selectedSeasons)
    : undefined;

  const colorConflictMessage =
    'El blau marí i el negre no es poden combinar (a excepció dels texans).';

  const incompatibleSuffix = ' (incompatible: blau marí + negre)';

  const handleToggleSeason = (s: Season) => {
    setSelectedSeasons((prev) => {
      const cleanPrev = normalizeSeasonsForUi<Season>(prev);
      if (cleanPrev.includes(s)) {
        return cleanPrev.length > 1 ? cleanPrev.filter((item) => item !== s) : cleanPrev;
      }
      return [...cleanPrev, s];
    });
  };

  const computeSelectedItems = (overrides?: {
    onePieceMode?: boolean;
    topId?: string;
    bottomId?: string;
    onePieceId?: string;
    midLayerId?: string;
    outerwearId?: string;
    footwearId?: string;
    bagId?: string;
    accessoryIds?: string[];
  }): (Garment | undefined)[] => {
    const mode = overrides?.onePieceMode ?? isOnePieceMode;
    const tId = overrides?.topId ?? topId;
    const bId = overrides?.bottomId ?? bottomId;
    const opId = overrides?.onePieceId ?? onePieceId;
    const mlId = overrides?.midLayerId ?? midLayerId;
    const owId = overrides?.outerwearId ?? outerwearId;
    const fwId = overrides?.footwearId ?? footwearId;
    const bgId = overrides?.bagId ?? bagId;
    const accIds = overrides?.accessoryIds ?? accessoryIds;
    const opGarment = getGarmentById(opId);
    const petoMode = mode && isPetoOrPichiGarment(opGarment);
    return [
      ...(mode
        ? [opGarment, ...(petoMode ? [getGarmentById(tId)] : [])]
        : [getGarmentById(tId), getGarmentById(bId)]),
      getGarmentById(mlId),
      getGarmentById(owId),
      getGarmentById(fwId),
      getGarmentById(bgId),
      ...accIds.map(getGarmentById),
    ];
  };

  const regenerateNotesForItems = (
    itemsList: Array<Garment | undefined>,
    customOccasion = occasion,
    customStyle = style,
    customSeasons = selectedSeasons
  ) => {
    const regenerated = generateOutfitStylingNotes(itemsList, {
      occasion: customOccasion,
      style: customStyle,
      seasons: customSeasons,
    });
    if (regenerated) {
      setNotes(regenerated);
    }
  };

  const selectedStyleList = normalizeCanonicalStyles(style);

  const handleToggleStyleChip = (val: string) => {
    const exists = selectedStyleList.some((s) => s.toLowerCase() === val.toLowerCase());
    const nextList = exists
      ? selectedStyleList.length > 1
        ? selectedStyleList.filter((s) => s.toLowerCase() !== val.toLowerCase())
        : selectedStyleList
      : [...selectedStyleList, val];
    setStyle(nextList.join(', ').slice(0, 120));
  };

  const handleShuffleFootwear = () => {
    const others = getSelectedItemsExcluding('footwear');
    const candidates = footwears.filter(
      (f) => f.id !== footwearId && canCombineWithOutfit(f, others)
    );
    if (candidates.length === 0) return;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) {
      setFootwearId(chosen.id);
      regenerateNotesForItems(computeSelectedItems({ footwearId: chosen.id }));
    }
  };

  const handleShuffleBag = () => {
    const others = getSelectedItemsExcluding('bag');
    const candidates = bags.filter(
      (b) => b.id !== bagId && canCombineWithOutfit(b, others)
    );
    if (candidates.length === 0) return;
    const chosen = candidates[Math.floor(Math.random() * candidates.length)];
    if (chosen) {
      setBagId(chosen.id);
      regenerateNotesForItems(computeSelectedItems({ bagId: chosen.id }));
    }
  };

  const validateOutfit = (): boolean => {
    if (footwears.length > 0 && !footwearId) {
      setFormError(t.outfits.missingRequiredAlert);
      return false;
    }
    if (!isOnePieceMode && ((tops.length > 0 && !topId) || (bottoms.length > 0 && !bottomId))) {
      setFormError('Selecciona peça superior i peça inferior.');
      return false;
    }
    if (isOnePieceMode && onePieces.length > 0 && !onePieceId) {
      setFormError('Selecciona una peça completa.');
      return false;
    }
    if (isPetoOnePiece && tops.length > 0 && !topId) {
      setFormError('Un peto o pichi ha d’incloure una part superior a sota.');
      return false;
    }

    if (hasNavyBlackConflict(allSelectedItems).conflict) {
      setFormError(colorConflictMessage);
      return false;
    }

    if (hasPantsInOutfit(allSelectedItems) && hasTightsInOutfit(allSelectedItems)) {
      setFormError('No es poden combinar mitges quan la peça inferior és un pantaló.');
      return false;
    }

    const selectedTights = allSelectedItems.filter((item) => isTightsGarment(item));
    if (selectedTights.some((tightsItem) => !isTightsPatternCompatible(tightsItem, allSelectedItems))) {
      setFormError('No es poden barrejar estampats entre faldilla, shorts o vestit i les mitges.');
      return false;
    }

    setFormError(null);
    return true;
  };

  const buildUpdatedProposal = (): ProposedOutfit | null => {
    if (!initialProposal) return null;
    const keepTopId = !isOnePieceMode || isPetoOnePiece ? topId || undefined : undefined;
    return {
      ...initialProposal,
      title: name.trim() || initialProposal.title || 'Proposta personalitzada',
      topId: keepTopId,
      bottomId: isOnePieceMode ? undefined : bottomId || undefined,
      onePieceId: isOnePieceMode ? onePieceId || undefined : undefined,
      midLayerId: midLayerId || undefined,
      outerwearId: outerwearId || undefined,
      footwearId: footwearId || undefined,
      bagId: bagId || undefined,
      accessoryIds,
      season: selectedSeasons,
      style:
        style && style.toLowerCase() !== 'atemporal'
          ? style
          : initialProposal.style && initialProposal.style.toLowerCase() !== 'atemporal'
          ? initialProposal.style
          : 'Minimalista',
      occasion: occasion || undefined,
      feedback,
      stylingNote: notes.trim(),
    };
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateOutfit()) return;

    if (isProposalEdit && onSaveProposal) {
      const updatedProposal = buildUpdatedProposal();
      if (updatedProposal) {
        onSaveProposal(updatedProposal);
        onClose();
      }
      return;
    }

    const keepTopId = !isOnePieceMode || isPetoOnePiece ? topId || undefined : undefined;
    const outfitData: Outfit = {
      id:
        initialOutfit?.id ||
        `outfit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: name.trim() || 'Outfit càpsula',
      topId: keepTopId,
      bottomId: isOnePieceMode ? undefined : bottomId || undefined,
      onePieceId: isOnePieceMode ? onePieceId || undefined : undefined,
      midLayerId: midLayerId || undefined,
      outerwearId: outerwearId || undefined,
      footwearId,
      bagId: bagId || '',
      accessoryIds,
      rating:
        feedback === 'love'
          ? 5
          : feedback === 'like'
          ? 4
          : feedback === 'dislike'
          ? 1
          : initialOutfit?.rating || 5,
      feedback,
      favorite: feedback === 'love',
      season: selectedSeasons,
      style: style && style.toLowerCase() !== 'atemporal' ? style : 'Minimalista',
      occasion: occasion || undefined,
      notes: notes.trim() || undefined,
      source: initialOutfit?.source || 'manual',
      wearCount: initialOutfit?.wearCount || 0,
      lastWornDate: initialOutfit?.lastWornDate,
      createdAt: initialOutfit?.createdAt || new Date().toISOString(),
    };

    onSaveOutfit(outfitData);
    onClose();
  };

  const handleSaveProposalAsOutfit = () => {
    if (!validateOutfit() || !onAcceptProposal) return;
    const updatedProposal = buildUpdatedProposal();
    if (updatedProposal) {
      onAcceptProposal(updatedProposal);
      onClose();
    }
  };

  const slotConfigs: {
    key: SlotKey;
    label: string;
    items: Garment[];
    optional: boolean;
  }[] = [
    ...(!isOnePieceMode
      ? [
          { key: 'top' as SlotKey, label: t.outfits.slots.top, items: tops, optional: false },
          {
            key: 'bottom' as SlotKey,
            label: t.outfits.slots.bottom,
            items: bottoms,
            optional: false,
          },
        ]
      : [
          {
            key: 'onePiece' as SlotKey,
            label: t.outfits.slots.onePiece,
            items: onePieces,
            optional: false,
          },
          ...(isPetoOnePiece
            ? [
                {
                  key: 'top' as SlotKey,
                  label: t.outfits.slots.top,
                  items: tops,
                  optional: tops.length === 0,
                },
              ]
            : []),
        ]),
    {
      key: 'midLayer' as SlotKey,
      label: t.outfits.slots.midLayer,
      items: midLayers,
      optional: true,
    },
    {
      key: 'outerwear' as SlotKey,
      label: t.outfits.slots.outerwear,
      items: outerwears,
      optional: true,
    },
    {
      key: 'footwear' as SlotKey,
      label: t.outfits.slots.footwear,
      items: footwears,
      optional: footwears.length === 0,
    },
    {
      key: 'bag' as SlotKey,
      label: t.outfits.slots.bag,
      items: bags,
      optional: true,
    },
    {
      key: 'accessory' as SlotKey,
      label: t.outfits.slots.accessories,
      items: accessories,
      optional: true,
    },
  ];

  const getSelectedIdForSlot = (slot: SlotKey): string => {
    switch (slot) {
      case 'top':
        return topId;
      case 'bottom':
        return bottomId;
      case 'onePiece':
        return onePieceId;
      case 'midLayer':
        return midLayerId;
      case 'outerwear':
        return outerwearId;
      case 'footwear':
        return footwearId;
      case 'bag':
        return bagId;
      case 'accessory':
        return accessoryIds[0] || '';
    }
  };

  const filterCompatibleAccessoryIds = (
    currentAccIds: string[],
    corePieces: Array<Garment | undefined>
  ): string[] => {
    const hasPants = hasPantsInOutfit(corePieces);
    return currentAccIds.filter((accId) => {
      const acc = getGarmentById(accId);
      if (!acc || !isTightsGarment(acc)) return true;
      if (hasPants) return false;
      return isTightsPatternCompatible(acc, corePieces);
    });
  };

  const handleSelectCandidate = (slot: SlotKey, id: string) => {
    setFormError(null);
    switch (slot) {
      case 'top': {
        setTopId(id);
        if (id && id === midLayerId) setMidLayerId('');
        regenerateNotesForItems(
          computeSelectedItems({
            topId: id,
            midLayerId: id && id === midLayerId ? '' : midLayerId,
          })
        );
        break;
      }
      case 'bottom': {
        setBottomId(id);
        const nextAccIds = filterCompatibleAccessoryIds(accessoryIds, [
          getGarmentById(topId),
          getGarmentById(id),
        ]);
        setAccessoryIds(nextAccIds);
        regenerateNotesForItems(
          computeSelectedItems({ bottomId: id, accessoryIds: nextAccIds })
        );
        break;
      }
      case 'onePiece': {
        setOnePieceId(id);
        const chosenOp = getGarmentById(id);
        const chosenIsPeto = isPetoOrPichiGarment(chosenOp);
        const nextTopId =
          chosenIsPeto && !topId && tops.length > 0
            ? (tops.find((tItem) => canCombineWithOutfit(tItem, [chosenOp])) || tops[0]).id
            : topId;
        if (chosenIsPeto && nextTopId !== topId) {
          setTopId(nextTopId);
        }
        const nextAccIds = filterCompatibleAccessoryIds(accessoryIds, [chosenOp]);
        setAccessoryIds(nextAccIds);
        regenerateNotesForItems(
          computeSelectedItems({
            onePieceId: id,
            topId: nextTopId,
            accessoryIds: nextAccIds,
          })
        );
        break;
      }
      case 'midLayer': {
        setMidLayerId(id);
        regenerateNotesForItems(computeSelectedItems({ midLayerId: id }));
        break;
      }
      case 'outerwear': {
        setOuterwearId(id);
        regenerateNotesForItems(computeSelectedItems({ outerwearId: id }));
        break;
      }
      case 'footwear': {
        setFootwearId(id);
        regenerateNotesForItems(computeSelectedItems({ footwearId: id }));
        break;
      }
      case 'bag': {
        setBagId(id);
        regenerateNotesForItems(computeSelectedItems({ bagId: id }));
        break;
      }
      case 'accessory': {
        if (!id) {
          setAccessoryIds([]);
          regenerateNotesForItems(computeSelectedItems({ accessoryIds: [] }));
        } else {
          const item = getGarmentById(id);
          const alreadySelected = accessoryIds.includes(id);
          if (!alreadySelected && item && isTightsGarment(item)) {
            const others = getSelectedItemsExcluding('accessory');
            if (!areTightsCompatibleWithOutfit(item, others, selectedSeasons)) {
              setFormError(
                hasPantsInOutfit(others)
                  ? 'No es poden afegir mitges quan la peça inferior és un pantaló.'
                  : !isTightsPatternCompatible(item, others)
                  ? 'No es poden barrejar mitges estampades amb faldilla, shorts o vestit estampat.'
                  : 'Aquestes mitges no són compatibles amb la temporada o el calçat seleccionat.'
              );
              return;
            }
          }
          const nextAccIds = accessoryIds.includes(id)
            ? accessoryIds.filter((itemId) => itemId !== id)
            : [...accessoryIds, id];
          setAccessoryIds(nextAccIds);
          regenerateNotesForItems(computeSelectedItems({ accessoryIds: nextAccIds }));
        }
        break;
      }
    }
  };

  const activeSlotConfig =
    slotConfigs.find((s) => s.key === activeSlot) || slotConfigs[0];
  const activeSlotSelectedIds =
    activeSlot === 'accessory'
      ? accessoryIds
      : getSelectedIdForSlot(activeSlot)
      ? [getSelectedIdForSlot(activeSlot)]
      : [];
  const otherItemsForActiveSlot = getSelectedItemsExcluding(activeSlot);

  const modalTitle = isProposalEdit
    ? "Modificar proposta d'outfit"
    : initialOutfit
    ? 'Editar outfit'
    : t.outfits.createManual;

  const previewStripSlots: {
    key: SlotKey;
    label: string;
    garment?: Garment;
    extraCount?: number;
    optional: boolean;
  }[] = [
    ...(!isOnePieceMode
      ? [
          {
            key: 'top' as SlotKey,
            label: t.outfits.slots.top,
            garment: getGarmentById(topId),
            optional: false,
          },
          {
            key: 'bottom' as SlotKey,
            label: t.outfits.slots.bottom,
            garment: getGarmentById(bottomId),
            optional: false,
          },
        ]
      : [
          {
            key: 'onePiece' as SlotKey,
            label: t.outfits.slots.onePiece,
            garment: getGarmentById(onePieceId),
            optional: false,
          },
          ...(isPetoOnePiece
            ? [
                {
                  key: 'top' as SlotKey,
                  label: t.outfits.slots.top,
                  garment: getGarmentById(topId),
                  optional: tops.length === 0,
                },
              ]
            : []),
        ]),
    {
      key: 'midLayer' as SlotKey,
      label: t.outfits.slots.midLayer,
      garment: getGarmentById(midLayerId),
      optional: true,
    },
    {
      key: 'outerwear' as SlotKey,
      label: t.outfits.slots.outerwear,
      garment: getGarmentById(outerwearId),
      optional: true,
    },
    {
      key: 'footwear' as SlotKey,
      label: t.outfits.slots.footwear,
      garment: getGarmentById(footwearId),
      optional: footwears.length === 0,
    },
    {
      key: 'bag' as SlotKey,
      label: t.outfits.slots.bag,
      garment: getGarmentById(bagId),
      optional: true,
    },
    {
      key: 'accessory' as SlotKey,
      label: t.outfits.slots.accessories,
      garment: getGarmentById(accessoryIds[0]),
      extraCount: accessoryIds.length > 1 ? accessoryIds.length - 1 : 0,
      optional: true,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-5xl bg-[#FAF8F5] rounded-2xl border border-[#E4DDD2] shadow-xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E4DDD2] bg-[#F4EFE8]">
          <div className="min-w-0">
            <h3 className="font-editorial text-2xl font-normal text-[#1E1D1B] truncate">
              {modalTitle}
            </h3>
            <p className="text-xs text-[#787067] break-words">
              Clica qualsevol peça del conjunt per previsualitzar alternatives del teu armari i desar els canvis
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-[#736B63] hover:text-[#1E1D1B] hover:bg-[#EAE2D6] rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-6">
          {(formError || currentColorConflict.conflict) && (
            <div className="p-3 rounded-lg bg-[#FBEBE8] border border-[#E8C5BE] text-xs text-[#9C3B2E] break-words">
              {formError || colorConflictMessage}
            </div>
          )}

          {/* Name & Structure */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="text-xs font-medium text-[#3D3833] block mb-1">
                Nom de l&apos;outfit
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Camisa blanca i pantaló recte"
                className="w-full px-3.5 py-2 text-sm bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B]"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#3D3833] block mb-1">
                Estructura
              </label>
              <div className="flex bg-[#EAE2D6] p-1 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setIsOnePieceMode(false);
                    const nextAccIds = filterCompatibleAccessoryIds(accessoryIds, [
                      getGarmentById(topId),
                      getGarmentById(bottomId),
                    ]);
                    setAccessoryIds(nextAccIds);
                    regenerateNotesForItems(
                      computeSelectedItems({ onePieceMode: false, accessoryIds: nextAccIds })
                    );
                  }}
                  className={`flex-1 py-1.5 rounded-md font-medium cursor-pointer ${
                    !isOnePieceMode ? 'bg-[#FAF8F5] text-[#1E1D1B]' : 'text-[#615A52]'
                  }`}
                >
                  2 Peces
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOnePieceMode(true);
                    const nextAccIds = filterCompatibleAccessoryIds(accessoryIds, [
                      getGarmentById(onePieceId),
                    ]);
                    setAccessoryIds(nextAccIds);
                    regenerateNotesForItems(
                      computeSelectedItems({ onePieceMode: true, accessoryIds: nextAccIds })
                    );
                  }}
                  className={`flex-1 py-1.5 rounded-md font-medium cursor-pointer ${
                    isOnePieceMode ? 'bg-[#FAF8F5] text-[#1E1D1B]' : 'text-[#615A52]'
                  }`}
                >
                  Vestit / Granota
                </button>
              </div>
            </div>
          </div>

          {/* Multi-select Seasons */}
          <div>
            <label className="text-xs font-medium text-[#3D3833] block mb-1.5">
              {t.inventory.seasonLabel} (selecció múltiple)
              {hasAtemporalSeason(selectedSeasons) && (
                <span className="text-[11px] font-normal text-[#78634B] ml-1.5">
                  · Atemporal (totes les temporades)
                </span>
              )}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(['primavera', 'estiu', 'tardor', 'hivern'] as Season[]).map((s) => {
                const active = selectedSeasons.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handleToggleSeason(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                        : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                    }`}
                  >
                    {t.seasons[s]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* LIVE COMBINED OUTFIT PREVIEW STRIP */}
          <div className="p-4 rounded-xl bg-[#F4EFE8] border border-[#E4DDD2] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[#1E1D1B] block">
                  Previsualització del conjunt complet
                </span>
                <span className="text-[11px] text-[#787067] break-words">
                  Selecciona un requadre per canviar la peça i veure com combina
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {footwears.length > 1 && (
                  <button
                    type="button"
                    onClick={handleShuffleFootwear}
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-[#595148] hover:text-[#1E1D1B] cursor-pointer"
                  >
                    <Shuffle className="w-3 h-3 text-[#78634B]" />
                    <span>Calçat aleatori</span>
                  </button>
                )}
                {bags.length > 1 && (
                  <button
                    type="button"
                    onClick={handleShuffleBag}
                    className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#FAF8F5] border border-[#DFD6C9] text-[#595148] hover:text-[#1E1D1B] cursor-pointer"
                  >
                    <Shuffle className="w-3 h-3 text-[#78634B]" />
                    <span>Bossa aleatòria</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
              {previewStripSlots.map((slot) => {
                const isSelectedSlot = activeSlot === slot.key;
                return (
                  <div
                    key={slot.key}
                    onClick={() => setActiveSlot(slot.key)}
                    className={`group rounded-xl p-2 transition-all cursor-pointer border ${
                      isSelectedSlot
                        ? 'bg-[#FAF8F5] border-[#1E1D1B] ring-2 ring-[#1E1D1B]/15'
                        : 'bg-[#FAF8F5]/75 border-[#DFD6C9] hover:border-[#8C7B65]'
                    }`}
                  >
                    <div className="relative aspect-3/4 rounded-lg overflow-hidden bg-[#EAE2D6] mb-2">
                      {slot.garment?.imageUrl ? (
                        <img
                          src={slot.garment.imageUrl}
                          alt={slot.garment.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center text-[#8C8378]">
                          <Plus className="w-4 h-4 mb-1 opacity-70" />
                          <span className="text-[10px] leading-tight">
                            {slot.optional ? 'Opcional' : 'Sense peça'}
                          </span>
                        </div>
                      )}

                      {slot.extraCount && slot.extraCount > 0 ? (
                        <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-[#1E1D1B]/85 text-[#FAF8F5] text-[10px] font-medium">
                          +{slot.extraCount}
                        </span>
                      ) : null}

                      {slot.optional && slot.garment && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelectCandidate(slot.key, '');
                          }}
                          title="Treure peça"
                          className="absolute top-1.5 right-1.5 p-1 rounded-full bg-[#FAF8F5]/90 text-[#61584F] hover:text-[#9C3B2E] shadow-xs cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <p className="text-[10px] font-medium uppercase tracking-wide text-[#787067] truncate">
                      {slot.label}
                    </p>
                    <p className="text-xs font-medium text-[#1E1D1B] truncate">
                      {slot.garment ? slot.garment.name : 'Cap seleccionada'}
                    </p>
                  </div>
                );
              })}
            </div>

            {missingTights && (
              <div className="p-3 rounded-lg bg-[#FAF2E4] border border-[#E6D4B5] flex flex-wrap items-center justify-between gap-2 text-xs text-[#7A531C]">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="break-words">
                    Aquest look inclou shorts, faldilla o vestit per a tardor/hivern: cal afegir <strong>Accessoris &gt; Mitges</strong>.
                    {!compatibleTights && " Encara no tens mitges compatibles a l'inventari."}
                  </span>
                </div>
                {compatibleTights && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextAccIds = accessoryIds.includes(compatibleTights.id)
                        ? accessoryIds
                        : [...accessoryIds, compatibleTights.id];
                      setAccessoryIds(nextAccIds);
                      regenerateNotesForItems(
                        computeSelectedItems({ accessoryIds: nextAccIds })
                      );
                    }}
                    className="px-3 py-1.5 rounded-lg bg-[#1E1D1B] text-[#FAF8F5] text-[11px] font-medium hover:bg-[#35332F] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Afegir {compatibleTights.name}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* VISUAL CANDIDATE PICKER FOR ACTIVE SLOT */}
          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#E4DDD2] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-[#EFE9DF]">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-[#1E1D1B]">
                  Triar peça: <span className="text-[#78634B]">{activeSlotConfig.label}</span>
                </span>
                {activeSlot === 'accessory' && (
                  <span className="text-[11px] text-[#787067]">
                    (pots seleccionar més d&apos;un accessori)
                  </span>
                )}
              </div>

              {/* Slot tabs for fast switching */}
              <div className="flex flex-wrap gap-1.5">
                {slotConfigs.map((slot) => (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => setActiveSlot(slot.key)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      activeSlot === slot.key
                        ? 'bg-[#1E1D1B] text-[#FAF8F5]'
                        : 'bg-[#F4EFE8] text-[#595148] hover:bg-[#EAE2D6]'
                    }`}
                  >
                    {slot.label}
                  </button>
                ))}
              </div>
            </div>

            {activeSlotConfig.items.length === 0 ? (
              <div className="p-6 text-center rounded-lg bg-[#F4EFE8] text-xs text-[#787067]">
                No tens peces a la categoria &quot;{activeSlotConfig.label}&quot; al teu armari.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto pr-1 space-y-3">
                {activeSlotConfig.optional && (
                  <button
                    type="button"
                    onClick={() => handleSelectCandidate(activeSlot, '')}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-all ${
                      activeSlotSelectedIds.length === 0
                        ? 'bg-[#EAE2D6] border-[#1E1D1B] text-[#1E1D1B]'
                        : 'bg-[#F4EFE8] border-[#DFD6C9] text-[#6B6258] hover:border-[#8C7B65]'
                    }`}
                  >
                    <Ban className="w-3.5 h-3.5 opacity-70" />
                    <span>Cap peça</span>
                  </button>
                )}

                {groupAndSortGarmentsByCategory(activeSlotConfig.items, t.categories).map(
                  (group) => (
                    <div key={group.category} className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#78634B] border-b border-[#E6DFD3] pb-1">
                        <span>{group.label}</span>
                        <span className="tabular-nums text-[#787067]">{group.items.length}</span>
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2.5">
                        {group.items.map((item) => {
                          const isSelected = activeSlotSelectedIds.includes(item.id);
                          const navyBlackAllowed = canCombineWithOutfit(item, otherItemsForActiveSlot);
                          const tightsAllowed =
                            activeSlot !== 'accessory' || !isTightsGarment(item)
                              ? true
                              : areTightsCompatibleWithOutfit(
                                  item,
                                  otherItemsForActiveSlot,
                                  selectedSeasons
                                );
                          const allowed = navyBlackAllowed && tightsAllowed;
                          const incompatibilityBadge = !navyBlackAllowed
                            ? 'Blau marí + Negre'
                            : !tightsAllowed
                            ? hasPantsInOutfit(otherItemsForActiveSlot)
                              ? 'Incompatible amb pantaló'
                              : !isTightsPatternCompatible(item, otherItemsForActiveSlot)
                              ? 'No barrejar estampats'
                              : 'No escau amb aquest look'
                            : '';

                          return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={!allowed && !isSelected}
                              onClick={() => handleSelectCandidate(activeSlot, item.id)}
                              title={
                                !allowed && !isSelected
                                  ? `${item.name} (${incompatibilityBadge || incompatibleSuffix})`
                                  : `${item.name} · ${item.primaryColor}`
                              }
                              className={`relative text-left rounded-xl p-1.5 border transition-all flex flex-col ${
                                isSelected
                                  ? 'bg-[#F4EFE8] border-[#1E1D1B] ring-2 ring-[#1E1D1B]/15 cursor-pointer'
                                  : allowed
                                  ? 'bg-[#FAF8F5] border-[#E4DDD2] hover:border-[#8C7B65] cursor-pointer'
                                  : 'bg-[#F4EFE8]/60 border-[#E4DDD2] opacity-45 cursor-not-allowed'
                              }`}
                            >
                              <div className="relative aspect-3/4 w-full rounded-lg overflow-hidden bg-[#EAE2D6] mb-1.5">
                                {item.imageUrl ? (
                                  <img
                                    src={item.imageUrl}
                                    alt={item.name}
                                    loading="lazy"
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[10px] text-[#8C8378]">
                                    {item.primaryColor}
                                  </div>
                                )}

                                {isSelected && (
                                  <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#1E1D1B] text-[#FAF8F5] flex items-center justify-center shadow-xs">
                                    <Check className="w-3 h-3" />
                                  </span>
                                )}

                                {!allowed && !isSelected && (
                                  <span className="absolute inset-x-1 bottom-1 px-1 py-0.5 rounded bg-[#9C3B2E]/90 text-[#FAF8F5] text-[9px] text-center leading-tight">
                                    {incompatibilityBadge}
                                  </span>
                                )}
                              </div>

                              <p className="text-[11px] font-medium text-[#1E1D1B] truncate w-full">
                                {item.name}
                              </p>
                              <p className="text-[10px] text-[#787067] truncate w-full">
                                {item.primaryColor}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )
                )}
              </div>
            )}
          </div>

          {/* Style, Occasion, Rating & Full Notes Textarea */}
          <div className="space-y-4 pt-3 border-t border-[#E6DFD3]">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-medium text-[#3D3833]">
                  {t.inventory.styleLabel}{' '}
                  <span className="text-[11px] font-normal text-[#787067]">(multiselecció)</span>
                </label>
                <span className="text-[11px] text-[#787067] tabular-nums">
                  {selectedStyleList.length} seleccionats
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableStyleOptions.map((opt) => {
                  const isSelected = selectedStyleList.some(
                    (s) => s.toLowerCase() === opt.value.toLowerCase()
                  );
                  return (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => handleToggleStyleChip(opt.value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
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

            <div className="space-y-2">
              <label className="text-xs font-medium text-[#3D3833] block">
                {t.outfits.occasionLabel}
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setOccasion('')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    occasion === ''
                      ? 'bg-[#EAE2D6] text-[#1E1D1B] border-[#8C7B65]'
                      : 'bg-[#F4EFE8] text-[#787067] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  Sense especificar
                </button>
                {OCCASION_OPTIONS.map((opt) => {
                  const isSelected = occasion === opt.value;
                  return (
                    <button
                      type="button"
                      key={opt.value}
                      title={opt.descriptionCa}
                      onClick={() => setOccasion(opt.value)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                        isSelected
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

            <div>
              <label className="text-xs font-medium text-[#3D3833] block mb-1.5">
                Valoració de l&apos;outfit
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setFeedback(feedback === 'like' ? undefined : 'like')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    feedback === 'like'
                      ? 'bg-[#1E1D1B] text-[#FAF8F5] border-[#1E1D1B]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                  <span>{t.outfits.feedback.like}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFeedback(feedback === 'love' ? undefined : 'love')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    feedback === 'love'
                      ? 'bg-[#9C3B2E] text-[#FAF8F5] border-[#9C3B2E]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${feedback === 'love' ? 'fill-current' : ''}`} />
                  <span>{t.outfits.feedback.love}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFeedback(feedback === 'dislike' ? undefined : 'dislike')}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                    feedback === 'dislike'
                      ? 'bg-[#5A524A] text-[#FAF8F5] border-[#5A524A]'
                      : 'bg-[#F4EFE8] text-[#595148] border-[#DFD6C9] hover:bg-[#EAE2D6]'
                  }`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                  <span>{t.outfits.feedback.dislike}</span>
                </button>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="text-xs font-medium text-[#3D3833]">
                  {t.outfits.notesLabel}
                </label>
                <button
                  type="button"
                  onClick={() => regenerateNotesForItems(computeSelectedItems())}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78634B] hover:text-[#1E1D1B] cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Actualitzar nota segons peces</span>
                </button>
              </div>
              <textarea
                rows={4}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Notes d'estil, proporcions o detalls del conjunt..."
                className="w-full px-3 py-2.5 text-xs bg-[#F4EFE8] border border-[#DFD6C9] rounded-lg text-[#1E1D1B] leading-relaxed resize-y min-h-[88px]"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-[#E6DFD3]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-[#59524A] hover:bg-[#EFE9DF] rounded-lg cursor-pointer"
            >
              {t.inventory.cancel}
            </button>

            {isProposalEdit && onAcceptProposal && (
              <button
                type="button"
                onClick={handleSaveProposalAsOutfit}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#1E1D1B] bg-[#F4EFE8] hover:bg-[#EAE2D6] border border-[#DFD6C9] rounded-lg cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#78634B]" />
                <span>Desar als meus outfits</span>
              </button>
            )}

            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-[#FAF8F5] bg-[#1E1D1B] hover:bg-[#35332F] rounded-lg cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {isProposalEdit ? 'Desar canvis de la proposta' : t.outfits.saveOutfit}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
