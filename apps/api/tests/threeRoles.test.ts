import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import type { Server } from "node:http";

const password = "TestPassword123!";
let database: MongoMemoryReplSet, server: Server, base = "";
let models: typeof import("../src/models.js");
const people: Record<string, any> = {};
const tokens: Record<string, string> = {};

beforeAll(async () => {
  database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 120000 }] });
  for (const [key, value] of Object.entries({ MONGODB_URI: database.getUri(), JWT_SECRET: "roles-test-secret-with-enough-length", AUTO_SEED: "false" })) vi.stubEnv(key, value);
  const { app } = await import("../src/app.js");
  models = await import("../src/models.js");
  await mongoose.connect(database.getUri(), { dbName: "roles_test" });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const org = await models.Organization.create({ name: "Roles", slug: "roles" });
  const passwordHash = await bcrypt.hash(password, 4);
  for (const [name, extra] of Object.entries({
    director: { role: "org_admin" }, manager: { role: "manager" }, participant: { role: "manager", studyCode: "p01" }, agent: { role: "agent", team: "IT" }
  })) {
    people[name] = await models.User.create({ organizationId: org._id, name, email: `${name}@roles.test`, passwordHash, ...extra });
    const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ organizationSlug: "roles", email: `${name}@roles.test`, password }) });
    const body = await response.json() as { token: string; user: { role: string } };
    tokens[name] = body.token;
    people[name].shownRole = body.user.role;
  }
}, 180000);

afterAll(async () => { server?.close(); await mongoose.disconnect(); await database?.stop(); });

async function call(who: string, path: string, method = "GET", body?: unknown) {
  const response = await fetch(`${base}${path}`, { method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokens[who]}` }, body: body ? JSON.stringify(body) : undefined });
  return response.status;
}

it("shows former administrators as managers and gives every manager administration", async () => {
  expect(people.director.shownRole).toBe("manager");
  for (const who of ["director", "manager"]) expect(await call(who, "/study/export.csv")).toBe(200);
  expect(await call("agent", "/study/export.csv")).toBe(403);
});

it("keeps user-study participants out of administration", async () => {
  expect(await call("participant", "/study/export.csv")).toBe(403);
  expect(await call("participant", `/users/${people.agent._id}`, "PATCH", { title: "Changed" })).toBe(403);
});

it("stops a manager from locking themself out or taking over another manager", async () => {
  expect(await call("manager", `/users/${people.manager._id}`, "PATCH", { role: "agent", team: "IT" })).toBe(403);
  expect(await call("manager", `/users/${people.manager._id}`, "PATCH", { active: false })).toBe(403);
  expect(await call("manager", `/users/${people.director._id}/password`, "PATCH", { password: "AnotherPassword123!" })).toBe(403);
  // Saving a former administrator without changing the role is not a role change.
  expect(await call("manager", `/users/${people.director._id}`, "PATCH", { role: "manager", title: "Giám đốc" })).toBe(200);
  expect((await models.User.findById(people.director._id)).role).toBe("org_admin");
});

it("no longer accepts the former administrator values for new accounts", async () => {
  expect(await call("manager", "/users", "POST", { name: "New admin", email: "new@roles.test", password: "AnotherPassword123!", role: "org_admin" })).toBeGreaterThanOrEqual(400);
});

it("cannot reset a former manager's password by demoting and promoting them", async () => {
  const target = await models.User.create({ organizationId: people.manager.organizationId, name: "Protected manager", email: "protected@roles.test",
    passwordHash: await bcrypt.hash(password, 4), role: "manager" });
  expect(await call("manager", `/users/${target._id}`, "PATCH", { role: "agent", team: "IT" })).toBe(200);
  expect(await call("manager", `/users/${target._id}/password`, "PATCH", { password: "AttackerPassword123!" })).toBe(403);
  expect(await call("manager", `/users/${target._id}`, "PATCH", { role: "manager" })).toBe(200);
  const login = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ organizationSlug: "roles", email: "protected@roles.test", password }) });
  expect(login.status).toBe(200);
});

it("keeps at least one active manager when two managers deactivate each other concurrently", async () => {
  for (let i = 0; i < 4; i++) {
    const org = await models.Organization.create({ name: `Concurrent ${i}`, slug: `concurrent-${i}` });
    const users = await models.User.create(["a", "b"].map(name => ({ organizationId: org._id, name, email: `${name}@concurrent.test`,
      passwordHash: people.manager.passwordHash, role: "manager" })));
    const pairTokens: string[] = [];
    for (const user of users) {
      const response = await fetch(`${base}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationSlug: org.slug, email: user.email, password }) });
      pairTokens.push((await response.json() as { token: string }).token);
    }
    const results = await Promise.all(pairTokens.map((token, index) => fetch(`${base}/users/${users[1 - index]._id}`, {
      method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ active: false })
    })));
    expect(results.filter(response => response.ok)).toHaveLength(1);
    expect(await models.User.countDocuments({ organizationId: org._id, role: "manager", active: true })).toBe(1);
  }
});
