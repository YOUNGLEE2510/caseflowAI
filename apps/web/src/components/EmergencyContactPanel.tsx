import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { useApiData } from "../hooks/useApiData";
import { useLocale } from "../i18n";

/** The number residents are told to call when there is immediate danger. */
export function EmergencyContactPanel() {
  const { text } = useLocale();
  const { data, error } = useApiData<{ emergencyPhone?: string }>("/rental/catalog");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => { setPhone(data?.emergencyPhone || ""); }, [data]);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      await api("/rental/emergency-contact", { method: "PUT", body: JSON.stringify({ phone }) });
      setMessage(text("Đã lưu.", "Saved."));
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : text("Chưa lưu được.", "Could not save."));
    } finally { setBusy(false); }
  }

  return <section className="panel emergency-contact">
    <h2>{text("Số khẩn cấp", "Emergency line")}</h2>
    <p>{text("Hiện cho người thuê khi báo sự cố. Để trống nếu chưa có.", "Shown to residents when they report a problem. Leave empty if there is none.")}</p>
    <form className="button-row" onSubmit={save}>
      <label className="field"><span>{text("Số điện thoại", "Phone number")}</span>
        <input type="tel" maxLength={20} value={phone} disabled={!data} onChange={event => setPhone(event.target.value)} /></label>
      <button className="button button-primary button-small" disabled={busy || !data}>{text("Lưu số", "Save number")}</button>
    </form>
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
