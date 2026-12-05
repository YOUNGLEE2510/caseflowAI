// Compares three ways of handling the same labelled messages: the local classifier and rules, the
// language model alone, and the hybrid used by the application.
// Usage: npm run evaluate:intake -- --dataset test.csv [--output dir] [--price-in 0.4 --price-out 1.6]
// CSV columns: text,category,priority (labels agreed by human annotators). Needs the AI service
// running and the LLM_* settings; the prices are per million tokens and are yours to supply.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Priority } from "../services/prioritySuggestion.js";

const LEVELS: Priority[] = ["low", "normal", "high", "urgent"];
const SERVICES = [
  { key: "water", name: "Cấp thoát nước", description: "Nước yếu hoặc mất nước, rò rỉ, tắc nghẽn, thấm dột" },
  { key: "electrical", name: "Điện", description: "Mất điện, aptomat, ổ cắm, đèn, dây điện" },
  { key: "internet", name: "Internet", description: "Wi-Fi, mạng dây, modem, mạng diện rộng" },
  { key: "appliances", name: "Thiết bị trong căn", description: "Điều hòa, bình nóng lạnh, máy giặt, tủ lạnh, bếp" },
  { key: "access_security", name: "Ra vào và an ninh", description: "Thẻ, khóa, người lạ, cửa thoát hiểm, camera" },
  { key: "general_support", name: "Hỗ trợ chung", description: "Thủ tục, lịch hẹn, tiếng ồn, vệ sinh, thang máy, nội thất" }
];

export interface Labelled { text: string; category: string; priority: Priority }
/** category null: the arm left the choice to a person. */
export interface Prediction { category: string | null; priority: Priority; ms: number; failed?: boolean }

export function parseCsv(content: string): Labelled[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  const text = content.replace(/^﻿/, "");
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); cell = ""; rows.push(row); row = [];
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const header = (rows.shift() || []).map(value => value.trim().toLowerCase());
  const at = (name: string) => {
    const index = header.indexOf(name);
    if (index < 0) throw new Error(`Thiếu cột "${name}"`);
    return index;
  };
  const [textAt, categoryAt, priorityAt] = [at("text"), at("category"), at("priority")];
  return rows.filter(item => item.some(value => value.trim())).map((item, index) => {
    const category = (item[categoryAt] || "").trim(), priority = (item[priorityAt] || "").trim() as Priority;
    if (!SERVICES.some(service => service.key === category) || !LEVELS.includes(priority) || !(item[textAt] || "").trim()) {
      throw new Error(`Dòng ${index + 2} thiếu nội dung hoặc nhãn không hợp lệ`);
    }
    return { text: item[textAt].trim(), category, priority };
  });
}

const round = (value: number) => Math.round(value * 10_000) / 10_000;

export function score(data: Labelled[], predictions: Prediction[]) {
  const total = data.length;
  const labels = SERVICES.map(service => service.key).filter(key => data.some(row => row.category === key));
  const f1 = labels.map(label => {
    const hit = data.filter((row, i) => row.category === label && predictions[i].category === label).length;
    const predicted = predictions.filter(item => item.category === label).length;
    const actual = data.filter(row => row.category === label).length;
    return predicted + actual ? 2 * hit / (predicted + actual) : 0;
  });
  const urgent = data.map((row, i) => [row, predictions[i]] as const).filter(([row]) => row.priority === "urgent");
  const times = predictions.map(item => item.ms).sort((a, b) => a - b);
  return {
    messages: total,
    // A message left for a person counts as not correct here and is also reported on its own.
    categoryAccuracy: round(data.filter((row, i) => predictions[i].category === row.category).length / total),
    categoryMacroF1: round(f1.reduce((sum, value) => sum + value, 0) / Math.max(1, f1.length)),
    leftForPerson: round(predictions.filter(item => item.category === null).length / total),
    priorityAccuracy: round(data.filter((row, i) => predictions[i].priority === row.priority).length / total),
    urgentRecall: urgent.length ? round(urgent.filter(([, item]) => item.priority === "urgent").length / urgent.length) : null,
    underTriage: round(data.filter((row, i) => LEVELS.indexOf(predictions[i].priority) < LEVELS.indexOf(row.priority)).length / total),
    failedCalls: predictions.filter(item => item.failed).length,
    medianMs: times[Math.floor(times.length / 2)] ?? 0
  };
}

async function main() {
  const argument = (name: string) => { const index = process.argv.indexOf(name); return index > 0 ? process.argv[index + 1] : undefined; };
  const dataset = argument("--dataset");
  if (!dataset) throw new Error("Cần --dataset <tệp CSV có cột text,category,priority>");
  // The script touches no database; these only satisfy the configuration check.
  process.env.MONGODB_URI ||= "mongodb://127.0.0.1:1/evaluation";
  process.env.JWT_SECRET ||= "evaluation-only-not-a-deployment-secret";
  const { config } = await import("../config.js");
  const { llmEnabled } = await import("../services/llmClient.js");
  const { askIntakeModel, mergeIntake } = await import("../services/intakeAssistant.js");
  const { suggestPriority } = await import("../services/prioritySuggestion.js");
  const organizationId = config.LLM_ALLOWED_ORGANIZATIONS.split(",")[0]?.trim() || "";
  if (!llmEnabled(organizationId)) throw new Error("Cần LLM_API_KEY, LLM_MODEL và LLM_ALLOWED_ORGANIZATIONS");

  const data = parseCsv(await readFile(resolve(process.env.INIT_CWD || ".", dataset), "utf8"));
  const options = { services: SERVICES, assets: [] };
  const arms: Record<"local" | "model" | "hybrid", Prediction[]> = { local: [], model: [], hybrid: [] };
  let promptTokens = 0, completionTokens = 0;
  for (const [index, row] of data.entries()) {
    let started = performance.now();
    const response = await fetch(`${config.AI_SERVICE_URL}/classify`, { method: "POST", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", ...(config.AI_INTERNAL_TOKEN ? { "X-Internal-Token": config.AI_INTERNAL_TOKEN } : {}) },
      body: JSON.stringify({ text: row.text }) });
    if (!response.ok) throw new Error(`Dịch vụ AI trả ${response.status}; chạy "npm run dev:ai" trước.`);
    const { label } = await response.json() as { label: string };
    const priority = suggestPriority({ text: row.text, category: label });
    const localMs = performance.now() - started;
    arms.local.push({ category: label, priority: priority.priority, ms: Math.round(localMs) });

    started = performance.now();
    const reply = await askIntakeModel(organizationId, row.text, options);
    const modelMs = performance.now() - started;
    if (reply.ok) {
      promptTokens += reply.usage?.prompt_tokens || 0;
      completionTokens += reply.usage?.completion_tokens || 0;
      const known = SERVICES.some(service => service.key === reply.data.serviceKey) ? reply.data.serviceKey : null;
      arms.model.push({ category: known, priority: reply.data.priority || "normal", ms: Math.round(modelMs) });
      const merged = mergeIntake({ serviceKey: label, priority }, reply.data, options);
      arms.hybrid.push({ category: merged.serviceKey, priority: merged.priority, ms: Math.round(localMs + modelMs) });
    } else {
      // As in the application: when the model fails, the hybrid keeps the local result.
      arms.model.push({ category: null, priority: "normal", ms: Math.round(modelMs), failed: true });
      arms.hybrid.push({ category: label, priority: priority.priority, ms: Math.round(localMs + modelMs), failed: true });
    }
    process.stdout.write(`\r${index + 1}/${data.length}`);
  }

  const priceIn = Number(argument("--price-in")), priceOut = Number(argument("--price-out"));
  const report = {
    metadata: { generatedAt: new Date().toISOString(), dataset, model: config.LLM_MODEL, messages: data.length,
      note: "Chỉ ghi vào báo cáo khi biết nguồn dữ liệu và cách gán nhãn." },
    local: score(data, arms.local), model: score(data, arms.model), hybrid: score(data, arms.hybrid),
    tokens: { prompt: promptTokens, completion: completionTokens },
    estimatedCost: priceIn >= 0 && priceOut >= 0 ? round((promptTokens * priceIn + completionTokens * priceOut) / 1_000_000) : null
  };
  const output = resolve(process.env.INIT_CWD || ".", argument("--output") || "artifacts/ai-evaluation");
  await mkdir(output, { recursive: true });
  await writeFile(resolve(output, "intake-comparison.json"), JSON.stringify(report, null, 2), "utf8");
  console.log(`\n${JSON.stringify(report, null, 2)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
