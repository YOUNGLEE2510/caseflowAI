import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import * as OTPAuth from "otpauth";

describe("MFA deadlock recovery when mfaEnabled=true without mfaSecret", () => {
  let database: MongoMemoryServer;
  let server: Server;
  let baseUrl = "";
  let models: typeof import("../src/models.js");
  let userId = "";
  const orgSlug = "mfa-test-org";
  const email = "pham.ha@canho.local";
  const password = "StrongPassword123!";

  async function postJson(path: string, body: unknown, token?: string) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify(body)
    });
    return { status: response.status, body: await response.json() as Record<string, any> };
  }

  async function getJson(path: string, token: string) {
    const response = await fetch(`${baseUrl}${path}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    return { status: response.status, body: await response.json() as Record<string, any> };
  }

  beforeAll(async () => {
    database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
    for (const [key, value] of Object.entries({
      MONGODB_URI: database.getUri(),
      JWT_SECRET: "mfa-test-secret-with-enough-length",
      AUTO_SEED: "false"
    })) vi.stubEnv(key, value);
    const { app } = await import("../src/app.js");
    models = await import("../src/models.js");
    await mongoose.connect(database.getUri(), { dbName: "mfa_recovery_test" });
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;

    const org = await models.Organization.create({ name: "MFA Test Org", slug: orgSlug, status: "active" });
    const user = await models.User.create({
      organizationId: org._id,
      name: "Phạm Thu Hà",
      email,
      passwordHash: await bcrypt.hash(password, 4),
      role: "manager",
      team: "Chăm sóc cư dân",
      active: true,
      // Simulate corrupted DB state: mfaEnabled=true but mfaSecret missing
      mfaEnabled: true,
      mfaSecret: null
    });
    userId = String(user._id);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.disconnect();
    await database.stop();
    vi.unstubAllEnvs();
  });

  it("reports mfaEnabled=false and allows re-enrolling 2FA instead of deadlocking", async () => {
    const login = await postJson("/auth/login", { organizationSlug: orgSlug, email, password });
    expect(login.status).toBe(200);
    const token = login.body.token as string;

    const status = await getJson("/profile/security", token);
    expect(status.status).toBe(200);
    expect(status.body.mfaEnabled).toBe(false);

    // Setup must succeed (not 409 "2FA đã được bật.") and self-heal mfaEnabled
    const setup = await postJson("/profile/mfa/setup", { password }, token);
    expect(setup.status).toBe(200);
    expect(typeof setup.body.secret).toBe("string");

    // Enable with valid TOTP code must succeed and mark session mfaVerified
    const totpCode = new OTPAuth.TOTP({
      issuer: "CaseFlow AI",
      label: email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(setup.body.secret)
    }).generate();

    const enable = await postJson("/profile/mfa/enable", { code: totpCode }, token);
    expect(enable.status).toBe(200);
    expect(Array.isArray(enable.body.recoveryCodes)).toBe(true);
    expect(enable.body.recoveryCodes).toHaveLength(8);

    // After enabling properly, /security reports mfaEnabled=true and /setup is blocked with 409
    const after = await getJson("/profile/security", token);
    expect(after.status).toBe(200);
    expect(after.body.mfaEnabled).toBe(true);
    expect(after.body.mfaVerified).toBe(true);

    const dupSetup = await postJson("/profile/mfa/setup", { password }, token);
    expect(dupSetup.status).toBe(409);

    const saved = await models.User.findById(userId).select("+mfaSecret").lean<{ mfaEnabled?: boolean; mfaSecret?: string }>();
    expect(saved?.mfaEnabled).toBe(true);
    expect(Boolean(saved?.mfaSecret)).toBe(true);

    // Ensure mfaSecret is never leaked in auth or profile responses
    const me = await getJson("/auth/me", token);
    expect(me.status).toBe(200);
    for (const payload of [login.body, status.body, after.body, me.body]) {
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain("mfaSecret");
      expect(serialized).not.toContain(saved!.mfaSecret!);
    }
  });
});
