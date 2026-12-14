import { Router, type Request } from "express";
import { availablePersonnelFilter } from "../services/personnelPolicy.js";
import { buildAssignmentOptions, restartCaseSla as restartSla, type LeanServiceDefinition as LeanService } from "../services/caseActionHelpers.js";
import { updateCaseAction, updateCaseSchema } from "../services/caseUpdateService.js";
import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { validateObjectId } from "../middleware/validateId.js";
import { CaseRecord, Organization, ServiceDefinition, User } from "../models.js";
import { auditFromReq, logAudit, notify, notifyMany } from "../services/helpers.js";
import { updateSlaPause } from "../services/slaPause.js";
import { enqueueEmail } from "../services/emailOutbox.js";
import { config } from "../config.js";
import { RentalUnit } from "../models/rental.js";
import { isAiHidden } from "../services/aiVisibility.js";
import { caseScope, presentCase } from "../services/casePolicy.js";
import { organizationCalendar } from "../services/workingHours.js";
export const caseActionsRouter = Router();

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
  res.json(await buildAssignmentOptions(req.auth!.organizationId, record, isAiHidden(req.auth)));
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
    res.json({ case: await updateCaseAction(req, input) });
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
