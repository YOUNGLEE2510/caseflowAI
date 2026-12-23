import type { Request } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { config } from "../config.js";
import { HttpError } from "../middleware/error.js";
import { CaseRecord, Organization, PRIORITIES, ServiceDefinition, User } from "../models.js";
import { withAiBudget } from "./aiBudget.js";
import { isAiHidden } from "./aiVisibility.js";
import { restartCaseSla as restartSla, type LeanServiceDefinition as LeanService } from "./caseActionHelpers.js";
import { caseDueAt } from "./caseDeadline.js";
import { caseScope, presentCase, validateStatusTransition } from "./casePolicy.js";
import { enqueueEmail } from "./emailOutbox.js";
import { describeCaseEvent, emailCaseUpdate } from "./emailService.js";
import { auditFromReq, logAudit, notify } from "./helpers.js";
import { availablePersonnelFilter } from "./personnelPolicy.js";
import { pushUrgentCase } from "./push.js";
import { resolveAiReviewStatus } from "./routing.js";
import { updateSlaPause } from "./slaPause.js";
import { assessSlaRisk, HIGH_SLA_RISK, warnSlaRisk } from "./slaRisk.js";
import { recordStudyConfirmation } from "./studyHandling.js";
import { organizationCalendar } from "./workingHours.js";

interface LeanAssignee {
  _id: mongoose.Types.ObjectId;
  name: string;
  team?: string;
}

export const updateCaseSchema = z.object({
  status: z.enum(["new", "triaged", "in_progress", "waiting", "resolved", "closed"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assigneeId: z.string().nullable().optional(),
  team: z.string().trim().min(2).optional(),
  serviceKey: z.string().trim().min(2).max(50).optional(),
  confirmAi: z.boolean().optional(),
  title: z.string().trim().min(3).max(160).optional(),
  resolutionNote: z.string().trim().min(10).max(2000).optional(),
  waitingReason: z.string().trim().min(5).max(500).optional(),
  priorityReason: z.string().trim().min(5).max(500).optional(),
  closureNote: z.string().trim().min(5).max(500).optional()
});

export type UpdateCaseInput = z.infer<typeof updateCaseSchema>;

export async function updateCaseAction(req: Request, input: UpdateCaseInput) {
  const record = await CaseRecord.findOne({ _id: req.params.id, ...caseScope(req.auth!) });
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  const previousStatus = record.status;
  const previousPriority = record.priority;
  let serviceChanged = false;
  if (record.mergedIntoId) throw new HttpError(409, "Hồ sơ đã gộp. Vui lòng thao tác trên hồ sơ chính.");
  if (req.auth!.role === "agent" && record.assigneeId && String(record.assigneeId) !== req.auth!.id) {
    throw new HttpError(403, "Chỉ người phụ trách hoặc quản lý được đổi trạng thái hồ sơ đã phân công.");
  }
  if (req.auth!.role === "agent" && input.assigneeId !== undefined && input.assigneeId !== req.auth!.id) {
    throw new HttpError(403, "Nhân viên chỉ có thể tự nhận hồ sơ chưa phân công.");
  }

  if (["resolved", "closed"].includes(record.status) && (input.serviceKey || input.assigneeId !== undefined || input.team)) {
    throw new HttpError(422, "Hãy mở lại hồ sơ trước khi đổi phân công hoặc dịch vụ.");
  }
  if (record.intakeVerification?.status === "pending" && (input.assigneeId || (input.status && !["new", "triaged"].includes(input.status)))) {
    throw new HttpError(422, "Cần xác minh người gửi qua mã QR trước khi giao việc hoặc xử lý.");
  }

  const events: Array<{ type: string; label: string; internal?: boolean; actorId: string; actorName: string }> = [];
  let routingConfirmed = false;
  const markAiReviewed = (selectedCategory: string) => {
    routingConfirmed = true;
    const reviewStatus = resolveAiReviewStatus(record.ai.classification, selectedCategory);
    record.ai.reviewStatus = reviewStatus;
    record.ai.processingStatus = "cancelled";
    record.ai.reviewedAt = new Date();
    record.ai.reviewedById = new mongoose.Types.ObjectId(req.auth!.id);
    record.ai.reviewedByName = req.auth!.name;
    record.ai.humanCorrectedLabel = reviewStatus === "corrected" ? selectedCategory : null;
    if (record.status === "new") record.status = "triaged";
    events.push({
      type: "ai_reviewed",
      label:
        reviewStatus === "confirmed"
          ? `Đã xác nhận phân loại AI: ${selectedCategory}`
          : `Đã điều chỉnh phân loại AI thành ${selectedCategory}`,
      actorId: req.auth!.id,
      actorName: req.auth!.name
    });
  };

  if (input.title && input.title !== record.title) {
    if (["resolved", "closed"].includes(record.status)) throw new HttpError(422, "Hãy mở lại hồ sơ trước khi đổi tiêu đề.");
    events.push({ type: "title_changed", label: "Đổi tiêu đề hồ sơ", actorId: req.auth!.id, actorName: req.auth!.name });
    record.title = input.title;
  }

  if (input.serviceKey) {
    serviceChanged = input.serviceKey !== record.serviceKey;
    const service = await ServiceDefinition.findOne({
      organizationId: req.auth!.organizationId,
      key: input.serviceKey,
      active: true
    }).lean<LeanService>();
    if (!service) throw new HttpError(422, "Dịch vụ được chọn không hợp lệ.");
    if (req.auth!.role === "agent" && service.team !== req.auth!.team) {
      throw new HttpError(403, "Nhân viên chỉ có thể phân luồng hồ sơ trong đơn vị phụ trách.");
    }

    if (record.status !== "new" && record.team !== service.team) record.transferCount += 1;
    if (record.team !== service.team) {
      record.assigneeId = null;
      record.assigneeName = "";
      if (["in_progress", "waiting"].includes(record.status)) record.status = "triaged";
    }
    record.serviceKey = service.key;
    record.category = service.category;
    record.team = service.team;
    markAiReviewed(service.category);
  } else if (input.confirmAi) {
    markAiReviewed(record.category);
  }

  if (input.priority && input.priority !== record.priority) {
    const lowering = PRIORITIES.indexOf(input.priority) < PRIORITIES.indexOf(record.priority);
    if (lowering && record.priority === "urgent" && req.auth!.role === "agent") {
      throw new HttpError(403, "Chỉ quản lý được hạ mức khẩn cấp.");
    }
    if (lowering && !input.priorityReason) throw new HttpError(422, "Cần ghi lý do khi hạ mức ưu tiên.");
    if (lowering) {
      events.push({ type: "priority_reason", label: `Lý do hạ ưu tiên: ${input.priorityReason}`, internal: true, actorId: req.auth!.id, actorName: req.auth!.name });
    }
    const labels = { low: "Thấp", normal: "Bình thường", high: "Cao", urgent: "Khẩn cấp" } as const;
    const followsAi = record.ai.suggestedPriority === input.priority;
    events.push({
      type: "priority_changed",
      label: `Đổi mức ưu tiên: ${labels[record.priority as keyof typeof labels] || record.priority} → ${labels[input.priority]}${followsAi ? " (theo gợi ý AI)" : ""}`,
      actorId: req.auth!.id,
      actorName: req.auth!.name
    });
    record.priority = input.priority;
  }

  const priorityChanged = record.priority !== previousPriority;
  const calendarOrganization = await Organization.findById(req.auth!.organizationId)
    .select("settings.holidayDates")
    .lean<{ settings?: { holidayDates?: string[] } }>();
  const calendar = organizationCalendar(calendarOrganization?.settings);

  if (serviceChanged || priorityChanged) {
    const current = await ServiceDefinition.findOne({ organizationId: req.auth!.organizationId, key: record.serviceKey })
      .select("slaHours")
      .lean<{ slaHours: number }>();
    if (current) {
      record.dueAt = caseDueAt(
        record.slaStartedAt || record.createdAt,
        record.priority,
        current.slaHours,
        calendar,
        record.slaPausedHours || 0,
        record.slaPausedClockHours || 0
      );
    }
  }

  if (input.team && input.team !== record.team) {
    throw new HttpError(422, "Đổi dịch vụ để chuyển hồ sơ sang đơn vị phụ trách tương ứng.");
  }

  if (input.assigneeId !== undefined) {
    if (input.assigneeId) {
      const assignee = (await User.findOne({
        _id: input.assigneeId,
        organizationId: req.auth!.organizationId,
        role: "agent",
        team: record.team,
        ...availablePersonnelFilter(),
        active: true
      }).lean()) as LeanAssignee | null;
      if (!assignee) throw new HttpError(422, "Nhân viên được chọn không hợp lệ.");
      if (record.ai.reviewStatus === "pending") throw new HttpError(422, "Cần xác nhận phân luồng trước khi giao việc.");
      record.assigneeId = assignee._id;
      record.assigneeName = assignee.name;
      events.push({
        type: "assigned",
        label: `Đã giao cho ${assignee.name}`,
        actorId: req.auth!.id,
        actorName: req.auth!.name
      });
    } else {
      if (["in_progress", "waiting"].includes(record.status)) throw new HttpError(422, "Hồ sơ đang xử lý cần có người phụ trách.");
      record.assigneeId = null;
      record.assigneeName = "";
    }
  }

  if (input.status && input.status !== record.status) {
    validateStatusTransition(record.status, input.status, record.ai.reviewStatus !== "pending", Boolean(record.assigneeId));
    events.push({ type: "status_changed", label: `Chuyển trạng thái từ ${record.status} sang ${input.status}`, actorId: req.auth!.id, actorName: req.auth!.name });
    if (["resolved", "closed"].includes(record.status) && input.status === "in_progress") {
      await restartSla(record);
      record.resolvedAt = null;
      record.closedAt = null;
      record.reopenCount += 1;
    }
    if (input.status === "resolved") {
      if (!input.resolutionNote) throw new HttpError(422, "Cần ghi kết quả xử lý ít nhất 10 ký tự trước khi giải quyết hồ sơ.");
      record.comments.push({ authorId: req.auth!.id, authorName: req.auth!.name, body: input.resolutionNote, internal: false, createdAt: new Date() });
      record.resolvedAt = new Date();
    }
    if (input.status === "waiting") {
      if (!input.waitingReason) throw new HttpError(422, "Cần ghi lý do chờ; đồng hồ SLA sẽ tạm dừng.");
      if (record.comments.length >= 500) throw new HttpError(422, "Hồ sơ đã đạt giới hạn trao đổi.");
      record.comments.push({ authorId: req.auth!.id, authorName: req.auth!.name, body: `Đang chờ: ${input.waitingReason}`, internal: false, createdAt: new Date() });
    }
    if (input.status === "closed") {
      if (await User.exists({ _id: record.requesterId, organizationId: req.auth!.organizationId, role: "requester", active: true })) {
        throw new HttpError(422, "Cư dân là người xác nhận đóng hồ sơ; không có phản hồi thì hồ sơ tự đóng sau 3 ngày.");
      }
      if (req.auth!.role === "agent") throw new HttpError(403, "Chỉ quản lý được đóng hồ sơ không có tài khoản cư dân.");
      if (!input.closureNote) throw new HttpError(422, "Cần ghi chú khi đóng thay người yêu cầu.");
      events.push({ type: "closed_by_staff", label: `Đóng thay người yêu cầu: ${input.closureNote}`, internal: true, actorId: req.auth!.id, actorName: req.auth!.name });
      record.closedAt = new Date();
    }
    record.status = input.status;
  }

  updateSlaPause(record, previousStatus, new Date(), calendar);
  let riskWarning: Awaited<ReturnType<typeof assessSlaRisk>> | null = null;
  if ((serviceChanged || priorityChanged) && !["waiting", "resolved", "closed"].includes(record.status)) {
    const otherOpenCases = await CaseRecord.countDocuments({ organizationId: record.organizationId, team: record.team,
      _id: { $ne: record._id }, status: { $nin: ["resolved", "closed"] } });
    const risk = await withAiBudget(3000, () => assessSlaRisk(record, calendar, otherOpenCases));
    if (risk.riskScore >= HIGH_SLA_RISK && (record.ai.riskScore || 0) < HIGH_SLA_RISK) riskWarning = risk;
    record.ai.riskScore = risk.riskScore;
    record.ai.riskFactors = risk.factors;
  }
  record.events.push(...events);
  const proposed = record.ai.assistant;
  if (routingConfirmed && proposed && !record.ai.assistantReview && !isAiHidden(req.auth)) {
    const changed = [
      proposed.title && record.title !== proposed.title ? "title" : "",
      (proposed.serviceKey || proposed.modelServiceKey) && record.serviceKey !== (proposed.serviceKey || proposed.modelServiceKey) ? "service" : "",
      record.priority !== proposed.priority ? "priority" : ""
    ].filter(Boolean);
    record.set("ai.assistantReview", { changed, reviewedById: req.auth!.id, reviewedAt: new Date() });
  }

  await record.save();
  if (routingConfirmed) {
    await recordStudyConfirmation(req.auth!, String(record._id), record.category, record.priority);
  }

  const { resolutionNote: _resolutionNote, waitingReason: _waitingReason, priorityReason: _priorityReason, closureNote: _closureNote, ...auditChanges } = input;
  await logAudit({
    ...auditFromReq(req),
    action:
      input.serviceKey || input.confirmAi
        ? "case.triage"
        : input.assigneeId !== undefined
          ? "case.assign"
          : "case.update",
    resource: "CaseRecord",
    resourceId: String(record._id),
    changes: auditChanges
  }, req);

  if (riskWarning) {
    const managers = await User.find({ organizationId: req.auth!.organizationId, role: { $in: ["manager", "org_admin"] }, active: true }).select("_id").lean();
    await warnSlaRisk(record, managers.map(manager => String(manager._id)), { breached: false, ...riskWarning }, req.auth!.id);
  }

  if (input.assigneeId && input.assigneeId !== req.auth!.id) {
    await notify({
      organizationId: req.auth!.organizationId,
      userId: input.assigneeId,
      type: "case_assigned",
      title: `Bạn được giao hồ sơ ${record.code}`,
      message: `"${record.title}" đã được ${req.auth!.name} giao cho bạn.`,
      relatedCaseId: String(record._id),
      actionUrl: `/cases/${record._id}`
    });
  }

  if (input.priority === "urgent" && previousPriority !== "urgent") {
    await pushUrgentCase({
      organizationId: req.auth!.organizationId,
      caseId: String(record._id),
      code: record.code,
      team: record.team,
      actorId: req.auth!.id
    });
  }

  if (input.status === "resolved" && String(record.requesterId) !== req.auth!.id) {
    await notify({
      organizationId: req.auth!.organizationId,
      userId: String(record.requesterId),
      type: "case_updated",
      title: `Yêu cầu ${record.code} đã được giải quyết`,
      message: `Hồ sơ "${record.title}" đã được xử lý xong.`,
      relatedCaseId: String(record._id),
      actionUrl: `/cases/${record._id}`
    });
  }

  if (input.status && input.status !== previousStatus && String(record.requesterId) !== req.auth!.id) {
    try {
      const requester = await User.findOne({ _id: record.requesterId, organizationId: req.auth!.organizationId, active: true })
        .select("email name")
        .lean<{ email: string; name: string }>();
      if (requester) {
        const url = new URL(`/cases/${record._id}`, config.WEB_ORIGIN).toString();
        const content = emailCaseUpdate({ code: record.code, title: record.title, description: record.description, status: input.status,
          summary: describeCaseEvent("status_changed", undefined, input.status), url });
        await enqueueEmail({ to: requester.email, ...content }, `${record._id}:${record.events.at(-1)?._id}:requester`);
      }
    } catch {
      console.warn("[Case update] Unable to enqueue notification email.");
    }
  }

  return presentCase(record, req.auth!);
}
