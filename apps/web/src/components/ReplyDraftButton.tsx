import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../api";
import { useLocale } from "../i18n";

interface Response {
  recommendation: {
    _id: string;
    items: Array<{ _id: string; action: string; content?: string }>;
    citations: Array<{ id: string; title: string }>;
  } | null;
  hidden?: boolean;
}

/** Puts a cited draft into the reply box. Staff edit it and press send themselves. */
export function ReplyDraftButton({ caseId, disabled, hasText, onDraft }: {
  caseId: string;
  disabled: boolean;
  hasText: boolean;
  onDraft: (value: string) => void;
}) {
  const { text } = useLocale();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Only offered when a model is configured for this organisation; otherwise the page is unchanged.
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ generation: boolean }>("/knowledge/capabilities")
      .then(result => { if (active) setAvailable(Boolean(result.generation)); })
      .catch(() => { if (active) setAvailable(false); });
    return () => { active = false; };
  }, []);

  async function draft() {
    setBusy(true);
    setNote("");
    try {
      const { recommendation } = await api<Response>("/recommendations", { method: "POST", body: JSON.stringify({ caseId }) });
      const item = recommendation?.items.find(entry => entry.action === "draft_reply" && entry.content);
      if (!recommendation || !item?.content) {
        setNote(text("Chưa soạn được: không có tài liệu phù hợp, mô hình không trả lời hoặc đã hết hạn mức.", "No draft: no matching document, the model did not answer, or the allowance is used up."));
        return;
      }
      // Source markers are for staff; the resident should not receive "[S1]".
      onDraft(item.content.replace(/\s*\[S\d+\]/g, "").trim());
      setNote(`${text("Đã soạn từ", "Drafted from")}: ${recommendation.citations.map(source => source.title).join("; ")}. ${text("Kiểm tra trước khi gửi.", "Check before sending.")}`);
      // Counted like accepting it in the suggestions panel; a failure here must not lose the draft.
      void api(`/recommendations/${recommendation._id}/items/${item._id}`, { method: "PATCH", body: JSON.stringify({ decision: "accepted" }) }).catch(() => undefined);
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
  </div>;
}
