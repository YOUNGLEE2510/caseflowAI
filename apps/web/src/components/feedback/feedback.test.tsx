import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyState, ErrorState, LoadingState, SkeletonList, SuccessState, TableSkeleton } from "./index";

vi.mock("lucide-react", () => ({ AlertCircle: () => null, Inbox: () => null }));
vi.mock("../../i18n", () => ({ useLocale: () => ({ text: (vi_: string) => vi_ }) }));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
let container: HTMLDivElement;
afterEach(async () => { if (root) await act(async () => root!.unmount()); container?.remove(); });

async function render(node: React.ReactNode) {
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root!.render(node));
  return container;
}

describe("shared feedback states", () => {
  it("announces loading politely and marks the region busy", async () => {
    const view = await render(<LoadingState label="Đang tải" />);
    const region = view.querySelector("[role=status]")!;
    expect(region.getAttribute("aria-busy")).toBe("true");
    expect(region.textContent).toContain("Đang tải");
  });

  it("keeps skeleton rows out of the accessibility tree but names the wait once", async () => {
    const view = await render(<SkeletonList rows={3} label="Đang tải hàng đợi" />);
    expect(view.querySelectorAll(".skeleton-list-row[aria-hidden=true]").length).toBe(3);
    expect(view.querySelector(".sr-only")!.textContent).toBe("Đang tải hàng đợi");
  });

  it("renders a table skeleton with the requested number of columns", async () => {
    const view = await render(<table><TableSkeleton rows={2} columns={4} /></table>);
    expect(view.querySelectorAll("tr.skeleton-row").length).toBe(2);
    expect(view.querySelector("tr.skeleton-row")!.children.length).toBe(4);
    expect(view.querySelector("td[colspan='4']")).not.toBeNull();
  });

  it("shows an error as an alert and offers retry only when given a handler", async () => {
    const retry = vi.fn();
    const view = await render(<ErrorState message="Mất kết nối" onRetry={retry} />);
    expect(view.querySelector("[role=alert]")!.textContent).toContain("Mất kết nối");
    await act(async () => view.querySelector("button")!.click());
    expect(retry).toHaveBeenCalledTimes(1);
    await act(async () => root!.render(<ErrorState message="Mất kết nối" />));
    expect(view.querySelector("button")).toBeNull();
  });

  it("explains an empty list and renders the next step when there is one", async () => {
    const view = await render(<EmptyState title="Không có hồ sơ" detail="Bỏ bộ lọc" action={<button>Tạo yêu cầu</button>} />);
    expect(view.textContent).toContain("Không có hồ sơ");
    expect(view.querySelector(".empty-state-action button")!.textContent).toBe("Tạo yêu cầu");
  });

  it("announces success with its next step", async () => {
    const view = await render(<SuccessState title="Đã gửi yêu cầu" detail="Mã CF-1" />);
    expect(view.querySelector("[role=status]")!.textContent).toContain("Mã CF-1");
  });
});
