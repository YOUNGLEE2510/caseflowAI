import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";
import { createMaintenanceTrigger } from "../src/serverlessMaintenance.js";
import { scanWithCloudmersive } from "../src/services/malwareScanner.js";
import { stageLap } from "../src/middleware/stageTimer.js";

describe("CF-09 concurrency and partial failure resilience", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("prevents overlapping runs of the same maintenance task and isolates sibling failures", async () => {
    let releaseEmail!: () => void;
    const emailStarted = new Promise<void>((resolve) => { releaseEmail = resolve; });
    let emailFinish!: () => void;
    const emailGate = new Promise<void>((resolve) => { emailFinish = resolve; });
    const warn = vi.fn();
    const slaRun = vi.fn(async () => undefined);
    const emailRun = vi.fn(async () => {
      releaseEmail();
      await emailGate;
      throw new Error("SMTP timeout");
    });

    const trigger = createMaintenanceTrigger(
      [
        { key: "email", intervalMs: 60_000, run: emailRun },
        { key: "sla", intervalMs: 60_000, run: slaRun }
      ],
      { acquire: async () => ({ ownerId: "inst-1" }), now: () => 100_000, logger: { warn } }
    );

    const first = trigger();
    await emailStarted;
    // Concurrent trigger while tasks are still in-flight must not duplicate execution
    const second = trigger();
    expect(second).toBeUndefined();

    emailFinish();
    await first;

    expect(emailRun).toHaveBeenCalledTimes(1);
    expect(slaRun).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith("[Serverless maintenance] email unavailable");
  });

  it("isolates concurrent Cloudmersive scans under partial upstream failure", async () => {
    let call = 0;
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => {
      call += 1;
      if (call === 1) return new Response(JSON.stringify({ CleanResult: true }), { status: 200 });
      if (call === 2) throw new Error("upstream reset");
      return new Response(JSON.stringify({ CleanResult: false }), { status: 200 });
    }));

    const results = await Promise.allSettled([
      scanWithCloudmersive(Buffer.from("clean"), "key", 5000),
      scanWithCloudmersive(Buffer.from("flaky"), "key", 5000),
      scanWithCloudmersive(Buffer.from("eicar"), "key", 5000)
    ]);

    expect(results[0].status).toBe("fulfilled");
    expect(results[1].status).toBe("rejected");
    expect((results[1] as PromiseRejectedResult).reason).toMatchObject({ status: 503 });
    expect(results[2].status).toBe("rejected");
    expect((results[2] as PromiseRejectedResult).reason).toMatchObject({ status: 422 });
  });

  it("keeps stage timings isolated across concurrent requests", async () => {
    const reqA = {} as Request;
    const reqB = {} as Request;
    const lapA = stageLap(reqA);
    const lapB = stageLap(reqB);

    await Promise.all([
      (async () => { await new Promise(r => setTimeout(r, 15)); lapA("insert_case"); })(),
      (async () => { await new Promise(r => setTimeout(r, 5)); lapB("inline_triage"); })()
    ]);

    expect(Object.keys(reqA.stageTimings!)).toEqual(["insert_case"]);
    expect(Object.keys(reqB.stageTimings!)).toEqual(["inline_triage"]);
  });
});
