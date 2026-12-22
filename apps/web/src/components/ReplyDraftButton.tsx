import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../api";
import { useLocale } from "../i18n";

interface Response {
  recommendation: {
    _id: string;
    items: Array<{ _id: string; action: string; content?: string }>;
    citations: Array<{ id: string; title: string }>;
    generationReason?: string;
  } | null;
  hidden?: boolean;
}

/** Puts a cited draft into the reply box. Staff edit it and press send themselves. */
export function ReplyDraftButton({ caseId, disabled, hasText, getText, onDraft }: {
  caseId: string;
  disabled: boolean;
  hasText: boolean;
  /** Current reply box content, read when the draft arrives: typing during drafting must not be lost. */
  getText: () => string;
  onDraft: (value: string) => void;
}) {
  const { text } = useLocale();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // A draft that arrived after the person started typing waits here until they choose what to do with it.
  const [pending, setPending] = useState<{ value: string; decisionPath: string } | null>(null);
  // Only offered when a model is configured for this organisation; otherwise the page is unchanged.
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ generation: boolean }>("/knowledge/capabilities")
      .then(result => { if (active) setAvailable(Boolean(result.generation)); })
      .catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);

  function applyDraft(value: string, decisionPath: string) {
    onDraft(value);
    setPending(null);
    void api(decisionPath, { method: "PATCH", body: JSON.stringify({ decision: "accepted" }) }).catch(() => undefined);
  }

  function dismissDraft(decisionPath: string) {
    setPending(null);
    setNote(text("Đã bỏ qua bản nháp AI.", "AI draft dismissed."));
    void api(decisionPath, { method: "PATCH", body: JSON.stringify({ decision: "dismissed" }) }).catch(() => undefined);
  }

  async function draft() {
    const before = getText();
    setBusy(true);
    setNote("");
    setPending(null);
    try {
      const { recommendation } = await api<Response>("/recommendations", { method: "POST", body: JSON.stringify({ caseId }) });
      const item = recommendation?.items.find(entry => entry.action === "draft_reply" && entry.content);
      if (!recommendation || !item?.content) {
        const reason = recommendation?.generationReason;
        setNote(reason === "no_sources" ? text("Chưa soạn được: kho tri thức chưa có tài liệu đã duyệt phù hợp với hồ sơ này.", "No draft: no approved document matches this case.")
          : reason === "quota_exhausted" ? text("Chưa soạn được: đã dùng hết lượt gọi mô hình (theo phút hoặc theo ngày). Thử lại sau ít phút.", "No draft: the model allowance is used up for now. Try again in a few minutes.")
          : reason === "case_closed" ? text("Hồ sơ đã giải quyết nên không soạn câu trả lời mới.", "The case is resolved, so no new reply is drafted.")
          : reason === "disabled" ? text("Tổ chức chưa bật soạn câu trả lời bằng mô hình.", "Drafting with a model is not enabled for this organization.")
          : reason ? text("Chưa soạn được: mô hình chưa trả lời hợp lệ. Bấm thử lại.", "No draft: the model did not give a usable answer. Try again.")
          : text("Chưa soạn được: không có tài liệu phù hợp, mô hình không trả lời hoặc đã hết hạn mức.", "No draft: no matching document, the model did not answer, or the allowance is used up."));
        return;
      }
      // Source markers are for staff; the resident should not receive "[S1]".
      const value = item.content.replace(/\s*\[S\d+\]/g, "").trim();
      const sources = `${text("Đã soạn từ", "Drafted from")}: ${recommendation.citations.map(source => source.title).join("; ")}.`;
      const decisionPath = `/recommendations/${recommendation._id}/items/${item._id}`;
      if (getText() !== before) {
        setPending({ value, decisionPath });
        setNote(`${sources} ${text("Bạn đã gõ thêm trong lúc chờ nên bản nháp chưa được chèn.", "You typed while it was drafting, so the draft was not inserted.")}`);
      } else {
        applyDraft(value, decisionPath);
        setNote(`${sources} ${text("Kiểm tra trước khi gửi.", "Check before sending.")}`);
      }
    } catch (error) {
      setNote(error instanceof Error ? error.message : text("Chưa soạn được câu trả lời.", "Could not draft a reply."));
    } finally {
      setBusy(false);
    }
  }

  if (!available) return null;

  return <div className="reply-draft">
    <button type="button" className="button button-secondary button-small" disabled={disabled || busy || hasText} onClick={() => void draft()}>
      <Sparkles size={15} aria-hidden="true" />{busy ? text("Đang soạn", "Drafting") : text("Soạn trả lời từ kho tri thức", "Draft from the knowledge base")}
    </button>
    {/* Never overwrite what someone has typed. */}
    {hasText && !note ? <span>{text("Xóa nội dung đang viết để soạn nháp.", "Clear the box to draft.")}</span> : null}
    {note ? <span role="status">{note}</span> : null}
    {pending ? <>
      <button type="button" className="button button-secondary button-small" onClick={() => { applyDraft(pending.value, pending.decisionPath); }}>{text("Thay bằng bản nháp", "Replace with draft")}</button>
      <button type="button" className="button button-secondary button-small" onClick={() => { applyDraft(`${getText().trimEnd()}\n\n${pending.value}`, pending.decisionPath); }}>{text("Chèn vào cuối", "Append draft")}</button>
      <button type="button" className="button button-secondary button-small" onClick={() => { dismissDraft(pending.decisionPath); }}>{text("Bỏ qua", "Dismiss")}</button>
    </> : null}
  </div>;
}
