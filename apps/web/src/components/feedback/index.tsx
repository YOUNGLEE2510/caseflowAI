import type { ReactNode } from "react";
import { AlertCircle, Inbox } from "lucide-react";
import { useLocale } from "../../i18n";

/** Spinner for short waits. Use SkeletonList or TableSkeleton when the shape of the content is known. */
export function LoadingState({ label = "Đang tải dữ liệu" }: { label?: string }) {
  return (
    <div className="state-panel" role="status" aria-live="polite" aria-busy="true">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** Placeholder rows that keep the page height steady while a list loads. */
export function SkeletonList({ rows = 5, label = "Đang tải dữ liệu" }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton-list" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <div className="skeleton-list-row" key={index} aria-hidden="true">
          <span className="skeleton-line skeleton-short" />
          <span className="skeleton-line skeleton-long" />
          <span className="skeleton-line skeleton-short" />
        </div>
      ))}
    </div>
  );
}

/** The same placeholder inside a table body: pass the column count so the header does not jump. */
export function TableSkeleton({ rows = 6, columns = 5, label = "Đang tải dữ liệu" }: { rows?: number; columns?: number; label?: string }) {
  return (
    <tbody aria-busy="true">
      <tr><td className="sr-only" colSpan={columns} role="status">{label}</td></tr>
      {Array.from({ length: rows }, (_, row) => (
        <tr className="skeleton-row" key={row} aria-hidden="true">
          {Array.from({ length: columns }, (_, column) => (
            <td key={column}><span className={`skeleton-line ${column === 1 ? "skeleton-long" : "skeleton-short"}`} /></td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

export function ErrorState({ message, onRetry, title }: { message: string; onRetry?: () => void; title?: string }) {
  const { text } = useLocale();
  return (
    <div className="state-panel state-error" role="alert">
      <AlertCircle size={20} aria-hidden="true" />
      <span>{title ? <strong>{title}. </strong> : null}{message}</span>
      {onRetry ? (
        <button type="button" className="button button-secondary button-small" onClick={onRetry}>
          {text("Thử lại", "Retry")}
        </button>
      ) : null}
    </div>
  );
}

/** Says why nothing is shown and, when there is one, offers the next step. */
export function EmptyState({ title, detail, action, icon }: { title: string; detail: string; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="empty-state">
      {icon ?? <Inbox size={28} aria-hidden="true" />}
      <strong>{title}</strong>
      <span>{detail}</span>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}

/** Confirmation after a write, announced to screen readers; `detail` carries the next step. */
export function SuccessState({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="state-panel state-success" role="status" aria-live="polite">
      <div className="state-success-copy">
        <strong>{title}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
      {action ? <div className="empty-state-action">{action}</div> : null}
    </div>
  );
}
