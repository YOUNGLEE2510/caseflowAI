/**
 * Explainable priority suggestion for an incoming request.
 *
 * There is no labelled priority data yet, so this is a transparent rule layer on top of the
 * ML outputs (category label, related open cases) rather than a trained model. Every
 * suggestion carries the reasons that produced it; staff confirm or change the priority.
 * Requesters cannot set priority themselves, so this suggestion never changes it automatically.
 */
export type Priority = "low" | "normal" | "high" | "urgent";
export interface PrioritySuggestion { priority: Priority; reasons: string[] }

const ORDER: Priority[] = ["low", "normal", "high", "urgent"];

/** Lowercase and strip Vietnamese diacritics so "cháy", "chay" and "CHÁY" all match. */
export function normalizePriorityText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ");
}

// `patterns` run on diacritic-free text; `accented` run on the original lowercase text for words whose
// unaccented form is ambiguous (e.g. "cháy" = burning vs "chạy" = running both become "chay").
interface Signal { level: Priority; reason: string; patterns: RegExp[]; accented?: RegExp[] }
const SIGNALS: Signal[] = [
  {
    level: "urgent",
    reason: "Có dấu hiệu nguy hiểm cháy nổ hoặc điện",
    // "chạm ... giật" stays accented: unaccented "cham ... giat" also matches "chậm, bị giật" (slow, laggy).
    // "cháy" but not "an toàn/phòng/chống cháy" (a topic, not a fire) or a burnt-out part ("cháy sợi đốt", "cháy hẳn").
    accented: [/(?<!(an toàn|phòng|chống) )cháy(?! (sợi|hẳn|bóng|rơ))/, /khói/, /chạm.{0,30}giật/],
    patterns: [
      // Unaccented "bi chay" is also "bị chảy" (water flowing), so only the burning-specific "boc chay" stays here.
      /\bboc chay\b/,
      /\bboc khoi\b/,
      /\bkhoi (den|trang|mu|bay|boc)\b/,
      /mui khet/,
      /tia lua/,
      // Sparks only when tied to wiring; "bếp gas không đánh lửa" is an ordinary appliance fault.
      /(o cam|o dien|cong tac|day dien|cau dao|aptomat).{0,30}(danh lua|toe lua)/,
      /(danh lua|toe lua).{0,30}(o cam|o dien|cong tac|day dien|cau dao|aptomat)/,
      /chap dien/,
      /ro dien/,
      /nhiem dien/,
      /dien giat/,
      /giat dien/,
      /\bte tay\b/,
      /no (tung|bung)/,
    ],
  },
  { level: "urgent", reason: "Nghi rò rỉ khí gas", patterns: [/(ro ri|ro|mui) gas/, /\bgas\b.*\b(ro|mui)\b/] },
  {
    level: "urgent",
    reason: "Có người bị kẹt hoặc bị thương",
    // Accented: unaccented "mac" is also "mặc" (wearing), as in "người lạ mặc áo khoác... thang máy".
    accented: [/(kẹt|mắc)[^.!?\n]{0,30}thang máy/],
    patterns: [
      /\b(ket|mac ket)\b[^.!?\n]{0,30}\bthang may\b/,
      /\bthang may\b[^.!?\n]{0,30}\b(bi ket|ket roi)\b/,
      /\bdung (dot ngot |cung |lai )?(o )?giua hai tang\b/,
      /bi thuong/, /cap cuu/, /\bnga\b.*(chay mau|bat tinh)/,
    ],
  },
  {
    level: "urgent",
    reason: "Nguy cơ ngập hoặc hư hại kết cấu",
    // Structure + damage words are matched with diacritics and a bounded gap: unaccented "tran"/"nut"/"sap"
    // also mean "tràn" (overflow), "nút" (button) and "sắp" (about to).
    accented: [/(trần|tường|ban công|dầm|cột)[^.!?\n]{0,80}(nứt|võng|sập|sụt)/, /(nứt|võng|sập|sụt)[^.!?\n]{0,20}(trần|tường|ban công|dầm|cột)/],
    patterns: [
      /\bngap\b/,
      /nuoc tran (ra|khap|vao)/,
      /(sap|nut|bong|do) (tran|tuong|ban cong)/,
      /\b(tran|tuong|ban cong)\b[^.!?\n]{0,80}\bvong xuong\b/,
      /\bvet nut\b[^.!?\n]{0,60}\bvong\b/,
    ],
  },
  { level: "urgent", reason: "Dấu hiệu cạy phá cửa hoặc đột nhập khẩn cấp", patterns: [/\bcay (cua|khoa|o khoa)\b/, /\bvet (ai |bi )?cay\b/, /\bo khoa\b[^.!?\n]{0,20}\bcay\b/] },
  {
    level: "urgent",
    reason: "Người lạ bám theo hoặc dò hỏi cư dân",
    patterns: [/\b(nguoi|doi tuong) la( mat)?\b[^.!?\n]{0,40}\b(di theo|bam theo|lach|len theo|tra tron|hoi do|hoi tham)\b/, /\bhoi (do |tham )?[^.!?\n]{0,25}\bo can nao\b/],
  },
  {
    level: "high",
    reason: "Mất dịch vụ thiết yếu",
    patterns: [
      /mat (dien|nuoc)/, /(khong|ko|k) co (dien|nuoc)(?! nong)/, /cup (dien|nuoc)/, /cat nuoc/, /mat mang (toan|ca)/,
      /(khong|ko) (co |chay |ra )?(lay )?(mot |1 )?giot( nuoc)? nao/, /\bkho cong\b/,
      /(cau dao|aptomat|\bcb\b)[^.!?\n]{0,30}(nhay|ngat|sap)/,
      /(khong|ko) (vao|ket noi) (duoc|dc) (mang|internet)/, /den[^.!?\n]{0,40}(mau do|do lom|bao do)/,
      // Toilet blocked with water near the rim: it will overflow on the next flush.
      /(sat|gan|gan toi|toi|map me) (mep|vanh|mieng)/,
    ],
  },
  { level: "high", reason: "Ảnh hưởng nhiều căn hoặc khu vực chung", patterns: [/ca (tang|toa|day|khu)/, /toan (bo |)(tang|toa|khu|nha)/, /nhieu (can|phong|ho)/, /cac can (khac|ben canh)/] },
  {
    level: "high",
    reason: "Rò rỉ nước đang tiếp diễn",
    patterns: [
      /ro ri nuoc/, /ro nuoc/, /\bri nuoc\b/, /\bbon rua\b[^.!?\n]{0,20}\b(ro|ri) ra\b/, /nuoc (nho|chay|ri) (xuong|tu tran|ra san)/, /(ong|duong) nuoc.*(vo|bi ro|ro lien)/,
      /\bsan bep\b[^.!?\n]{0,20}\b(uot|nhep)\b/, /\buot\b[^.!?\n]{0,20}\bsan bep\b/, /\b(ri|ro|chay|tran)\b[^.!?\n]{0,25}\bsan bep\b/,
      /chay (nuoc )?(thanh )?vet[^.!?\n]{0,20}tuong/,
    ],
  },
  {
    level: "high",
    reason: "Vấn đề an ninh, ra vào",
    patterns: [
      /(khong|ko) (khoa|vao|mo) duoc (cua|nha|phong)/, /(khoa|cua) (chinh )?(bi )?hong/, /mat (chia )?khoa/, /dot nhap|trom/,
      /cua thoat hiem.*khoa/, /(khoa|xich)[^.!?\n]{0,40}cua thoat hiem/,
      /\bkhoa\b[^.!?\n]{0,30}\bhet pin\b/, /\bdung (o )?ngoai\b/, /(khong|ko) quet (duoc|dc)/, /(khong|ko) nhan the/,
    ],
  },
  // Shared-living complaints (noise, rubbish) are ordinary work, above the "low" default of general support.
  { level: "normal", reason: "Ảnh hưởng sinh hoạt chung", patterns: [/karaoke/, /tieng on|gay on|on ao|mo nhac|nhac (lon|to)/, /\brac\b[^.!?\n]{0,40}\b(chua|khong|ko)( co)?( ai)? (thu|don)/, /boc mui|mui hoi/] },
  { level: "low", reason: "Yêu cầu tư vấn hoặc không gấp", patterns: [/khong gap/, /khi nao tien/, /(gop y|hoi thong tin|thac mac|tu van|de xuat)/, /\bthu tuc\b/, /doi (lai )?(mat khau|pass)/] }
];

const CATEGORY_BASE: Record<string, Priority> = { general_support: "low" };

export function suggestPriority(input: { text: string; category?: string; relatedOpenCases?: number }): PrioritySuggestion {
  const text = normalizePriorityText(input.text);
  const accented = input.text.normalize("NFC").toLowerCase();
  const matched = SIGNALS.filter(signal => signal.patterns.some(pattern => pattern.test(text)) || signal.accented?.some(pattern => pattern.test(accented)));
  const raising = matched.filter(signal => signal.level !== "low");
  let level: Priority = raising.length
    ? raising.reduce<Priority>((top, signal) => ORDER.indexOf(signal.level) > ORDER.indexOf(top) ? signal.level : top, "normal")
    : matched.length ? "low" : CATEGORY_BASE[input.category || ""] || "normal";
  const reasons = (raising.length ? raising : matched).map(signal => signal.reason);
  if ((input.relatedOpenCases || 0) >= 2 && level !== "urgent") {
    level = ORDER[Math.max(ORDER.indexOf("high"), ORDER.indexOf(level) + 1)] as Priority;
    reasons.push(`Có ${input.relatedOpenCases} phản ánh tương tự đang mở, có thể là sự cố chung`);
  }
  if (!reasons.length) reasons.push(level === "low" ? "Nhóm yêu cầu hỗ trợ chung" : "Không phát hiện dấu hiệu khẩn cấp");
  return { priority: level, reasons: [...new Set(reasons)] };
}
