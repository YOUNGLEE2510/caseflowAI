import { addBusinessHours, businessHoursBetween, type WorkingHoursCalendar } from "./workingHours.js";

export function updateSlaPause(record: { status: string; priority?: string; slaPausedAt?: Date | null; slaPausedHours?: number; slaPausedClockHours?: number; dueAt: Date },
  previousStatus: string, now: Date, calendar: WorkingHoursCalendar) {
  if (record.status === "waiting" && previousStatus !== "waiting") record.slaPausedAt = now;
  if (record.status !== "waiting" && previousStatus === "waiting") {
    if (record.slaPausedAt) {
      const clockMs = Math.max(0, now.getTime() - new Date(record.slaPausedAt).getTime());
      const hours = businessHoursBetween(new Date(record.slaPausedAt), now, calendar);
      record.slaPausedHours = (record.slaPausedHours || 0) + hours;
      record.slaPausedClockHours = (record.slaPausedClockHours || 0) + clockMs / 3_600_000;
      if (record.priority === "urgent") record.dueAt = new Date(new Date(record.dueAt).getTime() + clockMs);
      else if (hours > 0) record.dueAt = addBusinessHours(new Date(record.dueAt), hours, calendar);
    }
    record.slaPausedAt = null;
  }
}
