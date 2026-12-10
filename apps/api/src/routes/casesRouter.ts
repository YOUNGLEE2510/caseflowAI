import { Router } from "express";
import { withAiBudget } from "../services/aiBudget.js";
import { recordStudyOpen } from "../services/studyHandling.js";
import { config } from "../config.js";
import { processCaseTriage } from "../jobs/caseTriage.js";
import { suggestPriority } from "../services/prioritySuggestion.js";
import { pushUrgentCase } from "../services/push.js";
import { publicUser, type PublicUserSource } from "../services/publicUser.js";
import { createHash, randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { requireRoles, isAdmin } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { validateObjectId } from "../middleware/validateId.js";
import { formatServerTiming, stageLap } from "../middleware/stageTimer.js";
import {
  CASE_STATUSES,
  CaseRecord,
  Incident,
  Organization,
  ServiceDefinition,
  User
} from "../models.js";
import { USER_ROLES } from "../models/constants.js";
import {
  classifyText,
  fallbackClassify,
  findSimilarCases,
  predictSla
} from "../services/aiClient.js";
import { auditFromReq, logAudit, notify, notifyMany } from "../services/helpers.js";
import { canUseAiRouting } from "../services/routing.js";
import { assistIntake } from "../services/intakeAssistant.js";
import { intakeOptions } from "../services/intakeOptions.js";
import { caseScope, pageNumber, presentCase, validateStatusTransition } from "../services/casePolicy.js";
import { organizationCalendar } from "../services/workingHours.js";
import { caseDueAt } from "../services/caseDeadline.js";
import { searchTerms } from "../services/caseSearch.js";
import { incidentActions } from "./incidentActions.js";
import { rentalRouter } from "./rental.js";
import { RentalAsset, RentalProperty, RentalUnit } from "../models/rental.js";
import { hiddenShapes, isAiHidden, requireAiVisible } from "../services/aiVisibility.js";

interface LeanService {
  _id: mongoose.Types.ObjectId;
  key: string;
  category: string;
  team: string;
  slaHours: number;
  requiredFields: string[];
}

function activeCaseFilter(organizationId: string) {
  return {
    organizationId,
    status: { $nin: ["resolved", "closed"] }
  };
}

function nextCaseCode() {
  return `CF-${new Date().getFullYear()}-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
}

function isDuplicateKeyError(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;
}

const intakeSchema = z.object({
  title: z.string().trim().max(160).optional(),
  description: z.string().trim().min(12).max(5_000),
  serviceKey: z.string().trim().optional(),
  requesterId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  channel: z.enum(["portal", "phone", "email", "walk_in", "api"]).default("portal"),
  customFields: z.record(z.string(), z.string().max(2000)).default({}),
  propertyCode: z.string().trim().regex(/^[a-z\d-]{1,32}$/i).transform(value => value.toUpperCase()).optional(),
  unitCode: z.string().trim().regex(/^[a-z\d-]{1,32}$/i).transform(value => value.toUpperCase()).optional(),
  assetCode: z.string().trim().regex(/^[a-z\d-]{1,32}$/i).transform(value => value.toUpperCase()).optional()
}).strict().refine(value => !value.unitCode || value.propertyCode, { path: ["propertyCode"], message: "Property code is required for a unit." });

export const casesRouter = Router();

casesRouter.get("/cases/requester-options", requireRoles("agent", "manager", "org_admin", "platform_admin"), async (req, res) => {
  const query = z.string().trim().min(2).max(80).parse(req.query.search);
  const prefix = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const users = await User.find({ organizationId: req.auth!.organizationId, active: true, role: "requester",
    $or: [{ email: query.toLowerCase() }, { name: { $regex: `^${prefix}`, $options: "i" } }] })
    .select("name").sort({ name: 1, _id: 1 }).limit(20).lean();
  res.json({ users });
});

/* ── Dashboard ── */

/* ── Case Counts ── */

casesRouter.get("/cases/counts", async (req, res) => {
  const scope = caseScope(req.auth!);
  const result = await CaseRecord.aggregate([
    { $match: scope },
    { $group: { _id: "$status", count: { $sum: 1 } } }
  ]);
  const counts: Record<string, number> = { all: 0 };
  for (const item of result) {
    counts[item._id] = item.count;
    counts.all += item.count;
  }
  res.json({ counts });
});

/* ── Case List ── */

casesRouter.get("/cases", async (req, res) => {
  const filter: any = caseScope(req.auth!);
  if (req.auth!.role === "requester" || req.query.mine === "true") {
    filter.requesterId = req.auth!.id;
  }
  if (typeof req.query.status === "string" && req.query.status !== "all") {
    // "open" matches the unit board's count: everything not resolved or closed.
    // "awaiting_requester" matches the requester home count: a reply is due, or a resolved case awaits confirmation.
    filter.status = req.query.status === "open" ? { $nin: ["resolved", "closed"] }
      : req.query.status === "awaiting_requester" ? { $in: ["waiting", "resolved"] }
      : z.enum(CASE_STATUSES).parse(req.query.status);
  }
  const locationCode = z.string().trim().regex(/^[a-z\d-]{1,32}$/i).transform(value => value.toUpperCase());
  if (typeof req.query.propertyCode === "string" && req.query.propertyCode) filter.propertyCode = locationCode.parse(req.query.propertyCode);
  if (typeof req.query.unitCode === "string" && req.query.unitCode) {
    if (!filter.propertyCode) throw new HttpError(422, "Cần chọn cơ sở khi lọc theo căn.");
    filter.unitCode = locationCode.parse(req.query.unitCode);
  }
  if (typeof req.query.priority === "string" && req.query.priority !== "all") filter.priority = z.enum(["low", "normal", "high", "urgent"]).parse(req.query.priority);
  if (typeof req.query.serviceKey === "string" && req.query.serviceKey !== "all") filter.serviceKey = req.query.serviceKey.slice(0, 50);
  const queue = z.enum(["all", "team", "unassigned", "assigned", "overdue", "due_soon", "at_risk"]).parse(req.query.queue || "all");
  if (queue !== "all") {
    if (req.auth!.role === "requester") throw new HttpError(403, "Hàng đợi vận hành chỉ dành cho nhân viên.");
    const conditions: any[] = [{ status: { $nin: ["resolved", "closed"] } }];
    if (queue === "unassigned") conditions.push({ assigneeId: null });
    if (["overdue", "due_soon", "at_risk"].includes(queue)) conditions.push({ status: { $ne: "waiting" } });
    if (queue === "assigned") conditions.push({ assigneeId: req.auth!.id });
    // "My team": open work routed to the caller's own team.
    if (queue === "team") conditions.push({ team: req.auth!.team || "\u0000no-team" });
    const now = new Date();
    if (queue === "overdue") conditions.push({ dueAt: { $lt: now } });
    // Hidden viewers must not infer AI risk scores from queue membership: overdue only.
    if (queue === "at_risk") conditions.push(isAiHidden(req.auth) ? { dueAt: { $lt: now } } : { $or: [{ "ai.riskScore": { $gte: 0.65 } }, { dueAt: { $lt: now } }] });
    if (queue === "due_soon") conditions.push({ dueAt: { $gte: now, $lte: new Date(now.getTime() + 86_400_000) } });
    filter.$and = conditions;
  }
  if (typeof req.query.search === "string" && req.query.search.trim()) {
    const input = z.string().trim().max(160).parse(req.query.search);
    const terms = searchTerms(input);
    if (terms.length) filter.searchTokens = { $all: terms };
    else filter._id = { $in: [] };
  }

  const requestedPage = pageNumber(req.query.page, 1, 100000);
  const limit = pageNumber(req.query.limit, 8, 50);
  const total = await CaseRecord.countDocuments(filter);
  const totalPages = Math.ceil(total / limit);
  const page = Math.min(requestedPage, Math.max(1, totalPages));
  const skip = (page - 1) * limit;

  const sortField = req.query.sort === "dueAt" || queue !== "all" ? "dueAt" : "updatedAt";
  const sortOrder = queue !== "all" || req.query.order === "asc" ? 1 : -1;

  const cases = await CaseRecord.find(filter).select("-comments -events -cycles -deliveryEvents").sort({ [sortField]: sortOrder, _id: 1 }).skip(skip).limit(limit).lean();
  const statusCounts = req.query.includeCounts === "true" ? Object.fromEntries(await Promise.all(CASE_STATUSES.map(async status => [status,
    await CaseRecord.countDocuments({ $and: [filter, { status }] })]))) : undefined;

  res.json({ cases: cases.map((item) => presentCase(item, req.auth!)), total, page, limit, totalPages, statusCounts });
});

/* ── AI Analyze Intake (pre-submit) ── */

casesRouter.post("/ai/analyze-intake", requireAiVisible(hiddenShapes.analysis), async (req, res) => {
  const code = z.string().trim().regex(/^[a-z\d-]{1,32}$/i).transform(value => value.toUpperCase()).optional();
  const input = z.object({ text: z.string().min(12).max(5_000), propertyCode: code, unitCode: code }).parse(req.body);
  const [classification, openCases] = await Promise.all([
    classifyText(input.text),
    CaseRecord.find({ ...activeCaseFilter(req.auth!.organizationId), ...caseScope(req.auth!) })
      .select("_id title description")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean()
  ]);

  const similar = await findSimilarCases(
    input.text,
    openCases.map((item: any) => ({
      id: String(item._id),
      title: item.title,
      text: `${item.title}. ${item.description}`
    }))
  );
  const service = await ServiceDefinition.findOne({
    organizationId: req.auth!.organizationId,
    category: classification.label,
    active: true
  }).lean();

  const prioritySuggestion = suggestPriority({ text: input.text, category: classification.label, relatedOpenCases: similar.length });
  const assistance = await assistIntake({
    organizationId: req.auth!.organizationId,
    userId: req.auth!.id,
    text: input.text,
    local: { serviceKey: (service as { key?: string } | null)?.key ?? null, priority: prioritySuggestion },
    options: await intakeOptions(req.auth!, input.propertyCode, input.unitCode)
  });

  res.json({
    ...assistance,
    classification,
    similar,
    prioritySuggestion,
    service,
    needsReview: !service || !canUseAiRouting(classification.confidence, classification.provider)
  });
});

/* ── Create Case ── */

casesRouter.post("/cases", (_req, _res, next) => withAiBudget(config.CASE_TRIAGE_MODE === "inline" ? 15000 : 5000, next), async (req, res) => {
  const lap = stageLap(req);
  const input = intakeSchema.parse(req.body);
  if (req.auth!.role === "requester" && input.requesterId && input.requesterId !== req.auth!.id) throw new HttpError(403, "Không được tạo hồ sơ thay người khác.");
  if (req.auth!.role !== "requester" && input.channel !== "portal" && !input.requesterId) throw new HttpError(422, "Chọn người yêu cầu khi tiếp nhận hộ.");
  const requester = input.requesterId ? await User.findOne({ _id: input.requesterId,
    organizationId: req.auth!.organizationId, active: true, role: "requester" }).select("name").lean<{ _id: mongoose.Types.ObjectId; name: string }>() : null;
  if (input.requesterId && !requester) throw new HttpError(422, "Người yêu cầu không hợp lệ.");
  lap("validate_requester");
  const requesterId = requester ? String(requester._id) : req.auth!.id;
  const requesterName = requester?.name || req.auth!.name;
  if (req.auth!.role === "requester") input.priority = "normal";
  const rawKey = req.get("Idempotency-Key");
  const idempotencyKeyHash = rawKey === undefined ? undefined : createHash("sha256")
    .update(z.string().regex(/^[A-Za-z0-9_-]{16,128}$/).parse(rawKey)).digest("hex");
  const requestFingerprint = createHash("sha256").update(JSON.stringify({
    ...input, customFields: Object.fromEntries(Object.entries(input.customFields).sort(([a], [b]) => a.localeCompare(b)))
  })).digest("hex");
  const replayFilter = {
    organizationId: req.auth!.organizationId, requesterId, idempotencyKeyHash
  };
  const replay = async () => {
    if (!idempotencyKeyHash) return false;
    const existing = await CaseRecord.findOne(replayFilter).lean<{ _id: mongoose.Types.ObjectId; requestFingerprint?: string }>();
    if (!existing) return false;
    if (existing.requestFingerprint !== requestFingerprint) throw new HttpError(409, "Khóa gửi yêu cầu đã được dùng cho nội dung khác.");
    const visible = await CaseRecord.exists({ _id: existing._id, ...caseScope(req.auth!) });
    if (!visible) throw new HttpError(403, "Bạn không còn quyền truy cập hồ sơ này.");
    res.set("Idempotency-Replayed", "true").status(200).json({ case: presentCase(existing, req.auth!), similar: [] });
    return true;
  };
  if (await replay()) return;
  lap("idempotency_check");
  if (req.auth!.role === "requester" && input.channel !== "portal") {
    throw new HttpError(422, "Người gửi yêu cầu chỉ được sử dụng kênh cổng trực tuyến.");
  }
  const classification = fallbackClassify(`${input.title || ""}. ${input.description}`);
  lap("keyword_classify");
  const organization = await Organization.findById(req.auth!.organizationId).select("settings.holidayDates settings.serviceDomain")
    .lean<{ settings?: { serviceDomain?: string; holidayDates?: string[] } }>();
  if (organization?.settings?.serviceDomain === "rental") {
    if (!input.propertyCode || !await RentalProperty.exists({ organizationId: req.auth!.organizationId, code: input.propertyCode, active: true })) {
      throw new HttpError(422, "Cần chọn cơ sở hợp lệ.");
    }
    if (req.auth!.role === "requester" && !input.unitCode) throw new HttpError(422, "Cần chọn căn được phân quyền.");
    if (input.unitCode && !await RentalUnit.exists({ organizationId: req.auth!.organizationId, propertyCode: input.propertyCode,
      code: input.unitCode, ...(req.auth!.role === "requester" ? { residentIds: req.auth!.id } : {}) })) {
      throw new HttpError(403, "Bạn không có quyền gửi phản ánh cho căn này.");
    }
    if (input.assetCode && !await RentalAsset.exists({ organizationId: req.auth!.organizationId, propertyCode: input.propertyCode,
      code: input.assetCode, active: true, $or: [{ unitCode: "" }, { unitCode: input.unitCode || "" }] })) {
      throw new HttpError(422, "Thiết bị không thuộc vị trí đã chọn.");
    }
  }

  lap("organization_and_location");
  const service = (
    (input.serviceKey
      ? await ServiceDefinition.findOne({
          organizationId: req.auth!.organizationId,
          key: input.serviceKey,
          active: true
        }).lean()
      : null) ||
    (await ServiceDefinition.findOne({
      organizationId: req.auth!.organizationId,
      key: "general_support",
      active: true
    }).lean())) as LeanService | null;

  lap("service_lookup");
  if (!service) throw new HttpError(422, "Tổ chức chưa cấu hình dịch vụ phù hợp.");
  if (requester && req.auth!.role === "agent" && service.team !== req.auth!.team) throw new HttpError(403, "Chỉ được tiếp nhận hộ trong đơn vị phụ trách.");
  const allowedFields = new Set(service.requiredFields || []);
  if (Object.keys(input.customFields).some((field) => !allowedFields.has(field))) {
    throw new HttpError(422, "Thông tin bổ sung chứa trường không thuộc dịch vụ được chọn.");
  }
  if (input.serviceKey && service.key !== input.serviceKey) throw new HttpError(422, "Dịch vụ được chọn không còn hoạt động.");
  for (const field of service.requiredFields || []) {
    if (!input.customFields[field]?.trim()) throw new HttpError(422, `Vui lòng bổ sung: ${field}.`);
  }

  const similar: Array<{ id: string; title: string; score: number }> = [];
  const sla = { riskScore: 0, factors: [] as string[] };
  const dueAt = caseDueAt(
    new Date(),
    input.priority || "normal",
    service.slaHours,
    organizationCalendar((organization as { settings?: { holidayDates?: string[] } } | null)?.settings)
  );
  const title =
    input.title?.trim() ||
    classification.summary.split(/[.!?]/)[0]?.trim().slice(0, 120) ||
    "Yêu cầu hỗ trợ mới";

  const casePayload = {
    ...(idempotencyKeyHash ? { idempotencyKeyHash, requestFingerprint } : {}),
    organizationId: req.auth!.organizationId,
    title,
    description: input.description,
    propertyCode: input.propertyCode,
    unitCode: input.unitCode,
    assetCode: input.assetCode,
    customFields: Object.fromEntries((service.requiredFields || []).map((field) => [field, input.customFields[field].trim()])),
    serviceKey: service.key,
    category: service.category,
    priority: input.priority,
    status: "new",
    channel: input.channel,
    requesterId,
    requesterName,
    createdById: req.auth!.id,
    createdByName: req.auth!.name,
    assigneeId: null,
    assigneeName: "",
    team: service.team,
    dueAt,
    ai: {
      processingStatus: "queued",
      classification: classification.label,
      routingMismatch: classification.label !== service.category,
      confidence: classification.confidence,
      summary: classification.summary,
      modelVersion: classification.modelVersion || `${classification.provider}-unversioned`,
      extracted: classification.extracted,
      riskScore: sla.riskScore,
      riskFactors: sla.factors,
      similarCaseIds: similar.map((item) => item.id),
      analyzedAt: new Date(),
      reviewStatus: "pending"
    },
    events: [
      {
        type: "created",
        label: `Tiếp nhận từ kênh ${input.channel}`,
        actorId: req.auth!.id,
        actorName: req.auth!.name
      },
      {
        type: "ai_triage",
        label: `Đã tiếp nhận tại ${service.team}; đang chờ phân tích tự động và nhân viên xác nhận`,
        actorName: "CaseFlow AI"
      }
    ]
  };

  let record: any;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      record = (await CaseRecord.create({ ...casePayload, code: nextCaseCode() })) as any;
      break;
    } catch (error) {
      if (isDuplicateKeyError(error) && await replay()) return;
      if (!isDuplicateKeyError(error) || attempt === 2) throw error;
    }
  }

  lap("insert_case");
  if (config.CASE_TRIAGE_MODE === "inline") {
    await processCaseTriage({ caseId: String(record._id), organizationId: req.auth!.organizationId });
    record = await CaseRecord.findOne({ _id: record._id, organizationId: req.auth!.organizationId }).lean();
    lap("inline_triage");
  }

  // The audit write and the recipient lookup do not depend on each other, so they run together.
  const [, triageRecipients] = await Promise.all([
    logAudit({
      ...auditFromReq(req),
      action: "case.create",
      resource: "CaseRecord",
      resourceId: String(record._id),
      changes: { title, serviceKey: service.key, priority: input.priority }
    }, req),
    User.find({
      organizationId: req.auth!.organizationId,
      active: true,
      $or: [
        { role: { $in: ["manager", "org_admin", "platform_admin"] } },
        { role: "agent", team: service.team }
      ]
    })
      .select("_id")
      .lean()
  ]);
  lap("audit_and_recipients");

  await notifyMany(
    triageRecipients.map((recipient) => String(recipient._id)),
    {
      organizationId: req.auth!.organizationId,
      type: "case_updated",
      title: `Hồ sơ ${record.code} cần xác nhận phân luồng`,
      message: `Yêu cầu "${title}" được tiếp nhận tại ${service.team}; cần nhân viên xác nhận phân luồng.`,
      relatedCaseId: String(record._id),
      actionUrl: `/cases/${record._id}`
    }
  );
  lap("notify");
  const ruledUrgent = suggestPriority({ text: `${title}. ${input.description}`, category: classification.label, relatedOpenCases: similar.length }).priority === "urgent";
  if (input.priority === "urgent" || ruledUrgent) await pushUrgentCase({
    organizationId: req.auth!.organizationId, caseId: String(record._id), code: record.code, team: service.team,
    actorId: req.auth!.id, suggested: input.priority !== "urgent"
  });

  lap("push_urgent");
  const serverTiming = formatServerTiming(req.stageTimings);
  if (serverTiming) res.set("Server-Timing", serverTiming);
  res.status(201).json({ case: presentCase(record, req.auth!), similar: isAiHidden(req.auth) ? [] : similar });
});

/* ── Case Detail ── */

casesRouter.get("/cases/:id", validateObjectId("id"), async (req, res) => {
  const filter: any = { _id: req.params.id, ...caseScope(req.auth!) };
  const record = await CaseRecord.findOne(filter).lean<any>();
  if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
  await recordStudyOpen(req.auth!, String(record._id));
  const mergedCases = await CaseRecord.find({ ...caseScope(req.auth!), mergedIntoId: record._id })
    .select("code title status mergedAt").sort({ mergedAt: -1 }).limit(100).lean();
  // Staff need a way to call the person who reported; residents never see anyone's number here.
  const requester = req.auth!.role === "requester" ? null : await User.findOne({ _id: record.requesterId, organizationId: req.auth!.organizationId, role: "requester" })
    .select("phone").lean<{ phone?: string }>();
  res.json({ case: presentCase({ ...record, mergedCases }, req.auth!), requesterPhone: requester?.phone || "" });
});

/* ── Update Case ── */

/* ── Incidents ── */

casesRouter.get(
  "/incidents",
  requireRoles("agent", "manager", "org_admin", "platform_admin"),
  async (req, res) => {
    const incidents = await Incident.find({
      organizationId: req.auth!.organizationId,
      ...(req.auth!.role === "agent" ? { team: req.auth!.team } : {})
    })
      .sort({ detectedAt: -1 })
      .populate({ path: "caseIds", select: "code title status priority unitCode", match: caseScope(req.auth!) })
      .lean();
    res.json({ incidents });
  }
);
casesRouter.use(incidentActions);
casesRouter.use(rentalRouter);

/* ── Services (read) ── */

casesRouter.get("/services", async (req, res) => {
  const includeInactive = isAdmin(req.auth) && req.query.includeInactive === "true";
  const services = await ServiceDefinition.find({
    organizationId: req.auth!.organizationId,
    ...(includeInactive ? {} : { active: true })
  })
    .sort({ name: 1 })
    .lean();
  res.json({ services });
});

/* ── Users (read) ── */

casesRouter.get(
  "/users",
  requireRoles("agent", "manager", "org_admin", "platform_admin"),
  async (req, res) => {
    const includeInactive = isAdmin(req.auth) && req.query.includeInactive === "true";
    // Optional role filter, so pages that only need agents do not download every resident.
    const role = z.enum(USER_ROLES).optional().parse(req.query.role);
    const users = await User.find({ organizationId: req.auth!.organizationId, ...(includeInactive ? {} : { active: true }),
      ...(role ? { role } : {}),
      ...(req.auth!.role === "agent" ? { role: "agent", team: req.auth!.team } : {}) })
      .sort({ role: 1, name: 1 })
      .lean<PublicUserSource[]>();
    // Study assignment (participant code, AI condition) is for the facilitating admin only: peers
    // must not be able to link a colleague's identity to a pseudonymous code or condition.
    const seesStudy = isAdmin(req.auth);
    res.json({ users: users.map((user) => {
      const value = publicUser(user);
      if (seesStudy || value.id === req.auth!.id) return value;
      const { aiSuggestionsHidden: _hidden, studyCode: _code, ...rest } = value;
      return rest;
    }) });
  }
);
