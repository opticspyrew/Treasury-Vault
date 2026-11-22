import { test, mock } from "node:test";
import assert from "node:assert/strict";
let inserted: any;
mock.module("@workspace/db", {
  namedExports: {
    users: {},
    userSessions: {},
    passwordResetTokens: {},
    adminClients: {},
    adminServiceRequests: {},
    adminActivityLog: {},
    db: {
      insert: () => ({
        values: (v: any) => ({
          returning: async () => {
            inserted = v;
            return [{ id: 1, ...v }];
          },
        }),
      }),
    },
  },
});
mock.module("../src/lib/auth.ts", {
  namedExports: {
    generateResetToken: () => "",
    createSession: async () => ({
      token: "isolated-session",
      expiresAt: new Date(),
    }),
    deleteAllUserSessions: () => {},
    deleteSessionByToken: () => {},
    extractBearerToken: () => null,
    findSessionWithUser: () => null,
    findUserByEmail: async () => null,
    findUserBySessionToken: () => null,
    hasSeenSessionMetadata: () => false,
    normalizeEmail: (s: string) => s.trim().toLowerCase(),
    publicUser: (u: any) => ({ id: u.id, email: u.email, name: u.name }),
  },
});
mock.module("../src/lib/security-lock.ts", {
  namedExports: {
    passwordSignIn: () => {},
    resendSecurityOtp: () => {},
    verifySecurityOtp: () => {},
  },
});
mock.module("../src/lib/login-throttle.ts", {
  namedExports: { checkLoginThrottle: () => {}, recordLoginFailure: () => {} },
});
mock.module("../src/lib/forgot-password-throttle.ts", {
  namedExports: {
    checkForgotPasswordThrottle: () => {},
    getClientIp: () => "127.0.0.1",
  },
});
mock.module("../src/lib/passwords.ts", {
  namedExports: {
    generateResetToken: () => "",
    hashResetToken: () => "",
    verifyPassword: () => true,
    hashPassword: async () => ({
      passwordHash: "isolated",
      passwordSalt: "isolated",
      passwordIterations: 1,
    }),
  },
});
mock.module("../src/lib/email.ts", {
  namedExports: {
    accountLockedAdminEmail: () => {},
    newSignInEmail: () => {},
    passwordChangedEmail: () => {},
    passwordResetEmail: () => {},
    sendAdminEmail: () => {},
    sendUserEmail: () => {},
  },
});
const { default: router } = await import("../src/routes/auth.ts");
const handler = router.stack.find((l: any) => l.route?.path === "/signup")!
  .route.stack[0].handle;
async function signup(extra: any) {
  inserted = undefined;
  let status = 200;
  const res: any = {
    status: (s: number) => {
      status = s;
      return res;
    },
    json: () => {},
  };
  await handler(
    {
      body: {
        name: "Isolated Test",
        email: "user@example.test",
        password: "Password123!",
        ...extra,
      },
      headers: {},
    },
    res,
  );
  return status;
}
test("explicit reported loss is stored separately and wallet starts at zero", async () => {
  assert.equal(
    await signup({
      reportedLossUsd: "250.50",
      scammedVia: "Crypto: Bitcoin (BTC)",
    }),
    201,
  );
  assert.equal(inserted.reportedLossUsd, "250.50");
  assert.equal(inserted.balanceBtc, 0);
});
test("legacy starting-balance field is a loss alias and never funds a wallet", async () => {
  assert.equal(await signup({ initialBalanceUsd: 25000 }), 201);
  assert.equal(inserted.reportedLossUsd, "25000.00");
  assert.equal(inserted.balanceBtc, 0);
});
test("unknown loss stays null; explicit zero stays zero; explicit field takes precedence", async () => {
  await signup({});
  assert.equal(inserted.reportedLossUsd, null);
  await signup({ reportedLossUsd: 0, initialBalanceUsd: 500 });
  assert.equal(inserted.reportedLossUsd, "0.00");
  assert.equal(inserted.balanceBtc, 0);
});
test("bad amounts are rejected before any insert", async () => {
  for (const reportedLossUsd of ["1.001", -1, true, "1e4", "1000001"]) {
    assert.equal(await signup({ reportedLossUsd }), 400);
    assert.equal(inserted, undefined);
  }
});
