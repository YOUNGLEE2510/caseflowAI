import { useRef, useState } from "react";
import { Save, Play, CheckCheck, X, CalendarClock, Plus } from "lucide-react";
import { api } from "../api";
import { useApiData } from "../hooks/useApiData";
import { useAuth } from "../auth";
import { useLocale } from "../i18n";
import { useConfirmation } from "./ConfirmationProvider";
import { Modal } from "./Modal";
import { toLocalInput } from "../utils/datetime";

type Task = { _id: string; __v: number; title: string; assetCode: string; dueAt: string; status: string; result: string };
export function MaintenancePanel({ assets }: { assets: { code: string; name: string }[] }) {
  const { data, error, reload } = useApiData<{ tasks: Task[]; owners: { _id: string; name: string }[] }>("/rental/tasks");
  const { user } = useAuth();
  const manage = user?.role !== "agent";
  const { locale, text } = useLocale();
  const confirm = useConfirmation();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [finishing, setFinishing] = useState<{ task: Task; status: "completed" | "cancelled" } | null>(null);
  const [outcome, setOutcome] = useState("");
  const [creating, setCreating] = useState(false);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const statusLabel: Record<string, string> = { planned: text("Đã lên lịch", "Planned"), in_progress: text("Đang xử lý", "In progress"),
    completed: text("Hoàn thành", "Completed"), cancelled: text("Đã hủy", "Cancelled") };
  async function update(task: Task, status: string, result = "") {
    setBusy(true); setFailure("");
    try {
      await api(`/rental/tasks/${task._id}`, { method: "PATCH", body: JSON.stringify({ version: task.__v, status, result }) });
      await reload();
      return true;
    } catch (cause) { setFailure(cause instanceof Error ? cause.message : "Error"); return false; }
    finally { setBusy(false); }
  }
  async function start(task: Task) {
    if (await confirm({ title: statusLabel.in_progress, message: task.title })) await update(task, "in_progress");
  }
  async function finish() {
    if (!finishing || !outcome.trim()) return;
    if (await update(finishing.task, finishing.status, outcome)) { setFinishing(null); setOutcome(""); }
  }
  function openFinish(task: Task, status: "completed" | "cancelled") { setOutcome(""); setFinishing({ task, status }); }
  const tasks = data?.tasks || [];
  const openTasks = tasks.filter(task => ["planned", "in_progress"].includes(task.status));
  const closedTasks = tasks.filter(task => !["planned", "in_progress"].includes(task.status));
  const tone: Record<string, string> = { planned: "badge-triaged", in_progress: "badge-waiting", completed: "badge-resolved", cancelled: "badge-closed" };
  const when = (value: string) => new Intl.DateTimeFormat(locale === "vi" ? "vi-VN" : "en-GB", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  const assetName = (code: string) => assets.find(asset => asset.code === code)?.name;
  const late = (task: Task) => ["planned", "in_progress"].includes(task.status) && new Date(task.dueAt).getTime() < Date.now();
  const renderTable = (list: Task[], actions: boolean) => <div className="table-scroll"><table className="data-table repair-table">
    <thead><tr>
      <th>{text("Thiết bị", "Asset")}</th><th>{text("Phiếu sửa chữa", "Repair task")}</th><th>{text("Trạng thái", "Status")}</th>
      <th>{text("Hạn", "Due")}</th>{actions ? <th>{text("Thao tác", "Actions")}</th> : <th>{text("Kết quả", "Outcome")}</th>}
    </tr></thead>
    <tbody>{list.map(task => <tr key={task._id} className={late(task) ? "repair-row-late" : ""}>
      <td className="cell-code"><strong>{task.assetCode}</strong>{assetName(task.assetCode) ? <small>{assetName(task.assetCode)}</small> : null}</td>
      <td className="cell-title"><strong title={task.title}>{task.title}</strong></td>
      <td><span className={`badge badge-status ${tone[task.status] || "badge-closed"}`}>{statusLabel[task.status]}</span></td>
      <td><span className="repair-task-due"><CalendarClock size={14} aria-hidden="true" />{when(task.dueAt)}</span>
        {late(task) ? <strong className="repair-task-late">{text("Quá hạn", "Overdue")}</strong> : null}</td>
      {actions ? <td><div className="button-row">
        {task.status === "planned" ? <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => void start(task)}><Play size={14} />{text("Bắt đầu", "Start")}</button> :
          <button type="button" className="button button-primary button-small" disabled={busy} onClick={() => openFinish(task, "completed")}><CheckCheck size={14} />{text("Hoàn thành", "Complete")}</button>}
        {manage ? <button type="button" className="button button-secondary button-small" disabled={busy} onClick={() => openFinish(task, "cancelled")}><X size={14} />{text("Hủy phiếu", "Cancel task")}</button> : null}
      </div></td> : <td className="repair-result">{task.result || "—"}</td>}
    </tr>)}</tbody></table></div>;
  return <div className="page-stack">
    <section className="panel repair-board">
      <div className="panel-heading"><div><span className="eyebrow">{text("Theo thiết bị", "By asset")}</span><h2>{text("Phiếu sửa chữa", "Repair tasks")}</h2></div>
        <span className="repair-count" role="status">{data ? `${openTasks.length} ${text("đang mở", "open")}` : error ? null : text("Đang tải", "Loading")}</span>
        {manage ? <button type="button" className="button button-primary button-small" onClick={() => { setFailure(""); setCreating(true); }}><Plus size={14} />{text("Tạo phiếu", "New task")}</button> : null}</div>
      {error ? <p role="alert" className="form-error">{error} <button type="button" className="text-link" onClick={reload}>{text("Thử lại", "Retry")}</button></p> : null}
      {failure ? <p role="alert" className="form-error">{failure}</p> : null}
      {data && !tasks.length ? <p className="repair-empty">{text("Chưa có phiếu sửa chữa nào.", "No repair tasks yet.")}</p> : null}
      {openTasks.length ? renderTable(openTasks, true) : null}
      {closedTasks.length ? <details className="repair-closed"><summary>{text("Đã đóng", "Closed")} ({closedTasks.length})</summary>{renderTable(closedTasks, false)}</details> : null}
      {finishing ? <Modal title={finishing.status === "completed" ? text("Hoàn thành phiếu", "Complete task") : text("Hủy phiếu", "Cancel task")} onClose={() => setFinishing(null)}>
        <form className="editor-form" onSubmit={event => { event.preventDefault(); void finish(); }}>
          <p>{finishing.task.assetCode} · {finishing.task.title}</p>
          <label className="field"><span>{finishing.status === "completed" ? text("Kết quả", "Outcome") : text("Lý do hủy", "Reason")}</span>
            <textarea required autoFocus rows={4} maxLength={2000} value={outcome} onChange={event => setOutcome(event.target.value)} /></label>
          {failure ? <p role="alert" className="form-error">{failure}</p> : null}
          <div className="button-row"><button type="button" className="button button-secondary" onClick={() => setFinishing(null)}>{text("Đóng", "Close")}</button>
            <button className="button button-primary" disabled={busy || !outcome.trim()}>{finishing.status === "completed" ? text("Hoàn thành", "Complete") : text("Hủy phiếu", "Cancel task")}</button></div>
        </form>
      </Modal> : null}
    </section>
    {manage && creating ? <Modal title={text("Tạo phiếu mới", "New repair task")} onClose={() => setCreating(false)}>
    <form className="editor-form" onSubmit={async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const body = JSON.stringify({ title: form.get("title"), assetCode: form.get("assetCode"), assigneeId: form.get("assigneeId"),
        ...(String(form.get("caseCode") || "").trim() ? { caseCode: String(form.get("caseCode")).trim().toUpperCase() } : {}),
        dueAt: new Date(String(form.get("dueAt"))).toISOString() });
      if (!await confirm({ title: text("Tạo phiếu sửa", "Create repair task"), message: String(form.get("title")) })) return;
      if (pending.current?.body !== body) pending.current = { body, key: crypto.randomUUID() };
      setBusy(true); setFailure("");
      try { await api(`/rental/tasks/${pending.current.key}`, { method: "PUT", body }); pending.current = null; await reload(); setCreating(false); }
      catch (cause) { setFailure(cause instanceof Error ? cause.message : "Error"); }
      finally { setBusy(false); }
    }}>
      <div className="rental-form-body">
        <label className="field"><span>{text("Nội dung sửa chữa", "Repair task")}</span><input name="title" required pattern=".*\S.*" title={text("Nhập nội dung, không chỉ dấu cách.", "Enter text, not only spaces.")} minLength={3} maxLength={160} /></label>
        <label className="field"><span>{text("Mã hồ sơ liên quan (nếu có)", "Related request code (optional)")}</span><input name="caseCode" maxLength={64} /></label>
        <label className="field"><span>{text("Thiết bị", "Asset")}</span><select required name="assetCode"><option value="">{text("Chọn thiết bị", "Select asset")}</option>
          {assets.map(asset => <option key={asset.code} value={asset.code}>{asset.code} · {asset.name}</option>)}</select></label>
        <label className="field"><span>{text("Kỹ thuật viên", "Technician")}</span><select required name="assigneeId"><option value="">{text("Chọn người xử lý", "Select technician")}</option>
          {data?.owners.map(owner => <option key={owner._id} value={owner._id}>{owner.name}</option>)}</select></label>
        <label className="field"><span>{text("Hạn sửa chữa", "Due date")}</span><input type="datetime-local" name="dueAt" required min={toLocalInput(new Date())} /></label>
        {failure ? <p role="alert" className="form-error">{failure}</p> : null}
        <button className="button button-primary" disabled={busy || !data}><Save size={16} />{text("Tạo phiếu sửa", "Create repair task")}</button>
      </div>
    </form>
    </Modal> : null}
  </div>;
}
