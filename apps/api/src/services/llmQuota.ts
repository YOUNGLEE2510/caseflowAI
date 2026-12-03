// Cost guard for language-model calls: a per-minute limit per user and a daily limit per organisation.
import { config } from "../config.js";
import { AiUsage } from "../models.js";

async function take(key: string, limit: number, keepMs: number) {
  try {
    await AiUsage.updateOne({ key }, { $setOnInsert: { count: 0, expiresAt: new Date(Date.now() + keepMs) } }, { upsert: true });
  } catch (error) {
    // Two requests created the same counter at once; it exists now.
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  return Boolean(await AiUsage.findOneAndUpdate({ key, count: { $lt: limit } }, { $inc: { count: 1 } }).lean());
}

/** Reserves one call. A caller over either limit gets false and should use the local result. */
export async function reserveLlmCall(organizationId: string, userId: string, now = new Date()) {
  const minute = now.toISOString().slice(0, 16);
  // Vietnam calendar day, so the daily allowance resets at local midnight.
  const day = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  if (!await take(`user:${userId}:${minute}`, config.LLM_USER_LIMIT_PER_MINUTE, 10 * 60_000)) return false;
  return take(`org:${organizationId}:${day}`, config.LLM_DAILY_LIMIT_PER_ORG, 48 * 3_600_000);
}
