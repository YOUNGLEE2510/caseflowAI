# Thiết kế: gọn vai trò, siết quy trình, trợ lý tiếp nhận AI

Ngày 03/12/2026. Trạng thái: **chờ duyệt, chưa code**.

Chú thích: **[Bạn]** là điều bạn đã quyết. **[Đề xuất]** là mình tự chọn, bạn sửa được.

## 1. Vì sao làm

Giảng viên nhận xét hệ thống chưa có gì nổi bật và AI đóng góp ít. Mục tiêu:

- **[Bạn]** Ít vai trò hơn để dễ quản lý.
- **[Bạn]** Quy trình chặt chẽ hơn.
- **[Bạn]** Kho tri thức dùng API.
- **[Bạn]** AI tham gia sâu vào nghiệp vụ, mang tính thực tiễn.

Đạt khi: điều phối viên nhận một hồ sơ đã được chuẩn bị sẵn, chỉ xem, sửa và duyệt; và có số đo cho thấy việc đó nhanh hơn hoặc đúng hơn làm tay.

## 2. Phương án đã cân nhắc

| Phương án | Nội dung | Đánh đổi |
|---|---|---|
| **A. Mô hình trong hệ thống làm nền, API làm phần sâu** | Luôn phân loại tại chỗ; API trích thông tin, hỏi bổ sung, soạn trả lời | Hai đường xử lý phải bảo trì |
| B. Chỉ gọi API khi mô hình không chắc | Rẻ, ít gửi dữ liệu ra ngoài | Phần lớn hồ sơ không được AI hỗ trợ sâu |
| C. API làm gần hết | Code đơn giản | Phụ thuộc, tốn phí, đóng góp của nhóm mờ |

**[Bạn]** Chọn A.

## 3. Giai đoạn 1: còn 3 vai trò

| Mới | Gồm vai trò cũ | Giá trị lưu |
|---|---|---|
| Cư dân | requester | `requester` |
| Nhân viên | agent | `agent` |
| Quản lý | manager, org_admin, platform_admin | `manager` |

- **[Bạn]** Gộp để tinh gọn. **[Đề xuất]** Gộp đúng như bảng trên.
- **[Đề xuất]** Chức danh và tổ chỉ dùng để giao việc, không quyết định quyền.
- **[Đề xuất]** Bỏ cờ `personnelManager`; mọi quản lý đều quản lý nhân sự.
- Hệ quả cần chấp nhận: mọi quản lý sẽ tạo tài khoản, đặt lại mật khẩu, xuất dữ liệu thử nghiệm và xem phần quản trị. Quyền rộng hơn hiện nay.
- **[Đề xuất]** Không cho quản lý tự khóa hoặc hạ vai trò chính mình; luôn còn ít nhất một quản lý đang hoạt động.
- Chuyển dữ liệu: script chạy thử mặc định, sao lưu trước (`db:backup`), bạn tự chạy trên Atlas. Đổi `tokenVersion` để đăng nhập lại.
- Kiểm tra: test quyền chéo vai trò và chéo tổ chức cho từng route đã đổi.

## 4. Giai đoạn 2: siết quy trình

Các chỗ lỏng tìm thấy trong code và quy tắc đề xuất:

| Hiện nay | **[Đề xuất]** |
|---|---|
| Chuyển "Đang chờ" không cần lý do, mà đồng hồ SLA lại dừng | Bắt buộc lý do, cư dân thấy được |
| Nhân viên tự đóng hồ sơ đã giải quyết, không cần cư dân xác nhận | Chỉ cư dân đóng; quá 3 ngày thì tự đóng; hồ sơ không có tài khoản cư dân thì quản lý đóng kèm ghi chú |
| Hạ mức ưu tiên không cần lý do | Bắt buộc lý do; hạ từ "khẩn cấp" chỉ quản lý |
| Giao việc là tự tính "đã xác nhận phân loại AI" | Xác nhận phân luồng là thao tác riêng, hoặc nút "Duyệt và giao" nói rõ làm cả hai |
| Không chọn dịch vụ thì hồ sơ vào "Hỗ trợ chung", AI chỉ gắn cờ lệch | Trợ lý điền sẵn dịch vụ để người duyệt bấm một lần |

Việc tự đóng chạy theo lượt truy cập vì Vercel không có tiến trình nền, nên có thể trễ.

Nếu giảng viên đã chỉ ra chỗ chưa chặt chẽ cụ thể, cần bổ sung vào bảng này.

## 5. Giai đoạn 3: trợ lý tiếp nhận (phương án A)

### Luồng

1. Cư dân viết một đoạn mô tả.
2. Bộ phân loại và luật ưu tiên chạy tại chỗ.
3. API nhận mô tả đã che thông tin định danh, kèm danh sách dịch vụ và thiết bị hợp lệ, trả về JSON: tiêu đề, dịch vụ, thiết bị, mức ưu tiên và lý do, tối đa 3 câu hỏi bổ sung.
4. Máy chủ ghép hai kết quả, thêm phản ánh liên quan và gợi ý người xử lý (đã có sẵn).
5. Nhân viên hoặc quản lý xem một khung duy nhất: sửa, rồi **duyệt một lần**.

### Quy tắc ghép

- Hai bên cùng nhóm dịch vụ: điền sẵn. Khác nhau: hiện cả hai và bắt người chọn.
- Mức ưu tiên lấy **mức cao hơn**; API không được hạ mức luật đã đặt.
- Giá trị API trả về phải nằm trong danh sách đã gửi, sai thì bỏ trường đó.
- Không tự giao việc, không tự gửi trả lời, không tự đóng.

### An toàn và chi phí

- Mô tả và tài liệu là dữ liệu không đáng tin, không được làm thay đổi chỉ dẫn cho mô hình. Kết quả hiển thị dạng văn bản thường.
- Che số điện thoại và CCCD trước khi gửi. **Giới hạn:** tên riêng và địa chỉ trong câu có thể vẫn lọt.
- Có thời gian chờ tối đa, giới hạn theo người dùng và hạn mức theo ngày cho tổ chức.
- Phản ánh qua QR (người lạ) chỉ phân tích trong hàng đợi sau khi tạo, để không bị lạm dụng gây tốn phí.
- API lỗi hoặc chưa cấu hình: dùng kết quả tại chỗ, giao diện ghi rõ.
- Tài khoản đang "ẩn gợi ý AI" không nhận bất kỳ phần nào, để thử nghiệm còn đúng.
- Khóa chỉ đặt ở máy chủ (`LLM_API_KEY`).

### Ghi lại để đo

Lưu gợi ý, bên cung cấp, tên mô hình, và trường nào người duyệt đã sửa.

## 6. Giai đoạn 4: kho tri thức qua API

- Phần soạn câu trả lời có trích dẫn **đã có** (`groundedAnswer.ts`), chỉ cần đặt bốn biến `LLM_*` và thử.
- **[Đề xuất]** Thêm nút "Soạn trả lời" ngay trên hồ sơ; nhân viên sửa rồi mới gửi.
- **[Đề xuất]** Giữ cách tìm tài liệu hiện tại (TF-IDF), chưa dùng embedding.

## 7. Đánh giá

- **So ba cách:** chỉ tại chỗ, chỉ API, kết hợp. Đo đúng nhóm dịch vụ, đúng mức ưu tiên, bỏ sót ca khẩn cấp, thời gian đáp và chi phí.
- **Thời gian thao tác:** có và không có trợ lý, dùng công cụ thử nghiệm sẵn có.
- Dữ liệu phải **thu mới từ người thật**, có đồng ý, giữ bản gốc. Bộ 721 tin nhắn và hai khảo sát trước đây không được dùng làm dữ liệu người thật.

## 8. Không làm trong đợt này

Chatbot cho cư dân, tự động giao việc, huấn luyện mô hình lớn, đọc ảnh, đổi cơ sở dữ liệu hay nền tảng triển khai.

## 9. Thứ tự và cách cắt nếu thiếu thời gian

Mỗi giai đoạn là một PR riêng, chạy được độc lập. Thứ tự: 1 → 2 → 3 → 4. **[Đề xuất]** Nếu sát hạn: làm 3 trước, rồi 4, rồi 2; giai đoạn 1 làm cuối hoặc bỏ vì đụng quyền và dữ liệu thật.

Chưa ước lượng thời gian vì chưa biết hạn nộp.

## 10. Còn cần bạn

- Hạn nộp và hạn bảo vệ.
- Bên cung cấp API. Mã hiện gọi theo chuẩn "chat completions" của OpenAI; bên khác cần thử lại.
- Người thật cho phần thu dữ liệu và thử nghiệm.

## Phần để người code quyết

Tên hàm, cấu trúc tệp, bố cục khung duyệt (theo giao diện hiện có), giá trị cụ thể của hạn mức và thời gian chờ.
