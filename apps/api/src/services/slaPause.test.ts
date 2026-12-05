import { describe, expect, it } from "vitest";
import { updateSlaPause } from "./slaPause.js";
import { addBusinessHours } from "./workingHours.js";

const local = (value: string) => new Date(`${value}:00+07:00`);
const calendar = { holidays: [] };
const pause = (priority: string) => {
  // Created Friday 22:00, due at midnight, waiting from 22:30 to 23:00.
  const record = { status: "waiting", priority, dueAt: local("2026-12-05T00:00"), slaPausedHours: 0, slaPausedClockHours: 0, slaPausedAt: null as Date | null };
  updateSlaPause(record, "in_progress", local("2026-12-04T22:30"), calendar);
  record.status = "in_progress";
  updateSlaPause(record, "waiting", local("2026-12-04T23:00"), calendar);
  return record;
};

describe("pausing a deadline", () => {
  it("moves an urgent deadline by the clock time spent waiting, also at night", () => {
    const record = pause("urgent");
    expect(record.dueAt).toEqual(local("2026-12-05T00:30"));
    expect(record.slaPausedClockHours).toBe(0.5);
  });
  it("keeps working-hour deadlines on working hours", () => {
    const record = pause("normal");
    expect(record.slaPausedHours).toBe(0);
    expect(record.dueAt).toEqual(addBusinessHours(local("2026-12-05T00:00"), 0, calendar));
    expect(record.slaPausedClockHours).toBe(0.5);
  });
});
