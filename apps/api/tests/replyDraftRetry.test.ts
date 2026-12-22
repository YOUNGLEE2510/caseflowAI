import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type { Server } from "node:http";

// Real routes and database; only the language-model endpoint is a stand-in.
const password = "TestPassword123!";
const organizationId = new mongoose.Types.ObjectId();
let calls = 0;
let failNext = 0;

let database: MongoMemoryServer, server: Server, base = "", token = "", caseId = "";
let models: typeof import("../src/models.js");

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({
    MONGODB_URI: database.getUri(), JWT_SECRET: "draft-test-secret-with-enough-length", AUTO_SEED: "false",
    LLM_API_KEY: "test-key", LLM_MODEL: "test-model", LLM_BASE_URL: "https://llm.test/v1",
    LLM_ALLOWED_ORGANIZATIONS: String(organizationId), LLM_DAILY_LIMIT_PER_ORG: "5", AI_SERVICE_URL: "http://127.0.0.1:9"
  })) vi.stubEnv(key, value);

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://llm.test/")) return realFetch(input, init);
    calls += 1;
    if (failNext > 0) { failNext -= 1; return new Response("busy", { status: 503 }); }
    return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ answer: "Anh chị khóa van nước tổng rồi chờ kỹ thuật [S1].", sourceIds: ["S1"] }) } }] });
  });

  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  await mongoose.connect(database.getUri(), { dbName: "draft_retry_test" });
  await Promise.all([models.AiUsage.init(), models.KnowledgeArticle.init()]);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

  await models.Organization.create({ _id: organizationId, name: "Draft Test", slug: "draft-retry-test" });
  const manager = await models.User.create({ organizationId, name: "Manager", email: "manager@draft.test", passwordHash: await bcrypt.hash(password, 4), role: "manager" });
  await models.KnowledgeArticle.create({ organizationId, title: "Xử lý rò rỉ nước", content: "Khi rò rỉ nước trong căn, khóa van nước tổng và báo kỹ thuật điện nước.",
    category: "water", sourceLabel: "Quy trình kiểm thử", status: "published", effectiveAt: new Date(Date.now() - 1000), reviewedByName: "Test" });
  const record = await models.CaseRecord.create({ organizationId, code: "DRAFT-1", title: "Rò rỉ nước", description: "Rò rỉ nước dưới bồn rửa, khóa van nước ở đâu?",
    serviceKey: "water", category: "water", requesterId: manager._id, requesterName: "Tenant", team: "Nước", status: "new", dueAt: new Date(Date.now() + 3_600_000) });
  caseId = String(record._id);
  const login = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationSlug: "draft-retry-test", email: "manager@draft.test", password }) });
  token = (await login.json() as { token: string }).token;
}, 180000);

afterAll(async () => { vi.unstubAllGlobals(); server?.close(); await mongoose.disconnect(); await database?.stop(); });

async function suggest() {
  const response = await fetch(`${base}/recommendations`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ caseId }) });
  expect(response.status).toBe(200);
  return (await response.json() as { recommendation: { items: Array<{ action: string; content?: string }>; generationMode: string; generationReason?: string } }).recommendation;
}

it("does not reuse a failed draft and says why it failed", async () => {
  failNext = 1;
  const failed = await suggest();
  expect(failed.items.some(item => item.action === "draft_reply")).toBe(false);
  expect(failed.generationReason).toBe("provider_unavailable");

  // Same case, same minute: the model is asked again instead of repeating the cached failure.
  const retried = await suggest();
  expect(retried.items.find(item => item.action === "draft_reply")?.content).toContain("[S1]");
  expect(calls).toBe(2);

  // A successful draft is still reused.
  await suggest();
  expect(calls).toBe(2);
});

it("explains that there is no draft when no document matches", async () => {
  await models.KnowledgeArticle.updateMany({ organizationId }, { $set: { status: "draft" } });
  await models.CaseRecord.updateOne({ _id: caseId }, { $set: { title: "Rò rỉ nước lần hai" } });
  const none = await suggest();
  expect(none.generationReason).toBe("no_sources");
  expect(calls).toBe(2);
});
