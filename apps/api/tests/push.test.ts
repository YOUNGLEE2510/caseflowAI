import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type { Server } from "node:http";

// Real routes and database; only Google's token service and the FCM endpoint are stand-ins.
vi.mock("google-auth-library", () => ({
  GoogleAuth: class { async getAccessToken() { return "test-access-token"; } },
  OAuth2Client: class {}
}));

const password = "TestPassword123!";
const deviceA = "device-token-aaaaaaaaaaaaaaaaaaaa:APA91b_1";
const deviceB = "device-token-bbbbbbbbbbbbbbbbbbbb:APA91b_2";
const sent: Array<{ token: string; data: Record<string, string> }> = [];
let goneTokens = new Set<string>();
let missingProject = false;

let database: MongoMemoryServer, server: Server, base = "";
let models: typeof import("../src/models.js");
let sendPush: typeof import("../src/services/push.js").sendPush;
let org: any, resident: any, agent: any, other: any;

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({
    MONGODB_URI: database.getUri(), JWT_SECRET: "push-test-secret-with-enough-length", AUTO_SEED: "false",
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ project_id: "demo-project", client_email: "push@demo-project.test", private_key: "test-only" }),
    FIREBASE_WEB_API_KEY: "web-key", FIREBASE_APP_ID: "app-id", FIREBASE_MESSAGING_SENDER_ID: "sender", FIREBASE_VAPID_KEY: "vapid"
  })) vi.stubEnv(key, value);

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    if (!String(input).startsWith("https://fcm.googleapis.com/")) return realFetch(input, init);
    const { message } = JSON.parse(String(init?.body));
    if (missingProject) return new Response("{}", { status: 404 });
    if (goneTokens.has(message.token)) return Response.json({ error: { details: [
      { "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError", errorCode: "UNREGISTERED" },
    ] } }, { status: 404 });
    sent.push({ token: message.token, data: message.data });
    return new Response("{}", { status: 200 });
  });

  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  ({ sendPush } = await import("../src/services/push.js"));
  await mongoose.connect(database.getUri(), { dbName: "push_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

  org = await models.Organization.create({ name: "Push Test", slug: "push-test" });
  const passwordHash = await bcrypt.hash(password, 4);
  [resident, agent, other] = await models.User.create([
    { organizationId: org._id, name: "Tenant", email: "tenant@push.test", passwordHash, role: "requester" },
    { organizationId: org._id, name: "Agent", email: "agent@push.test", passwordHash, role: "agent", team: "IT" },
    { organizationId: org._id, name: "Manager", email: "manager@push.test", passwordHash, role: "manager" }
  ]);
}, 180000);

afterAll(async () => { vi.unstubAllGlobals(); server?.close(); await mongoose.disconnect(); await database?.stop(); });

async function signIn(email: string) {
  const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationSlug: "push-test", email, password }) });
  const body = await response.json() as { token: string };
  return { token: body.token, cookie: response.headers.get("set-cookie")!.split(";")[0] };
}

async function call(path: string, token: string, method = "GET", body?: unknown) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: response.status, body: response.status === 204 ? null : await response.json() as any };
}

const message = { title: "Bạn được giao hồ sơ CF-1", body: "Mở CaseFlow để xem chi tiết.", url: "/cases/1" };
const deliver = async (userIds: unknown[], options?: { aiDerived?: boolean }) => {
  sent.length = 0;
  await sendPush(String(org._id), userIds.map(String), message, options);
  return sent.map(item => item.token);
};

describe("web push", () => {
  it.each(["json", "base64"])("accepts a %s service account pasted with surrounding whitespace", async format => {
    const { config } = await import("../src/config.js");
    const { webPushConfig } = await import("../src/services/push.js");
    const original = config.FIREBASE_SERVICE_ACCOUNT;
    config.FIREBASE_SERVICE_ACCOUNT = `\uFEFF \n${format === "json" ? original : Buffer.from(original).toString("base64")}\n `;
    try {
      expect(webPushConfig()?.firebase.projectId).toBe("demo-project");
    } finally { config.FIREBASE_SERVICE_ACCOUNT = original; }
  });

  it("preserves an active device when the project endpoint returns an unrelated 404", async () => {
    const staff = await signIn("agent@push.test");
    await call("/push/devices", staff.token, "PUT", { token: deviceB });
    missingProject = true;
    try {
      await deliver([agent._id]);
      const saved = await models.User.findById(agent._id).select("+pushDevices");
      expect(saved.pushDevices.some((device: { token: string }) => device.token === deviceB)).toBe(true);
    } finally {
      missingProject = false;
      await call("/push/devices", staff.token, "DELETE", { token: deviceB });
    }
  });
  it("offers settings to staff only and validates registrations", async () => {
    const staff = await signIn("agent@push.test"), tenant = await signIn("tenant@push.test");
    expect((await call("/push/config", staff.token)).body).toMatchObject({ enabled: true, vapidKey: "vapid", firebase: { projectId: "demo-project" } });
    expect(JSON.stringify((await call("/push/config", staff.token)).body)).not.toContain("private");
    expect((await call("/push/config", tenant.token)).body).toEqual({ enabled: false });
    expect((await call("/push/devices", tenant.token, "PUT", { token: deviceA })).status).toBe(403);
    expect((await call("/push/devices", staff.token, "PUT", { token: { $ne: null } })).status).toBeGreaterThanOrEqual(400);
    expect((await call("/push/devices", staff.token, "PUT", { token: "short" })).status).toBeGreaterThanOrEqual(400);
    expect((await models.User.findById(resident._id).select("+pushDevices")).pushDevices).toBeUndefined();
  });

  it("delivers to a signed-in device and stops after sign-out", async () => {
    const staff = await signIn("agent@push.test");
    expect((await call("/push/devices", staff.token, "PUT", { token: deviceA })).status).toBe(204);
    expect(await deliver([agent._id])).toEqual([deviceA]);
    expect(sent[0].data).toMatchObject({ title: message.title, url: "/cases/1" });
    await fetch(`${base}/auth/logout`, { method: "POST", headers: { Cookie: staff.cookie } });
    expect(await deliver([agent._id])).toEqual([]);
  });

  it("moves a browser to whoever registered it last and drops registrations FCM reports gone", async () => {
    const first = await signIn("agent@push.test"), second = await signIn("manager@push.test");
    await call("/push/devices", first.token, "PUT", { token: deviceA });
    await call("/push/devices", second.token, "PUT", { token: deviceA });
    expect(await deliver([agent._id])).toEqual([]);
    expect(await deliver([other._id])).toEqual([deviceA]);
    goneTokens = new Set([deviceA]);
    await deliver([other._id]);
    goneTokens = new Set();
    expect((await models.User.findById(other._id).select("+pushDevices")).pushDevices).toHaveLength(0);
  });

  it("keeps rule-derived urgency away from staff whose AI suggestions are hidden", async () => {
    const staff = await signIn("agent@push.test");
    await call("/push/devices", staff.token, "PUT", { token: deviceB });
    await models.User.updateOne({ _id: agent._id }, { $set: { aiSuggestionsHidden: true } });
    expect(await deliver([agent._id], { aiDerived: true })).toEqual([]);
    expect(await deliver([agent._id])).toEqual([deviceB]);
    await models.User.updateOne({ _id: agent._id }, { $set: { aiSuggestionsHidden: false } });
  });

  it("alerts the assignee without putting case text in the push", async () => {
    const staff = await signIn("agent@push.test"), manager = await signIn("manager@push.test");
    await call("/push/devices", staff.token, "PUT", { token: deviceB });
    const record = await models.CaseRecord.create({ organizationId: org._id, code: "PUSH-01", title: "Số điện thoại riêng 0912", description: "Nội dung riêng của cư dân", serviceKey: "internet", category: "internet", requesterId: resident._id, requesterName: "Tenant", team: "IT", dueAt: new Date(Date.now() + 3600000) });
    sent.length = 0;
    const result = await call(`/cases/${record._id}`, manager.token, "PATCH", { confirmAi: true, assigneeId: String(agent._id) });
    expect(result.status).toBe(200);
    await vi.waitFor(() => expect(sent.map(item => item.token)).toContain(deviceB));
    expect(JSON.stringify(sent)).toContain("PUSH-01");
    expect(JSON.stringify(sent)).not.toMatch(/0912|Nội dung riêng/);
  });
});
