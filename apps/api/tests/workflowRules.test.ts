import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type { Server } from "node:http";

const password = "TestPassword123!";
let database: MongoMemoryServer, server: Server, base = "";
let models: typeof import("../src/models.js");
let autoClose: typeof import("../src/jobs/autoClose.js");
let org: any, resident: any, agent: any, manager: any;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({ MONGODB_URI: database.getUri(), JWT_SECRET: "rules-test-secret-with-enough-length", AUTO_SEED: "false" })) vi.stubEnv(key, value);
  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  autoClose = await import("../src/jobs/autoClose.js");
  await mongoose.connect(database.getUri(), { dbName: "rules_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  org = await models.Organization.create({ name: "Rules", slug: "rules" });
  const passwordHash = await bcrypt.hash(password, 4);
  [resident, agent, manager] = await models.User.create([
    { organizationId: org._id, name: "Tenant", email: "tenant@rules.test", passwordHash, role: "requester" },
    { organizationId: org._id, name: "Agent", email: "agent@rules.test", passwordHash, role: "agent", team: "Điện" },
    { organizationId: org._id, name: "Manager", email: "manager@rules.test", passwordHash, role: "manager" }
  ]);
  for (const name of ["agent", "manager"]) {
    const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationSlug: "rules", email: `${name}@rules.test`, password }) });
    tokens[name] = (await response.json() as { token: string }).token;
  }
}, 180000);

afterAll(async () => { server?.close(); await mongoose.disconnect(); await database?.stop(); });

let sequence = 0;
const makeCase = (extra: Record<string, unknown> = {}) => models.CaseRecord.create({
  organizationId: org._id, code: `RULE-${++sequence}`, title: "Mất điện", description: "Mất điện cả căn từ sáng nay", serviceKey: "electrical", category: "electrical",
  requesterId: resident._id, requesterName: "Tenant", team: "Điện", status: "triaged", priority: "normal", dueAt: new Date(Date.now() + 86_400_000),
  ai: { classification: "electrical", reviewStatus: "confirmed" }, ...extra
});

async function patch(who: "agent" | "manager", id: unknown, body: Record<string, unknown>) {
  const response = await fetch(`${base}/cases/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[who]}` }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
}

it("needs a reason before the clock can be stopped, and shows it to the resident", async () => {
  const record = await makeCase({ status: "in_progress", assigneeId: agent._id });
  expect((await patch("agent", record._id, { status: "waiting" })).status).toBe(422);
  const waiting = await patch("agent", record._id, { status: "waiting", waitingReason: "Chờ cư dân hẹn giờ vào căn" });
  expect(waiting.status).toBe(200);
  expect(waiting.body.case.comments.at(-1)).toMatchObject({ internal: false, body: "Đang chờ: Chờ cư dân hẹn giờ vào căn" });
});

it("explains every lowered priority and keeps emergencies for managers", async () => {
  const record = await makeCase({ priority: "urgent" });
  expect((await patch("agent", record._id, { priority: "normal", priorityReason: "Đã ngắt nguồn an toàn" })).status).toBe(403);
  expect((await patch("manager", record._id, { priority: "normal" })).status).toBe(422);
  expect((await patch("manager", record._id, { priority: "normal", priorityReason: "Đã ngắt nguồn an toàn" })).status).toBe(200);
  expect((await patch("agent", record._id, { priority: "high" })).status).toBe(200);
});

it("does not treat an assignment as confirmation of routing", async () => {
  const record = await makeCase({ status: "new", ai: { classification: "electrical", reviewStatus: "pending" } });
  expect((await patch("manager", record._id, { assigneeId: String(agent._id) })).status).toBe(422);
  expect((await patch("manager", record._id, { confirmAi: true, assigneeId: String(agent._id) })).status).toBe(200);
});

it("leaves closing to the resident, and lets a manager close with a note when there is no resident account", async () => {
  const withAccount = await makeCase({ status: "resolved", assigneeId: agent._id, resolvedAt: new Date() });
  expect((await patch("manager", withAccount._id, { status: "closed", closureNote: "Đã xong việc" })).status).toBe(422);
  const walkIn = await makeCase({ status: "resolved", assigneeId: agent._id, resolvedAt: new Date(), requesterId: manager._id, channel: "walk_in" });
  expect((await patch("agent", walkIn._id, { status: "closed", closureNote: "Đã xong việc" })).status).toBe(403);
  expect((await patch("manager", walkIn._id, { status: "closed" })).status).toBe(422);
  expect((await patch("manager", walkIn._id, { status: "closed", closureNote: "Khách đã xác nhận tại quầy" })).body.case.status).toBe("closed");
});

it("auto-closes only older resolved cases linked to an active resident", async () => {
  const old = await makeCase({ status: "resolved", resolvedAt: new Date(Date.now() - 4 * 86_400_000) });
  const recent = await makeCase({ status: "resolved", resolvedAt: new Date(Date.now() - 2 * 86_400_000) });
  const qrWithoutResident = await makeCase({ status: "resolved", resolvedAt: old.resolvedAt, requesterId: manager._id, channel: "qr" });
  const inactive = await models.User.create({ organizationId: org._id, name: "Inactive tenant", email: "inactive@rules.test",
    passwordHash: await bcrypt.hash(password, 4), role: "requester", active: false });
  const qrInactive = await makeCase({ status: "resolved", resolvedAt: old.resolvedAt, requesterId: inactive._id, channel: "qr" });
  await autoClose.autoCloseResolved();
  expect((await models.CaseRecord.findById(old._id)).status).toBe("closed");
  expect((await models.CaseRecord.findById(old._id)).events.at(-1).type).toBe("auto_closed");
  expect((await models.CaseRecord.findById(recent._id)).status).toBe("resolved");
  expect((await models.CaseRecord.findById(qrWithoutResident._id)).status).toBe("resolved");
  expect((await models.CaseRecord.findById(qrInactive._id)).status).toBe("resolved");
});
