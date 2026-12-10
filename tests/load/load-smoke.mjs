#!/usr/bin/env node
/**
 * CF-17: Isolated load smoke test for CaseFlow API.
 * Supports both public health checks and authenticated operational workloads
 * (dashboard, case queue, knowledge search) against local/isolated environments.
 * Refuses remote origins unless --allow-remote is explicitly passed.
 *
 * Usage:
 *   node tests/load/load-smoke.mjs
 *   BASE_URL=http://127.0.0.1:4000 CONCURRENCY=10 REQUESTS=100 LOAD_EMAIL=pham.ha@canho.local LOAD_PASSWORD=... LOAD_ORG=canho node tests/load/load-smoke.mjs
 */
const baseUrl = (process.env.BASE_URL || "http://127.0.0.1:4000").replace(/\/$/, "");
const concurrency = Math.max(1, Number(process.env.CONCURRENCY || 10));
const totalRequests = Math.max(1, Number(process.env.REQUESTS || 100));
const p95BudgetMs = Math.max(50, Number(process.env.P95_BUDGET_MS || 1500));
const allowRemote = process.argv.includes("--allow-remote");

const parsed = new URL(baseUrl);
if (!allowRemote && !["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
  console.error(`Refusing to run load test against remote host "${parsed.hostname}" without --allow-remote.`);
  process.exit(2);
}

let token = "";
const email = process.env.LOAD_EMAIL || "";
const password = process.env.LOAD_PASSWORD || "";
const organizationSlug = process.env.LOAD_ORG || "canho";

if (email && password) {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ organizationSlug, email, password }),
    signal: AbortSignal.timeout(15000)
  });
  if (!loginRes.ok) {
    console.error(`Load test login failed with HTTP ${loginRes.status}`);
    process.exit(1);
  }
  const data = await loginRes.json();
  token = data.token || "";
}

const paths = token
  ? (process.env.LOAD_PATHS ? process.env.LOAD_PATHS.split(",").map((p) => p.trim()).filter(Boolean) : ["/api/dashboard", "/api/cases?limit=20", "/api/knowledge"])
  : [process.env.LOAD_PATH || "/api/health"];

const latencies = [];
const byPath = new Map(paths.map((p) => [p, []]));
const statuses = new Map();
let failures = 0;
let issued = 0;
const startedAt = performance.now();

async function worker() {
  while (true) {
    const idx = issued++;
    if (idx >= totalRequests) return;
    const path = paths[idx % paths.length];
    const t0 = performance.now();
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(15000)
      });
      await response.text();
      const dur = performance.now() - t0;
      latencies.push(dur);
      byPath.get(path).push(dur);
      statuses.set(response.status, (statuses.get(response.status) || 0) + 1);
      if (!response.ok) failures += 1;
    } catch {
      const dur = performance.now() - t0;
      latencies.push(dur);
      byPath.get(path).push(dur);
      failures += 1;
      statuses.set("ERR", (statuses.get("ERR") || 0) + 1);
    }
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedSec = (performance.now() - startedAt) / 1000;
const summarize = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const pct = (p) => Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))] || 0);
  return { n: s.length, minMs: Math.round(s[0] || 0), p50Ms: pct(0.5), p95Ms: pct(0.95), p99Ms: pct(0.99), maxMs: Math.round(s[s.length - 1] || 0) };
};

const overall = summarize(latencies);
const errorRate = failures / totalRequests;
const summary = {
  mode: token ? "authenticated-business" : "public-health",
  baseUrl,
  concurrency,
  elapsedSec: Number(elapsedSec.toFixed(2)),
  rps: Number((totalRequests / elapsedSec).toFixed(1)),
  errorRate: Number((errorRate * 100).toFixed(2)),
  statuses: Object.fromEntries(statuses),
  overall,
  endpoints: Object.fromEntries([...byPath.entries()].map(([p, arr]) => [p, summarize(arr)]))
};

console.log(JSON.stringify(summary, null, 2));
if (errorRate > 0.01 || overall.p95Ms > p95BudgetMs) {
  console.error(`Load budget failed (errorRate=${summary.errorRate}%, p95=${overall.p95Ms}ms > ${p95BudgetMs}ms).`);
  process.exit(1);
}
