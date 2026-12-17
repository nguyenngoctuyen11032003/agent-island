# Vị trí island, nhiều màn hình, DPI (M7, nhánh `feat/ui-place`)

Prompt mục 11.5 (Nhiều màn hình và DPI; Vị trí tuỳ biến) và gói 1 mục 5.5. Vùng: `src/core/placement.ts`, `src/main/placement/**`, `src/main/features/place.ts`, `src/renderer/placement/**`, `tests/placement/**`.

## Đã làm

| Phần | File | Trạng thái |
| --- | --- | --- |
| Lõi thuần: chọn màn hình, căn, offset, né notch, làm tròn điểm vật lý, vùng nóng | `src/core/placement.ts` | ✅ test thuộc tính 300 bố cục ngẫu nhiên (hạt giống cố định), 27 test |
| Controller: lắng nghe `display-added/removed/metrics-changed` (debounce 150 ms), một lần `setBounds` | `src/main/placement/controller.ts` | ✅ test bằng `screen`/cửa sổ giả (21 test cả main) |
| `placeIsland(win, settings)`, `createIslandPlacement(...)`, `bindPlacement` | `src/main/placement/index.ts` (import electron) | ⚠️ chỉ typecheck; chưa chạy trong app thật |
| Kiểm tham số IPC chặt | `src/main/placement/service.ts` | ✅ |
| Feature `place:displays/preview/apply` | `src/main/features/place.ts` | ✅ đăng ký đúng 3 kênh (test với electron giả); ⚠️ chưa nối vào `features/index.ts`/preload nên chưa chạy thật |
| Giao diện Cài đặt (`Toggle`/`Slider`/`Card`, select màn hình, căn lề, offset, né notch, xem trước SVG) | `src/renderer/placement/*` | ✅ render tĩnh + test mô hình/API; ⚠️ chưa xem bằng mắt trong cửa sổ Cài đặt thật |
| i18n vi + en | `src/renderer/placement/i18n.ts` | ✅ test cùng bộ khóa |
| "Đẩy cửa sổ xuống" (AppBar) | không làm | ❌ xem mục dưới |

`npx vitest run tests/placement`: 69 test xanh. `npm run typecheck`: sạch. Cũng chạy `tests/integrate/cross-check.test.ts` và `tests/rails/ownership.test.ts`: xanh.

## Hành vi (lõi)

- Mọi tọa độ là DIP như `screen.getAllDisplays()`. `computePlacement({displays, choice, cursor, prefs, window?, hotZone?, islandWidth?})` trả `{displayId, fellBack, bounds, hotZone, contentAlign, notchDrop, devicePx, scaleFactor}`; `null` chỉ khi không có màn hình nào.
- Chọn màn hình: `"primary"` (cờ primary, nếu không có thì màn chứa (0,0), rồi phần tử đầu) · `"cursor"` (màn chứa con trỏ, ngoài mọi màn thì màn gần nhất, hòa thì màn chính rồi id nhỏ, nên không phụ thuộc thứ tự danh sách) · id cố định (bị rút thì về màn chính và `fellBack: true`).
- Cửa sổ KHÔNG bao giờ tràn sang màn khác (tràn qua màn khác DPI làm Windows co giãn cửa sổ). Căn trái/phải: cửa sổ sát mép (lề 8 DIP) + `contentAlign: "start"|"end"` để renderer biết island nằm ở đầu/cuối cửa sổ (xem YÊU CẦU 5). `offsetX` ±600, `offsetY` 0..200, bị kẹp.
- Làm tròn theo điểm vật lý, trong tọa độ cục bộ của từng màn hình (đúng với màn đặt bên trái/trên có tọa độ âm và màn mix DPI): ở 125% mọi giá trị là bội của 4 DIP, 150% bội của 2, 175% bội của 4, 250% bội của 2. Test kiểm `x*scale`, `y*scale`, `w*scale`, `h*scale` đều nguyên cho 100/125/150/175/200/250/300%. Tỷ lệ lẻ (vd 110%) không có bội nhỏ thì làm tròn thường.
- Né notch/webcam: hạ thêm `NOTCH_DROP = 28` DIP khi bật VÀ màn hình `internal` VÀ căn giữa (webcam chỉ ở màn tích hợp, giữa). Nếu vùng làm việc đã chừa >30 DIP phía trên (notch/menu bar kiểu Mac) thì không hạ thêm (đã có `layoutFor` ở window.ts). Cộng dồn với `offsetY`.
- Chiều cao cửa sổ giữ đúng công thức `positionWindow` cũ: tới đáy vùng làm việc trừ 16, trong [500, 820]; hằng số cỡ khớp `window.ts` (có test tĩnh đọc `WIN_TALL_W/WIN_TALL_H/WIN_H`).
- Vùng nóng: `{x,y,width,height}` DIP, sát mép trên màn hình (`y = bounds.y`), tâm theo vị trí island (căn trái/phải thì theo thân island 360 DIP), kẹp trong màn hình; rộng 40..màn hình, cao 1..40.

## API main

```ts
import { placeIsland, createIslandPlacement, bindPlacement } from "./placement";
placeIsland(win, settings)            // thay positionWindow(win, settings): một setBounds (bỏ qua nếu bounds không đổi)
const placement = createIslandPlacement({ getWindow: () => ctx.island, getSettings: () => ctx.settings, onPlaced, onDisplays });
placement.start() / stop() / refresh() / schedule() / applyOverride(cfg) / preview(cfg) / displays() / last()
```

- Cấu hình đọc từ `Settings.display` (đã có) + `Settings.features.ui.placement` và `.hotzone` (mảnh `ui` do người tích hợp đăng ký; chưa có thì dùng mặc định).
- Sau `setBounds`, nếu Windows đã co giãn cửa sổ khi chuyển màn khác tỷ lệ DPI (cỡ lệch >1 DIP), sửa đúng thêm MỘT lần (không vòng lặp). ⚠️ Hành vi co giãn này mô phỏng bằng test; chưa đo trên máy 2 màn khác DPI thật.
- Sự kiện màn hình chỉ lên lịch một lần áp sau 150 ms; không có timer nhàn rỗi, không áp theo khung hình.

## Kênh IPC `place:*`

- `displays()` → `DisplayInfo[]` (nhãn rỗng thì `#id`).
- `preview(placement, display?)` → `{ ok: true, placement, display, result }` (không đụng cửa sổ) hoặc `{ ok: false, error: "bad-args" | "bad-display" }`.
- `apply(placement, display?)` → như trên kèm `applied` (áp trực tiếp, CHƯA lưu; lưu do renderer qua `setFeature("ui", { placement })` và `setSettings({ display })`).
- Kiểm chặt: `placement` phải là object thuần; khóa lạ, kiểu sai (chuỗi thay số, NaN, Infinity), `align` ngoài `center|left|right` → từ chối. Số ngoài miền → kẹp. Thiếu trường → giữ giá trị đang lưu. `display`: `"primary" | "cursor" | số nguyên >= 0`.
- Sự kiện `place:displays` (DisplayInfo[]) khi cắm/rút/đổi DPI.

## "Đẩy cửa sổ xuống" (AppBar): ❌ không làm, đã khảo sát

Repo chưa có gì (`grep AppBar|SHAppBarMessage` chỉ trúng `NOTES/improvement-plan.md`, nơi đã ghi là chưa làm). Trong ràng buộc "Electron/Node thuần, không native addon, không PowerShell thường trú":

- `electron.d.ts` (Electron 38) không có API AppBar nào; Node không có FFI sẵn, nên không gọi được `SHAppBarMessage` (shell32) từ JS.
- AppBar gắn với HWND và vòng đời của tiến trình đăng ký. PowerShell chạy một lần (Add-Type P/Invoke) đăng ký xong là thoát, thì AppBar biến mất. Giữ nó sống cần PowerShell thường trú hoặc một helper native: đều bị loại theo luật chung 3 và yêu cầu của nhiệm vụ.
- Cách thay thế "đổi vùng làm việc bằng `SystemParametersInfo(SPI_SETWORKAREA)` rồi khôi phục" làm đổi vùng làm việc TOÀN HỆ THỐNG (mọi cửa sổ phóng to dịch theo), tồn tại sau khi app chết nếu crash giữa chừng, và Explorer/đổi màn hình có thể tự đặt lại. Quá rủi ro, không làm.
- Việc khả thi để làm sau, ngoài vùng này: helper native nhỏ (Rust/C#) đăng ký AppBar, hoặc `koffi`/addon (thêm phụ thuộc: cần duyệt giấy phép). Cho đến lúc đó: `pushWindows` giữ `false`; giao diện có công tắc KHÓA, ghi "Chưa khả dụng". Người dùng cần tránh che nội dung thì dùng `offsetY` (hạ thấp) hoặc căn trái/phải.

## Giới hạn / chưa thử (⚠️)

- ⚠️ Chưa thử với nhiều màn hình thật, màn khác DPI thật, cắm/rút nóng thật, đổi DPI khi đang chạy. Mọi thứ chạy bằng `screen` giả và bố cục ngẫu nhiên.
- ⚠️ `Display.internal` do Electron báo; chưa kiểm trên laptop thật (nếu báo sai thì "Né webcam/notch" không hạ). Sau này có thể thêm tùy chọn "luôn hạ".
- ⚠️ Chưa có chụp ảnh giao diện (gate hình ảnh thuộc `ui-gates`).
- Thanh trượt "Hạ thấp" dịch cả cửa sổ island (trong suốt) xuống, hot zone vẫn ở mép trên màn hình.
- `contentAlign` mới là dữ liệu: island.css/Pill chưa căn theo nó (xem YÊU CẦU 5). Trước khi nối, căn trái/phải sẽ dời cửa sổ sát mép nhưng island vẫn nằm giữa cửa sổ 660 DIP (lệch tối đa ~150 DIP so với mép).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/features/index.ts`: thêm
   ```ts
   import * as place from "./place";
   { id: "place", prefixes: ["place:"], register: place.register }, // M7
   ```
2. `src/main/preload.ts`: thêm `"place"` vào `NAMESPACES` (test `tests/rails/ipc-registry.test.ts` kiểm). `global.d.ts`: thêm `place` vào `IslandNsName` nếu muốn dùng `api("place")`; component hiện gọi trực tiếp `window.island.place`.
3. `src/main/index.ts`: thay `reposition`/`positionWindow` bằng controller (không sửa `window.ts`; `positionWindow` có thể giữ làm dự phòng):
   ```ts
   import { bindPlacement, createIslandPlacement } from "./placement";
   import { publishDisplays } from "./features/place";
   // sau khi tạo ctx.island:
   ctx.placement = createIslandPlacement({
     getWindow: () => (alive(ctx.island) ? ctx.island : null),
     getSettings: () => ctx.settings,
     onPlaced: () => ctx.fullscreenWatch?.refresh(),
     onDisplays: publishDisplays,
   });
   bindPlacement(ctx.placement);
   ctx.placement.refresh();   // thay positionWindow(ctx.island, ctx.settings) lúc khởi động
   ctx.placement.start();     // thay 3 dòng screen.on(...)
   // before-quit: ctx.placement?.stop();
   ```
   Mọi chỗ khác gọi `positionWindow(ctx.island, ctx.settings)` (hiện island, đổi cài đặt) đổi thành `ctx.placement?.refresh()` hoặc `placeIsland(ctx.island, ctx.settings)`. Khi cài đặt `display`/`ui` được lưu, feature `place` đã tự `schedule()` qua `onSettings`.
4. Mảnh cài đặt `ui` (`src/main/settings-fragments/ui.ts`, thuộc người tích hợp/ui-settings): trường `placement` và `hotzone` theo `UiSettings` trong `m7-types.ts`. Có thể dùng lại `normalizePrefs` từ `core/placement.ts` để validate `placement`: `{ align, offsetX, offsetY, avoidNotch, pushWindows }` (`pushWindows` giữ `false`).
5. Căn nội dung island theo `contentAlign` (thuộc ui-island): feature có thể gửi kèm `PlaceResult` qua `onPlaced` (ví dụ `safeSend(ctx.island, "place:layout", { align: r.contentAlign })`), renderer đặt `justify-content: flex-start|center|flex-end` cho khung island. Nếu chưa làm, đừng bật căn trái/phải trong UI mặc định.
6. Cài đặt: đặt `<PlacementSettings placement={ui.placement} display={settings.display} onPlacement={(placement) => setFeature("ui", { placement })} onDisplay={(display) => setSettings({ display })} />` vào Cài đặt › Giao diện. Nạp CSS: thêm `src/renderer/placement/placement.css` vào luồng CSS cài đặt (ví dụ copy/import trong `feature-styles.settings.ts` hoặc `settings-main.tsx`; glob hiện tại chỉ quét `src/renderer/styles/*.css`).
7. i18n: component dùng `LangContext` + `placement/i18n.ts` (tự đủ vi/en). Nếu muốn gộp vào i18n chung thì chuyển `dict` thành `defineNs` — không bắt buộc.
8. Hot zone (`PlaceResult.hotZone`) hiện chưa ai dùng: ui-input/ui-island có thể đọc qua `placement.last()` để đặt vùng mở bằng chuột ở mép trên theo đúng màn hình.
