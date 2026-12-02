import mongoose from "mongoose";
const { Schema, model, models } = mongoose;
import { USER_ROLES } from "./constants.js";

const auditLogSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    actorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    actorName: { type: String, required: true },
    actorRole: { type: String, enum: USER_ROLES, required: true },
    action: {
      type: String,
      enum: [
        "study.export", "case.create", "case.view", "case.update", "case.triage", "case.assign", "case.comment", "case.resolve", "case.close", "case.reopen",
        "case.satisfaction", "case.close_by_requester", "case.reopen_by_requester", "case.merge",
        "service.create", "service.update", "service.delete",
        "user.create", "user.update", "user.deactivate", "user.ai_visibility.change", "user.ai_visibility.denied",
        "knowledge.create", "knowledge.update", "knowledge.delete", "knowledge.draft",
        "incident.create", "incident.update", "incident.resolve", "incident.link", "incident.unlink", "rental.catalog.update",
        "rental.qr.issue", "rental.unit.status", "rental.qr.disable", "case.qr_intake", "case.qr_intake.review",
        "maintenance.create", "maintenance.update",
        "auth.login", "auth.logout", "auth.logout_all", "auth.mfa_enable", "auth.mfa_verify", "auth.microsoft_link", "attachment.download", "attachment.upload", "attachment.delete",
        "ai.classify", "ai.retrain", "case.export", "ai.training_export", "system.job_retry",
        "recommendation.created", "recommendation.overview", "recommendation.accepted", "recommendation.dismissed",
        "push.subscribe", "push.unsubscribe"
      ],
      required: true
    },
    resource: { type: String, required: true },
    resourceId: { type: Schema.Types.ObjectId, default: null },
    changes: { type: Schema.Types.Mixed, default: null },
    ip: { type: String, default: "" },
    expiresAt: { type: Date, default: null },
    userAgent: { type: String, default: "" }
  },
  { timestamps: true }
);
auditLogSchema.index({ organizationId: 1, createdAt: -1 });
auditLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
auditLogSchema.index({ organizationId: 1, actorId: 1, createdAt: -1 });
auditLogSchema.index({ organizationId: 1, action: 1, createdAt: -1 });
auditLogSchema.index({ organizationId: 1, resource: 1, resourceId: 1 });

export const AuditLog = models.AuditLog || model("AuditLog", auditLogSchema);
