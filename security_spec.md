# Security Specification — Valence Firestore Rules

## 1. Data Invariants
1. **Default-Deny Catch-All**: All paths not explicitly matched are denied (`allow read, write: if false;`).
2. **Exclusive Admin Gate (`isAdmin()`)**: Only `request.auth != null && request.auth.token.email == 'syeedly@gmail.com' && request.auth.token.email_verified == true` holds admin privileges. Unverified admin tokens are always rejected.
3. **Platform Config (`/platform/config`)**: Only `configId == 'config'` may be created/updated by `isAdmin()`, enforcing strict field allowlists, numeric bounds, `payoutCurrency == 'USDT'`, and `updatedAt == request.time`. Public `get` is permitted; `list` and `delete` are denied.
4. **Shared Platform Rain & Drop State (`/platform/rain_state`)**: Public `get` is permitted so players always see accurate Firestore-persisted round timers (`endsAt`, `nextRainAtMs`) across container restarts even before sign-in. Signed-in users (`isSignedIn()`) or `isAdmin()` can create/update `/platform/rain_state` with strict field/size validation, `updatedAt == request.time`, and monotonic `epochMs >= existing().epochMs` so stale clients cannot reset timers backwards.
5. **Promo Banners (`/promo_banners/{bannerId}`)**: Only `isAdmin()` can create, update, or delete banners. Non-admin reads/queries only access banners where `resource.data.enabled == true`.
6. **Bots (`/bots/{botId}`)**: Only `isAdmin()` can read, create, update, or delete bot records.
7. **Players (`/players/{uid}`)**: PII-isolated (`email`, balances, deposit addresses, fairness/KYC state). Only the authenticated owner (`request.auth != null && request.auth.uid == uid`) or `isAdmin()` can `get`. Only `isAdmin()` can `list` (never exposing user directory to players). On `create`, a non-admin owner must match `uid`, `email == request.auth.token.email.lower()`, `suspended == false`, and `createdAt == request.time`. On `update`, a non-admin owner must not be suspended (`existing().suspended == false`), must keep `uid`, `id`, `email`, `createdAt`, and `suspended` immutable, cannot inject an `isAdmin` field, and must pass strict numeric/string bounds and `updatedAt == request.time`. Deletion is denied.
8. **Player Transactions Subcollection (`/players/{uid}/transactions/{txId}`)**: Owner (`isOwner(uid)`) or `isAdmin()` can `get` and `list` their own transactions. Owner can `create` new transactions directly in Firestore even when Admin is offline, provided `id == txId`, `userId == uid`, `createdAt == request.time`, and any `deposit` or `withdrawal` created by a non-admin MUST have `status == 'pending'`. Only `isAdmin()` can `update` or `delete` transaction documents (preventing users from self-approving pending deposits or withdrawals).
9. **Admin Registry (`/admin_users/{userId}` and `/admin_transactions/{txId}`)**: Strictly `isAdmin()` read and write only, with full field/type/size validation and `updatedAt == request.time`.
10. **Deposit Currencies (`/deposit_currencies/{currencyId}`)**: Public/player reads only access `resource.data.enabled == true`. Only `isAdmin()` can read hidden currencies or CRUD deposit currencies.
11. **Cash Codes (`/cash_codes/{codeId}`)**: Strictly `isAdmin()` read and write only. Players redeem cash codes through the authenticated server API (`POST /api/cash-codes/redeem`) and sync their updated balance/transaction to `/players/{uid}`.

## 2. Adversarial Payloads Blocked
1. Unauthenticated write to `/platform/config` or `/platform/rain_state` -> PERMISSION_DENIED.
2. Unverified-email admin spoof token (`email_verified: false`) writing `/promo_banners/b1` -> PERMISSION_DENIED.
3. Non-admin user reading/listing `/bots`, `/admin_users`, `/admin_transactions`, or `/cash_codes` -> PERMISSION_DENIED.
4. Non-admin user listing `/players` to scrape user emails -> PERMISSION_DENIED.
5. Non-admin user reading or writing another user's `/players/{otherUid}` or `/players/{otherUid}/transactions/{txId}` -> PERMISSION_DENIED.
6. Suspended player updating `/players/{uid}` to set `suspended: false` -> PERMISSION_DENIED.
7. Player injecting shadow field `isAdmin: true` into `/players/{uid}` -> PERMISSION_DENIED.
8. Player creating a `deposit` transaction directly with `status: 'approved'` or updating a `pending` deposit to `approved` -> PERMISSION_DENIED.
9. Stale browser client rolling `/platform/rain_state` `epochMs` backwards -> PERMISSION_DENIED.
10. Oversized 1MB ID or payload injected into `/players/{hugeId}` -> PERMISSION_DENIED (`isValidId`).
11. Client backdating `createdAt` or `updatedAt` instead of `request.time` -> PERMISSION_DENIED.
