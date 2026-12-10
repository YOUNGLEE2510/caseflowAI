import { describe, expect, it } from "vitest";
import { confidenceBand } from "./aiConfidence";

describe("confidenceBand", () => {
  it("orders scores into three coarse bands", () => {
    expect(confidenceBand(0.1)).toBe("low");
    expect(confidenceBand(0.49)).toBe("low");
    expect(confidenceBand(0.5)).toBe("medium");
    expect(confidenceBand(0.74)).toBe("medium");
    expect(confidenceBand(0.75)).toBe("high");
    expect(confidenceBand(1)).toBe("high");
  });
  it("treats a missing or invalid score as low", () => {
    expect(confidenceBand(Number.NaN)).toBe("low");
  });
});
