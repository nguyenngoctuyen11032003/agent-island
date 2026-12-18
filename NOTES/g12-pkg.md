# Gói 12 · g12-pkg — dung lượng bộ cài, portable zip, winget mẫu, kiểm phát hành

Nhánh `feat/g12-pkg`. Điều kiện đo: Electron 45.7.0, Windows 11 x64, chưa ký (`CSC_IDENTITY_AUTO_DISCOVERY=false`), dựng ra thư mục tạm bằng
`--config.directories.output=<tạm>` (không đụng `release/` của thư mục chính, không chạy bộ cài thật). MB = 1.000.000 byte. Số liệu chi tiết: `docs/packaging.md`.

## Kết quả đo (trước → sau)

| | Trước | Sau |
| --- | ---: | ---: |
| **Bộ cài NSIS** | **126,58 MB** | **114,64 MB** (−11,94) |
| `win-unpacked` | 407,2 MB, 90 tệp | 331,4 MB, 36 tệp (−75,8) |
| `app.asar` | 32,14 MB, 503 `.map`, có react/react-dom/motion… | 6,17 MB, 0 `.map`, chỉ `qrcode-generator` |
| Locale Chromium | 55 tệp, 51,2 MB | `en-US`+`vi`, 1,4 MB |
| Zip portable | — | 143,43 MB |

Top mục lớn sau giảm: `Agent Island.exe` 250,8 MB (75,7%), `dxcompiler.dll` 25,8, `resources.pak` 13,2, `icudtl.dat` 10,8, `resources/` 6,3, `LICENSES.chromium.html` 5,7, `vk_swiftshader.dll` 5,5, `d3dcompiler_47.dll` 4,8.
Nén LZMA ước lượng từng tệp: exe 78,1 MB, `resources.pak` 13,1, `dxcompiler.dll` 7,3, `icudtl.dat` 3,4; phần ứng dụng ~1,5 MB.

**Mục tiêu ≤ 85 MB: KHÔNG đạt (114,64 MB, thiếu 29,6 MB), và không đạt được với Electron 45.**
Lý do: riêng `Agent Island.exe` (Chromium) nén còn ~78 MB, cộng `resources.pak` + `icudtl.dat` ~95 MB, chưa kể DLL đồ họa; phần của ứng dụng chỉ ~1,5 MB. Bộ cài dựng trước đó (Electron 38.8.6, exe 210 MB) là 105,57 MB: con số "~104 MB" của Prompt thuộc Electron cũ; nâng lên Electron 45 (exe 251 MB) cộng ~+21 MB. Bỏ nốt `dxcompiler.dll` (−7 MB nén) vẫn ~107 MB. Muốn ≤ 85 MB phải đổi kiến trúc phân phối (bộ cài web tải Chromium lúc cài, hoặc khung khác): quyết định sản phẩm, không làm trong gói này.

## Đã làm

- `electron-builder.yml`: `electronLanguages: [en-US, vi]`; `files` loại `*.map`, `*.d.ts` và `react`, `react-dom`, `scheduler`, `motion*`, `framer-motion` (renderer đã được Vite gộp, tiến trình chính chỉ nạp `qrcode-generator`) và rác của `qrcode-generator`. Không đổi fuse/asar/`asarUnpack`/`island.cmd`.
- Mô hình whisper/Piper: **không** đóng gói; đã tải theo yêu cầu (`voice:install`, `tts:install`, SHA-256 ghim cứng) nên chỉ ghi nhận, không cần chuyển.
- `scripts/size-report.mjs` (mới): đọc `win-unpacked` + đầu `app.asar` (không giải nén), bảng top mục, locale, so ngân sách (`--installer`, `--budget`, `--top`, `--json`, `--strict`).
- Portable: `packaging/portable/electron-builder.portable.yml` (extends cấu hình chính, đích zip, `Agent-Island-Portable-<ver>-win-x64.zip`) + `files/README-portable.txt` (vi+en) + `smoke.mjs` (giải nén bằng bsdtar vào thư mục tạm, chạy cô lập, kiểm cửa sổ/token/renderer/thoát êm). Dữ liệu **không** dời cạnh thư mục vì `hook.js` của agent tìm token ở `~/.agent-island` (agent không thừa hưởng `AGENT_ISLAND_HOME`).
- winget: 3 mẫu `packaging/winget/NguyenNgocTuyen.AgentIsland*.yaml` (schema 1.9.0, `nullsoft`, `Scope: user`, SHA giữ chỗ toàn 0) + `scripts/make-winget-manifest.mjs` (điền SHA-256/URL/ngày từ bộ cài thật, kiểm `--check`/`--require-real`, xuất theo cấu trúc `manifests/n/…`). KHÔNG nộp.
- `scripts/release-check.mjs`: thêm `--packaging` (cấu hình) và `--artifacts <thư mục>` (bản dựng: locale, asar, hook, trần 125 MB chống thoái lui, cảnh báo > 85 MB). Hành vi cũ (`<tag>`, `--manifest`) giữ nguyên.
- `docs/packaging.md`: số đo, lý do, dựng/đo, khác biệt portable, hướng dẫn nộp winget, bảng kiểm.
- Đã thử và bỏ: `compression: maximum` (NSIS không đổi; zip nhỏ hơn 0,3 MB nhưng dựng chậm ~7 lần: 13 phút so với 2 phút).

## Đã chạy thật

- ✅ 3 lần dựng NSIS vào thư mục tạm (cấu hình gốc 126,58 MB; sau giảm 114,64 MB, dựng lại lần cuối với cấu hình chốt vẫn 114,64 MB) + 2 lần dựng zip.
- ✅ `winget validate --manifest` trên manifest sinh từ bộ cài thật: "Manifest validation succeeded" (không cảnh báo).
- ✅ Kiểm khói app cô lập từ `win-unpacked` sau giảm: 8/8 (cửa sổ island, token, React gắn #root, thoát êm bằng CDP). Chứng minh app chạy được khi asar không còn react/motion.
- ✅ Kiểm khói từ zip portable (giải nén vào thư mục tạm): 10/10.
- ✅ Thí nghiệm bỏ `dxcompiler.dll` khỏi bản sao: 8/8 trên máy có GPU này (không bật mặc định, xem docs/packaging.md 2.3).
- ✅ `npx vitest run tests/release tests/supply`: 20 tệp, 411 đạt (1 bỏ qua có sẵn), trong đó `tests/release/packaging.test.ts` mới 22 ca (asar giả đúng định dạng pickle, báo cáo/ngân sách, manifest winget điền/kiểm/từ chối, `checkPackaging` trên kho thật + kho hỏng dựng tay, `checkArtifacts`, cấu hình portable). `npm run typecheck` sạch.
- Đã dọn toàn bộ thư mục tạm (≈2,2 GB) và tiến trình do mình khởi động đều thoát êm.

## Giới hạn / không làm được ở đây

- ⚠️ Không chạy bộ cài thật (luật gói): chưa kiểm cài/gỡ sạch, hộp thoại, cài im lặng `/S`, `winget install`. Kiểm khói chạy trên `win-unpacked`/zip giải nén, không phải thư mục sau khi cài.
- ⚠️ Chưa thử máy sạch/Windows 10/máy không GPU/Windows Sandbox. Việc cần bạn làm: trong Windows Sandbox, tải `Agent-Island-Portable-…zip`, giải nén, chạy `Agent Island.exe`, xác nhận island hiện; rồi `winget install --manifest <thư mục>` sau khi bật `winget settings --enable LocalManifestFiles`.
- Mở zip bằng Explorer (không phải `tar`) chưa thử; SmartScreen với tệp zip tải về chưa thử.
- Chưa đo trong CI (runner chậm hơn): test mới không dựng gói, chỉ đọc tệp nên ổn định.
- `PackageIdentifier` `NguyenNgocTuyen.AgentIsland` và tên nhà phát hành là **giả định** (lấy từ chủ kho trên GitHub); đổi bằng `--identifier`. Chưa quyết định có nộp winget hay không.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `package.json` (ngoài vùng): thêm script `"dist:portable": "npm run build && electron-builder --win zip --config packaging/portable/electron-builder.portable.yml"`, `"size": "node scripts/size-report.mjs release/win-unpacked --installer release/Agent-Island-Setup-<ver>.exe"`, `"check:packaging": "node scripts/release-check.mjs --packaging"`; đưa `check:packaging` vào `npm run qa` (chạy dưới 5 giây).
2. `.github/workflows/release.yml` (vùng G): chạy `node scripts/release-check.mjs --packaging` trước khi dựng và `--artifacts release` sau khi dựng; dựng thêm zip portable và đính vào Release; ghi `size-report` vào job summary; chạy `node scripts/make-winget-manifest.mjs --check`. Zip portable cũng cần có mặt trong `latest.json`/SHA-256 nếu muốn người dùng kiểm tay.
3. `packaging/installer.nsh` (g12-install): ở chế độ im lặng `/S` (winget, nâng cấp) câu hỏi xóa dữ liệu phải mặc định **giữ**, không bật hộp thoại chặn.
4. `src/main/updater.ts` (vùng G): bản portable tải và chạy `Setup.exe` khi "cập nhật" → cài thêm bản NSIS cạnh bản portable. Đề xuất phát hiện portable (không có khóa gỡ cài của NSIS / thư mục không phải thư mục cài) và chỉ mở trang Releases. Hiện chỉ cảnh báo trong `README-portable.txt`.
5. `OWNERSHIP.md`: thêm vào vùng G: `scripts/size-report.mjs`, `scripts/make-winget-manifest.mjs`, `docs/packaging.md`, `packaging/portable/**`, `packaging/winget/**`.
6. README/README.vi (g12-docs): nhắc bản portable và (khi quyết định đăng) winget; liên kết `docs/packaging.md`.
7. Quyết định sản phẩm: chấp nhận ~115 MB, hay bỏ `dxcompiler.dll` (hook `afterPack`, −7 MB, cần thử trên máy sạch), hay xem lại phiên bản Electron (mỗi bản lớn ~+10–20 MB nén), hay bộ cài web để đạt ≤ 85 MB.
