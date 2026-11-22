# Security and admin development handoff — 2026-11-12

All work remains local on the existing `feature/security-admin-tasks-202611121317` branch. No branch was created, PR merged, push performed, deployment triggered, payment collection activated, or production database accessed. The pre-existing untracked `public.ts.rates-backup` was preserved.

## Task status

| Task | Implementation | Verification / limits |
| --- | --- | --- |
| Parent: Security Lock with Email OTP | Persistent lock on the third consecutive failed password; correct passwords refused while locked; cryptographic six-digit code with salted PBKDF2 verifier, 10-minute expiry, five attempts per code, 60-second resend cooldown; OTP recovery creates a session and clears lock and account throttle; admin unlock invalidates codes and clears account failures; IP throttle preserved. | Isolated security tests passed. SQL migration provided but not applied. Real PostgreSQL concurrency and SMTP delivery remain unverified. |
| #200 Admin Control Plane | Existing server-validated admin sessions and secret-safe user projections reused; admin login now uses the existing persistent throttle; persistent unlock and account activity filtering integrated. | Broader acceptance criteria unavailable; cannot claim the whole task complete. |
| #198 Public API Exposure and Abuse | Approval lookup now requires a valid user session and restricts results to the user's client record. Public reads rate limited; failed public submissions count toward the write budget. Omitted request type now enters the withdrawal authentication/KYC gate. Existing payment behavior preserved. | Three isolated route tests passed. Broader task scope unavailable. Existing public intake and capability-token status APIs remain; this is not a claim of a comprehensive API audit. |
| #195 Filter users by locked-account status | Admin UI offers all/locked/unlocked; API supports `GET /api/admin/users?locked=true` or `false`. Includes persistent and existing rolling-window locks. | Typecheck/build passed; admin browser interaction remains unverified. |
| #194 Notify staff when an account is locked | Existing staff email reused on the persistent lock transition; repeated locked sign-ins do not create repeated staff alerts. Copy now describes persistent recovery. | Transition tested; real delivery not attempted. Notifications remain best effort using existing SMTP configuration. |
| #197 Audit account unlock methods and history | Atomic security-lock, email OTP unlock and admin unlock events; unlock method, previous lock timestamp and admin actor stored. Existing authenticated activity API supports `?userId=<id>` and displays descriptive events in the existing activity screen. | Unit tests cover audit method/actor and rollback on audit failure. Existing activity limit is 100 events; this is not an archival export. |
| #185 Refresh unsettled warnings after cancellation | Reused PR #1's authenticated, owner-scoped conditional cancellation, await-before-removal, error display and warning refresh event. | Two frontend tests passed; six real API regression cases provided, not run without a separate database/API. |
| #193 Security-lock sign-in screen | Reused PR #2's three regression tests and added resend coverage. Security-lock response takes precedence over the local temporary-throttle error path; successful OTP stores session and navigates. | Four screen tests passed. |

## Design and compatibility

The existing user row is the serialization point for password attempts, OTP verification, resend and admin unlock. Recovery updates, audit and session creation commit in the same transaction. SMTP runs outside the row lock. An email failure never unlocks an account; another resend can be attempted after the cooldown. Unknown-account resend returns the same generic response. Verifiers and codes never appear in API responses, and codes are not logged.

This lock controls password sign-in. Existing sessions, social sign-in and email-link password-reset behavior were preserved; the persistent lock is only cleared by email OTP or admin unlock. Password-reset session issuance does not clear the persistent lock. No new policy for those existing authentication methods was inferred from the unavailable task specifications.

The original 15-minute per-account/IP throttle remains. Account failure rows are cleared after successful password sign-in, OTP recovery or admin unlock, while IP rows are retained. OTP routes share the existing persistent IP budget and additionally enforce per-code retry limits and per-account resend cooldowns. Existing noncritical notification preferences do not disable recovery or staff lock alerts.

PR #1 and PR #2 were reviewed through GitHub, including metadata, descriptions and patches. Selected changes were applied locally; neither PR was merged. Each numbered GitHub issue returned 404. PR #2 identifies its task as a Replit task, but no full specifications were available locally. The supplied task names and explicit parent requirements define the implemented scope.

## Validation

- Workspace `pnpm typecheck`: passed.
- Workspace build: passed with required local build variables `PORT=5173 BASE_PATH=/`; the first attempt without them failed at Vite config validation. Existing large bundle warnings remain.
- Full frontend suite before the additional resend/cancellation tests: 32 files, 166 tests passed.
- Focused final frontend run: four security-lock screen tests and two cancellation hook tests passed.
- `pnpm --dir artifacts/api-server test:security`: nine isolated lock/recovery tests and three isolated API authorization/KYC tests. Database and SMTP are mocked, while password hashing and OTP generation are real. The fake transaction queue verifies service behavior, not PostgreSQL locking itself.
- `git diff --check`: passed.
- Real database tests not run: no local PostgreSQL binaries/service; Docker daemon access denied. No configured application database was substituted. The rest of the existing API integration suite was not run because it requires a database and running API.

## Remaining actions

1. Obtain #200 and #198 specifications and reconcile their complete scope before marking those tasks done.
2. Provision a disposable local PostgreSQL database with `test` in its name. Initialize it from the current Drizzle schema. Never use production credentials or `DATABASE_URL` inherited from the application for test setup.
3. Run `TEST_DATABASE_URL=<local-test-url> pnpm --dir artifacts/api-server test:security:integration`. This test rejects remote/non-test database targets, seeds its own user and removes its rows. It tests real concurrent password failures and single-use recovery.
4. Start an isolated API with `DATABASE_URL` explicitly set to that same test URL and integrations/email disabled or stubbed. Run the cancellation suite with explicit `TEST_DATABASE_URL` and `TEST_API_BASE_URL` pointing to this isolated API. The suite rejects nonlocal endpoints and never inherits application database credentials.
5. Verify admin filtering/unlock/activity and email delivery with test accounts in an isolated environment. The automated suites never send real mail.
6. Review and apply `lib/db/migrations/20261112_security_lock.sql` through the normal authorized migration process before running this application version against an existing database. No database migration was executed in this session.
7. Review changes and the two existing draft PRs before any later integration; pushing/deployment remain outside this task.

## Files changed

- `lib/db/src/schema/users.ts`
- `lib/db/migrations/20261112_security_lock.sql`
- `artifacts/api-server/package.json`
- `artifacts/api-server/src/lib/security-lock.ts`
- `artifacts/api-server/src/lib/email.ts`
- `artifacts/api-server/src/routes/auth.ts`
- `artifacts/api-server/src/routes/admin.ts`
- `artifacts/api-server/src/routes/public.ts`
- `artifacts/api-server/tests/security-lock.test.mts`
- `artifacts/api-server/tests/security-lock.integration.test.mts`
- `artifacts/api-server/tests/public-approval-security.test.mts`
- `artifacts/api-server/tests/pending-withdrawal-count.test.mjs`
- `artifacts/admin-dashboard/src/App.tsx`
- `artifacts/crypto-dashboard/src/lib/api.ts`
- `artifacts/crypto-dashboard/src/lib/auth-context.tsx`
- `artifacts/crypto-dashboard/src/components/security-lock-panel.tsx`
- `artifacts/crypto-dashboard/src/components/recent-activity-panel.tsx`
- `artifacts/crypto-dashboard/src/hooks/use-unsettled-count.ts`
- `artifacts/crypto-dashboard/src/hooks/use-transactions.ts`
- `artifacts/crypto-dashboard/src/hooks/use-approval-poller.ts`
- `artifacts/crypto-dashboard/src/hooks/__tests__/transaction-cancellation.test.tsx`
- `artifacts/crypto-dashboard/src/pages/sign-in.tsx`
- `artifacts/crypto-dashboard/src/pages/dashboard.tsx`
- `artifacts/crypto-dashboard/src/pages/__tests__/security-lock-sign-in.test.tsx`
- `docs/security-admin-development.md`
