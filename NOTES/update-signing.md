# Chữ ký Ed25519 cho bản cập nhật (prompt 14.1)

Nhánh `feat/update-signing`. Không có khóa thật nào được tạo hoặc commit: `UPDATE_PUBLIC_KEY` vẫn là `""` (có test khóa điều này). Hướng dẫn cho người phát hành: `docs/releases/SIGNING.md`.

## 1. Đã đúng (đã đọc mã và kiểm bằng test)

- `verifyManifestSignature` dùng `node:crypto` Ed25519 thật; sửa `version`/`url`/`sha256`/`size` sau khi ký, chữ ký của khóa khác, chữ ký bị cắt, thiếu `sig` đều bị từ chối (test `update-signing.test.ts`).
- `check()` kiểm chữ ký TRƯỚC khi xét phiên bản, nên không thể hạ cấp bằng cách sửa `version` của manifest đã ký; bản ký hợp lệ nhưng cũ hơn bị `refused: "downgrade"`, không tải được.
- `download()` băm khi tải, so cả kích thước lẫn SHA-256; `install()` băm lại trước khi chạy. Tệp tải về khác với manifest đã ký (cùng kích thước) → `hash-mismatch` và xóa tệp.
- Renderer ĐÃ dùng `signature`: `UpdateNotice.tsx` hiện "Chưa cấu hình khóa ký: chỉ kiểm SHA-256 qua HTTPS" khi `not-configured` (trạng thái `available`/`ready`), và "Chữ ký hợp lệ + SHA-256 khớp" khi `valid`. Không cần đổi UI cho mục này.
- Quy trình `release.yml` thật sự ký khi có secret (`UPDATE_SIGNING_KEY` truyền vào bước `make-update-manifest.mjs`) và vẫn phát hành, ghi "CHƯA ký", khi thiếu.
- Script ký và app dùng cùng `canonicalPayload` (test sẵn có).

## 2. Sai/thiếu đã phát hiện và đã sửa

| # | Phát hiện | Cách xử lý |
|---|-----------|------------|
| 1 | Khóa công khai hỏng (sai độ dài/không phải base64) làm `verifyManifestSignature` trả `false` → app báo "chữ ký không hợp lệ" cho MỌI bản, người dùng không biết lỗi nằm ở cấu hình. Fail-closed nhưng sai thông điệp. Ngoài ra khóa chuỗi toàn khoảng trắng bị coi là "đã cấu hình". | Thêm `parsePublicKey` (nghiêm ngặt) và mã lỗi mới `bad-key` với thông điệp rõ; kiểm khóa TRƯỚC khi chạm mạng. Khóa rỗng giữ nguyên hành vi cũ. |
| 2 | `Buffer.from(x, "base64")` bỏ qua ký tự lạ: khóa 32 byte + rác phía sau, và chữ ký `sig + "!!!"`, đều được chấp nhận (chữ ký biến dạng/malleable). Test đã đỏ trước khi sửa. | `strictBase64`: mã hóa lại và so từng ký tự; chữ ký phải đúng 64 byte. |
| 3 | `canonicalPayload` nối trường bằng `\n` nhưng không cấm `\n`/`\r` trong trường. `parseManifest` cho qua `url` có xuống dòng/tab/khoảng trắng/Unicode (vì `new URL()` âm thầm bỏ ký tự điều khiển nên `checkUrl` vẫn đạt, trong khi chuỗi ký dùng URL thô). Không khai thác được trực tiếp (sha256 và size cố định dạng) nhưng là nhập nhằng không cần có. | `canonicalPayload` (app và script) ném lỗi khi trường chứa `\r`/`\n`; `parseManifest` chỉ nhận URL gồm ASCII in được (`\x21-\x7e`). `verifyManifestSignature` bắt lỗi → `false`. |
| 4 | Thêm cờ `requireSignature` (UpdaterDeps). Mặc định = có `publicKey`. `true` mà thiếu khóa → `bad-key`. `false` KHÔNG hạ được yêu cầu khi đã có khóa. Khóa trống + không cờ = hành vi cũ (chỉ SHA-256, `signature: "not-configured"`). | `updater.ts` |
| 5 | Workflow có thể phát hành `latest.json` chưa ký/ký nhầm khóa trong khi app đã có `UPDATE_PUBLIC_KEY`: mọi app đã cài từ chối bản đó, âm thầm. | `release-check.mjs --manifest` (bước mới trong `release.yml`, trước `gh release create`): khóa đã điền mà thiếu sig/sig sai/khóa hỏng → dừng. Khóa trống → chỉ cảnh báo. |
| 6 | `gen-update-key.mjs` cho ghi khóa riêng vào bất kỳ đường dẫn nào, kể cả trong repo; bắt buộc có tham số. | Từ chối đường dẫn trong repo (theo dõi `..`, symlink/junction, thư mục chưa tồn tại); ghi `wx` (không ghi đè); không tham số → in khóa riêng ra stdout một lần (cảnh báo ở stderr). Có test round-trip gen → ký → app xác minh. |
| 7 | `platform:info` chỉ có `signedFeed` (true cả khi khóa hỏng). | Thêm `updateKey: "not-configured" \| "configured" \| "invalid"` (giữ `signedFeed`, nay = khác `not-configured`), và log lỗi lúc khởi động nếu khóa hỏng. |

Test cũ không bị sửa hay nới lỏng. `tests/release/update-verify.test.ts` ("cố định thứ tự trường, không phụ thuộc notes/sig") vẫn đúng.

## 3. Giới hạn đã biết, chưa làm

- `notes` và `releasedAt` không nằm trong chuỗi ký (chỉ hiển thị, UI render `notes` dạng văn bản `<pre>`). Muốn ký chúng cần `agent-island-update/2` và app phải hiểu cả hai phiên bản; chưa cần vì chưa có bản nào đã ký.
- Không chống phát lại bản cũ đã ký nhưng vẫn cao hơn bản đang chạy (cần thêm "hạn dùng"/số thứ tự); chống hạ cấp chỉ so version.
- Khóa công khai biên dịch cứng vào app: xoay khóa không tự đến được app đã cài (xem `SIGNING.md` mục E).
- Biến môi trường `AGENT_ISLAND_UPDATE_PUBKEY` / `AGENT_ISLAND_UPDATE_FEED` vẫn dùng được trong bản đóng gói (README ghi là để thử). Kẻ đã kiểm soát môi trường người dùng đã đủ quyền chạy mã, nên không đổi; nhưng nếu muốn cứng hơn thì chỉ cho phép khi `!app.isPackaged`.
- Chưa chạy workflow thật trên GitHub (không có mạng/không phép); `release.yml` được kiểm bằng test văn bản + `release-check --manifest`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

(Các file ngoài vùng được sửa; chưa động tới.)

1. **`.gitignore`**: thêm để chặn tệp khóa lỡ để trong thư mục dự án (script đã từ chối ghi vào repo, đây là lớp phòng thêm):
   ```
   *.pem
   *.key
   agent-island-update*
   ```
2. **Renderer, `src/renderer/UpdateNotice.tsx`** (bảng `ERR`) và **`src/renderer/i18n/updates.ts`**: ánh xạ mã lỗi mới `"bad-key"` → khóa i18n riêng, ví dụ `updates.errKey`: vi "Khóa xác thực cập nhật của app bị cấu hình sai: đã từ chối cập nhật. Hãy tải bản cài mới từ trang Release.", en "The app's update-verification key is misconfigured: updates refused. Install a fresh build from the Release page." Hiện `bad-key` rơi vào `updates.errOther` (đúng hướng nhưng chung chung).
3. **`src/renderer/types/updates.d.ts`**: thêm `updateKey: "not-configured" | "configured" | "invalid"` vào `PlatformInfo` (nếu muốn Cài đặt › Cập nhật hiện trạng thái khóa ngay cả khi chưa có bản mới; hiện chỉ hiện ở thẻ `available`/`ready`).
4. **`README.md` dòng ~255**: trỏ tới `docs/releases/SIGNING.md`; câu "chạy `node scripts/gen-update-key.mjs`" nay kèm đường dẫn ngoài repo.
5. (Tùy chọn) **`package.json`**: không cần đổi gì.

## Kiểm chứng

Xem phần báo cáo cuối của commit: `npm run typecheck` sạch; `npx vitest run tests/release tests/hardening` xanh; toàn bộ `npx vitest run` xanh.
