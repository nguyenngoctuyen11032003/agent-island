# M8 — tools-shelf (Shelf kéo thả, Prompt 12.4 và 12.6)

Nhánh `feat/tools-shelf`. Ký hiệu: ✅ đã chạy thật và thấy kết quả đúng · ⚠️ chưa chạy được tự động (cần thao tác tay) · ⬜ chưa làm.

## Đã làm

- **Hai chế độ:** "giữ đường dẫn" (mặc định) hoặc "sao chép". Chọn theo cài đặt `shelf.mode` và theo từng lần thêm (`shf:add(paths, { mode })`; tab có nút chọn chế độ thêm).
- **Không sao chép bừa (quyết định ghi rõ):**
  - Tệp lớn hơn `maxCopyMB` thì tự giữ đường dẫn, mục mang `note: "too-large"` và giao diện nói lý do.
  - Thư mục luôn chỉ giữ đường dẫn (`note: "dir"`), KHÔNG sao chép đệ quy.
  - Tệp trên ổ mạng (UNC) chỉ giữ đường dẫn (`note: "unc"`), vì sao chép qua mạng có thể treo.
  - Tổng bản sao trên kệ không quá `maxCopyMB × 10` (`note: "budget"`), tránh đầy ổ khi thả nhiều tệp lớn gần ngưỡng.
  - Sao chép lỗi (tệp bị khóa, hết chỗ) thì giữ đường dẫn (`note: "copy-failed"`).
- **Bản sao:** `<thư mục dữ liệu>/shelf-copies/<id>/<tên-an-toàn>`. Mỗi mục một thư mục riêng nên không bao giờ đè nhau và giữ tên gốc khi kéo ra. Tên bỏ ký tự cấm Windows, tên thiết bị (CON, NUL…), dấu chấm/cách cuối, giới hạn 120 ký tự (giữ đuôi).
- **Dung lượng:** từng mục + tổng (có phần "bản sao"); `ShelfSettings.showSize` bật/tắt. Thư mục không tính dung lượng (không quét ổ đĩa).
- **Tự dọn:** sau `autoCleanMinutes` (0 = không), CHỈ với bản sao. Mục giữ đường dẫn không hết hạn (chỉ là tham chiếu). MỘT timer duy nhất, đặt tới mốc hết hạn gần nhất, `unref`; không có bản sao có hạn thì không có timer. Đổi `autoCleanMinutes` thì tính lại hạn theo `addedAt`. Mở lại app: dọn bản sao đã hết hạn và thư mục mồ côi trong `shelf-copies`.
- **An toàn dữ liệu (test bắt buộc ✅):**
  - Mọi lệnh xóa đi qua một hàm duy nhất, chỉ xóa `<shelf-copies>/<id>` với `id` hợp lệ (`[A-Za-z0-9-]`, 8–64 ký tự), và chỉ khi thư mục gốc bản sao tên đúng `shelf-copies`. Không bao giờ xóa `source`.
  - `shelf.json` bị sửa để bản sao trỏ ra ngoài thư mục bản sao thì mục bị bỏ khi nạp, không xóa gì.
  - Không theo liên kết (symlink/junction): bị từ chối với lý do `link`.
- **Tệp nguồn mất:** `list()` đánh dấu `missing`, không ném lỗi; bản sao vẫn dùng được khi nguồn mất. Chuyển sang sao chép khi nguồn đã mất → `{ ok:false, reason:"source-missing" }`. Ổ mạng chỉ stat lại mỗi 30 giây (stat UNC có thể treo).
- **Chia sẻ:** liên kết 10 phút cho điện thoại và Share của Windows vẫn chạy, dùng đường dẫn thực (bản sao nếu mode copy). Mã chia sẻ tách ra `shelf/share.ts`, hành vi giữ nguyên (test cũ xanh).
- **Cấu trúc mã**

  | File | Vai trò |
  | --- | --- |
  | `src/core/shelf-core.ts` | Lõi thuần (không node/electron; dùng cả renderer): `decideMode`, `safeFileName`, hết hạn, `sumStats`, `formatBytes`, `classifyPath`, `sanitizePaths`, `ShelfView` |
  | `src/main/shelf/paths.ts` | Phần cần `node:path`: `isInside`, `copyPathFor`, `isOwnCopyPath`, `isCopyRoot` |
  | `src/main/shelf/store.ts` | `ShelfStore`: kho mục, sao chép, tự dọn, timer, lưu `shelf.json` |
  | `src/main/shelf/share.ts` | `ShareService` (HTTP 10 phút) |
  | `src/main/shelf/feature.ts` | `registerShf(f, deps)` (không import electron, test được) |
  | `src/main/shelf.ts` | `Shelf` ghép hai mô-đun, giữ API cũ |
  | `src/main/features/shf.ts` | Nối `shelf` thật + cài đặt + `shell.showItemInFolder` |
  | `src/main/app/ipc-shelf.ts` | Kênh cũ `shelf:*` (vẫn chạy), `shelf:drag`, nối cài đặt, lấy sẵn biểu tượng tệp |
  | `src/renderer/ShelfTab.tsx`, `src/renderer/shelf/**` | Giao diện, client IPC (`api.ts`), hook (`useShelf.ts`), `ShelfSettings.tsx`, `i18n.ts` (vi+en tự chứa) |
  | `src/renderer/styles/shelf.css` | Lớp mới tiền tố `shf-`; lớp cũ `shelf-*` vẫn ở `src/renderer/shelf.css` |

## API

### Kênh `shf:*` (mọi tham số `unknown`, kiểm chặt)

| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `shf:list` | — | `ShelfView[]` (= `ShelfEntry` + `dir`, `source`, `note?`). `path` là đường dẫn thực dùng (bản sao nếu mode copy). |
| `shf:add` | `paths: string[]` (tối đa 50, đường dẫn tuyệt đối ổ đĩa hoặc UNC), `opts?: { mode?: "path"\|"copy" }` | `{ ok, added: ShelfView[], skipped: {name, reason}[], rejected: number }`. `reason`: `invalid`, `missing`, `duplicate`, `link`, `limit`, `disabled`. |
| `shf:remove` | `id` | `boolean` |
| `shf:clear` | — | `true` (xóa mục và mọi bản sao; tệp gốc nguyên) |
| `shf:setMode` | `id`, `"path"\|"copy"` | `{ ok:true, entry }` hoặc `{ ok:false, reason }` (`dir`, `too-large`, `budget`, `unc`, `copy-failed`, `source-missing`, `not-found`, `invalid`) |
| `shf:reveal` | `id` | `boolean` (hiện tệp thực dùng trong Explorer) |
| `shf:share` | `id` | `{ ok:true, url, qr, expiresAt }` hoặc `{ ok:false, message }` |
| `shf:stats` | — | `ShelfStats { count, totalBytes, copiedBytes }` |

Sự kiện `shf:changed` (payload `ShelfView[]`) phát khi kệ đổi (thêm/xóa/đổi chế độ/tự dọn). Kéo ra vẫn dùng `window.island.shelfDrag(id)` → `shelf:drag` (`ipcMain.on` + `startDrag`), dùng đường dẫn bản sao khi mode copy.

Kiểm tham số: không phải mảng → bỏ; mỗi phần tử phải là chuỗi, đường dẫn ổ đĩa hoặc UNC, không có `\0`, không phải `\\?\` hoặc `\\.\`, không tương đối; bỏ trùng; quá 50 thì cắt và đếm vào `rejected`. UNC chỉ nhận nếu tệp tồn tại và luôn giữ đường dẫn. `mode` lạ → dùng mặc định.

### Đối tượng `Shelf` (main)

`add(paths, { mode? })` giờ trả `Promise<{ added, skipped }>` (đổi có chủ ý vì sao chép bất đồng bộ; chỉ `ipc-shelf.ts` gọi). Thêm: `setMode`, `stats`, `sweep`, `subscribe(cb)` (nhiều người nghe; `onChange` vẫn dùng được cho `pushState`), `configure({ settings })`, `applySettings()`. `new Shelf(file, address?, { copyRoot?, settings?, clock?, onGone? })`: `copyRoot` mặc định `<thư mục của file>/shelf-copies`, nên `context.ts` không cần sửa.

### Renderer

- `ShelfTab({ items, setToast, settings? })`: `settings` là `snap.settings.features.shelf` (tùy chọn; thiếu thì tab tự nghe `onState`).
- `addDropped(files, mode?)` vẫn export (Expanded.tsx dùng); không truyền `mode` thì theo cài đặt.
- `ShelfSettings({ vi, settings, onSettings })`: `onSettings(next)` nhận bản đầy đủ; mảnh cài đặt tự gộp và validate.
- Client IPC dùng `window.island.shf`; nếu kênh `shf:*` chưa đăng ký thì rơi về `shelf:*` (chỉ khi lỗi là "không có handler"; lỗi khác không chạy lại).
- Thả tệp bằng bàn phím: nút "Thêm tệp…" (`<input type=file multiple>` ẩn). Nút "Hiện" thay cho kéo ra với bàn phím. Mọi nút icon có `aria-label` + tooltip; nút đổi chế độ mỗi dòng có nhãn đầy đủ (chế độ, tên, hành động).

## Đã chạy thật

- ✅ `npm run typecheck` xanh.
- ✅ Test: `tests/shelf.test.ts` (8), `tests/shelf-core` (18), `tests/shelf-store` (22), `tests/shelf-feature` (8), `tests/shelf-ui` (13); cộng `tests/rails`, `tests/integrate`, `tests/design-gates`, `tests/island-css` vẫn xanh.
  - Đồng hồ giả: hết hạn, một timer, không timer khi rỗng/không có bản sao có hạn.
  - Dọn không đụng tệp gốc kể cả mode path; thoát ra ngoài thư mục bản sao bị chặn (id lạ, `shelf.json` giả, gốc sai tên); mở lại app dọn mồ côi.
  - Liên kết, thêm đồng thời, giới hạn 50.
- ✅ **Electron cô lập, tệp giả trong thư mục tạm (đã dọn):**
  1. Chạy app thật đã build (`AGENT_ISLAND_HOME` + `--user-data-dir` tạm, CDP, thoát bằng `Browser.close`), qua `window.island.shf` trong trang island.
  2. Thêm path/copy/tệp lớn/thư mục: chế độ và `note` đúng, bản sao nằm ở `<dữ liệu>/shelf-copies/<id>/`, `stats` đúng, đối số bẩn bị loại.
  3. Tab Kệ hiện dung lượng, chế độ và tổng (đã xem ảnh chụp).
  4. Kênh cũ `shelf:add` vẫn chạy; `shf:changed` tới renderer; `setMode` path→copy→path đúng.
  5. **Tự dọn thật sau 61 giây** (`autoCleanMinutes: 1`): bản sao biến mất, mục path còn, mọi tệp gốc nguyên (so băm SHA-256).
  6. Thoát app xong, tệp gốc vẫn nguyên.
  7. Script riêng chạy Electron + module `Shelf` đã build: tự dọn 1,8 giây, `clear()` và thoát đều giữ nguyên tệp gốc.
- ✅ `startDrag` thật của Electron (Windows) với tệp thật, cả mục path (tệp gốc) lẫn mục copy (bản sao): gọi được, không ném lỗi, vòng kéo của Windows chạy; sau khi kết thúc tiến trình, băm tệp gốc không đổi và bản sao còn. Không có chuột giữ nên vòng DoDragDrop không tự thoát (chặn luồng chính đến khi thả/hủy bằng chuột); phải kết thúc tiến trình để dừng.

## ⚠️ Chưa tự động được: kéo bằng chuột thật

Thử tay (cần chuột; dùng tệp giả trong một thư mục tạm, KHÔNG dùng tệp quan trọng):

1. Tạo `C:\tmp\shelf-test\a.txt`, `b.png` (vài MB), một thư mục `d\`. Mở island → tab Kệ.
2. **Thả vào:** kéo `a.txt` từ Explorer thả lên island (thả lên trang chủ cũng tự mở tab Kệ). Phải hiện dòng mới, dung lượng đúng, nhãn "Đường dẫn".
3. **Kéo ra Explorer, cùng ổ:** kéo dòng `a.txt` (chế độ Đường dẫn) vào thư mục khác trên cùng ổ.
   - Quan sát tệp gốc bị SAO CHÉP hay DI CHUYỂN. Explorer mặc định di chuyển khi cùng ổ.
   - Nếu bị di chuyển, dòng thành "Tệp không còn" (đúng thiết kế) và tệp ở chỗ mới. Giữ **Ctrl** khi thả để buộc sao chép.
   - Nếu hay bị mất tệp gốc, báo lại để đổi mặc định sang "Sao chép" cho kéo ra.
4. **Kéo ra Explorer, khác ổ**, và **chế độ Sao chép:** thả được, tệp gốc nguyên; sau thả dòng "Bản sao" có thể thành "Tệp không còn" nếu bị di chuyển.
5. **Outlook:** soạn thư mới, kéo dòng vào thân thư hoặc vùng đính kèm. Phải thành tệp đính kèm đúng tên.
6. **Trình duyệt:** kéo vào trang tải lên (ví dụ ô "choose file" của một form thử) và vào cửa sổ chat. Phải tải đúng tệp.
7. **Thư mục:** kéo dòng thư mục `d` ra Explorer và vào trang tải lên (trình duyệt thường chỉ nhận tệp).
8. Chọn chế độ Sao chép rồi kéo `b.png`: thư mục `%USERPROFILE%\.agent-island\shelf-copies\<id>\b.png` có bản sao; thả ra ngoài ra đúng tên.
9. **Tự dọn:** đặt "Tự dọn bản sao sau" = 30 phút, thêm một bản sao, chờ, bản sao biến mất khỏi kệ và khỏi `shelf-copies`, tệp gốc còn.
10. **Thoát:** tắt "Giữ tệp trên Kệ khi mở lại app", thoát app: kệ trống, `shelf-copies` rỗng, tệp gốc còn. Bật lại rồi thoát/mở: mục vẫn còn.

## Giới hạn

- Thư mục không có dung lượng (không quét ổ đĩa) và không sao chép.
- Đổi chế độ ngay trên dòng chỉ làm cho tệp; thư mục không chuyển sang sao chép được.
- Không thêm thư mục bằng nút "Thêm tệp…" (hộp thoại tệp của trình duyệt không chọn đường dẫn thư mục); thư mục thêm bằng kéo thả.
- Mục giữ đường dẫn không tự hết hạn (chỉ bản sao có hạn), đúng mô tả `ShelfSettings`.
- Tắt `shelf.enabled` chỉ chặn thêm mới; mục đang có vẫn hiện, kéo ra, chia sẻ được.
- Chưa thử kéo thả bằng chuột thật vào Explorer/Outlook/trình duyệt (xem danh sách trên).
- Chưa đo bản sao tệp rất lớn gần 2 GB (mặc định giới hạn 50 MB; sao chép bất đồng bộ nên không chặn luồng chính).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Không cần sửa `index.ts` để chạy được.**
   - Dọn khi thoát hoạt động nguyên trạng: `if (!ctx.settings.shelfKeep) shelf.clear()` (khi mở và khi `before-quit`) giờ cũng xóa mọi bản sao trong `shelf-copies`; tệp gốc không bao giờ bị xóa.
   - `shelf.stop()` hủy timer dọn.
   - `shelf.onChange = pushState` vẫn dùng được (Shelf có thêm `subscribe`; feature `shf` dùng `subscribe`, hai bên không đè nhau).
   - Nếu `shelfKeep = true`, bản sao còn qua lần mở sau đến khi hết hạn; lúc mở lại `Shelf` tự dọn bản sao hết hạn.
2. **`features/shf.ts`** đã điền, `features/index.ts` đã có sẵn dòng đăng ký. `shelf.configure({ settings })` được gọi ở cả `registerShelfIpc()` và feature `shf`.
3. **Trang Cài đặt "Công cụ"**, ráp:
   ```tsx
   import { ShelfSettings } from "./shelf/ShelfSettings";
   import { readShelfSettings } from "./shelf/useShelf";
   <ShelfSettings vi={vi} settings={readShelfSettings(s.features.shelf)} onSettings={(next) => setFeature("shelf", next)} />
   ```
   CSS `src/renderer/styles/shelf.css` tự nạp (cả island lẫn Cài đặt).
4. **`Expanded.tsx`**: truyền `settings={snap.settings.features.shelf}` cho `<ShelfTab … />` (tùy chọn, để tab khỏi tự nghe `onState`). `addDropped(files)` giữ nguyên chữ ký (thêm tham số `mode?` tùy chọn).
5. **Snapshot** `shelf: shelf.list()` giờ chứa trường phụ (`mode`, `source`, `expiresAt`, `note`) — tương thích, `ShelfItem` không đổi.
6. **i18n:** chuỗi Shelf nằm trong `src/renderer/shelf/i18n.ts` (vi+en, `makeSh`/`useSh`); có thể đổi sang `defineNs` sau, không bắt buộc. Chuỗi cũ (`dropHere`, `reveal`…) vẫn ở `i18n.ts` chung.
7. **Preload / global.d.ts:** namespace `shf` đã có. Không cần thêm kênh; không dùng `shf:*` ngoài danh sách `SHF_CHANNELS` (kênh thêm cũng không cần).
8. **Cài đặt:** không đổi mảnh `settings-fragments/shelf.ts`. `autoCleanMinutes` nhỏ nhất 1 phút (0 = tắt).
9. **E2E tích hợp (nếu có):** kéo ra vẫn là `window.island.shelfDrag(id)` (`ipcMain.on`); gọi nó khi không giữ chuột sẽ KHÔNG trả lại (DoDragDrop chặn luồng chính) — đừng gọi trong test tự động.
