/**
 * Which accounts pilot mode forces to enrol a second factor. This reads the stored role on purpose: managers
 * merged into the three-role model are not forced, the former organisation and platform administrators still are.
 * Anyone who has enabled two-factor sign-in is asked for the code regardless of this rule.
 */
export const mustEnrolSecondFactor = (storedRole: string, studyCode?: string | null) =>
  !studyCode && (storedRole === "org_admin" || storedRole === "platform_admin");

/**
 * Residents report problems, sometimes urgent ones, and should not be slowed down by a second factor.
 * Two-factor sign-in therefore only applies to staff accounts. A resident account that turned it on before
 * this rule existed is treated as if it were off: no code is asked at sign-in and it cannot be enabled again.
 */
export const secondFactorApplies = (storedRole: string) => storedRole !== "requester";
