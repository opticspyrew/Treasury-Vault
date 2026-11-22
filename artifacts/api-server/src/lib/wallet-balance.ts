import { db, users, adminActivityLog, walletSettlementCredits } from "@workspace/db";
import { eq } from "drizzle-orm";
import { recoveryEntry } from "./forensics";

// Existing dashboard conversion, used consistently for either input unit.
export const ADMIN_BTC_PRICE_USD = 27000;
export const ADMIN_MAX_BALANCE_USD = 1_000_000_000;
export class BalanceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function parseBalance(body: { amountUsd?: unknown; balanceBtc?: unknown }) {
  if ((body.amountUsd === undefined) === (body.balanceBtc === undefined))
    throw new BalanceError(400, "Provide exactly one of amountUsd or balanceBtc");
  const raw = body.balanceBtc ?? body.amountUsd;
  if ((typeof raw !== "number" && typeof raw !== "string") || String(raw).trim() === "")
    throw new BalanceError(400, "Balance must be a finite, non-negative number");
  const value = Number(raw);
  const usd = body.balanceBtc !== undefined ? value * ADMIN_BTC_PRICE_USD : value;
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(usd) || usd > ADMIN_MAX_BALANCE_USD)
    throw new BalanceError(400, "Balance must be non-negative and no greater than USD 1,000,000,000");
  // PostgreSQL's existing real column rounds to float32. Validate that stored
  // value too, so rounding cannot take a nominally valid input above the cap.
  const btc = Math.fround(body.balanceBtc !== undefined ? value : value / ADMIN_BTC_PRICE_USD);
  if (btc * ADMIN_BTC_PRICE_USD > ADMIN_MAX_BALANCE_USD)
    throw new BalanceError(400, "Stored balance would exceed the USD cap");
  return btc;
}

export async function setWalletBalance(userId: number, next: number, recoveryEventId: unknown, actor: string) {
  return db.transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) throw new BalanceError(404, "User not found");
    let settlementReference: string | undefined;
    if (next > user.balanceBtc) {
      if (typeof recoveryEventId !== "number" || !Number.isSafeInteger(recoveryEventId) || recoveryEventId <= 0)
        throw new BalanceError(400, "A verified recoveryEventId is required for a wallet increase");
      const [event] = await tx.select().from(adminActivityLog).where(eq(adminActivityLog.id, recoveryEventId)).for("update");
      const entry = event && recoveryEntry(event);
      const metadata = event?.metadata as Record<string, unknown> | undefined;
      if (!entry?.verified || metadata?.userId !== userId)
        throw new BalanceError(400, "Settlement must be verified and belong to this user");
      const evidence = metadata.evidence as Record<string, string>;
      if (Date.parse(evidence.verifiedAt) > Date.now())
        throw new BalanceError(400, "Settlement verification cannot be in the future");
      const deltaCents = Math.round((next - user.balanceBtc) * ADMIN_BTC_PRICE_USD * 100);
      if (deltaCents <= 0 || deltaCents !== Math.round(entry.amountUsd * 100))
        throw new BalanceError(400, "Wallet increase must equal the documented settlement amount");
      settlementReference = evidence.reference.trim();
      const credits = await tx.insert(walletSettlementCredits).values({
        userId, recoveryEventId, settlementReference, amountUsd: entry.amountUsd.toFixed(2),
      }).onConflictDoNothing().returning({ id: walletSettlementCredits.id });
      if (!credits.length) throw new BalanceError(409, "Settlement has already funded a wallet");
    }
    const [updated] = await tx.update(users).set({ balanceBtc: next, updatedAt: new Date() })
      .where(eq(users.id, userId)).returning({ id: users.id, name: users.name,
        email: users.email, balanceBtc: users.balanceBtc, createdAt: users.createdAt, updatedAt: users.updatedAt });
    await tx.insert(adminActivityLog).values({
      eventType: "user_balance_updated",
      description: `Admin updated wallet balance for account #${userId}.`,
      metadata: { userId, actor, previousBalanceBtc: user.balanceBtc, balanceBtc: next,
        btcPriceUsd: ADMIN_BTC_PRICE_USD, recoveryEventId: settlementReference ? recoveryEventId : null,
        settlementReference: settlementReference ?? null },
    });
    return updated;
  });
}
