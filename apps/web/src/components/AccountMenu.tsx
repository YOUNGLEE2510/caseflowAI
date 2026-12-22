import { jobTitle } from "../utils/labels";
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { LogOut, ShieldCheck, UserRound } from "lucide-react";
import { useLocale } from "../i18n";
import type { User } from "../types";
import { Avatar } from "./ui";
import "./motion/uxTokens.css";
import "./AccountMenu.css";

export function AccountMenu({ user, onSignOut }: { user: User | null; onSignOut: () => void }) {
  const { text, locale } = useLocale();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<Array<HTMLElement | null>>([]);
  const menuId = useId();

  useEffect(() => { setOpen(false); }, [location.pathname, location.hash]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);

  function focusItem(index: number) {
    const items = itemRefs.current.filter(Boolean) as HTMLElement[];
    items[(index + items.length) % items.length]?.focus({ preventScroll: true });
  }
  function openAt(index: number) {
    setOpen(true);
    requestAnimationFrame(() => focusItem(index));
  }
  function close(back: boolean) {
    setOpen(false);
    if (back) buttonRef.current?.focus({ preventScroll: true });
  }
  function onButtonKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); openAt(event.key === "ArrowDown" ? 0 : -1); }
    else if (event.key === "Escape" && open) { event.stopPropagation(); close(false); }
  }
  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    const items = itemRefs.current.filter(Boolean) as HTMLElement[];
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") { event.preventDefault(); focusItem(index + 1); }
    else if (event.key === "ArrowUp") { event.preventDefault(); focusItem(index - 1); }
    else if (event.key === "Home") { event.preventDefault(); focusItem(0); }
    else if (event.key === "End") { event.preventDefault(); focusItem(-1); }
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (event.key === "Tab") setOpen(false);
  }

  const role = jobTitle(user?.title || user?.role || "", locale);
  return (
    <div className={`account-menu u408 cf-ux ${open ? "is-open" : ""}`} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="user-summary u408-tr"
        title={text("Menu tài khoản", "Account menu")}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(current => !current)}
        onKeyDown={onButtonKey}
      >
        <Avatar name={user?.name || ""} color={user?.avatarColor} size="small" />
        <span>
          <strong>{user?.name}</strong>
          <small>{role}</small>
        </span>
      </button>
      <div className="u408-m" id={menuId} role="menu" aria-label={text("Menu tài khoản", "Account menu")} onKeyDown={onMenuKey} inert={!open}>
        <div className="u408-hd" role="presentation" style={{ "--i": 0 } as CSSProperties}>
          <b>{user?.name}</b>
          <span>{user?.email || role}</span>
        </div>
        <Link ref={node => { itemRefs.current[0] = node; }} className="u408-it" role="menuitem" tabIndex={-1} to="/profile" style={{ "--i": 1 } as CSSProperties} onClick={() => close(false)}>
          <UserRound strokeWidth={1.6} aria-hidden="true" /><span>{text("Hồ sơ cá nhân", "My profile")}</span>
        </Link>
        <Link ref={node => { itemRefs.current[1] = node; }} className="u408-it" role="menuitem" tabIndex={-1} to="/profile#account-security" style={{ "--i": 2 } as CSSProperties} onClick={() => close(false)}>
          <ShieldCheck strokeWidth={1.6} aria-hidden="true" /><span>{text("Bảo mật tài khoản", "Account security")}</span>
        </Link>
        <div className="u408-hr" role="separator" style={{ "--i": 3 } as CSSProperties} />
        <button ref={node => { itemRefs.current[2] = node; }} type="button" className="u408-it is-out" role="menuitem" tabIndex={-1} style={{ "--i": 4 } as CSSProperties}
          onClick={() => { close(true); onSignOut(); }}>
          <LogOut strokeWidth={1.6} aria-hidden="true" /><span>{text("Đăng xuất", "Sign out")}</span>
        </button>
      </div>
    </div>
  );
}
