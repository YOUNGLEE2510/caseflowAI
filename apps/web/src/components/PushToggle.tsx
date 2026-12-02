import { useEffect, useState } from "react";
import { useLocale } from "../i18n";
import { loadPushSettings, pushOwner, pushSupported, registerDevice, unregisterDevice, type PushSettings } from "../push";

/** Footer of the notification popover: turns phone/desktop alerts on or off for this browser. */
export function PushToggle({ userId }: { userId: string }) {
  const { text } = useLocale();
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [on, setOn] = useState(() => pushSupported() && Notification.permission === "granted" && pushOwner() === userId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    // If the settings cannot be read the row stays hidden; the notification list reports connection errors.
    loadPushSettings().then(value => { if (active) setSettings(value); }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  if (!settings?.enabled) return null;

  const supported = pushSupported();
  const blocked = supported && Notification.permission === "denied";

  async function toggle() {
    if (!settings?.enabled) return;
    setBusy(true);
    setError("");
    try {
      if (on) {
        await unregisterDevice(settings);
        setOn(false);
      } else if (await Notification.requestPermission() === "granted") {
        await registerDevice(settings, userId);
        setOn(true);
      }
    } catch {
      setError(text("Chưa thực hiện được. Kiểm tra mạng rồi thử lại.", "That did not work. Check your connection and try again."));
    } finally {
      setBusy(false);
    }
  }

  const status = !supported
    ? text("Trình duyệt này không hỗ trợ thông báo đẩy.", "This browser does not support push notifications.")
    : blocked
      ? text("Trình duyệt đang chặn thông báo. Hãy cho phép trong cài đặt trang.", "Notifications are blocked. Allow them in the site settings.")
      : on
        ? text("Máy này báo khi có việc được giao hoặc hồ sơ khẩn cấp.", "This device alerts you to new assignments and urgent cases.")
        : text("Báo trên máy này khi có việc được giao hoặc hồ sơ khẩn cấp.", "Get alerts here for new assignments and urgent cases.");

  return <div className="notification-push">
    <p role="status">{status}</p>
    {supported && !blocked ? <button type="button" className="button button-secondary" onClick={() => void toggle()} disabled={busy} aria-pressed={on}>
      {busy ? text("Đang xử lý…", "Working…") : on ? text("Tắt thông báo đẩy", "Turn off push") : text("Bật thông báo đẩy", "Turn on push")}
    </button> : null}
    {error ? <p className="notification-push-error" role="alert">{error}</p> : null}
  </div>;
}
