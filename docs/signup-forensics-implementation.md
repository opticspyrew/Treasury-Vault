# Signup forensics implementation report

Implemented on the existing `feature/security-admin-tasks-202611121317` branch.
The approved design is `signup-forensics-inspection-and-design.md`. Existing dirty
security, OTP, admin, pending-withdrawal, and approval changes were retained.
No branch, Codespace, production connection, deployment, push, merge, payment
activation, or database migration was performed.

## Completed scope

| Task | Result |
| --- | --- |
| Prerequisite metrics | Separate nullable reported USD loss; authenticated metrics for verified documented recovery, unverified administrative amounts, remaining loss, and derived score. Unknown and explicit zero remain distinct. |
| 1 | Bundled local SVG logos, including Bitcoin, Tether/USDT, Tron, Apple, Steam, and Cash App, with source/version/license attribution beside assets. |
| 2 | Session-scoped recovery history with immutable ID ordering, validated before/limit pagination, malformed-record scanning, one valid lookahead item, and correct hasMore/nextCursor. |
| 3 | Shared controlled scam picker in signup, accessible missing-intake dialog after social signup, and settings. All original payment, crypto, and gift-card choices retained. |
| 4 | Exact normalized aliases and full catalog labels only. Embedded ticker substrings, punctuation suffixes, prototype property names, and unrelated names do not match brands. |
| 5 | Nonblank fallback plus original text in sidebar, overview, portfolio context, and history; loading/error/empty states use no sample fallback. |
| 6 | Unusual labels open as Other and remain byte-for-byte unchanged on an unchanged settings save. |
| 7 | Client edits to documented method and reported loss in the existing notification/account settings page. Transactional audit, errors, success state, and shared query invalidation included. |
| 8 | Reuses task 3's single picker/catalog/thumbnail implementation. |

Signup sends `reportedLossUsd`. The legacy `initialBalanceUsd` API field remains a
compatibility alias for reported loss; an explicitly supplied new field wins.
Password, social, and Replit signup explicitly start with zero wallet funds.
The new schema default is also zero. Existing wallet balances are unchanged;
no historical loss is inferred from them. Simulated daily wallet changes were
removed. Signed-in refunds overview and recovery timeline no longer use mocks.

## Recovery evidence contract

Read-only consumption of `admin_activity_log` events:

- `eventType` must be exactly `recovery_documented`.
- `metadata.userId` must match the authenticated session user (SQL scope before
  pagination/aggregation). Client account identifiers are not accepted.
- `metadata.recoveryAmountUsd` must be a positive USD decimal, at most two decimal
  places and no greater than 1,000,000. Invalid/missing amounts are excluded.
- Verified classification requires `metadata.verification = "verified"` AND
  `metadata.evidence.kind = "settlement"`, a nonempty `reference`, a nonempty
  `verifiedBy`, and a parseable `verifiedAt` timestamp.
- Valid amounts without complete evidence remain **unverified administrative
  records**. They never reduce remaining loss or become wallet funds.
- `user_balance_updated` snapshots are excluded entirely. Repeated balance
  snapshots cannot become recovered totals.

This change does not create a settlement writer or verify external settlement
receipts. An authorized upstream process must document real evidence before
verified totals can become nonzero. Documented recovery is not proof of
spendable wallet funds. Audit records are identified by their existing immutable
IDs. No settlement or wallet records are synthesized.

Amounts aggregate in integer cents. Remaining risk is
`max(reportedLoss - verifiedDocumentedRecovery, 0)`. Score is the rounded remaining
percentage, clamped to 0–100; missing reported loss gives no score, zero gives 0.

## Migration and database boundaries

Prepared only: `lib/db/migrations/20261112_reported_loss.sql` adds the nullable
numeric column, range constraint, default for future wallets, and user/event ID
index. It contains no balance backfill or historical record rewrite. The prior
security migration remains unchanged.

The new code requires the new column before it can run against a database.
Database-backed integration validation remains blocked on a separately
provisioned disposable database with explicit test-only configuration. No
configured database credentials were loaded and no database connections were
made. The blanket API test command was deliberately avoided because existing
integration suites create/delete records against their configured server/DB.

## Validation

| Check | Final result |
| --- | --- |
| Dashboard full frontend suite | 35 files, 181 tests passed |
| Backend forensics and signup loss | 15 tests passed (`pnpm --filter @workspace/api-server test:forensics`) |
| Existing backend security regressions | 12 tests passed (`test:security`) |
| Backend social OAuth unit suite | 8 tests passed, now fully database-free |
| Shared library declaration/type build | Passed (`pnpm run typecheck:libs`) |
| API, dashboard, admin typechecks | All passed |
| API build | Passed |
| Dashboard and admin frontend builds | Passed with `PORT=5173`/`5174` and `BASE_PATH=/` |
| Whitespace validation | `git diff --check` passed |
| Live/disposable database integration | Not run; disposable DB not provisioned |

All 35 reviewed database-free backend tests passed. The admin frontend has no
configured test script; its typecheck and build passed. No API server was started.
Frontend coverage includes the final free-text regression: typing an exact alias
as the beginning of an unusual label keeps the Other text input available.
A final copy correction labels the signup field as reported scam loss, and the
existing settings menu exposes account settings alongside notifications.

Initial validation found and resolved:

- Generated DB declarations were stale after the schema change; `pnpm run
  typecheck:libs` rebuilt them without opening a database.
- A new thumbnail test used an ambiguous label query; changed it to select the
  actual textbox.
- Existing social OAuth unit tests imported the real DB before installing mocks.
  Removed that import and mocked auth normalization, making all eight tests
  database-free; added a zero-wallet assertion for social signup.

Nonfatal existing warnings include chart dimensions in jsdom, large dashboard
chunks, Vite sourcemap reporting, and Node experimental module-mock warnings.

## Changed files for this implementation

Paths below exclude pre-existing security/admin changes unless this task also
edited the file.

Backend:

- `artifacts/api-server/src/lib/forensics.ts` (new validation and metric helpers)
- `artifacts/api-server/src/routes/forensics.ts` (new authenticated routes)
- `artifacts/api-server/src/routes/index.ts` (route mount)
- `artifacts/api-server/src/routes/auth.ts` (signup loss separation)
- `artifacts/api-server/src/lib/social-oauth.ts` (zero new wallet)
- `artifacts/api-server/src/routes/replit-auth.ts` (zero new wallet)
- `artifacts/api-server/package.json` (database-free forensics test command)
- `artifacts/api-server/tests/forensics.test.mts` (new)
- `artifacts/api-server/tests/signup-loss.test.mts` (new)
- `artifacts/api-server/tests/social-oauth.test.mts` (repair isolation/regression)
- `lib/db/src/schema/users.ts` (loss column, new-wallet default)
- `lib/db/migrations/20261112_reported_loss.sql` (new, unapplied)

Frontend:

- `artifacts/crypto-dashboard/src/lib/scam-methods.ts` (new catalog/parser)
- `artifacts/crypto-dashboard/src/lib/forensics-api.ts` (new shared data access)
- `artifacts/crypto-dashboard/src/lib/api.ts` (explicit signup loss field)
- `artifacts/crypto-dashboard/src/lib/auth-context.tsx` (explicit loss payload)
- `artifacts/crypto-dashboard/src/components/scam-thumbnail.tsx` (new)
- `artifacts/crypto-dashboard/src/components/scam-detail-picker.tsx` (new)
- `artifacts/crypto-dashboard/src/components/scam-details-editor.tsx` (new)
- `artifacts/crypto-dashboard/src/components/forensics-summary.tsx` (new)
- `artifacts/crypto-dashboard/src/components/recovery-history.tsx` (new)
- `artifacts/crypto-dashboard/src/components/dashboard-layout.tsx`
- `artifacts/crypto-dashboard/src/pages/sign-up.tsx`
- `artifacts/crypto-dashboard/src/pages/dashboard.tsx`
- `artifacts/crypto-dashboard/src/pages/notification-settings.tsx`
- `artifacts/crypto-dashboard/src/refunds/components/portal-sections/vault-overview.tsx`
- `artifacts/crypto-dashboard/src/refunds/components/portal-sections/recovery-timeline.tsx`
- `artifacts/crypto-dashboard/src/components/__tests__/scam-methods.test.tsx` (new)
- `artifacts/crypto-dashboard/src/components/__tests__/forensics-views.test.tsx` (new)
- `artifacts/crypto-dashboard/src/assets/scam-logos/`: 29 SVGs and
  `ATTRIBUTION.md` (new; exact SVG inventory below)

SVG inventory: apple, applepay, binance, bitcoin, cardano, cashapp, dogecoin,
ebay, ethereum, googlepay, googleplay, litecoin, mastercard, nike, paypal,
polygon, razer, revolut, solana, steam, target, tether, tron, venmo, visa,
walmart, wise, xrp, zelle.

Documentation: this report (new). The approved design remains the design source.
