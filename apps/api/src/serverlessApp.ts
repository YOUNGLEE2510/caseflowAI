import express, { type Express } from "express";
import { randomUUID } from "node:crypto";

export function createServerlessApp(handler: Express, initialize: () => Promise<unknown>, afterResponse?: () => unknown) {
  const server = express();
  server.disable("x-powered-by");
  let pending: Promise<unknown> | undefined;
  server.use((_req, res, next) => {
    pending ??= Promise.resolve().then(initialize).catch(error => {
      pending = undefined;
      const detail = error instanceof Error ? error : new Error(String(error));
      console.error(JSON.stringify({ level: "error", event: "serverless.init_failed", name: detail.name,
        code: (detail as { code?: unknown }).code ?? null,
        message: detail.message.replace(/\/\/[^/@\s]+@/g, "//***@").slice(0, 300) }));
      throw error;
    });
    void pending.then(() => {
      if (afterResponse) res.once("finish", () => { try { afterResponse(); } catch { } });
      next();
    }, () => {
      const requestId = randomUUID();
      res.setHeader("X-Request-Id", requestId);
      res.status(503).json({ message: "Dịch vụ chưa sẵn sàng. Vui lòng thử lại.", requestId });
    });
  });
  server.use(handler);
  return server;
}
