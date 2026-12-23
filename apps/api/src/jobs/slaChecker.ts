import mongoose from "mongoose";
import { CaseRecord, Organization, User } from "../models.js";
import { acquireJobLease, releaseJobLease } from "../services/jobLease.js";
import { assessSlaRisk, HIGH_SLA_RISK, warnSlaRisk } from "../services/slaRisk.js";
import { organizationCalendar } from "../services/workingHours.js";

const SLA_PREDICTION_CONCURRENCY = 5;


export async function runSlaCheck() {
  let lease: { ownerId: string } | null = null;
  try {
    lease = await acquireJobLease("sla-checker", 30 * 60_000);
  } catch (error) {
    console.error("[SLA Checker] Could not acquire job lease:", error);
    return;
  }
  if (!lease) {
    console.log("[SLA Checker] Skipped because another API instance owns the lease.");
    return;
  }

  const now = new Date();
  console.log(`[SLA Checker] Running at ${now.toISOString()}`);

  try {
    const activeFilter = { status: { $nin: ["resolved", "closed", "waiting"] } };
    const organizationIds = await CaseRecord.distinct("organizationId", activeFilter);
    const workloads = await CaseRecord.aggregate([{ $match: { status: { $nin: ["resolved", "closed"] } } },
      { $group: { _id: { organizationId: "$organizationId", team: "$team" }, count: { $sum: 1 } } }]);
    const workloadByTeam = new Map(workloads.map(row => [`${row._id.organizationId}:${row._id.team}`, row.count as number]));
    const [organizations, managers] = await Promise.all([
      Organization.find({ _id: { $in: organizationIds } })
        .select("settings.holidayDates")
        .lean(),
      User.find({
        organizationId: { $in: organizationIds },
        role: { $in: ["manager", "org_admin"] },
        active: true
      }).select("_id organizationId").lean()
    ]);
    const calendars = new Map(organizations.map((organization: any) => [String(organization._id), organizationCalendar(organization.settings)]));
    const managerIdsByOrganization = new Map<string, string[]>();
    for (const manager of managers) {
      const organizationId = String((manager as any).organizationId);
      const ids = managerIdsByOrganization.get(organizationId) || [];
      ids.push(String((manager as any)._id));
      managerIdsByOrganization.set(organizationId, ids);
    }

    let updated = 0;
    let scanned = 0;
    let breached = 0;
    let warned = 0;

    const processRecord = async (record: any) => {
      const caseDoc = record as any;
      const calendar = calendars.get(String(caseDoc.organizationId)) || organizationCalendar();
      const dueAt = new Date(caseDoc.dueAt);
      const sla = await assessSlaRisk(caseDoc, calendar, (workloadByTeam.get(`${caseDoc.organizationId}:${caseDoc.team}`) || 0) - 1, now);

      const changes: any = {
        "ai.riskScore": sla.riskScore,
        "ai.riskFactors": sla.factors
      };
      if (dueAt.getTime() !== new Date(caseDoc.dueAt).getTime()) changes.dueAt = dueAt;

      if (now > dueAt && !caseDoc.slaBreached) {
        changes.slaBreached = true;
        changes.slaBreachedAt = now;
        breached++;
      }

      if (Math.abs((caseDoc.ai?.riskScore || 0) - sla.riskScore) > 0.05 || changes.slaBreached || changes.dueAt) {
        const saved = await CaseRecord.updateOne({ _id: caseDoc._id, status: caseDoc.status, updatedAt: caseDoc.updatedAt }, { $set: changes, $inc: { __v: 1 } });
        if (!saved.modifiedCount) return;
        updated++;

        if (changes.slaBreached || (sla.riskScore >= HIGH_SLA_RISK && (caseDoc.ai?.riskScore || 0) < HIGH_SLA_RISK)) {
          const managerIds = managerIdsByOrganization.get(String(caseDoc.organizationId)) || [];
          if (await warnSlaRisk(caseDoc, managerIds, { breached: Boolean(changes.slaBreached), ...sla })) warned++;
        }
      }
    };

    const cursor = CaseRecord.find(activeFilter).select("organizationId serviceKey team dueAt slaStartedAt createdAt updatedAt slaPausedHours slaPausedClockHours transferCount status priority ai.riskScore assigneeId slaBreached code").lean().cursor();
    let batch: unknown[] = [];
    for await (const record of cursor) {
      scanned++;
      batch.push(record);
      if (batch.length >= SLA_PREDICTION_CONCURRENCY) { await Promise.all(batch.map(processRecord)); batch = []; }
    }
    await Promise.all(batch.map(processRecord));

    console.log(`[SLA Checker] Done: ${scanned} cases scanned, ${updated} updated, ${breached} newly breached, ${warned} warnings sent.`);
  } catch (error) {
    console.error("[SLA Checker] Error:", error);
  } finally {
    await releaseJobLease("sla-checker", lease.ownerId).catch((error) => {
      console.error("[SLA Checker] Could not release job lease:", error);
    });
  }
}
