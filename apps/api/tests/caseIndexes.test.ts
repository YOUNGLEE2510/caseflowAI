import { describe, expect, it } from "vitest";
import { CaseRecord } from "../src/models/case.js";

describe("CF-10 CaseRecord index hygiene", () => {
  it("avoids redundant single-field indexes covered by tenant-scoped compound indexes", () => {
    const specs = CaseRecord.schema.indexes().map(([fields]) => Object.keys(fields));
    const singleFields = new Set(specs.filter((keys) => keys.length === 1).map(([k]) => k));

    for (const redundant of ["organizationId", "status", "assigneeId", "team", "dueAt", "priority", "requesterId"]) {
      expect(singleFields.has(redundant), `Unexpected redundant single-field index on ${redundant}`).toBe(false);
    }

    // Confirm tenant-scoped compound indexes remain in place
    expect(specs).toContainEqual(["organizationId", "status", "dueAt"]);
    expect(specs).toContainEqual(["organizationId", "assigneeId", "status"]);
    expect(specs).toContainEqual(["organizationId", "requesterId", "updatedAt"]);
    expect(specs).toContainEqual(["organizationId", "team", "status", "dueAt"]);
  });
});
