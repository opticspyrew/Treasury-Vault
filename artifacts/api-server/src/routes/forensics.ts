import { Router } from "express";
import { db, users, adminActivityLog } from "@workspace/db";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import { extractBearerToken, findUserBySessionToken } from "../lib/auth";
import { parseLoss, recoveryEntry, forensicsMetrics } from "../lib/forensics";
const router = Router();
router.use(async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    const user = token ? await findUserBySessionToken(token) : null;
    if (!user) {
      res.status(401).json({ error: "Not authenticated." });
      return;
    }
    res.locals.forensicsUser = user;
    next();
  } catch {
    res.status(500).json({ error: "Could not authenticate request." });
  }
});
router.get("/intake", (req, res) => {
  if (Object.keys(req.query).length) {
    res.status(400).json({ error: "Account parameters are not accepted." });
    return;
  }
  const u = res.locals.forensicsUser;
  res.json({ scammedVia: u.scammedVia, reportedLossUsd: u.reportedLossUsd });
});
router.patch("/intake", async (req, res) => {
  if (Object.keys(req.query).length) {
    res.status(400).json({ error: "Account parameters are not accepted." });
    return;
  }
  const body = req.body;
  if (
    !body ||
    typeof body !== "object" ||
    !Object.hasOwn(body, "reportedLossUsd") ||
    Object.keys(body).some(
      (k) => !["scammedVia", "reportedLossUsd"].includes(k),
    ) ||
    typeof body.scammedVia !== "string" ||
    body.scammedVia.length > 120 ||
    !body.scammedVia.trim()
  ) {
    res
      .status(400)
      .json({ error: "Provide only a scam method and reported loss." });
    return;
  }
  let loss: string | null;
  try {
    loss = parseLoss(body.reportedLossUsd);
  } catch (e) {
    res.status(400).json({ error: (e as Error).message });
    return;
  }
  try {
    const id = res.locals.forensicsUser.id;
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({
          scammedVia: body.scammedVia,
          reportedLossUsd: loss,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id));
      await tx
        .insert(adminActivityLog)
        .values({
          eventType: "user_intake_updated",
          description: "Client updated documented scam details",
          metadata: {
            userId: id,
            scammedVia: body.scammedVia,
            reportedLossUsd: loss,
          },
        });
    });
    res.json({ scammedVia: body.scammedVia, reportedLossUsd: loss });
  } catch {
    res.status(500).json({ error: "Could not save scam details." });
  }
});
router.get("/recovery-history", async (req, res) => {
  const { before, limit = "20" } = req.query;
  if (
    Object.keys(req.query).some((k) => !["before", "limit"].includes(k)) ||
    typeof limit !== "string" ||
    !/^[1-9]\d*$/.test(limit) ||
    Number(limit) > 100 ||
    (before !== undefined &&
      (typeof before !== "string" ||
        !/^[1-9]\d*$/.test(before) ||
        !Number.isSafeInteger(Number(before))))
  ) {
    res.status(400).json({ error: "Invalid pagination." });
    return;
  }
  try {
    const entries: NonNullable<ReturnType<typeof recoveryEntry>>[] = [];
    let cursor = before === undefined ? undefined : Number(before);
    while (entries.length <= Number(limit)) {
      const rows = await db
        .select()
        .from(adminActivityLog)
        .where(
          and(
            sql`${adminActivityLog.metadata}->>'userId' = ${String(res.locals.forensicsUser.id)}`,
            cursor === undefined ? undefined : lt(adminActivityLog.id, cursor),
            eq(adminActivityLog.eventType, "recovery_documented"),
          ),
        )
        .orderBy(desc(adminActivityLog.id))
        .limit(100);
      for (const row of rows) {
        const entry = recoveryEntry(row);
        if (entry) entries.push(entry);
        if (entries.length > Number(limit)) break;
      }
      if (entries.length > Number(limit) || rows.length < 100) break;
      cursor = rows[rows.length - 1].id;
    }
    const hasMore = entries.length > Number(limit);
    const items = entries.slice(0, Number(limit));
    res.json({
      items,
      hasMore,
      nextCursor: hasMore ? items[items.length - 1].id : null,
    });
  } catch {
    res.status(500).json({ error: "Could not load recovery history." });
  }
});
router.get("/forensics-metrics", async (req, res) => {
  if (Object.keys(req.query).length) {
    res.status(400).json({ error: "Account parameters are not accepted." });
    return;
  }
  try {
    const u = res.locals.forensicsUser;
    const rows = await db
      .select()
      .from(adminActivityLog)
      .where(
        and(
          sql`${adminActivityLog.metadata}->>'userId' = ${String(u.id)}`,
          eq(adminActivityLog.eventType, "recovery_documented"),
        ),
      );
    let verified = 0,
      unverified = 0;
    for (const row of rows) {
      const e = recoveryEntry(row);
      if (e) {
        if (e.verified) verified += Math.round(e.amountUsd * 100);
        else unverified += Math.round(e.amountUsd * 100);
      }
    }
    res.json(forensicsMetrics(u.reportedLossUsd, verified, unverified));
  } catch {
    res.status(500).json({ error: "Could not load forensics metrics." });
  }
});
export default router;
