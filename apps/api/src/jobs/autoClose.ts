// A resolved case waits for the resident to confirm; after three days without an answer it closes itself.
import { CaseRecord } from "../models.js";

export const AUTO_CLOSE_DAYS = 3;

export async function autoCloseResolved(now = new Date()) {
  const result = await CaseRecord.updateMany(
    { status: "resolved", mergedIntoId: null, resolvedAt: { $ne: null, $lt: new Date(now.getTime() - AUTO_CLOSE_DAYS * 86_400_000) } },
    {
      $set: { status: "closed", closedAt: now },
      // Bumping the version makes an edit opened before this moment reload instead of overwriting it.
      $inc: { __v: 1 },
      $push: { events: { type: "auto_closed", label: `Tự đóng sau ${AUTO_CLOSE_DAYS} ngày không có phản hồi`, actorName: "Hệ thống", createdAt: now } }
    }
  );
  return result.modifiedCount;
}
