import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type { Server } from "node:http";

// Real routes and database; only the language-model endpoint is a stand-in.
const password = "TestPassword123!";
const organizationId = new mongoose.Types.ObjectId();
const prompts: string[] = [];
let reply: () => Response | Promise<Response>;

const modelSays = (value: unknown, finish = "stop") => () => Response.json({
  choices: [{ finish_reason: finish, message: { content: typeof value === "string" ? value : JSON.stringify(value) } }]
});
const goodReply = {
  title: "Ổ điện phòng khách bốc khói", serviceKey: "electrical", assetCode: "A301-OUTLET", priority: "normal",
  priorityReason: "Chỉ là ổ cắm", questions: ["Mùi khét còn không?", "Đã ngắt cầu dao chưa?", "Có ai ở nhà không?", "Câu thừa?"]
};
const smoke = "Ổ điện phòng khách bốc khói, có mùi khét. Gọi em 0912345678, mail tenant@example.com.";

let database: MongoMemoryServer, server: Server, base = "";
let models: typeof import("../src/models.js");
let agentId = "";
const tokens: Record<string, string> = {};

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({
    MONGODB_URI: database.getUri(), JWT_SECRET: "intake-test-secret-with-enough-length", AUTO_SEED: "false",
    LLM_API_KEY: "test-key", LLM_MODEL: "test-model", LLM_BASE_URL: "https://llm.test/v1",
    LLM_ALLOWED_ORGANIZATIONS: String(organizationId), LLM_USER_LIMIT_PER_MINUTE: "100", LLM_DAILY_LIMIT_PER_ORG: "100",
    AI_SERVICE_URL: "http://127.0.0.1:9"
  })) vi.stubEnv(key, value);

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://llm.test/")) return realFetch(input, init);
    prompts.push(String(init?.body));
    return reply();
  });

  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  const rental = await import("../src/models/rental.js");
  await mongoose.connect(database.getUri(), { dbName: "intake_test" });
  await models.AiUsage.init();
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

  await models.Organization.create({ _id: organizationId, name: "Intake Test", slug: "intake-test" });
  const other = await models.Organization.create({ name: "Other", slug: "intake-other" });
  const passwordHash = await bcrypt.hash(password, 4);
  const [resident, agent] = await models.User.create([
    { organizationId, name: "Tenant", email: "tenant@intake.test", passwordHash, role: "requester" },
    { organizationId, name: "Agent", email: "agent@intake.test", passwordHash, role: "agent", team: "Điện" }
  ]);
  agentId = String(agent._id);
  await models.ServiceDefinition.create([
    { organizationId, key: "electrical", name: "Điện", category: "electrical", team: "Điện", slaHours: 8 },
    { organizationId, key: "water", name: "Nước", category: "water", team: "Nước", slaHours: 8 },
    { organizationId: other._id, key: "secret_service", name: "Dịch vụ tổ chức khác", category: "water", team: "X", slaHours: 8 }
  ]);
  await rental.RentalUnit.create({ organizationId, propertyCode: "TOWER-A", code: "A301", floor: "3", residentIds: [resident._id] });
  await rental.RentalUnit.create({ organizationId, propertyCode: "TOWER-A", code: "A302", floor: "3", residentIds: [] });
  await rental.RentalAsset.create([
    { organizationId, propertyCode: "TOWER-A", unitCode: "A301", code: "A301-OUTLET", name: "Ổ cắm", category: "electrical" },
    { organizationId, propertyCode: "TOWER-A", unitCode: "A302", code: "A302-HEATER", name: "Bình nóng lạnh", category: "appliances" }
  ]);

  for (const name of ["tenant", "agent"]) {
    const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationSlug: "intake-test", email: `${name}@intake.test`, password }) });
    tokens[name] = (await response.json() as { token: string }).token;
  }
}, 180000);

afterAll(async () => { vi.unstubAllGlobals(); server?.close(); await mongoose.disconnect(); await database?.stop(); });

beforeEach(async () => { prompts.length = 0; reply = modelSays(goodReply); await models.AiUsage.deleteMany({}); });

async function analyze(who: "tenant" | "agent", body: Record<string, unknown> = {}) {
  const response = await fetch(`${base}/ai/analyze-intake`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[who]}` },
    body: JSON.stringify({ text: smoke, propertyCode: "TOWER-A", unitCode: "A301", ...body }) });
  return { status: response.status, body: await response.json() as any };
}

describe("intake assistant", () => {
  it("extracts an authorized apartment when the caller has not selected a location", async () => {
    reply = modelSays({ ...goodReply, propertyCode: "TOWER-A", unitCode: "A301" });
    const { body } = await analyze("tenant", { text: "Ổ điện tại TOWER-A căn A301 bốc khói.", propertyCode: undefined, unitCode: undefined });
    expect(body.assistant).toMatchObject({ propertyCode: "TOWER-A", unitCode: "A301" });
    expect(JSON.parse(JSON.parse(prompts[0]).messages[1].content).locations).toEqual([{ propertyCode: "TOWER-A", unitCode: "A301" }]);
    expect(prompts[0]).not.toContain("A302");
  });

  it("drops a model location outside the caller's authorized apartments", async () => {
    reply = modelSays({ ...goodReply, propertyCode: "TOWER-A", unitCode: "A302" });
    const { body } = await analyze("tenant");
    expect(body.assistant).toMatchObject({ propertyCode: null, unitCode: null });
  });

  it("adds model suggestions without letting it lower the rule priority", async () => {
    const { status, body } = await analyze("tenant");
    expect(status).toBe(200);
    expect(body.source).toBe("hybrid");
    expect(body.prioritySuggestion.priority).toBe("urgent");
    expect(body.assistant).toMatchObject({ serviceKey: "electrical", assetCode: "A301-OUTLET", priority: "urgent", priorityDisagreement: true });
    expect(body.assistant.questions).toHaveLength(3);
    expect(body.assistant.priorityReasons.join(" ")).not.toContain("Chỉ là ổ cắm");
  });

  it("sends only this organisation's options and no contact details", async () => {
    await analyze("tenant");
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).not.toMatch(/0912345678|tenant@example\.com|secret_service|A302-HEATER/);
    expect(prompts[0]).toContain("A301-OUTLET");
  });

  it("gives a resident no assets of a unit they do not live in", async () => {
    const { body } = await analyze("tenant", { unitCode: "A302" });
    expect(prompts[0]).not.toContain("A302-HEATER");
    expect(prompts[0]).not.toContain("A301-OUTLET");
    expect(body.assistant.assetCode).toBeNull();
  });

  it("drops values that are not on the lists, and asks a person when the two disagree", async () => {
    reply = modelSays({ ...goodReply, serviceKey: "secret_service", assetCode: "../etc", priority: "catastrophic", questions: "no" });
    const invented = (await analyze("agent")).body.assistant;
    expect(invented).toMatchObject({ modelServiceKey: null, serviceKey: "electrical", assetCode: null, priority: "urgent", questions: [] });
    reply = modelSays({ ...goodReply, serviceKey: "water" });
    expect((await analyze("agent")).body.assistant).toMatchObject({ serviceKey: null, modelServiceKey: "water", needsServiceChoice: true });
  });

  it.each([
    ["provider_unavailable", () => new Response("boom", { status: 500 })],
    ["quota_exhausted", () => new Response("slow down", { status: 429 })],
    ["provider_unavailable", () => { throw new Error("timeout"); }],
    ["provider_unavailable", modelSays("not json")],
    ["unsupported_answer", modelSays(["not", "an", "object"])],
    ["incomplete_answer", modelSays(goodReply, "length")]
  ])("keeps the local result when the model fails (%s)", async (reason, failure) => {
    reply = failure as () => Response;
    const { status, body } = await analyze("agent");
    expect(status).toBe(200);
    expect(body).toMatchObject({ source: "local", assistant: null, assistantReason: reason });
    expect(body.prioritySuggestion.priority).toBe("urgent");
    expect(JSON.stringify(body)).not.toContain("boom");
  });

  it("stops calling the model once the daily allowance is used", async () => {
    const day = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    await models.AiUsage.create({ key: `org:${organizationId}:${day}`, count: 100, expiresAt: new Date(Date.now() + 3_600_000) });
    expect((await analyze("agent")).body).toMatchObject({ source: "local", assistantReason: "quota_exhausted" });
    expect(prompts).toHaveLength(0);
  });

  async function api(who: "tenant" | "agent", path: string, method = "GET", body?: unknown) {
    const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[who]}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, body: await response.json() as any };
  }
  async function pendingCase(code: string) {
    const tenant = await models.User.findOne({ email: "tenant@intake.test" });
    return models.CaseRecord.create({ organizationId, code, title: "Báo khói", description: smoke, serviceKey: "water", category: "water",
      requesterId: tenant!._id, requesterName: "Tenant", team: "Điện", propertyCode: "TOWER-A", unitCode: "A301", status: "new", priority: "normal",
      dueAt: new Date(Date.now() + 3_600_000), ai: { classification: "electrical", reviewStatus: "pending" } });
  }

  it("prepares a pending case once, for staff only", async () => {
    const record = await pendingCase("INTAKE-1");
    expect((await api("tenant", `/cases/${record._id}/assistant`, "POST")).status).toBe(403);
    expect((await api("agent", `/cases/${record._id}/assistant`, "POST")).body.assistant).toMatchObject({ serviceKey: "electrical", priority: "urgent" });
    expect((await api("agent", `/cases/${record._id}/assistant`, "POST")).body.assistant.title).toBe(goodReply.title);
    expect(prompts).toHaveLength(1);
    expect((await api("agent", `/cases/${record._id}`)).body.case.ai.assistant.title).toBe(goodReply.title);
    expect((await api("tenant", `/cases/${record._id}`)).body.case.ai.assistant).toBeUndefined();
  });

  it("records which proposed values the reviewer replaced", async () => {
    const record = await pendingCase("INTAKE-2");
    await api("agent", `/cases/${record._id}/assistant`, "POST");
    const approved = await api("agent", `/cases/${record._id}`, "PATCH", { title: goodReply.title, serviceKey: "electrical", priority: "high", confirmAi: true });
    expect(approved.status).toBe(200);
    expect(approved.body.case).toMatchObject({ title: goodReply.title, serviceKey: "electrical", priority: "high", status: "triaged" });
    expect(approved.body.case.ai.assistantReview.changed).toEqual(["priority"]);
    expect((await api("agent", `/cases/${record._id}/assistant`, "POST")).body).toEqual({ assistant: null, assistantReason: "reviewed" });
  });

  it("sends nothing for staff whose AI suggestions are hidden", async () => {
    await models.User.updateOne({ _id: agentId }, { $set: { aiSuggestionsHidden: true } });
    try {
      expect((await analyze("agent")).body).toEqual({ analysis: null, hidden: true });
      expect(prompts).toHaveLength(0);
    } finally {
      await models.User.updateOne({ _id: agentId }, { $set: { aiSuggestionsHidden: false } });
    }
  });
});
