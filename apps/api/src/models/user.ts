import mongoose from "mongoose";
const { Schema, model, models } = mongoose;
import { USER_ROLES } from "./constants.js";

const userSchema = new Schema(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    googleSubject: { type: String, select: false },
    // Legacy: Microsoft sign-in was removed; kept so existing documents and the index stay valid.
    microsoftObjectId: { type: String, select: false },
    microsoftTenantId: { type: String, select: false },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: USER_ROLES, required: true },
    // Demotion must not allow a peer to replace a manager's credentials and promote them again.
    managerCredentialProtected: { type: Boolean, default: false, select: false },
    personnelManager: { type: Boolean, default: false },
    team: { type: String, default: "" },
    title: { type: String, default: "" },
    avatarColor: { type: String, default: "#155c4d" },
    phone: { type: String, default: "" },
    skills: [{ type: String }],
    maxCaseload: { type: Number, default: 15 },
    employeeCode: { type: String, default: "" },
    employmentStatus: { type: String, enum: ["working", "on_leave", "inactive"], default: "working" },
    joinedAt: { type: Date, default: null },
    workingDays: { type: [Number], default: [1, 2, 3, 4, 5] },
    workStart: { type: String, default: "08:00" },
    workEnd: { type: String, default: "17:00" },
    leaveRequests: [{
      start: { type: String, required: true }, end: { type: String, required: true },
      reason: { type: String, required: true, maxlength: 500 },
      status: { type: String, enum: ["pending", "approved", "rejected", "cancelled"], default: "pending" },
      createdAt: { type: Date, default: Date.now }, reviewedAt: Date, cancelledAt: Date,
      reviewedBy: { type: Schema.Types.ObjectId, ref: "User" }, reviewNote: { type: String, maxlength: 500 }
    }],
    active: { type: Boolean, default: true },
    lastLoginAt: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
    mustChangePassword: { type: Boolean, default: false },
    // Browser push registrations; each is only used while the sign-in session that created it is valid.
    pushDevices: { type: [{ _id: false, token: String, sessionId: String, createdAt: Date }], select: false, default: undefined },
    mfaEnabled: { type: Boolean, default: false },
    mfaSecret: { type: String, select: false },
    mfaPendingSecret: { type: String, select: false },
    mfaPendingUntil: { type: Date, select: false },
    mfaLastStep: { type: Number, default: -1, select: false },
    mfaRecoveryHashes: { type: [String], select: false },
    // User study: hide AI suggestions from this staff account (set by org admins only).
    aiSuggestionsHidden: { type: Boolean, default: false },
    aiVisibilityChangedAt: { type: Date, default: null },
    aiVisibilityChangedById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    // Pseudonymous participant code (p01, p02…); never a name.
    studyCode: { type: String, default: null, match: /^p\d{2}$/ }
  },
  { timestamps: true }
);
userSchema.index({ organizationId: 1, email: 1 }, { unique: true });
userSchema.index(
  { organizationId: 1, googleSubject: 1 },
  { unique: true, partialFilterExpression: { googleSubject: { $type: "string" } } }
);
userSchema.index({ organizationId: 1, role: 1, team: 1, active: 1 });
userSchema.index({ "pushDevices.token": 1 }, { sparse: true });
userSchema.index({ organizationId: 1, studyCode: 1 }, { unique: true, partialFilterExpression: { studyCode: { $type: "string" } } });
userSchema.index({ organizationId: 1, microsoftTenantId: 1, microsoftObjectId: 1 }, {
  unique: true,
  partialFilterExpression: { microsoftTenantId: { $type: "string" }, microsoftObjectId: { $type: "string" } }
});

export const User = models.User || model("User", userSchema);
