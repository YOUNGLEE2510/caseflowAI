import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, FileText, Search, type LucideIcon } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useLocale } from "../i18n";
import type { CaseRecord } from "../types";

export interface PaletteDestination { to: string; label: string; icon: LucideIcon }
interface Entry { key: string; to: string; label: string; detail?: string; icon: LucideIcon }

/** Lowercase and strip Vietnamese diacritics so "ho so" finds "Hồ sơ". */
function fold(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/gi, "d").toLowerCase();
}

/**
 * Keyboard launcher (Ctrl/⌘ K): jump to a page the user may open, or find a case by code or
 * title. Case results come from the same scoped /cases search as the queue page.
 */
export function CommandPalette({ destinations, onClose }: { destinations: PaletteDestination[]; onClose: () => void }) {
  const { text } = useLocale();
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) { setCases([]); setSearching(false); return; }
    let current = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api<{ cases: CaseRecord[] }>(`/cases?search=${encodeURIComponent(term)}&limit=6`)
        .then(result => { if (current) setCases(result.cases); })
        .catch(() => { if (current) setCases([]); })
        .finally(() => { if (current) setSearching(false); });
    }, 220);
    return () => { current = false; window.clearTimeout(timer); };
  }, [term]);

  const entries = useMemo<Entry[]>(() => {
    const needle = fold(term);
    const pages = destinations
      .filter(item => !needle || fold(item.label).includes(needle))
      .map(item => ({ key: `page:${item.to}`, to: item.to, label: item.label, icon: item.icon }));
    const found = cases.map(item => ({
      key: `case:${item._id}`, to: `/cases/${item._id}`, label: item.title,
      detail: [item.code, item.propertyCode, item.unitCode].filter(Boolean).join(" · "), icon: FileText,
    }));
    const all = term.length >= 2
      ? [{ key: "search", to: `/cases?search=${encodeURIComponent(term)}`, label: text(`Tìm “${term}” trong hàng đợi hồ sơ`, `Search the case queue for “${term}”`), icon: Search }]
      : [];
    return [...found, ...pages, ...all];
  }, [cases, destinations, term, text]);

  useEffect(() => { setActive(0); }, [term, cases.length]);

  function open(entry: Entry | undefined) {
    if (!entry) return;
    onClose();
    navigate(entry.to);
  }

  function handleKey(event: React.KeyboardEvent) {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive(value => Math.min(value + 1, entries.length - 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(value => Math.max(value - 1, 0)); }
    else if (event.key === "Enter") { event.preventDefault(); open(entries[active]); }
  }

  const firstPage = entries.findIndex(entry => entry.key.startsWith("page:"));
  return (
    <dialog
      ref={dialogRef}
      className="command-palette"
      aria-label={text("Đi nhanh", "Quick jump")}
      onCancel={onClose}
      onClick={event => { if (event.target === dialogRef.current) onClose(); }}
    >
      <div className="command-palette-body" onKeyDown={handleKey}>
        <label className="command-palette-input">
          <Search size={18} aria-hidden="true" />
          <input
            autoFocus
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder={text("Gõ tên trang, mã hồ sơ hoặc nội dung…", "Type a page, case ID or keyword…")}
            aria-label={text("Tìm trang hoặc hồ sơ", "Find a page or case")}
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={entries[active] ? `command-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
          <kbd>Esc</kbd>
        </label>
        <ul id="command-palette-list" role="listbox" className="command-palette-list">
          {entries.map((entry, index) => {
            const Icon = entry.icon;
            return (
              <li key={entry.key} role="presentation">
                {index === 0 && entry.key.startsWith("case:") ? <p className="command-palette-group">{text("Hồ sơ", "Cases")}</p> : null}
                {index === firstPage ? <p className="command-palette-group">{text("Trang", "Pages")}</p> : null}
                <button
                  type="button"
                  id={`command-${index}`}
                  role="option"
                  aria-selected={index === active}
                  className={index === active ? "active" : ""}
                  onMouseMove={() => setActive(index)}
                  onClick={() => open(entry)}
                >
                  <Icon size={17} aria-hidden="true" />
                  <span className="command-palette-label"><strong>{entry.label}</strong>{entry.detail ? <small>{entry.detail}</small> : null}</span>
                  {index === active ? <CornerDownLeft size={15} aria-hidden="true" /> : null}
                </button>
              </li>
            );
          })}
          {!entries.length ? <li className="command-palette-empty" role="presentation">{searching ? text("Đang tìm…", "Searching…") : text("Không có kết quả phù hợp.", "No matches.")}</li> : null}
        </ul>
        <footer className="command-palette-hint" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd>{text("di chuyển", "move")}</span>
          <span><kbd>Enter</kbd>{text("mở", "open")}</span>
          <span>{searching ? text("Đang tìm hồ sơ…", "Searching cases…") : text("Gõ từ 2 ký tự để tìm hồ sơ", "Type 2+ characters to search cases")}</span>
        </footer>
      </div>
    </dialog>
  );
}
