import { readdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const files = (await readdir("tests/e2e")).filter(file => file.endsWith(".spec.ts")).sort();
const failures = [];
const blocked = [];
// Playwright can return before its isolated server releases the Windows port.
function portAvailable() {
  return new Promise(resolve => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(5188, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}
async function waitForPort() {
  const deadline = Date.now() + 35000;
  do {
    if (await portAvailable()) return true;
    await delay(500);
  } while (Date.now() < deadline);
  return false;
}
for (const file of files) {
  console.log(`\nE2E suite: ${file}`);
  if (!await waitForPort()) {
    console.error(`Blocked: port 5188 is still occupied; did not run ${file}.`);
    blocked.push(file);
    break;
  }
  const code = await new Promise((done, reject) => {
    const child = spawn(process.execPath, [resolve("node_modules/@playwright/test/cli.js"), "test", `tests/e2e/${file}`, `--output=artifacts/e2e-batches/${file.slice(0, -8)}`], { stdio: "inherit", env: process.env });
    child.once("error", reject);
    child.once("exit", (code, signal) => done(signal ? 1 : code ?? 1));
  });
  if (code !== 0) failures.push(file);
}
console.log(`\nE2E suites: ${files.length - failures.length - (blocked.length ? files.length - files.indexOf(blocked[0]) : 0)}/${files.length} passed`);
if (failures.length) console.error(`Failed suites: ${failures.join(", ")}`);
if (blocked.length) console.error(`Not run: ${files.slice(files.indexOf(blocked[0])).join(", ")}`);
process.exitCode = failures.length || blocked.length ? 1 : 0;
