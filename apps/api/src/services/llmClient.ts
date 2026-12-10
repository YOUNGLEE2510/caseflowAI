// The only place that calls the language-model API (OpenAI-compatible "chat completions").
// Optional: without LLM_API_KEY, LLM_MODEL and an allow-listed organisation nothing is sent.
// Callers redact their own input; every failure comes back as a reason, never as an exception.
import type { z } from "zod";
import { config } from "../config.js";

export function llmEnabled(organizationId: string) {
  return Boolean(config.LLM_API_KEY && config.LLM_MODEL && config.LLM_ALLOWED_ORGANIZATIONS.split(",").map((id) => id.trim()).includes(organizationId));
}

export type LlmFailure = "disabled" | "invalid_configuration" | "quota_exhausted" | "provider_unavailable" | "incomplete_answer" | "unsupported_answer";
export interface LlmUsage { prompt_tokens?: number; completion_tokens?: number }
export type LlmResult<T> = { ok: true; data: T; model: string; usage?: LlmUsage } | { ok: false; reason: LlmFailure };

export async function completeJson<T>(organizationId: string, request: {
  system: string;
  /** Sent as JSON in the user message, so it stays data rather than instructions. */
  input: unknown;
  schema: z.ZodType<T>;
  timeoutMs?: number;
}): Promise<LlmResult<T>> {
  if (!llmEnabled(organizationId)) return { ok: false, reason: "disabled" };
  try {
    const url = new URL(`${config.LLM_BASE_URL.replace(/\/$/, "")}/chat/completions`);
    if (url.protocol !== "https:") return { ok: false, reason: "invalid_configuration" };
    const response = await fetch(url, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(request.timeoutMs ?? 12000),
      headers: { Authorization: `Bearer ${config.LLM_API_KEY}`, "Content-Type": "application/json" },
      // "store" keeps requests out of OpenAI's logs; other OpenAI-compatible hosts may reject the unknown field.
      body: JSON.stringify({ model: config.LLM_MODEL, ...(/(^|\.)api\.openai\.com$/.test(url.hostname) ? { store: false } : {}), max_completion_tokens: 1000,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: request.system }, { role: "user", content: JSON.stringify(request.input) }] })
    });
    if (!response.ok) {
      // Operational diagnostics only: never log provider bodies, keys, prompts or resident data.
      console.warn(JSON.stringify({ level: "warn", event: "llm.provider_rejected", status: response.status }));
      return { ok: false, reason: response.status === 429 ? "quota_exhausted" : "provider_unavailable" };
    }
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string }; finish_reason?: string }>; usage?: LlmUsage };
    if (payload.choices?.[0]?.finish_reason !== "stop") return { ok: false, reason: "incomplete_answer" };
    const parsed = request.schema.safeParse(JSON.parse(payload.choices[0].message?.content || "{}"));
    return parsed.success ? { ok: true, data: parsed.data, model: config.LLM_MODEL, usage: payload.usage } : { ok: false, reason: "unsupported_answer" };
  } catch (error) {
    console.warn(JSON.stringify({ level: "warn", event: "llm.request_failed",
      kind: error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name) ? "timeout" : "network_or_response" }));
    return { ok: false, reason: "provider_unavailable" };
  }
}
