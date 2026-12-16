import { mustEnrolSecondFactor, secondFactorApplies } from "./mfaPolicy.js";
import { effectiveRole } from "../models/constants.js";
import type { Types } from "mongoose";
import type { UserRole } from "../models/constants.js";
import { config } from "../config.js";

export interface PublicUserSource {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  email: string;
  role: UserRole;
  personnelManager?: boolean;
  tokenVersion?: number;
  team?: string;
  title?: string;
  avatarColor?: string;
  active: boolean;
  mustChangePassword?: boolean;
  mfaEnabled?: boolean;
  mfaSecret?: string | null;
  aiSuggestionsHidden?: boolean;
  aiVisibilityChangedAt?: Date | null;
  studyCode?: string | null;
}

export function publicUser(user: PublicUserSource, organization?: { name: string; slug: string } | null, mfaVerified = false) {
  const mfaEnabled = secondFactorApplies(user.role) && Boolean(user.mfaEnabled && (user.mfaSecret === undefined || Boolean(user.mfaSecret)));
  return {
    id: String(user._id), organizationId: String(user.organizationId),
    organizationName: organization?.name || "", organizationSlug: organization?.slug || "",
    name: user.name, email: user.email, role: effectiveRole(user.role), team: user.team,
    personnelManager: effectiveRole(user.role) === "manager",
    title: user.title, avatarColor: user.avatarColor, active: user.active,
    mustChangePassword: Boolean(user.mustChangePassword), mfaEnabled,
    aiSuggestionsHidden: user.role !== "requester" && Boolean(user.aiSuggestionsHidden),
    studyCode: user.role !== "requester" ? user.studyCode || null : null,
    securityRequired: Boolean(user.mustChangePassword || (mfaEnabled && !mfaVerified) || (config.DEPLOYMENT_MODE === "pilot" && mustEnrolSecondFactor(user.role, user.studyCode) && !mfaEnabled))
  };
}
