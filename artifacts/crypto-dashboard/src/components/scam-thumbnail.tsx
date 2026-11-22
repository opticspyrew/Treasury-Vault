import { scamBrand } from "@/lib/scam-methods";
const assets = import.meta.glob<string>("../assets/scam-logos/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});
export default function ScamThumb({
  label,
  showLabel = false,
}: {
  label?: string | null;
  showLabel?: boolean;
}) {
  const brand = scamBrand(label);
  const src = brand ? assets[`../assets/scam-logos/${brand}.svg`] : undefined;
  return (
    <span
      className="inline-flex items-center gap-2 min-w-0"
      title={label || "Scam method not documented"}
    >
      {src ? (
        <img
          className="w-7 h-7 rounded bg-white p-1 shrink-0"
          src={src}
          alt={`${brand} logo`}
        />
      ) : (
        <span
          role="img"
          aria-label="Other scam method"
          className="inline-flex w-7 h-7 items-center justify-center rounded bg-muted shrink-0"
        >
          ◇
        </span>
      )}
      {showLabel ? (
        <span className="break-words">
          {label || "Scam method not documented"}
        </span>
      ) : null}
    </span>
  );
}
