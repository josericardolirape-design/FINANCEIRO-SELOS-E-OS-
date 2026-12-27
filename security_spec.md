# Security Specification — Selos Integrado (Firestore)

## 1. Data Invariants
1. **Strict Owner Isolation**: Every document lives under `/users/{userId}` and stores `ownerId == request.auth.uid`. Non-owners cannot `get`, `list`, `create`, `update`, or `delete`.
2. **Verified Email Gate**: All write operations require `request.auth != null && request.auth.token.email_verified == true`.
3. **Master Gate**: Subcollection single-doc writes (`create`, `update`, `delete`) verify that the parent `/users/{userId}` document exists and belongs to `request.auth.uid`.
4. **Strict Keys & No Shadow Fields**: Every `isValid[Entity](data)` enforces `hasAll` and `hasOnly` on the full document shape, and every `update` enforces `incoming().diff(existing()).affectedKeys().hasOnly([...])`.
5. **Immutable Identity & Creation Time**: `ownerId` and `createdAt` can never be changed on `update`.
6. **Temporal Integrity**: `createdAt == request.time` on `create`; `updatedAt == request.time` on `create` and `update`.
7. **Size & Array Bounds (Denial-of-Wallet Guard)**: All IDs match `^[a-zA-Z0-9_\-]+$` and `<= 128` chars; all strings, maps, and lists enforce explicit `.size()` caps (`selosBatches.records.size() <= 600`, `sinapiPorSelo.entries.size() <= 500`, `sinapiBancoBatches.entries.size() <= 250`).

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write** on `/users/uidA/morarBemUnits/u1` with `auth == null`.
2. **Unverified email write**: `{ ownerId: "uidA", ... }` with `email_verified: false`.
3. **Cross-tenant read**: User `uidB` calling `get` or `list` on `/users/uidA/morarBemUnits`.
4. **Cross-tenant create**: User `uidB` creating `/users/uidA/wcSurveys/s1` with `ownerId: "uidB"`.
5. **OwnerId spoofing**: User `uidA` creating `/users/uidA/morarBemUnits/u1` with `ownerId: "uidB"`.
6. **OwnerId mutation on update**: User `uidA` changing `ownerId` from `"uidA"` to `"uidB"`.
7. **Shadow field injection**: Adding `isAdmin: true` to `/users/uidA`.
8. **CreatedAt tampering**: Sending client timestamp `2020-01-01T00:00:00Z` instead of `request.time`.
9. **ID poisoning**: Document ID longer than 128 chars or containing spaces/`$`.
10. **Orphaned subcollection write**: Creating `/users/uidA/morarBemUnits/u1` before parent `/users/uidA` exists.
11. **Unbounded array bomb**: Sending `records` with 2,000 items to `/users/uidA/selosBatches/b1`.
12. **Type poisoning on update**: Updating `tetoPrograma` to a string `"16000"` instead of a number.
