// Opt-in real PostgreSQL coverage. Must point to an already migrated disposable
// local database; never inherits the application's DATABASE_URL.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../src/lib/passwords.ts";

test("persistent locks and concurrent single-use recovery in PostgreSQL", {
  skip: !process.env.TEST_DATABASE_URL && "TEST_DATABASE_URL is required; application database is never used",
}, async () => {
  await import("./isolated-database.mjs");
  const { db, users, adminActivityLog, pool } = await import("@workspace/db");
  const { eq, sql } = await import("drizzle-orm");
  const { passwordSignIn, verifySecurityOtp, adminUnlock } = await import("../src/lib/security-lock.ts");
  let userId: number | undefined;
  try {
    const password = "Integration-password-923!";
    const email = `security-${crypto.randomUUID()}@example.test`;
    const [user] = await db.insert(users).values({ name: "Security integration test", email, ...await hashPassword(password) }).returning();
    userId = user.id;
    await Promise.all(Array.from({ length: 3 }, () => passwordSignIn(user.id, "incorrect", {})));
    const [locked] = await db.select().from(users).where(eq(users.id, user.id));
    assert.ok(locked.securityLockedAt);
    assert.equal((await passwordSignIn(user.id, password, {})).kind, "locked");
    const otp = await hashPassword("482961");
    await db.update(users).set({ securityOtpHash: otp.passwordHash, securityOtpSalt: otp.passwordSalt,
      securityOtpExpiresAt: new Date(Date.now() + 60_000), securityOtpAttempts: 0 }).where(eq(users.id, user.id));
    const recovered = await Promise.all([verifySecurityOtp(email, "482961", {}), verifySecurityOtp(email, "482961", {})]);
    assert.equal(recovered.filter(Boolean).length, 1);
    const [unlocked] = await db.select().from(users).where(eq(users.id, user.id));
    assert.equal(unlocked.securityLockedAt, null);
    for (let i = 0; i < 3; i++) await passwordSignIn(user.id, "incorrect", {});
    await adminUnlock(user.id, "integration-admin");
    assert.equal((await passwordSignIn(user.id, password, {})).kind, "success");
  } finally {
    if (userId !== undefined) {
      await db.delete(adminActivityLog).where(sql`${adminActivityLog.metadata}->>'userId' = ${String(userId)}`);
      await db.delete(users).where(eq(users.id, userId));
    }
    await pool.end();
  }
});
