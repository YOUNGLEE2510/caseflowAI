import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, consumeRestoredUser, getToken, restoreSession, setToken } from "./api";

beforeEach(() => { setToken(null); localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("API session handling", () => {
  it("clears the pending refresh marker after a network failure", async () => {
    setToken("active-session");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network unavailable")));
    await expect(restoreSession()).rejects.toThrow("Network unavailable");
    expect(localStorage.getItem("caseflow_refresh_pending")).toBeNull();
  });
  it("clears any stale pending refresh marker on setToken and wakes early on storage clear", async () => {
    localStorage.setItem("caseflow_refresh_pending", String(Date.now()));
    setToken("fresh-login");
    expect(localStorage.getItem("caseflow_refresh_pending")).toBeNull();

    setToken(null);
    localStorage.clear();
    localStorage.setItem("caseflow_refresh_pending", String(Date.now()));
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('{"token":"restored","remember":true}'));
    vi.stubGlobal("fetch", fetcher);
    const start = Date.now();
    const pending = restoreSession();
    // Simulate another tab finishing refresh 20ms later
    setTimeout(() => {
      localStorage.removeItem("caseflow_refresh_pending");
      window.dispatchEvent(new StorageEvent("storage", { key: "caseflow_refresh_pending", newValue: null }));
    }, 20);
    expect(await pending).toBe(true);
    expect(Date.now() - start).toBeLessThan(500);
  });
  it("publishes the server AI visibility only for the current authenticated session", async () => {
    setToken("current");
    const listener = vi.fn();
    window.addEventListener("caseflow:ai-visibility", listener);
    try {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { headers: { "X-CaseFlow-AI-Hidden": "true", "X-CaseFlow-AI-Version": "123" } })));
      await api("/cases");
      expect(listener).toHaveBeenCalledOnce();
      expect(listener.mock.calls[0][0].detail).toMatchObject({ hidden: true, version: 123 });
      listener.mockClear();
      vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => { setToken("new-session"); return new Response("{}", { headers: { "X-CaseFlow-AI-Hidden": "true" } }); }));
      await api("/cases");
      expect(listener).not.toHaveBeenCalled();
    } finally { window.removeEventListener("caseflow:ai-visibility", listener); }
  });
  it("reuses an upload key after a network failure and scopes keys to case and visibility", async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error("Network interrupted"))
      .mockImplementation(async () => new Response("{}", { status: 201 }));
    vi.stubGlobal("fetch", fetcher);
    const file = new File(["%PDF-1.4 fixture"], "fixture.pdf");
    const options = { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file };
    await expect(api("/cases/one/attachments", options)).rejects.toThrow("Network interrupted");
    await api("/cases/one/attachments", options);
    await api("/cases/two/attachments", options);
    await api("/cases/one/attachments", { ...options, headers: { ...options.headers, "X-Internal": "true" } });
    const keys = fetcher.mock.calls.map(call => new Headers(call[1].headers).get("Idempotency-Key"));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
    expect(keys[3]).not.toBe(keys[0]);
  });
  it("does not restore a cookie session after a local logout", async () => {
    setToken("current");
    setToken(null);
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(await restoreSession()).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("restores a session from before the marker existed, and asks only once when there is none", async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response('{"token":"restored","remember":true,"user":{"id":"u1","name":"Minh"}}')));
    expect(await restoreSession()).toBe(true);
    expect(getToken()).toBe("restored");
    expect(consumeRestoredUser<{ id: string; name: string }>()).toEqual({ id: "u1", name: "Minh" });
    expect(consumeRestoredUser()).toBeNull();
    expect(localStorage.getItem("caseflow_session_hint")).toBe("1");

    setToken(null);
    localStorage.clear();
    const fetcher = vi.fn().mockResolvedValue(new Response('{"message":"No session"}', { status: 401 }));
    vi.stubGlobal("fetch", fetcher);
    expect(await restoreSession()).toBe(false);
    expect(await restoreSession()).toBe(false);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(localStorage.getItem("caseflow_session_hint")).toBe("0");
  });
  it("clears any restored user payload when setToken is called", async () => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response('{"token":"restored","remember":true,"user":{"id":"u2"}}')));
    expect(await restoreSession()).toBe(true);
    setToken(null);
    expect(consumeRestoredUser()).toBeNull();
  });
  it("renews an expired access token and retries once", async () => {
    setToken("expired", false);
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('{"message":"Expired"}', { status: 401 }))
      .mockResolvedValueOnce(new Response('{"token":"renewed","remember":false}'))
      .mockResolvedValueOnce(new Response('{"ok":true}'));
    vi.stubGlobal("fetch", fetcher);
    expect(await api("/cases")).toEqual({ ok: true });
    expect(getToken()).toBe("renewed");
    expect(sessionStorage.getItem("caseflow_token")).toBeNull();
    expect(localStorage.getItem("caseflow_token")).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(fetcher.mock.calls[1][1].credentials).toBe("include");
  });
  it("does not destroy a session during a temporary refresh outage", async () => {
    setToken("expired");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response("{}", { status: 503 })));
    await expect(api("/cases")).rejects.toThrow();
    expect(getToken()).toBe("expired");
  });
  it("does not delete a newer login when a renewed request fails", async () => {
    setToken("expired");
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response("{}", { status: 401 }))
      .mockResolvedValueOnce(new Response('{"token":"renewed","remember":true}'))
      .mockImplementationOnce(async () => {
        setToken("new-login");
        return new Response("{}", { status: 401 });
      }));
    await expect(api("/cases")).rejects.toThrow();
    expect(getToken()).toBe("new-login");
  });
  it("shares one renewal for concurrent unauthorized requests", async () => {
    setToken("expired");
    let completeRefresh!: (response: Response) => void;
    const pendingRefresh = new Promise<Response>((resolve) => { completeRefresh = resolve; });
    let renewals = 0;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async (url: string, options: RequestInit) => {
      if (url.endsWith("/auth/refresh")) { renewals += 1; return pendingRefresh; }
      return new Response("{}", { status: new Headers(options.headers).get("Authorization") === "Bearer expired" ? 401 : 200 });
    }));
    const requests = [api("/cases"), api("/knowledge")];
    await vi.waitFor(() => expect(renewals).toBe(1));
    completeRefresh(new Response('{"token":"renewed","remember":true}'));
    await Promise.all(requests);
    expect(renewals).toBe(1);
  });
  it("keeps access tokens only in memory for both remember modes", () => {
    setToken("old");
    setToken("new", false);
    expect(localStorage.getItem("caseflow_token")).toBeNull();
    expect(sessionStorage.getItem("caseflow_token")).toBeNull();
    expect(getToken()).toBe("new");
  });

  it("clears an expired session and emits its notification", async () => {
    setToken("expired");
    const listener = vi.fn();
    window.addEventListener("caseflow:session-expired", listener);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: "Expired" }), { status: 401 })));
    await expect(api("/cases")).rejects.toThrow("Expired");
    expect(getToken()).toBeNull();
    expect(listener).toHaveBeenCalledOnce();
    window.removeEventListener("caseflow:session-expired", listener);
  });

  it("does not delete a newer login when an old request fails", async () => {
    setToken("old");
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      setToken("new");
      return new Response("{}", { status: 401 });
    }));
    await expect(api("/cases")).rejects.toThrow();
    expect(getToken()).toBe("new");
  });

  it("keeps the session on a failed login attempt", async () => {
    setToken("current");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    await expect(api("/auth/login")).rejects.toThrow();
    expect(getToken()).toBe("current");
  });
  it("keeps an existing session when Google ticket exchange fails", async () => {
    setToken("current");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));
    await expect(api("/auth/google/exchange", { method: "POST" })).rejects.toThrow();
    expect(getToken()).toBe("current");
  });
});
