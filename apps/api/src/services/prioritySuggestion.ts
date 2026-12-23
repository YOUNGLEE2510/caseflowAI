export type Priority = "low" | "normal" | "high" | "urgent";
export interface PrioritySuggestion { priority: Priority; reasons: string[] }

const ORDER: Priority[] = ["low", "normal", "high", "urgent"];

export function normalizePriorityText(value: string) {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase().replace(/\s+/g, " ");
}

interface Signal {
  level: Priority; reason: string; patterns: RegExp[]; accented?: RegExp[]; plainOnly?: RegExp[]; unless?: RegExp[]; keepIf?: RegExp[];
}

const BENIGN_ACCENTED = [
  /phòng (chống )?cháy,? chữa cháy/g, /phòng chống cháy( nổ)?/g, /(diễn tập|tập huấn|quy định|thiết bị|an toàn) (phòng )?cháy( nổ)?/g,
  /(bình|vòi|hệ thống) chữa cháy/g, /chữa cháy/g, /(cửa|tường) chống cháy/g, /chống cháy/g,
  /cháy (sợi đốt|hẳn|bóng|rơ-?le|cầu chì)/g, /bếp[^.!?\n]{0,20} có lửa (nhỏ|yếu|nhưng|xanh|đều)/g,
  /không (thấy|có|ngửi thấy) (khói|cháy|lửa|mùi khét)(\s*,\s*(khói|cháy|lửa|mùi khét))*\s+(hoặc|và|hay)\s+(khói|cháy|lửa|mùi khét)/g,
  /không (thấy|có|ngửi thấy) (khói|cháy|lửa|mùi khét)/g,
];
const BENIGN_PLAIN = [
  /phong (chong )?chay,? chua chay/g, /phong chong chay( no)?/g, /(dien tap|tap huan|quy dinh|thiet bi|an toan) (phong )?chay( no)?/g,
  /(binh|voi|he thong) chua chay/g, /chua chay/g, /(cua|tuong) chong chay/g, /chong chay/g,
  /chay (soi dot|han|bong|ro-?le|cau chi)/g, /bep[^.!?\n]{0,20} co lua (nho|yeu|nhung|xanh|deu)/g,
  /khong (thay|co|ngui thay) (khoi|chay|lua|mui khet)(\s*,\s*(khoi|chay|lua|mui khet))*\s+(hoac|va|hay)\s+(khoi|chay|lua|mui khet)/g,
  /khong (thay|co|ngui thay) (khoi|chay|lua|mui khet)/g,
];
const FALSE_ALARM = /bao (dong|chay) gia|bao nham|khong co (chay|dam chay)/;

const SIGNALS: Signal[] = [
  {
    level: "urgent",
    reason: "Có dấu hiệu nguy hiểm cháy nổ hoặc điện",
    accented: [
      /cháy/, /khói/, /chạm.{0,30}giật/,
      /(?<!(bảo hiểm|phòng chống|chống|diễn tập|tập huấn) )h(ỏa|oả) hoạn/,
      /(?<!\p{L})(?<!(không|ko|chưa|chẳng) )có lửa(?!\p{L})/u,
      /(?<!\p{L})nổ (bình(?! thường)|bếp|cầu dao|aptomat|tủ điện|ổ điện|ổ cắm)/u,
      /(bình(?! thường)|bếp|cầu dao|aptomat|tủ điện|ổ điện|ổ cắm)[^.!?\n]{0,15}(?<!\p{L})nổ(?!\p{L})/u,
    ],
    plainOnly: [
      /\b(nha|phong|bep|can|can ho|tang|hanh lang|kho|xe)\b[^.!?\n]{0,12}\b(bi|dang|bat) chay\b(?! (nuoc|cham|yeu|on|binh|em|tot|ngam|khong|ko|duoc|dc|bt|lai|thu|vao|qua|tu|het|mat|lien|nhung|ma|re|ri|ra|xuong|thi))/,
      /\b(o cam|o dien|day dien|cong tac|cau dao|aptomat|tu dien|phich cam)\b[^.!?\n]{0,20}\bchay\b/,
      /\bchay (lon|bung|lan)\b/, /\bphong chay\b(?! chua)/,
      /(?<!(bao hiem|phong chong|chong|dien tap|tap huan) )\bhoa hoan\b/,
      /(?<!\b(nuoc|voi|ong|may|quat|mang|khong|ko)\b[^.!?\n]{0,30})\bchay nha\b(?! (ve sinh|tam|xe))/,
      /(^|[.!?] ?)co chay\b(?! (duoc|dc|khong|ko|k|bt|binh|nhung|nma|ma|on|em|yeu|cham|tot|lai|nuoc))/,
      /(?<!\b(khong|ko|k|chua|chang) )\bco lua\b(?! (dao|gat|chon|tuoi))/,
      /\bno (binh gas?|bep gas?|cau dao|aptomat|tu dien|o dien|o cam)\b/,
      /\b(binh gas?|bep gas?|bep|cau dao|aptomat|tu dien|o dien|o cam) ((bi|vua|moi|phat) )+no\b/,
      /\bkhoi\b/,
    ],
    patterns: [
      /\bboc chay\b/,
      /\bboc khoi\b/,
      /\bkhoi (den|trang|mu|bay|boc)\b/,
      /mui khet/,
      /tia lua/,
      /(o cam|o dien|cong tac|day dien|cau dao|aptomat).{0,30}(danh lua|toe lua)/,
      /(danh lua|toe lua).{0,30}(o cam|o dien|cong tac|day dien|cau dao|aptomat)/,
      /chap dien/,
      /ro dien/,
      /nhiem dien/,
      /dien giat/,
      /giat dien/,
      /\bte tay\b/,
      /\b(binh nong lanh|may giat|tu lanh|bep dien|bep tu|o cam|o dien|cong tac)\b[^.!?\n]{0,100}\bte( te)?\b[^.!?\n]{0,25}\b(tay|chan|nguoi)\b/,
      /\b(o cam|o dien|cong tac|day dien|cau dao|aptomat|tu dien|phich cam)\b[^.!?\n]{0,40}\bno (lep bep|lep ben|lach tach)\b/,
      /no (tung|bung)/,
    ],
  },
  {
    level: "urgent",
    reason: "Nghi rò rỉ khí gas",
    accented: [
      /(?<!\p{L})(rò( r\p{L})?|mùi) khí gas?(?!\p{L})/u, /(?<!\p{L})khí gas?(?!\p{L})[^.!?\n]*(?<!\p{L})(rò|mùi)(?!\p{L})/u,
      /(?<!\p{L})(rò( r\p{L})?|mùi) ga(?!\p{L})(?! (giường|gối|trải|nệm|đệm))/u,
      /(?<!\p{L})(bình|bếp|ống|van|dây) gas?(?!\p{L})[^.!?\n]{0,30}(?<!\p{L})(rò|xì|mùi)(?!\p{L})/u,
    ],
    plainOnly: [
      /(?<!\b(khong|ko|chua|chang) )\b(ro ri|ro|mui) khi gas?\b/, /\bkhi gas?\b[^.!?\n]*(?<!\b(khong|ko|chua|chang) )\b(ro|mui)\b/,
      /(?<!\b(nau|nuoi)\b[^.!?\n]{0,30})\bmui ga\b(?! (ran|quay|nuong|luoc|kho|chien|xao|giuong|goi|trai|nem|dem))/,
      /(?<!\b(khong|ko|chua|chang) )\bro( ri)? ga\b/, /\b(binh|bep|ong|van|day) gas?\b[^.!?\n]{0,30}\b(ro ri|bi ro|xi|mui)\b/,
    ],
    patterns: [/(ro ri|ro|mui) gas/, /\bgas\b.*\b(ro|mui)\b/],
  },
  {
    level: "urgent",
    reason: "Có người bị kẹt hoặc bị thương",
    accented: [
      /(kẹt|mắc)[^.!?\n]{0,30}thang máy/, /thang máy[^.!?\n]{0,30}kẹt/,
      /(?<!\p{L})(?<!(cao|chất|muốn|ngột) )(ngất|ngạt)(?!\p{L}| (ngưởng|ngây|trời))/u, /đột qu[ỵị]/,
    ],
    plainOnly: [
      /\bngat (xiu|tho|lim)\b/,
      /\b(nguoi|(me|bo|ba|ong|con|chau|be|vo|chong) (em|toi|minh|noi|ngoai))\b[^.!?\n]{0,20}(?<!\b(ngot|cao|chat|muon) )\bngat\b(?! (dien|nuoc|mang|nguon|gas?|cau dao|aptomat|ket noi|wifi|internet|thang may|may|den|het|giup|ho|lien|xong))/,
    ],
    patterns: [
      /\b(ket|mac ket)\b[^.!?\n]{0,30}\bthang may\b/,
      /\bthang may\b[^.!?\n]{0,30}\b(bi ket|ket roi)\b/,
      /\bthang may\b (dang |lai |tu nhien |bong nhien )?ket (giua|o|tai|cung|lai|tang)\b/,
      /\bdung (dot ngot |cung |lai )?(o )?giua hai tang\b/,
      /bi thuong/, /cap cuu/, /\bbat tinh\b(?! nang)/, /\bdot quy\b/, /\bnga\b.*chay mau/,
    ],
    unless: [/\bnut\b[^.!?\n]{0,30}\bket\b/, /\bket\b[^.!?\n]{0,10}\bnut\b/],
    keepIf: [
      /\b(ket|mac ket|mac)\b (ben |o )?trong\b/, /\b(nguoi|em|minh|toi|chung toi|con|be)\b[^.!?\n]{0,20}\b(dang |bi )?(ket|mac ket)\b/,
      /\bgiua hai tang\b/, /\bcuu\b/, /\bkhong ra duoc\b/,
    ],
  },
  { level: "high", reason: "Thiết bị báo cháy hoạt động bất thường", patterns: [/\bbao (chay|khoi)\b/, /\bbao dong gia\b/, /bao_thiet_bi/] },
  {
    level: "urgent",
    reason: "Nguy cơ ngập hoặc hư hại kết cấu",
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
      /(khong|ko) (vao|ket noi) (duoc|dc) (mang|internet)/,
      /(cuc phat|modem|router|wi-?fi|\blos\b|internet|mang)[^.!?\n]{0,40}(mau do|do lom|bao do)/,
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
      /\bkhoa\b[^.!?\n]{0,30}\bhet pin\b/,
      /\b(khoa|cua|the)\b[^.!?\n]{0,60}\bdung (o )?ngoai\b/, /\bthe\b[^.!?\n]{0,40}(khong|ko) quet (duoc|dc)/, /\b(quet|cham) the\b[^.!?\n]{0,30}(khong|ko) (duoc|dc|an|nhan)/, /(khong|ko) nhan the/,
    ],
  },
  { level: "normal", reason: "Ảnh hưởng sinh hoạt chung", patterns: [/karaoke/, /tieng on|gay on|on ao|mo nhac|nhac (lon|to)/, /\brac\b[^.!?\n]{0,40}\b(chua|khong|ko)( co)?( ai)? (thu|don)/, /boc mui|mui hoi/] },
  { level: "low", reason: "Yêu cầu tư vấn hoặc không gấp", patterns: [/khong gap/, /khi nao tien/, /(gop y|hoi thong tin|thac mac|tu van|de xuat)/, /\bthu tuc\b/, /doi (lai )?(mat khau|pass)/] }
];

const CATEGORY_BASE: Record<string, Priority> = { general_support: "low" };

export function suggestPriority(input: { text: string; category?: string; relatedOpenCases?: number }): PrioritySuggestion {
  const raw = normalizePriorityText(input.text);
  const rawAccented = input.text.normalize("NFC").toLowerCase().replace(/\s+/g, " ");
  const plain = raw === rawAccented || /(^|[^\p{L}])(chay|khoi)(?!\p{L})/u.test(rawAccented);
  const falseAlarm = FALSE_ALARM.test(raw);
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
