import { Router, type Request } from "express";
import { recordStudyConfirmation } from "../services/studyHandling.js";
import { availablePersonnelFilter, isScheduledNow } from "../services/personnelPolicy.js";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { validateObjectId } from "../middleware/validateId.js";
import { CaseRecord, Organization, PRIORITIES, ServiceDefinition, User } from "../models.js";
import { auditFromReq, logAudit, notify, notifyMany } from "../services/helpers.js";
import { pushUrgentCase } from "../services/push.js";
import { updateSlaPause } from "../services/slaPause.js";
import { enqueueEmail } from "../services/emailOutbox.js";
import { emailCaseResolved } from "../services/emailService.js";
import { config } from "../config.js";
import { resolveAiReviewStatus } from "../services/routing.js";
import { RentalUnit } from "../models/rental.js";
import { isAiHidden } from "../services/aiVisibility.js";
import { caseScope, presentCase, validateStatusTransition } from "../services/casePolicy.js";
import { organizationCalendar } from "../services/workingHours.js";
import { caseDueAt } from "../services/caseDeadline.js";
export const caseActionsRouter = Router();

async function restartSla(record: any) {
  const [service, organization] = await Promise.all([
    ServiceDefinition.findOne({ organizationId: record.organizationId, key: record.serviceKey }).lean<LeanService>(),
    Organization.findById(record.organizationId).select("settings.holidayDates").lean()
  ]);
  if (!service) throw new HttpError(422, "Dịch vụ của hồ sơ không còn tồn tại.");
  const now = new Date();
  record.cycles.push({
    cycleNumber: record.reopenCount + 1, startedAt: record.slaStartedAt || record.createdAt,
    resolvedAt: record.resolvedAt, closedAt: record.closedAt, dueAt: record.dueAt,
    team: record.team, serviceKey: record.serviceKey, slaPausedHours: record.slaPausedHours,
    breached: Boolean(record.slaBreached || (record.resolvedAt && record.resolvedAt > record.dueAt)),
    satisfaction: record.satisfaction, satisfactionComment: record.satisfactionComment, satisfactionAt: record.satisfactionAt
  });
  record.slaStartedAt = now;
  record.slaPausedAt = null;
  record.slaPausedHours = 0;
  record.slaPausedClockHours = 0;
  record.dueAt = caseDueAt(now, record.priority, service.slaHours, organizationCalendar((organization as { settings?: { holidayDates?: string[] } } | null)?.settings));
  record.slaBreached = false;
  record.slaBreachedAt = null;
  record.ai.riskScore = 0;
  record.ai.riskFactors = [];
  record.satisfaction = null;
  record.satisfactionComment = "";
  record.satisfactionAt = null;
}
caseActionsRouter.get("/cases/:id/assignment-options", validateObjectId("id"), requireRoles("agent", "manager", "org_admin", "platform_admin"), async (req, res) => {
  const record = await CaseRecord.findOne({ _id: req.params.id, ...caseScope(req.auth!) }).lean<{ team: string; serviceKey: string; category: string }>();
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  // Reviewers can preview who would suit another service before moving the case there.
  const serviceKey = z.string().trim().min(2).max(50).optional().parse(req.query.serviceKey);
  if (serviceKey && serviceKey !== record.serviceKey) {
    const service = await ServiceDefinition.findOne({ organizationId: req.auth!.organizationId, key: serviceKey, active: true }).lean<LeanService>();
    if (!service) throw new HttpError(422, "Dịch vụ được chọn không hợp lệ.");
    if (req.auth!.role === "agent" && service.team !== req.auth!.team) throw new HttpError(403, "Nhân viên chỉ có thể phân luồng hồ sơ trong đơn vị phụ trách.");
    Object.assign(record, { team: service.team, serviceKey: service.key, category: service.category });
  }
  const [agents, workloads] = await Promise.all([
    User.find({ organizationId: req.auth!.organizationId, role: "agent", active: true, ...availablePersonnelFilter(), team: record.team })
      .select("name skills maxCaseload workingDays workStart workEnd").lean<Array<{ _id: mongoose.Types.ObjectId; name: string; skills: string[]; maxCaseload: number; workingDays?: number[]; workStart?: string; workEnd?: string }>>(),
    CaseRecord.aggregate([
      { $match: { organizationId: new mongoose.Types.ObjectId(req.auth!.organizationId), status: { $nin: ["resolved", "closed"] }, assigneeId: { $ne: null } } },
      { $group: { _id: "$assigneeId", open: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ["$status", "waiting"] }, { $lt: ["$dueAt", new Date()] }] }, 1, 0] } } } }
    ])
  ]);
  const loads = new Map(workloads.map((row) => [String(row._id), row]));
  const options = agents.map((agent) => {
    const load = loads.get(String(agent._id));
    const open = Number(load?.open || 0);
    const capacity = Number.isFinite(agent.maxCaseload) && agent.maxCaseload > 0 ? agent.maxCaseload : 15;
    return { id: String(agent._id), name: agent.name, open, overdue: Number(load?.overdue || 0), capacity, scheduledNow: isScheduledNow(agent),
      atCapacity: open >= capacity, skillMatch: (agent.skills || []).some((skill: string) => [record.serviceKey, record.category].includes(skill)), utilization: open / capacity };
  }).sort((a, b) => Number(a.atCapacity) - Number(b.atCapacity) || Number(b.scheduledNow) - Number(a.scheduledNow) || Number(b.skillMatch) - Number(a.skillMatch) || a.utilization - b.utilization || a.overdue - b.overdue || a.id.localeCompare(b.id));
  if (isAiHidden(req.auth)) {
    // Manual condition: the list needed to assign by hand, without ranking or skill-match hints.
    const plain = options.map(({ skillMatch: _skillMatch, ...option }) => option).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    res.json({ options: plain, generatedAt: new Date().toISOString(), policy: "alphabetical", advisory: false });
    return;
  }
  res.json({ options, generatedAt: new Date().toISOString(), policy: "capacity-skill-utilization", advisory: true });
});
interface LeanService {
  _id: mongoose.Types.ObjectId;
  key: string;
  category: string;
  team: string;
  slaHours: number;
  requiredFields: string[];
}

interface LeanAssignee {
  _id: mongoose.Types.ObjectId;
  name: string;
  team?: string;
}

const updateCaseSchema = z.object({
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

const commentSchema = z.object({
  body: z.string().trim().min(1).max(2_000),
  internal: z.boolean().default(false)
});

caseActionsRouter.patch(
  "/cases/:id",
  validateObjectId("id"),
  requireRoles("agent", "manager", "org_admin", "platform_admin"),
  async (req, res) => {
    const input = updateCaseSchema.parse(req.body);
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

    if (["resolved", "closed"].includes(record.status) && (input.serviceKey || input.assigneeId !== undefined || input.team)) throw new HttpError(422, "Hãy mở lại hồ sơ trước khi đổi phân công hoặc dịch vụ.");
    // Unverified QR submissions may be triaged and prioritised, but not assigned or worked on.
    if (record.intakeVerification?.status === "pending" && (input.assigneeId || (input.status && !["new", "triaged"].includes(input.status)))) {
      throw new HttpError(422, "Cần xác minh người gửi qua mã QR trước khi giao việc hoặc xử lý.");
    }

    const events: any[] = [];
    // Set when this request confirms routing (button or service change): the study's "confirmed" moment.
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
      // Raising is cheap to undo; lowering can hide an emergency, so it has to be explained.
      const lowering = PRIORITIES.indexOf(input.priority) < PRIORITIES.indexOf(record.priority);
      if (lowering && record.priority === "urgent" && req.auth!.role === "agent") throw new HttpError(403, "Chỉ quản lý được hạ mức khẩn cấp.");
      if (lowering && !input.priorityReason) throw new HttpError(422, "Cần ghi lý do khi hạ mức ưu tiên.");
      if (lowering) events.push({ type: "priority_reason", label: `Lý do hạ ưu tiên: ${input.priorityReason}`, internal: true, actorId: req.auth!.id, actorName: req.auth!.name });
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
    // The deadline follows both the service and the priority, so either change recalculates it.
    const priorityChanged = record.priority !== previousPriority;
    if (serviceChanged || priorityChanged) {
      const current = await ServiceDefinition.findOne({ organizationId: req.auth!.organizationId, key: record.serviceKey }).select("slaHours").lean<{ slaHours: number }>();
      if (current) {
        const organization = await Organization.findById(req.auth!.organizationId).select("settings.holidayDates").lean<{ settings?: { holidayDates?: string[] } }>();
        record.dueAt = caseDueAt(record.slaStartedAt || record.createdAt, record.priority, current.slaHours,
          organizationCalendar(organization?.settings), record.slaPausedHours || 0, record.slaPausedClockHours || 0);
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
        // Visible to the resident: the clock is stopped, so they should know what is awaited.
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
    const calendarOrganization = await Organization.findById(req.auth!.organizationId).select("settings.holidayDates").lean<{ settings?: { holidayDates?: string[] } }>();
    updateSlaPause(record, previousStatus, new Date(), organizationCalendar(calendarOrganization?.settings));
    record.events.push(...events);
    // First confirmation of a prepared case: note which proposed values the reviewer replaced.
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

    // Free text stays on the case; the audit log records only which fields changed.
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

    if (input.priority === "urgent" && previousPriority !== "urgent") await pushUrgentCase({
      organizationId: req.auth!.organizationId, caseId: String(record._id), code: record.code, team: record.team, actorId: req.auth!.id
    });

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
        const requester = await User.findOne({ _id: record.requesterId, organizationId: req.auth!.organizationId, active: true }).select("email name").lean<{ email: string; name: string }>();
        if (requester) {
          const url = new URL(`/cases/${record._id}`, config.WEB_ORIGIN).toString();
          const content = input.status === "resolved"
            ? emailCaseResolved(record.code, record.title, requester.name, url)
            : { subject: `[CaseFlow] Hồ sơ ${record.code} có cập nhật`, html: "<p>Hồ sơ của bạn có cập nhật trạng thái. Vui lòng đăng nhập CaseFlow để xem chi tiết.</p>", text: `Hồ sơ ${record.code} có cập nhật. Xem chi tiết: ${url}` };
          await enqueueEmail({ to: requester.email, ...content }, `${record._id}:${record.events.at(-1)?._id}:requester`);
        }
      } catch { console.warn("[Case update] Unable to enqueue notification email."); }
    }
    res.json({ case: presentCase(record, req.auth!) });
  }
);

const satisfactionSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1_000).default("")
});

async function requesterCase(req: Request) {
  const record = await CaseRecord.findOne({
    _id: req.params.id,
    organizationId: req.auth!.organizationId,
    requesterId: req.auth!.id
  });
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  if (record.mergedIntoId) throw new HttpError(409, "Hồ sơ đã gộp. Vui lòng thao tác trên hồ sơ chính.");
  return record;
}

const intakeDecisionSchema = z.object({
  decision: z.enum(["verified", "rejected"]),
  residentId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  note: z.string().trim().min(5).max(500)
}).strict();

// Residents of the case's unit, so staff can link a verified QR submission to an existing account.
caseActionsRouter.get("/cases/:id/intake-verification/residents", validateObjectId("id"), requireRoles("agent", "manager", "org_admin", "platform_admin"), async (req, res) => {
  const record = await CaseRecord.findOne({ _id: req.params.id, ...caseScope(req.auth!) }).select("propertyCode unitCode intakeVerification.status")
    .lean<{ propertyCode?: string; unitCode?: string; intakeVerification?: { status: string } }>();
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  if (!record.intakeVerification) throw new HttpError(409, "Hồ sơ không được gửi qua mã QR.");
  const unit = await RentalUnit.findOne({ organizationId: req.auth!.organizationId, propertyCode: record.propertyCode, code: record.unitCode })
    .select("residentIds").lean<{ residentIds: mongoose.Types.ObjectId[] }>();
  const residents = unit ? await User.find({ _id: { $in: unit.residentIds }, organizationId: req.auth!.organizationId, role: "requester", active: true })
    .select("name").sort({ name: 1 }).limit(10).lean() : [];
  res.json({ residents: residents.map(item => ({ _id: String(item._id), name: item.name })) });
});

// Staff confirm (usually by calling back) who sent a QR submission, or reject it as spam/mistake.
caseActionsRouter.post("/cases/:id/intake-verification", validateObjectId("id"), requireRoles("agent", "manager", "org_admin", "platform_admin"), async (req, res) => {
  const input = intakeDecisionSchema.parse(req.body);
  const record = await CaseRecord.findOne({ _id: req.params.id, ...caseScope(req.auth!) });
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  if (record.intakeVerification?.status !== "pending") throw new HttpError(409, "Hồ sơ không ở trạng thái chờ xác minh.");
  if (input.decision === "rejected" && input.residentId) throw new HttpError(422, "Không chọn người thuê khi từ chối.");
  const now = new Date();
  if (input.residentId) {
    // The resident must be allowed to report for this exact unit.
    const unit = await RentalUnit.exists({ organizationId: req.auth!.organizationId, propertyCode: record.propertyCode, code: record.unitCode, residentIds: input.residentId });
    const resident = unit ? await User.findOne({ _id: input.residentId, organizationId: req.auth!.organizationId, role: "requester", active: true })
      .select("name").lean<{ _id: mongoose.Types.ObjectId; name: string }>() : null;
    if (!resident) throw new HttpError(422, "Người thuê không thuộc căn của hồ sơ.");
    record.requesterId = resident._id;
    record.requesterName = resident.name;
  }
  Object.assign(record.intakeVerification, { status: input.decision, verifiedAt: now, verifiedById: req.auth!.id, verifiedByName: req.auth!.name, note: input.note });
  if (input.decision === "verified") {
    record.events.push({ type: "intake_verified", label: input.residentId ? `Đã xác minh người gửi: ${record.requesterName}` : "Đã xác minh phản ánh qua mã QR (người gửi chưa có tài khoản)",
      actorId: req.auth!.id, actorName: req.auth!.name, metadata: { note: input.note } });
  } else {
    record.status = "closed";
    record.closedAt = now;
    record.ai.processingStatus = "cancelled";
    record.events.push({ type: "intake_rejected", label: "Từ chối phản ánh qua mã QR", actorId: req.auth!.id, actorName: req.auth!.name, internal: true, metadata: { note: input.note } });
  }
  await record.save();
  await logAudit({ ...auditFromReq(req), action: "case.qr_intake.review", resource: "case", resourceId: String(record._id),
    changes: { decision: input.decision, linkedResident: Boolean(input.residentId) } }, req);
  res.json({ case: presentCase(record, req.auth!) });
});

caseActionsRouter.post("/cases/:id/satisfaction", validateObjectId("id"), requireRoles("requester"), async (req, res) => {
  const input = satisfactionSchema.parse(req.body);
  const record = await requesterCase(req);
  if (!(["resolved", "closed"] as string[]).includes(record.status)) {
    throw new HttpError(422, "Chỉ có thể đánh giá sau khi hồ sơ đã được giải quyết.");
  }
  record.satisfaction = input.rating;
  record.satisfactionComment = input.comment;
  record.satisfactionAt = new Date();
  record.events.push({ type: "satisfaction", label: `Người yêu cầu đánh giá ${input.rating}/5`, actorId: req.auth!.id as any, actorName: req.auth!.name, createdAt: new Date() } as any);
  await record.save();
  await logAudit({ ...auditFromReq(req), action: "case.satisfaction", resource: "CaseRecord", resourceId: String(record._id), changes: { rating: input.rating } }, req);
  res.json({ case: presentCase(record, req.auth!) });
});

caseActionsRouter.post("/cases/:id/close", validateObjectId("id"), requireRoles("requester"), async (req, res) => {
  const record = await requesterCase(req);
  if (record.status !== "resolved") throw new HttpError(422, "Chỉ có thể xác nhận đóng hồ sơ đã được giải quyết.");
  record.status = "closed";
  record.closedAt = new Date();
  record.events.push({ type: "closed_by_requester", label: "Người yêu cầu đã xác nhận đóng hồ sơ", actorId: req.auth!.id as any, actorName: req.auth!.name, createdAt: new Date() } as any);
  await record.save();
  await logAudit({ ...auditFromReq(req), action: "case.close_by_requester", resource: "CaseRecord", resourceId: String(record._id), changes: {} }, req);
  res.json({ case: presentCase(record, req.auth!) });
});

caseActionsRouter.post("/cases/:id/reopen", validateObjectId("id"), requireRoles("requester"), async (req, res) => {
  const record = await requesterCase(req);
  if (!(["resolved", "closed"] as string[]).includes(record.status)) throw new HttpError(422, "Chỉ có thể mở lại hồ sơ đã được giải quyết hoặc đóng.");
  const completedAt = record.closedAt || record.resolvedAt;
  if (!completedAt || Date.now() - new Date(completedAt).getTime() > 14 * 86400000 || record.reopenCount >= 3) {
    throw new HttpError(422, "Chỉ được mở lại trong 14 ngày và tối đa 3 lần. Vui lòng tạo yêu cầu mới.");
  }
  await restartSla(record);
  const activeAssignee = record.assigneeId ? await User.exists({ _id: record.assigneeId, organizationId: record.organizationId, role: "agent", team: record.team, active: true, ...availablePersonnelFilter() }) : null;
  if (!activeAssignee) {
    record.assigneeId = null;
    record.assigneeName = "";
  }
  record.status = activeAssignee ? "in_progress" : "triaged";
  record.resolvedAt = null;
  record.closedAt = null;
  record.reopenCount += 1;
  record.satisfaction = null;
  record.satisfactionComment = "";
  record.satisfactionAt = null;
  record.events.push({ type: "reopened_by_requester", label: "Người yêu cầu đã mở lại hồ sơ", actorId: req.auth!.id as any, actorName: req.auth!.name, createdAt: new Date() } as any);
  await record.save();
  await logAudit({ ...auditFromReq(req), action: "case.reopen_by_requester", resource: "CaseRecord", resourceId: String(record._id), changes: {} }, req);
  if (record.assigneeId) {
    await notify({ organizationId: req.auth!.organizationId, userId: String(record.assigneeId), type: "case_updated", title: `Hồ sơ ${record.code} được mở lại`, message: `Người yêu cầu cần xử lý thêm cho "${record.title}".`, relatedCaseId: String(record._id), actionUrl: `/cases/${record._id}` });
  } else {
    const managers = await User.find({ organizationId: req.auth!.organizationId, active: true, role: { $in: ["manager", "org_admin"] } }).select("_id").lean();
    await notifyMany(managers.map(manager => String(manager._id)), {
      organizationId: req.auth!.organizationId, type: "case_updated",
      title: `Cần phân công lại hồ sơ ${record.code}`,
      message: "Hồ sơ đã được mở lại nhưng người phụ trách cũ không còn hợp lệ.",
      relatedCaseId: String(record._id), actionUrl: `/cases/${record._id}`
    });
  }
  res.json({ case: presentCase(record, req.auth!) });
});

/* ── Case Comments ── */

caseActionsRouter.post("/cases/:id/comments", validateObjectId("id"), async (req, res) => {
  const input = commentSchema.parse(req.body);
  if (input.internal && req.auth!.role === "requester") {
    throw new HttpError(403, "Người yêu cầu không thể tạo ghi chú nội bộ.");
  }
  const filter: any = { _id: req.params.id, ...caseScope(req.auth!) };
  const record = await CaseRecord.findOne(filter);
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");

  // A retry after a dropped connection carries the same key: answer with the stored comment instead of adding it again.
  const rawKey = req.get("Idempotency-Key");
  const clientKeyHash = rawKey === undefined ? undefined
    : createHash("sha256").update(`${req.auth!.id}:${z.string().regex(/^[A-Za-z0-9_-]{16,128}$/).parse(rawKey)}`).digest("hex");
  if (clientKeyHash) {
    const previous = record.comments.find((comment: any) => comment.clientKeyHash === clientKeyHash);
    if (previous) {
      if (previous.body !== input.body || Boolean(previous.internal) !== input.internal) throw new HttpError(409, "Khóa gửi phản hồi đã được dùng cho nội dung khác.");
      res.set("Idempotency-Replayed", "true").status(200).json({ case: presentCase(record, req.auth!) });
      return;
    }
  }

  if (record.status === "closed") throw new HttpError(422, "Hãy mở lại hồ sơ trước khi gửi phản hồi.");
  if (record.comments.length >= 500) throw new HttpError(422, "Hồ sơ đã đạt giới hạn trao đổi. Vui lòng liên hệ người phụ trách.");
  if (req.auth!.role === "requester" && record.status === "waiting") {
    const organization = await Organization.findById(req.auth!.organizationId).select("settings.holidayDates").lean<{ settings?: { holidayDates?: string[] } }>();
    record.status = record.assigneeId ? "in_progress" : "triaged";
    updateSlaPause(record, "waiting", new Date(), organizationCalendar(organization?.settings));
    record.events.push({ type: "status_changed", label: "Đã nhận bổ sung và tiếp tục xử lý", actorId: req.auth!.id, actorName: req.auth!.name });
  }

  record.comments.push({
    authorId: new mongoose.Types.ObjectId(req.auth!.id),
    authorName: req.auth!.name,
    body: input.body,
    internal: input.internal,
    ...(clientKeyHash ? { clientKeyHash } : {}),
    createdAt: new Date()
  } as any);
  record.events.push({
    type: "commented",
    label: input.internal ? "Đã thêm ghi chú nội bộ" : "Đã thêm phản hồi",
    internal: input.internal,
    actorId: new mongoose.Types.ObjectId(req.auth!.id),
    actorName: req.auth!.name,
    createdAt: new Date()
  } as any);
  try {
    await record.save();
  } catch (error) {
    // Two overlapping posts with the same key: the one that lost the version race answers with the stored comment.
    if (clientKeyHash && error instanceof mongoose.Error.VersionError) {
      const current = await CaseRecord.findOne(filter);
      const stored = current?.comments.find((comment: any) => comment.clientKeyHash === clientKeyHash);
      if (current && stored) {
        if (stored.body !== input.body || Boolean(stored.internal) !== input.internal) throw new HttpError(409, "Khóa gửi phản hồi đã được dùng cho nội dung khác.");
        res.set("Idempotency-Replayed", "true").status(200).json({ case: presentCase(current, req.auth!) });
        return;
      }
    }
    throw error;
  }

  await logAudit({
    ...auditFromReq(req),
    action: "case.comment",
    resource: "CaseRecord",
    resourceId: String(record._id),
    changes: { internal: input.internal }
  }, req);

  if (!input.internal && record.assigneeId && String(record.assigneeId) !== req.auth!.id) {
    await notify({
      organizationId: req.auth!.organizationId,
      userId: String(record.assigneeId),
      type: "case_commented",
      title: `Phản hồi mới trên ${record.code}`,
      message: `${req.auth!.name}: "${input.body.slice(0, 100)}"`,
      relatedCaseId: String(record._id),
      actionUrl: `/cases/${record._id}`
    });
  }

  if (!input.internal && !record.assigneeId && req.auth!.role === "requester") {
    const recipients = await User.find({ organizationId: req.auth!.organizationId, active: true,
      $or: [{ role: "agent", team: record.team }, { role: { $in: ["manager", "org_admin"] } }] }).select("_id").lean();
    await notifyMany(recipients.map(user => String(user._id)), { organizationId: req.auth!.organizationId,
      type: "case_commented", title: `Phản hồi mới trên ${record.code}`, message: "Hồ sơ chưa phân công cần được tiếp nhận.",
      relatedCaseId: String(record._id), actionUrl: `/cases/${record._id}` });
  }

  if (!input.internal && String(record.requesterId) !== req.auth!.id) {
    await notify({
      organizationId: req.auth!.organizationId,
      userId: String(record.requesterId),
      type: "case_commented",
      title: `Cập nhật trên yêu cầu ${record.code}`,
      message: `Nhân viên ${req.auth!.name} đã phản hồi yêu cầu của bạn.`,
      relatedCaseId: String(record._id),
      actionUrl: `/cases/${record._id}`
    });
    try {
      const requester = await User.findOne({ _id: record.requesterId, organizationId: req.auth!.organizationId, active: true }).select("email").lean<{ email: string }>();
      if (requester) await enqueueEmail({ to: requester.email, subject: `[CaseFlow] Hồ sơ ${record.code} có phản hồi mới`,
        html: "<p>Nhân viên đã phản hồi hồ sơ của bạn. Vui lòng đăng nhập CaseFlow để xem chi tiết.</p>",
        text: `Có phản hồi mới. Xem chi tiết: ${new URL(`/cases/${record._id}`, config.WEB_ORIGIN).toString()}` }, `${record._id}:${record.events.at(-1)?._id}:requester`);
    } catch { console.warn("[Case comment] Unable to enqueue notification email."); }
  }

  res.status(201).json({ case: presentCase(record, req.auth!) });
});
