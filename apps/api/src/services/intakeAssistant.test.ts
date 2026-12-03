import { expect, it, vi } from "vitest";
vi.mock("../config.js", () => ({ config: { LLM_API_KEY: "", LLM_MODEL: "", LLM_BASE_URL: "https://example.test/v1", LLM_ALLOWED_ORGANIZATIONS: "" } }));
import { assistIntake, mergeIntake } from "./intakeAssistant.js";

const options = { services: [{ key: "water", name: "Nước" }], assets: [] };
const local = { serviceKey: null, priority: { priority: "normal" as const, reasons: ["Luật"] } };
const reply = { title: "", serviceKey: null, assetCode: null, priority: "high" as const, priorityReason: "Rò lan rộng", questions: [] };

it("without a configured model nothing is sent and the local result stands", async () => {
  const fetcher = vi.fn(); vi.stubGlobal("fetch", fetcher);
  expect(await assistIntake({ organizationId: "org", userId: "user", text: "Nước rò", local, options }))
    .toEqual({ source: "local", assistant: null, assistantReason: "disabled" });
  expect(fetcher).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

it("lets the model raise the priority and says why", () => {
  expect(mergeIntake(local, reply, options)).toMatchObject({ priority: "high", priorityReasons: ["Luật", "Rò lan rộng"], needsServiceChoice: true });
});
