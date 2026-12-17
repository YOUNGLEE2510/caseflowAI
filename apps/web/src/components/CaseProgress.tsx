import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useLocale } from "../i18n";
import type { CaseRecord } from "../types";
import { dueInfo } from "../utils/due";
import "./motion/uxTokens.css";
import "./CaseProgress.css";

const STEP_DELAY = 0.26;
const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export function CaseProgress({ record }: { record: Pick<CaseRecord, "status" | "dueAt"> }) {
  const { locale, text } = useLocale();
  const steps = [
    text("Tiếp nhận", "Received"), text("Phân loại", "Triage"), text("Xử lý", "Work"),
    text("Giải quyết", "Resolution"), text("Đóng hồ sơ", "Closure"),
  ];
  // A step is ticked once the case has reached that milestone; the step after it is the one in progress.
  // "Work" is the only step that lasts, so it stays current while the case is being handled.
  const position = ({ new: 1, triaged: 2, in_progress: 2, waiting: 2, resolved: 4, closed: steps.length } as Record<string, number>)[record.status] ?? 0;
  const previous = useRef(position);
  const [from, setFrom] = useState(position);
  const [announce, setAnnounce] = useState("");
  const labelFor = (index: number) => index !== 2 ? steps[index]
    : record.status === "waiting" ? text("Chờ phản hồi", "Waiting")
      : record.status === "in_progress" ? text("Đang xử lý", "In progress") : steps[index];
  const statusAnnouncement: Record<string, string> = {
    new: text("Đã tiếp nhận, chờ phân loại", "Received, awaiting triage"),
    triaged: text("Đã phân loại, chờ xử lý", "Triaged, awaiting work"),
    in_progress: text("Đang xử lý", "In progress"),
    waiting: text("Chờ phản hồi", "Waiting"),
    resolved: text("Đã giải quyết, chờ đóng hồ sơ", "Resolved, awaiting closure"),
    closed: text("Hồ sơ đã đóng", "Case closed")
  };

  useEffect(() => {
    if (previous.current === position) return;
    setFrom(previous.current);
    previous.current = position;
    setAnnounce(statusAnnouncement[record.status] || labelFor(Math.min(position, steps.length - 1)));
  }, [position]);

  const step = reducedMotion() ? 0 : STEP_DELAY;
  const due = dueInfo(record, locale, text);
  return (
    <section className="case-progress cf-ux" aria-label={text("Tiến độ hồ sơ", "Case progress")}>
      <ol className="u444-st">
        {steps.map((_, index) => {
          const done = index < position;
          const current = index === position;
          const lineOn = index < position;
          const lineDelay = lineOn && index >= from ? (index - from) * step : !lineOn && index < from ? (from - 1 - index) * step * 0.6 : 0;
          const dotDelay = done && index >= from ? (index - from) * step + step : 0;
          const label = labelFor(index);
          return (
            <li
              key={index}
              className={`u444-s ${done ? "is-done" : ""} ${current ? "is-cur" : ""}`}
              aria-current={current ? "step" : undefined}
              style={{ "--d": `${dotDelay}s` } as CSSProperties}
            >
              {index < steps.length - 1 ? <span className="u444-ln" aria-hidden="true" style={{ "--d": `${lineDelay}s` } as CSSProperties}><i /></span> : null}
              <span className="u444-dot" aria-hidden="true">
                <b>{index + 1}</b>
                <svg viewBox="0 0 24 24"><path d="m5.5 12.5 4 4 9-9.5" /></svg>
              </span>
              <span className="u444-lb">
                {label}
                {done ? <span className="sr-only">, {text("đã xong", "completed")}</span> : current ? <span className="sr-only">, {text("bước hiện tại", "current step")}</span> : null}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
      {due ? <p className={`case-progress-due due-${due.tone}`}>
        <span>{text("Hạn xử lý", "Due")}</span>
        <b>{due.label}</b>
        {due.detail ? <small>{due.detail}</small> : null}
      </p> : null}
    </section>
  );
}
