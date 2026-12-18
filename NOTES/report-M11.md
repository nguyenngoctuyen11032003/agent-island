# Báo cáo M11 — Gói 11: kiểm thử và chất lượng

## 1. Đã làm gì
- **Hợp đồng nền (#118):** `tests/qa/_pbt` (kiểm thử thuộc tính tự viết, hạt giống `QA_SEED`, co nhỏ ví dụ phản chứng), `NOTES/m11-plan.md`. Không thêm phụ thuộc npm (fast-check/Playwright/axe/coverage-v8 chưa được duyệt).
- **qa-loss (15.2 "mất tin = 0"):** 44 test: 10.000 sự kiện trộn/trùng/trễ + 10 lần SIGKILL tiến trình thật; ngủ 8 giờ + catch-up; Source Health đổi trạng thái đúng hạn; bão 500 tin/phút. **Tìm và sửa 8 lỗi thật** trong hộp thư (xem `NOTES/qa-loss.md`).
- **qa-fuzz (15.1 Fuzz):** hook server, API Live Activity, iCal (hàng chục nghìn ca). **Sửa 7 lỗi thật**, gồm khuếch đại thuật toán iCal (152 s → 243 ms) và `verifyEnv` truthy bị coi là đã xác thực.
- **qa-recover (15.4 tiến trình):** renderer treo (`unresponsive`) trước đây không có handler; tạo lại < 2 s; `installProcessHandlers` không còn tự ném; backoff/giám sát helper thuần; trạng thái "đang khôi phục".
- **qa-store (15.4 dữ liệu):** ghi file nguyên tử (tạm → fsync → đổi tên) + `.bak` + tự sửa cho 12 kho; trang **Sức khỏe & chẩn đoán** (gói chẩn đoán đã che bí mật, người dùng tự chọn nơi lưu, không tự gửi).
- **qa-e2e (15.1 E2E/hiệu năng/soak/truy cập):** `npm run e2e` (7 kịch bản cô lập, 401 kiểm tra), quét trợ năng DOM thật (17 bề mặt island + 22 trang Cài đặt × sáng/tối), `perf:check`, `soak`.
- **qa-ci (15.3/15.5/15.6):** `test:win`, cổng lõi `gate:core`, quét bí mật `scan:secrets`, job `gates` + `ci-ok`, mẫu PR, `CONTRIBUTING.md`, `docs/qa-matrix.md` (66 hàng) + `docs/qa-manual.md` (40 bài thử tay).
- **Tích hợp:** nối Sức khỏe vào Cài đặt, `onFatalFlush`, giám sát helper thông báo, trạng thái âm thanh "đang khôi phục", `inbox:dismissDigest`, họp lỡ lúc ngủ → hộp thư; sửa lỗi thật `resync` PowerShell chỉ chạy lượt đầu.
- **Sửa theo phản hồi người dùng cùng đợt:** hộp thư tự đánh dấu đã đọc khi xem + nút "Đánh dấu tất cả đã đọc" + tin agent "xong việc" không còn "Rất khẩn"; avatar hộp thư dùng icon; đồng hồ trang chủ có giây; icon Điều khiển = thanh trượt, Cài đặt = bánh răng; bỏ "— Cài đặt" khỏi tiêu đề cửa sổ; chip hiển thị không còn con trỏ bàn tay (nợ trợ năng `clickable-not-focusable` 123 → 7).

## 2. Số đo trước/sau
| Phép đo | Trước | Sau |
| --- | --- | --- |
| Renderer sập, tạo lại (`Page.crash`, trung vị, đo ngoài) | 896 ms | 641 ms (396 ms trong app) |
| Bão crash, lần tạo lại thứ 3 | 2325 ms | 1401 ms |
| Renderer treo (`unresponsive`) | không bao giờ tạo lại | ~1 s sau sự kiện |
| Hàng đợi quyền giữ nguyên khi renderer sập | — | 20/20 vòng |
| iCal `WEEKLY;BYDAY` 2.000 sự kiện từ năm 1 | 152 s | 243 ms |
| Rò bí mật vào gói chẩn đoán (1.400 token giả, 7 định dạng) | — | 0 rò |
| Lời nhắc dội lên island khi bão 500 tin khẩn | ~500 | ≤ 3/phút |
| Toàn bộ vitest | 8928 đạt (Electron 45) | **9501 đạt / 14 bỏ qua / 0 lỗi** |
| Nợ trợ năng `clickable-not-focusable` | 123 | 7 |

## 3. Bảng kết quả (✅ đã chạy thật · ⚠️ chưa · ❌ không đạt)
| Hạng mục | KQ | Bằng chứng |
| --- | --- | --- |
| Test thuộc tính/tích hợp/fuzz/mất tin/khôi phục/ghi file | ✅ | `tests/qa/**`, chạy toàn bộ 9501 đạt |
| E2E cô lập | ✅ | `npm run e2e`: s1–s7 đạt (405/407 → 206/206 s7 sau sửa) |
| Trợ năng DOM thật | ✅ (có nợ ghi trong `scripts/e2e/a11y-baseline.json`) | s7; nợ nặng: `<select>` "Ngôn ngữ nói" thiếu tên truy cập |
| Hiệu năng so baseline | ⚠️ | baseline từ 1 lần đo; dao động cùng máy 177–251 MB RAM, nên không làm cổng chặn |
| Soak | ❌/⚠️ | 26,8 phút lần 2 KHÔNG ĐẠT (commit +16,8%, handle +14,4%, tiến trình PowerShell phụ 2 → 4); lần 1 (29 phút) đạt phần tải nhưng máy ngủ cuối. 72 giờ chưa chạy |
| Độ phủ `core/*` ≥ 90% | ⚠️ | chỉ đo theo TÊN module (93,6% có test tham chiếu); đo theo dòng cần `@vitest/coverage-v8` (MIT) — chờ duyệt |
| CI trên runner thật | ⚠️ | kiểm khi PR này chạy |
| Ma trận máy thật (`docs/qa-matrix.md`) | ⚠️ | 15 ✅ · ~55 ⚠️ có lý do · 2 ❌ (ARM64, RAM nhàn rỗi 177,8 MB > 150 MB) |

## 4. Giới hạn nền tảng
Không có ARM64, Windows 10, nhiều màn hình, game thật, điện thoại. Chromium báo `unresponsive` chậm 16–27 s. `HealthPage` chưa xem bằng mắt trong Electron (không có jsdom).

## 5. Rủi ro / phát hiện chưa sửa
- Soak: tiến trình PowerShell phụ tăng 2 → 4; CPU rảnh ~57% dưới tải 3 sự kiện/giây là cao; phiên kết thúc giữ 24 giờ ≈ 7,5 KB mỗi phiên trong `state:get` (snapshot lớn tuyến tính).
- `verdict:"show"` của hộp thư chưa là đường lên island (mọi nguồn hiện có có đường riêng; nối khi có nguồn API Gmail/Graph).
- `key-tap`, gamepad chưa có giám sát chung/trạng thái khôi phục; `la/secrets.ts`, `calendar/engine`, `phone/*`, `study/*` chưa chuyển sang ghi nguyên tử.
- Hook server chưa `redact` `cwd/transcriptPath/agentId` (cần quyết định sản phẩm).

## 6. Việc cần bạn làm
1. Đặt check bắt buộc `CI đạt` ở GitHub Settings › Branches › main.
2. Chạy soak 72 giờ trên máy cắm điện: `npm run soak -- --hours 72 --out docs/soak-72h.json`.
3. Làm các bài thử tay ở `docs/qa-manual.md` (ưu tiên G7, màn hình/DPI, game, Windows 10, điện thoại) và ghi vào `docs/qa-matrix.md`.
4. Quyết định có duyệt thêm `@vitest/coverage-v8` (MIT, cùng nhóm vitest) để đo độ phủ dòng không.

## 7. Gói tiếp theo
Gói UX (chuẩn hóa Cài đặt, Điều khiển nhanh, island thông minh + orb, rà bố cục): `NOTES/ux-plan.md`; rồi Gói 12 (đóng gói, onboarding, đa ngôn ngữ) và các việc tồn (soak, `safeStorage` async).
