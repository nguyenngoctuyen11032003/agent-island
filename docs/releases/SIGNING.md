# Ký bản cập nhật bằng khóa Ed25519 (hướng dẫn từng bước)

Mục đích: app chỉ cài bản cập nhật do **bạn** ký. Nếu ai đó chiếm được kho GitHub Releases hoặc chen vào đường mạng, họ không có khóa riêng của bạn nên không thể làm app cài file giả hay "giữ chân" người dùng ở bản cũ.

Tài liệu viết cho người không chuyên: cứ làm tuần tự, mỗi bước đều có lệnh cụ thể.

## 0. Hiểu nhanh (đọc một lần)

- **Khóa riêng**: một tệp chữ bí mật. Ai có nó thì ký được "bản cập nhật chính chủ". Không bao giờ để trong kho mã.
- **Khóa công khai**: một dòng chữ ngắn, không bí mật, nằm trong mã nguồn app. App dùng nó để kiểm chữ ký.
- **Hai khóa: chính + phụ.** Mã nguồn có hai ô: `UPDATE_PUBLIC_KEY` (khóa chính, dùng hằng ngày, khóa riêng nằm trong kho bí mật CI) và `UPDATE_BACKUP_PUBLIC_KEY` (khóa phụ, khóa riêng **cất offline**, chỉ dùng khi nghi lộ khóa chính). Chữ ký hợp lệ nếu khớp **một trong hai**.
- **`latest.json` (manifest) có hai lược đồ**:
  - **v2 (mặc định, `agent-island-update/2`)**: ký cả `version`, `url`, `sha256`, `size` **và** `seq` (số thứ tự phát hành), `expiresAt` (hạn dùng), `releasedAt`, `notes`.
  - **v1 (cũ, `agent-island-update/1`)**: chỉ ký bốn trường đầu. App vẫn hiểu v1 nhưng ghi cảnh báo "lược đồ cũ" vì không chống được phát lại.
- **`seq` + `expiresAt`** chặn hai kiểu tấn công mà chỉ so số phiên bản không chặn được: *phát lại* (kẻ xấu đưa lại manifest cũ đã ký) và *đóng băng* (giữ manifest cũ để người dùng không thấy bản vá). App nhớ `seq` cao nhất đã thấy, từ chối `seq` cũ hơn, từ chối manifest hết hạn hoặc có hạn xa hơn 90 ngày sau ngày phát hành.
- **Hiện tại cả hai ô khóa trong mã đang để trống** (`""`). Khi trống, app vẫn cập nhật được nhưng chỉ kiểm SHA-256 qua HTTPS, và Cài đặt › Cập nhật hiện dòng "Chưa cấu hình khóa ký". Làm theo các bước dưới để bật chữ ký thật.

Bạn cần: máy Windows có Node.js (đã dùng để chạy dự án), quyền quản trị kho GitHub, một chỗ cất đồ nhạy cảm (trình quản lý mật khẩu hoặc ổ USB mã hóa).

## A. Tạo khóa CHÍNH (làm một lần, trên máy của bạn, không cần mạng)

1. Mở PowerShell **ở thư mục khác thư mục dự án** (ví dụ `C:\Users\<tên bạn>`). Script từ chối ghi khóa riêng vào trong thư mục dự án, để bạn không lỡ commit nó.
2. Chạy (thay đường dẫn dự án cho đúng):
   ```powershell
   node D:\duong-dan-toi-du-an\scripts\gen-update-key.mjs C:\Users\<tên bạn>\agent-island-chinh.pem
   ```
3. Lệnh in ra hai thứ:
   - dòng `Khóa riêng đã ghi vào: ...`: tệp `.pem` là khóa riêng. **Giữ kín.**
   - dòng `UPDATE_PUBLIC_KEY = "xxxxxxxx..."`: khóa công khai. Chép lại nguyên chuỗi trong dấu ngoặc kép.
4. (Không tạo tệp) Chạy lệnh không kèm đường dẫn: khóa riêng in ra màn hình **một lần duy nhất**, không lưu ở đâu. Chép ngay.

## B. Tạo khóa PHỤ (cũng một lần, cũng offline, **trước khi** phát hành bản có khóa)

Làm thêm cờ `--backup` và một tên tệp khác:

```powershell
node D:\duong-dan-toi-du-an\scripts\gen-update-key.mjs --backup C:\Users\<tên bạn>\agent-island-phu.pem
```

Lệnh in `UPDATE_BACKUP_PUBLIC_KEY = "..."`. Chép chuỗi này. Khóa phụ **phải khác** khóa chính (script luôn tạo cặp mới, nên chỉ cần đừng dùng lại tệp cũ).

**Vì sao cần khóa phụ ngay từ đầu?** Khóa công khai nằm cứng trong app. Nếu chỉ có một khóa và nó bị lộ, mọi app đã cài sẽ không nhận khóa mới (xem mục F). Có sẵn khóa phụ trong app từ trước thì bạn xoay khóa được mà không bắt người dùng cài tay.

## C. Bảo quản khóa

| | Khóa chính | Khóa phụ |
| --- | --- | --- |
| Dùng khi nào | Mỗi lần phát hành | Chỉ khi nghi lộ khóa chính (xoay khóa) |
| Cất ở đâu | GitHub secret `UPDATE_SIGNING_KEY` **và** bản sao lưu offline | **Chỉ offline**: KHÔNG đưa vào GitHub/CI |
| Sao lưu | 1 bản trong trình quản lý mật khẩu + 1 bản trên ổ USB mã hóa | Ít nhất **2 bản ở 2 nơi khác nhau** (USB mã hóa + trình quản lý mật khẩu) |

Quy tắc:

1. **Khóa chính vào GitHub secret**: kho › Settings › Secrets and variables › Actions › New repository secret. Name đúng `UPDATE_SIGNING_KEY`. Secret: mở tệp `.pem` bằng Notepad, chép **toàn bộ** nội dung (gồm dòng `-----BEGIN PRIVATE KEY-----` và `-----END PRIVATE KEY-----`), dán vào, Add secret.
2. **Bật xác thực hai lớp (2FA)** cho mọi tài khoản có quyền quản trị kho; chỉ cho ít người nhất có thể quyền sửa secret và workflow.
3. **Không** gửi khóa riêng qua chat/email, không chụp màn hình, không để trong thư mục dự án, không dán vào issue/PR. Đừng quên: xóa trong git **không** xóa khỏi lịch sử.
4. **Sau khi cất xong, xóa tệp `.pem` trên máy làm việc** (hoặc để trên ổ USB mã hóa). Kiểm tra bản sao lưu **mở được** (hỏi chính bạn: "nếu máy này hỏng ngay bây giờ, tôi có khôi phục khóa phụ không?").
5. Mỗi quý: kiểm tra lại bản sao lưu còn đọc được; xem danh sách người có quyền sửa secret.
6. **Mất khóa phụ** (còn khóa chính): tạo khóa phụ mới (mục B), đặt `UPDATE_BACKUP_PUBLIC_KEY` mới, phát hành bình thường (ký bằng khóa chính). **Mất khóa chính** (còn khóa phụ): làm quy trình xoay khóa ở mục F ngay.

## D. Đưa khóa công khai vào bản build (qua PR)

Chỉ làm sau khi đã làm xong A, B và đặt secret ở C.1.

1. Tạo nhánh mới, ví dụ `chore/update-public-key`.
2. Mở `src/main/updater.ts`, tìm và điền hai dòng (chỉ dán chuỗi công khai, không bao giờ dán khóa riêng):
   ```ts
   export const UPDATE_PUBLIC_KEY = "<chuỗi từ bước A>";
   export const UPDATE_BACKUP_PUBLIC_KEY = "<chuỗi từ bước B>";
   ```
3. Khi bản phát hành **đầu tiên dùng v2** đã ra, đổi thêm `export const UPDATE_MIN_SCHEME: 1 | 2 = 2;` để app mới cài về **không bao giờ** nhận manifest v1 (chặn kẻ xấu hạ cấp lược đồ để bỏ qua `seq`/hạn dùng).
4. Chạy `npm run typecheck` và `npm test`.
5. Mở PR, chờ CI xanh, merge vào `main`.

Nếu bạn điền khóa công khai mà workflow chưa có khóa riêng, workflow **dừng** và từ chối phát hành (xem mục E), để không đẩy ra bản mà mọi app đã cài sẽ từ chối.

Lưu ý: những bản app đã cài **trước** khi có khóa công khai không kiểm chữ ký. Chỉ các bản phát hành **sau** mục D mới tự bảo vệ được.

## E. Phát hành và kiểm tra

1. Phát hành như bình thường (xem `PROCESS.md`): đẩy tag `vX.Y.Z`.
2. Workflow ký `latest.json` bằng `UPDATE_SIGNING_KEY` (mặc định lược đồ v2: `seq` = số giây Unix lúc ký, hạn dùng 60 ngày; muốn đổi: `--valid-days N` với N từ 1 đến 90, `--seq N`). Sau đó chạy `node scripts/release-check.mjs --manifest release/latest.json`:
   - đã điền khóa công khai mà `latest.json` thiếu chữ ký / ký bằng khóa lạ / hết hạn / hạn quá 90 ngày / thiếu `seq` → workflow **dừng**, chưa tạo Release nào;
   - ký bằng **khóa phụ** → cho qua nhưng in cảnh báo to ("đang xoay khóa": xem mục F);
   - chưa điền khóa công khai → cho qua và ghi cảnh báo.
3. Mở trang Release: cuối phần ghi chú phải có dòng **"latest.json đã ký Ed25519."**. Thấy **"CHƯA ký Ed25519"** nghĩa là secret đang thiếu hoặc rỗng.
4. Tải `latest.json` về, mở bằng Notepad: phải có `"scheme": "agent-island-update/2"`, `"seq"`, `"expiresAt"`, `"sig"`.
5. Thử trên máy có bản cũ: **Kiểm tra ngay**. Thẻ bản mới phải hiện "Chữ ký hợp lệ + SHA-256 khớp".

**Làm mới manifest (quan trọng):** manifest có hạn (tối đa 90 ngày). Nếu quá hạn mà bạn không phát hành bản mới, **mọi app** sẽ báo "thông tin cập nhật đã hết hạn" và không cập nhật. Vì vậy cứ khoảng **30 ngày** hãy chạy lệnh làm mới (ký lại đúng bản đang phát hành, `seq` tăng, hạn mới, không cần build lại):

```powershell
$env:UPDATE_SIGNING_KEY = Get-Content -Raw C:\duong-dan\khoa-chinh.pem   # chỉ trên máy bạn tin cậy
node scripts\make-update-manifest.mjs --refresh latest.json
# rồi tải latest.json mới lên đúng Release đang phát hành (thay tệp cũ)
```

Có thể tự động hóa bằng workflow định kỳ dùng secret `UPDATE_SIGNING_KEY` (mẫu trong `NOTES/sec-update.md`). `release-check` cảnh báo khi hạn còn dưới 14 ngày.

## F. Khi khóa bị lộ hoặc nghi bị lộ: quy trình XOAY KHÓA

Hai điều cần nhớ trước khi làm:

- App đã cài chỉ tin các khóa **được nhúng sẵn trong bản của nó**. Muốn app tin một khóa mới thì khóa đó phải được ký bằng khóa mà app **đang** tin (đó là lý do có khóa phụ).
- Khi app nhận một bản **ký bằng khóa phụ**, nó **thu hồi khóa chính vĩnh viễn**: từ đó manifest ký bằng khóa chính cũ (kể cả của kẻ xấu) bị từ chối. Cho nên đừng ký thử bằng khóa phụ khi chưa cần.

### F1. Nghi lộ khóa CHÍNH, còn giữ khóa phụ (trường hợp phổ biến)

1. **Chặn ký thêm bằng khóa cũ.** Xóa secret `UPDATE_SIGNING_KEY` trên GitHub; tạm tắt workflow phát hành (Actions › release › ⋯ › Disable workflow). Đổi mật khẩu/token của tài khoản GitHub, kiểm tra danh sách thiết bị và token truy cập.
2. **Dọn dẹp.** Nếu thấy Release hoặc `latest.json` bạn không tạo, xóa chúng (xem "Rút lại một bản lỗi" trong `PROCESS.md`).
3. **Tạo khóa phụ MỚI** (offline, như mục B): `node scripts\gen-update-key.mjs --backup C:\...\agent-island-phu2.pem`. Cất cẩn thận như mục C.
4. **Sửa mã (PR)** trong `src/main/updater.ts`:
   - `UPDATE_PUBLIC_KEY` = chuỗi công khai của **khóa phụ CŨ** (khóa phụ cũ được thăng làm khóa chính);
   - `UPDATE_BACKUP_PUBLIC_KEY` = chuỗi công khai của **khóa phụ MỚI** (bước 3).
5. **Ký bản "xoay khóa" bằng khóa phụ cũ.** Đặt tạm secret `UPDATE_SIGNING_KEY` = nội dung khóa riêng của khóa phụ cũ, bật lại workflow, đẩy tag bản mới (nên là bản vá nhỏ). Ngay khi workflow xong, **xóa secret tạm hoặc giữ nó làm khóa chính mới** (nó bây giờ chính là khóa chính, nên để trong kho bí mật là đúng). Khóa phụ mới (bước 3) vẫn chỉ ở offline.
   - `release-check` sẽ chạy trên mã đã sửa ở bước 4: chữ ký khớp khóa chính mới, không báo gì lạ.
6. **Các app cũ** (đang tin khóa chính cũ + khóa phụ cũ) sẽ nhận bản này như "ký bằng khóa phụ": cập nhật được bình thường **và thu hồi khóa chính cũ**. Bản mới của app đã chứa bộ khóa mới. Từ giờ chỉ phát hành bằng khóa chính mới.
7. **Thông báo cho người dùng** (README/kênh liên lạc): cập nhật lên bản này càng sớm càng tốt; ai nghi ngờ thì tải trình cài trực tiếp từ trang Release chính chủ và so SHA-256.
8. Ghi lại sự việc: lộ thế nào, từ khi nào, đã làm gì (để rút kinh nghiệm).

**Giới hạn phải hiểu rõ (không có phép màu):**

- Trong khoảng từ lúc lộ đến lúc một app nhận được bản xoay khóa, kẻ giữ khóa chính cũ **vẫn có thể** ký bản giả mà app đó chấp nhận, nếu chúng còn kiểm soát được kênh phân phối (kho GitHub hoặc đường mạng của người dùng). Vì thế bước 1–2 (chặn kênh) quan trọng hơn bất cứ bước kỹ thuật nào.
- App nào chưa từng nhận bản xoay khóa sẽ tiếp tục tin khóa chính cũ. Những người đó nên cài tay bản mới từ Release chính chủ.
- Số thứ tự `seq` của hai khóa được app đếm **riêng**, nên kẻ giữ khóa chính cũ không thể "đầu độc" bằng `seq` khổng lồ để chặn bản ký bằng khóa phụ.

### F2. Khóa chính đã bị thu hồi (sau khi đã xoay) hoặc khóa chính đã mất hẳn

- **Đã xoay xong (F1)**: khóa chính cũ bị thu hồi trong app nào đã nhận bản xoay. Việc còn lại: đảm bảo **mã nguồn không còn chuỗi công khai cũ**, và khóa riêng cũ nếu tìm lại được thì hủy. Nếu sau này khóa cũ bị lộ thêm lần nữa, app đã nhận bản xoay không bị ảnh hưởng.
- **Mất khóa chính nhưng khóa phụ còn nguyên**: coi như bị lộ, làm F1 (bước 1 có thể bỏ qua nếu chắc chắn là mất chứ không phải lộ).
- **Mất khóa chính và đã dùng/mất luôn khóa phụ**: không có đường tự động. Tạo cặp khóa chính + phụ mới (mục A, B), sửa mã (mục D), phát hành bản mới, và **người dùng phải tải trình cài mới thủ công** từ trang Release (so SHA-256), cài đè. Thông báo rõ điều này.

### F3. Nghi lộ khóa PHỤ (khóa chính còn an toàn)

1. Tạo khóa phụ mới (mục B). PR: chỉ đổi `UPDATE_BACKUP_PUBLIC_KEY` sang khóa mới. Phát hành bình thường bằng khóa chính.
2. Hiểu giới hạn: app cũ vẫn tin khóa phụ cũ cho tới khi cập nhật. Phát hành sớm để thu hẹp khoảng hở; thông báo người dùng cập nhật.

### F4. Thử quy trình xoay khóa trước khi cần

Thử trên máy dev, **không dùng khóa thật**: sinh hai cặp khóa tạm, chạy app dev với `AGENT_ISLAND_UPDATE_PUBKEY` và một nguồn `http://127.0.0.1:<cổng>/latest.json` (xem `tests/release/update-v2-service.test.ts` mục "xoay khóa" để biết kịch bản tự động hóa). Biến môi trường này **chỉ có tác dụng khi chạy từ mã nguồn**; bản đã đóng gói bỏ qua nó.

## G. Những điều KHÔNG làm

- Không commit khóa riêng, tệp `.pem`, hay nội dung của chúng (kể cả nhánh nháp, kể cả "xóa ngay sau đó": lịch sử git vẫn giữ).
- Không dán khóa riêng vào issue, PR, chat, email, hay chụp màn hình.
- Không đặt khóa **phụ** vào GitHub secret/CI.
- Không dùng chung các khóa này cho việc khác (ví dụ ký chứng chỉ Authenticode).
- Không điền `UPDATE_PUBLIC_KEY` khi chưa đặt secret `UPDATE_SIGNING_KEY`.
- Không sửa `latest.json` bằng tay sau khi ký: đổi bất kỳ trường nào (kể cả `notes`, `seq`, `expiresAt`) làm chữ ký hỏng và app từ chối.
- Không điền khóa công khai là chuỗi lạ hoặc có khoảng trắng thừa: khóa hỏng khiến app **từ chối mọi cập nhật** (lỗi `bad-key`), không bỏ qua kiểm chữ ký.
- Không dùng `AGENT_ISLAND_UPDATE_PUBKEY`/`AGENT_ISLAND_UPDATE_FEED` cho người dùng thật: chúng chỉ để thử trên máy dev, bản đóng gói bỏ qua (và ghi một dòng vào nhật ký, không kèm giá trị).
- Chữ ký này **không thay** chứng chỉ Authenticode: Windows SmartScreen vẫn cảnh báo bản chưa có Authenticode. Chữ ký này chỉ bảo vệ đường cập nhật trong app.

## H. Chữ ký bao phủ những gì

- **v2**: `version`, `url`, `sha256`, `size`, `seq`, `expiresAt`, `releasedAt`, `notes`, kèm tiền tố lược đồ nên chữ ký v1 và v2 không dùng lẫn được. Trình cài được bảo vệ gián tiếp qua `sha256` (app băm lại tệp lúc tải và ngay trước khi cài).
- **v1** (chỉ để tương thích): `version`, `url`, `sha256`, `size`. `notes`/`releasedAt` không được ký, app ghi cảnh báo "lược đồ cũ".
- App chỉ tải từ `github.com` và các máy chủ tệp phát hành của GitHub (`objects.githubusercontent.com`, `release-assets.githubusercontent.com`, `github-releases.githubusercontent.com`); chuyển hướng sang miền khác hoặc sang HTTP bị từ chối.

### Thông báo lỗi người dùng có thể gặp

| Mã | Nghĩa | Việc cần làm |
| --- | --- | --- |
| `bad-signature` | Chữ ký không khớp khóa nào (hoặc khóa chính đã bị thu hồi) | Tải trình cài từ trang Release chính chủ; chủ dự án kiểm tra secret ký |
| `replay` | Manifest cũ hơn cái app đã thấy | Thường là sự cố mạng/giả mạo; thử lại sau |
| `expired` | Manifest hết hạn | Chủ dự án làm mới manifest (mục E) |
| `bad-validity` | Hạn dùng sai (quá xa, hoặc trước ngày phát hành) | Chủ dự án kiểm tra `--valid-days` |
| `clock-skew` | Đồng hồ máy lệch hơn 1 ngày (hoặc bị chỉnh lùi) | Chỉnh lại ngày giờ máy |
| `scheme-downgrade` | Manifest dùng lược đồ cũ hơn cái app đã thấy | Không làm gì: app đang tự bảo vệ |
| `unsupported-scheme` | Lược đồ mới hơn app hiểu | Cài tay bản app mới |
| `bad-key` | Khóa trong app cấu hình sai | Chủ dự án sửa `updater.ts`, phát hành lại |

## I. Giữ bản cũ và quay về khi bản mới lỗi

- Trình cài của Windows (NSIS) **cài đè** lên thư mục cũ nên không giữ được "bản cũ chạy song song". Thay vào đó app giữ **trình cài của bản đã chạy khỏe** (sau 60 giây liên tục) trong thư mục dữ liệu app (`updates\keep`), hoặc nhớ địa chỉ + SHA-256 từ manifest đã ký để tải lại khi cần.
- Nếu bản mới **thoát bất thường 2 lần liên tiếp** lúc khởi động (trong khoảng 60 giây đầu mỗi lần), app **hỏi** bằng hộp thoại hệ thống có muốn quay về bản trước không. Không bao giờ tự quay về mà không hỏi. Đồng ý thì app kiểm SHA-256 rồi mở trình cài của bản trước (có giao diện).
- Giới hạn: không bắt được trường hợp app chết trước khi chạy được mã (thiếu DLL, hỏng cài đặt); bản cài thủ công chưa từng được app xác nhận khỏe thì chưa có điểm quay về (app sẽ chỉ dẫn mở trang Release).
