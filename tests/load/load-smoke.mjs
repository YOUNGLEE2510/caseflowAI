#!/usr/bin/env node
/**
 * CF-17: Isolated load smoke test for CaseFlow API.
 * Defaults to localhost (http://127.0.0.1:4000) and refuses remote origins unless --allow-remote is passed.
 *
 * Usage:
 *   node tests/load/load-smoke.mjs
 *   BASE_URL=http://127.0.0.1:4000 CONCURRENCY=10 REQUESTS=100 node tests/load/load-smoke.mjs
 */
const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 10));
const totalRequests = Math.max(1, Number(process.env.REQUESTS || 100));
const p95BudgetMs = Math.max(50, Number(process.env.P95_BUDGET_MS || 1500));
const targetPath = process.env.LOAD_PATH || "/api/health";
const allowRemote = process.argv.includes("--allow-remote");

const parsed = new URL(baseUrl);
if (!allowRemote && !["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
  console.error(`Refusing to run load test against remote host "${parsed.hostname}" without --allow-remote.`);
  process.exit(2);
}

const latencies = [];
const statuses = new Map();
let failures = 0;
let issued = 0;
const startedAt = performance.now();

async function worker() {
  while (true) {
    const idx = issued++;
    if (idx >= totalRequests) return;
    const t0 = performance.now();
    try {
      const response = await fetch(`${baseUrl}${targetPath}`, { signal: AbortSignal.timeout(15000) });
      await response.text();
      latencies.push(performance.now() - t0);
      statuses.set(response.status, (statuses.get(response.status) || 0) + 1);
      if (!response.ok) failures += 1;
    } catch {
      latencies.push(performance.now() - t0);
      failures += 1;
      statuses.set("ERR", (statuses.get("ERR") || 0) + 1);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedSec = (performance.now() - startedAt) / 1000;
latencies.sort((a, b) => a - b);
const pct = (p) => Math.round(latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * p))] || 0);
const errorRate = failures / totalRequests;

const summary = {
  target: `${baseUrl}${targetPath}`,
  requests: totalRequests,
  concurrency,
  elapsedSec: Number(elapsedSec.toFixed(2)),
  rps: Number((totalRequests / elapsedSec).toFixed(1)),
  minMs: Math.round(latencies[0] || 0),
  p50Ms: pct(0.5),
  p95Ms: pct(0.95),
  p99Ms: pct(0.99),
  maxMs: Math.round(latencies[latencies.length - 1] || 0),
  errorRate: Number((errorRate * 100).toFixed(2)),
  statuses: Object.fromEntries(statuses)
};

console.log(JSON.stringify(summary, null, 2));
if (errorRate > 0.01 || summary.p95Ms > p95BudgetMs) {
  console.error(`Load budget failed (errorRate=${summary.errorRate}%, p95=${summary.p95Ms}ms > ${p95BudgetMs}ms).`);
  process.exit(1);
}
