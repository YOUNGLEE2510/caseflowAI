import { describe, expect, it } from "vitest";
import { updateSlaPause } from "./slaPause.js";

const local = (value: string) => new Date(`${value}:00+07:00`);
const calendar = { holidays: [] };
const pause = (priority: string) => {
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
    expect(record.dueAt).toEqual(local("2026-12-05T00:00"));
    expect(record.slaPausedClockHours).toBe(0.5);
  });

  it.each([
    ["after hours", "2026-12-04T17:00", "2026-12-04T18:00", "2026-12-04T19:00", "2026-12-04T17:00"],
    ["over a weekend", "2026-12-04T17:00", "2026-12-04T17:30", "2026-12-07T07:30", "2026-12-04T17:00"],
    ["at lunch", "2026-12-04T12:00", "2026-12-04T12:10", "2026-12-04T12:50", "2026-12-04T12:00"],
    ["for one working hour", "2026-12-04T17:00", "2026-12-04T09:00", "2026-12-04T10:00", "2026-12-07T09:00"]
  ])("pausing %s moves the deadline only by working time", (_name, due, from, to, expected) => {
    const record = { status: "waiting", priority: "normal", dueAt: local(due), slaPausedHours: 0, slaPausedClockHours: 0, slaPausedAt: null as Date | null };
    updateSlaPause(record, "in_progress", local(from), calendar);
    record.status = "in_progress";
    updateSlaPause(record, "waiting", local(to), calendar);
    expect(record.dueAt).toEqual(local(expected));
  });
  it("adds up several pauses on one case", () => {
    const record = { status: "waiting", priority: "normal", dueAt: local("2026-12-04T15:00"), slaPausedHours: 0, slaPausedClockHours: 0, slaPausedAt: null as Date | null };
    for (const [from, to] of [["09:00", "10:00"], ["14:00", "14:30"]]) {
      record.status = "waiting";
      updateSlaPause(record, "in_progress", local(`2026-12-04T${from}`), calendar);
      record.status = "in_progress";
      updateSlaPause(record, "waiting", local(`2026-12-04T${to}`), calendar);
    }
    expect(record.slaPausedHours).toBe(1.5);
    expect(record.dueAt).toEqual(local("2026-12-04T16:30"));
  });
});
