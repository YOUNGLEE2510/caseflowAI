import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

describe("two-factor sign-in applies to staff only", () => {
  let database: MongoMemoryServer;
  let server: Server;
  let baseUrl = "";
  const orgSlug = "resident-mfa-org";
  const password = "StrongPassword123!";
  const residentEmail = "cu.dan@cudan.canho.local";
  const managerEmail = "quan.ly@canho.local";

  async function request(path: string, init: { method?: string; body?: unknown; token?: string } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: init.method || "GET",
      headers: { "Content-Type": "application/json", ...(init.token ? { Authorization: `Bearer ${init.token}` } : {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body)
    });
    return { status: response.status, body: await response.json() as Record<string, any> };
  }
  const login = (email: string) => request("/auth/login", { method: "POST", body: { organizationSlug: orgSlug, email, password } });

  beforeAll(async () => {
    database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
    for (const [key, value] of Object.entries({
      MONGODB_URI: database.getUri(),
      JWT_SECRET: "resident-mfa-secret-with-enough-length",
      AUTO_SEED: "false"
    })) vi.stubEnv(key, value);
    const { app } = await import("../src/app.js");
    const models = await import("../src/models.js");
    await mongoose.connect(database.getUri(), { dbName: "resident_mfa_test" });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

    const org = await models.Organization.create({ name: "Resident MFA Org", slug: orgSlug, status: "active" });
    const passwordHash = await bcrypt.hash(password, 4);
    // Both accounts turned 2FA on before the rule existed. The stored secret is opaque here: no code is ever checked.
    const enabled = { mfaEnabled: true, mfaSecret: "stored-secret" };
    await models.User.create({ organizationId: org._id, name: "Cư dân", email: residentEmail, passwordHash, role: "requester", active: true, ...enabled });
    await models.User.create({ organizationId: org._id, name: "Quản lý", email: managerEmail, passwordHash, role: "manager", team: "Chăm sóc cư dân", active: true, ...enabled });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
    await database.stop();
    vi.unstubAllEnvs();
  });

  it("lets a resident who had 2FA on sign in and work without a code", async () => {
    const signIn = await login(residentEmail);
    expect(signIn.status).toBe(200);
    expect(signIn.body.user.mfaEnabled).toBe(false);
    expect(signIn.body.user.securityRequired).toBe(false);
    const token = signIn.body.token as string;

    const cases = await request("/cases", { token });
    expect(cases.status).not.toBe(403);
    expect(cases.body.code).not.toBe("MFA_REQUIRED");

    const security = await request("/profile/security", { token });
    expect(security.status).toBe(200);
    expect(security.body.mfaAvailable).toBe(false);
    expect(security.body.mfaEnabled).toBe(false);
  });

  it("refuses to set up or verify 2FA for a resident", async () => {
    const token = (await login(residentEmail)).body.token as string;
    for (const [path, body] of [["/profile/mfa/setup", { password }], ["/profile/mfa/enable", { code: "123456" }], ["/profile/mfa/verify", { code: "123456" }]] as const) {
      const result = await request(path, { method: "POST", body, token });
      expect(result.status).toBe(403);
    }
  });

  it("still asks staff with 2FA on for the code", async () => {
    const signIn = await login(managerEmail);
    expect(signIn.status).toBe(200);
    expect(signIn.body.user.mfaEnabled).toBe(true);
    expect(signIn.body.user.securityRequired).toBe(true);
    const cases = await request("/cases", { token: signIn.body.token });
    expect(cases.status).toBe(403);
    expect(cases.body.code).toBe("MFA_REQUIRED");
    const security = await request("/profile/security", { token: signIn.body.token });
    expect(security.body.mfaAvailable).toBe(true);
  });
});
