import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CaseKanbanBoard } from "./CaseKanbanBoard";
import type { CaseRecord } from "../types";

vi.mock("lucide-react", async load => Object.fromEntries(Object.keys(await load<object>()).map(name => [name, () => null])));
vi.mock("react-router-dom", () => ({ Link: ({ children, to }: { children: React.ReactNode; to: string }) => <a href={to}>{children}</a> }));
const auth = vi.hoisted(() => ({ user: { id: "m1", role: "manager", team: "" } }));
vi.mock("../auth", () => ({ useAuth: () => auth }));
vi.mock("./Toast", () => ({ useToast: () => ({ success: () => undefined }) }));
vi.mock("../i18n", () => ({ getStoredLocale: () => "vi", useLocale: () => ({ locale: "vi", text: (vi: string) => vi }) }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

it("tells a column whose cases sit on another page apart from an empty one", async () => {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  const record = { _id: "c1", code: "CF-2026-0001", title: "Rò nước trong bếp", status: "new", priority: "normal", requesterName: "Nguyễn Minh Anh", dueAt: new Date(Date.now() + 86_400_000).toISOString(), updatedAt: new Date().toISOString() } as CaseRecord;
  await act(async () => root!.render(<CaseKanbanBoard cases={[record]} counts={{ new: 1, waiting: 7 }} />));
  const columns = [...container.querySelectorAll(".case-board-column")].map(column => [
    column.querySelector("header span")!.textContent, column.querySelector(".case-board-empty")?.textContent ?? null
  ]);
  expect(columns).toEqual([["1 / 1", null], ["0 / 0", "Không có hồ sơ"], ["0 / 7", "7 hồ sơ nằm ở trang khác"], ["0 / 0", "Không có hồ sơ"]]);
});

it("offers staff only the unassigned cases of their own department", async () => {
  auth.user = { id: "a1", role: "agent", team: "Buồng phòng" };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  const record = (team: string) => ({ _id: team, code: team, title: team, team, status: "triaged", priority: "normal", requesterName: "Lê Thị Mai", dueAt: new Date(Date.now() + 86_400_000).toISOString(), updatedAt: new Date().toISOString() }) as CaseRecord;
  await act(async () => root!.render(<CaseKanbanBoard cases={[record("Buồng phòng"), record("Kỹ thuật điện nước")]} counts={{ triaged: 2 }} />));
  expect([...container.querySelectorAll(".case-board-card")].map(card => card.textContent!.includes("Nhận hồ sơ"))).toEqual([true, false]);
});
