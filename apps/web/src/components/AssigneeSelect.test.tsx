import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssigneeSelect } from "./AssigneeSelect";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { vi.useRealTimers(); if (root) await act(async () => root!.unmount()); container?.remove(); });

const people = [{ id: "a1", name: "Hoàng Gia Thư", detail: "Điện lạnh" }, { id: "a2", name: "Võ Anh Hạnh", detail: "Điện lạnh" }];
async function render(onChange = vi.fn(), value = "a1") {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<AssigneeSelect label="Người xử lý" value={value} options={people} unassignedLabel="Chưa phân công"
    searchLabel="Tìm theo tên" noMatchLabel="Không có ai khớp" onChange={onChange} />));
  return onChange;
}
const key = (target: Element, name: string) => act(async () => { target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });
async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("AssigneeSelect", () => {
  it("shows the current assignee and marks them selected", async () => {
    await render();
    const button = container.querySelector<HTMLButtonElement>(".u430-tr")!;
    expect(button.textContent).toContain("Hoàng Gia Thư");
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await act(async () => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain("Hoàng Gia Thư");
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(3);
  });

  it("filters by name and picks the highlighted person with Enter", async () => {
    vi.useFakeTimers();
    const onChange = await render();
    await act(async () => container.querySelector<HTMLButtonElement>(".u430-tr")!.click());
    const input = container.querySelector<HTMLInputElement>(".u430-q")!;
    await type(input, "anh");
    expect([...container.querySelectorAll('[role="option"]')].map(option => option.textContent)).toEqual([expect.stringContaining("Võ Anh Hạnh")]);
    await key(input, "Enter");
    expect(onChange).toHaveBeenCalledWith("a2");
    await act(async () => { vi.advanceTimersByTime(400); });
    expect(container.querySelector(".u430-tr")!.getAttribute("aria-expanded")).toBe("false");
  });

  it("says when nobody matches and can unassign", async () => {
    vi.useFakeTimers();
    const onChange = await render();
    await act(async () => container.querySelector<HTMLButtonElement>(".u430-tr")!.click());
    const input = container.querySelector<HTMLInputElement>(".u430-q")!;
    await type(input, "zzz");
    expect(container.querySelector(".u430-no")?.textContent).toBe("Không có ai khớp");
    await type(input, "");
    await act(async () => (container.querySelector('[role="option"]') as HTMLElement).click());
    expect(onChange).toHaveBeenCalledWith(null);
  });
});
