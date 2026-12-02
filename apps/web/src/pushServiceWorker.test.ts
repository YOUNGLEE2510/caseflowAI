import { describe, expect, it, vi } from "vitest";
import source from "../public/firebase-messaging-sw.js?raw";

// Runs the real service worker file against a stand-in `self`; browsers under automation do not keep notifications.
function load() {
  const handlers: Record<string, (event: any) => void> = {};
  const worker = {
    location: { origin: "https://caseflow.test" },
    addEventListener: (name: string, handler: (event: any) => void) => { handlers[name] = handler; },
    registration: { showNotification: vi.fn(async () => undefined) },
    clients: { matchAll: vi.fn(async () => [] as Array<{ url: string; focus: () => unknown }>), openWindow: vi.fn(async () => undefined) }
  };
  new Function("self", source)(worker);
  const run = async (name: string, event: Record<string, unknown>) => {
    let pending: Promise<unknown> = Promise.resolve();
    handlers[name]({ ...event, waitUntil: (work: Promise<unknown>) => { pending = work; } });
    await pending;
  };
  const click = (url: unknown) => run("notificationclick", { notification: { data: { url }, close: vi.fn() } });
  return { worker, run, click };
}

describe("push service worker", () => {
  it("shows the pushed title, body and target", async () => {
    const { worker, run } = load();
    await run("push", { data: { json: () => ({ data: { title: "Bạn được giao hồ sơ CF-1", body: "Mở CaseFlow để xem chi tiết.", url: "/cases/1", tag: "/cases/1" } }) } });
    expect(worker.registration.showNotification).toHaveBeenCalledWith("Bạn được giao hồ sơ CF-1",
      { body: "Mở CaseFlow để xem chi tiết.", icon: "/favicon.svg", tag: "/cases/1", data: { url: "/cases/1" } });
  });

  it("still shows a generic notification for an unreadable payload", async () => {
    const { worker, run } = load();
    await run("push", { data: null });
    expect(worker.registration.showNotification).toHaveBeenCalledWith("CaseFlow", expect.objectContaining({ body: "Bạn có thông báo mới." }));
  });

  it("opens only CaseFlow pages and reuses an open tab", async () => {
    const { worker, click } = load();
    await click("/cases/1");
    expect(worker.clients.openWindow).toHaveBeenLastCalledWith("https://caseflow.test/cases/1");
    for (const hostile of ["https://evil.example/x", "//evil.example/x"]) {
      await click(hostile);
      expect(worker.clients.openWindow).toHaveBeenLastCalledWith("https://caseflow.test");
    }
    const focus = vi.fn();
    worker.clients.matchAll.mockResolvedValueOnce([{ url: "https://caseflow.test/cases/1", focus }]);
    await click("/cases/1");
    expect(focus).toHaveBeenCalled();
  });
});
