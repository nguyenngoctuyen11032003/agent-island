# ux-set-frame — khung trang Cài đặt (UX-A)

Nhánh `feat/ux-set-frame`. Đã đẩy hai lần: (1) tách khối lõi, (2) khung (alias, nhóm, nhãn, mốc mục, đặt lại, tìm kiếm).

## AI SỞ HỮU TỆP NÀO (để không đụng nhau)

| Tệp | Chủ |
|---|---|
| `Settings.tsx`, `settings-model.ts`, `settings-i18n.ts`, `settings-modules.ts`, `settings-hues.ts`, `settings-jump.tsx`, `settings-tabs/{index,types,ctx,sec}.ts(x)`, `priv/model.ts`, `core/priv-connections.ts`, `tests/settings-ui/*` | **ux-set-frame** |
| `settings-tabs/hook-claude.tsx`, `agents.tsx`, `codex.tsx`, `i18n/{agents,codex,adapters,remote,perm}.ts`, `perm/**`, `adapters/**`, `remote/**`, `PhoneSection.tsx` | **ux-set-agent** |
| `settings-tabs/assistant-core.tsx`, `voice-core.tsx`, `assistant.tsx`, `i18n/assistant.ts`, `assistant/SafetyPanel.tsx`, `MicTest.tsx` | **ux-set-assist** |
| `settings.css`, `settings-ui.tsx`, `design/tokens.css` | ux-set-visual |

Cần sửa tệp của chủ khác: ghi yêu cầu vào NOTES của mình, không sửa thẳng.

## GIAO DIỆN GIỮA CÁC TỆP

### `settings-tabs/ctx.ts` — `SettingsCtx`
Một object do `Settings.tsx` dựng mỗi lần vẽ: `s` (cài đặt lõi), `d` (toàn bộ settings:get), `L`/`vi`, `set(patch)`, `load()`, `run(id, fn)` + `busy`, `setMsg`, `failText`, `ts`, `dv`, `dh`, `working`, `pctOf`, `cli`, `voice`/`refreshVoice`, `tts`/`setTts`/`ttsTest`/`setTtsTest`, `models`/`setModels`, `key`/`setKey`/`saveKey`, `hook(fn)`. Kiểu `S`, `Data`, `VoiceStatus`, `TtsStatus`, `CliStatus` cũng ở đây (đã chuyển khỏi Settings.tsx). Cần thêm trường: ghi yêu cầu cho ux-set-frame.

Mọi tab nhận nó qua **`SettingsTabProps.ctx`** (types.ts) — `agents.tsx`/`assistant.tsx` gọi các khối lõi bằng `p.ctx`.

### Ba khối lõi (hàm thuần `(c: SettingsCtx) => ReactNode`)
- `AssistantCore(ctx)` — Group "Kết nối Claude" (cách kết nối CLI/API, Claude CLI, model, tra web, API key, kèm trạng thái agent, giới hạn token).
- `VoiceCore(ctx)` — hai Group: "Nhận dạng giọng nói" và "Giọng đọc tiếng Việt (offline)".
- `HookClaude(ctx)` — Group "Hook Claude Code" (trạng thái, cài/gỡ, Allow/Deny trên island).

**GỌI NHƯ HÀM** (`{AssistantCore(ctx)}`), KHÔNG viết `<AssistantCore />`, và KHÔNG dùng hook bên trong: `collectEntries` (tìm kiếm) không đi vào thành phần hàm, còn gọi hàm thì thấy từng `Row`. Cần trạng thái mới: thêm vào Settings.tsx + SettingsCtx (xin ux-set-frame) hoặc dùng một thành phần con riêng (khi đó hàng đó không tìm kiếm được trừ khi có `index`, xem dưới).

### Trang `assistant` (lõi, Settings.tsx) hiện vẽ theo thứ tự
`AssistantCore` → mốc `sec("voice")` → `VoiceCore` → (tạm) `HookClaude` nếu `HOOK_IN_AGENTS_TAB === false` → rồi tab `assistant.tsx` (vẽ ở cuối như trước).
ux-set-assist: muốn đổi thứ tự/gộp một hàng Model/Provider thì sửa trong `assistant-core.tsx`/`assistant.tsx`; thứ tự giữa ba phần trên do Settings.tsx quyết định (xin ux-set-frame nếu cần khác).

### Trang `agents` (không phải trang lõi: chỉ có tab `agents.tsx`)
Toàn bộ nội dung do `agents.tsx` vẽ (ux-set-agent), gồm gọi `HookClaude(p.ctx)` ở mục Claude Code. **Cờ chuyển giao:** `HOOK_IN_AGENTS_TAB` trong `hook-claude.tsx` (đang `false`: Settings.tsx còn vẽ nhóm hook ở cuối trang Trợ lý để không mất tính năng). Khi `agents.tsx` đã tự vẽ `HookClaude(p.ctx)` thì đặt `true` (cùng commit) — trang Trợ lý sẽ thôi vẽ.
Tab `codex` (id cũ): `PAGE_ALIAS.codex → agents`; không còn là trang ở thanh bên, và **tab `codex.tsx` vẫn được vẽ ở CUỐI trang Agent** cho tới khi nội dung của nó được gộp vào `agents.tsx`. Khi gộp xong: `codex.tsx` xuất thành phần (ví dụ `CodexSettings`) cho `agents.tsx` dùng và đổi `export const tab = null` (index.ts lọc giá trị rỗng) để khỏi vẽ hai lần. `tests/codex/trust-copy.test.ts` đọc codex.tsx: giữ tệp.

### Mốc mục `sec(id, label)` — `settings-tabs/sec.tsx`
`{sec("codex", "Codex")}` đặt NGAY TRƯỚC `Group` đầu của mục (phần tử cao 0, con trực tiếp của vùng trang, không bọc Group nên CSS `.pane > *` giữ nguyên). Dùng cho:
1. alias cuộn tới đúng mục (`#voice` → `assistant` mốc `voice`; `#codex` → `agents` mốc **`codex`** — ux-set-agent PHẢI đặt `sec("codex", …)` trước nhóm Codex);
2. **thanh nhảy cố định** (`settings-jump.tsx`): tự liệt kê mọi mốc đang có trong trang, từ 2 mốc trở lên mới hiện, nằm trong vùng dính trên cùng cùng ô tìm kiếm. Mốc cho trang Agent theo audit: `chung` (Allow/Deny, quy tắc luôn cho phép + nhật ký, tóm tắt & cảnh báo, ẩn phiên cũ, im lặng sau), `claude` (HookClaude), `codex`, `khac` (agent khác), `tu-xa` (từ xa & điện thoại). `id` chữ thường không dấu/gạch ngang, `label` là chuỗi đã dịch (dùng i18n của tệp mình).

### Tìm kiếm từng hàng của tab — `SettingsTabDef.index?(p)`
`collectEntries` không đi vào thành phần hàm; tab muốn tìm được từng hàng khai báo `index` trong `tab` (hàm thuần, không hook) trả cây `Row`/`Group` đúng thứ tự trên màn hình (có thể gọi lại các khối thuần như `HookClaude(p.ctx)`). Tiêu đề hàng trong `index` phải trùng tiêu đề thật (neo = slug(tiêu đề)); neo trùng tên đánh số `x#2` theo thứ tự xuyên suốt trang (hàng lõi, rồi hàng của từng tab theo thứ tự đăng ký). Không khai báo thì trang chỉ tìm được ở mức trang (từ khóa trong `PAGE_KEYWORDS`).

### Alias — `settings-model.ts`
`PAGE_ALIAS = { voice → assistant›voice, codex → agents›codex }`, `resolveRoute(hash, ids)`, `pageOfTab(id)`. Kênh `app:settings` chỉ nhận `/^#[a-z]+$/` nên khóa alias chữ thường. Nơi gọi cũ (`LiveView.tsx` `#voice`, `AssistantView.tsx` `#assistant`, `priv` `settingsPage: "voice"|"agents"`) vẫn chạy, KHÔNG phải sửa.

### Đặt lại mục — `SECTION_OF_PAGE`
`general→general, features→modules, tools→timer, appearance→appearance, notify/peeks→notifications, inbox→inbox, calendar→calendar, profiles→profiles, ent→media, controls→controls, assistant→assistant, agents→agent, hotkeys→hotkeys, privacy→privacy, advanced→advanced`. Id mục trong `core/settings-export.ts` KHÔNG đổi. Trang không có mục (Giới thiệu, Sao lưu, Cập nhật, Sức khỏe, Hoạt động trực tiếp) không có nút.

## ĐÃ LÀM
- Tách `AssistantCore`/`VoiceCore`/`HookClaude` + `SettingsCtx` (commit riêng, không đổi hành vi; thêm `aria-label` cho ô chọn ngôn ngữ nói).
- Nhóm `agent` đổi nhãn "AI & Agent" / "AI & Agents" (id giữ); thanh bên bỏ trang `voice` và `codex`; trang "Trợ lý AI" (nhãn mới) chứa Giọng nói.
- Nhãn module: "Theo dõi Claude Code", "Theo dõi Codex", "Trợ lý AI (Claude/Codex) + giọng nói".
- `SECTION_OF_PAGE` + nút "Đặt lại mục này" cho mọi trang có mục tương ứng (trước chỉ ~vài trang).
- Từ khóa tìm kiếm của Voice/Codex gộp vào trang đích; chỉ mục tìm kiếm theo hàng cho khối lõi và cho tab có `index`.
- Thanh nhảy trong trang (tự dựng từ mốc `sec`).
- Test: `tests/settings-ui/frame.test.ts` mới (alias, SECTION_OF_PAGE, nhãn module, khối lõi tìm được hàng, neo xuyên khối); sửa `i18n.test.ts`, `static.test.ts`; `tests/a11y/baseline.json` hạ (đã sinh lại, chỉ giảm).

## ĐÃ CHẠY THẬT
- ✅ `npm run typecheck`; vitest các vùng settings-ui, a11y, design-gates, rails, integrate, priv, cfg, codex, agentx, assistant-ui, perm-rules, adapters, pair-ui: 93 tệp / 1764 test đạt.
- ✅ Chạy app cô lập (CDP, dữ liệu tạm): thanh bên còn 21 trang, nhóm "AI & Agent" = Trợ lý AI + Agent; `app:settings` với `#voice` mở Trợ lý AI và cuộn tới mốc `voice`, `#codex` mở Agent, `#assistant`/`#agents` đúng trang; tìm "chen ngang" ra hàng "Nói chen ngang" (Trợ lý AI › Giọng đọc tiếng Việt). Ảnh `settings-14` (Trợ lý AI) và `settings-15` (Agent) xem bằng mắt: không vỡ bố cục.
- ⚠️ Thanh nhảy chưa kiểm bằng mắt vì trang Agent chưa có mốc `sec()` (chờ ux-set-agent); logic đọc DOM đã chạy nhưng ẩn khi < 2 mốc.
- ⚠️ Chưa chụp lại ảnh chuẩn (theo yêu cầu).

## GIỚI HẠN
- Nút "Đặt lại mục này" của trang `notify` chỉ đặt lại mục `notifications` (âm báo, tự thu, peeks); nhóm "Tập trung & ghi chú" cùng trang thuộc mục `timer` nên không bị đặt lại (cần đổi cách chia mục trong settings-export nếu muốn khớp 100%).
- `staleSec` ("Coi là im lặng sau") và "Âm báo khi agent cần bạn" vẫn ở trang Thông báo: chuyển sang Agent › Chung là việc của ux-set-agent (hàng này nằm trong Settings.tsx; nếu họ cần thì báo ux-set-frame gỡ khỏi trang Thông báo, hoặc cung cấp `AgentGeneral(ctx)` khối thuần).
- `priv/model.ts` / `core/priv-connections.ts` không phải sửa: `voice`/`agents` vẫn resolve qua alias (có test).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
- Ảnh chuẩn `docs/visual-baseline`: thanh bên bớt 2 trang (voice, codex) nên chỉ số `settings-NN` lệch từ trang 14; chạy `npm run visual:update` sau khi gộp cả 3 nhánh và cập nhật manifest/hash (`tests/design-gates/frame-stats.test.ts` cố định id ảnh). Mình KHÔNG chụp lại.
- ux-set-visual: thanh nhảy dùng lớp `seg jump-bar` (đã có kiểu `.seg`; hiện chỉ gắn `flex-wrap: wrap` nội tuyến). Nếu muốn dính/đệm riêng thêm quy tắc `.jump-bar` trong settings.css.
- ux-set-agent: nhãn trang trong i18n/agents.ts (`agents.page`: "Agent"/"Agents") trùng tên nhóm; gợi ý "Theo dõi agent" / "Agent monitoring" nếu muốn khác tên nhóm "AI & Agent" (mình không sửa tệp đó).
