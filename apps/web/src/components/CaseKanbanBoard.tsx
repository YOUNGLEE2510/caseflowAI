import { CalendarClock, UserRound } from "lucide-react";
import { Link } from "react-router-dom";
import type { CaseRecord, CaseStatus } from "../types";
import { PriorityBadge, StatusBadge, formatRelative } from "./ui";
import { useLocale } from "../i18n";
import { useAuth } from "../auth";
import { api } from "../api";
import { useState } from "react";
import { useToast } from "./Toast";
import { dueInfo } from "../utils/due";

interface BoardColumn {
  id: string;
  statuses: CaseStatus[];
  vi: string;
  en: string;
}

const columns: BoardColumn[] = [
  { id: "intake", statuses: ["new", "triaged"], vi: "Tiếp nhận", en: "Intake" },
  { id: "progress", statuses: ["in_progress"], vi: "Đang xử lý", en: "In progress" },
  { id: "waiting", statuses: ["waiting"], vi: "Chờ phản hồi", en: "Waiting" },
  { id: "completed", statuses: ["resolved", "closed"], vi: "Hoàn tất", en: "Completed" }
];

export function CaseKanbanBoard({ cases, counts, onChanged }: { cases: CaseRecord[]; counts?: Record<string, number>; onChanged?: () => void }) {
  const { locale, text } = useLocale();
  const { user } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function patch(record: CaseRecord, body: Record<string, unknown>, done: string) {
    if (busy) return;
    setBusy(true); setError("");
    try { await api(`/cases/${record._id}`, { method: "PATCH", body: JSON.stringify(body) }); toast.success(`${record.code}: ${done}`); onChanged?.(); }
    catch (error) { setError(error instanceof Error ? error.message : text("Không thể cập nhật hồ sơ.", "Unable to update the case.")); }
    finally { setBusy(false); }
  }
  const timing = (item: CaseRecord) => {
    const due = dueInfo(item, locale, text);
    if (!due) return `${text("Cập nhật", "Updated")} ${formatRelative(item.updatedAt).toLocaleLowerCase(locale)}`;
    return due.detail ? `${due.label} · ${due.detail}` : `${text("Hạn", "Due")}: ${due.label}`;
  };
  const quickMove = (item: CaseRecord): { status: CaseStatus; label: string } | null => {
    if (user?.role === "requester") return null;
    if (user?.role === "agent" && item.assigneeId !== user.id) return null;
    if (item.status === "triaged" && item.assigneeId) return { status: "in_progress", label: text("Bắt đầu xử lý", "Start work") };
    if (item.status === "waiting") return { status: "in_progress", label: text("Tiếp tục xử lý", "Resume work") };
    return null;
  };

  return (
    <section className="case-board-scroll" aria-label={text("Bảng điều phối hồ sơ", "Case coordination board")}>
      {error ? <p role="alert">{error}</p> : null}
      <div className="case-board">
        {columns.map((column) => {
          const items = cases.filter((item) => column.statuses.includes(item.status as CaseStatus));
          const total = counts ? column.statuses.reduce((sum, status) => sum + (counts[status] || 0), 0) : items.length;
          return (
            <div className="case-board-column" key={column.id}>
              <header>
                <h2>{text(column.vi, column.en)}</h2>
                <span>{items.length}{counts ? ` / ${total}` : ""}</span>
              </header>
              <div className="case-board-cards">
                {items.map((item) => (
                  <article className="case-board-card" key={item._id}>
                    <div className="case-board-card-meta">
                      <PriorityBadge priority={item.priority} />
                      <span className="case-board-code">{item.code}</span>
                    </div>
                    <Link to={`/cases/${item._id}`}><strong>{item.title}</strong></Link>
                    <StatusBadge status={item.status as CaseStatus} />
                    <footer>
                      <span><UserRound size={13} /> {item.assigneeName || item.requesterName}</span>
                      <span><CalendarClock size={13} /> {timing(item)}</span>
                    </footer>
                    <div className="case-board-actions">
                      {user?.role === "agent" && item.team === user.team && !item.assigneeId && item.ai?.reviewStatus !== "pending" && !["closed", "resolved"].includes(item.status) ? <button type="button" className="text-link" disabled={busy} onClick={() => void patch(item, { assigneeId: user.id }, text("đã nhận hồ sơ", "taken"))}>{text("Nhận hồ sơ", "Take case")}</button> : null}
                      {(() => { const move = quickMove(item); return move ? <button type="button" className="text-link" disabled={busy} onClick={() => void patch(item, { status: move.status }, move.label)}>{move.label} →</button> : null; })()}
                    </div>
                  </article>
                ))}
                {!items.length ? <div className="case-board-empty">{total ? text(`${total} hồ sơ nằm ở trang khác`, `${total} on another page`) : text("Không có hồ sơ", "No cases")}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
