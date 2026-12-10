/**
 * Explainable priority suggestion for an incoming request.
 *
 * This is a transparent rule layer, evaluated against labelled priority data, on top of the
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
// `plainOnly` patterns run only when the whole message is typed without diacritics: there "chay" can only be read
// from context, while an accented message already says "cháy" (burning) or "chạy"/"chảy" (running/flowing).
// `unless` patterns (diacritic-free) cancel a signal, e.g. a stuck lift button is not a trapped person.
// `keepIf` patterns override `unless`: a message that both names a stuck button and says someone is trapped stays urgent.
interface Signal {
  level: Priority; reason: string; patterns: RegExp[]; accented?: RegExp[]; plainOnly?: RegExp[]; unless?: RegExp[]; keepIf?: RegExp[];
}

// Phrases that contain danger words without describing danger: fire-safety topics, a burnt-out part, a negated sign.
// "phòng cháy" alone stays, because "cả phòng cháy rồi" is a room on fire.
const BENIGN_ACCENTED = [
  /phòng (chống )?cháy,? chữa cháy/g, /phòng chống cháy( nổ)?/g, /(diễn tập|tập huấn|quy định|thiết bị|an toàn) (phòng )?cháy( nổ)?/g,
  /(bình|vòi|hệ thống) chữa cháy/g, /chữa cháy/g, /(cửa|tường) chống cháy/g, /chống cháy/g,
  /cháy (sợi đốt|hẳn|bóng|rơ-?le|cầu chì)/g,
  // Extend a negation through an explicit conjunction; a comma alone can start a positive clause.
  /không (thấy|có|ngửi thấy) (khói|cháy|lửa|mùi khét)(\s*,\s*(khói|cháy|lửa|mùi khét))*\s+(hoặc|và|hay)\s+(khói|cháy|lửa|mùi khét)/g,
  /không (thấy|có|ngửi thấy) (khói|cháy|lửa|mùi khét)/g,
];
const BENIGN_PLAIN = [
  /phong (chong )?chay,? chua chay/g, /phong chong chay( no)?/g, /(dien tap|tap huan|quy dinh|thiet bi|an toan) (phong )?chay( no)?/g,
  /(binh|voi|he thong) chua chay/g, /chua chay/g, /(cua|tuong) chong chay/g, /chong chay/g,
  /chay (soi dot|han|bong|ro-?le|cau chi)/g,
  /khong (thay|co|ngui thay) (khoi|chay|lua|mui khet)(\s*,\s*(khoi|chay|lua|mui khet))*\s+(hoac|va|hay)\s+(khoi|chay|lua|mui khet)/g,
  /khong (thay|co|ngui thay) (khoi|chay|lua|mui khet)/g,
];
// A resident who says the alarm is false still needs a same-day check, but not an emergency dispatch.
const FALSE_ALARM = /bao (dong|chay) gia|bao nham|khong co (chay|dam chay)/;

const SIGNALS: Signal[] = [
  {
    level: "urgent",
    reason: "Có dấu hiệu nguy hiểm cháy nổ hoặc điện",
    // "chạm ... giật" stays accented: unaccented "cham ... giat" also matches "chậm, bị giật" (slow, laggy).
    accented: [/cháy/, /khói/, /chạm.{0,30}giật/],
    plainOnly: [
      // Only places and wiring "bị/đang cháy"; "máy giặt đang chay" is a machine running.
      /\b(nha|phong|bep|can|can ho|tang|hanh lang|kho|xe)\b[^.!?\n]{0,12}\b(bi|dang|bat) chay\b(?! (nuoc|cham|yeu|on|binh|em|tot|ngam|khong|ko|duoc|dc|bt|lai|thu|vao|qua|tu|het|mat|lien|nhung|ma|re|ri|ra|xuong|thi))/,
      /\b(o cam|o dien|day dien|cong tac|cau dao|aptomat|tu dien|phich cam)\b[^.!?\n]{0,20}\bchay\b/,
      /\bchay (lon|bung|lan)\b/, /\bphong chay\b(?! chua)/,
      /\bkhoi\b/,
    ],
    patterns: [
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
      // Repeated tingling is common informal wording; tie it to an electrical appliance.
      /\b(binh nong lanh|may giat|tu lanh|bep dien|bep tu|o cam|o dien|cong tac)\b[^.!?\n]{0,100}\bte( te)?\b[^.!?\n]{0,25}\b(tay|chan|nguoi)\b/,
      // Crackling at a socket/switch is different from a noisy speaker or gas ignition fault.
      /\b(o cam|o dien|cong tac|day dien|cau dao|aptomat|tu dien|phich cam)\b[^.!?\n]{0,40}\bno (lep bep|lep ben|lach tach)\b/,
      /no (tung|bung)/,
    ],
  },
  { level: "urgent", reason: "Nghi rò rỉ khí gas", patterns: [/(ro ri|ro|mui) gas/, /\bgas\b.*\b(ro|mui)\b/] },
  {
    level: "urgent",
    reason: "Có người bị kẹt hoặc bị thương",
    // Accented: unaccented "mac" is also "mặc" (wearing), as in "người lạ mặc áo khoác... thang máy".
    accented: [/(kẹt|mắc)[^.!?\n]{0,30}thang máy/, /thang máy[^.!?\n]{0,30}kẹt/],
    patterns: [
      /\b(ket|mac ket)\b[^.!?\n]{0,30}\bthang may\b/,
      /\bthang may\b[^.!?\n]{0,30}\b(bi ket|ket roi)\b/,
      // Lift named first without "bị". The following word is required so unaccented "kết nối" does not match.
      /\bthang may\b (dang |lai |tu nhien |bong nhien )?ket (giua|o|tai|cung|lai|tang)\b/,
      /\bdung (dot ngot |cung |lai )?(o )?giua hai tang\b/,
      /bi thuong/, /cap cuu/, /\bnga\b.*(chay mau|bat tinh)/,
    ],
    // A stuck call button or door button is a fault, not a person trapped inside.
    unless: [/\bnut\b[^.!?\n]{0,30}\bket\b/, /\bket\b[^.!?\n]{0,10}\bnut\b/],
    // Someone inside the car, between floors, or calling for rescue keeps the emergency even when a button is stuck too.
    keepIf: [
      /\b(ket|mac ket|mac)\b (ben |o )?trong\b/, /\b(nguoi|em|minh|toi|chung toi|con|be)\b[^.!?\n]{0,20}\b(dang |bi )?(ket|mac ket)\b/,
      /\bgiua hai tang\b/, /\bcuu\b/, /\bkhong ra duoc\b/,
    ],
  },
  { level: "high", reason: "Thiết bị báo cháy hoạt động bất thường", patterns: [/\bbao (chay|khoi)\b/, /\bbao dong gia\b/, /bao_thiet_bi/] },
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
    patterns: [/\b(nguoi|doi tuong) la( mat)?\b[^.!?\n]{0,40}\b(di theo|bam theo|lach|len theo|tra tron|hoi do|hoi tham)\b/, /\bhoi (do |tham )?(minh|em|toi|chi|anh|co|chau)\b[^.!?\n]{0,15}\bo can nao\b/],
  },
  {
    level: "high",
    reason: "Mất dịch vụ thiết yếu",
    patterns: [
      /mat (dien|nuoc)/, /(khong|ko|k) co (dien|nuoc)(?! nong)/, /cup (dien|nuoc)/, /cat nuoc/, /mat mang (toan|ca)/,
      /(khong|ko) (co |chay |ra )?(lay )?(mot |1 )?giot( nuoc)? nao/, /\bkho cong\b/,
      /(cau dao|aptomat|\bcb\b)[^.!?\n]{0,30}(nhay|ngat|sap)/,
      /(khong|ko) (vao|ket noi) (duoc|dc) (mang|internet)/, // A red light only matters on the network device; "đèn trang trí màu đỏ" is a question about decoration.
      /(cuc phat|modem|router|wi-?fi|\blos\b|internet|mang)[^.!?\n]{0,40}(mau do|do lom|bao do)/,
      // Toilet blocked with water near the rim: it will overflow on the next flush.
      /(bon cau|toilet|nuoc)[^.!?\n]{0,60}(sat|gan|gan toi|toi|map me) (mep|vanh|mieng)/,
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
      /\bkhoa\b[^.!?\n]{0,30}\bhet pin\b/, // Standing outside or a failed swipe counts only with a door, lock or access card in the message.
      /\b(khoa|cua|the)\b[^.!?\n]{0,60}\bdung (o )?ngoai\b/, /\bthe\b[^.!?\n]{0,40}(khong|ko) quet (duoc|dc)/, /\b(quet|cham) the\b[^.!?\n]{0,30}(khong|ko) (duoc|dc|an|nhan)/, /(khong|ko) nhan the/,
    ],
  },
  // Shared-living complaints (noise, rubbish) are ordinary work, above the "low" default of general support.
  { level: "normal", reason: "Ảnh hưởng sinh hoạt chung", patterns: [/karaoke/, /tieng on|gay on|on ao|mo nhac|nhac (lon|to)/, /\brac\b[^.!?\n]{0,40}\b(chua|khong|ko)( co)?( ai)? (thu|don)/, /boc mui|mui hoi/] },
  { level: "low", reason: "Yêu cầu tư vấn hoặc không gấp", patterns: [/khong gap/, /khi nao tien/, /(gop y|hoi thong tin|thac mac|tu van|de xuat)/, /\bthu tuc\b/, /doi (lai )?(mat khau|pass)/] }
];

const CATEGORY_BASE: Record<string, Priority> = { general_support: "low" };

export function suggestPriority(input: { text: string; category?: string; relatedOpenCases?: number }): PrioritySuggestion {
  const raw = normalizePriorityText(input.text);
  const rawAccented = input.text.normalize("NFC").toLowerCase().replace(/\s+/g, " ");
  // The context rules for "chay"/"khoi" also apply when only that word was typed without diacritics,
  // as in "Ổ điện bị chay": an accented message that writes "cháy" or "chạy" never contains the bare token.
  const plain = raw === rawAccented || /(^|[^\p{L}])(chay|khoi)(?!\p{L})/u.test(rawAccented);
  const falseAlarm = FALSE_ALARM.test(raw);
  // On a reported false alarm, "báo cháy" names the device, not a fire.
  let text = BENIGN_PLAIN.reduce((value, pattern) => value.replace(pattern, " "), raw);
  let accented = BENIGN_ACCENTED.reduce((value, pattern) => value.replace(pattern, " "), rawAccented);
  if (falseAlarm) {
    text = text.replace(/bao chay/g, "bao_thiet_bi");
    accented = accented.replace(/báo cháy/g, "báo_thiết_bị");
  }
  const matched = SIGNALS.filter(signal => {
    const hit = signal.patterns.some(pattern => pattern.test(text)) || signal.accented?.some(pattern => pattern.test(accented))
      || (plain && signal.plainOnly?.some(pattern => pattern.test(text)));
    const cancelled = signal.unless?.some(pattern => pattern.test(text)) && !signal.keepIf?.some(pattern => pattern.test(text));
    return hit && !cancelled;
  });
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
