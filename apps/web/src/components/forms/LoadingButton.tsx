import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import "../motion/uxTokens.css";
import "./LoadingButton.css";

type State = "idle" | "busy" | "ok";
const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export function LoadingButton({ children, onRun, disabled, busyLabel, doneLabel }: {
  children: ReactNode; onRun: () => Promise<boolean>; disabled?: boolean; busyLabel: string; doneLabel: string;
}) {
  const [state, setState] = useState<State>("idle");
  const [grow, setGrow] = useState(false);
  const [down, setDown] = useState(false);
  const [announce, setAnnounce] = useState("");
  const labelRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const full = useRef(0);
  const timers = useRef<number[]>([]);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; timers.current.forEach(window.clearTimeout); };
  }, []);
  useLayoutEffect(() => {
    if (state !== "idle" || grow || !labelRef.current || !buttonRef.current) return;
    full.current = Math.ceil(labelRef.current.scrollWidth);
    buttonRef.current.style.setProperty("--w", `${full.current}px`);
  });

  const later = (fn: () => void, ms: number) => { timers.current.push(window.setTimeout(() => { if (alive.current) fn(); }, ms)); };
  function backToIdle() {
    setGrow(true);
    setState("idle");
    buttonRef.current?.style.setProperty("--w", `${full.current}px`);
    later(() => setGrow(false), reducedMotion() ? 0 : 700);
  }
  async function run() {
    if (state !== "idle" || disabled) return;
    setDown(false);
    setState("busy");
    buttonRef.current?.style.setProperty("--w", "48px");
    setAnnounce(busyLabel);
    let ok = false;
    try { ok = await onRun(); } catch { ok = false; }
    if (!alive.current) return;
    if (!ok) { setAnnounce(""); backToIdle(); return; }
    setState("ok");
    setAnnounce(doneLabel);
    later(backToIdle, reducedMotion() ? 600 : 1000);
  }

  return (
    <span className="u438 cf-ux">
      <button
        ref={buttonRef}
        type="button"
        className={`u438-b ${down ? "is-down" : ""} ${grow ? "is-grow" : ""}`}
        data-s={state}
        disabled={disabled && state === "idle"}
        aria-busy={state === "busy" || undefined}
        aria-disabled={state !== "idle" || undefined}
        onPointerDown={event => { if (event.button === 0 && state === "idle") setDown(true); }}
        onPointerUp={() => setDown(false)}
        onPointerLeave={() => setDown(false)}
        onPointerCancel={() => setDown(false)}
        onClick={() => void run()}
      >
        <span className="u438-l" ref={labelRef}>{children}</span>
        <i className="u438-sp" aria-hidden="true" />
        <svg className="u438-ck" viewBox="0 0 24 24" aria-hidden="true"><path d="m5.5 12.5 4.5 4.5 8.5-9.5" /></svg>
        <i className="u438-ring" aria-hidden="true" />
      </button>
      <span className="sr-only" aria-live="polite" aria-atomic="true">{announce}</span>
    </span>
  );
}
