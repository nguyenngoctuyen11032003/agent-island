# Quy trình phát hành Agent Island

Bản phát hành do workflow `.github/workflows/release.yml` tạo khi đẩy tag `vX.Y.Z`. Người phát hành chỉ chuẩn bị version và ghi chú, rồi đẩy tag.

## Chuẩn bị một lần

1. **Khóa ký `latest.json`** (khuyến nghị, không bắt buộc; hướng dẫn từng bước, xoay khóa khi lộ: [`SIGNING.md`](SIGNING.md)):
   ```bash
   node scripts/gen-update-key.mjs ~/agent-island-update.pem
   ```
   - Dán nội dung tệp `.pem` vào GitHub secret `UPDATE_SIGNING_KEY`, rồi xóa tệp khỏi máy (hoặc cất vào kho khóa).
   - Dán khóa công khai mà lệnh in ra vào `UPDATE_PUBLIC_KEY` trong `src/main/updater.ts`, qua một PR.
   - Khi chưa có khóa, app vẫn cập nhật được nhưng chỉ kiểm SHA-256 qua HTTPS. Ghi chú phát hành sẽ ghi rõ.
2. **Chứng chỉ Authenticode** (tùy chọn): đặt secret `CSC_LINK` (`.pfx` dạng base64 hoặc URL) và `CSC_KEY_PASSWORD`. Không có chứng chỉ thì trình cài **chưa ký số**: SmartScreen sẽ cảnh báo, và ghi chú phát hành ghi rõ "Bản CHƯA ký số".

## Mỗi lần phát hành

1. Tạo nhánh `chore/release-vX.Y.Z` từ `main`.
2. Đổi `"version"` trong `package.json` thành `X.Y.Z` (chạy `npm install` để `package-lock.json` theo).
3. Chép `docs/releases/TEMPLATE.md` thành `docs/releases/vX.Y.Z.md` và viết ghi chú. Không để sót chữ TODO.
4. Kiểm tra trên máy:
   ```bash
   node scripts/release-check.mjs vX.Y.Z
   npm run typecheck && npm test && npm run build
   ```
5. Mở PR, chờ CI xanh, rồi merge vào `main`.
6. Đẩy tag từ `main`:
   ```bash
   git checkout main && git pull
   git tag vX.Y.Z && git push origin vX.Y.Z
   ```
7. Workflow Release sẽ:
   - kiểm tag, version và ghi chú;
   - chạy typecheck và test;
   - build NSIS;
   - tạo `.exe.sha256` và `latest.json` (ký Ed25519 nếu có khóa), rồi chạy `release-check.mjs --manifest`: đã điền `UPDATE_PUBLIC_KEY` mà thiếu/sai chữ ký thì dừng;
   - tạo GitHub Release. Tag có hậu tố như `-beta.1` được đánh dấu pre-release.
8. Tải trình cài từ Release về một máy sạch, so SHA-256, rồi cài thử (xem "Kiểm tra sau phát hành").

## Kiểm tra sau phát hành

- Cài: chọn thư mục, island hiện lên, Cài đặt mở được.
- Bản cũ có bật "Cập nhật": thấy thông báo bản mới. Tải về rồi Cài đặt: trình cài mở có giao diện và giữ dữ liệu.
- Gỡ cài đặt:
  - trình gỡ hỏi có gỡ hook Claude/Codex không (mặc định Không);
  - trình gỡ hỏi có xóa `~/.agent-island` không (mặc định Không);
  - tự khởi động bị gỡ khỏi `HKCU\…\Run`.

## Rút lại một bản lỗi

Đánh dấu Release đó là pre-release hoặc xóa asset `latest.json` của nó. Bộ cập nhật đọc `releases/latest/download/latest.json`, nên sẽ quay về bản ổn định gần nhất. Bộ cập nhật không bao giờ hạ cấp: người đã cài bản lỗi cần một bản vá có version cao hơn.
