# Agent G: đóng gói, tự cập nhật, tự khởi động, CI/CD, ký số

Spec: `NOTES/release-spec.md`. Phần code trong app đã vào main qua PR #16:
- `updater.ts`, `autostart.ts`, `single-instance.ts`, `crash-recovery.ts`;
- `core/semver.ts`, `core/update-verify.ts`;
- `UpdateNotice.tsx`, trang Cài đặt › Cập nhật, `features/release.ts`;
- `tests/release/*`.

PR này thêm phần còn lại: CI, workflow phát hành, đóng gói NSIS, script, tài liệu và giấy phép. Phiên đầu viết bản nháp đến 15:04 ngày 16/12/2026; phiên sau tiếp quản, hoàn thiện và kiểm trên bản cài thật.

## Đã làm

1. **CI** (`.github/workflows/ci.yml`)
   - Chạy typecheck, vitest và build trên `windows-latest` cho mọi PR và mỗi lần đẩy lên `main`.
   - Matrix Node 20 và 24 (`fail-fast: false`), có cache npm và timeout 30 phút.
   - Commit mới vào cùng PR thì huỷ lần chạy cũ.
   - Kiểm tra quyền sở hữu file (ownership) chỉ chạy một lần, ở lượt Node 24.
2. **Workflow phát hành** (`.github/workflows/release.yml`), chạy khi đẩy tag `vX.Y.Z`. Các bước:
   - `scripts/release-check.mjs`: tag phải trùng `version`, phải có `docs/releases/<tag>.md` và không còn chữ TODO;
   - typecheck và test;
   - build NSIS với `packaging/installer.nsh`;
   - `scripts/make-update-manifest.mjs` tạo `.exe.sha256` và `latest.json`, ký Ed25519 nếu có secret `UPDATE_SIGNING_KEY`;
   - tạo GitHub Release; tag có hậu tố `-…` là pre-release.

   Ký số:
   - Authenticode qua secret `CSC_LINK` và `CSC_KEY_PASSWORD`.
   - Thiếu chứng chỉ thì tắt tự dò chứng chỉ và vẫn phát hành. Ghi chú phát hành ghi rõ "Bản CHƯA ký số" và nói nếu `latest.json` chưa ký.
3. **Đóng gói**
   - `packaging/installer.nsh`: khi cài, chép `uninstall-cleanup.cjs` vào `resources`. Khi gỡ thật (không phải lúc cập nhật, `${isUpdated}`):
     - xoá khoá tự khởi động (`HKCU\…\Run` và `StartupApproved\Run`, tên = appId);
     - hỏi có gỡ hook Claude/Codex không, mặc định Không;
     - hỏi có xoá `~/.agent-island` và `%APPDATA%\Agent Island` không, mặc định Không.
     - Gỡ im lặng (`/S`) thì giữ hook và dữ liệu.
   - `packaging/uninstall-cleanup.cjs`: chạy bằng chính `Agent Island.exe` với `ELECTRON_RUN_AS_NODE=1`. Chỉ gỡ đúng mục của Agent Island, có sao lưu:
     - Claude: dùng `hooks-config.uninstall`;
     - Codex: dùng `codex-hooks-config.uninstallCodexHooks` của Agent C, hoặc bộ gỡ chung nếu là bản cũ.
4. **Script mới**:
   - `scripts/gen-update-key.mjs`: tạo cặp khoá Ed25519; không ghi đè tệp có sẵn; khoá riêng lưu với quyền 600.
   - `scripts/make-update-manifest.mjs`: `canonicalPayload` trùng với app, có test.
   - `scripts/release-check.mjs`.
5. **Tài liệu và giấy phép**:
   - `docs/releases/PROCESS.md`: chuẩn bị khoá và chứng chỉ, các bước phát hành, kiểm tra sau phát hành, cách rút lại một bản lỗi;
   - `docs/releases/TEMPLATE.md`;
   - `docs/releases/v0.1.0.md`;
   - `THIRD_PARTY_NOTICES.md`: dependency đi kèm, giấy phép và nguồn; công cụ build; dịch vụ bên ngoài; ghi công Quiera Island;
   - `LICENSE`: văn bản GPL-3.0, khớp `"license": "GPL-3.0-or-later"` trong `package.json`.
6. **Test**: `tests/release/scripts.test.ts` kiểm manifest có ký được app chấp nhận, kiểm chữ ký, kiểm `release-check`, và kiểm `canonicalPayload` của script trùng với app.

## Đã chạy thật trên Windows 11

1. **Build trình cài** bằng đúng lệnh của workflow, không có chứng chỉ. Kết quả là `release/Agent-Island-Setup-0.1.0.exe`, 104 MB.
   - electron-builder báo "no code signing certificate configured, signing is skipped": đúng, vì máy không có chứng chỉ.
   - `make-update-manifest` tạo `.sha256` trùng với `Get-FileHash` (`f25d3d17…`). `latest.json` không có `sig`, vì máy không có khoá.
   - `release-check v0.1.0` đạt; `v0.1.0-x` bị từ chối đúng lý do.
2. **Cài im lặng** (`/S /D=<thư mục tạm>`), mã thoát 0:
   - có `resources\uninstall-cleanup.cjs` và `resources\hook\codex-hook.js`;
   - có mục "Agent Island 0.1.0" trong Programs and Features và lối tắt Start menu.
3. **Mở app đã cài** với HOME tạm: chạy 4 tiến trình, server `127.0.0.1` trả 401 khi không có token, và tạo `~/.agent-island` trong HOME tạm.
4. **Script dọn hook trong bản đã cài** (đọc mã từ `app.asar`), với HOME giả có cả hook người dùng lẫn hook Agent Island:
   - chỉ mục của Agent Island bị gỡ khỏi `~/.claude/settings.json` và `~/.codex/hooks.json`;
   - hook người dùng và `"theme"` được giữ;
   - mỗi tệp có bản `.agent-island.bak`.
5. **Gỡ im lặng** (`/currentuser /S`), mã thoát 0: thư mục cài, lối tắt và mục Programs and Features bị xoá, còn `~/.agent-island` thật của máy vẫn giữ.

## Phát hành thử trên main sau tích hợp (Agent I, 2026-12-16)

Chạy lại các bước trên với `main` ở `1af3f82` (đã gộp đủ #1–#51), máy dev Windows 11, không chứng chỉ, không khoá thật.

1. **`npm run dist`** cho ra `release/Agent-Island-Setup-0.1.0.exe`:
   - 104.431.195 byte (99,6 MiB);
   - SHA-256 `13b86c11b61cb7814c178a7c7b7011808c7c7fa547c6fe53dfb8632c2717cc62`, trùng giữa tệp `.sha256` và `Get-FileHash`;
   - chưa ký Authenticode.
2. **`release-check v0.1.0`**: "tag, version và ghi chú phát hành khớp nhau".
3. **Manifest cập nhật**:
   - không có `UPDATE_SIGNING_KEY` thì script báo "CHƯA ký", và `latest.json` không có `sig`;
   - với khoá Ed25519 dùng một lần (`gen-update-key`, xoá ngay sau khi thử), script báo "đã ký Ed25519";
   - `verifyManifestSignature` của bản build: bản ký đúng → `true`; không chữ ký, sửa `url`, sửa `sha256` → `false`.
4. **Cài im lặng không đụng bản thật.** Máy đang có "Agent Island 0.1.0" thật, nên bản thử build với `appId`/`productName` riêng (`vn.ics.agent-island.smoke`, "Agent Island Smoke"):
   - trình cài có kích thước như bản thật (99,6 MiB);
   - `/S /currentuser /D=<thư mục tạm>`, mã thoát 0 sau 22 giây;
   - chiếm 342,5 MB trên đĩa;
   - có `resources\uninstall-cleanup.cjs`, `resources\hook\hook.js`, `resources\hook\codex-hook.js`, lối tắt Start menu và mục Programs and Features riêng.
5. **Mở app đã cài** với HOME/APPDATA tạm, lái bằng Playwright `_electron`:
   - cửa sổ đầu tiên sau 1,2 giây; `app.isPackaged = true`, version 0.1.0;
   - cây tiến trình: 4 tiến trình app, 3 PowerShell, 3 conhost; tổng bộ nhớ riêng 426 MB;
   - `POST /event` trả 401 khi không có token, 200 khi có token, 403 khi có header `Origin`;
   - phiên hook gửi thử hiện trên island ("smoke · Sẵn sàng").
6. **Script dọn hook trong bản đã cài**, HOME giả có hook người dùng cùng hook Agent Island (cài bằng chính mã trong `app.asar`, trỏ tới `~/.agent-island/hook.js` như app làm):
   - mục của Agent Island: Claude 14 → 0, Codex 7 → 0;
   - hook `Stop` của người dùng và `"model"` được giữ;
   - mỗi tệp có bản `.agent-island.bak`.
7. **Gỡ im lặng** (`/S /currentuser`), mã thoát 0, xong sau 6,4 giây:
   - thư mục cài, lối tắt và mục Programs and Features của bản thử bị xoá;
   - `~/.agent-island` trong HOME tạm được giữ (mặc định "Không xoá");
   - bản thật không đổi: 83 tệp, cùng thời điểm sửa `Agent Island.exe`, còn mục gỡ cài đặt và lối tắt; `~/.claude/settings.json` thật vẫn còn hook.

**Phát hiện:** `config.json` có BOM UTF-8 (ví dụ ghi bằng `Set-Content -Encoding utf8` của PowerShell 5.1) làm `JSON.parse` lỗi.
- App lặng lẽ dùng toàn bộ cài đặt mặc định: cổng 47631 thay vì cổng đã đặt, `onboarded` mất.
- `hook/hook.js` đọc cùng tệp nên cũng rơi về mặc định.
- Lần thử đầu dính đúng lỗi này: app thử mở cổng 47631, trùng bản thật đang chạy. Ghi lại tệp không BOM thì chạy đúng.
- Chưa kiểm chứng app có ghi đè `config.json` bằng giá trị mặc định khi lưu cài đặt sau đó hay không.
- **Đã sửa ở #58:** app, `hook.js` và `codex-hook.js` bỏ BOM trước khi parse; test `tests/hardening/config-bom.test.ts` đỏ trên code cũ, xanh sau khi sửa. Đã chạy lại phát hành thử với bản có #58 (mục dưới).

## Chạy lại phát hành thử với #58 (Agent I, 2026-12-16)

`main` ở `cc1bb24` (có #58 và #59), cùng cách làm như mục trên.

1. **`npm run dist`** mất 186 giây, cho ra `Agent-Island-Setup-0.1.0.exe`:
   - 104.433.736 byte (99,6 MiB);
   - SHA-256 `551b602c4e8f845dfd18a1b0ed3598df7983b9ad0ad42b234b249b605132905a`, trùng giữa `make-update-manifest` và `Get-FileHash`;
   - chưa ký Authenticode.
2. **`release-check v0.1.0`** đạt. Manifest không khoá báo "CHƯA ký"; ký bằng khoá dùng một lần (xoá ngay sau đó) thì `verifyManifestSignature` cho `true`. Không chữ ký, sửa `url` hoặc sửa `sha256` đều cho `false`.
3. **Cài im lặng** bản thử ("Agent Island Smoke"), mã thoát 0 sau 42 giây, 342,6 MB. `resources\hook\hook.js` đã cài có đoạn bỏ BOM của #58.
4. **`config.json` có BOM** (ghi bằng `Set-Content -Encoding utf8` của PowerShell 5.1, ba byte đầu `EF BB BF`, chứa `{"port":47730,"onboarded":true}`):
   - app đã cài nghe đúng cổng 47730: `POST /event` trả 401 khi không có token, 200 khi có token, 403 khi có header `Origin`;
   - `hook.js` đã cài, chạy bằng `node` với cùng HOME, gửi `SessionStart` tới đúng cổng: phiên `bom-hook-1` có trong `state:get`;
   - sau khi đóng app, `config.json` vẫn giữ `port: 47730` và `onboarded: true`, không bị ghi đè bằng mặc định;
   - cửa sổ đầu tiên sau 3,3 giây; 4 tiến trình app, 3 PowerShell, 3 conhost; tổng bộ nhớ riêng 418 MB.
5. **Dọn hook**: Claude 14 → 0, Codex 7 → 0; hook `Stop` của người dùng và `"model"` được giữ; có bản `.agent-island.bak`.
6. **Gỡ im lặng**, mã thoát 0 sau 47 giây:
   - thư mục cài, lối tắt và mục Programs and Features của bản thử bị xoá; dữ liệu trong HOME tạm được giữ;
   - bản thật không đổi: 83 tệp, cùng thời điểm sửa exe, còn mục gỡ cài đặt, lối tắt và 13 dòng hook trong `~/.claude/settings.json` thật.

Ghi chú:
- Cài và gỡ lâu hơn lần trước (42 và 47 giây so với 22 và 6,4 giây). Lúc chạy có phiên khác cũng dùng máy, nên chưa coi là chậm đi.
- Lần mở đầu tiên, app thoát ngay với mã 0 và không ghi nhật ký. Lúc đó `APPDATA`/`LOCALAPPDATA` trỏ tới thư mục chưa tồn tại; tạo hai thư mục đó thì chạy bình thường. Trên Windows thật hai thư mục này luôn có, nên đây là chi tiết của cách thử. Mới thấy một lần, chưa tìm nguyên nhân.

## Chưa kiểm chứng

- **Hai hộp thoại hỏi khi gỡ có giao diện** (gỡ hook, xoá dữ liệu). Mới chạy gỡ im lặng, tức nhánh mặc định "Không". Cần một lần gỡ bằng tay trong Windows Sandbox hoặc VM.
- **Xoá khoá tự khởi động khi gỡ.** Lần thử không bật tự khởi động cho bản cài, nên chưa thấy khoá bị xoá.
- **Workflow trên GitHub thật:** CI matrix sẽ chạy trên chính PR này. `release.yml` chưa chạy vì chưa đẩy tag.
- **Ký Authenticode và ký Ed25519 với khoá thật:** máy không có chứng chỉ hay khoá. Phần ký Ed25519 đã có test với khoá tạo trong test.
- **Cập nhật từ bản cũ lên bản mới qua trình cài có giao diện:** cần hai bản phát hành.
- **Cài trên máy sạch, Windows Sandbox hoặc VM:** lần thử cài vào thư mục tạm trên máy dev.

## Đề xuất (chưa làm)

- **electron-updater:** không thêm. Bộ kiểm tra tự viết (`core/update-verify.ts`, `updater.ts`) đã đủ cho kiểu "chỉ cài khi người dùng bấm". Nếu sau này cần cập nhật vi sai (blockmap) thì mới cân nhắc.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`electron-builder.yml`**: thêm phần `nsis` như dưới, để `npm run dist` trên máy cho ra cùng tên tệp như CI. Workflow hiện truyền các giá trị này bằng `-c.` nên vẫn chạy được trước khi sửa.
   ```yaml
   nsis:
     include: packaging/installer.nsh
     artifactName: Agent-Island-Setup-${version}.exe
   ```
2. **Icon:** build đang dùng icon mặc định của Electron ("default Electron icon is used"). Thêm `win.icon` (ví dụ `build/icon.ico`, 256×256) vào `electron-builder.yml`.
3. **`src/main/index.ts`, single-instance:** thay `app.on("second-instance", () => openSettings())` bằng `handleSecondInstance(argv, { … })` từ `src/main/single-instance.ts`. Lần mở thứ hai sẽ đưa island lên; chỉ mở Cài đặt khi có `--settings`.
4. **`src/main/index.ts`, crash của renderer:** thay hai dòng `render-process-gone` (cửa sổ island và Cài đặt) bằng `attachRendererRecovery(win.webContents, { name, log })` từ `src/main/crash-recovery.ts`. Hàm này có chống vòng lặp crash và ghi log đã che bí mật.
5. **`UPDATE_PUBLIC_KEY`:** trước bản phát hành đầu tiên, người phát hành chạy `scripts/gen-update-key.mjs`, dán khoá công khai vào `src/main/updater.ts` và đặt secret `UPDATE_SIGNING_KEY` (xem `docs/releases/PROCESS.md`).
