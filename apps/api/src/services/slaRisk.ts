import { predictSla } from "./aiClient.js";
import { notifyMany } from "./helpers.js";
import { businessHoursBetween, type WorkingHoursCalendar } from "./workingHours.js";

export const HIGH_SLA_RISK = 0.7;

interface SlaRiskRecord {
  dueAt: Date;
  createdAt: Date;
  slaStartedAt?: Date | null;
  slaPausedHours?: number | null;
  slaPausedClockHours?: number | null;
  transferCount?: number | null;
  priority: string;
  status: string;
}

export function assessSlaRisk(record: SlaRiskRecord, calendar: WorkingHoursCalendar, otherOpenCases: number, now = new Date()) {
  const start = new Date(record.slaStartedAt || record.createdAt);
  const hoursUntil = (end: Date) => Math.max(0, record.priority === "urgent"
    ? (end.getTime() - start.getTime()) / 3_600_000 - (record.slaPausedClockHours || 0)
    : businessHoursBetween(start, end, calendar) - (record.slaPausedHours || 0));
  return predictSla({
    elapsedHours: hoursUntil(now),
    dueHours: Math.max(1, hoursUntil(new Date(record.dueAt))),
    transfers: record.transferCount || 0,
    workload: Math.max(0, otherOpenCases),
    remainingSteps: record.status === "in_progress" ? 2 : 3,
    priority: record.priority
  });
}

export async function warnSlaRisk(
  record: { _id: unknown; organizationId: unknown; code: string; assigneeId?: unknown },
  managerIds: string[],
  warning: { breached: boolean; riskScore: number; factors: string[] },
  actorId?: string
) {
  const recipients = [...new Set([...(record.assigneeId ? [String(record.assigneeId)] : []), ...managerIds])].filter(id => id !== actorId);
  if (!recipients.length) return false;
  await notifyMany(recipients, {
    organizationId: String(record.organizationId),
    type: "sla_warning",
    title: warning.breached ? `${record.code} đã quá hạn SLA` : `${record.code} có nguy cơ trễ SLA`,
    message: warning.breached ? "Cần kiểm tra nguyên nhân chậm và phương án xử lý." : `Rủi ro dự báo ${Math.round(warning.riskScore * 100)}%: ${warning.factors[0] || "Cần xử lý sớm"}`,
    relatedCaseId: String(record._id),
    actionUrl: `/cases/${record._id}`
  });
  return true;
}
