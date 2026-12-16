# Phase 0 — Báo cáo + hướng dẫn dùng điểm mở rộng

Phase 0 đã vào `main` qua PR #2 (`be23d6c`); phần sửa theo review nằm ở nhánh `fix/phase0-review` (worktree `../wt-phase0`).
Thiết kế: `NOTES/phase0-spec.md`, quyết định: `docs/adr/0001-phase0-extension-points.md`, sở hữu: `OWNERSHIP.md`.

## Agent A–H: bắt đầu thế nào

```
git worktree add ../wt-<slug> -b feat/<slug> main     # SAU khi chore/phase0-rails đã merge vào main
# … làm việc, commit …
npm run typecheck && npm test && npm run build
node scripts/check-ownership.mjs <chữ-cái-hoặc-slug>
```

## Công thức (thay đúng file stub của bạn, không sửa registry)

**Chuỗi giao diện** — `src/renderer/i18n/<ns>.ts`
```ts
export default defineNs({ vi: { today: "Hôm nay" }, en: { today: "Today" } }); // thiếu khóa en → lỗi typecheck
// dùng: const t = useT(); t("calendar.today")
```

**IPC main** — `src/main/features/<f>.ts`
```ts
export function register(ctx: FeatureContext) {
  ctx.handle("calendar:list", (_e, day) => { if (typeof day !== "number") return []; return list(day); });
  ctx.send("calendar:changed", items);            // → island; ctx.broadcast(...) → mọi cửa sổ
}
```
`register()` nên đồng bộ: mọi feature đăng ký SONG SONG, quá 5 s → bị đánh dấu lỗi (việc chậm như mạng/PowerShell để chạy nền sau).
Handler ném lỗi → registry ghi log kèm id feature rồi trả lỗi cho renderer. Nghe đổi cài đặt:
`ctx.onSettings((next, prev) => { if (fragmentOf(next, calendar) !== fragmentOf(prev, calendar)) reschedule(); })`.
Kênh ngoài tiền tố / trùng kênh cũ → feature bị đánh dấu lỗi (⚠ ở Cài đặt › Tính năng), các kênh của nó bị gỡ, app vẫn chạy.

**IPC renderer** — khai báo kiểu ở `src/renderer/types/<ns>.d.ts`, gọi qua `src/renderer/ipc-ns.ts`
```ts
interface IslandApi { calendar: { methods: { list(day: number): Promise<Item[]> }; events: { changed: Item[] } } }
await api("calendar").list(0);
useEffect(() => onEvent("calendar", "changed", setItems), []);
```

**Cài đặt** — `src/main/settings-fragments/<ns>.ts`
```ts
const calendar = defineFragment({ ns: "calendar", defaults: { remindMin: 5 },
  validate: (raw, fb) => { const r = record(raw); return { remindMin: int(r.remindMin, 0, 60, fb.remindMin) }; } });
// main: fragmentOf(settings, calendar).remindMin · renderer: settings.features.calendar · lưu: setFeature("calendar", { remindMin: 10 })
```
Không lưu secret ở đây (dùng `safeStorage`). Tab island đọc được qua `snap.settings.features.<ns>`.
**Lưu ý:** stub `validate` trả thẳng `fallback` nên MỌI lần ghi vào ns đó bị bỏ qua cho tới khi chủ ns viết validate thật
(ví dụ trang Cài đặt Trợ lý của B chỉ lưu được sau khi A định nghĩa trường trong `settings-fragments/assistant.ts`).
Namespace bản này không biết (của nhánh khác dùng chung `~/.agent-island`) được giữ nguyên khi lưu.

**Trang Cài đặt** — `src/renderer/settings-tabs/<ns>.tsx`: `export const tab: SettingsTabDef = { id, label, icon, c1, c2, Component }`.
`id` trùng trang có sẵn (vd `"assistant"`) → chèn cuối trang đó; khác → trang mới. Dùng `Group/Row/Toggle/Num/TextIn/Slider` từ `../settings-ui`.
Component được bọc `FeatureBoundary`: lỗi render chỉ hiện ⚠ + "Thử lại" ở phần của bạn.

**Tab island** — `src/renderer/tabs/<ns>.ts`: `export const tabs: IslandTabDef[] = [{ id, icon, label, show, Component, tall? }]`.
`id` trùng trang có sẵn (`CORE_VIEWS`) hoặc tab khác → bị bỏ qua (báo console). Component được bọc `FeatureBoundary`. Mở bằng main: `island.webContents.send("open-tab", id)` (người tích hợp).

**Module nền** — file module của bạn: `export const mainModule: MainModule | null = { id: "<id trong modules/index.ts>", … }`.
Mặc định tắt; người dùng bật ở Cài đặt › Tính năng (hàng chỉ hiện khi `mainModule` khác null).

**CSS** — `src/renderer/styles/<ns>.css`, class có tiền tố riêng, dùng biến theme có sẵn. Nạp ở cả island và cửa sổ Cài đặt.

**Trợ lý (A/B)** — hợp đồng `src/core/provider-types.ts`. Chạy dev với `AGENT_ISLAND_MOCK_CHAT=1` để có
`chat:providers`, `chat:models`, `chat:mock-run` (phát `chat:stream` giả) từ `src/main/providers/mock.ts`; A thay `features/providers.ts` khi xong.

## Đã làm
| Việc | Kết quả |
|---|---|
| git init, baseline trên `main`, NOTES/, tests/<agent>/ | ✓ `dc0dcfa` |
| Baseline install/typecheck/test/build | ✓ xanh, không cần sửa (NOTES/baseline.md) |
| i18n gộp + 10 namespace + test vi/en | ✓ |
| IPC registry + 8 stub feature + cầu `window.island.<ns>` + kiểu renderer | ✓ |
| Settings fragments (`settings.features.<ns>`) + 8 stub | ✓ |
| Trang Cài đặt + tab island + CSS theo tính năng | ✓ |
| Danh sách module (7 stub, mặc định tắt) | ✓ |
| Hợp đồng provider + MockProvider | ✓ |
| OWNERSHIP.md + check-ownership.mjs | ✓ |
| CI GitHub Actions | ✓ (file), chưa chạy trên GitHub |

Sau Phase 0 (đã gồm sửa theo review): typecheck ✓, `npm test` 30 file / 317 test ✓ (baseline 23 / 262), `npm run build` ✓.

## Kiểm thử thủ công đã chạy (Windows 11, app thật, dữ liệu cô lập)
`USERPROFILE`/`APPDATA` trỏ vào thư mục tạm + `--user-data-dir` riêng + cổng 47699, `AGENT_ISLAND_MOCK_CHAT=1`,
đọc qua DevTools protocol:
- Cả cửa sổ island và Cài đặt có 11 namespace `window.island.<ns>`; `chat.invoke("providers")` → 2 provider mock;
  `chat.invoke("models","codex")` → `["mock-codex"]`; `chat.invoke("mock-run", …)` → island nhận
  `start,thinking,delta×7,usage,done` qua `chat:stream`.
- `calendar.invoke("list")` → "No handler registered" (stub rỗng, đúng); `calendar.invoke("../evil")` bị preload từ chối.
- `config.json` có `features.calendar.junk` → nạp thành `{}`; `featureErrors` rỗng; module mới `=false` và không đăng ký.
- Trang Cài đặt vẫn 7 mục, Tính năng vẫn 8 hàng như baseline; không ErrorBoundary.

Lần 2 — điền tạm mục THẬT vào stub calendar/controls (không commit) rồi chạy app cô lập:
- Tab island cố ý ném lỗi → chỉ phần tab hiện "⚠ Tính năng này gặp lỗi · Thử lại", dock và island vẫn chạy.
- Tab bình thường render, đọc được `snap.settings.features.calendar`.
- `calendar:get` trả `{n:1}`; `settings:set` n=7 → sự kiện `calendar:changed {n:7}`; n=99 → validate kẹp còn 10;
  đổi cài đặt khác (`sound`) không phát sự kiện. Bật module calendar → `running`, `data.calendar` có trong snapshot.
- Trang Cài đặt cố ý ném lỗi → chỉ phần đó hiện ⚠; trang mới chen đúng trước "Riêng tư & dữ liệu".
- `config.json` có namespace lạ `otherBranch` → vẫn còn sau khi lưu.

## Chưa kiểm chứng
- Workflow CI trên GitHub (chưa thấy chạy lần nào trên remote).
- `npm run dist` (NSIS) — không thuộc Phase 0.

## Lưu ý cho người dùng / người tích hợp
1. **Thư mục chính `Agent_Island/` đang có thay đổi chưa commit không thuộc Phase 0** (nút mở rộng/thu nhỏ khung trợ lý:
   `App.tsx`, `AssistantTab.tsx`, `icons.tsx`, `liveBus.ts`, sửa lúc 14:10 sau commit baseline) và một bản Agent Island đang chạy từ đó.
   Phase 0 không đụng vào. Khi merge sẽ xung đột nhẹ ở `App.tsx` dòng `const tall = …`: giữ cả hai điều kiện
   `(view === "assistant" && aiWide) || !!findTab(view)?.tall`. `AssistantTab.tsx` thuộc Agent B — nên commit thay đổi đó trước khi B bắt đầu.
2. `settings.features.assistant` do A định nghĩa trường (main), B hiển thị ở trang Cài đặt — hai bên thống nhất qua NOTES.
3. C không được dùng lại `codex:install`/`codex:uninstall`; F không dùng lại `media:cmd`/`media:seek` (registry từ chối).
4. Agent ghi nguồn tham khảo Quiera vào `NOTES/<slug>.md`; G/người tích hợp gộp vào `THIRD_PARTY_NOTICES.md`.
