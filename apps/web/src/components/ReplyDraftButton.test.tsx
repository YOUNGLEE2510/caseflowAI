import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { ReplyDraftButton } from "./ReplyDraftButton";
import { api } from "../api";

vi.mock("../api", () => ({ api: vi.fn() }));
vi.mock("lucide-react", () => ({ Sparkles: () => null }));
vi.mock("../i18n", () => ({ useLocale: () => ({ text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); vi.clearAllMocks(); });

function server(recommendation: unknown, generation = true) {
  vi.mocked(api).mockImplementation(async (path: string) => (path === "/knowledge/capabilities" ? { generation } : { recommendation }) as never);
}
async function show(hasText = false) {
  const onDraft = vi.fn();
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<ReplyDraftButton caseId="c1" disabled={false} hasText={hasText} onDraft={onDraft} />));
  return { onDraft, button: container.querySelector("button")! };
}

it("fills the reply without source markers and posts no comment", async () => {
  server({ _id: "r1", citations: [{ id: "k1", title: "Xử lý rò rỉ" }], items: [{ _id: "i1", action: "draft_reply", content: "Anh chị khóa van tổng [S1]." }] });
  const { onDraft, button } = await show();
  await act(async () => button.click());
  expect(onDraft).toHaveBeenCalledWith("Anh chị khóa van tổng.");
  expect(container.textContent).toContain("Xử lý rò rỉ");
  expect(vi.mocked(api).mock.calls.some(call => String(call[0]).includes("/comments"))).toBe(false);
});

it("explains when there is nothing to draft and never overwrites typed text", async () => {
  server({ _id: "r2", citations: [], items: [] });
  const first = await show();
  await act(async () => first.button.click());
  expect(first.onDraft).not.toHaveBeenCalled();
  expect(container.textContent).toContain("Chưa soạn được");
  await act(async () => root!.unmount());
  const second = await show(true);
  expect(second.button.disabled).toBe(true);
});

it("stays out of the page when no model is configured", async () => {
  server(null, false);
  await show();
  expect(container.innerHTML).toBe("");
});
