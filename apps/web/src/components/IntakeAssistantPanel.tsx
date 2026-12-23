import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Sparkles } from "lucide-react";
import { api } from "../api";
import { useLocale } from "../i18n";
import type { CaseRecord, IntakeSuggestion, Priority, ServiceDefinition, User } from "../types";

const PRIORITY_LABELS: Record<Priority, [string, string]> = {
  low: ["Thấp", "Low"], normal: ["Bình thường", "Normal"], high: ["Cao", "High"], urgent: ["Khẩn cấp", "Urgent"]
};

export function IntakeAssistantPanel({ record, services, agents, viewer, saving, onApprove, onAsk }: {
  record: CaseRecord;
  services: ServiceDefinition[];
  agents: User[];
  viewer: { id: string; role: string };
  saving: boolean;
  onApprove: (payload: Record<string, unknown>) => void;
  onAsk: (message: string) => void;
}) {
  const { text } = useLocale();
  const [suggestion, setSuggestion] = useState<IntakeSuggestion | null>(record.ai.assistant || null);
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable" | "off">(record.ai.assistant ? "ready" : "loading");
  const [attempt, setAttempt] = useState(0);
  const [title, setTitle] = useState(record.ai.assistant?.title || record.title);
  const [serviceKey, setServiceKey] = useState("");
  const [priority, setPriority] = useState<Priority>(record.ai.assistant?.priority || record.priority);
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [recommended, setRecommended] = useState("");
  const [reason, setReason] = useState("");
  const preset = useRef(false);

  useEffect(() => {
    if (suggestion) return;
    const controller = new AbortController();
    setStatus("loading");
    api<{ assistant: IntakeSuggestion | null; assistantReason?: string | null; hidden?: boolean }>(`/cases/${record._id}/assistant`, { method: "POST", signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        if (response.assistant) {
          setSuggestion(response.assistant);
          setTitle(response.assistant.title || record.title);
          setPriority(response.assistant.priority);
          setStatus("ready");
        } else {
          setStatus(!response.assistantReason || ["disabled", "reviewed"].includes(response.assistantReason) ? "off" : "unavailable");
        }
      })
      .catch(() => { if (!controller.signal.aborted) setStatus("unavailable"); });
    return () => controller.abort();
  }, [record._id, record.title, suggestion, attempt]);

  const selectable = viewer.role === "agent"
    ? services.filter(service => service.team === agents.find(agent => agent.id === viewer.id)?.team)
    : services;
  useEffect(() => {
    if (preset.current || !suggestion || !selectable.length) return;
    preset.current = true;
    const proposed = suggestion.needsServiceChoice ? "" : suggestion.serviceKey || record.serviceKey;
    setServiceKey(selectable.some(service => service.key === proposed) ? proposed : "");
  }, [suggestion, selectable, record.serviceKey]);

  useEffect(() => {
    setRecommended("");
    if (status !== "ready" || !serviceKey) return;
    let active = true;
    api<{ options: Array<{ id: string; atCapacity: boolean }> }>(`/cases/${record._id}/assignment-options?serviceKey=${encodeURIComponent(serviceKey)}`)
      .then(response => { if (active) setRecommended(response.options.find(option => !option.atCapacity)?.id || ""); })
      .catch(() => { });
    return () => { active = false; };
  }, [status, record._id, serviceKey]);

  if (status === "off") return null;
  if (status === "loading") return <p className="intake-assistant-note" role="status">{text("AI đang chuẩn bị hồ sơ…", "The assistant is preparing this case…")}</p>;
  if (status === "unavailable" || !suggestion) return <p className="intake-assistant-note" role="status">
    {text("Chưa chuẩn bị được gợi ý. Bạn vẫn xử lý hồ sơ như thường.", "No suggestions right now. You can still handle the case as usual.")}{" "}
    <button type="button" className="text-link" onClick={() => setAttempt(count => count + 1)}>{text("Thử lại", "Retry")}</button>
  </p>;

  const service = services.find(item => item.key === serviceKey);
  const awaitingCaller = record.intakeVerification?.status === "pending";
  const candidates = agents.filter(agent => agent.team === service?.team && (viewer.role !== "agent" || agent.id === viewer.id));
  const chosen = assigneeId ?? (record.assigneeId || recommended);
  const assignee = awaitingCaller ? undefined : candidates.find(agent => agent.id === chosen);
  const priorityName = text(...PRIORITY_LABELS[priority]);
  const serviceNames = (key: string | null) => services.find(item => item.key === key)?.name;
  const localName = serviceNames(record.serviceKey), modelName = serviceNames(suggestion.modelServiceKey);

  const order: Priority[] = ["low", "normal", "high", "urgent"];
  const lowering = order.indexOf(priority) < order.indexOf(record.priority);
  const nextTitle = title.trim();
  const renaming = nextTitle.length >= 3 && nextTitle !== record.title;

  function approve(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !service || (lowering && reason.trim().length < 5)) return;
    onApprove({
      confirmAi: true,
      serviceKey: service.key,
      priority,
      ...(lowering ? { priorityReason: reason.trim() } : {}),
      ...(renaming ? { title: nextTitle } : {}),
      ...(assignee && assignee.id !== record.assigneeId ? { assigneeId: assignee.id }
        : !awaitingCaller && assigneeId === "" && record.assigneeId ? { assigneeId: null } : {})
    });
  }

  return <section className="panel intake-assistant" aria-labelledby="intake-assistant-title">
    <div className="panel-heading">
      <div>
        <span className="eyebrow">{text("Chờ duyệt", "Awaiting review")}</span>
        <h2 id="intake-assistant-title">{text("Hồ sơ AI đã chuẩn bị", "Prepared by the assistant")}</h2>
      </div>
      <span className="ai-label"><Sparkles size={14} aria-hidden="true" /> AI</span>
    </div>
    <form onSubmit={approve} className="intake-assistant-form">
      <label className="field intake-assistant-wide"><span>{text("Tiêu đề", "Title")}</span>
        <input value={title} maxLength={160} onChange={event => setTitle(event.target.value)} />
      </label>
      {renaming ? <p className="intake-assistant-note intake-assistant-wide" role="note">
        {text(`Duyệt sẽ đổi tiêu đề. Tiêu đề hiện tại: "${record.title}".`, `Approving renames the case. Current title: "${record.title}".`)}{" "}
        <button type="button" className="text-link" onClick={() => setTitle(record.title)}>{text("Giữ tiêu đề hiện tại", "Keep the current title")}</button>
      </p> : null}
      {suggestion.propertyCode && suggestion.unitCode ? <p className="intake-assistant-note intake-assistant-wide">
        {text("Vị trí được nhắc đến", "Mentioned location")}: {suggestion.propertyCode} · {suggestion.unitCode}.
        {" "}{text("Kiểm tra với vị trí trên hồ sơ trước khi duyệt.", "Check against the case location before approving.")}
      </p> : null}
      <label className="field"><span>{text("Dịch vụ tiếp nhận", "Service")}</span>
        <select value={serviceKey} required onChange={event => { setServiceKey(event.target.value); setAssigneeId(null); }}>
          <option value="">{text("Chọn dịch vụ", "Choose a service")}</option>
          {selectable.map(item => <option key={item.key} value={item.key}>{item.name} · {item.team}</option>)}
        </select>
      </label>
      <label className="field"><span>{text("Mức ưu tiên đề xuất", "Proposed priority")}</span>
        <select value={priority} onChange={event => setPriority(event.target.value as Priority)}>
          {(Object.keys(PRIORITY_LABELS) as Priority[]).map(value => <option key={value} value={value}>{text(...PRIORITY_LABELS[value])}</option>)}
        </select>
      </label>
      <label className="field"><span>{text("Giao cho", "Assign to")}</span>
        <select value={assignee?.id || ""} disabled={awaitingCaller || !service} onChange={event => setAssigneeId(event.target.value)}>
          <option value="">{text("Chưa giao", "Leave unassigned")}</option>
          {candidates.map(agent => <option key={agent.id} value={agent.id}>{agent.name}{agent.id === recommended ? text(" (đề xuất)", " (suggested)") : ""}</option>)}
        </select>
      </label>
      {lowering && <label className="field intake-assistant-wide"><span>{text("Lý do hạ mức ưu tiên", "Why lower the priority?")}</span>
        <input value={reason} minLength={5} maxLength={500} required onChange={event => setReason(event.target.value)} />
      </label>}
      {suggestion.needsServiceChoice && !serviceKey && <p className="intake-assistant-flag intake-assistant-wide" role="note">
        {localName && modelName && localName !== modelName
          ? text(`Hai cách phân loại không khớp: hồ sơ đang ở "${localName}", AI đề xuất "${modelName}". Hãy chọn.`, `The two opinions differ: the case is in "${localName}", the assistant proposes "${modelName}". Please choose.`)
          : text("Chưa đủ chắc chắn để chọn dịch vụ. Hãy chọn.", "Not sure enough to pick a service. Please choose.")}
      </p>}
      {awaitingCaller && <p className="intake-assistant-flag intake-assistant-wide" role="note">{text("Cần xác minh người gửi qua mã QR trước khi giao việc.", "Verify the QR sender before assigning.")}</p>}
      {suggestion.priorityDisagreement && <p className="intake-assistant-flag intake-assistant-wide" role="note">
        {text("Luật và mô hình đề xuất mức ưu tiên khác nhau. Hệ thống giữ mức cao hơn; hãy kiểm tra trước khi duyệt.",
          "The rules and model disagree on priority. The higher priority is kept; check it before approving.")}
      </p>}
      <dl className="intake-assistant-facts intake-assistant-wide">
        <div><dt>{text("Lý do ưu tiên", "Why this priority")}</dt><dd>{suggestion.priorityReasons.join(" · ")}</dd></div>
        {suggestion.assetCode ? <div><dt>{text("Thiết bị có thể liên quan", "Likely asset")}</dt><dd>{suggestion.assetCode}</dd></div> : null}
        {suggestion.questions.length ? <div><dt>{text("Nên hỏi thêm", "Worth asking")}</dt><dd>
          <ul>{suggestion.questions.map(question => <li key={question}>{question}</li>)}</ul>
          <button type="button" className="text-link" onClick={() => onAsk(suggestion.questions.join("\n"))}>{text("Đưa vào ô phản hồi", "Copy into the reply box")}</button>
        </dd></div> : null}
      </dl>
      <div className="intake-assistant-actions intake-assistant-wide">
        <p>{service
          ? text(`Duyệt sẽ chuyển hồ sơ cho "${service.name}", đặt mức "${priorityName}"${assignee ? ` và giao cho ${assignee.name}` : ", chưa giao người"}.`,
            `Approving routes the case to "${service.name}", sets "${priorityName}"${assignee ? ` and assigns ${assignee.name}` : " without an assignee"}.`)
          : text("Chọn dịch vụ để duyệt.", "Choose a service to approve.")}</p>
        <button type="submit" className="button button-primary" disabled={saving || !service}>
          <CheckCircle2 size={16} aria-hidden="true" />{text("Duyệt phân luồng", "Approve routing")}
        </button>
      </div>
    </form>
  </section>;
}
