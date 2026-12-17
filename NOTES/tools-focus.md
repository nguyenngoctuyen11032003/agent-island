# tools-focus — Phiên tập trung (M8, Prompt 12.2)

Nhánh `feat/tools-focus`. Gộp Pomodoro hiện có thành **Focus session**: gắn tên việc, thống kê theo ngày, mục tiêu ngày, chặn THÔNG BÁO theo ứng dụng.

## Đã làm
**Lõi thuần (không electron, đồng hồ truyền vào)**
- `src/core/focus-session.ts`: máy trạng thái `idle | focus | break | timer` (`timer` = hẹn giờ của Pomodoro cũ). Hàm `begin / cancel / tick / retag`, trả trạng thái mới + sự kiện `record | ended | started`. Thời lượng ghi nhận là thời lượng THỰC, kẹp `[0, totalMs]` (máy ngủ, đổi giờ không làm phình). Hủy/thay phiên giữa chừng vẫn ghi phần đã tập trung (`completed:false`). `autoBreak`: hết focus tự vào giờ nghỉ (bắt đầu từ lúc nhận ra, không lùi về lúc hết giờ), hết nghỉ về idle.
- `src/core/focus-stats.ts`: nhật ký theo ngày (khóa `YYYY-MM-DD` giờ địa phương), phiên vắt qua nửa đêm được chia theo ngày, dọn dữ liệu > 90 ngày, `sanitizeLog` cho dữ liệu đọc từ đĩa, `buildStats` → `FocusStats`.
- `src/core/focus-block.ts`: `shouldSuppressNotification(state, settings, sourceApp)`, `normalizeApp`, `isFocusing`, `wantsGlobalMute`.

**Main**
- `src/main/modules/pomodoro.ts` (viết lại thành bộ nối mỏng quanh lõi): giữ nguyên `begin/cancel/state/setOnFocusDone/start/stop`, thêm `beginFocus`, `retag`, `subscribe`. Trường thêm trong `data.pomodoro`: `task, taskId, startedAt` (chỉ pha focus). Island hiện tên việc thay cho chữ "Tập trung". Không đổi chuỗi/biểu hiện khác. **Nhịp 1 s chỉ chạy khi đang có một pha; idle không còn timer nào** (bản cũ chạy nhịp 1 s cả lúc rảnh).
- `src/main/focus/store.ts`: `focus.json` ghi nguyên tử (file tạm rồi đổi tên), JSON hỏng/sai hình/quá 2 MB → đổi tên `focus.json.corrupt-<ms>` và bắt đầu rỗng.
- `src/main/focus/service.ts`: điều khiển Pomodoro qua `FocusRuntime`, ghi thống kê khi nhận sự kiện `record`, lưu gộp (trễ 3 s, timer chỉ tồn tại khi có dữ liệu chưa lưu), `setBlocked` theo phiên, phát trạng thái khi đổi.
- `src/main/focus/validate.ts`: kiểm chặt tham số IPC. `src/main/focus/suppress.ts`: cầu nhỏ không import electron (`suppressFocusNotification`, `getFocusState`).
- `src/main/features/focus.ts`: 6 kênh `focus:*` + sự kiện `focus:state`.

**Renderer** (`src/renderer/focus/**`, `src/renderer/styles/focus.css`): `FocusPanel` (+ `FocusView` thuần), `FocusSettings` (+ `FocusSettingsView`), `api.ts`, `model.ts`, `i18n.ts` (`defineNs` vi+en, tự chứa). Lớp CSS tiền tố `fcs-`, chỉ `var(--ai-*)`, chỉ animate `transform`.

## Quy ước (đọc kỹ trước khi nối)
- **Ghi nhận cho môn học (study.recordFocus) vẫn đi qua `pomodoroMod.setOnFocusDone` như ent.ts đang làm. Service KHÔNG gọi lại**, nên không tính hai lần. Đừng nối thêm callback thứ hai.
- `focus:start` chỉ bắt đầu phiên **focus** (nghỉ/hẹn giờ vẫn qua `pomodoro:begin` cũ). `minutes` bỏ trống = `settings.focusMinutes`, kẹp 1–600.
- Thống kê: "tuần" = 7 ngày gần nhất tính cả hôm nay (cuốn chiếu). `byTask` = 7 ngày đó, tối đa 10 việc, tên rỗng = "chưa đặt tên". Một phiên được **đếm** khi hoàn thành, hoặc bị hủy nhưng đã tập trung ≥ 5 phút; thời gian luôn được cộng (≥ 1 s). Số này khác `pomodoro.sessionsToday` (chỉ phiên hoàn thành).
- `blockApps` rỗng = không chặn thông báo riêng nào. `muteNotifications` (mặc định bật) = Không làm phiền chung trong lúc focus như Pomodoro cũ vẫn làm (VIP vẫn vượt). Hai cái độc lập: `blockApps` dùng được cả khi `muteNotifications` tắt.
- `setBlocked(apps)` đặt danh sách CHO PHIÊN (xóa khi phiên kết thúc hoặc khi sửa cài đặt Focus); mặc định mỗi phiên lấy `settings.blockApps`. Không bao giờ chặn/khóa/đóng ứng dụng.
- Tắt `settings.features.focus.enabled`: `focus:start` trả `{ok:false,error:"disabled"}`; Pomodoro cũ (`pomodoro:begin`) vẫn chạy.
- Tắt cả `modules.pomodoro`: không có runtime → `start` trả `no-runtime`.

## API
IPC (`window.island.focus.invoke(...)`, kênh `focus:<tên>`, tham số `unknown` kiểm chặt, sai → `{ok:false,error:"invalid"}`):
| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `state` | – | `FocusSessionState` |
| `start` | `{ task?: string ≤400, minutes?: 1..600, taskId?: /^[\w.:@-]{1,64}$/, subject?: /^[a-z0-9_-]{1,32}$/ }` | `{ok:true,state}` hoặc `{ok:false,error:"disabled"\|"invalid-minutes"\|"no-runtime"\|"invalid"}` |
| `stop` | – | `{ok:true,state}` (ghi phần đã tập trung) |
| `setTask` | `task: string, taskId?: string\|null` | `{ok:true,state}` |
| `stats` | – | `FocusStats` |
| `setBlocked` | `string[] ≤ 64` | `{ok:true,apps}` (đã chuẩn hóa) |
Sự kiện: `focus:state` (`FocusSessionState`) mỗi lần đổi (gồm đổi tên việc, đổi danh sách chặn).

Main (không cần electron): `import { suppressFocusNotification, getFocusState } from "../focus/suppress"`.
Lõi: `import { isFocusing, shouldSuppressNotification, normalizeApp } from "../../core/focus-block"`.
Renderer: `<FocusPanel settings minutes suggestions={[{id,title}]} />`, `<FocusSettings vi settings onSettings={(next) => …} />` (`onSettings` nhận CẢ mảnh `FocusSettings` mới).

## Kiểm chứng
- ✅ `npx vitest run tests/focus tests/work/pomodoro-subject.test.ts tests/rails`: 14 file, 198 test xanh (tests/focus: 129 test; đồng hồ giả, fs trong RAM, và một ca ghi `focus.json` thật vào thư mục tạm).
- ✅ `npm run typecheck` xanh.
- ✅ Chạy thêm để chắc không hồi quy: `tests/work tests/ent tests/profiles tests/integrate tests/design-gates/{static-gates,i18n-parity}`: 35 file, 709 test xanh (3 bỏ qua có sẵn).
- ✅ Đo bằng test: idle không có timer nào (`vi.getTimerCount()`); sau khi ghi thống kê chỉ còn đúng 1 timer lưu gộp rồi về 0.
- ⚠️ CHƯA chạy app Electron thật (không có E2E/chụp màn hình): chưa kiểm cầu preload `window.island.focus`, hình dạng thật của FocusPanel/FocusSettings trên màn hình, độ tương phản theo từng giao diện, và chặn thông báo Windows thật. Vùng này chỉ kiểm bằng test đơn vị + `renderToStaticMarkup`.
- ⚠️ Tên ứng dụng của thông báo Windows là tên hiển thị (vd "Slack"), không phải tên tiến trình; khớp nhờ bỏ `.exe` và so chữ thường. Ứng dụng có tên hiển thị khác tên tiến trình (vd "Microsoft Teams" vs `ms-teams.exe`) cần người dùng nhập đúng cái nào khớp, hoặc người tích hợp truyền cả `[app, aumid]`.

## Giới hạn
- Khớp tên là so bằng đúng (sau chuẩn hóa), không khớp một phần (`teams` ≠ `ms-teams`), để khỏi chặn nhầm.
- Đồng hồ hệ thống bị lùi quá xa giữa phiên: mốc được đặt lại từ lúc đó (thời lượng không phình, nhưng đếm ngược làm lại từ đầu).
- Phút nhập ở FocusPanel là số nguyên 1–600; không có "thời lượng nghỉ" riêng (vẫn lấy `breakMinutes`).
- Không đọc danh sách tiến trình đang chạy để gợi ý ứng dụng chặn (không quét máy; người dùng tự gõ).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Chặn thông báo theo ứng dụng** (`src/main/modules/notifications.ts`, không thuộc vùng này). Chỗ module nhận một thông báo Windows mới (ngay trước khi `emit` lên island và trước khi đưa vào hộp thư/đếm "bỏ lỡ"):
   ```ts
   import { suppressFocusNotification } from "../focus/suppress";
   // e = thông báo vừa đọc (có app = tên hiển thị, aumid):
   if (suppressFocusNotification([e.app, e.aumid])) { /* nuốt: không hiện trên island, không đếm bỏ lỡ; tùy bạn có removeNotification khỏi Action Center không */ return; }
   ```
   `suppressFocusNotification` luôn trả `false` khi chưa đăng ký, không phải đang focus, hay `blockApps` rỗng. Chỉ nuốt thông báo, không đụng ứng dụng.
2. **Hồ sơ ngữ cảnh "Tập trung"**: `modules/profile.ts` dòng `focusSession: () => dataOf("pomodoro").mode === "focus"` vẫn đúng (dữ liệu Pomodoro giữ nguyên `mode`). Muốn dùng chỉ báo chính thức thì: `import { getFocusState } from "../focus/suppress"; import { isFocusing } from "../../core/focus-block"; focusSession: () => isFocusing(getFocusState())`. Không bắt buộc.
3. `features/focus.ts` đã đăng ký sẵn trong `features/index.ts`; không cần sửa. Cần `mods.pomodoroMod` có sẵn lúc đăng ký (đã đúng vì `initModules()` chạy trước `registerFeatures`).
4. **ToolsTab / dock**: đặt `<FocusPanel settings={features.focus} minutes={settings.focusMinutes} suggestions={…} />` (nhập từ `src/renderer/focus`). `suggestions` là mảng `{ id?: string; title: string }` do vùng tasks cấp (việc chưa xong); `id` được gửi làm `taskId` khi bắt đầu. Có thể thay thẻ `focus-hero` của `ToolsTab` hoặc đặt cạnh. Panel tự tải qua IPC `focus:*` và nghe `focus:state`, không cần `data.focus` trong snapshot (`data.pomodoro` đã có thêm `task/taskId/startedAt`).
5. **Cài đặt › Công cụ › Tập trung**: `<FocusSettings vi={lang === "vi"} settings={fragmentOf(settings, focusFragment)} onSettings={(next) => setFeature("focus", next)} />`.
6. `focus.css` được nạp tự động qua glob `styles/*.css` (island + Cài đặt). Cần Cài đặt cũng nạp `src/renderer/styles/*.css` (đã có `feature-styles.settings.ts`).
7. Dữ liệu `focus.json` nằm cạnh `config.json` trong `DATA_DIR`; trang "Dữ liệu của bạn" đã có `dataNotice` của mảnh cài đặt. Nếu có xuất/nhập cài đặt thì `focus.json` KHÔNG nằm trong đó (chỉ là thống kê cục bộ).
8. Hotkey: vùng này không thêm phím tắt nào.
