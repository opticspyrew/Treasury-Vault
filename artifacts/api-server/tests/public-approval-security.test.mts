import { test, mock } from "node:test";
import assert from "node:assert/strict";
// Exercise the real approval route with isolated storage and authenticated identities.
const table = (name: string, fields: string[]) => Object.assign({ name }, Object.fromEntries(fields.map(f => [f, f])));
const clients = table("clients", ["id", "email"]), requests = table("requests", ["txnId", "status", "clientId"]);
const rows: Record<string, any[]> = { clients: [{ id: 1, email: "owner@example.test" }], requests: [
  { clientId: 1, txnId: "owned", status: "pending" }, { clientId: 2, txnId: "foreign", status: "approved" },
] };
mock.module("@workspace/db", { namedExports: {
  adminClients: clients, adminServiceRequests: requests, adminActivityLog: {}, cryptoWalletConfigs: {}, coinSectionOrders: {}, users: {}, kycSubmissions: {},
  db: { select: () => ({ from: (t: any) => ({ where: async (p: any) => rows[t.name].filter(p) }) }) },
} });
mock.module("drizzle-orm", { namedExports: {
  and: (...ps: any[]) => (r: any) => ps.every(p => p(r)), eq: (k: any, v: any) => (r: any) => r[k] === v,
  inArray: (k: any, vs: any[]) => (r: any) => vs.includes(r[k]), asc: () => {}, desc: () => {},
} });
mock.module("../src/lib/auth.ts", { namedExports: {
  extractBearerToken: (req: any) => req.headers.authorization,
  findUserBySessionToken: async (token: string) => token === "valid" ? { id: 1, email: "owner@example.test" } : null,
} });
mock.module("../src/lib/email.ts", { namedExports: { sendAdminEmail: () => {}, newClientEmail: () => {}, newServiceRequestEmail: () => {}, newKycSubmissionEmail: () => {} } });
mock.module("../src/lib/objectStorage.ts", { namedExports: { ObjectStorageService: class {} } });
const { default: router } = await import("../src/routes/public.ts");
const handler = router.stack.find((layer: any) => layer.route?.path === "/tx-approvals")!.route.stack[0].handle;
async function query(token?: string) {
  let status = 200, body: any;
  const res = { status: (s: number) => { status = s; return res; }, json: (v: any) => { body = v; } };
  await handler({ headers: { authorization: token }, query: { txnIds: "owned,foreign" } }, res);
  return { status, body };
}
test("anonymous and invalid sessions cannot query approval status", async () => {
  assert.equal((await query()).status, 401); assert.equal((await query("invalid")).status, 401);
});
test("approval status query excludes another client's transaction", async () => {
  const result = await query("valid"); assert.equal(result.status, 200);
  assert.deepEqual(result.body.approvals.map((r: any) => r.txnId), ["owned"]);
});

test("default withdrawal type cannot bypass the authenticated KYC gate", async () => {
  const submit = router.stack.find((layer: any) => layer.route?.path === "/request")!.route.stack.at(-1).handle;
  let status = 200;
  const res = { status: (s: number) => { status = s; return res; }, json: () => {} };
  await submit({ headers: {}, body: { email: "owner@example.test" } }, res);
  assert.equal(status, 401);
});
