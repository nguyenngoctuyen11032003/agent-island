# tools-quick (M8, Prompt 12.5: Công cụ nhanh theo nhóm)

Nhánh `feat/tools-quick`. Ký hiệu: ✅ đã chạy thật và đạt · ⚠️ chạy một phần hoặc chưa chạy · ⬜ chưa làm.

## Đã làm

| Phần | File | Trạng thái |
| --- | --- | --- |
| Sổ đăng ký công cụ → nhóm, icon, khả dụng, hồ sơ onboarding → nhóm gợi ý | `src/core/quick-registry.ts` | ✅ test |
| Màu: hex/rgb/hsl, màu gần đây (≤ 10), bảng màu nhanh (tính từ HSL, không viết cứng màu) | `src/core/quick-color.ts` | ✅ test |
| Đồng hồ: tên IANA, giờ, chênh với máy, ban ngày/đêm, lệch ngày, thêm/xóa | `src/core/quick-clocks.ts` | ✅ test |
| Chụp màn hình: tên tệp, kiểm thư mục tuyệt đối, cắt vùng | `src/core/quick-shot.ts` | ✅ test |
| Kiểu dùng chung (QuickAction, QuickRunResult, CaptureOpts…, `QuickSettingsX`) | `src/core/quick-types.ts` | ✅ |
| Lõi main không import electron (`QuickDeps` + `createQuickService`) | `src/main/quick/service.ts`, `terminal.ts` | ✅ test (bản giả) |
| Phần chạm Electron (desktopCapturer, clipboard, spawn, hộp thoại, repo gần đây) | `src/main/quick/electron-deps.ts` | ✅ chụp thật · ⚠️ xem dưới |
| Feature `qt` (6 kênh) | `src/main/features/qt.ts` | ✅ chạy thật trong app cô lập |
| Mảnh cài đặt `quick` (+ `shotDir`, kiểm tên múi giờ) | `src/main/settings-fragments/quick.ts` | ✅ test |
| Renderer: `QuickPanel`, `ColorPicker`, `Clocks`, `UnitConverter`, `Screenshot`, `QuickSettings`, i18n vi+en, api | `src/renderer/quick/**` | ✅ test render tĩnh · ⚠️ chưa thấy trên island thật (chưa ghép) |
| CSS (`qkt-`, chỉ `var(--ai-*)`) | `src/renderer/styles/quick.css` | ✅ test quét CSS |
| Test | `tests/quick/*.test.ts` (97 test) | ✅ |

Kết quả kiểm: `npx vitest run tests/quick` 97/97; `npm run typecheck` xanh; `npx vitest run tests/design-gates tests/a11y tests/integrate/cross-check.test.ts` 151/151 (không sửa baseline); thêm `tests/cfg tests/onboarding tests/assistant-privacy.test.ts` 135/135 (kiểm mảnh cài đặt không làm hỏng xuất/nhập cấu hình).

## Bảng công cụ

| Công cụ | Nhóm | Icon | Cách chạy |
| --- | --- | --- | --- |
| `eyedropper` | creator | `palette` | thẻ mở rộng: nút chọn màu (EyeDropper), hex/rgb/hsl, màu gần đây, bảng màu |
| `screenshot` | creator, gamer | `camera` | thẻ mở rộng: nút chụp, thư mục lưu, ghi chú riêng tư |
| `clocks` | office | `history` | thẻ mở rộng: đồng hồ nhiều múi giờ, thêm/xóa |
| `units` | dev, office, student | `tools` | thẻ mở rộng: ô gõ phép đổi; phần tính do `QuickDeps.convert` |
| `terminal` | dev | `agent` | bấm là mở Windows Terminal ở repo gần nhất (hoặc thư mục người dùng) |
| `repo` | dev | `link` | thẻ mở rộng: chọn repo từ phiên agent rồi mở terminal |
| `today` | office | `calendar` | `{kind:"openTab", tab:"today"}` |
| `prep` | office | `check` | `{kind:"openTab", tab:"calendar"}` (chưa có tab "chuẩn bị họp" riêng) |
| `flashcards`, `due` | student | `note`, `bell` | `{kind:"openTab", tab:"study"}` |

- Nhóm `gamer` chỉ có `screenshot`; nhóm `media` chưa có công cụ nhanh riêng (hồ sơ Game, HUD, Media, lời bài hát đã là module có sẵn). `toolsForGroups(["media"])` trả `[]` và giao diện nói rõ điều này.
- **Gói 9 (Live Activity)**: "trạng thái build/CI" và "tiến độ render" KHÔNG làm, không giả. Có trong `QUICK_PLANNED` (`build`, `render`) với lý do `"Cần Live Activity API (Gói 9)"`. Không thêm vào `QUICK_TOOLS` (file chung); khi Gói 9 xong, thêm id vào `QUICK_TOOLS` và mục vào `QUICK_REGISTRY`. Chuỗi lý do đã có sẵn bản dịch (`reasonLive`).
- Khả dụng: `units` = không dùng được cho tới khi `QuickDeps.convert` được nối ("Chưa nối bộ đổi đơn vị"); `terminal`/`repo` chỉ trên Windows.

## API

### Kênh IPC `qt:` (`window.island.qt.invoke("<tên>")`)

Mọi tham số `unknown`, kiểm chặt. **Mọi lệnh đều từ chối khi công cụ chưa nằm trong `QuickSettings.enabled`** (mặc định rỗng), nên renderer không thể chụp màn hình khi người dùng chưa bật.

| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `list` | – | `QuickToolInfo[]` (mọi công cụ; `enabled` theo cài đặt; nhóm đã chọn xếp trước, không tự bật gì) |
| `run` | `id` (whitelist `QUICK_TOOLS`), `args?` | `{ok, action, message, code?}`. `action`: `none` · `ui` (mở thẻ) · `openTab {tab}` · `spawned {dir, shell}` · `pickRepo {repos}` · `dir {dir}` |
| `run` + `args` | `terminal {dir?}`; `repo {dir}` (chỉ nhận repo trong `recentRepos`); `screenshot {chooseDir:true}` (hộp thoại chọn thư mục) | như trên |
| `convert` | `q: string` (≤ 500) | `{ok, text?, error?}` |
| `clocks` | – | `{ok, clocks: ClockInfo[], invalid, localZone, now}` |
| `pickColor` | `hex?` | không có `hex`: `{ok, recent}`; có `hex`: ghi nhận, chép vào clipboard, trả `{ok, color:{hex,rgb,hsl}, recent, copied}` |
| `capture` | `{dir?, display?: "cursor"\|"primary", region?}` | `{ok, path?, width?, height?, code?, message}` |

Mã lỗi: `bad-id`, `disabled`, `unavailable`, `bad-args`, `no-dir`, `spawn-failed`, `cancelled`, `capture-failed`, `write-failed`.

### Hàm thuần (`src/core`)
`toolsForGroups(groups)`, `listTools(settings, env)`, `groupsForPresets(presetIds)`, `suggestToolsForPresets(presetIds)`, `applySuggestion(cur, presetIds)` (chỉ THÊM, không tắt thứ đang bật), `describeColor`, `pushRecent`, `quickPalette`, `canonicalZone`, `clocksFor`, `addZone/removeZone`, `shotFileName`, `validAbsDir`, `clampRegion`.

Ánh xạ hồ sơ onboarding → nhóm: `coder→dev`, `office→office`, `student→student`, `creative→creator`, `gamer→gamer`, `entertainment→media`. **Chỉ gợi ý**: `QuickSettings.enabled` là nguồn sự thật; mặc định rỗng.

### Renderer
- `QuickPanel({ settings, onSettings?, onOpenTab?, api? })`: lưới thẻ của công cụ đã bật; thân thẻ chỉ dựng khi mở và nạp bằng `React.lazy`. Không hẹn giờ/poll (đồng hồ chỉ có hẹn giờ theo phút khi thẻ Đồng hồ đang mở).
- `QuickSettings({ vi, settings, onSettings, api? })`: chọn nhóm, bật từng công cụ, nút "Bật các công cụ gợi ý" (người dùng tự bấm), múi giờ, thư mục chụp. `onSettings` nhận BẢN ĐẦY ĐỦ (`QuickSettingsX`).
- Mọi chuỗi trong `src/renderer/quick/i18n.ts` (`defineNs`, vi + en; `useTq`/`makeTq`; có `export default dict` nếu muốn đăng ký namespace `quick` vào `i18n.ts`).

## Đã chạy thật (app cô lập: `AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng CDP riêng, thoát bằng cách kill tiến trình của chính mình)

- ✅ Bản build từ worktree khởi động, cầu `window.island.qt` có, `qt:list` trả 10 công cụ đúng bật/tắt; `units` báo "Chưa nối bộ đổi đơn vị".
- ✅ `qt:clocks`: giờ đúng (so với `Intl`), chênh so với giờ máy (máy đang ở Asia/Bangkok), ban ngày/đêm; tên "Mars/Base" trong config bị mảnh cài đặt loại khi nạp.
- ✅ Từ chối: id lạ (`bad-id`), thư mục tương đối (`bad-args`).
- ✅ `qt:pickColor("#4080BF")`: trả `{hex, rgb, hsl}` đúng, `copied:true`, đọc lại clipboard thật bằng `Get-Clipboard` ra `#4080bf` (đã khôi phục clipboard của người dùng sau đó, chỉ khôi phục được phần chữ, mất bản HTML kèm theo).
- ✅ `qt:capture`: lưu PNG thật 1920x1080 (khớp 1536x864 DIP x 1,25), chữ ký PNG đúng, thư mục lưu theo `shotDir`; tên theo giờ. Đã xóa ảnh thử và thư mục tạm. Cắt ảnh quanh vùng đặt island: không thấy island trong ảnh (island được làm trong suốt 160 ms trong lúc chụp rồi trả lại; chưa có ảnh đối chứng khi không làm trong suốt nên chưa chứng minh được nó sẽ hiện nếu không có bước này).
- ✅ EyeDropper (Electron 38): `window.EyeDropper` có. **Phát hiện quan trọng:** trên cửa sổ island mặc định (`focusable:false`) `open()` bị hủy sau ~1 ms ("The user canceled the selection"). Sau `input:focusIsland` (chế độ tập trung vào island của M7) `open()` giữ trạng thái chờ. Cách xử lý đã làm trong `ColorPicker`: gọi `input:focusIsland` trước, `input:releaseFocus` sau (luôn, kể cả lỗi); hủy sớm hơn 300 ms được coi là lỗi focus và hiện gợi ý, hủy muộn hơn là người dùng bấm Esc (`runEyeDropper`, test bằng đồng hồ giả).
- ✅ `terminal` dự phòng PowerShell (cố ý bỏ `WindowsApps` khỏi PATH để không thấy `wt.exe`): mở cửa sổ PowerShell thật, `shell:"powershell"`; đã đóng tiến trình đó sau khi thử.

## Chưa chạy thật / giới hạn ⚠️

- ⚠️ **Chọn màu bằng bấm chuột chưa thấy kết quả thật.** `open()` ở trạng thái chờ khi island có focus (đã thấy), nhưng hai lần giả lập click bằng `mouse_event` đều không làm `open()` trả màu. Chưa rõ do Chromium bỏ qua sự kiện giả lập hay do vị trí. Đã dừng thử để khỏi bấm nhầm lên màn hình của người dùng. Cần người thật thử một lần: mở tab Công cụ → Chọn màu → bấm một điểm. Phần xử lý kết quả (`describeColor`, `qt:pickColor`, clipboard) đã chạy thật qua đường `pickColor`.
- ⚠️ `terminal` với `wt.exe`: kế hoạch (`wt.exe -d <dir>`) có test, phát hiện `wt.exe` bằng `where.exe` chạy thật nhưng KHÔNG mở thật Windows Terminal (sẽ chen vào cửa sổ Terminal đang dùng của người dùng).
- ⚠️ `repo` với danh sách thật: app cô lập không có phiên agent nên `pickRepo` trả rỗng ("Chưa có repo…"). Lọc/mở repo kiểm bằng bản giả. Nguồn dữ liệu thật là `store.all()` (cwd của phiên, mới nhất trước).
- ⚠️ `units`: chưa có phần tính (chờ nối `lnc-units`, xem dưới). Không có bộ đổi đơn vị thứ hai trong vùng này.
- ⚠️ Chụp màn hình chỉ có "toàn màn hình đang có con trỏ" (hoặc màn hình chính) trên giao diện. API `capture({region})` có cắt vùng (có test `clampRegion`, `image.crop` chưa chạy thật) nhưng KHÔNG có giao diện chọn vùng (không làm gọn được trong phạm vi này). Cửa sổ khác của app (Cài đặt) cũng được làm trong suốt khi chụp.
- ⚠️ Chưa thấy `QuickPanel`/`QuickSettings` trên island/Cài đặt thật vì chưa ghép (cần người tích hợp). Đã kiểm bằng render tĩnh (`renderToStaticMarkup`) và typecheck; chưa kiểm trực quan, chưa đo CPU khi mở nhiều thẻ.
- Không có timer/poll chạy khi không dùng: lõi main chỉ phản ứng khi renderer gọi; renderer chỉ có hẹn giờ phút trong thẻ Đồng hồ khi đang mở. Đã đọc code, chưa đo `%CPU` bằng công cụ.
- Chuỗi lỗi từ main (`message`) là tiếng Việt; renderer ánh xạ theo `code` sang vi/en nên bản tiếng Anh không lộ chuỗi Việt, trừ lý do không có `code` riêng.
- `quickPalette()` luôn 16 màu, không cho người dùng chỉnh.
- Màu hex chép vào clipboard đi qua `skipClipHistory` của module clipboard (nối sẵn trong `electron-deps.ts`); chỉ có tác dụng khi module clipboard bật. Không chép rgb/hsl (chép sẽ vào lịch sử).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`m8-types.ts`** (tùy chọn): thêm `shotDir: string` vào `QuickSettings` và `shotDir: ""` vào `DEFAULT_QUICK_SETTINGS`. Hiện mảnh `quick` dùng `QuickSettingsX` (= `QuickSettings & { shotDir }`) nên chạy được không cần sửa.
2. **Nối bộ đổi đơn vị**: trong nơi khởi tạo (sau khi `lnc-units` của tools-launcher có), gọi
   ```ts
   import { bindQuickDeps } from "./features/qt";
   bindQuickDeps({ convert: (q) => { const r = convertUnits(q); return r ? { ok: true, text: r.text } : null; } });
   ```
   Chữ ký: `convert(query: string): QuickConvertResult | null | Promise<…>`; `QuickConvertResult = { ok: boolean; text?: string; error?: string }`. Chưa nối thì `units` hiện "chưa dùng được".
3. **`QuickDeps.recentRepos`** đã nối sẵn với `store.all()` (mới nhất trước, tối đa 8). Muốn nguồn khác: `bindQuickDeps({ recentRepos })`.
4. **Tab Công cụ nhanh / ToolsTab** (`ToolsTab.tsx` không thuộc vùng của tôi): có hai cách.
   - Thêm tab đăng ký `src/renderer/tabs/quick.ts`:
     ```ts
     import { QuickPanel } from "../quick";
     export const tabs: IslandTabDef[] = [{
       id: "quick", icon: "tools", label: "quick.title", order: 60, tall: true,
       show: (s) => ((s.settings.features?.quick as { enabled?: string[] } | undefined)?.enabled?.length ?? 0) > 0,
       Component: ({ snap, setToast }) => <QuickPanel settings={{ enabled: [], groups: [], clocks: [], ...(snap.settings.features?.quick as object) }}
         onSettings={(p) => /* lưu bằng đường có sẵn của island, vd settings:set { features: { quick: p } } (chưa kiểm) */ undefined}
         onOpenTab={(tab) => /* mở tab: dùng cơ chế open-tab của island */ undefined} />,
     }];
     ```
     (đổi `.ts` thành `.tsx`; nhãn `quick.title` cần đăng ký namespace: `import quick from "./quick/i18n"` vào `NAMESPACES` của `i18n.ts`; hoặc dùng nhãn khác đã có). Đăng ký trong `tabs-registry.ts`.
   - Hoặc đặt `<QuickPanel/>` như một phần trong `ToolsTab`.
   - `onOpenTab(tab)` nhận id `today`, `calendar`, `study`. Tab `today` chỉ có khi module Lịch bật, tab `study` khi module Học tập bật: nếu tab không tồn tại thì island nên hiện thông báo thay vì không làm gì.
5. **Trang Cài đặt "Công cụ"**: `<QuickSettings vi={vi} settings={{ ...DEFAULT_QUICK_X, ...features.quick }} onSettings={(next) => setFeature("quick", next)} />`. CSS `styles/quick.css` tự nạp.
6. **Onboarding** (`features/onb.ts` hoặc nơi áp preset): sau khi người dùng chọn hồ sơ, gợi ý bằng `suggestToolsForPresets(ids)`; chỉ khi người dùng đồng ý mới ghi `applySuggestion(cur, ids)` vào `features.quick`. Không tự bật.
7. **Icon**: đủ, không thiếu. Dùng `palette`, `camera`, `history`, `tools`, `agent`, `link`, `calendar`, `check`, `note`, `bell` (đều có trong `icons.tsx`, có test kiểm). Mong muốn (không bắt buộc): icon riêng cho đồng hồ, chọn màu (ống hút), terminal, đổi đơn vị.
8. **Thêm id Gói 9** (`build`, `render`) vào `QUICK_TOOLS` + `QUICK_REGISTRY` khi Live Activity API xong.
9. Không có phím tắt toàn cục mới, không phụ thuộc npm mới, không mạng.

## Ghi chú về quá trình thử

Thư mục scratchpad của phiên dùng chung giữa các agent: file `e2e.mjs` của tôi bị agent khác ghi đè và tôi từng chạy nhầm file đó; ngoài ra một lần thử dùng cổng CDP 9347 đã kết nối nhầm vào app của agent khác (đang chạy với cổng đó) và gọi `Browser.close`. Sau đó tôi chuyển sang thư mục riêng `scratchpad/qt-a5f945`, cổng 53217 và chỉ thao tác khi URL trang chứa đúng worktree của mình. Agent launcher-bench (`agent-a2f7e4bb…`) và notes (`agent-aac8c841…`) có thể thấy app của họ bị đóng/chạy lại một lần.
