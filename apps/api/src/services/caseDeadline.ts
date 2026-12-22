import { addBusinessHours, type WorkingHoursCalendar } from "./workingHours.js";

export const URGENT_RESPONSE_HOURS = 2;
export const HIGH_WORKING_HOURS = 8;

export function caseDueAt(start: Date, priority: string, slaHours: number, calendar?: WorkingHoursCalendar, pausedHours = 0, pausedClockHours = 0) {
  if (priority === "urgent") return new Date(start.getTime() + (URGENT_RESPONSE_HOURS + pausedClockHours) * 3_600_000);
  const hours = priority === "high" ? Math.min(slaHours, HIGH_WORKING_HOURS) : slaHours;
  return addBusinessHours(start, hours + pausedHours, calendar);
}
