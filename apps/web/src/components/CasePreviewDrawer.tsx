import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { Link } from "react-router-dom";
import { useLocale } from "../i18n";
import type { CaseRecord, CaseStatus } from "../types";
import { PriorityBadge, StatusBadge, formatRelative } from "./ui";
import { categoryLabels } from "../utils/labels";
import { dueInfo } from "../utils/due";

/**
 * Side panel with the facts staff compare while working a queue. It reads the row that is already
 * loaded, so opening it costs no request; the full case page stays one link away.
 */
export function CasePreviewDrawer({ item, showRequester, onClose }: { item: CaseRecord; showRequester: boolean; onClose: () => void }) {
  const { locale, text } = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const due = dueInfo(item, locale, text);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current!;
    dialog.showModal();
    return () => {
      dialog.close();
      previousFocus?.focus();
    };
  }, []);
  const location = [item.propertyCode, item.unitCode, item.assetCode].filter(Boolean).join(" · ");
  const rows: Array<[string, string | undefined]> = [
    [text("Nhóm dịch vụ", "Service"), categoryLabels[item.category]?.[locale] || item.category],
    [text("Đơn vị", "Team"), item.team],
    [text("Phụ trách", "Assignee"), item.assigneeName || text("Chưa phân công", "Unassigned")],
    ...(showRequester ? [[text("Người yêu cầu", "Requester"), item.requesterName] as [string, string]] : []),
    [text("Vị trí", "Location"), location || undefined],
    [text("Cập nhật", "Updated"), formatRelative(item.updatedAt)]
  ];
  return <dialog ref={ref} className="case-drawer" aria-labelledby={titleId} onCancel={onClose}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <header>
      <div><span className="case-code">{item.code}</span><h2 id={titleId}>{item.title}</h2></div>
      <button type="button" className="icon-button" aria-label={text("Đóng", "Close")} title={text("Đóng", "Close")} onClick={onClose}><X size={20} /></button>
    </header>
    <div className="case-drawer-badges">
      <StatusBadge status={item.status as CaseStatus} /><PriorityBadge priority={item.priority} />
      {due ? <span className={`due-cell due-${due.tone}`}><b>{due.label}</b>{due.detail ? <small>{due.detail}</small> : null}</span> : null}
    </div>
    <dl>{rows.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {item.description ? <p className="case-drawer-description">{item.description.length > 600 ? `${item.description.slice(0, 600)}…` : item.description}</p> : null}
    <footer><Link className="button button-primary" to={`/cases/${item._id}`}>{text("Mở hồ sơ đầy đủ", "Open full case")}</Link></footer>
  </dialog>;
}
