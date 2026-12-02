import { api } from "./api";

export type PushSettings =
  | { enabled: false }
  | { enabled: true; firebase: { apiKey: string; projectId: string; appId: string; messagingSenderId: string }; vapidKey: string };

// Remembers which account turned alerts on in this browser; the server remains the source of truth.
const STORAGE_KEY = "caseflow.push";

export function pushSupported() {
  return typeof window !== "undefined" && "Notification" in window && "PushManager" in window && "serviceWorker" in navigator;
}

export function pushOwner() {
  try { return localStorage.getItem(STORAGE_KEY); } catch { return null; }
}

function setPushOwner(userId: string | null) {
  try {
    if (userId) localStorage.setItem(STORAGE_KEY, userId);
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* Alerts still work; the switch just forgets its position. */ }
}

export const loadPushSettings = () => api<PushSettings>("/push/config");

// Loaded on demand so people who never enable alerts do not download the SDK.
async function messaging(settings: Extract<PushSettings, { enabled: true }>) {
  const [app, sdk] = await Promise.all([import("@firebase/app"), import("@firebase/messaging")]);
  const instance = app.getApps()[0] || app.initializeApp(settings.firebase);
  return { sdk, messaging: sdk.getMessaging(instance) };
}

async function deviceToken(settings: Extract<PushSettings, { enabled: true }>) {
  await navigator.serviceWorker.register("/firebase-messaging-sw.js");
  const serviceWorkerRegistration = await navigator.serviceWorker.ready;
  const { sdk, messaging: instance } = await messaging(settings);
  return sdk.getToken(instance, { vapidKey: settings.vapidKey, serviceWorkerRegistration });
}

/** Registers this browser for the signed-in account. Call only after notification permission is granted. */
export async function registerDevice(settings: Extract<PushSettings, { enabled: true }>, userId: string) {
  const token = await deviceToken(settings);
  if (!token) throw new Error("No device token");
  await api("/push/devices", { method: "PUT", body: JSON.stringify({ token }) });
  setPushOwner(userId);
}

export async function unregisterDevice(settings: Extract<PushSettings, { enabled: true }>) {
  const token = await deviceToken(settings);
  if (token) await api("/push/devices", { method: "DELETE", body: JSON.stringify({ token }) });
  const { sdk, messaging: instance } = await messaging(settings);
  await sdk.deleteToken(instance);
  setPushOwner(null);
}

/**
 * A new sign-in gets a new server session, which silences the old registration. Re-register quietly
 * when the same account turned alerts on here before; never prompts.
 */
export async function syncPush(userId: string) {
  if (!pushSupported() || Notification.permission !== "granted" || pushOwner() !== userId) return;
  const settings = await loadPushSettings();
  if (settings.enabled) await registerDevice(settings, userId);
}
