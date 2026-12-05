import { describe, expect, it } from "vitest";
import { mustEnrolSecondFactor } from "./mfaPolicy.js";

describe("who must enrol a second factor", () => {
  it("forces the former administrators and nobody else", () => {
    expect(mustEnrolSecondFactor("org_admin")).toBe(true);
    expect(mustEnrolSecondFactor("platform_admin")).toBe(true);
    for (const role of ["manager", "agent", "requester"]) expect(mustEnrolSecondFactor(role)).toBe(false);
    expect(mustEnrolSecondFactor("org_admin", "p01")).toBe(false);
  });
});
