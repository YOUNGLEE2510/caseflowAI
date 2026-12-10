# Thay đổi quyền tài khoản

Thao tác đổi vai trò hoặc khóa tài khoản dùng giao dịch MongoDB và một chốt ghi chung theo tổ chức. Hai quản lý khóa chéo đồng thời không được làm mất toàn bộ quản lý đang hoạt động.

MongoDB phải chạy dạng replica set (MongoDB Atlas đã hỗ trợ). `npm run docker:up` tạo khóa nội bộ `MONGO_REPLICA_KEY` trong `.env.docker` và khởi động replica set một nút `rs0`. Giữ nguyên volume và các mật khẩu hiện có; không chạy `down -v`. Nếu dùng lệnh Compose trực tiếp, cần bổ sung biến khóa này trước. Không đưa `.env.docker` lên Git.

Tài khoản hiện tại hoặc từng giữ quyền quản lý không được quản lý khác đặt lại mật khẩu qua màn hình quản trị. Chủ tài khoản dùng luồng quên mật khẩu để tự khôi phục. Cờ bảo vệ được giữ khi hạ quyền và không trả về trong API.

Kiểm thử đồng thời chạy trên MongoDB replica set tạm, tách khỏi dữ liệu thật. Cần kiểm tra khởi động Docker local trên cả volume có sẵn và volume mới khi Docker Engine hoạt động.
