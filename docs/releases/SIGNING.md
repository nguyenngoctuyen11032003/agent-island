# Ký bản cập nhật bằng khóa Ed25519 (hướng dẫn từng bước)

Mục đích: app chỉ cài bản cập nhật do **bạn** ký. Nếu ai đó chiếm được kho GitHub Releases hoặc chen vào đường mạng, họ không có khóa riêng của bạn nên không thể làm app cài file giả.

Cách hoạt động, nói ngắn gọn:

- **Khóa riêng** (bí mật): nằm trong GitHub secret `UPDATE_SIGNING_KEY`. Workflow phát hành dùng nó để ký `latest.json`.
- **Khóa công khai** (không bí mật): một dòng chữ ngắn nằm trong mã nguồn app (`UPDATE_PUBLIC_KEY` trong `src/main/updater.ts`). App dùng nó để kiểm chữ ký.
- **Hiện tại `UPDATE_PUBLIC_KEY` đang để trống.** Khi trống, app vẫn cập nhật được nhưng chỉ kiểm SHA-256 qua HTTPS, và màn hình Cài đặt › Cập nhật hiện dòng "Chưa cấu hình khóa ký". Làm theo các bước dưới đây để bật chữ ký thật.

Bạn cần: máy Windows có Node.js (đã dùng để chạy dự án), quyền quản trị kho GitHub.

## A. Tạo khóa (làm một lần)

1. Mở PowerShell **ở thư mục khác thư mục dự án** (ví dụ `C:\Users\<tên bạn>`). Script từ chối ghi khóa riêng vào trong thư mục dự án, để bạn không lỡ commit nó.
2. Chạy lệnh sau, thay đường dẫn dự án cho đúng:
   ```powershell
   node D:\duong-dan-toi-du-an\scripts\gen-update-key.mjs C:\Users\<tên bạn>\agent-island-update.pem
   ```
3. Lệnh in ra hai thứ:
   - dòng `Khóa riêng đã ghi vào: ...`: tệp `.pem` là khóa riêng. **Giữ kín.**
   - dòng `UPDATE_PUBLIC_KEY = "xxxxxxxx..."`: đây là khóa công khai. Chép lại nguyên chuỗi trong dấu ngoặc kép.
4. (Cách khác, không tạo tệp) Chạy lệnh không kèm đường dẫn: `node scripts\gen-update-key.mjs`. Khóa riêng sẽ in ra màn hình **một lần duy nhất**; chép ngay, vì nó không được lưu ở đâu cả.

## B. Đặt khóa riêng vào GitHub secret

1. Mở kho trên GitHub › **Settings** › **Secrets and variables** › **Actions**.
2. Bấm **New repository secret**.
3. Ô **Name** gõ đúng: `UPDATE_SIGNING_KEY`
4. Ô **Secret**: mở tệp `.pem` bằng Notepad, chép **toàn bộ** nội dung (gồm dòng `-----BEGIN PRIVATE KEY-----` và `-----END PRIVATE KEY-----`), dán vào.
5. Bấm **Add secret**.
6. Cất tệp `.pem` vào nơi an toàn (trình quản lý mật khẩu, ổ USB mã hóa), hoặc xóa nếu bạn chấp nhận phải tạo khóa mới khi mất. Không gửi qua chat/email, không đưa vào thư mục dự án, không chụp màn hình.

## C. Dán khóa công khai vào app (qua PR)

1. Tạo nhánh mới, ví dụ `chore/update-public-key`.
2. Mở `src/main/updater.ts`, tìm dòng `export const UPDATE_PUBLIC_KEY = "";` và dán chuỗi ở bước A.3 vào giữa hai dấu ngoặc kép.
3. Chạy `npm run typecheck` và `npm test`.
4. Mở PR, chờ CI xanh, rồi merge vào `main`.

Chỉ nên làm bước C **sau** bước B. Nếu bạn điền khóa công khai mà workflow chưa có khóa riêng, workflow sẽ dừng và từ chối phát hành (xem phần D), để không đẩy ra bản mà mọi app đã cài sẽ từ chối.

Lưu ý: những bản app đã cài **trước** khi có khóa công khai không kiểm chữ ký. Chỉ các bản phát hành **sau** bước C mới tự bảo vệ được.

## D. Phát hành và kiểm tra

1. Phát hành như bình thường (xem `PROCESS.md`): đẩy tag `vX.Y.Z`.
2. Workflow tự ký `latest.json` nếu có secret `UPDATE_SIGNING_KEY`. Sau đó chạy `node scripts/release-check.mjs --manifest release/latest.json`:
   - đã điền khóa công khai mà `latest.json` thiếu chữ ký hoặc ký bằng khóa khác → workflow **dừng**, chưa tạo Release nào;
   - chưa điền khóa công khai → cho qua và ghi cảnh báo.
3. Khi workflow xong, mở trang Release. Ở cuối phần ghi chú phải có dòng **"latest.json đã ký Ed25519."**. Nếu thấy **"CHƯA ký Ed25519"** nghĩa là secret `UPDATE_SIGNING_KEY` đang thiếu hoặc rỗng; bản đó vẫn phát hành được (khi khóa công khai còn trống) nhưng chưa được bảo vệ.
4. Tải tệp `latest.json` về, mở bằng Notepad: phải có trường `"sig"`.
5. Thử trên máy có bản cũ (đã bật "Cập nhật"): bấm **Kiểm tra ngay**. Thẻ bản mới phải hiện dòng "Chữ ký hợp lệ + SHA-256 khớp".

## E. Khi khóa riêng bị lộ hoặc nghi bị lộ

Thứ tự này quan trọng. Hãy làm ngay:

1. **Xóa secret cũ** `UPDATE_SIGNING_KEY` trên GitHub (Settings › Secrets and variables › Actions) để không ai (kể cả workflow) ký thêm bằng khóa đó.
2. **Rút các bản đáng ngờ**: nếu thấy Release nào bạn không tạo, xóa Release và asset `latest.json` đó (xem mục "Rút lại một bản lỗi" trong `PROCESS.md`).
3. Tạo cặp khóa mới (phần A), đặt secret mới (phần B) với **cùng tên** `UPDATE_SIGNING_KEY`.
4. Làm PR đổi `UPDATE_PUBLIC_KEY` sang khóa công khai mới (phần C) và phát hành bản mới.
5. **Hãy hiểu giới hạn này:** các app đã cài đang giữ khóa công khai **cũ** trong mã. Chúng sẽ **từ chối** bản mới ký bằng khóa mới. Vì vậy người dùng hiện có phải **tải trình cài mới thủ công** từ trang Release chính chủ và so SHA-256, rồi cài đè. Hãy thông báo điều này cho họ (README, kênh liên lạc của bạn).
6. Nếu bạn vẫn còn **giữ** khóa cũ và chắc chắn kẻ xấu chưa dùng nó, có thể phát hành một bản chuyển tiếp: chứa khóa công khai mới nhưng ký bằng khóa cũ, để app cũ tự nâng cấp được. Không làm cách này nếu có dấu hiệu kẻ xấu đã ký bản giả.
7. Ghi lại sự việc: lộ thế nào, thời điểm nào, đã làm gì.

## F. Những điều KHÔNG làm

- Không commit khóa riêng, tệp `.pem`, hay nội dung của chúng vào kho (kể cả nhánh nháp, kể cả "xóa ngay sau đó": lịch sử git vẫn giữ).
- Không dán khóa riêng vào issue, PR, chat, email, hay chụp màn hình.
- Không dùng chung khóa này cho việc khác.
- Không điền `UPDATE_PUBLIC_KEY` khi chưa đặt secret `UPDATE_SIGNING_KEY` (workflow sẽ từ chối, và app đã cài sẽ từ chối bản chưa ký).
- Không sửa `latest.json` bằng tay sau khi workflow ký: bất kỳ thay đổi nào ở `version`, `url`, `sha256`, `size` làm chữ ký hỏng và app từ chối.
- Không đặt khóa công khai là chuỗi lạ hoặc chỗ trống thừa: khóa hỏng khiến app **từ chối mọi cập nhật** (báo lỗi `bad-key`), chứ không bỏ qua kiểm chữ ký.
- Không dùng biến môi trường `AGENT_ISLAND_UPDATE_PUBKEY` cho người dùng thật; nó chỉ để thử trên máy dev.
- Đừng nghĩ chữ ký thay được chứng chỉ Authenticode: hai thứ khác nhau. Chữ ký này chỉ bảo vệ đường cập nhật trong app; Windows SmartScreen vẫn cảnh báo bản chưa có Authenticode.

## Chữ ký bao phủ những gì

Chữ ký phủ bốn trường: `version`, `url`, `sha256`, `size`. Trình cài được bảo vệ gián tiếp qua `sha256` (app băm lại tệp tải về và ngay trước khi cài). Các trường `notes` và `releasedAt` chỉ để hiển thị và **không** được ký.
