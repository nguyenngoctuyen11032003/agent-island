# tools-clip — Lịch sử clipboard (M8, Prompt 12.4 / 12.6)

Nhánh `feat/tools-clip`. Ký hiệu: ✅ đã chạy thật và thấy kết quả đúng · ⚠️ chưa/không thể chạy thật (có lý do).

## Đã làm

| Lớp | File | Nội dung |
| --- | --- | --- |
| Lõi thuần (`src/core`) | `clip-detect.ts` | Nhận diện giống **mật khẩu** (token liền 8–64 ký tự, ≥ 3 loại ký tự, entropy ≥ 2,5, trừ URL/email/đường dẫn/UUID/ngày giờ/số/semver/định danh/mã sản phẩm), **OTP** (4–8 số, "123 456", "G-123456", "code: 123456", tin nhắn vi/en có từ khóa), **khóa/bí mật** (mọi thứ `redact()` che: PEM, JWT, token API, `password=…`, chuỗi kết nối; thêm token liền > 64 ký tự trộn ký tự). |
| | `clip-decide.ts` | `decideClip({ text, formats, app, settings }) → {store:true} \| {store:false, reason}`. Thứ tự: tắt → định dạng riêng tư (`isPrivateClip`) → ứng dụng loại trừ → mật khẩu → OTP → bí mật → quá dài. |
| | `clip-store.ts` | Kho RAM: `maxItems` (chỉ tính mục chưa ghim), TTL (mục ghim không hết hạn, tối đa 50 mục ghim), ghim, xóa, xóa hết, tìm kiếm bỏ dấu/không phân biệt hoa thường, trùng → lên đầu (giữ id + ghim). Đồng hồ truyền vào. |
| | `clip-private.ts` (thêm) | `snapshotClipFormats()`: chụp định dạng riêng tư đồng bộ lúc phát hiện, để quyết định sau khi hỏi ứng dụng nguồn (bất đồng bộ) vẫn đúng bản copy đó. Hàm cũ `isPrivateClip` giữ nguyên. |
| Main (`src/main/clip`) | `persist.ts` | `clip.bin` mã hóa bằng `SecretBox` truyền vào; ghi nguyên tử (tmp + rename, quyền 0600); file hỏng/sai khóa/sai phiên bản → bắt đầu rỗng; không có mã hóa → KHÔNG ghi gì. |
| | `controller.ts` | Ghép quyết định + kho + lưu đĩa (gộp ghi 800 ms); đổi cài đặt áp ngay (tắt hẳn = xóa RAM + file; tắt `persist` = xóa file; bật `persist` = ghi ngay). Không log nội dung. |
| | `watcher.ts` | Thăm dò thích nghi (`availableFormats` rồi `readText`; thưa dần khi rảnh ×1/×2/×3, `ecoMs` khi chạy pin). Timer chỉ tồn tại khi đang chạy; mỗi nhịp tự đặt lại SAU khi xong (không chồng nhịp). |
| | `foreground-app.ts` | `createClipForegroundApp({ dir })`: tên tiến trình (chỉ tên `.exe`) của cửa sổ tiền cảnh. PowerShell thường trú dựng LƯỜI, tự thoát sau 3 phút rảnh. |
| | `types.ts` | `SecretBox`, `ClipForeground`, `SendPaste`, `ClipStatusEx` (= `ClipStatus` + `persistWanted`, `watching`). |
| Module | `src/main/modules/clipboard.ts` | Giữ id `"clipboard"`, `copy(id)`, `clear()`, `skipClipHistory()`. `createClipboard(host, deps?)`; `getClipService()`; `refresh()`. Snapshot `data.clipboard = { items, ...status }` (`items` vẫn `{id,text,ts}` + `pinned`, `app`; tối đa 20 mục, chữ cắt 400 ký tự để snapshot không phình). |
| Feature | `src/main/features/clip.ts` | `clip:list / search / copy / pastePlain / pin / remove / clear / status`; sự kiện `clip:changed` (không kèm nội dung). Tham số `unknown` kiểm chặt; chỉ cửa sổ island/Cài đặt gọi được. |
| Renderer | `src/renderer/clip/**`, `styles/clip.css` | `ClipPanel` (+ `ClipPanelView` thuần), `ClipSettings`, i18n vi+en tự chứa, a11y (nút icon có `aria-label`, nội dung mục không nằm trong `aria-live`, chữ mục có lớp `sens` để chế độ riêng tư làm mờ). |

Cài đặt: dùng nguyên `settings-fragments/clip.ts` và `ClipSettings` trong `m8-types.ts` (không thêm trường).

## Bằng chứng

**Test tự động** (`npx vitest run tests/clip`): 7 file, 280 test xanh (nhận diện ~190 ca bảng nên bỏ/nên giữ, kho, controller với fs + hộp mã hóa giả, watcher với clipboard + đồng hồ giả, foreground giả, feature, UI dựng tĩnh, cổng CSS). `npm run typecheck` sạch. Các test liên quan vẫn xanh: `tests/quiera-gaps/clip-private`, `tests/functional/clipboard-permission`, `tests/cfg`, `tests/design-gates`, `tests/design`, `tests/a11y`, `tests/rails`.

**Thử bằng thao tác thật (12.6)** — dữ liệu GIẢ, Electron 38 thật, Windows 11 thật, clipboard thật; script đặt clipboard bằng .NET `DataObject` kèm định dạng như KeePass/Bitwarden/1Password (`tests/clip/real/set-clipboard.ps1`). Văn bản clipboard của người dùng được lưu và khôi phục sau khi chạy.

- ✅ `node tests/clip/real/run.mjs` (Electron thật không cửa sổ, dựng đúng module clipboard của app với safeStorage thật + dò ứng dụng tiền cảnh thật): **24/24**. Đã thấy: bản thường được lưu; `ExcludeClipboardContentFromMonitorProcessing`, `Clipboard Viewer Ignore`, `CanIncludeInClipboardHistory = 0` đều bị bộ theo dõi **thấy và bỏ qua** (đợi sự kiện thật rồi mới kết luận, không "đạt giả" do bị ghi đè); `CanIncludeInClipboardHistory = 1` vẫn lưu; chuỗi giống mật khẩu, OTP, khóa API giả bị bỏ; ứng dụng tiền cảnh (đọc thật, vd `WindowsTerminal.exe`) nằm trong danh sách loại trừ thì bị bỏ, bỏ loại trừ thì lưu và gắn nguồn; `persist=true` → có `clip.bin` 520 byte **không chứa chữ rõ**, khởi động lại giải mã và nạp lại đúng; file hỏng → bắt đầu rỗng; tắt `persist` → xóa file; không có mã hóa → không ghi file, `persisted=false`; `enabled=false` → **0 lần đọc clipboard** trong 7 s, bật lại thì đọc, dừng module thì 0 lần đọc.
- ✅ `node tests/clip/real/run-app.mjs` (chính ứng dụng Agent Island build từ mã nguồn, hồ sơ cô lập: `AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng hook 47893, CDP 9347, thoát bằng `Browser.close` không await): **17/17**. Qua snapshot `data.clipboard` và cầu preload `window.island.clip`: ba loại bản copy riêng tư không bao giờ vào danh sách; bản thường vào; `list/status/search/pin/remove/clear` đúng; tham số sai bị từ chối; `pastePlain` khi chưa có `sendPaste` ghi chữ thuần vào clipboard Windows thật và trả `message: "copied"`; island tự ghi không bị nhận lại thành mục mới. Script tự vá bản build trong `dist/` (bỏ 2 dòng `clip:copy`/`clip:clear` của `ipc-core`) để mô phỏng bước tích hợp số 2 bên dưới; không đụng mã nguồn.
- ⚠️ **Chưa thử với KeePass/Bitwarden/1Password thật** (không cài trên máy thử). Đã mô phỏng đúng cờ clipboard mà các ứng dụng đó đặt; cần người dùng thử tay một lần với trình quản lý mật khẩu đang dùng. Tiện ích **trình duyệt** của trình quản lý mật khẩu có thể không đặt cờ này (khi đó chỉ còn heuristic mật khẩu/OTP và danh sách ứng dụng loại trừ, nguồn là trình duyệt nên không loại cả trình duyệt được).
- ⚠️ **Giao diện `ClipPanel`/`ClipSettings` chưa dựng trong cửa sổ thật** (chưa được ráp vào ToolsTab/Cài đặt): mới có dựng tĩnh bằng `react-dom/server` + typecheck + cổng thiết kế/a11y tĩnh. Tương tác (gõ tìm, bấm ghim…) mới được kiểm ở tầng IPC, chưa ở tầng DOM.
- ⚠️ **Dán thật (`Ctrl+V` vào ứng dụng khác) chưa làm/chưa thử**: `sendPaste` do người tích hợp cắm.

## API

- Kênh (`window.island.clip.invoke("<tên>")` = `clip:<tên>`): `list` → `ClipItem[]` · `search(q: string ≤ 200)` · `copy(id)` → `{ok}` · `pastePlain(id)` → `{ok, pasted, message: "pasted"|"copied"|"missing"}` · `pin(id, on: boolean)` → `{ok}` · `remove(id)` · `clear` · `status` → `ClipStatusEx`. `id` = số nguyên dương.
- Sự kiện: `window.island.clip.on("changed", cb)` với `{ enabled, count, pinned, lastSkip? }` (KHÔNG có nội dung; gọi lại `list`).
- Main: `createClipboard(host, { secretBox?, foreground? })`, `getClipService()`, `skipClipHistory(text)`, `setClipPasteSender(fn)` (features/clip.ts), `createClipForegroundApp({ dir })`.
- Renderer: `import { ClipPanel, ClipSettings } from "./clip"`. `<ClipSettings vi settings onSettings />` với `settings` = `settings.features.clip`, `onSettings(next)` lưu CẢ mảnh (`setFeature("clip", next)`).

## Giới hạn đã biết

- Thăm dò (không có sự kiện đổi clipboard trong Electron): trễ tới ~1,5 s (4,5 s khi chạy pin, 2–3× khi rảnh lâu). Bản copy bị ghi đè trong khoảng đó thì không thấy. Ứng dụng nguồn là ứng dụng ở tiền cảnh lúc phát hiện, có thể lệch nếu người dùng đổi cửa sổ ngay sau khi chép.
- Heuristic thiên về **bỏ nhầm**: bị bỏ một số chuỗi vô hại như "2024" (4 số đứng riêng), "Welcome123"/"Windows11" (chữ Hoa đầu + chữ thường + số), "Hello,World!" (không dấu cách, 3 loại ký tự), "key: value" (từ "key" bị `redact` coi là tên bí mật). Văn bản có dấu cách, câu, URL, đường dẫn, mã nguồn, hash git 7–40 hex, số điện thoại, ngày giờ, mã sản phẩm kiểu `SKU-12345-AB` được giữ (có test).
- Lưu văn bản và ảnh (không tệp/HTML). Có chữ thì chữ thắng. Giới hạn chữ `maxChars` (mặc định 4000); ảnh 16 MB mỗi ảnh, 64 MB tổng (đẩy ảnh chưa ghim cũ nhất).
- Ảnh gốc CHỈ ở RAM của main (`controller.blobs`, tra theo hash), không vào `clip.bin` kể cả khi bật lưu đĩa. Đọc ảnh tốn ~45 ms (1080p) / ~190 ms (4K) nên ảnh nằm yên được đọc lại thưa dần (tối đa 20 giây): hai ảnh 4K chụp sát nhau có thể mất ảnh đầu.
- Electron 45: định dạng riêng của Windows phải hỏi qua `electron application/osclipboard;format="…"`; hỏi tên trần luôn trả false. Công cụ chụp của Windows đặt `CanIncludeInClipboardHistory` = 1 nên phải đọc DWORD (`main/clip/electron-clip.ts`).
- `safeStorage` mã hóa theo tài khoản Windows hiện tại; đổi tài khoản/máy thì file không đọc được (được xử lý như file hỏng: bắt đầu rỗng).
- Tắt `enabled` trong Cài đặt xóa cả RAM lẫn `clip.bin`. Thoát app (dừng module) chỉ xóa RAM và giữ file (nếu `persist`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Gỡ hai dòng cũ trong `src/main/app/ipc-core.ts`** (dòng 53–54), vì feature `clip` đã đăng ký đúng hai kênh đó (ipcMain không cho đăng ký hai lần; `tests/integrate/cross-check.test.ts › không kênh IPC nào được đăng ký hai lần` sẽ ĐỎ cho tới khi gỡ):
   ```ts
   h("clip:copy", (_e, id: number) => mods.clipboardMod.copy(id));
   h("clip:clear", () => mods.clipboardMod.clear());
   ```
   Hợp đồng gọi cũ giữ nguyên (`invoke("clip:copy", id)`, `invoke("clip:clear")`), nên ToolsTab cũ vẫn chạy.
2. **SecretBox + foreground** — `src/main/app/modules.ts`:
   ```ts
   import { safeStorage } from "electron";
   import { createClipForegroundApp } from "../clip/foreground-app";
   import { DATA_DIR } from "../paths";
   const clipboardMod = (mods.clipboardMod = createClipboard(host, {
     secretBox: { encrypt: (s) => safeStorage.encryptString(s), decrypt: (b) => safeStorage.decryptString(b), available: () => safeStorage.isEncryptionAvailable() },
     foreground: createClipForegroundApp({ dir: DATA_DIR }),
   }));
   ```
   Không cắm `secretBox` thì `persist=true` vẫn chỉ giữ RAM (an toàn). Không cắm `foreground` thì không biết ứng dụng nguồn (danh sách ứng dụng loại trừ vô tác dụng; định dạng riêng tư vẫn hoạt động). Nên gọi `foreground.stop()` khi thoát app.
3. **Công tắc bật/tắt thống nhất**: module chỉ khởi động theo `settings.modules.clipboard` (mặc định `false`), còn bộ theo dõi chỉ chạy khi `features.clip.enabled`. Đề nghị đồng bộ hai cái: trong `settings-apply.ts` và `index.ts:225` gọi `host.sync({ ...modules, clipboard: fragmentOf(settings, clipFragment).enabled })` (và tính `modulesChanged` theo cả `clip.enabled`), cộng migrate một lần: nếu config cũ có `modules.clipboard === true` mà chưa có `features.clip` thì đặt `clip.enabled = true`. Feature đã tự gọi `svc.refresh()` khi mảnh `clip` đổi (chạy trong `settingsListeners`, sau `host.sync`).
4. **`sendPaste`** (dán Ctrl+V vào ứng dụng ở tiền cảnh): gọi `setClipPasteSender(async () => …)` từ `features/clip.ts`; hàm trả `true` nếu đã gửi phím. Gợi ý: ẩn/nhả focus island rồi `SendInput` Ctrl+V (qua tiến trình PowerShell thường trú như `input/foreground-win.ts`). Chưa cắm thì `pastePlain` chỉ ghi chữ thuần vào clipboard và trả `message: "copied"` (UI nói rõ "Nhấn Ctrl+V để dán").
5. **ToolsTab**: thay khối `only === "clip"` bằng `<ClipPanel />` (import từ `./clip`). Dữ liệu snapshot cũ `data.clipboard.items` vẫn `{id,text,ts}`.
6. **Cài đặt › Công cụ › Clipboard**: `<ClipSettings vi={lang === "vi"} settings={fragmentOf(settings, clip)} onSettings={(n) => setFeature("clip", n)} />`. Nút "Xóa toàn bộ lịch sử" gọi `clip:clear` qua cầu `window.island.clip`.
7. i18n: không cần đăng ký (chuỗi tự chứa trong `src/renderer/clip/i18n.ts`, cùng dạng `defineNs`). CSS `styles/clip.css` tự nạp (tiền tố `clp-`).
8. Trang "Riêng tư & dữ liệu": đã có `dataNotice` trong `settings-fragments/clip.ts`. Quyền hệ điều hành module hiển thị: "Đọc nội dung clipboard (chỉ khi bạn bật; mặc định trong bộ nhớ, tùy chọn lưu đĩa đã mã hóa)".
9. Chạy lại thử thật sau khi ráp: `npx tsc -p tsconfig.main.json && npx vite build && node tests/clip/real/run.mjs && node tests/clip/real/run-app.mjs` (đừng copy gì trong lúc chạy; script tự lưu/khôi phục văn bản clipboard).
