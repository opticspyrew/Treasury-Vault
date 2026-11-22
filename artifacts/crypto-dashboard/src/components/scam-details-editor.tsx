import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./ui/dialog";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import { forensicsRequest, type Intake, useIntake } from "@/lib/forensics-api";
import { parseScammedVia, SCAM_CHOICES } from "@/lib/scam-methods";
import ScamDetailPicker from "./scam-detail-picker";
function Editor({ intake }: { intake: Intake }) {
  const { token } = useAuth();
  const client = useQueryClient();
  const [label, setLabel] = useState(intake.scammedVia ?? "");
  const [loss, setLoss] = useState(intake.reportedLossUsd ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="space-y-3 rounded-xl border p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!token || saving) return;
        setError("");
        setSaved(false);
        const parsed = parseScammedVia(label);
        if (
          !label.trim() ||
          ((SCAM_CHOICES[parsed.category]?.length ?? 0) > 0 && !parsed.detail)
        ) {
          setError("Select a documented method or enter your original label.");
          return;
        }
        setSaving(true);
        try {
          await forensicsRequest<Intake>("intake", token, {
            scammedVia: label,
            reportedLossUsd: loss || null,
          });
          await client.invalidateQueries({ queryKey: ["forensics", token] });
          setSaved(true);
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setSaving(false);
        }
      }}
    >
      <h2 className="font-semibold">Documented scam details</h2>
      <ScamDetailPicker value={label} onChange={setLabel} />
      <label className="block">
        Reported loss (USD)
        <input
          type="number"
          min="0"
          max="1000000"
          step="0.01"
          value={loss}
          onChange={(e) => setLoss(e.target.value)}
          className="block w-full rounded border p-2 bg-background"
        />
      </label>
      <p className="text-sm text-muted-foreground">
        Leave blank if unknown. Reported loss is separate from wallet funds.
      </p>
      <button disabled={saving} className="rounded border px-4 py-2">
        {saving ? "Saving…" : "Save scam details"}
      </button>
      {error ? <p role="alert">{error}</p> : null}
      {saved ? <p role="status">Scam details saved.</p> : null}
    </form>
  );
}
export default function ScamDetailsEditor() {
  const { token } = useAuth();
  const intake = useIntake();
  if (intake.isPending) return <p role="status">Loading scam details…</p>;
  if (intake.error)
    return (
      <p role="alert">
        {intake.error.message}{" "}
        <button onClick={() => intake.refetch()}>Retry</button>
      </p>
    );
  return <Editor key={token} intake={intake.data} />;
}
export function MissingIntakePrompt() {
  const { token } = useAuth();
  return <MissingIntakeForSession key={token} />;
}
function MissingIntakeForSession() {
  const intake = useIntake();
  const [dismissed, setDismissed] = useState(false);
  if (!intake.data || intake.data.scammedVia || dismissed) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) setDismissed(true);
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogTitle>Complete your scam intake</DialogTitle>
        <DialogDescription>
          Document your method and reported loss to calculate your forensics
          metrics. You can also edit these in account settings.
        </DialogDescription>
        <ScamDetailsEditor />
      </DialogContent>
    </Dialog>
  );
}
