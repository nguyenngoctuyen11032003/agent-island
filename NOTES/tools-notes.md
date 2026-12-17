# tools-notes (M8, Prompt 12.3: Ghi chú và ghi nhanh)

Nhánh `feat/tools-notes`. Ghi chú là **file Markdown cục bộ**, không đồng bộ đám mây, không mạng, không thêm phụ thuộc npm.

## Đã làm

### Lõi thuần `src/core/note-*.ts`
- `note-name.ts`: tên file duy nhất và an toàn trên Windows (ký tự cấm, `CON/NUL/COM1…` kể cả `con.txt`, dấu chấm/khoảng trắng cuối, bỏ `# ^ [ ]` như Obsidian, độ dài theo ký tự Unicode và theo độ dài đường dẫn thư mục), mốc giờ địa phương `YYYY-MM-DD-HHMMSS-<tiêu đề>.md`, hậu tố `-2…-99`, `isSafeNoteFileName` (chống `..`, đường dẫn, đuôi lạ), `uniqueAmong`.
- `note-format.ts`: front matter YAML đơn giản (`created`, `tags`, `app`, `voice`) mà Obsidian đọc được; `parseNote`/`serializeNote` khứ hồi bền: ghi chú không có front matter giữ nguyên từng byte, khối `---` không giống YAML không bị coi là front matter, khóa lạ (kể cả nhiều dòng) được giữ khi ghi lại, BOM/CRLF; `extractTags` (`#thẻ` trong thân, bỏ tiêu đề `# …`, số thuần, code, URL), `titleOf`, `buildNote` (gộp chữ dán có sẵn front matter), `stripTags` (xuất không thẻ), `cleanAppName`/`appTag`.
- `note-search.ts`: tìm không phân biệt hoa/thường và dấu tiếng Việt, mọi từ phải khớp, `#thẻ` chỉ khớp thẻ, đoạn trích.

### Store `src/main/notes/store.ts` (không import electron)
- `save` (flag `wx`, không bao giờ đè; trùng tên thì `-2`, `-3`), `list` (mới → cũ theo `created`, đọc 64 KB đầu mỗi file, tìm kiếm đọc tới 256 KB/file, tối đa 3000 file quét, 300 file đọc, 32 MB mỗi lần; báo `truncated`), `get` (≤ 1 MB), `remove` (có `trashItem` thì vào thùng rác và lỗi thì báo lỗi chứ KHÔNG âm thầm xóa vĩnh viễn; không có thì cần `confirmed: true`), `exportNote` (sao chép y nguyên từng byte, hoặc "không thẻ"; không ghi đè, đổi tên `-2`…), `filePath`.
- Chỉ đụng file `.md/.markdown` nằm TRỰC TIẾP trong thư mục ghi chú; id = tên file trơn; từ chối `..`, đường dẫn, liên kết/junction (kiểm bằng `Dirent`/`lstat`); thư mục phải là đường dẫn tuyệt đối.

### Dịch vụ `src/main/notes/service.ts` (không import electron) + `foreground-app.ts`
- Xử lý các kênh `note:*`, ghi nhanh, thẻ ứng dụng, ghi âm, phím tắt. Mọi thứ ngoài (cửa sổ, shell, whisper, foreground, phím tắt) truyền vào để test bằng đồ giả.
- **Thẻ theo ứng dụng**: lấy HWND từ foreground tracker TRƯỚC khi mở ô nhập (chờ tối đa 250 ms), mở ô nhập ngay, rồi đọc TÊN tiến trình ở nền bằng PowerShell một lần (`foreground-app.ts`, không tiến trình nền, **không đọc tiêu đề cửa sổ**, bỏ chính Agent Island). Lúc lưu ghi nhanh dùng tên đó làm thẻ + `app:` (hết hạn sau 5 phút, dùng một lần). Tắt được bằng `autoTagApp` (tắt thì không hỏi cửa sổ nào).
- **Ghi âm**: `note:voiceStart` cấp phiên (từ chối nếu `voice` tắt, chưa có whisper, tính năng tắt; hạn tối đa 60 s), renderer mở mic và thu, `note:voiceStop` nhận WAV → `voiceMod.transcribe` (whisper.cpp cục bộ) → lưu ghi chú `voice: true`. Main KHÔNG tự thu âm. Dừng chắc chắn: nút Dừng, tự dừng khi ngừng nói, hết giờ (main phát `note:recording` off, renderer dừng và còn 8 s ân hạn để gửi bản thu), gọi dừng lần hai/khi chưa ghi trả `{ok:true, idle:true}`, hai lệnh dừng đồng thời chỉ nhận dạng một lần, cửa sổ đang thu bị đóng thì hủy phiên, tắt app thì `dispose()`. Chỉ có đúng một timer, và chỉ trong lúc đang ghi.
- **Phím tắt** `quickHotkey` (mặc định trống): `applyHotkey()` idempotent (tự đăng ký lại khi `unregisterAll()` đã gỡ, đổi/xóa phím thì gỡ phím cũ); `note:checkHotkey` báo `invalid | conflict-app | taken | ok | empty | unsupported` (kiểm `isValidAccelerator`, trùng phím khác của app kể cả `ui.focusHotkey`, thử `globalShortcut.register` rồi nhả).

### Feature `src/main/features/note.ts`
Nối cổng thật (`shell.trashItem/openPath/showItemInFolder`, `globalShortcut`, `mods.voiceMod`, foreground tracker, `app.before-quit`). Kênh cũ `notes:save` (ở ipc-core) **không bị đụng** và vẫn chạy.

### Renderer `src/renderer/notes/**` + `styles/notes.css`
`NotesPanel` (ô ghi nhanh Ctrl+Enter, nút Ghi âm/Dừng và lưu/Hủy, thanh đang ghi có chấm đỏ + đồng hồ + mức âm, tìm kiếm, danh sách xem trước/Mở/Hiện trong thư mục/Xuất nhanh/Xuất không thẻ/Xóa, mở thư mục), `NotesSettings` (`{ vi, settings, onSettings }`), `RecordingDot`, `useNoteRecording`, i18n tự chứa vi+en, nhãn a11y, CSS tiền tố `nte-` chỉ `var(--ai-*)`, chỉ animate `transform/opacity`, giảm chuyển động, forced-colors.

## Kết quả kiểm tra
- `npm run typecheck` ✅ xanh. `npx vitest run tests/notes tests/voice.test.ts` ✅ 6 file, 132 test (cộng `tests/design-gates tests/integrate tests/rails tests/calendar-ui/client.test.ts` xanh).
- Test dùng **thư mục tạm thật** (`tests/notes/store.test.ts`), đồng hồ giả cho timer (`service.test.ts`), SSR cho giao diện (`ui.test.ts`).
- ✅ **Chạy thật trong Electron 38** (hồ sơ cô lập `AGENT_ISLAND_HOME` + `--user-data-dir` tạm, CDP, thoát bằng kill; thư mục ghi chú trỏ vào thư mục tạm): `note:save/list/get/export/remove/voiceStart/voiceStop/checkHotkey/quick` qua `window.island.note`; file thật có front matter đúng; tìm bỏ dấu; chặn `..`; xuất lần hai đổi tên không ghi đè; **xóa vào thùng rác thật của Windows**; kênh cũ `notes:save` vẫn chạy; sai kiểu tham số bị chặn.
- ✅ **Ghi âm → ghi chú bằng whisper.cpp thật**: WAV 16 kHz giọng nói tổng hợp (Windows SAPI) → `voiceStop` → ghi chú `voice: true` tiêu đề "Remind me to call the dentist tomorrow at 9 o'clock." (≈5–7 s trên CPU, mô hình small; dùng hard link/junction tới `~/.agent-island/voice`, không sửa thư mục đó). WAV im lặng → không lưu ghi chú rác.
- ✅ **Phím tắt thật**: với `quickHotkey` đặt trong cấu hình, một tiến trình Electron khác KHÔNG đăng ký được cùng phím (app đã giữ), phím đối chứng thì được. `checkHotkey` báo `taken` đúng với phím đang bị tiến trình khác giữ (Ctrl+Alt+F10 trên máy này).
- ✅ **Tên ứng dụng thật**: `createAppNameReader` với cửa sổ Notepad thật cho `Notepad` (~0,5 s).
- ✅ **Giao diện thật** (harness tạm trong cửa sổ Electron có preload, đã xóa khỏi repo): gõ → Lưu, danh sách, tìm "doanh thu", mở dòng, Xuất nhanh (file xuất thật), Xóa → thùng rác, ô thư mục sai định dạng báo lỗi và không lưu; bấm Ghi âm mở mic thật, `note:recording` on, bấm Dừng thì tắt, không kẹt; chưa cài whisper thì báo lỗi rõ ràng.
- ⚠️ **Chưa thử**: nói thật vào micro (chỉ thử WAV tổng hợp và mic phòng im lặng); phím tắt `quickHotkey` mở ô nhập thật (chưa có Launcher chế độ ghi chú để nối `openQuickCapture`); luồng "thẻ ứng dụng" từ phím tắt thật qua foreground tracker (từng bước đã thử riêng: tracker M7, đọc tên Notepad, và logic thứ tự trong service bằng đồ giả); chấm đỏ vẽ trên island (do người tích hợp); chữ nhận dạng tiếng Việt (chỉ thử tiếng Anh vì máy không có giọng tổng hợp tiếng Việt).

## API
Kênh `note:*` (tham số `unknown`, kiểm chặt; mọi kênh chỉ nhận từ island, Cài đặt và `extraTrustedWindows`). Trả `{ ok: true, … }` hoặc `{ ok: false, code, message }`.

| Kênh | Tham số | Trả |
| --- | --- | --- |
| `list` | `{ query?, limit?, statusOnly? }` | `{ notes: (NoteMeta & { snippet? })[], truncated, recording: {on, startedAt} }` (`statusOnly` = không quét thư mục) |
| `get` | `id` | `{ meta: NoteMeta, body }` |
| `save` | `{ text, tags?: string[], quick?: boolean }` | `{ note: NoteMeta }` (`quick: true` = dùng thẻ ứng dụng đã lấy lúc bấm phím tắt) |
| `remove` | `id, { confirmed? }` | `{ trashed }`; không có thùng rác mà chưa `confirmed` → `code: "needs-confirm"` |
| `export` | `id, { tags?: boolean }` (mặc định có thẻ) | `{ file, path }`; chưa đặt thư mục xuất → `no-export-dir` |
| `quick` | không | `{ opened }`; chưa nối `openQuickCapture` → `unavailable` |
| `voiceStart` | không | `{ id, startedAt, maxMs, already? }` |
| `voiceStop` | `{ id?, wav? }` | `{ saved?, note?, empty?, cancelled?, idle? }` (không `wav` = hủy) |
| `open` | `{ id, reveal? }` hoặc `{ dir: true }` | `{}` |
| `checkHotkey` | accelerator | `{ ok, reason, message, accelerator }` |

Sự kiện: `note:recording` `{ on, startedAt }`, `note:changed` `{}` (sau mỗi lần lưu/xóa).
`NoteMeta.id === NoteMeta.file` = **tên file trơn** (không phải đường dẫn đầy đủ).
Từ main: `configureNote({ openQuickCapture, foreground?, extraTrustedWindows? })`, `applyNoteHotkey()`, `saveQuickNote(text)` (xuất từ `features/note.ts`); `notesDirOf(settings)` (xuất từ `modules/notes.ts`).

## Giới hạn
- Danh sách chỉ đọc 300 file mới nhất theo thời gian sửa; thẻ trong thân chỉ lấy ở 64 KB đầu mỗi file (256 KB khi tìm kiếm).
- Ghi chú sửa ở ngoài (Obsidian…) hiện đúng nội dung nhưng app không có chức năng sửa; chỉ tạo, xem, mở, xuất, xóa.
- Không có hộp chọn thư mục: ô thư mục nhận đường dẫn gõ tay (đường dẫn tuyệt đối).
- Tên ứng dụng cho thẻ là tên tiến trình (`Code`, `chrome`, `ApplicationFrameHost` với ứng dụng UWP).
- Kiểm tra "liên kết" dựa trên `lstat`; giữa lúc kiểm và lúc đọc vẫn có khe thời gian rất nhỏ (Windows không có `O_NOFOLLOW`). Thử tạo symlink file không có quyền trên máy này (EPERM) nên test liên kết dùng junction thư mục.
- Ghi âm tối đa 60 s mỗi lần; WAV nhận tối đa 8 MB.
- Sự cố khi thử: lệnh dọn Notepad của tôi (`taskkill /IM notepad.exe`) đóng luôn mọi cửa sổ Notepad đang mở của người dùng (Notepad Win11 tự khôi phục tab); và một lần chạy thử kênh cũ `notes:save` đã tạo một file thử vào `Documents/AgentIsland-Notes` thật, tôi đã xóa đúng file đó.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **`features/index.ts`, preload, `global.d.ts`**: đã có sẵn `note` (không cần sửa).
2. **Phím tắt** (`app/hotkeys.ts`): cuối `registerHotkeys()`, sau `applyFocusHotkey();` thêm
   ```ts
   import { applyNoteHotkey } from "../features/note";
   // …
   applyNoteHotkey();
   ```
   (feature cũng tự đăng ký lại sau mỗi lần lưu cài đặt, trễ 150 ms.)
3. **Ô ghi nhanh**: sau khi dựng Launcher chế độ ghi chú (tiền tố `n `), nối
   ```ts
   import { configureNote, saveQuickNote } from "./features/note";
   configureNote({ openQuickCapture: () => openLauncher({ prefill: "n " }) /* hàm của người tích hợp */, extraTrustedWindows: () => [launcherWin] });
   ```
   và khi Launcher chạy dòng `n <chữ>` thì gọi `await saveQuickNote(chữ)` (trả `{ ok, note }`; tự gắn thẻ ứng dụng nếu `autoTagApp`). Có thể dùng chung bộ dò foreground của feature input: `configureNote({ foreground: tracker })`.
4. **Thư mục thống nhất**: `ipc-core.ts` (`notes:save`) và `app/actions.ts` (hành động `note`) đang dùng `ctx.settings.notesDir`; nên đổi thành `notesDirOf(ctx.settings)` (từ `modules/notes.ts`) để chúng ghi cùng thư mục với cài đặt mới `features.notes.dir`. Không bắt buộc (kênh cũ vẫn chạy), nhưng nếu không đổi thì ghi chú từ lịch/trợ lý vào thư mục khác khi người dùng đã đặt thư mục mới.
5. **Trang Cài đặt "Công cụ"**: ghép
   ```tsx
   import { NotesSettings } from "./notes";
   <NotesSettings vi={vi} settings={fragmentOf(settings, notes)} onSettings={(p) => setFeature("notes", p)} />
   ```
   `onSettings` được phép trả Promise (lỗi sẽ hiện banner).
6. **Tab/Công cụ**: thay phần ghi chú trong `ToolsTab.tsx` bằng `<NotesPanel />` (từ `./notes`). Component tự gọi `window.island.note`; nghe `note:changed` để làm mới.
7. **Chấm đỏ trên island** khi ghi âm: trong component island,
   ```tsx
   import { RecordingDot, useNoteRecording, createNoteApi, makeTn } from "./notes";
   const rec = useNoteRecording(api);        // api = useMemo(createNoteApi, [])
   {rec.on && <RecordingDot t={makeTn(lang)} startedAt={rec.startedAt} now={Date.now()} />}
   ```
   Lớp `.nte-rec-dot` nằm trong `styles/notes.css` (tự nạp ở island vì `feature-styles.island.ts` nạp cả thư mục `styles/`). Hook chỉ hỏi trạng thái một lần khi gắn (`list { statusOnly: true }`, không quét thư mục) rồi nghe sự kiện.
8. **i18n**: `renderer/notes/i18n.ts` tự chứa, không cần đăng ký vào `i18n.ts` (component tra qua `makeTn`). Nếu muốn gộp: `import notes from "./notes/i18n"` thêm vào `NAMESPACES`.
9. **Cài đặt**: không đổi `m8-types.ts` hay mảnh `settings-fragments/notes.ts` (đủ trường). Ghi âm vẫn cần người dùng tải giọng nói ở Cài đặt › Giọng nói; thông báo lỗi đã chỉ đường.
10. **Kiểm tra cuối**: `tests/integrate/cross-check.test.ts` và `tests/design-gates` đã xanh với `notes.css`.
