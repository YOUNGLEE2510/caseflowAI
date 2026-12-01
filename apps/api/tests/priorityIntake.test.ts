import { describe, expect, it } from "vitest";
import { suggestPriority } from "../src/services/prioritySuggestion.js";

describe("Triage of resident reports before a service category is selected", () => {
  it.each([
    "Cả phòng cháy rồi, cứu với",
    "O dien dang bi chay",
  ])("recognizes an active fire: %s", text => {
    expect(suggestPriority({ text }).priority).toBe("urgent");
  });

  it.each([
    "Góp ý sửa nút bị kẹt trên bảng điều khiển thang máy",
    "Cho hỏi ban quản lý ở căn nào?",
    "Cho hỏi đèn trang trí có màu đỏ không?",
    "Nhờ cho biết quy định đặt chậu cây sát mép ban công",
    "Tôi đứng ngoài sân chờ nhận thư",
    "Máy quét tài liệu không quét được trang cuối",
  ])("keeps a routine report out of the high and urgent queues: %s", text => {
    expect(["normal", "low"]).toContain(suggestPriority({ text }).priority);
  });
});
