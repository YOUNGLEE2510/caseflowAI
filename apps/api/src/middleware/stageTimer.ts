import type { Request } from "express";

declare global {
  namespace Express {
    interface Request {
      stageTimings?: Record<string, number>;
    }
  }
}

export function stageLap(req: Request) {
  let last = performance.now();
  return (stage: string) => {
    const now = performance.now();
    const timings = (req.stageTimings ||= {});
    timings[stage] = Math.round(((timings[stage] || 0) + (now - last)) * 10) / 10;
    last = now;
  };
}

export function formatServerTiming(timings?: Record<string, number>): string {
  if (!timings) return "";
  return Object.entries(timings)
    .filter(([stage, duration]) => /^[a-z0-9_-]+$/i.test(stage) && Number.isFinite(duration) && duration >= 0)
    .map(([stage, duration]) => `${stage};dur=${duration}`)
    .join(", ");
}
