import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  FieldValue,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
} from 'firebase/firestore';

export function isDevPreviewHost(hostname: string): boolean {
  const host = (hostname || '').toLowerCase();
  if (!host) return true;
  return (
    host.includes('ais-dev-') ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '[::1]'
  );
}

export function isDevPreviewOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  return isDevPreviewHost(window.location.hostname || '');
}

export function canMutateCloud(): boolean {
  return !isDevPreviewOrigin();
}
import { auth, db } from '../firebase';
import {
  DismissedDuplicateRule,
  Garment,
  GarmentRotationStats,
  InspirationLook,
  Language,
  OccasionKey,
  OccasionPreferenceRule,
  Outfit,
  PersonalPreferencesProfile,
  ProposedOutfit,
  ReferenceWardrobeProfile,
  ScoredPreferenceRule,
  ColorPairRule,
  CompatibilityMatrixRule,
  GarmentObjectiveTraits,
  GarmentPersonalPreference,
  GarmentCompatibilitySettings,
  PreferenceScale6,
  ShoppingItem,
  StylePreferences,
  VirtualTryOnAssessment,
} from '../types/wardrobe';
import type { DislikedProposalRecord } from './storage';
import { normalizeFormalityLevels, normalizeOccasionsList } from '../utils/garmentPrefill';
import { normalizeCanonicalOccasion } from '../utils/outfitRules';
import {
  cloneProfile,
  DEFAULT_RECOMMENDATION_WEIGHTS,
  prioritizeScaleRecordEntries,
  sanitizeColorPreferenceEnums,
  sanitizeUsualFormalityList,
  stripUndefinedDeep,
} from '../utils/personalPreferences';

const VALID_SCALE6 = new Set<PreferenceScale6>([
  'love',
  'like',
  'neutral',
  'dislike',
  'never',
  'unknown',
]);

function toScale6(v: unknown): PreferenceScale6 | undefined {
  return typeof v === 'string' && VALID_SCALE6.has(v as PreferenceScale6)
    ? (v as PreferenceScale6)
    : undefined;
}

function recordToScaleList(
  rec: Record<string, PreferenceScale6> | undefined,
  maxItems = 80
): Array<{ key: string; scale: PreferenceScale6 }> {
  return prioritizeScaleRecordEntries(rec, maxItems);
}

function scaleListToRecord(list: unknown): Record<string, PreferenceScale6> {
  const out: Record<string, PreferenceScale6> = {};
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    if (item && typeof item === 'object' && typeof item.key === 'string') {
      const sc = toScale6(item.scale);
      if (item.key && sc) out[item.key] = sc;
    }
  }
  return out;
}

function sanitizeGarmentObjectiveTraits(
  raw: GarmentObjectiveTraits | undefined
): GarmentObjectiveTraits | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const validLayer = (v: unknown): v is 'first_layer' | 'second_layer' | 'third_layer' =>
    v === 'first_layer' || v === 'second_layer' || v === 'third_layer';
  const next: GarmentObjectiveTraits = {};
  if (raw.colorTemperature === 'warm' || raw.colorTemperature === 'cool' || raw.colorTemperature === 'neutral') {
    next.colorTemperature = raw.colorTemperature;
  }
  if (raw.undertone === 'warm' || raw.undertone === 'cool' || raw.undertone === 'neutral') {
    next.undertone = raw.undertone;
  }
  if (raw.luminosity === 'light' || raw.luminosity === 'medium' || raw.luminosity === 'dark') {
    next.luminosity = raw.luminosity;
  }
  if (raw.saturation === 'muted' || raw.saturation === 'medium' || raw.saturation === 'vivid') {
    next.saturation = raw.saturation;
  }
  if (
    raw.silhouette === 'fitted' ||
    raw.silhouette === 'straight' ||
    raw.silhouette === 'relaxed' ||
    raw.silhouette === 'oversize' ||
    raw.silhouette === 'structured' ||
    raw.silhouette === 'fluid'
  ) {
    next.silhouette = raw.silhouette;
  }
  if (
    raw.volumeProportion === 'slim' ||
    raw.volumeProportion === 'balanced' ||
    raw.volumeProportion === 'voluminous' ||
    raw.volumeProportion === 'cropped' ||
    raw.volumeProportion === 'longline'
  ) {
    next.volumeProportion = raw.volumeProportion;
  }
  if (
    raw.structureLevel === 'unstructured' ||
    raw.structureLevel === 'medium' ||
    raw.structureLevel === 'structured'
  ) {
    next.structureLevel = raw.structureLevel;
  }
  if (raw.garmentWeight === 'light' || raw.garmentWeight === 'medium' || raw.garmentWeight === 'heavy') {
    next.garmentWeight = raw.garmentWeight;
  }
  if (validLayer(raw.primaryLayerRole)) {
    next.primaryLayerRole = raw.primaryLayerRole;
  }
  if (Array.isArray(raw.alternativeLayerRoles)) {
    const alts = raw.alternativeLayerRoles.filter(validLayer).slice(0, 3);
    if (alts.length > 0) next.alternativeLayerRoles = alts;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function sanitizeGarmentPersonalPref(
  raw: GarmentPersonalPreference | undefined
): GarmentPersonalPreference | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const sc = toScale6(raw.scale);
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 500) : undefined;
  if (!sc && !note) return undefined;
  return {
    ...(sc ? { scale: sc } : {}),
    ...(note ? { note } : {}),
    ...(typeof raw.updatedAt === 'string' ? { updatedAt: raw.updatedAt.slice(0, 64) } : {}),
  };
}

function sanitizeGarmentCompatibility(
  raw: GarmentCompatibilitySettings | undefined
): GarmentCompatibilitySettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const cleanArr = (arr: unknown, max = 30, len = 80) =>
    Array.isArray(arr)
      ? arr
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, max)
          .map((x) => x.trim().slice(0, len))
      : undefined;
  const next: GarmentCompatibilitySettings = {
    ...(cleanArr(raw.preferredPartnerColors, 30, 60)?.length
      ? { preferredPartnerColors: cleanArr(raw.preferredPartnerColors, 30, 60) }
      : {}),
    ...(cleanArr(raw.avoidedPartnerColors, 30, 60)?.length
      ? { avoidedPartnerColors: cleanArr(raw.avoidedPartnerColors, 30, 60) }
      : {}),
    ...(cleanArr(raw.compatibleCategories, 30, 60)?.length
      ? { compatibleCategories: cleanArr(raw.compatibleCategories, 30, 60) }
      : {}),
    ...(cleanArr(raw.incompatibleCategories, 30, 60)?.length
      ? { incompatibleCategories: cleanArr(raw.incompatibleCategories, 30, 60) }
      : {}),
    ...(cleanArr(raw.preferredPartnerIds, 40, 128)?.length
      ? { preferredPartnerIds: cleanArr(raw.preferredPartnerIds, 40, 128) }
      : {}),
    ...(cleanArr(raw.avoidedPartnerIds, 40, 128)?.length
      ? { avoidedPartnerIds: cleanArr(raw.avoidedPartnerIds, 40, 128) }
      : {}),
    ...(raw.allowDespiteGeneralRule ? { allowDespiteGeneralRule: true } : {}),
    ...(typeof raw.restrictionsNote === 'string' && raw.restrictionsNote.trim()
      ? { restrictionsNote: raw.restrictionsNote.trim().slice(0, 500) }
      : {}),
    ...(Array.isArray(raw.exceptions) && raw.exceptions.length > 0
      ? {
          exceptions: raw.exceptions.slice(0, 20).map((ex) => ({
            id: String(ex.id || 'exc').slice(0, 80),
            ruleType:
              ex.ruleType === 'style_override' || ex.ruleType === 'color_override'
                ? ex.ruleType
                : 'compatibility_override',
            ...(typeof ex.targetKey === 'string' && ex.targetKey
              ? { targetKey: ex.targetKey.slice(0, 120) }
              : {}),
            allowCombination: Boolean(ex.allowCombination),
            ...(typeof ex.note === 'string' && ex.note ? { note: ex.note.slice(0, 300) } : {}),
            ...(typeof ex.updatedAt === 'string' ? { updatedAt: ex.updatedAt.slice(0, 64) } : {}),
          })),
        }
      : {}),
  };
  return Object.keys(next).length > 0 ? next : undefined;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isQuotaExceededError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded')
  );
}

function isPermissionDeniedError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'permission-denied' ||
    msg.includes('insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

function isOfflineOrUnavailableError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error || '')).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    msg.includes('offline') ||
    msg.includes('network')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length > 0) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.length > maxLen ? val.slice(0, maxLen) : val;
}

function clampStringList(val: unknown, maxItems: number, maxItemLen = 120): string[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .slice(0, maxItems)
    .map((s) => clampString(s, maxItemLen));
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  return stripUndefinedDeep(
    obj,
    (v) =>
      v instanceof Timestamp ||
      v instanceof FieldValue ||
      (typeof v === 'object' && v !== null && ('_methodName' in v || typeof (v as any).isEqual === 'function'))
  );
}

export async function compressImageForFirestore(
  imageUrl: string,
  maxBytes = 600_000
): Promise<string> {
  if (typeof imageUrl !== 'string' || !imageUrl) {
    return '';
  }
  if (!imageUrl.startsWith('data:image/')) {
    return clampString(imageUrl, 900_000);
  }
  if (imageUrl.length <= 450_000) {
    return imageUrl;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return clampString(imageUrl, 900_000);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const attempt = (maxDim: number, quality: number): string => {
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round((img.width || 1) * scale));
        const targetH = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return imageUrl;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);
        return canvas.toDataURL('image/jpeg', quality);
      };

      const candidates = [
        attempt(1080, 0.82),
        attempt(960, 0.72),
        attempt(840, 0.62),
        attempt(720, 0.52),
        attempt(560, 0.42),
      ];
      for (const c of candidates) {
        if (c.length <= maxBytes) {
          resolve(c);
          return;
        }
      }
      resolve(candidates[candidates.length - 1].slice(0, maxBytes));
    };
    img.onerror = () => resolve(clampString(imageUrl, maxBytes));
    img.src = imageUrl;
  });
}

export interface CloudProductionSnapshot {
  garments: Garment[];
  outfits: Outfit[];
  proposals: ProposedOutfit[];
  dislikedProposals: DislikedProposalRecord[];
  shoppingItems: ShoppingItem[];
  inspirations: InspirationLook[];
  tryOnHistory: VirtualTryOnAssessment[];
  preferences: StylePreferences | null;
  language?: Language;
  referenceWardrobe: ReferenceWardrobeProfile | null;
  dismissedDuplicates: DismissedDuplicateRule[];
  personalProfile: PersonalPreferencesProfile | null;
  rotationStats: Record<string, GarmentRotationStats>;
}

export interface CloudSnapshotCallbacks {
  onGarments: (items: Garment[], meta?: { fromCache: boolean }) => void;
  onOutfits: (items: Outfit[]) => void;
  onProposals: (items: ProposedOutfit[]) => void;
  onDislikedProposals: (items: DislikedProposalRecord[]) => void;
  onShoppingItems: (items: ShoppingItem[]) => void;
  onInspirations: (items: InspirationLook[]) => void;
  onTryOnHistory: (items: VirtualTryOnAssessment[]) => void;
  onPreferences: (prefs: StylePreferences, language?: Language) => void;
  onReferenceWardrobe?: (
    profile: ReferenceWardrobeProfile,
    dismissed: DismissedDuplicateRule[]
  ) => void;
  onRecommendationProfile?: (
    profile: PersonalPreferencesProfile,
    rotationStats: Record<string, GarmentRotationStats>
  ) => void;
  onSyncError?: (message: string) => void;
}

class FirestoreSyncService {
  private currentUser: User | null = null;
  private profileReadyUid: string | null = null;
  private profileEnsurePromise: Promise<void> | null = null;
  private createdTimestamps = new Map<string, Timestamp>();
  private clientCreatedAtCache = new Map<string, string>();
  private knownCloudDocPaths = new Set<string>();
  private loadedCollections = new Set<string>();
  private docWriteQueues = new Map<string, Promise<void>>();
  private inFlightWriteCounts = new Map<string, number>();
  private unsubscribers: Unsubscribe[] = [];
  private syncErrorListener: ((message: string) => void) | null = null;
  private syncSuccessListener: (() => void) | null = null;

  public setSyncErrorListener(listener: ((message: string) => void) | null): void {
    this.syncErrorListener = listener;
  }

  public setSyncSuccessListener(listener: (() => void) | null): void {
    this.syncSuccessListener = listener;
  }

  public notifySyncError(message: string): void {
    this.syncErrorListener?.(message);
  }

  public getUid(): string | null {
    return this.currentUser?.uid || null;
  }

  public isSignedIn(): boolean {
    return Boolean(this.currentUser?.uid);
  }

  private clearDocCache(docPath: string): void {
    this.knownCloudDocPaths.delete(docPath);
    this.createdTimestamps.delete(docPath);
    this.clientCreatedAtCache.delete(docPath);
  }

  private pruneCollectionCache(colPath: string, activeDocPaths: Set<string>): void {
    const prefix = `${colPath}/`;
    for (const key of Array.from(this.knownCloudDocPaths)) {
      if (key.startsWith(prefix) && !activeDocPaths.has(key)) {
        this.knownCloudDocPaths.delete(key);
      }
    }
    for (const key of Array.from(this.createdTimestamps.keys())) {
      if (key.startsWith(prefix) && !activeDocPaths.has(key)) {
        this.createdTimestamps.delete(key);
      }
    }
    for (const key of Array.from(this.clientCreatedAtCache.keys())) {
      if (key.startsWith(prefix) && !activeDocPaths.has(key)) {
        this.clientCreatedAtCache.delete(key);
      }
    }
  }

  public setUser(user: User | null): void {
    const prevUid = this.currentUser?.uid || null;
    const nextUid = user?.uid || null;
    this.currentUser = user;
    if (!user || prevUid !== nextUid) {
      this.profileReadyUid = null;
      this.profileEnsurePromise = null;
      this.createdTimestamps.clear();
      this.clientCreatedAtCache.clear();
      this.knownCloudDocPaths.clear();
      this.loadedCollections.clear();
      this.docWriteQueues.clear();
      this.inFlightWriteCounts.clear();
      this.stopListeners();
    }
  }

  public stopListeners(): void {
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.unsubscribers = [];
  }

  public async ensureUserProfile(user: User): Promise<void> {
    if (!canMutateCloud()) return;
    if (this.profileReadyUid === user.uid) return;
    if (this.profileEnsurePromise) {
      return this.profileEnsurePromise;
    }

    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    const run = (async () => {
      try {
        let snap;
        try {
          snap = await getDocFromServer(userRef);
        } catch (err) {
          if (isOfflineOrUnavailableError(err)) {
            snap = await getDoc(userRef);
          } else {
            throw err;
          }
        }
        const existingData = snap.exists() ? snap.data() : null;
        const existingCreated =
          existingData?.serverCreatedAt instanceof Timestamp
            ? existingData.serverCreatedAt
            : undefined;

        if (existingCreated) {
          this.createdTimestamps.set(userPath, existingCreated);
        } else {
          this.createdTimestamps.delete(userPath);
        }

        const nextEmail = clampString(user.email || `${user.uid}@local.user`, 320);
        const nextDisplayName = clampString(user.displayName || '', 120) || undefined;
        const nextPhotoUrl = clampString(user.photoURL || '', 1000) || undefined;

        if (
          snap.exists() &&
          existingCreated &&
          existingData?.email === nextEmail &&
          existingData?.displayName === nextDisplayName &&
          existingData?.photoUrl === nextPhotoUrl
        ) {
          this.profileReadyUid = user.uid;
          return;
        }

        if (snap.exists() && existingCreated) {
          const allowedUserKeys = new Set([
            'ownerId',
            'email',
            'displayName',
            'photoUrl',
            'serverCreatedAt',
            'serverUpdatedAt',
          ]);
          const hasOnlyAllowedUserKeys = Object.keys(existingData || {}).every((k) =>
            allowedUserKeys.has(k)
          );
          if (hasOnlyAllowedUserKeys && existingData?.ownerId === user.uid) {
            const patch: Record<string, any> = {
              email: nextEmail,
              serverUpdatedAt: serverTimestamp(),
            };
            if (nextDisplayName) patch.displayName = nextDisplayName;
            if (nextPhotoUrl) patch.photoUrl = nextPhotoUrl;
            await updateDoc(userRef, patch);
            this.profileReadyUid = user.uid;
            return;
          }
        }

        const payload = stripUndefined({
          ownerId: user.uid,
          email: nextEmail,
          displayName: nextDisplayName,
          photoUrl: nextPhotoUrl,
          serverCreatedAt: existingCreated || existingData?.serverCreatedAt || serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        });

        await setDoc(userRef, payload);
        this.profileReadyUid = user.uid;
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, userPath);
      } finally {
        this.profileEnsurePromise = null;
      }
    })();

    this.profileEnsurePromise = run;
    return run;
  }

  private async writeDocWithTimestamp(
    docPath: string,
    buildPayload: (createdAtValue: any, existingClientCreatedAt?: string) => Record<string, any>,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean; hasClientCreatedAt?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const nextCount = (this.inFlightWriteCounts.get(docPath) || 0) + 1;
    this.inFlightWriteCounts.set(docPath, nextCount);
    const prev = this.docWriteQueues.get(docPath) || Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(() => this.executeWriteDocWithTimestamp(docPath, buildPayload, options))
      .finally(() => {
        const rem = (this.inFlightWriteCounts.get(docPath) || 1) - 1;
        if (rem <= 0) {
          this.inFlightWriteCounts.delete(docPath);
          if (this.docWriteQueues.get(docPath) === run) {
            this.docWriteQueues.delete(docPath);
          }
        } else {
          this.inFlightWriteCounts.set(docPath, rem);
        }
      });
    this.docWriteQueues.set(docPath, run);
    return run;
  }

  private async executeWriteDocWithTimestamp(
    docPath: string,
    buildPayload: (createdAtValue: any, existingClientCreatedAt?: string) => Record<string, any>,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean; hasClientCreatedAt?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    await this.ensureUserProfile(this.currentUser);

    const segments = docPath.split('/');
    const docRef = doc(db, segments[0], ...segments.slice(1));
    const colPath = segments.slice(0, -1).join('/');
    const expectClientCreatedAt = options?.hasClientCreatedAt !== false;

    const fetchServerDocSnap = async () => {
      try {
        return await getDocFromServer(docRef);
      } catch (err) {
        if (isOfflineOrUnavailableError(err)) {
          return await getDoc(docRef);
        }
        throw err;
      }
    };

    let existingCreated: Timestamp | undefined;
    let existingClientCreatedAt: string | undefined;

    if (options?.verifyFromServer) {
      try {
        const snap = await fetchServerDocSnap();
        if (snap.exists()) {
          this.knownCloudDocPaths.add(docPath);
          const data = snap.data();
          if (data?.serverCreatedAt instanceof Timestamp) {
            existingCreated = data.serverCreatedAt as Timestamp;
            this.createdTimestamps.set(docPath, existingCreated);
          }
          if (typeof data?.createdAt === 'string') {
            existingClientCreatedAt = data.createdAt;
            this.clientCreatedAtCache.set(docPath, existingClientCreatedAt);
          }
        } else {
          this.clearDocCache(docPath);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, docPath);
      }
    } else if (options?.isKnownNew) {
      // Never reuse potentially stale cached timestamps when caller marks document as new
      this.clearDocCache(docPath);
    } else {
      existingCreated = this.createdTimestamps.get(docPath);
      existingClientCreatedAt = this.clientCreatedAtCache.get(docPath);
      const skipLookup =
        this.loadedCollections.has(colPath) && !this.knownCloudDocPaths.has(docPath);
      const needsLookup =
        !existingCreated || (expectClientCreatedAt && existingClientCreatedAt === undefined);

      if (!skipLookup && needsLookup) {
        try {
          const snap = await getDoc(docRef);
          if (snap.exists()) {
            this.knownCloudDocPaths.add(docPath);
            const data = snap.data();
            if (data?.serverCreatedAt instanceof Timestamp) {
              existingCreated = data.serverCreatedAt as Timestamp;
              this.createdTimestamps.set(docPath, existingCreated);
            }
            if (typeof data?.createdAt === 'string') {
              existingClientCreatedAt = data.createdAt;
              this.clientCreatedAtCache.set(docPath, existingClientCreatedAt);
            }
          } else {
            this.clearDocCache(docPath);
            existingCreated = undefined;
            existingClientCreatedAt = undefined;
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.GET, docPath);
        }
      }
    }

    const payload = stripUndefined(
      buildPayload(existingCreated || serverTimestamp(), existingClientCreatedAt)
    );
    try {
      await setDoc(docRef, payload);
      this.knownCloudDocPaths.add(docPath);
      if (typeof payload.createdAt === 'string') {
        this.clientCreatedAtCache.set(docPath, payload.createdAt);
      }
      this.syncSuccessListener?.();
    } catch (error) {
      if (isPermissionDeniedError(error) && this.currentUser) {
        let retryCreated: Timestamp | undefined;
        let retryClientCreatedAt: string | undefined;
        let serverSnapExists = false;
        try {
          this.profileReadyUid = null;
          await this.ensureUserProfile(this.currentUser);
          const serverSnap = await fetchServerDocSnap();
          serverSnapExists = serverSnap.exists();
          if (serverSnapExists) {
            this.knownCloudDocPaths.add(docPath);
            const data = serverSnap.data();
            if (data?.serverCreatedAt instanceof Timestamp) {
              retryCreated = data.serverCreatedAt as Timestamp;
              this.createdTimestamps.set(docPath, retryCreated);
            }
            if (typeof data?.createdAt === 'string') {
              retryClientCreatedAt = data.createdAt;
              this.clientCreatedAtCache.set(docPath, retryClientCreatedAt);
            }
          } else {
            this.clearDocCache(docPath);
          }

          const retryPayload = stripUndefined(
            buildPayload(retryCreated || serverTimestamp(), retryClientCreatedAt)
          );
          try {
            await setDoc(docRef, retryPayload);
            this.knownCloudDocPaths.add(docPath);
            if (typeof retryPayload.createdAt === 'string') {
              this.clientCreatedAtCache.set(docPath, retryPayload.createdAt);
            }
            this.syncSuccessListener?.();
            return;
          } catch (innerRetryErr) {
            if (
              isPermissionDeniedError(innerRetryErr) &&
              serverSnapExists &&
              docPath.includes('/settings/')
            ) {
              // Legacy settings doc has incompatible/extra keys or missing serverCreatedAt; recreate cleanly
              await deleteDoc(docRef);
              this.clearDocCache(docPath);
              const freshPayload = stripUndefined(buildPayload(serverTimestamp(), undefined));
              await setDoc(docRef, freshPayload);
              this.knownCloudDocPaths.add(docPath);
              this.syncSuccessListener?.();
              return;
            }
            throw innerRetryErr;
          }
        } catch (retryError) {
          handleFirestoreError(
            retryError,
            retryCreated ? OperationType.UPDATE : OperationType.CREATE,
            docPath
          );
        }
      }
      handleFirestoreError(error, existingCreated ? OperationType.UPDATE : OperationType.CREATE, docPath);
    }
  }

  private async deleteDocAtPath(docPath: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const segments = docPath.split('/');
    const docRef = doc(db, segments[0], ...segments.slice(1));
    try {
      await deleteDoc(docRef);
      this.clearDocCache(docPath);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, docPath);
    }
  }

  private mapGarmentDoc(d: Record<string, any>): Garment {
    return {
      id: d.id,
      name: d.name,
      category: d.category,
      subcategory: d.subcategory,
      primaryColor: d.primaryColor,
      secondaryColors: d.secondaryColors || [],
      pattern: d.pattern || 'liso',
      material: d.material || '',
      style: Array.isArray(d.style)
        ? d.style
            .flatMap((s: unknown) => String(s || '').split(/[,;]+/))
            .map((s: string) => s.trim())
            .filter(Boolean)
        : typeof d.style === 'string'
          ? d.style
              .split(/[,;]+/)
              .map((s: string) => s.trim())
              .filter(Boolean)
          : [],
      season: d.season || ['atemporal'],
      occasions: Array.isArray(d.occasions) ? normalizeOccasionsList(d.occasions) : undefined,
      formality: (() => {
        const levels = normalizeFormalityLevels(d.formality);
        return levels.length > 0 ? levels : undefined;
      })(),
      status:
        d.status === 'pending' || d.status === 'archived' || d.status === 'discarded'
          ? d.status
          : 'owned',
      condition: d.condition,
      brand: d.brand,
      price: d.price,
      acquisitionDate: d.acquisitionDate,
      notes: d.notes,
      tags: d.tags || [],
      imageUrl: d.imageUrl || '',
      wearCount: d.wearCount || 0,
      lastWornDate: d.lastWornDate,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      objectiveTraits: d.objectiveTraits || undefined,
      personalPreference: d.personalPreference || undefined,
      garmentCompatibility: d.garmentCompatibility || undefined,
    };
  }

  private mapOutfitDoc(d: Record<string, any>): Outfit {
    return {
      id: d.id,
      name: d.name,
      topId: d.topId,
      bottomId: d.bottomId,
      onePieceId: d.onePieceId,
      midLayerId: d.midLayerId,
      outerwearId: d.outerwearId,
      footwearId: d.footwearId || '',
      bagId: d.bagId || '',
      accessoryIds: d.accessoryIds || [],
      rating: d.rating ?? 5,
      feedback: d.feedback,
      favorite: Boolean(d.favorite),
      season: d.season || ['atemporal'],
      style: d.style && String(d.style).toLowerCase() !== 'atemporal' ? d.style : 'Minimalista',
      occasion:
        typeof d.occasion === 'string' && d.occasion.trim()
          ? normalizeCanonicalOccasion(d.occasion)
          : undefined,
      notes: d.notes,
      harmonyReason: d.harmonyReason,
      source: d.source,
      inspirationId: d.inspirationId,
      wearCount: d.wearCount || 0,
      lastWornDate: d.lastWornDate,
      createdAt: d.createdAt,
      referenceImage: d.referenceImage,
    };
  }

  private mapProposedOutfitDoc(d: Record<string, any>): ProposedOutfit {
    return {
      tempId: d.tempId,
      title: d.title,
      topId: d.topId,
      bottomId: d.bottomId,
      onePieceId: d.onePieceId,
      midLayerId: d.midLayerId,
      outerwearId: d.outerwearId,
      footwearId: d.footwearId,
      bagId: d.bagId,
      accessoryIds: d.accessoryIds || [],
      stylingNote: d.stylingNote || '',
      harmonyReason: d.harmonyReason || '',
      style: d.style && String(d.style).toLowerCase() !== 'atemporal' ? d.style : 'Minimalista',
      season: d.season,
      occasion:
        typeof d.occasion === 'string' && d.occasion.trim()
          ? normalizeCanonicalOccasion(d.occasion)
          : undefined,
      feedback: d.feedback,
      anchorGarmentIds: Array.isArray(d.anchorGarmentIds) ? d.anchorGarmentIds : undefined,
      highlightReason: typeof d.highlightReason === 'string' ? d.highlightReason : undefined,
      creativityLevel:
        d.creativityLevel === 'safe' ||
        d.creativityLevel === 'balanced' ||
        d.creativityLevel === 'exploratory'
          ? d.creativityLevel
          : undefined,
    };
  }

  private mapDislikedProposalDoc(d: Record<string, any>, docId: string): DislikedProposalRecord {
    return {
      id: docId,
      exactSignature: d.exactSignature,
      coreSignature: d.coreSignature,
      title: d.title || '',
      createdAt: d.createdAt || '',
      rejectionCount:
        typeof d.rejectionCount === 'number' && Number.isFinite(d.rejectionCount)
          ? Math.max(1, Math.round(d.rejectionCount))
          : undefined,
      lastRejectedAt: typeof d.lastRejectedAt === 'string' ? d.lastRejectedAt : undefined,
      reasons: Array.isArray(d.reasons) ? d.reasons : undefined,
      note: typeof d.note === 'string' ? d.note : undefined,
      occasion:
        typeof d.occasion === 'string' && d.occasion.trim()
          ? normalizeCanonicalOccasion(d.occasion)
          : undefined,
      style: typeof d.style === 'string' ? d.style : undefined,
      seasons: Array.isArray(d.seasons) ? d.seasons : undefined,
      itemIds: Array.isArray(d.itemIds) ? d.itemIds : undefined,
      problematicGarmentIds: Array.isArray(d.problematicGarmentIds)
        ? d.problematicGarmentIds
        : undefined,
      colorPairs: Array.isArray(d.colorPairs) ? d.colorPairs : undefined,
      subcategoryPairs: Array.isArray(d.subcategoryPairs) ? d.subcategoryPairs : undefined,
      summaryRule: typeof d.summaryRule === 'string' ? d.summaryRule : undefined,
    };
  }

  private mapShoppingItemDoc(d: Record<string, any>): ShoppingItem {
    return {
      id: d.id,
      title: d.title,
      category: d.category,
      subcategory: d.subcategory,
      recommendedColor: d.recommendedColor || '',
      cutsAndFeatures: d.cutsAndFeatures || '',
      priority: d.priority || 'medium',
      maxBudget: d.maxBudget,
      unlockedCombosCount: d.unlockedCombosCount || 0,
      whyNeeded: d.whyNeeded,
      gapCovered: d.gapCovered,
      compatibleGarmentIds: d.compatibleGarmentIds,
      ownedAlternativeId: d.ownedAlternativeId,
      ownedAlternativeNote: d.ownedAlternativeNote,
      referenceImageUrl: d.referenceImageUrl,
      notes: d.notes,
      source: d.source || 'manual',
      verifiedProduct: d.verifiedProduct,
      createdAt: d.createdAt,
    };
  }

  private mapInspirationDoc(d: Record<string, any>): InspirationLook {
    return {
      id: d.id,
      title: d.title,
      imageUrl: d.imageUrl || '',
      aestheticStyle: d.aestheticStyle || '',
      stylingRule: d.stylingRule || '',
      compatibilityScore: d.compatibilityScore || 0,
      detectedOutfitsCount: d.detectedOutfitsCount,
      deconstructedPieces: d.deconstructedPieces || [],
      missingPiecesShopping: d.missingPiecesShopping || [],
      adaptedOutfits: d.adaptedOutfits,
      createdAt: d.createdAt,
    };
  }

  private mapTryOnDoc(d: Record<string, any>): VirtualTryOnAssessment {
    return {
      id: d.id,
      userPhotoUrl: d.userPhotoUrl || '',
      outfitId: d.outfitId || '',
      outfitName: d.outfitName || '',
      stylingOptions: d.stylingOptions || {
        tuckedIn: true,
        rolledSleeves: false,
        outerwearOpen: true,
        customNote: '',
      },
      fitAssessment: d.fitAssessment || '',
      proportionNotes: d.proportionNotes || '',
      stylingTips: d.stylingTips || [],
      isAiAnalysis: true,
      createdAt: d.createdAt,
    };
  }

  private mapPreferencesDoc(d: Record<string, any>): {
    preferences: StylePreferences;
    language?: Language;
  } {
    return {
      preferences: {
        predominantStyle: d.predominantStyle || '',
        exploreStyles: Array.isArray(d.exploreStyles) ? d.exploreStyles : [],
        customStyles: Array.isArray(d.customStyles) ? d.customStyles : [],
        favoriteColors: d.favoriteColors || [],
        avoidedColors: d.avoidedColors || [],
        preferredGarments: d.preferredGarments || [],
        preferredSilhouettes: d.preferredSilhouettes || [],
        preferredSeasons: d.preferredSeasons || ['atemporal'],
        budgetLevel: d.budgetLevel || '',
        favoriteStores: d.favoriteStores || [],
        clothingSize: d.clothingSize || '',
        shoeSize: d.shoeSize || '',
        footwearPrefs: d.footwearPrefs || '',
        bagAndAccessoryPrefs: d.bagAndAccessoryPrefs || '',
      },
      language: d.language === 'ca' || d.language === 'es' ? d.language : undefined,
    };
  }

  private mapReferenceWardrobeDoc(d: Record<string, any>): {
    profile: ReferenceWardrobeProfile;
    dismissed: DismissedDuplicateRule[];
  } {
    return {
      profile: {
        id: 'reference_wardrobe',
        baseStyleHeadline:
          typeof d.baseStyleHeadline === 'string' && d.baseStyleHeadline.trim()
            ? d.baseStyleHeadline
            : "Minimalisme contemporani amb barreja d'estils",
        customStyles: Array.isArray(d.customStyles) ? d.customStyles : [],
        customOccasions: Array.isArray(d.customOccasions) ? d.customOccasions : [],
        entries: Array.isArray(d.entries) ? d.entries : [],
        updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
      },
      dismissed: Array.isArray(d.dismissedDuplicates) ? d.dismissedDuplicates : [],
    };
  }

  private mapRecommendationProfileDoc(d: Record<string, any>): {
    profile: PersonalPreferencesProfile;
    rotationStats: Record<string, GarmentRotationStats>;
  } {
    const occasionPreferences: Partial<Record<OccasionKey, OccasionPreferenceRule>> = {};
    if (Array.isArray(d.occasionPrefsList)) {
      for (const item of d.occasionPrefsList) {
        if (item && typeof item === 'object' && typeof item.occasion === 'string' && item.occasion) {
          occasionPreferences[item.occasion as OccasionKey] = item as OccasionPreferenceRule;
        }
      }
    }
    const profile = cloneProfile({
      version: typeof d.version === 'number' ? d.version : 1,
      updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
      colors: {
        preferredColors: Array.isArray(d.colors?.preferredColors) ? d.colors.preferredColors : [],
        dislikedColors: Array.isArray(d.colors?.dislikedColors) ? d.colors.dislikedColors : [],
        colorPairRules: Array.isArray(d.colors?.colorPairRules) ? d.colors.colorPairRules : [],
        temperaturePref: d.colors?.temperaturePref || 'any',
        contrastPref: d.colors?.contrastPref || 'any',
        monochromeVsMulticolor: d.colors?.monochromeVsMulticolor || 'any',
        saturationPref: d.colors?.saturationPref || 'any',
        luminosityPref: d.colors?.luminosityPref || 'any',
        patternPref: d.colors?.patternPref || 'any',
      },
      garmentsAndSilhouettes: {
        preferredGarmentTypes: Array.isArray(d.garmentsAndSilhouettes?.preferredGarmentTypes)
          ? d.garmentsAndSilhouettes.preferredGarmentTypes
          : [],
        dislikedGarmentTypes: Array.isArray(d.garmentsAndSilhouettes?.dislikedGarmentTypes)
          ? d.garmentsAndSilhouettes.dislikedGarmentTypes
          : [],
        dislikedGarmentIds: Array.isArray(d.garmentsAndSilhouettes?.dislikedGarmentIds)
          ? d.garmentsAndSilhouettes.dislikedGarmentIds
          : [],
        preferredSilhouettes: Array.isArray(d.garmentsAndSilhouettes?.preferredSilhouettes)
          ? d.garmentsAndSilhouettes.preferredSilhouettes
          : [],
        dislikedSilhouettes: Array.isArray(d.garmentsAndSilhouettes?.dislikedSilhouettes)
          ? d.garmentsAndSilhouettes.dislikedSilhouettes
          : [],
        preferredProportions: Array.isArray(d.garmentsAndSilhouettes?.preferredProportions)
          ? d.garmentsAndSilhouettes.preferredProportions
          : [],
        preferredCategoryPairings: Array.isArray(d.garmentsAndSilhouettes?.preferredCategoryPairings)
          ? d.garmentsAndSilhouettes.preferredCategoryPairings
          : [],
        rejectedCategoryPairings: Array.isArray(d.garmentsAndSilhouettes?.rejectedCategoryPairings)
          ? d.garmentsAndSilhouettes.rejectedCategoryPairings
          : [],
        rejectedGarmentPairings: Array.isArray(d.garmentsAndSilhouettes?.rejectedGarmentPairings)
          ? d.garmentsAndSilhouettes.rejectedGarmentPairings
          : [],
      },
      styleAndOccasion: {
        preferredStyles: Array.isArray(d.styleAndOccasion?.preferredStyles)
          ? d.styleAndOccasion.preferredStyles
          : [],
        avoidedStyles: Array.isArray(d.styleAndOccasion?.avoidedStyles)
          ? d.styleAndOccasion.avoidedStyles
          : [],
        usualFormality: Array.isArray(d.styleAndOccasion?.usualFormality)
          ? d.styleAndOccasion.usualFormality
          : [],
        occasionPreferences,
      },
      scoringWeights: {
        ...DEFAULT_RECOMMENDATION_WEIGHTS,
        ...(d.scoringWeights && typeof d.scoringWeights === 'object' ? d.scoringWeights : {}),
      },
      compatibilityMatrix: Array.isArray(d.compatibilityMatrix) ? d.compatibilityMatrix : [],
      silhouettePrefs: d.silhouettePrefs
        ? {
            cutRatings: scaleListToRecord(d.silhouettePrefs.cutRatingsList),
            volumePairRules: Array.isArray(d.silhouettePrefs.volumePairRules)
              ? d.silhouettePrefs.volumePairRules
              : [],
            fitNote: typeof d.silhouettePrefs.fitNote === 'string' ? d.silhouettePrefs.fitNote : '',
          }
        : undefined,
      fabricPrefs: d.fabricPrefs
        ? {
            textureRatings: scaleListToRecord(d.fabricPrefs.textureRatingsList),
            materialNotes:
              typeof d.fabricPrefs.materialNotes === 'string' ? d.fabricPrefs.materialNotes : '',
          }
        : undefined,
      layeringPrefs: d.layeringPrefs
        ? {
            layerPreference: d.layeringPrefs.layerPreference || 'any',
            comboStyleRatings: scaleListToRecord(d.layeringPrefs.comboStyleRatingsList),
            allowSocksOverTights:
              d.layeringPrefs.allowSocksOverTights !== undefined
                ? Boolean(d.layeringPrefs.allowSocksOverTights)
                : true,
          }
        : undefined,
      quizState: d.quizState
        ? {
            completedSteps: Array.isArray(d.quizState.completedSteps)
              ? d.quizState.completedSteps
              : [],
            skippedSteps: Array.isArray(d.quizState.skippedSteps)
              ? d.quizState.skippedSteps
              : [],
            currentStepIndex: Number(d.quizState.currentStepIndex) || 0,
            moodboardIds: Array.isArray(d.quizState.moodboardIds)
              ? d.quizState.moodboardIds
              : [],
            completedAt:
              typeof d.quizState.completedAt === 'string' ? d.quizState.completedAt : undefined,
            updatedAt:
              typeof d.quizState.updatedAt === 'string' ? d.quizState.updatedAt : undefined,
          }
        : undefined,
      manualRatings: scaleListToRecord(d.manualRatingsList),
      ...(Array.isArray(d.customStyles) ? { customStyles: d.customStyles } : {}),
    });
    const rotationStats: Record<string, GarmentRotationStats> = {};
    if (Array.isArray(d.rotationEntries)) {
      for (const entry of d.rotationEntries) {
        if (entry && typeof entry === 'object' && typeof entry.garmentId === 'string' && entry.garmentId) {
          rotationStats[entry.garmentId] = {
            garmentId: entry.garmentId,
            appearancesInProposals: Number(entry.appearancesInProposals) || 0,
            openProposalsCount: Number(entry.openProposalsCount) || 0,
            positiveRatings: Number(entry.positiveRatings) || 0,
            negativeRatings: Number(entry.negativeRatings) || 0,
            lastAppearedAt: typeof entry.lastAppearedAt === 'string' ? entry.lastAppearedAt : undefined,
            eligibleNotSelectedCount: Number(entry.eligibleNotSelectedCount) || 0,
            savedOutfitsCount: Number(entry.savedOutfitsCount) || 0,
            lastUpdatedAt:
              typeof entry.lastUpdatedAt === 'string'
                ? entry.lastUpdatedAt
                : new Date().toISOString(),
          };
        }
      }
    }
    return { profile, rotationStats };
  }

  /**
   * Strictly read-only one-shot pull of all user collections & settings from Firestore.
   * Never creates/updates user profile or writes any document to Firestore, making it safe
   * for pulling production data into an isolated development preview environment.
   */
  public async fetchCloudSnapshotReadOnly(user: User): Promise<CloudProductionSnapshot> {
    const uid = user.uid;
    const sortByCreatedDesc = <T extends { createdAt?: string }>(items: T[]): T[] =>
      items.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

    const fetchServerDoc = async (pathSegments: [string, ...string[]], docPath: string) => {
      const docRef = doc(db, pathSegments[0], ...pathSegments.slice(1));
      try {
        try {
          return await getDocFromServer(docRef);
        } catch (err) {
          if (isOfflineOrUnavailableError(err)) {
            return await getDoc(docRef);
          }
          throw err;
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          throw error;
        }
        handleFirestoreError(error, OperationType.GET, docPath);
      }
    };

    const fetchCollectionDocs = async <T>(
      colName: string,
      mapDoc: (data: Record<string, any>, docId: string) => T
    ): Promise<T[]> => {
      const colPath = `users/${uid}/${colName}`;
      const q = query(collection(db, 'users', uid, colName), where('ownerId', '==', uid));
      try {
        let snap;
        try {
          snap = await getDocsFromServer(q);
        } catch (err) {
          if (isOfflineOrUnavailableError(err)) {
            snap = await getDocs(q);
          } else {
            throw err;
          }
        }
        return snap.docs.map((docSnap) => mapDoc(docSnap.data(), docSnap.id));
      } catch (error) {
        if (isQuotaExceededError(error)) {
          throw error;
        }
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    };

    const userSnap = await fetchServerDoc(['users', uid], `users/${uid}`);
    const userExists = userSnap.exists();

    const [
      garments,
      outfits,
      proposals,
      dislikedProposals,
      shoppingItems,
      inspirations,
      tryOnHistory,
      prefsSnap,
      refWardrobeSnap,
      recProfileSnap,
    ] = await Promise.all([
      fetchCollectionDocs('garments', (d) => this.mapGarmentDoc(d)).then(sortByCreatedDesc),
      fetchCollectionDocs('outfits', (d) => this.mapOutfitDoc(d)).then(sortByCreatedDesc),
      fetchCollectionDocs('proposed_outfits', (d) => this.mapProposedOutfitDoc(d)),
      fetchCollectionDocs('disliked_proposals', (d, docId) => this.mapDislikedProposalDoc(d, docId)).then(
        sortByCreatedDesc
      ),
      fetchCollectionDocs('shopping_items', (d) => this.mapShoppingItemDoc(d)).then(sortByCreatedDesc),
      fetchCollectionDocs('inspirations', (d) => this.mapInspirationDoc(d)).then(sortByCreatedDesc),
      fetchCollectionDocs('tryon_history', (d) => this.mapTryOnDoc(d)).then(sortByCreatedDesc),
      userExists
        ? fetchServerDoc(['users', uid, 'settings', 'preferences'], `users/${uid}/settings/preferences`)
        : Promise.resolve(null),
      userExists
        ? fetchServerDoc(
            ['users', uid, 'settings', 'reference_wardrobe'],
            `users/${uid}/settings/reference_wardrobe`
          )
        : Promise.resolve(null),
      userExists
        ? fetchServerDoc(
            ['users', uid, 'settings', 'recommendation_profile'],
            `users/${uid}/settings/recommendation_profile`
          )
        : Promise.resolve(null),
    ]);

    const mappedPrefs =
      prefsSnap && prefsSnap.exists() ? this.mapPreferencesDoc(prefsSnap.data()) : null;
    const mappedRef =
      refWardrobeSnap && refWardrobeSnap.exists()
        ? this.mapReferenceWardrobeDoc(refWardrobeSnap.data())
        : null;
    const mappedRec =
      recProfileSnap && recProfileSnap.exists()
        ? this.mapRecommendationProfileDoc(recProfileSnap.data())
        : null;

    return {
      garments,
      outfits,
      proposals,
      dislikedProposals,
      shoppingItems,
      inspirations,
      tryOnHistory,
      preferences: mappedPrefs ? mappedPrefs.preferences : null,
      language: mappedPrefs?.language,
      referenceWardrobe: mappedRef ? mappedRef.profile : null,
      dismissedDuplicates: mappedRef ? mappedRef.dismissed : [],
      personalProfile: mappedRec ? mappedRec.profile : null,
      rotationStats: mappedRec ? mappedRec.rotationStats : {},
    };
  }

  public startListeners(user: User, callbacks: CloudSnapshotCallbacks): void {
    this.stopListeners();
    if (!canMutateCloud()) {
      return;
    }
    const uid = user.uid;

    const subscribeCollection = <T>(
      colName: string,
      mapDoc: (data: Record<string, any>, docId: string) => T,
      onData: (items: T[], meta: { fromCache: boolean }) => void
    ) => {
      const colPath = `users/${uid}/${colName}`;
      const q = query(collection(db, 'users', uid, colName), where('ownerId', '==', uid));
      const unsub = onSnapshot(
        q,
        (snapshot) => {
          if (snapshot.metadata.fromCache && snapshot.empty) {
            return;
          }
          const isServerSnapshot = !snapshot.metadata.fromCache;
          const activeDocPaths = new Set<string>();
          const items: T[] = [];
          snapshot.forEach((docSnap) => {
            const data = docSnap.data();
            const fullPath = `${colPath}/${docSnap.id}`;
            activeDocPaths.add(fullPath);
            if (isServerSnapshot) {
              this.knownCloudDocPaths.add(fullPath);
              if (data.serverCreatedAt instanceof Timestamp) {
                this.createdTimestamps.set(fullPath, data.serverCreatedAt);
              }
              if (typeof data.createdAt === 'string') {
                this.clientCreatedAtCache.set(fullPath, data.createdAt);
              }
            }
            items.push(mapDoc(data, docSnap.id));
          });
          if (isServerSnapshot) {
            this.loadedCollections.add(colPath);
            this.pruneCollectionCache(colPath, activeDocPaths);
          }
          onData(items, { fromCache: snapshot.metadata.fromCache });
        },
        (error) => {
          if (isQuotaExceededError(error)) {
            this.stopListeners();
            callbacks.onSyncError?.(
              "S'ha superat la quota diària gratuïta de lectures de Firestore. L'aplicació continua funcionant en mode local i la sincronització es reprendrà demà."
            );
            return;
          }
          callbacks.onSyncError?.(error.message);
          handleFirestoreError(error, OperationType.LIST, colPath);
        }
      );
      this.unsubscribers.push(unsub);
    };

    subscribeCollection<Garment>(
      'garments',
      (d) => this.mapGarmentDoc(d),
      (items, meta) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onGarments(items, meta);
      }
    );

    subscribeCollection<Outfit>(
      'outfits',
      (d) => this.mapOutfitDoc(d),
      (items) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onOutfits(items);
      }
    );

    subscribeCollection<ProposedOutfit>(
      'proposed_outfits',
      (d) => this.mapProposedOutfitDoc(d),
      callbacks.onProposals
    );

    subscribeCollection<DislikedProposalRecord>(
      'disliked_proposals',
      (d, docId) => this.mapDislikedProposalDoc(d, docId),
      (items) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onDislikedProposals(items);
      }
    );

    subscribeCollection<ShoppingItem>(
      'shopping_items',
      (d) => this.mapShoppingItemDoc(d),
      (items) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onShoppingItems(items);
      }
    );

    subscribeCollection<InspirationLook>(
      'inspirations',
      (d) => this.mapInspirationDoc(d),
      (items) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onInspirations(items);
      }
    );

    subscribeCollection<VirtualTryOnAssessment>(
      'tryon_history',
      (d) => this.mapTryOnDoc(d),
      (items) => {
        items.sort(
          (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        callbacks.onTryOnHistory(items);
      }
    );

    const prefsPath = `users/${uid}/settings/preferences`;
    const prefsUnsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'preferences'),
      (snap) => {
        if (!snap.exists()) return;
        if (snap.metadata.hasPendingWrites || (this.inFlightWriteCounts.get(prefsPath) || 0) > 0) {
          return;
        }
        const d = snap.data();
        if (d.serverCreatedAt instanceof Timestamp) {
          this.createdTimestamps.set(prefsPath, d.serverCreatedAt);
        }
        const mapped = this.mapPreferencesDoc(d);
        callbacks.onPreferences(mapped.preferences, mapped.language);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          this.stopListeners();
          callbacks.onSyncError?.(
            "S'ha superat la quota diària gratuïta de lectures de Firestore. L'aplicació continua funcionant en mode local i la sincronització es reprendrà demà."
          );
          return;
        }
        callbacks.onSyncError?.(error.message);
        handleFirestoreError(error, OperationType.GET, prefsPath);
      }
    );
    this.unsubscribers.push(prefsUnsub);

    const refWardrobePath = `users/${uid}/settings/reference_wardrobe`;
    const refWardrobeUnsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'reference_wardrobe'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        if (d.serverCreatedAt instanceof Timestamp) {
          this.createdTimestamps.set(refWardrobePath, d.serverCreatedAt);
        }
        const mapped = this.mapReferenceWardrobeDoc(d);
        callbacks.onReferenceWardrobe?.(mapped.profile, mapped.dismissed);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          this.stopListeners();
          callbacks.onSyncError?.(
            "S'ha superat la quota diària gratuïta de lectures de Firestore. L'aplicació continua funcionant en mode local i la sincronització es reprendrà demà."
          );
          return;
        }
        callbacks.onSyncError?.(error.message);
        handleFirestoreError(error, OperationType.GET, refWardrobePath);
      }
    );
    this.unsubscribers.push(refWardrobeUnsub);

    const recProfilePath = `users/${uid}/settings/recommendation_profile`;
    const recProfileUnsub = onSnapshot(
      doc(db, 'users', uid, 'settings', 'recommendation_profile'),
      (snap) => {
        if (!snap.exists()) return;
        if (
          snap.metadata.hasPendingWrites ||
          (this.inFlightWriteCounts.get(recProfilePath) || 0) > 0
        ) {
          return;
        }
        const d = snap.data();
        if (d.serverCreatedAt instanceof Timestamp) {
          this.createdTimestamps.set(recProfilePath, d.serverCreatedAt);
        }
        const mapped = this.mapRecommendationProfileDoc(d);
        callbacks.onRecommendationProfile?.(mapped.profile, mapped.rotationStats);
      },
      (error) => {
        if (isQuotaExceededError(error)) {
          this.stopListeners();
          callbacks.onSyncError?.(
            "S'ha superat la quota diària gratuïta de lectures de Firestore. L'aplicació continua funcionant en mode local i la sincronització es reprendrà demà."
          );
          return;
        }
        callbacks.onSyncError?.(error.message);
        handleFirestoreError(error, OperationType.GET, recProfilePath);
      }
    );
    this.unsubscribers.push(recProfileUnsub);
  }

  // --- CRUD Sync Writers ---
  public async upsertGarment(
    garment: Garment,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(garment.id, 'garment');
    const compressedImg = await compressImageForFirestore(garment.imageUrl);
    const normalizedOccasions = Array.isArray(garment.occasions)
      ? normalizeOccasionsList(garment.occasions)
      : [];
    const normalizedFormality = normalizeFormalityLevels(garment.formality);
    const validPrice =
      typeof garment.price === 'number' &&
      Number.isFinite(garment.price) &&
      garment.price >= 0 &&
      garment.price <= 1000000
        ? garment.price
        : undefined;
    const safeWearCount = Number.isFinite(Number(garment.wearCount))
      ? Math.max(0, Math.min(100000, Math.round(Number(garment.wearCount))))
      : 0;
    const safeName = clampString((typeof garment.name === 'string' ? garment.name : '').trim() || 'Peça', 200);

    await this.writeDocWithTimestamp(
      `users/${uid}/garments/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        id: docId,
        ownerId: uid,
        name: safeName,
        category: clampString(garment.category || 'tops', 40),
        subcategory: clampString(garment.subcategory || 'top', 60),
        primaryColor: clampString(garment.primaryColor || '', 80),
        secondaryColors: clampStringList(garment.secondaryColors, 20, 60),
        pattern: clampString(garment.pattern || 'liso', 80),
        material: clampString(garment.material || '', 120),
        style: clampStringList(
          (Array.isArray(garment.style) ? garment.style : [garment.style || ''])
            .flatMap((s) => String(s || '').split(/[,;]+/))
            .map((s) => s.trim())
            .filter(Boolean),
          20,
          80
        ),
        season: clampStringList(garment.season, 10, 30),
        occasions:
          normalizedOccasions.length > 0
            ? clampStringList(normalizedOccasions, 7, 40)
            : undefined,
        formality:
          normalizedFormality.length > 0
            ? clampStringList(normalizedFormality, 4, 30)
            : undefined,
        status:
          garment.status === 'pending' ||
          garment.status === 'archived' ||
          garment.status === 'discarded'
            ? garment.status
            : 'owned',
        condition:
          typeof garment.condition === 'string' && garment.condition.trim()
            ? clampString(garment.condition, 60)
            : undefined,
        brand:
          typeof garment.brand === 'string' && garment.brand.trim()
            ? clampString(garment.brand, 120)
            : undefined,
        price: validPrice,
        acquisitionDate:
          typeof garment.acquisitionDate === 'string' && garment.acquisitionDate.trim()
            ? clampString(garment.acquisitionDate, 40)
            : undefined,
        notes:
          typeof garment.notes === 'string' && garment.notes.trim()
            ? clampString(garment.notes, 2000)
            : undefined,
        tags: clampStringList(garment.tags, 30, 60),
        imageUrl: compressedImg,
        wearCount: safeWearCount,
        lastWornDate:
          typeof garment.lastWornDate === 'string' && garment.lastWornDate.trim()
            ? clampString(garment.lastWornDate, 40)
            : undefined,
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : garment.createdAt || new Date().toISOString(),
          64
        ),
        updatedAt: clampString(garment.updatedAt || new Date().toISOString(), 64),
        objectiveTraits: sanitizeGarmentObjectiveTraits(garment.objectiveTraits),
        personalPreference: sanitizeGarmentPersonalPref(garment.personalPreference),
        garmentCompatibility: sanitizeGarmentCompatibility(garment.garmentCompatibility),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async incrementGarmentWear(
    garment: Garment,
    wearCount: number,
    lastWornDate: string
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    await this.ensureUserProfile(this.currentUser);
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(garment.id, 'garment');
    const docPath = `users/${uid}/garments/${docId}`;
    const docRef = doc(db, 'users', uid, 'garments', docId);
    try {
      await updateDoc(docRef, {
        wearCount: Math.max(0, Math.min(100000, Number(wearCount) || 0)),
        lastWornDate: clampString(lastWornDate, 40),
        updatedAt: new Date().toISOString(),
        serverUpdatedAt: serverTimestamp(),
      });
    } catch (error: any) {
      if (error?.code === 'not-found') {
        await this.upsertGarment({ ...garment, wearCount, lastWornDate });
        return;
      }
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  public async removeGarment(id: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId = sanitizeFirestoreId(id, 'garment');
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/garments/${docId}`);
  }

  public async upsertOutfit(
    outfit: Outfit,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(outfit.id, 'outfit');
    const compressedRef = outfit.referenceImage
      ? await compressImageForFirestore(outfit.referenceImage)
      : undefined;

    await this.writeDocWithTimestamp(
      `users/${uid}/outfits/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        id: docId,
        ownerId: uid,
        name: clampString(outfit.name || 'Outfit', 200),
        topId: outfit.topId ? sanitizeFirestoreId(outfit.topId) : undefined,
        bottomId: outfit.bottomId ? sanitizeFirestoreId(outfit.bottomId) : undefined,
        onePieceId: outfit.onePieceId ? sanitizeFirestoreId(outfit.onePieceId) : undefined,
        midLayerId: outfit.midLayerId ? sanitizeFirestoreId(outfit.midLayerId) : undefined,
        outerwearId: outfit.outerwearId ? sanitizeFirestoreId(outfit.outerwearId) : undefined,
        footwearId: clampString(outfit.footwearId || '', 128),
        bagId: clampString(outfit.bagId || '', 128),
        accessoryIds: clampStringList(outfit.accessoryIds, 20, 128),
        rating: Math.max(1, Math.min(5, Number(outfit.rating) || 5)),
        feedback: outfit.feedback,
        favorite: Boolean(outfit.favorite),
        season: clampStringList(outfit.season, 10, 30),
        style: clampString(
          outfit.style && outfit.style.toLowerCase() !== 'atemporal' ? outfit.style : 'Minimalista',
          120
        ),
        occasion: outfit.occasion ? clampString(outfit.occasion, 60) : undefined,
        notes: outfit.notes ? clampString(outfit.notes, 3000) : undefined,
        harmonyReason: outfit.harmonyReason ? clampString(outfit.harmonyReason, 2000) : undefined,
        source: outfit.source ? clampString(outfit.source, 40) : undefined,
        inspirationId: outfit.inspirationId
          ? sanitizeFirestoreId(outfit.inspirationId)
          : undefined,
        wearCount: Math.max(0, Math.min(100000, Number(outfit.wearCount) || 0)),
        lastWornDate: outfit.lastWornDate ? clampString(outfit.lastWornDate, 40) : undefined,
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : outfit.createdAt || new Date().toISOString(),
          64
        ),
        referenceImage: compressedRef,
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async removeOutfit(id: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId = sanitizeFirestoreId(id, 'outfit');
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/outfits/${docId}`);
  }

  public async syncProposedOutfits(proposals: ProposedOutfit[]): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    await this.ensureUserProfile(this.currentUser);

    const colPath = `users/${uid}/proposed_outfits`;
    const q = query(collection(db, 'users', uid, 'proposed_outfits'), where('ownerId', '==', uid));
    let existingIds: string[] = [];
    try {
      const snap = await getDocs(q);
      existingIds = snap.docs.map((d) => d.id);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }

    const nextIds = new Set(proposals.map((p) => sanitizeFirestoreId(p.tempId, 'prop')));
    for (const oldId of existingIds) {
      if (!nextIds.has(oldId)) {
        await this.deleteDocAtPath(`${colPath}/${oldId}`);
      }
    }

    for (const prop of proposals) {
      const docId = sanitizeFirestoreId(prop.tempId, 'prop');
      await this.writeDocWithTimestamp(`${colPath}/${docId}`, (createdAtVal) => ({
        tempId: docId,
        ownerId: uid,
        title: clampString(prop.title || 'Proposta', 200),
        topId: prop.topId ? sanitizeFirestoreId(prop.topId) : undefined,
        bottomId: prop.bottomId ? sanitizeFirestoreId(prop.bottomId) : undefined,
        onePieceId: prop.onePieceId ? sanitizeFirestoreId(prop.onePieceId) : undefined,
        midLayerId: prop.midLayerId ? sanitizeFirestoreId(prop.midLayerId) : undefined,
        outerwearId: prop.outerwearId ? sanitizeFirestoreId(prop.outerwearId) : undefined,
        footwearId: prop.footwearId ? sanitizeFirestoreId(prop.footwearId) : undefined,
        bagId: prop.bagId ? sanitizeFirestoreId(prop.bagId) : undefined,
        accessoryIds: clampStringList(prop.accessoryIds, 20, 128),
        stylingNote: clampString(prop.stylingNote || '', 3000),
        harmonyReason: clampString(prop.harmonyReason || '', 2000),
        style: clampString(
          prop.style && prop.style.toLowerCase() !== 'atemporal' ? prop.style : 'Minimalista',
          120
        ),
        season: prop.season ? clampStringList(prop.season, 10, 30) : undefined,
        occasion: prop.occasion ? clampString(prop.occasion, 60) : undefined,
        feedback: prop.feedback,
        anchorGarmentIds: Array.isArray(prop.anchorGarmentIds) && prop.anchorGarmentIds.length > 0
          ? clampStringList(prop.anchorGarmentIds, 10, 128)
          : undefined,
        highlightReason: prop.highlightReason ? clampString(prop.highlightReason, 500) : undefined,
        creativityLevel:
          prop.creativityLevel === 'safe' || prop.creativityLevel === 'balanced' || prop.creativityLevel === 'exploratory'
            ? prop.creativityLevel
            : undefined,
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }));
    }
  }

  public async upsertDislikedProposal(
    record: DislikedProposalRecord,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId =
      record.id && /^[a-zA-Z0-9_-]{1,128}$/.test(record.id)
        ? record.id
        : `dislike_${hashString(`${record.exactSignature}|${record.coreSignature}`)}`;
    await this.writeDocWithTimestamp(
      `users/${uid}/disliked_proposals/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        ownerId: uid,
        exactSignature: clampString(record.exactSignature, 512),
        coreSignature: clampString(record.coreSignature, 512),
        title: clampString(record.title || '', 200),
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : record.createdAt || new Date().toISOString(),
          64
        ),
        rejectionCount:
          typeof record.rejectionCount === 'number' && Number.isFinite(record.rejectionCount)
            ? Math.max(1, Math.min(1000, Math.round(record.rejectionCount)))
            : undefined,
        lastRejectedAt: record.lastRejectedAt ? clampString(record.lastRejectedAt, 64) : undefined,
        reasons:
          Array.isArray(record.reasons) && record.reasons.length > 0
            ? clampStringList(record.reasons, 10, 60)
            : undefined,
        note: record.note ? clampString(record.note, 1000) : undefined,
        occasion: record.occasion ? clampString(record.occasion, 60) : undefined,
        style: record.style ? clampString(record.style, 120) : undefined,
        seasons:
          Array.isArray(record.seasons) && record.seasons.length > 0
            ? clampStringList(record.seasons, 10, 30)
            : undefined,
        itemIds:
          Array.isArray(record.itemIds) && record.itemIds.length > 0
            ? clampStringList(record.itemIds, 20, 128)
            : undefined,
        problematicGarmentIds:
          Array.isArray(record.problematicGarmentIds) && record.problematicGarmentIds.length > 0
            ? clampStringList(record.problematicGarmentIds, 20, 128)
            : undefined,
        colorPairs:
          Array.isArray(record.colorPairs) && record.colorPairs.length > 0
            ? clampStringList(record.colorPairs, 30, 120)
            : undefined,
        subcategoryPairs:
          Array.isArray(record.subcategoryPairs) && record.subcategoryPairs.length > 0
            ? clampStringList(record.subcategoryPairs, 30, 120)
            : undefined,
        summaryRule: record.summaryRule ? clampString(record.summaryRule, 500) : undefined,
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async removeDislikedProposal(record: DislikedProposalRecord): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId =
      record.id && /^[a-zA-Z0-9_-]{1,128}$/.test(record.id)
        ? record.id
        : `dislike_${hashString(`${record.exactSignature}|${record.coreSignature}`)}`;
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/disliked_proposals/${docId}`);
  }

  public async upsertShoppingItem(
    item: ShoppingItem,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(item.id, 'shop');
    const compressedRef = item.referenceImageUrl
      ? await compressImageForFirestore(item.referenceImageUrl)
      : undefined;

    await this.writeDocWithTimestamp(
      `users/${uid}/shopping_items/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        id: docId,
        ownerId: uid,
        title: clampString(item.title || 'Peça', 240),
        category: clampString(item.category || 'tops', 40),
        subcategory: clampString(item.subcategory || 'top', 60),
        recommendedColor: clampString(item.recommendedColor || '', 100),
        cutsAndFeatures: clampString(item.cutsAndFeatures || '', 1000),
        priority: item.priority || 'medium',
        maxBudget:
          typeof item.maxBudget === 'number' && item.maxBudget >= 0 ? item.maxBudget : undefined,
        unlockedCombosCount: Math.max(
          0,
          Math.min(100000, Number(item.unlockedCombosCount) || 0)
        ),
        whyNeeded: item.whyNeeded ? clampString(item.whyNeeded, 1000) : undefined,
        gapCovered: item.gapCovered ? clampString(item.gapCovered, 500) : undefined,
        compatibleGarmentIds: item.compatibleGarmentIds
          ? clampStringList(item.compatibleGarmentIds, 30, 128)
          : undefined,
        ownedAlternativeId: item.ownedAlternativeId
          ? sanitizeFirestoreId(item.ownedAlternativeId)
          : undefined,
        ownedAlternativeNote: item.ownedAlternativeNote
          ? clampString(item.ownedAlternativeNote, 500)
          : undefined,
        referenceImageUrl: compressedRef,
        notes: item.notes ? clampString(item.notes, 2000) : undefined,
        source: clampString(item.source || 'manual', 40),
        verifiedProduct: item.verifiedProduct,
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : item.createdAt || new Date().toISOString(),
          64
        ),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async removeShoppingItem(id: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId = sanitizeFirestoreId(id, 'shop');
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/shopping_items/${docId}`);
  }

  public async upsertInspiration(
    look: InspirationLook,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(look.id, 'insp');
    const compressedImg = await compressImageForFirestore(look.imageUrl);

    await this.writeDocWithTimestamp(
      `users/${uid}/inspirations/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        id: docId,
        ownerId: uid,
        title: clampString(look.title || 'Inspiració', 240),
        imageUrl: compressedImg,
        aestheticStyle: clampString(look.aestheticStyle || '', 200),
        stylingRule: clampString(look.stylingRule || '', 1000),
        compatibilityScore: Math.max(0, Math.min(100, Number(look.compatibilityScore) || 0)),
        detectedOutfitsCount:
          typeof look.detectedOutfitsCount === 'number'
            ? Math.max(0, Math.min(20, look.detectedOutfitsCount))
            : undefined,
        deconstructedPieces: Array.isArray(look.deconstructedPieces)
          ? look.deconstructedPieces.slice(0, 40)
          : [],
        missingPiecesShopping: Array.isArray(look.missingPiecesShopping)
          ? look.missingPiecesShopping.slice(0, 30)
          : [],
        adaptedOutfits: Array.isArray(look.adaptedOutfits)
          ? look.adaptedOutfits.slice(0, 20)
          : undefined,
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : look.createdAt || new Date().toISOString(),
          64
        ),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async removeInspiration(id: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId = sanitizeFirestoreId(id, 'insp');
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/inspirations/${docId}`);
  }

  public async savePreferences(prefs: StylePreferences, language: Language): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    await this.writeDocWithTimestamp(
      `users/${uid}/settings/preferences`,
      (createdAtVal) => ({
        ownerId: uid,
        predominantStyle: clampString(prefs.predominantStyle || '', 200),
        exploreStyles: clampStringList(prefs.exploreStyles, 20, 80),
        customStyles: clampStringList(prefs.customStyles, 20, 80),
        favoriteColors: clampStringList(prefs.favoriteColors, 50, 80),
        avoidedColors: clampStringList(prefs.avoidedColors, 50, 80),
        preferredGarments: clampStringList(prefs.preferredGarments, 50, 80),
        preferredSilhouettes: clampStringList(prefs.preferredSilhouettes, 50, 80),
        preferredSeasons: clampStringList(prefs.preferredSeasons, 10, 30),
        budgetLevel: clampString(prefs.budgetLevel || '', 200),
        favoriteStores: clampStringList(prefs.favoriteStores, 50, 80),
        clothingSize: clampString(prefs.clothingSize || '', 60),
        shoeSize: clampString(prefs.shoeSize || '', 60),
        footwearPrefs: clampString(prefs.footwearPrefs || '', 500),
        bagAndAccessoryPrefs: clampString(prefs.bagAndAccessoryPrefs || '', 500),
        language: language === 'ca' ? 'ca' : 'es',
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      { hasClientCreatedAt: false }
    );
  }

  public async saveReferenceWardrobe(
    profile: ReferenceWardrobeProfile,
    dismissed: DismissedDuplicateRule[]
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const rawEntries = (Array.isArray(profile.entries) ? profile.entries : []).slice(0, 100);
    const safeEntries = await Promise.all(
      rawEntries.map(async (e) => {
        let safeRefImg: string | undefined;
        if (typeof e.referenceImageUrl === 'string' && e.referenceImageUrl.trim()) {
          safeRefImg = e.referenceImageUrl.startsWith('data:image/')
            ? await compressImageForFirestore(e.referenceImageUrl, 45_000)
            : clampString(e.referenceImageUrl.trim(), 1000);
        }
        return {
          id: clampString(e.id || `ref_${Date.now()}`, 128),
          category: clampString(e.category || 'tops', 40),
          subcategory: clampString(e.subcategory || 'top', 60),
          label: clampString(e.label || '', 240),
          targetQuantity: Math.max(0, Math.min(200, Math.round(Number(e.targetQuantity) || 0))),
          styles: clampStringList(e.styles, 20, 80),
          occasions: clampStringList(e.occasions, 20, 80),
          seasons: clampStringList(e.seasons, 10, 30),
          role:
            e.role === 'basic' ||
            e.role === 'versatile' ||
            e.role === 'special' ||
            e.role === 'experimental'
              ? e.role
              : 'versatile',
          ...(Array.isArray(e.recommendedColors) && e.recommendedColors.length > 0
            ? { recommendedColors: clampStringList(e.recommendedColors, 20, 60) }
            : {}),
          ...(e.fitOrCut ? { fitOrCut: clampString(e.fitOrCut, 240) } : {}),
          ...(Array.isArray(e.matchKeywords) && e.matchKeywords.length > 0
            ? { matchKeywords: clampStringList(e.matchKeywords, 20, 60) }
            : {}),
          ...(safeRefImg ? { referenceImageUrl: safeRefImg } : {}),
          ...(e.notes ? { notes: clampString(e.notes, 500) } : {}),
        };
      })
    );
    const safeDismissed = (Array.isArray(dismissed) ? dismissed : [])
      .slice(0, 200)
      .map((d) => ({
        pairKey: clampString(d.pairKey || '', 260),
        garmentIds: Array.isArray(d.garmentIds)
          ? d.garmentIds.slice(0, 2).map((id) => clampString(id, 128))
          : [],
        action: d.action === 'useful_variant' ? 'useful_variant' : 'dismissed',
        createdAt: clampString(d.createdAt || new Date().toISOString(), 64),
      }));

    await this.writeDocWithTimestamp(
      `users/${uid}/settings/reference_wardrobe`,
      (createdAtVal) => ({
        ownerId: uid,
        baseStyleHeadline: clampString(
          profile.baseStyleHeadline || "Minimalisme contemporani amb barreja d'estils",
          240
        ),
        customStyles: clampStringList(profile.customStyles, 30, 80),
        customOccasions: clampStringList(profile.customOccasions, 30, 80),
        entries: safeEntries,
        dismissedDuplicates: safeDismissed,
        updatedAt: clampString(profile.updatedAt || new Date().toISOString(), 64),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      { hasClientCreatedAt: false }
    );
  }

  public async saveRecommendationProfile(
    profile: PersonalPreferencesProfile,
    rotationStats: Record<string, GarmentRotationStats>
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const safeUsualFormality = sanitizeUsualFormalityList(
      normalizeFormalityLevels(profile.styleAndOccasion?.usualFormality)
    );
    const safeColorEnums = sanitizeColorPreferenceEnums(profile.colors);

    const safeScoredRules = (
      rules: ScoredPreferenceRule<string>[],
      maxItems: number
    ): ScoredPreferenceRule<string>[] =>
      (Array.isArray(rules) ? rules : []).slice(0, maxItems).map((r) => ({
        key: clampString(r.key || '', 140),
        ...(r.label ? { label: clampString(r.label, 140) } : {}),
        polarity: r.polarity === 'negative' ? 'negative' : 'positive',
        level:
          r.level === 'explicit_prohibition' || r.level === 'strong_preference'
            ? r.level
            : 'exploratory',
        origin:
          r.origin === 'manual' || r.origin === 'accumulated_learning'
            ? r.origin
            : 'outfit_feedback',
        weight: Math.max(0, Math.min(1, Number(r.weight) || 0)),
        confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0)),
        evidenceCount: Math.max(1, Math.min(1000, Math.round(Number(r.evidenceCount) || 1))),
        updatedAt: clampString(r.updatedAt || new Date().toISOString(), 64),
      }));

    const safeColorPairs = (
      rules: ColorPairRule[],
      maxItems: number
    ): ColorPairRule[] =>
      (Array.isArray(rules) ? rules : []).slice(0, maxItems).map((r) => ({
        pairKey: clampString(r.pairKey || '', 160),
        colorA: clampString(r.colorA || '', 80),
        colorB: clampString(r.colorB || '', 80),
        state:
          r.state === 'preferred' ||
          r.state === 'accepted' ||
          r.state === 'low_preference' ||
          r.state === 'rejected' ||
          r.state === 'explicitly_prohibited'
            ? r.state
            : 'neutral_unknown',
        level:
          r.level === 'explicit_prohibition' || r.level === 'strong_preference'
            ? r.level
            : 'exploratory',
        origin:
          r.origin === 'manual' || r.origin === 'accumulated_learning'
            ? r.origin
            : 'outfit_feedback',
        confidence: Math.max(0, Math.min(1, Number(r.confidence) || 0)),
        evidenceCount: Math.max(1, Math.min(1000, Math.round(Number(r.evidenceCount) || 1))),
        positiveCount: Math.max(0, Math.min(1000, Math.round(Number(r.positiveCount) || 0))),
        negativeCount: Math.max(0, Math.min(1000, Math.round(Number(r.negativeCount) || 0))),
        updatedAt: clampString(r.updatedAt || new Date().toISOString(), 64),
      }));

    const safeOccasionList = Object.values(profile.styleAndOccasion?.occasionPreferences || {})
      .filter((o): o is OccasionPreferenceRule => Boolean(o && o.occasion))
      .slice(0, 15)
      .map((o) => ({
        occasion: clampString(o.occasion, 60),
        preferredStyles: clampStringList(o.preferredStyles, 20, 80),
        avoidedStyles: clampStringList(o.avoidedStyles, 20, 80),
        preferredFormalities: clampStringList(o.preferredFormalities, 4, 30),
        avoidedGarmentTypes: clampStringList(o.avoidedGarmentTypes, 20, 60),
        origin: o.origin === 'manual' || o.origin === 'accumulated_learning' ? o.origin : 'outfit_feedback',
        updatedAt: clampString(o.updatedAt || new Date().toISOString(), 64),
      }));

    const safeRotationEntries = Object.values(rotationStats || {})
      .filter((s): s is GarmentRotationStats => Boolean(s && s.garmentId))
      .slice(0, 400)
      .map((s) => ({
        garmentId: clampString(s.garmentId, 128),
        appearancesInProposals: Math.max(0, Math.min(100000, Math.round(Number(s.appearancesInProposals) || 0))),
        openProposalsCount: Math.max(0, Math.min(1000, Math.round(Number(s.openProposalsCount) || 0))),
        positiveRatings: Math.max(0, Math.min(10000, Math.round(Number(s.positiveRatings) || 0))),
        negativeRatings: Math.max(0, Math.min(10000, Math.round(Number(s.negativeRatings) || 0))),
        ...(s.lastAppearedAt ? { lastAppearedAt: clampString(s.lastAppearedAt, 64) } : {}),
        eligibleNotSelectedCount: Math.max(0, Math.min(100000, Math.round(Number(s.eligibleNotSelectedCount) || 0))),
        savedOutfitsCount: Math.max(0, Math.min(1000, Math.round(Number(s.savedOutfitsCount) || 0))),
      }));

    const clampWeight = (val: unknown, fallback: number): number => {
      const num = Number(val);
      return val !== null && val !== undefined && val !== '' && Number.isFinite(num)
        ? Math.max(0, Math.min(1, num))
        : fallback;
    };
    const w = profile.scoringWeights || DEFAULT_RECOMMENDATION_WEIGHTS;
    const safeCompatibilityMatrix = (Array.isArray(profile.compatibilityMatrix)
      ? profile.compatibilityMatrix
      : []
    )
      .slice(0, 200)
      .map((r: CompatibilityMatrixRule) => ({
        id: clampString(r.id || 'cm', 100),
        categoryA: clampString(r.categoryA || '', 80),
        categoryB: clampString(r.categoryB || '', 80),
        pairKey: clampString(r.pairKey || '', 160),
        state:
          r.state === 'preferred' ||
          r.state === 'compatible' ||
          r.state === 'not_preferred' ||
          r.state === 'prohibited'
            ? r.state
            : 'undefined',
        ...(r.conditions
          ? {
              conditions: {
                ...(Array.isArray(r.conditions.styles) && r.conditions.styles.length > 0
                  ? { styles: clampStringList(r.conditions.styles, 15, 60) }
                  : {}),
                ...(Array.isArray(r.conditions.occasions) && r.conditions.occasions.length > 0
                  ? { occasions: clampStringList(r.conditions.occasions, 10, 60) }
                  : {}),
                ...(Array.isArray(r.conditions.seasons) && r.conditions.seasons.length > 0
                  ? { seasons: clampStringList(r.conditions.seasons, 6, 30) }
                  : {}),
                ...(Array.isArray(r.conditions.formalities) && r.conditions.formalities.length > 0
                  ? { formalities: clampStringList(r.conditions.formalities, 4, 30) }
                  : {}),
              },
            }
          : {}),
        ...(r.note ? { note: clampString(r.note, 400) } : {}),
        origin:
          r.origin === 'manual' || r.origin === 'accumulated_learning'
            ? r.origin
            : 'outfit_feedback',
        updatedAt: clampString(r.updatedAt || new Date().toISOString(), 64),
      }));

    await this.writeDocWithTimestamp(
      `users/${uid}/settings/recommendation_profile`,
      (createdAtVal) => ({
        ownerId: uid,
        version: Math.max(1, Math.min(100, Number(profile.version) || 2)),
        updatedAt: clampString(profile.updatedAt || new Date().toISOString(), 64),
        colors: {
          preferredColors: safeScoredRules(profile.colors?.preferredColors, 120),
          dislikedColors: safeScoredRules(profile.colors?.dislikedColors, 120),
          colorPairRules: safeColorPairs(profile.colors?.colorPairRules, 200),
          ...safeColorEnums,
        },
        garmentsAndSilhouettes: {
          preferredGarmentTypes: safeScoredRules(profile.garmentsAndSilhouettes?.preferredGarmentTypes, 120),
          dislikedGarmentTypes: safeScoredRules(profile.garmentsAndSilhouettes?.dislikedGarmentTypes, 120),
          dislikedGarmentIds: safeScoredRules(profile.garmentsAndSilhouettes?.dislikedGarmentIds, 200),
          preferredSilhouettes: safeScoredRules(profile.garmentsAndSilhouettes?.preferredSilhouettes, 120),
          dislikedSilhouettes: safeScoredRules(profile.garmentsAndSilhouettes?.dislikedSilhouettes, 120),
          preferredProportions: safeScoredRules(profile.garmentsAndSilhouettes?.preferredProportions, 80),
          preferredCategoryPairings: safeScoredRules(profile.garmentsAndSilhouettes?.preferredCategoryPairings, 150),
          rejectedCategoryPairings: safeScoredRules(profile.garmentsAndSilhouettes?.rejectedCategoryPairings, 150),
          rejectedGarmentPairings: safeScoredRules(profile.garmentsAndSilhouettes?.rejectedGarmentPairings, 200),
        },
        styleAndOccasion: {
          preferredStyles: safeScoredRules(profile.styleAndOccasion?.preferredStyles, 80),
          avoidedStyles: safeScoredRules(profile.styleAndOccasion?.avoidedStyles, 80),
          usualFormality: safeUsualFormality,
        },
        occasionPrefsList: safeOccasionList,
        scoringWeights: {
          personalPreferences: clampWeight(w.personalPreferences, 0.35),
          personalColorHarmony: clampWeight(w.personalColorHarmony, 0.25),
          occasionAndStyleFit: clampWeight(w.occasionAndStyleFit, 0.15),
          silhouetteAndProportions: clampWeight(w.silhouetteAndProportions, 0.1),
          underusedGarmentRotation: clampWeight(w.underusedGarmentRotation, 0.1),
          proposalDiversity: clampWeight(w.proposalDiversity, 0.05),
        },
        rotationEntries: safeRotationEntries,
        compatibilityMatrix: safeCompatibilityMatrix,
        silhouettePrefs: {
          cutRatingsList: recordToScaleList(profile.silhouettePrefs?.cutRatings, 40),
          volumePairRules: (Array.isArray(profile.silhouettePrefs?.volumePairRules)
            ? profile.silhouettePrefs!.volumePairRules
            : []
          )
            .slice(0, 60)
            .map((vr) => ({
              id: clampString(vr.id || 'vp', 80),
              topVolume: clampString(vr.topVolume || '', 60),
              bottomVolume: clampString(vr.bottomVolume || '', 60),
              state:
                vr.state === 'preferred' ||
                vr.state === 'compatible' ||
                vr.state === 'not_preferred' ||
                vr.state === 'prohibited'
                  ? vr.state
                  : 'undefined',
              ...(vr.note ? { note: clampString(vr.note, 300) } : {}),
            })),
          fitNote: clampString(profile.silhouettePrefs?.fitNote || '', 500),
        },
        fabricPrefs: {
          textureRatingsList: recordToScaleList(profile.fabricPrefs?.textureRatings, 40),
          materialNotes: clampString(profile.fabricPrefs?.materialNotes || '', 500),
        },
        layeringPrefs: {
          layerPreference:
            profile.layeringPrefs?.layerPreference === 'minimal_layers' ||
            profile.layeringPrefs?.layerPreference === 'balanced' ||
            profile.layeringPrefs?.layerPreference === 'rich_layering'
              ? profile.layeringPrefs.layerPreference
              : 'any',
          comboStyleRatingsList: recordToScaleList(profile.layeringPrefs?.comboStyleRatings, 40),
          allowSocksOverTights:
            profile.layeringPrefs?.allowSocksOverTights !== undefined
              ? Boolean(profile.layeringPrefs.allowSocksOverTights)
              : true,
        },
        quizState: {
          completedSteps: clampStringList(profile.quizState?.completedSteps, 20, 60),
          skippedSteps: clampStringList(profile.quizState?.skippedSteps, 20, 60),
          currentStepIndex: Math.max(
            0,
            Math.min(50, Math.round(Number(profile.quizState?.currentStepIndex) || 0))
          ),
          moodboardIds: clampStringList(profile.quizState?.moodboardIds, 30, 80),
          ...(profile.quizState?.completedAt
            ? { completedAt: clampString(profile.quizState.completedAt, 64) }
            : {}),
          ...(profile.quizState?.updatedAt
            ? { updatedAt: clampString(profile.quizState.updatedAt, 64) }
            : {}),
        },
        manualRatingsList: recordToScaleList(profile.manualRatings, 300),
        customStyles: clampStringList(profile.customStyles, 30, 80),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      { hasClientCreatedAt: false }
    );
  }

  public async upsertTryOn(
    entry: VirtualTryOnAssessment,
    options?: { isKnownNew?: boolean; verifyFromServer?: boolean }
  ): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const docId = sanitizeFirestoreId(entry.id, 'tryon');
    const compressedImg = await compressImageForFirestore(entry.userPhotoUrl);

    await this.writeDocWithTimestamp(
      `users/${uid}/tryon_history/${docId}`,
      (createdAtVal, existingClientCreatedAt) => ({
        id: docId,
        ownerId: uid,
        userPhotoUrl: compressedImg,
        outfitId: clampString(entry.outfitId || '', 128),
        outfitName: clampString(entry.outfitName || '', 240),
        stylingOptions: entry.stylingOptions || {
          tuckedIn: true,
          rolledSleeves: false,
          outerwearOpen: true,
          customNote: '',
        },
        fitAssessment: clampString(entry.fitAssessment || '', 3000),
        proportionNotes: clampString(entry.proportionNotes || '', 3000),
        stylingTips: clampStringList(entry.stylingTips, 20, 400),
        isAiAnalysis: true,
        createdAt: clampString(
          existingClientCreatedAt !== undefined
            ? existingClientCreatedAt
            : entry.createdAt || new Date().toISOString(),
          64
        ),
        serverCreatedAt: createdAtVal,
        serverUpdatedAt: serverTimestamp(),
      }),
      options
    );
  }

  public async removeTryOn(id: string): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const docId = sanitizeFirestoreId(id, 'tryon');
    await this.deleteDocAtPath(`users/${this.currentUser.uid}/tryon_history/${docId}`);
  }

  public async clearAllUserCollections(): Promise<void> {
    if (!this.currentUser || !canMutateCloud()) return;
    const uid = this.currentUser.uid;
    const collections = [
      'garments',
      'outfits',
      'proposed_outfits',
      'disliked_proposals',
      'shopping_items',
      'inspirations',
      'tryon_history',
    ];
    for (const colName of collections) {
      const colPath = `users/${uid}/${colName}`;
      const q = query(collection(db, 'users', uid, colName), where('ownerId', '==', uid));
      try {
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          await this.deleteDocAtPath(`${colPath}/${d.id}`);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    }
  }

  public async autoSyncOnSignIn(_localData: {
    garments: Garment[];
    outfits: Outfit[];
    proposals: ProposedOutfit[];
    disliked: DislikedProposalRecord[];
    shoppingItems: ShoppingItem[];
    inspirations: InspirationLook[];
    tryOnHistory: VirtualTryOnAssessment[];
    preferences: StylePreferences;
    language: Language;
  }): Promise<{ uploadedCount: number; skippedReason?: string }> {
    if (!this.currentUser) return { uploadedCount: 0, skippedReason: 'not_signed_in' };
    if (!canMutateCloud()) {
      return { uploadedCount: 0, skippedReason: 'dev_environment' };
    }
    // Never auto-push localStorage into production Firestore on startup, sign-in, or publish.
    // Production listeners treat Firestore as strictly read-authoritative; uploads only happen on explicit user actions.
    return { uploadedCount: 0, skippedReason: 'auto_upload_disabled' };
  }

  public async migrateLocalDataToCloud(localData: {
    garments: Garment[];
    dirtyGarmentIds?: string[];
    outfits: Outfit[];
    proposals: ProposedOutfit[];
    disliked: DislikedProposalRecord[];
    shoppingItems: ShoppingItem[];
    inspirations: InspirationLook[];
    tryOnHistory: VirtualTryOnAssessment[];
    preferences: StylePreferences;
    personalPreferences?: PersonalPreferencesProfile;
    garmentRotationStats?: Record<string, GarmentRotationStats>;
    language: Language;
    referenceWardrobe?: ReferenceWardrobeProfile;
    dismissedDuplicates?: DismissedDuplicateRule[];
  }): Promise<{
    uploadedCount: number;
    uploadedGarmentIds: string[];
    failedCount: number;
    lastError?: string;
  }> {
    if (!this.currentUser || !canMutateCloud()) {
      return { uploadedCount: 0, uploadedGarmentIds: [], failedCount: 0 };
    }
    const uid = this.currentUser.uid;
    await this.ensureUserProfile(this.currentUser);

    const getExistingIds = async (colName: string, shouldQuery: boolean): Promise<Set<string>> => {
      if (!shouldQuery) return new Set();
      const colPath = `users/${uid}/${colName}`;
      const q = query(collection(db, 'users', uid, colName), where('ownerId', '==', uid));
      try {
        let snap;
        try {
          snap = await getDocsFromServer(q);
        } catch (err) {
          if (isOfflineOrUnavailableError(err)) {
            snap = await getDocs(q);
          } else {
            throw err;
          }
        }
        this.loadedCollections.add(colPath);
        const activePaths = new Set<string>();
        snap.docs.forEach((docSnap) => {
          const fullPath = `${colPath}/${docSnap.id}`;
          activePaths.add(fullPath);
          this.knownCloudDocPaths.add(fullPath);
          if (docSnap.data()?.serverCreatedAt instanceof Timestamp) {
            this.createdTimestamps.set(fullPath, docSnap.data().serverCreatedAt as Timestamp);
          }
          if (typeof docSnap.data()?.createdAt === 'string') {
            this.clientCreatedAtCache.set(fullPath, docSnap.data().createdAt);
          }
        });
        this.pruneCollectionCache(colPath, activePaths);
        return new Set(snap.docs.map((d) => d.id));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, colPath);
      }
    };

    const [
      cloudGarmentIds,
      cloudOutfitIds,
      cloudProposalIds,
      cloudDislikedIds,
      cloudShoppingIds,
      cloudInspirationIds,
      cloudTryOnIds,
    ] = await Promise.all([
      getExistingIds('garments', localData.garments.length > 0),
      getExistingIds('outfits', localData.outfits.length > 0),
      getExistingIds('proposed_outfits', localData.proposals.length > 0),
      getExistingIds('disliked_proposals', localData.disliked.length > 0),
      getExistingIds('shopping_items', localData.shoppingItems.length > 0),
      getExistingIds('inspirations', localData.inspirations.length > 0),
      getExistingIds('tryon_history', localData.tryOnHistory.length > 0),
    ]);

    let uploadedCount = 0;
    let failedCount = 0;
    let lastError: string | undefined;
    const uploadedGarmentIds: string[] = [];
    const dirtyGarmentSet = new Set(localData.dirtyGarmentIds || []);

    const recordUploadFailure = (err: unknown) => {
      failedCount++;
      lastError = err instanceof Error ? err.message : String(err || 'Error desconegut');
      if (isQuotaExceededError(err)) {
        throw err;
      }
    };

    for (const g of localData.garments) {
      const docId = sanitizeFirestoreId(g.id, 'garment');
      const isInCloud = cloudGarmentIds.has(docId);
      const isDirty = dirtyGarmentSet.has(g.id) || dirtyGarmentSet.has(docId);
      if (!isInCloud || isDirty) {
        try {
          await this.upsertGarment(g, {
            isKnownNew: !isInCloud,
            verifyFromServer: true,
          });
          uploadedGarmentIds.push(g.id);
          if (docId !== g.id) uploadedGarmentIds.push(docId);
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const o of localData.outfits) {
      const docId = sanitizeFirestoreId(o.id, 'outfit');
      if (!cloudOutfitIds.has(docId)) {
        try {
          await this.upsertOutfit(o, { isKnownNew: true, verifyFromServer: true });
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const prop of localData.proposals) {
      const docId = sanitizeFirestoreId(prop.tempId, 'prop');
      if (!cloudProposalIds.has(docId)) {
        try {
          await this.writeDocWithTimestamp(
            `users/${uid}/proposed_outfits/${docId}`,
            (createdAtVal) => ({
              tempId: docId,
              ownerId: uid,
              title: clampString(prop.title || 'Proposta', 200),
              topId: prop.topId ? sanitizeFirestoreId(prop.topId) : undefined,
              bottomId: prop.bottomId ? sanitizeFirestoreId(prop.bottomId) : undefined,
              onePieceId: prop.onePieceId ? sanitizeFirestoreId(prop.onePieceId) : undefined,
              midLayerId: prop.midLayerId ? sanitizeFirestoreId(prop.midLayerId) : undefined,
              outerwearId: prop.outerwearId ? sanitizeFirestoreId(prop.outerwearId) : undefined,
              footwearId: prop.footwearId ? sanitizeFirestoreId(prop.footwearId) : undefined,
              bagId: prop.bagId ? sanitizeFirestoreId(prop.bagId) : undefined,
              accessoryIds: clampStringList(prop.accessoryIds, 20, 128),
              stylingNote: clampString(prop.stylingNote || '', 3000),
              harmonyReason: clampString(prop.harmonyReason || '', 2000),
              style: clampString(
                prop.style && prop.style.toLowerCase() !== 'atemporal' ? prop.style : 'Minimalista',
                120
              ),
              season: prop.season ? clampStringList(prop.season, 10, 30) : undefined,
              occasion: prop.occasion ? clampString(prop.occasion, 60) : undefined,
              feedback: prop.feedback,
              anchorGarmentIds:
                Array.isArray(prop.anchorGarmentIds) && prop.anchorGarmentIds.length > 0
                  ? clampStringList(prop.anchorGarmentIds, 10, 128)
                  : undefined,
              highlightReason: prop.highlightReason
                ? clampString(prop.highlightReason, 500)
                : undefined,
              creativityLevel:
                prop.creativityLevel === 'safe' ||
                prop.creativityLevel === 'balanced' ||
                prop.creativityLevel === 'exploratory'
                  ? prop.creativityLevel
                  : undefined,
              serverCreatedAt: createdAtVal,
              serverUpdatedAt: serverTimestamp(),
            }),
            { isKnownNew: true, verifyFromServer: true }
          );
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const d of localData.disliked) {
      const docId =
        d.id && /^[a-zA-Z0-9_-]{1,128}$/.test(d.id)
          ? d.id
          : `dislike_${hashString(`${d.exactSignature}|${d.coreSignature}`)}`;
      if (!cloudDislikedIds.has(docId)) {
        try {
          await this.upsertDislikedProposal(d, { isKnownNew: true, verifyFromServer: true });
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const s of localData.shoppingItems) {
      const docId = sanitizeFirestoreId(s.id, 'shop');
      if (!cloudShoppingIds.has(docId)) {
        try {
          await this.upsertShoppingItem(s, { isKnownNew: true, verifyFromServer: true });
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const insp of localData.inspirations) {
      const docId = sanitizeFirestoreId(insp.id, 'insp');
      if (!cloudInspirationIds.has(docId)) {
        try {
          await this.upsertInspiration(insp, { isKnownNew: true, verifyFromServer: true });
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    for (const t of localData.tryOnHistory) {
      const docId = sanitizeFirestoreId(t.id, 'tryon');
      if (!cloudTryOnIds.has(docId)) {
        try {
          await this.upsertTryOn(t, { isKnownNew: true, verifyFromServer: true });
          uploadedCount++;
        } catch (err) {
          recordUploadFailure(err);
        }
      }
    }

    // Check if cloud preferences exist; if not, push local preferences
    const prefsPath = `users/${uid}/settings/preferences`;
    try {
      const prefsSnap = await getDoc(doc(db, 'users', uid, 'settings', 'preferences'));
      if (!prefsSnap.exists()) {
        await this.savePreferences(localData.preferences, localData.language);
      } else if (prefsSnap.data()?.serverCreatedAt instanceof Timestamp) {
        this.createdTimestamps.set(prefsPath, prefsSnap.data().serverCreatedAt as Timestamp);
      }
    } catch (error) {
      if (isQuotaExceededError(error)) {
        throw error;
      }
      console.warn('Could not check/save preferences during migration:', error);
    }

    if (localData.referenceWardrobe) {
      const refPath = `users/${uid}/settings/reference_wardrobe`;
      try {
        const refSnap = await getDoc(doc(db, 'users', uid, 'settings', 'reference_wardrobe'));
        if (!refSnap.exists()) {
          await this.saveReferenceWardrobe(
            localData.referenceWardrobe,
            localData.dismissedDuplicates || []
          );
        } else if (refSnap.data()?.serverCreatedAt instanceof Timestamp) {
          this.createdTimestamps.set(refPath, refSnap.data().serverCreatedAt as Timestamp);
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          throw error;
        }
        console.warn('Could not check/save reference wardrobe during migration:', error);
      }
    }

    if (localData.personalPreferences || localData.garmentRotationStats) {
      const recPath = `users/${uid}/settings/recommendation_profile`;
      try {
        const recSnap = await getDoc(doc(db, 'users', uid, 'settings', 'recommendation_profile'));
        if (!recSnap.exists()) {
          await this.saveRecommendationProfile(
            localData.personalPreferences || cloneProfile({} as PersonalPreferencesProfile),
            localData.garmentRotationStats || {}
          );
        } else if (recSnap.data()?.serverCreatedAt instanceof Timestamp) {
          this.createdTimestamps.set(recPath, recSnap.data().serverCreatedAt as Timestamp);
        }
      } catch (error) {
        if (isQuotaExceededError(error)) {
          throw error;
        }
        console.warn('Could not check/save recommendation profile during migration:', error);
      }
    }

    return { uploadedCount, uploadedGarmentIds, failedCount, lastError };
  }
}

export const firestoreSync = new FirestoreSyncService();
