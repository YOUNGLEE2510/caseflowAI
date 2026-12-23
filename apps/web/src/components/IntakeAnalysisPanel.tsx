import { CheckCircle2, Gauge, SearchCheck, Sparkles, TriangleAlert } from "lucide-react";
import { useLocale } from "../i18n";
import type { IntakeSuggestion, ServiceDefinition } from "../types";
import { categoryLabels } from "../utils/labels";
import { confidenceBand, confidenceLabels } from "../utils/aiConfidence";
import { AiConfidence } from "./AiConfidence";

export interface IntakeAnalysis {
  classification: {
    label: string;
    confidence: number;
    summary: string;
    extracted: Record<string, string>;
    topCandidates: Array<{ label: string; score: number }>;
    provider: string;
  };
  similar: Array<{ id: string; title: string; score: number }>;
  prioritySuggestion?: { priority: "low" | "normal" | "high" | "urgent"; reasons: string[] };
  service?: ServiceDefinition;
  needsReview: boolean;
  assistant?: IntakeSuggestion | null;
}

type SuggestedPriority = NonNullable<IntakeAnalysis["prioritySuggestion"]>["priority"];

const extractedLabels: Record<string, { vi: string; en: string }> = {
  propertyCode: { vi: "Cơ sở", en: "Property" }, unitCode: { vi: "Căn", en: "Unit" },
  location: { vi: "Vị trí", en: "Location" }, deadline: { vi: "Thời hạn", en: "Deadline" }
};

export function IntakeAnalysisPanel({ analysis, title, serviceKey, propertyCode, unitCode, priority, units, services = [], canSetPriority,
  onChangeService, onUseTitle, onUseLocation, onUsePriority }: {
  analysis: IntakeAnalysis; title: string; serviceKey: string; propertyCode: string; unitCode: string; priority: string;
  units: { propertyCode: string; code: string }[]; services?: ServiceDefinition[]; canSetPriority: boolean;
  onChangeService: (key: string) => void; onUseTitle: (title: string) => void;
  onUseLocation: (propertyCode: string, unitCode: string) => void; onUsePriority: (priority: SuggestedPriority) => void;
}) {
  const { locale, text } = useLocale();
  const candidates = analysis.classification.provider === "ml-service" ? analysis.classification.topCandidates.slice(0, 3) : [];
  const { extracted } = analysis.classification;
  const details = Object.entries(extracted)
    .filter(([key, value]) => value && !(key === "location" && value === extracted.unitCode))
    .map(([key, value]) => extractedLabels[key] ? `${extractedLabels[key][locale]}: ${value}` : value);
  return (
        <aside className="panel ai-preview">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">{text("Gợi ý tiếp nhận", "Intake guidance")}</span>
              <h2>{text("Kết quả phân tích", "Analysis result")}</h2>
            </div>
            <span className="ai-label">
              <Sparkles size={14} /> AI
            </span>
          </div>
          <p className="ai-proposal-note" role="note">{text("Đây là đề xuất của AI, chưa áp dụng vào hồ sơ. Bạn chọn dùng, sửa hoặc bỏ qua từng mục.", "These are AI proposals and are not applied to the request. Use, edit or ignore each item.")}</p>
          {analysis ? (
            <div className="analysis-content">
              <div className="confidence-block">
                <div>
                  <span>{text("Phân loại đề xuất", "Suggested category")}</span>
                  <strong>{analysis.service?.name || categoryLabels[analysis.classification.label]?.[locale] || analysis.classification.label}</strong>
                  {!candidates.length && analysis.service && analysis.service.key !== serviceKey ? <button type="button" className="text-link" onClick={() => onChangeService(analysis.service!.key)}>{text("Chọn dịch vụ gợi ý", "Use suggested service")}</button> : null}
                </div>
                <AiConfidence score={analysis.classification.confidence} label={text("Độ chắc chắn", "Confidence")} />
              </div>
              <div className={`confidence-track confidence-track-${confidenceBand(analysis.classification.confidence)}`} aria-hidden="true">
                <span />
              </div>
              {candidates.length ? (
                <div className="candidate-list">
                  <strong id="intake-candidates">{text("Ba nhóm phù hợp nhất", "Top three categories")}</strong>
                  <ol aria-labelledby="intake-candidates">
                    {candidates.map(candidate => {
                      const service = services.find(item => item.category === candidate.label && item.active !== false);
                      const name = service?.name || categoryLabels[candidate.label]?.[locale] || candidate.label;
                      return (
                        <li key={candidate.label}>
                          <span className="candidate-name">{name}</span>
                          <small>{text("Độ chắc chắn", "Confidence")}: {confidenceLabels[confidenceBand(candidate.score)][locale]}</small>
                          {!service ? null : service.key === serviceKey
                            ? <span className="candidate-chosen">{text("Đang chọn", "Selected")}</span>
                            : <button type="button" className="text-link" aria-label={text(`Chọn ${name}`, `Choose ${name}`)} onClick={() => onChangeService(service.key)}>{text("Chọn", "Choose")}</button>}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : null}
              {analysis.assistant ? (
                <div className="analysis-item">
                  <Sparkles size={17} />
                  <div>
                    {analysis.assistant.title ? <>
                      <strong>{text("Tiêu đề đề xuất", "Suggested title")}</strong>
                      <span>{analysis.assistant.title}</span>
                      {analysis.assistant.title !== title ? <button type="button" className="text-link" onClick={() => onUseTitle(analysis.assistant!.title!)}>{text("Dùng tiêu đề này", "Use this title")}</button> : null}
                    </> : null}
                    {analysis.assistant.needsServiceChoice && !serviceKey ? <span role="note">{text("Chưa chắc nên gửi đến dịch vụ nào, nhân viên sẽ xác nhận.", "The right service is unclear; staff will confirm it.")}</span> : null}
                    {analysis.assistant.propertyCode && analysis.assistant.unitCode ? <>
                      <strong>{text("Vị trí được nhắc đến", "Mentioned location")}</strong>
                      <span>{analysis.assistant.propertyCode} · {analysis.assistant.unitCode}</span>
                      {units.some(unit => unit.propertyCode === analysis.assistant!.propertyCode && unit.code === analysis.assistant!.unitCode)
                        && (propertyCode !== analysis.assistant.propertyCode || unitCode !== analysis.assistant.unitCode)
                        ? <button type="button" className="text-link" onClick={() => onUseLocation(analysis.assistant!.propertyCode!, analysis.assistant!.unitCode!)}>{text("Chọn căn đề xuất", "Use suggested apartment")}</button> : null}
                    </> : null}
                    {analysis.assistant.questions.length ? <>
                      <strong>{text("Bổ sung vào mô tả nếu bạn biết", "Add to the description if you know")}</strong>
                      {analysis.assistant.questions.map(question => <span key={question}>• {question}</span>)}
                    </> : null}
                  </div>
                </div>
              ) : null}
              <div className="analysis-item">
                <CheckCircle2 size={17} />
                <div>
                  <strong>{text("Đơn vị tiếp nhận", "Service team")}</strong>
                  <span>{analysis.service?.team || text("Trung tâm Dịch vụ", "Service Center")}</span>
                </div>
              </div>
              {analysis.prioritySuggestion ? (
                <div className="analysis-item">
                  <Gauge size={17} />
                  <div>
                    <strong>{text("Mức ưu tiên gợi ý", "Suggested priority")}: {{
                      low: text("Thấp", "Low"), normal: text("Bình thường", "Normal"), high: text("Cao", "High"), urgent: text("Khẩn cấp", "Urgent")
                    }[analysis.prioritySuggestion.priority]}</strong>
                    <span>{analysis.prioritySuggestion.reasons.join(" · ")}</span>
                    {canSetPriority && analysis.prioritySuggestion.priority !== priority ? (
                      <button type="button" className="text-link" onClick={() => onUsePriority(analysis.prioritySuggestion!.priority)}>
                        {text("Dùng mức ưu tiên gợi ý", "Use suggested priority")}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}
              <div className="analysis-item">
                <SearchCheck size={17} />
                <div>
                  <strong>{text("Thông tin trích xuất", "Extracted details")}</strong>
                  <span>
                    {details.length
                      ? details.join(" · ")
                      : text("Chưa phát hiện trường dữ liệu đặc biệt", "No additional fields detected")}
                  </span>
                </div>
              </div>
              <div className="analysis-item">
                <TriangleAlert size={17} />
                <div>
                  <strong>{text("Yêu cầu tương tự", "Similar requests")}</strong>
                  <span>
                    {analysis.similar.length
                      ? text(
                          `${analysis.similar.length} hồ sơ đang mở có nội dung gần giống`,
                          `${analysis.similar.length} open request${analysis.similar.length === 1 ? "" : "s"} with similar content`
                        )
                      : text("Không có cụm trùng đáng kể", "No meaningful duplicate cluster found")}
                  </span>
                </div>
              </div>
              {analysis.similar.length ? (
                <div className="similar-list">
                  {analysis.similar.slice(0, 3).map((item) => (
                    <div key={item.id}>
                      <span>{Math.round(item.score * 100)}%</span>
                      <strong>{item.title}</strong>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="model-note">
                {text("Nguồn phân tích", "Analysis source")}: {analysis.classification.provider === "ml-service"
                  ? text("mô hình ML", "ML model")
                  : text("bộ phân loại dự phòng", "fallback classifier")}
              </div>
              {analysis.needsReview && !serviceKey ? (
                <div className="analysis-review-note">
                  <TriangleAlert size={16} />
                  <span>{text("Độ tin cậy chưa đủ để tự chọn dịch vụ. Nhân viên sẽ xác nhận phân luồng.", "Confidence is too low for automatic routing. A staff member will review it.")}</span>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="ai-placeholder">
              <Sparkles size={28} />
              <strong>{text("Chưa có kết quả", "No analysis yet")}</strong>
              <span>{text("Nhập mô tả rồi chạy phân tích để xem gợi ý.", "Add a description, then run the analysis to see guidance.")}</span>
            </div>
          )}
        </aside>
  );
}
