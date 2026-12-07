import type { Request } from "express";

declare global {
  namespace Express {
    interface Request {
      /** Milliseconds spent in each named stage of the request; written to the request log. */
      stageTimings?: Record<string, number>;
    }
  }
}

/**
 * Returns a function that records the time since the previous call (or since creation)
 * under a stage name. Names are fixed strings, never user input, so the log holds no personal data.
 */
export function stageLap(req: Request) {
  let last = performance.now();
  return (stage: string) => {
    const now = performance.now();
    const timings = (req.stageTimings ||= {});
    timings[stage] = Math.round(((timings[stage] || 0) + (now - last)) * 10) / 10;
    last = now;
  };
}
