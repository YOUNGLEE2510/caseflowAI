import { Router } from "express";
import mongoose from "mongoose";
import { CASE_STATUSES, CaseRecord, Incident, Organization } from "../models.js";
import { caseScope, presentCase } from "../services/casePolicy.js";
import { isAiHidden } from "../services/aiVisibility.js";
export const dashboardRouter = Router();
dashboardRouter.get("/dashboard", async (req, res) => {
  const organizationId = new mongoose.Types.ObjectId(req.auth!.organizationId);
  const canViewOperations = req.auth!.role !== "requester";
  const scope: any = caseScope(req.auth!);
  const org = await Organization.findById(organizationId).select("settings.serviceDomain").lean<{ settings?: { serviceDomain?: string } }>();
  const isRental = org?.settings?.serviceDomain === "rental";
  const workloadGroupKey = isRental ? { $ifNull: ["$propertyCode", "Chưa gắn cơ sở"] } : "$team";

  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 3_600_000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 3_600_000);

  const openScope = { ...scope, status: { $nin: ["resolved", "closed"] } };
  // Hidden viewers (user study) see only overdue cases as "at risk": no AI risk scores.
  const aiHidden = isAiHidden(req.auth);
  const riskScope = { ...openScope, status: { $nin: ["resolved", "closed", "waiting"] },
    ...(aiHidden ? { dueAt: { $lt: now } } : { $or: [{ "ai.riskScore": { $gte: 0.65 } }, { dueAt: { $lt: now } }] }) };
  const aggregateScope: Record<string, unknown> = scope;
  const incidentScope = {
    organizationId,
    ...(req.auth!.role === "agent" ? { team: req.auth!.team } : {})
  };

  const [
    openCount, atRiskCount, resolvedCount, incidentCount,
    resolvedPrev,
    totalCases, statusRows, teamWorkloadRows, recentCases,
    riskCases, activeIncidents, resolutionStats, urgentCases
  ] = await Promise.all([
    CaseRecord.countDocuments(openScope),
    CaseRecord.countDocuments(riskScope),
    CaseRecord.countDocuments({ ...scope, status: { $in: ["resolved", "closed"] }, resolvedAt: { $gte: thirtyDaysAgo } }),
    canViewOperations
      ? Incident.countDocuments({ ...incidentScope, status: { $nin: ["resolved"] } })
      : Promise.resolve(0),
    CaseRecord.countDocuments({ ...scope, status: { $in: ["resolved", "closed"] }, resolvedAt: { $gte: sixtyDaysAgo, $lt: thirtyDaysAgo } }),
    CaseRecord.countDocuments(scope),
    CaseRecord.aggregate([
      { $match: aggregateScope },
      { $group: { _id: "$status", value: { $sum: 1 } } }
    ]),
    canViewOperations
      ? CaseRecord.aggregate([
          { $match: { ...aggregateScope, status: { $nin: ["resolved", "closed"] } } },
          {
            $group: {
              _id: workloadGroupKey,
              open: { $sum: 1 },
              risk: {
                $sum: { $cond: [{ $and: [{ $ne: ["$status", "waiting"] }, aiHidden ? { $lt: ["$dueAt", now] } : { $or: [{ $gte: ["$ai.riskScore", 0.65] }, { $lt: ["$dueAt", now] }] }] }, 1, 0] }
              }
            }
          },
          { $sort: { open: -1 } }
        ])
      : Promise.resolve([]),
    CaseRecord.find(scope).select("-deliveryEvents").sort({ updatedAt: -1 }).limit(8).lean(),
    CaseRecord.find(riskScope)
      .select("-deliveryEvents")
      .sort(aiHidden ? { dueAt: 1 } : { "ai.riskScore": -1, dueAt: 1 })
      .limit(8)
      .lean(),
    canViewOperations
      ? Incident.find({ ...incidentScope, status: { $ne: "resolved" } })
          .sort({ severity: -1, createdAt: -1 })
          .limit(6)
          .lean()
      : Promise.resolve([]),
    CaseRecord.aggregate([
      { $match: { ...aggregateScope, resolvedAt: { $ne: null } } },
      {
        $group: {
          _id: null,
          averageHours: {
            $avg: { $divide: [{ $subtract: ["$resolvedAt", "$createdAt"] }, 3_600_000] }
          }
        }
      }
    ]),
    // Danger first: open urgent cases lead the list whether or not they are late yet.
    CaseRecord.find({ ...openScope, priority: "urgent" }).select("-deliveryEvents").sort({ dueAt: 1 }).limit(8).lean()
  ]);
  const highRiskCases = [...urgentCases, ...riskCases]
    .filter((item, index, items) => items.findIndex((candidate) => String(candidate._id) === String(item._id)) === index)
    .slice(0, 8);

  function trend(current: number, previous: number) {
    if (previous === 0) return null;
    return Number((((current - previous) / previous) * 100).toFixed(1));
  }

  const statusMap = new Map(statusRows.map((item) => [item._id, item.value]));
  const priorityCases = [...highRiskCases, ...recentCases]
    .filter((item, index, items) => items.findIndex((candidate) => String(candidate._id) === String(item._id)) === index)
    .slice(0, 8);

  res.json({
    metrics: {
      open: openCount,
      openTrend: null,
      openTrendLabel: "so với 7 ngày trước",
      atRisk: atRiskCount,
      atRiskTrend: null,
      atRiskTrendLabel: "so với hôm qua",
      resolved: resolvedCount,
      resolvedTrend: trend(resolvedCount, resolvedPrev),
      resolvedTrendLabel: "trong 30 ngày",
      activeIncidents: incidentCount,
      activeIncidentsTrend: null,
      activeIncidentsTrendLabel: "tại thời điểm truy vấn",
      averageResolutionHours: Number((resolutionStats[0]?.averageHours || 0).toFixed(1))
    },
    statusDistribution: CASE_STATUSES.map((name) => ({ name, value: statusMap.get(name) || 0 })),
    workloadBy: isRental ? "property" : "team",
    teamWorkload: teamWorkloadRows.map((item) => ({
      team: item._id || (isRental ? "Chưa gắn cơ sở" : "Chưa phân đội"),
      open: item.open,
      risk: item.risk
    })),
    recentCases: recentCases.map((item) => presentCase(item, req.auth!)),
    highRiskCases: highRiskCases.map((item) => presentCase(item, req.auth!)),
    incidents: activeIncidents,
    priorityCases: priorityCases.map((item) => presentCase(item, req.auth!)),
    totalCases
  });
});
