import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useLocale, type Locale } from "../i18n";
import "./motion/uxTokens.css";
import "./LocaleSwitcher.css";

const LANGUAGES: Array<{ value: Locale; name: string; code: string; lang: string }> = [
  { value: "vi", name: "Tiếng Việt", code: "VI", lang: "vi" },
  { value: "en", name: "English", code: "EN", lang: "en" },
];

export function LocaleSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, text } = useLocale();
  const id = useId();
  const clipId = `u448-${id.replace(/[^a-zA-Z0-9_-]/g, "")}-c`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [outgoing, setOutgoing] = useState<string | null>(null);
  const [spin, setSpin] = useState(0);
  const [announce, setAnnounce] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const labelRef = useRef<HTMLSpanElement>(null);
  const currentRef = useRef<HTMLSpanElement>(null);
  const current = LANGUAGES.find(item => item.value === locale) || LANGUAGES[0];
  const shown = compact ? current.code : current.name;
  const lastShown = useRef(shown);

  useLayoutEffect(() => {
    if (labelRef.current && currentRef.current) labelRef.current.style.width = `${currentRef.current.offsetWidth}px`;
  });
  useEffect(() => {
    if (lastShown.current === shown) return;
    setOutgoing(lastShown.current);
    lastShown.current = shown;
    const timer = window.setTimeout(() => setOutgoing(null), 420);
    return () => window.clearTimeout(timer);
  }, [shown]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function openList() {
    setActive(Math.max(0, LANGUAGES.findIndex(item => item.value === locale)));
    setOpen(true);
    requestAnimationFrame(() => listRef.current?.focus({ preventScroll: true }));
  }
  function close(back: boolean) {
    setOpen(false);
    if (back) buttonRef.current?.focus({ preventScroll: true });
  }
  function pick(index: number) {
    close(true);
    const next = LANGUAGES[index];
    if (!next || next.value === locale) return;
    setSpin(count => count + 1);
    setAnnounce(next.value === "vi" ? `Ngôn ngữ: ${next.name}` : `Language: ${next.name}`);
    setLocale(next.value);
  }
  function onListKey(event: KeyboardEvent<HTMLUListElement>) {
    const count = LANGUAGES.length;
    if (event.key === "ArrowDown") { event.preventDefault(); setActive(index => (index + 1) % count); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive(index => (index - 1 + count) % count); }
    else if (event.key === "Home") { event.preventDefault(); setActive(0); }
    else if (event.key === "End") { event.preventDefault(); setActive(count - 1); }
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pick(active); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === "Tab") setOpen(false);
  }

  const label = text("Ngôn ngữ", "Language");
  return (
    <div className={`locale-menu u448 cf-ux ${compact ? "is-compact" : ""} ${open ? "is-open" : ""}`} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="u448-b"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-p`}
        aria-label={compact ? `${current.code} — ${label}: ${current.name}` : `${label}: ${current.name}`}
        title={`${label}: ${current.name}`}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={event => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); openList(); } }}
      >
        <span className={`u448-g ${spin ? "is-spin" : ""}`} key={spin} aria-hidden="true">
          <svg viewBox="0 0 22 22">
            <defs><clipPath id={clipId}><circle cx="11" cy="11" r="8.6" /></clipPath></defs>
            <circle cx="11" cy="11" r="8.6" />
            <g clipPath={`url(#${clipId})`}>
              <g className="mer"><path d="M-13 2.4c-4.2 2.6-4.2 14.6 0 17.2M-13 2.4c4.2 2.6 4.2 14.6 0 17.2M-5 2.4c-4.2 2.6-4.2 14.6 0 17.2M-5 2.4c4.2 2.6 4.2 14.6 0 17.2M3 2.4c-4.2 2.6-4.2 14.6 0 17.2M3 2.4c4.2 2.6 4.2 14.6 0 17.2M11 2.4c-4.2 2.6-4.2 14.6 0 17.2M11 2.4c4.2 2.6 4.2 14.6 0 17.2M19 2.4c-4.2 2.6-4.2 14.6 0 17.2M19 2.4c4.2 2.6 4.2 14.6 0 17.2M27 2.4c-4.2 2.6-4.2 14.6 0 17.2M27 2.4c4.2 2.6 4.2 14.6 0 17.2" /></g>
              <path d="M2.6 8.2h16.8M2.6 13.8h16.8" />
            </g>
          </svg>
        </span>
        <span className="u448-lb" ref={labelRef} aria-hidden="true">
          {outgoing !== null ? <span key={`out-${outgoing}`} className="is-out">{outgoing}</span> : null}
          <span key={`in-${shown}`} ref={currentRef} lang={current.lang} className={outgoing !== null ? "is-in" : undefined}>{shown}</span>
        </span>
        <svg className="u448-cv" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.6 6 7.6l3-3" /></svg>
      </button>
      <ul
        ref={listRef}
        className="u448-p"
        id={`${id}-p`}
        role="listbox"
        aria-label={label}
        tabIndex={-1}
        aria-activedescendant={open ? `${id}-o${active}` : undefined}
        onKeyDown={onListKey}
        inert={!open}
      >
        {LANGUAGES.map((item, index) => (
          <li
            key={item.value}
            id={`${id}-o${index}`}
            className={`u448-o ${open && index === active ? "is-act" : ""}`}
            role="option"
            lang={item.lang}
            aria-selected={item.value === locale}
            style={{ "--i": index } as CSSProperties}
            onClick={() => pick(index)}
            onPointerEnter={() => { if (open) setActive(index); }}
          >
            <span>{item.name}</span><em>{item.code}</em>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5" /></svg>
          </li>
        ))}
      </ul>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
    </div>
  );
}
