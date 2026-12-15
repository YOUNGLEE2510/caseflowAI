import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import "./motion/uxTokens.css";
import "./AssigneeSelect.css";

export interface AssigneeOption { id: string; name: string; detail?: string; color?: string }

const CLOSE_DELAY = 380;
const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const initials = (name: string) => name.split(" ").filter(Boolean).slice(-2).map(part => part[0]).join("").toUpperCase();

function Highlight({ value, query }: { value: string; query: string }) {
  const index = query ? value.toLowerCase().indexOf(query) : -1;
  if (index < 0) return <>{value}</>;
  return <>{value.slice(0, index)}<mark>{value.slice(index, index + query.length)}</mark>{value.slice(index + query.length)}</>;
}

export function AssigneeSelect({ label, value, options, unassignedLabel, searchLabel, noMatchLabel, disabled, onChange }: {
  label: string; value: string; options: AssigneeOption[]; unassignedLabel: string; searchLabel: string; noMatchLabel: string;
  disabled?: boolean; onChange: (id: string | null) => void;
}) {
  const all: AssigneeOption[] = [{ id: "", name: unassignedLabel }, ...options];
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(value);
  const [active, setActive] = useState(-1);
  const [stagger, setStagger] = useState(true);
  const [announce, setAnnounce] = useState("");
  const [swap, setSwap] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef(0);
  const shownValue = useRef(value);
  const focusPending = useRef(false);
  const [alignEnd, setAlignEnd] = useState(false);
  const id = useId();
  const listId = `${id}-lb`;

  const term = query.trim().toLowerCase();
  const shown = all.filter(option => !term || option.name.toLowerCase().includes(term) || (option.detail || "").toLowerCase().includes(term));
  const current = all.find(option => option.id === value) || all[0];

  useEffect(() => {
    if (shownValue.current === value) return;
    shownValue.current = value;
    setPicked(value);
    setSwap(count => count + 1);
  }, [value]);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useLayoutEffect(() => {
    const place = () => {
      const box = rootRef.current?.getBoundingClientRect();
      if (box) setAlignEnd(box.left + Math.max(box.width, 300) > document.documentElement.clientWidth - 12);
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  useEffect(() => {
    if (!disabled && focusPending.current) { focusPending.current = false; buttonRef.current?.focus({ preventScroll: true }); }
  }, [disabled]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function openList() {
    window.clearTimeout(closeTimer.current);
    setQuery("");
    setPicked(value);
    setStagger(true);
    setActive(all.findIndex(option => option.id === value));
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }
  function close(back: boolean) {
    setOpen(false);
    if (!back) return;
    if (buttonRef.current?.disabled) focusPending.current = true;
    else buttonRef.current?.focus({ preventScroll: true });
  }
  function choose(option: AssigneeOption, back: boolean) {
    setPicked(option.id);
    setAnnounce(`${label}: ${option.name}`);
    if (option.id !== value) onChange(option.id || null);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => close(back), reducedMotion() ? 0 : CLOSE_DELAY);
  }
  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    const count = shown.length;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (count) setActive(index => (index + (event.key === "ArrowDown" ? 1 : -1) + count) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (shown[active]) choose(shown[active], true);
    } else if (event.key === "Escape") {
      event.preventDefault(); event.stopPropagation(); close(true);
    } else if (event.key === "Tab") setOpen(false);
  }

  const activeId = shown[active] ? `${id}-o-${shown[active].id || "none"}` : undefined;
  const avatar = (option: AssigneeOption) => option.id
    ? <span className="u430-av" style={{ "--c": option.color || "var(--brand-solid)" } as CSSProperties} aria-hidden="true">{initials(option.name)}</span>
    : <span className="u430-av is-none" aria-hidden="true">–</span>;

  return (
    <div className={`u430 cf-ux ${open ? "is-open" : ""}`} ref={rootRef}>
      <span className="u430-cap" id={`${id}-cap`}>{label}</span>
      <button
        ref={buttonRef}
        type="button"
        className={`u430-tr ${swap ? "is-new" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-cap ${id}-who`}
        title={current.name}
        disabled={disabled}
        onClick={() => (open ? close(true) : openList())}
        onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); openList(); } }}
      >
        <span className="u430-who" id={`${id}-who`} key={swap}>
          {avatar(current)}
          <span className="u430-tx"><b>{current.name}</b>{current.detail ? <small>{current.detail}</small> : null}</span>
        </span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5" /></svg>
      </button>
      <div className={`u430-pop ${alignEnd ? "is-end" : ""}`} inert={!open} onMouseDown={event => { if (event.target !== inputRef.current) event.preventDefault(); }}>
        <label className="u430-s">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
          <input
            ref={inputRef}
            className="u430-q"
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={listId}
            aria-activedescendant={open ? activeId : undefined}
            aria-label={searchLabel}
            placeholder={searchLabel}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={event => { setQuery(event.target.value); setStagger(false); setActive(event.target.value.trim() ? 0 : all.findIndex(option => option.id === picked)); }}
            onKeyDown={onInputKey}
          />
        </label>
        <div className="u430-lb" role="listbox" id={listId} aria-label={label}>
          {shown.length ? shown.map((option, index) => (
            <div
              key={option.id || "none"}
              id={`${id}-o-${option.id || "none"}`}
              role="option"
              aria-selected={option.id === picked}
              className={`u430-o ${index === active ? "is-act" : ""} ${stagger ? "" : "no-stagger"}`}
              style={{ "--i": index } as CSSProperties}
              onPointerMove={() => { if (index !== active) setActive(index); }}
              onClick={() => choose(option, false)}
            >
              {avatar(option)}
              <b><Highlight value={option.name} query={term} /></b>
              {option.detail ? <small>{option.detail}</small> : null}
              <svg className="u430-ck" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
            </div>
          )) : <div className="u430-no">{noMatchLabel}</div>}
        </div>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
    </div>
  );
}
