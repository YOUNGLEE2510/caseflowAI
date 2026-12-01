import { expect, it } from "vitest";
import { suggestPriority } from "../src/services/prioritySuggestion.js";

const cases: Array<[string, string, string | undefined, number | undefined]> = [
  ["Ổ cắm trong bếp có tia lửa và mùi khét", "urgent", "electrical", 0],
  ["Ngửi thấy mùi gas gần bếp từ tối qua", "urgent", "appliances", 0],
  ["Có người bị kẹt trong thang máy tòa A", "urgent", "general_support", 0],
  ["Nước tràn ra khắp sàn phòng khách", "urgent", "water", 0],
  ["Căn hộ mất điện từ 7 giờ sáng", "high", "electrical", 0],
  ["Cả tầng 3 không có nước sinh hoạt", "high", "water", 0],
  ["Nước nhỏ xuống từ trần phòng tắm", "high", "water", 0],
  ["Khóa cửa chính bị hỏng, không khóa được cửa", "high", "access_security", 0],
  ["Vòi sen chảy yếu", "normal", "water", 0],
  ["Điều hòa chạy nhưng không làm lạnh", "normal", "appliances", 0],
  ["Máy bơm đang chạy nhưng không lên nước", "normal", "water", 0],
  ["Bếp từ bị cháy, có khói trong căn hộ", "urgent", "appliances", 0],
  ["Nuoc chay rat yeu o voi bep", "normal", "water", 0],
  ["Wifi trong phòng chập chờn vào buổi tối", "normal", "internet", 0],
  ["Muốn hỏi thông tin gia hạn hợp đồng, không gấp", "low", "general_support", 0],
  ["Đề nghị bổ sung thêm chỗ để xe đạp", "low", "general_support", 0],
  ["Wifi trong phòng chập chờn vào buổi tối", "high", "internet", 3],
  // Held-out wording: these must not be copied from the study writing forms or priority_scenarios.json.
  ["Ban công tầng 5 có mảng tường bị nứt toác, sợ sập", "urgent", "general_support", 0],
  ["Sáng nay phát hiện cửa ra vào bị cạy khóa, nghi có trộm", "urgent", "access_security", 0],
  ["khoi den bay ra tu o dien phong ngu", "urgent", "electrical", 0],
  ["Sờ vào tay nắm máy giặt bị tê tay", "urgent", "appliances", 0],
  ["Công tắc đèn hành lang tóe lửa khi bật", "urgent", "electrical", 0],
  // Ordinary requests that share unaccented words with danger signals (chậm/chạm, sắp/sập, nút/nứt, đánh lửa).
  ["Mạng wifi chậm, xem video bị giật liên tục", "normal", "internet", 0],
  ["Máy giặt chạy chậm và rung giật", "normal", "appliances", 0],
  ["Bếp gas không đánh lửa được", "normal", "appliances", 0],
  ["Nhờ sơn lại tường vì sắp có khách", "normal", undefined, 0],
  ["Tranh treo tường bị lỏng đinh, sắp rơi", "normal", undefined, 0],
  ["Nút bấm chuông cửa gắn trên tường bị kẹt", "normal", undefined, 0],
  // Rules added after the study dev set; wording here is written for the tests, not copied from the study.
  ["Con tôi đang mắc trong cabin thang máy tòa B", "urgent", "general_support", 0],
  ["Thang máy dừng giữa hai tầng, cửa không mở", "urgent", "general_support", 0],
  ["Có người lạ mặt bám theo chị gái tôi lên tầng 6", "urgent", "access_security", 0],
  ["Cửa phòng có vết ai cạy ở bản lề", "urgent", "access_security", 0],
  ["Khóa vân tay hết pin, cả nhà đang đứng ngoài", "high", "access_security", 0],
  ["Thẻ từ của tôi không quẹt được ở cổng", "high", "access_security", 0],
  ["Mở vòi lavabo không ra giọt nước nào", "high", "water", 0],
  ["Từ trưa không vào được mạng, modem báo đèn đỏ", "high", "internet", 0],
  ["Máy lạnh chảy nước thành vệt dài xuống tường", "high", "appliances", 0],
  ["Rác ở chân cầu thang hai hôm chưa ai dọn", "normal", "general_support", 0],
  ["Nhà bên mở nhạc to tới 1 giờ sáng", "normal", "general_support", 0],
  ["Cho hỏi thủ tục chuyển nhượng hợp đồng thuê", "low", "general_support", 0],
  ["Nhờ đổi mật khẩu wifi phòng mình", "low", "internet", 0],
  // Words that look like danger signals but are not.
  ["Tòa nhà có tập huấn an toàn cháy nổ cuối tuần không?", "low", "general_support", 0],
  ["Bình nóng lạnh bị cháy sợi đốt, không nóng nữa", "normal", "appliances", 0],
  ["Điều hòa bị chảy nước nhỏ ở mặt nạ", "normal", "appliances", 0],
  ["Remote tivi hết pin", "normal", "appliances", 0],
  // Fire reports, fire-safety topics and false alarms (from the pre-defense review).
  ["Cả phòng cháy rồi, cứu với", "urgent", undefined, 0],
  ["ca phong chay roi cuu voi", "urgent", undefined, 0],
  ["o dien bi chay", "urgent", "electrical", 0],
  ["o cam chay khet", "urgent", "electrical", 0],
  ["co khoi trong hanh lang", "urgent", undefined, 0],
  ["Chuông báo cháy hành lang cứ kêu liên tục", "urgent", "general_support", 0],
  ["Báo cháy kêu nhưng không thấy khói, chắc báo động giả", "high", "general_support", 0],
  ["Tòa nhà có diễn tập phòng cháy chữa cháy không?", "low", "general_support", 0],
  ["Bình chữa cháy ở hành lang hết hạn", "normal", undefined, 0],
  ["may giat dang chay thi keu to", "normal", "appliances", 0],
  ["dieu hoa trong phong dang chay nhung khong mat", "normal", "appliances", 0],
  // A stuck lift button is a fault; a person stuck inside is an emergency.
  ["Nút gọi thang máy tầng 3 bị kẹt không bấm được", "normal", undefined, 0],
  ["thang may bi ket nut goi", "normal", undefined, 0],
  ["Em bị kẹt trong thang máy, bấm nút báo động không ai trả lời", "urgent", "general_support", 0],
  ["Góp ý đặt thêm thùng rác ở sảnh", "low", "general_support", 0]
];

it.each(cases)("%s → %s", (text, expected, category, related) => {
  const result = suggestPriority({ text, category, relatedOpenCases: related });
  expect(result.priority).toBe(expected);
  expect(result.reasons.length).toBeGreaterThan(0);
});

it("explains a possible shared incident", () => {
  expect(suggestPriority({ text: "Wifi yếu", category: "internet", relatedOpenCases: 2 }).reasons.join(" ")).toContain("sự cố chung");
});
