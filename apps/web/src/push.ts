import { api } from "./api";

export type PushSettings =
  | { enabled: false }
  | { enabled: true; firebase: { apiKey: string; projectId: string; appId: string; messagingSenderId: string }; vapidKey: string };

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
  } catch { }
}

export const loadPushSettings = () => api<PushSettings>("/push/config");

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

export async function syncPush(userId: string) {
  if (!pushSupported() || Notification.permission !== "granted" || pushOwner() !== userId) return;
  const settings = await loadPushSettings();
  if (settings.enabled) await registerDevice(settings, userId);
}
