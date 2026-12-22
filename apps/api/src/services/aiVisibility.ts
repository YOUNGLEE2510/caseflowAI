import type { NextFunction, Request, Response } from "express";
import type { AuthUser } from "../middleware/auth.js";

export const isAiHidden = (auth: Pick<AuthUser, "role" | "aiHidden"> | undefined) => Boolean(auth && auth.role !== "requester" && auth.aiHidden);

const NEUTRAL_REVIEW_LABEL = "Đã xác nhận phân loại";

export function stripAiFromCase<T extends Record<string, any>>(value: T): T {
  const result: Record<string, any> = { ...value };
  const reviewed = Boolean(value.ai?.reviewStatus) && value.ai.reviewStatus !== "pending";
  result.ai = { processingStatus: value.ai?.processingStatus, reviewStatus: reviewed ? "reviewed" : "pending" };
  if (Array.isArray(value.events)) {
    result.events = value.events
      .filter((event: any) => event?.type !== "ai_triage")
      .map((event: any) => event?.type === "ai_reviewed"
        ? { ...event, label: NEUTRAL_REVIEW_LABEL, metadata: undefined }
        : event?.type === "priority_changed"
          ? { ...event, label: String(event.label || "").replace(/\s*\(theo gợi ý AI\)/g, ""), metadata: undefined }
          : event);
  }
  return result as T;
}

export const hiddenShapes = {
  analysis: { analysis: null, hidden: true },
  recommendation: { recommendation: null, hidden: true },
  related: { matches: [], hidden: true },
  knowledge: { answer: "", citations: [], hidden: true }
} as const;

export function requireAiVisible(shape: Record<string, unknown>) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (isAiHidden(req.auth)) {
      res.setHeader("Cache-Control", "no-store");
      res.json(shape);
      return;
    }
    next();
  };
}
