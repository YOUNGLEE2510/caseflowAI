import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import { createServer } from "vite";
import { mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const database = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ launchTimeout: 120000 }] });
const uploads = await mkdtemp(join(tmpdir(), "caseflow-e2e-"));
process.env.NODE_ENV = "test";
process.env.DEPLOYMENT_MODE = "local";
// Browser workflows share one IP and deliberately issue requests faster than a person.
process.env.API_RATE_LIMIT_PER_MINUTE = "1000";
process.env.MONGODB_URI = database.getUri();
process.env.MONGODB_DB = "caseflow_e2e_isolated";
// Give the local test worker the disposable database address for persistence assertions.
const dbInfo = join(tmpdir(), `caseflow-e2e-${process.env.CASEFLOW_E2E_CONTROL_TOKEN}.uri`);
await writeFile(dbInfo, database.getUri("caseflow_e2e_isolated"), { flag: "wx", mode: 0o600 });
process.env.JWT_SECRET = "e2e-isolated-secret-not-for-deployment";
process.env.AUTO_SEED = "false";
process.env.STORAGE_PROVIDER = "local";
process.env.SMTP_HOST = "";
process.env.LLM_API_KEY = "";
process.env.UPLOAD_DIR = uploads;
process.env.AI_SERVICE_URL = "http://127.0.0.1:1";
process.env.WEB_ORIGIN = "http://127.0.0.1:5188";
const { app } = await import("../../apps/api/src/app.js");
const { seedDatabase } = await import("../../apps/api/src/seed.js");
await mongoose.connect(database.getUri(), { dbName: process.env.MONGODB_DB });
await seedDatabase(false);
const { KnowledgeArticle, Organization, User } = await import("../../apps/api/src/models.js");
// Approved fixture only in this disposable database; never publish production drafts.
const { LOCAL_ORGANIZATION_SLUG } = await import("../../apps/api/src/seed.js");
const organization = await Organization.findOne({ slug: LOCAL_ORGANIZATION_SLUG });
const adminFixture = await User.findOne({ organizationId: organization!._id, role: "org_admin" }).select("+passwordHash");
await User.create({ organizationId: organization!._id, name: "Platform test admin", email: "platform@caseflow.local", passwordHash: adminFixture!.passwordHash, role: "platform_admin", active: true });
// Approved fixture only in this disposable database; never publish production drafts.
await KnowledgeArticle.create({ organizationId: organization!._id, title: "Kiểm thử cấp lại thẻ ra vào",
  content: "Tài liệu kiểm thử: người thuê mất thẻ ra vào liên hệ lễ tân để khóa thẻ cũ và xác minh trước khi cấp thẻ mới.",
  category: "access_security", sourceLabel: "Fixture E2E, không phải quy trình thực tế", status: "published", audience: "all", effectiveAt: new Date(), reviewedByName: "E2E reviewer", reviewedAt: new Date() });
const api = app.listen(0, "127.0.0.1");
await new Promise<void>((done) => api.once("listening", done));
const address = api.address();
if (!address || typeof address === "string") throw new Error("No API port");
if (!/^[a-f0-9-]{36}$/i.test(process.env.CASEFLOW_E2E_CONTROL_TOKEN || "")) throw new Error("E2E control token missing or invalid.");
const web = await createServer({
  root: resolve("apps/web"), configFile: resolve("apps/web/vite.config.ts"),
  plugins: [{ name: "caseflow-e2e-control", configureServer(server) {
    server.middlewares.use("/__e2e/shutdown", (req, res) => {
      if (req.method !== "POST" || req.headers["x-e2e-control"] !== process.env.CASEFLOW_E2E_CONTROL_TOKEN) {
        res.statusCode = 403; res.end(); return;
      }
      res.setHeader("Connection", "close");
      res.end("closing");
      setImmediate(() => void close());
    });
  } }],
  server: { host: "127.0.0.1", port: 5188, strictPort: true, proxy: { "/api": { target: `http://127.0.0.1:${address.port}`, changeOrigin: true } } }
});
await web.listen();
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  const watchdog = setTimeout(() => { console.error("E2E cleanup exceeded its deadline."); process.exit(1); }, 12000);
  watchdog.unref();
  web.ws.close();
  web.httpServer?.closeAllConnections();
  await web.close();
  api.closeAllConnections();
  await new Promise<void>((done) => api.close(() => done()));
  await mongoose.disconnect();
  await database.stop();
  await rm(dbInfo, { force: true });
  if (dirname(resolve(uploads)) !== resolve(tmpdir()) || !basename(uploads).startsWith("caseflow-e2e-")) throw new Error("Unexpected E2E cleanup path");
  await rm(uploads, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 });
  await mkdir(resolve("artifacts/e2e-control"), { recursive: true });
  await writeFile(resolve("artifacts/e2e-control", `${process.env.CASEFLOW_E2E_CONTROL_TOKEN}.complete`), "complete", { flag: "wx" });
  clearTimeout(watchdog);
  console.log("Isolated E2E cleanup complete.");
  process.exit(0);
}
process.once("SIGTERM", () => void close());
process.once("SIGINT", () => void close());
console.log("Isolated E2E app ready on http://127.0.0.1:5188");
