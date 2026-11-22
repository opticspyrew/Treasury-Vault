import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import {
  parseLoss,
  recoveryEntry,
  forensicsMetrics,
} from "../src/lib/forensics.ts";
const table = (name: string, fields: string[]) =>
  Object.assign({ name }, Object.fromEntries(fields.map((f) => [f, f])));
const users = table("users", ["id"]),
  audit = table("audit", ["id", "metadata", "eventType"]);
let records: any[],
  people: any[],
  failAudit = false;
const select = () => ({
  from: () => ({
    where: (p: any) => {
      const rows = records.filter(p).sort((a, b) => b.id - a.id);
      const result = Promise.resolve(rows) as any;
      result.orderBy = () => ({ limit: async (n: number) => rows.slice(0, n) });
      return result;
    },
  }),
});
const tx = {
  update: () => ({
    set: (v: any) => ({
      where: async (p: any) => {
        people.filter(p).forEach((u) => Object.assign(u, v));
      },
    }),
  }),
  insert: () => ({
    values: async (v: any) => {
      if (failAudit) throw Error("audit failure");
      records.push(v);
    },
  }),
};
mock.module("@workspace/db", {
  namedExports: {
    users,
    adminActivityLog: audit,
    db: {
      select,
      transaction: async (fn: any) => {
        const previous = structuredClone({ people, records });
        try {
          return await fn(tx);
        } catch (e) {
          people = previous.people;
          records = previous.records;
          throw e;
        }
      },
    },
  },
});
mock.module("drizzle-orm", {
  namedExports: {
    eq: (k: any, v: any) => (r: any) => r[k] === v,
    lt: (k: any, v: any) => (r: any) => r[k] < v,
    and:
      (...ps: any[]) =>
      (r: any) =>
        ps.filter(Boolean).every((p) => p(r)),
    desc: () => {},
    sql: (_s: any, _field: any, id: any) => (r: any) =>
      String(r.metadata?.userId) === id,
  },
});
mock.module("../src/lib/auth.ts", {
  namedExports: {
    extractBearerToken: (req: any) => req.headers.authorization,
    findUserBySessionToken: async (token: string) =>
      people.find((u) => String(u.id) === token),
  },
});
const { default: router } = await import("../src/routes/forensics.ts");
async function request(
  path: string,
  token?: string,
  body?: any,
  query: any = {},
) {
  let status = 200,
    data: any,
    passed = false;
  const req = { headers: { authorization: token }, body, query };
  const res: any = {
    locals: {},
    status: (s: number) => {
      status = s;
      return res;
    },
    json: (v: any) => {
      data = v;
    },
  };
  await router.stack[0].handle(req, res, () => {
    passed = true;
  });
  if (passed) {
    const route = router.stack.find(
      (l: any) =>
        l.route?.path === path && l.route.methods[body ? "patch" : "get"],
    );
    await route!.route.stack[0].handle(req, res);
  }
  return { status, data };
}
const evidence = {
  kind: "settlement",
  reference: "receipt-1",
  verifiedBy: "reviewer-1",
  verifiedAt: "2026-11-12T00:00:00Z",
};
const row = (id: number, userId = 1, extra: any = {}) => ({
  id,
  eventType: "recovery_documented",
  metadata: { userId, recoveryAmountUsd: "25.00", ...extra },
  createdAt: new Date(),
});
beforeEach(() => {
  people = [
    { id: 1, reportedLossUsd: "100.00", scammedVia: "Odd label" },
    { id: 2, reportedLossUsd: null, scammedVia: null },
  ];
  records = [];
  failAudit = false;
});
test("strict decimal amounts preserve unknown and zero", () => {
  assert.equal(parseLoss(null), null);
  assert.equal(parseLoss(0), "0.00");
  assert.equal(parseLoss("1000000.00"), "1000000.00");
  for (const bad of [
    -1,
    Infinity,
    NaN,
    true,
    {},
    "1e2",
    "1.001",
    " ",
    "1000000.01",
    "1.2.3",
  ])
    assert.throws(() => parseLoss(bad));
});
test("recovery requires valid explicit amounts and complete evidence; snapshots excluded", () => {
  assert.equal(
    recoveryEntry({ ...row(1), eventType: "user_balance_updated" }),
    null,
  );
  for (const amount of [undefined, null, "", "-1", "NaN", 0, "1.001"])
    assert.equal(recoveryEntry(row(1, 1, { recoveryAmountUsd: amount })), null);
  assert.equal(
    recoveryEntry(row(1, 1, { verification: "verified" }))!.verified,
    false,
  );
  assert.equal(
    recoveryEntry(row(1, 1, { verification: "verified", evidence }))!.verified,
    true,
  );
  assert.equal(
    recoveryEntry(
      row(1, 1, {
        verification: "verified",
        evidence: { ...evidence, reference: "" },
      }),
    )!.verified,
    false,
  );
});
test("metrics define unknown, zero, clamping and exclude unverified amounts", () => {
  assert.equal(forensicsMetrics(null, 0, 0).riskScore, null);
  assert.equal(forensicsMetrics("0.00", 0, 0).riskScore, 0);
  assert.equal(forensicsMetrics("100.00", 2500, 10000).riskScore, 75);
  assert.equal(forensicsMetrics("100.00", 15000, 0).remainingAtRiskUsd, 0);
});
test("all endpoints require authenticated session", async () => {
  for (const path of ["/intake", "/recovery-history", "/forensics-metrics"]) {
    assert.equal((await request(path)).status, 401);
    assert.equal((await request(path, "bad")).status, 401);
  }
});
test("history and metrics are scoped to two distinct users, snapshots never sum", async () => {
  records = [
    row(1, 1, { verification: "verified", evidence }),
    row(2, 2),
    row(3),
    { ...row(4), eventType: "user_balance_updated" },
    { ...row(5), eventType: "user_balance_updated" },
  ];
  assert.deepEqual(
    (await request("/recovery-history", "1")).data.items.map((r: any) => r.id),
    [3, 1],
  );
  assert.deepEqual(
    (await request("/recovery-history", "2")).data.items.map((r: any) => r.id),
    [2],
  );
  const m = (await request("/forensics-metrics", "1")).data;
  assert.equal(m.verifiedRecoveryUsd, 25);
  assert.equal(m.unverifiedAdministrativeUsd, 25);
  assert.equal(m.remainingAtRiskUsd, 75);
});
test("pagination skips more than a batch of malformed rows and returns stable cursors", async () => {
  records = [
    row(1),
    row(2),
    ...Array.from({ length: 205 }, (_, i) =>
      row(i + 3, 1, { recoveryAmountUsd: "broken" }),
    ),
    row(208),
  ];
  const first = (
    await request("/recovery-history", "1", undefined, { limit: "1" })
  ).data;
  assert.equal(first.items[0].id, 208);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextCursor, 208);
  const second = (
    await request("/recovery-history", "1", undefined, {
      limit: "1",
      before: "208",
    })
  ).data;
  assert.equal(second.items[0].id, 2);
  assert.equal(second.nextCursor, 2);
  const last = (
    await request("/recovery-history", "1", undefined, { before: "2" })
  ).data;
  assert.equal(last.items[0].id, 1);
  assert.equal(last.nextCursor, null);
  assert.equal(last.hasMore, false);
});
test("pagination and account identifiers are rejected", async () => {
  for (const query of [
    { limit: "0" },
    { limit: "101" },
    { limit: ["1"] },
    { before: "1.2" },
    { before: "9007199254740992" },
    { userId: "2" },
  ])
    assert.equal(
      (await request("/recovery-history", "1", undefined, query)).status,
      400,
    );
  assert.equal(
    (await request("/forensics-metrics", "1", undefined, { userId: "2" }))
      .status,
    400,
  );
  assert.equal(
    (await request("/intake", "1", { userId: 2, scammedVia: "BTC" })).status,
    400,
  );
});
test("intake preserves unusual labels and zero without changing other users or balances", async () => {
  people[0].balanceBtc = 3;
  const label = "  Strange label!?  ";
  assert.equal(
    (await request("/intake", "1", { scammedVia: label, reportedLossUsd: 0 }))
      .status,
    200,
  );
  assert.equal(people[0].scammedVia, label);
  assert.equal(people[0].reportedLossUsd, "0.00");
  assert.equal(people[0].balanceBtc, 3);
  assert.equal(people[1].scammedVia, null);
  assert.equal(records[0].metadata.userId, 1);
});
test("audit failure rolls back intake and does not report success", async () => {
  failAudit = true;
  assert.equal(
    (await request("/intake", "1", { scammedVia: "BTC", reportedLossUsd: 40 }))
      .status,
    500,
  );
  assert.equal(people[0].scammedVia, "Odd label");
  assert.equal(people[0].reportedLossUsd, "100.00");
  assert.equal(records.length, 0);
});

test("malformed-only history is empty without false hasMore", async () => {
  records = Array.from({ length: 205 }, (_, i) =>
    row(i + 1, 1, { recoveryAmountUsd: "broken" }),
  );
  const result = (await request("/recovery-history", "1")).data;
  assert.deepEqual(result, { items: [], hasMore: false, nextCursor: null });
});
test("invalid intake amounts and query account IDs leave intake untouched", async () => {
  for (const loss of [-1, true, "1.001", "1000001"])
    assert.equal(
      (
        await request("/intake", "1", {
          scammedVia: "BTC",
          reportedLossUsd: loss,
        })
      ).status,
      400,
    );
  assert.equal(
    (await request("/intake", "1", undefined, { userId: "2" })).status,
    400,
  );
  assert.equal(people[0].reportedLossUsd, "100.00");
  assert.equal(records.length, 0);
});
