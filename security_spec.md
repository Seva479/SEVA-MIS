# SEVA MIS Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants & Relationship Mapping
- **Master Source of Truth**:
  - Primary relational NGO data (organizations, projects, forms, submissions, impact reports) remains stored in Cloud SQL (PostgreSQL).
  - Firestore stores user-scoped real-time workspace data:
    - `/admins/{userId}`: Trusted admin lookup table. No client write is permitted (`allow write: if false`). Bootstrapped platform owner `seva.ecology@gmail.com` requires `request.auth.token.email_verified == true`.
    - `/userPreferences/{userId}`: Strictly owner-isolated private workspace preferences (`userId == request.auth.uid`, document ID equals `request.auth.uid`). No `allow list` to prevent enumeration.
    - `/activityNotifications/{notificationId}`: User-scoped real-time notifications where `userId == request.auth.uid`. `allow list` explicitly requires `resource.data.userId == request.auth.uid || isAdmin()`. Once `status == 'archived'`, non-admins cannot mutate the notification (Terminal State Lock).
- **Timestamp & Immutability Invariants**:
  - `createdAt` must equal `request.time` on create and remain immutable (`incoming().createdAt == existing().createdAt`) on update.
  - `updatedAt` must equal `request.time` on create and update.
  - `userId` is immutable after creation.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated Read/Write**: Reading `/userPreferences/uid_1` without `request.auth`.
2. **Cross-User Preference Theft**: Signed-in `uid_2` attempting `get` on `/userPreferences/uid_1`.
3. **Self-Assigned Admin Escalation**: Signed-in `uid_2` attempting `create` on `/admins/uid_2` with `{ uid: 'uid_2', role: 'SUPER_ADMIN' }`.
4. **Email Spoofing Without Verification**: User with `email: 'seva.ecology@gmail.com'` and `email_verified: false` attempting admin read/write.
5. **Identity Spoofing on Create**: Signed-in `uid_2` creating `/activityNotifications/notif_1` with `userId: 'uid_1'`.
6. **Shadow / Ghost Field Injection**: Creating `/userPreferences/uid_1` with an extra undeclared field `isAdmin: true`.
7. **ID Poisoning**: Creating `/activityNotifications/../../bad$id` or a 200-character document ID.
8. **Denial of Wallet Oversized String**: Creating `/activityNotifications/notif_2` with a 5,000-character `message` (limit 500) or 200-character `title` (limit 140).
9. **Unbounded Array Injection**: Creating `/activityNotifications/notif_3` with 25 `tags` (limit 5) or non-string first element `[123]`.
10. **Client Timestamp Forgery**: Creating `/userPreferences/uid_1` with a backdated `createdAt` != `request.time`.
11. **Terminal State Bypass**: Non-admin updating an already `archived` notification back to `unread`.
12. **Blanket Query Scraping**: Non-admin listing `/activityNotifications` without filtering `userId == request.auth.uid`.
