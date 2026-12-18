# qa-store — Gói 11, Prompt 15.4 (phần dữ liệu): ghi file an toàn + trang Sức khỏe

Nhánh `feat/qa-store`. Vùng: kho dữ liệu (config/dữ liệu người dùng), `src/core/safe-json.ts`, `src/main/safe-fs.ts`, `src/core/health-diag.ts`, `src/main/health/**`, `src/main/features/health.ts`, `src/renderer/health/**`, `src/renderer/styles/health.css`, `tests/qa/store/**`.
Không đụng `src/main/inbox/**` (SQLite — của qa-loss). Không thêm gói npm. Không sửa file chung (xem “YÊU CẦU CHO NGƯỜI TÍCH HỢP”).

## 1. Kiểm kê chỗ app ghi file (grep writeFileSync/writeFile/renameSync/appendFile trong src/main, src/core)

Cột “an toàn”: ghi tạm→fsync→đổi tên · `.bak`: có bản sao lưu · tự sửa: đọc lại được khi file chính hỏng/cụt.

### 1a. Trong vùng — ĐÃ chuyển sang safe-fs (một commit/kho)
| Kho | File | Trước | Sau | Nhãn sự cố |
|---|---|---|---|---|
| settings | `config.json` | tmp→rename, không fsync, hỏng thì đổi tên + dùng mặc định | atomic+fsync, `.bak` (mỗi lần ghi hợp lệ), tự sửa | `settings` |
| token cục bộ | `token` (mode 0600) | ghi thẳng | atomic+fsync, giữ mode, không `.bak` (cố ý) | — |
| chat | `chat.json` | tmp→rename | atomic+fsync, `.bak` (xoay ≥120 s) | `chat` |
| phiên agent | `store.ts` | **ghi thẳng, không nguyên tử** | atomic+fsync, `.bak` (≥300 s) | `sessions` |
| focus | `focus/store` | tmp→rename (`<file>.<ms>.tmp`) | atomic+fsync, `.bak` (≥600 s), giữ tên tmp/`.corrupt-<ms>` | `focus` |
| clip (mã hóa) | `clip/persist` | tmp→rename | atomic+fsync, `.bak` mã hóa (mode 0600, ≥60 s), `remove()` xóa cả `.bak/.tmp` | `clip` |
| plugin Live Activity | `la/registry` | tmp→rename | atomic+fsync, `.bak` (≥60 s) | `la-plugins` |
| luật quyền | `permrules/fs.ts` (phía ghi) + `decision-log` prune | tmp→rename | atomic+fsync, `.bak` (≥60 s); prune dùng `{backup:false}` | `perm-rules` |
| lời nhắc | `remind/store` | tmp→rename | atomic+fsync, `.bak`, tự sửa, bản hỏng → `.corrupt-<ms>` | `remind` |
| token lịch | `calendar/tokens` (mã hóa) | tmp→rename | atomic+fsync, `.bak` mã hóa (0600), `remove` xóa `.bak/.tmp` | `calendar-tokens` |
| việc cần làm | `tasks/store` | tmp→rename, bản hỏng được cách ly | atomic+fsync, `.bak`; giữ cách ly `.corrupt-<ms>` | `tasks` |
| kệ thả | `shelf/store` | **ghi thẳng** | atomic+fsync, `.bak` (≥60 s), tự sửa | `shelf` |

Định dạng dữ liệu lưu KHÔNG đổi (settings vẫn JSON thụt 2…). Các test cũ của vùng khác vẫn xanh (xem §3), trừ 4 test liệt kê thư mục phải lọc `.bak` (§6).

### 1b. Trong vùng — KHÔNG chuyển (có chủ đích)
- `spool.ts`: hook ghi ndjson, bên ta “rename rồi đọc” để rút — đã nguyên tử theo cách của nó; không phải config.
- `permrules/decision-log.ts`: nối thêm ndjson có xoay vòng; đọc dòng dung sai (dòng cụt bị bỏ). Chỉ lần ghi lại khi dọn (prune) đi qua atomic.
- `notes/store.ts` (`writeFile` cờ `wx`): tệp markdown/đính kèm của người dùng, tạo mới — không phải config. `shelf` sao chép file: tệp người dùng.

### 1c. NGOÀI vùng — chưa chuyển (ghi để người tích hợp/agent vùng đó làm)
| File | Hiện trạng | Mức |
|---|---|---|
| `permrules/rule-store.ts` (phía nạp) | chỉ đổi tên file hỏng; phía ghi đã qua safe-fs → `.bak` có sẵn nhưng nạp CHƯA dùng | nên làm: `readJsonVia` (snippet §7) |
| `calendar/engine.ts` (cache) | tmp→rename, không `.bak`, không fsync | thấp (cache dựng lại được) |
| `la/secrets.ts` | tmp→rename 0600, không `.bak` | trung bình |
| `modules/assistant.ts` SECRETS | `writeFileSync` thẳng, không nguyên tử | **cao** (khóa người dùng) |
| `modules/schedule.ts` | `writeFileSync` thẳng | **cao** |
| `modules/calendar.ts`, `modules/ent.ts` (GAME_FILE), `modules/profile.ts` | tmp→rename | trung bình |
| `modules/lyrics.ts` (cache) | không nguyên tử | thấp |
| `phone/store.ts`, `phone/tls.ts`, `remote/env-store.ts`, `study/store.ts` | tmp→rename; hỏng thì `.corrupt`; không `.bak` | trung bình |
| `updater/state-store.ts` | đã fsync+rename | ổn |
| `core/lnc-frecency.ts` | tmp→rename qua fs tiêm | thấp |
| `features/cfg.ts` (xuất) / `app/perf.ts` (báo cáo) | tệp do người dùng chọn / báo cáo | không phải dữ liệu app |
| `app/tools-wire.ts`, `share-windows.ts`, `clip/foreground-app.ts`, `input/foreground-win.ts`, `audio/helper.ts`, `modules/ps.ts` | script/tệp tạm | không phải dữ liệu |
| `crash-recovery.ts` RotatingLog; tải về tts/voice/updater (`.part`→rename) | log xoay vòng / tải | ổn |

## 2. API đã xuất

`src/core/safe-json.ts` (thuần, không import electron): `stripBom`, `looksTruncated`, `parseJsonText(raw, shape?)` → ok/empty/truncated/syntax/shape (BOM, NUL cuối), `decideSource({main,tmp?,bak?})` → `Decision{use,restored,fresh,lost,quarantineMain,repairMain,problem}`, `dataLabel(id, vi)`, `recoveryMessage(ev, vi)`.

`src/main/safe-fs.ts`: `writeAtomic(file,data,{mode,backup,existingCheck,fs,now,retries,sleep,tmpPath,minIntervalMs})`, `writeJsonAtomic`, `SafeWriteError{file,phase,code}`, `readJsonSafe(file,{shape,maxBytes,label,fs,quarantine,repair,readRetries,onRecover})` → `{value,source,restored,lost,fresh,unreadable,quarantinedTo,event}`, `onRecovery/recentRecoveries/resetRecoveries/emitRecovery`, `nodeOps`, `SafeFsOps`.

Quy tắc đọc: chính → `.tmp` hợp lệ mới hơn → `.bak`. **File chính không tồn tại = cài mới/đặt lại, KHÔNG hồi sinh từ `.bak`.** Chính hỏng (rỗng/cụt/cú pháp/sai hình/quá lớn) → cách ly bản hỏng, sửa file chính từ nguồn đã chọn, phát `RecoveryEvent` (restored|lost). Chính bị khóa (không đọc được) → thử lại, dùng `.bak` trong bộ nhớ, KHÔNG cách ly/ghi đè, KHÔNG báo “lost”.
Quy tắc ghi: tmp (fsync) → xoay `.bak` chỉ từ file chính đang hợp lệ (có `minIntervalMs`) → rename (thử lại EPERM/EBUSY/EACCES/EAGAIN) → lỗi thì xóa tmp (+`.bak.tmp`) và ném `SafeWriteError`. Theo symlink, giữ mode POSIX.

`src/core/health-diag.ts`: `buildSnapshot`, `buildDiagnostics`, `evaluate` (cảnh báo so với ngân sách: RAM tổng 150 MB, 4 tiến trình, module lỗi, nguồn hỏng/cần đăng nhập, dữ liệu khôi phục/mất, FPS<30), `diagFileName`, `HEALTH_CHANNELS = ["health:snapshot","health:preview","health:export"]`, `HEALTH_EVENTS = ["health:recovered"]`.
Kênh `health:*` (`src/main/health/ipc.ts`, tham số `unknown`, kiểm chặt): `health:snapshot {fps?}`, `health:preview {includeLogs?,fps?}`, `health:export {includeLogs?,fps?}` (xuất dựng gói TRƯỚC rồi mới hỏi nơi lưu; chặn chạy chồng). Sự kiện `health:recovered`.
Renderer: `import { HealthPage } from "…/health"` (`<HealthPage vi={boolean}/>`); `HealthView` thuần để test. i18n tự chứa (`defineNs` vi+en), CSS tiền tố `hl-`, chỉ token `--ai-*`.

Gói chẩn đoán gồm: phiên bản app/Electron/Chrome/Node/OS, cấu hình đã lọc, nhật ký (≤400 dòng, qua `sanitizeForLog`/`redact`), trạng thái nguồn, số đo hiệu năng, sự cố dữ liệu. **Người dùng tự chọn nơi lưu; không bao giờ tự gửi.** Che bí mật nhiều lớp, thất bại thì đóng: khóa mang tên bí mật → `[đã che]`; mọi chuỗi (giá trị VÀ tên khóa, log, lỗi) qua `redactWithReport(pii)` lặp ≤3 lần; thư mục home → `~`, tên người dùng → `<user>`; chuỗi bất thấu ≥40 ký tự không phải UUID bị che; còn vết `redact` thì che cả chuỗi.

## 3. Đã chạy thật (kết quả)

Lần chạy cuối, trong worktree: `npx vitest run tests/qa/store` → **15 file, 126 đạt, 1 bỏ qua** (bỏ qua: test mode POSIX 0600 — Windows không có), ~10 s. `npm run typecheck` ✅ sạch (main + renderer). `tests/design-gates/static-gates` + `i18n-parity` ✅ (58 đạt) — file mới không làm tăng baseline emoji/ký tự/màu.

| Hạng mục | Kết quả |
|---|---|
| ✅ safe-json (16) | BOM, NUL, rỗng, cụt, cú pháp, sai hình, chọn nguồn |
| ✅ safe-fs (37 + 1 bỏ qua) | **cắt cụt ở MỌI byte** của file chính (luôn ra bản đúng hoặc `.bak`, không bao giờ ném/rác); không `.bak` → `lost`, bản hỏng được cách ly; **chết giữa chừng thật**: tiến trình con (esbuild gói, giết bằng đúng PID của mình) bị giết sau khi ghi tmp, trước rename → file chính còn nguyên; khóa (EPERM/EBUSY thử lại, hết lần → ném, tmp được dọn); ENOSPC, EXDEV; tmp là thư mục; cha là file; thuộc tính ngẫu nhiên hạt giống cố định `QA_SEED` (mặc định 20261218) |
| ✅ từng kho (settings 6, chat+sessions 5, focus 2, clip 5, la 2, remind 2, calendar-tokens 3, tasks 3, shelf 2) | ghi nguyên tử + `.bak`, cắt cụt ở nhiều vị trí → nạp lại bản trước và có thông báo; định dạng lưu không đổi |
| ✅ health-diag (11) | gieo token giả sinh lúc chạy (7 định dạng) vào cấu hình/log/tên khóa/lỗi → không có trong gói. **ĐO: 1.400 bí mật giả (7×200) → tỉ lệ che 100%, 0 rò** |
| ✅ health-ipc (12), health-feature (5, electron giả) | kiểm tham số chặt, chặn chạy chồng, hủy hộp thoại, lỗi ghi, không lộ đường dẫn log |
| ✅ health-ui (16) | i18n vi/en cùng khóa + cùng biến; mọi mã cảnh báo/lý do/trạng thái có chữ; `renderToStaticMarkup` các trạng thái (loading/lỗi/ok/rỗng/xem trước/xuất); caption+scope bảng, `role=switch`, `aria-live`; escape HTML từ main; `FpsMeter` (60→≈60, 30→≈30, mốc lùi không ném); phân tích dữ liệu lạ từ main; cổng CSS (chỉ `hl-`, không màu cứng, khoảng cách qua token, không hoạt ảnh) |
| ✅ hồi quy của vùng khác sau từng lần chuyển | `tests/cfg` (72), `store`+`chat-store` (11), `focus` (129), `clip` (285), `la-core` (188), `calendar-providers` (156), `tasks` (163), `remind`/`perm-rules`/shelf, … đều xanh; chạy lại `tests/remind tests/perm-rules tests/qa/store` → 773 đạt, 1 bỏ qua |

Kiểm tra đột biến (mutation): tắt `redactWithReport` trong `scrubOnce` → chỉ 1 test đỏ vì các lớp sau (che chuỗi bất thấu + chốt chặn cuối) vẫn chặn rò — nghĩa là các lớp bổ trợ nhau; đã khôi phục file.

⚠️ Chưa làm / không kiểm được:
- Container `HealthPage` (hiệu ứng, làm mới 5 s, đo FPS bằng rAF) **chưa chạy** trong trình duyệt/Electron thật — không có jsdom/testing-library (không thêm gói); chỉ test được `HealthView` tĩnh + hàm thuần. Cần người tích hợp xem bằng mắt khi nối vào Settings.
- Chưa mở hộp thoại lưu thật (test dùng electron giả).
- Test mode POSIX (0600) bị bỏ qua trên Windows (⚠️ không xác nhận được ở đây).
- Không chạy toàn bộ vitest (theo luật chung); chỉ vùng của mình + vài bộ hồi quy.
- Chưa đẩy PR/merge (theo luật).

## 4. Lỗi tìm được

1. **Thật, đã sửa (vùng mình)**: `rotateBackup` khi rename lỗi để lại `perm-rules.json.bak.tmp` → nay xóa trong `catch`; có test hồi quy “MỌI lần đổi tên đều lỗi…”.
2. **Khuyết điểm cũ, đã khắc phục bằng cách chuyển kho**: `store.ts` (phiên agent) và `shelf/store` ghi thẳng, chết giữa chừng là file cụt; `settings`/các kho khác không fsync nên mất điện có thể ra file rỗng; hỏng thì mất hết thay vì dùng bản trước.
3. Ngoài vùng (chưa sửa): `modules/assistant.ts` SECRETS và `modules/schedule.ts` ghi thẳng; `rule-store.ts` nạp chưa dùng `.bak` — xem §1c.

## 5. Giới hạn đã biết
- `.bak` chỉ là MỘT bản trước (xoay theo khoảng thời gian), không phải lịch sử; hỏng cả hai thì mất (`lost`, bản hỏng được cách ly để cứu tay).
- Ghi `.bak` theo ngưỡng thời gian: có thể mất tới ngần ấy giây thay đổi nếu file chính hỏng sớm sau lần ghi trước.
- Thông báo “đã khôi phục từ bản sao lưu” hiện chỉ ra qua callback/`recentRecoveries()`/kênh `health:recovered`/cảnh báo trong trang Sức khỏe; hiển thị toast lúc khởi động cần nối ở `main/index.ts` (§7).
- Nhật ký trong gói đọc từ `<DATA_DIR>/logs/main.log(.1)`; nhật ký của agent khác/tiến trình con không có.
- Gói chẩn đoán che theo mẫu đã biết + che chuỗi bất thấu dài; bí mật ngắn, định dạng lạ, nằm trong chuỗi tự do không có khóa/ngữ cảnh có thể lọt — nên người dùng xem trước (nút “Xem trước”) trước khi gửi cho ai.
- `src/main/health/**` và `src/renderer/styles/health.css` nằm ngoài danh sách vùng theo chữ nhưng theo mẫu `priv`; CSS tự tải từ `styles/*.css`.

## 6. Test của vùng khác tôi phải sửa (để người tích hợp biết)
Chỉ chỉnh phần liệt kê thư mục để lọc `.bak` (file mới xuất hiện cạnh dữ liệu), không nới điều kiện nào khác:
`tests/remind/store-handlers.test.ts`, `tests/perm-rules/rule-store.test.ts` (`files()`), `tests/calendar-providers/tokens.test.ts`, `tests/calendar-providers/engine.test.ts` (phần quét “không có plaintext trong file” cũng quét cả `.bak`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/features/index.ts`:
```ts
import * as healthF from "./health";
// …trong mảng FEATURES:
{ id: "health", prefixes: ["health:"], register: healthF.register },
```
2. `src/main/preload.ts` — thêm `"health"` vào `NAMESPACES` (test `tests/rails/ipc-registry.test.ts` đòi tiền tố ↔ NAMESPACES khớp). Có thể thêm kiểu `window.island.health` vào `src/renderer/global.d.ts` (api.ts hiện tự kiểm lại dạng dữ liệu nên chạy được dù chưa có kiểu).
3. Settings: thêm một thẻ/trang con hiển thị Sức khỏe, ví dụ `settings-tabs/health.tsx`:
```tsx
import { HealthPage } from "../health";
export const tab = { id: "health", icon: "system", label: { vi: "Sức khỏe", en: "Health" }, render: ({ vi }) => <HealthPage vi={vi} /> };
```
   rồi thêm vào `SETTINGS_TABS` (tên trường theo cấu trúc hiện có của Settings). Không cần fragment cấu hình (tuỳ chọn “kèm nhật ký” là tuỳ chọn mỗi lần xuất).
4. `src/main/index.ts` (khởi động), để người dùng được báo khi dữ liệu vừa được khôi phục (sự kiện của kho nạp trước khi đăng ký cũng được phát lại):
```ts
import { onRecovery } from "./safe-fs";
import { recoveryMessage } from "../core/safe-json";
onRecovery((ev) => { log(recoveryMessage(ev, isVi())); /* và/hoặc toast */ });
```
5. `permrules/rule-store.ts` — phía nạp (ngoài vùng), để dùng `.bak`:
```ts
import { readJsonVia } from "./fs";
const r = readJsonVia(fs, file, { label: "perm-rules", shape: (v) => isPlainObject(v) });
```
6. Chuyển nốt các kho ngoài vùng ở §1c (ưu tiên `modules/assistant.ts` SECRETS và `modules/schedule.ts`) bằng `writeJsonAtomic(file, value, { space })` + `readJsonSafe(file, { label, shape })`; thêm nhãn mới vào `dataLabel` trong `src/core/safe-json.ts` nếu cần thông báo thân thiện.
7. Không cần script npm mới: `tests/qa/store/**` chạy bằng `npx vitest run tests/qa/store` (hoặc `npm run test:win`). Không có gói mới.
8. Lưu ý chung: từ nay có file `*.bak` cạnh dữ liệu (config.json.bak, chat.json.bak…); mọi test/tiện ích “liệt kê thư mục kỳ vọng không file thừa” cần lọc `.bak`. Tên tmp của focus vẫn là `<file>.<ms>.tmp` nên tmp cũ sau sự cố không bị đường đọc dùng nhầm.
