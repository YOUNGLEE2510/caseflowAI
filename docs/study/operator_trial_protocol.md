# Buổi thử thăm dò có/không AI

Ngày chuẩn bị: 07/12/2026. Dùng khi hiện có 1–4 người tham gia; chưa có kết quả đo.

## Mục tiêu và giới hạn

Đo thời gian phân luồng, độ đúng nhóm dịch vụ và mức ưu tiên, lỗi thao tác và SUS. Người tham gia đóng vai điều phối; không gọi họ là nhân viên vận hành thật nếu không đúng. Mẫu nhỏ chỉ mô tả kết quả từng người và lỗi quan sát được, không suy rộng cho toàn bộ người dùng. Không lấy số phiếu làm số người độc lập. Công cụ hiện chỉ chạy Wilcoxon khi có ít nhất 5 người đủ cả hai điều kiện; dù đủ 5 người vẫn cần xem thiết kế, độ lớn hiệu ứng và giới hạn mẫu.

## Chuẩn bị

- Bộ soạn sẵn: `operator_trial_cases.csv` (16 phiếu mô phỏng, do trợ lý soạn cho buổi thử thao tác), `operator_trial_answer_key.csv` (đáp án dự thảo cần chủ dự án duyệt trước khi khóa). Không cho người tham gia xem bảng đáp án. Bộ này không được dùng để chứng minh độ chính xác AI trên dữ liệu người thật.
- Dùng tổ chức thử nghiệm và tài khoản có mã p01–p04; không tạo hoặc sửa hồ sơ cư dân thật.
- Mỗi nhóm g1/g2 có 8 phiếu, tương đương về nhóm dịch vụ và độ khẩn. Không cho một người xử lý cùng phiếu ở cả hai điều kiện.
- Chốt đáp án trước buổi thử, giữ riêng khỏi người tham gia. Phiếu mô phỏng phải được ghi là mô phỏng; không gọi chúng là dữ liệu vận hành thật hay tập đánh giá AI độc lập.
- Chạy `pilot:setup` ở chế độ mặc định dry-run trước; chỉ dùng `--apply` khi đã kiểm tra đúng tổ chức và CSDL thử nghiệm. Xem lệnh trong README.
- Ghi phiên bản mã nguồn, modelVersion, trainingSamples, tình trạng LLM, trình duyệt và thiết bị. Không đổi mô hình hoặc luật giữa buổi.
- Thông báo rằng điều kiện assisted có thể gửi nội dung phiếu tới OpenAI nếu bật LLM. Chỉ sử dụng phiếu mô phỏng, không nhập thông tin cá nhân.

## Thứ tự cho 4 người

| Mã | Lượt 1 | Lượt 2 |
|---|---|---|
| p01 | manual g1 | assisted g2 |
| p02 | assisted g1 | manual g2 |
| p03 | manual g2 | assisted g1 |
| p04 | assisted g2 | manual g1 |

Nếu chỉ có 2–3 người, dùng các hàng đầu và ghi rõ chưa cân bằng hoàn toàn. Người điều phối bật/tắt Ẩn gợi ý AI đúng từng lượt và kiểm tra màn hình trước khi bắt đầu; không đổi công tắc giữa một phiếu.

## Kịch bản 20–30 phút

1. Giải thích mục tiêu, quyền dừng và cách lưu dữ liệu dưới mã người tham gia. Không yêu cầu tên, email hoặc điện thoại trong tệp kết quả.
2. Hướng dẫn giao diện bằng 2 phiếu luyện tập riêng, không tính thời gian vào kết quả. Thời lượng hướng dẫn như nhau.
3. Mỗi lượt: mở đúng 8 phiếu được giao; đọc, chọn dịch vụ và ưu tiên rồi xác nhận. Người điều phối không gợi ý đáp án. Giữa hai lượt nghỉ ngắn.
4. Nếu lỗi mạng, trợ giúp hoặc gián đoạn, ghi riêng mã phiếu, thời điểm và lý do; không âm thầm xóa kết quả chậm. Quyết định loại lượt nào phải có căn cứ và giữ bản gốc.
5. Sau cả hai lượt, người tham gia tự điền 10 câu SUS ở mục 4 README (1–5). Hỏi thêm: thao tác nào khó nhất, gợi ý nào không đáng tin, thông tin nào còn thiếu?
6. Xuất CSV thời gian. Chấm nhóm dịch vụ theo đáp án đã khóa; chấm mức ưu tiên riêng. Cột `classification_correct` của công cụ hiện dùng cho độ đúng nhóm dịch vụ; không gọi chỉ số này là độ đúng toàn bộ phân luồng.

## Kết quả cần trả lại

Lưu trong `docs/study/private/operator_trial_2026-12-07/` (Git bỏ qua):

- `timing.csv`: theo header của `timing_template.csv`, thời điểm ISO có múi giờ +07:00, có/không AI, nhóm g1/g2.
- `sus.csv`: theo header của `sus_template.csv`, mỗi người một dòng, không điền thay.
- `observations.csv`: participant, case_code, condition, issue, assistance, excluded, exclusion_reason. Ghi lỗi quan sát được; không ghi nội dung cá nhân.
- Đáp án đã khóa và bằng chứng phiên bản hệ thống lưu riêng, không gửi cho người làm thử trước buổi.

Phân tích bằng `python -m apps.ai.evaluation.analyze_study timing <timing.csv>` và `python -m apps.ai.evaluation.analyze_study sus <sus.csv>`. Báo cáo thời gian trung vị từng người ở hai điều kiện, thay đổi độ đúng và SUS từng người. Nếu có ít hơn 5 người, ghi “thử nghiệm thăm dò”, không kết luận ý nghĩa thống kê hoặc AI chắc chắn giúp làm nhanh hơn.
