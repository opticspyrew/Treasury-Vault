import { useId, useState } from "react";
import {
  SCAM_CATEGORIES,
  SCAM_CHOICES,
  parseScammedVia,
  buildScammedViaLabel,
} from "@/lib/scam-methods";
import ScamThumb from "./scam-thumbnail";
export default function ScamDetailPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const parsed = parseScammedVia(value);
  // Keep free-text editing stable even while the user types an exact alias.
  const [editingOther, setEditingOther] = useState(
    () => !!value && !parsed.known,
  );
  const category = editingOther ? "Other" : value ? parsed.category : "";
  const details = SCAM_CHOICES[category] ?? [];
  return (
    <fieldset className="space-y-3">
      <legend>Scammed via</legend>
      <ScamThumb label={value} showLabel />
      <label htmlFor={`${id}-category`} className="block">
        Scam category
      </label>
      <select
        id={`${id}-category`}
        value={category}
        onChange={(e) => {
          setEditingOther(e.target.value === "Other");
          onChange(
            e.target.value === "Other"
              ? "Other"
              : buildScammedViaLabel(e.target.value),
          );
        }}
        className="w-full p-2 rounded border bg-background"
      >
        <option value="">Select a category…</option>
        {[...SCAM_CATEGORIES, "Other"].map((c) => (
          <option key={c}>{c}</option>
        ))}
      </select>
      {details.length ? (
        <>
          <label htmlFor={`${id}-detail`} className="block">
            Documented scam method
          </label>
          <select
            id={`${id}-detail`}
            value={parsed.detail}
            onChange={(e) =>
              onChange(buildScammedViaLabel(category, e.target.value))
            }
            className="w-full p-2 rounded border bg-background"
          >
            <option value="">Select a method…</option>
            {details.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </>
      ) : null}
      {category === "Other" ? (
        <>
          <label htmlFor={`${id}-other`} className="block">
            Other scam method (original label preserved)
          </label>
          <input
            id={`${id}-other`}
            maxLength={120}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-full p-2 rounded border bg-background"
          />
        </>
      ) : null}
    </fieldset>
  );
}
