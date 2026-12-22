import { CaseProgress } from "../components/CaseProgress";
import { AssigneeSelect } from "../components/AssigneeSelect";
import { LoadingButton } from "../components/forms/LoadingButton";
import { useEffect, useRef, useState } from "react";
import { useToast } from "../components/Toast";
import { useMediaQuery } from "../hooks/useMediaQuery";
import {
  ArrowLeft,
  BrainCircuit,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Download,
  Trash2,
  MessageSquareText,
  Paperclip,
  Send,
  Sparkles,
  Star,
  RotateCcw,
  UserRound,
  UsersRound
} from "lucide-react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api, apiBlob } from "../api";
import { useAuth } from "../auth";
import { CaseMergeButton } from "../components/CaseMergeButton";
import {
  ErrorState,
  FileUploadArea,
  formatDate,
  formatRelative,
  LoadingState,
  PriorityBadge,
  RiskBadge,
  StatusBadge
} from "../components/ui";
import { useApiData } from "../hooks/useApiData";
import { AssignmentSuggestions } from "../components/AssignmentSuggestions";
import { RecommendationPanel } from "../components/RecommendationPanel";
import { useLocale } from "../i18n";
import { timelineLabel } from "../utils/labels";
import type { Attachment, CaseRecord, CaseStatus, ServiceDefinition, User } from "../types";
import { ReadMore } from "../components/ReadMore";
import { useConfirmation } from "../components/ConfirmationProvider";

const statusOptions: Array<{ value: CaseStatus; vi: string; en: string }> = [
  { value: "new", vi: "Mới", en: "New" },
  { value: "triaged", vi: "Đã phân loại", en: "Triaged" },
  { value: "in_progress", vi: "Đang xử lý", en: "In progress" },
  { value: "waiting", vi: "Đang chờ", en: "Waiting" },
  { value: "resolved", vi: "Đã giải quyết", en: "Resolved" },
  { value: "closed", vi: "Đã đóng", en: "Closed" }
];
const transitions: Record<CaseStatus, CaseStatus[]> = {
  new: ["triaged"],
  triaged: ["in_progress", "waiting"],
  in_progress: ["waiting", "resolved"],
  waiting: ["in_progress", "resolved"],
  resolved: ["closed", "in_progress"],
  closed: ["in_progress"]
};

const channelLabels: Record<string, { vi: string; en: string }> = {
  portal: { vi: "Cổng trực tuyến", en: "Portal" },
  phone: { vi: "Điện thoại", en: "Phone" },
  email: { vi: "Email", en: "Email" },
  walk_in: { vi: "Tiếp nhận trực tiếp", en: "Walk-in" },
  api: { vi: "Hệ thống tích hợp", en: "Integrated system" },
  qr: { vi: "Mã QR căn hộ", en: "Unit QR code" }
};

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

import { RelatedIncidentPanel } from "../components/RelatedIncidentPanel";
import { IntakeVerificationPanel } from "../components/IntakeVerificationPanel";
import { AiHiddenNotice } from "../components/AiHiddenNotice";
import { ReplyDraftButton } from "../components/ReplyDraftButton";
import { IntakeAssistantPanel } from "../components/IntakeAssistantPanel";
import { AiConfidence } from "../components/AiConfidence";

/** Remounts per case, so a reply, note or file prepared for one case never carries over to another. */
export function CaseDetailPage() {
  const { id } = useParams();
  return <CaseDetail key={id} />;
}

function CaseDetail() {
  const { id } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const { locale, text } = useLocale();
  const confirm = useConfirmation();
  const { data, loading, error, reload, setData } = useApiData<{ case: CaseRecord; requesterPhone?: string }>(`/cases/${id}`);
  const {
    data: attachmentData,
    error: attachmentLoadError,
    reload: reloadAttachments
  } = useApiData<{ attachments: Attachment[] }>(`/cases/${id}/attachments`);
  const [agents, setAgents] = useState<User[]>([]);
  const [services, setServices] = useState<ServiceDefinition[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [comment, setComment] = useState("");
  // Read by the reply-draft button when its answer arrives, after renders it did not see.
  const commentRef = useRef(comment);
  commentRef.current = comment;
  const commentKey = useRef({ draft: "", key: "" });
  const [internal, setInternal] = useState(false);
  const [attachmentInternal, setAttachmentInternal] = useState(true);
  const [resolutionNote, setResolutionNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState("");
  const [actionError, setActionError] = useState("");
  // A change that needs a written reason waits here until the reason is given.
  const [needsReason, setNeedsReason] = useState<{ field: "waitingReason" | "priorityReason" | "closureNote"; payload: Record<string, unknown>; label: string } | null>(null);
  const [reason, setReason] = useState("");
  const [satisfactionComment, setSatisfactionComment] = useState("");
  const canOperate = user?.role !== "requester";
  const toast = useToast();
  // On phones the request text comes before the routing controls.
  const narrow = useMediaQuery("(max-width: 760px)");
  const aiPending = ["queued", "running"].includes(data?.case.ai.processingStatus || "");
  const [aiPolls, setAiPolls] = useState(0);
  // Triage runs in the background after creation: refresh a few times until it finishes (about 15 s).
  useEffect(() => {
    if (!aiPending || aiPolls >= 6) return;
    const timer = window.setTimeout(() => { setAiPolls(count => count + 1); void reload(); }, 2500);
    return () => window.clearTimeout(timer);
  }, [aiPending, aiPolls, reload]);
  useEffect(() => { setAiPolls(0); }, [id]);

  useEffect(() => {
    if (!canOperate) return;
    // Load each list on its own so one failing request does not empty the other dropdown.
    api<{ users: User[] }>("/users?role=agent")
      .then(response => setAgents(response.users.filter((item) => item.role === "agent")))
      .catch(() => setAgents([]));
    api<{ services: ServiceDefinition[] }>("/services")
      .then(response => setServices(response.services))
      .catch(() => setServices([]));
  }, [canOperate]);

  if (loading && !data) return <LoadingState label={text("Đang tải hồ sơ", "Loading request")} />;
  if ((error && !data) || !data) return <ErrorState message={error || text("Không tìm thấy hồ sơ.", "Request not found.")} onRetry={reload} />;

  const record = data.case;
  const aiReviewPending = !record.ai.reviewStatus || record.ai.reviewStatus === "pending";
  // User study, manual condition: no AI panels; the server already withholds the values.
  const aiHidden = Boolean(user?.aiSuggestionsHidden);
  const uploadWarning = (location.state as { uploadWarning?: string } | null)?.uploadWarning;

  async function updateCase(payload: Record<string, unknown>) {
    if (saving) return;
    if (payload.status === "resolved") {
      if (resolutionNote.trim().length < 10) { setActionError(text("Nhập kết quả xử lý ít nhất 10 ký tự.", "Enter a resolution of at least 10 characters.")); return; }
      payload = { ...payload, resolutionNote: resolutionNote.trim() };
    }
    setSaving(true);
    setActionError("");
    try {
      const response = await api<{ case: CaseRecord }>(`/cases/${record._id}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      setData(response);
      setNeedsReason(null);
      setReason("");
      toast.success(text("Đã lưu thay đổi.", "Changes saved."));
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : text("Không thể cập nhật hồ sơ.", "We could not update this request."));
    } finally {
      setSaving(false);
    }
  }

  function askReason(field: "waitingReason" | "priorityReason" | "closureNote", payload: Record<string, unknown>, label: string) {
    setActionError("");
    setReason("");
    setNeedsReason({ field, payload, label });
  }

  function changeStatus(status: string) {
    if (status === "waiting") askReason("waitingReason", { status }, text("Đang chờ điều gì? Người gửi sẽ thấy, đồng hồ SLA tạm dừng.", "What are you waiting for? The requester sees this and the SLA clock pauses."));
    else if (status === "closed") askReason("closureNote", { status }, text("Ghi chú đóng thay người yêu cầu", "Why are you closing on the requester's behalf?"));
    else { setNeedsReason(null); void updateCase({ status }); }
  }

  function changePriority(priority: string) {
    const order = ["low", "normal", "high", "urgent"];
    if (order.indexOf(priority) < order.indexOf(record.priority)) askReason("priorityReason", { priority }, text("Lý do hạ mức ưu tiên", "Why lower the priority?"));
    else { setNeedsReason(null); void updateCase({ priority }); }
  }

  async function addComment(event: React.FormEvent) {
    event.preventDefault();
    if (saving || !comment.trim()) return;
    setSaving(true);
    setActionError("");
    try {
      // Same key while the draft is unchanged, so a retry after a dropped connection is not posted twice.
      const draft = `${internal ? "internal" : "public"}:${comment}`;
      if (commentKey.current.draft !== draft) commentKey.current = { draft, key: crypto.randomUUID().replaceAll("-", "") };
      const response = await api<{ case: CaseRecord }>(`/cases/${record._id}/comments`, {
        method: "POST",
        headers: { "Idempotency-Key": commentKey.current.key },
        body: JSON.stringify({ body: comment, internal })
      });
      commentKey.current = { draft: "", key: "" };
      setData(response);
      setComment("");
      toast.success(internal ? text("Đã lưu ghi chú nội bộ.", "Internal note saved.") : text("Đã gửi phản hồi.", "Reply sent."));
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : text("Không thể gửi phản hồi.", "We could not send your reply."));
    } finally {
      setSaving(false);
    }
  }

  async function requesterAction(action: "close" | "reopen" | "satisfaction", payload?: Record<string, unknown>) {
    if (saving) return;
    // Only closing asks first: it ends the request; reopening and rating are easy to follow up on.
    if (action === "close" && !await confirm({ title: text("Đóng hồ sơ?", "Close this case?"), message: text("Xác nhận vấn đề đã được xử lý xong. Nếu lỗi quay lại, bạn có thể mở lại trong 14 ngày.", "Confirm the issue is fixed. If it comes back, you can reopen within 14 days.") })) return;
    setSaving(true);
    setActionError("");
    try {
      const response = await api<{ case: CaseRecord }>(`/cases/${record._id}/${action}`, {
        method: "POST",
        ...(payload ? { body: JSON.stringify(payload) } : {})
      });
      setData(response);
      toast.success(action === "close" ? text("Đã đóng hồ sơ.", "Case closed.") : action === "reopen" ? text("Đã mở lại hồ sơ.", "Case reopened.") : text("Cảm ơn bạn đã đánh giá.", "Thank you for your rating."));
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : text("Không thể cập nhật hồ sơ.", "We could not update this request."));
    } finally {
      setSaving(false);
    }
  }

  async function uploadAttachments(): Promise<boolean> {
    if (!files.length) return false;
    let succeeded = false;
    setUploading(true);
    setAttachmentError("");
    try {
      const failed: File[] = [];
      let cause = "";
      for (const file of files) {
        try {
          await api(`/cases/${record._id}/attachments`, {
            method: "POST",
            headers: {
              "Content-Type": "application/octet-stream",
              "X-Filename": encodeURIComponent(file.name),
              "X-Internal": String(canOperate && attachmentInternal)
            },
            body: file
          });
        } catch (uploadError) {
          failed.push(file);
          if (uploadError instanceof Error) cause = uploadError.message;
        }
      }
      setFiles(failed);
      await Promise.all([reloadAttachments(), reload()]);
      succeeded = !failed.length;
      if (failed.length) {
        setAttachmentError(
          text(
            `Không thể tải lên: ${failed.map(file => file.name).join(", ")}. ${cause}`.trim(),
            `Unable to upload: ${failed.map(file => file.name).join(", ")}. ${cause}`.trim()
          )
        );
      }
    } catch (requestError) {
      setAttachmentError(
        requestError instanceof Error
          ? requestError.message
          : text("Không thể làm mới danh sách tệp.", "Unable to refresh the file list.")
      );
    } finally {
      setUploading(false);
    }
    return succeeded;
  }

  async function downloadAttachment(attachment: Attachment) {
    setAttachmentError("");
    try {
      const blob = await apiBlob(`/attachments/${attachment._id}/download`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = attachment.originalName;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (requestError) {
      setAttachmentError(
        requestError instanceof Error
          ? requestError.message
          : text("Không thể tải tệp.", "Unable to download the file.")
      );
    }
  }

  const nextStatuses = statusOptions.filter((option) => option.value !== record.status && transitions[record.status].includes(option.value));
  // Explain why the status list is short instead of silently hiding the next steps.
  // The API lets an agent change only cases that are unassigned or assigned to them, and take only unassigned ones.
  const isAgent = user?.role === "agent";
  const lockedForAgent = isAgent && Boolean(record.assigneeId) && record.assigneeId !== user?.id;
  const statusHint = lockedForAgent ? text(`Hồ sơ do ${record.assigneeName} phụ trách. Chỉ người phụ trách hoặc quản lý được thay đổi.`, `${record.assigneeName} owns this case. Only the owner or a manager can change it.`)
    : record.status === "resolved" ? text("Cư dân xác nhận đóng hồ sơ. Không có phản hồi thì hồ sơ tự đóng sau 3 ngày.", "The resident confirms closing. Without a reply, the case closes after 3 days.")
    : !nextStatuses.length ? ""
    : aiReviewPending ? text("Bấm \"Xác nhận phân luồng\" để giao việc và mở các trạng thái tiếp theo.", "Confirm routing to assign and unlock the next statuses.")
      : !record.assigneeId && nextStatuses.some(option => ["in_progress", "resolved"].includes(option.value))
        ? text("Chọn người xử lý để chuyển sang Đang xử lý.", "Choose an assignee to move to In progress.") : "";
  const actionBar = canOperate && !record.mergedIntoId ? (
        <section className="action-bar" id="case-routing" tabIndex={-1}>
          {["in_progress", "waiting"].includes(record.status) && <label>
            <span>{text("Kết quả xử lý", "Resolution")}</span>
            <input value={resolutionNote} maxLength={2000} onChange={event => setResolutionNote(event.target.value)} />
          </label>}
          <label>
            <span>{text("Trạng thái", "Status")}</span>
            <select
              value={record.status}
              aria-label={text("Trạng thái", "Status")}
              onChange={(event) => changeStatus(event.target.value)}
              disabled={saving || lockedForAgent}
            >
              {statusOptions.filter((option) => option.value === record.status || (!(option.value === "closed" && user?.role === "agent") && !aiReviewPending && transitions[record.status].includes(option.value) && (!["in_progress", "resolved"].includes(option.value) || Boolean(record.assigneeId)))).map((option) => (
                <option key={option.value} value={option.value}>
                  {option[locale]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>{text("Mức ưu tiên", "Priority")}</span>
            <select
              value={record.priority}
              aria-label={text("Mức ưu tiên", "Priority")}
              onChange={(event) => changePriority(event.target.value)}
              disabled={saving || lockedForAgent}
            >
              {([["low", "Thấp", "Low"], ["normal", "Bình thường", "Normal"], ["high", "Cao", "High"], ["urgent", "Khẩn cấp", "Urgent"]] as const).filter(([value]) => !(isAgent && record.priority === "urgent") || value === "urgent").map(([value, vi, en]) => (
                <option key={value} value={value}>{text(vi, en)}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{text("Dịch vụ", "Service")}</span>
            <select
              value={record.serviceKey}
              aria-label={text("Dịch vụ", "Service")}
              onChange={(event) => updateCase({ serviceKey: event.target.value })}
              disabled={saving || lockedForAgent}
            >
              {services.filter(service => !isAgent || service.team === user?.team || service.key === record.serviceKey).map((service) => (
                <option key={service.key} value={service.key}>
                  {service.name} · {service.team}
                </option>
              ))}
            </select>
          </label>
          <AssigneeSelect
            label={text("Người xử lý", "Assignee")}
            value={record.assigneeId || ""}
            unassignedLabel={text("Chưa phân công", "Unassigned")}
            searchLabel={text("Tìm theo tên", "Search names")}
            noMatchLabel={text("Không có ai khớp", "No one matches")}
            disabled={saving || aiReviewPending || (isAgent && Boolean(record.assigneeId))}
            onChange={(assigneeId) => updateCase({ assigneeId })}
            options={agents
              .filter((agent) => isAgent ? agent.id === user?.id || agent.id === record.assigneeId : !record.team || agent.team === record.team || agent.id === record.assigneeId)
              .map((agent) => ({ id: agent.id, name: agent.name, detail: agent.team, color: agent.avatarColor }))}
          />
          <span className="action-spacer" />
          {aiReviewPending ? (
            <button
              type="button"
              className="button button-secondary button-small"
              onClick={() => updateCase({ confirmAi: true })}
              disabled={saving}
            >
              <CheckCircle2 size={16} />
              {text("Xác nhận phân luồng", "Confirm routing")}
            </button>
          ) : null}
          {saving ? <span className="saving-label"><span className="spinner" /> {text("Đang lưu", "Saving")}</span> : null}
          {/* Below the whole bar, so the controls stay on one row. */}
          {statusHint ? <p className="action-hint" role="note">{statusHint}</p> : null}
          {needsReason ? <form className="reason-row" onSubmit={event => {
            event.preventDefault();
            if (reason.trim().length >= 5) void updateCase({ ...needsReason.payload, [needsReason.field]: reason.trim() });
          }}>
            <label className="field"><span>{needsReason.label}</span>
              <input autoFocus value={reason} minLength={5} maxLength={500} required onChange={event => setReason(event.target.value)} />
            </label>
            <button type="submit" className="button button-primary button-small" disabled={saving || reason.trim().length < 5}>{text("Lưu thay đổi", "Save change")}</button>
            <button type="button" className="button button-secondary button-small" onClick={() => setNeedsReason(null)}>{text("Hủy", "Cancel")}</button>
          </form> : null}
        </section>
  ) : null;

  return (
    <div className="page-stack">
      <div className="detail-header">
        <div>
          <Link to="/cases" className="back-link">
            <ArrowLeft size={17} />
            {user?.role === "requester" ? text("Quay lại yêu cầu của tôi", "Back to my requests") : text("Quay lại hàng đợi", "Back to queue")}
          </Link>
          <div className="detail-title-row">
            <span className="case-code">{record.code}</span>
            <StatusBadge status={record.status} />
          </div>
          <h1>{record.title}</h1>
          <p>
            {text("Tạo bởi", "Created by")} {record.requesterName} · {formatDate(record.createdAt)}
          </p>
        </div>
        {canOperate ? <div className="detail-header-actions">
          {user && ["manager", "org_admin", "platform_admin"].includes(user.role) && !record.mergedIntoId && !["resolved", "closed"].includes(record.status) && <CaseMergeButton caseId={record._id} onMerged={reload} />}
          <PriorityBadge priority={record.priority} />
          {!aiHidden ? <RiskBadge score={record.ai.riskScore} /> : null}
        </div> : null}
      </div>

      {record.mergedIntoId && <p role="status" className="analysis-review-note">{text("Hồ sơ này đã được gộp. ", "This case has been merged. ")}<Link to={`/cases/${record.mergedIntoId}`}>{text("Mở hồ sơ chính", "Open primary case")}</Link></p>}
      {record.mergedCases?.length ? <section className="panel"><div className="panel-heading"><h2>{text("Hồ sơ đã gộp", "Merged cases")}</h2></div><ul>{record.mergedCases.map(item => <li key={item._id}><Link to={`/cases/${item._id}`}>{item.code} · {item.title}</Link></li>)}</ul></section> : null}

      {!narrow ? actionBar : null}

      {actionError ? <ErrorState message={actionError} /> : null}
      {uploadWarning ? <ErrorState message={uploadWarning} /> : null}
      {(location.state as { created?: boolean } | null)?.created ? <div role="status" className="analysis-review-note">{text("Đã tiếp nhận hồ sơ. Bạn có thể theo dõi tiến độ và bổ sung thông tin tại đây.", "Request received. Track progress and add information here.")}</div> : null}

      {canOperate && record.intakeVerification ?
        <IntakeVerificationPanel caseId={record._id} unitCode={record.unitCode} intake={record.intakeVerification} onChanged={reload} /> : null}
      {aiHidden && canOperate ? <AiHiddenNotice /> : null}
      {!aiHidden && data?.case.propertyCode && !record.mergedIntoId && !["resolved", "closed"].includes(record.status) && ["manager", "org_admin", "platform_admin"].includes(user?.role || "") ?
        <RelatedIncidentPanel id={data.case._id} code={data.case.code} title={data.case.title} /> : null}
      <CaseProgress record={record} />

      {canOperate && !aiHidden && aiReviewPending && !record.mergedIntoId && user &&
        <IntakeAssistantPanel key={record._id} record={record} services={services} agents={agents} viewer={user} saving={saving}
          onApprove={updateCase}
          onAsk={message => {
            setComment(message); setInternal(false);
            const target = document.getElementById("case-conversation"); target?.scrollIntoView({ block: "center" }); target?.focus({ preventScroll: true });
          }} />}

      <div className="case-detail-grid">
        <div className="case-main-column">
          <section className="panel case-description">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Nội dung", "Request")}</span>
                <h2>{text("Mô tả yêu cầu", "Request details")}</h2>
              </div>
              <span className="channel-label">{channelLabels[record.channel]?.[locale] || record.channel.replace("_", " ")}</span>
            </div>
            <ReadMore text={record.description} limit={360} className="case-description-copy" />
            {record.propertyCode ? <dl className="case-custom-fields"><div><dt>{text("Mã cơ sở", "Property code")}</dt><dd>{record.propertyCode}</dd></div>{record.unitCode ? <div><dt>{text("Mã căn", "Unit code")}</dt><dd>{record.unitCode}</dd></div> : null}{record.assetCode ? <div><dt>{text("Thiết bị", "Asset")}</dt><dd>{record.assetCode}</dd></div> : null}</dl> : null}
            {data?.requesterPhone ? <dl className="case-custom-fields"><div><dt>{text("Điện thoại người báo", "Reporter's phone")}</dt><dd><a className="text-link" href={`tel:${data.requesterPhone.replace(/[^+\d]/g, "")}`}>{data.requesterPhone}</a></dd></div></dl> : null}
            {Object.keys(record.customFields || {}).length ? <dl className="case-custom-fields">{Object.entries(record.customFields || {}).map(([field, value]) => <div key={field}><dt>{field}</dt><dd>{value}</dd></div>)}</dl> : null}
          </section>
          {narrow ? actionBar : null}
          {canOperate && !aiHidden && <RecommendationPanel key={record._id} caseId={record._id}
            onAction={action => { const target = document.getElementById(["assign", "review_routing", "review_sla"].includes(action) ? "case-routing" : "case-conversation"); target?.scrollIntoView({ block: "center" }); target?.focus(); }}
            onDraft={value => { setComment(value.replace(/\s*\[S\d+\]/g, "").trim()); setInternal(false); }} />}

          {!canOperate && !record.mergedIntoId && ["resolved", "closed"].includes(record.status) ? (
            <section className="panel requester-resolution-panel">
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">{text("Hoàn tất yêu cầu", "Request completion")}</span>
                  <h2>{text("Kết quả xử lý", "Resolution outcome")}</h2>
                </div>
                <CheckCircle2 size={19} className="muted-icon" />
              </div>
              <p>{text("Xác nhận khi vấn đề đã được xử lý, hoặc mở lại để nhân viên tiếp tục hỗ trợ.", "Confirm when the issue is resolved, or reopen it for further support.")}</p>
              {record.status === "resolved" ? (
                <div className="button-row">
                  <button type="button" className="button button-primary button-small" onClick={() => requesterAction("close")} disabled={saving}>
                    <CheckCircle2 size={16} />{text("Xác nhận đóng", "Confirm close")}
                  </button>
                  <button type="button" className="button button-secondary button-small" onClick={() => requesterAction("reopen")} disabled={saving}>
                    <RotateCcw size={16} />{text("Yêu cầu mở lại", "Reopen request")}
                  </button>
                </div>
              ) : (
                <div className="button-row">
                  <button type="button" className="button button-secondary button-small" onClick={() => requesterAction("reopen")} disabled={saving}>
                    <RotateCcw size={16} />{text("Mở lại yêu cầu", "Reopen request")}
                  </button>
                </div>
              )}
              <div className="satisfaction-form">
                <strong>{text("Mức độ hài lòng", "Satisfaction")}</strong>
                <div className="rating-buttons" aria-label={text("Đánh giá mức độ hài lòng", "Rate your satisfaction")}>
                  {[1, 2, 3, 4, 5].map((rating) => (
                    <button key={rating} type="button" aria-pressed={record.satisfaction === rating} className={`icon-button ${record.satisfaction && record.satisfaction >= rating ? "is-rated" : ""} ${record.satisfaction === rating ? "is-selected" : ""}`} onClick={() => requesterAction("satisfaction", { rating, comment: satisfactionComment })} disabled={saving} title={`${rating}/5`} aria-label={`${rating}/5`}>
                      <Star size={18} fill={record.satisfaction && record.satisfaction >= rating ? "currentColor" : "none"} />
                    </button>
                  ))}
                </div>
                <textarea aria-label={text("Nhận xét đánh giá", "Rating feedback")} value={satisfactionComment} onChange={(event) => setSatisfactionComment(event.target.value)} rows={2} maxLength={1000} placeholder={text("Nhận xét thêm (không bắt buộc)", "Optional feedback")} />
                {record.satisfaction ? <small>{text(`Bạn đã đánh giá ${record.satisfaction}/5. Có thể chọn lại để cập nhật.`, `You rated this ${record.satisfaction}/5. Select another rating to update.`)}</small> : null}
              </div>
            </section>
          ) : null}

          {user?.role !== "requester" && record.satisfaction ? (
            <section className="panel" aria-label={text("Đánh giá từ người thuê", "Resident satisfaction")}>
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">{text("Phản hồi cư dân", "Resident feedback")}</span>
                  <h2>{text("Đánh giá kết quả xử lý", "Resolution rating")}</h2>
                </div>
                <Star size={19} fill="currentColor" aria-hidden="true" />
              </div>
              <div className="case-description-copy">
                <p>
                  <strong>{record.satisfaction}/5</strong>
                  {record.satisfactionAt ? ` · ${new Date(record.satisfactionAt).toLocaleString(locale === "vi" ? "vi-VN" : "en-US")}` : ""}
                </p>
                <p>{record.satisfactionComment || text("Người thuê không để lại nhận xét thêm.", "No additional comment provided.")}</p>
              </div>
            </section>
          ) : null}

          {record.cycles?.length ? <section className="panel">
            <div className="panel-heading"><h2>{text("Lịch sử các lần xử lý", "Previous resolution cycles")}</h2></div>
            {record.cycles.map(cycle => <details key={cycle.cycleNumber} className="analysis-content">
              <summary>{text("Lần", "Cycle")} {cycle.cycleNumber} · {cycle.breached ? text("Trễ SLA", "SLA breached") : text("Đúng SLA", "Within SLA")}</summary>
              <p>{text("Giải quyết", "Resolved")}: {cycle.resolvedAt ? new Date(cycle.resolvedAt).toLocaleString(locale === "vi" ? "vi-VN" : "en-US") : "—"}</p>
              {cycle.satisfaction ? <p>{text("Đánh giá", "Rating")}: {cycle.satisfaction}/5 · {cycle.satisfactionComment}</p> : null}
            </details>)}
          </section> : null}
          <section className="panel attachment-panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Tài liệu", "Files")}</span>
                <h2>{text("Tệp đính kèm", "Attachments")}</h2>
              </div>
              <Paperclip size={19} className="muted-icon" />
            </div>
            {attachmentData?.attachments.length ? (
              <div className="attachment-list">
                {attachmentData.attachments.map((attachment) => (
                  <article key={attachment._id}>
                    <span className="attachment-file-icon"><Paperclip size={16} /></span>
                    <div>
                      <strong>{attachment.originalName}</strong>
                      {attachment.internal && <span>{text("Nội bộ", "Internal")}</span>}
                      <span>
                        {formatFileSize(attachment.size)} · {attachment.uploaderName} · {formatRelative(attachment.createdAt)}
                      </span>
                    </div>
                    <span className="attachment-actions"><button
                      type="button"
                      className="icon-button"
                      onClick={() => downloadAttachment(attachment)}
                      title={text("Tải tệp", "Download file")}
                      aria-label={`${text("Tải tệp", "Download file")}: ${attachment.originalName}`}
                    >
                      <Download size={17} />
                    </button>
                    {(attachment.uploaderId === user?.id || (user?.role === "manager" && !user.studyCode)) && <button type="button" className="icon-button" disabled={saving || uploading} title={text("Xóa tệp", "Delete file")} aria-label={`${text("Xóa tệp", "Delete file")}: ${attachment.originalName}`} onClick={async () => {
                      if (!await confirm({ title: text("Xóa vĩnh viễn tệp đính kèm?", "Permanently delete attachment?"), message: attachment.originalName })) return;
                      setSaving(true); setAttachmentError("");
                      try { await api(`/attachments/${attachment._id}`, { method: "DELETE", body: JSON.stringify({ reason: "uploaded_by_mistake" }) }); reloadAttachments(); reload(); }
                      catch (error) { setAttachmentError(error instanceof Error ? error.message : text("Không thể xóa tệp.", "Unable to delete file.")); reloadAttachments(); }
                      finally { setSaving(false); }
                    }}><Trash2 size={17} /></button>}</span>
                  </article>
                ))}
              </div>
            ) : (
              <div className="inline-empty">{text("Chưa có tệp đính kèm.", "No files have been attached.")}</div>
            )}
            <div className="attachment-upload">
              {canOperate && <label className="checkbox-field"><input type="checkbox" checked={attachmentInternal} onChange={event => setAttachmentInternal(event.target.checked)} />{text("Tệp nội bộ, không hiển thị cho người gửi phản ánh", "Internal file, hidden from the requester")}</label>}
              <FileUploadArea
                files={files}
                onFilesChange={setFiles}
                label={text("Thêm tài liệu", "Add files")}
                helperText={text(
                  "PDF, DOCX, XLSX, PNG hoặc JPG · tối đa 4 MB mỗi tệp, ảnh lớn được tự thu nhỏ",
                  "PDF, DOCX, XLSX, PNG or JPG · up to 4 MB per file, large photos are resized"
                )}
                selectLabel={text("Chọn tệp", "Choose files")}
                removeLabel={text("Bỏ tệp đang chờ", "Remove pending file")}
              />
              <LoadingButton
                onRun={uploadAttachments}
                disabled={!files.length || uploading || record.status === "closed"}
                busyLabel={text("Đang tải lên", "Uploading")}
                doneLabel={text("Đã tải lên", "Uploaded")}
              >
                <Paperclip size={16} aria-hidden="true" />
                {text("Tải tệp lên", "Upload files")}
              </LoadingButton>
            </div>
            {attachmentLoadError || attachmentError ? (
              <div className="form-error" role="alert">{attachmentError || attachmentLoadError}</div>
            ) : null}
          </section>

          <section className="panel" id="case-conversation" tabIndex={-1}>
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Trao đổi", "Conversation")}</span>
                <h2>{text("Phản hồi và ghi chú", "Replies and notes")}</h2>
              </div>
              <MessageSquareText size={19} className="muted-icon" />
            </div>
            <div className="comment-list">
              {record.comments?.map((item) => (
                <article className={`comment ${item.internal ? "comment-internal" : ""}`} key={item._id}>
                  <div>
                    <strong>{item.authorName}</strong>
                    {item.internal ? <span>{text("Ghi chú nội bộ", "Internal note")}</span> : null}
                    <time>{formatRelative(item.createdAt)}</time>
                  </div>
                  <p>{item.body}</p>
                </article>
              ))}
              {!record.comments?.length ? (
                <div className="inline-empty">{text("Chưa có phản hồi trong hồ sơ này.", "There are no replies yet.")}</div>
              ) : null}
            </div>
            {canOperate && !aiHidden && !record.mergedIntoId && !["resolved", "closed"].includes(record.status) ?
              <ReplyDraftButton key={record._id} caseId={record._id} disabled={saving} hasText={Boolean(comment.trim())} getText={() => commentRef.current}
                onDraft={value => { setComment(value); setInternal(false); }} /> : null}
            {record.status === "closed" ? <p className="inline-empty" role="note">{record.mergedIntoId ? text("Hồ sơ đã gộp. Trao đổi tiếp ở hồ sơ chính.", "This case was merged. Continue in the primary case.")
              : text("Hồ sơ đã đóng. Mở lại hồ sơ để tiếp tục trao đổi.", "This case is closed. Reopen it to continue the conversation.")}</p> :
            <form className="comment-form" onSubmit={addComment}>
              <textarea
                aria-label={text("Nội dung phản hồi", "Reply content")}
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder={text("Nhập phản hồi hoặc cập nhật tiến độ...", "Write a reply or share a progress update...")}
                rows={3}
              />
              <div>
                {canOperate ? (
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={internal}
                      onChange={(event) => setInternal(event.target.checked)}
                    />
                    <span>{text("Ghi chú nội bộ", "Internal note")}</span>
                  </label>
                ) : (
                  <span />
                )}
                <button className="button button-primary button-small" disabled={saving || !comment.trim()}>
                  <Send size={16} />
                  {text("Gửi", "Send")}
                </button>
              </div>
            </form>}
          </section>

          <section className="panel">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Dòng thời gian", "Timeline")}</span>
                <h2>{text("Lịch sử xử lý", "Request history")}</h2>
              </div>
              <Clock3 size={19} className="muted-icon" />
            </div>
            <ol className="timeline">
              {[...(record.events || [])]
                .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
                .map((event) => (
                  <li key={event._id || `${event.type}-${event.createdAt}`}>
                    <span className="timeline-marker">
                      {event.type === "resolved" ? <CheckCircle2 size={14} /> : <span />}
                    </span>
                    <div>
                      <strong>{timelineLabel(event, locale)}</strong>
                      <span>{event.actorName}</span>
                    </div>
                    <time>{formatDate(event.createdAt)}</time>
                  </li>
                ))}
            </ol>
          </section>
        </div>

        <aside className="case-side-column">
          {canOperate && !aiHidden && !["resolved", "closed"].includes(record.status) ? <AssignmentSuggestions caseId={record._id} revision={record.updatedAt} saving={saving}
            blockedReason={aiReviewPending ? text("Xác nhận phân luồng trước rồi mới giao việc.", "Confirm routing before assigning.") : undefined}
            canAssign={isAgent ? id => !record.assigneeId && id === user?.id : undefined} onAssign={(assigneeId) => updateCase({ assigneeId })} /> : null}
          {canOperate && !aiHidden && !["resolved", "closed"].includes(record.status) ? <section className="panel ai-insight-panel">
            {record.ai.routingMismatch && aiReviewPending && <p role="status">{text("Dịch vụ tiếp nhận khác nhóm AI gợi ý. Cần xác minh phân luồng.", "The selected service differs from the AI suggestion. Review routing.")}</p>}
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Tín hiệu hỗ trợ", "Service signals")}</span>
                <h2>{text("Phân tích AI", "AI analysis")}</h2>
                {["queued", "running"].includes(record.ai.processingStatus || "") ? <p role="status">{text("Đang chờ phân tích tự động", "Automated analysis pending")}</p> : null}
                <small>{text("Ước tính thử nghiệm · Nhân viên xác nhận", "Experimental estimate · Staff review required")}</small>
              </div>
              <span className="ai-label">
                <Sparkles size={14} /> AI
              </span>
            </div>
            <div className="risk-score-block">
              <div
                className="risk-ring"
                style={{ "--risk": `${record.ai.riskScore * 360}deg` } as React.CSSProperties}
              >
                <span>{Math.round(record.ai.riskScore * 100)}%</span>
              </div>
              <div>
                <strong>{text("Nguy cơ trễ SLA", "SLA breach risk")}</strong>
                <span>
                  {record.ai.riskScore >= 0.7
                    ? text("Cần can thiệp sớm", "Early action recommended")
                    : record.ai.riskScore >= 0.4
                      ? text("Cần tiếp tục theo dõi", "Keep monitoring")
                      : text("Đang trong giới hạn", "Within target")}
                </span>
              </div>
            </div>
            <div className="ai-summary">
              <BrainCircuit size={17} />
              <p>{record.ai.summary}</p>
            </div>
            <div className="factor-list">
              <strong>{text("Yếu tố ảnh hưởng", "Contributing factors")}</strong>
              {record.ai.riskFactors?.length ? (
                record.ai.riskFactors.map((factor) => (
                  <div key={factor}>
                    <span />
                    {factor}
                  </div>
                ))
              ) : (
                <small>{text("Chưa phát hiện yếu tố rủi ro đáng kể.", "No significant risk factors detected.")}</small>
              )}
            </div>
            <div className="confidence-row">
              <AiConfidence score={record.ai.confidence} label={text("Độ chắc chắn phân loại", "Classification confidence")} />
            </div>
            {record.ai.suggestedPriority ? (
              <div className="priority-suggestion" aria-label={text("Gợi ý mức ưu tiên", "Suggested priority")}>
                <div className="priority-suggestion-head">
                  <span>{text("Gợi ý ưu tiên", "Suggested priority")}</span>
                  <PriorityBadge priority={record.ai.suggestedPriority} />
                </div>
                {record.ai.priorityReasons?.length ? (
                  <ul>{record.ai.priorityReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
                ) : null}
                {canOperate && !lockedForAgent && record.status !== "closed" && record.ai.suggestedPriority !== record.priority && !(isAgent && record.priority === "urgent") ? (
                  <button type="button" className="text-link" disabled={saving}
                    onClick={() => void updateCase({ priority: record.ai.suggestedPriority })}>
                    {text("Áp dụng mức ưu tiên gợi ý", "Apply suggested priority")}
                  </button>
                ) : (
                  <small>{record.ai.suggestedPriority === record.priority
                    ? text("Trùng với mức ưu tiên hiện tại.", "Matches the current priority.")
                    : text("Chỉ người phụ trách hoặc quản lý được thay đổi mức ưu tiên.", "Only the owner or a manager can change priority.")}</small>
                )}
              </div>
            ) : null}
            <div className={`ai-review-row ai-review-${record.ai.reviewStatus || "pending"}`}>
              <CheckCircle2 size={15} />
              <div>
                <strong>
                  {aiReviewPending
                    ? text("Đang chờ xác nhận", "Awaiting review")
                    : record.ai.reviewStatus === "corrected"
                      ? text("Đã được điều chỉnh", "Corrected by staff")
                      : text("Đã được xác nhận", "Confirmed by staff")}
                </strong>
                <span>
                  {aiReviewPending
                    ? text("AI chỉ đưa ra đề xuất, chưa tự giao hồ sơ.", "AI has suggested a route but has not assigned the request.")
                    : record.ai.reviewedByName || text("Nhân viên xử lý", "Service staff")}
                </span>
              </div>
            </div>
          </section>

          : null}
          <section className="panel case-metadata">
            <div className="panel-heading">
              <div>
                <span className="eyebrow">{text("Thông tin xử lý", "Handling details")}</span>
                <h2>{text("Chi tiết hồ sơ", "Request information")}</h2>
              </div>
            </div>
            <dl>
              <div>
                <dt><UsersRound size={16} /> {text("Đơn vị", "Team")}</dt>
                <dd>{record.team}</dd>
              </div>
              <div>
                <dt><UserRound size={16} /> {text("Người xử lý", "Assignee")}</dt>
                <dd>{record.assigneeName || text("Chưa phân công", "Unassigned")}</dd>
              </div>
              <div>
                <dt><CalendarClock size={16} /> {text("Hạn xử lý", "Due date")}</dt>
                <dd>{formatDate(record.dueAt)}</dd>
              </div>
              <div>
                <dt><Clock3 size={16} /> {record.status === "waiting" ? text("Đồng hồ SLA", "SLA clock") : text("Thời hạn", "Deadline")}</dt>
                <dd className={!["waiting", "resolved", "closed"].includes(record.status) && new Date(record.dueAt).getTime() < Date.now() ? "overdue-text" : undefined}>
                  {record.status === "waiting" ? text("Tạm dừng, chờ bổ sung", "Paused, awaiting information") : ["resolved", "closed"].includes(record.status) ? text("Đã kết thúc xử lý", "Processing completed") : `${new Date(record.dueAt).getTime() < Date.now() ? text("Đã quá hạn: ", "Overdue: ") : ""}${formatRelative(record.dueAt)}`}
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
