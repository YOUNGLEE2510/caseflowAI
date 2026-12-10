import { useState } from "react";
import { Activity, Database, Download, RefreshCw, ShieldCheck } from "lucide-react";
import { api, apiBlob } from "../api";
import { useAuth } from "../auth";
import { useConfirmation } from "../components/ConfirmationProvider";
import { ErrorState, LoadingState, PageHeader, Pagination, formatDate } from "../components/ui";
import { useApiData } from "../hooks/useApiData";
import { useLocale } from "../i18n";
import { actionLabels } from "../utils/auditLabels";
import { EmergencyContactPanel } from "../components/EmergencyContactPanel";

interface SystemStatus {
  database: {
    engine: string;
    connected: boolean;
  };
  ai: {
    connected: boolean;
    warming?: boolean;
    classifier?: string;
    trainingSamples?: number;
    modelVersion?: string;
  };
  storage: {
    provider: string;
    bytes: number;
    files: number;
  };
  malwareScanner?: {
    mode: "disabled" | "clamav" | "cloudmersive";
  };
  llm?: {
    configured: boolean;
    model: string | null;
  };
  counts: {
    overdueCases: number;
    unassignedCases: number;
    draftArticles: number;
    activeUsers: number;
  };
  checkedAt: string;
}

interface AuditLogItem {
  _id: string;
  actorName: string;
  actorRole: string;
  action: string;
  resource: string;
  resourceId?: string;
  resourceLabel?: string;
  changes?: { code?: string; filename?: string; caseId?: string; name?: string; email?: string; title?: string; rows?: number; format?: string } | null;
  createdAt: string;
}

interface AuditPage {
  logs: AuditLogItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

interface ReviewMetrics {
  total: number;
  reviewed: number;
  pending: number;
  confirmationRate: number | null;
  reviewCoverage: number | null;
}

const AUDIT_RESOURCES = [
  "CaseRecord",
  "User",
  "ServiceDefinition",
  "KnowledgeArticle",
  "Attachment",
  "Incident"
];

const resourceLabels: Record<string, { vi: string; en: string }> = {
  CaseRecord: { vi: "Hồ sơ", en: "Case" }, User: { vi: "Người dùng", en: "User" }, ServiceDefinition: { vi: "Dịch vụ", en: "Service" },
  KnowledgeArticle: { vi: "Tài liệu", en: "Document" }, Attachment: { vi: "Tệp đính kèm", en: "Attachment" }, Incident: { vi: "Sự cố", en: "Incident" }
};
export function SystemPage() {
  const { user } = useAuth();
  const confirm = useConfirmation();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState("");
  const { locale, text } = useLocale();
  const [page, setPage] = useState(1);
  const [resource, setResource] = useState("");
  const [action, setAction] = useState("");

  const status = useApiData<SystemStatus>("/system/status");
  const jobs = useApiData<{ jobs: Array<{ caseId: string; code: string; kind: "triage" | "delivery" | "upload" }> }>("/system/jobs");
  const audit = useApiData<AuditPage>(
    `/analytics/audit-log?page=${page}${resource ? `&resource=${resource}` : ""}${action ? `&action=${action}` : ""}`
  );
  const reviews = useApiData<ReviewMetrics>("/analytics/ai-accuracy");
  async function exportTraining() {
    if (!await confirm({ title: text("Xuất dữ liệu huấn luyện?", "Export training data?"), message: text("Chỉ xuất hồ sơ đã được xác nhận nhãn. Kiểm tra lại dữ liệu cá nhân trước khi chia sẻ hoặc huấn luyện.", "Only reviewed labels are exported. Review personal data before sharing or training.") })) return;
    setExporting(true); setExportError("");
    try {
      const blob = await apiBlob("/analytics/export/training.csv");
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = "caseflow-reviewed-training.csv"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { setExportError(error instanceof Error ? error.message : text("Không thể xuất dữ liệu.", "Unable to export data.")); }
    finally { setExporting(false); }
  }

  const failedJobs = jobs.data?.jobs.length ?? 0;
  const healthIssues: Array<{ tone: "danger" | "warning"; text: string }> = [];
  if (status.data) {
    if (!status.data.database.connected) healthIssues.push({ tone: "danger", text: text("MongoDB mất kết nối", "MongoDB is disconnected") });
    if (!status.data.ai.connected) healthIssues.push({ tone: "warning", text: status.data.ai.warming ? text("Dịch vụ AI đang khởi động", "AI service is starting") : text("Dịch vụ AI không kết nối, đang dùng bộ quy tắc dự phòng", "AI service is down, rule-based fallback is active") });
    if (failedJobs) healthIssues.push({ tone: "warning", text: text(`${failedJobs} tác vụ nền cần xử lý`, `${failedJobs} background job(s) need attention`) });
    // Without the job list the page cannot say that nothing needs attention.
    else if (jobs.error) healthIssues.push({ tone: "warning", text: text("Chưa đọc được trạng thái tác vụ nền", "Background job status is unavailable") });
    if (status.data.counts.overdueCases) healthIssues.push({ tone: "warning", text: text(`${status.data.counts.overdueCases} hồ sơ quá hạn`, `${status.data.counts.overdueCases} overdue case(s)`) });
  }

  const handleRefresh = () => {
    void jobs.reload();
    void status.reload();
    void audit.reload();
    void reviews.reload();
  };

  return (
    <div className="page-stack">
      <PageHeader
        title={text("Vận hành hệ thống", "System operations")}
        actions={
          <button
            className="button button-secondary"
            disabled={status.loading}
            onClick={handleRefresh}
          >
            <RefreshCw size={16} />
            {text("Làm mới", "Refresh")}
          </button>
        }
      />

      {status.loading ? <LoadingState /> : null}
      {status.error ? <ErrorState message={status.error} onRetry={status.reload} /> : null}

      {status.data && !status.loading ? (
        <>
          <section className={`system-health ${healthIssues.some(item => item.tone === "danger") ? "system-health-danger" : healthIssues.length ? "system-health-warning" : jobs.data && !jobs.loading ? "system-health-ok" : ""}`} role="status" aria-label={text("Tóm tắt tình trạng", "Health summary")}>
            <strong>{healthIssues.length ? text(`${healthIssues.length} mục cần chú ý`, `${healthIssues.length} item(s) need attention`)
              : jobs.loading || !jobs.data ? text("Đang kiểm tra tác vụ nền…", "Checking background jobs…")
              : text("Các thành phần đang hoạt động bình thường", "All checked components are working")}</strong>
            {healthIssues.length ? <ul>{healthIssues.map(item => <li key={item.text}>{item.text}</li>)}</ul> : null}
          </section>
          <section className="system-services">
            <h2>{text("Hạ tầng", "Infrastructure")}</h2>
            <dl className="system-definition">
              <div>
                <dt>
                  <Database size={18} />
                  MongoDB
                </dt>
                <dd className={status.data.database.connected ? "active-label" : "inactive-label"}>
                  {status.data.database.connected
                    ? text("Đã kết nối", "Connected")
                    : text("Mất kết nối", "Disconnected")}
                </dd>
              </div>
              <div>
                <dt>
                  <Activity size={18} />
                  {text("Dịch vụ AI", "AI service")}
                </dt>
                <dd>
                  {status.data.ai.connected
                    ? text("Đã kết nối", "Connected")
                    : status.data.ai.warming
                      ? text("Đang khởi động, tải lại sau vài giây", "Starting up, reload in a few seconds")
                      : text("Đang dùng bộ quy tắc dự phòng", "Rule-based fallback active")}
                  {status.data.ai.connected ? <small className="system-model-detail">{status.data.ai.classifier || text("Bộ phân loại", "Classifier")} · {status.data.ai.modelVersion || "—"}{status.data.ai.trainingSamples !== undefined ? ` · ${status.data.ai.trainingSamples} ${text("mẫu huấn luyện", "training samples")}` : ""}</small> : null}
                </dd>
              </div>
              <div>
                <dt>{text("Tệp đính kèm", "Attachments")}</dt>
                <dd>
                  {status.data.storage.files} {text("tệp", "files")} ·{" "}
                  {(status.data.storage.bytes / 1048576).toFixed(1)} MB ·{" "}
                  {status.data.storage.provider === "cloudinary" ? "Cloudinary" : status.data.storage.provider === "s3" ? text("Kho đối tượng S3", "S3 object storage") : text("Ổ đĩa cục bộ", "Local disk")}
                </dd>
              </div>
              {status.data.malwareScanner ? (
                <div>
                  <dt>{text("Quét mã độc", "Malware scanner")}</dt>
                  <dd className={status.data.malwareScanner.mode === "disabled" ? "inactive-label" : "active-label"}>
                    {status.data.malwareScanner.mode === "cloudmersive"
                      ? "Cloudmersive API"
                      : status.data.malwareScanner.mode === "clamav"
                        ? "ClamAV"
                        : text("Đang tắt (chỉ dùng local)", "Disabled (local only)")}
                  </dd>
                </div>
              ) : null}
              {status.data.llm ? (
                <div>
                  <dt>{text("Trợ lý LLM", "LLM assistant")}</dt>
                  <dd className={status.data.llm.configured ? "active-label" : "inactive-label"}>
                    {status.data.llm.configured
                      ? `${text("Đã cấu hình", "Configured")}${status.data.llm.model ? ` · ${status.data.llm.model}` : ""}`
                      : text("Chưa bật (chỉ dùng mô hình cục bộ)", "Not enabled (local model only)")}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>{text("Kiểm tra lúc", "Checked at")}</dt>
                <dd>{formatDate(status.data.checkedAt)}</dd>
              </div>
            </dl>
          </section>

          <section>
            <h2>{text("Cần theo dõi", "Operational checks")}</h2>
            <dl className="system-counters">
              <div>
                <dt>{text("Hồ sơ quá hạn", "Overdue cases")}</dt>
                <dd>{status.data.counts.overdueCases}</dd>
              </div>
              <div>
                <dt>{text("Chưa có người xử lý", "Unassigned cases")}</dt>
                <dd>{status.data.counts.unassignedCases}</dd>
              </div>
              <div>
                <dt>{text("Tài liệu chờ duyệt", "Draft documents")}</dt>
                <dd>{status.data.counts.draftArticles}</dd>
              </div>
              <div>
                <dt>{text("Tài khoản hoạt động", "Active accounts")}</dt>
                <dd>{status.data.counts.activeUsers}</dd>
              </div>
            </dl>
          </section>
        </>
      ) : null}

      {["manager", "org_admin", "platform_admin"].includes(user?.role || "") ? <EmergencyContactPanel /> : null}
      {jobs.data?.jobs.length ? <section><h2>{text("Tác vụ cần xử lý", "Failed jobs")}</h2>{retryError && <ErrorState message={retryError} />}{jobs.data.jobs.map(job => <div className="panel-heading" key={`${job.caseId}:${job.kind}`}><span>{job.code} · {job.kind === "triage" ? text("Phân tích AI", "AI analysis") : job.kind === "upload" ? text("Dọn tệp tải lên chưa hoàn tất", "Recover incomplete upload") : text("Thông báo hồ sơ", "Case notifications")}</span><button className="button button-secondary" disabled={retrying} onClick={async () => {
        if (!await confirm({ title: text("Thử lại tác vụ?", "Retry job?"), message: job.code })) return;
        setRetrying(true); setRetryError(""); try { await api(`/system/jobs/${job.caseId}/retry`, { method: "POST", body: JSON.stringify({ kind: job.kind }) }); await jobs.reload(); } catch (cause) { setRetryError(cause instanceof Error ? cause.message : text("Không thể thử lại.", "Retry failed.")); } finally { setRetrying(false); }
      }}><RefreshCw size={16} />{text("Thử lại", "Retry")}</button></div>)}</section> : null}
      {reviews.error ? <ErrorState message={reviews.error} onRetry={reviews.reload} /> : null}
      {reviews.data ? (
        <section>
          <h2>
            <ShieldCheck size={18} /> {text("Đánh giá phân luồng AI", "AI routing review")}
          </h2>
          {user?.role === "manager" && !user.studyCode ? <button className="button button-secondary" type="button" disabled={exporting} onClick={() => void exportTraining()}><Download size={16} />{text("Tải dữ liệu huấn luyện CSV", "Download training CSV")}</button> : null}
          {exportError ? <ErrorState message={exportError} onRetry={exportTraining} /> : null}
          <dl className="system-counters">
            <div>
              <dt>{text("Đã được đánh giá", "Reviewed")}</dt>
              <dd>
                {reviews.data.reviewed}/{reviews.data.total}
              </dd>
            </div>
            <div>
              <dt>{text("Tỷ lệ được xác nhận", "Confirmation rate")}</dt>
              <dd>
                {reviews.data.confirmationRate === null
                  ? text("Chưa có dữ liệu", "No data")
                  : `${reviews.data.confirmationRate}%`}
              </dd>
            </div>
            <div>
              <dt>{text("Chờ đánh giá", "Pending review")}</dt>
              <dd>{reviews.data.pending}</dd>
            </div>
          </dl>
        </section>
      ) : null}

      <section className="table-panel">
        <div className="panel-heading">
          <h2>{text("Nhật ký bảo mật và thay đổi", "Security and audit log")}</h2>
          <div className="audit-filters">
          <select
            className="sort-dropdown"
            aria-label={text("Loại dữ liệu", "Resource type")}
            value={resource}
            onChange={(event) => {
              setResource(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{text("Tất cả", "All resources")}</option>
            {AUDIT_RESOURCES.map((value) => (
              <option key={value} value={value}>
                {resourceLabels[value]?.[locale] || value}
              </option>
            ))}
          </select>
          <select
            className="sort-dropdown"
            aria-label={text("Loại hoạt động", "Activity type")}
            value={action}
            onChange={(event) => {
              setAction(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{text("Mọi hoạt động", "All activities")}</option>
            {Object.keys(actionLabels).map((value) => (
              <option key={value} value={value}>
                {actionLabels[value]?.[locale] || value}
              </option>
            ))}
          </select>
          </div>
        </div>

        {audit.loading ? <LoadingState /> : null}
        {audit.error ? <ErrorState message={audit.error} onRetry={audit.reload} /> : null}

        {audit.data && !audit.loading ? (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{text("Thời điểm", "Time")}</th>
                    <th>{text("Người thực hiện", "Actor")}</th>
                    <th>{text("Thao tác", "Action")}</th>
                    <th>{text("Đối tượng", "Resource")}</th>
                    <th>{text("Chi tiết", "Details")}</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.data.logs.map((log) => (
                    <tr key={log._id}>
                      <td>{formatDate(log.createdAt)}</td>
                      <td>{log.actorName}</td>
                      <td title={log.action}>{log.resource === "Attachment" && log.action === "case.update" ? actionLabels["attachment.upload"][locale] : actionLabels[log.action]?.[locale] || log.action}</td>
                      <td title={log.resource}>{resourceLabels[log.resource]?.[locale] || log.resource}</td>
                      <td title={log.resourceId}>{log.changes?.rows !== undefined ? text(`${log.changes.rows} dòng · ${log.changes.format || "CSV"}`, `${log.changes.rows} rows · ${log.changes.format || "CSV"}`) : log.resourceLabel || log.changes?.code || log.changes?.filename || log.changes?.name || log.changes?.title || log.changes?.email || (log.resource === "User" && log.action.startsWith("auth.") ? log.actorName : log.changes?.caseId || log.resourceId || "-")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!audit.data.total ? (
                <div className="inline-empty">
                  {text("Chưa có thay đổi được ghi nhận.", "No recorded changes.")}
                </div>
              ) : null}
            </div>
            <Pagination {...audit.data} onPageChange={setPage} />
          </>
        ) : null}
      </section>
    </div>
  );
}
