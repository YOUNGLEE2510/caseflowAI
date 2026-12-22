import { useEffect, useRef, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { useLocale } from "../../i18n";
import { shrinkImage } from "../../utils/shrinkImage";
import "../motion/uxTokens.css";
import "./FileUploadArea.css";

const TAG_COLORS: Record<string, string> = { pdf: "#E5484D", png: "#8E4EC6", jpg: "#0090FF", jpeg: "#0090FF", doc: "#2B63D9", docx: "#2B63D9", xlsx: "#1D7A46", zip: "#C27A12" };
const reducedMotion = () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
const sizeLabel = (bytes: number) => bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

export function FileUploadArea({
  files,
  onFilesChange,
  accept = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg",
  // The hosted version refuses requests above about 4.5 MB.
  maxSizeMB = 4,
  label = "Đính kèm tài liệu liên quan",
  helperText = `PDF, DOCX, XLSX, PNG hoặc JPG · tối đa ${maxSizeMB} MB mỗi tệp, ảnh lớn được tự thu nhỏ`,
  selectLabel = "Chọn tệp",
  removeLabel = "Xóa tệp"
}: {
  files: File[];
  onFilesChange: (files: File[]) => void;
  accept?: string;
  maxSizeMB?: number;
  label?: string;
  helperText?: string;
  selectLabel?: string;
  removeLabel?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [added, setAdded] = useState<{ files: File[]; phase: "done" | "out"; key: number } | null>(null);
  const [announce, setAnnounce] = useState("");
  const dragDepth = useRef(0);
  const timers = useRef<number[]>([]);
  const { text } = useLocale();
  // Shrinking takes a moment, so add to the list as it is then, not as it was when the files were picked.
  const latestFiles = useRef(files);
  latestFiles.current = files;

  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  function showAdded(list: File[]) {
    timers.current.forEach(window.clearTimeout);
    const fast = reducedMotion();
    setAdded({ files: list, phase: "done", key: Date.now() });
    setAnnounce(list.length === 1
      ? text(`Đã thêm ${list[0].name}`, `Added ${list[0].name}`)
      : text(`Đã thêm ${list.length} tệp`, `Added ${list.length} files`));
    timers.current = [
      window.setTimeout(() => setAdded(current => current && { ...current, phase: "out" }), fast ? 900 : 2600),
      window.setTimeout(() => setAdded(null), fast ? 1000 : 2950),
    ];
  }

  async function handleFiles(newFiles: FileList | null) {
    if (!newFiles) return;
    const picked = Array.from(newFiles);
    if (inputRef.current) inputRef.current.value = "";
    const allowed = accept.split(",").map((extension) => extension.trim().toLowerCase());
    const valid = (await Promise.all(picked.map(shrinkImage))).filter(
      (file) =>
        file.size > 0 &&
        file.size <= maxSizeMB * 1024 * 1024 &&
        allowed.some((extension) => file.name.toLowerCase().endsWith(extension))
    );
    setFileError(
      valid.length !== picked.length
        ? text(
            `Một số tệp rỗng, vượt quá ${maxSizeMB} MB hoặc không đúng định dạng.`,
            `Some files are empty, larger than ${maxSizeMB} MB, or have an unsupported format.`
          )
        : ""
    );
    onFilesChange([...latestFiles.current, ...valid]);
    if (valid.length) showAdded(valid);
  }

  function removeFile(index: number) {
    onFilesChange(files.filter((_, i) => i !== index));
  }

  return (
    <div className="file-upload-area">
      <div className={`u432 cf-ux ${dragging ? "is-drag" : ""} ${added ? "is-up is-done" : ""} ${added?.phase === "out" ? "is-out" : ""}`}>
        <div
          className="u432-dz"
          role="button"
          tabIndex={0}
          aria-label={`${label}. ${helperText}`}
          onClick={(event) => { if (event.target !== inputRef.current) inputRef.current?.click(); }}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); inputRef.current?.click(); } }}
          onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDragging(true); }}
          onDragOver={(event) => { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; }}
          onDragLeave={() => { dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragging(false); }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            setDragging(false);
            handleFiles(event.dataTransfer.files);
          }}
        >
          <div className="u432-idle">
            <span className="u432-ar" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 16V5M7 9.5 12 4.5l5 5" /><path d="M5 15v2.5A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5V15" /></svg></span>
            <b>{label}</b><b aria-hidden="true">{text("Thả để thêm tệp", "Let go to add")}</b>
            <small>
              {text("Kéo tệp vào đây hoặc ", "Drag files here or ")}
              <button type="button" className="u432-br" tabIndex={-1} onClick={(event) => { event.stopPropagation(); inputRef.current?.click(); }}>{selectLabel.toLowerCase()}</button>
              <br />{helperText}
            </small>
          </div>
          <div className="u432-up" aria-hidden="true">
            {added ? <>
              <div className="u432-st" key={added.key}>
                <svg className="u432-ring" viewBox="0 0 100 100"><circle className="tk" cx="50" cy="50" r="46" /><circle className="pg" cx="50" cy="50" r="46" /></svg>
                <svg className="u432-doc" viewBox="0 0 50 62" style={{ "--c": TAG_COLORS[(/\.([a-z0-9]+)$/i.exec(added.files[0].name)?.[1] || "").toLowerCase()] || "#6B7280" } as CSSProperties}>
                  <path className="pp" d="M6 1h26l15 15v39a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6V7a6 6 0 0 1 6-6z" />
                  <path className="fd" d="M32 1v10a5 5 0 0 0 5 5h10z" />
                  <rect className="ln" x="9" y="22" width="24" height="3" rx="1.5" />
                  <rect className="ln" x="9" y="29" width="30" height="3" rx="1.5" />
                  <rect className="tg" x="-4" y="40" width="28" height="14" rx="3.5" />
                  <text x="10" y="50" textAnchor="middle">{((/\.([a-z0-9]+)$/i.exec(added.files[0].name)?.[1]) || "file").slice(0, 4).toUpperCase()}</text>
                </svg>
                <span className="u432-ok"><svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
              </div>
              <p className="u432-nm">
                {added.files.length === 1 ? added.files[0].name : text(`${added.files.length} tệp`, `${added.files.length} files`)}
                {" "}<small>· {added.files.length === 1 ? sizeLabel(added.files[0].size) : text("đã thêm", "added")}</small>
              </p>
            </> : null}
          </div>
          <input
            ref={inputRef}
            type="file"
            accept={accept}
            multiple
            hidden
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
        <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
      </div>
      {fileError ? (
        <p role="alert" className="field-error">
          {fileError}
        </p>
      ) : null}
      {files.length > 0 ? (
        <div className="file-upload-list">
          {files.map((file, i) => (
            <div key={`${file.name}-${i}`} className="file-upload-item">
              <span>{file.name}</span>
              <span className="file-size">{(file.size / 1024).toFixed(0)} KB</span>
              <button
                type="button"
                className="icon-button"
                onClick={(event) => {
                  event.stopPropagation();
                  removeFile(i);
                }}
                aria-label={`${removeLabel}: ${file.name}`}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export { EmailField } from "./EmailField";
