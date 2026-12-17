# Onboarding lần đầu (M7, Prompt 16.2) — nhánh `feat/ui-onboarding`

Làm lại màn làm quen: năm bước, mục tiêu xong dưới 3 phút, thoát được bất cứ lúc nào, làm lại từ Cài đặt.

## Đã làm

| File | Vai trò |
| --- | --- |
| `src/renderer/onboarding/model.ts` | Máy trạng thái THUẦN: 5 bước, lựa chọn (ngôn ngữ, nhóm, kết nối, độ nhạy, đã thử), bỏ qua được, hoàn tất/thoát → `finishPatch` = `{ onboarded: true }`, đường tối thiểu + ước lượng thời gian |
| `src/renderer/onboarding/call.ts`, `useCall.ts` | Trạng thái một lệnh gọi (trống · đang tải · lỗi · xong), không chạy chồng, không setState sau khi gỡ |
| `src/renderer/onboarding/onbApi.ts` | Lớp mỏng `OnbApi` (giả được trong test) gọi `onb:*`, `hooks:install`, `codex:*`, `notif:*`, `settings:set` |
| `src/renderer/onboarding/i18n.ts` | Chuỗi vi + en (`defineNs`), hàm `tr(lang, key, vars)` |
| `src/renderer/onboarding/Step*.tsx`, `parts.tsx`, `ctx.ts` | Năm bước + thành phần dùng chung (nút chạy lệnh, "Thử ngay", "Sẽ đọc/Lưu ở", nhóm chọn một bằng mũi tên) |
| `src/renderer/onboarding/onboarding.css` | Lớp `ob-*`, chỉ token `--ai-*`, chỉ animate transform/opacity, giảm chuyển động, forced-colors |
| `src/renderer/Onboarding.tsx` | Khung: tiến độ 1/5, danh sách bước, Quay lại/Tiếp tục/Bỏ qua/Thoát, focus + `aria-live` khi đổi bước |
| `tests/onboarding/*` | 65 test: mô hình, lệnh gọi/API với transport giả, chuỗi, CSS/mã tĩnh, vẽ SSR từng bước |

### Năm bước
1. **Chào + ngôn ngữ**: đoán theo `navigator.languages`, đổi là áp ngay (`settings:set {language, languageAuto:false}`; lỗi thì hoàn lại + báo).
2. **Bạn làm gì?**: chọn nhiều nhóm (coder/office/student/creative/gamer/entertainment). Danh sách lấy từ `onb:presets` (khung xương → lỗi + Thử lại → trống). `onb:applyPreset(ids)` chạy khi bấm Tiếp tục (chỉ khi đã chọn và khác lần đã áp dụng); lỗi thì ở lại bước, báo rõ, vẫn Bỏ qua được.
3. **Kết nối** (từng mục có "Để sau"): thông báo Windows (công tắc + kiểm quyền + "Thử ngay" = `tryNotification`), hook Claude Code (`hooks:install`), hook Codex (`codex:status/hooks-install/test`). Mỗi mục ghi SẼ ĐỌC GÌ và LƯU Ở ĐÂU. Google/Microsoft/Telegram/tiện ích trình duyệt: chỉ ghi "Sắp có", KHÔNG có nút giả.
4. **Vị trí và độ nhạy**: độ trễ rê chuột (4 mức: 60/120/250/400 ms) → `features.ui.hotzone.delayMs`; âm thanh (mặc định TẮT) → `features.ui.urgentSound`; sáng/tối/theo Windows → `features.ui.scheme` (xem trước ngay trong màn này). Vị trí island: chỉ nút liên kết sang Cài đặt (chưa có `PlacementSettings`).
5. **Thử trực tiếp**: họp giả / tin nhắn giả / bài nhạc giả (`tryMeeting`, `tryNotification`, `tryMusic`) + giải thích cử chỉ (+ phím tắt đã đặt).

### Truy cập và chất lượng
- Điều khiển hoàn toàn bằng bàn phím: Tab/Enter/Space; nhóm chọn một là `radiogroup` (mũi tên, Home/End); Alt+←/→ lùi/tiến (bỏ qua khi đang gõ IME: `isComposing`).
- Đổi bước: focus vào `<h1 tabindex="-1">` và vùng `aria-live="polite"` đọc "Bước N trên 5: tên bước". Thanh tiến độ `role=progressbar` có `aria-valuetext`.
- Nút đang chạy `aria-busy`, khóa; xong thì trả focus về nút. Lỗi dạng `role=alert` kèm icon + chữ (không chỉ màu). Chọn/bật có dấu tick (không chỉ màu).
- Chữ nhân `--ai-text-scale` (đã xem ở 200%), vùng bấm `--ai-hit`, `prefers-reduced-motion` + `html[data-motion="reduced"]`, `forced-colors`.

### Đo "đường tối thiểu" (mô hình, KHÔNG phải người thật)
- `MINIMAL_PATH`: 6 thao tác (chọn 1 nhóm + Tiếp tục ×4 + Hoàn tất). `SKIP_ALL_PATH`: 5 thao tác (test duyệt cạn chứng minh không có đường ngắn hơn 5).
- `estimateSeconds` = thao tác × 3 s + thời gian đọc mỗi bước (8/15/30/15/30 s). Đường tối thiểu ≈ 116 s, đường điển hình 18 thao tác (đổi ngôn ngữ, 2 nhóm, bật thông báo + 2 hook, chỉnh 3 thứ, thử đủ 3) < 180 s. Hằng số là giả định, cần đo lại với người thật.

## Kiểm thử
- ✅ `npx vitest run tests/onboarding` (65 test, 4 file) và `npm run typecheck` đã chạy thật.
- ✅ `vite build` renderer thành công; đã chạy `settings.html#welcome` trong Electron với `window.island` giả (preload tạm ở thư mục scratchpad, userData tạm): đi hết 5 bước, focus vào tiêu đề, `aria-live` đọc "Bước 2 trên 5…", khung xương → danh sách nhóm, lỗi "Thử ngay" hiện rõ, chữ 200% không vỡ khung (chụp ảnh xem bằng mắt).
- ⚠️ Chưa thử với người thật (không đo được "dưới 3 phút" ngoài mô hình), chưa thử với Narrator/NVDA, chưa thử forced-colors thật của Windows, chưa thử IME trong ô nhập (onboarding không có ô nhập; chỉ chặn phím tắt khi đang `isComposing`).
- ⚠️ Chưa chạy với kênh `onb:*` thật (do agent ui-cfg viết). Hình dạng trả về là GIẢ ĐỊNH, đã chuẩn hóa rộng rãi ở `onbApi.ts` (xem dưới).

## Giả định về kênh `onb:*` (để ui-cfg đối chiếu)
- `presets()` → `PresetDef[]` (id, modules, tabs, profiles); id lạ bị bỏ, sắp theo `PRESET_IDS`.
- `applyPreset(ids: PresetId[])` → bất kỳ; nếu trả `{ ok:false, message|error }` thì coi là lỗi và hiện thông điệp.
- `tryNotification()/tryMeeting()/tryMusic()` → bất kỳ; `{ok:false, message|error}` = lỗi (vd. "không có trình phát nhạc").
- `checkNotifAccess()` → `{ status: "Allowed"|"Denied"|"unsupported"|…, blockedApps?: string[] }` (cũng nhận `{ok}`/`{allowed}`). `blockedApps` = ứng dụng bị Windows tắt thông báo (16.2 bước 3). Nếu namespace `onb` chưa có thì dùng `notif:access` sẵn có.
- Namespace `onb` chưa nối ở preload → mọi lệnh ném `OnbUnavailableError` và giao diện hiện lỗi "chưa được nối vào bản này", không giả vờ thành công.

## Giới hạn
- Hook Claude Code không có kênh "thử"; giao diện chỉ hướng dẫn mở một phiên Claude mới.
- Google/Microsoft/Telegram/tiện ích trình duyệt chưa có OAuth/kênh gọi từ renderer → "Sắp có". (Lịch Google/Graph có ở `src/main/calendar/*` nhưng chưa có kênh renderer một chạm.)
- Bỏ khỏi onboarding so với bản cũ (đã có trong Cài đặt): bước bật/tắt từng module, tải giọng nói, kiểm tra Claude CLI, chọn theme màu. Preset thay cho bật/tắt module. `settings.css` còn lớp `.wz*` cũ không dùng nữa (người tích hợp/ui-settings dọn).
- Chọn "Theo Windows" cho sáng/tối xem trước theo `prefers-color-scheme`; việc áp dụng thật cho toàn trang Cài đặt thuộc ui-settings (đọc `features.ui.scheme`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **preload.ts** `NAMESPACES`: thêm `"onb"` (cùng `cfg`… của agent khác); **features/index.ts**: `{ id: "onb", prefixes: ["onb:"], register: onb.register }` (ui-cfg viết `src/main/features/onb.ts`).
2. **Mảnh cài đặt `ui`** phải được đăng ký trong `settings-fragments/index.ts` (`DEFAULT_UI_SETTINGS`, validate `hotzone.delayMs`, `urgentSound`, `scheme`). Chưa đăng ký thì `mergeFeatures` bỏ qua `features.ui` âm thầm: bước 4 sẽ trông như đã lưu mà không lưu.
3. **i18n.ts** (tùy chọn): `import onboarding from "./onboarding/i18n";` rồi thêm `onboarding` vào `NAMESPACES` để kiểm tra thiếu chuỗi tập trung. Onboarding tự tra bằng `tr()` nên chạy được kể cả khi chưa đăng ký.
4. **Settings.tsx** (ui-settings/người tích hợp): truyền `openSettings` để nút "Mở Cài đặt › Giao diện" hiện, và thêm nút "Làm lại hướng dẫn" (vào lại: `setWelcome(true)`; `onRoute("#welcome")` đã có sẵn):
   ```tsx
   <Onboarding d={d} reload={load}
     done={async () => { await set({ onboarded: true }); location.hash = ""; setWelcome(false); }}
     openSettings={(p) => { void set({ onboarded: true }); location.hash = ""; setWelcome(false); setPage((p === "appearance" ? "general" : p) as Page); }} />
   ```
   (`done` ghi `onboarded:true` lần nữa sau khi onboarding đã tự ghi: vô hại.)
5. **Cửa sổ Settings** đã nạp `design/tokens.css` + `components.css` ở `settings-main.tsx`; `Onboarding.tsx` tự import `onboarding/onboarding.css`. Cần `--ai-text-scale` đặt ở `:root` (ui-a11y/ui-settings) để chữ phóng 200% có tác dụng.
6. `main/index.ts` dòng `openSettings("#welcome")` khi `!onboarded` giữ nguyên.
