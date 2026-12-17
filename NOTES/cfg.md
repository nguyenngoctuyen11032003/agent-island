# ui-cfg: lõi cấu hình (preset, xuất/nhập, đặt lại, onboarding "Thử ngay")

Nhánh `feat/ui-cfg`. Vùng: `src/core/presets.ts`, `src/core/settings-export.ts`, `src/main/features/{cfg,onb}.ts`, `tests/cfg/**`.

## Đã làm
- `src/core/presets.ts` (thuần): 6 preset (coder, office, student, creative, gamer, entertainment), mỗi cái 4–7 module, 2–7 tab, 1–3 hồ sơ. `applyPresets(settings, ids, { hideOthers? })` trả bản vá: hợp module/tab của nhiều preset, CHỈ bật module (không bao giờ tắt), tab người dùng đã sắp giữ nguyên chỗ, chỉ bật lại hồ sơ gợi ý nếu họ đã tắt (giữ tinh chỉnh khác). Không đụng bí mật, đồng ý (consent), đường dẫn. Lời bài hát: preset giải trí bật module `lyrics` nhưng `lyricsConsent` vẫn do người dùng tự cho phép.
- `src/core/settings-export.ts` (thuần, nhận `ConfigEnv = { defaults: DEFAULTS, fragments: FRAGMENTS }` để không import src/main):
  - `exportConfig(settings, env, now?) → { version, exportedAt, data }` theo DANH SÁCH CHO PHÉP (`TOP_EXPORT`, `FEATURE_EXPORT`), thêm lớp chặn thứ hai `looksSensitive` (khóa sk-/Bearer/ghp_/AIza/JWT…, URL, đường dẫn, email, chuỗi đặc dài, `redact()` của lõi).
  - `importConfig(json, current, env) → { patch, accepted, skipped:{key,reason}[] }`: giới hạn 256 KiB, version, chỉ đọc khóa sở hữu (an toàn prototype), kiểm chặt kiểu/khoảng, `features.*` qua `validate` của mảnh và chỉ nhận khi validate giữ NGUYÊN giá trị (không kẹp "gần đúng"), không nhập `approveFromIsland`, port, đường dẫn, khóa, consent, safeList, remote, phone, pairing. `skipped` tối đa 100 mục. Lý do: unknown, forbidden, invalid, sensitive, unsupported-version, too-large, bad-format.
  - `resetSection(id, current, env)` / `resetAll(current, env) → { patch, changed }`: về mặc định, KHÔNG đụng `PROTECTED_TOP` (port, notesDir, hiddenProjects, projectNames, onboarded, dndUntil…) và `PROTECTED_FEATURE` (calendar.googleClientId/Secret/msClientId, assistant.claudePath/codexPath/customModels/modelOverrides, profiles.custom, ent.study.subjects, ent.chips.downloadsDir, agents.sessions.pinned/aliases); ns `pairing` không bao giờ bị đặt lại. Dữ liệu ngoài settings (hộp thư, ghi chú, quy tắc quyền, thiết bị ghép đôi) vốn không nằm trong patch.
  - `sections()` → 16 mục `{ id, label: "cfg.sec.<id>", keywords (vi + en), group ∈ SETTINGS_GROUPS, advanced? }`; `SECTION_I18N` có tên vi/en mặc định để người tích hợp tạo khóa i18n.
- `src/main/features/cfg.ts` (kênh `cfg:`): `sections`, `export`, `import`, `resetSection(id)`, `resetAll(true)`.
- `src/main/features/onb.ts` (kênh `onb:`): `presets`, `applyPreset(ids[])`, `tryNotification`, `tryMeeting`, `tryMusic`, `checkNotifAccess`.

## API (renderer, sau khi tích hợp `window.island.cfg/onb.invoke(name, ...)`)
- `cfg.sections() → SectionInfo[]`
- `cfg.export() → { ok:true, path, count } | { ok:false, canceled? | error? }`: main mở hộp thoại Lưu (mặc định thư mục Tải xuống). Renderer KHÔNG truyền đường dẫn.
- `cfg.import(opts?)`: không đối số → main mở hộp thoại Mở (≤ 256 KiB); `{ text }` → nhập từ JSON dán vào. Trả `{ ok, patch, accepted, skipped }` hoặc `{ ok:false, canceled | error }`. KHÔNG tự ghi: renderer hiển thị tóm tắt rồi gọi `settings:set(patch)`.
- `cfg.resetSection(id) → { ok, patch, changed }`, `cfg.resetAll(true) → { ok, patch, changed }` (phải truyền đúng `true`). Renderer áp bằng `settings:set(patch)`.
- `onb.presets() → PresetDef[]`; `onb.applyPreset(ids) → { ok, ids, patch }`. Patch gồm `modules` (chỉ true), `tabOrder`, `hiddenTabs`, `features.profiles.builtinPatch`; tab ngoài preset chỉ bị ẨN khi người dùng chưa từng sắp/ẩn tab (lần chạy đầu).
- `onb.tryNotification() / tryMeeting() / tryMusic() → { ok, expiresAt } | { ok:false, error:"unavailable" }`: một hoạt động giả, nhãn "Thử: …"/"Test: …", `persistent:false`, hết hạn sau 8 s, gỡ hẳn sau 8,25 s; chống bấm dồn (400 ms); không phát tiếng, không ghi hộp thư/lịch, không chạm nguồn thật.
- `onb.checkNotifAccess() → { state: "on" | "off" | "unknown", reason? }`: hai lần `reg query` một lần (ToastEnabled, NOC_GLOBAL_SETTING_TOASTS_ENABLED), không tiến trình thường trú. Có khóa = 0 → "off" (`toasts-disabled`); có giá trị và không khóa nào = 0 → "on"; không đọc được/không có khóa/không phải Windows → "unknown". Trên máy dev của tôi cả hai khóa vắng mặt (mặc định Windows) nên trả "unknown": UI nên coi "unknown" là "chưa rõ, hãy bấm Thử ngay" chứ không báo lỗi. Không kiểm được Chế độ tập trung/Không làm phiền và cài đặt theo từng ứng dụng.

## Kiểm thử
Chạy thật (✅): `npx vitest run tests/cfg` → 3 file, 61 test đạt (presets 15, settings-export 29, features 17). `npm run typecheck` ✅.
- Test thuộc tính: nhồi 21 mẫu khóa (sk-ant, Bearer JWT, ghp_, xoxb, AIza, ya29, GOCSPX, AKIA, URL lịch bí mật `private-…/basic.ics`, `?token=`, user:pass@, đường dẫn Windows/UNC/Unix, email…) ×3 vào MỌI trường chuỗi của Settings và features (kể cả trường không được xuất) rồi kiểm không lọt; thêm 200 vòng ngẫu nhiên hạt giống cố định.
- Test kiểm mọi id preset là thật: module từ `DEFAULTS.modules`, tab từ `allDockTabs()` (import thật `dock-tabs`), hồ sơ từ `profile-types`. Test vòng xuất/nhập giữa hai máy áp bản vá bằng `mergeFeatures` thật; test đặt lại kiểm bí mật/tài khoản/dữ liệu sống sót.
- Chưa chạy (⚠️): không thử qua cửa sổ Electron thật (hộp thoại Lưu/Mở được giả bằng `vi.mock("electron")`); chưa thấy hoạt động thử hiện trên island thật (đã kiểm qua `ModuleHost` + `arbitrate` thật nhưng không có renderer). Chưa chạy toàn bộ vitest (luật chung).

## Giới hạn
- Không xuất: hồ sơ tự tạo, tinh chỉnh hồ sơ dựng sẵn (`builtinPatch`), danh sách cá nhân (VIP, ứng dụng tắt tiếng, từ khóa, môn học, bí danh phiên), quy tắc quyền, bộ chuyển đổi agent, cài đặt từ xa, hộp thư, ghi chú. Đây là chủ đích (chuyển máy không kèm dữ liệu riêng).
- Chuỗi chứa URL/email/đường dẫn/chuỗi liền ≥ 32 ký tự bị coi là nhạy cảm và bị bỏ cả khi vô hại (ưu tiên an toàn).
- Mục "agent" đặt lại `approveFromIsland` về tắt (hướng an toàn). Đặt lại mục thông báo xóa cả `mirrorConsent` (thu hồi đồng ý).
- Module thử `onb-try` hiện trong `host.status()` (không có công tắc trong Cài đặt vì không nằm trong `settings.modules`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `src/main/features/index.ts`:
```ts
import * as cfg from "./cfg";
import * as onb from "./onb";
// trong FEATURES:
{ id: "cfg", prefixes: ["cfg:"], register: cfg.register }, // M7
{ id: "onb", prefixes: ["onb:"], register: onb.register }, // M7
```
2. `src/main/preload.ts`: thêm `"cfg", "onb"` vào `NAMESPACES` (test `tests/rails/ipc-registry.test.ts` bắt buộc). `global.d.ts`: khai báo `window.island.cfg` và `window.island.onb` kiểu `{ invoke(name: string, ...args: unknown[]): Promise<any>; on(...) }` như các namespace khác (kiểu kết quả theo phần API ở trên; có thể export kiểu `SectionInfo`, `ImportResult`, `ResetResult`, `PresetPatch` từ `src/core/settings-export.ts`/`presets.ts`).
3. `src/renderer/i18n.ts` (hoặc `i18n/cfg.ts`): tạo khóa `cfg.sec.<id>` từ `SECTION_I18N` (16 mục: general, position, timer, controls, appearance, notifications, inbox, calendar, profiles, media, agent, assistant, hotkeys, privacy, modules, advanced). Nhãn nút/thông báo của UI (Xuất, Nhập, Đặt lại mục, Đặt lại tất cả, lý do bỏ qua) do agent settings-ux/onboarding tự thêm.
4. Khi thêm mảnh `ui` và `pairing` vào `FRAGMENTS`: `ui` tự được xuất/nhập/đặt lại theo `FEATURE_EXPORT.ui` và mục `position`, `appearance`, `notifications`, `hotkeys`; `pairing` bị loại hẳn (`NEVER_NS`). Nếu `ui` đổi tên trường, sửa `FEATURE_EXPORT.ui` và `SECTIONS`. Test `tests/cfg/settings-export.test.ts` kiểm đường dẫn `FEATURE_EXPORT` tồn tại trong mặc định (trừ `ui` khi chưa đăng ký; sau khi đăng ký ns `ui` test sẽ kiểm luôn).
5. Áp bản vá: renderer gọi `settings:set(patch)` (đã có `sanitize` + `mergeFeatures`). Bản vá `features.<ns>` chứa nguyên giá trị các khóa gốc đã đổi (mergeFeatures chỉ gộp nông theo khóa gốc), nên đừng gộp sâu thêm ở renderer.
6. `ModuleHost.status()` sẽ có id `onb-try`: trang "Dữ liệu của bạn"/trạng thái module nên bỏ id này (hoặc bỏ id bắt đầu bằng `onb-`). Tùy chọn: nếu muốn không đăng ký module ngầm, thêm vào `ModuleHost` một hàm công khai `emitFor(moduleId, activity)` rồi `onb.ts` dùng nó; hiện tại không cần sửa file chung.
7. Onboarding: sau `onb.applyPreset` nên gọi `settings:set` với patch rồi đặt `onboarded: true`. Nút "Thử ngay" gọi `onb.tryNotification/tryMeeting/tryMusic`; trước đó gọi `onb.checkNotifAccess` và hiện cảnh báo nếu `off`.
