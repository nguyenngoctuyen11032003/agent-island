# tools-launcher-ui (M8, Prompt 12.1: giao diện Launcher)

Vùng: `src/renderer/Launcher.tsx`, `src/renderer/launcher/**`, `src/renderer/launcher-main.tsx`, `src/renderer/launcher.css` (chỉ còn khung html/body), `src/renderer/styles/launcher.css` (lớp `lnc-*`), `tests/launcher-ui/**`.

## Đã làm
- **Launcher mới** chỉ nói chuyện qua hợp đồng `LauncherResponse` (`src/core/m8-types.ts`): một ô nhập; kết quả gộp theo nhóm có tiêu đề; tối đa 8 dòng; KHÔNG cuộn trong cuộn (`overflow: hidden`, không có `overflow: auto/scroll`); mũi tên lên/xuống vòng quanh; Enter = hành động chính; Ctrl+Enter (và Shift+Enter, thói quen cũ) = hành động phụ, chỉ chạy khi dòng có `altHint`; Esc xóa chữ trước, hết chữ mới đóng; Tab/Shift+Tab chuyển nhóm (chỉ khi có từ 2 nhóm và không ở màn bản nháp, còn lại Tab đi như thường); Ctrl+Home/End về đầu/cuối. Bộ gõ đang ghép chữ (IME) thì không xử lý phím nào.
- **Chip chế độ** khi gõ tiền tố (`>` lệnh, `=` tính, `t ` việc, `n ` ghi chú, `m ` tin nháp, `c ` sự kiện; chữ cái chỉ là tiền tố khi theo sau bằng khoảng trắng nên "chrome" vẫn là tìm kiếm). Chip lấy `res.mode` khi kết quả đúng của câu đang gõ, chưa về thì đoán theo tiền tố; có nút bỏ chế độ. Ô rỗng: dòng hướng dẫn 6 nút tiền tố (bấm là điền tiền tố vào ô).
- **Màn bản nháp** (`res.draft`): hiện các trường đã hiểu, ghi chú "chưa gửi/chưa tạo", nút "Xác nhận" rõ ràng + "Sửa câu gõ". Enter (kể cả Ctrl/Shift+Enter) KHÔNG chạy gì: chỉ chuyển focus tới nút Xác nhận. Chỉ nút Xác nhận gọi `run(id, {alt:false, confirm:true})`, và chỉ khi bản nháp đang hiện đúng là của câu đang gõ (đang gõ tiếp thì nút khóa). `run` thường không bao giờ chạy dòng nhóm `draft` khi thiếu `confirm`.
- **Trạng thái**: đang dựng chỉ mục (ghi chú + khung xương khi chưa có kết quả; tự hỏi lại sau 1,5 s CHỈ khi `indexing` và ô có chữ), ô trống, không kết quả, lỗi (nút Thử lại), `note` dưới ô nhập, thông báo sau khi chạy ở chân trang (lỗi: `role=alert`).
- **Hook** `useLauncher()` (`launcher/useLauncher.ts`) bọc bộ điều khiển thuần `launcher/controller.ts` (không React): mỗi lúc chỉ MỘT truy vấn bay, gõ nhanh giữ câu mới nhất gửi khi truy vấn đang bay về (không dội IPC mỗi phím), bỏ trả lời cũ theo `seq` và theo "đời" sau `reset`, Enter bấm lúc kết quả của câu đang gõ chưa về thì chờ rồi chạy dòng đầu của kết quả MỚI (không chạy nhầm dòng của câu cũ), không chạy đúp khi đang chạy. Không timer nào chạy khi rảnh (chỉ hẹn giờ "chậm" 180 ms khi đang chờ và hẹn hỏi lại khi chỉ mục đang dựng).
- **Lớp tương thích** (`launcher/bridge.ts`): nếu không có `window.island.lnc`, hoặc có nhưng main trả "No handler registered" (preload đã có namespace, backend chưa nối) thì rơi về `launcher:query/run/hide` và đổi `{items}` cũ thành `LauncherResponse` (ứng dụng/tệp/tính toán/hẹn giờ/agent/web). Lỗi thật của main thì ném ra, không giấu bằng kênh cũ.
- **Hiệu năng gõ**: dòng là `React.memo` với so sánh nông + `rowEqual`; trả lời mới được "chia sẻ cấu trúc" (`reuseResponse`) nên dòng giống hệt bản trước GIỮ NGUYÊN đối tượng; `ResultList` cũng memo; id option theo vị trí (`lnc-opt-N`), key theo `row.id`. Chỉ animate `transform`/`opacity` (vào khung, khung xương nhịp bậc); `contain: layout paint` cho dòng; theo `data-motion` + `prefers-reduced-motion`.
- **Truy cập**: ô nhập `role=combobox` + `aria-controls` + `aria-activedescendant` + `aria-expanded`; `role=listbox` > `role=group` (`aria-labelledby` trỏ tiêu đề nhóm) > `role=option`; vùng `role=status aria-live=polite` đọc số kết quả CHỈ khi kết quả của câu đang gõ về (không đọc từng phím), đọc cả "bản nháp, chưa gửi" và "nút Xác nhận đang được chọn"; vòng focus 2 px của `styles/a11y.css`; vùng bấm >= 44 px (`--ai-hit`) cho dòng, nút hướng dẫn, ô nhập, nút bỏ chế độ; `forced-colors`; không emoji/ký tự mũi tên làm icon (icon SVG của `icons.tsx`, đuôi tệp vẽ bằng chữ).
- **i18n** tự chứa `launcher/i18n.ts` (`defineNs`, vi + en, có test cùng khóa/biến), không cần đăng ký trong `i18n.ts`.
- **Cài đặt** `launcher/LauncherSettings.tsx` (xem mục YÊU CẦU): bật/tắt, chỉ mục tệp, thư mục cho phép (dán đường dẫn; kiểm đường dẫn Windows tuyệt đối, từ chối `..`, ký tự cấm, cả ổ đĩa; không trùng; tối đa 32 như mảnh cài đặt; ghi chú "không quét ổ đĩa nếu bạn chưa cho phép"), `scanDrives` kèm cảnh báo, công tắc 15 nguồn, frecency, "Xóa lịch sử" (bấm 2 lần, gọi `lnc:clearUsage`), "Dựng lại chỉ mục" (`lnc:reindex`), phím tắt bằng `HotkeyInput` (kiểm xung đột bằng `lnc:checkHotkey` TRƯỚC khi lưu).
- CSS tách đôi: `src/renderer/launcher.css` chỉ còn khung `html/body/#root` của cửa sổ (nạp ở `launcher-main.tsx`); toàn bộ `lnc-*` ở `styles/launcher.css` (file này cũng được glob nạp vào island/Cài đặt nên KHÔNG có quy tắc html/body, và `lnc` không xuất hiện ở CSS lõi để khỏi trùng lớp).
- Giữ nguyên `launcher-ui.ts` (dùng lại `resolveScheme`/`textScaleOf` cho sáng/tối, cỡ chữ) và `i18n/launcher.ts` để `tests/launcher-ui.test.ts` (của vùng tools-launcher theo mẫu tên) vẫn xanh; `Launcher.tsx` không còn dùng `launcherKey/launcherView/lt` nữa.

## Hợp đồng đã dùng (cần backend tools-launcher khớp)
| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `lnc:query` | `(q: string, seq: number)` | `LauncherResponse` (renderer làm sạch: cắt còn 8 dòng, bỏ dòng thiếu `id`/`title`, nhóm lạ thành `commands`; bỏ trả lời có `seq` nhỏ hơn bản đã áp dụng) |
| `lnc:run` | `(id: string, { alt: boolean, confirm: boolean })` | `LauncherRunResult`; `close = true` thì renderer gọi `lnc:hide` |
| `lnc:hide` | không | bất kỳ |
| `lnc:reindex`, `lnc:clearUsage` | không | bất kỳ (lỗi ném ra thì báo "không thực hiện được") |
| `lnc:checkHotkey` | `(accelerator: string)` | xung đột nếu `false`, `{ok:false}`, `{available:false}` hoặc `{conflict:true}`; còn lại là dùng được |
- Bản nháp: nút Xác nhận chạy `lnc:run(<id dòng đầu tiên nhóm "draft">, {alt:false, confirm:true})`; nếu trả lời không có dòng nào thì dùng id cố định `"draft"`. Backend cần chấp nhận cả hai.
- `LauncherRow.icon`: tên trong `icons.tsx` (grid, note, gear, chat, calendar, clip, check, timer, link, agent, compose, tools, history…) hoặc `ext:.pdf`; tên lạ rơi về icon của nhóm (`GROUP_ICON` trong `launcher/model.ts`). Chưa có icon "calc"/"mail" riêng (icons.tsx là file chung).
- `LauncherGroup.label` rỗng thì dùng nhãn dự phòng i18n theo `id`.
- Không có trường nào trong `m8-types.ts` hay mảnh cài đặt bị đổi.

## Kiểm chứng
- ✅ `npx vitest run tests/launcher-ui` (89 test gồm cả `tests/launcher-ui.test.ts` cũ): lõi thuần (chuẩn hóa, dùng lại đối tượng, phím, tiền tố, kênh cũ), bộ điều khiển với bridge giả + đồng hồ giả (gộp truy vấn khi gõ nhanh, bỏ trả lời cũ, reset, chờ/lỗi/chỉ mục, chạy, bản nháp phải xác nhận), cầu nối (kênh mới, rơi về kênh cũ khi thiếu handler), HTML dựng bằng `renderToStaticMarkup` (combobox/listbox/group/option, bản nháp, cài đặt), i18n vi/en, kiểm tĩnh CSS/mã nguồn.
- ✅ `npx vitest run tests/design-gates tests/a11y tests/integrate/cross-check.test.ts` xanh (baseline không phải đổi; ký tự mũi tên trong code cũ `↑ ↓ ↵` đã bị loại nên chỉ giảm).
- ✅ `npm run typecheck` xanh; `npx vite build` xanh (launcher chunk 29,6 kB).
- ✅ Dựng thử `dist/renderer/launcher.html` trong Edge headless với cầu nối giả `window.island` (không phải Electron thật): ô rỗng + hướng dẫn tiền tố, 8 dòng 4 nhóm kèm ghi chú chỉ mục, chip chế độ + màn bản nháp, giao diện sáng; phím Xuống, Xuống, Tab thật trên DOM đưa vùng chọn sang dòng đầu nhóm "Tệp" và chân trang hiện đúng `altHint`.
- ⚠️ "Đo số lần render dòng khi gõ" là đo gián tiếp: vitest ở repo không có DOM (không jsdom/react-test-renderer) nên test đếm số dòng mà `React.memo` (cùng hàm `rowPropsEqual` thật) sẽ vẽ lại: gõ 7 phím mà kết quả không đổi = 0 dòng, mũi tên = đúng 2 dòng, một dòng đổi = 1 dòng. Chưa đo bằng React Profiler/khung hình thật.
- ⚠️ Chưa thử trong cửa sổ Electron thật với backend M8 (backend chạy song song, không có trong worktree); chưa thử IME thật, chưa thử luồng Enter chuyển focus tới nút Xác nhận trong DOM thật (chỉ có test của `lncKey`/bộ điều khiển và HTML tĩnh); chưa đo 60 khung hình và < 150 ms mở (việc của người tích hợp).
- ⚠️ Màn hình Cài đặt (`LauncherSettings`) mới kiểm bằng HTML tĩnh + test mô hình thuần, chưa bấm thật trong trang Cài đặt.

## Giới hạn
- Chiều cao cửa sổ launcher hiện 440 px (`src/main/launcher.ts`, vùng tools-launcher). 8 dòng + tiêu đề nhóm + ô nhập + chân trang cao ~590 px (4 nhóm), tệ nhất ~690 px (8 nhóm mỗi nhóm 1 dòng). Vì không cuộn nên nội dung vượt cửa sổ sẽ bị cắt: xem yêu cầu số 1.
- Tab chuyển nhóm giữ focus trong ô nhập; Esc luôn thoát (không bẫy bàn phím vì Tab trở lại bình thường khi chỉ có một nhóm hoặc ở bản nháp).
- Nhãn trường bản nháp lạ (ngoài to/cc/subject/body/title/when/start/end/date/time/where/location/duration/attendees) hiện chính khóa viết hoa chữ đầu.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Chiều cao cửa sổ launcher** (`src/main/launcher.ts` dòng `width: 660, height: 440`): nâng lên 720 (cửa sổ trong suốt nên phần thừa không thấy; vị trí đang 20% chiều cao vùng làm việc, 216 + 720 vẫn lọt màn 1080p). Nếu không nâng, kết quả nhiều nhóm sẽ bị cắt ở đáy.
2. **Trang Cài đặt "Công cụ"**: ráp component (dùng đúng cách `Settings.tsx` đang cập nhật `launcherHotkey`):
```tsx
import { LauncherSettings } from "./launcher/LauncherSettings";
import { DEFAULT_LAUNCHER_SETTINGS, type LauncherSettings as LncSettings } from "../core/m8-types";
// s = snapshot.settings (hoặc settings đang sửa), set = hàm patch cấp cao của Settings.tsx, setFeature = hàm của SettingsTabProps
<LauncherSettings
  vi={vi}
  settings={{ ...DEFAULT_LAUNCHER_SETTINGS, ...(s.features?.lnc as Partial<LncSettings>) } as LncSettings}
  onSettings={(next) => void setFeature("lnc", next)}
  launcherHotkey={s.launcherHotkey}
  otherHotkeys={hotkeyOthers("launcherHotkey")}
  onTopSetting={(patch) => set(patch)} />
```
   `launcherHotkey`/`otherHotkeys`/`onTopSetting` là tùy chọn: bỏ đi thì ẩn dòng phím tắt. Nếu đã có dòng "Tìm nhanh (launcher)" ở trang Phím tắt thì chỉ cần giữ một chỗ để không trùng.
3. **Backend `lnc:*`** (tools-launcher): khớp bảng "Hợp đồng đã dùng" ở trên, đặc biệt: `lnc:query` nhận thêm `seq` và nên trả lại đúng `seq` đó (không bắt buộc), `lnc:run` nhận đối tượng `{alt, confirm}` ở tham số thứ hai, `lnc:checkHotkey` nhận chuỗi phím (accelerator) và KHÔNG đăng ký thật.
4. `launcher.html` không đổi; `launcher-main.tsx` đã nạp `styles/launcher.css`. Không cần đăng ký i18n.
5. (Dọn dẹp sau khi nối xong) `src/renderer/launcher-ui.ts` chỉ còn `resolveScheme`/`textScaleOf` được dùng và `src/renderer/i18n/launcher.ts` không còn được dùng bởi giao diện; hai file này (và phần tương ứng trong `tests/launcher-ui.test.ts`) có thể gộp/xóa, tôi không đụng vì thuộc vùng tests của tools-launcher.
