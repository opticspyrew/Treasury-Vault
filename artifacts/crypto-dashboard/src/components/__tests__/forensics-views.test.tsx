import { beforeEach, afterEach, it, expect, vi } from "vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ScamDetailsEditor, { MissingIntakePrompt } from "../scam-details-editor";
import ForensicsSummary, { IntakeBadge } from "../forensics-summary";
import RecoveryHistory from "../recovery-history";
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ token: "user-one" }),
}));
let intake: { scammedVia: string | null; reportedLossUsd: string | null },
  failSave: boolean,
  failRead: boolean;
let savedBody: any;
beforeEach(() => {
  intake = {
    scammedVia: "  Test Method (unusual)!  ",
    reportedLossUsd: "100.00",
  };
  failSave = false;
  failRead = false;
  savedBody = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, options: RequestInit) => {
      expect((options.headers as any).Authorization).toBe("Bearer user-one");
      if (failRead)
        return { ok: false, json: async () => ({ error: "Data unavailable" }) };
      if (options.method === "PATCH") {
        savedBody = JSON.parse(options.body as string);
        if (failSave)
          return { ok: false, json: async () => ({ error: "Save failed" }) };
        intake = savedBody;
      }
      const data = path.includes("forensics-metrics")
        ? {
            reportedLossUsd: 100,
            verifiedRecoveryUsd: 25,
            remainingAtRiskUsd: 75,
            riskScore: 75,
            unverifiedAdministrativeUsd: 200,
          }
        : path.includes("recovery-history")
          ? { items: [], hasMore: false, nextCursor: null }
          : { ...intake };
      return { ok: true, json: async () => data };
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function mount(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  );
}
it("keeps unusual raw labels through an unchanged settings save", async () => {
  mount(<ScamDetailsEditor />);
  const input = await screen.findByRole("textbox", {
    name: /Other scam method/,
  });
  expect((input as HTMLInputElement).value).toBe(intake.scammedVia);
  fireEvent.click(screen.getByRole("button", { name: "Save scam details" }));
  await screen.findByText("Scam details saved.");
  expect(savedBody.scammedVia).toBe("  Test Method (unusual)!  ");
  expect(savedBody.reportedLossUsd).toBe("100.00");
});
it("shows save errors and preserves edits for retry", async () => {
  failSave = true;
  mount(<ScamDetailsEditor />);
  const input = await screen.findByRole("textbox", {
    name: /Other scam method/,
  });
  fireEvent.change(input, { target: { value: "Unlisted unusual method" } });
  fireEvent.click(screen.getByRole("button", { name: "Save scam details" }));
  await screen.findByText("Save failed");
  expect((input as HTMLInputElement).value).toBe("Unlisted unusual method");
  expect(screen.queryByText("Scam details saved.")).toBeNull();
});
it("successful edit refreshes thumbnails in all shared consumers", async () => {
  mount(
    <>
      <ScamDetailsEditor />
      <IntakeBadge />
      <ForensicsSummary />
      <RecoveryHistory />
    </>,
  );
  await screen.findByRole("textbox", { name: /Other scam method/ });
  fireEvent.change(screen.getByLabelText("Scam category"), {
    target: { value: "Crypto" },
  });
  fireEvent.change(screen.getByLabelText("Documented scam method"), {
    target: { value: "Bitcoin (BTC)" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save scam details" }));
  await screen.findByText("Scam details saved.");
  await waitFor(() =>
    expect(screen.getAllByRole("img", { name: "bitcoin logo" }).length).toBe(3),
  );
  expect(savedBody.scammedVia).toBe("Crypto: Bitcoin (BTC)");
});
it("shows explicit metrics and real empty history without sample fallback", async () => {
  mount(
    <>
      <ForensicsSummary />
      <RecoveryHistory />
    </>,
  );
  await screen.findByText("75/100");
  await screen.findByText("No documented recovery events yet.");
  expect(screen.getByText("$25.00")).toBeTruthy();
  expect(screen.getByText("$200.00")).toBeTruthy();
  expect(screen.queryByText(/Synthetic demonstration/)).toBeNull();
});
it("failed reads surface errors without fabricated data", async () => {
  failRead = true;
  mount(
    <>
      <ForensicsSummary />
      <RecoveryHistory />
    </>,
  );
  await waitFor(() => expect(screen.getAllByRole("alert").length).toBe(2));
  expect(screen.queryByText("75/100")).toBeNull();
  expect(screen.queryByText("No documented recovery events yet.")).toBeNull();
});
it("missing social intake opens an accessible dialog with the same choices", async () => {
  intake = { scammedVia: null, reportedLossUsd: null };
  mount(<MissingIntakePrompt />);
  await screen.findByRole("dialog", { name: "Complete your scam intake" });
  fireEvent.change(screen.getByLabelText("Scam category"), {
    target: { value: "Giftcard" },
  });
  expect(screen.getByRole("option", { name: "Steam" })).toBeTruthy();
});
