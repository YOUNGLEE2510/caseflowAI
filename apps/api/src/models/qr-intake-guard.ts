import mongoose from "mongoose";
const { Schema, model, models } = mongoose;

const qrIntakeGuardSchema = new Schema({
  key: { type: String, required: true, unique: true },
  caseCode: { type: String, default: "" },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true }
}, { timestamps: false, versionKey: false });

qrIntakeGuardSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const QrIntakeGuard = models.QrIntakeGuard || model("QrIntakeGuard", qrIntakeGuardSchema);
