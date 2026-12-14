import type { Request } from "express";
import { config } from "../config.js";
import { AuditLog, Notification, CaseRecord } from "../models.js";
import type { UserRole } from "../models.js";
import { queuePush } from "./push.js";

/* ── Audit Log Helper ── */

interface AuditEntry {
  organizationId: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  resource: string;
  resourceId?: string;
  changes?: Record<string, unknown>;
}

export async function logAudit(entry: AuditEntry, req?: Request) {
  try {
    await AuditLog.create({
      ...entry,
      expiresAt: config.AUDIT_RETENTION_DAYS > 0 ? new Date(Date.now() + config.AUDIT_RETENTION_DAYS * 86400_000) : null,
      ip: req?.ip || "",
      userAgent: req?.headers["user-agent"] || ""
    });
  } catch (error) {
    console.error("Audit log failed:", error);
  }
}

export function auditFromReq(req: Request) {
  return {
    organizationId: req.auth!.organizationId,
    actorId: req.auth!.id,
    actorName: req.auth!.name,
    actorRole: req.auth!.role as UserRole
  };
}

/* ── Notification Helper ── */

interface NotifyParams {
  organizationId: string;
  userId: string;
  type: string;
  title: string;
  message?: string;
  relatedCaseId?: string;
  relatedIncidentId?: string;
  actionUrl?: string;
}

export async function notify(params: NotifyParams) {
  try {
    const record = params.relatedCaseId ? await CaseRecord.findOne({ _id: params.relatedCaseId, organizationId: params.organizationId }).select("deliveryEvents").lean<{ deliveryEvents?: Array<{ _id: unknown }> }>() : null;
    const event = record?.deliveryEvents?.at(-1);
    if (event) {
      const deliveryKey = `${params.organizationId}:${event._id}:${params.userId}:${params.type}`;
      const result = await Notification.updateOne({ deliveryKey }, { $setOnInsert: { ...params, deliveryKey } }, { upsert: true });
      if (!result.upsertedCount) return;
    } else await Notification.create(params);
    // A new assignment also reaches the assignee's phone or desktop; the title holds only the case code.
    if (params.type === "case_assigned") queuePush(params.organizationId, [params.userId],
      { title: params.title, body: "Mở CaseFlow để xem chi tiết.", url: params.actionUrl || "/cases" });
  } catch (error) {
    console.error("Notification create failed:", error);
  }
}

export async function notifyMany(userIds: string[], base: Omit<NotifyParams, "userId">) {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    const record = base.relatedCaseId
      ? await CaseRecord.findOne({ _id: base.relatedCaseId, organizationId: base.organizationId })
          .select("deliveryEvents")
          .lean<{ deliveryEvents?: Array<{ _id: unknown }> }>()
      : null;
    const event = record?.deliveryEvents?.at(-1);
    let insertedUserIds: string[] = [];

    if (event) {
      const ops = uniqueIds.map((userId) => {
        const deliveryKey = `${base.organizationId}:${event._id}:${userId}:${base.type}`;
        return {
          updateOne: {
            filter: { deliveryKey },
            update: { $setOnInsert: { ...base, userId, deliveryKey } },
            upsert: true
          }
        };
      });
      const result = await Notification.bulkWrite(ops, { ordered: false });
      const upsertedIndices = Object.keys(result.upsertedIds || {}).map(Number);
      insertedUserIds = upsertedIndices.map((idx) => uniqueIds[idx]).filter(Boolean);
    } else {
      await Notification.insertMany(
        uniqueIds.map((userId) => ({ ...base, userId })),
        { ordered: false }
      );
      insertedUserIds = uniqueIds;
    }

    if (base.type === "case_assigned" && insertedUserIds.length > 0) {
      queuePush(base.organizationId, insertedUserIds, {
        title: base.title,
        body: "Mở CaseFlow để xem chi tiết.",
        url: base.actionUrl || "/cases"
      });
    }
  } catch (error) {
    console.error("Bulk notification failed:", error);
  }
}
