# Gói H · h-portable — phát hành bản portable + cập nhật nhận biết portable

Nhánh `feat/h-portable`. Đo ngày 2026-12-18, Windows 11 x64, Electron 45.7.0, chưa ký (`CSC_IDENTITY_AUTO_DISCOVERY=false`), dựng vào thư mục tạm ngoài repo (đã dọn).

## Đã làm

1. **`.github/workflows/release.yml`** (khối ký SignPath/CSC/khóa Ed25519 KHÔNG đổi một dòng; không thêm bước phát hành nào ngoài `gh release create` đã có):
   - `node scripts/release-check.mjs --packaging` ngay sau kiểm tag, trước typecheck/test.
   - Sau khối ký: `npm run dist:portable -- --publish never` (cùng cách tắt tự dò chứng chỉ như bước NSIS), rồi `release-check.mjs --artifacts release --require-portable`.
   - Tính `…zip.sha256` (cùng định dạng `.exe.sha256`), thêm zip vào `SHA256SUMS`, một dòng SHA-256 của zip trong ghi chú Release, đính zip + `.zip.sha256` vào `gh release create`. SBOM giữ nguyên (mô tả phụ thuộc, không phụ thuộc kiểu đóng gói). Zip không vào `latest.json` (manifest chỉ mô tả bộ cài, đã ký).
   - Thứ tự bước được test khóa (`build NSIS < ký < portable < kiểm < băm < Release`).
2. **Nhận biết portable, không registry** — `src/core/update-portable.ts` (thuần): portable ⇔ đã đóng gói + có `portable.marker` cạnh exe + KHÔNG có `Uninstall Agent Island.exe`. Tệp đánh dấu do `packaging/portable/files/portable.marker` (đã nằm trong `extraFiles` sẵn có) ghi vào zip. Giải nén zip đè lên thư mục đã cài (có cả hai) → coi là bản cài.
3. **Hành vi cập nhật** — `UpdateService({ portable, openExternal })`: `check()` y nguyên (cùng luật riêng tư/chữ ký); `available` mang `portable: true`; `download()/install()/rollbackTo()` trả lỗi `portable`, không chạm mạng, không chạy gì; `openReleasePage()` (IPC `update:open-release`) mở `https://github.com/<chủ>/<kho>/releases/tag/v<ver>` qua `openExternalSafe` (chỉ `https:`), URL dựng từ feed cố định + semver đã kiểm. Main không tạo `RollbackManager` ở portable. Mã lỗi mới `portable`, `open-failed` (vi+en).
   - **Chọn phương án mở trang Release, không tự tải zip** (lý do đầy đủ ở `docs/packaging.md` §4.1): `latest.json` đã ký chỉ có SHA-256 của bộ cài, kiểm zip cần đổi lược đồ đã ký; tự tải thêm đường ghi tệp 143 MB mà người dùng vẫn phải tự thoát app + giải nén đè; trang Release hiện sẵn ghi chú + `SHA256SUMS`.
4. **UI** Cài đặt › Cập nhật (vi+en, `updates.portableBody/openRelease/privacyPortable/errPortable/errOpen`, `platform.portable`): ở portable thẻ chỉ có "Mở trang tải" + "Để sau" (không có Tải về/Cài đặt giả), ẩn dòng dung lượng bộ cài, dòng riêng tư nói "chỉ tải latest.json", dòng phiên bản ghi "Bản portable" thay vì "Đã cài đặt".
5. **Tên tài sản** một nguồn: `portableAssetName()/installerAssetName()`; test đối chiếu `artifactName` của hai cấu hình electron-builder và `release.yml`; `--packaging` chặn lệch tên.
6. **`release-check.mjs`**: `--packaging` kiểm thêm `artifactName` portable, `portable.marker`, `release.yml` (dựng portable, chạy `--packaging`/`--artifacts`, nhắc tên zip); `--artifacts <dir> [--require-portable]` kiểm zip (tên, phiên bản khớp bộ cài, đọc thư mục trung tâm zip bằng `listZipEntries` — không giải nén, không phụ thuộc ngoài — thấy đủ `Agent Island.exe`/`portable.marker`/`README-portable.txt`/`hook.js`/`app.asar` ở gốc, không có trình gỡ NSIS, ≤ 170 MB).
7. `packaging/portable/smoke.mjs` mở rộng: kiểm `platform:info.portable` khớp tệp đánh dấu, mở Cài đặt › Cập nhật qua CDP và kiểm trang nhận ra portable + không có nút giả + không tự gọi mạng. README-portable.txt (vi+en) và `docs/packaging.md` (§4.1, §6) cập nhật.

## Đã chạy thật

- ✅ `npm run dist:portable -- --publish never --config.directories.output=<tạm>`: 3 phút 07 giây (gồm typecheck + build). **Zip 143.763.125 byte = 143,76 MB** (trước đó 143,43 MB ở g12-pkg; +0,33 MB do mã mới giữa hai lần đo, tệp đánh dấu/README chỉ vài trăm byte). Ở gốc zip: `Agent Island.exe`, `portable.marker`, `README-portable.txt`, `resources/hook/*`, … (20 mục).
- ✅ `release-check.mjs --artifacts <tạm> --require-portable` trên bản dựng thật: "đạt" (cảnh báo không có bộ cài vì chỉ dựng zip).
- ✅ Smoke từ zip giải nén vào thư mục tạm cô lập (`--zip`): **14/14** (gồm `platform:info.portable = true`, trang Cập nhật nhận ra portable qua CDP — ảnh xem bằng mắt: dòng riêng tư "Bản portable chỉ tải latest.json…", chỉ nút "Kiểm tra ngay", không Tải về/Cài đặt — thoát êm `Browser.close`).
- ✅ Smoke `--dir win-unpacked` 11/11; và `--without portable.marker` (giả lập bản không portable) 11/11 với `portable=false` và không có dòng portable: nhánh âm cũng đúng trên app thật.
- ✅ Workflow: `js-yaml` (có sẵn trong node_modules) parse 17 bước, `bash -n` từng bước `run`, mọi tham chiếu `steps.<id>` tồn tại; chạy tay các lệnh tương ứng (`dist:portable`, `--packaging`, `--artifacts --require-portable`). Không có `actionlint` trên máy.
- ✅ Test: `tests/release/update-portable.test.ts` mới 28 ca (phát hiện portable với thư mục giả, tên tài sản, URL trang Release và các URL/phiên bản độc hại, luồng `UpdateService` portable với `fetch` giả, mô hình thẻ UI, zip tự dựng đọc/hỏng/lệch phiên bản, `checkPackaging` trên kho hỏng). `npx vitest run tests/release tests/supply tests/security tests/rails`: 34 tệp, 579 đạt (1 bỏ qua có sẵn); `tests/a11y tests/design-gates tests/integrate tests/rails`: 294 đạt (chạy trước khi thêm nhãn `platform.portable`, sau đó chạy lại `tests/rails` + typecheck sạch). `npm run typecheck`, `npm run check:packaging` sạch. `tests/security/code-scan` không đổi (`release.ts` vẫn 1 lần `shell.openExternal`; chỗ mới dùng `openExternalSafe`).

## ⚠️ Chỉ chạy được trên Release thật (chưa kiểm)

- Toàn bộ `release.yml` mới chưa chạy trên runner GitHub: chỉ kiểm cú pháp + chạy tay từng lệnh. Rủi ro còn lại: thời gian job (thêm ~3 phút), `npm run dist:portable -- --publish never` chạy sau khi bộ cài đã được ký/thay (kỳ vọng electron-builder không xóa tệp khác trong `release/`: đã thấy đúng khi dựng vào thư mục có sẵn tệp? CHƯA — chỉ dựng vào thư mục trống), dòng ghi chú/`SHA256SUMS` có zip.
- Nút "Mở trang tải" mở URL tag thật: chưa thử vì kho chưa có Release nào ("no-release"); `UpdateService` chỉ kiểm bằng `fetch`/`openExternal` giả. Cần một Release thật (hoặc pre-release `-beta`) để xem luồng `available → mở trình duyệt → trang tag` từ đầu đến cuối.
- Tên trình gỡ `Uninstall Agent Island.exe` suy từ `productName` (test khóa), chưa kiểm trên bộ cài NSIS thật (luật gói: không chạy bộ cài). Nếu NSIS đặt tên khác, bản cài sẽ KHÔNG bị nhầm là portable vì thiếu `portable.marker` (nhầm chỉ xảy ra khi giải nén zip đè lên bản cài).
- Zip không ký Authenticode ngay cả khi bộ cài được SignPath ký (SignPath chỉ nhận `.exe` bộ cài); SmartScreen sẽ cảnh báo zip/exe portable cho tới khi có CSC_LINK hoặc mở rộng cấu hình SignPath.
- Chưa thử Explorer giải nén (không `tar`), máy sạch, Windows 10.

## Giới hạn

- App portable không tự cập nhật/rollback: người dùng tự tải zip, thoát, giải nén đè (README-portable.txt nói rõ).
- Không có kiểm SHA-256 trong app cho zip (xem lý do chọn phương án); người dùng so `SHA256SUMS`/`.zip.sha256` ở trang Release. Đường nâng cấp sau này: thêm `portable: { url, sha256, size }` vào phần được ký của manifest v2.
- Đã chạm vài tệp renderer ngoài danh sách vùng (bắt buộc vì yêu cầu UI): `UpdateNotice.tsx`, `settings-tabs/updates.tsx`, `i18n/updates.ts`, `i18n/platform.ts`, `types/updates.d.ts`; thay đổi nhỏ, không đổi tên/dời hàm.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Gộp với PR #121 (`feat/integ-final`)**: cùng sửa `src/main/features/release.ts` (nó đổi `import` của `langFromLocales`/`autostart`, hàm `vi()` và dòng `autostart:` trong `platform:info`). Phần của gói này là các dòng thêm riêng (import `existsSync`/`dirname`/`detectPortable`/`openExternalSafe`, khối `exeDir/portable`, `portable,` + `openExternal` trong `UpdateService`, handler `update:open-release`, trường `portable` trong `platform:info`): xung đột nếu có chỉ ở vùng import/`platform:info`, giữ cả hai bên. `tests/security/code-scan.test.ts` không bị gói này đụng.
2. `docs/releases/PROCESS.md` (ngoài vùng): ghi thêm rằng Release có zip portable + `.zip.sha256` và dòng SHA-256 của zip, `sha256sum -c SHA256SUMS` giờ gồm cả zip.
3. `README.md`/`README.en.md`: nhắc bản portable tải ở trang Releases và cách cập nhật (mở trang tải rồi giải nén đè).
4. `OWNERSHIP.md`: thêm `src/core/update-portable.ts`, `tests/release/update-portable.test.ts`, `packaging/portable/files/portable.marker` vào vùng G.
5. Quyết định chủ dự án: có muốn SignPath ký cả `.exe` trong zip (cần Artifact Configuration thứ hai) hay chấp nhận zip không ký ở bản đầu; khi phát hành thật bản đầu tiên, tạo pre-release `-beta` để chạy thử workflow mới trước (⚠️ ở trên).
