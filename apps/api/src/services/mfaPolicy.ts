export const mustEnrolSecondFactor = (storedRole: string, studyCode?: string | null) =>
  !studyCode && (storedRole === "org_admin" || storedRole === "platform_admin");

export const secondFactorApplies = (storedRole: string) => storedRole !== "requester";
