# Đóng gói và phân phối (Gói 12)

Tài liệu cho người dựng bản phát hành: dung lượng, bản cài NSIS, bản portable (zip), manifest winget, các lệnh kiểm.
Không ký số trong tài liệu này (chữ ký: `docs/releases/SIGNING.md`, `CODE_SIGNING_POLICY.md`).

## 1. Dung lượng: số đo thật (Electron 45.7.0, Windows x64, chưa ký)

Đo bằng `electron-builder` ra thư mục tạm (không đụng `release/`), MB = 1.000.000 byte.

| Hạng mục | Trước | Sau | Đổi |
| --- | ---: | ---: | ---: |
| Bộ cài `Agent-Island-Setup-0.1.0.exe` | 126,58 MB | **114,64 MB** | −11,94 MB |
| `win-unpacked` (chưa nén) | 407,2 MB (90 tệp) | 331,4 MB (36 tệp) | −75,8 MB |
| `resources/app.asar` | 32,14 MB (1689 tệp, 503 `.map`) | 6,17 MB (538 tệp, 0 `.map`) | −25,97 MB |
| Locale Chromium (`locales/*.pak`) | 55 tệp, 51,2 MB | 2 tệp (`en-US`, `vi`), 1,4 MB | −49,8 MB |
| Zip portable | chưa có | 143,43 MB (dựng thử) | — |

Mục tiêu của Prompt 16.1 là ≤ 85 MB: **chưa đạt (còn thiếu 29,6 MB) và không đạt được với Electron 45** (mục 2).

Top mục lớn sau khi giảm (`node scripts/size-report.mjs <win-unpacked> --installer <Setup.exe>`):

| Tệp | Chưa nén | Nén LZMA (ước lượng, preset 6) | Ghi chú |
| --- | ---: | ---: | --- |
| `Agent Island.exe` (Electron + Chromium) | 250,8 MB | 78,1 MB | không thể thu nhỏ từ phía ứng dụng |
| `dxcompiler.dll` | 25,8 MB | 7,3 MB | chỉ cần cho WebGPU/Dawn; xem 2.3 |
| `resources.pak` | 13,2 MB | 13,1 MB | đã nén sẵn (brotli), gồm tài nguyên Chromium/DevTools |
| `icudtl.dat` | 10,8 MB | 3,4 MB | dữ liệu Unicode bắt buộc |
| `resources/` (asar + hook + tray) | 6,4 MB | ~1,5 MB | phần của ứng dụng: chỉ ~0,5% bộ cài |
| `LICENSES.chromium.html` | 5,7 MB | 0,2 MB | giữ (nghĩa vụ giấy phép) |
| `vk_swiftshader.dll` | 5,5 MB | 1,6 MB | vẽ phần mềm khi máy không có GPU: giữ |
| `d3dcompiler_47.dll` | 4,8 MB | 1,7 MB | ANGLE/D3D11: giữ |

### 1.1 Những gì đã làm

1. `electronLanguages: [en-US, vi]`: bỏ 53 gói ngôn ngữ Chromium không dùng (giao diện chỉ có vi/en). −49,8 MB chưa nén.
2. `files` loại `react`, `react-dom`, `scheduler`, `motion`, `motion-dom`, `motion-utils`, `framer-motion` khỏi asar vì renderer đã được Vite gộp sẵn (`dist/renderer` không còn `import` trần) và mã tiến trình chính chỉ nạp `qrcode-generator`. −~26 MB chưa nén (framer-motion 10,7 + react-dom 8,1 + motion-dom 5,4 + còn lại). Có kiểm: `node scripts/release-check.mjs --packaging` quét mã nguồn để chắc mọi gói mà tiến trình chính/CLI thật sự nạp **không** bị loại, và mọi gói còn lại **bị** loại (thêm `import "x"` vào mã chính mà quên bỏ `x` khỏi danh sách loại thì kiểm này đỏ).
3. `files` loại `*.map` và `*.d.ts`; bỏ `test/`, `README`, bản SJIS/UTF8 và khai báo kiểu của `qrcode-generator`.
4. Mô hình giọng nói whisper.cpp và giọng Piper **không** nằm trong bộ cài: đã tải theo yêu cầu (`voice:install`, `tts:install`), kiểm SHA-256 ghim cứng, lưu ở `~/.agent-island/voice` và `.../tts` (xem `src/main/modules/voice.ts`, `tts.ts`). Không cần làm thêm.
5. Tiến trình chính gộp thành một tệp lúc đóng gói (`scripts/bundle-main.mjs`, electron-builder gọi qua `beforePack`): `app.asar` 9,91 → 5,53 MB, mở app nhanh hơn khoảng 0,2 giây (`NOTES/perf-sau.md`). Điểm vào của bản đóng gói là `dist/main/main/khoi-dong.js`; chạy từ mã nguồn vẫn dùng `dist/main/main/index.js` với từng tệp rời. Tệp mới được nạp bằng đường dẫn riêng (preload, worker, tiến trình con) phải thêm vào `files` trong `electron-builder.yml`, nếu không bản đóng gói sẽ thiếu tệp đó.
6. Thư viện Microsoft Visual C++ (`vcomp140`, `msvcp140`, `vcruntime140`, `vcruntime140_1`, ~0,9 MB) **có** trong cả bộ cài và zip: `npm run vcrt` (`scripts/fetch-vcrt.mjs`) tạo `build/vcrt` từ Visual Studio hoặc từ `vc_redist.x64.exe` chính thức (kiểm chữ ký, không chạy trình cài). `dist`, `dist:portable`, `dist:all` và `release.yml` tự gọi; gọi electron-builder trực tiếp thì chạy lệnh đó trước.

### 1.2 Đã thử và KHÔNG có lợi

- `compression: maximum`: NSIS dùng `7z -mx=9` ở cả hai mức nên không đổi; zip chỉ nhỏ hơn 0,3 MB (143,43 so với 143,72 MB) mà dựng chậm gấp ~7 lần (≈13 phút so với ≈2 phút). Không đặt.
- Nén thêm exe bằng công cụ ngoài (UPX…): phá chữ ký/toàn vẹn asar, hay bị diệt vi-rút báo nhầm. Không làm.

## 2. Vì sao chưa đạt 85 MB

1. **Chromium chiếm gần hết.** Chỉ riêng `Agent Island.exe` nén LZMA còn khoảng 78 MB; cộng `resources.pak` (13 MB, đã nén sẵn) và `icudtl.dat` (3,4 MB) là ~95 MB trước khi tính các DLL đồ họa. Phần của ứng dụng chỉ ~1,5 MB nén.
2. **Nâng Electron làm to hơn.** Bộ cài dựng trước đó với Electron 38.8.6 (`Agent Island.exe` 210 MB) là 105,57 MB; Electron 45.7.0 có exe 251 MB (+40 MB chưa nén, ~+14 MB nén). Cùng cấu hình cũ, Electron 45 cho 126,58 MB. Con số "~104 MB" trong Prompt là của Electron cũ.
3. Dù bỏ **mọi** thứ còn có thể bỏ (kể cả `dxcompiler.dll`, ~7 MB nén) bộ cài vẫn khoảng 107 MB. Chạm 85 MB đòi hỏi bỏ Chromium khỏi bộ cài (tải lúc cài: bộ cài "web", cần máy chủ lưu trữ và đổi mô hình cập nhật) hoặc chuyển khung (Tauri/WebView2): ngoài phạm vi gói này.

### 2.3 Tùy chọn chưa bật: bỏ `dxcompiler.dll` (−~7 MB nén)

`dxcompiler.dll` là bộ biên dịch HLSL của Dawn/WebGPU. Ứng dụng không dùng WebGPU. Đã thử: xóa tệp này khỏi **bản sao** của `win-unpacked` rồi chạy kiểm khói (`packaging/portable/smoke.mjs --dir … --without dxcompiler.dll`): cửa sổ island lên, renderer dựng xong, thoát êm, 8/8 mục đạt, **trên máy có GPU**. Chưa chắc cho máy không GPU/máy ảo/Windows 10 cũ và chưa rõ Chromium các bản sau có chuyển sang Dawn cho dựng hình 2D hay không, nên **không bật mặc định**. Muốn bật: thêm hook `afterPack` xóa tệp, chạy kiểm khói trên máy sạch và Windows 10 trước. Chỉ làm khi chấp nhận rủi ro đổi lấy ~7 MB (không đủ để đạt 85 MB).

## 3. Dựng và đo (không ghi đè `release/`)

```bash
# bộ cài NSIS + win-unpacked vào thư mục tạm (không ký)
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win nsis --config.directories.output=<thư-mục-tạm>
# báo cáo dung lượng + so với ngân sách 85 MB (thêm --strict để thoát 1 khi vượt)
node scripts/size-report.mjs <thư-mục-tạm>/win-unpacked --installer <thư-mục-tạm>/Agent-Island-Setup-0.1.0.exe
# kiểm bản dựng: locale, asar sạch, hook, bộ cài ≤ trần chống thoái lui 125 MB (cảnh báo nếu > 85 MB)
node scripts/release-check.mjs --artifacts <thư-mục-tạm>
# kiểm cấu hình đóng gói (không cần dựng)
node scripts/release-check.mjs --packaging
```

`npm run dist` vẫn dựng vào `release/` như cũ (việc của người tích hợp). Dọn thư mục tạm sau khi đo: mỗi lần dựng ~450 MB.

## 4. Bản portable (zip)

Cấu hình: `packaging/portable/electron-builder.portable.yml` (kế thừa `electron-builder.yml`, đích `zip`, tên `Agent-Island-Portable-<version>-win-x64.zip`, thêm `README-portable.txt` cạnh `.exe`).

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --win zip --config packaging/portable/electron-builder.portable.yml --config.directories.output=<thư-mục-tạm>
node packaging/portable/smoke.mjs --zip <thư-mục-tạm>/Agent-Island-Portable-0.1.0-win-x64.zip   # giải nén vào thư mục tạm, chạy cô lập, thoát êm
```

Khác biệt so với bản cài:

| | Bản cài (NSIS) | Portable (zip) |
| --- | --- | --- |
| Cài đặt | chạy `Setup.exe`, per-user, không cần quản trị | giải nén, chạy `Agent Island.exe` |
| Dữ liệu | `%APPDATA%\Agent Island`, `~/.agent-island` | **giống hệt** (không nằm cạnh thư mục portable) |
| Hook Claude Code/Codex | trỏ vào thư mục cài | trỏ vào thư mục giải nén: đừng di chuyển/xóa khi hook còn bật |
| Gỡ | trình gỡ dọn hook + mục khởi động | tự xóa thư mục; tắt hook trong Cài đặt › Agent TRƯỚC khi xóa |
| Lệnh `island` trong PATH | có | không |
| Cập nhật | kiểm bản mới, tải + kiểm SHA-256 + chạy Setup.exe | **vẫn kiểm** bản mới (cùng luật riêng tư), nhưng KHÔNG tải/chạy bộ cài: nút "Mở trang tải" mở trang Release của bản mới; người dùng tải zip, thoát app, giải nén đè (mục 4.1) |
| Dung lượng tải | 114,64 MB (LZMA) | 143,4 MB (deflate: zip lớn hơn 7z) |

Vì sao dữ liệu không nằm cạnh: `hook.js` của agent tìm token/cổng ở `~/.agent-island` (biến `AGENT_ISLAND_HOME` chỉ có trong môi trường của chính app, agent không thừa hưởng). Dời dữ liệu đi nơi khác sẽ làm hook mất kết nối. Hook hỏng không chặn agent (thoát êm).

Kiểm đã chạy thật (zip dựng thử → giải nén vào thư mục tạm → chạy cô lập): 10/10 mục đạt (xem `NOTES/g12-pkg.md`). Chưa thử trên máy sạch/Windows 10.

### 4.1 Cập nhật của bản portable (Gói H)

**Nhận biết "đang chạy bản portable"** (không registry): `packaging/portable/files/portable.marker` được `extraFiles` chép cạnh `Agent Island.exe` trong zip. `src/core/update-portable.ts › detectPortable`: portable ⇔ app đã đóng gói **và** có `portable.marker` cạnh exe **và** không có `Uninstall Agent Island.exe` (trình gỡ NSIS; giải nén zip đè lên thư mục đã cài thì thực chất là bản cài, vẫn dùng luồng bộ cài). `win-unpacked` và bản dev không có dấu nên không bao giờ là portable. Main tính một lần lúc khởi động (`features/release.ts`), truyền vào `UpdateService({ portable })` và `platform:info.portable`.

**Hành vi**: `check()` y hệt (chỉ gọi mạng khi người dùng bật kiểm định kỳ hoặc bấm "Kiểm tra ngay"; cùng kiểm chữ ký/hạn dùng/chống hạ cấp). Khi có bản mới, trạng thái `available` mang `portable: true`: `download()`, `install()`, `rollbackTo()` bị từ chối (mã `portable`, không chạm mạng, không chạy gì); thẻ cập nhật chỉ có **"Mở trang tải"** + "Để sau". `update:open-release` → `UpdateService.openReleasePage()` mở `https://github.com/<chủ>/<kho>/releases/tag/v<version>` (suy từ feed cố định + số phiên bản đã qua kiểm semver, mở bằng `openExternalSafe` chỉ cho `https:`). Không có quản lý hook/rollback ở bản portable (`RollbackManager` không tạo).

**Vì sao mở trang Release thay vì tự tải zip về Tải xuống + kiểm SHA-256?** (1) `latest.json` đã ký chỉ chứa SHA-256 của **bộ cài**; muốn kiểm zip phải đổi lược đồ manifest đã ký (đụng chữ ký, `seq`, app cũ) hoặc tin một băm không ký: yếu hơn mức đang có. (2) Tự tải = thêm đường ghi tệp + xử lý tệp zip 143 MB, Mark-of-the-Web, thư mục Tải xuống tùy máy: nhiều bề mặt lỗi hơn mà người dùng vẫn phải tự thoát app và giải nén đè (app không thể thay chính tệp đang chạy). (3) Trang Release cho người dùng thấy ghi chú, `SHA256SUMS` và `.zip.sha256` ngay cạnh tệp. Nếu sau này muốn tự tải: đưa băm/URL zip vào manifest v2 (`portable: { url, sha256, size }`, nằm trong phần được ký) rồi dùng lại `fetchVerified`.

**Tên tài sản** (cố định, một nguồn: `portableAssetName()` / `installerAssetName()` trong `update-portable.ts`): `Agent-Island-Portable-<version>-win-x64.zip` và `Agent-Island-Setup-<version>.exe`, kèm `.sha256`. Test `tests/release/update-portable.test.ts` đối chiếu với `artifactName` của hai cấu hình electron-builder và với `release.yml`; `release-check.mjs --packaging` cũng chặn lệch tên.

**Quy trình phát hành** (`.github/workflows/release.yml`): `--packaging` trước typecheck/test → build NSIS → (khối ký SignPath, không đổi) → `npm run dist:portable -- --publish never` → `release-check.mjs --artifacts release --require-portable` (zip đúng tên, đúng phiên bản bộ cài, có `portable.marker`/`README-portable.txt`/`Agent Island.exe`/`hook.js`/`app.asar` ở đúng chỗ, không có trình gỡ, ≤ 170 MB) → `.zip.sha256`, dòng trong `SHA256SUMS` và ghi chú Release → `gh release create` đính zip + `.zip.sha256`. Zip **không** đi qua SignPath (chỉ bộ cài được ký; `.exe` bên trong zip chỉ được ký nếu có `CSC_LINK`). Zip không nằm trong `latest.json` (manifest chỉ mô tả bộ cài).

## 5. winget (manifest mẫu, CHƯA nộp)

Ba tệp mẫu `packaging/winget/NguyenNgocTuyen.AgentIsland{,.installer,.locale.en-US}.yaml` (schema 1.9.0, `InstallerType: nullsoft`, `Scope: user`). `InstallerSha256` trong mẫu là giá trị giữ chỗ (toàn số 0); script điền giá trị thật:

```bash
node scripts/make-winget-manifest.mjs --installer release/Agent-Island-Setup-0.2.0.exe --version 0.2.0 \
  --url https://github.com/nguyenngoctuyen11032003/agent-island/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe \
  --out <thư-mục-tạm>
winget validate --manifest "<thư-mục-tạm>\manifests\n\NguyenNgocTuyen\AgentIsland\0.2.0"   # kiểm cục bộ, không cài gì
node scripts/make-winget-manifest.mjs --check                                               # kiểm 3 mẫu đã commit
```

Đã chạy thật: sinh manifest từ bộ cài thật dựng thử, `winget validate` báo "Manifest validation succeeded".

**Hướng dẫn nộp (làm khi chủ dự án quyết định đăng; Prompt 16 hỏi "có muốn đăng lên winget hay không"):**

1. Phát hành bản vX.Y.Z trên GitHub Releases, tải `Agent-Island-Setup-X.Y.Z.exe` và chắc rằng URL tải **không đổi** (winget so SHA-256; thay tệp sau khi nộp sẽ làm lỗi cài đặt).
2. Chạy script trên với `--version`, `--url`, `--date` đúng bản; dùng `--require-real` ngầm đã bật khi sinh.
3. Fork `microsoft/winget-pkgs`, chép thư mục `manifests/n/NguyenNgocTuyen/AgentIsland/X.Y.Z/` vào đúng chỗ trong bản fork, chạy lại `winget validate --manifest <thư mục>`, (tuỳ chọn) thử cài trong Windows Sandbox: `winget install --manifest <thư mục>` (cần bật `winget settings --enable LocalManifestFiles`).
4. Mở pull request vào `microsoft/winget-pkgs`; bot kiểm tự động (quét vi-rút, tải lại URL, so SHA-256). Bản không ký vẫn được nhận, người dùng có thể thấy cảnh báo SmartScreen.
5. Bản mới: chạy lại script cho phiên bản mới (không sửa tay SHA), hoặc dùng `wingetcreate update`.
6. Đổi `PackageIdentifier` (hiện `NguyenNgocTuyen.AgentIsland`) bằng `--identifier` nếu muốn tên nhà phát hành khác; tên tệp và thư mục tự đổi theo.

Lưu ý với winget: nó cài bằng `/S`. Trình cài/gỡ không được bật hộp thoại chặn ở chế độ im lặng (đặc biệt câu hỏi "xóa dữ liệu hay giữ"): mặc định phải là **giữ dữ liệu** khi `/S` (thuộc `packaging/installer.nsh`, Gói g12-install).

## 6. Kiểm phát hành (`scripts/release-check.mjs`)

| Lệnh | Kiểm |
| --- | --- |
| `<tag>` | tag đúng dạng, trùng `version`, có ghi chú `docs/releases/<tag>.md` (như cũ) |
| `--manifest <latest.json>` | chữ ký cập nhật (như cũ) |
| `--packaging` | `electronLanguages` ⊇ {en-US, vi} và ≤ 4 mục; `perMachine: false`; đích nsis; asar bật; có Fuses; `hook` trong `extraResources`; `files` loại `.map`/`.d.ts`; gói nạp ở tiến trình chính không bị loại, gói chỉ ở renderer bị loại; cấu hình portable (đích zip, `artifactName`, `README-portable.txt`, `portable.marker`); `release.yml` có dựng portable + chạy `--packaging`/`--artifacts` + nhắc tên zip; 3 manifest winget hợp lệ; có tài liệu này |
| `--artifacts <thư mục> [--require-portable]` | bản đã dựng: không locale thừa, asar không `.map`/`.d.ts`/gói đã gộp, có `hook.js`; bộ cài ≤ 125 MB (lỗi cứng chống thoái lui), > 85 MB thì cảnh báo; zip portable (nếu có, hoặc bắt buộc khi có `--require-portable`): tên đúng quy ước, phiên bản khớp bộ cài, đọc thư mục trung tâm zip thấy đủ `portable.marker`/README/exe/hook/asar ở gốc, không có trình gỡ, ≤ 170 MB |

Test: `tests/release/packaging.test.ts`, `tests/release/update-portable.test.ts`.
