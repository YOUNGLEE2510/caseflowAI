# Thông báo đẩy (Firebase Cloud Messaging)

CaseFlow chỉ dùng FCM để đẩy Web Push. Đăng nhập, cơ sở dữ liệu và tệp đính kèm không đổi. Khi thiếu cấu hình, tính năng tắt và nút bật không hiện.

## Khi nào máy nhận thông báo

- Được giao một hồ sơ: gửi cho người được giao.
- Hồ sơ khẩn cấp: nhân viên đổi mức ưu tiên thành khẩn cấp, hồ sơ được tạo với mức khẩn cấp, hoặc bộ luật gợi ý khẩn cấp khi tạo (kể cả gửi qua mã QR). Gửi cho tổ phụ trách và quản lý, trừ người vừa thao tác.
- Gợi ý khẩn cấp từ bộ luật không gửi cho tài khoản đang ẩn gợi ý AI (phục vụ thử nghiệm người dùng).
- Cư dân không nhận thông báo đẩy.

Nội dung đẩy đi qua máy chủ của Google nên chỉ có mã hồ sơ, không có tên, số điện thoại hay mô tả.

Thiết bị chỉ nhận khi phiên đăng nhập đã đăng ký nó còn hiệu lực. Đăng xuất, đăng xuất mọi thiết bị, đổi mật khẩu hoặc phiên hết hạn đều làm thiết bị ngừng nhận; đăng nhập lại đúng tài khoản trên máy đó thì tự đăng ký lại. Mỗi tài khoản giữ tối đa 5 thiết bị.

## Cấu hình (làm một lần)

1. Tại <https://console.firebase.google.com> tạo dự án (gói Spark miễn phí, không cần bật Analytics).
2. Project settings → General → Your apps → thêm Web app. Lấy `apiKey`, `appId`, `messagingSenderId`.
3. Project settings → Cloud Messaging: bảo đảm "Firebase Cloud Messaging API (V1)" đã bật; ở "Web Push certificates" tạo cặp khóa và lấy khóa công khai.
4. Project settings → Service accounts → Generate new private key. Tệp JSON tải về là **bí mật**: không đưa vào Git, không gửi qua chat.
5. Trong Vercel → dự án → Settings → Environment Variables, thêm cho Production:

| Biến | Giá trị | Bí mật |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | Toàn bộ nội dung tệp JSON (hoặc chuỗi base64 của nó) | Có |
| `FIREBASE_WEB_API_KEY` | `apiKey` | Không |
| `FIREBASE_APP_ID` | `appId` | Không |
| `FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` | Không |
| `FIREBASE_VAPID_KEY` | Khóa công khai Web Push | Không |

6. Redeploy, đăng nhập bằng tài khoản nhân viên, mở chuông thông báo và bấm "Bật thông báo đẩy".

Với Docker, đặt cùng năm biến trong `.env.docker`, dùng chuỗi base64 cho JSON service account để tránh lỗi xuống dòng, rồi chạy `npm run docker:up -- -d --build`. Dùng HTTPS hoặc localhost khi đăng ký Web Push.

Đổi khóa service account: tạo khóa mới, cập nhật biến, redeploy, rồi xóa khóa cũ trong Google Cloud Console. Đổi cặp khóa Web Push làm mọi thiết bị phải bật lại.

## Giới hạn

- Chạy trên Chrome, Edge, Firefox (máy tính và Android) qua HTTPS. iPhone và iPad chỉ hỗ trợ khi trang được cài vào màn hình chính; CaseFlow chưa có manifest cho việc này.
- Việc giao hàng do FCM và hệ điều hành quyết định; chế độ tiết kiệm pin có thể làm chậm. Chuông trong ứng dụng vẫn là nguồn chính.
- Cảnh báo SLA chưa được đẩy.
- Chưa kiểm thử với dự án Firebase thật; kiểm thử tự động dùng máy chủ FCM giả lập.
