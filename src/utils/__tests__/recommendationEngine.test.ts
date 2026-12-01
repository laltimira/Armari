import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Garment,
  GarmentRotationStats,
  PersonalPreferencesProfile,
  StylePreferences,
} from '../../types/wardrobe.ts';
import {
  COLOR_SWATCH_PRESETS,
  MATCH_CATEGORY_GROUPS,
  VISUAL_STYLE_TAXONOMY,
  applyDislikeLearningToProfile,
  applyManualRatingToProfile,
  createEmptyPersonalPreferencesProfile,
  deriveLegacyStylePreferencesFromProfile,
  detectCompatibilityRuleContradictions,
  evaluateGarmentCompatibilityMatrix,
  evaluatePersonalColorCompatibility,
  getGroupedMatchCategoryOptions,
  getManualPreferenceRating,
  getSortedCategoryKeys,
  groupAndSortGarmentsByCategory,
  makeCanonicalColorPairKey,
  makeCompatibilityPairKey,
  prioritizeScaleRecordEntries,
  rebuildFeedbackRulesPreservingManual,
  reconcileCloudPersonalProfile,
  sanitizeColorPreferenceEnums,
  sanitizeUsualFormalityList,
  sortGarmentsAlphabetically,
  stripUndefinedDeep,
  syncManualStylePreferencesIntoProfile,
} from '../personalPreferences.ts';
import {
  computeWardrobeCoverageDiagnostics,
  getGarmentRotationPriority0to100,
  updateRotationStatsOnGenerated,
} from '../wardrobeRotation.ts';
import {
  buildCoherentOutfits,
  buildOutfitSimilarityProfile,
  canWearSocksWithOutfit,
  computeOutfitSemanticSimilarity,
  DEFAULT_QUALITY_THRESHOLD,
  filterSavedOutfits,
  isWinterFirstLayerGarment,
  rankAndSelectCoherentOutfits,
  sanitizeOutfitAccessoryTights,
  scoreOutfitRecommendation,
  validateAnchorGarmentsCompatibility,
  validateContextualLayering,
  validateOutfitMandatoryRules,
} from '../outfitRules.ts';

function makeGarment(overrides: Partial<Garment> & { id: string; name: string }): Garment {
  const now = '2026-01-15T10:00:00.000Z';
  return {
    category: 'tops',
    subcategory: 'shirt',
    primaryColor: 'Blanc trencat',
    secondaryColors: [],
    pattern: 'Llisa',
    material: 'Cotó',
    style: ['Minimalista'],
    season: ['primavera', 'tardor', 'hivern'],
    occasions: ['Diari', 'Casual social'],
    formality: ['Smart casual'],
    status: 'owned',
    tags: [],
    imageUrl: 'https://example.com/item.jpg',
    wearCount: 3,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('1. Explicit prohibition blocks outfit in Phase A and cannot be recovered by Phase B weights', () => {
  const profile = createEmptyPersonalPreferencesProfile();
  const pairKey = makeCanonicalColorPairKey('Verd', 'Marró');
  profile.colors.colorPairRules.push({
    pairKey,
    colorA: 'Verd',
    colorB: 'Marró',
    state: 'explicitly_prohibited',
    level: 'explicit_prohibition',
    origin: 'manual',
    confidence: 1,
    evidenceCount: 1,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });
  profile.garmentsAndSilhouettes.preferredGarmentTypes.push({
    key: 'shirt',
    label: 'shirt',
    polarity: 'positive',
    level: 'strong_preference',
    origin: 'manual',
    weight: 1,
    confidence: 1,
    evidenceCount: 3,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });
  profile.scoringWeights = {
    personalPreferences: 0.9,
    personalColorHarmony: 0.02,
    occasionAndStyleFit: 0.02,
    silhouetteAndProportions: 0.02,
    underusedGarmentRotation: 0.02,
    proposalDiversity: 0.02,
  };

  const greenShirt = makeGarment({
    id: 'top_green',
    name: 'Camisa verda',
    category: 'tops',
    subcategory: 'shirt',
    primaryColor: 'Verd',
  });
  const brownTrousers = makeGarment({
    id: 'bot_brown',
    name: 'Pantalons marrons',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Marró',
  });
  const loafers = makeGarment({
    id: 'fw_1',
    name: 'Mocassins negres',
    category: 'footwear',
    subcategory: 'loafers',
    primaryColor: 'Negre',
  });

  const phaseA = validateOutfitMandatoryRules({
    items: [greenShirt, brownTrousers, loafers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera', 'tardor'],
    personalPreferences: profile,
  });

  assert.equal(phaseA.valid, false);
  assert.equal(phaseA.hasExplicitProhibition, true);

  const scored = scoreOutfitRecommendation({
    items: [greenShirt, brownTrousers, loafers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera', 'tardor'],
    personalPreferences: profile,
  });

  assert.equal(scored.valid, false);
  assert.equal(scored.totalScore, -999);
});

test('2. Color compatibility matrix isolates pairs: prohibiting Verd + Marró allows Verd + Blanc and Marró + Crema, unknown pairs stay neutral_unknown', () => {
  const profile = createEmptyPersonalPreferencesProfile();
  profile.colors.colorPairRules.push({
    pairKey: makeCanonicalColorPairKey('Verd', 'Marró'),
    colorA: 'Verd',
    colorB: 'Marró',
    state: 'rejected',
    level: 'strong_preference',
    origin: 'manual',
    confidence: 1,
    evidenceCount: 2,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });

  const greenTop = makeGarment({ id: 'g1', name: 'Top verd', primaryColor: 'Verd' });
  const brownBottom = makeGarment({
    id: 'g2',
    name: 'Pantaló marró',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Marró',
  });
  const whiteBottom = makeGarment({
    id: 'g3',
    name: 'Pantaló blanc',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Blanc',
  });
  const creamTop = makeGarment({ id: 'g4', name: 'Camisa crema', primaryColor: 'Crema' });
  const lilacTop = makeGarment({ id: 'g5', name: 'Camisa lila', primaryColor: 'Lila' });

  const greenBrownEval = evaluatePersonalColorCompatibility([greenTop, brownBottom], profile);
  const greenWhiteEval = evaluatePersonalColorCompatibility([greenTop, whiteBottom], profile);
  const brownCreamEval = evaluatePersonalColorCompatibility([creamTop, brownBottom], profile);
  const unknownEval = evaluatePersonalColorCompatibility([lilacTop, whiteBottom], profile);

  assert.equal(
    greenBrownEval.pairEvaluations.find((p) => p.pairKey === makeCanonicalColorPairKey('Verd', 'Marró'))
      ?.state,
    'rejected'
  );
  assert.ok(greenWhiteEval.score0to100 >= 55);
  assert.equal(greenWhiteEval.penaltyNotes.length, 0);
  assert.ok(brownCreamEval.score0to100 >= 55);
  assert.equal(brownCreamEval.penaltyNotes.length, 0);
  assert.equal(unknownEval.pairEvaluations[0]?.state, 'neutral_unknown');
});

test('3. Progressive feedback learning: 1 dislike is exploratory (never permanent ban), repeated dislikes escalate and never punish unrelated items', () => {
  let profile = createEmptyPersonalPreferencesProfile();

  const top = makeGarment({ id: 't1', name: 'Samarreta vermella', subcategory: 't_shirt', primaryColor: 'Vermell' });
  const bottom = makeGarment({
    id: 'b1',
    name: 'Texans blaus',
    category: 'bottoms',
    subcategory: 'jeans',
    primaryColor: 'Blau texà',
  });
  const shoe = makeGarment({
    id: 'f1',
    name: 'Sabatilles blanques',
    category: 'footwear',
    subcategory: 'sneakers',
    primaryColor: 'Blanc',
  });

  // First negative feedback targeting specific piece t1
  profile = applyDislikeLearningToProfile(profile, {
    reasons: ['specific_piece_avoid', 'color_clash'],
    items: [top, bottom, shoe],
    problematicGarmentIds: ['t1'],
    occasion: 'Diari',
    style: 'Casual',
  });

  const firstPieceRule = profile.garmentsAndSilhouettes.dislikedGarmentIds.find((r) => r.key === 't1');
  assert.ok(firstPieceRule);
  assert.equal(firstPieceRule.level, 'exploratory');
  assert.equal(firstPieceRule.evidenceCount, 1);
  // Unrelated items b1 and f1 must NOT be flagged in dislikedGarmentIds
  assert.equal(
    profile.garmentsAndSilhouettes.dislikedGarmentIds.some((r) => r.key === 'b1' || r.key === 'f1'),
    false
  );

  const pairRuleAfter1 = profile.colors.colorPairRules.find(
    (r) => r.pairKey === makeCanonicalColorPairKey('Vermell', 'Blau texà')
  );
  assert.ok(pairRuleAfter1);
  assert.equal(pairRuleAfter1.state, 'low_preference');
  assert.equal(pairRuleAfter1.level, 'exploratory');

  // Second negative feedback escalates progressively
  profile = applyDislikeLearningToProfile(profile, {
    reasons: ['specific_piece_avoid', 'color_clash'],
    items: [top, bottom, shoe],
    problematicGarmentIds: ['t1'],
    occasion: 'Diari',
    style: 'Casual',
  });

  const secondPieceRule = profile.garmentsAndSilhouettes.dislikedGarmentIds.find((r) => r.key === 't1');
  assert.ok(secondPieceRule);
  assert.equal(secondPieceRule.level, 'strong_preference');
  assert.equal(secondPieceRule.evidenceCount, 2);

  const pairRuleAfter2 = profile.colors.colorPairRules.find(
    (r) => r.pairKey === makeCanonicalColorPairKey('Vermell', 'Blau texà')
  );
  assert.ok(pairRuleAfter2);
  assert.equal(pairRuleAfter2.state, 'rejected');
  assert.equal(pairRuleAfter2.level, 'strong_preference');
});

test('4. Manual preference prevails over feedback learning and survives rebuild', () => {
  const profile = createEmptyPersonalPreferencesProfile();
  const blueCreamKey = makeCanonicalColorPairKey('Blau marí', 'Crema');
  profile.colors.colorPairRules.push({
    pairKey: blueCreamKey,
    colorA: 'Blau marí',
    colorB: 'Crema',
    state: 'preferred',
    level: 'strong_preference',
    origin: 'manual',
    confidence: 1,
    evidenceCount: 1,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });

  const navyTop = makeGarment({ id: 'n1', name: 'Jersei blau marí', primaryColor: 'Blau marí' });
  const creamBottom = makeGarment({
    id: 'c1',
    name: 'Pantaló crema',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Crema',
  });

  const afterDislike = applyDislikeLearningToProfile(profile, {
    reasons: ['color_clash'],
    items: [navyTop, creamBottom],
  });

  const keptManual = afterDislike.colors.colorPairRules.find((r) => r.pairKey === blueCreamKey);
  assert.ok(keptManual);
  assert.equal(keptManual.origin, 'manual');
  assert.equal(keptManual.state, 'preferred');

  const rebuilt = rebuildFeedbackRulesPreservingManual(afterDislike, [], [], [navyTop, creamBottom]);
  const stillManual = rebuilt.colors.colorPairRules.find((r) => r.pairKey === blueCreamKey);
  assert.ok(stillManual);
  assert.equal(stillManual.origin, 'manual');
  assert.equal(stillManual.state, 'preferred');
});

test('5. Phase A mandatory rules fail cleanly (navy+black non-denim, winter missing 2nd/3rd layer, sportswear at formal)', () => {
  const navyShirt = makeGarment({
    id: 'navy_s',
    name: 'Camisa blau marí',
    subcategory: 'shirt',
    primaryColor: 'Blau marí',
  });
  const blackTrousers = makeGarment({
    id: 'black_t',
    name: 'Pantalons de vestir negres',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Negre',
  });
  const loafers = makeGarment({
    id: 'loaf',
    name: 'Mocassins marrons',
    category: 'footwear',
    subcategory: 'loafers',
    primaryColor: 'Cognac',
  });

  // 5a: Navy + Black non-denim
  const navyBlackRes = scoreOutfitRecommendation({
    items: [navyShirt, blackTrousers, loafers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
  });
  assert.equal(navyBlackRes.valid, false);
  assert.equal(navyBlackRes.totalScore, -999);

  // 5b: Winter mode without 2nd layer (sweater/cardigan) or 3rd layer (coat/jacket)
  const whiteShirt = makeGarment({
    id: 'wh_s',
    name: 'Camisa blanca',
    subcategory: 'shirt',
    primaryColor: 'Blanc trencat',
    season: ['hivern'],
  });
  const greyTrousers = makeGarment({
    id: 'gr_t',
    name: 'Pantalons grisos',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Gris marengo',
    season: ['hivern'],
  });
  const winterInvalid = validateOutfitMandatoryRules({
    items: [whiteShirt, greyTrousers, loafers],
    occasion: 'Diari',
    effectiveSeasons: ['hivern'],
    winterMode: true,
    slots: { top: whiteShirt, bottom: greyTrousers },
  });
  assert.equal(winterInvalid.valid, false);

  // 5c: Sportswear at Elegant / Formal
  const hoodie = makeGarment({
    id: 'hood',
    name: 'Dessuadora esportiva',
    subcategory: 'sweatshirt',
    primaryColor: 'Gris',
    style: ['Deportivo'],
    formality: ['Esportiu'],
    occasions: ['Esport / Activitat'],
  });
  const formalFail = validateOutfitMandatoryRules({
    items: [hoodie, greyTrousers, loafers],
    occasion: 'Elegant / Formal',
    effectiveSeasons: ['tardor'],
  });
  assert.equal(formalFail.valid, false);
});

test('6 & 7. Rotation separation (wearCount vs generator appearances) & smart rotation priority without forcing invalid garments', () => {
  const highWearNeverShown = makeGarment({
    id: 'high_wear_unshown',
    name: 'Camisa crema molt posada',
    primaryColor: 'Crema',
    wearCount: 15,
  });
  const lowWearOftenShown = makeGarment({
    id: 'low_wear_overexposed',
    name: 'Camisa blanca sobreexposada',
    primaryColor: 'Blanc trencat',
    wearCount: 0,
  });
  const prohibitedUnshown = makeGarment({
    id: 'prohibited_unshown',
    name: 'Camisa prohibida mai mostrada',
    primaryColor: 'Groc',
    wearCount: 0,
  });

  let stats: Record<string, GarmentRotationStats> = {};
  for (let i = 0; i < 9; i++) {
    stats = updateRotationStatsOnGenerated(
      stats,
      ['high_wear_unshown', 'low_wear_overexposed'],
      [{ topId: 'low_wear_overexposed' }],
      []
    );
  }

  assert.equal(stats['low_wear_overexposed'].appearancesInProposals, 9);
  assert.equal(stats['high_wear_unshown'].appearancesInProposals, 0);
  assert.equal(stats['high_wear_unshown'].eligibleNotSelectedCount, 9);

  const pUnshown = getGarmentRotationPriority0to100(highWearNeverShown, stats);
  const pExposed = getGarmentRotationPriority0to100(lowWearOftenShown, stats);
  assert.ok(pUnshown > pExposed);

  // Never force explicitly prohibited garment despite high rotation priority
  const profile = createEmptyPersonalPreferencesProfile();
  profile.garmentsAndSilhouettes.dislikedGarmentIds.push({
    key: 'prohibited_unshown',
    label: 'Camisa prohibida mai mostrada',
    polarity: 'negative',
    level: 'explicit_prohibition',
    origin: 'manual',
    weight: 1,
    confidence: 1,
    evidenceCount: 1,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });
  const trousers = makeGarment({
    id: 'bot_ok',
    name: 'Pantalons beix',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Beix',
  });
  const forcedCheck = validateOutfitMandatoryRules({
    items: [prohibitedUnshown, trousers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    personalPreferences: profile,
  });
  assert.equal(forcedCheck.valid, false);
});

test('8 & 9. Multi-axis semantic deduplication prevents near-identical looks and quality cutoff prevents padding to 10', () => {
  const top1 = makeGarment({ id: 't1', name: 'Camisa blanca', primaryColor: 'Blanc trencat' });
  const top2 = makeGarment({ id: 't2', name: 'Camisa blava', primaryColor: 'Blau cel' });
  const bot1 = makeGarment({
    id: 'b1',
    name: 'Pantaló crema',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Crema',
  });
  const shoe1 = makeGarment({
    id: 's1',
    name: 'Mocassins camel',
    category: 'footwear',
    subcategory: 'loafers',
    primaryColor: 'Camel',
  });
  const bag1 = makeGarment({
    id: 'bg1',
    name: 'Bossa marró',
    category: 'bags',
    subcategory: 'handbag',
    primaryColor: 'Cognac',
  });
  const bag2 = makeGarment({
    id: 'bg2',
    name: 'Bossa crema',
    category: 'bags',
    subcategory: 'tote_bag',
    primaryColor: 'Crema',
  });

  const p1 = buildOutfitSimilarityProfile(
    { topId: 't1', bottomId: 'b1', footwearId: 's1', bagId: 'bg1', style: 'Minimalista' },
    [top1, bot1, shoe1, bag1]
  );
  const p2 = buildOutfitSimilarityProfile(
    { topId: 't1', bottomId: 'b1', footwearId: 's1', bagId: 'bg2', style: 'Minimalista' },
    [top1, bot1, shoe1, bag2]
  );
  const p3 = buildOutfitSimilarityProfile(
    { topId: 't2', bottomId: 'b1', footwearId: 's1', bagId: 'bg1', style: 'Minimalista' },
    [top2, bot1, shoe1, bag1]
  );

  const sim12 = computeOutfitSemanticSimilarity(p1, p2);
  assert.equal(sim12.tooSimilar, true);

  const ranked = rankAndSelectCoherentOutfits({
    candidates: [
      {
        outfit: {
          title: 'Look A',
          topId: 't1',
          bottomId: 'b1',
          footwearId: 's1',
          bagId: 'bg1',
          style: 'Minimalista',
          occasion: 'Diari',
        },
        items: [top1, bot1, shoe1, bag1],
      },
      {
        outfit: {
          title: 'Look A variant bossa',
          topId: 't1',
          bottomId: 'b1',
          footwearId: 's1',
          bagId: 'bg2',
          style: 'Minimalista',
          occasion: 'Diari',
        },
        items: [top1, bot1, shoe1, bag2],
      },
      {
        outfit: {
          title: 'Look B camisa blava',
          topId: 't2',
          bottomId: 'b1',
          footwearId: 's1',
          bagId: 'bg1',
          style: 'Minimalista',
          occasion: 'Diari',
        },
        items: [top2, bot1, shoe1, bag1],
      },
    ],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    qualityThreshold: DEFAULT_QUALITY_THRESHOLD,
    count: 10,
  });

  // Deduplicated Look A variant + no artificial padding to 10 -> at most 2 distinct looks
  assert.ok(ranked.selected.length <= 2);
  assert.ok(ranked.selected.length >= 1);
  assert.equal(p3.coreIds.includes('t2'), true);
});

test('10. Coverage diagnostics categorizes neverAppeared, overExposed, noValidCombos, rejected & realLifeUnderworn accurately', () => {
  const gNever = makeGarment({ id: 'g_never', name: 'Pantaló verd', category: 'bottoms', primaryColor: 'Verd', wearCount: 0 });
  const gOver = makeGarment({ id: 'g_over', name: 'Camisa blanca', primaryColor: 'Blanc', wearCount: 12 });
  const gNoCombo = makeGarment({ id: 'g_nocombo', name: 'Jaqueta festa', category: 'outerwear', primaryColor: 'Fúcsia', wearCount: 1 });
  const gDisliked = makeGarment({ id: 'g_disliked', name: 'Samarreta taronja', primaryColor: 'Taronja', wearCount: 4 });

  const stats: Record<string, GarmentRotationStats> = {
    g_over: {
      garmentId: 'g_over',
      appearancesInProposals: 10,
      openProposalsCount: 1,
      positiveRatings: 3,
      negativeRatings: 0,
      eligibleNotSelectedCount: 0,
      savedOutfitsCount: 2,
      lastUpdatedAt: '2026-01-15T10:00:00.000Z',
    },
    g_disliked: {
      garmentId: 'g_disliked',
      appearancesInProposals: 3,
      openProposalsCount: 0,
      positiveRatings: 0,
      negativeRatings: 3,
      eligibleNotSelectedCount: 0,
      savedOutfitsCount: 0,
      lastUpdatedAt: '2026-01-15T10:00:00.000Z',
    },
  };

  const validCombosCountByGarmentId = new Map<string, number>([
    ['g_never', 4],
    ['g_over', 8],
    ['g_nocombo', 0],
    ['g_disliked', 2],
  ]);

  const diag = computeWardrobeCoverageDiagnostics({
    ownedGarments: [gNever, gOver, gNoCombo, gDisliked],
    eligibleGarments: [gNever, gOver, gNoCombo, gDisliked],
    rotationStats: stats,
    validCombosCountByGarmentId,
  });

  assert.deepEqual(diag.neverAppearedIds, ['g_never']);
  assert.deepEqual(diag.overExposedIds, ['g_over']);
  assert.deepEqual(diag.noValidCombosIds, ['g_nocombo']);
  assert.deepEqual(diag.inRejectedOutfitsIds, ['g_disliked']);
  assert.deepEqual(diag.realLifeUnderwornIds.sort(), ['g_never', 'g_nocombo']);
});

test('11. Zero preference fabrication: untouched legacy seed defaults (including Negre) do not create manual preferences', () => {
  const untouchedDefaults: StylePreferences = {
    predominantStyle: 'Minimalista',
    favoriteColors: ['Blanc trencat', 'Beix', 'Sorra', 'Gris pedra', 'Negre', 'Camel'],
    avoidedColors: [],
    preferredGarments: [],
    preferredSilhouettes: ['Tall recte', 'Línies netes'],
    preferredSeasons: ['primavera', 'tardor'],
    budgetLevel: 'Mitjà',
    favoriteStores: [],
    clothingSize: 'M',
    shoeSize: '39',
    footwearPrefs: '',
    bagAndAccessoryPrefs: '',
  };

  const autoSynced = syncManualStylePreferencesIntoProfile(untouchedDefaults, null, {
    isExplicitUserSave: false,
  });

  assert.equal(autoSynced.colors.preferredColors.length, 0);
  assert.equal(autoSynced.styleAndOccasion.preferredStyles.length, 0);
  assert.equal(autoSynced.garmentsAndSilhouettes.preferredSilhouettes.length, 0);

  // Explicit user save DOES persist chosen colors
  const explicitSave = syncManualStylePreferencesIntoProfile(
    { ...untouchedDefaults, favoriteColors: ['Blau marí', 'Crema'] },
    null,
    { isExplicitUserSave: true }
  );
  assert.equal(explicitSave.colors.preferredColors.length, 2);
  assert.ok(explicitSave.colors.preferredColors.every((r) => r.origin === 'manual'));
});

test('12. Deterministic buildCoherentOutfits generates valid winter 3-layer outfits and explores non-black palettes fairly', () => {
  const winterWardrobe: Garment[] = [
    makeGarment({
      id: 'w_t1',
      name: 'Camisa blanca cotó',
      category: 'tops',
      subcategory: 'shirt',
      primaryColor: 'Blanc trencat',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
    makeGarment({
      id: 'w_t2',
      name: 'Samarreta crema',
      category: 'tops',
      subcategory: 't_shirt',
      primaryColor: 'Crema',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
    makeGarment({
      id: 'w_mid1',
      name: 'Jersei camel llana',
      category: 'tops',
      subcategory: 'sweater',
      primaryColor: 'Camel',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
    makeGarment({
      id: 'w_mid2',
      name: 'Càrdigan verd oliva',
      category: 'tops',
      subcategory: 'cardigan',
      primaryColor: 'Verd oliva',
      season: ['hivern'],
      style: ['Casual'],
    }),
    makeGarment({
      id: 'w_ow1',
      name: 'Abric negre llarg',
      category: 'outerwear',
      subcategory: 'coat',
      primaryColor: 'Negre',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
    makeGarment({
      id: 'w_ow2',
      name: 'Jaqueta camel',
      category: 'outerwear',
      subcategory: 'jacket',
      primaryColor: 'Camel',
      season: ['hivern'],
      style: ['Casual'],
    }),
    makeGarment({
      id: 'w_b1',
      name: 'Texans blaus rectes',
      category: 'bottoms',
      subcategory: 'jeans',
      primaryColor: 'Blau texà',
      season: ['hivern'],
      style: ['Minimalista', 'Casual'],
    }),
    makeGarment({
      id: 'w_b2',
      name: 'Pantalons gris clar',
      category: 'bottoms',
      subcategory: 'trousers',
      primaryColor: 'Gris clar',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
    makeGarment({
      id: 'w_fw1',
      name: 'Botins negres',
      category: 'footwear',
      subcategory: 'ankle_boots',
      primaryColor: 'Negre',
      season: ['hivern'],
      style: ['Minimalista'],
    }),
  ];

  const res = buildCoherentOutfits({
    ownedItems: winterWardrobe,
    occasion: 'Diari',
    effectiveSeasons: ['hivern'],
    selectedColors: [],
    count: 6,
    includeDiagnostics: true,
  });

  assert.ok(res.outfits.length >= 2);
  for (const o of res.outfits) {
    assert.ok(o.topId, 'Winter outfit must include 1st layer top');
    assert.ok(o.midLayerId, 'Winter outfit must include 2nd layer sweater/cardigan');
    assert.ok(o.outerwearId, 'Winter outfit must include 3rd layer jacket/coat');
    assert.ok(o.trace, 'Diagnostic trace attached when includeDiagnostics is true');
  }
  assert.ok(res.coverageDiagnostics, 'Coverage diagnostics attached when includeDiagnostics is true');
});

test('13. Contextual layering allows flexible combinations, multi-role cardigan/blazer, socks over tights, and blocks sweater as 1st layer', () => {
  const tee = makeGarment({ id: 'l_tee', name: 'Samarreta blanca', category: 'tops', subcategory: 't_shirt', primaryColor: 'Blanc' });
  const shirt = makeGarment({ id: 'l_shirt', name: 'Camisa blau cel', category: 'tops', subcategory: 'shirt', primaryColor: 'Blau cel' });
  const fineSweater = makeGarment({
    id: 'l_fine_sw',
    name: 'Jersei fi camel',
    category: 'tops',
    subcategory: 'sweater',
    primaryColor: 'Camel',
    objectiveTraits: { garmentWeight: 'light', volumeProportion: 'slim', structureLevel: 'unstructured' },
  });
  const sweatshirt = makeGarment({ id: 'l_hood', name: 'Dessuadora gris', category: 'tops', subcategory: 'sweatshirt', primaryColor: 'Gris clar' });
  const cardigan = makeGarment({ id: 'l_card', name: 'Càrdigan crema', category: 'tops', subcategory: 'cardigan', primaryColor: 'Crema' });
  const blazer = makeGarment({ id: 'l_blaz', name: 'Americana camel', category: 'outerwear', subcategory: 'blazer', primaryColor: 'Camel' });
  const coat = makeGarment({ id: 'l_coat', name: 'Abric camel llana', category: 'outerwear', subcategory: 'coat', primaryColor: 'Camel' });
  const skirt = makeGarment({ id: 'l_skirt', name: 'Faldilla midi negra', category: 'bottoms', subcategory: 'skirt', primaryColor: 'Negre' });
  const tights = makeGarment({ id: 'l_tights', name: 'Mitges negres', category: 'accessories', subcategory: 'tights', primaryColor: 'Negre', pattern: 'Llisa' });
  const socks = makeGarment({ id: 'l_socks', name: 'Mitjons blancs', category: 'accessories', subcategory: 'socks', primaryColor: 'Blanc', pattern: 'Llisa' });
  const boots = makeGarment({ id: 'l_boots', name: 'Botins negres', category: 'footwear', subcategory: 'ankle_boots', primaryColor: 'Negre' });
  const sandals = makeGarment({ id: 'l_sandals', name: 'Sandàlies camel', category: 'footwear', subcategory: 'sandals', primaryColor: 'Camel', season: ['estiu'] });

  // Valid flexible combinations
  assert.equal(validateContextualLayering({ top: tee, midLayer: fineSweater }, [tee, fineSweater], false).valid, true);
  assert.equal(validateContextualLayering({ top: tee, midLayer: sweatshirt }, [tee, sweatshirt], false).valid, true);
  assert.equal(
    validateContextualLayering({ top: shirt, midLayer: fineSweater, outerwear: cardigan }, [shirt, fineSweater, cardigan], true).valid,
    true
  );
  assert.equal(
    validateContextualLayering({ top: tee, midLayer: fineSweater, outerwear: blazer }, [tee, fineSweater, blazer], true).valid,
    true
  );
  assert.equal(
    validateContextualLayering({ top: shirt, midLayer: cardigan, outerwear: coat }, [shirt, cardigan, coat], true).valid,
    true
  );

  // Sweater / sweatshirt / cardigan MUST NEVER be 1st layer
  assert.equal(isWinterFirstLayerGarment(fineSweater), false);
  assert.equal(isWinterFirstLayerGarment(sweatshirt), false);
  assert.equal(isWinterFirstLayerGarment(cardigan), false);
  assert.equal(
    validateContextualLayering({ top: fineSweater, midLayer: cardigan, outerwear: coat }, [fineSweater, cardigan, coat], true).valid,
    false
  );
  assert.equal(
    validateContextualLayering({ top: sweatshirt }, [sweatshirt], false).valid,
    false
  );

  // Socks over tights allowed with skirt + ankle boots, blocked with sandals
  assert.equal(canWearSocksWithOutfit(socks, [skirt, tights, boots]), true);
  assert.equal(canWearSocksWithOutfit(socks, [skirt, tights, sandals]), false);

  // sanitizeOutfitAccessoryTights keeps socks while preserving/ensuring tights in tardor/hivern
  const sanitized = sanitizeOutfitAccessoryTights(
    { topId: tee.id, bottomId: skirt.id, footwearId: boots.id, accessoryIds: [socks.id] },
    [tee, skirt, boots, socks, tights],
    ['hivern']
  );
  assert.ok(sanitized.accessoryIds?.includes(socks.id));
  assert.ok(sanitized.accessoryIds?.includes(tights.id));
});

test('14. validateAnchorGarmentsCompatibility catches conflicts in Catalan and buildCoherentOutfits keeps all anchors', () => {
  const dress = makeGarment({ id: 'a_dress', name: 'Vestit midi verd', category: 'one_piece', subcategory: 'dress', primaryColor: 'Verd', season: ['primavera'] });
  const trousers = makeGarment({ id: 'a_pants', name: 'Pantalons negres', category: 'bottoms', subcategory: 'trousers', primaryColor: 'Negre', season: ['primavera'] });
  const navyShirt = makeGarment({ id: 'a_navy', name: 'Camisa blau marí', category: 'tops', subcategory: 'shirt', primaryColor: 'Blau marí', season: ['primavera'] });
  const whiteTee = makeGarment({ id: 'a_tee', name: 'Samarreta blanca', category: 'tops', subcategory: 't_shirt', primaryColor: 'Blanc trencat', season: ['primavera'] });
  const tights = makeGarment({ id: 'a_tights', name: 'Mitges negres', category: 'accessories', subcategory: 'tights', primaryColor: 'Negre', season: ['hivern'] });
  const loafers = makeGarment({ id: 'a_loaf', name: 'Mocassins camel', category: 'footwear', subcategory: 'loafers', primaryColor: 'Camel', season: ['primavera'] });
  const bag = makeGarment({ id: 'a_bag', name: 'Bossa crema', category: 'bags', subcategory: 'handbag', primaryColor: 'Crema', season: ['primavera'] });

  // Conflicting anchors: dress + trousers
  const dressPantsCheck = validateAnchorGarmentsCompatibility([dress, trousers], {
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
  });
  assert.equal(dressPantsCheck.valid, false);
  assert.ok(dressPantsCheck.errorsCa.some((e) => e.toLowerCase().includes('vestit')));

  // Conflicting anchors: navy + black non-denim
  const navyBlackCheck = validateAnchorGarmentsCompatibility([navyShirt, trousers], {
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
  });
  assert.equal(navyBlackCheck.valid, false);
  assert.ok(navyBlackCheck.reasonCodes.includes('rule_e_navy_black'));

  // Conflicting anchors: trousers + tights
  const pantsTightsCheck = validateAnchorGarmentsCompatibility([trousers, tights], {
    occasion: 'Diari',
    effectiveSeasons: ['hivern'],
  });
  assert.equal(pantsTightsCheck.valid, false);
  assert.ok(pantsTightsCheck.reasonCodes.includes('rule_e_pants_tights'));

  // Valid anchor combo builds outfits that ALWAYS include the anchored garments
  const anchorRes = buildCoherentOutfits({
    ownedItems: [dress, trousers, whiteTee, loafers, bag],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    anchorGarmentIds: ['a_pants'],
    count: 5,
  });
  assert.ok(anchorRes.outfits.length >= 1);
  for (const o of anchorRes.outfits) {
    assert.equal(o.bottomId, 'a_pants');
  }

  // Honest insufficient diagnostic when wardrobe lacks compatible partners for anchor
  const lonelyCheck = buildCoherentOutfits({
    ownedItems: [navyShirt],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    anchorGarmentIds: ['a_navy'],
    count: 5,
  });
  assert.equal(lonelyCheck.outfits.length, 0);
  assert.ok(lonelyCheck.insufficientReasonCa && lonelyCheck.insufficientReasonCa.length > 0);
});

test('15. 6-tier hierarchy: per-garment exception overrides compatibility matrix prohibition, never Rules A-E, and unknown stays neutral 0', () => {
  let profile = createEmptyPersonalPreferencesProfile();
  (profile.compatibilityMatrix ??= []).push({
    id: 'rule_sweatshirt_trousers',
    categoryA: 'sweatshirt',
    categoryB: 'trousers',
    pairKey: makeCompatibilityPairKey('sweatshirt', 'trousers'),
    state: 'prohibited',
    origin: 'manual',
    updatedAt: '2026-01-15T10:00:00.000Z',
  });

  // Unknown rating stays strictly neutral (scoreDelta 0, not prohibited)
  profile = applyManualRatingToProfile(profile, 'style', 'bohemi', 'Bohemi', 'unknown');
  const unknownGarment = makeGarment({
    id: 'u1',
    name: 'Blusa bohèmia',
    category: 'tops',
    subcategory: 'blouse',
    style: ['Bohemio'],
  });
  const unknownEval = evaluateGarmentCompatibilityMatrix([unknownGarment], profile);
  assert.equal(unknownEval.hasExplicitProhibition, false);
  assert.equal(unknownEval.scoreDelta, 0);

  const sweatshirt = makeGarment({
    id: 'sw1',
    name: 'Dessuadora crema',
    category: 'tops',
    subcategory: 'sweatshirt',
    primaryColor: 'Crema',
    formality: ['Informal'],
  });
  const trousers = makeGarment({
    id: 'tr1',
    name: 'Pantalons de vestir negres',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Negre',
    formality: ['Informal', 'Smart casual'],
  });
  const tee = makeGarment({
    id: 'te1',
    name: 'Samarreta blanca',
    category: 'tops',
    subcategory: 't_shirt',
    primaryColor: 'Blanc trencat',
    formality: ['Informal'],
  });
  const sneakers = makeGarment({
    id: 'sn1',
    name: 'Sabatilles blanques',
    category: 'footwear',
    subcategory: 'sneakers',
    primaryColor: 'Blanc',
    formality: ['Informal'],
  });

  // Without per-garment exception, matrix 'prohibited' blocks sweatshirt + trousers
  const blockedByMatrix = validateOutfitMandatoryRules({
    items: [tee, sweatshirt, trousers, sneakers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    personalPreferences: profile,
    slots: { top: tee, midLayer: sweatshirt, bottom: trousers },
  });
  assert.equal(blockedByMatrix.valid, false);
  assert.equal(blockedByMatrix.hasExplicitProhibition, true);

  // With per-garment exception (`allowDespiteGeneralRule`), Tier 3 overrides Tier 2/4 matrix rule
  const sweatshirtWithException = {
    ...sweatshirt,
    garmentCompatibility: { allowDespiteGeneralRule: true },
  };
  const rescuedByException = validateOutfitMandatoryRules({
    items: [tee, sweatshirtWithException, trousers, sneakers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    personalPreferences: profile,
    slots: { top: tee, midLayer: sweatshirtWithException, bottom: trousers },
  });
  assert.equal(rescuedByException.valid, true);

  // Per-garment exception MUST NOT override Tier 1 mandatory rules (e.g. Navy + Black non-denim)
  const navyTrousersWithException = makeGarment({
    id: 'tr_navy',
    name: 'Pantalons blau marí',
    category: 'bottoms',
    subcategory: 'trousers',
    primaryColor: 'Blau marí',
    garmentCompatibility: { allowDespiteGeneralRule: true },
  });
  const blackTeeWithException = makeGarment({
    id: 'te_black',
    name: 'Samarreta negra',
    category: 'tops',
    subcategory: 't_shirt',
    primaryColor: 'Negre',
    garmentCompatibility: { allowDespiteGeneralRule: true },
  });
  const ruleEBypassAttempt = validateOutfitMandatoryRules({
    items: [blackTeeWithException, navyTrousersWithException, sneakers],
    occasion: 'Diari',
    effectiveSeasons: ['primavera'],
    personalPreferences: profile,
  });
  assert.equal(ruleEBypassAttempt.valid, false);
  assert.ok(ruleEBypassAttempt.failedRules.includes('rule_e_navy_black_conflict'));
});

test('16. detectCompatibilityRuleContradictions detects matrix vs starred partner and internal conflicts', () => {
  const profile = createEmptyPersonalPreferencesProfile();
  (profile.compatibilityMatrix ??= []).push({
    id: 'r1',
    categoryA: 'sneakers',
    categoryB: 'trousers',
    pairKey: makeCompatibilityPairKey('sneakers', 'trousers'),
    state: 'prohibited',
    origin: 'manual',
    updatedAt: '2026-01-15T10:00:00.000Z',
  });
  profile.styleAndOccasion.preferredStyles.push({
    key: 'minimalista',
    label: 'Minimalista',
    polarity: 'positive',
    level: 'strong_preference',
    origin: 'manual',
    weight: 0.9,
    confidence: 1,
    evidenceCount: 1,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });
  profile.styleAndOccasion.avoidedStyles.push({
    key: 'minimalista',
    label: 'Minimalista',
    polarity: 'negative',
    level: 'strong_preference',
    origin: 'manual',
    weight: 0.9,
    confidence: 1,
    evidenceCount: 1,
    updatedAt: '2026-01-15T10:00:00.000Z',
  });

  const sneakers = makeGarment({
    id: 'c_sn',
    name: 'Sabatilles blanques',
    category: 'footwear',
    subcategory: 'sneakers',
    garmentCompatibility: {
      preferredPartnerIds: ['c_tr'],
      avoidedPartnerIds: ['c_tr'],
    },
  });
  const trousers = makeGarment({
    id: 'c_tr',
    name: 'Pantalons de vestir camel',
    category: 'bottoms',
    subcategory: 'trousers',
  });

  const contradictions = detectCompatibilityRuleContradictions(profile, [sneakers, trousers]);
  assert.ok(contradictions.some((c) => c.id.startsWith('matrix_vs_star_')));
  assert.ok(contradictions.some((c) => c.id.startsWith('garment_overlap_')));
  assert.ok(contradictions.some((c) => c.id.startsWith('style_conflict_')));
});

test('17. All 18 COLOR_SWATCH_PRESETS round-trip cleanly via getManualPreferenceRating and neutral/balanced color preferences evaluate accurately', () => {
  const scales = ['love', 'like', 'neutral', 'dislike', 'never', 'unknown'] as const;
  for (const sw of COLOR_SWATCH_PRESETS) {
    for (const sc of scales) {
      let profile = createEmptyPersonalPreferencesProfile();
      profile = applyManualRatingToProfile(profile, 'color', sw.key, sw.labelCa, sc);
      const resolved = getManualPreferenceRating(profile, 'color', sw.key, sw.labelCa);
      assert.equal(resolved, sc, `Color swatch ${sw.key} (${sw.labelCa}) failed round-trip for ${sc}`);
    }
  }

  // Legacy label-based rating for multi-word swatch ("Verd bosc / Sàlvia") resolves and cleans cleanly on re-rate
  let legacyRated = createEmptyPersonalPreferencesProfile();
  legacyRated = applyManualRatingToProfile(legacyRated, 'color', 'Verd bosc / Sàlvia', 'Verd bosc / Sàlvia', 'love');
  assert.equal(getManualPreferenceRating(legacyRated, 'color', 'verd', 'Verd bosc / Sàlvia'), 'love');
  legacyRated = applyManualRatingToProfile(legacyRated, 'color', 'verd', 'Verd bosc / Sàlvia', 'dislike');
  assert.equal(getManualPreferenceRating(legacyRated, 'color', 'verd', 'Verd bosc / Sàlvia'), 'dislike');
  assert.equal(
    legacyRated.colors.preferredColors.some((r) => r.label === 'Verd bosc / Sàlvia'),
    false
  );

  // Neutral temperature preference and balanced multicolor preference award alignment bonuses
  const neutralProfile = createEmptyPersonalPreferencesProfile();
  neutralProfile.colors.temperaturePref = 'neutral';
  neutralProfile.colors.monochromeVsMulticolor = 'balanced';
  const neutralItems = [
    makeGarment({ id: 'n1', name: 'Camisa blanca', primaryColor: 'Blanc' }),
    makeGarment({ id: 'n2', name: 'Pantalons gris clar', category: 'bottoms', primaryColor: 'Gris clar' }),
    makeGarment({ id: 'n3', name: 'Abric negre', category: 'outerwear', primaryColor: 'Negre' }),
  ];
  const neutralEval = evaluatePersonalColorCompatibility(neutralItems, neutralProfile);
  assert.ok(neutralEval.appliedNotes.some((n) => n.includes('Neutres dominants')));
  assert.ok(neutralEval.appliedNotes.some((n) => n.includes('2-3 tons')));
});

test('18. deriveLegacyStylePreferencesFromProfile keeps legacy mirror synced from PersonalPreferencesProfile while preserving practical settings', () => {
  let profile = createEmptyPersonalPreferencesProfile();
  profile.customStyles = ['Scandi'];
  profile = applyManualRatingToProfile(profile, 'style', 'Minimalista', 'Minimalista', 'love');
  profile = applyManualRatingToProfile(profile, 'style', 'Scandi', 'Scandi', 'like');
  profile = applyManualRatingToProfile(profile, 'color', 'beix', 'Beix / Sorra', 'love');
  profile = applyManualRatingToProfile(profile, 'color', 'negre', 'Negre', 'never');
  profile = applyManualRatingToProfile(profile, 'silhouette', 'straight', 'Recta', 'love');
  profile = applyManualRatingToProfile(profile, 'garment_type', 'blazer', 'Americanes / Blazers', 'love');

  const practicalBase: StylePreferences = {
    predominantStyle: 'Stale Old Style',
    exploreStyles: ['Stale Explore'],
    customStyles: [],
    favoriteColors: ['Negre'],
    avoidedColors: [],
    preferredGarments: [],
    preferredSilhouettes: [],
    preferredSeasons: ['primavera', 'tardor'],
    budgetLevel: 'Mitjà',
    favoriteStores: ['COS', 'Massimo Dutti'],
    clothingSize: 'S',
    shoeSize: '38',
    footwearPrefs: 'Mocassins',
    bagAndAccessoryPrefs: 'Pell negra',
  };

  const derived = deriveLegacyStylePreferencesFromProfile(profile, practicalBase);
  assert.equal(derived.predominantStyle, 'Minimalista');
  assert.deepEqual(derived.exploreStyles, ['Scandi']);
  assert.deepEqual(derived.customStyles, ['Scandi']);
  assert.deepEqual(derived.favoriteColors, ['Beix / Sorra']);
  assert.deepEqual(derived.avoidedColors, ['Negre']);
  assert.deepEqual(derived.preferredSilhouettes, ['Recta']);
  assert.deepEqual(derived.preferredGarments, ['Americanes / Blazers']);
  assert.deepEqual(derived.favoriteStores, ['COS', 'Massimo Dutti']);
  assert.equal(derived.clothingSize, 'S');
  assert.equal(derived.shoeSize, '38');
  assert.equal(derived.footwearPrefs, 'Mocassins');
});

test('19. Quiz ratings round-trip across style (canonical/Catalan fallback), silhouette, fabric, garment_type, combo, moodboard, and scale overwrites', () => {
  const scales: Array<'love' | 'like' | 'neutral' | 'dislike' | 'never' | 'unknown'> = [
    'love',
    'like',
    'neutral',
    'dislike',
    'never',
    'unknown',
  ];

  // Style ratings resolve cleanly using canonicalStyle + labelCa fallback
  for (const styleOpt of VISUAL_STYLE_TAXONOMY) {
    let profile = createEmptyPersonalPreferencesProfile();
    profile.customStyles = ['Scandi'];
    for (const sc of scales) {
      profile = applyManualRatingToProfile(
        profile,
        'style',
        styleOpt.canonicalStyle,
        styleOpt.labelCa,
        sc
      );
      assert.equal(
        getManualPreferenceRating(profile, 'style', styleOpt.canonicalStyle, styleOpt.labelCa),
        sc
      );
    }
    assert.deepEqual(profile.customStyles, ['Scandi']);
  }

  // Pre-existing Catalan key resolves on quiz card via fallbackRawKey
  let catKeyProfile = createEmptyPersonalPreferencesProfile();
  catKeyProfile = applyManualRatingToProfile(catKeyProfile, 'style', 'Clàssic', 'Clàssic', 'love');
  assert.equal(getManualPreferenceRating(catKeyProfile, 'style', 'Clásico', 'Clàssic'), 'love');

  // Other quiz domains: silhouette, fabric, garment_type, combo, moodboard
  let quizProfile = createEmptyPersonalPreferencesProfile();
  quizProfile = applyManualRatingToProfile(quizProfile, 'silhouette', 'straight', 'Recta', 'like');
  quizProfile = applyManualRatingToProfile(quizProfile, 'fabric', 'linen', 'Lli', 'neutral');
  quizProfile = applyManualRatingToProfile(
    quizProfile,
    'garment_type',
    'blazer',
    'Americanes / Blazers',
    'love'
  );
  quizProfile = applyManualRatingToProfile(
    quizProfile,
    'combo',
    'shirt_sweater',
    'Camisa + jersei',
    'dislike'
  );
  quizProfile = applyManualRatingToProfile(
    quizProfile,
    'moodboard',
    'capsule_paris_minimal',
    'Càpsula arquitectònica i neutres càlids',
    'love'
  );

  assert.equal(getManualPreferenceRating(quizProfile, 'silhouette', 'straight', 'Recta'), 'like');
  assert.equal(getManualPreferenceRating(quizProfile, 'fabric', 'linen', 'Lli'), 'neutral');
  assert.equal(
    getManualPreferenceRating(quizProfile, 'garment_type', 'blazer', 'Americanes / Blazers'),
    'love'
  );
  assert.equal(
    getManualPreferenceRating(quizProfile, 'combo', 'shirt_sweater', 'Camisa + jersei'),
    'dislike'
  );
  assert.equal(
    getManualPreferenceRating(
      quizProfile,
      'moodboard',
      'capsule_paris_minimal',
      'Càpsula arquitectònica i neutres càlids'
    ),
    'love'
  );
  assert.ok(quizProfile.quizState?.moodboardIds.includes('capsule_paris_minimal'));

  // Changing moodboard to 'never' removes it from moodboardIds
  quizProfile = applyManualRatingToProfile(
    quizProfile,
    'moodboard',
    'capsule_paris_minimal',
    'Càpsula arquitectònica i neutres càlids',
    'never'
  );
  assert.equal(
    getManualPreferenceRating(
      quizProfile,
      'moodboard',
      'capsule_paris_minimal',
      'Càpsula arquitectònica i neutres càlids'
    ),
    'never'
  );
  assert.equal(quizProfile.quizState?.moodboardIds.includes('capsule_paris_minimal'), false);
});

test('20. filterSavedOutfits filters by feedback, multi-select occasions, seasons, styles (canonical & custom), color palettes, and garments', () => {
  const garments: Garment[] = [
    makeGarment({
      id: 'g_shirt_white',
      name: 'Camisa blanca',
      category: 'tops',
      subcategory: 'shirt',
      primaryColor: 'Blanc',
      style: ['Minimalista'],
      season: ['primavera', 'tardor'],
      occasions: ['Elegant / Formal'],
    }),
    makeGarment({
      id: 'g_trousers_camel',
      name: 'Pantalons camel',
      category: 'bottoms',
      subcategory: 'trousers',
      primaryColor: 'Camel',
      style: ['Clásico'],
      season: ['tardor', 'hivern'],
      occasions: ['Elegant / Formal'],
    }),
    makeGarment({
      id: 'g_dress_linen',
      name: 'Vestit lli oliva',
      category: 'one_piece',
      subcategory: 'dress',
      primaryColor: 'Verd oliva',
      style: ['Bohemio', 'Scandi'],
      season: ['estiu'],
      occasions: ['Casual social'],
    }),
    makeGarment({
      id: 'g_sandals_tan',
      name: 'Sandàlies cuir',
      category: 'footwear',
      subcategory: 'sandals',
      primaryColor: 'Marró',
      style: ['Bohemio'],
      season: ['estiu'],
      occasions: ['Casual social'],
    }),
    makeGarment({
      id: 'g_loafers_black',
      name: 'Mocassins negres',
      category: 'footwear',
      subcategory: 'loafers',
      primaryColor: 'Negre',
      style: ['Clásico'],
      season: ['atemporal'],
      occasions: ['Elegant / Formal', 'Diari'],
    }),
  ];

  const savedOutfits = [
    {
      id: 'o_office',
      name: 'Look oficina neutre',
      topId: 'g_shirt_white',
      bottomId: 'g_trousers_camel',
      footwearId: 'g_loafers_black',
      season: ['tardor', 'hivern'],
      style: 'Minimalista',
      occasion: 'Elegant / Formal',
      feedback: 'love' as const,
      favorite: true,
    },
    {
      id: 'o_summer',
      name: 'Vestit estiu oliva',
      onePieceId: 'g_dress_linen',
      footwearId: 'g_sandals_tan',
      season: ['estiu'],
      style: 'Scandi',
      occasion: 'Casual social',
      feedback: 'like' as const,
      favorite: false,
    },
    {
      id: 'o_allseason',
      name: 'Look atemporal',
      topId: 'g_shirt_white',
      footwearId: 'g_loafers_black',
      season: ['atemporal'],
      style: 'Clásico',
      occasion: 'Diari',
      feedback: 'dislike' as const,
      favorite: false,
    },
  ];

  // Multi-select occasions
  const occRes = filterSavedOutfits(savedOutfits, garments, {
    selectedOccasions: ['Elegant / Formal', 'Diari'],
  });
  assert.deepEqual(
    occRes.map((o) => o.id),
    ['o_office', 'o_allseason']
  );

  // Seasons filter preserves 'atemporal' outfits and matches 'estiu'
  const seasonRes = filterSavedOutfits(savedOutfits, garments, {
    selectedSeasons: ['estiu'],
  });
  assert.deepEqual(
    seasonRes.map((o) => o.id),
    ['o_summer', 'o_allseason']
  );

  // Selecting all 4 seasons acts as atemporal (matches all)
  const allFourSeasons = filterSavedOutfits(savedOutfits, garments, {
    selectedSeasons: ['primavera', 'estiu', 'tardor', 'hivern'],
  });
  assert.equal(allFourSeasons.length, 3);

  // Styles filter matches canonical and custom styles
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, { selectedStyles: ['Scandi'] }).map((o) => o.id),
    ['o_summer']
  );
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, { selectedStyles: ['Clásico'] }).map((o) => o.id),
    ['o_office', 'o_allseason']
  );

  // Color palette / swatches filter
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, { selectedColors: ['Verd oliva'] }).map(
      (o) => o.id
    ),
    ['o_summer']
  );
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, { selectedColors: ['Camel'] }).map((o) => o.id),
    ['o_office']
  );

  // Piece / garment filter requires all selected pieces
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, {
      selectedGarmentIds: ['g_shirt_white', 'g_loafers_black'],
    }).map((o) => o.id),
    ['o_office', 'o_allseason']
  );
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, {
      selectedGarmentIds: ['g_shirt_white', 'g_trousers_camel'],
    }).map((o) => o.id),
    ['o_office']
  );

  // Combined filters + feedback
  assert.deepEqual(
    filterSavedOutfits(savedOutfits, garments, {
      feedbackFilter: 'love',
      selectedOccasions: ['Elegant / Formal'],
      selectedSeasons: ['hivern'],
      selectedStyles: ['Minimalista'],
      selectedColors: ['Camel'],
      selectedGarmentIds: ['g_shirt_white'],
    }).map((o) => o.id),
    ['o_office']
  );
});

test('21. Production cloud profile reconciliation & Firestore payload sanitization never revert clicked ratings to unknown', () => {
  // 1. User clicks "M'encanta" on Minimalista; local profile is dirty (sync pending/failed)
  let localProfile = createEmptyPersonalPreferencesProfile();
  localProfile = applyManualRatingToProfile(
    localProfile,
    'style',
    'Minimalista',
    'Minimalista',
    'love'
  );
  localProfile.updatedAt = '2026-11-30T10:00:00.000Z';

  // Cloud snapshot rolls back with OLD 'unknown' rating AND even a future clock-skew timestamp + >15s elapsed
  let cloudOldProfile = createEmptyPersonalPreferencesProfile();
  cloudOldProfile = applyManualRatingToProfile(
    cloudOldProfile,
    'style',
    'Minimalista',
    'Minimalista',
    'unknown'
  );
  cloudOldProfile.updatedAt = '2026-11-30T10:05:00.000Z';

  const existingRaw = JSON.stringify(localProfile);
  const resDirty = reconcileCloudPersonalProfile({
    existingRaw,
    existingProfile: localProfile,
    cloudProfile: cloudOldProfile,
    isDirty: true,
    lastLocalSaveMs: 1_000,
    nowMs: 120_000,
  });
  assert.equal(resDirty.action, 'ignore');

  // 2. Once dirty flag clears and cloud matches local JSON, action is 'noop' (no redundant re-render dispatch)
  const resNoop = reconcileCloudPersonalProfile({
    existingRaw,
    existingProfile: localProfile,
    cloudProfile: localProfile,
    isDirty: false,
    lastLocalSaveMs: 1_000,
    nowMs: 120_000,
  });
  assert.equal(resNoop.action, 'noop');

  // 3. stripUndefinedDeep removes undefined properties inside arrays of objects (Firestore rejects undefined in nested arrays)
  const cleanedPayload = stripUndefinedDeep({
    preferredStyles: [
      { key: 'minimalista', label: undefined, weight: 0.95 },
      { key: 'classic', label: 'Clàssic', weight: 0.8 },
    ],
    emptyVal: undefined,
  });
  assert.equal('label' in cleanedPayload.preferredStyles[0], false);
  assert.equal(cleanedPayload.preferredStyles[1].label, 'Clàssic');
  assert.equal('emptyVal' in cleanedPayload, false);

  // 4. Enum & formality whitelisting enforces Firestore rules compliance
  assert.deepEqual(
    sanitizeUsualFormalityList(['Casual', 'Smart casual', 'Elegante', 'Desconegut', 'Smart casual']),
    ['Informal', 'Smart casual', 'Formal']
  );
  const safeColors = sanitizeColorPreferenceEnums({
    temperaturePref: 'invalid_temp' as any,
    contrastPref: 'bold',
    monochromeVsMulticolor: 'bad_val' as any,
    saturationPref: 'muted',
    luminosityPref: 'dark',
    patternPref: 'plain_dominant',
  });
  assert.equal(safeColors.temperaturePref, 'any');
  assert.equal(safeColors.contrastPref, 'bold');
  assert.equal(safeColors.monochromeVsMulticolor, 'any');

  // 5. prioritizeScaleRecordEntries ensures non-'unknown' active ratings are never truncated past cap
  const manyRatings: Record<string, any> = {};
  for (let i = 0; i < 310; i++) {
    manyRatings[`style:unknown_${i}`] = 'unknown';
  }
  manyRatings['style:minimalista'] = 'love';
  const serialized = prioritizeScaleRecordEntries(manyRatings, 300);
  assert.equal(serialized.length, 300);
  assert.equal(serialized[0].key, 'style:minimalista');
  assert.equal(serialized[0].scale, 'love');
});

test('22. getGroupedMatchCategoryOptions groups all compatibility items by category and sorts categories and items alphabetically in Catalan', () => {
  const groups = getGroupedMatchCategoryOptions();
  const totalItems = groups.reduce((sum, g) => sum + g.items.length, 0);
  assert.equal(totalItems, MATCH_CATEGORY_GROUPS.length);

  // Groups are sorted alphabetically by Catalan category label
  const groupLabels = groups.map((g) => g.labelCa);
  const sortedGroupLabels = [...groupLabels].sort((a, b) =>
    a.localeCompare(b, 'ca', { sensitivity: 'base' })
  );
  assert.deepEqual(groupLabels, sortedGroupLabels);

  // Items inside each group belong to that category and are sorted alphabetically by Catalan label
  for (const group of groups) {
    assert.ok(group.items.length > 0);
    for (const item of group.items) {
      assert.equal(item.category, group.category);
    }
    const itemLabels = group.items.map((i) => i.labelCa);
    const sortedItemLabels = [...itemLabels].sort((a, b) =>
      a.localeCompare(b, 'ca', { sensitivity: 'base' })
    );
    assert.deepEqual(itemLabels, sortedItemLabels);
  }
});

test('23. groupAndSortGarmentsByCategory and getSortedCategoryKeys group wardrobe items by category and sort alphabetically in Catalan', () => {
  const sampleWardrobe: Garment[] = [
    makeGarment({ id: 'g1', name: 'Samarreta bàsica', category: 'tops', subcategory: 't_shirt' }),
    makeGarment({ id: 'g2', name: 'Blusa blanca', category: 'tops', subcategory: 'blouse' }),
    makeGarment({ id: 'g3', name: 'Abric camel', category: 'outerwear', subcategory: 'coat' }),
    makeGarment({ id: 'g4', name: 'Sabates negres', category: 'footwear', subcategory: 'loafers' }),
    makeGarment({ id: 'g5', name: 'Botins marrons', category: 'footwear', subcategory: 'ankle_boots' }),
    makeGarment({ id: 'g6', name: 'Vestit lli', category: 'one_piece', subcategory: 'dress' }),
    makeGarment({ id: 'g7', name: 'Àmfora bossa pell', category: 'bags', subcategory: 'handbag' }),
    makeGarment({ id: 'g8', name: 'Cinturó cuir', category: 'accessories', subcategory: 'belt' }),
    makeGarment({ id: 'g9', name: 'Texans rectes', category: 'bottoms', subcategory: 'jeans' }),
  ];

  const grouped = groupAndSortGarmentsByCategory(sampleWardrobe);
  assert.deepEqual(
    grouped.map((g) => g.label),
    [
      'Abrics i jaquetes',
      'Accessoris',
      'Bosses',
      'Calçat',
      'Part inferior',
      'Part superior',
      'Peces completes',
    ]
  );

  const footwearGroup = grouped.find((g) => g.category === 'footwear');
  assert.deepEqual(
    footwearGroup?.items.map((i) => i.name),
    ['Botins marrons', 'Sabates negres']
  );

  const topsGroup = grouped.find((g) => g.category === 'tops');
  assert.deepEqual(
    topsGroup?.items.map((i) => i.name),
    ['Blusa blanca', 'Samarreta bàsica']
  );

  assert.deepEqual(getSortedCategoryKeys(), [
    'outerwear',
    'accessories',
    'bags',
    'footwear',
    'bottoms',
    'tops',
    'one_piece',
  ]);

  assert.deepEqual(
    sortGarmentsAlphabetically([sampleWardrobe[0], sampleWardrobe[1]]).map((g) => g.name),
    ['Blusa blanca', 'Samarreta bàsica']
  );
});





