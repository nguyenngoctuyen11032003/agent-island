# M7 — kế hoạch và luật chơi cho các agent

Gói 7 (Prompt mục 11) + ghép đôi điện thoại (14.3) + onboarding/Cài đặt (16.2, 16.3). Hợp đồng chung: `src/core/m7-types.ts`, `src/renderer/design/` (token + thành phần). Đọc ba thứ này trước.

## Luật chung (mọi agent)
1. Chỉ sửa file trong **vùng của mình** (bảng dưới). File chung (`App.tsx`, `Expanded.tsx` trừ khi được giao, `island.css` trừ agent island-css, `Settings.tsx` trừ agent settings-ux, `main/index.ts`, `preload.ts`, `settings.ts`, `settings-fragments/index.ts`, `features/index.ts`, `modules/index.ts`, `tabs-registry.ts`, `i18n.ts`, `global.d.ts`, `m7-types.ts`, `package.json`, README…) **do người tích hợp sửa**: ghi đoạn code cần thêm vào mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong `NOTES/<vùng>.md`.
2. Tính năng mới mặc định TẮT hoặc ở mức nhẹ nhất; **giữ nguyên hành vi đang ổn định** (di chuyển sang token không được đổi diện mạo trừ khi nói rõ).
3. Không đổi giấy phép, không telemetry, không mạng ngoài, không lưu khóa/token vào repo/log, không đổi `UPDATE_PUBLIC_KEY`, không thêm phụ thuộc npm (nếu thật cần, ghi vào NOTES kèm giấy phép, KHÔNG tự cài).
4. CSS: dùng `var(--ai-*)`; **không viết cứng #hex/rgb()/px cho màu và khoảng cách trong code mới**; chỉ animate `transform` và `opacity`; lớp CSS mới có tiền tố riêng của vùng (không trùng lớp lõi — `tests/integrate/cross-check.test.ts`).
5. Mọi nút chỉ có icon phải có `aria-label` + tooltip (dùng `IconButton`). Không emoji/ký tự đặc biệt làm icon. Chuỗi hiển thị qua i18n (vi + en), không viết cứng.
6. Test: viết test cho lõi thuần trước. **Chỉ chạy test của vùng mình + `npm run typecheck`** (không chạy toàn bộ vitest: 16 agent chạy song song sẽ làm test hiệu năng đỏ giả). Lệnh (Bash): `D=$(pwd -W | sed 's#^d:#D:#'); cd "$D" && npx vitest run tests/<vùng>`.
7. Commit tiếng Việt (`feat(...)`, `test(...)`, `docs(...)`), **không ghi công AI, không Co-Authored-By**. Đẩy: `git push origin HEAD:feat/<tên-nhánh>`. Không mở PR, không merge, không `push --force`.
8. Cuối việc viết `NOTES/<vùng>.md`: đã làm, đã chạy thật (✅) hay chưa (⚠️), API, giới hạn, YÊU CẦU CHO NGƯỜI TÍCH HỢP. Chỉ ghi ✅ khi đã chạy thật.
9. Không động bản Agent Island đã cài của người dùng, `~/.claude`, `~/.codex`, `~/.agent-island`. Nếu thử app thật: `AGENT_ISLAND_HOME` + `--user-data-dir` tạm, cổng khác, thoát bằng CDP `Browser.close`.

## Vùng (mỗi vùng một nhánh `feat/ui-<tên>`)
| Nhánh | Sở hữu |
| --- | --- |
| ui-design | `src/renderer/design/**` (trừ tokens.css chỉ được THÊM token, không đổi tên/xóa), `tests/design/**`, `NOTES/design-system.md` |
| ui-views | `src/core/island-view.ts`, `src/renderer/island/**`, `src/renderer/styles/island-views.css`, `tests/island-views/**` |
| ui-input | `src/core/gestures.ts`, `src/renderer/input/**`, `src/main/input/**`, `src/main/features/input.ts`, `src/renderer/styles/input.css`, `tests/input/**` |
| ui-place | `src/core/placement.ts`, `src/main/placement/**`, `src/main/features/place.ts`, `src/renderer/placement/**`, `tests/placement/**` |
| ui-a11y | `src/core/contrast.ts`, `src/renderer/a11y/**`, `src/renderer/styles/a11y.css`, `tests/a11y/**` (kể cả test tĩnh quét aria-label của nút icon) |
| ui-agents | AgentsTab, Notice, Timeline, UsageRings, `permq/**`, `perm/**`, `adapters/**`, `remote/**`, `agents/**`, CSS agentx/perm/permq/adapters/remote |
| ui-assistant | AssistantTab, `assistant/**`, Markdown, Launcher.tsx, launcher.css, CSS assistant*.css |
| ui-inbox | InboxTab, `inbox/**`, CalendarTab, `calendar/**`, TodayTab, NotificationsTab, `profiles/**`, CSS inbox/calendar*/today/profiles |
| ui-media | MediaTab, `media-extras/**`, ControlsTab, `controls/**`, MirrorTab, SystemTab, ShelfTab, ToolsTab, PeekView, `ent/**`, Chips, UpdateNotice, shelf.css, CSS ent/controls/peeks/media-extras/updates |
| ui-island | `island.css`, Pill, Home, Wave, Expanded (dock/khung), `live-motion.ts` |
| ui-settings | Settings.tsx, settings.css, settings-ui.tsx, `settings-tabs/**`, ThemePicker, TabsEditor, HotkeyInput |
| ui-cfg | `src/core/settings-export.ts`, `src/core/presets.ts`, `src/main/features/{cfg,onb}.ts`, `tests/cfg/**` |
| ui-onboarding | Onboarding.tsx, `src/renderer/onboarding/**`, `tests/onboarding/**` |
| ui-pair-core | `src/core/pairing.ts`, `src/main/phone/store.ts`, `tests/pairing/**` |
| ui-pair-net | `src/main/phone/{tls,net,server,page}.ts` (+ web điện thoại), `tests/pair-net/**`; KHÔNG sửa `src/main/phone.ts` cũ |
| ui-pair-ui | `src/renderer/phone/**`, `src/renderer/PhoneSection.tsx`, `tests/pair-ui/**` |
| ui-gates | `scripts/visual/**`, `tests/design-gates/**`, `docs/visual-baseline/**`, `NOTES/visual-regression.md` |

Phụ thuộc: ui-pair-net viết theo `PairingCoreApi` (m7-types.ts) với bản giả trong test; ui-pair-core hiện thực nó. ui-views không nối vào App.tsx (người tích hợp nối theo hướng dẫn trong NOTES).
