import type { CaseRecord } from "../types";

export interface DueInfo { tone: "paused" | "overdue" | "today" | "later"; label: string; detail: string }

/** Deadline shown as a clock time, not a countdown: SLA hours only run during service hours. */
export function dueInfo(item: Pick<CaseRecord, "dueAt" | "status">, locale: string, text: (vi: string, en: string) => string): DueInfo | null {
  if (!item.dueAt || item.status === "resolved" || item.status === "closed") return null;
  const due = new Date(item.dueAt);
  if (Number.isNaN(due.getTime())) return null;
  if (item.status === "waiting") return { tone: "paused", label: text("Tạm dừng", "Paused"), detail: text("chờ phản hồi", "awaiting reply") };
  const now = new Date();
  const lang = locale === "vi" ? "vi-VN" : "en-GB";
  const time = new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(due);
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((dayStart(due) - dayStart(now)) / 86_400_000);
  const day = days === 0 ? text("Hôm nay", "Today") : days === 1 ? text("Ngày mai", "Tomorrow") : days === -1 ? text("Hôm qua", "Yesterday")
    : new Intl.DateTimeFormat(lang, { day: "2-digit", month: "2-digit" }).format(due);
  if (due.getTime() < now.getTime()) return { tone: "overdue", label: text("Quá hạn", "Overdue"), detail: `${day} ${time}` };
  return { tone: days === 0 ? "today" : "later", label: `${day} ${time}`, detail: "" };
}
