import { Router } from "express";
import { z } from "zod";
import { HttpError } from "../middleware/error.js";
import { User } from "../models.js";
import { auditFromReq, logAudit } from "../services/helpers.js";
import { MAX_PUSH_DEVICES, webPushConfig } from "../services/push.js";

// Mounted behind authenticate. Only staff receive assignment and urgent alerts.
export const pushRouter = Router();

const deviceSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_:-]{20,4096}$/) }).strict();

pushRouter.get("/push/config", (req, res) => {
  const settings = req.auth!.role === "requester" ? null : webPushConfig();
  res.json(settings ? { enabled: true, ...settings } : { enabled: false });
});

pushRouter.put("/push/devices", async (req, res) => {
  const { token } = deviceSchema.parse(req.body);
  if (req.auth!.role === "requester") throw new HttpError(403, "Thông báo đẩy chỉ dành cho nhân viên.");
  if (!webPushConfig()) throw new HttpError(409, "Thông báo đẩy chưa được cấu hình.");
  // Without a revocable session there is nothing to stop alerts when the person signs out.
  if (!req.auth!.sessionId) throw new HttpError(409, "Hãy đăng nhập lại để bật thông báo đẩy.");
  const owner = { _id: req.auth!.id, organizationId: req.auth!.organizationId };
  const known = await User.exists({ ...owner, "pushDevices.token": token });
  // A browser belongs to whoever signed in on it last.
  await User.updateMany({ "pushDevices.token": token }, { $pull: { pushDevices: { token } } }, { timestamps: false });
  await User.updateOne(owner, { $push: { pushDevices: { $each: [{ token, sessionId: req.auth!.sessionId, createdAt: new Date() }], $slice: -MAX_PUSH_DEVICES } } }, { timestamps: false });
  if (!known) await logAudit({ ...auditFromReq(req), action: "push.subscribe", resource: "User", resourceId: req.auth!.id }, req);
  res.status(204).end();
});

pushRouter.delete("/push/devices", async (req, res) => {
  const { token } = deviceSchema.parse(req.body);
  const result = await User.updateOne({ _id: req.auth!.id, organizationId: req.auth!.organizationId },
    { $pull: { pushDevices: { token } } }, { timestamps: false });
  if (result.modifiedCount) await logAudit({ ...auditFromReq(req), action: "push.unsubscribe", resource: "User", resourceId: req.auth!.id }, req);
  res.status(204).end();
});
