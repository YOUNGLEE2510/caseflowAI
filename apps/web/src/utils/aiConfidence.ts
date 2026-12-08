export type ConfidenceBand = "low" | "medium" | "high";

/**
 * The classifier's score is not calibrated against observed accuracy, so it is shown as a coarse band and never as a
 * percentage. The cut-offs only order suggestions; they do not mean "x out of 100 are right".
 */
export function confidenceBand(score: number): ConfidenceBand {
  if (!Number.isFinite(score) || score < 0.5) return "low";
  return score < 0.75 ? "medium" : "high";
}

export const confidenceLabels: Record<ConfidenceBand, { vi: string; en: string }> = {
  low: { vi: "Thấp", en: "Low" },
  medium: { vi: "Trung bình", en: "Medium" },
  high: { vi: "Cao", en: "High" }
};
