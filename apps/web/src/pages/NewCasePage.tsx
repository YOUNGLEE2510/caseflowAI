import { useEffect, useRef, useState } from "react";
import { ArrowRight, FileText, Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { ErrorState, FileUploadArea, PageHeader, SkeletonList } from "../components/ui";
import { useApiData } from "../hooks/useApiData";
import { useLocale } from "../i18n";
import type { ServiceDefinition } from "../types";
import { useAuth } from "../auth";
import { useConfirmation } from "../components/ConfirmationProvider";
import { RecommendationPanel } from "../components/RecommendationPanel";
import { retainServiceFields } from "../utils/serviceFields";
import { AiHiddenNotice } from "../components/AiHiddenNotice";
import { readDraft, type CaseDraft } from "../utils/caseDraft";
import { defaultCaseTitle } from "../utils/caseTitle";
import { IntakeAnalysisPanel, type IntakeAnalysis } from "../components/IntakeAnalysisPanel";

export function NewCasePage() {
  const navigate = useNavigate();
  const { locale, text } = useLocale();
  const { user } = useAuth();
  const confirm = useConfirmation();
  const { data: serviceData } = useApiData<{ services: ServiceDefinition[] }>("/services");
  const draftKey = `caseflow.draft.new-case.${user?.id || "anonymous"}`;
  const aiHidden = Boolean(user?.aiSuggestionsHidden && user.role !== "requester");
  const [initialDraft] = useState(() => readDraft(draftKey));
  const [title, setTitle] = useState(initialDraft?.title || "");
  const [description, setDescription] = useState(initialDraft?.description || "");
  const [serviceKey, setServiceKey] = useState(initialDraft?.serviceKey || "");
  const [customFields, setCustomFields] = useState<Record<string, string>>(initialDraft?.customFields || {});
  const [propertyCode, setPropertyCode] = useState(initialDraft?.propertyCode || "");
  const [unitCode, setUnitCode] = useState(initialDraft?.unitCode || "");
  const [assetCode, setAssetCode] = useState(initialDraft?.assetCode || "");
  const [draftRestoredAt, setDraftRestoredAt] = useState(initialDraft?.savedAt || "");
  const { data: catalog } = useApiData<{
    properties: { code: string; name: string }[];
    units: { propertyCode: string; code: string }[];
    assets: { propertyCode: string; unitCode: string; code: string; name: string }[];
    emergencyPhone?: string;
  }>("/rental/catalog");
  useEffect(() => {
    if (user?.role !== "requester" || propertyCode || unitCode || catalog?.units.length !== 1) return;
    setPropertyCode(catalog.units[0].propertyCode);
    setUnitCode(catalog.units[0].code);
  }, [user?.role, catalog, propertyCode, unitCode]);
  const selectedService = serviceData?.services.find((service) => service.key === serviceKey);
  function changeService(key: string) {
    setServiceKey(key);
    const allowed = serviceData?.services.find(service => service.key === key)?.requiredFields || [];
    setCustomFields(current => retainServiceFields(current, allowed));
  }
  const [priority, setPriority] = useState(initialDraft?.priority || "normal");
  const [channel, setChannel] = useState(initialDraft?.channel || "portal");
  const [requesterId, setRequesterId] = useState(initialDraft?.requesterId || "");
  const [requesterSearch, setRequesterSearch] = useState("");
  const [requesterOptions, setRequesterOptions] = useState<Array<{ _id: string; name: string }>>([]);
  useEffect(() => {
    if (user?.role === "requester" || requesterSearch.trim().length < 2) { setRequesterOptions([]); return; }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void api<{ users: Array<{ _id: string; name: string }> }>(`/cases/requester-options?search=${encodeURIComponent(requesterSearch.trim())}`, { signal: controller.signal })
        .then(result => { if (!controller.signal.aborted) setRequesterOptions(result.users); })
        .catch(() => { if (!controller.signal.aborted) setRequesterOptions([]); });
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [requesterSearch, user?.role]);
  const [files, setFiles] = useState<File[]>([]);
  const hasDraft = Boolean(title.trim() || description.trim() || Object.values(customFields).some(value => value.trim()));
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (!hasDraft) { sessionStorage.removeItem(draftKey); return; }
        sessionStorage.setItem(draftKey, JSON.stringify({ title, description, serviceKey, customFields, propertyCode, unitCode, assetCode,
          priority, channel, requesterId, savedAt: new Date().toISOString() } satisfies CaseDraft));
      } catch { }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [draftKey, hasDraft, title, description, serviceKey, customFields, propertyCode, unitCode, assetCode, priority, channel, requesterId]);
  useEffect(() => {
    if (!hasDraft) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasDraft]);
  function discardDraft() {
    try { sessionStorage.removeItem(draftKey); } catch { }
    setTitle(""); setDescription(""); setServiceKey(""); setCustomFields({}); setPropertyCode(""); setUnitCode(""); setAssetCode("");
    setPriority("normal"); setChannel("portal"); setRequesterId(""); setDraftRestoredAt("");
  }
  const submission = useRef<{ body: string; key: string } | null>(null);
  const [analysis, setAnalysis] = useState<IntakeAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const analysisRequest = useRef<AbortController | null>(null);
  const keptTitle = useRef<string | null>(null);
  useEffect(() => {
    if (keptTitle.current === title) { keptTitle.current = null; return; }
    analysisRequest.current?.abort();
    setAnalysis(null);
    setAnalyzing(false);
    return () => analysisRequest.current?.abort();
  }, [title, description]);
  useEffect(() => {
    analysisRequest.current?.abort();
    setAnalysis(null);
    setAnalyzing(false);
  }, [propertyCode, unitCode]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function analyze() {
    if (description.trim().length < 12) {
      setError(text("Mô tả cần có ít nhất 12 ký tự.", "Please enter at least 12 characters."));
      return;
    }
    analysisRequest.current?.abort();
    const controller = new AbortController();
    analysisRequest.current = controller;
    setAnalyzing(true);
    setError("");
    try {
      const result = await api<IntakeAnalysis>("/ai/analyze-intake", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({ text: `${title}. ${description}`,
          ...(propertyCode.trim() ? { propertyCode: propertyCode.trim() } : {}), ...(unitCode.trim() ? { unitCode: unitCode.trim() } : {}) })
      });
      if (controller.signal.aborted) return;
      setAnalysis(result);
    } catch (requestError) {
      if (controller.signal.aborted) return;
      setError(requestError instanceof Error ? requestError.message : text("Không thể phân tích yêu cầu.", "We could not analyze this request."));
    } finally {
      if (!controller.signal.aborted) setAnalyzing(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const enteredTitle = title.trim();
    const submittedTitle = enteredTitle || defaultCaseTitle(description, text("Yêu cầu hỗ trợ mới", "New support request"));
    if (!await confirm({ title: text("Gửi yêu cầu?", "Submit request?"), message: <><p>{text("Tiêu đề", "Title")}: <strong>{submittedTitle}</strong></p>
      {enteredTitle ? null : <p>{text("Bạn chưa nhập tiêu đề nên hệ thống tự đặt theo mô tả.", "No title was entered, so this one is taken from the details.")}</p>}<p>{selectedService?.name || text("Tiếp nhận chung", "General intake")} · {files.length} {text("tệp đính kèm", "attachments")}</p></> })) return;
    setSubmitting(true);
    setError("");
    try {
      const body = JSON.stringify({ title: submittedTitle, description, serviceKey: serviceKey || undefined, priority, channel, customFields,
        propertyCode: propertyCode.trim() || undefined, unitCode: unitCode.trim() || undefined,
        assetCode: assetCode || undefined,
        ...(requesterId ? { requesterId } : {}) });
      if (submission.current?.body !== body) submission.current = { body, key: crypto.randomUUID() };
      const response = await api<{ case: { _id: string } }>("/cases", {
        method: "POST",
        headers: { "Idempotency-Key": submission.current.key },
        body
      });
      const failedUploads: string[] = [];
      for (const file of files) {
        try {
          await api(`/cases/${response.case._id}/attachments`, {
            method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Filename": encodeURIComponent(file.name)
          },
            body: file
          });
        } catch {
          failedUploads.push(file.name);
        }
      }
      try { sessionStorage.removeItem(draftKey); } catch { }
      navigate(`/cases/${response.case._id}`, {
        state: failedUploads.length
          ? {
              uploadWarning: text(
                `Hồ sơ đã được tạo nhưng chưa tải được: ${failedUploads.join(", ")}.`,
                `The request was created, but these files could not be uploaded: ${failedUploads.join(", ")}.`
              )
            }
          : { created: true }
      });
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : text("Không thể tạo yêu cầu.", "We could not create this request."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={user?.role === "requester" ? text("Báo sự cố mới", "Report a problem") : text("Tiếp nhận yêu cầu mới", "Create a new request")}
        description={text(
          "Ghi lại vấn đề như cách bạn vẫn trao đổi. Hệ thống sẽ gợi ý nơi tiếp nhận phù hợp.",
          "Describe the issue in your own words. The system will suggest the right service team."
        )}
      />

      {draftRestoredAt ? <div className="draft-notice" role="status">
        <span>{text(`Đã khôi phục bản nháp lưu lúc ${new Date(draftRestoredAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}. Tệp đính kèm cần chọn lại.`,
          `Restored the draft saved at ${new Date(draftRestoredAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}. Attach files again.`)}</span>
        <button type="button" className="button button-secondary button-small" onClick={discardDraft}>{text("Xoá nháp", "Discard draft")}</button>
      </div> : null}
      <form className="intake-layout" onSubmit={submit}>
        <section className="panel intake-form">
          <div className="section-heading">
            <span className="step-index"><FileText size={20} aria-hidden="true" /></span>
            <div>
              <h2>{text("Nội dung yêu cầu", "Request details")}</h2>
              <p>{text("Chỉ cần những thông tin giúp người xử lý hiểu đúng vấn đề.", "Share what the service team needs to understand the issue.")}</p>
            </div>
          </div>
          <div className="form-grid">
            <label className="field field-wide">
              <span>{text("Tiêu đề", "Title")}</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                placeholder={text("Có thể bỏ trống. Ví dụ: Nước yếu tại căn A301 từ sáng nay", "Optional. Example: Low water pressure in unit A301 since this morning")}
                maxLength={160}
              />
            </label>
            <label className="field field-wide">
              <span>{text("Mô tả chi tiết", "Details")}</span>
              <textarea
                aria-describedby="description-hint"
                value={description}
                onChange={(event) => {
                  setDescription(event.target.value);
                  setAnalysis(null);
                }}
                placeholder={text(
                  "Mô tả vấn đề, thời điểm xảy ra và kết quả bạn mong muốn...",
                  "Describe what happened, when it happened, and the outcome you need..."
                )}
                rows={8}
                required
                minLength={12}
                maxLength={5000}
              />
              <small id="description-hint" className={description.trim().length < 12 ? "field-hint-pending" : undefined}>
                {description.trim().length < 12
                  ? text(`Cần ít nhất 12 ký tự để gửi (còn thiếu ${12 - description.trim().length}).`, `At least 12 characters are needed to submit (${12 - description.trim().length} to go).`)
                  : `${description.length}/5,000 ${text("ký tự", "characters")}`}
              </small>
            </label>
            {user?.role !== "requester" ? <label className="field">
              <span>{text("Kênh tiếp nhận", "Intake channel")}</span>
              <select value={channel} onChange={(event) => setChannel(event.target.value)}>
                <option value="portal">{text("Cổng trực tuyến", "Portal")}</option>
                <option value="phone">{text("Điện thoại", "Phone")}</option>
                <option value="email">Email</option>
                <option value="walk_in">{text("Tiếp nhận trực tiếp", "Walk-in")}</option>
                <option value="api">{text("Hệ thống tích hợp", "Integrated system")}</option>
              </select>
            </label> : null}
            {user?.role !== "requester" ? <label className="field">
              <span>{text("Mức ưu tiên", "Priority")}</span>
              <select value={priority} onChange={(event) => setPriority(event.target.value)}>
                <option value="low">{text("Thấp", "Low")}</option>
                <option value="normal">{text("Bình thường", "Normal")}</option>
                <option value="high">{text("Cao", "High")}</option>
                <option value="urgent">{text("Khẩn cấp", "Urgent")}</option>
              </select>
            </label> : null}
            {user?.role !== "requester" ? <div className="field field-wide">
              <label htmlFor="requester-search">{text("Tìm người yêu cầu", "Find requester")}</label>
              <input id="requester-search" maxLength={80} value={requesterSearch} onChange={event => { setRequesterSearch(event.target.value); setRequesterId(""); }} />
              <select aria-label={text("Người yêu cầu", "Requester")} required={channel !== "portal"} value={requesterId} onChange={event => setRequesterId(event.target.value)}>
                <option value="">{text("Chính tôi", "Myself")}</option>
                {requesterOptions.map(person => <option key={person._id} value={person._id}>{person.name}</option>)}
              </select>
            </div> : null}
            <label className="field field-wide">
              <span>{text("Dịch vụ", "Service")}</span>
              <select aria-label={text("Dịch vụ", "Service")} value={serviceKey} onChange={(event) => changeService(event.target.value)}>
                <option value="">{text("Tiếp nhận chung", "General intake")}</option>
                {serviceData?.services.map((service) => (
                  <option key={service.key} value={service.key}>
                    {service.name} · {service.team}
                  </option>
                ))}
              </select>
            </label>
            <label className="field"><span>{text("Cơ sở", "Property")}</span>{catalog?.properties.length ?
              <select aria-label={text("Cơ sở", "Property")} required value={propertyCode} onChange={event => { setPropertyCode(event.target.value); setUnitCode(""); setAssetCode(""); }}>
                <option value="">{text("Chọn cơ sở", "Select property")}</option>{catalog.properties.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
              </select> : <input required={Boolean(unitCode)} maxLength={32} pattern="[A-Za-z0-9\-]{1,32}" value={propertyCode} onChange={event => setPropertyCode(event.target.value)} />}</label>
            <label className="field"><span>{text("Căn hộ", "Unit")}</span>{catalog?.properties.length ?
              <select aria-label={text("Căn hộ", "Unit")} required={user?.role === "requester"} value={unitCode} onChange={event => { setUnitCode(event.target.value); setAssetCode(""); }}>
                <option value="">{text("Khu vực chung / Chọn căn", "Common area / Select unit")}</option>
                {catalog.units.filter(item => item.propertyCode === propertyCode).map(item => <option key={item.code} value={item.code}>{item.code}</option>)}
              </select> : <input maxLength={32} pattern="[A-Za-z0-9\-]{1,32}" value={unitCode} onChange={event => setUnitCode(event.target.value)} />}</label>
            {catalog?.properties.length ? <p className="field-wide" role="note">{text("Có nguy hiểm trực tiếp: liên hệ đầu mối khẩn cấp của cơ sở; không chờ phản hồi trên web. Có cháy: gọi 114 từ nơi an toàn.", "Immediate danger: contact the property's emergency contact; do not wait for a web response. In a fire, call 114 from a safe location.")}
              {catalog.emergencyPhone ? <> <a className="text-link" href={`tel:${catalog.emergencyPhone.replace(/[^+\d]/g, "")}`}>{text("Gọi khẩn cấp", "Emergency line")}: {catalog.emergencyPhone}</a></> : null}</p> : null}
            {catalog?.properties.length ? <label className="field field-wide"><span>{text("Thiết bị liên quan", "Related asset")}</span>
              <select value={assetCode} onChange={event => setAssetCode(event.target.value)}><option value="">{text("Không rõ / Không áp dụng", "Unknown / Not applicable")}</option>
                {[{ label: text("Trong căn hộ", "In the unit"), inUnit: true }, { label: text("Khu vực chung", "Shared areas"), inUnit: false }].map(group => {
                  const items = catalog.assets.filter(item => item.propertyCode === propertyCode && (group.inUnit ? Boolean(unitCode) && item.unitCode === unitCode : !item.unitCode))
                    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
                  return items.length ? <optgroup key={group.label} label={group.label}>
                    {items.map(item => <option key={item.code} value={item.code}>{item.name} · {item.code}</option>)}</optgroup> : null;
                })}</select></label> : null}
            {selectedService?.requiredFields.map((field) => <label className="field" key={field}><span>{field}</span><input required maxLength={2000} value={customFields[field] || ""} onChange={(event) => setCustomFields({ ...customFields, [field]: event.target.value })} /></label>)}
          </div>
          <FileUploadArea
            files={files}
            onFilesChange={setFiles}
            label={text("Tài liệu đính kèm", "Attachments")}
            helperText={text(
              "PDF, DOCX, XLSX, PNG hoặc JPG · tối đa 4 MB mỗi tệp, ảnh lớn được tự thu nhỏ",
              "PDF, DOCX, XLSX, PNG or JPG · up to 4 MB per file, large photos are resized"
            )}
            selectLabel={text("Chọn tệp", "Choose files")}
            removeLabel={text("Xóa tệp", "Remove file")}
          />
          {error ? <ErrorState message={error} /> : null}
          <div className="form-actions">
            {!aiHidden && user?.role !== "requester" ? <button
              type="button"
              className="button button-secondary"
              title={description.trim().length < 12 ? text("Nhập mô tả ít nhất 12 ký tự để phân tích.", "Enter at least 12 characters to analyze.") : undefined}
              onClick={analyze}
              disabled={analyzing || description.trim().length < 12}
            >
              {analyzing ? <span className="spinner" /> : <Sparkles size={17} />}
              {analyzing ? text("Đang phân tích", "Analyzing") : text("Phân tích bằng AI", "Analyze with AI")}
            </button> : null}
            <button className="button button-primary" disabled={submitting || description.trim().length < 12} aria-describedby="description-hint">
              {submitting ? <span className="spinner spinner-light" /> : null}
              {text("Tạo hồ sơ", "Create request")}
              {!submitting ? <ArrowRight size={17} /> : null}
            </button>
          </div>
        </section>

        <div className="page-stack intake-aside" style={{ minWidth: 0 }}>
        {aiHidden ? <AiHiddenNotice /> : user?.role === "requester"
          ? <RecommendationPanel autoSuggest description={description} serviceKey={serviceKey} customFields={customFields} /> : null}
        {analyzing && !aiHidden ? <aside className="panel ai-preview" aria-live="polite">
          <div className="panel-heading"><div><span className="eyebrow">{text("Gợi ý tiếp nhận", "Intake guidance")}</span><h2>{text("Đang phân tích", "Analyzing")}</h2></div></div>
          <SkeletonList rows={3} label={text("Đang phân tích yêu cầu của bạn", "Analyzing your request")} />
        </aside> : null}
        {analysis && !analyzing && !aiHidden ? <IntakeAnalysisPanel analysis={analysis} title={title} serviceKey={serviceKey} propertyCode={propertyCode} unitCode={unitCode}
          priority={priority} units={catalog?.units || []} services={serviceData?.services || []} canSetPriority={user?.role !== "requester"} onChangeService={changeService}
          onUseTitle={proposed => { keptTitle.current = proposed; setTitle(proposed); }}
          onUseLocation={(property, unit) => { setPropertyCode(property); setUnitCode(unit); setAssetCode(""); }}
          onUsePriority={setPriority} /> : null}
        </div>
      </form>
    </div>
  );
}
