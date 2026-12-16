# ADR-0001: Điểm mở rộng Phase 0 cho 8 agent làm song song

## Trạng thái
Đã chấp nhận — 2026-12-16

## Bối cảnh
8 agent (A–H) hoàn thiện Agent Island song song, mỗi agent một nhánh. Trước Phase 0, thêm một tính năng phải sửa
cùng các file: `main/index.ts` (IPC, module), `preload.ts`, `settings.ts`, `Settings.tsx`, `App.tsx`/`Expanded.tsx`,
`i18n.ts`, `island.css`. Tám nhánh cùng sửa các file này sẽ xung đột liên tục khi tích hợp.

Ràng buộc: không thêm dependency, không đổi hành vi, Windows là nền tảng chính, mọi cửa sổ chạy
`contextIsolation: true, sandbox: true` (`src/main/window.ts`, `src/main/launcher.ts`).

## Quyết định
Mỗi điểm phải sửa file chung được thay bằng một **registry** (file chung, chỉ Phase 0 / người tích hợp sửa)
cộng **một file riêng cho mỗi tính năng** (agent sở hữu). Stub ban đầu rỗng (`null` / `[]` / `{}`) nên app không đổi.

| Điểm | Registry | File agent |
|---|---|---|
| IPC main | `main/ipc-registry.ts` + `main/features/index.ts` (giữ tiền tố) | `main/features/<f>.ts` → `register(ctx)` |
| IPC renderer | `window.island.<ns>` trong `preload.ts`, `renderer/ipc-ns.ts` | `renderer/types/<ns>.d.ts` |
| Cài đặt | `main/settings-fragments/index.ts` → `settings.features.<ns>` | `main/settings-fragments/<ns>.ts` |
| Trang Cài đặt | `renderer/settings-tabs/index.ts` | `renderer/settings-tabs/<ns>.tsx` |
| Tab island | `renderer/tabs-registry.ts` | `renderer/tabs/<ns>.ts` |
| Module nền | `main/modules/index.ts` (mặc định tắt) | file module xuất `mainModule` |
| Chuỗi | `renderer/i18n.ts` (khóa `"ns.key"` có kiểu) | `renderer/i18n/<ns>.ts` |
| CSS | `import.meta.glob("./styles/*.css")` trong `main.tsx` | `renderer/styles/<ns>.css` |

Quyền sở hữu nằm trong `OWNERSHIP.md`; `scripts/check-ownership.mjs` và CI chặn nhánh sửa file ngoài danh sách.

## Phương án đã cân nhắc

### Preload tách file `src/main/preload-ns/<ns>.ts` (đúng như prompt Phase 0)
- Bị loại: preload chạy sandbox chỉ `require` được một số module có sẵn (electron, events, timers, url) —
  Electron docs › Process Sandboxing. `tsc` biên dịch `import "./preload-ns/x"` thành `require("./preload-ns/x")`,
  sẽ lỗi khi chạy. Muốn tách file phải thêm bước bundle preload (vite lib mode / esbuild) → đổi pipeline build.
- Thay bằng: một cầu chung `window.island.<ns> = { invoke(name, …), on(event, cb) }` cho danh sách namespace cố định
  trong `preload.ts`; kiểu theo namespace khai báo ở `renderer/types/<ns>.d.ts`. Bề mặt tấn công không đổi
  (`window.island.invoke(channel)` chung đã có sẵn); tên kênh được lọc bằng regex. Cầu namespace KHÔNG phải ranh giới
  bảo mật: renderer vẫn gọi được mọi kênh qua `invoke` chung, nên kiểm tra tham số ở main là lớp phòng thủ duy nhất.
- Đã kiểm chứng trên Windows 11 (app thật, sandbox): cả 11 namespace có ở cửa sổ island và Cài đặt,
  `chat:stream` tới được renderer, tên `../evil` bị từ chối.

### Tự dò file bằng `import.meta.glob` cho cả i18n/tab
- Bị loại cho i18n/tab/settings: mất kiểm tra kiểu (khóa i18n, props). Chỉ dùng glob cho CSS (không cần kiểu).
  Đổi lại: thêm namespace MỚI ngoài danh sách cần người tích hợp — chấp nhận được vì Phase 0 đã tạo đủ namespace trong prompt.

### Cài đặt phẳng (thêm khóa trực tiếp vào `Settings`)
- Bị loại: mọi agent phải sửa `settings.ts` và dễ trùng khóa. Namespace `features.<ns>` loại bỏ cả hai.

## Hệ quả
- Agent không cần sửa file chung cho trường hợp thông thường; ngoại lệ ghi vào NOTES cho người tích hợp.
- Danh sách namespace trong `preload.ts` phải khớp tay với `features/index.ts` (test `tests/rails/ipc-registry.test.ts` canh).
- Kênh IPC cũ giữ nguyên (`codex:install`, `codex:uninstall`, `media:cmd`, `media:seek`, `chat:*` trong `chat.ts`); registry
  từ chối đăng ký trùng.
- Một tính năng lỗi không kéo sập tính năng khác: đăng ký IPC song song có hạn chót 5 s, handler lỗi được ghi log theo id,
  giao diện của tính năng bọc `FeatureBoundary`, tab trùng id bị bỏ qua. Tính năng nghe đổi cài đặt qua `ctx.onSettings`.
- Module tính năng mới mặc định tắt; muốn mặc định bật cần người tích hợp đổi `DEFAULTS.modules`.
- Phase 0 không merge vào `main` (quy tắc commit của nhóm): A–H chỉ bắt đầu sau khi nhánh `chore/phase0-rails` được merge.
