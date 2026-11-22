export const MAX_REPORTED_LOSS_USD = 1_000_000;
export function parseLoss(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (
    (typeof value !== "number" && typeof value !== "string") ||
    !/^\d+(?:\.\d{1,2})?$/.test(String(value)) ||
    !Number.isFinite(Number(value)) ||
    Number(value) > MAX_REPORTED_LOSS_USD
  )
    throw new Error(
      "Reported loss must be USD 0–1,000,000 with at most two decimal places.",
    );
  return Number(value).toFixed(2);
}
export type RecoveryRow = {
  id: number;
  eventType: string;
  metadata: unknown;
  createdAt: Date;
};
export function recoveryEntry(row: RecoveryRow) {
  if (
    row.eventType !== "recovery_documented" ||
    !row.metadata ||
    typeof row.metadata !== "object"
  )
    return null;
  const m = row.metadata as Record<string, unknown>;
  let amount: string | null;
  try {
    amount = parseLoss(m.recoveryAmountUsd);
  } catch {
    return null;
  }
  if (amount === null || Number(amount) <= 0) return null;
  const evidence = m.evidence as Record<string, unknown> | undefined;
  const verified =
    m.verification === "verified" &&
    evidence?.kind === "settlement" &&
    typeof evidence.reference === "string" &&
    evidence.reference.trim().length > 0 &&
    typeof evidence.verifiedBy === "string" &&
    evidence.verifiedBy.trim().length > 0 &&
    typeof evidence.verifiedAt === "string" &&
    Number.isFinite(Date.parse(evidence.verifiedAt));
  return {
    id: row.id,
    amountUsd: Number(amount),
    verified,
    createdAt: row.createdAt,
    label: verified
      ? "Verified documented recovery"
      : "Unverified administrative record",
  };
}
export function forensicsMetrics(
  loss: string | null,
  verifiedCents: number,
  unverifiedCents: number,
) {
  const reported = loss === null ? null : Number(loss);
  const remaining =
    reported === null
      ? null
      : Math.max(Math.round(reported * 100) - verifiedCents, 0) / 100;
  return {
    reportedLossUsd: reported,
    verifiedRecoveryUsd: verifiedCents / 100,
    unverifiedAdministrativeUsd: unverifiedCents / 100,
    remainingAtRiskUsd: remaining,
    riskScore:
      reported === null
        ? null
        : reported === 0
          ? 0
          : Math.min(
              100,
              Math.max(0, Math.round((remaining! / reported) * 100)),
            ),
  };
}
