import { randomInt } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, users, userSessions, loginThrottleAttempts, adminActivityLog } from "@workspace/db";
import { hashPassword, verifyPassword, generateSessionToken, PBKDF2_ITERATIONS } from "./passwords";
import { SESSION_DURATION_MS, type SessionMetadata } from "./auth";
import { sendUserEmail } from "./email";

export const OTP_TTL_MS = 10 * 60_000;
export const OTP_RESEND_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 5;
const clearedLock = {
  failedPasswords: 0, securityLockedAt: null, securityOtpHash: null,
  securityOtpSalt: null, securityOtpExpiresAt: null, securityOtpSentAt: null,
  securityOtpAttempts: 0,
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function session(tx: Tx, userId: number, metadata: SessionMetadata) {
  const token = generateSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  await tx.insert(userSessions).values({ userId, token, expiresAt, ...metadata });
  return { token, expiresAt };
}
async function clearFailures(tx: Tx, email: string) {
  await tx.delete(loginThrottleAttempts).where(and(
    eq(loginThrottleAttempts.scope, "account"), eq(loginThrottleAttempts.key, email),
  ));
}

// The user row serializes password attempts, OTP verification, resend and admin
// unlock across instances. A successful recovery and its audit/session commit together.
export async function passwordSignIn(userId: number, password: string, metadata: SessionMetadata) {
  return db.transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) throw new Error("Account unavailable");
    if (user.securityLockedAt) return { kind: "locked" as const, user, justLocked: false };
    if (!await verifyPassword(password, user)) {
      const failures = user.failedPasswords + 1;
      const justLocked = failures >= 3;
      await tx.update(users).set({ failedPasswords: failures,
        securityLockedAt: justLocked ? new Date() : null }).where(eq(users.id, user.id));
      if (justLocked) await tx.insert(adminActivityLog).values({
        eventType: "user_security_locked", description: `Account #${userId} locked after three failed passwords.`,
        metadata: { userId, failureCount: failures },
      });
      return { kind: justLocked ? "locked" as const : "invalid" as const, user, justLocked };
    }
    await tx.update(users).set({ failedPasswords: 0 }).where(eq(users.id, user.id));
    await clearFailures(tx, user.email);
    return { kind: "success" as const, user, session: await session(tx, user.id, metadata), justLocked: false };
  });
}

export async function resendSecurityOtp(email: string): Promise<void> {
  const delivery = await db.transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.email, email)).for("update");
    if (!user?.securityLockedAt) return;
    if (user.securityOtpSentAt && Date.now() - user.securityOtpSentAt.getTime() < OTP_RESEND_MS) return;
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const hash = await hashPassword(code);
    await tx.update(users).set({ securityOtpHash: hash.passwordHash, securityOtpSalt: hash.passwordSalt,
      securityOtpExpiresAt: new Date(Date.now() + OTP_TTL_MS), securityOtpSentAt: new Date(),
      securityOtpAttempts: 0 }).where(eq(users.id, user.id));
    return { email: user.email, code };
  });
  // SMTP is outside the row lock. A failed delivery leaves the account locked;
  // the next resend is available after the same bounded cooldown.
  if (delivery) await sendUserEmail(delivery.email, "Treasury Vault verification code",
    `<p>Your account is security locked. Your verification code is <strong>${delivery.code}</strong>.</p><p>It expires in 10 minutes. If you did not request this, contact support.</p>`);
}

export async function verifySecurityOtp(email: string, code: string, metadata: SessionMetadata) {
  return db.transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.email, email)).for("update");
    if (!user?.securityLockedAt || !user.securityOtpExpiresAt ||
      user.securityOtpExpiresAt.getTime() <= Date.now() || user.securityOtpAttempts >= OTP_MAX_ATTEMPTS) return null;
    const valid = /^\d{6}$/.test(code) && await verifyPassword(code, {
      passwordHash: user.securityOtpHash, passwordSalt: user.securityOtpSalt, passwordIterations: PBKDF2_ITERATIONS,
    });
    if (!valid) {
      await tx.update(users).set({ securityOtpAttempts: user.securityOtpAttempts + 1 }).where(eq(users.id, user.id));
      return null;
    }
    await tx.update(users).set(clearedLock).where(eq(users.id, user.id));
    await clearFailures(tx, email);
    await tx.insert(adminActivityLog).values({ eventType: "user_login_unlocked",
      description: `Account #${user.id} unlocked using email OTP.`, metadata: { userId: user.id, method: "email_otp", lockedAt: user.securityLockedAt.toISOString() } });
    return { user, session: await session(tx, user.id, metadata) };
  });
}

export async function adminUnlock(userId: number, actor: string) {
  return db.transaction(async tx => {
    const [user] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!user) return false;
    await tx.update(users).set(clearedLock).where(eq(users.id, userId));
    await clearFailures(tx, user.email.trim().toLowerCase());
    await tx.insert(adminActivityLog).values({ eventType: "user_login_unlocked",
      description: `Admin ${actor} cleared sign-in lock for account #${userId}.`, metadata: { userId, method: "admin", actor, lockedAt: user.securityLockedAt?.toISOString() ?? null } });
    return true;
  });
}
