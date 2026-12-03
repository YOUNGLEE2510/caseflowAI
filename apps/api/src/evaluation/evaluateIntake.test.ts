import { expect, it } from "vitest";
import { parseCsv, score } from "./evaluateIntake.js";

it("reads quoted messages and rejects unknown labels", () => {
  expect(parseCsv('﻿text,category,priority\r\n"Nước rò, ""rất nhiều""",water,high\r\n\r\n'))
    .toEqual([{ text: 'Nước rò, "rất nhiều"', category: "water", priority: "high" }]);
  expect(() => parseCsv("text,category,priority\nabc,plumbing,high")).toThrow("Dòng 2");
  expect(() => parseCsv("text,priority\nabc,high")).toThrow("category");
});

it("counts messages left for a person and missed emergencies", () => {
  const data = [
    { text: "a", category: "water", priority: "urgent" as const },
    { text: "b", category: "electrical", priority: "normal" as const }
  ];
  expect(score(data, [{ category: "water", priority: "high", ms: 5 }, { category: null, priority: "normal", ms: 9 }]))
    .toMatchObject({ categoryAccuracy: 0.5, leftForPerson: 0.5, priorityAccuracy: 0.5, urgentRecall: 0, underTriage: 0.5, medianMs: 9 });
});
