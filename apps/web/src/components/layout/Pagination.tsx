import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { useLocale } from "../../i18n";
import "../motion/uxTokens.css";
import "./Pagination.css";

const SLOT = 34;

function windowFor(page: number, total: number): Array<number | ""> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, "", total];
  if (page >= total - 3) return [1, "", total - 4, total - 3, total - 2, total - 1, total];
  return [1, "", page - 1, page, page + 1, "", total];
}

function Slot({ value, current, back, label, onPick }: { value: number | ""; current: boolean; back: boolean; label: string; onPick: (page: number) => void }) {
  const shown = value === "" ? "…" : String(value);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const previous = useRef(shown);
  useEffect(() => {
    if (previous.current === shown) return;
    setOutgoing(previous.current);
    previous.current = shown;
    const timer = window.setTimeout(() => setOutgoing(null), 320);
    return () => window.clearTimeout(timer);
  }, [shown]);
  const dots = value === "";
  return (
    <button
      type="button"
      className={`u449-n ${dots ? "is-dots" : ""} ${back ? "is-back" : ""}`}
      aria-hidden={dots || undefined}
      tabIndex={dots ? -1 : 0}
      aria-label={dots ? undefined : label}
      aria-current={current ? "page" : undefined}
      onClick={() => { if (!dots) onPick(value); }}
    >
      {outgoing !== null ? <span key={`out-${outgoing}`} className="is-out">{outgoing}</span> : null}
      <span key={`in-${shown}`} className={outgoing !== null ? "is-in" : undefined}>{shown}</span>
    </button>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange
}: {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (page: number) => void;
}) {
  const { text } = useLocale();
  const from = total ? Math.min((page - 1) * limit + 1, total) : 0;
  const to = Math.min(page * limit, total);
  const pages = Math.max(1, totalPages);
  const slots = windowFor(page, pages);
  const at = Math.max(0, slots.indexOf(page));
  const pillRef = useRef<HTMLSpanElement>(null);
  const lastPage = useRef(page);
  const backRef = useRef(false);
  if (page !== lastPage.current) backRef.current = page < lastPage.current;
  const back = backRef.current;
  const [announce, setAnnounce] = useState("");
  const pageLabel = (value: number) => text(`Trang ${value}`, `Page ${value}`);

  useLayoutEffect(() => {
    if (lastPage.current === page) return;
    lastPage.current = page;
    const pill = pillRef.current;
    if (pill) { pill.classList.remove("is-sq"); void pill.offsetWidth; pill.classList.add("is-sq"); }
    setAnnounce(pageLabel(page));
  }, [page]);

  const go = (next: number) => {
    const target = Math.max(1, Math.min(pages, next));
    if (target !== page) onPageChange(target);
  };

  if (!total && page <= 1) return null;

  return (
    <nav className="pagination u449 cf-ux" aria-label={text("Phân trang", "Pagination")}>
      <span className="pagination-info">
        {from}-{to} {text("trong", "of")} {total}
      </span>
      <div className="u449-nav">
        <button type="button" className="u449-ar" disabled={page <= 1} onClick={() => go(page - 1)} aria-label={text("Trang trước", "Previous page")}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>
        </button>
        <div className="u449-sl">
          <span ref={pillRef} className="u449-pill" aria-hidden="true" style={{ "--x": `${at * SLOT}px` } as CSSProperties} />
          {slots.map((value, index) => (
            <Slot key={index} value={value} current={value === page} back={back} label={value === "" ? "" : pageLabel(value)} onPick={go} />
          ))}
        </div>
        <button type="button" className="u449-ar" disabled={totalPages < 1 || page >= totalPages} onClick={() => go(page + 1)} aria-label={text("Trang sau", "Next page")}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" /></svg>
        </button>
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">{announce}</span>
    </nav>
  );
}
