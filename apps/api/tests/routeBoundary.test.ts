import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Server } from "node:http";

const outbox = vi.hoisted(() => ({ mail: [] as Array<{ to: string }>, push: [] as Array<{ users: string[] }> }));
vi.mock("../src/services/aiClient.js", async original => ({
  ...await original<typeof import("../src/services/aiClient.js")>(),
  classifyText: async () => ({ modelVersion: "test", label: "water", confidence: 0.9, summary: "Rò nước", extracted: {}, topCandidates: [], provider: "ml-service" }),
  findSimilarCases: async () => [],
  findRelatedCases: async () => [],
  predictSla: async () => ({ riskScore: 0.5, riskLevel: "medium", factors: ["NOIBO tổ đang quá tải"] }),
  retrieveKnowledge: async (_query: string, articles: Array<{ id: string; title: string; content: string; sourceLabel: string }>) => ({
    answer: articles.map(item => item.content).join(" "),
    citations: articles.map(item => ({ id: item.id, title: item.title, sourceLabel: item.sourceLabel, excerpt: item.content, score: 0.9 }))
  })
}));
vi.mock("express-rate-limit", () => ({ default: () => (_req: unknown, _res: unknown, next: () => void) => next() }));
vi.mock("../src/services/emailOutbox.js", async original => ({
  ...await original<typeof import("../src/services/emailOutbox.js")>(),
  enqueueEmail: async (payload: { to: string }) => { outbox.mail.push(payload); }
}));
vi.mock("../src/services/push.js", async original => ({
  ...await original<typeof import("../src/services/push.js")>(),
  queuePush: (_organizationId: string, users: string[], message: object) => { outbox.push.push({ users, ...message }); }
}));

const secret = "route-boundary-test-secret-not-for-production";
const password = "MatKhauThu123!";
const internalMark = "NOIBO";
const missingId = "0123456789abcdef01234567";
let database: MongoMemoryReplSet, server: Server, base = "", uploads = "", qrToken = "";
let models: typeof import("../src/models.js");
let rental: typeof import("../src/models/rental.js");
let routes: string[] = [];
let org: any;
const people: Record<string, any> = {};
const ids: Record<string, string> = {};

const bearer = (user: any) => jwt.sign({ id: String(user._id), organizationId: String(user.organizationId), tokenVersion: 0 }, secret, { expiresIn: "1h" });
async function send(who: string, method: string, path: string, body?: string | Uint8Array<ArrayBuffer>, headers: Record<string, string> = {}) {
  const response = await fetch(`${base}/api${path}`, { method, body, redirect: "manual",
    headers: { "Content-Type": "application/json", ...(who === "guest" ? {} : { Authorization: `Bearer ${bearer(people[who])}` }), ...headers } });
  const text = await response.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch { parsed = null; }
  return { status: response.status, text, body: parsed };
}
const call = (who: string, method: string, path: string, body?: unknown) => send(who, method, path, body === undefined ? undefined : JSON.stringify(body));
const upload = (who: string, caseId: string, name: string, internal?: boolean) => send(who, "POST", `/cases/${caseId}/attachments`,
  new Uint8Array(Buffer.from(`%PDF-1.4 ${name}`)),
  { "Content-Type": "application/octet-stream", "X-Filename": encodeURIComponent(name), ...(internal === undefined ? {} : { "X-Internal": String(internal) }) });

function listRoutes(router: any, prefix = ""): string[] {
  return router.stack.flatMap((layer: any) => {
    if (layer.route) return Object.keys(layer.route.methods).map(method => `${method.toUpperCase()} ${prefix}${layer.route.path === "/" ? "" : layer.route.path}`);
    if (!layer.handle?.stack) return [];
    return listRoutes(layer.handle, prefix + (layer.slash ? "" : ["/notifications", "/analytics", "/system"].find(item => layer.match(item)) || "/unknown-mount"));
  });
}

beforeAll(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 120000 }] });
  uploads = await mkdtemp(join(tmpdir(), "caseflow-boundary-"));
  for (const [key, value] of Object.entries({ MONGODB_URI: database.getUri(), MONGODB_DB: "caseflow_boundary_test", JWT_SECRET: secret, AUTO_SEED: "false",
    API_RATE_LIMIT_PER_MINUTE: "10000", OAUTH_RATE_LIMIT_PER_MINUTE: "10000", CASE_TRIAGE_MODE: "background", UPLOAD_DIR: uploads })) vi.stubEnv(key, value);
  const { app } = await import("../src/app.js");
  const { apiRouter } = await import("../src/routes.js");
  const { signQrToken } = await import("../src/services/qrIntake.js");
  models = await import("../src/models.js");
  rental = await import("../src/models/rental.js");
  routes = listRoutes(apiRouter);
  await mongoose.connect(database.getUri(), { dbName: "caseflow_boundary_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  org = await models.Organization.create({ slug: "ranh-gioi", name: "Ranh giới", settings: { serviceDomain: "rental" } });
  const passwordHash = await bcrypt.hash(password, 4);
  for (const [key, role] of [["admin", "org_admin"], ["manager", "manager"], ["agent", "agent"], ["resident", "requester"],
    ["neighbour", "requester"], ["spare", "requester"], ["target", "agent"]]) {
    people[key] = await models.User.create({ organizationId: org._id, email: `${key}@ranhgioi.test`, name: key, role, team: role === "agent" ? "Kỹ thuật" : "", passwordHash, active: true,
      ...(key === "agent" ? { leaveRequests: [{ start: "2027-01-04", end: "2027-01-05", reason: `${internalMark} việc gia đình`, status: "pending" }] } : {}) });
  }
  await models.ServiceDefinition.create([
    { organizationId: org._id, key: "water", name: "Cấp thoát nước", category: "water", team: "Kỹ thuật", slaHours: 24, active: true },
    { organizationId: org._id, key: "general_support", name: "Hỗ trợ chung", category: "general_support", team: "Kỹ thuật", slaHours: 48, active: true }
  ]);
  await rental.RentalProperty.create({ organizationId: org._id, code: "TOWER-A", name: "Tòa A", active: true });
  const [unit] = await rental.RentalUnit.create([
    { organizationId: org._id, propertyCode: "TOWER-A", code: "A301", residentIds: [people.resident._id], qrEnabled: true, qrVersion: 1, statusNote: `${internalMark} chậm bàn giao` },
    { organizationId: org._id, propertyCode: "TOWER-A", code: "A302", residentIds: [people.neighbour._id], statusNote: `${internalMark} nợ phí` }
  ]);
  qrToken = signQrToken(String(org._id), String(unit._id), 1);
  await rental.RentalAsset.create({ organizationId: org._id, propertyCode: "TOWER-A", unitCode: "A301", code: "VOI-01", name: "Vòi bếp", category: "water", active: true });
}, 180000);

afterAll(async () => {
  server?.close();
  await mongoose.disconnect();
  await database?.stop();
  if (uploads) await rm(uploads, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

const place = { propertyCode: "TOWER-A", unitCode: "A301" };
const makeCase = (extra: Record<string, unknown> = {}) => models.CaseRecord.create({ organizationId: org._id, code: `RG-${new mongoose.Types.ObjectId()}`.toUpperCase(),
  title: "Vòi nước rò", description: "Vòi nước trong bếp rò liên tục", serviceKey: "water", category: "water", requesterId: people.resident._id, requesterName: "resident",
  team: "Kỹ thuật", status: "triaged", dueAt: new Date(Date.now() + 86_400_000), ...place, ai: { classification: "water", reviewStatus: "confirmed" }, ...extra });

describe("what a resident can read", () => {
  it("never returns internal notes, files or staff details from any endpoint", async () => {
    const created = await call("resident", "POST", "/cases", { ...place, title: "Vòi nước bếp bị rò", description: "Vòi nước trong bếp rò liên tục từ sáng nay", serviceKey: "water" });
    expect(created.status).toBe(201);
    ids.case = created.body.case._id;
    const staffSteps = [
      await call("manager", "PATCH", `/cases/${ids.case}`, { confirmAi: true, serviceKey: "water", priority: "high", assigneeId: String(people.agent._id) }),
      await call("manager", "PATCH", `/cases/${ids.case}`, { priority: "normal", priorityReason: `${internalMark} cư dân báo quá mức` }),
      await call("agent", "POST", `/cases/${ids.case}/comments`, { body: `${internalMark} gọi trước khi lên`, internal: true }),
      await call("agent", "POST", `/cases/${ids.case}/comments`, { body: "Kỹ thuật sẽ lên lúc 15 giờ", internal: false }),
      await upload("agent", ids.case, `${internalMark}-bien-ban.pdf`, true),
      await upload("agent", ids.case, `${internalMark}-mac-dinh.pdf`),
      await upload("agent", ids.case, "anh-hien-truong.pdf", false)
    ];
    expect(staffSteps.map(step => step.status)).toEqual([200, 200, 201, 201, 201, 201, 201]);
    ids.internalFile = staffSteps[4].body.attachment._id;
    ids.publicFile = staffSteps[6].body.attachment._id;
    ids.neighbourCase = String((await makeCase({ title: `${internalMark} căn bên cạnh`, requesterId: people.neighbour._id, requesterName: "neighbour", unitCode: "A302" }))._id);
    ids.qrCase = String((await makeCase({ channel: "qr",
      intakeVerification: { status: "verified", reporterName: "Khách", reporterPhone: "0912345678", verifiedByName: "manager", note: `${internalMark} đã gọi chủ hộ` },
      events: [{ type: "intake_verified", label: "Đã xác minh người gửi: resident", actorName: "manager", metadata: { note: `${internalMark} đã gọi chủ hộ` } }] }))._id);
    const article = (title: string, extra: object) => ({ organizationId: org._id, title, content: `${title}. Khóa van tổng trước khi báo kỹ thuật.`, category: "water",
      sourceLabel: "Ban quản lý", status: "published", audience: "all", version: "1.0", active: true, ...extra });
    const [staffArticle, draft] = await models.KnowledgeArticle.create([
      article(`${internalMark} quy trình`, { audience: "staff" }), article(`${internalMark} bản nháp`, { status: "draft" }),
      article(`${internalMark} hết hiệu lực`, { expiresAt: new Date(Date.now() - 1000) }), article("Khóa van nước khi rò", {})]);
    ids.staffArticle = String(staffArticle._id);
    ids.draft = String(draft._id);
    const incident = await call("manager", "POST", "/incidents", { caseCode: created.body.case.code, title: `${internalMark} trục nước tòa A` });
    ids.incident = incident.body.id;
    expect((await call("manager", "PATCH", `/incidents/${ids.incident}`, { version: 0, ownerId: String(people.agent._id), appointmentAt: null, severity: "high",
      status: "investigating", resolution: "", rootCause: `${internalMark} ống cũ` })).status).toBe(204);
    const task = await call("manager", "PUT", "/rental/tasks/phieu-kiem-thu-0001", { assetCode: "VOI-01", caseCode: created.body.case.code, title: `${internalMark} thay gioăng`,
      dueAt: new Date(Date.now() + 86_400_000).toISOString(), assigneeId: String(people.agent._id) });
    expect(task.status).toBeLessThan(300);
    ids.task = String((await rental.MaintenanceTask.findOne({ organizationId: org._id }))._id);

    const candidates = [...Object.values(ids), String(people.agent._id), missingId];
    const paths = routes.filter(route => route.startsWith("GET ")).flatMap(route => {
      const path = route.slice(4).replace(":property", "TOWER-A").replace(":version", "1.0").replace(":token", qrToken);
      if (path.includes(":code")) return ["A301", "A302", "VOI-01"].map(code => path.replace(":code", code));
      return path.includes(":") ? candidates.map(id => path.replace(/:(caseId|id)/, id)) : [path];
    });
    paths.push(`/cases?search=${internalMark}`, "/cases?mine=false&queue=team", "/cases?status=open&includeCounts=true", `/knowledge?search=${internalMark}`, `/knowledge?id=${ids.staffArticle}`);
    const readAs = async (who: string) => {
      const seen: Record<string, { status: number; leaked: boolean }> = {};
      for (const path of paths) {
        const { status, text } = await send(who, "GET", path);
        seen[path] = { status, leaked: text.includes(internalMark) };
      }
      return seen;
    };
    const residentView = await readAs("resident");
    expect(Object.entries(residentView).filter(([, item]) => item.leaked).map(([path]) => path)).toEqual([]);
    expect(Object.entries(residentView).filter(([, item]) => item.status >= 500 && item.status !== 503).map(([path]) => path)).toEqual([]);
    expect(residentView[`/cases/${ids.case}`].status).toBe(200);
    expect(residentView[`/cases/${ids.neighbourCase}`].status).toBe(404);
    expect(residentView[`/attachments/${ids.internalFile}/download`].status).toBe(404);
    expect(residentView[`/attachments/${ids.publicFile}/download`].status).toBe(200);
    const staffView = await readAs("manager");
    for (const path of [`/cases/${ids.case}`, `/cases/${ids.case}/attachments`, "/cases", "/knowledge", "/dashboard", "/rental/tasks", "/rental/units", "/personnel/leaves"]) {
      expect([path, staffView[path]]).toEqual([path, { status: 200, leaked: true }]);
    }

    const caseForResident = (await call("resident", "GET", `/cases/${ids.case}`)).body.case;
    for (const field of ["riskScore", "riskFactors", "humanCorrectedLabel", "reviewedByName", "assistant"]) expect(caseForResident.ai).not.toHaveProperty(field);
    expect(caseForResident.comments.map((comment: any) => comment.body)).toEqual(["Kỹ thuật sẽ lên lúc 15 giờ"]);
    expect((await call("resident", "GET", `/cases/${ids.case}/attachments`)).body.attachments.map((file: any) => file.originalName)).toEqual(["anh-hien-truong.pdf"]);
  });

  it("keeps internal content out of replies, searches, notifications, pushes and email", async () => {
    await call("agent", "PATCH", `/cases/${ids.case}`, { status: "in_progress" });
    await call("agent", "PATCH", `/cases/${ids.case}`, { status: "resolved", resolutionNote: "Đã thay gioăng, vòi không còn rò" });
    const answers = [
      await call("resident", "POST", `/cases/${ids.case}/satisfaction`, { rating: 5, comment: "Ổn" }),
      await call("resident", "POST", `/cases/${ids.case}/close`),
      await call("resident", "POST", `/cases/${ids.case}/reopen`),
      await call("resident", "POST", `/cases/${ids.case}/comments`, { body: "Vòi lại rò nhẹ" }),
      await call("resident", "POST", "/knowledge/search", { query: "khóa van nước" }),
      await call("resident", "POST", "/recommendations", { text: "Vòi nước trong bếp rò liên tục" }),
      await call("resident", "POST", "/ai/analyze-intake", { text: "Vòi nước trong bếp rò liên tục", ...place }),
      await call("resident", "GET", "/notifications?limit=50")
    ];
    expect(answers.map(answer => answer.status)).toEqual([200, 200, 200, 201, 200, 200, 200, 200]);
    expect(answers.filter(answer => answer.text.includes(internalMark))).toEqual([]);
    const resident = String(people.resident._id);
    const notices = await models.Notification.find({ userId: resident }).lean();
    expect(notices.length).toBeGreaterThan(2);
    expect(JSON.stringify(notices)).not.toContain(internalMark);
    const mail = outbox.mail.filter(item => item.to === people.resident.email);
    expect(mail.length).toBeGreaterThan(0);
    expect(JSON.stringify(mail)).not.toContain(internalMark);
    expect(JSON.stringify(outbox.push.filter(item => item.users.includes(resident)))).not.toContain(internalMark);
  });

  it("refuses internal writes and changes to other people's cases", async () => {
    expect((await call("resident", "POST", `/cases/${ids.case}/comments`, { body: "Thử ghi chú", internal: true })).status).toBe(403);
    expect((await upload("resident", ids.case, "thu.pdf", true)).status).toBe(403);
    expect((await call("resident", "PATCH", `/cases/${ids.case}`, { priority: "urgent" })).status).toBe(403);
    expect((await call("resident", "POST", `/cases/${ids.neighbourCase}/comments`, { body: "Hồ sơ của người khác" })).status).toBe(404);
    expect((await call("resident", "POST", "/cases", { propertyCode: "TOWER-A", unitCode: "A302", description: "Căn không phải của tôi", serviceKey: "water" })).status).toBe(403);
  });
});

type Write = { as: string; path: string; body?: Record<string, unknown>; refused?: boolean };
async function writeTable(): Promise<Record<string, Write>> {
  const open = await makeCase({ title: "Hồ sơ gửi dữ liệu hỏng" });
  const twin = await makeCase({ title: "Hồ sơ gộp thử" });
  const resolved = await makeCase({ status: "resolved", resolvedAt: new Date(), assigneeId: people.agent._id });
  const pending = await makeCase({ channel: "qr", intakeVerification: { status: "pending", reporterName: "Khách", reporterPhone: "0912345678" } });
  const incidentCase = await makeCase({ title: "Hồ sơ sự cố" });
  const linkable = await makeCase({ title: "Hồ sơ cùng sự cố" });
  const incident = await models.Incident.create({ organizationId: org._id, code: `INC-${new mongoose.Types.ObjectId()}`, title: "Sự cố thử", team: "Kỹ thuật",
    propertyCode: "TOWER-A", caseIds: [incidentCase._id] });
  const article = await models.KnowledgeArticle.create({ organizationId: org._id, title: "Tài liệu thử", content: "Nội dung đủ dài để kiểm tra dữ liệu", category: "water", sourceLabel: "Ban quản lý" });
  const service = await models.ServiceDefinition.create({ organizationId: org._id, key: "thu_nghiem", name: "Dịch vụ thử", category: "general_support", team: "Kỹ thuật", slaHours: 8, active: true });
  const task = await rental.MaintenanceTask.findOne({ organizationId: org._id });
  const file = await models.Attachment.findOne({ organizationId: org._id });
  const notice = await models.Notification.create({ organizationId: org._id, userId: people.manager._id, type: "system", title: "Thử" });
  const agent = await models.User.findById(people.agent._id);
  const { Recommendation } = await import("../src/models/recommendation.js");
  const advice = await Recommendation.create({ organizationId: org._id, userId: people.manager._id, caseId: open._id,
    items: [{ action: "ask", reason: "Thiếu ảnh", content: "Xin ảnh" }], expiresAt: new Date(Date.now() + 900000) });
  const agentId = String(people.agent._id), targetId = String(people.target._id), future = new Date(Date.now() + 86_400_000).toISOString();
  const account = { organizationSlug: "ranh-gioi", email: "khong-co@ranhgioi.test" };
  return {
    "POST /auth/login": { as: "guest", path: "/auth/login", refused: true, body: { ...account, password, remember: true } },
    "POST /auth/refresh": { as: "guest", path: "/auth/refresh", refused: true },
    "POST /auth/google/exchange": { as: "guest", path: "/auth/google/exchange", refused: true, body: { ticket: "a".repeat(64) } },
    "POST /auth/password-reset/request": { as: "guest", path: "/auth/password-reset/request", body: account },
    "POST /auth/password-reset/confirm": { as: "guest", path: "/auth/password-reset/confirm", refused: true, body: { organizationSlug: "ranh-gioi", token: "a".repeat(64), password } },
    "POST /public/qr/:token/reports": { as: "guest", path: `/public/qr/${qrToken}/reports`,
      body: { name: "Nguyễn Văn A", phone: "0912345678", description: "Nước rò ở hành lang tầng ba", category: "water" } },
    "POST /ai/analyze-intake": { as: "resident", path: "/ai/analyze-intake", body: { text: "Vòi nước trong bếp rò liên tục", ...place } },
    "POST /cases": { as: "resident", path: "/cases", body: { ...place, assetCode: "VOI-01", title: "Vòi nước rò", description: "Vòi nước trong bếp rò liên tục",
      serviceKey: "water", priority: "normal", channel: "portal", customFields: {}, requesterId: String(people.resident._id) } },
    "PATCH /cases/:id": { as: "manager", path: `/cases/${open._id}`, body: { status: "in_progress", priority: "high", assigneeId: agentId, team: "Kỹ thuật", serviceKey: "water",
      confirmAi: true, title: "Vòi nước bếp rò", resolutionNote: "Đã thay gioăng vòi", waitingReason: "Chờ cư dân hẹn", priorityReason: "Đã xem tại chỗ", closureNote: "Không liên hệ được" } },
    "POST /cases/:id/comments": { as: "agent", path: `/cases/${open._id}/comments`, body: { body: "Đã nhận việc", internal: false } },
    "POST /cases/:id/satisfaction": { as: "resident", path: `/cases/${resolved._id}/satisfaction`, body: { rating: 4, comment: "Tốt" } },
    "POST /cases/:id/close": { as: "resident", path: `/cases/${resolved._id}/close` },
    "POST /cases/:id/reopen": { as: "resident", path: `/cases/${resolved._id}/reopen` },
    "POST /cases/:id/assistant": { as: "manager", path: `/cases/${open._id}/assistant` },
    "POST /cases/:id/intake-verification": { as: "manager", path: `/cases/${pending._id}/intake-verification`,
      body: { decision: "verified", residentId: String(people.resident._id), note: "Đã gọi xác minh" } },
    "POST /cases/:id/merge": { as: "manager", path: `/cases/${twin._id}/merge`, body: { targetId: String(open._id), reason: "duplicate_submission" } },
    "POST /cases/:caseId/attachments": { as: "agent", path: `/cases/${open._id}/attachments`, refused: true },
    "POST /incidents": { as: "manager", path: "/incidents", body: { caseCode: open.code, title: "Trục nước tòa A" } },
    "PATCH /incidents/:id": { as: "manager", path: `/incidents/${incident._id}`,
      body: { version: 0, ownerId: agentId, appointmentAt: future, severity: "high", status: "investigating", resolution: "Đang khóa van", rootCause: "Ống cũ" } },
    "PUT /incidents/:id/cases": { as: "manager", path: `/incidents/${incident._id}/cases`, body: { caseCode: linkable.code, linked: true } },
    "POST /knowledge/search": { as: "resident", path: "/knowledge/search", body: { query: "khóa van nước", generate: false } },
    "POST /knowledge": { as: "admin", path: "/knowledge", body: { title: "Tài liệu mới", content: "Nội dung đủ dài để kiểm tra", category: "water", tags: ["nước"], sourceLabel: "Ban quản lý",
      sourceUrl: "https://example.test/huong-dan", version: "1.0", effectiveAt: new Date().toISOString(), expiresAt: future, status: "draft", audience: "staff" } },
    "PATCH /knowledge/:id": { as: "admin", path: `/knowledge/${article._id}`, body: { title: "Tài liệu sửa", content: "Nội dung sửa đủ dài để kiểm tra", category: "water", tags: ["nước"],
      sourceLabel: "Ban quản lý", sourceUrl: "https://example.test/ban-sua", version: "1.1", effectiveAt: new Date().toISOString(), expiresAt: future, status: "draft", audience: "staff",
      expectedUpdatedAt: article.updatedAt.toISOString() } },
    "POST /recommendations": { as: "manager", path: "/recommendations", body: { caseId: String(open._id), text: "Vòi nước trong bếp rò liên tục", serviceKey: "water", customFields: {} } },
    "POST /recommendations/overview": { as: "manager", path: "/recommendations/overview" },
    "PATCH /recommendations/:id/items/:itemId": { as: "manager", path: `/recommendations/${advice._id}/items/${advice.items[0]._id}`, body: { decision: "dismissed", reason: "not_applicable" } },
    "PUT /rental/emergency-contact": { as: "manager", path: "/rental/emergency-contact", body: { phone: "0912 345 678" } },
    "PUT /rental/catalog": { as: "manager", path: "/rental/catalog", body: { kind: "unit", propertyCode: "TOWER-A", code: "A303", floor: "3", residentIds: [String(people.spare._id)] } },
    "POST /rental/units/:property/:code/qr": { as: "manager", path: "/rental/units/TOWER-A/A302/qr" },
    "PATCH /rental/units/:property/:code/status": { as: "manager", path: "/rental/units/TOWER-A/A302/status",
      body: { occupancyStatus: "notice", readinessStatus: "needs_cleaning", availableFrom: future, releaseResidents: false, note: "Khách báo trả phòng" } },
    "PUT /rental/tasks/:key": { as: "manager", path: "/rental/tasks/phieu-kiem-thu-0002", body: { assetCode: "VOI-01", caseCode: open.code, title: "Thay gioăng", dueAt: future, assigneeId: agentId } },
    "PATCH /rental/tasks/:id": { as: "agent", path: `/rental/tasks/${task._id}`, body: { version: 0, status: "in_progress", result: "Đang làm" } },
    "PATCH /personnel/:id": { as: "manager", path: `/personnel/${targetId}`, body: { employeeCode: "NV-09", title: "Kỹ thuật viên", phone: "0912345678", skills: ["water"], maxCaseload: 12,
      employmentStatus: "working", joinedAt: "2026-01-05", workingDays: [1, 2], workStart: "08:00", workEnd: "17:00" } },
    "PATCH /personnel/:id/schedule": { as: "manager", path: `/personnel/${targetId}/schedule`, body: { workingDays: [1, 2, 3], workStart: "08:00", workEnd: "17:00" } },
    "POST /personnel/leaves": { as: "agent", path: "/personnel/leaves", body: { start: "2027-02-01", end: "2027-02-02", reason: "Việc gia đình" } },
    "PATCH /personnel/:id/leaves/:leaveId": { as: "manager", path: `/personnel/${agentId}/leaves/${agent.leaveRequests[0]._id}`, body: { status: "approved", reviewNote: "Đồng ý" } },
    "PATCH /profile": { as: "spare", path: "/profile", body: { name: "Người thử", phone: "0912345678", avatarColor: "#155c4d" } },
    "POST /profile/change-password": { as: "spare", path: "/profile/change-password", refused: true, body: { currentPassword: "sai-mat-khau", newPassword: "MatKhauMoi456!" } },
    "POST /profile/mfa/setup": { as: "spare", path: "/profile/mfa/setup", refused: true, body: { password: "sai-mat-khau" } },
    "POST /profile/mfa/enable": { as: "spare", path: "/profile/mfa/enable", refused: true, body: { code: "123456" } },
    "POST /profile/mfa/verify": { as: "spare", path: "/profile/mfa/verify", refused: true, body: { code: "123456" } },
    "PUT /push/devices": { as: "agent", path: "/push/devices", refused: true, body: { token: "t".repeat(40) } },
    "DELETE /push/devices": { as: "agent", path: "/push/devices", body: { token: "t".repeat(40) } },
    "PATCH /notifications/:id/read": { as: "manager", path: `/notifications/${notice._id}/read` },
    "POST /notifications/read-all": { as: "manager", path: "/notifications/read-all" },
    "DELETE /notifications/cleanup": { as: "manager", path: "/notifications/cleanup" },
    "POST /services": { as: "admin", path: "/services", body: { key: "dich_vu_moi", name: "Dịch vụ mới", description: "Mô tả", category: "water", team: "Kỹ thuật", slaHours: 8,
      escalationHours: 4, autoAssign: false, requiredFields: ["Tầng"], sortOrder: 1 } },
    "PATCH /services/:id": { as: "admin", path: `/services/${service._id}`, body: { name: "Dịch vụ sửa", description: "Mô tả", category: "water", team: "Kỹ thuật", slaHours: 8,
      escalationHours: 4, autoAssign: false, requiredFields: ["Tầng"], sortOrder: 1, active: true } },
    "DELETE /services/:id": { as: "admin", path: `/services/${service._id}` },
    "POST /users": { as: "admin", path: "/users", body: { name: "Nhân viên mới", email: "moi@ranhgioi.test", password, role: "agent", team: "Kỹ thuật", title: "Kỹ thuật viên",
      phone: "0912345678", skills: ["water"], maxCaseload: 10, personnelManager: false, avatarColor: "#155c4d" } },
    "POST /users/import": { as: "admin", path: "/users/import", body: { csv: "name,email,role,team\nNguyễn Văn B,b-nhap@ranhgioi.test,agent,Kỹ thuật", confirm: false } },
    "PATCH /users/:id": { as: "admin", path: `/users/${targetId}`, body: { name: "Đổi tên", role: "agent", team: "Kỹ thuật", title: "Tổ viên", phone: "0912345678", skills: ["water"],
      maxCaseload: 10, personnelManager: false, avatarColor: "#155c4d", active: true } },
    "PATCH /users/:id/ai-visibility": { as: "admin", path: `/users/${targetId}/ai-visibility`, body: { aiSuggestionsHidden: true, studyCode: "p77" } },
    "PATCH /users/:id/password": { as: "admin", path: `/users/${targetId}/password`, body: { password: "MatKhauCap789!" } },
    "POST /system/jobs/:id/retry": { as: "admin", path: `/system/jobs/${open._id}/retry`, refused: true, body: { kind: "triage" } },
    "DELETE /knowledge/:id": { as: "admin", path: `/knowledge/${article._id}` },
    "DELETE /attachments/:id": { as: "agent", path: `/attachments/${file._id}`, body: { reason: "uploaded_by_mistake" } },
    "DELETE /rental/units/:property/:code/qr": { as: "manager", path: "/rental/units/TOWER-A/A302/qr" },
    "POST /auth/logout": { as: "spare", path: "/auth/logout" },
    "POST /auth/logout-all": { as: "spare", path: "/auth/logout-all" }
  };
}

function wrongValues(value: unknown): unknown[] {
  if (typeof value === "string") return [{ a: 1 }, [[1]], 7, true, "x".repeat(120_000)];
  if (typeof value === "number") return [{ a: 1 }, [[1]], "7", 1.5];
  if (typeof value === "boolean") return [{ a: 1 }, [[1]], "true", 1];
  if (Array.isArray(value)) return [{ a: 1 }, "x", [{ a: 1 }], Array(5000).fill("x".repeat(20))];
  return ["x", 7, { a: 1 }, [1]];
}

describe("invalid data sent to write endpoints", () => {
  it("rejects every broken field on every write endpoint without a server error", async () => {
    const table = await writeTable();
    expect(Object.keys(table).sort()).toEqual(routes.filter(route => !route.startsWith("GET ")).sort());
    const problems: string[] = [];
    for (const [route, spec] of Object.entries(table)) {
      if (!spec.body) continue;
      const method = route.split(" ")[0];
      for (const raw of ["[]", "{\"a\":", "\"chuỗi\""]) {
        const { status } = await send(spec.as, method, spec.path, raw);
        if (status !== 400) problems.push(`${status} ${route} thân ${raw}`);
      }
      for (const [field, value] of Object.entries(spec.body)) {
        for (const wrong of [...wrongValues(value), { $ne: null }]) {
          const { status } = await call(spec.as, method, spec.path, { ...spec.body, [field]: wrong });
          if (status !== 400 && !(status === 422 && typeof wrong === "string")) problems.push(`${status} ${route} ${field}=${JSON.stringify(wrong).slice(0, 40)}`);
        }
      }
    }
    expect(problems).toEqual([]);
    for (const [route, spec] of Object.entries(table)) {
      const valid = await call(spec.as, route.split(" ")[0], spec.path, spec.body);
      if (valid.status >= 500 || valid.status >= 400 !== Boolean(spec.refused)) problems.push(`${valid.status} ${route} dữ liệu đúng: ${valid.text.slice(0, 200)}`);
    }
    expect(problems).toEqual([]);
  }, 180000);

  it("answers unknown or broken identifiers and queries with a client error", async () => {
    const problems: string[] = [];
    const answersNull = "GET /rental/catalog/units/:property/:code";
    const queries = ["page=abc&limit=abc&skip=abc", "page=-5&limit=999999", "page=1&page=2", "status=la&priority=la&queue=la", "status=new&status=closed", "search[$ne]=x&status[$gt]=",
      `search=${"x".repeat(5000)}`, "search=(((&q=(((", "from=khong&to=khong&days=khong", "propertyCode=<b>&unitCode=<b>", "id=x", "view=la&sort=la&order=la"];
    for (const route of routes) {
      const [method, path] = route.split(" ");
      if (path.startsWith("/auth/")) continue;
      const attempts = path.includes(":")
        ? ["x", missingId, "%00", "..%2F..%2Fetc", encodeURIComponent("{\"$ne\":null}"), "a".repeat(3000)].map(value => path.replace(/:[A-Za-z]+/g, value))
        : method === "GET" ? queries.map(query => `${path}?${query}`) : [];
      for (const attempt of attempts) {
        const { status } = await send("admin", method, attempt, method === "GET" ? undefined : "{}");
        if (status >= 500 && path !== "/system/status") problems.push(`${status} ${method} ${attempt.slice(0, 90)}`);
        if (path.includes(":") && status < 400 && route !== answersNull) problems.push(`${status} ${method} ${attempt.slice(0, 90)}`);
      }
    }
    expect(problems).toEqual([]);
  }, 180000);

  it("ignores fields a caller is not allowed to set", async () => {
    const record = await makeCase({ priority: "normal" });
    const result = await call("manager", "PATCH", `/cases/${record._id}`, { title: "Đổi tiêu đề", organizationId: missingId, requesterId: missingId, code: "GIA-MAO", satisfaction: 5 });
    expect(result.status).toBe(200);
    const stored = await models.CaseRecord.findById(record._id).lean() as any;
    expect([String(stored.organizationId), String(stored.requesterId), stored.code, stored.satisfaction]).toEqual([String(org._id), String(people.resident._id), record.code, null]);
    const created = await call("resident", "POST", "/cases", { ...place, description: "Vòi nước trong bếp rò liên tục", serviceKey: "water", priority: "urgent" });
    expect(created.body.case.priority).toBe("normal");
    expect((await call("resident", "POST", "/cases", { ...place, description: "Vòi nước trong bếp rò liên tục", status: "closed" })).status).toBe(400);
  });
});
