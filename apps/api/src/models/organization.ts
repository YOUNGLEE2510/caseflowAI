import mongoose from "mongoose";
const { Schema, model, models } = mongoose;

const organizationSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    adminMutationVersion: { type: Number, default: 0, select: false },
    settings: {
      serviceDomain: { type: String, enum: ["rental"], default: "rental" },
      emergencyPhone: { type: String, default: "" },
      listedOnLogin: { type: Boolean, default: true },
      locale: { type: String, default: "vi-VN" },
      timezone: { type: String, default: "Asia/Ho_Chi_Minh" },
      googleHostedDomains: { type: [String], default: [] },
      holidayDates: { type: [String], default: [] },
      maxFileSizeMB: { type: Number, default: 10 },
      allowedFileTypes: { type: [String], default: [".pdf", ".docx", ".png", ".jpg", ".jpeg", ".xlsx"] }
    }
  },
  { timestamps: true }
);

export const Organization = models.Organization || model("Organization", organizationSchema);
