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
3. **SignPath Foundation** (tùy chọn, miễn phí cho dự án mã nguồn mở; thay cho tự mua chứng chỉ): làm theo [`docs/signpath-application.md`](../signpath-application.md). Khi được duyệt, đặt secret `SIGNPATH_API_TOKEN` và các variable `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`. **Đủ cả bốn** thì bước ký trong `release.yml` tự chạy; thiếu một thì bị bỏ qua. Quy tắc vận hành ký: [`CODE_SIGNING_POLICY.md`](../../CODE_SIGNING_POLICY.md).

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
   - chạy `npm audit` (phụ thuộc chạy thật, mức ≥ high) và kiểm giấy phép (`scripts/check-licenses.mjs`); vi phạm thì dừng;
   - (nếu đã cấu hình SignPath) gửi trình cài đi ký và đợi Approver duyệt; **SHA-256 và `latest.json` được tính sau khi ký**;
   - tạo SBOM CycloneDX (`npm sbom`) và `SHA256SUMS`;
   - tạo GitHub Release kèm trình cài, `.exe.sha256`, `latest.json`, `SHA256SUMS`, hai SBOM. Tag có hậu tố như `-beta.1` được đánh dấu pre-release.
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

## Kiểm tra bản tải về (dành cho người dùng cuối)

Chỉ tải trình cài từ trang **Releases** của kho chính thức. Mỗi Release có `SHA256SUMS` và ghi SHA-256 của trình cài ở cuối ghi chú.

### 1. So SHA-256 (nên làm mọi lần)

PowerShell, trong thư mục chứa tệp đã tải:

```powershell
Get-FileHash .\Agent-Island-Setup-X.Y.Z.exe -Algorithm SHA256
```

So chuỗi in ra với dòng "SHA-256" trong ghi chú Release (hoặc với tệp `SHA256SUMS`). **Phải trùng từng ký tự.** Khác → xóa tệp, đừng chạy, và báo theo `SECURITY.md`. Có tệp `SHA256SUMS` (băm trình cài và SBOM) cạnh trình cài thì kiểm cả loạt bằng Git Bash: `sha256sum -c SHA256SUMS`. `latest.json` không nằm trong đó vì được ký Ed25519 và làm mới hằng tháng (mục 3).

Lưu ý giới hạn: SHA-256 chỉ chứng minh tệp bạn tải giống tệp được ghi trên trang Release. Nếu ai đó chiếm được cả trang Release thì họ sửa được cả hai. Chữ ký (mục 2 và 3) bảo vệ tốt hơn.

### 2. Chữ ký Authenticode (khi bản phát hành có ký)

Chuột phải trình cài › **Properties** › tab **Digital Signatures**. Bản ký qua SignPath Foundation hiện tên nhà phát hành là SignPath Foundation. Nếu **không có tab này**, bản đó chưa ký (ghi chú Release cũng nói rõ "CHƯA ký").

### 3. Chữ ký Ed25519 của `latest.json` (bộ cập nhật trong app)

Ghi chú Release cho biết `latest.json` đã ký Ed25519 hay chưa. Khi đã ký, bạn tự kiểm bằng mã nguồn của đúng tag đó (khóa công khai nằm trong `src/main/updater.ts`):

```bash
git clone https://github.com/<chủ-dự-án>/agent-island.git && cd agent-island
git checkout vX.Y.Z
# tải latest.json của Release vào thư mục hiện tại, rồi:
node scripts/release-check.mjs --manifest latest.json
```

Lệnh in lỗi nếu chữ ký không khớp khóa công khai trong mã nguồn. Nếu `UPDATE_PUBLIC_KEY` trong tag đó còn trống, lệnh chỉ cảnh báo "app chưa kiểm chữ ký" (chưa có gì để kiểm).

### Windows SmartScreen cảnh báo "Windows protected your PC"

Với bản **chưa ký số**, SmartScreen có thể hiện cảnh báo vì Windows chưa biết nhà phát hành. Cảnh báo này **không** có nghĩa tệp bị nhiễm mã độc, và cũng **không** có nghĩa tệp an toàn. Chỉ tiếp tục sau khi bạn đã so SHA-256 ở mục 1:

1. Trong hộp thoại xanh, bấm **Thông tin thêm** (*More info*).
2. Bấm **Vẫn chạy** (*Run anyway*).

Nếu không thấy nút "Vẫn chạy", tệp có thể bị chặn do đánh dấu "đã tải từ Internet": chuột phải tệp › Properties › tích **Unblock** › OK, rồi chạy lại. Bản đã ký có danh tiếng tốt thì SmartScreen ít cảnh báo hơn; có chứng chỉ mới vẫn có thể cảnh báo một thời gian đầu.

## Chuỗi cung ứng của bản phát hành

- **Fuses Electron** (`electronFuses` trong `electron-builder.yml`): `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect` bị tắt; chỉ nạp mã từ `app.asar` và kiểm toàn vẹn asar. Kiểm bản đã build: `npx @electron/fuses read --app "release/win-unpacked/Agent Island.exe"`.
- **Phụ thuộc:** `npm run audit:prod`, `npm run licenses`, `npm run sbom` chạy được trên máy; CI chạy cả ba ở mỗi PR (job `supply`) và lưu SBOM làm artifact.
- **Dependabot** (`.github/dependabot.yml`) đề xuất cập nhật npm và GitHub Actions hằng tuần; Actions ghim theo SHA commit.
