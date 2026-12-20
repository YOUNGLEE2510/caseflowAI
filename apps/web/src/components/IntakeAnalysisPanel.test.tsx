import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntakeAnalysisPanel, type IntakeAnalysis } from "./IntakeAnalysisPanel";
import type { ServiceDefinition } from "../types";

vi.mock("lucide-react", () => ({ CheckCircle2: () => null, Gauge: () => null, SearchCheck: () => null, Sparkles: () => null, TriangleAlert: () => null }));
vi.mock("../i18n", () => ({ useLocale: () => ({ locale: "vi", text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const services = [
  { key: "svc-water", name: "Cấp thoát nước", category: "water", team: "Tổ nước" },
  { key: "svc-electrical", name: "Điện", category: "electrical", team: "Tổ điện" }
] as ServiceDefinition[];
const analysis = (provider: string): IntakeAnalysis => ({
  classification: { label: "water", confidence: 0.7, summary: "", extracted: {}, provider,
    topCandidates: [{ label: "water", score: 0.7 }, { label: "electrical", score: 0.1 }, { label: "internet", score: 0.07 }, { label: "appliances", score: 0.05 }] },
  similar: [], service: services[0], needsReview: false
});

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

async function show(provider: string, serviceKey = "svc-water") {
  const onChangeService = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<IntakeAnalysisPanel analysis={analysis(provider)} title="" serviceKey={serviceKey} propertyCode="" unitCode="" priority="normal"
    units={[]} services={services} canSetPriority onChangeService={onChangeService} onUseTitle={vi.fn()} onUseLocation={vi.fn()} onUsePriority={vi.fn()} />));
  return { onChangeService, items: [...container.querySelectorAll(".candidate-list li")] };
}

describe("intake analysis panel", () => {
  it("lists the model's three best categories in order with bands, not percentages", async () => {
    const { items } = await show("ml-service");
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toContain("Cấp thoát nước");
    expect(items[0].textContent).toContain("Trung bình");
    expect(items[0].textContent).toContain("Đang chọn");
    expect(items[1].textContent).toContain("Điện");
    expect(container.querySelector(".candidate-list")!.textContent).not.toContain("%");
  });
  it("changes the service only when a candidate is chosen", async () => {
    const { items, onChangeService } = await show("ml-service");
    expect(onChangeService).not.toHaveBeenCalled();
    await act(async () => items[1].querySelector("button")!.click());
    expect(onChangeService).toHaveBeenCalledExactlyOnceWith("svc-electrical");
    expect(items[2].querySelector("button")).toBeNull();
  });
  it("does not rank categories when the keyword fallback answered", async () => {
    const { items, onChangeService } = await show("fallback", "");
    expect(items).toHaveLength(0);
    await act(async () => [...container.querySelectorAll("button")].find(item => item.textContent === "Chọn dịch vụ gợi ý")!.click());
    expect(onChangeService).toHaveBeenCalledWith("svc-water");
  });
});
