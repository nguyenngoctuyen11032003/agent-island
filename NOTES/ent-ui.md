# M5-ui — Giải trí (nhạc, âm thanh, game, xem phim, chip, học tập)

Vùng agent "ui" của gói M5. Hợp đồng: `src/core/ent-types.ts` (không sửa). Mọi chữ giao diện qua `t()` của namespace `ent` (vi + en); tên lớp CSS tiền tố `ent-`.

## Đã làm

| Hạng mục | File | Ghi chú |
|---|---|---|
| Thẻ nhạc nâng cấp | `src/renderer/MediaTab.tsx` (+ `ent/MediaParts.tsx`, `ent/media-model.ts`) | Giữ `MediaCard`, `Cover`, `MediaState` tương thích ngược (`MediaState extends MediaStateExt`). Ẩn nút ngoài `caps`; bộ chuyển phiên; màu theo bìa đạt AA; lệch lời ±0,5 s; "Nguồn lời". |
| Bộ trộn âm thanh | `ent/AudioMixer.tsx` | `AudioMixer` (có dữ liệu) và `AudioMixerView` (thuần). |
| HUD game, nhắc nghỉ, tóm tắt | `ent/GameHud.tsx` | `GameHud`, `BreakCards`, `PlayDigestLine`, `PlayDigest` (+ bản `*View` thuần). |
| Chế độ máy cầm tay, tay cầm | `ent/hooks.ts` + `styles/ent.css` | `useHandheld()`, `useGamepadNav()`. |
| Chip tải xuống/sao chép | `ent/ProgressChips.tsx` | `ProgressChips` (`variant="pill"|"full"`) và `ProgressChipsView`. |
| Tab Học tập | `ent/StudyTab.tsx`, `ent/StudyView.tsx` | Môn học, hạn nộp đếm ngược, thẻ ghi nhớ (hỏi, lật, chấm 1–4). |
| Chế độ xem phim | `ent/MovieEdge.tsx` | `MovieEdge`, `PauseSummaryCard`. |
| Cài đặt › Giải trí | `settings-tabs/ent.tsx` (+ `ent/EntSettingsView.tsx`) | id `ent`, nhãn `ent.page`. |
| i18n / CSS | `i18n/ent.ts`, `styles/ent.css` | CSS tự nạp qua `import.meta.glob("./styles/*.css")` (feature-styles.*.ts), không cần đăng ký. |
| Test | `tests/ent-ui/*` | contrast, models, render (SSR), i18n (kể cả dò chữ cứng), css, hooks. |

### Component export và props

- `MediaCard({ m: MediaState, now: number, ent?: { tint?, visualizer?, offsets?, sources? } })`. Không truyền `ent` thì thẻ tự đọc `features.ent.media` một lần qua `settings:get`.
- `AudioMixer({ expanded?: boolean = true, visible?: boolean, visualizer?: boolean })`. Tự gọi `audio:meter(true/false)` khi `visualizer && visible && expanded` (mount/unmount/ẩn cửa sổ/thu gọn). Thiếu `visualizer` thì đọc `EntSettings.media.visualizer`. Giảm chuyển động thì sóng tĩnh.
- `GameHud({ expanded?: boolean = true, enabled?: boolean })`. `enabled` mặc định = `EntSettings.game.hud`; không bật hoặc không bung thì không dựng và không gọi `game:hud`. Ẩn trường thiếu; có dòng nguồn và "FPS chưa hỗ trợ ở bản này".
- `BreakCards()` (tự lấy `game:state`; chỉ hiện khi không `inGame` và có `breaks`), `PlayDigestLine({ ms, name? })`, `PlayDigest()` (bản tự lấy `game:state`).
- `ProgressChips({ variant?: "pill" | "full" = "full", max? })`; không có chip thì không dựng gì. `ProgressChipsView({ chips, variant, max, onDismiss, onOpenDir })`.
- `StudyTab(props: IslandTabProps)`.
- `MovieEdge({ media?, hiddenCount?, onOpenInbox? })`: `hiddenCount` thiếu thì tự lấy `ProfileSnapshot.hiddenCount` từ `useProfile()`. `PauseSummaryCard({ enabled, paused, pausedMs, count, items?, onOpenInbox?, onDismiss? })`.
- Hook: `useHandheld(enabled?)`, `useGamepadNav({ enabled?, root?, onBack?, onMenu? })`, `useAudio/useGame/useChips/useStudy/useEntSettings`, `useMasterPeak`, `useAudioMeter`. Tất cả export từ `src/renderer/ent/index.ts`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **i18n** — `src/renderer/i18n.ts`: `import ent from "./i18n/ent";` và thêm `ent` vào `NAMESPACES`. Cần cho nhãn tab Cài đặt `ent.page`. Mọi nơi khác trong vùng M5-ui dùng `ent/i18n.ts` nên chạy được kể cả trước bước này.
2. **Cài đặt** — `src/renderer/settings-tabs/index.ts`: `import { tab as ent } from "./ent";` và thêm vào `SETTINGS_TABS` (trang mới id `ent`, mở được bằng `app:settings "#ent"`).
3. **Fragment "ent"** (main, `settings-fragments`): validate theo `EntSettings`. Lưu ý `mergeFeatures` gộp NÔNG theo namespace, nên trang Cài đặt luôn gửi CẢ nhóm (`media`, `audio`, `game`, `movie`, `chips`, `study`) trong `features.ent`. `media.lyricsOffsets` do main ghi qua `media:lyricsOffset`: fragment nên giữ bản của main và bỏ qua `lyricsOffsets` do trang Cài đặt gửi (tránh ghi đè bản mới hơn bằng bản cũ nếu trang Cài đặt đọc trước đó).
4. **Preload** — `src/main/preload.ts` `NAMESPACES` thêm `"audio"`, `"game"`, `"chips"`, `"study"`; `global.d.ts` `IslandNsName` thêm 4 tên đó (client `ent/client.ts` đang dùng `window.island[ns]` trực tiếp, không phụ thuộc `IslandNsName`). Sự kiện đẩy: `audio:changed`, `game:changed`, `game:gamepad`, `chips:changed`, `study:changed` (ns `.on("changed" | "gamepad")`). Kênh `media:select|sessions|lyricsOffset|lyricsSources` đi qua ns `media` có sẵn.
5. **Tab Học tập** — tạo `src/renderer/tabs/study.ts` (kiểu `tabs/today.ts`) rồi thêm `...study` vào `buildTabs([...])` trong `tabs-registry.ts`:
   ```ts
   import { StudyTab } from "../ent/StudyTab";
   import type { IslandTabDef } from "../tabs-registry";
   export const tabs: IslandTabDef[] = [{ id: "study", icon: "note", label: "ent.subjectsTitle", order: 31, tall: true, show: (s) => s.settings.modules.study === true, Component: StudyTab }];
   ```
   (Giả định cờ module là `modules.study`; đổi theo tên module thật. Nhãn dock có thể tạo khóa riêng nếu muốn chữ "Học tập".)
6. **Thẻ nhạc** — không cần đổi `Home.tsx` (đã `<MediaCard m now />`). main phải điền `caps`, `sessions`, `id`, `pinned` vào `host.dataOf("media")` (MediaStateExt). Tab Lời bài hát (`media-extras/LyricsPanel.tsx`, vùng agent khác) cần áp lệch lời: `lyricsOffsets[cacheKey(title, artist, dur)]` (khóa `cacheKey` của `core/lyrics-lrc`, KHÁC `trackKey` của lyrics-view); dấu dương = lời hiện TRỄ hơn, tức dòng có giờ `t` hiện tại `t + offsetMs`.
   - Thẻ chưa có nút Xáo trộn/Lặp/Thích dù `MediaCap` có: `media:cmd` chỉ định nghĩa `toggle|next|prev`; thêm lệnh vào main rồi nói lại với agent ui nếu muốn nút.
7. **Đổi sang bản core cho độ tương phản** — `src/core/art-contrast.ts` chưa có trên main khi làm. Đang dùng bản dự phòng `src/renderer/ent/contrast.ts` (`artTheme`, `ensureContrast`, `contrastRatio`, có test). Khi agent media đã push file core: sửa import trong `MediaTab.tsx` (`artTheme`) và giữ nguyên tên biến CSS `--ent-txt/--ent-sub/--ent-bar/--ent-track/--ent-on-bar`; xóa `ent/contrast.ts` và `tests/ent-ui/contrast.test.ts` (hoặc trỏ test sang bản core).
8. **Bộ trộn âm thanh** — gắn một chỗ: ví dụ trong `SystemTab.tsx` hoặc thẻ trên `Home.tsx` khi module audio bật: `<AudioMixer expanded />`. `expanded` phải là `false`/không dựng khi island thu gọn (để ngừng đo mức đỉnh).
9. **Game** (island bung):
   - `Home.tsx` (hồ sơ Game): `<GameHud expanded />` và `<BreakCards />` (tự ẩn khi đang chơi).
   - Thẻ sau game (AftercareCards, M4): thêm `<PlayDigest />` hoặc `<PlayDigestLine ms={…} name={…} />`.
   - Gốc cửa sổ island (`App.tsx`): gọi MỘT lần `useHandheld()` và `useGamepadNav({ onBack: collapseIsland })`. `useHandheld` gắn class `ent-handheld` lên `<html>` (CSS `html.ent-handheld …` làm nút ≥ 44px, focus ring 3px hiện cả khi focus bằng tay cầm). `useGamepadNav` chỉ đăng ký khi `EntSettings.game.gamepad`; main nên chỉ phát `game:gamepad` khi island đang bung.
10. **Chip tiến độ** — viên thuốc (`Pill.tsx`): `<ProgressChips variant="pill" />`; trang chủ (`Home.tsx`): `<ProgressChips variant="full" />`. Game exclusive fullscreen không vẽ được chip: dùng âm báo (đã ghi chú trong Cài đặt).
11. **Xem phim** — khi `ProfileSnapshot.primary.id === "movie"` (display `edge-reveal`): chạm mép trên hiện `<MovieEdge media={media} />` (hoặc truyền `hiddenCount` nếu đã có `snap`). `PauseSummaryCard` cần `paused` và `pausedMs` do người tích hợp tính (ví dụ `now - media.at` khi `media.status === "Paused"`, vì `at` là lúc đổi trạng thái; nếu main không cập nhật `at` khi dừng thì dùng mốc riêng), `enabled = EntSettings.movie.summaryOnPause`, `count = hiddenCount`, `items` tùy chọn (vài tin tiêu biểu, đã lọc riêng tư).
12. **Phím** — tab Học tập dùng phím Cách/Enter/1–4/Esc CHỈ khi khung ôn thẻ đang được focus (không bắt phím toàn cục). Nếu `Expanded.tsx` có phím tắt số để đổi tab thì phải bỏ qua khi `event.target` nằm trong `.ent-rv`.

## Quyết định thiết kế và giới hạn

- Thiếu cầu IPC (preload chưa có ns) → các hook trả `status: "error"`, giao diện hiện lỗi có "Thử lại"; không ném lỗi ra ngoài.
- Nút trong thẻ nhạc theo `caps`: có `caps` thì "phát/dừng" hiện khi có `toggle` hoặc lệnh đúng trạng thái (`pause` khi đang phát, `play` khi dừng); thanh tua kéo được và ±10 s cần `seek`, thiếu `seek` thì thanh chỉ đọc (`role="progressbar"`).
- Độ tương phản: chữ chính/phụ ≥ 4,5 và thanh ≥ 3 trên nền sáng nhất trong {màu bìa tối, nền thẻ}; chữ trên chip đang chọn chọn trắng/đen đạt ≥ 4,5.
- Visualizer: một giá trị đỉnh duy nhất (`master.peak`) nhân hình dạng 5 thanh cố định; không có hoạt ảnh tự chạy, chỉ chuyển `transform` 80 ms; tắt khi giảm chuyển động.
- Hàng ứng dụng trong bộ trộn: chỉ hiện ứng dụng đang phát, vừa phát chưa quá 90 giây, hoặc đang tắt tiếng (để bật lại được). Ứng dụng chưa từng phát từ lúc mở giao diện thì ẩn.
- HUD: nhiệt độ ≤ 0 coi là không đọc được và bị ẩn; CPU/GPU/RAM/VRAM 0% vẫn là số hợp lệ. Nguồn số chỉ nêu cho số đang hiện.
- Thanh tiến trình bất định của chip là sọc tĩnh, không hoạt ảnh lặp (CSS không có `@keyframes`, test chặn).
- Cảnh báo thiết kế (Impeccable): không có cảnh báo CSS nào tại thời điểm chạy test; CSS không dùng chữ gradient, kính mờ, viền trái dày, `transition: all`, hoạt ảnh vô hạn (có test).

## Chưa thử trong Electron

Toàn bộ kiểm tra là: kiểu (tsc), dựng tĩnh bằng react-dom/server, test thuần, chạy hook với `useEffect` giả, build Vite. CHƯA thử trong Electron thật: kéo thanh âm lượng, bấm chuyển phiên, phím 1–4 trong tab Học tập, di chuyển focus bằng `game:gamepad`, đo mức đỉnh qua IPC thật, hiển thị chip trên viên thuốc. Các kênh `audio:*`, `game:*`, `chips:*`, `study:*` còn chờ người tích hợp nối preload và main.
