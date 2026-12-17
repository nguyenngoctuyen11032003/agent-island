# Báo cáo M2 (Hộp thư hợp nhất, không bỏ lỡ tin)

Thiết kế: `NOTES/inbox-design.md`. Chi tiết từng vùng: `NOTES/inbox-core.md`, `inbox-store.md`, `inbox-ui.md`, `inbox-bench.md`.
CI trên GitHub không chạy được (lỗi thanh toán tài khoản); mọi kiểm tra dưới đây là chạy local.

## Đã làm (≤ 8 gạch)

1. **Lõi thuần** (`src/core/inbox-*`): chuẩn hóa tin (id ổn định, nhận diện OTP/ngân hàng, che tin nhạy cảm), quyết định hiển thị có giải thích (`show/hold/silent`, mã lý do), nhắc lại 15/30/30 phút, bản tóm tắt "Bạn đã bỏ lỡ", máy trạng thái sức khỏe nguồn. 125 test.
2. **Kho lưu trữ** (`src/main/inbox`): `node:sqlite` có sẵn trong Electron 38 (không thêm gói native), cột nội dung mã hóa AES-256-GCM, khóa bọc bằng `safeStorage` (DPAPI), chỉ mục tìm kiếm trong RAM, ghi trước hiển thị sau, nhập lũy đẳng, giữ 7/30 ngày. Mặc định chỉ ở RAM; "Lưu bền" do người dùng bật.
3. **Giao diện**: tab Hộp thư (lọc, tìm, nhóm theo cuộc trò chuyện, danh sách ảo hóa, "vì sao tin này hiện", thẻ "Bạn đã bỏ lỡ", thanh sức khỏe nguồn, "Gửi thông báo thử"), huy hiệu số trên viên thuốc, trang Cài đặt. 45 test.
4. **Ba nguồn thật đã nối**: thông báo Windows (tiến trình đọc sẵn có, thêm lệnh `resync` để bù tin khi dậy/mở khóa), agent (Claude/Codex: chờ, xong, xin quyền), nhắc lịch. Hợp đồng `runSourceContract` chạy cho cả ba (18 test).
5. **Dịch vụ** (`src/main/inbox/service.ts`): ghép lõi + kho + nguồn; tick mỗi phút (hết hạn hoãn, nhắc lại, mở bản tóm tắt khi hết DND/họp/khóa máy, dọn quá hạn); điều khiển nguồn mất quyền → nút sửa nhanh mở `ms-settings:`.
6. **Nối Electron** (`modules/inbox.ts`, `features/inbox.ts`): 12 kênh `inbox:*` kiểm kiểu tham số; module mặc định BẬT (kho ở RAM, không ghi đĩa).
7. **Lỗi thật tìm ra khi chạy app thật và đã sửa**: bộ kiểm tên kênh IPC (preload và registry) từ chối chữ hoa nên `inbox:markAll`/`setSettings` không đăng ký được (test đơn vị không bắt được); app lạ hiện chuỗi AUMID làm tên nguồn.
8. **Tìm thấy và ghi rõ giới hạn**: độ trễ toast → hộp thư (mục dưới), mất khóa DPAPI khi tiến trình bị kill ngay lần chạy đầu của hồ sơ mới.

## Số đo

| Chỉ số | Kết quả | Nguồn |
|---|---|---|
| Toàn bộ test | **148 file, 2088 pass, 5 skipped** (trước M2: 125 file, 1810) | `npx vitest run`, typecheck sạch, `npm run build` đạt |
| Truy vấn trang 100, 10 000 tin mã hóa | p95 16,2 ms (Node 24) / 10,6 ms (Electron) | `NOTES/inbox-bench.md` |
| Ghi một tin | p95 0,95 ms | cùng nguồn |
| Dựng chỉ mục tìm kiếm 20 000 tin | 965 ms (chặn luồng, chạy lười lần đầu tìm) | cùng nguồn |
| Toast thật → có trong hộp thư | **1,2–1,4 s** đo từ lúc gọi PowerShell tới lúc thấy trong `inbox:list` (gồm ~0,9 s khởi động PowerShell); tiến trình nghe hỏi mỗi 1,5 s | phép đo trong app cô lập, 4 lần |
| "Gửi thông báo thử" (selfTest đầu cuối) | ok, 1 267 ms | app cô lập |

## Bảng trạng thái

| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| 200 toast + 50 tin agent + phát lại cả lô → đúng 250 tin, invariants rỗng, `integrity_check` ok | ✅ | `wire-service.test.ts` |
| Tin nhạy cảm không lộ chữ; OTP chỉ ở RAM | ✅ | test + app thật: tin OTP hiện "Nội dung nhạy cảm được ẩn" |
| DND/họp/khóa máy không làm mất tin; hiện lại ở bản tóm tắt | ✅ (test, giờ giả lập) | `wire-service.test.ts` |
| Nhập lũy đẳng qua khởi động lại: mở lại 3 lần, số tin tăng đúng 1 mỗi lần (toast thử mới), không nhân đôi tin cũ phát lại từ Action Center | ✅ | app thật, `safeStorage` thật, thoát êm |
| `safeStorage` + SQLite mã hóa chạy trong tiến trình chính Electron | ✅ | app cô lập, `storage.mode = "disk"` |
| Tab Hộp thư, huy hiệu trên viên thuốc, lọc, nhãn nguồn | ✅ nhìn bằng ảnh chụp | ảnh chụp renderer qua CDP (đã xóa, có dữ liệu thử) |
| Toast → island < 500 ms | ❌ | 1,2–1,4 s; giới hạn của Windows: sự kiện `NotificationChanged` không dùng được (0x80070490), phải hỏi định kỳ |
| Mất tin = 0 khi kill app/máy ngủ dậy thật | ⚠️ | logic có test (bù tin khi `resume`/`unlock`, nhập lũy đẳng); chưa thử ngủ/dậy thật nhiều giờ |
| Kill tiến trình ngay lần chạy đầu của hồ sơ mới | ⚠️ | Electron chưa kịp ghi khóa `safeStorage` ra `Local State` → lần sau không giải mã được → hộp thư cũ đổi tên `.orphan-*` và tạo mới (không rơi về bản rõ). Hồ sơ đã dùng bình thường không bị |
| Gmail, Outlook/Graph, Telegram, Zalo OA, Messenger | ❌ | cần OAuth/tài khoản của bạn; chưa viết nguồn (khung `Source` + hợp đồng sẵn sàng) |
| Windows ARM64 | ⚠️ chưa thử | không có máy |
| Chế độ chia sẻ màn hình trong ngữ cảnh quyết định | ⚠️ | luôn `false`: chưa có tín hiệu thật (chỉ có che khi quay/chụp màn hình) |
| Đổi "Lưu bền" áp dụng ngay | ⚠️ | áp dụng sau khi khởi động lại |
| Hao pin, RAM ≤ 150 MB | ⚠️ chưa đo | helper PowerShell vẫn là nguồn RAM lớn (việc M0 còn lại) |

## Giới hạn nền tảng

- Windows chỉ cho đọc phần chữ hiển thị của toast (không trả lời/bấm nút thay được): "Mở" chỉ mở app gốc.
- Toast bị Windows xóa khỏi Action Center (người dùng bấm ✕ ở Windows) trước khi đọc thì không bù lại được.
- Bộ nhận diện OTP/ngân hàng/khẩn dựa từ khóa, chưa thử trên dữ liệu thật của bạn.

## Rủi ro

- Phát hiện sai "nhạy cảm" → ẩn nhầm (an toàn) hoặc sót (rủi ro thật): cần bạn dùng thử vài ngày và báo lại.
- `node:sqlite` còn gắn nhãn thử nghiệm của Node; đã cô lập sau `SqliteDb` nên đổi sang gói khác chỉ sửa một file.

## Việc cần bạn làm

1. Sửa thanh toán GitHub Actions (CI đỏ vì "recent account payments have failed").
2. Dùng bản build này vài ngày với "Chép thông báo Windows" bật; bật "Lưu bền" nếu muốn giữ tin qua lần tắt máy; báo lại tin nào bị ẩn nhầm / sót.
3. Muốn có Gmail/Outlook: tạo OAuth client Google (Desktop) và app Azure (public client), chọn "mỗi người dùng tự nhập client ID" hay xin Google xác minh. Tôi không tự tạo hay nhập khóa.
4. Trả lời các câu hỏi Q2–Q8 trong `NOTES/inbox-design.md` (tôi đã chọn mặc định hợp lý, ghi trong tài liệu).
5. `UPDATE_PUBLIC_KEY` vẫn rỗng (M1): tự chạy `scripts/gen-update-key.mjs` khi muốn phát hành có chữ ký.

## Gói tiếp theo

M3 theo Prompt (mục 7). Việc M0 còn lại nên làm trước: nối máy trạng thái `core/island-state.ts` vào `App.tsx`, thay helper PowerShell bằng native, job perf trong CI.
