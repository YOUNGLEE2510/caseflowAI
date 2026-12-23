import { Router } from "express";
import { requireRoles } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { validateObjectId } from "../middleware/validateId.js";
import { CaseRecord, ServiceDefinition } from "../models.js";
import { requireAiVisible } from "../services/aiVisibility.js";
import { caseScope } from "../services/casePolicy.js";
import { caseText } from "../services/caseSearch.js";
import { assistIntake } from "../services/intakeAssistant.js";
import { intakeOptions } from "../services/intakeOptions.js";
import { suggestPriority } from "../services/prioritySuggestion.js";

export const caseAssistantRouter = Router();

caseAssistantRouter.post("/cases/:id/assistant", validateObjectId("id"), requireRoles("agent", "manager", "org_admin", "platform_admin"),
  requireAiVisible({ assistant: null, hidden: true }), async (req, res) => {
    const record = await CaseRecord.findOne({ _id: req.params.id, ...caseScope(req.auth!) })
      .select("title description category priority propertyCode unitCode mergedIntoId ai").lean<any>();
    if (!record) throw new HttpError(404, "Không tìm thấy hồ sơ.");
    if (record.mergedIntoId || (record.ai?.reviewStatus || "pending") !== "pending") return res.json({ assistant: null, assistantReason: "reviewed" });
    if (record.ai?.assistant) return res.json({ assistant: record.ai.assistant, assistantReason: null });

    const text = caseText(record);
    const category = record.ai?.classification || record.category;
    const [service, options] = await Promise.all([
      ServiceDefinition.findOne({ organizationId: req.auth!.organizationId, category, active: true }).select("key").lean<{ key: string }>(),
      intakeOptions(req.auth!, record.propertyCode || undefined, record.unitCode || undefined)
    ]);
    const local = suggestPriority({ text, category });
    const order = ["low", "normal", "high", "urgent"];
    const priority = order.indexOf(record.priority) > order.indexOf(local.priority)
      ? { priority: record.priority, reasons: ["Mức ưu tiên hiện tại của hồ sơ"] } : local;
    const assistance = await assistIntake({ organizationId: req.auth!.organizationId, userId: req.auth!.id, text,
      local: { serviceKey: service?.key ?? null, priority }, options });
    if (!assistance.assistant) return res.json({ assistant: null, assistantReason: assistance.assistantReason });

    await CaseRecord.updateOne({ _id: record._id, "ai.assistant": null, "ai.reviewStatus": "pending" },
      { $set: { "ai.assistant": { ...assistance.assistant, createdAt: new Date() } } }, { timestamps: false });
    res.json({ assistant: assistance.assistant, assistantReason: null });
  });
