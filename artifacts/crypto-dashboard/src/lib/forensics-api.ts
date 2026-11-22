import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./auth-context";
export interface Intake {
  scammedVia: string | null;
  reportedLossUsd: string | null;
}
export interface ForensicsMetrics {
  reportedLossUsd: number | null;
  verifiedRecoveryUsd: number;
  unverifiedAdministrativeUsd: number;
  remainingAtRiskUsd: number | null;
  riskScore: number | null;
}
export interface RecoveryPage {
  items: {
    id: number;
    amountUsd: number;
    verified: boolean;
    label: string;
    createdAt: string;
  }[];
  hasMore: boolean;
  nextCursor: number | null;
}
const base = `${(import.meta.env.VITE_API_ORIGIN || "").replace(/\/$/, "")}/api/auth`;
export async function forensicsRequest<T>(
  path: string,
  token: string,
  body?: Intake,
): Promise<T> {
  const response = await fetch(`${base}/${path}`, {
    method: body ? "PATCH" : "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Could not load forensics data.");
  return data;
}
export function useIntake() {
  const { token } = useAuth();
  return useQuery({
    queryKey: ["forensics", token, "intake"],
    queryFn: () => forensicsRequest<Intake>("intake", token!),
    enabled: !!token,
    retry: false,
  });
}
export function useForensicsMetrics() {
  const { token } = useAuth();
  return useQuery({
    queryKey: ["forensics", token, "metrics"],
    queryFn: () =>
      forensicsRequest<ForensicsMetrics>("forensics-metrics", token!),
    enabled: !!token,
    retry: false,
  });
}
export const usd = (n: number | null) =>
  n === null
    ? "Unknown"
    : new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
      }).format(n);
