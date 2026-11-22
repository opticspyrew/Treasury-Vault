// No database connection or SMTP configuration is read by these isolated tests.
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../src/lib/passwords.ts";
const table = (name: string, fields: string[] = []) => Object.assign({ name }, Object.fromEntries(fields.map(f => [f, f])));
const users = table("users", ["id", "email"]), userSessions = table("sessions"), loginThrottleAttempts = table("throttle", ["scope", "key"]), adminActivityLog = table("audit");
let state: any, messages: string[], failAudit = false, delivered = true;
let queue: Promise<any> = Promise.resolve();
const tx = {
  select: () => ({ from: () => ({ where: (p: any) => ({ for: async () => state.users.filter(p).map((r: any) => ({ ...r })) }) }) }),
  update: () => ({ set: (v: any) => ({ where: async (p: any) => { for (const row of state.users.filter(p)) Object.assign(row, v); } }) }),
  insert: (t: any) => ({ values: async (v: any) => { if (t.name === "audit" && failAudit) throw new Error("audit unavailable"); state[t.name].push(v); } }),
  delete: (t: any) => ({ where: async (p: any) => { state[t.name] = state[t.name].filter((r: any) => !p(r)); } }),
};
mock.module("@workspace/db", { namedExports: { users, userSessions, loginThrottleAttempts, adminActivityLog, db: {
  transaction: (fn: any) => { const work = queue.then(async () => { const previous = structuredClone(state); try { return await fn(tx); } catch (err) { state = previous; throw err; } }); queue = work.catch(() => {}); return work; },
} } });
mock.module("drizzle-orm", { namedExports: { eq: (k: any, v: any) => (r: any) => r[k] === v, and: (...ps: any[]) => (r: any) => ps.every(p => p(r)) } });
mock.module("../src/lib/auth.ts", { namedExports: { SESSION_DURATION_MS: 86_400_000 } });
mock.module("../src/lib/email.ts", { namedExports: { sendUserEmail: async (_e: string, _s: string, html: string) => { messages.push(html); return delivered; } } });
const { passwordSignIn, resendSecurityOtp, verifySecurityOtp, adminUnlock } = await import("../src/lib/security-lock.ts");
const email = "security@example.test", password = "Safe-original-password", verifier = await hashPassword(password);
const otp = () => messages.at(-1)!.match(/<strong>(\d{6})<\/strong>/)![1];
async function lock() { for (let i = 0; i < 3; i++) await passwordSignIn(1, "incorrect", {}); }
beforeEach(() => { state = { users: [{ id: 1, email, ...verifier, failedPasswords: 0, securityLockedAt: null, securityOtpAttempts: 0 }], sessions: [], audit: [], throttle: [{ scope: "ip", key: "127.0.0.1" }, { scope: "account", key: email }] }; messages = []; failAudit = false; delivered = true; });
test("third failed password persists lock; correct password cannot sign in", async () => {
  await lock(); assert.ok(state.users[0].securityLockedAt); assert.equal(state.audit.length, 1);
  const r = await passwordSignIn(1, password, {}); assert.equal(r.kind, "locked"); assert.equal(r.justLocked, false); assert.equal(state.sessions.length, 0);
});
test("successful password resets consecutive failures and preserves IP protection", async () => {
  await passwordSignIn(1, "incorrect", {}); assert.equal((await passwordSignIn(1, password, {})).kind, "success");
  assert.equal(state.users[0].failedPasswords, 0); assert.equal(state.throttle.length, 1); assert.equal(state.throttle[0].scope, "ip");
});
test("OTP is six digits, hashed, cooldown bounded, single use and session creating", async () => {
  await lock(); await resendSecurityOtp(email); const code = otp(); assert.match(code, /^\d{6}$/); assert.notEqual(state.users[0].securityOtpHash, code);
  await resendSecurityOtp(email); assert.equal(messages.length, 1);
  assert.ok((await verifySecurityOtp(email, code, {}))?.session.token); assert.equal(state.sessions.length, 1);
  assert.equal(state.users[0].securityLockedAt, null); assert.equal(state.users[0].securityOtpHash, null);
  assert.equal(state.audit.at(-1).metadata.method, "email_otp"); assert.equal(await verifySecurityOtp(email, code, {}), null);
});
test("five incorrect attempts exhaust code, rejecting even the correct code", async () => {
  await lock(); await resendSecurityOtp(email); const code = otp(), wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) assert.equal(await verifySecurityOtp(email, wrong, {}), null);
  assert.equal(await verifySecurityOtp(email, code, {}), null); assert.equal(state.sessions.length, 0); assert.ok(state.users[0].securityLockedAt);
});
test("expired code fails; resend replaces verifier and renews attempt budget", async () => {
  await lock(); await resendSecurityOtp(email); const oldHash = state.users[0].securityOtpHash;
  state.users[0].securityOtpExpiresAt = new Date(0); assert.equal(await verifySecurityOtp(email, otp(), {}), null);
  state.users[0].securityOtpSentAt = new Date(0); state.users[0].securityOtpAttempts = 5; await resendSecurityOtp(email);
  assert.equal(messages.length, 2); assert.notEqual(state.users[0].securityOtpHash, oldHash); assert.equal(state.users[0].securityOtpAttempts, 0);
  assert.ok(await verifySecurityOtp(email, otp(), {}));
});
test("concurrent verification grants only one session", async () => {
  await lock(); await resendSecurityOtp(email); const code = otp();
  const results = await Promise.all([verifySecurityOtp(email, code, {}), verifySecurityOtp(email, code, {})]);
  assert.equal(results.filter(Boolean).length, 1); assert.equal(state.sessions.length, 1);
});
test("admin unlock invalidates OTP, audits actor and retains IP throttle", async () => {
  await lock(); await resendSecurityOtp(email); const code = otp(); assert.equal(await adminUnlock(1, "support-admin"), true);
  assert.equal(await verifySecurityOtp(email, code, {}), null); assert.equal(state.audit.at(-1).metadata.actor, "support-admin");
  assert.equal(state.audit.at(-1).metadata.method, "admin"); assert.equal(state.throttle.length, 1); assert.equal(state.throttle[0].scope, "ip");
  assert.equal((await passwordSignIn(1, password, {})).kind, "success");
});
test("audit failure rolls back unlock and session", async () => {
  await lock(); await resendSecurityOtp(email); const code = otp(); failAudit = true; await assert.rejects(verifySecurityOtp(email, code, {}));
  assert.ok(state.users[0].securityLockedAt); assert.equal(state.sessions.length, 0);
});
test("unknown account and failed email delivery never unlock", async () => {
  await resendSecurityOtp("unknown@example.test"); assert.equal(messages.length, 0); assert.equal(await verifySecurityOtp("unknown@example.test", "123456", {}), null);
  await lock(); delivered = false; await resendSecurityOtp(email); assert.ok(state.users[0].securityLockedAt); assert.equal(state.sessions.length, 0);
});
