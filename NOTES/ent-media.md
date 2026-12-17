# M5 — Media nâng cao (agent "media")

Vùng: `src/main/modules/media.ts`, `src/main/modules/lyrics.ts`, `src/core/lyrics-lrc.ts`, `src/core/art-contrast.ts` (mới), `tests/media-pro/**`.
Hợp đồng dùng: `src/core/ent-types.ts` (MediaCap, MediaSessionBrief, MediaStateExt, WCAG_AA_*, LyricsSourceInfo) — không sửa.

## Đã làm

### 1. Nhiều phiên SMTC (`modules/media.ts`)
- Script PowerShell liệt kê mọi phiên (`GetSessions()`), tự chọn phiên chính theo thứ tự:
  ghim còn tồn tại > (nếu `auto`) phiên Playing bắt đầu gần nhất (hòa: phiên hệ thống, rồi phiên đứng trước) > phiên hệ thống (`GetCurrentSession`) > phiên đã phát gần nhất > phiên cuối danh sách.
  Ghim biến mất thì tự bỏ ghim (`pinned:false`).
- `caps` thật từ `GetPlaybackInfo().Controls`: script gửi bit thô (`MEDIA_CAP_BITS`), TS đổi sang `MediaCap[]` bằng `capsFromMask`.
  `toggle` bật khi phiên cho phép toggle, play hoặc pause (nút phát/dừng luôn có đường thực hiện; script dùng toggle, hoặc pause/play riêng). `like` KHÔNG BAO GIỜ có vì SMTC không có điều khiển này.
- Id phiên = FNV-1a 32 bit của `SourceAppUserModelId` (8 hex, `mediaSessionId`); hai phiên trùng ứng dụng thì phiên sau thêm đuôi `-1`, `-2`.
- `MediaState` giữ nguyên mọi trường cũ, thêm `id`, `caps`, `sessions`, `pinned` (`extends MediaStateExt`).
- Lệnh stdin: `toggle | next | prev | seek:<s> | select:<id> | select: | auto:1|0 | eco:1|0`. Lệnh điều khiển áp cho phiên chính hiện hành, chỉ qua API SMTC (không giả lập phím).
- Giữ nhịp 1,5 s / eco 4 s, chỉ in khi thay đổi, ảnh bìa chỉ đọc khi đổi bài (phiên chính), tự thoát khi stdin đóng.

Export:
```ts
createMedia(host): MediaModule   // MainModule & { command(c), seek(sec), select(id|null): boolean, sessions(): MediaSessionBrief[], setAuto(on: boolean): void }
pickPrimary<T extends PickableSession>(sessions: readonly T[], pinnedId?: string | null, auto = true): T | undefined
parseMediaLine(line: string, now = Date.now()): ParsedMedia   // {kind:"art"|"none"|"state"|"ignore"}; không ném lỗi
capsFromMask(mask: unknown): MediaCap[];  mediaSessionId(appUserModelId: string): string;  artKeyOf(rawApp, title, artist): string
MEDIA_CAP_BITS, MEDIA_SCRIPT, type MediaState, MediaSessionRaw, FullState, ParsedMedia
```
`select(id)` trả `false` khi id lạ (không có trong `sessions()`), sai dạng, hoặc script chưa chạy; `select(null)` bỏ ghim.

### 2. Tương phản và màu bìa (`core/art-contrast.ts`, thuần, không DOM)
```ts
relativeLuminance(c: string | RGB): number
contrastRatio(a, b): number                       // 1..21
ensureContrast(fg, bg, min = WCAG_AA_NORMAL): string      // chỉnh CHỮ tối thiểu (sáng/tối hơn, giữ sắc độ), trả hex
ensureContrastBg(fg, bg, min = WCAG_AA_NORMAL): string    // chỉnh NỀN, giữ chữ
dominantColor(rgbaPixels, w, h): string | null    // 5 bit/kênh, bỏ alpha<128, gần xám (s<0,18), quá tối/sáng; null = ảnh không có màu
artTheme(rgbaPixels, w, h): { accent, deep, glow, text }  // text/deep >= 4,5; accent/deep >= 3; glow là rgba(...,0.45)
hexToRgb, rgbToHex
```
`artTheme` có cả trường hợp ảnh xám/trong suốt/rỗng (dùng sắc xám xanh trung tính) và đã được quét ≥ 240 ảnh ngẫu nhiên có seed.

### 3. Lời bài hát
- `core/lyrics-lrc.ts`: `applyOffset(lines, ms)` (dương = lời hiện MUỘN hơn, âm = sớm hơn; ngược dấu thẻ `[offset:]` trong tệp LRC vốn đã được `parseLrc` áp sẵn), `clampOffset(ms)` (kẹp ±10000, rác → 0), `LYRICS_OFFSET_MIN/MAX`.
- `modules/lyrics.ts`:
  - `lyricsSources(enabled = true): LyricsSourceInfo[]`: đúng một nguồn LRCLIB; ô license nói rõ lời do người đóng góp, quyền thuộc chủ sở hữu bài hát, chỉ hiển thị cục bộ, "Không tự tải lời từ nguồn khác".
  - Dịch vụ thêm: `LyricsDeps.offsetFor?(trackKey)`, `sources()`, `trackKey(title, artist, dur)`, `sweep()`. Dọn cache quá hạn (`cacheDays` cho bản tìm thấy, 24 giờ cho bản trượt, tệp hỏng) tự chạy MỘT lần ở lần `get()` đầu sau khi khởi động; `size()` đã có.
  - `LyricsResult` thêm `expandedOnly: true` (trên mọi kết quả mang lời), `key` (cacheKey của bài, chỉ khi status "ok") và `offsetMs` (khi đã áp offset). Cache đĩa lưu bản gốc; offset áp sau cache nên đổi offset có hiệu lực ngay ở lần `get` kế tiếp.
  - Không thêm nguồn mới.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `features/media-extras.ts`: nối `MEDIA_CHANNELS_M5`:
   - `media:sessions` → `mods.mediaMod.sessions()`; `media:select` → `mods.mediaMod.select(id | null)` (đã tự kiểm tra id);
   - `media:lyricsOffset(trackKey, ms)` → ghi `EntSettings.media.lyricsOffsets[trackKey] = clampOffset(ms)` (xóa khóa khi 0), và truyền `offsetFor: (k) => settings.ent.media.lyricsOffsets[k] ?? 0` vào `createLyricsService`;
   - `media:lyricsSources` → `lyrics.sources()` (đã tính `enabled` theo module + đồng ý).
2. Khi khởi động và mỗi lần đổi cài đặt: `mediaMod.setAuto(settings.ent.media.autoPrimary)` (mặc định script là auto = true).
3. Giao diện lời: chỉ vẽ ở trạng thái bung nếu `result.expandedOnly`; lấy `result.key` làm khóa gọi `lyricsOffset`; nút +/- 0,5 s nên gửi `offsetMs + delta` (dương = muộn hơn). `lines` đã được áp offset sẵn, đừng áp lần hai.
4. Giao diện media: bản sao kiểu `MediaState` ở `src/renderer/MediaTab.tsx` (và `types/media.d.ts` nếu có) cần thêm trường tùy chọn `id`, `caps`, `sessions`, `pinned` (dùng `MediaStateExt`). Ẩn nút không có trong `caps`; thiếu `caps` = module cũ.
5. Tô island: trong renderer vẽ ảnh bìa vào canvas nhỏ (ví dụ 32×32), lấy `getImageData` rồi gọi `artTheme(data, 32, 32)` thay cho `analyse()` của `renderer/art.ts` (chữ ký `useArtColor` giữ nguyên, ánh xạ `accent/deep/glow`; dùng `text` cho chữ trên nền `deep`). `artTheme` không đụng DOM nên import được từ `src/core/art-contrast`.
6. `src/renderer/art.ts` hiện vẫn dùng bản cũ (hsl, chưa bảo đảm AA) cho tới khi nối bước 5.

## Kết quả chạy thật (Windows 11, máy dev)
- Không có trình phát nào: script in `{"none":true}`, thoát đúng khi đóng stdin.
- Tạo phiên SMTC THẬT bằng `Windows.Media.Playback.MediaPlayer` (tiến trình `powershell.exe`, âm lượng 0, tệp WAV im lặng, tự dựng): script thấy phiên, `mask=166` (pause + toggle + seek + repeat), id `16ac8166` trùng `mediaSessionId("powershell.exe")` của TS; hai phiên cùng AUMID được đánh id `16ac8166` và `16ac8166-1`; `select:<id>` → `pinned:true`, `select:` → `pinned:false`; `toggle` thật làm phiên chính chuyển Paused và phiên chính tự nhảy sang phiên còn đang phát; stdin đóng thì script thoát.
- Chưa thử với Spotify/Chrome/Edge thật (máy không có phiên của họ lúc chạy), nên `next`/`prev`/`seek` và đọc ảnh bìa trên trình phát thật chưa được kiểm lại sau khi đổi script (logic phần này giữ nguyên bản cũ).
- Test thật tự động: `MEDIA_REAL=1 npx vitest run tests/media-pro/real-smtc` (chỉ ĐỌC + ghim/bỏ ghim, không gửi lệnh phát/dừng; mặc định bỏ qua).

## Hạn chế đã biết
- Trình duyệt gộp nhiều tab thành một phiên SMTC (do Windows/trình duyệt), nên không liệt kê từng tab.
- Id đuôi `-n` (hai phiên trùng ứng dụng) phụ thuộc thứ tự Windows liệt kê, có thể đổi sau khi khởi động lại.
- `pos` của một số trình phát không tự tăng giữa các lần cập nhật timeline, script vẫn in lại khi lệch > 3 s so với dự đoán (hành vi cũ).
