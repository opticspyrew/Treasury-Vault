# Database and security verification — 2026-11-14

Branch: `feature/security-admin-tasks-202611121317` (unchanged). Existing working changes preserved. No production credentials read or loaded, production database accessed, migrations applied, push, merge, deployment, or payment activation performed. Commands ran with an allowlisted environment (`env -i`); only the presence of TEST_DATABASE_URL and TEST_API_BASE_URL was checked, without printing values. Both are absent.

## 1. Tests passed

- 78 backend unit/route tests executed directly: forensics 11, signup loss 4, Security Lock 9, public approval security 3, social OAuth 8, Manus crypto 12, outbound client 19, administrator authorization/filtering 12. No failures in these tests. Storage, email delivery and administrator session validation are mocked where relevant.
- Security Lock coverage includes third-failure lock, correct-password rejection while locked, OTP hashing, expiry, cooldown, attempts, single use, mocked concurrent verification, delivery failure, administrator unlock, actor audit, IP throttle preservation and rollback on audit failure. Actual email delivery and PostgreSQL concurrency are unverified.
- Administrator route middleware rejects anonymous, invalid and ordinary-user tokens for unlock, account listing, activity logs and balance mutation, and allows a mocked validated administrator session. Account listing tests exercise true/false/omitted lock filters, malformed filters, locked counts, and exclusion of password/OTP verifier fields from the database projection. These tests do not establish real session persistence or database authorization.
- Recovery tests cover reported-loss validation, account isolation, stable history pagination over malformed records, unknown/zero loss, audit rollback, evidence requirements for a verified label, and exclusion of unverified records and balance snapshots from verified recovery metrics. Evidence shape is checked; external settlement authenticity is not established.
- Public approval tests reject missing/invalid sessions, exclude foreign transactions and reject an unauthenticated default withdrawal request.
- Workspace library, backend, both frontend dashboards, mockup sandbox and scripts typechecks passed.
- Production builds passed for API, crypto dashboard, administrator dashboard and mockup sandbox. Warnings remain for large bundles and a tooltip sourcemap location. Builds were not deployed or started.
- Initial complete frontend run: 181 passed, 1 failed across 35 files. Passing coverage includes signup/intake pickers, account settings, unknown-label fallbacks, Security Lock sign-in and frontend transaction cancellation. Expanded logo-only run: 35 passed, 6 failed across 41 assertions. Final complete frontend run after parameterization: **210 passed, 6 failed across 35 files (216 tests)**; all six failures are the logo cases listed below.

## 2. Tests failed

Exhaustive logo validation now checks each named choice independently, so one missing brand cannot hide later failures:

- Payment Firm: GCash — missing mapping.
- Crypto: USD Coin (USDC) — missing mapping.
- Giftcard: Amazon — mapping exists, bundled asset missing.
- Giftcard: Sephora — missing mapping.
- Giftcard: Best Buy — missing mapping.
- Giftcard: Nordstrom — missing mapping.

The complete backend test command also exits unsuccessfully because seven database/live API suites fail closed at the isolation guard: intake amount validation, KYC flow, Manus sync routes, pending withdrawals/cancellation, report activity scoping, social disconnect and social OAuth end-to-end. These are configuration blockers, not executed database assertions. The leftover-account guard is likewise blocked. Its missing isolation import was fixed during this verification.

Node's file-level test runner reports some imported suites as passed even when their internal tests skip. Direct execution was used to obtain actual assertion counts and confirm database skips; those file-level results are not database successes.

## 3. Database integration results

**BLOCKED — zero PostgreSQL integration assertions executed successfully.** TEST_DATABASE_URL and TEST_API_BASE_URL are absent. Neither DATABASE_URL nor production credentials were used as substitutes. Direct execution confirms one migration test and one persistent-lock/concurrent-OTP test skipped. Existing live suites and the cleanup guard require the isolated database; API-dependent suites additionally require a local test API backed exclusively by it.

Prepared tests remain available:

- `lib/db/tests/migrations.test.mts`: creates a unique schema in a validated local disposable database, seeds a legacy account, applies both migrations, tests existing account/balance preservation, defaults, reported-loss boundaries and audit index presence, then rolls back. The fixture is deliberately minimal and does not prove full deployed-schema compatibility.
- `artifacts/api-server/tests/security-lock.integration.test.mts`: requires an already migrated disposable test database; tests persistent locks, concurrent single-use OTP and administrator unlock, then cleans its account/audit records.
- Existing guarded live suites cover API/database scenarios including cancellation ownership and activity scoping.

### Static migration review

The prepared SQL adds nullable `reported_loss_usd numeric(14,2)` with a 0–1,000,000 CHECK; persistent lock/OTP fields with zero counter defaults; an expression index on audit metadata userId and descending id; and a zero balance default for future accounts. No DELETE, DROP, TRUNCATE, account replacement or existing-balance UPDATE appears. Existing accounts/balances are preserved by SQL semantics, pending execution against an isolated database. Existing loss remains null; lock counters receive zero defaults.

Compatibility concerns:

- Existing `users`, `balance_btc`, `admin_activity_log`, `metadata` and `id` structures must match; no database catalog was accessed to confirm this.
- Reported-loss migration is not idempotent without a migration ledger. `ADD COLUMN IF NOT EXISTS` in the lock migration does not validate an existing column's type/default.
- SQL reported-loss CHECK and audit expression index are absent from Drizzle schema declarations, creating drift risk for push/generation workflows.
- The audit index name includes “event” but its key does not include event_type. Normal CREATE INDEX and ALTER TABLE can block writes; operational impact has not been measured.

## 4. Security findings

- **Financial integrity:** authorized administrator balance mutation accepts increases without settlement evidence. Direct balanceBtc input also lacks the cap imposed on amountUsd. It must not be treated as evidence-backed recovered funds. No unauthorized administrator access was demonstrated.
- **Audit consistency:** administrator balance changes occur before a separate audit insert, so an audit failure can leave a changed balance. Cancellation likewise intentionally tolerates audit failure after updating status. These are static code findings; failure behavior was not exercised against PostgreSQL.
- **Test safety (fixed):** the leftover-account guard imported application storage without the explicit test database guard. It now imports the isolation guard before storage and fails closed when TEST_DATABASE_URL is absent.
- Passing mock tests establish selected authorization and field projection behavior, not exhaustive public API security. The unauthenticated payment-confirmation endpoint accepts claimed email/amount data into pending administrative records; it was inspected only and never invoked. No payment collection was activated.
- Real administrator-session enforcement, activity-log disclosure boundaries, server cancellation ownership, and persistent database concurrency still require an isolated integration run. Frontend cancellation success alone does not establish server authorization. No real browser interaction or email transport was tested.

## 5. Remaining blockers

1. Supply an explicitly configured separate disposable local TEST_DATABASE_URL, provision its schema, and supply TEST_API_BASE_URL for API tests. Never substitute an application/production URL.
2. Resolve the six logo failures.
3. Reconcile migration/schema declaration drift and verify the full schema, constraints, index/default behavior and account preservation in PostgreSQL.
4. Resolve evidence requirements for wallet credits, direct-BTC cap consistency and audit consistency before treating balances as verified recoveries.
5. Complete live security/API and browser checks; do not infer them from mocked tests.

## 6. Files changed in this verification

- `artifacts/api-server/tests/admin-authorization.test.mts` — added 12 isolated administrator authorization, lock-filter and secret-projection tests.
- `artifacts/api-server/tests/no-leftover-accounts.guard.mjs` — added explicit disposable database isolation guard before storage import.
- `artifacts/crypto-dashboard/src/components/__tests__/scam-methods.test.tsx` — parameterized all 35 named-brand assertions to expose every logo failure.
- `docs/database-security-verification.md` — refreshed this report with current evidence and limitations.

All other pre-existing modified/untracked files were preserved. No application behavior, migrations, production data or payment settings were changed during this verification.

## 7. Release readiness

**NOT READY.** Database/live API verification is blocked; six logo assertions fail; financial evidence and audit consistency gaps remain. Passing typechecks/builds and isolated unit tests do not clear these blockers. No deployment, push, merge or payment activation performed.

## Continuation — 2026-11-14

Restored the missing Amazon asset from Simple Icons 11.15.0 and recorded its
source/license in the bundled attribution file. Existing branch and working
changes were preserved.

Fresh validation: workspace `pnpm typecheck` passed; `git diff --check` passed.
The complete dashboard suite now has **211 passed, 5 failed (216 tests)**.
The Amazon assertion passes. Remaining missing brand mappings/assets are GCash,
USD Coin (USDC), Sephora, Best Buy, and Nordstrom. These were unavailable in the
checked versioned icon catalogs; the alternative catalog endpoint returned 403.
No substitute logos or relaxed assertions were introduced. Database integration
was not attempted; the previously documented blockers remain.
