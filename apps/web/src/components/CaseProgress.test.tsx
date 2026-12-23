import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CaseProgress } from "./CaseProgress";
import type { CaseRecord } from "../types";

vi.mock("../i18n", () => ({ useLocale: () => ({ locale: "vi", text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

it("announces the status shown on screen after each change and stays silent on first load", async () => {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  const show = (status: CaseRecord["status"]) => act(async () => root!.render(<CaseProgress record={{ status, dueAt: new Date(Date.now() + 86_400_000).toISOString() }} />));
  const announced = () => container.querySelector("[aria-live]")!.textContent;
  await show("triaged");
  expect(announced()).toBe("");
  for (const [status, message] of [["in_progress", "Đang xử lý"], ["waiting", "Chờ phản hồi"], ["in_progress", "Đang xử lý"],
    ["resolved", "Đã giải quyết, chờ đóng hồ sơ"], ["triaged", "Đã phân loại, chờ xử lý"]] as const) {
    await show(status);
    expect(announced()).toBe(message);
  }
});
