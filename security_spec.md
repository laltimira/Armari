# Firestore Security Specification

## 1. Data Invariants
1. Every document in `/users/{userId}` and all subcollections (`/settings`, `/garments`, `/outfits`, `/proposed_outfits`, `/disliked_proposals`, `/shopping_items`, `/inspirations`, `/tryon_history`) MUST be strictly owned by an authenticated, email-verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`).
2. Every document MUST include `ownerId == request.auth.uid`, immutable after creation (`incoming().ownerId == existing().ownerId`).
3. Every document MUST enforce `serverCreatedAt == request.time` on creation (immutable on update) and `serverUpdatedAt == request.time` on both create and update.
4. All path document IDs (`userId`, `garmentId`, `outfitId`, `proposalId`, `dislikedId`, `itemId`, `inspirationId`, `tryOnId`, `settingId`) MUST match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
5. Every string field MUST declare explicit `.size()` upper bounds, and every array field MUST declare `.size() <= MAX` bounds.
6. No blanket `isSignedIn()` reads or client-delegated `allow list` rules are allowed; `allow list` explicitly checks `resource.data.ownerId == request.auth.uid`.
7. PII (`email`, `displayName`, `photoUrl` in `/users/{userId}`) is strictly isolated to the owner only (`isOwner(userId)`).
8. Optional categorization and trait fields (`garment.occasions` list <= 7 items, `garment.formality` either a legacy enum of 4 values or a bounded list <= 4 items from the 4 allowed formality values, `garment.status` in `['owned', 'pending', 'archived', 'discarded']`, `garment.objectiveTraits` bounded map, `garment.personalPreference` bounded map, `garment.garmentCompatibility` bounded map, `outfit.occasion` / `proposed_outfit.occasion` string <= 60, `proposed_outfit.anchorGarmentIds` <= 10, `proposed_outfit.highlightReason` <= 500, `proposed_outfit.creativityLevel` in `['safe', 'balanced', 'exploratory']`) are strictly validated when present while remaining optional for legacy garments and outfits.
9. Optional structured dislike feedback fields on `/disliked_proposals` (`rejectionCount` number 1..1000, `lastRejectedAt` string <= 64, `reasons`, `note`, `occasion`, `style`, `seasons`, `itemIds`, `problematicGarmentIds`, `colorPairs`, `subcategoryPairs`, `summaryRule`) are bounded in size and length while keeping legacy records backward-compatible.
10. `/users/{userId}/settings/recommendation_profile` strictly validates all top-level and nested Maps (`colors`, `garmentsAndSilhouettes`, `styleAndOccasion`, `scoringWeights`, optional `silhouettePrefs`, `fabricPrefs`, `layeringPrefs`, `quizState`) and bounded Lists (`occasionPrefsList` <= 15, `rotationEntries` <= 400, `compatibilityMatrix` <= 200, `manualRatingsList` <= 300, color/garment/style rule arrays <= 80..200) without unbounded dynamic map keys.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated read/write**: `auth: null` reading `/users/u1/garments/g1` -> `PERMISSION_DENIED`.
2. **Unverified email spoofing**: `auth: { uid: 'u1', token: { email_verified: false } }` creating `/users/u1/garments/g1` -> `PERMISSION_DENIED`.
3. **Cross-user access (PII & Garments)**: `auth: { uid: 'u2', token: { email_verified: true } }` reading `/users/u1` or `/users/u1/garments/g1` -> `PERMISSION_DENIED`.
4. **Identity spoofing (`ownerId` mismatch)**: `auth: { uid: 'u1', token: { email_verified: true } }` creating `/users/u1/garments/g1` with `ownerId: 'u2'` -> `PERMISSION_DENIED`.
5. **Shadow / Ghost field injection**: `create` or `update` payload on `/users/u1/garments/g1` containing extra field `isAdmin: true` -> `PERMISSION_DENIED` (`hasOnly` check).
6. **ID Poisoning**: Creating `/users/u1/garments/bad$id` or 500-char ID -> `PERMISSION_DENIED` (`isValidId`).
7. **Timestamp forgery**: Creating `/users/u1/garments/g1` with client-forged `serverCreatedAt` != `request.time` -> `PERMISSION_DENIED`.
8. **Immutable field tampering**: Updating `/users/u1/garments/g1` while altering `ownerId` or `serverCreatedAt` -> `PERMISSION_DENIED`.
9. **Value / Resource poisoning (1MB string)**: Updating `garment.name` with a 10KB string -> `PERMISSION_DENIED` (`data.name.size() <= 200`).
10. **Array overflow**: Creating `garment` with 100 `tags` (`tags.size() <= 30`) -> `PERMISSION_DENIED`.
11. **Invalid enum / rating range**: Creating `outfit` with `rating: 99` or `feedback: 'hacked'` -> `PERMISSION_DENIED`.
12. **Blanket list scraping**: Querying `/users/u1/garments` as `u2` -> `PERMISSION_DENIED` (`resource.data.ownerId == request.auth.uid`).
