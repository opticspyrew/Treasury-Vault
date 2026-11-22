import { useForensicsMetrics, useIntake, usd } from "@/lib/forensics-api";
import ScamThumb from "./scam-thumbnail";
export function IntakeBadge() {
  const intake = useIntake();
  return (
    <div className="text-xs p-3">
      {intake.isPending ? (
        "Loading scam method…"
      ) : intake.error ? (
        "Scam method unavailable"
      ) : (
        <ScamThumb label={intake.data?.scammedVia} showLabel />
      )}
    </div>
  );
}
export default function ForensicsSummary() {
  const metrics = useForensicsMetrics();
  if (metrics.isPending) return <p role="status">Loading forensics metrics…</p>;
  if (metrics.error)
    return (
      <p role="alert">
        {metrics.error.message}{" "}
        <button onClick={() => metrics.refetch()}>Retry</button>
      </p>
    );
  const m = metrics.data;
  return (
    <section
      className="rounded-xl border p-4 space-y-3"
      aria-label="Forensics metrics"
    >
      <h2 className="font-semibold">Your forensics summary</h2>
      <IntakeBadge />
      <dl className="grid grid-cols-2 gap-4">
        {[
          ["Reported loss", usd(m.reportedLossUsd)],
          ["Verified documented recovery", usd(m.verifiedRecoveryUsd)],
          ["Remaining at risk", usd(m.remainingAtRiskUsd)],
          [
            "Remaining-loss score",
            m.riskScore === null ? "Unavailable" : `${m.riskScore}/100`,
          ],
          [
            "Unverified administrative records",
            usd(m.unverifiedAdministrativeUsd),
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">
        Score is the rounded percentage of reported loss remaining, clamped to
        0–100. Unverified records do not reduce your loss. Documented recovery
        does not establish spendable wallet funds.
      </p>
    </section>
  );
}
