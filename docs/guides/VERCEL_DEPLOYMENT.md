# Bản triển khai Vercel miễn phí

Phạm vi được chọn: web + API + AI trên Vercel Services (beta), không đăng ký/nâng cấp gói trả phí, không tạo daemon thường trực. Bản local và Docker tiếp tục dùng entrypoint hiện có. Chưa coi là đã deploy cho đến khi nhận URL READY và kiểm tra runtime thành công.

## Cấu trúc

- `vercel.json`: frontend Vite, Express qua `apps/api/vercel-server.mjs` (esbuild đóng gói `src/server.ts` và các module nội bộ thành ESM rõ ràng), FastAPI `apps.ai.vercel:app`.
- `/api/*` vào Express, còn lại vào SPA; API giữ nguyên prefix `/api`.
- AI không có public rewrite. Binding của API cấp URL qua `AI_SERVICE_URL`; giữ `AI_INTERNAL_TOKEN` để xác thực ở tầng ứng dụng.
- API serverless chỉ mở kết nối database dùng chung theo instance, không tự seed, migrate hay tạo timer nền. Khởi tạo thất bại trả 503 có request ID và cho phép thử lại request sau.
- Model mẫu AI dùng cache `/tmp`, không phải registry bền vững cho huấn luyện/promotion. Không tự đưa artifact đã recover vào runtime.
- Vùng chạy được cố định `sin1` (Singapore) trong `vercel.json`. Trong lượt kiểm tra 08/12/2026, cùng khóa và mô hình, lời gọi từ `hkg1` trả HTTP 403 còn bản `sin1` gọi LLM thành công. Khi thay vùng, kiểm tra lại nhà cung cấp, kết nối Atlas và cold start; không đổi khóa chỉ dựa vào lỗi `provider_unavailable`. Danh sách vị trí được OpenAI hỗ trợ: https://developers.openai.com/api/docs/supported-countries; mã vùng Vercel: https://vercel.com/docs/regions.
- Giữ các security header của web; `.vercelignore` loại toàn bộ `.env`, artifacts, uploads, Git metadata và dependency/build output cục bộ.

## Giới hạn đã chấp nhận

Không có worker chạy liên tục. Thay vào đó `src/serverlessMaintenance.ts` chạy việc nền đến hạn sau khi một request đã trả lời (qua `waitUntil` của Vercel): gửi email/thông báo mỗi 1 phút, kiểm tra SLA theo `SLA_CHECK_INTERVAL_MINUTES`, khôi phục upload mỗi 5 phút. Mỗi tác vụ giữ một lease trong MongoDB với TTL bằng chu kỳ nên toàn hệ thống chỉ chạy một lần mỗi chu kỳ dù có nhiều instance. Giới hạn: khi không có ai truy cập thì không có request kích hoạt, nên email/cảnh báo SLA có thể trễ tới lần truy cập kế tiếp. Triage chạy inline (`CASE_TRIAGE_MODE=inline`). Nếu cần bảo đảm 24/7, thêm lịch gọi định kỳ có xác thực hoặc worker riêng.

Rate limit đăng nhập/đặt lại mật khẩu dùng bộ nhớ của từng instance; trên serverless mỗi instance có bộ đếm riêng. Đặt lại mật khẩu có thêm chống trùng theo người nhận trong MongoDB (tối đa 1 email mỗi 2 phút), không phụ thuộc instance.

Không tắt scanner để cho phép upload. Vercel không chạy được ClamAV bên cạnh API, nên bản Vercel dùng dịch vụ quét Cloudmersive (`MALWARE_SCAN_MODE=cloudmersive`). Scanner vẫn fail-closed: chỉ khi Cloudmersive trả `CleanResult: true` thì tệp mới được nhận; phát hiện mã độc trả 422; thiếu khóa, hết hạn mức, quá thời gian hoặc phản hồi lạ đều trả 503. Vercel Functions còn có giới hạn kích thước request (khoảng 4,5 MB); không giả định mức upload local 25 MB dùng được nguyên trạng.

Tệp đính kèm được gửi tới Cloudmersive (máy chủ ở nước ngoài) để quét. Ảnh sự cố có thể chứa thông tin cá nhân, nên phải nêu bên xử lý này trong thông báo quyền riêng tư và trong phần đồng ý của người tham gia nghiên cứu. Gói miễn phí có hạn mức lượt gọi mỗi tháng; hết hạn mức thì upload tạm dừng (503) chứ không bỏ qua bước quét.

## Cấu hình server-only

Chỉ đưa các biến cần thiết lên project/environment đích; không đưa file `.env` vào source upload:

- `MONGODB_URI`, `MONGODB_DB`, `JWT_SECRET`, các khóa mã hóa email/MFA cần giữ nhất quán với dữ liệu hiện có.
- `DOMAIN_PROFILE=rental`, `AUTO_SEED=false`, `DEPLOYMENT_MODE=pilot`.
- `WEB_ORIGIN` là HTTPS origin của domain đích; `TRUST_PROXY_HOPS` phù hợp Vercel và được kiểm tra thực tế.
- `AI_INTERNAL_TOKEN`, `AI_REQUEST_TIMEOUT_MS` đủ cho cold start; `AI_SERVICE_URL` do binding sinh, không gán localhost.
- `CLASSIFIER_REVIEWED_TRAINING_JSON` là Secret phía máy chủ khi chủ dự án duyệt dùng tập dev: mảng `text,label`, không đưa vào Git, biến public hoặc log. Bản demo được yêu cầu dùng 300 câu nền + 68 câu dev. Sau deploy, xác nhận `trainingSamples=368` và `modelVersion` tại trang Vận hành hoặc `/api/system/status` bằng tài khoản có quyền; READY và health API không chứng minh AI đã nạp đúng dữ liệu. Khi nhập qua CLI trên Windows, dùng JSON body file cho API cấu hình nếu pipeline stdin làm hỏng JSON; không truyền giá trị trong flag/command line. Giữ tệp tạm trong thư mục bị Git bỏ qua và xoá sau khi dùng. Bỏ biến rồi redeploy để trở về baseline 300 câu.
- Cloudinary credentials ở server, storage private; `UPLOAD_DIR=/tmp/caseflow-uploads`.
- `MALWARE_SCAN_MODE=cloudmersive` và `CLOUDMERSIVE_API_KEY` (Sensitive, chỉ Production), tùy chọn `CLOUDMERSIVE_TIMEOUT_MS` (mặc định 20000). Trên máy chủ có ClamAV riêng thì dùng `MALWARE_SCAN_MODE=clamav`. Không tắt quét để bypass lỗi.
- Chỉ bật SMTP/OAuth/LLM khi đã cấu hình và kiểm thử riêng. Callback OAuth hiện tại localhost phải được đổi sang hostname HTTPS đích trước khi dùng.

Nếu `MFA_ENCRYPTION_KEY` trước đây vắng mặt, ứng dụng local dùng khóa SHA-256 dẫn xuất từ `caseflow-mfa:<JWT_SECRET>`. Không tạo khóa ngẫu nhiên khác cho các bản ghi MFA đã tồn tại. Cần bảo toàn khóa tương đương và ghi nhận nguồn dẫn xuất khi chuyển sang pilot; không in khóa ra log/chat.

## Các bước triển khai

1. Xác minh CLI hoặc kết nối Vercel có quyền tạo project trong team đã chọn. Không đổi sang team khác để né lỗi quyền.
2. Link project đích tường minh; xác nhận owner/project trước khi thay đổi biến môi trường hay deploy.
3. Build và kiểm thử local; chỉ tải source cần thiết. Vì nhiều tệp vừa cứu chưa có trên GitHub, không deploy nguyên commit GitHub cũ rồi coi là bản mới.
4. Cấu hình server-only secrets bằng công cụ có quyền; không dán token vào chat hoặc truyền token qua command-line flag.
5. Deploy bản staging/preview phù hợp, lấy URL, xác minh kết nối DB, đăng nhập, cách ly tenant, AI, kho tri thức và security headers.
6. Chỉ gán production khi bản được kiểm tra đạt; giữ nguyên local khi cloud chưa sẵn sàng.

## Kết quả triển khai ngày 17/11/2026

- Production: https://caseflow-rental.vercel.app — READY, project `caseflow-rental`, team `yl-25`, gói Hobby.
- Deployment kiểm tra: `dpl_9pqTqsKjnLt1DAwT2QJPPENaewbg`. Source là working tree đã khôi phục, chưa push GitHub; không đại diện cho một commit sạch.
- Health 200, MongoDB connected; đăng nhập manager 200; catalog căn hộ, danh sách yêu cầu, kho tri thức đều 200. Chưa đăng nhập truy cập yêu cầu trả 401.
- AI intake qua binding riêng trả 200, nhãn `water`, provider `ml-service`. Chưa kiểm thử toàn bộ vòng đời ghi yêu cầu, phân quyền chéo tenant hoặc luồng email/OAuth.
- Endpoint truy xuất tri thức trả 200, chế độ retrieval; truy vấn kiểm tra về nước yếu trả 0 citations với dữ liệu đang có, chưa xác nhận chất lượng truy xuất bằng bộ tài liệu mẫu đầy đủ.
- Kiểm tra giao diện login desktop 1440px và mobile 390px; mobile không tràn ngang. HTTPS/CSP/HSTS và các header bảo vệ được kiểm tra trên domain production công khai.
- Các kiểm thử API tập trung đạt 23; build web/API local đạt. Kiểm thử serverless 2/2 và kiểm tra nạp bundle ESM đạt sau thay đổi đóng gói. Runtime log không có lỗi trong các request thành công vừa kiểm tra; chưa cấu hình hệ thống giám sát ngoài.
- CLI tự tạo automation bypass khi dùng `vercel curl` để kiểm tra deployment staging được bảo vệ. Chỉ domain production đã được kiểm tra bằng request công khai không bypass; không tắt Deployment Protection.

## Nguồn tham khảo

- [Vercel Services](https://vercel.com/docs/services)
- [Service bindings](https://vercel.com/docs/services/bindings)
- [Express](https://vercel.com/docs/frameworks/backend/express)
- [FastAPI](https://vercel.com/docs/frameworks/backend/fastapi)
- [Functions limitations](https://vercel.com/docs/functions/limitations)

## Thông báo đẩy

Tùy chọn, bật bằng năm biến `FIREBASE_*`. Cách tạo dự án Firebase và đặt biến: [PUSH_NOTIFICATIONS.md](PUSH_NOTIFICATIONS.md).

## Trợ lý tiếp nhận và soạn trả lời bằng mô hình ngôn ngữ (tùy chọn)

Không đặt các biến này thì hệ thống chỉ dùng bộ phân loại và luật tại chỗ. API cần hỗ trợ chuẩn "chat completions" của OpenAI, qua HTTPS.

| Biến | Giá trị | Bí mật |
|---|---|---|
| `LLM_API_KEY` | Khóa của bên cung cấp | Có |
| `LLM_MODEL` | Tên mô hình | Không |
| `LLM_BASE_URL` | Mặc định `https://api.openai.com/v1` | Không |
| `LLM_ALLOWED_ORGANIZATIONS` | ID tổ chức được phép gửi dữ liệu, cách nhau bằng dấu phẩy | Không |
| `LLM_USER_LIMIT_PER_MINUTE` | Mặc định 5 lượt phân tích mỗi người mỗi phút | Không |
| `LLM_DAILY_LIMIT_PER_ORG` | Mặc định 200 lượt phân tích mỗi tổ chức mỗi ngày | Không |

Mô tả gửi đi được che email, số điện thoại và số giấy tờ; tên riêng và địa chỉ viết trong câu vẫn có thể lọt. Hai hạn mức trên tính chung cho phân tích tiếp nhận và soạn trả lời từ kho tri thức. Nháp trả lời nằm ở khung “Gợi ý xử lý” trên hồ sơ: bấm “Lấy gợi ý”, rồi “Chấp nhận” để đưa vào ô phản hồi và sửa trước khi gửi.

## Công việc nền (SLA, email, dọn dẹp) khi không có người dùng

Trên Vercel không có tiến trình chạy liên tục. Công việc nền được khởi chạy sau mỗi yêu cầu đã trả lời xong (`serverlessMaintenance.ts`): mỗi công việc có khóa thuê trong cơ sở dữ liệu nên chỉ chạy một lần mỗi chu kỳ trên mọi bản chạy, và mỗi bản chạy chờ ít nhất 60 giây giữa hai lần thử. Hệ quả: khi không có ai truy cập, hạn SLA, email chờ gửi và dọn dẹp không chạy, nên chu kỳ 15 phút không được bảo đảm.

Để giữ chu kỳ ngay cả khi vắng người, đặt một lịch gọi định kỳ tới `GET /api/health`. Đường dẫn này không cần đăng nhập và không trả dữ liệu nghiệp vụ; chỉ cần có yêu cầu đến là công việc đến hạn được chạy.

- Vercel Cron Jobs (cần xác nhận gói và cú pháp cho cấu hình `services` đang dùng): mỗi 5 hoặc 15 phút, đường dẫn `/api/health`. Gói Hobby chỉ cho phép lịch mỗi ngày một lần.
- Hoặc một dịch vụ giám sát bên ngoài (ví dụ UptimeRobot) ping `/api/health` mỗi 5 phút.

Sau khi bật lịch: kiểm tra trong nhật ký Vercel rằng có yêu cầu `/api/health` đều đặn khi ngoài giờ, tạo một hồ sơ có hạn gần và xác nhận cảnh báo SLA đến đúng lúc. Không đặt lịch ping bằng cách tạo hồ sơ hoặc gọi API có ghi dữ liệu.

## Kiểm chứng vận hành ngày 14/12/2026 (`https://www.caseflow.agency`)

- **Domain & bảo mật**: `https://caseflow-rental.vercel.app` chuyển hướng `308` sang `https://www.caseflow.agency`; `GET /api/health` trả `HTTP 200`, `database: connected`, `X-Vercel-Id: hkg1::sin1::...`, đầy đủ `HSTS`, `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Permissions-Policy`.
- **Benchmark đọc production (20 req/endpoint)**:
  - `GET /api/health`: 20/20 `200`, 100% `hkg1::sin1`, `min = 80 ms`, `P50 = 104 ms`, `P95/max = 2.881 ms` (request đầu gồm cold start/TLS).
  - `GET /`: 20/20 `200`, edge `hkg1`, `min = 41 ms`, `P50 = 76 ms`, `P95/max = 598 ms`.
- **Load test cô lập (`tests/load/load-smoke.mjs`, `MongoMemoryReplSet`, concurrency = 10, 0% lỗi)**:
  - `GET /api/health` (100 req): `437,8 RPS`, `P50 = 10 ms`, `P95 = 60 ms`.
  - Nghiệp vụ có xác thực (90 req — `/api/dashboard`, `/api/cases?limit=20`, `/api/knowledge`): `51,4 RPS`, `P50 = 183 ms`, `P95 = 292 ms` (đạt ngân sách `P95 <= 1.500 ms`).
- **Tối ưu `POST /api/cases` (`CF-03`)**: Đo `Server-Timing` phát hiện `notifyMany` chiếm ~75% thời gian tạo hồ sơ (`139,7 ms`, tổng `P50 = 192 ms`) do truy vấn `CaseRecord` và ghi `Notification` tuần tự từng người nhận; sau khi gom về 1 `findOne` + 1 `Notification.bulkWrite`/`insertMany`, khâu `notify` giảm còn `25,1 ms` và tổng tạo hồ sơ giảm còn `P50 = 78 ms` (`P95 = 133 ms`, nhanh hơn ~5,5× ở bước thông báo).
- **Kiểm toán index Atlas (`CF-10`, chỉ đọc)**: chạy `npx tsx apps/api/src/scripts/auditCaseIndexes.ts` với `MONGODB_URI` trỏ tới cluster cần kiểm tra để liệt kê `$indexStats` và danh sách lệnh `dropIndex(...)` cho các index đơn cũ trước khi xóa thủ công.
- **Kiểm thử thiết bị thật (14/12/2026)**: Chủ dự án đã kiểm thử trực tiếp trên điện thoại thật gồm **Android (Chrome)** và **iOS (Safari)** tại `https://www.caseflow.agency`; giao diện và các luồng thao tác hoạt động ổn định.
- **Backup & Restore thử nghiệm (`CF-05`)**: dùng `apps/api/src/scripts/databaseBackup.ts` (đã có kiểm thử tự động trong `apps/api/tests/databaseBackup.test.ts`), luôn restore vào một database rỗng riêng biệt.
