# Báo cáo Gói 12: đóng gói, cài đặt, onboarding, tài liệu + nợ hiệu năng

Ngày: 2026-12-18. Nhánh `feat/g12-integration` (gộp `g12-pkg`, `g12-install`, `g12-onb`, `g12-docs`, `perf-debt`, `perf-ram`).

## Đã làm

- **Đóng gói**: bộ cài 126,58 → **114,64 MB**, win-unpacked 407 → 331 MB, asar 32 → 6 MB, chỉ giữ locale `en-US` + `vi`; bản portable (zip); manifest winget mẫu (`winget validate` đạt, **không nộp**); `scripts/size-report.mjs`, `make-winget-manifest.mjs`, `release-check.mjs --packaging/--artifacts`, `npm run check:packaging`.
- **Cài đặt/khởi động an toàn**: chế độ an toàn khi khởi động lỗi (`src/core/startup-safe.ts`, `src/main/startup/**`), khởi động trễ sau đăng nhập (mặc định 8 giây, chỉnh ở Cài đặt › Chung), kiểm/sửa hook có hỏi + sao lưu, `installer.nsh` thêm BOM UTF-8 (sửa chữ loạn) và cờ gỡ im lặng `--remove-hooks` / `--delete-app-data` (mặc định `/S` giữ dữ liệu).
- **Onboarding + i18n**: sửa lỗi preset không ghi, `scripts/i18n-check.mjs` (0 thiếu / 4144 khóa), `i18n/format.ts` (plural/Intl), vá IME ở Launcher (không hỏi khi đang soạn tiếng Việt).
- **Tài liệu**: README vi/en, `docs/{user-guide,features,development,troubleshooting}`, `CHANGELOG.md`, `CONTRIBUTING.md`; trang **Cài đặt › Nâng cao › Khắc phục sự cố** (5 thẻ + nút Kiểm tra tự động).
- **Nợ hiệu năng (perf-debt)**: che bí mật (`cwd`, `transcript_path`, `agent_id`, `workspace_roots`) ở máy chủ hook; kho `la`/lịch/ghép đôi/study ghi nguyên tử; ảnh chụp `state` cắt gọn (phiên đã xong tối đa 150): **~279 KB (tăng đều) → ~75 KB (phẳng)**; khay chỉ cập nhật khi chữ đổi; `SessionStore` ghi tối đa mỗi 5 giây; công cụ soak phân biệt helper PowerShell.

## Kiểm chứng (chạy thật trên nhánh tích hợp)

| Kiểm tra | Kết quả |
|---|---|
| `npm run typecheck` | ✅ sạch |
| vitest toàn bộ | ✅ 10 413 đạt / 14 bỏ qua; 1 đỏ (`tests/security/code-scan` thiếu duyệt `trouble.ts`) đã duyệt (3 hằng `ms-settings:`) và chạy lại đạt |
| `npm run build` | ✅ |
| `npm run check:packaging` | ✅ |
| `npm run e2e` (cô lập, s1–s7) | ✅ 407/407; s8 (fuse) ⚠️ bỏ qua vì chưa có bản đóng gói, chạy ở bước `dist` |
| `npm run visual:update` | ✅ 128 ảnh, đã xem bằng mắt trang Cập nhật và Sức khỏe; trang Cài đặt 20–23 lệch chỉ số do thêm trang mới |
| Soak sau perf-debt (10,8 phút) | ✅ 5/5 chỉ số; ba soak 14,8 phút: 11 tiến trình phẳng, commit ≤ +3,2 %, handle ≤ −0,1 % |
| `perf:check` | RAM 159,9 MB (trung vị 160), CPU rảnh 0,19 %, 0 lần đánh thức/giây |

## Cài đặt và thử thật trên laptop này (2026-12-18, Windows 11 10.0.26300, Electron 45.7.0)

Bộ cài `release/Agent-Island-Setup-0.1.0.exe` (114,68 MB, **chưa ký**: chưa có chứng chỉ) build từ `main` sau PR #122. Sao lưu trước ở `Documents\AgentIsland-backup-20261218` (dữ liệu app, `~/.agent-island`, `settings.json` của Claude, `~/.codex`). Máy chưa có bản cài trước, nên đây là cài mới rồi cài đè.

| Kiểm tra | Kết quả |
|---|---|
| `npm run dist`; `release-check --artifacts` | ✅ (cảnh báo 114,7 MB > 85 MB như đã nêu) |
| s8 fuse trên `win-unpacked` | ✅ 10/10 (NODE_OPTIONS, --inspect, toàn vẹn asar, onlyLoadAppFromAsar) |
| Cài im lặng `/S` per-user | ✅ mã 0; 317 MB trên đĩa; lối tắt Start Menu; mục gỡ cài trong HKCU |
| Chạy bản đã cài | ✅ island, Launcher và Cài đặt mở; preload đủ namespace gồm `startup`, `trouble`, `smart`, `orb` |
| Hook thật (`node ~/.agent-island/hook.js`, JSON qua stdin) | ✅ app nhận, phiên xuất hiện trong `state:get`; chạy lại sau cài đè vẫn đạt |
| `startup:status` | ✅ chế độ `normal`, hook Claude `ok`, Codex `absent` |
| Trang Khắc phục sự cố: 5 kiểm tra (thông báo, hook, màn hình, phím tắt, toàn màn hình) | ✅ cả 5 trả kết quả |
| Island thông minh `smart:status` | ✅ `normal`, `keys: true` |
| Cài đè khi app vừa thoát êm (CDP `Browser.close`) | ✅ mã 0; `config.json`, `token` giữ nguyên hash; `sessions.json` còn; `settings.json` của Claude giống hệt bản sao lưu |
| Sau cài đè: mở lại + hook | ✅ |

**Số đo thật (hồ sơ thật, nhiều module bật):** Electron rảnh (không mở Cài đặt) main 116–149 MB + renderer 45 + GPU 19 + utility 12 ≈ **192–226 MB**; khi mở Cài đặt, trang Sức khỏe báo ~400–430 MB (vượt ngân sách 150 MB, đúng như cảnh báo của chính trang). Ngân sách 150 MB ⚠️ chưa đạt trên hồ sơ thật. Renderer Launcher dựng ngay khi khởi động (ứng viên hoãn dựng).

**Chưa kiểm được ⚠️:** gỡ cài bằng trình gỡ (cố ý không gỡ để giữ app cho bạn dùng); autostart/Run thật và đăng xuất/đăng nhập (tránh đổi cài đặt của bạn); chế độ an toàn sau tắt bất thường thật; Windows 10; SmartScreen với bộ cài chưa ký (cài im lặng không hiện, cài bằng tay sẽ có cảnh báo); ảnh chụp island qua CDP trên nền trắng không đánh giá được độ tương phản kính.

## Chưa đạt / giới hạn (nói thẳng)

- ❌ **Kích thước bộ cài 114,6 MB, không đạt ≤ 85 MB**: Chromium của Electron 45 chiếm phần lớn (`Agent Island.exe` nén ~78 MB). Con số 104 MB trong Prompt là của Electron 38. Cần quyết định sản phẩm: chấp nhận ~115 MB.
- ⚠️ RAM rảnh ~160–172 MB (tùy cách đo) so với ngân sách 150 MB; heap JS của main chỉ 14,7 MB, phần còn lại là bộ nhớ native của Chromium (`NOTES/perf-ram.md`). A/B xen kẽ 3 vòng: `--js-flags=--lite-mode` giảm ~18 MB (172→154) nhưng CHƯA áp dụng vì chưa kiểm CPU/độ mượt; các cờ khác không lợi. Ba PowerShell thường trú (~253 MB) nằm ngoài số ngân sách 150 MB. Việc tiếp: áp dụng `--lite-mode` có công tắc env, đo lại.
- ⚠️ CPU của soak 10–15 phút dao động > 10 % do morph island + máy dùng chung; cần soak dài hơn hoặc ngưỡng theo trung vị.
- ⚠️ `release.yml` chưa đưa zip portable vào Release; updater chưa nhận ra bản portable.
- ⚠️ Chạy bộ cài/gỡ thật, registry Run thật, đăng xuất/tắt máy, Windows 10, Focus Assist thật: cần máy sạch (riêng laptop này sẽ thử ở bước cài đặt thật).
- ⚠️ Còn ~20 tệp có Enter chưa có guard IME (bộ đếm chỉ giảm).

## Việc cần bạn làm

1. Quyết định chấp nhận bộ cài ~115 MB.
2. Điền email bảo mật trong `SECURITY.md` và bật Private vulnerability reporting.
3. Sau bản phát hành đầu: sửa câu "chưa có bản phát hành nào" ở README.
4. Khóa Ed25519 + secret `UPDATE_SIGNING_KEY`; SignPath; bảo vệ nhánh `main` (check bắt buộc `CI đạt`).
5. Thử bộ cài trên máy sạch/VM/Windows 10; soak 72 giờ (`npm run soak -- --hours 72 --out docs/soak-72h.json`).

## Gói tiếp theo

`safeStorage` → `*Async` trước Electron 46; xóa `PhoneLink` cũ; mã hóa `conversations.json`/`assistant-history.json`/`sessions.json`; guard IME còn lại; updater portable + `release.yml`; Dependabot #113/#114.
