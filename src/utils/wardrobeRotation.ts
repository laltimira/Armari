import type {
  CategoryKey,
  DislikedProposalRecord,
  GarmentCoverageEntry,
  GarmentExposureStatus,
  GarmentRotationStats,
  Outfit,
  ProposedOutfit,
  WardrobeCoverageDiagnostics,
} from '../types/wardrobe.ts';
import { getBroadColorFamilyKey } from './personalPreferences.ts';

export interface RotatableGarment {
  id: string;
  name: string;
  category: CategoryKey | string;
  subcategory?: string;
  primaryColor?: string;
  color?: string;
  style?: string | string[];
  season?: string[];
  occasions?: string[];
  formality?: string | string[];
  status?: string;
  wearCount?: number;
}

export function extractGarmentIdsFromLook(look: {
  topId?: string;
  bottomId?: string;
  onePieceId?: string;
  midLayerId?: string;
  outerwearId?: string;
  footwearId?: string;
  bagId?: string;
  accessoryIds?: string[];
}): string[] {
  return Array.from(
    new Set(
      [
        look.onePieceId,
        look.topId,
        look.bottomId,
        look.midLayerId,
        look.outerwearId,
        look.footwearId,
        look.bagId,
        ...(look.accessoryIds || []),
      ].filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    )
  );
}

export function createEmptyGarmentRotationStats(
  garmentId: string,
  now = new Date().toISOString()
): GarmentRotationStats {
  return {
    garmentId,
    appearancesInProposals: 0,
    openProposalsCount: 0,
    positiveRatings: 0,
    negativeRatings: 0,
    eligibleNotSelectedCount: 0,
    savedOutfitsCount: 0,
    lastUpdatedAt: now,
  };
}

export function cloneRotationStatsMap(
  stats: Record<string, GarmentRotationStats> | null | undefined
): Record<string, GarmentRotationStats> {
  const out: Record<string, GarmentRotationStats> = {};
  if (!stats) return out;
  for (const [id, entry] of Object.entries(stats)) {
    if (entry && typeof entry === 'object') {
      out[id] = { ...entry, garmentId: entry.garmentId || id };
    }
  }
  return out;
}

export function updateRotationStatsOnGenerated(
  currentStats: Record<string, GarmentRotationStats>,
  eligibleGarmentIds: string[],
  generatedProposals: Array<{
    topId?: string;
    bottomId?: string;
    onePieceId?: string;
    midLayerId?: string;
    outerwearId?: string;
    footwearId?: string;
    bagId?: string;
    accessoryIds?: string[];
  }>,
  allOpenProposals: ProposedOutfit[]
): Record<string, GarmentRotationStats> {
  const now = new Date().toISOString();
  const next = cloneRotationStatsMap(currentStats);

  const selectedInBatch = new Set<string>();
  const batchCounts = new Map<string, number>();
  for (const prop of generatedProposals) {
    for (const gid of extractGarmentIdsFromLook(prop)) {
      selectedInBatch.add(gid);
      batchCounts.set(gid, (batchCounts.get(gid) || 0) + 1);
    }
  }

  // Recompute openProposalsCount accurately across active open proposals
  const openCounts = new Map<string, number>();
  for (const openProp of allOpenProposals) {
    for (const gid of extractGarmentIdsFromLook(openProp)) {
      openCounts.set(gid, (openCounts.get(gid) || 0) + 1);
    }
  }

  for (const [gid, count] of batchCounts.entries()) {
    const prev = next[gid] || createEmptyGarmentRotationStats(gid, now);
    next[gid] = {
      ...prev,
      appearancesInProposals: prev.appearancesInProposals + count,
      lastAppearedAt: now,
      openProposalsCount: openCounts.get(gid) ?? prev.openProposalsCount,
      lastUpdatedAt: now,
    };
  }

  for (const gid of eligibleGarmentIds) {
    if (selectedInBatch.has(gid)) continue;
    const prev = next[gid] || createEmptyGarmentRotationStats(gid, now);
    next[gid] = {
      ...prev,
      eligibleNotSelectedCount: prev.eligibleNotSelectedCount + 1,
      openProposalsCount: openCounts.get(gid) ?? 0,
      lastUpdatedAt: now,
    };
  }

  // Also ensure any open-proposal garment ID has refreshed openProposalsCount
  for (const [gid, count] of openCounts.entries()) {
    const prev = next[gid] || createEmptyGarmentRotationStats(gid, now);
    next[gid] = {
      ...prev,
      openProposalsCount: count,
      lastUpdatedAt: now,
    };
  }

  return next;
}

export function updateRotationStatsOnOpenProposals(
  currentStats: Record<string, GarmentRotationStats>,
  openProposals: ProposedOutfit[]
): Record<string, GarmentRotationStats> {
  const now = new Date().toISOString();
  const next = cloneRotationStatsMap(currentStats);
  const openCounts = new Map<string, number>();
  for (const p of openProposals) {
    for (const gid of extractGarmentIdsFromLook(p)) {
      openCounts.set(gid, (openCounts.get(gid) || 0) + 1);
    }
  }
  for (const gid of Object.keys(next)) {
    next[gid] = {
      ...next[gid],
      openProposalsCount: openCounts.get(gid) || 0,
      lastUpdatedAt: now,
    };
  }
  for (const [gid, cnt] of openCounts.entries()) {
    if (!next[gid]) {
      next[gid] = {
        ...createEmptyGarmentRotationStats(gid, now),
        openProposalsCount: cnt,
      };
    }
  }
  return next;
}

export function updateRotationStatsOnFeedback(
  currentStats: Record<string, GarmentRotationStats>,
  garmentIds: string[],
  feedback: 'like' | 'love' | 'dislike'
): Record<string, GarmentRotationStats> {
  const now = new Date().toISOString();
  const next = cloneRotationStatsMap(currentStats);
  const weight = feedback === 'love' ? 2 : 1;
  for (const gid of Array.from(new Set(garmentIds.filter(Boolean)))) {
    const prev = next[gid] || createEmptyGarmentRotationStats(gid, now);
    next[gid] = {
      ...prev,
      positiveRatings:
        feedback === 'like' || feedback === 'love'
          ? prev.positiveRatings + weight
          : prev.positiveRatings,
      negativeRatings:
        feedback === 'dislike' ? prev.negativeRatings + 1 : prev.negativeRatings,
      lastUpdatedAt: now,
    };
  }
  return next;
}

export function updateRotationStatsOnSavedOutfits(
  currentStats: Record<string, GarmentRotationStats>,
  savedOutfits: Outfit[]
): Record<string, GarmentRotationStats> {
  const now = new Date().toISOString();
  const next = cloneRotationStatsMap(currentStats);
  const savedCounts = new Map<string, number>();
  for (const o of savedOutfits) {
    for (const gid of extractGarmentIdsFromLook(o)) {
      savedCounts.set(gid, (savedCounts.get(gid) || 0) + 1);
    }
  }
  for (const gid of Object.keys(next)) {
    next[gid] = {
      ...next[gid],
      savedOutfitsCount: savedCounts.get(gid) || 0,
      lastUpdatedAt: now,
    };
  }
  for (const [gid, cnt] of savedCounts.entries()) {
    if (!next[gid]) {
      next[gid] = {
        ...createEmptyGarmentRotationStats(gid, now),
        savedOutfitsCount: cnt,
      };
    }
  }
  return next;
}

/**
 * Computes a normalized 0..100 rotation/coverage priority score for an individual garment.
 * Distinctly weights:
 * - Generator exposure (`appearancesInProposals`, `eligibleNotSelectedCount`, `openProposalsCount`)
 * - Positive vs negative feedback signal (`positiveRatings`, `negativeRatings`)
 * - Real-life wearCount as a secondary gentle signal (never the sole driver)
 */
export function getGarmentRotationPriority0to100(
  item: RotatableGarment,
  rotationStats?: Record<string, GarmentRotationStats> | null
): number {
  const st = rotationStats?.[item.id];
  const appearances = st?.appearancesInProposals ?? 0;
  const openCount = st?.openProposalsCount ?? 0;
  const eligibleSkipped = st?.eligibleNotSelectedCount ?? 0;
  const pos = st?.positiveRatings ?? 0;
  const neg = st?.negativeRatings ?? 0;
  const wear = typeof item.wearCount === 'number' ? Math.max(0, item.wearCount) : 0;

  let score = 50;

  // Never or rarely shown by generator gets strong clean priority
  if (appearances === 0) score += 26;
  else if (appearances <= 2) score += 16;
  else if (appearances >= 8) score -= Math.min(20, (appearances - 7) * 3);

  // Eligible in past generations but skipped -> boost slightly
  if (eligibleSkipped > 0) {
    score += Math.min(12, eligibleSkipped * 2.5);
  }

  // Already appearing in currently open proposals -> slight cooldown for fresh variety
  if (openCount > 0) {
    score -= Math.min(14, openCount * 6);
  }

  // Positive feedback boost vs repeated negative caution
  if (pos > 0) score += Math.min(14, pos * 4);
  if (neg > pos + 1) score -= Math.min(22, (neg - pos) * 6);

  // Secondary gentle real-life wearCount signal (never sole indicator)
  if (wear <= 1) score += 6;
  else if (wear >= 12) score -= Math.min(8, (wear - 11) * 1.2);

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function getOutfitRotationScore0to100(
  items: RotatableGarment[],
  rotationStats?: Record<string, GarmentRotationStats> | null
): number {
  const core = items.filter((g) => g.category !== 'accessories');
  const active = core.length > 0 ? core : items;
  if (active.length === 0) return 50;
  const sum = active.reduce(
    (acc, g) => acc + getGarmentRotationPriority0to100(g, rotationStats),
    0
  );
  return Math.round(sum / active.length);
}

/**
 * Stratified Candidate Pool Selection:
 * Replaces the old hard-48 global-score truncation so underrepresented colors, styles,
 * categories, never-proposed items, rarely-proposed items, and well-rated pieces all
 * receive guaranteed representation in Gemini & deterministic candidate pools.
 */
export function selectStratifiedCandidatePool<T extends RotatableGarment>(params: {
  eligibleItems: T[];
  rotationStats?: Record<string, GarmentRotationStats> | null;
  selectedColors?: string[];
  isWinterMode?: boolean;
  isFirstLayerCheck?: (g: T) => boolean;
  isSecondLayerCheck?: (g: T) => boolean;
  isThirdLayerCheck?: (g: T) => boolean;
  relevanceScorer?: (g: T) => number;
  maxCandidates?: number;
}): T[] {
  const {
    eligibleItems,
    rotationStats,
    selectedColors = [],
    isWinterMode = false,
    isFirstLayerCheck,
    isSecondLayerCheck,
    isThirdLayerCheck,
    relevanceScorer,
    maxCandidates = 80,
  } = params;

  if (eligibleItems.length <= maxCandidates) {
    return eligibleItems;
  }

  const picked: T[] = [];
  const pickedIds = new Set<string>();
  const addItem = (item: T | undefined) => {
    if (!item || pickedIds.has(item.id) || picked.length >= maxCandidates) return false;
    picked.push(item);
    pickedIds.add(item.id);
    return true;
  };

  // Precompute combined stratified score: relevance + generator underexposure + positive affinity
  const ranked = [...eligibleItems]
    .map((item) => {
      const rel = relevanceScorer ? relevanceScorer(item) : 0;
      const rot = getGarmentRotationPriority0to100(item, rotationStats);
      const st = rotationStats?.[item.id];
      const neverShown = (st?.appearancesInProposals ?? 0) === 0 ? 1 : 0;
      const posBoost = (st?.positiveRatings ?? 0) > 0 ? 10 : 0;
      return {
        item,
        score: rel + rot * 0.45 + posBoost,
        neverShown,
        appearances: st?.appearancesInProposals ?? 0,
        colorFamily: getBroadColorFamilyKey(item.primaryColor || item.color),
      };
    })
    .sort((a, b) => b.score - a.score);

  // Layer 1: Ensure winter 3-layer quotas if in winter mode
  if (isWinterMode && isFirstLayerCheck && isSecondLayerCheck && isThirdLayerCheck) {
    const l1 = ranked.filter((r) => isFirstLayerCheck(r.item)).slice(0, 10);
    const l2 = ranked.filter((r) => isSecondLayerCheck(r.item)).slice(0, 10);
    const l3 = ranked.filter((r) => isThirdLayerCheck(r.item)).slice(0, 8);
    for (const r of [...l1, ...l2, ...l3]) addItem(r.item);
  }

  // Layer 2: Guarantee minimum representation per essential category (stratified)
  const categoryCaps: Record<string, number> = {
    tops: 18,
    bottoms: 16,
    one_piece: 10,
    outerwear: 10,
    footwear: 12,
    bags: 8,
    accessories: 6,
  };

  // Within each category, interleave by color family when in "Qualsevol paleta" mode
  for (const [cat, cap] of Object.entries(categoryCaps)) {
    const catEntries = ranked.filter((r) => r.item.category === cat);
    if (catEntries.length === 0) continue;

    // Prioritize a blend: half top relevance+rotation, half never/rarely shown + distinct colors
    const colorSeen = new Set<string>();
    let addedInCat = 0;

    // Pass A: First pick highest-ranked never-shown or rarely-shown item from each color family
    for (const entry of catEntries) {
      if (addedInCat >= Math.ceil(cap * 0.6)) break;
      if (!colorSeen.has(entry.colorFamily) && entry.appearances <= 2) {
        if (addItem(entry.item)) {
          colorSeen.add(entry.colorFamily);
          addedInCat++;
        }
      }
    }

    // Pass B: When All Palettes mode, round-robin remaining color families fairly
    if (selectedColors.length === 0) {
      for (const entry of catEntries) {
        if (addedInCat >= cap) break;
        if (!colorSeen.has(entry.colorFamily)) {
          if (addItem(entry.item)) {
            colorSeen.add(entry.colorFamily);
            addedInCat++;
          }
        }
      }
    }

    // Pass C: Fill remaining category quota by stratified score
    for (const entry of catEntries) {
      if (addedInCat >= cap) break;
      if (addItem(entry.item)) {
        addedInCat++;
      }
    }
  }

  // Layer 3: Reserve explicit slots for never-proposed items & positively-rated items across all categories
  for (const entry of ranked) {
    if (picked.length >= maxCandidates) break;
    if (entry.neverShown) addItem(entry.item);
  }
  for (const entry of ranked) {
    if (picked.length >= maxCandidates) break;
    if ((rotationStats?.[entry.item.id]?.positiveRatings ?? 0) > 0) addItem(entry.item);
  }

  // Layer 4: Fill any leftover capacity up to maxCandidates
  for (const entry of ranked) {
    if (picked.length >= maxCandidates) break;
    addItem(entry.item);
  }

  return picked;
}

/**
 * Computes real Wardrobe Coverage Diagnostics strictly from actual wardrobe data,
 * rotation stats, saved outfits, open proposals, disliked records, and optional engine validity counts.
 */
export function computeWardrobeCoverageDiagnostics<T extends RotatableGarment>(params: {
  ownedGarments: T[];
  eligibleGarments?: T[];
  candidatePoolSize?: number;
  rotationStats?: Record<string, GarmentRotationStats> | null;
  savedOutfits?: Outfit[];
  openProposals?: ProposedOutfit[];
  dislikedRecords?: DislikedProposalRecord[];
  validCombosCountByGarmentId?: Map<string, number>;
  conflictReasonsByGarmentId?: Map<string, string>;
}): WardrobeCoverageDiagnostics {
  const {
    ownedGarments,
    eligibleGarments = ownedGarments,
    candidatePoolSize = eligibleGarments.length,
    rotationStats = {},
    savedOutfits = [],
    openProposals = [],
    dislikedRecords = [],
    validCombosCountByGarmentId,
    conflictReasonsByGarmentId,
  } = params;

  const owned = ownedGarments.filter((g) => !g.status || g.status === 'owned');

  // Saved outfits counts
  const savedCounts = new Map<string, number>();
  for (const o of savedOutfits) {
    for (const gid of extractGarmentIdsFromLook(o)) {
      savedCounts.set(gid, (savedCounts.get(gid) || 0) + 1);
    }
  }

  // Open proposals counts
  const openCounts = new Map<string, number>();
  for (const p of openProposals) {
    for (const gid of extractGarmentIdsFromLook(p)) {
      openCounts.set(gid, (openCounts.get(gid) || 0) + 1);
    }
  }

  // Rejected / disliked appearances counts
  const rejectedAppearances = new Map<string, number>();
  for (const d of dislikedRecords) {
    const targeted =
      Array.isArray(d.problematicGarmentIds) && d.problematicGarmentIds.length > 0
        ? d.problematicGarmentIds
        : Array.isArray(d.itemIds)
        ? d.itemIds
        : [];
    const weight = Math.max(1, d.rejectionCount || 1);
    for (const gid of targeted) {
      rejectedAppearances.set(gid, (rejectedAppearances.get(gid) || 0) + weight);
    }
  }

  const entries: GarmentCoverageEntry[] = [];
  const neverAppearedIds: string[] = [];
  const rarelyAppearedIds: string[] = [];
  const overExposedIds: string[] = [];
  const noValidCombosIds: string[] = [];
  const inRejectedOutfitsIds: string[] = [];
  const realLifeUnderwornIds: string[] = [];

  const colorStats = new Map<string, { ownedCount: number; appearances: number }>();
  const categoryStats = new Map<CategoryKey, { ownedCount: number; appearances: number }>();

  // Calculate average appearances to detect relative over-exposure fairly
  const appearanceValues = owned.map(
    (g) => (rotationStats?.[g.id]?.appearancesInProposals ?? 0) + (openCounts.get(g.id) ?? 0)
  );
  const avgAppearances =
    appearanceValues.length > 0
      ? appearanceValues.reduce((s, v) => s + v, 0) / appearanceValues.length
      : 0;
  const overExposedThreshold = Math.max(5, Math.ceil(avgAppearances * 2.2));

  for (const g of owned) {
    const st = rotationStats?.[g.id];
    const openCnt = openCounts.get(g.id) ?? st?.openProposalsCount ?? 0;
    const savedCnt = savedCounts.get(g.id) ?? st?.savedOutfitsCount ?? 0;
    const appearances = Math.max(st?.appearancesInProposals ?? 0, openCnt);
    const pos = st?.positiveRatings ?? 0;
    const neg = Math.max(st?.negativeRatings ?? 0, rejectedAppearances.get(g.id) ?? 0);
    const eligibleSkipped = st?.eligibleNotSelectedCount ?? 0;
    const wearCount = typeof g.wearCount === 'number' ? g.wearCount : 0;
    const validCombosCount = validCombosCountByGarmentId?.get(g.id);
    const conflictReason = conflictReasonsByGarmentId?.get(g.id);

    const realLifeUnderworn = wearCount <= 1;
    const generatorUnderexposed = appearances <= 1 && savedCnt === 0;

    let status: GarmentExposureStatus = 'balanced';
    if (validCombosCount === 0) {
      status = 'no_valid_combinations';
      noValidCombosIds.push(g.id);
    } else if (neg >= 2 && neg > pos + 1) {
      status = 'repeatedly_disliked';
    } else if (appearances === 0 && savedCnt === 0) {
      status = 'never_appeared';
      neverAppearedIds.push(g.id);
    } else if (appearances <= 2 && savedCnt === 0) {
      status = 'rarely_appeared';
      rarelyAppearedIds.push(g.id);
    } else if (appearances >= overExposedThreshold) {
      status = 'over_exposed';
      overExposedIds.push(g.id);
    }

    if ((rejectedAppearances.get(g.id) || 0) > 0 || (st?.negativeRatings || 0) > 0) {
      inRejectedOutfitsIds.push(g.id);
    }
    if (realLifeUnderworn) {
      realLifeUnderwornIds.push(g.id);
    }

    const colLabel = (g.primaryColor || g.color || 'Altres').trim() || 'Altres';
    const prevCol = colorStats.get(colLabel) || { ownedCount: 0, appearances: 0 };
    colorStats.set(colLabel, {
      ownedCount: prevCol.ownedCount + 1,
      appearances: prevCol.appearances + appearances,
    });

    const cat = (g.category || 'tops') as CategoryKey;
    const prevCat = categoryStats.get(cat) || { ownedCount: 0, appearances: 0 };
    categoryStats.set(cat, {
      ownedCount: prevCat.ownedCount + 1,
      appearances: prevCat.appearances + appearances,
    });

    entries.push({
      garmentId: g.id,
      name: g.name,
      category: cat,
      primaryColor: colLabel,
      wearCount,
      appearancesInProposals: appearances,
      openProposalsCount: openCnt,
      savedOutfitsCount: savedCnt,
      positiveRatings: pos,
      negativeRatings: neg,
      eligibleNotSelectedCount: eligibleSkipped,
      status,
      realLifeUnderworn,
      generatorUnderexposed,
      ...(validCombosCount !== undefined ? { validCombosCount } : {}),
      ...(conflictReason ? { conflictReason } : {}),
    });
  }

  const underusedColors = Array.from(colorStats.entries())
    .map(([color, s]) => ({ color, ...s }))
    .filter((c) => c.ownedCount > 0 && c.appearances / c.ownedCount <= 1.5)
    .sort((a, b) => a.appearances / a.ownedCount - b.appearances / b.ownedCount);

  const underusedCategories = Array.from(categoryStats.entries())
    .map(([category, s]) => ({ category, ...s }))
    .filter((c) => c.ownedCount > 0 && c.appearances / c.ownedCount <= 1.5)
    .sort((a, b) => a.appearances / a.ownedCount - b.appearances / b.ownedCount);

  return {
    generatedAt: new Date().toISOString(),
    totalOwnedGarments: owned.length,
    eligibleGarmentsCount: eligibleGarments.length,
    candidatePoolSize,
    neverAppearedIds,
    rarelyAppearedIds,
    overExposedIds,
    noValidCombosIds,
    inRejectedOutfitsIds,
    realLifeUnderwornIds,
    underusedColors,
    underusedCategories,
    entries,
  };
}
