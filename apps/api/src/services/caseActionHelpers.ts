import mongoose from "mongoose";
import { HttpError } from "../middleware/error.js";
import { CaseRecord, Organization, ServiceDefinition, User } from "../models.js";
import { availablePersonnelFilter, isScheduledNow } from "./personnelPolicy.js";
import { organizationCalendar } from "./workingHours.js";
import { caseDueAt } from "./caseDeadline.js";

export interface LeanServiceDefinition {
  _id: mongoose.Types.ObjectId;
  key: string;
  category: string;
  team: string;
  slaHours: number;
  requiredFields: string[];
}

export interface RestartableCaseRecord {
  organizationId: mongoose.Types.ObjectId | string;
  serviceKey: string;
  team: string;
  priority: "low" | "normal" | "high" | "urgent";
  reopenCount: number;
  createdAt: Date;
  slaStartedAt?: Date | null;
  slaPausedAt?: Date | null;
  slaPausedHours: number;
  slaPausedClockHours?: number;
  resolvedAt?: Date | null;
  closedAt?: Date | null;
  dueAt: Date;
  slaBreached: boolean;
  slaBreachedAt?: Date | null;
  satisfaction?: number | null;
  satisfactionComment?: string;
  satisfactionAt?: Date | null;
  ai: { riskScore: number; riskFactors: string[] };
  cycles: Array<{
    cycleNumber: number;
    startedAt: Date;
    resolvedAt?: Date | null;
    closedAt?: Date | null;
    dueAt: Date;
    team: string;
    serviceKey: string;
    slaPausedHours: number;
    breached: boolean;
    satisfaction?: number | null;
    satisfactionComment?: string;
    satisfactionAt?: Date | null;
  }>;
}

export async function restartCaseSla(record: RestartableCaseRecord) {
  const [service, organization] = await Promise.all([
    ServiceDefinition.findOne({ organizationId: record.organizationId, key: record.serviceKey }).lean<LeanServiceDefinition>(),
    Organization.findById(record.organizationId).select("settings.holidayDates").lean()
  ]);
  if (!service) throw new HttpError(422, "Dịch vụ của hồ sơ không còn tồn tại.");
  const now = new Date();
  record.cycles.push({
    cycleNumber: record.reopenCount + 1,
    startedAt: record.slaStartedAt || record.createdAt,
    resolvedAt: record.resolvedAt,
    closedAt: record.closedAt,
    dueAt: record.dueAt,
    team: record.team,
    serviceKey: record.serviceKey,
    slaPausedHours: record.slaPausedHours,
    breached: Boolean(record.slaBreached || (record.resolvedAt && record.resolvedAt > record.dueAt)),
    satisfaction: record.satisfaction,
    satisfactionComment: record.satisfactionComment,
    satisfactionAt: record.satisfactionAt
  });
  record.slaStartedAt = now;
  record.slaPausedAt = null;
  record.slaPausedHours = 0;
  record.slaPausedClockHours = 0;
  record.dueAt = caseDueAt(now, record.priority, service.slaHours, organizationCalendar((organization as { settings?: { holidayDates?: string[] } } | null)?.settings));
  record.slaBreached = false;
  record.slaBreachedAt = null;
  record.ai.riskScore = 0;
  record.ai.riskFactors = [];
  record.satisfaction = null;
  record.satisfactionComment = "";
  record.satisfactionAt = null;
}

export async function buildAssignmentOptions(
  organizationId: string,
  target: { team: string; serviceKey: string; category: string },
  aiHidden: boolean
) {
  const [agents, workloads] = await Promise.all([
    User.find({ organizationId, role: "agent", active: true, ...availablePersonnelFilter(), team: target.team })
      .select("name skills maxCaseload workingDays workStart workEnd")
      .lean<Array<{ _id: mongoose.Types.ObjectId; name: string; skills: string[]; maxCaseload: number; workingDays?: number[]; workStart?: string; workEnd?: string }>>(),
    CaseRecord.aggregate([
      { $match: { organizationId: new mongoose.Types.ObjectId(organizationId), status: { $nin: ["resolved", "closed"] }, assigneeId: { $ne: null } } },
      { $group: { _id: "$assigneeId", open: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ["$status", "waiting"] }, { $lt: ["$dueAt", new Date()] }] }, 1, 0] } } } }
    ])
  ]);
  const loads = new Map(workloads.map((row) => [String(row._id), row]));
  const options = agents.map((agent) => {
    const load = loads.get(String(agent._id));
    const open = Number(load?.open || 0);
    const capacity = Number.isFinite(agent.maxCaseload) && agent.maxCaseload > 0 ? agent.maxCaseload : 15;
    return {
      id: String(agent._id),
      name: agent.name,
      open,
      overdue: Number(load?.overdue || 0),
      capacity,
      scheduledNow: isScheduledNow(agent),
      atCapacity: open >= capacity,
      skillMatch: (agent.skills || []).some((skill: string) => [target.serviceKey, target.category].includes(skill)),
      utilization: open / capacity
    };
  }).sort((a, b) => Number(a.atCapacity) - Number(b.atCapacity) || Number(b.scheduledNow) - Number(a.scheduledNow) || Number(b.skillMatch) - Number(a.skillMatch) || a.utilization - b.utilization || a.overdue - b.overdue || a.id.localeCompare(b.id));

  if (aiHidden) {
    const plain = options.map(({ skillMatch: _skillMatch, ...option }) => option).sort((a, b) => a.name.localeCompare(b.name, "vi"));
    return { options: plain, generatedAt: new Date().toISOString(), policy: "alphabetical" as const, advisory: false };
  }
  return { options, generatedAt: new Date().toISOString(), policy: "capacity-skill-utilization" as const, advisory: true };
}
