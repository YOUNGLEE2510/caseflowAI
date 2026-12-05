import { describe, expect, it } from "vitest";
import { caseDueAt } from "./caseDeadline.js";

describe("case deadline by priority", () => {
  // Friday 22:00 in Viet Nam, outside working hours.
  const night = new Date("2026-12-04T15:00:00.000Z");
  it("gives an urgent case two clock hours even at night", () => {
    expect(caseDueAt(night, "urgent", 24).toISOString()).toBe("2026-12-04T17:00:00.000Z");
  });
  it("extends an urgent deadline by waiting time in clock hours", () => {
    expect(caseDueAt(night, "urgent", 24, undefined, 0, 0.5).toISOString()).toBe("2026-12-04T17:30:00.000Z");
  });
  it("gives a high case one working day and others the service time", () => {
    const high = caseDueAt(night, "high", 24), normal = caseDueAt(night, "normal", 24);
    expect(high.getTime()).toBeLessThan(normal.getTime());
    expect(caseDueAt(night, "low", 24)).toEqual(normal);
    // A service that is already faster than a day is not slowed down.
    expect(caseDueAt(night, "high", 4).getTime()).toBeLessThan(high.getTime());
  });
});
