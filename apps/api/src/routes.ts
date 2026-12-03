import { Router } from "express";
import { personnelRouter } from "./routes/personnel.js";
import mongoose from "mongoose";
import { authenticate } from "./middleware/auth.js";
import { authRouter } from "./routes/authRoutes.js";
import { casesRouter } from "./routes/casesRouter.js";
import { dashboardRouter } from "./routes/dashboardRouter.js";
import { caseActionsRouter } from "./routes/caseActionsRouter.js";
import { caseMergeRouter } from "./routes/caseMerge.js";
import { knowledgeRouter } from "./routes/knowledgeRouter.js";
import { profileRouter } from "./routes/profile.js";
import { mfaRouter } from "./routes/mfa.js";
import { adminRouter } from "./routes/admin.js";
import { analyticsRouter } from "./routes/analytics.js";
import { attachmentRouter } from "./routes/attachments.js";
import { notificationRouter } from "./routes/notifications.js";
import { systemRouter } from "./routes/system.js";
import { recommendationsRouter } from "./routes/recommendations.js";
import { authenticatedRateLimit } from "./middleware/userRateLimit.js";
import { publicIntakeRouter } from "./routes/publicIntake.js";
import { pushRouter } from "./routes/push.js";
import { caseAssistantRouter } from "./routes/caseAssistant.js";

export const apiRouter = Router();

/* ── Health (unauthenticated) ── */

apiRouter.get("/health", async (_req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({
    status: connected ? "ok" : "degraded",
    service: "caseflow-api",
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
    timestamp: new Date().toISOString()
  });
});

/* ── Auth (mixed: login is public, logout needs auth) ── */

apiRouter.use(authRouter);

/* ── Public QR intake (signed unit token, own rate limits in app.ts) ── */

apiRouter.use(publicIntakeRouter);

/* ── Authenticated sub-routers ── */

apiRouter.use(authenticate);
apiRouter.use(authenticatedRateLimit);
apiRouter.use(personnelRouter);
apiRouter.use(recommendationsRouter);
apiRouter.use(caseAssistantRouter);
apiRouter.use(casesRouter);
apiRouter.use(dashboardRouter);
apiRouter.use(caseActionsRouter);
apiRouter.use(caseMergeRouter);
apiRouter.use(knowledgeRouter);
apiRouter.use(profileRouter);
apiRouter.use(pushRouter);
apiRouter.use(mfaRouter);
apiRouter.use(adminRouter);
apiRouter.use("/notifications", notificationRouter);
apiRouter.use("/analytics", analyticsRouter);
apiRouter.use(attachmentRouter);
apiRouter.use("/system", systemRouter);
