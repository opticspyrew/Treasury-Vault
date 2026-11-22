# Signup-driven forensics: repository inspection and proposed design

Inspected 2026-11-12 on `feature/security-admin-tasks-202611121317`.
Status: inspection complete; implementation pending design approval required by
`.agents/skills/brainstorming/SKILL.md`. No application code or database records
were changed during this inspection.

## Existing implementation

| Requested task | Actual local state |
| --- | --- |
| Parent: signup-driven metrics | Partial intake only. Signup accepts `scammedVia` and `initialBalanceUsd`. The latter is converted to BTC and written to `users.balanceBtc`; this must be separated from reported loss. No user-scoped forensics metrics endpoint found. |
| 1: bundled scam logos | Missing. No `scam-thumbnail.tsx` or `ScamThumb` found. |
| 2: recovery history | Missing. No `GET /api/auth/recovery-history` found. Admin balance updates are audited, but are not evidence of settled recovery. |
| 3 / 8: logo pickers | Missing shared picker. Signup already has category buttons and payment-firm, crypto, and gift-card selects; preserve every existing choice. No post-social-signup intake modal found. |
| 7: edit scam details | Missing. Existing account settings cover passwords, notifications, and connected accounts; no scam-detail editor or update endpoint found. |
| 6: unusual labels | `users.scammedVia` already permits free-form labels. No shared parser or preservation behavior found. |
| 5: unknown fallback | No shared scam-thumbnail surfaces exist to repair. Add the shared component when integrating sidebar, overview, portfolio, and recovery history. |
| 4: brand matching | No existing shared brand detector found. New recognition must use an explicit alias map, never substring matching. |

The refunds overview and recovery timeline import demo data from
`src/refunds/data/mocks.ts`. They must not supply signed-in financial metrics.
The wallet dashboard also contains simulated daily changes; those must not be
presented as evidence of this user's recovery or financial activity.

## Existing work to preserve and reuse

- Preserve all pre-existing dirty files, security-lock implementation, admin
  routing changes, migration files, pending-withdrawal work, and security tests.
- Reuse bearer-session lookup in the auth library, existing auth context and API
  client, existing dashboard layout, form styling, and accessible input patterns.
- Reuse signup's full dropdown inventories. Extract them into a shared catalog.
- Reuse `users.scammedVia`, existing admin activity audit infrastructure, Vitest,
  Testing Library, and the database-free Node module-mock testing pattern in
  `tests/security-lock.test.mts`.
- Do not run the blanket backend test command: several existing tests connect
  to an API/database and create/delete records. Those require a separately
  provisioned disposable database and explicit test-only configuration.

## Approaches

1. Recommended: add a small shared label catalog and presentation component;
   add dedicated reported-loss storage and authenticated metrics/intake/history
   routes. This preserves existing security work and makes financial semantics
   explicit.
2. Reuse wallet balances as recovery totals. Less schema work, but fails the
   requirement that losses, administrative adjustments, and settled funds remain
   distinct. Reject this approach.
3. Build a complete settlement ledger now. Stronger future accounting, but
   exceeds this task and would introduce unsupported payment/settlement behavior.

## Proposed behavior and dependency order

1. Build `parseScammedVia`, `buildScammedViaLabel`, and a shared choice catalog.
   Canonical labels retain the current category/detail format. Known full labels
   and explicit aliases resolve deterministically. Unknown input remains visible
   as Other with its raw text; opening or submitting an unchanged form must not
   erase it. A future explicit selection saves in canonical format. Test Method,
   embedded ticker substrings, whitespace, punctuation, empty values, and unusual
   admin-entered strings.
2. Build `ScamThumb` with a nonblank glyph fallback and a safe exact alias map.
   Bundle licensed SVGs with source, version, license, and attribution recorded
   beside the assets. Cover Bitcoin, USDT, Tron, Apple, Steam, and Cash App;
   preserve other documented methods with logos where licensed assets are
   available and glyphs otherwise. Do not fetch remote logos at runtime.
3. Build one controlled `ScamDetailPicker` for signup, post-social intake, and
   account settings. Preserve all existing choices; native selects can retain
   their accessible semantics while a selected-method thumbnail appears beside
   them. All three consumers use the same parser and label builder.
4. Add nullable decimal reported-loss storage, distinct from `balanceBtc`, with
   an unapplied additive SQL migration. Missing loss stays unknown; zero is an
   explicit answer. New accounts start with zero wallet funds, including social
   signup. Preserve the legacy signup request field as a compatibility alias
   for reported loss while moving the frontend to an explicit loss field.
   Do not infer historical reported losses from existing wallet balances and do
   not rewrite existing balances.
5. Add authenticated intake read/update and metrics endpoints. Derive the user
   solely from the session; reject account-ID fields. Validate finite,
   nonnegative USD values with at most two decimal places and a documented cap.
   Update intake and append its audit event in one transaction. Reload shared
   intake state after saving so every thumbnail updates.
6. Add recovery history backed by user-scoped documented administrative events.
   Existing `user_balance_updated` records are administrative snapshots, not
   recovered amounts: repeated snapshots must never be summed as recoveries.
   Require explicit valid recovery amount metadata for a recovery entry and
   explicit evidence/provenance for any verified classification. Unverified
   events remain administrative records and never alter wallet balances.
   Use immutable event IDs for descending before-cursor pagination, strict
   cursor/limit validation, and one extra valid item for `hasMore`. Advance
   through malformed candidate rows so they cannot break pagination or falsely
   hide later valid entries. `nextCursor` is the last returned ID only when
   another valid item exists; otherwise null.
7. Display reported loss, documented recovery, remaining at risk, and a clearly
   explained derived score using authenticated data. Define remaining at risk
   as max(reported loss minus verified documented recovery, zero), and the score
   as the rounded remaining-loss percentage, clamped to 0–100. Missing loss
   yields an unavailable score; explicit zero loss yields zero. Keep unverified
   administrative amounts separately labeled and exclude them from these
   reductions. Documented recovery does not itself establish spendable funds.
   Replace demo financial metrics on the signed-in overview and recovery
   history; use actual empty/loading/error states without sample fallbacks.

## Verification and boundaries

- Frontend regression tests: exact brand matches and false positives; all
  unknown-label surfaces; unchanged noncanonical form saves; signup and intake
  choices; settings save errors/success and shared-thumbnail refresh.
- Backend isolated tests: unauthenticated requests, two distinct users,
  cross-account payload rejection, transactional audit failure, valid/invalid
  amount metadata, verified versus unverified records, duplicate snapshot
  exclusion, before-cursor ordering, `hasMore`, and `nextCursor`.
- Database integration only in a disposable database with a test-only guard,
  migrations applied there, isolated fixtures, and cleanup. Never use configured
  production connections or the existing live-server test defaults.
- Run frontend tests, frontend/backend typechecks and builds, plus reviewed
  database-free backend tests. Document failures and limitations.
- Do not deploy, push, merge, activate payments, migrate a live database, or
  change existing financial records.

## Database changes requiring later review

An additive reported-loss column is required; it must remain nullable for
existing accounts. A verified recovery amount cannot be inferred from current
balance-update logs. Implementation must explicitly document its accepted
recovery-event metadata and evidence contract; until such evidence exists,
verified recovery is zero and administrative records remain unverified.
No migration has been created or applied during this inspection.

## Baseline validation results

- Dashboard frontend: 33 test files, 169 tests passed.
- Backend database-free security tests: 12 tests passed (9 security-lock,
  3 public-approval-security).
- Dashboard frontend and API-server typechecks passed.
- Dashboard frontend build passed with `PORT=5173 BASE_PATH=/`; the first
  invocation without those required build variables failed during config load.
- API-server build passed. No server was started.
- Nonfatal existing warnings: chart dimensions in jsdom, frontend sourcemap
  reporting, large frontend chunks, and Node experimental module mocks.
- No database integration tests run, no database connections initiated, and no
  migrations applied. Admin-dashboard validation was not run in this baseline.
- Only this inspection/design document was added; all pre-existing source
  changes remain in place. No implementation task is claimed complete.
