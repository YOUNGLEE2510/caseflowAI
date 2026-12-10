import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";

const config = vi.hoisted(() => ({ LLM_API_KEY: "test-key", LLM_MODEL: "test-model", LLM_BASE_URL: "", LLM_ALLOWED_ORGANIZATIONS: "org" }));
vi.mock("../config.js", () => ({ config }));
import { completeJson } from "./llmClient.js";

afterEach(() => vi.unstubAllGlobals());

async function sentTo(base: string) {
  config.LLM_BASE_URL = base;
  const fetcher = vi.fn(async () => Response.json({ choices: [{ finish_reason: "stop", message: { content: "{}" } }] }));
  vi.stubGlobal("fetch", fetcher);
  await completeJson("org", { system: "s", input: {}, schema: z.object({}) });
  return JSON.parse((fetcher.mock.calls[0] as unknown as [URL, { body: string }])[1].body) as Record<string, unknown>;
}

it("asks OpenAI not to store the request, and sends no such field to other hosts", async () => {
  expect(await sentTo("https://api.openai.com/v1")).toMatchObject({ store: false });
  expect(await sentTo("https://eu.api.openai.com/v1")).toMatchObject({ store: false });
  expect(await sentTo("https://generativelanguage.googleapis.com/v1beta/openai")).not.toHaveProperty("store");
  expect(await sentTo("https://api.openai.com.example.test/v1")).not.toHaveProperty("store");
});
