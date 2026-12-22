export type ConfidenceBand = "low" | "medium" | "high";

export function confidenceBand(score: number): ConfidenceBand {
  if (!Number.isFinite(score) || score < 0.5) return "low";
  return score < 0.75 ? "medium" : "high";
}

export const confidenceLabels: Record<ConfidenceBand, { vi: string; en: string }> = {
  low: { vi: "Thấp", en: "Low" },
  medium: { vi: "Trung bình", en: "Medium" },
  high: { vi: "Cao", en: "High" }
};
