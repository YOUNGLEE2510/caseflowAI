import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IntakeAssistantPanel } from "./IntakeAssistantPanel";
import { api } from "../api";
import type { CaseRecord, ServiceDefinition, User } from "../types";

vi.mock("../api", () => ({ api: vi.fn() }));
vi.mock("lucide-react", () => ({ CheckCircle2: () => null, Sparkles: () => null }));
vi.mock("../i18n", () => ({ useLocale: () => ({ text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const services = [{ key: "water", name: "Nước", team: "Tổ nước" }, { key: "electrical", name: "Điện", team: "Tổ điện" }] as ServiceDefinition[];
const agents = [{ id: "a1", name: "Thợ điện", team: "Tổ điện" }, { id: "a2", name: "Thợ nước", team: "Tổ nước" }] as User[];
const record = { _id: "c1", title: "Báo khói", priority: "normal", serviceKey: "water", team: "Tổ nước", assigneeId: null, ai: { reviewStatus: "pending" } } as unknown as CaseRecord;
const suggestion = { title: "Ổ điện bốc khói", serviceKey: "electrical", modelServiceKey: "electrical", needsServiceChoice: false, assetCode: null,
  priority: "urgent", priorityReasons: ["Nguy cơ cháy"], priorityDisagreement: false, questions: ["Đã ngắt cầu dao chưa?"] };

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); vi.clearAllMocks(); });

async function show(response: unknown, caseRecord = record) {
  vi.mocked(api).mockImplementation(async (path: string) => (path.endsWith("/assistant") ? response : { options: [] }) as never);
  const onApprove = vi.fn(), onAsk = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<IntakeAssistantPanel record={caseRecord} services={services} agents={agents} viewer={{ id: "m1", role: "manager" }} saving={false} onApprove={onApprove} onAsk={onAsk} />));
  return { onApprove, onAsk };
}
const button = (label: string) => [...container.querySelectorAll("button")].find(item => item.textContent === label)!;

describe("intake assistant panel", () => {
  it("clears an existing assignee when the reviewer chooses leave unassigned", async () => {
    const { onApprove } = await show({ assistant: suggestion }, { ...record, serviceKey: "electrical", team: "Tổ điện", assigneeId: "a1" });
    const select = [...container.querySelectorAll("label")].find(label => label.textContent?.startsWith("Giao cho"))!.querySelector("select")!;
    await act(async () => { select.value = ""; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).toContain("chưa giao người");
    await act(async () => button("Duyệt phân luồng").click());
    expect(onApprove).toHaveBeenCalledWith(expect.objectContaining({ assigneeId: null }));
  });
  it("shows what will happen and applies it only when approved", async () => {
    const { onApprove, onAsk } = await show({ assistant: suggestion });
    expect(container.textContent).toContain('Duyệt sẽ chuyển hồ sơ cho "Điện", đặt mức "Khẩn cấp", chưa giao người.');
    expect(onApprove).not.toHaveBeenCalled();
    await act(async () => button("Đưa vào ô phản hồi").click());
    expect(onAsk).toHaveBeenCalledWith("Đã ngắt cầu dao chưa?");
    await act(async () => button("Duyệt phân luồng").click());
    expect(onApprove).toHaveBeenCalledWith({ confirmAi: true, serviceKey: "electrical", priority: "urgent", title: "Ổ điện bốc khói" });
  });

  it("makes a person choose when the two opinions differ", async () => {
    await show({ assistant: { ...suggestion, serviceKey: null, needsServiceChoice: true } });
    expect(container.textContent).toContain("Hai cách phân loại không khớp");
    expect(button("Duyệt phân luồng").disabled).toBe(true);
    const select = [...container.querySelectorAll("label")].find(label => label.textContent?.startsWith("Dịch vụ"))!.querySelector("select")!;
    await act(async () => { select.value = "electrical"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(container.textContent).not.toContain("Hai cách phân loại không khớp");
    expect(button("Duyệt phân luồng").disabled).toBe(false);
  });

  it("says when approving renames the case and lets the reviewer keep the current title", async () => {
    const { onApprove } = await show({ assistant: suggestion });
    expect(container.textContent).toContain('Duyệt sẽ đổi tiêu đề. Tiêu đề hiện tại: "Báo khói".');
    await act(async () => button("Giữ tiêu đề hiện tại").click());
    expect(container.textContent).not.toContain("Duyệt sẽ đổi tiêu đề");
    await act(async () => button("Duyệt phân luồng").click());
    expect(onApprove.mock.calls[0][0]).not.toHaveProperty("title");
  });

  it("flags a priority disagreement even when the safe higher priority is kept", async () => {
    await show({ assistant: { ...suggestion, priorityDisagreement: true } });
    expect(container.textContent).toContain("Luật và mô hình đề xuất mức ưu tiên khác nhau");
    expect(container.textContent).toContain("Khẩn cấp");
  });

  it("adds nothing to the page when no model is configured", async () => {
    await show({ assistant: null, assistantReason: "disabled" });
    expect(container.innerHTML).toBe("");
  });
});
