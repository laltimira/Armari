import {
  Garment,
  Outfit,
  ProposedOutfit,
  ShoppingItem,
  StylePreferences,
  InspirationLook,
  VirtualTryOnAssessment,
  Language,
  DislikeReasonCode,
  DislikedProposalRecord,
  OccasionKey,
  Season,
  ReferenceWardrobeProfile,
  DismissedDuplicateRule,
  PersonalPreferencesProfile,
  GarmentRotationStats,
} from '../types/wardrobe';
import {
  getOutfitCoreSignature,
  getOutfitExactSignature,
  OutfitSignatureInput,
} from '../utils/outfitRules';
import {
  applyDislikeLearningToProfile,
  applyPositiveFeedbackToProfile,
  cloneProfile,
  deriveLegacyStylePreferencesFromProfile,
  rebuildFeedbackRulesPreservingManual,
  reconcileCloudPersonalProfile,
  syncManualStylePreferencesIntoProfile,
} from '../utils/personalPreferences';
import {
  cloneRotationStatsMap,
  extractGarmentIdsFromLook,
  updateRotationStatsOnFeedback,
  updateRotationStatsOnGenerated,
  updateRotationStatsOnOpenProposals,
  updateRotationStatsOnSavedOutfits,
} from '../utils/wardrobeRotation';
import {
  createDefaultReferenceWardrobeProfile,
  migrateAndEnrichReferenceProfile,
} from '../utils/referenceWardrobe';
import {
  CloudProductionSnapshot,
  firestoreSync,
  isDevPreviewOrigin,
  sanitizeFirestoreId,
} from './firestoreSync';

export type { DislikedProposalRecord };

export interface DislikeFeedbackPayload {
  reasons?: DislikeReasonCode[];
  note?: string;
  occasion?: OccasionKey;
  style?: string;
  seasons?: Season[];
  itemIds?: string[];
  problematicGarmentIds?: string[];
  colorPairs?: string[];
  subcategoryPairs?: string[];
  summaryRule?: string;
}

const STORAGE_KEYS = {
  USER_GARMENTS: 'mcw_user_garments',
  DIRTY_GARMENT_IDS: 'mcw_dirty_garment_ids',
  DELETED_GARMENT_IDS: 'mcw_deleted_garment_ids',
  CLOUD_GARMENTS_SEEN_UID: 'mcw_cloud_garments_seen_uid',
  CLOUD_CONFIRMED_GARMENTS_PREFIX: 'mcw_cloud_confirmed_garments_',
  OVERFLOW_PREFIX: 'mcw_idb_overflow_',
  USER_OUTFITS: 'mcw_user_outfits',
  PROPOSED_OUTFITS: 'mcw_proposed_outfits',
  DISLIKED_PROPOSALS: 'mcw_disliked_proposals',
  USER_SHOPPING: 'mcw_user_shopping',
  USER_PREFERENCES: 'mcw_user_preferences',
  PERSONAL_PREFERENCES: 'mcw_personal_preferences',
  DIRTY_PERSONAL_PREFERENCES: 'mcw_dirty_personal_preferences',
  GARMENT_ROTATION_STATS: 'mcw_garment_rotation_stats',
  USER_INSPIRATIONS: 'mcw_user_inspirations',
  USER_TRYONS: 'mcw_user_tryons',
  USER_REFERENCE_WARDROBE: 'mcw_reference_wardrobe',
  DISMISSED_DUPLICATES: 'mcw_dismissed_duplicates',
  ANALYSIS_CACHE: 'mcw_wardrobe_analysis_cache',
  LANGUAGE: 'mcw_language',
  DEV_LAST_PROD_PULL_AT: 'mcw_dev_last_prod_pull_at',
  DEV_LAST_PROD_PULL_UID: 'mcw_dev_last_prod_pull_uid',
};

const IDB_MIRRORED_KEYS = new Set<string>([
  STORAGE_KEYS.USER_GARMENTS,
  STORAGE_KEYS.DIRTY_GARMENT_IDS,
  STORAGE_KEYS.USER_OUTFITS,
  STORAGE_KEYS.PROPOSED_OUTFITS,
  STORAGE_KEYS.DISLIKED_PROPOSALS,
  STORAGE_KEYS.USER_SHOPPING,
  STORAGE_KEYS.USER_INSPIRATIONS,
  STORAGE_KEYS.USER_TRYONS,
  STORAGE_KEYS.USER_PREFERENCES,
  STORAGE_KEYS.PERSONAL_PREFERENCES,
  STORAGE_KEYS.GARMENT_ROTATION_STATS,
  STORAGE_KEYS.USER_REFERENCE_WARDROBE,
  STORAGE_KEYS.DISMISSED_DUPLICATES,
]);

const IDB_NAME = 'mcw_capsule_idb';
const IDB_STORE = 'kv';

function openIdbDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: string): Promise<boolean> {
  const db = await openIdbDatabase();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openIdbDatabase();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function idbGetAll(): Promise<Record<string, string>> {
  const db = await openIdbDatabase();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const out: Record<string, string> = {};
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && typeof cursor.value === 'string') {
            out[cursor.key] = cursor.value;
          }
          cursor.continue();
        } else {
          db.close();
          resolve(out);
        }
      };
      cursorReq.onerror = () => {
        db.close();
        resolve({});
      };
    } catch {
      db.close();
      resolve({});
    }
  });
}

export interface GarmentMergeResult {
  merged: Garment[];
  itemsToUpload: Garment[];
  idsToDeleteFromCloud: string[];
  resolvedDirtyIds: string[];
  resolvedDeletedIds: string[];
}

function getGarmentCanonicalKey(garment: Pick<Garment, 'id'>): string {
  return sanitizeFirestoreId(garment.id, 'garment');
}

function hasIdInSet(garment: Pick<Garment, 'id'>, set?: Set<string>): boolean {
  if (!set || set.size === 0) return false;
  return set.has(garment.id) || set.has(getGarmentCanonicalKey(garment));
}

/**
 * Pure non-destructive cloud-authoritative reconciliation.
 * NEVER queues automatic writes or deletions to production Firestore on snapshot/boot/publish.
 * Preserves unsynced local-only garments (dirty or never confirmed in cloud) so a device
 * with pending local pieces never silently loses them when a smaller cloud snapshot arrives.
 */
export function mergeCloudAndLocalGarments(
  localGarments: Garment[],
  cloudGarments: Garment[],
  dirtyIds: Set<string>,
  pendingDeletedIds: Set<string>,
  cloudAlreadyHadGarments = true,
  confirmedCloudIds?: Set<string>
): GarmentMergeResult {
  const resolvedDeletedIds = Array.from(pendingDeletedIds);

  if (cloudGarments.length === 0) {
    if (!cloudAlreadyHadGarments && localGarments.length > 0) {
      return {
        merged: localGarments,
        itemsToUpload: [],
        idsToDeleteFromCloud: [],
        resolvedDirtyIds: [],
        resolvedDeletedIds: [],
      };
    }

    const preserved = localGarments.filter(
      (local) => hasIdInSet(local, dirtyIds) || !hasIdInSet(local, confirmedCloudIds)
    );
    const resolvedDirtyIds = Array.from(dirtyIds).filter(
      (id) => !preserved.some((g) => g.id === id || getGarmentCanonicalKey(g) === id)
    );

    return {
      merged: preserved,
      itemsToUpload: [],
      idsToDeleteFromCloud: [],
      resolvedDirtyIds,
      resolvedDeletedIds,
    };
  }

  const cloudByCanonical = new Map<string, Garment>();
  const cloudKeySet = new Set<string>();
  cloudGarments.forEach((g) => {
    const canon = getGarmentCanonicalKey(g);
    cloudByCanonical.set(canon, g);
    cloudKeySet.add(g.id);
    cloudKeySet.add(canon);
  });

  const localByCanonical = new Map<string, Garment>();
  localGarments.forEach((g) => {
    localByCanonical.set(getGarmentCanonicalKey(g), g);
  });

  const mergedMap = new Map<string, Garment>();
  const resolvedDirtyIds: string[] = [];

  cloudGarments.forEach((cloudItem) => {
    const canon = getGarmentCanonicalKey(cloudItem);
    const localItem = localByCanonical.get(canon);
    if (localItem && hasIdInSet(localItem, dirtyIds)) {
      const localUpdated = Date.parse(localItem.updatedAt || '') || 0;
      const cloudUpdated = Date.parse(cloudItem.updatedAt || '') || 0;
      if (localUpdated > cloudUpdated) {
        mergedMap.set(canon, localItem);
        return;
      }
      resolvedDirtyIds.push(localItem.id);
      if (canon !== localItem.id) resolvedDirtyIds.push(canon);
    }
    mergedMap.set(canon, cloudItem);
  });

  localGarments.forEach((localItem) => {
    const canon = getGarmentCanonicalKey(localItem);
    if (cloudKeySet.has(localItem.id) || cloudKeySet.has(canon)) {
      return;
    }
    const isDirty = hasIdInSet(localItem, dirtyIds);
    const wasConfirmedInCloud = hasIdInSet(localItem, confirmedCloudIds);
    // Drop only if this item was previously confirmed in cloud for this account and is not locally dirty
    if (wasConfirmedInCloud && !isDirty) {
      return;
    }
    mergedMap.set(canon, localItem);
  });

  const merged = Array.from(mergedMap.values()).sort((a, b) => {
    const ca = Date.parse(a.createdAt || '') || 0;
    const cb = Date.parse(b.createdAt || '') || 0;
    return cb - ca;
  });

  return {
    merged,
    itemsToUpload: [],
    idsToDeleteFromCloud: [],
    resolvedDirtyIds,
    resolvedDeletedIds,
  };
}

export const DEFAULT_PREFERENCES: StylePreferences = {
  predominantStyle: 'Minimalista',
  exploreStyles: [],
  customStyles: [],
  favoriteColors: ['Blanc trencat', 'Beix', 'Sorra', 'Gris pedra', 'Negre', 'Camel'],
  avoidedColors: [],
  preferredGarments: [],
  preferredSilhouettes: ['Tall recte', 'Línies netes'],
  preferredSeasons: ['primavera', 'estiu', 'tardor', 'hivern'],
  budgetLevel: '',
  favoriteStores: ['Zara', 'Mango', 'ASOS'],
  clothingSize: '',
  shoeSize: '',
  footwearPrefs: '',
  bagAndAccessoryPrefs: '',
};

const HEAVY_LOCALSTORAGE_OFFLOAD_BYTES = 120_000;

class CapsuleStorage {
  private memoryFallback: Record<string, string> = {};
  private parsedJsonCache = new Map<string, { raw: string; data: unknown }>();
  private cloudHydratedKeys = new Set<string>();
  private lastCloudGarmentIds: Set<string> | null = null;
  private lastCloudGarmentCount: number | null = null;
  private hydrationPromise: Promise<void> | null = null;
  private keyWriteSeq = new Map<string, number>();
  private lastLocalProfileSaveMs = 0;
  private localProfileRevision = 0;

  public isPersonalProfileDirty(): boolean {
    return this.safeGetItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES) === '1';
  }

  private safeGetItem(key: string): string | null {
    if (Object.prototype.hasOwnProperty.call(this.memoryFallback, key)) {
      return this.memoryFallback[key];
    }
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  private safeSetItem(key: string, value: string): boolean {
    this.parsedJsonCache.delete(key);
    const isMirrored = IDB_MIRRORED_KEYS.has(key);
    const hasIdb = typeof indexedDB !== 'undefined';

    if (isMirrored && hasIdb && value.length > HEAVY_LOCALSTORAGE_OFFLOAD_BYTES) {
      const seq = (this.keyWriteSeq.get(key) || 0) + 1;
      this.keyWriteSeq.set(key, seq);
      this.memoryFallback[key] = value;

      void idbSet(key, value).then((committed) => {
        if (this.keyWriteSeq.get(key) !== seq) return;
        if (committed) {
          try {
            localStorage.removeItem(key);
            localStorage.setItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`, '1');
          } catch {
            // Ignore cleanup/marker failures
          }
        } else {
          try {
            localStorage.setItem(key, value);
          } catch {
            // Memory fallback remains active
          }
        }
      });
      return true;
    }

    if (isMirrored && hasIdb) {
      const seq = (this.keyWriteSeq.get(key) || 0) + 1;
      this.keyWriteSeq.set(key, seq);
      void idbSet(key, value);
    }

    try {
      localStorage.setItem(key, value);
      delete this.memoryFallback[key];
      try {
        localStorage.removeItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`);
      } catch {
        // Ignore marker cleanup
      }
      return true;
    } catch (err) {
      console.warn(`Storage quota/write warning for ${key}, using IndexedDB + memory fallback:`, err);
      this.memoryFallback[key] = value;
      try {
        localStorage.setItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`, '1');
      } catch {
        // Ignore marker write error when storage is completely full
      }
      return false;
    }
  }

  private safeRemoveItem(key: string): void {
    const seq = (this.keyWriteSeq.get(key) || 0) + 1;
    this.keyWriteSeq.set(key, seq);
    this.parsedJsonCache.delete(key);
    delete this.memoryFallback[key];
    if (IDB_MIRRORED_KEYS.has(key)) {
      void idbDelete(key);
    }
    try {
      localStorage.removeItem(key);
      localStorage.removeItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`);
    } catch {
      // Ignore storage access errors
    }
  }

  public async hydrateFromIndexedDb(): Promise<void> {
    if (this.hydrationPromise) {
      return this.hydrationPromise;
    }
    this.hydrationPromise = (async () => {
      if (typeof indexedDB === 'undefined') return;

      // Migrate any existing heavy keys out of localStorage into IndexedDB so browser WebStorage stays free
      for (const key of IDB_MIRRORED_KEYS) {
        let lsVal: string | null = null;
        try {
          lsVal = localStorage.getItem(key);
        } catch {
          lsVal = null;
        }
        if (lsVal && lsVal.length > HEAVY_LOCALSTORAGE_OFFLOAD_BYTES) {
          if (!Object.prototype.hasOwnProperty.call(this.memoryFallback, key)) {
            this.memoryFallback[key] = lsVal;
          }
          const seq = (this.keyWriteSeq.get(key) || 0) + 1;
          this.keyWriteSeq.set(key, seq);
          const committed = await idbSet(key, lsVal);
          if (committed && this.keyWriteSeq.get(key) === seq) {
            try {
              localStorage.removeItem(key);
              localStorage.setItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`, '1');
            } catch {
              // Ignore marker failure
            }
          }
        }
      }

      const records = await idbGetAll();
      let changed = false;
      Object.entries(records).forEach(([key, value]) => {
        if (!IDB_MIRRORED_KEYS.has(key)) return;
        if (this.cloudHydratedKeys.has(key)) return;
        if (Object.prototype.hasOwnProperty.call(this.memoryFallback, key)) return;
        let hasOverflowFlag = false;
        let lsValue: string | null = null;
        try {
          hasOverflowFlag = localStorage.getItem(`${STORAGE_KEYS.OVERFLOW_PREFIX}${key}`) === '1';
          lsValue = localStorage.getItem(key);
        } catch {
          hasOverflowFlag = true;
        }
        if (hasOverflowFlag || lsValue === null) {
          this.memoryFallback[key] = value;
          changed = true;
        }
      });
      if (changed) {
        this.dispatchStorageUpdated();
      }
    })();

    return this.hydrationPromise;
  }

  private safeParse<T>(raw: string | null, fallback: T): T {
    if (!raw) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private getCachedArray<T>(key: string): T[] {
    const raw = this.safeGetItem(key);
    if (!raw) return [];
    const hit = this.parsedJsonCache.get(key);
    if (hit && hit.raw === raw && Array.isArray(hit.data)) {
      return [...(hit.data as T[])];
    }
    const parsed = this.safeParse<T[]>(raw, []);
    const safeList = Array.isArray(parsed) ? parsed : [];
    this.parsedJsonCache.set(key, { raw, data: safeList });
    return [...safeList];
  }

  private dispatchStorageUpdated(): void {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mcw_storage_updated'));
    }
  }

  private getIdSet(key: string): Set<string> {
    const raw = this.safeGetItem(key);
    const list = this.safeParse<string[]>(raw, []);
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : []);
  }

  private addIdsToSet(key: string, ids: string[]): void {
    if (ids.length === 0) return;
    const set = this.getIdSet(key);
    let changed = false;
    ids.forEach((id) => {
      if (id && !set.has(id)) {
        set.add(id);
        changed = true;
      }
    });
    if (changed) {
      this.safeSetItem(key, JSON.stringify(Array.from(set)));
    }
  }

  private removeIdsFromSet(key: string, ids: string[]): void {
    if (ids.length === 0) return;
    const set = this.getIdSet(key);
    let changed = false;
    ids.forEach((id) => {
      if (set.delete(id)) {
        changed = true;
      }
    });
    if (changed) {
      if (set.size === 0) {
        this.safeRemoveItem(key);
      } else {
        this.safeSetItem(key, JSON.stringify(Array.from(set)));
      }
    }
  }

  private getConfirmedCloudIdsForUid(uid: string): Set<string> | undefined {
    if (!uid) return undefined;
    const key = `${STORAGE_KEYS.CLOUD_CONFIRMED_GARMENTS_PREFIX}${uid}`;
    const raw = this.safeGetItem(key);
    if (raw === null) return undefined;
    const list = this.safeParse<string[]>(raw, []);
    return new Set(Array.isArray(list) ? list.filter((x) => typeof x === 'string' && x) : []);
  }

  private setConfirmedCloudIdsForUid(uid: string, ids: string[]): void {
    if (!uid) return;
    const key = `${STORAGE_KEYS.CLOUD_CONFIRMED_GARMENTS_PREFIX}${uid}`;
    this.safeSetItem(key, JSON.stringify(ids));
  }

  public markGarmentsSynced(garmentIds: string[]): void {
    if (garmentIds.length === 0) return;
    const expanded: string[] = [];
    garmentIds.forEach((id) => {
      if (!id) return;
      expanded.push(id);
      const canon = sanitizeFirestoreId(id, 'garment');
      if (canon !== id) expanded.push(canon);
    });
    this.removeIdsFromSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, expanded);

    const uid = firestoreSync.getUid();
    if (uid) {
      const existing = this.getConfirmedCloudIdsForUid(uid) || new Set<string>();
      expanded.forEach((id) => existing.add(id));
      this.setConfirmedCloudIdsForUid(uid, Array.from(existing));
    }
    if (this.lastCloudGarmentIds) {
      expanded.forEach((id) => this.lastCloudGarmentIds?.add(id));
      const uniqueGarmentCount = this.getGarments().filter((g) =>
        hasIdInSet(g, this.lastCloudGarmentIds || undefined)
      ).length;
      this.lastCloudGarmentCount = uniqueGarmentCount;
    }
    this.dispatchStorageUpdated();
  }

  public getCloudGarmentsCount(): number | null {
    return this.lastCloudGarmentCount;
  }

  public getLocalOnlyGarmentsCount(): number {
    if (!this.lastCloudGarmentIds) return 0;
    const garments = this.getGarments();
    return garments.filter((g) => !hasIdInSet(g, this.lastCloudGarmentIds || undefined)).length;
  }

  public discardLocalOnlyGarments(): number {
    if (!this.lastCloudGarmentIds) return 0;
    const current = this.getGarments();
    const kept = current.filter((g) => hasIdInSet(g, this.lastCloudGarmentIds || undefined));
    const removed = current.length - kept.length;
    this.safeRemoveItem(STORAGE_KEYS.DIRTY_GARMENT_IDS);
    this.persistGarments(kept);
    return removed;
  }

  public clearCloudSessionTracking(): void {
    this.lastCloudGarmentIds = null;
    this.lastCloudGarmentCount = null;
  }

  // --- Garments ---
  public getGarments(): Garment[] {
    return this.getCachedArray<Garment>(STORAGE_KEYS.USER_GARMENTS);
  }

  public saveGarment(garment: Garment): Garment {
    const garments = this.getGarments();
    const index = garments.findIndex((g) => g.id === garment.id);
    let updated: Garment[];
    let savedItem: Garment;
    if (index >= 0) {
      updated = [...garments];
      savedItem = { ...garment, updatedAt: new Date().toISOString() };
      updated[index] = savedItem;
    } else {
      savedItem = {
        ...garment,
        createdAt: garment.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updated = [savedItem, ...garments];
    }
    this.addIdsToSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, [savedItem.id]);
    this.persistGarments(updated);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .upsertGarment(savedItem, { isKnownNew: index < 0 })
        .then(() => {
          this.markGarmentsSynced([savedItem.id]);
        })
        .catch((e) => {
          console.error(e);
          firestoreSync.notifySyncError(
            'No s’ha pogut desar la peça al núvol. Es manté guardada en local i pendent de sincronitzar.'
          );
        });
    }
    return savedItem;
  }

  public deleteGarment(id: string): void {
    const garments = this.getGarments().filter((g) => g.id !== id);
    const canon = sanitizeFirestoreId(id, 'garment');
    this.removeIdsFromSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, [id, canon]);
    this.persistGarments(garments);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeGarment(id).catch((e) => {
        console.error(e);
        firestoreSync.notifySyncError('No s’ha pogut eliminar la peça del núvol.');
      });
    }
  }

  public duplicateGarment(id: string): Garment | null {
    const garments = this.getGarments();
    const original = garments.find((g) => g.id === id);
    if (!original) return null;

    const copy: Garment = {
      ...original,
      id: `garment_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: `${original.name} (Còpia)`,
      wearCount: 0,
      lastWornDate: undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.addIdsToSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, [copy.id]);
    this.persistGarments([copy, ...garments]);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .upsertGarment(copy, { isKnownNew: true })
        .then(() => {
          this.markGarmentsSynced([copy.id]);
        })
        .catch((e) => {
          console.error(e);
          firestoreSync.notifySyncError(
            'No s’ha pogut desar la còpia al núvol. Es manté guardada en local.'
          );
        });
    }
    return copy;
  }

  private persistGarments(garments: Garment[]): void {
    this.safeSetItem(STORAGE_KEYS.USER_GARMENTS, JSON.stringify(garments));
    this.dispatchStorageUpdated();
  }

  public setGarmentsFromCloud(cloudGarments: Garment[], fromCache = false): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_GARMENTS);
    const uid = firestoreSync.getUid() || '';
    const seenUid = this.safeGetItem(STORAGE_KEYS.CLOUD_GARMENTS_SEEN_UID) || '';
    const cloudAlreadyHadGarments = Boolean(uid && seenUid === uid);

    if (cloudGarments.length > 0 && uid) {
      this.safeSetItem(STORAGE_KEYS.CLOUD_GARMENTS_SEEN_UID, uid);
    }

    const confirmedCloudIds = uid ? this.getConfirmedCloudIdsForUid(uid) : undefined;
    const localGarments = this.getGarments();
    const dirtyIds = this.getIdSet(STORAGE_KEYS.DIRTY_GARMENT_IDS);
    const pendingDeletedIds = this.getIdSet(STORAGE_KEYS.DELETED_GARMENT_IDS);

    const { merged, resolvedDirtyIds, resolvedDeletedIds } = mergeCloudAndLocalGarments(
      localGarments,
      cloudGarments,
      dirtyIds,
      pendingDeletedIds,
      cloudAlreadyHadGarments,
      confirmedCloudIds
    );

    if (resolvedDirtyIds.length > 0) {
      this.removeIdsFromSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, resolvedDirtyIds);
    }
    if (resolvedDeletedIds.length > 0) {
      this.safeRemoveItem(STORAGE_KEYS.DELETED_GARMENT_IDS);
    }

    const nextCloudSet = new Set<string>();
    cloudGarments.forEach((g) => {
      nextCloudSet.add(g.id);
      nextCloudSet.add(getGarmentCanonicalKey(g));
    });
    this.lastCloudGarmentIds = nextCloudSet;
    this.lastCloudGarmentCount = cloudGarments.length;

    if (uid && !fromCache) {
      this.setConfirmedCloudIdsForUid(uid, Array.from(nextCloudSet));
    }

    this.persistGarments(merged);
  }

  // --- Outfits ---
  public getOutfits(): Outfit[] {
    return this.getCachedArray<Outfit>(STORAGE_KEYS.USER_OUTFITS);
  }

  public saveOutfit(outfit: Outfit): Outfit {
    const outfits = this.getOutfits();
    const index = outfits.findIndex((o) => o.id === outfit.id);
    let updated: Outfit[];
    let savedOutfit: Outfit;
    if (index >= 0) {
      updated = [...outfits];
      savedOutfit = outfit;
      updated[index] = savedOutfit;
    } else {
      savedOutfit = {
        ...outfit,
        createdAt: outfit.createdAt || new Date().toISOString(),
      };
      updated = [savedOutfit, ...outfits];
    }
    this.persistOutfits(updated);
    const nextStats = updateRotationStatsOnSavedOutfits(this.getGarmentRotationStats(), updated);
    this.saveGarmentRotationStats(nextStats, false);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertOutfit(savedOutfit).catch((e) => {
        console.error(e);
        firestoreSync.notifySyncError('No s’ha pogut desar l’outfit al núvol.');
      });
      void firestoreSync
        .saveRecommendationProfile(this.getPersonalPreferencesProfile(), nextStats)
        .catch((e) => console.error(e));
    }
    return savedOutfit;
  }

  public deleteOutfit(id: string): void {
    const outfits = this.getOutfits().filter((o) => o.id !== id);
    this.persistOutfits(outfits);
    const nextStats = updateRotationStatsOnSavedOutfits(this.getGarmentRotationStats(), outfits);
    this.saveGarmentRotationStats(nextStats, false);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeOutfit(id).catch((e) => {
        console.error(e);
        firestoreSync.notifySyncError('No s’ha pogut eliminar l’outfit del núvol.');
      });
      void firestoreSync
        .saveRecommendationProfile(this.getPersonalPreferencesProfile(), nextStats)
        .catch((e) => console.error(e));
    }
  }

  public duplicateOutfit(id: string): Outfit | null {
    const outfits = this.getOutfits();
    const original = outfits.find((o) => o.id === id);
    if (!original) return null;

    const copy: Outfit = {
      ...original,
      id: `outfit_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: `${original.name} (Còpia)`,
      wearCount: 0,
      lastWornDate: undefined,
      createdAt: new Date().toISOString(),
    };
    this.persistOutfits([copy, ...outfits]);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertOutfit(copy).catch((e) => {
        console.error(e);
        firestoreSync.notifySyncError('No s’ha pogut desar la còpia de l’outfit al núvol.');
      });
    }
    return copy;
  }

  public recordOutfitWorn(outfitId: string): void {
    const outfits = this.getOutfits();
    const outfitIdx = outfits.findIndex((o) => o.id === outfitId);
    if (outfitIdx < 0) return;

    const now = new Date().toISOString().split('T')[0];
    const updatedOutfit: Outfit = {
      ...outfits[outfitIdx],
      wearCount: (outfits[outfitIdx].wearCount || 0) + 1,
      lastWornDate: now,
    };
    outfits[outfitIdx] = updatedOutfit;
    this.persistOutfits(outfits);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertOutfit(updatedOutfit).catch((e) => console.error(e));
    }

    const garmentIds = new Set(
      [
        updatedOutfit.topId,
        updatedOutfit.bottomId,
        updatedOutfit.onePieceId,
        updatedOutfit.midLayerId,
        updatedOutfit.outerwearId,
        updatedOutfit.footwearId,
        updatedOutfit.bagId,
        ...(updatedOutfit.accessoryIds || []),
      ].filter(Boolean) as string[]
    );

    const wearUpdatedAt = new Date().toISOString();
    const garments = this.getGarments().map((g) => {
      if (!garmentIds.has(g.id)) return g;
      const nextWearCount = (g.wearCount || 0) + 1;
      const updatedGarment: Garment = {
        ...g,
        wearCount: nextWearCount,
        lastWornDate: now,
        updatedAt: wearUpdatedAt,
      };
      if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
        void firestoreSync
          .incrementGarmentWear(updatedGarment, nextWearCount, now)
          .catch((e) => console.error(e));
      }
      return updatedGarment;
    });
    this.persistGarments(garments);
  }

  private persistOutfits(outfits: Outfit[]): void {
    this.safeSetItem(STORAGE_KEYS.USER_OUTFITS, JSON.stringify(outfits));
    this.dispatchStorageUpdated();
  }

  public setOutfitsFromCloud(outfits: Outfit[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_OUTFITS);
    this.persistOutfits(outfits);
  }

  // --- Proposed AI Outfits ---
  public getProposedOutfits(): ProposedOutfit[] {
    return this.getCachedArray<ProposedOutfit>(STORAGE_KEYS.PROPOSED_OUTFITS);
  }

  public saveProposedOutfits(proposals: ProposedOutfit[]): void {
    this.safeSetItem(STORAGE_KEYS.PROPOSED_OUTFITS, JSON.stringify(proposals));
    const nextStats = updateRotationStatsOnOpenProposals(this.getGarmentRotationStats(), proposals);
    this.saveGarmentRotationStats(nextStats, false);
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.syncProposedOutfits(proposals).catch((e) => console.error(e));
      void firestoreSync
        .saveRecommendationProfile(this.getPersonalPreferencesProfile(), nextStats)
        .catch((e) => console.error(e));
    }
  }

  public setProposalsFromCloud(proposals: ProposedOutfit[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.PROPOSED_OUTFITS);
    this.safeSetItem(STORAGE_KEYS.PROPOSED_OUTFITS, JSON.stringify(proposals));
    const nextStats = updateRotationStatsOnOpenProposals(this.getGarmentRotationStats(), proposals);
    this.saveGarmentRotationStats(nextStats, false);
    this.dispatchStorageUpdated();
  }

  public getDislikedProposals(): DislikedProposalRecord[] {
    return this.getCachedArray<DislikedProposalRecord>(STORAGE_KEYS.DISLIKED_PROPOSALS);
  }

  private getPositiveOutfitsForLearning(): Array<{
    items: Garment[];
    style?: string;
    occasion?: OccasionKey | string;
    strength?: 'like' | 'love';
  }> {
    const byId = new Map<string, Garment>(this.getGarments().map((g) => [g.id, g]));
    const results: Array<{
      items: Garment[];
      style?: string;
      occasion?: OccasionKey | string;
      strength?: 'like' | 'love';
    }> = [];
    for (const o of this.getOutfits()) {
      if (o.feedback === 'dislike') continue;
      if (o.feedback === 'love' || o.feedback === 'like' || o.favorite || o.rating >= 4) {
        const items = extractGarmentIdsFromLook(o)
          .map((id) => byId.get(id))
          .filter((g): g is Garment => Boolean(g));
        if (items.length > 0) {
          results.push({
            items,
            style: o.style,
            occasion: o.occasion,
            strength: o.feedback === 'love' || o.favorite ? 'love' : 'like',
          });
        }
      }
    }
    for (const p of this.getProposedOutfits()) {
      if (p.feedback === 'love' || p.feedback === 'like') {
        const items = extractGarmentIdsFromLook(p)
          .map((id) => byId.get(id))
          .filter((g): g is Garment => Boolean(g));
        if (items.length > 0) {
          results.push({
            items,
            style: p.style,
            occasion: p.occasion,
            strength: p.feedback,
          });
        }
      }
    }
    return results;
  }

  public addDislikedProposal(
    outfit: OutfitSignatureInput & { title?: string; name?: string; style?: string; occasion?: OccasionKey },
    details?: DislikeFeedbackPayload
  ): void {
    const exactSignature = getOutfitExactSignature(outfit);
    const coreSignature = getOutfitCoreSignature(outfit);
    const existing = this.getDislikedProposals();
    const existingIdx = existing.findIndex(
      (d) => d.exactSignature === exactSignature && d.coreSignature === coreSignature
    );
    const prev = existingIdx >= 0 ? existing[existingIdx] : undefined;
    const nowIso = new Date().toISOString();

    const mergeUnique = (a?: string[], b?: string[]): string[] | undefined => {
      const combined = Array.from(new Set([...(a || []), ...(b || [])])).filter(Boolean);
      return combined.length > 0 ? combined : undefined;
    };

    const resolvedReasons = mergeUnique(prev?.reasons as string[] | undefined, details?.reasons as string[] | undefined) as
      | DislikeReasonCode[]
      | undefined;
    const resolvedItemIds = mergeUnique(
      prev?.itemIds,
      details?.itemIds && details.itemIds.length > 0
        ? details.itemIds
        : extractGarmentIdsFromLook(outfit)
    );
    const resolvedProblemIds = mergeUnique(prev?.problematicGarmentIds, details?.problematicGarmentIds);
    const resolvedColorPairs = mergeUnique(prev?.colorPairs, details?.colorPairs);
    const resolvedSubcatPairs = mergeUnique(prev?.subcategoryPairs, details?.subcategoryPairs);
    const resolvedSeasons = mergeUnique(prev?.seasons as string[] | undefined, details?.seasons as string[] | undefined) as
      | Season[]
      | undefined;

    const nextRejectionCount = prev ? Math.min(1000, (Number(prev.rejectionCount) || 1) + 1) : 1;

    const newRecord: DislikedProposalRecord = {
      ...(prev?.id ? { id: prev.id } : {}),
      exactSignature,
      coreSignature,
      title: outfit.title || outfit.name || prev?.title || '',
      createdAt: prev?.createdAt || nowIso,
      rejectionCount: nextRejectionCount,
      lastRejectedAt: nowIso,
      ...(resolvedReasons ? { reasons: resolvedReasons } : {}),
      ...(details?.note?.trim()
        ? { note: details.note.trim() }
        : prev?.note
        ? { note: prev.note }
        : {}),
      ...(details?.occasion || prev?.occasion ? { occasion: details?.occasion || prev?.occasion } : {}),
      ...(details?.style || outfit.style || prev?.style
        ? { style: details?.style || outfit.style || prev?.style }
        : {}),
      ...(resolvedSeasons ? { seasons: resolvedSeasons } : {}),
      ...(resolvedItemIds ? { itemIds: resolvedItemIds } : {}),
      ...(resolvedProblemIds ? { problematicGarmentIds: resolvedProblemIds } : {}),
      ...(resolvedColorPairs ? { colorPairs: resolvedColorPairs } : {}),
      ...(resolvedSubcatPairs ? { subcategoryPairs: resolvedSubcatPairs } : {}),
      ...(details?.summaryRule?.trim()
        ? { summaryRule: details.summaryRule.trim() }
        : prev?.summaryRule
        ? { summaryRule: prev.summaryRule }
        : {}),
    };

    const filtered = existing.filter((_, idx) => idx !== existingIdx);
    const next: DislikedProposalRecord[] = [newRecord, ...filtered].slice(0, 200);
    this.safeSetItem(STORAGE_KEYS.DISLIKED_PROPOSALS, JSON.stringify(next));

    // Update independent PersonalPreferencesProfile (targeted dimension learning only)
    const garmentsById = new Map<string, Garment>(this.getGarments().map((g) => [g.id, g]));
    const involvedIds = resolvedItemIds || extractGarmentIdsFromLook(outfit);
    const involvedItems = involvedIds
      .map((id) => garmentsById.get(id))
      .filter((g): g is Garment => Boolean(g));
    const updatedProfile = applyDislikeLearningToProfile(this.getPersonalPreferencesProfile(), {
      reasons: details?.reasons && details.reasons.length > 0 ? details.reasons : ['not_for_me'],
      items: involvedItems,
      problematicGarmentIds: details?.problematicGarmentIds,
      occasion: details?.occasion || outfit.occasion,
      style: details?.style || outfit.style,
    });
    this.savePersonalPreferencesProfile(updatedProfile, false);

    // Update GarmentRotationStats negative rating on involved garments
    const updatedStats = updateRotationStatsOnFeedback(
      this.getGarmentRotationStats(),
      involvedIds,
      'dislike'
    );
    this.saveGarmentRotationStats(updatedStats, false);

    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertDislikedProposal(newRecord).catch((e) => console.error(e));
      void firestoreSync
        .saveRecommendationProfile(updatedProfile, updatedStats)
        .catch((e) => console.error(e));
    }
  }

  public removeDislikedProposal(record: DislikedProposalRecord): void {
    const next = this.getDislikedProposals().filter(
      (d) =>
        !(
          d.exactSignature === record.exactSignature &&
          d.coreSignature === record.coreSignature
        )
    );
    this.safeSetItem(STORAGE_KEYS.DISLIKED_PROPOSALS, JSON.stringify(next));

    // Rebuild feedback-derived rules preserving all manual rules intact
    const rebuiltProfile = rebuildFeedbackRulesPreservingManual(
      this.getPersonalPreferencesProfile(),
      next,
      this.getPositiveOutfitsForLearning(),
      this.getGarments()
    );
    this.savePersonalPreferencesProfile(rebuiltProfile, false);

    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeDislikedProposal(record).catch((e) => console.error(e));
      void firestoreSync
        .saveRecommendationProfile(rebuiltProfile, this.getGarmentRotationStats())
        .catch((e) => console.error(e));
    }
  }

  public setDislikedProposalsFromCloud(records: DislikedProposalRecord[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.DISLIKED_PROPOSALS);
    this.safeSetItem(STORAGE_KEYS.DISLIKED_PROPOSALS, JSON.stringify(records));
    this.dispatchStorageUpdated();
  }

  // --- Shopping Items ---
  public getShoppingItems(): ShoppingItem[] {
    return this.getCachedArray<ShoppingItem>(STORAGE_KEYS.USER_SHOPPING);
  }

  public saveShoppingItem(item: ShoppingItem): ShoppingItem {
    const items = this.getShoppingItems();
    const index = items.findIndex((i) => i.id === item.id);
    let updated: ShoppingItem[];
    let savedItem: ShoppingItem;
    if (index >= 0) {
      updated = [...items];
      savedItem = item;
      updated[index] = savedItem;
    } else {
      savedItem = { ...item, createdAt: item.createdAt || new Date().toISOString() };
      updated = [savedItem, ...items];
    }
    this.persistShopping(updated);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertShoppingItem(savedItem).catch((e) => console.error(e));
    }
    return savedItem;
  }

  public saveShoppingItemsBatch(newItems: ShoppingItem[]): void {
    if (newItems.length === 0) return;
    const current = [...this.getShoppingItems()];
    const toSync: ShoppingItem[] = [];

    for (const item of newItems) {
      const idx = current.findIndex((i) => i.id === item.id);
      if (idx >= 0) {
        current[idx] = item;
        toSync.push(item);
      } else {
        const saved: ShoppingItem = {
          ...item,
          createdAt: item.createdAt || new Date().toISOString(),
        };
        current.unshift(saved);
        toSync.push(saved);
      }
    }

    this.persistShopping(current);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      for (const savedItem of toSync) {
        void firestoreSync.upsertShoppingItem(savedItem).catch((e) => console.error(e));
      }
    }
  }

  public deleteShoppingItem(id: string): void {
    const items = this.getShoppingItems().filter((i) => i.id !== id);
    this.persistShopping(items);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeShoppingItem(id).catch((e) => console.error(e));
    }
  }

  public deleteShoppingItemsBatch(ids: string[]): void {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const items = this.getShoppingItems().filter((i) => !idSet.has(i.id));
    this.persistShopping(items);
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      for (const id of ids) {
        void firestoreSync.removeShoppingItem(id).catch((e) => console.error(e));
      }
    }
  }

  private persistShopping(items: ShoppingItem[]): void {
    this.safeSetItem(STORAGE_KEYS.USER_SHOPPING, JSON.stringify(items));
    this.dispatchStorageUpdated();
  }

  public setShoppingItemsFromCloud(items: ShoppingItem[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_SHOPPING);
    this.persistShopping(items);
  }

  // --- Inspirations ---
  public getInspirations(): InspirationLook[] {
    return this.getCachedArray<InspirationLook>(STORAGE_KEYS.USER_INSPIRATIONS);
  }

  public saveInspiration(look: InspirationLook): InspirationLook {
    const looks = this.getInspirations();
    const index = looks.findIndex((l) => l.id === look.id);
    let updated: InspirationLook[];
    let savedLook: InspirationLook;
    if (index >= 0) {
      updated = [...looks];
      savedLook = look;
      updated[index] = savedLook;
    } else {
      savedLook = { ...look, createdAt: look.createdAt || new Date().toISOString() };
      updated = [savedLook, ...looks];
    }
    this.safeSetItem(STORAGE_KEYS.USER_INSPIRATIONS, JSON.stringify(updated));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertInspiration(savedLook).catch((e) => console.error(e));
    }
    return savedLook;
  }

  public deleteInspiration(id: string): void {
    const looks = this.getInspirations().filter((l) => l.id !== id);
    this.safeSetItem(STORAGE_KEYS.USER_INSPIRATIONS, JSON.stringify(looks));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeInspiration(id).catch((e) => console.error(e));
    }
  }

  public setInspirationsFromCloud(looks: InspirationLook[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_INSPIRATIONS);
    this.safeSetItem(STORAGE_KEYS.USER_INSPIRATIONS, JSON.stringify(looks));
    this.dispatchStorageUpdated();
  }

  // --- Style Preferences ---
  public getPreferences(): StylePreferences {
    const raw = this.safeGetItem(STORAGE_KEYS.USER_PREFERENCES);
    const saved = this.safeParse<Partial<StylePreferences>>(raw, {});
    return {
      ...DEFAULT_PREFERENCES,
      ...saved,
      favoriteStores:
        saved.favoriteStores && saved.favoriteStores.length > 0
          ? saved.favoriteStores
          : DEFAULT_PREFERENCES.favoriteStores,
      preferredSeasons:
        saved.preferredSeasons && saved.preferredSeasons.length > 0
          ? saved.preferredSeasons
          : DEFAULT_PREFERENCES.preferredSeasons,
    };
  }

  public savePreferences(prefs: StylePreferences): void {
    const currentProfile = this.getPersonalPreferencesProfile();
    const mergedPrefs = deriveLegacyStylePreferencesFromProfile(currentProfile, prefs);
    this.safeSetItem(STORAGE_KEYS.USER_PREFERENCES, JSON.stringify(mergedPrefs));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .savePreferences(mergedPrefs, this.getLanguage())
        .catch((e) => {
          console.error(e);
          firestoreSync.notifySyncError(
            e instanceof Error ? e.message : "No s'han pogut sincronitzar les preferències."
          );
        });
    }
  }

  public setPreferencesFromCloud(prefs: StylePreferences, _language?: Language): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_PREFERENCES);
    const nextJson = JSON.stringify(prefs);
    const prevPrefsRaw = this.safeGetItem(STORAGE_KEYS.USER_PREFERENCES);
    const prevLang = this.safeGetItem(STORAGE_KEYS.LANGUAGE);
    if (prevPrefsRaw === nextJson && prevLang === 'ca') {
      return;
    }
    this.safeSetItem(STORAGE_KEYS.USER_PREFERENCES, nextJson);
    this.safeSetItem(STORAGE_KEYS.LANGUAGE, 'ca');
    this.dispatchStorageUpdated();
  }

  // --- Independent PersonalPreferencesProfile & GarmentRotationStats ---
  public getPersonalPreferencesProfile(): PersonalPreferencesProfile {
    const raw = this.safeGetItem(STORAGE_KEYS.PERSONAL_PREFERENCES);
    if (!raw) {
      return syncManualStylePreferencesIntoProfile(this.getPreferences(), null, {
        isExplicitUserSave: false,
      });
    }
    const parsed = this.safeParse<PersonalPreferencesProfile | null>(raw, null);
    if (!parsed || typeof parsed !== 'object') {
      return syncManualStylePreferencesIntoProfile(this.getPreferences(), null, {
        isExplicitUserSave: false,
      });
    }
    return cloneProfile(parsed);
  }

  public savePersonalPreferencesProfile(
    profile: PersonalPreferencesProfile,
    syncCloud = true
  ): PersonalPreferencesProfile {
    const next: PersonalPreferencesProfile = {
      ...cloneProfile(profile),
      updatedAt: new Date().toISOString(),
    };
    this.safeSetItem(STORAGE_KEYS.PERSONAL_PREFERENCES, JSON.stringify(next));
    const currentLegacy = this.getPreferences();
    const derivedLegacy = deriveLegacyStylePreferencesFromProfile(next, currentLegacy);
    const legacyChanged = JSON.stringify(currentLegacy) !== JSON.stringify(derivedLegacy);
    if (legacyChanged) {
      this.safeSetItem(STORAGE_KEYS.USER_PREFERENCES, JSON.stringify(derivedLegacy));
    }
    this.dispatchStorageUpdated();
    if (syncCloud && !isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      const rev = ++this.localProfileRevision;
      this.lastLocalProfileSaveMs = Date.now();
      this.safeSetItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES, '1');
      void firestoreSync
        .saveRecommendationProfile(next, this.getGarmentRotationStats())
        .then(() => {
          if (this.localProfileRevision === rev) {
            this.safeRemoveItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES);
          }
        })
        .catch((e) => {
          console.error(e);
          firestoreSync.notifySyncError(
            e instanceof Error ? e.message : "No s'ha pogut sincronitzar el perfil d'estil."
          );
        });
      if (legacyChanged) {
        void firestoreSync
          .savePreferences(derivedLegacy, this.getLanguage())
          .catch((e) => {
            console.error(e);
            firestoreSync.notifySyncError(
              e instanceof Error ? e.message : "No s'han pogut sincronitzar les preferències."
            );
          });
      }
    }
    return next;
  }

  public syncDirtyPersonalProfileToCloud(): void {
    if (!this.isPersonalProfileDirty() || isDevPreviewOrigin() || !firestoreSync.isSignedIn()) {
      return;
    }
    const rev = ++this.localProfileRevision;
    const latest = this.getPersonalPreferencesProfile();
    void firestoreSync
      .saveRecommendationProfile(latest, this.getGarmentRotationStats())
      .then(() => {
        if (this.localProfileRevision === rev) {
          this.safeRemoveItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES);
        }
      })
      .catch((e) => {
        console.error(e);
      });
  }

  public setPersonalPreferencesProfileFromCloud(profile: PersonalPreferencesProfile): void {
    const existingRaw = this.safeGetItem(STORAGE_KEYS.PERSONAL_PREFERENCES);
    const existing = existingRaw
      ? this.safeParse<PersonalPreferencesProfile | null>(existingRaw, null)
      : null;
    const outcome = reconcileCloudPersonalProfile({
      existingRaw,
      existingProfile: existing,
      cloudProfile: profile,
      isDirty: this.isPersonalProfileDirty(),
      lastLocalSaveMs: this.lastLocalProfileSaveMs,
    });
    if (outcome.action === 'ignore') {
      return;
    }
    this.cloudHydratedKeys.add(STORAGE_KEYS.PERSONAL_PREFERENCES);
    if (outcome.action === 'noop' || !outcome.nextJson) {
      return;
    }
    this.safeSetItem(STORAGE_KEYS.PERSONAL_PREFERENCES, outcome.nextJson);
    this.dispatchStorageUpdated();
  }

  public getGarmentRotationStats(): Record<string, GarmentRotationStats> {
    const raw = this.safeGetItem(STORAGE_KEYS.GARMENT_ROTATION_STATS);
    if (!raw) return {};
    const parsed = this.safeParse<Record<string, GarmentRotationStats> | null>(raw, null);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return cloneRotationStatsMap(parsed);
  }

  public saveGarmentRotationStats(
    stats: Record<string, GarmentRotationStats>,
    syncCloud = true
  ): Record<string, GarmentRotationStats> {
    const next = cloneRotationStatsMap(stats);
    this.safeSetItem(STORAGE_KEYS.GARMENT_ROTATION_STATS, JSON.stringify(next));
    if (syncCloud) {
      this.dispatchStorageUpdated();
      if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
        const rev = ++this.localProfileRevision;
        this.lastLocalProfileSaveMs = Date.now();
        void firestoreSync
          .saveRecommendationProfile(this.getPersonalPreferencesProfile(), next)
          .then(() => {
            if (this.localProfileRevision === rev) {
              this.safeRemoveItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES);
            }
          })
          .catch((e) => {
            console.error(e);
            firestoreSync.notifySyncError(
              e instanceof Error ? e.message : "No s'han pogut sincronitzar les estadístiques."
            );
          });
      }
    }
    return next;
  }

  public setGarmentRotationStatsFromCloud(stats: Record<string, GarmentRotationStats>): void {
    const nextJson = JSON.stringify(cloneRotationStatsMap(stats));
    const existingRaw = this.safeGetItem(STORAGE_KEYS.GARMENT_ROTATION_STATS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.GARMENT_ROTATION_STATS);
    if (existingRaw === nextJson) {
      return;
    }
    this.safeSetItem(STORAGE_KEYS.GARMENT_ROTATION_STATS, nextJson);
    this.dispatchStorageUpdated();
  }

  public recordGeneratedProposalsStats(
    eligibleGarmentIds: string[],
    generatedProposals: ProposedOutfit[],
    allOpenProposals: ProposedOutfit[]
  ): Record<string, GarmentRotationStats> {
    const next = updateRotationStatsOnGenerated(
      this.getGarmentRotationStats(),
      eligibleGarmentIds,
      generatedProposals,
      allOpenProposals
    );
    return this.saveGarmentRotationStats(next, true);
  }

  public refreshOpenProposalsRotationStats(
    openProposals: ProposedOutfit[],
    syncCloud = true
  ): Record<string, GarmentRotationStats> {
    const next = updateRotationStatsOnOpenProposals(this.getGarmentRotationStats(), openProposals);
    return this.saveGarmentRotationStats(next, syncCloud);
  }

  public recordProposalFeedbackStats(
    garmentIds: string[],
    feedback: 'like' | 'love' | 'dislike'
  ): Record<string, GarmentRotationStats> {
    const next = updateRotationStatsOnFeedback(
      this.getGarmentRotationStats(),
      garmentIds,
      feedback
    );
    return this.saveGarmentRotationStats(next, true);
  }

  public recordPositiveOutfitLearning(input: {
    items: Garment[];
    style?: string;
    occasion?: OccasionKey | string;
    strength?: 'like' | 'love';
  }): PersonalPreferencesProfile {
    const next = applyPositiveFeedbackToProfile(this.getPersonalPreferencesProfile(), input);
    return this.savePersonalPreferencesProfile(next, true);
  }

  public refreshSavedOutfitsRotationStats(
    outfits: Outfit[],
    syncCloud = true
  ): Record<string, GarmentRotationStats> {
    const next = updateRotationStatsOnSavedOutfits(this.getGarmentRotationStats(), outfits);
    return this.saveGarmentRotationStats(next, syncCloud);
  }

  // --- Virtual Try-On History ---
  public getTryOnHistory(): VirtualTryOnAssessment[] {
    return this.getCachedArray<VirtualTryOnAssessment>(STORAGE_KEYS.USER_TRYONS);
  }

  public saveTryOnAssessment(entry: VirtualTryOnAssessment): void {
    const existing = this.getTryOnHistory();
    const updated = [entry, ...existing].slice(0, 20);
    this.safeSetItem(STORAGE_KEYS.USER_TRYONS, JSON.stringify(updated));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.upsertTryOn(entry).catch((e) => console.error(e));
    }
  }

  public deleteTryOnAssessment(id: string): void {
    const updated = this.getTryOnHistory().filter((t) => t.id !== id);
    this.safeSetItem(STORAGE_KEYS.USER_TRYONS, JSON.stringify(updated));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync.removeTryOn(id).catch((e) => console.error(e));
    }
  }

  public setTryOnHistoryFromCloud(entries: VirtualTryOnAssessment[]): void {
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_TRYONS);
    this.safeSetItem(STORAGE_KEYS.USER_TRYONS, JSON.stringify(entries));
    this.dispatchStorageUpdated();
  }

  // --- Fons d'armari (Reference Wardrobe) & Duplicate Overrides ---
  public getReferenceWardrobeProfile(): ReferenceWardrobeProfile {
    const raw = this.safeGetItem(STORAGE_KEYS.USER_REFERENCE_WARDROBE);
    if (!raw) {
      return createDefaultReferenceWardrobeProfile();
    }
    const parsed = this.safeParse<Partial<ReferenceWardrobeProfile> | null>(raw, null);
    if (!parsed || !Array.isArray(parsed.entries)) {
      return createDefaultReferenceWardrobeProfile();
    }
    return migrateAndEnrichReferenceProfile(parsed);
  }

  public saveReferenceWardrobeProfile(profile: ReferenceWardrobeProfile): ReferenceWardrobeProfile {
    const next: ReferenceWardrobeProfile = {
      ...profile,
      id: 'reference_wardrobe',
      updatedAt: new Date().toISOString(),
    };
    this.safeSetItem(STORAGE_KEYS.USER_REFERENCE_WARDROBE, JSON.stringify(next));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .saveReferenceWardrobe(next, this.getDismissedDuplicates())
        .catch((e) => console.error(e));
    }
    return next;
  }

  public resetReferenceWardrobeProfile(): ReferenceWardrobeProfile {
    const fresh = createDefaultReferenceWardrobeProfile();
    return this.saveReferenceWardrobeProfile(fresh);
  }

  public getDismissedDuplicates(): DismissedDuplicateRule[] {
    return this.getCachedArray<DismissedDuplicateRule>(STORAGE_KEYS.DISMISSED_DUPLICATES);
  }

  public setDuplicateRule(rule: DismissedDuplicateRule): DismissedDuplicateRule[] {
    const current = this.getDismissedDuplicates().filter((d) => d.pairKey !== rule.pairKey);
    const next = [rule, ...current].slice(0, 200);
    this.safeSetItem(STORAGE_KEYS.DISMISSED_DUPLICATES, JSON.stringify(next));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .saveReferenceWardrobe(this.getReferenceWardrobeProfile(), next)
        .catch((e) => console.error(e));
    }
    return next;
  }

  public restoreDuplicateRule(pairKey: string): DismissedDuplicateRule[] {
    const next = this.getDismissedDuplicates().filter((d) => d.pairKey !== pairKey);
    this.safeSetItem(STORAGE_KEYS.DISMISSED_DUPLICATES, JSON.stringify(next));
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin() && firestoreSync.isSignedIn()) {
      void firestoreSync
        .saveReferenceWardrobe(this.getReferenceWardrobeProfile(), next)
        .catch((e) => console.error(e));
    }
    return next;
  }

  public setReferenceWardrobeFromCloud(
    profile: ReferenceWardrobeProfile,
    dismissed: DismissedDuplicateRule[]
  ): void {
    const migrated = migrateAndEnrichReferenceProfile(profile);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_REFERENCE_WARDROBE);
    this.cloudHydratedKeys.add(STORAGE_KEYS.DISMISSED_DUPLICATES);
    this.safeSetItem(STORAGE_KEYS.USER_REFERENCE_WARDROBE, JSON.stringify(migrated));
    this.safeSetItem(STORAGE_KEYS.DISMISSED_DUPLICATES, JSON.stringify(dismissed));
    this.dispatchStorageUpdated();
  }

  // --- Language ---
  public getLanguage(): Language {
    return 'ca';
  }

  public setLanguage(_lang: Language): void {
    this.safeSetItem(STORAGE_KEYS.LANGUAGE, 'ca');
    window.dispatchEvent(new Event('mcw_language_changed'));
  }

  // --- Backup & Restore ---
  public getBackupSummary() {
    return {
      garments: this.getGarments().length,
      outfits: this.getOutfits().length,
      proposedOutfits: this.getProposedOutfits().length,
      dislikedProposals: this.getDislikedProposals().length,
      shoppingItems: this.getShoppingItems().length,
      inspirations: this.getInspirations().length,
      tryOnHistory: this.getTryOnHistory().length,
    };
  }

  public exportData(): string {
    const payload = {
      app: 'MY_CAPSULE_WARDROBE',
      version: '2.2',
      exportedAt: new Date().toISOString(),
      garments: this.getGarments(),
      outfits: this.getOutfits(),
      proposedOutfits: this.getProposedOutfits(),
      dislikedProposals: this.getDislikedProposals(),
      shoppingItems: this.getShoppingItems(),
      preferences: this.getPreferences(),
      personalPreferences: this.getPersonalPreferencesProfile(),
      garmentRotationStats: this.getGarmentRotationStats(),
      referenceWardrobe: this.getReferenceWardrobeProfile(),
      dismissedDuplicates: this.getDismissedDuplicates(),
      inspirations: this.getInspirations(),
      tryOnHistory: this.getTryOnHistory(),
      language: this.getLanguage(),
    };
    return JSON.stringify(payload, null, 2);
  }

  public importDataWithSummary(jsonString: string): {
    success: boolean;
    error?: string;
    counts?: {
      garments: number;
      outfits: number;
      proposedOutfits: number;
      dislikedProposals: number;
      shoppingItems: number;
      inspirations: number;
      tryOnHistory: number;
    };
  } {
    try {
      const parsed = JSON.parse(jsonString);
      if (!parsed || typeof parsed !== 'object') {
        return { success: false, error: 'invalid_json' };
      }

      const counts = {
        garments: 0,
        outfits: 0,
        proposedOutfits: 0,
        dislikedProposals: 0,
        shoppingItems: 0,
        inspirations: 0,
        tryOnHistory: 0,
      };

      if (parsed.garments && Array.isArray(parsed.garments)) {
        this.safeSetItem(STORAGE_KEYS.USER_GARMENTS, JSON.stringify(parsed.garments));
        const importedDirtyIds = parsed.garments
          .map((g: any) => (typeof g?.id === 'string' ? g.id : ''))
          .filter(Boolean);
        this.addIdsToSet(STORAGE_KEYS.DIRTY_GARMENT_IDS, importedDirtyIds);
        counts.garments = parsed.garments.length;
      }
      if (parsed.outfits && Array.isArray(parsed.outfits)) {
        this.safeSetItem(STORAGE_KEYS.USER_OUTFITS, JSON.stringify(parsed.outfits));
        counts.outfits = parsed.outfits.length;
      }
      if (parsed.proposedOutfits && Array.isArray(parsed.proposedOutfits)) {
        this.safeSetItem(
          STORAGE_KEYS.PROPOSED_OUTFITS,
          JSON.stringify(parsed.proposedOutfits)
        );
        counts.proposedOutfits = parsed.proposedOutfits.length;
      }
      if (parsed.dislikedProposals && Array.isArray(parsed.dislikedProposals)) {
        this.safeSetItem(
          STORAGE_KEYS.DISLIKED_PROPOSALS,
          JSON.stringify(parsed.dislikedProposals)
        );
        counts.dislikedProposals = parsed.dislikedProposals.length;
      }
      if (parsed.shoppingItems && Array.isArray(parsed.shoppingItems)) {
        this.safeSetItem(STORAGE_KEYS.USER_SHOPPING, JSON.stringify(parsed.shoppingItems));
        counts.shoppingItems = parsed.shoppingItems.length;
      }
      if (parsed.inspirations && Array.isArray(parsed.inspirations)) {
        this.safeSetItem(STORAGE_KEYS.USER_INSPIRATIONS, JSON.stringify(parsed.inspirations));
        counts.inspirations = parsed.inspirations.length;
      }
      if (parsed.tryOnHistory && Array.isArray(parsed.tryOnHistory)) {
        this.safeSetItem(STORAGE_KEYS.USER_TRYONS, JSON.stringify(parsed.tryOnHistory));
        counts.tryOnHistory = parsed.tryOnHistory.length;
      }
      if (parsed.preferences && typeof parsed.preferences === 'object') {
        this.safeSetItem(STORAGE_KEYS.USER_PREFERENCES, JSON.stringify(parsed.preferences));
      }
      if (parsed.personalPreferences && typeof parsed.personalPreferences === 'object') {
        this.safeSetItem(
          STORAGE_KEYS.PERSONAL_PREFERENCES,
          JSON.stringify(cloneProfile(parsed.personalPreferences))
        );
      }
      if (
        parsed.garmentRotationStats &&
        typeof parsed.garmentRotationStats === 'object' &&
        !Array.isArray(parsed.garmentRotationStats)
      ) {
        this.safeSetItem(
          STORAGE_KEYS.GARMENT_ROTATION_STATS,
          JSON.stringify(cloneRotationStatsMap(parsed.garmentRotationStats))
        );
      }
      if (parsed.referenceWardrobe && typeof parsed.referenceWardrobe === 'object') {
        this.safeSetItem(
          STORAGE_KEYS.USER_REFERENCE_WARDROBE,
          JSON.stringify(parsed.referenceWardrobe)
        );
      }
      if (Array.isArray(parsed.dismissedDuplicates)) {
        this.safeSetItem(
          STORAGE_KEYS.DISMISSED_DUPLICATES,
          JSON.stringify(parsed.dismissedDuplicates)
        );
      }
      if (parsed.language === 'ca' || parsed.language === 'es') {
        this.safeSetItem(STORAGE_KEYS.LANGUAGE, parsed.language);
        window.dispatchEvent(new Event('mcw_language_changed'));
      }

      window.dispatchEvent(new Event('mcw_storage_updated'));

      if (firestoreSync.isSignedIn() && !isDevPreviewOrigin()) {
        void firestoreSync
          .migrateLocalDataToCloud(this.getAllLocalDataForMigration())
          .then((res) => {
            if (res.uploadedGarmentIds.length > 0) {
              this.markGarmentsSynced(res.uploadedGarmentIds);
            }
            if (res.failedCount > 0) {
              firestoreSync.notifySyncError(
                `No s'han pogut pujar ${res.failedCount} elements al núvol; es mantenen guardats en local.`
              );
            }
          })
          .catch((e) => {
            console.error(e);
            firestoreSync.notifySyncError('Error pujant les dades importades al núvol.');
          });
      }

      return { success: true, counts };
    } catch (e: any) {
      console.error('Error importing capsule wardrobe data:', e);
      return {
        success: false,
        error: e?.name === 'QuotaExceededError' ? 'quota_exceeded' : 'invalid_json',
      };
    }
  }

  public importData(jsonString: string): boolean {
    return this.importDataWithSummary(jsonString).success;
  }

  public getAllLocalDataForMigration() {
    return {
      garments: this.getGarments(),
      dirtyGarmentIds: Array.from(this.getIdSet(STORAGE_KEYS.DIRTY_GARMENT_IDS)),
      outfits: this.getOutfits(),
      proposals: this.getProposedOutfits(),
      disliked: this.getDislikedProposals(),
      shoppingItems: this.getShoppingItems(),
      inspirations: this.getInspirations(),
      tryOnHistory: this.getTryOnHistory(),
      preferences: this.getPreferences(),
      personalPreferences: this.getPersonalPreferencesProfile(),
      garmentRotationStats: this.getGarmentRotationStats(),
      referenceWardrobe: this.getReferenceWardrobeProfile(),
      dismissedDuplicates: this.getDismissedDuplicates(),
      language: this.getLanguage(),
    };
  }

  public getWardrobeAnalysisCache<T>(): T | null {
    const raw = this.safeGetItem(STORAGE_KEYS.ANALYSIS_CACHE);
    if (!raw) return null;
    return this.safeParse<T | null>(raw, null);
  }

  public saveWardrobeAnalysisCache<T>(report: T): void {
    try {
      this.safeSetItem(STORAGE_KEYS.ANALYSIS_CACHE, JSON.stringify(report));
    } catch {
      // Ignore quota or serialization issues for local-only cache
    }
  }

  public getDevLastPullAt(): string | null {
    return this.safeGetItem(STORAGE_KEYS.DEV_LAST_PROD_PULL_AT);
  }

  public getDevLastPullUid(): string | null {
    return this.safeGetItem(STORAGE_KEYS.DEV_LAST_PROD_PULL_UID);
  }

  /**
   * Hydrates local browser storage (localStorage + IndexedDB) from a read-only production
   * Firestore snapshot without triggering any cloud writes or mutations.
   */
  public replaceAllFromCloudSnapshot(
    snapshot: CloudProductionSnapshot,
    uid?: string
  ): {
    garments: number;
    outfits: number;
    proposedOutfits: number;
    dislikedProposals: number;
    shoppingItems: number;
    inspirations: number;
    tryOnHistory: number;
    pulledAt: string;
  } {
    const pulledAt = new Date().toISOString();

    this.safeRemoveItem(STORAGE_KEYS.DIRTY_GARMENT_IDS);
    this.safeRemoveItem(STORAGE_KEYS.DELETED_GARMENT_IDS);
    this.safeRemoveItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES);
    this.safeRemoveItem(STORAGE_KEYS.ANALYSIS_CACHE);

    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_GARMENTS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_OUTFITS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.PROPOSED_OUTFITS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.DISLIKED_PROPOSALS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_SHOPPING);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_INSPIRATIONS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_TRYONS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_PREFERENCES);
    this.cloudHydratedKeys.add(STORAGE_KEYS.PERSONAL_PREFERENCES);
    this.cloudHydratedKeys.add(STORAGE_KEYS.GARMENT_ROTATION_STATS);
    this.cloudHydratedKeys.add(STORAGE_KEYS.USER_REFERENCE_WARDROBE);
    this.cloudHydratedKeys.add(STORAGE_KEYS.DISMISSED_DUPLICATES);

    this.safeSetItem(STORAGE_KEYS.USER_GARMENTS, JSON.stringify(snapshot.garments));
    this.safeSetItem(STORAGE_KEYS.USER_OUTFITS, JSON.stringify(snapshot.outfits));
    this.safeSetItem(STORAGE_KEYS.PROPOSED_OUTFITS, JSON.stringify(snapshot.proposals));
    this.safeSetItem(STORAGE_KEYS.DISLIKED_PROPOSALS, JSON.stringify(snapshot.dislikedProposals));
    this.safeSetItem(STORAGE_KEYS.USER_SHOPPING, JSON.stringify(snapshot.shoppingItems));
    this.safeSetItem(STORAGE_KEYS.USER_INSPIRATIONS, JSON.stringify(snapshot.inspirations));
    this.safeSetItem(STORAGE_KEYS.USER_TRYONS, JSON.stringify(snapshot.tryOnHistory));

    if (snapshot.preferences) {
      this.safeSetItem(STORAGE_KEYS.USER_PREFERENCES, JSON.stringify(snapshot.preferences));
    } else {
      this.safeRemoveItem(STORAGE_KEYS.USER_PREFERENCES);
    }

    if (snapshot.personalProfile) {
      this.safeSetItem(
        STORAGE_KEYS.PERSONAL_PREFERENCES,
        JSON.stringify(cloneProfile(snapshot.personalProfile))
      );
    } else {
      this.safeRemoveItem(STORAGE_KEYS.PERSONAL_PREFERENCES);
    }

    this.safeSetItem(
      STORAGE_KEYS.GARMENT_ROTATION_STATS,
      JSON.stringify(cloneRotationStatsMap(snapshot.rotationStats || {}))
    );

    if (snapshot.referenceWardrobe) {
      const migrated = migrateAndEnrichReferenceProfile(snapshot.referenceWardrobe);
      this.safeSetItem(STORAGE_KEYS.USER_REFERENCE_WARDROBE, JSON.stringify(migrated));
    } else {
      this.safeRemoveItem(STORAGE_KEYS.USER_REFERENCE_WARDROBE);
    }

    this.safeSetItem(
      STORAGE_KEYS.DISMISSED_DUPLICATES,
      JSON.stringify(snapshot.dismissedDuplicates || [])
    );
    this.safeSetItem(STORAGE_KEYS.LANGUAGE, 'ca');

    const nextCloudSet = new Set<string>();
    snapshot.garments.forEach((g) => {
      nextCloudSet.add(g.id);
      nextCloudSet.add(getGarmentCanonicalKey(g));
    });
    this.lastCloudGarmentIds = nextCloudSet;
    this.lastCloudGarmentCount = snapshot.garments.length;

    if (uid) {
      this.safeSetItem(STORAGE_KEYS.CLOUD_GARMENTS_SEEN_UID, uid);
      this.setConfirmedCloudIdsForUid(uid, Array.from(nextCloudSet));
      this.safeSetItem(STORAGE_KEYS.DEV_LAST_PROD_PULL_UID, uid);
    }
    this.safeSetItem(STORAGE_KEYS.DEV_LAST_PROD_PULL_AT, pulledAt);

    this.dispatchStorageUpdated();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('mcw_language_changed'));
    }

    return {
      garments: snapshot.garments.length,
      outfits: snapshot.outfits.length,
      proposedOutfits: snapshot.proposals.length,
      dislikedProposals: snapshot.dislikedProposals.length,
      shoppingItems: snapshot.shoppingItems.length,
      inspirations: snapshot.inspirations.length,
      tryOnHistory: snapshot.tryOnHistory.length,
      pulledAt,
    };
  }

  public resetUserWardrobe(): void {
    const uid = firestoreSync.getUid();
    this.safeRemoveItem(STORAGE_KEYS.USER_GARMENTS);
    this.safeRemoveItem(STORAGE_KEYS.DIRTY_GARMENT_IDS);
    this.safeRemoveItem(STORAGE_KEYS.DELETED_GARMENT_IDS);
    if (uid) {
      this.safeRemoveItem(`${STORAGE_KEYS.CLOUD_CONFIRMED_GARMENTS_PREFIX}${uid}`);
    }
    this.clearCloudSessionTracking();
    this.safeRemoveItem(STORAGE_KEYS.USER_OUTFITS);
    this.safeRemoveItem(STORAGE_KEYS.PROPOSED_OUTFITS);
    this.safeRemoveItem(STORAGE_KEYS.DISLIKED_PROPOSALS);
    this.safeRemoveItem(STORAGE_KEYS.GARMENT_ROTATION_STATS);
    this.safeRemoveItem(STORAGE_KEYS.USER_SHOPPING);
    this.safeRemoveItem(STORAGE_KEYS.USER_INSPIRATIONS);
    this.safeRemoveItem(STORAGE_KEYS.USER_TRYONS);
    this.safeRemoveItem(STORAGE_KEYS.DIRTY_PERSONAL_PREFERENCES);
    this.safeRemoveItem(STORAGE_KEYS.ANALYSIS_CACHE);
    this.dispatchStorageUpdated();
    if (!isDevPreviewOrigin()) {
      void firestoreSync.clearAllUserCollections().catch((e) => console.error(e));
    }
  }
}

export const storage = new CapsuleStorage();
