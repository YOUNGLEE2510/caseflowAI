import { getStoredLocale } from "./i18n";

const API_URL = import.meta.env.VITE_API_URL || "/api";
const uploadKeys = new WeakMap<Blob, Map<string, string>>();
const TOKEN_KEY = "caseflow_token";
const LOGGED_OUT_KEY = "caseflow_logged_out";
// Non-secret marker of whether this browser holds a refresh cookie: "1" yes, "0" known not.
// A browser with no marker yet (first visit, or signed in before the marker existed) is asked
// once; after a 401 it is "0", so later visits to /login do not log a red 401 again.
const SESSION_HINT_KEY = "caseflow_session_hint";
// Set while a refresh is in flight. If the page is left before the answer arrives, the next page sees it
// and waits: sending the old cookie again would be rejected as token reuse and sign the user out.
const REFRESH_PENDING_KEY = "caseflow_refresh_pending";
const REFRESH_SETTLE_MS = 1500;
let sessionGeneration = 0;
let refreshing: Promise<boolean> | null = null;
let lastRenewal: { from: string | null; to: string } | null = null;
let restoredUser: unknown = null;
let accessToken: string | null = null;

// Remove tokens persisted by older clients; refresh cookies restore the session.
localStorage.removeItem(TOKEN_KEY);
sessionStorage.removeItem(TOKEN_KEY);

export function getToken() {
  return accessToken;
}

export function consumeRestoredUser<T>(): T | null {
  const user = restoredUser as T | null;
  restoredUser = null;
  return user;
}

export function setToken(token: string | null, _remember = true) {
  accessToken = token;
  sessionGeneration += 1;
  lastRenewal = null;
  restoredUser = null;
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_PENDING_KEY);
  if (token) {
    localStorage.removeItem(LOGGED_OUT_KEY);
    localStorage.setItem(SESSION_HINT_KEY, "1");
  } else {
    localStorage.setItem(LOGGED_OUT_KEY, "true");
    localStorage.setItem(SESSION_HINT_KEY, "0");
  }
}

function waitForPendingRefresh(): Promise<void> {
  const wait = Number(localStorage.getItem(REFRESH_PENDING_KEY)) + REFRESH_SETTLE_MS - Date.now();
  if (!(wait > 0 && wait <= REFRESH_SETTLE_MS)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
      resolve();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === REFRESH_PENDING_KEY && event.newValue === null) done();
    };
    const timer = setTimeout(done, wait);
    window.addEventListener("storage", onStorage);
  });
}

export async function restoreSession(): Promise<boolean> {
  if (localStorage.getItem(LOGGED_OUT_KEY) === "true" || localStorage.getItem(SESSION_HINT_KEY) === "0") return false;
  if (refreshing) return refreshing;
  const generation = sessionGeneration;
  const previousToken = getToken();
  const renew = async () => {
    // We hold the lock, so a leftover mark belongs to a page that went away mid-refresh.
    // Wake immediately if another tab clears the marker; otherwise cap at REFRESH_SETTLE_MS.
    await waitForPendingRefresh();
    localStorage.setItem(REFRESH_PENDING_KEY, String(Date.now()));
    // keepalive lets the request finish, and the new cookie be stored, even if the page is left.
    let response: Response;
    try {
      response = await fetch(apiUrl("/auth/refresh"), {
        method: "POST", credentials: "include", keepalive: true, signal: AbortSignal.timeout(30000)
      });
    } finally {
      localStorage.removeItem(REFRESH_PENDING_KEY);
    }
    if (response.status === 401) { localStorage.setItem(SESSION_HINT_KEY, "0"); return false; }
    if (!response.ok) throw new Error(getStoredLocale() === "en" ? "Unable to renew session." : "Không thể gia hạn phiên đăng nhập.");
    const data = await response.json();
    if (generation !== sessionGeneration || typeof data.token !== "string") return false;
    setToken(data.token, Boolean(data.remember));
    restoredUser = data.user && typeof data.user === "object" ? data.user : null;
    lastRenewal = { from: previousToken, to: data.token };
    return true;
  };
  refreshing = (async () => navigator.locks ? await navigator.locks.request("caseflow:refresh", renew) : await renew())()
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function authenticatedFetch(path: string, options: RequestInit, token: string | null) {
  const headers = new Headers(options.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response = await fetch(apiUrl(path), { ...options, headers, credentials: "include" });
  if (response.status === 401 && token && (!path.startsWith("/auth/") || path === "/auth/me")) {
    const alreadyRenewed = lastRenewal?.from === token && lastRenewal.to === getToken();
    if (alreadyRenewed || getToken() === token && await restoreSession()) {
      const retryToken = getToken();
      headers.set("Authorization", `Bearer ${retryToken}`);
      response = await fetch(apiUrl(path), { ...options, headers, credentials: "include" });
      if (response.status === 401) expireSession(retryToken);
    } else expireSession(token);
  }
  const visibility = response.headers.get("X-CaseFlow-AI-Hidden");
  const requestToken = headers.get("Authorization")?.replace(/^Bearer /, "");
  if (response.ok && requestToken && requestToken === getToken() && (visibility === "true" || visibility === "false")) {
    window.dispatchEvent(new CustomEvent("caseflow:ai-visibility", { detail: {
      hidden: visibility === "true", version: Number(response.headers.get("X-CaseFlow-AI-Version") || 0)
    } }));
  }
  return response;
}

export function apiUrl(path: string) {
  return `${API_URL}${path}`;
}

function expireSession(token: string | null) {
  if (token && getToken() === token) {
    setToken(null);
    window.dispatchEvent(new Event("caseflow:session-expired"));
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (options.method?.toUpperCase() === "POST" && options.body instanceof Blob && headers.get("Content-Type")?.startsWith("application/octet-stream") && !headers.has("Idempotency-Key")) {
    let keys = uploadKeys.get(options.body);
    if (!keys) { keys = new Map(); uploadKeys.set(options.body, keys); }
    const scope = `${path}:${headers.get("X-Internal") || "default"}`;
    if (!keys.has(scope)) keys.set(scope, crypto.randomUUID());
    headers.set("Idempotency-Key", keys.get(scope)!);
  }
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const timeout = AbortSignal.timeout(30000);
    const response = await authenticatedFetch(path, {
      ...options,
      headers,
      signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
    }, token);

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (response.status === 401 && (!path.startsWith("/auth/") || path === "/auth/me")) expireSession(token);
      throw new Error(data.message || (getStoredLocale() === "en" ? "Unable to connect to the service." : "Không thể kết nối đến hệ thống."));
    }
    return data as T;
}

export async function apiBlob(path: string): Promise<Blob> {
  const token = getToken();
  const response = await authenticatedFetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(60000)
  }, token);

  if (!response.ok) {
    if (response.status === 401) expireSession(token);
    const data = await response.json().catch(() => ({}));
    throw new Error(
      data.message ||
        (getStoredLocale() === "en"
          ? "Unable to download this file."
          : "Không thể tải tệp này.")
    );
  }

  return response.blob();
}
