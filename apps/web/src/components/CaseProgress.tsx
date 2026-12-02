import { Check } from "lucide-react";
import { useLocale } from "../i18n";
import type { CaseRecord } from "../types";
import { dueInfo } from "../utils/due";

/** Where the request is in its life cycle, plus the deadline that currently applies. */
export function CaseProgress({ record }: { record: Pick<CaseRecord, "status" | "dueAt"> }) {
  const { locale, text } = useLocale();
  const steps = [
    text("Tiếp nhận", "Received"), text("Phân loại", "Triage"), text("Xử lý", "Work"),
    text("Giải quyết", "Resolution"), text("Đóng hồ sơ", "Closure"),
  ];
  // "waiting" is a pause inside the working stage, not a stage of its own.
  const position = { new: 0, triaged: 1, in_progress: 2, waiting: 2, resolved: 3, closed: 4 }[record.status] ?? 0;
  const due = dueInfo(record, locale, text);
  return (
    <section className="case-progress" aria-label={text("Tiến độ hồ sơ", "Case progress")}>
      <ol>
        {steps.map((label, index) => {
          const state = index < position || record.status === "closed" ? "done" : index === position ? "current" : "todo";
          return (
            <li key={label} className={`case-step case-step-${state}`} aria-current={state === "current" ? "step" : undefined}>
              <span className="case-step-mark" aria-hidden="true">{state === "done" ? <Check size={13} strokeWidth={3} /> : index + 1}</span>
              <span className="case-step-label">{index === 2 && record.status === "waiting" ? text("Chờ phản hồi", "Waiting") : label}</span>
            </li>
          );
        })}
      </ol>
      {due ? <p className={`case-progress-due due-${due.tone}`}>
        <span>{text("Hạn xử lý", "Due")}</span>
        <b>{due.label}</b>
        {due.detail ? <small>{due.detail}</small> : null}
      </p> : null}
    </section>
  );
}
