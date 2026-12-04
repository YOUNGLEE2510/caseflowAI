// Equipment a resident can point to when reporting: what is inside each unit and what the building shares.
// Used by rentalSetup.ts (new sample organisations) and rentalAssetSetup.ts (adds what an existing one lacks).
import type { Category } from "./rentalOrg.js";

export type AssetRow = [code: string, propertyCode: string, unitCode: string, name: string, category: Category];

// What a furnished rental flat normally comes with.
const IN_UNIT: Array<[prefix: string, name: string, category: Category]> = [
  ["AC", "Điều hòa", "appliances"],
  ["WH", "Bình nóng lạnh", "appliances"],
  ["FRIDGE", "Tủ lạnh", "appliances"],
  ["WASHER", "Máy giặt", "appliances"],
  ["STOVE", "Bếp từ", "appliances"],
  ["HOOD", "Máy hút mùi", "appliances"],
  ["MICRO", "Lò vi sóng", "appliances"],
  ["TV", "Tivi", "appliances"],
  ["VENT", "Quạt thông gió nhà tắm", "appliances"],
  ["PANEL", "Aptomat, bảng điện", "electrical"],
  ["SOCKET", "Ổ cắm, công tắc", "electrical"],
  ["LIGHT", "Đèn chiếu sáng", "electrical"],
  ["FAN", "Quạt trần, quạt cây", "electrical"],
  ["BELL", "Chuông cửa, chuông hình", "electrical"],
  ["SINK", "Bồn rửa và vòi bếp", "water"],
  ["SHOWER", "Vòi sen", "water"],
  ["LAVABO", "Lavabo, gương phòng tắm", "water"],
  ["TOILET", "Bồn cầu, vòi xịt", "water"],
  ["DRAIN", "Thoát sàn, ống thoát nước", "water"],
  ["NET", "Wi-Fi, ổ mạng", "internet"],
  ["CABLE", "Truyền hình cáp", "internet"],
  ["LOCK", "Khóa cửa chính", "access_security"],
  ["KEY", "Chìa khóa, thẻ ra vào", "access_security"],
  ["SMOKE", "Đầu báo khói", "access_security"],
  ["EXTING", "Bình chữa cháy", "access_security"],
  ["DOOR", "Cửa chính, cửa phòng", "general_support"],
  ["WINDOW", "Cửa sổ, cửa ban công", "general_support"],
  ["BED", "Giường, nệm", "general_support"],
  ["WARDROBE", "Tủ quần áo", "general_support"],
  ["SOFA", "Sofa, bàn trà", "general_support"],
  ["DINING", "Bàn ghế ăn", "general_support"],
  ["DESK", "Bàn ghế làm việc", "general_support"],
  ["KITCHEN", "Tủ bếp", "general_support"],
  ["SHOE", "Tủ giày", "general_support"],
  ["CURTAIN", "Rèm cửa", "general_support"],
  ["RACK", "Giàn phơi", "general_support"],
  ["WALL", "Tường, trần, sàn nhà", "general_support"]
];

const SHARED: Array<[prefix: string, name: string, category: Category]> = [
  ["PUMP", "Bơm cấp nước dùng chung", "water"],
  ["PIPE", "Bể và đường ống nước chung", "water"],
  ["ROUTER", "Điểm mạng dùng chung", "internet"],
  ["HALL-LIGHT", "Đèn hành lang, cầu thang", "electrical"],
  ["ELEV", "Thang máy", "general_support"],
  ["TRASH", "Khu tập kết rác", "general_support"],
  ["CARD", "Đầu đọc thẻ sảnh", "access_security"],
  ["CCTV", "Camera an ninh", "access_security"],
  ["FIRE", "Báo cháy, cửa thoát hiểm", "access_security"],
  ["PARK", "Cổng và khu gửi xe", "access_security"]
];

/** One row per piece of equipment. Codes are unique per organisation, e.g. WH-A301 or ELEV-A. */
export function standardAssets(units: Array<{ propertyCode: string; code: string }>): AssetRow[] {
  const properties = [...new Set(units.map(unit => unit.propertyCode))];
  return [
    ...properties.flatMap(propertyCode => SHARED.map(([prefix, name, category]): AssetRow =>
      [`${prefix}-${propertyCode.replace(/^TOWER-/, "")}`, propertyCode, "", name, category])),
    ...units.flatMap(unit => IN_UNIT.map(([prefix, name, category]): AssetRow =>
      [`${prefix}-${unit.code}`, unit.propertyCode, unit.code, `${name} căn ${unit.code}`, category]))
  ];
}
