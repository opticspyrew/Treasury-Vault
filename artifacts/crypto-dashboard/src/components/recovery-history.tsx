import { useInfiniteQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth-context";
import {
  forensicsRequest,
  type RecoveryPage,
  useIntake,
  usd,
} from "@/lib/forensics-api";
import ScamThumb from "./scam-thumbnail";
export default function RecoveryHistory() {
  const { token } = useAuth();
  const intake = useIntake();
  const history = useInfiniteQuery({
    queryKey: ["forensics", token, "history"],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) =>
      forensicsRequest<RecoveryPage>(
        `recovery-history${pageParam === null ? "" : `?before=${pageParam}`}`,
        token!,
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: !!token,
    retry: false,
  });
  if (history.isPending) return <p role="status">Loading recovery history…</p>;
  if (history.error)
    return (
      <p role="alert">
        {history.error.message}{" "}
        <button onClick={() => history.refetch()}>Retry</button>
      </p>
    );
  const items = history.data.pages.flatMap((p) => p.items);
  return (
    <section className="rounded-xl border p-4 space-y-3">
      <h2 className="font-semibold">Documented recovery history</h2>
      <p>
        Administrative records are separate from wallet funds. Balance snapshots
        are excluded.
      </p>
      {items.length ? (
        <ul>
          {items.map((item) => (
            <li key={item.id} className="border-b py-3">
              <ScamThumb label={intake.data?.scammedVia} />{" "}
              <strong>
                {item.label}: {usd(item.amountUsd)}
              </strong>
              <time className="block">
                {new Date(item.createdAt).toLocaleString()}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <p>No documented recovery events yet.</p>
      )}
      {history.hasNextPage ? (
        <button
          disabled={history.isFetchingNextPage}
          onClick={() => history.fetchNextPage()}
        >
          {history.isFetchingNextPage ? "Loading…" : "Load more"}
        </button>
      ) : null}
    </section>
  );
}
