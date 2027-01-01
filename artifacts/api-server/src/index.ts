import app from "./app";
import { logger } from "./lib/logger";
import { purgeExpiredSessions } from "./lib/auth";
import { startForgotPasswordThrottleCleanup } from "./lib/forgot-password-throttle";
import { startLoginThrottleCleanup } from "./lib/login-throttle";
import { startAdminSessionCleanup } from "./lib/admin-sessions";
import { seedDefaultWallets } from "./lib/seed-wallets";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");

  // Clear expired sessions on startup (best-effort).
  // Set SKIP_STARTUP_DB_CLEANUP=1 to prevent startup database cleanup.
  if (process.env["SKIP_STARTUP_DB_CLEANUP"] !== "1") {
    void purgeExpiredSessions().catch((err) => {
      logger.warn({ err }, "purgeExpiredSessions failed (non-fatal)");
    });
  } else {
    logger.info("Skipping startup session cleanup");
  }

  void seedDefaultWallets();

  // Periodically prune throttle buckets to prevent memory growth.
  startForgotPasswordThrottleCleanup();
  startLoginThrottleCleanup();
  startAdminSessionCleanup();
});
