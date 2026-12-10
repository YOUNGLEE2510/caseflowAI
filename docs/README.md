# Tài liệu CaseFlow

Tài liệu được chia theo mục đích đọc.

| Thư mục | Dành cho | Nội dung |
|---|---|---|
| [guides/](guides/) | Người cài đặt và vận hành | [Chạy thử nhanh](guides/QUICKSTART.md), [Triển khai Vercel](guides/VERCEL_DEPLOYMENT.md), [Đăng nhập Google/Microsoft](guides/OAUTH_SETUP.md), [Thông báo đẩy](guides/PUSH_NOTIFICATIONS.md), [An toàn tài khoản quản trị](guides/ADMIN_ACCOUNT_SAFETY.md) |
| [architecture/](architecture/) | Người phát triển | [Kiến trúc](architecture/ARCHITECTURE.md), [Sơ đồ](architecture/DIAGRAMS.md), [Hệ sinh thái dịch vụ](architecture/ECOSYSTEM.md) |
| [research/](research/) | Báo cáo đồ án | [AI và dữ liệu](research/AI_AND_DATA.md), [Giao thức thực nghiệm](research/EXPERIMENT_PROTOCOL.md), khảo sát [sự cố](research/RENTAL_INCIDENTS_RESEARCH.md) và [vận hành](research/RENTAL_OPERATIONS_RESEARCH.md) nhà cho thuê |
| [study/](study/) | Thu thập dữ liệu nghiên cứu | Bộ mẫu biểu, đợt thử nghiệm vận hành, thư gửi người tham gia. Dữ liệu thật để ở `study/private/` (không đưa lên Git) |
| [plans/](plans/) | Lịch sử thiết kế | Bản thiết kế và kế hoạch code đã duyệt |
| [archive/](archive/) | Tham khảo | Phương án triển khai đã thử nhưng không dùng cho bản bảo vệ |

Mã nguồn đánh giá và huấn luyện mô hình nằm ở `apps/ai/evaluation/` và `apps/ai/training/`. File Docker và cấu hình nginx nằm ở `docker/`.
