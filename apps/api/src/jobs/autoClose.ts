// Only an active resident can confirm a resolution; unlinked cases wait for the manager.
import { CaseRecord, User } from "../models.js";

export const AUTO_CLOSE_DAYS = 3;

export async function autoCloseResolved(now = new Date()) {
  const cutoff = new Date(now.getTime() - AUTO_CLOSE_DAYS * 86_400_000);
  const eligible = CaseRecord.aggregate([
    { $match: { status: "resolved", mergedIntoId: null, resolvedAt: { $ne: null, $lt: cutoff } } },
    { $lookup: { from: User.collection.name, localField: "requesterId", foreignField: "_id", as: "requester" } },
    { $match: { "requester.role": "requester", "requester.active": true,
      $expr: { $eq: ["$organizationId", { $arrayElemAt: ["$requester.organizationId", 0] }] } } },
    { $project: { requesterId: 1, resolvedAt: 1 } }
  ]).cursor({ batchSize: 100 });
  let modifiedCount = 0;
  let batch: Array<{ _id: string; requesterId: string; resolvedAt: Date }> = [];
  async function flush() {
    if (!batch.length) return;
    const current = batch;
    batch = [];
    const result = await CaseRecord.updateMany(
      { status: "resolved", mergedIntoId: null, $or: current.map(({ _id, requesterId, resolvedAt }) => ({ _id, requesterId, resolvedAt })) },
      {
        $set: { status: "closed", closedAt: now },
        $inc: { __v: 1 },
        $push: { events: { type: "auto_closed", label: `Tự đóng sau ${AUTO_CLOSE_DAYS} ngày không có phản hồi`, actorName: "Hệ thống", createdAt: now } }
      }
    );
    modifiedCount += result.modifiedCount;
  }
  for await (const record of eligible) {
    batch.push({ _id: record._id, requesterId: record.requesterId, resolvedAt: record.resolvedAt });
    if (batch.length === 100) await flush();
  }
  await flush();
  return modifiedCount;
}
