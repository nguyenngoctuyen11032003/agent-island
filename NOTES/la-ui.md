# la-ui — giao diện Live Activity (M9, vùng `la-ui`, nhánh `feat/la-ui`)

Ký hiệu: ✅ đã chạy thật và thấy kết quả đúng · ⚠️ chưa chạy/giới hạn. Chỉ renderer; dùng kiểu trong `src/core/m9-types.ts` (không phụ thuộc mã la-core/la-server).

## Đã làm
1. **Tab "Live"** (`src/renderer/tabs/live.tsx` + `live/LivePanel.tsx`, `live/ActivityCard.tsx`): đọc `snap.data.liveactivity` (`LaTabData`) + sự kiện `window.island.la.on("activities")`. Mỗi loại một cách vẽ, văn bản thuần (React tự escape, không `dangerouslySetInnerHTML`): `progress` (thanh `role="progressbar"` + `aria-valuenow`; không xác định → không có `aria-valuenow`, hiệu ứng chạy chỉ `transform`, tắt khi giảm chuyển động), `timer` (`role="timer"`, đếm ngược tới `endsAt`), `status`, `list` (≤ 8 dòng `dl/dt/dd`), `alert` (tone = icon + chữ). Nguồn (`sourceName`) hiện nhỏ; tối đa 3 nút hành động (gọi `la:action`, kết quả đọc bằng `aria-live`); nút đóng (`la:dismiss`, có `aria-label`). Trạng thái: tắt, rỗng (có hướng dẫn), lỗi nghe cổng (từ `la:status.error`, có nút thử lại).
   - Đồng hồ 1 giây (`startTicker`) chỉ chạy khi: có timer/progress còn đếm ngược chưa tới mốc **và** tài liệu đang hiện. Không có → không timer nào. Tab chỉ được mount khi đang mở.
   - Báo cho trình đọc màn hình khi có **alert mới** (qua `useLiveRegion`, nếu gốc cửa sổ có `<LiveRegion>`; không có thì im lặng).
2. **Che riêng tư khi chia sẻ màn hình** (`live/model.ts`: `maskActivity`, `isMaskingContext`). `privacy: "private"` → title/subtitle/dòng danh sách thành `••••••`, bỏ icon SVG (giữ icon theo tên), nút hành động bị vô hiệu + nhãn che + `aria-label` "Nút ẩn khi chia sẻ màn hình"; có dải thông báo "Đang chia sẻ màn hình". Dữ liệu `privacy` lạ coi là `private` (nghiêng về che). **Tín hiệu**: island đã có `ProfileSnapshot.state.overlays` chứa `"private-share"` (main bật khi nhận ra chia sẻ/trình chiếu; đúng nguồn của `profileScreenShare()` và của `screenShare` trong hộp thư) → `snap.profile.state.overlays`; cộng với chế độ riêng tư thủ công `snap.settings.privacy`. Prop `sharing?: boolean` ghi đè.
3. **Viên thuốc** (`Pill.tsx`, chỉ phần vẽ): khi `arb.primary.summary.progress` là số hữu hạn → thanh mỏng `lva-pill-prog` (chỉ `transform: scaleX`, màu theo tone), `role="progressbar"` + `aria-valuenow/min/max`, nhãn nút thêm ", NN%". Vắng `progress` → markup y như cũ (có test).
4. **Cài đặt**: `live/LiveSettings.tsx` (`{ vi, settings: LaSettings, onSettings }`; bật cổng mặc định tắt + câu "chỉ nghe 127.0.0.1", cổng kiểm 1024–65535, đăng ký `island://` mặc định tắt, trạng thái `la:status` + nút làm mới; đọc status lúc mở và MỘT lần sau mỗi lần đổi bật/cổng, không poll). `live/PluginManager.tsx` (+ `PluginParts.tsx`): danh sách plugin (trạng thái, lần thấy cuối, số activity, quyền kèm nhãn "Nhạy cảm"), tạo plugin (mặc định KHÔNG quyền nào; mỗi quyền một hộp kiểm riêng, không "chọn tất cả"), **token hiện đúng một lần** (ô chỉ-đọc, nút sao chép, nói rõ không xem lại được, cảnh báo lịch sử clipboard), xoay token và thu hồi (xác nhận `alertdialog`, nói rõ không hoàn tác; Esc hủy; focus vào nút Hủy), bật/tắt, sửa quyền (bỏ `liveActivity.write` → cảnh báo trước và thông báo "hoạt động của plugin biến mất ngay" sau), nhập manifest (dán JSON → `la:manifestPreview` hiện tên/tác giả/phiên bản/quyền xin kèm nhạy cảm → duyệt → `la:pluginImport`; sửa chữ sau khi xem trước thì phải xem lại). `live/ConnectorList.tsx`: trạng thái connector (`la:connectors` + sự kiện) đủ 6 connector, lý do, số lần khởi động lại `n/3`, KHE `renderSettings?(id)`. `live/LiveSettingsPage.tsx`: gộp ba phần (tiện cho người tích hợp).
5. **bridge.ts**: mọi cuộc gọi qua đây; thiếu `window.island.la` → `{ ok:false, code:"no-bridge" }`, không ném. Lỗi IPC → `code:"failed"`, KHÔNG chép thông điệp thô (có thể kèm token). Trả lời được phân tích lại (kiểu/độ dài/danh sách trắng) trước khi dùng; renderer không bao giờ thấy `tokenHash`.
6. **i18n** tự chứa vi + en (`live/i18n.ts`, `defineNs`, 232 khóa).
7. **SVG icon từ plugin**: `parseSafeSvg` (model.ts) tự phân tích chuỗi đã lọc ở main thành cây chỉ gồm `svg g path circle ellipse rect line polyline polygon` với thuộc tính trong danh sách trắng (giá trị kiểm bằng regex), dựng bằng `createElement`, KHÔNG innerHTML. Màu quy về `currentColor`/`none`. Thẻ lạ, chú thích, thực thể, nhiều gốc, quá sâu (5)/nhiều nút (64)/quá 2048 byte → bỏ cả icon, hiện icon mặc định theo loại.

## Đã chạy thật
- ✅ `npx vitest run tests/la-ui`: 6 file, **101 test** đạt (mô hình thuần; bridge; render tĩnh mọi component và trạng thái; i18n; tĩnh: không `innerHTML`/px/hex/emoji, lớp `lva-` có quy tắc, chỉ animate transform/opacity; Pill).
- ✅ `npx vitest run tests/la-ui tests/design-gates tests/a11y tests/integrate tests/island-css tests/island-views tests/rails tests/power`: 33 file, **451 test** đạt.
- ✅ `npm run typecheck` (main + renderer) sạch.
- ✅ Đồng hồ giả: `startTicker` gọi ngay một lần rồi mỗi giây, `stop` dọn hết timer, không bật thì `vi.getTimerCount() === 0`.

## Chưa làm / giới hạn
- ⚠️ **Chưa chụp ảnh, chưa chạy trong app thật**: tab Live chưa được đăng ký, `data.liveactivity` chưa có trong snapshot, nên chưa dựng được cảnh hồi quy hình ảnh. Vì vậy **chưa nhìn bằng mắt** (đặc biệt vị trí thanh tiến độ ở đáy viên thuốc và giao diện hai chế độ sáng/tối).
- ⚠️ Không có jsdom trong repo: tương tác (bấm, bàn phím, focus, hiệu ứng `useEffect` như đăng ký sự kiện và đồng hồ) KHÔNG được chạy trong DOM. Đã kiểm phần thuần (logic trong `model.ts`, `startTicker`, bridge, markup tĩnh); dây nối hook ↔ logic chỉ được kiểm bằng đọc mã + typecheck.
- ⚠️ Che riêng tư dựa vào hồ sơ ngữ cảnh: khi module `profile` TẮT thì `snap.profile` vắng và `profileScreenShare()` cũng trả `false` — island hiện không có tín hiệu chia sẻ màn hình độc lập. Khi đó chỉ che nếu bật chế độ riêng tư thủ công, hoặc nếu người tích hợp truyền `sharing`. Nếu muốn an toàn hơn, truyền `sharing` từ một nguồn luôn có.
- SVG plugin: không hỗ trợ `defs`, gradient, `use`, `text`, `transform`, `style` (hiện icon mặc định). Màu luôn là màu chữ của island.
- Nút "sao chép token" dùng `navigator.clipboard`; module Clipboard của island có thể ghi token vào lịch sử (UI đã cảnh báo, chưa chặn được).
- `la:dismiss` chỉ nhận `activityId` (theo hợp đồng); nếu hai plugin trùng id, main cần xử lý. Renderer xóa cục bộ theo (nguồn, id).
- Thanh tiến độ viên thuốc dùng `Pill.tsx` + `live.css` (lớp `lva-pill-*`, `lva-has-prog`); không sửa `island.css`.

## API xuất ra (`src/renderer/live/index.ts`)
| Tên | Ghi chú |
| --- | --- |
| `LivePanel({ snap, now, sharing?, bridge? })` / `LivePanelView` | tab Live (container / phần vẽ thuần) |
| `ActivityCard`, `LiveIcon` | một activity / icon (tên hoặc SVG đã lọc) |
| `LiveSettings({ vi, settings: LaSettings, onSettings(next), bridge? })` | cổng + `island://` + trạng thái; `onSettings` luôn nhận bản ĐẦY ĐỦ |
| `PluginManager({ vi, bridge? })` | tạo/token một lần/xoay/thu hồi/bật tắt/sửa quyền/nhập manifest |
| `ConnectorList({ vi, renderSettings?(id: LaConnectorId), gateEnabled?, bridge? })` | trạng thái connector + KHE cài đặt từng tích hợp |
| `LiveSettingsPage({ vi, settings, onSettings, renderConnectorSettings?, bridge? })` | gộp ba phần trên |
| `createLaBridge(getRaw?)` | cầu an toàn; `BridgeResult<T>` |
| `maskActivity(a, sharing)`, `isMaskingContext(snap)`, `MASK`, `pillProgressPercent(summary)` | thuần |
| `liveDict`, `makeTl`, `useTl` | i18n |
Tab: `src/renderer/tabs/live.tsx` xuất `tabs: IslandTabDef[]` (id `live`, icon `live`, order 70, `tall`, `show` = cổng bật hoặc đang có activity, `badge` = số activity).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Đăng ký tab** — `src/renderer/tabs-registry.ts`:
   ```ts
   import { tabs as live } from "./tabs/live";
   export const ISLAND_TABS = buildTabs([...calendar, ...controls, ...notifications, ...inbox, ...study, ...today, ...quick, ...live]);
   ```
   và **snapshot**: main đặt `LaTabData` (`{ activities: LaActivityView[] }`) vào `snapshot.data.liveactivity`. (Chưa có khóa này thì tab tự hỏi `la:activities` một lần khi cổng bật.)
2. **Namespace i18n** (nhãn tab `live.title`) — `src/renderer/i18n.ts`:
   ```ts
   import { dict as live } from "./live/i18n";
   export const NAMESPACES = { …, quick, tools, live };
   ```
   và `tests/rails/i18n.test.ts`: thêm `"live"` vào `REQUIRED_NS`, sửa tên/ số trong test "có sẵn đủ 16 namespace" (thành 17). (Chuỗi trong component KHÔNG phụ thuộc bước này; chỉ nhãn dock cần. `tabs/live.tsx` ép kiểu khóa vì chưa đăng ký.)
3. **Trang Cài đặt**: thêm một mục "Live Activity", ví dụ
   ```tsx
   <LiveSettingsPage vi={vi} settings={{ ...DEFAULT_LA_SETTINGS, ...(snap.settings.features.la as Partial<LaSettings>) }}
     onSettings={(next) => void window.island.invoke("settings:set", { features: { la: next } })}
     renderConnectorSettings={(id) => /* <CiSettings/>, <ObsSettings/>… của la-int-*, hoặc null */ null} />
   ```
   (hoặc ráp riêng `LiveSettings`, `PluginManager`, `ConnectorList`). Mảnh cài đặt `la` đã có sẵn trong `settings-fragments`.
4. **Tín hiệu chia sẻ màn hình**: tự động từ `snap.profile.state.overlays` (`private-share`) và `snap.settings.privacy`. Cần module `profile` bật; nếu muốn luôn có, truyền `sharing` vào `LivePanel` (sửa `Component` trong `tabs/live.tsx` hoặc bọc lại).
5. **Hợp đồng IPC main phải đúng** (renderer đã phòng thủ nhưng sẽ hiện lỗi nếu sai): `la:pluginCreate` trả `{ plugin, token }`; `la:pluginRotate` trả `{ token }`; `la:manifestPreview` trả `LaResult<PluginManifest>` (lỗi có `error.message` an toàn); `la:action` trả `{ delivered }`; sự kiện `activities`/`plugins`/`connectors` mang MẢNG đầy đủ (không phải bản vá). Activity map sang `Activity.summary.progress` (0..1) cho viên thuốc là việc của la-core/la-server.
6. **Ảnh hồi quy**: sau khi nối, thêm cảnh tab Live (có progress, timer, alert, danh sách, trạng thái rỗng, bị che) và chụp viên thuốc có `progress`; chưa có ảnh nào từ vùng này.
