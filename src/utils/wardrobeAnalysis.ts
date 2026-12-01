import type {
  AnalysisPriority,
  CategoryKey,
  DislikedProposalRecord,
  Garment,
  InspirationLook,
  OccasionKey,
  Outfit,
  Season,
  StylePreferences,
  SubcategoryKey,
  WardrobeAnalysisHighlight,
  WardrobeAnalysisReport,
  WardrobeGapRecommendation,
  WardrobeIsolatedPiece,
  WardrobeRedundancyGroup,
  WardrobeStyleProfileSummary,
  WardrobeUnexploredCombo,
} from '../types/wardrobe.ts';
import {
  areFormalitiesCoherent,
  buildCoherentOutfits,
  buildLearnedFeedbackProfile,
  canCombineWithOutfit,
  expandSelectedSeasons,
  generateOutfitStylingNotes,
  getItemFormalityRanks,
  getItemToneKey,
  getOutfitCoreSignature,
  getOutfitExactSignature,
  getSeasonFromDate,
  hasSeasonalWeatherClash,
  hasSameColorToneMismatch,
  isDenimShirtGarment,
  isDressGarment,
  isGarmentForbiddenForOccasion,
  isGarmentSeasonEligible,
  isLightBaseTopForLayering,
  isOvershirtLayerGarment,
  isPatternedGarment,
  isPetoOrPichiGarment,
  isSkirtOrShortsGarment,
  isTightsGarment,
  needsTightsForOutfit,
  normalizeCanonicalOccasions,
  normalizeCanonicalStyles,
  scoreOutfitCoherence,
  STYLE_COMPLEMENTARY_PAIRS,
} from './outfitRules.ts';

// Helper type & local fallback for subcategory helper import guard
void (0);

const CATEGORY_LABELS_CA: Record<CategoryKey, string> = {
  tops: 'Parts superiors',
  bottoms: 'Parts inferiors',
  one_piece: 'Vestits i granotes',
  outerwear: 'Abrics i jaquetes',
  footwear: 'Calçat',
  bags: 'Bosses',
  accessories: 'Accessoris',
};

const SUBCATEGORY_LABELS_CA: Partial<Record<SubcategoryKey, string>> = {
  t_shirt: 'Samarretes',
  shirt: 'Camises',
  blouse: 'Bluses',
  shirt_blouse: 'Camises / bluses',
  top: 'Tops',
  sweater: 'Jerseis',
  cardigan: 'Càrdigans',
  vest: 'Armilles',
  sweatshirt: 'Dessuadores',
  trousers: 'Pantalons de vestir',
  jeans: 'Texans',
  skirt: 'Faldilles',
  shorts: 'Pantalons curts',
  dress: 'Vestits',
  jumpsuit: 'Granotes / petos',
  two_piece: 'Conjunts',
  coat: 'Abrics',
  trench: 'Gabardines',
  blazer: 'Blazers',
  jacket: 'Jaquetes',
  overshirt: 'Sobrecamises',
  sneakers: 'Sabatilles',
  loafers: 'Mocassins',
  ballerinas: 'Ballarines',
  flats: 'Sabates planes',
  heels: 'Sabates de taló',
  ankle_boots: 'Botins',
  boots: 'Botes',
  sandals: 'Sandàlies',
  handbag: 'Bosses de mà',
  crossbody: 'Bandoleres',
  tote_bag: 'Bosses tote',
  mini_bag: 'Mini bosses',
  backpack: 'Motxilles',
  raffia_bag: 'Bosses de ràfia',
  belt: 'Cinturons',
  scarf: 'Mocadors',
  winter_scarf: 'Bufandes',
  jewellery: 'Joieria',
  sunglasses: 'Ulleres de sol',
  hat: 'Barrets / gorres',
  socks: 'Mitjons',
  tights: 'Mitges',
};

export interface AnalyzeWardrobeInput {
  garments: Garment[];
  outfits: Outfit[];
  dislikedRecords?: DislikedProposalRecord[];
  preferences?: StylePreferences;
  inspirations?: InspirationLook[];
  exploreStylesOverride?: string[];
  currentDate?: Date;
}

function getToneFamilyFromKey(toneKey: string | null): string {
  if (!toneKey) return 'altres';
  return toneKey.split(':')[0] || 'altres';
}

function getSignatureSetFromOutfits(outfits: Outfit[]): Set<string> {
  const sigs = new Set<string>();
  for (const o of outfits) {
    sigs.add(getOutfitExactSignature(o));
    sigs.add(getOutfitCoreSignature(o));
  }
  return sigs;
}

function buildStyleProfile(
  owned: Garment[],
  preferences?: StylePreferences,
  exploreStylesOverride?: string[]
): WardrobeStyleProfileSummary {
  const styleCounts = new Map<string, number>();
  const bridgeIds: string[] = [];

  for (const g of owned) {
    const styles = normalizeCanonicalStyles(g.style);
    for (const st of styles) {
      styleCounts.set(st, (styleCounts.get(st) || 0) + 1);
    }
    if (styles.length >= 2) {
      bridgeIds.push(g.id);
    }
  }

  const detectedStyles = Array.from(styleCounts.entries())
    .map(([style, count]) => ({ style, count }))
    .sort((a, b) => b.count - a.count);

  const currentStyleLabel =
    preferences?.predominantStyle?.trim() ||
    detectedStyles.slice(0, 2).map((d) => d.style).join(' · ') ||
    'Minimalista contemporani';

  const exploreStyles = Array.from(
    new Set(
      (exploreStylesOverride ?? preferences?.exploreStyles ?? [])
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );

  const topNames = detectedStyles.slice(0, 3).map((s) => s.style);
  const styleDiversityNote =
    exploreStyles.length > 0
      ? `La teva base combina ${topNames.join(', ') || currentStyleLabel}, i pots connectar-la amb ${exploreStyles.join(', ')} aprofitant ${bridgeIds.length} peces pont.`
      : detectedStyles.length >= 3
      ? `Tens un armari ric en matisos amb base de ${topNames[0]} combinada amb tocs de ${topNames.slice(1).join(' i ')}.`
      : `Predomina l'estil ${topNames[0] || currentStyleLabel}; pots introduir contrasts o nous estils quan vulguis sense perdre coherència.`;

  return {
    currentStyleLabel,
    detectedStyles,
    exploreStyles,
    multiStyleBridgeIds: bridgeIds.slice(0, 10),
    styleDiversityNote,
  };
}

function getValidOutfitIds(o: Outfit): string[] {
  return [
    o.onePieceId,
    o.topId,
    o.bottomId,
    o.midLayerId,
    o.outerwearId,
    o.footwearId,
    o.bagId,
    ...(o.accessoryIds || []),
  ].filter((id): id is string => Boolean(id));
}

function findOwnedSubstitute(
  owned: Garment[],
  targetCategory: CategoryKey,
  preferredSubcategories: SubcategoryKey[],
  predicate?: (g: Garment) => boolean
): Garment | undefined {
  const inCat = owned.filter((g) => g.category === targetCategory);
  if (inCat.length === 0) return undefined;
  const subMatches = inCat.filter(
    (g) => preferredSubcategories.includes(g.subcategory) && (!predicate || predicate(g))
  );
  if (subMatches.length > 0) return subMatches[0];
  const predMatch = predicate ? inCat.find(predicate) : undefined;
  return predMatch;
}

export function analyzeWardrobeDeterministically(
  input: AnalyzeWardrobeInput
): WardrobeAnalysisReport {
  const {
    garments,
    outfits,
    dislikedRecords = [],
    preferences,
    inspirations = [],
    exploreStylesOverride,
    currentDate = new Date(),
  } = input;

  const owned = garments.filter((g) => !g.status || g.status === 'owned');
  const currentSeason = getSeasonFromDate(currentDate);
  const activeSeasons = expandSelectedSeasons([currentSeason]);
  const styleProfile = buildStyleProfile(owned, preferences, exploreStylesOverride);

  const dataNotes: string[] = [];
  if (owned.length === 0) {
    return {
      generatedAt: new Date().toISOString(),
      garmentCount: 0,
      outfitCount: outfits.length,
      aiEnriched: false,
      headline: 'Encara no hi ha peces digitalitzades per analitzar.',
      dailySummary:
        'Afegeix les primeres peces a l’armari perquè puguem detectar punts forts, combinacions noves i mancances reals.',
      dataNotes: ["No hi ha peces en estat «a l'armari» per analitzar."],
      styleProfile,
      worksWell: { strongCategories: [], versatilePieces: [], balancedHighlights: [] },
      toOptimize: { redundancies: [], imbalances: [], isolatedPieces: [] },
      betterUse: { unexploredCombos: [], styleMixIdeas: [] },
      realGaps: [],
    };
  }

  if (owned.length < 8) {
    dataNotes.push(
      `Tens ${owned.length} peces registrades; algunes conclusions sobre varietat i redundàncies seran més ajustades quan en digitalitzis més.`
    );
  }
  const missingSeasonCount = owned.filter((g) => !Array.isArray(g.season) || g.season.length === 0).length;
  if (missingSeasonCount >= Math.max(3, Math.ceil(owned.length * 0.35))) {
    dataNotes.push(
      `${missingSeasonCount} peces no tenen temporada assignada; les considerem aptes per a tot l'any fins que l'especifiquis.`
    );
  }

  const learnedProfile = buildLearnedFeedbackProfile(dislikedRecords, outfits, owned);

  // Pairwise compatibility graph across garments (lightweight & fast)
  const tops = owned.filter((g) => g.category === 'tops');
  const bottoms = owned.filter((g) => g.category === 'bottoms');
  const onePieces = owned.filter((g) => g.category === 'one_piece');
  const outerwears = owned.filter((g) => g.category === 'outerwear');
  const footwears = owned.filter((g) => g.category === 'footwear');
  const bags = owned.filter((g) => g.category === 'bags');
  const accessories = owned.filter((g) => g.category === 'accessories');

  const partnerMap = new Map<string, Set<string>>();
  for (const g of owned) {
    partnerMap.set(g.id, new Set());
  }

  const areTwoItemsCompatible = (a: Garment, b: Garment): boolean => {
    if (a.id === b.id) return false;
    if (!canCombineWithOutfit(a, [b])) return false;
    if (hasSeasonalWeatherClash([a, b])) return false;
    if (hasSameColorToneMismatch([a, b])) return false;
    if (!areFormalitiesCoherent([a, b])) return false;
    if (isTightsGarment(a) && !areTwoItemsTightsOk(a, b)) return false;
    if (isTightsGarment(b) && !areTwoItemsTightsOk(b, a)) return false;
    return true;
  };

  function areTwoItemsTightsOk(tights: Garment, other: Garment): boolean {
    if (other.category === 'bottoms' || other.category === 'one_piece') {
      if (isSkirtOrShortsGarment(other) || isDressGarment(other)) {
        return !(isPatternedGarment(tights) && isPatternedGarment(other));
      }
      return false;
    }
    return true;
  }

  // Evaluate compatibility against candidate partner categories
  for (const g of owned) {
    let partners: Garment[] = [];
    if (g.category === 'tops') {
      partners = isOvershirtLayerGarment(g)
        ? [...tops.filter((t) => isLightBaseTopForLayering(t)), ...bottoms, ...outerwears, ...footwears]
        : [...bottoms, ...onePieces.filter((op) => isPetoOrPichiGarment(op)), ...outerwears, ...footwears];
    } else if (g.category === 'bottoms') {
      partners = [...tops, ...outerwears, ...footwears];
    } else if (g.category === 'one_piece') {
      partners = isPetoOrPichiGarment(g)
        ? [...tops.filter((t) => isLightBaseTopForLayering(t)), ...outerwears, ...footwears]
        : [...outerwears, ...footwears, ...bags];
    } else if (g.category === 'outerwear') {
      partners = [...tops, ...bottoms, ...onePieces, ...footwears];
    } else if (g.category === 'footwear') {
      partners = [...tops, ...bottoms, ...onePieces, ...outerwears];
    } else if (g.category === 'bags') {
      partners = [...tops, ...bottoms, ...onePieces, ...outerwears, ...footwears];
    } else {
      partners = [...tops, ...bottoms, ...onePieces, ...outerwears];
    }

    for (const p of partners) {
      if (areTwoItemsCompatible(g, p)) {
        partnerMap.get(g.id)?.add(p.id);
      }
    }
  }

  // Saved outfit usage map
  const savedOutfitUsage = new Map<string, number>();
  for (const o of outfits) {
    for (const id of getValidOutfitIds(o)) {
      savedOutfitUsage.set(id, (savedOutfitUsage.get(id) || 0) + 1);
    }
  }

  // ===== A. EL QUE FUNCIONA =====
  const strongCategories: WardrobeAnalysisHighlight[] = [];
  const categoryList: Array<{ key: CategoryKey; items: Garment[] }> = [
    { key: 'tops', items: tops },
    { key: 'bottoms', items: bottoms },
    { key: 'one_piece', items: onePieces },
    { key: 'outerwear', items: outerwears },
    { key: 'footwear', items: footwears },
    { key: 'bags', items: bags },
    { key: 'accessories', items: accessories },
  ];

  for (const { key, items } of categoryList) {
    if (items.length < 3) continue;
    const subCount = new Set(items.map((i) => i.subcategory)).size;
    const colorCount = new Set(items.map((i) => getToneFamilyFromKey(getItemToneKey(i)))).size;
    const styleCount = new Set(items.flatMap((i) => normalizeCanonicalStyles(i.style))).size;
    if (subCount >= 2 && (colorCount >= 2 || styleCount >= 2)) {
      strongCategories.push({
        id: `strong_cat_${key}`,
        title: `${CATEGORY_LABELS_CA[key]} ben resoltes`,
        description: `Tens ${items.length} peces amb ${subCount} tipologies i ${colorCount} famílies cromàtiques, cosa que et dona marge real per variar sense repetir silueta.`,
        category: key,
        garmentIds: items.slice(0, 6).map((i) => i.id),
        metricLabel: `${items.length} peces · ${subCount} tipus`,
        priority: 'medium',
      });
    }
  }

  const versatilePieces: WardrobeAnalysisHighlight[] = owned
    .filter((g) => g.category !== 'accessories' || isTightsGarment(g) || g.subcategory === 'belt')
    .map((g) => {
      const compatCount = partnerMap.get(g.id)?.size || 0;
      const styles = normalizeCanonicalStyles(g.style);
      const seasonsCovered = expandSelectedSeasons(g.season).filter((s) => s !== 'atemporal').length;
      const savedCount = savedOutfitUsage.get(g.id) || 0;
      const versatilityScore = compatCount * 2 + styles.length * 4 + seasonsCovered * 2 + savedCount * 3;
      return { g, compatCount, styles, savedCount, versatilityScore };
    })
    .filter((entry) => entry.compatCount >= 4)
    .sort((a, b) => b.versatilityScore - a.versatilityScore)
    .slice(0, 6)
    .map((entry, idx) => ({
      id: `versatile_${entry.g.id}`,
      title: entry.g.name,
      description: `Combina de manera coherent amb ${entry.compatCount} peces de l'armari${
        entry.styles.length > 1 ? ` i connecta ${entry.styles.slice(0, 2).join(' + ')}` : ''
      }${entry.savedCount > 0 ? `. Ja apareix a ${entry.savedCount} outfits guardats` : ''}.`,
      category: entry.g.category,
      garmentIds: [entry.g.id],
      metricLabel: `${entry.compatCount} combinacions directes`,
      priority: idx < 2 ? 'high' : 'medium',
    }));

  const balancedHighlights: WardrobeAnalysisHighlight[] = [];
  const overshirtPieces = owned.filter((g) => isOvershirtLayerGarment(g));
  if (overshirtPieces.length > 0 && outerwears.some((o) => o.subcategory !== 'overshirt')) {
    balancedHighlights.push({
      id: 'layering_flexibility',
      title: 'Sistema de capes flexible',
      description: `Pots jugar amb sobrecamises${overshirtPieces.some((o) => isDenimShirtGarment(o)) ? ' o camises texanes' : ''} com a capa mitjana i sumar-hi abric o jaqueta a sobre quan fa fred.`,
      garmentIds: [
        ...overshirtPieces.slice(0, 2).map((g) => g.id),
        ...outerwears.filter((o) => o.subcategory !== 'overshirt').slice(0, 2).map((g) => g.id),
      ],
      priority: 'medium',
    });
  }
  const statementPieces = owned.filter(
    (g) =>
      isPatternedGarment(g) ||
      ['blazer', 'heels', 'trench', 'scarf', 'belt', 'jewellery'].includes(g.subcategory) ||
      (g.tags || []).some((t) => /especial|tendència|textura|contrast/i.test(t))
  );
  if (statementPieces.length >= 2) {
    balancedHighlights.push({
      id: 'personality_pieces',
      title: 'Peces amb personalitat pròpia',
      description: `Més enllà dels bàsics, tens ${statementPieces.length} peces amb caràcter o textura que transformen un conjunt senzill en un look molt més personal.`,
      garmentIds: statementPieces.slice(0, 5).map((g) => g.id),
      priority: 'medium',
    });
  }

  // ===== B. EL QUE CAL OPTIMITZAR (Redundàncies, desequilibris i peces aïllades) =====
  const redundancies: WardrobeRedundancyGroup[] = [];
  const groupByRoleColor = new Map<string, Garment[]>();
  for (const g of owned) {
    if (g.category === 'accessories' && (g.subcategory === 'socks' || g.subcategory === 'jewellery')) {
      continue;
    }
    const toneFamily = getToneFamilyFromKey(getItemToneKey(g));
    const subKey = g.subcategory === 'shirt_blouse' ? 'shirt' : g.subcategory;
    const key = `${g.category}|${subKey}|${toneFamily}`;
    const arr = groupByRoleColor.get(key) || [];
    arr.push(g);
    groupByRoleColor.set(key, arr);
  }

  for (const [key, items] of groupByRoleColor.entries()) {
    if (items.length < 2) continue;
    const sub = items[0].subcategory;
    const subLabel = SUBCATEGORY_LABELS_CA[sub] || sub;

    // Sub-cluster by pattern + formality + material to catch genuine functional duplicates
    const subClusters = new Map<string, Garment[]>();
    for (const item of items) {
      const mat = (item.material || '').toLowerCase().trim() || 'generic';
      const pat = isPatternedGarment(item) ? 'pat' : 'solid';
      const rank = getItemFormalityRanks(item).join(',');
      const cKey = `${pat}|${rank}|${mat}`;
      const list = subClusters.get(cKey) || [];
      list.push(item);
      subClusters.set(cKey, list);
    }

    const duplicateClusters = Array.from(subClusters.values()).filter((cl) => cl.length >= 2);
    if (duplicateClusters.length > 0) {
      for (let idx = 0; idx < duplicateClusters.length; idx++) {
        const dup = duplicateClusters[idx];
        redundancies.push({
          id: `dup_${key}_${idx}`,
          title: `Possible duplicitat funcional: ${dup.length} ${subLabel.toLowerCase()} en ${dup[0].primaryColor || 'mateix to'}`,
          kind: 'functional_duplicate',
          summary: `Compleixen pràcticament la mateixa funció, estil i ús (${dup.map((i) => i.name).slice(0, 3).join(', ')}).`,
          garmentIds: dup.map((i) => i.id),
          suggestion: `Prioritza la peça amb millor caiguda o més combinacions i evita incorporar-ne una altra d'igual fins que s'hagi de substituir.`,
          priority: dup.length >= 3 ? 'high' : 'medium',
        });
      }
      // If there are also genuinely distinct variants in the same bucket, add a useful_variant note
      if (subClusters.size >= 2) {
        redundancies.push({
          id: `variant_${key}`,
          title: `${items.length} ${subLabel.toLowerCase()} en gamma ${items[0].primaryColor || 'proper'} amb variants diferenciades`,
          kind: 'useful_variant',
          summary: `Dins d'aquest mateix grup hi conviuen peces repetides i altres variants que sí que aporten matís diferent de teixit, estampat o formalitat.`,
          garmentIds: items.map((i) => i.id),
          suggestion: `Conserva les variants que aporten un registre diferent i evita duplicar les més bàsiques.`,
          priority: 'optional',
        });
      }
    } else {
      redundancies.push({
        id: `variant_${key}`,
        title: `${items.length} ${subLabel.toLowerCase()} similars però amb matisos útils`,
        kind: 'useful_variant',
        summary: `Tot i compartir categoria i gamma de color (${items[0].primaryColor || 'to proper'}), aporten usos diferents per teixit, estampat, estil o nivell de formalitat.`,
        garmentIds: items.map((i) => i.id),
        suggestion: `No cal reduir-les si les alternes segons ocasió o textura: reserva les més polides per a looks Smart casual i les altres per a Diari.`,
        priority: 'optional',
      });
    }
  }

  const imbalances: WardrobeRedundancyGroup[] = [];
  const mainClothes = [...tops, ...bottoms, ...onePieces, ...outerwears];
  if (mainClothes.length >= 8) {
    const colorFamilyMap = new Map<string, Garment[]>();
    for (const g of mainClothes) {
      const fam = getToneFamilyFromKey(getItemToneKey(g));
      const arr = colorFamilyMap.get(fam) || [];
      arr.push(g);
      colorFamilyMap.set(fam, arr);
    }
    for (const [fam, list] of colorFamilyMap.entries()) {
      const ratio = list.length / mainClothes.length;
      if (ratio >= 0.45 && list.length >= 5) {
        imbalances.push({
          id: `color_conc_${fam}`,
          title: `Concentració alta en tons ${fam} (${list.length} de ${mainClothes.length} peces)`,
          kind: 'imbalance',
          summary: `Gairebé la meitat de la roba principal gira entorn d'aquesta família cromàtica. És útil com a base, però pot fer que molts conjunts semblin massa semblants.`,
          garmentIds: list.slice(0, 6).map((g) => g.id),
          suggestion: `Trenca la monotonia combinant aquestes peces amb textures diferents, calçat contrastat o complements especials que ja tens.`,
          priority: 'medium',
        });
      }
    }
  }

  if (tops.length >= 4 && bottoms.length > 0 && tops.length >= bottoms.length * 3) {
    imbalances.push({
      id: 'ratio_tops_bottoms',
      title: `Moltes parts superiors (${tops.length}) per a ${bottoms.length} parts inferiors`,
      kind: 'imbalance',
      summary: `Tens molta varietat a dalt, però només ${bottoms.length} peces a baix sostenen tot el pes dels conjunts de dues peces.`,
      garmentIds: bottoms.slice(0, 5).map((g) => g.id),
      suggestion: `Assegura't de rotar totes les parts inferiors (i aprofitar vestits/petos) perquè les parts superiors no quedin infrautilitzades.`,
      priority: 'high',
    });
  } else if (bottoms.length >= 4 && bottoms.every((b) => b.subcategory === 'jeans')) {
    imbalances.push({
      id: 'bottom_subcat_monoculture',
      title: `Poca varietat de siluetes a la part inferior (${bottoms.length} texans)`,
      kind: 'imbalance',
      summary: `Totes les parts inferiors actuals són texans, cosa que limita els conjunts més polits o formals.`,
      garmentIds: bottoms.slice(0, 5).map((g) => g.id),
      suggestion: `Per variar d'aspecte amb el que ja tens, juga amb blazers, calçat més vestit o vestits/granotes.`,
      priority: 'medium',
    });
  }

  // Isolated / hard-to-combine pieces
  const isolatedPieces: WardrobeIsolatedPiece[] = [];
  for (const g of owned) {
    if (g.category === 'accessories' && g.subcategory !== 'tights' && g.subcategory !== 'belt') {
      continue;
    }
    const compatIds = Array.from(partnerMap.get(g.id) || []);
    const partnerPoolSize =
      g.category === 'tops'
        ? bottoms.length + footwears.length
        : g.category === 'bottoms'
        ? tops.length + footwears.length
        : tops.length + bottoms.length + onePieces.length;

    if (partnerPoolSize >= 4 && compatIds.length <= 2) {
      const reasons: string[] = [];
      const potentialPartners = owned.filter(
        (other) => other.id !== g.id && other.category !== g.category && other.category !== 'accessories'
      );
      const toneClashes = potentialPartners.filter((p) => hasSameColorToneMismatch([g, p])).length;
      const navyBlackClashes = potentialPartners.filter((p) => !canCombineWithOutfit(g, [p])).length;
      const formalityClashes = potentialPartners.filter((p) => !areFormalitiesCoherent([g, p])).length;

      if (navyBlackClashes > 2) reasons.push('xoc freqüent entre blau marí i negre');
      if (toneClashes > 2) reasons.push('matís de color molt específic dins la mateixa gamma');
      if (formalityClashes > potentialPartners.length * 0.5) {
        reasons.push('nivell de formalitat molt marcat respecte a la resta de peces');
      }
      if (isPetoOrPichiGarment(g) && !tops.some((t) => isLightBaseTopForLayering(t) && canCombineWithOutfit(t, [g]))) {
        reasons.push('li falta una part superior lleugera compatible per portar a sota');
      }
      if (reasons.length === 0) {
        reasons.push('estacionalitat o estil molt concret');
      }

      isolatedPieces.push({
        garmentId: g.id,
        compatibleCount: compatIds.length,
        reason: `Només enllaça netament amb ${compatIds.length} peces per ${reasons.join(' i ')}.`,
        stylingHint:
          compatIds.length > 0
            ? `Combina-la amb les peces compatibles confirmades o neutralitza-la amb tons llisos i contrast clars.`
            : `Fes-la protagonista amb bàsics neutres sense barreges de to proper.`,
        suggestedPartnerIds: compatIds.slice(0, 4),
        priority: compatIds.length === 0 ? 'high' : 'medium',
      });
    }
  }

  // ===== C. EL QUE PUC APROFITAR MILLOR =====
  const existingSignatures = getSignatureSetFromOutfits(outfits);
  const dislikedSet = new Set<string>(
    dislikedRecords.flatMap((d) => [d.exactSignature, d.coreSignature]).filter(Boolean)
  );

  // Build unexplored combos across all owned garments & occasions (season-aware + all-season mix)
  const combosCurrent = buildCoherentOutfits({
    ownedItems: owned,
    occasions: ['Diari', 'Casual social', 'Sortir', 'Elegant / Formal'],
    effectiveSeasons: activeSeasons,
    styleFilter: 'all',
    dislikedSet,
    existingSignatures,
    preferredStyle: styleProfile.currentStyleLabel,
    count: 10,
    allowToneMismatchFallback: false,
    learnedProfile,
  });

  const combosAllYear = buildCoherentOutfits({
    ownedItems: owned,
    occasions: ['Casual social', 'Elegant / Formal', 'Viatge / Relax', 'Diari'],
    effectiveSeasons: ['primavera', 'estiu', 'tardor', 'hivern', 'atemporal'],
    styleFilter: styleProfile.exploreStyles.length > 0 ? styleProfile.exploreStyles : 'all',
    dislikedSet,
    existingSignatures: new Set([
      ...existingSignatures,
      ...combosCurrent.outfits.map((o) => getOutfitExactSignature(o)),
    ]),
    preferredStyle: styleProfile.currentStyleLabel,
    count: 6,
    allowToneMismatchFallback: false,
    learnedProfile,
  });

  const ownedById = new Map<string, Garment>(owned.map((g) => [g.id, g]));
  const rawCombos = [...combosCurrent.outfits, ...combosAllYear.outfits];
  const unexploredCombos: WardrobeUnexploredCombo[] = [];
  const seenComboCores = new Set<string>();

  for (let i = 0; i < rawCombos.length && unexploredCombos.length < 8; i++) {
    const c = rawCombos[i];
    const exactSig = getOutfitExactSignature(c);
    const coreSig = getOutfitCoreSignature(c);
    if (
      seenComboCores.has(coreSig) ||
      existingSignatures.has(exactSig) ||
      existingSignatures.has(coreSig) ||
      dislikedSet.has(exactSig) ||
      dislikedSet.has(coreSig)
    ) {
      continue;
    }
    seenComboCores.add(coreSig);

    const ids = [
      c.onePieceId,
      c.topId,
      c.bottomId,
      c.midLayerId,
      c.outerwearId,
      c.footwearId,
      c.bagId,
      ...(c.accessoryIds || []),
    ].filter((id): id is string => Boolean(id));
    if (ids.length < 2) continue;

    const items = ids.map((id) => ownedById.get(id)).filter((g): g is Garment => Boolean(g));
    const coreItems = items.filter((g) => g.category !== 'accessories');
    const styleSet = new Set(coreItems.flatMap((g) => normalizeCanonicalStyles(g.style)));
    const hasLayering = Boolean(c.midLayerId) || (Boolean(c.onePieceId) && Boolean(c.topId));
    const hasStatement = items.some((g) => isPatternedGarment(g) || g.category === 'accessories');

    let kind: WardrobeUnexploredCombo['kind'] = 'unexplored';
    let reason = `Combinació nova amb peces reals del teu armari encara no guardada als teus outfits.`;
    if (hasLayering) {
      kind = 'layering';
      reason = c.midLayerId
        ? `Aprofita ${ownedById.get(c.midLayerId)?.name || 'la segona capa'} en capes damunt ${ownedById.get(c.topId || '')?.name || 'la base'}.`
        : `Combina el peto/pichi amb part superior a sota per treure'n més partit.`;
    } else if (styleSet.size >= 2) {
      kind = 'cross_style';
      const stList = Array.from(styleSet).slice(0, 2).join(' + ');
      reason = `Barreja estils (${stList}) de forma equilibrada sense perdre coherència de formalitat ni color.`;
    } else if (hasStatement) {
      kind = 'elevate_basic';
      reason = `Eleva peces bàsiques amb un toc diferencial de textura, estampat o complement.`;
    }

    const totalWear = items.reduce((s, g) => s + (g.wearCount || 0), 0);
    unexploredCombos.push({
      id: `combo_${i}_${ids.join('_').slice(0, 32)}`,
      title: c.title,
      kind,
      topId: c.topId,
      bottomId: c.bottomId,
      onePieceId: c.onePieceId,
      midLayerId: c.midLayerId,
      outerwearId: c.outerwearId,
      footwearId: c.footwearId,
      bagId: c.bagId,
      accessoryIds: c.accessoryIds,
      garmentIds: ids,
      occasion: c.occasion,
      style: c.style,
      season: activeSeasons.filter((s): s is Season => s !== 'atemporal'),
      reason,
      stylingNote:
        c.stylingNote ||
        generateOutfitStylingNotes(items, {
          occasion: c.occasion,
          style: c.style,
          seasons: activeSeasons,
          midLayer: c.midLayerId ? ownedById.get(c.midLayerId) : undefined,
          outerwear: c.outerwearId ? ownedById.get(c.outerwearId) : undefined,
        }),
      priority: totalWear <= 2 || kind === 'layering' || kind === 'cross_style' ? 'high' : 'medium',
    });
  }

  const styleMixIdeas: WardrobeAnalysisHighlight[] = [];
  if (styleProfile.multiStyleBridgeIds.length > 0) {
    styleMixIdeas.push({
      id: 'bridge_pieces_mix',
      title: 'Peces pont per barrejar estils',
      description: `Aquestes peces tenen més d'un registre estètic i funcionen tant en looks minimalistes/casual com en propostes més polides o noves.`,
      garmentIds: styleProfile.multiStyleBridgeIds.slice(0, 6),
      priority: 'medium',
    });
  }
  const underwornPieces = owned
    .filter((g) => (g.wearCount || 0) === 0 && (partnerMap.get(g.id)?.size || 0) >= 3)
    .slice(0, 6);
  if (underwornPieces.length > 0) {
    styleMixIdeas.push({
      id: 'underworn_high_potential',
      title: 'Peces sense ús registrat però molt combinables',
      description: `Encara no tenen usos registrats tot i tenir múltiples parelles compatibles al teu armari: prova de posar-les aquesta setmana.`,
      garmentIds: underwornPieces.map((g) => g.id),
      priority: 'high',
    });
  }

  // ===== D. EL QUE REALMENT EM FALTA (Mancances justificades verificades primer contra el que ja tens) =====
  const realGaps: WardrobeGapRecommendation[] = [];

  // 1. Functional gap: Peto / Pichi without any compatible light top underneath
  const petosNeedingTop = onePieces.filter(
    (op) =>
      isPetoOrPichiGarment(op) &&
      !tops.some(
        (t) =>
          isLightBaseTopForLayering(t) &&
          canCombineWithOutfit(t, [op]) &&
          !hasSeasonalWeatherClash([op, t])
      )
  );
  if (petosNeedingTop.length > 0) {
    const samplePeto = petosNeedingTop[0];
    const partialSub = findOwnedSubstitute(owned, 'tops', ['t_shirt', 'top', 'blouse', 'shirt']);
    realGaps.push({
      id: 'gap_peto_undertop',
      title: 'Samarreta o brusa lleugera compatible per portar sota el peto/pichi',
      gapType: 'functional',
      priority: 'high',
      category: 'tops',
      subcategory: 't_shirt',
      recommendedColor: 'Blanc trencat',
      cutsAndFeatures: 'Tall net i ajustat o lleugerament entallat perquè entri còmodament sota el peto',
      whyNeeded: `El teu «${samplePeto.name}» necessita una base superior compatible en color i temporada per poder formar outfits complets.`,
      justificationGarmentIds: petosNeedingTop.map((g) => g.id),
      compatibleGarmentIds: petosNeedingTop.map((g) => g.id),
      unlockedCombosEstimate: petosNeedingTop.length * Math.max(1, footwears.length),
      existingSubstituteId: partialSub?.id,
      existingSubstituteNote: partialSub
        ? `Ja tens «${partialSub.name}», però no combina netament en temporada o color amb «${samplePeto.name}».`
        : undefined,
    });
  }

  // 2. Functional gap: Autumn/Winter skirts/dresses missing plain tights
  const autumnWinterSkirtsOrDresses = [...bottoms, ...onePieces].filter(
    (g) =>
      (isSkirtOrShortsGarment(g) || isDressGarment(g)) &&
      needsTightsForOutfit([g], [currentSeason === 'estiu' ? 'tardor' : currentSeason])
  );
  const ownedTights = accessories.filter((a) => isTightsGarment(a));
  if (
    autumnWinterSkirtsOrDresses.length > 0 &&
    (ownedTights.length === 0 ||
      autumnWinterSkirtsOrDresses.some((sd) =>
        ownedTights.every((t) => !canCombineWithOutfit(t, [sd]) || (isPatternedGarment(sd) && isPatternedGarment(t)))
      ))
  ) {
    const targetPiece = autumnWinterSkirtsOrDresses[0];
    const compatColor = canCombineWithOutfit({ primaryColor: 'Negre' }, [targetPiece])
      ? 'Negre'
      : 'Blau marí';
    realGaps.push({
      id: 'gap_compatible_tights',
      title: `Mitges llises (${compatColor}) per aprofitar faldilles/vestits a tardor-hivern`,
      gapType: 'functional',
      priority: currentSeason === 'tardor' || currentSeason === 'hivern' ? 'high' : 'medium',
      category: 'accessories',
      subcategory: 'tights',
      recommendedColor: compatColor,
      cutsAndFeatures: 'Llises i opaques (sense estampat per combinar amb peces estampades)',
      whyNeeded: `Tens ${autumnWinterSkirtsOrDresses.length} faldilles, pichis o vestits d'entretens/fred sense mitges totalment compatibles.`,
      justificationGarmentIds: autumnWinterSkirtsOrDresses.slice(0, 4).map((g) => g.id),
      compatibleGarmentIds: autumnWinterSkirtsOrDresses.slice(0, 6).map((g) => g.id),
      unlockedCombosEstimate: autumnWinterSkirtsOrDresses.length * 2,
      existingSubstituteId: ownedTights[0]?.id,
      existingSubstituteNote: ownedTights[0]
        ? `Ja tens «${ownedTights[0].name}», però no cobreix aquestes peces per xoc de color (blau marí/negre) o d'estampat.`
        : undefined,
    });
  }

  // 3. Combination gap: bridge piece for isolated items or top/bottom imbalance
  if (isolatedPieces.length >= 1 || (tops.length >= 5 && bottoms.length <= 2)) {
    const isolatedGarments = isolatedPieces
      .map((ip) => ownedById.get(ip.garmentId))
      .filter((g): g is Garment => Boolean(g));
    const isolatedBottoms = isolatedGarments.filter((g) => g.category === 'bottoms');
    const isolatedTops = isolatedGarments.filter((g) => g.category === 'tops');

    if (isolatedBottoms.length > isolatedTops.length || bottoms.length >= tops.length) {
      const subMatch = findOwnedSubstitute(owned, 'tops', ['shirt', 't_shirt', 'sweater']);
      const targetColor = isolatedBottoms.some((b) => canCombineWithOutfit({ primaryColor: 'Blanc trencat' }, [b]))
        ? 'Blanc trencat'
        : 'Beix';
      realGaps.push({
        id: 'gap_bridge_top',
        title: `Part superior pont (${targetColor}) per desbloquejar peces aïllades`,
        gapType: 'combination',
        priority: isolatedPieces.length >= 2 ? 'high' : 'medium',
        category: 'tops',
        subcategory: 'shirt',
        recommendedColor: targetColor,
        cutsAndFeatures: 'Teixit llis i tall relaxat però polit, apte per a Diari i Smart casual',
        whyNeeded:
          isolatedBottoms.length > 0
            ? `Connectaria peces que ara tenen poques parelles (${isolatedBottoms.map((g) => g.name).slice(0, 2).join(', ')}).`
            : `Equilibra les proporcions de l'armari connectant peces de diferents estils.`,
        justificationGarmentIds: isolatedBottoms.slice(0, 4).map((g) => g.id),
        compatibleGarmentIds: [...bottoms.slice(0, 4).map((g) => g.id)],
        unlockedCombosEstimate: Math.max(3, bottoms.length + 2),
        existingSubstituteId: subMatch?.id,
        existingSubstituteNote: subMatch
          ? `Abans d'afegir res, comprova si «${subMatch.name}» pot fer aquesta funció amb un altre calçat.`
          : undefined,
      });
    } else {
      const subMatch = findOwnedSubstitute(owned, 'bottoms', ['trousers', 'skirt']);
      const needsSmartCasualBottom = !bottoms.some(
        (b) => b.subcategory === 'trousers' || b.subcategory === 'skirt'
      );
      realGaps.push({
        id: 'gap_bridge_bottom',
        title: needsSmartCasualBottom
          ? 'Pantaló de vestir o faldilla fluida de transició'
          : 'Part inferior pont versàtil',
        gapType: 'combination',
        priority: tops.length >= bottoms.length * 3 ? 'high' : 'medium',
        category: 'bottoms',
        subcategory: needsSmartCasualBottom ? 'trousers' : 'skirt',
        recommendedColor: bottoms.some((b) => (b.primaryColor || '').toLowerCase().includes('negre'))
          ? 'Talp'
          : 'Gris marengo',
        cutsAndFeatures: 'Tall recte o fluid amb bona caiguda que admeti tant sabatilles com mocassins/botins',
        whyNeeded: `Tens ${tops.length} parts superiors i només ${bottoms.length} parts inferiors${
          isolatedTops.length > 0
            ? `; a més, «${isolatedTops[0].name}» té poques combinacions a sota`
            : ''
        }.`,
        justificationGarmentIds: isolatedTops.slice(0, 4).map((g) => g.id),
        compatibleGarmentIds: tops.slice(0, 6).map((g) => g.id),
        unlockedCombosEstimate: Math.min(tops.length, 8),
        existingSubstituteId: subMatch?.id,
        existingSubstituteNote: subMatch
          ? `Ja tens «${subMatch.name}»; valora si ja et resol els looks més polits abans d'incorporar una altra peça.`
          : undefined,
      });
    }
  }

  // 4. Functional footwear check if current season lacks practical footwear
  const seasonFootwear = footwears.filter((f) => isGarmentSeasonEligible(f, activeSeasons));
  if (footwears.length > 0 && seasonFootwear.length === 0) {
    realGaps.push({
      id: 'gap_season_footwear',
      title: `Calçat adequat per a ${currentSeason}`,
      gapType: 'functional',
      priority: 'high',
      category: 'footwear',
      subcategory: currentSeason === 'hivern' || currentSeason === 'tardor' ? 'ankle_boots' : 'loafers',
      recommendedColor: 'Marró xocolata',
      cutsAndFeatures: `Adaptat al clima de ${currentSeason} i coherent amb la formalitat habitual del teu armari`,
      whyNeeded: `Tot i tenir ${footwears.length} parells de calçat, cap no està marcat per a ${currentSeason}.`,
      justificationGarmentIds: footwears.slice(0, 3).map((g) => g.id),
      compatibleGarmentIds: bottoms.slice(0, 4).map((g) => g.id),
      unlockedCombosEstimate: Math.max(4, bottoms.length * 2),
      existingSubstituteId: footwears[0]?.id,
      existingSubstituteNote: `Comprova si «${footwears[0].name}» també serveix per a ${currentSeason} i només falta afegir-li l'etiqueta de temporada.`,
    });
  }

  // 5. Style evolution gap (ONLY if exploreStyles set and wardrobe has low representation of that style)
  for (const exploreStyle of styleProfile.exploreStyles.slice(0, 2)) {
    const existingCount = owned.filter((g) =>
      normalizeCanonicalStyles(g.style).some((s) => s.toLowerCase() === exploreStyle.toLowerCase())
    ).length;
    if (existingCount <= 1) {
      const subBridge = styleProfile.multiStyleBridgeIds[0]
        ? ownedById.get(styleProfile.multiStyleBridgeIds[0])
        : undefined;
      const suggestedSub: SubcategoryKey =
        exploreStyle.toLowerCase().includes('sastrer')
          ? 'blazer'
          : exploreStyle.toLowerCase().includes('bohem')
          ? 'blouse'
          : exploreStyle.toLowerCase().includes('urb')
          ? 'overshirt'
          : 'jacket';
      const suggestedCat: CategoryKey = suggestedSub === 'blouse' ? 'tops' : 'outerwear';
      realGaps.push({
        id: `gap_style_${exploreStyle.toLowerCase()}`,
        title: `Peça clau d'estil ${exploreStyle} combinable amb la teva base`,
        gapType: 'style',
        priority: 'medium',
        category: suggestedCat,
        subcategory: suggestedSub,
        recommendedColor: 'Camel',
        cutsAndFeatures: `Silueta o textura pròpia de l'estil ${exploreStyle} en un to que dialogui amb els teus bàsics actuals`,
        whyNeeded: `Has indicat que vols explorar l'estil «${exploreStyle}», però només tens ${existingCount} peça/peces amb aquesta línia estètica.`,
        justificationGarmentIds: styleProfile.multiStyleBridgeIds.slice(0, 3),
        compatibleGarmentIds: [...bottoms.slice(0, 3), ...tops.slice(0, 3)].map((g) => g.id),
        unlockedCombosEstimate: 4,
        existingSubstituteId: subBridge?.id,
        existingSubstituteNote: subBridge
          ? `Pots començar provant aquest estil combinant «${subBridge.name}» amb accessoris especials.`
          : undefined,
        targetStyle: exploreStyle,
      });
    }
  }

  // 6. Experimentation / inspiration gap (only optional & grounded in inspirations or low-contrast textures)
  const inspMissing = inspirations
    .flatMap((l) => l.missingPiecesShopping || [])
    .find((m) => !m.ownedAlternativeId);
  if (inspMissing) {
    realGaps.push({
      id: 'gap_inspiration_experiment',
      title: inspMissing.name,
      gapType: 'experimentation',
      priority: 'optional',
      category: (inspMissing.category as CategoryKey) || 'accessories',
      subcategory: (inspMissing.subcategory as SubcategoryKey) || 'scarf',
      recommendedColor: inspMissing.recommendedColor || 'Camel',
      cutsAndFeatures: inspMissing.keyFeatures || 'Textura o silueta diferencial inspirada en els teus looks guardats',
      whyNeeded:
        inspMissing.whyNeeded ||
        'Peça opcional extreta de les teves inspiracions guardades per ampliar registres sense presses.',
      justificationGarmentIds: [],
      compatibleGarmentIds: (inspMissing.compatibleGarmentIds || []).filter((id) => ownedById.has(id)),
      unlockedCombosEstimate: inspMissing.unlockedOutfitsEstimate || 3,
    });
  } else if (overshirtPieces.length === 0 && tops.some((t) => isLightBaseTopForLayering(t))) {
    const jacketSubstitute = findOwnedSubstitute(owned, 'outerwear', ['jacket', 'blazer']);
    realGaps.push({
      id: 'gap_experiment_overshirt',
      title: 'Sobrecamisa o camisa texana per jugar amb capes intermèdies',
      gapType: 'experimentation',
      priority: 'optional',
      category: 'outerwear',
      subcategory: 'overshirt',
      recommendedColor: 'Blau texà o Caqui',
      cutsAndFeatures: 'Tall una mica ampli que permeti portar samarreta a sota i abric o jaqueta a sobre',
      whyNeeded:
        'Opcions de capa mitjana obririen conjunts de transició damunt les teves samarretes actuals sense canviar de registre.',
      justificationGarmentIds: tops.filter((t) => isLightBaseTopForLayering(t)).slice(0, 4).map((g) => g.id),
      compatibleGarmentIds: tops.filter((t) => isLightBaseTopForLayering(t)).slice(0, 5).map((g) => g.id),
      unlockedCombosEstimate: Math.min(6, tops.filter((t) => isLightBaseTopForLayering(t)).length),
      existingSubstituteId: jacketSubstitute?.id,
      existingSubstituteNote: jacketSubstitute
        ? `Ja tens «${jacketSubstitute.name}», que pots dur oberta damunt samarretes com a alternativa immediata.`
        : undefined,
    });
  }

  // Sort gaps, combos & redundancies by priority (high -> medium -> optional)
  const prioOrder: Record<AnalysisPriority, number> = { high: 0, medium: 1, optional: 2 };
  redundancies.sort((a, b) => prioOrder[a.priority] - prioOrder[b.priority]);
  realGaps.sort((a, b) => prioOrder[a.priority] - prioOrder[b.priority]);
  unexploredCombos.sort((a, b) => prioOrder[a.priority] - prioOrder[b.priority]);

  const headline =
    unexploredCombos.length > 0
      ? `Tens ${owned.length} peces actives i ${unexploredCombos.length} combinacions noves llestes per estrenar avui`
      : `Anàlisi de les teves ${owned.length} peces amb focus en equilibri i ús real`;

  const dailySummary = [
    versatilePieces.length > 0
      ? `Les teves peces més versàtils lideren amb ${versatilePieces[0].title}.`
      : '',
    redundancies.some((r) => r.kind === 'functional_duplicate')
      ? `S'han detectat ${redundancies.filter((r) => r.kind === 'functional_duplicate').length} grups amb duplicitat funcional.`
      : 'La majoria de peces similars aporten matisos d’estil o ús diferenciats.',
    realGaps.filter((g) => g.priority === 'high').length > 0
      ? `Hi ha ${realGaps.filter((g) => g.priority === 'high').length} mancances prioritàries justificades per connexions reals.`
      : 'No hi ha mancances urgents: el focus principal és aprofitar millor el que ja tens.',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    generatedAt: new Date().toISOString(),
    garmentCount: owned.length,
    outfitCount: outfits.length,
    aiEnriched: false,
    headline,
    dailySummary,
    dataNotes,
    styleProfile,
    worksWell: {
      strongCategories: strongCategories.slice(0, 4),
      versatilePieces,
      balancedHighlights,
    },
    toOptimize: {
      redundancies: redundancies.slice(0, 6),
      imbalances: imbalances.slice(0, 4),
      isolatedPieces: isolatedPieces.slice(0, 6),
    },
    betterUse: {
      unexploredCombos: unexploredCombos.slice(0, 8),
      styleMixIdeas,
    },
    realGaps: realGaps.slice(0, 6),
  };
}

// Keep unused import guard clean
void STYLE_COMPLEMENTARY_PAIRS;
void scoreOutfitCoherence;
void normalizeCanonicalOccasions;
void ('' as OccasionKey);
