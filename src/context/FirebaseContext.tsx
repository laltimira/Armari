import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut as firebaseSignOut, User } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { firestoreSync, isDevPreviewOrigin, isQuotaExceededError } from '../services/firestoreSync';
import { storage } from '../services/storage';

export type SyncStatus = 'disconnected' | 'syncing' | 'synced' | 'error';

export interface PullProductionResult {
  garments: number;
  outfits: number;
  proposedOutfits: number;
  dislikedProposals: number;
  shoppingItems: number;
  inspirations: number;
  tryOnHistory: number;
  pulledAt: string;
}

interface FirebaseContextValue {
  user: User | null;
  authReady: boolean;
  syncStatus: SyncStatus;
  syncError: string | null;
  cloudGarmentsCount: number | null;
  pendingLocalGarmentsCount: number;
  isDevReadOnly: boolean;
  isPullingFromProd: boolean;
  lastDevPullAt: string | null;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  syncLocalToCloudNow: () => Promise<number>;
  discardLocalOnlyGarments: () => number;
  pullProductionToDevReadOnly: () => Promise<PullProductionResult | null>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const isDevReadOnly = isDevPreviewOrigin();
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('disconnected');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [cloudGarmentsCount, setCloudGarmentsCount] = useState<number | null>(null);
  const [pendingLocalGarmentsCount, setPendingLocalGarmentsCount] = useState<number>(0);
  const [isPullingFromProd, setIsPullingFromProd] = useState<boolean>(false);
  const [lastDevPullAt, setLastDevPullAt] = useState<string | null>(() =>
    isDevPreviewOrigin() ? storage.getDevLastPullAt() : null
  );
  const activePullRef = useRef<Promise<PullProductionResult | null> | null>(null);

  useEffect(() => {
    void storage.hydrateFromIndexedDb();
  }, []);

  useEffect(() => {
    const updateCounts = () => {
      setCloudGarmentsCount(storage.getCloudGarmentsCount());
      setPendingLocalGarmentsCount(storage.getLocalOnlyGarmentsCount());
      if (isDevReadOnly) {
        setLastDevPullAt(storage.getDevLastPullAt());
      }
    };
    window.addEventListener('mcw_storage_updated', updateCounts);
    return () => window.removeEventListener('mcw_storage_updated', updateCounts);
  }, [isDevReadOnly]);

  const executeDevReadOnlyPull = async (targetUser: User): Promise<PullProductionResult | null> => {
    if (activePullRef.current) {
      return activePullRef.current;
    }
    const run = (async (): Promise<PullProductionResult | null> => {
      setIsPullingFromProd(true);
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const snapshot = await firestoreSync.fetchCloudSnapshotReadOnly(targetUser);
        const result = storage.replaceAllFromCloudSnapshot(snapshot, targetUser.uid);
        setLastDevPullAt(result.pulledAt);
        setCloudGarmentsCount(result.garments);
        setPendingLocalGarmentsCount(0);
        setSyncStatus('synced');
        return result;
      } catch (err: any) {
        console.error('Read-only production pull failed:', err);
        setSyncError(
          isQuotaExceededError(err)
            ? "S'ha superat la quota diària gratuïta de lectures de Firestore. Pots importar un fitxer JSON exportat des de producció."
            : err?.message || 'No s’han pogut llegir les dades de producció.'
        );
        setSyncStatus('error');
        return null;
      } finally {
        setIsPullingFromProd(false);
        activePullRef.current = null;
      }
    })();
    activePullRef.current = run;
    return run;
  };

  useEffect(() => {
    let active = true;
    firestoreSync.setSyncErrorListener((msg) => {
      if (!active) return;
      setSyncError(msg);
      setSyncStatus('error');
    });
    firestoreSync.setSyncSuccessListener(() => {
      if (!active) return;
      setSyncError(null);
      setSyncStatus('synced');
    });

    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      await storage.hydrateFromIndexedDb();
      if (!active) return;
      setUser(nextUser);
      setSyncError(null);

      if (!nextUser) {
        firestoreSync.setUser(null);
        storage.clearCloudSessionTracking();
        setCloudGarmentsCount(null);
        setPendingLocalGarmentsCount(0);
        setSyncStatus('disconnected');
        setAuthReady(true);
        return;
      }

      if (isDevPreviewOrigin()) {
        // Keep firestoreSync user null so all cloud write/mutation paths stay double-locked off in dev.
        firestoreSync.setUser(null);
        setLastDevPullAt(storage.getDevLastPullAt());

        const summary = storage.getBackupSummary();
        const hasLocalData =
          summary.garments > 0 ||
          summary.outfits > 0 ||
          summary.proposedOutfits > 0 ||
          summary.shoppingItems > 0 ||
          summary.inspirations > 0;
        const prevPullUid = storage.getDevLastPullUid();

        if (!hasLocalData && prevPullUid !== nextUser.uid) {
          await executeDevReadOnlyPull(nextUser);
        } else {
          setSyncStatus(storage.getDevLastPullAt() ? 'synced' : 'disconnected');
        }
        if (active) {
          setAuthReady(true);
        }
        return;
      }

      firestoreSync.setUser(nextUser);
      setSyncStatus('syncing');

      try {
        await firestoreSync.ensureUserProfile(nextUser);
        if (!active) return;
        firestoreSync.startListeners(nextUser, {
          onGarments: (items, meta) => {
            storage.setGarmentsFromCloud(items, Boolean(meta?.fromCache));
            if (!active) return;
            setCloudGarmentsCount(storage.getCloudGarmentsCount());
            setPendingLocalGarmentsCount(storage.getLocalOnlyGarmentsCount());
            if (!meta?.fromCache) {
              setSyncError(null);
              setSyncStatus('synced');
            }
          },
          onOutfits: (items) => storage.setOutfitsFromCloud(items),
          onProposals: (items) => storage.setProposalsFromCloud(items),
          onDislikedProposals: (items) => storage.setDislikedProposalsFromCloud(items),
          onShoppingItems: (items) => storage.setShoppingItemsFromCloud(items),
          onInspirations: (items) => storage.setInspirationsFromCloud(items),
          onTryOnHistory: (items) => storage.setTryOnHistoryFromCloud(items),
          onPreferences: (prefs, lang) => storage.setPreferencesFromCloud(prefs, lang),
          onReferenceWardrobe: (profile, dismissed) =>
            storage.setReferenceWardrobeFromCloud(profile, dismissed),
          onRecommendationProfile: (profile, rotationStats) => {
            storage.setPersonalPreferencesProfileFromCloud(profile);
            storage.setGarmentRotationStatsFromCloud(rotationStats);
            if (storage.isPersonalProfileDirty()) {
              storage.syncDirtyPersonalProfileToCloud();
            }
          },
          onSyncError: (msg) => {
            if (!active) return;
            setSyncError(msg);
            setSyncStatus('error');
          },
        });
      } catch (err: any) {
        console.error('Firebase sync initialization failed:', err);
        if (active) {
          setSyncError(
            isQuotaExceededError(err)
              ? "S'ha superat la quota diària gratuïta de lectures de Firestore. L'aplicació continua funcionant en mode local i la sincronització es reprendrà demà."
              : err?.message || 'Error de sincronització amb Firebase.'
          );
          setSyncStatus('error');
        }
      } finally {
        if (active) {
          setAuthReady(true);
        }
      }
    });

    return () => {
      active = false;
      firestoreSync.setSyncErrorListener(null);
      firestoreSync.setSyncSuccessListener(null);
      unsubscribe();
      firestoreSync.stopListeners();
    };
  }, []);

  const signInWithGoogle = async () => {
    setSyncError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      if (err?.code === 'auth/popup-closed-by-user') return;
      if (err?.code === 'auth/unauthorized-domain') {
        setSyncError(
          "Aquest domini de desenvolupament no té l'inici de sessió directe autoritzat a Firebase Auth. Exporta el fitxer JSON des de producció i importa'l aquí amb «Importar còpia JSON»."
        );
      } else {
        setSyncError(err?.message || 'No s’ha pogut iniciar sessió amb Google.');
      }
      setSyncStatus('error');
    }
  };

  const signOut = async () => {
    setSyncError(null);
    firestoreSync.stopListeners();
    firestoreSync.setUser(null);
    storage.clearCloudSessionTracking();
    setCloudGarmentsCount(null);
    setPendingLocalGarmentsCount(0);
    await firebaseSignOut(auth);
    setSyncStatus('disconnected');
  };

  const pullProductionToDevReadOnly = async (): Promise<PullProductionResult | null> => {
    if (!isDevPreviewOrigin()) return null;
    let targetUser = auth.currentUser || user;
    if (!targetUser) {
      setSyncError(null);
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        targetUser = cred.user;
      } catch (err: any) {
        if (err?.code !== 'auth/popup-closed-by-user') {
          if (err?.code === 'auth/unauthorized-domain') {
            setSyncError(
              "Aquest domini de desenvolupament no té l'inici de sessió directe autoritzat a Firebase Auth. Exporta el fitxer JSON des de producció i importa'l aquí amb «Importar còpia JSON»."
            );
          } else {
            setSyncError(err?.message || 'No s’ha pogut iniciar sessió amb Google.');
          }
          setSyncStatus('error');
        }
        return null;
      }
    }
    if (!targetUser) return null;
    return executeDevReadOnlyPull(targetUser);
  };

  const syncLocalToCloudNow = async (): Promise<number> => {
    if (!user) return 0;
    if (isDevPreviewOrigin()) {
      setSyncError(
        'En entorn de desenvolupament no es pugen dades al núvol per protegir la informació de producció.'
      );
      return 0;
    }
    setSyncStatus('syncing');
    setSyncError(null);
    try {
      const localSnapshot = storage.getAllLocalDataForMigration();
      const { uploadedCount, uploadedGarmentIds, failedCount, lastError } =
        await firestoreSync.migrateLocalDataToCloud(localSnapshot);
      if (uploadedGarmentIds.length > 0) {
        storage.markGarmentsSynced(uploadedGarmentIds);
      }
      setCloudGarmentsCount(storage.getCloudGarmentsCount());
      setPendingLocalGarmentsCount(storage.getLocalOnlyGarmentsCount());

      if (failedCount > 0) {
        setSyncError(
          `S'han pujat ${uploadedCount} elements, però ${failedCount} no s'han pogut pujar al núvol${
            lastError ? `: ${lastError}` : '.'
          }`
        );
        setSyncStatus('error');
      } else {
        setSyncStatus('synced');
      }
      return uploadedCount;
    } catch (err: any) {
      setSyncError(
        isQuotaExceededError(err)
          ? "S'ha superat la quota diària gratuïta de Firestore. L'aplicació continua funcionant en local fins demà."
          : err?.message || 'Error pujant les dades al núvol.'
      );
      setSyncStatus('error');
      return 0;
    }
  };

  const discardLocalOnlyGarments = (): number => {
    const removed = storage.discardLocalOnlyGarments();
    setCloudGarmentsCount(storage.getCloudGarmentsCount());
    setPendingLocalGarmentsCount(storage.getLocalOnlyGarmentsCount());
    return removed;
  };

  return (
    <FirebaseContext.Provider
      value={{
        user,
        authReady,
        syncStatus,
        syncError,
        cloudGarmentsCount,
        pendingLocalGarmentsCount,
        isDevReadOnly,
        isPullingFromProd,
        lastDevPullAt,
        signInWithGoogle,
        signOut,
        syncLocalToCloudNow,
        discardLocalOnlyGarments,
        pullProductionToDevReadOnly,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export const useFirebase = () => {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within a FirebaseProvider');
  }
  return ctx;
};
