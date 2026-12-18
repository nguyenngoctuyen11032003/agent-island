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
