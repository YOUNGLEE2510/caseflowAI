import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { stageLap } from "./stageTimer.js";

describe("stageLap", () => {
  it("records each stage under its name and adds repeated stages together", async () => {
    const req = {} as Request;
    const lap = stageLap(req);
    await new Promise(resolve => setTimeout(resolve, 15));
    lap("first");
    lap("second");
    lap("second");
    expect(Object.keys(req.stageTimings!)).toEqual(["first", "second"]);
    expect(req.stageTimings!.first).toBeGreaterThanOrEqual(10);
    expect(req.stageTimings!.second).toBeGreaterThanOrEqual(0);
  });
});
