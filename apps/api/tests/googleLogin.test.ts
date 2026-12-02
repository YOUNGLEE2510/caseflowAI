import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import type { Server } from "node:http";

// Drives the real callback and ticket exchange with a stand-in for Google; no network or credentials.
const identity = vi.hoisted(() => ({ email: "tenant@google.test", sub: "sub-1" }));
vi.mock("google-auth-library", () => ({
  OAuth2Client: class {
    generateAuthUrl({ state }: { state: string }) { return `https://accounts.example/auth?state=${state}`; }
    async getToken() { return { tokens: { id_token: "fake" } }; }
    async verifyIdToken() { return { getPayload: () => ({ email: identity.email, email_verified: true, sub: identity.sub }) }; }
  },
}));

let database: MongoMemoryServer, server: Server, base = "";
const code = "code-1234567890";

beforeAll(async () => {
  database = await MongoMemoryServer.create({ instance: { launchTimeout: 120000 } });
  for (const [key, value] of Object.entries({
    MONGODB_URI: database.getUri(), JWT_SECRET: "google-test-secret-with-enough-length", AUTO_SEED: "false",
    GOOGLE_OAUTH_CLIENT_ID: "client-id", GOOGLE_OAUTH_CLIENT_SECRET: "client-secret",
    GOOGLE_OAUTH_REDIRECT_URI: "http://localhost/api/auth/google/callback",
  })) vi.stubEnv(key, value);
  const { app } = await import("../src/app.js");
  const models = await import("../src/models.js");
  await mongoose.connect(database.getUri(), { dbName: "google_login_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const org = await models.Organization.create({ name: "Google Test", slug: "google-test" });
  await models.User.create({ organizationId: org._id, name: "Tenant", email: "tenant@google.test", passwordHash: "unused", role: "requester" });
}, 180000);

afterAll(async () => { server?.close(); await mongoose.disconnect(); await database?.stop(); });

async function start() {
  const response = await fetch(`${base}/auth/google?organization=google-test`, { redirect: "manual" });
  return {
    status: response.status,
    cookie: response.headers.get("set-cookie")?.split(";")[0] || "",
    state: new URL(response.headers.get("location") || "http://x").searchParams.get("state") || "",
  };
}

async function callback(query: Record<string, string>, cookie: string) {
  const response = await fetch(`${base}/auth/google/callback?${new URLSearchParams(query)}`, { redirect: "manual", headers: { Cookie: cookie } });
  const ticketCookie = response.headers.getSetCookie().find(value => value.startsWith("caseflow_google_ticket="))?.split(";")[0] || "";
  return { params: new URL(response.headers.get("location")!).searchParams, ticketCookie };
}

const exchange = (ticket: string, cookie: string) => fetch(`${base}/auth/google/exchange`, {
  method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify({ ticket }),
});

async function signIn() {
  const flow = await start();
  return callback({ state: flow.state, code }, flow.cookie);
}

describe("Google sign-in", () => {
  it("signs in the browser that completed the Google step, once", async () => {
    const result = await signIn();
    const ticket = result.params.get("googleCode")!;
    const response = await exchange(ticket, result.ticketCookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("caseflow_refresh=");
    expect((await exchange(ticket, result.ticketCookie)).status).toBe(401);
  });

  it("refuses a ticket opened in another browser", async () => {
    const result = await signIn();
    const ticket = result.params.get("googleCode")!;
    expect((await exchange(ticket, "")).status).toBe(401);
    expect((await exchange(ticket, "caseflow_google_ticket=deadbeef")).status).toBe(401);
    // The rightful browser can still use it: a failed attempt does not spend the ticket.
    expect((await exchange(ticket, result.ticketCookie)).status).toBe(200);
  });

  it("names a cancelled sign-in, an unknown email and a missing state cookie", async () => {
    let flow = await start();
    expect((await callback({ state: flow.state, error: "access_denied" }, flow.cookie)).params.get("oauthError")).toBe("google_cancelled");
    flow = await start();
    expect((await callback({ state: flow.state, code }, "")).params.get("oauthError")).toBe("invalid_request");
    identity.email = "stranger@google.test";
    expect((await signIn()).params.get("oauthError")).toBe("no_account");
    identity.email = "tenant@google.test";
    identity.sub = "sub-2";
    expect((await signIn()).params.get("oauthError")).toBe("no_account");
    identity.sub = "sub-1";
  });

  it("counts the three steps separately for the per-address limit", async () => {
    // Earlier tests already spent several starts; thirty are allowed per minute for this step alone.
    let blocked = 0;
    for (let attempt = 0; attempt < 31; attempt++) if ((await start()).status === 429) blocked++;
    expect(blocked).toBeGreaterThan(0);
    expect((await exchange("0".repeat(64), "")).status).toBe(401);
  });
});
