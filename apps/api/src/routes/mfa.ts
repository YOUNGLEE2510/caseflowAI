import { mustEnrolSecondFactor, secondFactorApplies } from "../services/mfaPolicy.js";
import { Router } from "express";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import * as OTPAuth from "otpauth";
import { z } from "zod";
import { config } from "../config.js";
import { User, RefreshSession } from "../models.js";
import { HttpError } from "../middleware/error.js";
import { auditFromReq, logAudit } from "../services/helpers.js";
import { consumeAuthAttempt } from "../services/authThrottle.js";
import { currentPasswordSchema } from "../services/passwordPolicy.js";

export const mfaRouter = Router();
const key = config.MFA_ENCRYPTION_KEY ? Buffer.from(config.MFA_ENCRYPTION_KEY, "hex") : createHash("sha256").update(`caseflow-mfa:${config.JWT_SECRET}`).digest();
function seal(secret: string) {
  const iv = randomBytes(12), cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
function open(value: string) {
  const body = Buffer.from(value, "base64"), cipher = createDecipheriv("aes-256-gcm", key, body.subarray(0, 12));
  cipher.setAuthTag(body.subarray(12, 28));
  return Buffer.concat([cipher.update(body.subarray(28)), cipher.final()]).toString("utf8");
}
function totp(secret: string, label: string) {
  return new OTPAuth.TOTP({ issuer: "CaseFlow", label, algorithm: "SHA1", digits: 6, period: 30, secret: OTPAuth.Secret.fromBase32(secret) });
}
const codeSchema = z.object({ code: z.string().trim().regex(/^(?:\d{6}|[a-f0-9]{20})$/i) }).strict();
const recoveryHash = (value: string) => createHash("sha256").update(value.toLowerCase()).digest("hex");
const scope = (req: import("express").Request) => ({ _id: req.auth!.id, organizationId: req.auth!.organizationId, active: true });

// A sign-in through Google/Microsoft within this window stands in for typing the
// password again, so accounts created through a provider can still enable 2FA.
const PROVIDER_REAUTH_MS = 10 * 60_000;
type SessionAuth = { mfaVerified?: boolean; authMethod?: string; authenticatedAt?: Date | null };
const currentSession = (req: import("express").Request) => req.auth!.sessionId
  ? RefreshSession.findOne({ familyId: req.auth!.sessionId, userId: req.auth!.id, organizationId: req.auth!.organizationId, consumedAt: null, revokedAt: null }).lean<SessionAuth>()
  : Promise.resolve(null);
const providerReauth = (session: SessionAuth | null) => {
  const method = session?.authMethod === "google" || session?.authMethod === "microsoft" ? session.authMethod : null;
  return { method, fresh: Boolean(method && session?.authenticatedAt && Date.now() - new Date(session.authenticatedAt).getTime() < PROVIDER_REAUTH_MS) };
};

const residentMessage = "Tài khoản cư dân không dùng xác thực hai bước.";
const hasActiveMfa = (user?: { mfaEnabled?: boolean; mfaSecret?: string | null } | null) =>
  Boolean(user?.mfaEnabled && user?.mfaSecret);

const mfaNotActiveFilter = {
  $or: [
    { mfaEnabled: { $ne: true } },
    { mfaSecret: null },
    { mfaSecret: "" },
    { mfaSecret: { $exists: false } }
  ]
};

mfaRouter.get("/profile/security", async (req, res) => {
  const user = await User.findOne(scope(req)).select("+mfaSecret").lean<{ mfaEnabled?: boolean; mfaSecret?: string | null; mustChangePassword?: boolean; role: string; studyCode?: string | null }>();
  const session = await currentSession(req);
  const reauth = providerReauth(session);
  const mfaAvailable = Boolean(user && secondFactorApplies(user.role));
  const mfaEnabled = mfaAvailable && hasActiveMfa(user);
  res.setHeader("Cache-Control", "no-store");
  res.json({ mfaAvailable, mfaEnabled, mfaVerified: Boolean(session?.mfaVerified),
    mfaRequired: config.DEPLOYMENT_MODE === "pilot" && Boolean(user && mustEnrolSecondFactor(user.role, user.studyCode)), mustChangePassword: Boolean(user?.mustChangePassword),
    signInMethod: reauth.method || "password", providerReauthFresh: reauth.fresh });
});

mfaRouter.post("/profile/mfa/setup", async (req, res) => {
  const { password } = z.object({ password: currentPasswordSchema.optional() }).strict().parse(req.body);
  await consumeAuthAttempt(req.auth!.id, "mfa", 10);
  if (!req.auth!.sessionId) throw new HttpError(401, "Vui lòng đăng nhập lại để cấu hình 2FA.");
  const user = await User.findOne(scope(req)).select("+passwordHash +mfaSecret");
  if (!user) throw new HttpError(401, "Thông tin xác thực không hợp lệ.");
  if (!secondFactorApplies(user.role)) throw new HttpError(403, residentMessage);
  if (password === undefined) {
    // No password: only a fresh Google/Microsoft sign-in in this session proves identity.
    if (!providerReauth(await currentSession(req)).fresh) throw new HttpError(401, "Vui lòng đăng nhập lại bằng Google hoặc nhập mật khẩu để thiết lập 2FA.");
  } else if (!await bcrypt.compare(password, user.passwordHash)) throw new HttpError(401, "Thông tin xác thực không hợp lệ.");
  if (user.mustChangePassword) throw new HttpError(403, "Cần đổi mật khẩu được cấp trước khi thiết lập 2FA.");
  if (hasActiveMfa(user)) throw new HttpError(409, "2FA đã được bật.");
  const secret = new OTPAuth.Secret({ size: 20 }).base32;
  await User.updateOne({ ...scope(req), ...mfaNotActiveFilter }, { $set: { mfaEnabled: false, mfaPendingSecret: seal(secret), mfaPendingUntil: new Date(Date.now() + 10 * 60_000) } });
  res.setHeader("Cache-Control", "no-store");
  res.json({ secret, uri: totp(secret, req.auth!.email).toString() });
});

mfaRouter.post("/profile/mfa/enable", async (req, res) => {
  const { code } = codeSchema.parse(req.body);
  await consumeAuthAttempt(req.auth!.id, "mfa", 10);
  if (!req.auth!.sessionId) throw new HttpError(401, "Vui lòng đăng nhập lại.");
  const user = await User.findOne(scope(req)).select("+mfaPendingSecret +mfaPendingUntil +mfaSecret");
  if (user && !secondFactorApplies(user.role)) throw new HttpError(403, residentMessage);
  if (!user?.mfaPendingSecret || !user.mfaPendingUntil || user.mfaPendingUntil <= new Date()) throw new HttpError(422, "Thiết lập đã hết hạn.");
  const delta = totp(open(user.mfaPendingSecret), req.auth!.email).validate({ token: code, window: 1 });
  if (delta === null) throw new HttpError(422, "Mã xác thực không hợp lệ.");
  const recoveryCodes = Array.from({ length: 8 }, () => randomBytes(10).toString("hex"));
  const changed = await User.updateOne({ ...scope(req), ...mfaNotActiveFilter, mfaPendingSecret: user.mfaPendingSecret }, {
    $set: { mfaEnabled: true, mfaSecret: user.mfaPendingSecret, mfaRecoveryHashes: recoveryCodes.map(recoveryHash), mfaLastStep: Math.floor(Date.now() / 30000) + delta },
    $unset: { mfaPendingSecret: 1, mfaPendingUntil: 1 }
  });
  if (!changed.modifiedCount) throw new HttpError(409, "Thiết lập đã thay đổi.");
  await RefreshSession.updateMany({ userId: req.auth!.id, organizationId: req.auth!.organizationId, familyId: { $ne: req.auth!.sessionId } }, { $set: { revokedAt: new Date() } });
  await RefreshSession.updateMany({ userId: req.auth!.id, familyId: req.auth!.sessionId, revokedAt: null }, { $set: { mfaVerified: true } });
  await logAudit({ ...auditFromReq(req), action: "auth.mfa_enable", resource: "User", resourceId: req.auth!.id }, req);
  res.setHeader("Cache-Control", "no-store");
  res.json({ recoveryCodes });
});

mfaRouter.post("/profile/mfa/verify", async (req, res) => {
  const { code } = codeSchema.parse(req.body);
  await consumeAuthAttempt(req.auth!.id, "mfa-verify", 10);
  if (!req.auth!.sessionId) throw new HttpError(401, "Vui lòng đăng nhập lại.");
  const user = await User.findOne(scope(req)).select("+mfaSecret +mfaLastStep +mfaRecoveryHashes");
  if (user && !secondFactorApplies(user.role)) throw new HttpError(403, residentMessage);
  if (!hasActiveMfa(user)) throw new HttpError(422, "2FA chưa được bật.");
  let changed;
  if (/^\d{6}$/.test(code)) {
    const delta = totp(open(user.mfaSecret), req.auth!.email).validate({ token: code, window: 1 });
    if (delta === null) throw new HttpError(422, "Mã xác thực không hợp lệ.");
    const step = Math.floor(Date.now() / 30000) + delta;
    changed = await User.updateOne({ ...scope(req), mfaEnabled: true, mfaLastStep: { $lt: step } }, { $set: { mfaLastStep: step } });
  } else {
    const hash = recoveryHash(code);
    changed = await User.updateOne({ ...scope(req), mfaEnabled: true, mfaRecoveryHashes: hash }, { $pull: { mfaRecoveryHashes: hash } });
  }
  if (!changed.modifiedCount) throw new HttpError(422, "Mã xác thực không hợp lệ hoặc đã được sử dụng.");
  await RefreshSession.updateMany({ userId: req.auth!.id, organizationId: req.auth!.organizationId, familyId: req.auth!.sessionId, revokedAt: null }, { $set: { mfaVerified: true } });
  await logAudit({ ...auditFromReq(req), action: "auth.mfa_verify", resource: "User", resourceId: req.auth!.id }, req);
  res.json({ message: "Đã xác thực hai bước." });
});
