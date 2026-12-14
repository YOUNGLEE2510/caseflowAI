import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../../i18n";
import { Pagination } from "./Pagination";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

async function render(page: number, totalPages: number, onPageChange = vi.fn()) {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(<LocaleProvider><Pagination page={page} totalPages={totalPages} total={totalPages * 10} limit={10} onPageChange={onPageChange} /></LocaleProvider>));
  return onPageChange;
}
const slots = () => [...container.querySelectorAll(".u449-n")].map(slot => slot.textContent);

describe("Pagination", () => {
  it("keeps seven slots with ellipses around the current page", async () => {
    await render(10, 20);
    expect(slots()).toEqual(["1", "…", "9", "10", "11", "…", "20"]);
    expect(container.querySelector('[aria-current="page"]')?.textContent).toBe("10");
    expect(container.querySelectorAll('.u449-n[aria-hidden="true"]')).toHaveLength(2);
  });

  it("shows every page when there are seven or fewer", async () => {
    await render(2, 3);
    expect(slots()).toEqual(["1", "2", "3"]);
  });

  it("moves with the arrows and page buttons, and disables the arrows at the ends", async () => {
    const onPageChange = await render(1, 20);
    const previous = container.querySelector<HTMLButtonElement>('[aria-label="Trang trước"]')!;
    const next = container.querySelector<HTMLButtonElement>('[aria-label="Trang sau"]')!;
    expect(previous.disabled).toBe(true);
    await act(async () => next.click());
    expect(onPageChange).toHaveBeenLastCalledWith(2);
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Trang 20"]')!.click());
    expect(onPageChange).toHaveBeenLastCalledWith(20);
  });
});
