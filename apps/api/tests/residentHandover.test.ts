import { expect, it } from "vitest";
import { presentCase, validateStatusTransition } from "../src/services/casePolicy.js";
import { updateSlaPause } from "../src/services/slaPause.js";

const local = (time: string) => new Date(time + ":00+07:00");

it("carries two separate waits across a holiday weekend and a lunch break", () => {
  const calendar = { holidays: ["2026-12-07"] };
  const record = { status: "waiting", dueAt: local("2026-12-09T11:30"), slaPausedHours: 0 };
  updateSlaPause(record, "in_progress", local("2026-12-04T16:30"), calendar);
  record.status = "in_progress";
  updateSlaPause(record, "waiting", local("2026-12-08T08:30"), calendar);
  record.status = "waiting";
  updateSlaPause(record, "in_progress", local("2026-12-08T11:45"), calendar);
  record.status = "in_progress";
  updateSlaPause(record, "waiting", local("2026-12-08T13:15"), calendar);
  expect(record.slaPausedHours).toBe(1.5);
  expect(record.dueAt).toEqual(local("2026-12-09T14:00"));
});

it("requires a new owner when a closed request returns after the former assignee leaves", () => {
  expect(() => validateStatusTransition("closed", "in_progress", true, false)).toThrow();
});

it("keeps the public QR confirmation and resident reply while withholding staff follow-up details", () => {
  const record = {
    intakeVerification: { status: "verified", notes: "CALLBACK_PRIVATE" },
    events: [{ type: "intake_verified", metadata: { notes: "CALLBACK_PRIVATE" } }],
    comments: [{ text: "Kỹ thuật đã đến" }, { internal: true, text: "STAFF_PRIVATE" }],
  };
  const resident = presentCase(record, { role: "requester" });
  expect(resident.intakeVerification).toEqual({ status: "verified" });
  expect(resident.events).toEqual([{ type: "intake_verified" }]);
  expect(resident.comments).toEqual([{ text: "Kỹ thuật đã đến" }]);
  expect(JSON.stringify(resident)).not.toMatch(/CALLBACK_PRIVATE|STAFF_PRIVATE/);
});
