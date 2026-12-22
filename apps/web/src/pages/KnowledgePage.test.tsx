import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { KnowledgePage } from "./KnowledgePage";
import { api } from "../api";

const auth = vi.hoisted(() => ({ role: "requester" }));
vi.mock("../api", () => ({ api: vi.fn() }));
vi.mock("lucide-react", async load => Object.fromEntries(Object.keys(await load<object>()).map(name => [name, () => null])));
vi.mock("../auth", () => ({ useAuth: () => ({ user: { role: auth.role } }) }));
vi.mock("../hooks/useApiData", () => ({ useApiData: () => ({ data: null, loading: false, error: "", reload: vi.fn() }) }));
vi.mock("../i18n", () => ({ useLocale: () => ({ locale: "vi", text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); vi.clearAllMocks(); });

const staffAnswer = "Đã tìm thấy tài liệu liên quan; nhân viên cần kiểm tra nguồn trước khi phản hồi.";
const emptyAnswer = "Chưa tìm thấy căn cứ đủ liên quan trong kho tri thức.";
const citation = { id: "k1", title: "Nước yếu", sourceLabel: "Hướng dẫn", excerpt: "Kiểm tra van", score: 0.4 };

async function ask(role: string, answer: string, citations: unknown[]) {
  auth.role = role;
  vi.mocked(api).mockResolvedValue({ answer, citations } as never);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<KnowledgePage />));
  const input = container.querySelector<HTMLInputElement>("form input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Nước yếu");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  return container.querySelector(".knowledge-answer > p")!.textContent;
}

it("tells residents what to do next instead of giving staff instructions", async () => {
  expect(await ask("requester", staffAnswer, [citation])).toBe("Đã tìm thấy hướng dẫn liên quan. Nếu chưa xử lý được, hãy gửi phản ánh.");
});

it("keeps the staff reminder for staff and the refusal for residents", async () => {
  expect(await ask("agent", staffAnswer, [citation])).toBe(staffAnswer);
  await act(async () => root!.unmount()); container.remove(); root = undefined;
  expect(await ask("requester", emptyAnswer, [])).toBe(emptyAnswer);
});
