import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useTransactions } from "../use-transactions";
const { cancel } = vi.hoisted(() => ({ cancel: vi.fn() }));
vi.mock("@/lib/api", () => ({ authApi: { cancelPendingTransaction: cancel } }));
beforeEach(() => {
  cancel.mockReset();
  localStorage.setItem("cryptovault_transactions", JSON.stringify([{ id: "txn-test", type: "Send", asset: "BTC", amount: "1", date: "today", status: "Processing", statusType: "processing", address: "test" }]));
});
afterEach(() => { cleanup(); localStorage.clear(); });
it("keeps the transaction until the server confirms cancellation", async () => {
  let confirm!: () => void;
  cancel.mockImplementation(() => new Promise<void>(resolve => { confirm = resolve; }));
  const { result } = renderHook(() => useTransactions());
  let pending!: Promise<void>;
  act(() => { pending = result.current.cancelTransaction("txn-test", "session"); });
  expect(result.current.transactions.some(t => t.id === "txn-test")).toBe(true);
  expect(cancel).toHaveBeenCalledWith("session", "txn-test");
  await act(async () => { confirm(); await pending; });
  expect(result.current.transactions.some(t => t.id === "txn-test")).toBe(false);
});
it("retains the transaction when cancellation fails", async () => {
  cancel.mockRejectedValue(new Error("No longer pending"));
  const { result } = renderHook(() => useTransactions());
  await act(async () => { await expect(result.current.cancelTransaction("txn-test", "session")).rejects.toThrow("No longer pending"); });
  expect(result.current.transactions.some(t => t.id === "txn-test")).toBe(true);
});
