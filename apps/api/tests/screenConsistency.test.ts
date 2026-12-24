import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import type { Server } from "node:http";

const classified = vi.hoisted(() => [] as string[]);
vi.mock("../src/services/aiClient.js", async original => ({
  ...await original<typeof import("../src/services/aiClient.js")>(),
  classifyText: async (text: string) => {
    classified.push(text);
    return { modelVersion: "test", label: "water", confidence: 0.9, summary: text, extracted: {}, topCandidates: [], provider: "ml-service" };
  },
  findSimilarCases: async () => [],
  findRelatedCases: async () => [],
  predictSla: async (input: { priority: string }) => input.priority === "urgent"
    ? { riskScore: 0.9, riskLevel: "high", factors: ["Thời hạn còn lại rất ngắn"] }
    : { riskScore: 0.1, riskLevel: "low", factors: [] }
}));

const secret = "screen-consistency-test-secret-not-for-production";
let database: MongoMemoryServer, server: Server, base = "";
let models: typeof import("../src/models.js");
let org: any;
const people: Record<string, any> = {};
const place = { propertyCode: "TOWER-A", unitCode: "A301" };

const bearer = (user: any) => jwt.sign({ id: String(user._id), organizationId: String(user.organizationId), tokenVersion: 0 }, secret, { expiresIn: "7d" });
async function call(who: string, method: string, path: string, body?: unknown) {
  const response = await fetch(`${base}/api${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer(people[who])}` } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
let sequence = 0;
const makeCase = (extra: Record<string, unknown> = {}) => models.CaseRecord.create({ organizationId: org._id, code: `MH-${++sequence}`, title: "Vòi nước rò",
  description: "Vòi nước trong bếp rò liên tục", serviceKey: "water", category: "water", requesterId: people.resident._id, requesterName: "resident", team: "Kỹ thuật",
  status: "triaged", dueAt: new Date(Date.now() + 86_400_000), ai: { classification: "water", reviewStatus: "confirmed" }, ...extra });

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({ MONGODB_URI: database.getUri(), MONGODB_DB: "caseflow_screens_test", JWT_SECRET: secret, AUTO_SEED: "false",
    API_RATE_LIMIT_PER_MINUTE: "10000", CASE_TRIAGE_MODE: "background" })) vi.stubEnv(key, value);
  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  const rental = await import("../src/models/rental.js");
  await mongoose.connect(database.getUri(), { dbName: "caseflow_screens_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  org = await models.Organization.create({ slug: "man-hinh", name: "Màn hình", settings: { serviceDomain: "rental" } });
  for (const [key, role, team] of [["manager", "manager", ""], ["agent", "agent", "Kỹ thuật"], ["electrician", "agent", "Điện"], ["cleaner", "agent", "Buồng phòng"], ["cleaner2", "agent", "Buồng phòng"], ["resident", "requester", ""]]) {
    people[key] = await models.User.create({ organizationId: org._id, email: `${key}@manhinh.test`, name: key, role, team, passwordHash: "x".repeat(60), active: true });
  }
  await models.ServiceDefinition.create({ organizationId: org._id, key: "water", name: "Cấp thoát nước", category: "water", team: "Kỹ thuật", slaHours: 24, active: true });
  await rental.RentalProperty.create({ organizationId: org._id, code: "TOWER-A", name: "Tòa A", active: true });
  await rental.RentalUnit.create({ organizationId: org._id, propertyCode: "TOWER-A", code: "A301", residentIds: [people.resident._id] });
}, 180000);

afterAll(async () => {
  server?.close();
  await mongoose.disconnect();
  await database?.stop();
  vi.unstubAllEnvs();
});

it("names a case without a title after the first sentence the resident wrote", async () => {
  const long = "Nước chảy rất yếu ở tất cả các vòi trong căn hộ từ sáng đến giờ ".repeat(4).trim();
  for (const [description, title] of [
    ["Vòi nước trong bếp rò liên tục. Nước đã tràn ra sàn.", "Vòi nước trong bếp rò liên tục"],
    ["Bồn rửa bị nghẹt\nnước không thoát", "Bồn rửa bị nghẹt"],
    ["Nước rò... rất mạnh ngoài hành lang", "Nước rò"],
    ["Tính 3.500.000 đồng tiền nước là sai", "Tính 3.500.000 đồng tiền nước là sai"],
    [long, long.slice(0, 120).trim()]
  ]) {
    const created = await call("resident", "POST", "/cases", { ...place, title: "  ", description, serviceKey: "water" });
    expect([created.status, created.body.case?.title]).toEqual([201, title]);
  }
});

it("analyses exactly what the resident wrote when no title was entered", async () => {
  const { processCaseTriage } = await import("../src/jobs/caseTriage.js");
  for (const [title, description, analysed] of [
    ["", "Vòi sen chảy rất yếu từ hôm qua. Nhờ kiểm tra giúp.", "Vòi sen chảy rất yếu từ hôm qua. Nhờ kiểm tra giúp."],
    ["Vòi sen chảy yếu", "Bị từ hôm qua, nhờ kiểm tra giúp.", "Vòi sen chảy yếu. Bị từ hôm qua, nhờ kiểm tra giúp."]
  ]) {
    const created = await call("resident", "POST", "/cases", { ...place, title, description, serviceKey: "water" });
    const saved = () => models.CaseRecord.findById(created.body.case._id).lean<any>();
    expect((await saved()).ai.summary).toBe(analysed);
    await processCaseTriage({ caseId: created.body.case._id, organizationId: String(org._id) });
    expect(classified.at(-1)).toBe(analysed);
    expect((await saved()).ai).toMatchObject({ processingStatus: "complete", summary: analysed });
  }
});

it("lists the same completed cases that the overview counts", async () => {
  await makeCase({ status: "resolved", resolvedAt: daysAgo(2) });
  await makeCase({ status: "closed", resolvedAt: daysAgo(10), closedAt: daysAgo(7) });
  await makeCase({ status: "closed", resolvedAt: daysAgo(40), closedAt: daysAgo(37) });
  await makeCase({ status: "closed", closedAt: daysAgo(1) });
  const overview = await call("manager", "GET", "/dashboard");
  const list = await call("manager", "GET", "/cases?status=completed");
  expect(overview.body.metrics.resolved).toBe(2);
  expect(list.body.total).toBe(2);
  expect((await call("electrician", "GET", "/cases?status=completed")).body.total).toBe((await call("electrician", "GET", "/dashboard")).body.metrics.resolved);
});

it("updates the predicted risk together with the priority and warns once", async () => {
  const record = await makeCase({ assigneeId: people.agent._id, assigneeName: "agent", priority: "normal", ai: { classification: "water", reviewStatus: "confirmed", riskScore: 0.05 } });
  const warnings = () => models.Notification.find({ relatedCaseId: record._id, type: "sla_warning" }).lean();
  const raised = await call("manager", "PATCH", `/cases/${record._id}`, { priority: "urgent" });
  expect(raised.body.case.ai.riskScore).toBe(0.9);
  expect(raised.body.case.ai.riskFactors).toEqual(["Thời hạn còn lại rất ngắn"]);
  expect(new Date(raised.body.case.dueAt).getTime()).toBeLessThan(record.dueAt.getTime());
  expect((await warnings()).map(item => String(item.userId))).toEqual([String(people.agent._id)]);
  await call("manager", "PATCH", `/cases/${record._id}`, { title: "Vòi nước rò mạnh" });
  expect(await warnings()).toHaveLength(1);
  const lowered = await call("manager", "PATCH", `/cases/${record._id}`, { priority: "normal", priorityReason: "Đã khóa van, không còn rò" });
  expect(lowered.body.case.ai.riskScore).toBe(0.1);
});

it("shows on a unit how many of its open cases the viewer can open", async () => {
  await models.CaseRecord.deleteMany({ organizationId: org._id });
  await makeCase(place);
  await makeCase({ ...place, team: "Điện" });
  await makeCase({ ...place, status: "resolved", resolvedAt: new Date() });
  for (const [who, visible] of [["manager", 2], ["agent", 1], ["electrician", 1]] as const) {
    const unit = (await call(who, "GET", "/rental/units")).body.units[0];
    const list = await call(who, "GET", "/cases?propertyCode=TOWER-A&unitCode=A301&status=open");
    expect([who, unit.openCases, unit.visibleCases, list.body.total]).toEqual([who, 2, visible, visible]);
  }
});

it("tells apart staff on duty and staff outside their hours", async () => {
  await models.User.updateOne({ _id: people.agent._id }, { $set: { workingDays: [1, 2, 3, 4, 5], workStart: "08:00", workEnd: "17:00" } });
  const onDuty = async (now: string) => {
    vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
    try { return (await call("manager", "GET", "/personnel")).body.members.find((member: any) => member.name === "agent").scheduledNow; }
    finally { vi.useRealTimers(); }
  };
  expect(await onDuty("2026-12-23T10:00:00+07:00")).toBe(true);
  expect(await onDuty("2026-12-23T20:00:00+07:00")).toBe(false);
  expect(await onDuty("2026-12-27T10:00:00+07:00")).toBe(false);
});

it("keeps suggestions shown while typing out of the resident's activity log", async () => {
  const logged = () => models.AuditLog.countDocuments({ organizationId: org._id, action: "recommendation.created" });
  expect((await call("resident", "POST", "/recommendations", { text: "Vòi nước trong bếp rò liên tục" })).status).toBe(200);
  expect(await logged()).toBe(0);
  const record = await makeCase();
  expect((await call("manager", "POST", "/recommendations", { caseId: String(record._id) })).status).toBe(200);
  expect(await logged()).toBe(1);
});

it("lets staff follow a case they reported to another department without handling it", async () => {
  await models.CaseRecord.deleteMany({ organizationId: org._id });
  const upload = (who: string, id: string, headers: Record<string, string> = {}) => fetch(`${base}/api/cases/${id}/attachments`, { method: "POST",
    headers: { Authorization: `Bearer ${bearer(people[who])}`, "Content-Type": "application/octet-stream", "X-Filename": "anh.pdf", ...headers }, body: new Uint8Array(Buffer.from("%PDF-1.4 anh")) });
  const created = await call("cleaner", "POST", "/cases", { ...place, title: "Vòi bếp rò nước", description: "Lúc dọn phòng thấy vòi bếp rò nước liên tục", serviceKey: "water" });
  expect([created.status, created.body.case.team]).toEqual([201, "Kỹ thuật"]);
  const id = created.body.case._id as string;
  await models.CaseRecord.updateOne({ _id: id }, { $set: { status: "waiting", assigneeId: people.agent._id, assigneeName: "agent", "ai.reviewStatus": "confirmed", "ai.riskScore": 0.8, "ai.suggestedResponse": "nội bộ",
    comments: [{ authorId: people.agent._id, authorName: "agent", body: "Ghi chú riêng của kỹ thuật", internal: true }, { authorId: people.agent._id, authorName: "agent", body: "Nhờ bạn chụp giúp chỗ rò", internal: false }] } });

  const seen = await call("cleaner", "GET", `/cases/${id}`);
  expect(seen.status).toBe(200);
  expect(seen.body.case.comments.map((comment: any) => comment.body)).toEqual(["Nhờ bạn chụp giúp chỗ rò"]);
  expect(seen.body.case.events.some((event: any) => event.internal)).toBe(false);
  expect([seen.body.case.ai.riskScore, seen.body.case.ai.suggestedResponse]).toEqual([undefined, ""]);
  for (const path of ["/cases", "/cases?status=open", "/cases?search=v%C3%B2i%20b%E1%BA%BFp", "/cases?mine=true", "/cases?propertyCode=TOWER-A&unitCode=A301&status=open"]) {
    const list = (await call("cleaner", "GET", path)).body;
    expect([path, list.total, list.cases[0].ai.riskScore]).toEqual([path, 1, undefined]);
  }
  for (const queue of ["team", "unassigned", "assigned", "overdue", "at_risk"]) expect((await call("cleaner", "GET", `/cases?queue=${queue}`)).body.total).toBe(0);
  const overview = (await call("cleaner", "GET", "/dashboard")).body;
  expect([overview.metrics.open, overview.metrics.atRisk, overview.recentCases.length]).toEqual([1, 0, 0]);
  expect((await call("cleaner", "GET", "/rental/units")).body.units[0]).toMatchObject({ openCases: 1, visibleCases: 1 });

  expect((await call("cleaner", "PATCH", `/cases/${id}`, { status: "in_progress" })).status).toBe(404);
  expect((await call("cleaner", "GET", `/cases/${id}/assignment-options`)).status).toBe(404);
  expect((await call("cleaner", "POST", `/cases/${id}/comments`, { body: "Ghi chú riêng", internal: true })).status).toBe(403);
  const replied = await call("cleaner", "POST", `/cases/${id}/comments`, { body: "Rò ở chân vòi, đã đặt chậu hứng" });
  expect([replied.status, replied.body.case.status]).toEqual([201, "in_progress"]);
  expect(replied.body.case.comments).toHaveLength(2);

  expect((await upload("cleaner", id, { "X-Internal": "true" })).status).toBe(403);
  const own = await upload("cleaner", id);
  const ownFile = (await own.json()).attachment;
  expect([own.status, ownFile.internal]).toEqual([201, false]);
  const hidden = (await (await upload("agent", id, { "X-Filename": "noi-bo.pdf" })).json()).attachment;
  expect(hidden.internal).toBe(true);
  expect((await call("cleaner", "GET", `/cases/${id}/attachments`)).body.attachments.map((file: any) => file._id)).toEqual([ownFile._id]);
  const download = (who: string, file: string) => fetch(`${base}/api/attachments/${file}/download`, { headers: { Authorization: `Bearer ${bearer(people[who])}` } }).then(response => response.status);
  expect([await download("cleaner", ownFile._id), await download("cleaner", hidden._id), await download("agent", hidden._id)]).toEqual([200, 404, 200]);

  for (const who of ["cleaner2", "electrician"]) {
    expect((await call(who, "GET", `/cases/${id}`)).status).toBe(404);
    expect((await call(who, "POST", `/cases/${id}/comments`, { body: "Không liên quan" })).status).toBe(404);
    expect((await call(who, "GET", `/cases/${id}/attachments`)).status).toBe(404);
    expect((await upload(who, id)).status).toBe(404);
    expect(await download(who, ownFile._id)).toBe(404);
    expect((await call(who, "GET", "/cases")).body.total).toBe(0);
  }
});
