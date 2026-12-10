import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
vi.mock("../src/config.js", () => ({ config: {
  LLM_API_KEY: "private-test-key", LLM_MODEL: "test-model", LLM_ALLOWED_ORGANIZATIONS: "org-test", LLM_BASE_URL: "https://provider.test/v1"
} }));
import { completeJson } from "../src/services/llmClient.js";
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const request = { system: "JSON only", input: { text: "private resident text" }, schema: z.object({ answer: z.string() }) };
it("logs only provider rejection status, without credentials or input", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("private provider body", { status: 401 })));
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await completeJson("org-test", request)).toEqual({ ok: false, reason: "provider_unavailable" });
  expect(log).toHaveBeenCalledWith(expect.stringContaining('"status":401'));
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-test-key|resident text|provider body/);
});
it("logs a generic failure kind rather than the exception message", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private-test-key at private-provider-url")));
  const log = vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await completeJson("org-test", request)).toEqual({ ok: false, reason: "provider_unavailable" });
  expect(log).toHaveBeenCalledWith(expect.stringContaining('"event":"llm.request_failed"'));
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-test-key|private-provider-url/);
});
