import { useEffect, useId, useRef, useState } from "react";
import { useLocale } from "../../i18n";
import "../motion/uxTokens.css";
import "./EmailField.css";

type State = "idle" | "err" | "ok";
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

export function EmailField({ label, value, onChange, required, disabled, autoComplete, helpText, okText, className = "" }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean;
  autoComplete?: string; helpText?: string; okText?: string; className?: string;
}) {
  const { text } = useLocale();
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const timer = useRef(0);
  const [focused, setFocused] = useState(false);
  const [state, setState] = useState<State>("idle");
  const [shake, setShake] = useState(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  function check(next = value) {
    const trimmed = next.trim();
    const result: State = !trimmed ? "idle" : EMAIL.test(trimmed) ? "ok" : "err";
    setState(result);
    if (result === "err") setShake(count => count + 1);
  }

  return (
    <div className={`field u434 cf-ux ${className}`} data-s={state}>
      <label htmlFor={id}>{label}</label>
      <div
        className={`u434-f ${focused ? "is-focus" : ""} ${state === "ok" ? "is-ok" : ""} ${state === "err" ? `is-err ${shake % 2 ? "shake-a" : "shake-b"}` : ""} ${disabled ? "is-disabled" : ""}`}
        onClick={() => inputRef.current?.focus({ preventScroll: true })}
      >
        <input
          ref={inputRef}
          id={id}
          className="u434-in"
          type="email"
          value={value}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          spellCheck={false}
          aria-invalid={state === "err"}
          aria-describedby={`${id}-m`}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); window.clearTimeout(timer.current); check(); }}
          onChange={event => {
            const next = event.target.value;
            onChange(next);
            window.clearTimeout(timer.current);
            if (state !== "idle") setState("idle");
            timer.current = window.setTimeout(() => check(next), reducedMotion() ? 300 : 800);
          }}
        />
      </div>
      <p className={`u434-msg ${helpText ? "has-help" : ""}`} id={`${id}-m`} aria-live="polite">
        <span className="h" aria-hidden={state !== "idle"}>{helpText || ""}</span>
        <span className="e" aria-hidden={state !== "err"}>{state === "err" ? text("Email chưa đúng định dạng", "That doesn’t look like an email") : "\u00a0"}</span>
        <span className="s" aria-hidden={state !== "ok"}>{okText || ""}</span>
      </p>
    </div>
  );
}
