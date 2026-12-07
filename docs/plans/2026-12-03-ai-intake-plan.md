# Kế hoạch code

Theo [bản thiết kế](2026-12-03-ai-intake-design.md), đã duyệt 03/12/2026. Mỗi PR chạy được độc lập, xong test và build mới mở PR.

**Thứ tự đề xuất: AI trước.** Nhận xét của giảng viên nằm ở AI, và phần này không đụng dữ liệu thật. Số giai đoạn giữ theo bản thiết kế.

## PR 1: kết nối mô hình và phân tích tiếp nhận (giai đoạn 3, phần máy chủ)

1. `apps/api/src/services/llmClient.ts` (mới): một chỗ gọi API duy nhất, tách từ `groundedAnswer.ts`. Chỉ HTTPS, có thời gian chờ, trả JSON đã kiểm bằng zod, lỗi trả lý do chứ không ném ra người dùng.
2. `groundedAnswer.ts` chuyển sang dùng `llmClient`; test cũ phải giữ nguyên kết quả.
3. `apps/api/src/services/intakeAssistant.ts` (mới):
   - Đầu vào: mô tả đã qua `redactTrainingText`, danh sách dịch vụ và thiết bị hợp lệ.
   - Đầu ra: tiêu đề, `serviceKey`, `assetCode`, mức ưu tiên và lý do, tối đa 3 câu hỏi bổ sung.
   - Hàm ghép: giá trị ngoài danh sách bị bỏ; ưu tiên lấy mức cao hơn giữa luật và API; lệch dịch vụ thì đánh dấu cần chọn.
4. Mở rộng `POST /ai/analyze-intake`: thêm khối `assistant` và `source` (`local` hoặc `hybrid`). Giữ nguyên các trường cũ. Giữ `requireAiVisible`.
5. Giới hạn gọi theo người dùng và hạn mức theo ngày của tổ chức (đếm trong MongoDB, vì Vercel nhiều instance).
6. Test với máy chủ giả: API lỗi, quá giờ, JSON sai, giá trị lạ, mô tả chứa lệnh chèn, không được hạ mức khẩn cấp, tài khoản ẩn AI, không chéo tổ chức.

Xong khi: chưa đặt `LLM_*` thì hành vi y như hiện nay.

## PR 2: khung duyệt một lần (giai đoạn 3, giao diện)

7. Lưu gợi ý vào `ai.assistant` của hồ sơ trong `jobs/caseTriage.ts` (gồm phản ánh QR). Thêm trường vào `models/case.ts`, `presentCase` và `stripAiFromCase` phải che đúng.
8. Trang tạo yêu cầu: hiện tiêu đề, dịch vụ điền sẵn và câu hỏi bổ sung.
9. Trang hồ sơ: một khung duyệt gồm dịch vụ, ưu tiên, người xử lý gợi ý, phản ánh liên quan; nút **Duyệt** nói rõ sẽ làm những gì.
10. Ghi trường nào người duyệt đã sửa, để đo.
11. Test web, một test đầu cuối mới, ảnh máy tính và điện thoại.

## PR 3: kho tri thức qua API (giai đoạn 4)

12. Nút "Soạn trả lời" trên hồ sơ, gọi `groundedAnswer` với nội dung hồ sơ; đổ vào ô phản hồi để nhân viên sửa, không tự gửi.
13. Hướng dẫn đặt `LLM_*` trên Vercel; bạn tự dán khóa. Thử thật bằng vài câu và ghi kết quả.

## PR 4: so sánh ba cách (đánh giá)

14. `npm run evaluate:intake`: chạy tại chỗ, chỉ API và kết hợp trên một tệp CSV; xuất độ đúng, bỏ sót khẩn cấp, thời gian và chi phí.
15. Bộ thu dữ liệu mới: câu đồng ý, thẻ tình huống, cách giữ bản gốc. Người thật điền, mình không tạo câu trả lời.

## PR 5: siết quy trình (giai đoạn 2)

16. Lý do bắt buộc khi chuyển "Đang chờ" và khi hạ ưu tiên; hạ từ khẩn cấp chỉ quản lý.
17. Chỉ cư dân đóng; tự đóng sau 3 ngày; quản lý đóng hồ sơ không có tài khoản cư dân kèm ghi chú.
18. Tách xác nhận phân luồng khỏi thao tác giao việc.
19. Test từng chuyển trạng thái và quyền; cập nhật test đầu cuối.

## PR 6: gọn vai trò (giai đoạn 1)

20. Gộp quyền `org_admin`, `platform_admin` vào `manager` ở máy chủ và web; bỏ `personnelManager`.
21. Chặn tự khóa hoặc tự hạ vai trò; luôn còn một quản lý.
22. Script chuyển dữ liệu, mặc định chạy thử. Bạn sao lưu và tự chạy trên Atlas.
23. Test quyền chéo vai trò và chéo tổ chức; cập nhật dữ liệu mẫu và tài liệu.

## Cần từ bạn

| Việc | Chặn bước |
|---|---|
| Chọn bên cung cấp API và tạo khóa | Thử thật ở PR 1 đến 3 (code và test giả vẫn làm được) |
| Người viết và người thử thật | Kết quả ở PR 4 |
| Hạn nộp | Quyết định có làm PR 5 và 6 không |
