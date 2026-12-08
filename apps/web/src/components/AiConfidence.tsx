import { useLocale } from "../i18n";
import { confidenceBand, confidenceLabels } from "../utils/aiConfidence";

/** Coarse confidence of an AI suggestion, with the reminder that it is not a probability of being right. */
export function AiConfidence({ score, label }: { score: number; label?: string }) {
  const { locale, text } = useLocale();
  const band = confidenceBand(score);
  return (
    <span className={`ai-confidence ai-confidence-${band}`}>
      {label ? <span>{label}: </span> : null}
      <strong>{confidenceLabels[band][locale]}</strong>
      <small>{text("Ước lượng của mô hình, chưa hiệu chỉnh thành xác suất đúng.", "Model estimate, not calibrated as a probability of being right.")}</small>
    </span>
  );
}
