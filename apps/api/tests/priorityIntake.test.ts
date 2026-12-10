import { describe, expect, it } from "vitest";
import { suggestPriority } from "../src/services/prioritySuggestion.js";

describe("Triage of resident reports before a service category is selected", () => {
  it.each([
    "Cả phòng cháy rồi, cứu với",
    "O dien dang bi chay",
    // Mixed spelling: the rest is accented but the danger word is not (PR #27 review).
    "Ổ điện bị chay",
    "Phòng em đang chay, cứu với",
    "Có khoi ở hành lang",
  ])("recognizes an active fire: %s", text => {
    expect(suggestPriority({ text }).priority).toBe("urgent");
  });

  // A stuck button mentioned alongside a trapped person must not cancel the emergency (PR #27 review).
  it.each([
    "Em đang kẹt trong thang máy, nút gọi cũng bị kẹt",
    "Có người mắc kẹt trong thang máy, nút báo động bị kẹt không bấm được",
    "thang may dung giua hai tang, nut mo cua bi ket",
  ])("keeps a trapped person urgent when a button is also stuck: %s", text => {
    expect(suggestPriority({ text }).priority).toBe("urgent");
  });

  it.each([
    "Góp ý sửa nút bị kẹt trên bảng điều khiển thang máy",
    "Cho hỏi ban quản lý ở căn nào?",
    "Cho hỏi đèn trang trí có màu đỏ không?",
    "Nhờ cho biết quy định đặt chậu cây sát mép ban công",
    "Tôi đứng ngoài sân chờ nhận thư",
    "Máy quét tài liệu không quét được trang cuối",
    "Điều hòa trong phòng đang chay nhưng không mát",
    "Máy giặt đang chay thì kêu to",
  ])("keeps a routine report out of the high and urgent queues: %s", text => {
    expect(["normal", "low"]).toContain(suggestPriority({ text }).priority);
  });
});

describe("A stopped lift with the subject first and no \"bị\"", () => {
  it.each([
    "Thang máy kẹt giữa tầng 3, em đang ở trong.",
    "thang may ket giua tang 3, em dang o trong",
    "Thang máy đang kẹt ở tầng 5, trong đó có người",
    "Thang máy tự nhiên kẹt cứng",
  ])("is urgent: %s", text => {
    expect(suggestPriority({ text, category: "general_support" }).priority).toBe("urgent");
  });

  it.each([
    "Thang máy kết nối với bãi xe ở tầng hầm nào vậy ạ?",
    "thang may ket noi voi bai xe o tang ham nao vay a",
    "Nút thang máy kẹt, bấm không nhả",
  ])("does not escalate: %s", text => {
    expect(["normal", "low"]).toContain(suggestPriority({ text, category: "general_support" }).priority);
  });
});
