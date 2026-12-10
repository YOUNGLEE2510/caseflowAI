// Web push through Firebase Cloud Messaging (HTTP v1). Optional: without the FIREBASE_* settings
// every function here does nothing. google-auth-library signs the request, so firebase-admin is not needed.
// Payloads pass through Google, so they carry the case code only, never names or case text.
import { GoogleAuth } from "google-auth-library";
import { config } from "../config.js";
import { RefreshSession, User } from "../models.js";
import { vercelWaitUntil } from "../serverlessMaintenance.js";

export interface PushMessage { title: string; body: string; url: string; tag?: string }

interface ServiceAccount { project_id: string; client_email: string; private_key: string }

export const MAX_PUSH_DEVICES = 5;

function serviceAccount(): ServiceAccount | null {
  const raw = config.FIREBASE_SERVICE_ACCOUNT.trim();
  if (!raw) return null;
  try {
    const value = JSON.parse(raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8").trim()) as ServiceAccount;
    return value.project_id && value.client_email && value.private_key ? value : null;
  } catch {
    return null;
  }
}

/** Settings the browser needs to subscribe, or null when push is not configured. All values are public identifiers. */
export function webPushConfig() {
  const account = serviceAccount();
  if (!account || !config.FIREBASE_WEB_API_KEY || !config.FIREBASE_APP_ID || !config.FIREBASE_MESSAGING_SENDER_ID || !config.FIREBASE_VAPID_KEY) return null;
  return {
    firebase: { apiKey: config.FIREBASE_WEB_API_KEY, projectId: account.project_id, appId: config.FIREBASE_APP_ID, messagingSenderId: config.FIREBASE_MESSAGING_SENDER_ID },
    vapidKey: config.FIREBASE_VAPID_KEY
  };
}

let auth: GoogleAuth | null = null;

/** Returns "gone" when FCM says the registration no longer exists. */
async function deliver(account: ServiceAccount, accessToken: string, token: string, message: PushMessage) {
  const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
    method: "POST",
    signal: AbortSignal.timeout(5000),
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: {
      token,
      data: { title: message.title, body: message.body, url: message.url, tag: message.tag || message.url },
      webpush: { headers: { Urgency: "high", TTL: "3600" } }
    } })
  });
  if (response.status === 404) {
    const body = await response.json().catch(() => null) as { error?: { details?: Array<{ "@type"?: string; errorCode?: string }> } } | null;
    if (body?.error?.details?.some(detail =>
      detail["@type"] === "type.googleapis.com/google.firebase.fcm.v1.FcmError" && detail.errorCode === "UNREGISTERED")) return "gone";
  }
  if (!response.ok) console.warn(`[Push] FCM rejected a message with status ${response.status}`);
  return response.ok ? "sent" : "failed";
}

/**
 * Sends to every device of the given active users whose sign-in on that device is still valid, so
 * logging out, revoking sessions or changing the password also stops notifications.
 */
export async function sendPush(organizationId: string, userIds: string[], message: PushMessage, options: { aiDerived?: boolean } = {}) {
  const account = webPushConfig() && serviceAccount();
  if (!account || !userIds.length) return;
  const users = await User.find({
    _id: { $in: userIds }, organizationId, active: true, "pushDevices.0": { $exists: true },
    // Staff in the manual study condition must not learn what the AI or priority rules concluded.
    ...(options.aiDerived ? { aiSuggestionsHidden: { $ne: true } } : {})
  }).select("+pushDevices tokenVersion").lean<Array<{ _id: unknown; tokenVersion?: number; pushDevices: Array<{ token: string; sessionId: string }> }>>();
  if (!users.length) return;
  const sessions = await RefreshSession.find({
    organizationId, userId: { $in: users.map(user => user._id) }, revokedAt: null, consumedAt: null, expiresAt: { $gt: new Date() }
  }).select("userId familyId tokenVersion").lean<Array<{ userId: unknown; familyId: string; tokenVersion: number }>>();
  const live = new Set(sessions.map(session => `${session.userId}:${session.familyId}:${session.tokenVersion || 0}`));
  const tokens = users.flatMap(user => user.pushDevices
    .filter(device => live.has(`${user._id}:${device.sessionId}:${user.tokenVersion || 0}`))
    .map(device => device.token));
  if (!tokens.length) return;

  auth ||= new GoogleAuth({ credentials: { client_email: account.client_email, private_key: account.private_key }, scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });
  const accessToken = await auth.getAccessToken();
  if (!accessToken) throw new Error("No FCM access token");
  const gone: string[] = [];
  for (let start = 0; start < tokens.length; start += 20) {
    await Promise.all(tokens.slice(start, start + 20).map(async token => {
      try {
        if (await deliver(account, accessToken, token, message) === "gone") gone.push(token);
      } catch {
        console.warn("[Push] FCM request failed");
      }
    }));
  }
  if (gone.length) await User.updateMany({ organizationId }, { $pull: { pushDevices: { token: { $in: gone } } } });
}

/** Fire-and-forget: a push problem must never fail or delay the request that caused it. */
export function queuePush(organizationId: string, userIds: string[], message: PushMessage, options?: { aiDerived?: boolean }) {
  if (!webPushConfig()) return;
  vercelWaitUntil(sendPush(organizationId, userIds, message, options).catch(() => console.warn("[Push] Delivery failed")));
}

/** Tells the owning team and managers about an urgent case. */
export async function pushUrgentCase(input: {
  organizationId: string; caseId: string; code: string; team: string; actorId?: string;
  /** True when urgency comes from the rule suggestion rather than a priority a person set. */
  suggested?: boolean; viaQr?: boolean;
}) {
  if (!webPushConfig()) return;
  try {
    const recipients = await User.find({
      organizationId: input.organizationId, active: true,
      $or: [{ role: { $in: ["manager", "org_admin", "platform_admin"] } }, { role: "agent", team: input.team }]
    }).select("_id").lean<Array<{ _id: unknown }>>();
    queuePush(input.organizationId, recipients.map(user => String(user._id)).filter(id => id !== input.actorId), {
      title: input.suggested ? `Hồ sơ ${input.code} có dấu hiệu khẩn cấp` : `Hồ sơ khẩn cấp ${input.code}`,
      body: input.viaQr ? "Gửi qua mã QR, cần gọi xác minh. Mở CaseFlow để xem." : "Cần tiếp nhận ngay. Mở CaseFlow để xem.",
      url: `/cases/${input.caseId}`
    }, { aiDerived: input.suggested });
  } catch {
    console.warn("[Push] Could not prepare an urgent alert");
  }
}
