import mongoose from "mongoose";
const { Schema, model, models } = mongoose;

// Counts language-model calls. The limits live in MongoDB because serverless instances do not
// share memory. Documents expire on their own.
const aiUsageSchema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true }
}, { timestamps: false, versionKey: false });

aiUsageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AiUsage = models.AiUsage || model("AiUsage", aiUsageSchema);
