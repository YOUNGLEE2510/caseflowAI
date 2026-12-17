import { describe, expect, it } from "vitest";
import { toLocalInput } from "./datetime";

describe("toLocalInput", () => {
  it("keeps the local wall-clock time to the minute", () => {
    const date = new Date(2026, 11, 25, 7, 30, 45);
    expect(toLocalInput(date)).toBe("2026-12-25T07:30");
  });
});
