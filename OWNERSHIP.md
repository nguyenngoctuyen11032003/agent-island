# Bảng sở hữu file (Phase 0)

Nguồn: PROMPT A–H trong `PROMPTS_HOAN_THIEN_AGENT_ISLAND.md` + các file stub Phase 0 đã tạo cho từng agent.
Máy đọc được: `scripts/check-ownership.mjs` phân tích các khối ```files``` dưới đây — sửa định dạng cẩn thận.

```
node scripts/check-ownership.mjs <agent> [nhánh]     # agent = chữ cái (D), slug (calendar) hoặc nhánh (feat/calendar)
```

Quy ước mẫu: `**` = mọi cấp thư mục, `*` = một cấp, `{a,b}` = lựa chọn, hậu tố ` (new)` = chỉ được THÊM file mới.

## File chung — CHỈ Phase 0 và người tích hợp (Prompt I) được sửa

`src/main/index.ts`, `src/main/preload.ts`, `src/main/settings.ts`, `src/main/modules/host.ts`, `src/core/types.ts`,
`src/renderer/App.tsx`, `src/renderer/Expanded.tsx`, `src/renderer/Settings.tsx`, `src/renderer/island.css`, `src/renderer/settings.css`,
`src/renderer/i18n.ts`, `package.json`, `package-lock.json`, `electron-builder.yml`, `README.md`, `OWNERSHIP.md`,
và các bộ gộp Phase 0: `src/main/ipc-registry.ts`, `src/main/features/index.ts`, `src/main/settings-fragments/{index,types,validate}.ts`,
`src/main/modules/index.ts`, `src/renderer/tabs-registry.ts`, `src/renderer/settings-tabs/{index,types}.ts`, `src/renderer/settings-ui.tsx`,
`src/renderer/ipc-ns.ts`, `src/renderer/FeatureBoundary.tsx`, `src/renderer/settings-main.tsx`, `src/renderer/main.tsx`, `src/renderer/global.d.ts`, `src/renderer/i18n/define.ts`, `scripts/check-ownership.mjs`, `scripts/ownership-lib.mjs`, `tests/rails/**`.

Cần đổi file chung → ghi đoạn code vào mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong `NOTES/<slug>.md`.

Khác với prompt (cố ý): A, B, H được sửa thêm các test CÓ SẴN của file mình sở hữu (`tests/assistant.test.ts`,
`tests/chat-*.test.ts`, `tests/markdown-speech.test.ts`, `tests/{reducer,arbiter,…}.test.ts`) — để sửa code không bị chặn bởi test cũ.
Nhánh phụ `feat/<slug>-…` hoặc `feat/<slug>/…` được tính là của agent đó.

File không thuộc ai (ví dụ `src/core/speech.ts`, `src/main/window.ts`, `src/main/modules/media.ts`): coi như file chung.

## Chung — mọi agent đều được tạo/sửa

```files
NOTES/{slug}.md
NOTES/{slug}-*.md
docs/adr/{slug}-*.md
```

Ghi nguồn tham khảo Quiera vào `NOTES/<slug>.md` (mục "Nguồn tham khảo"); Agent G / người tích hợp gộp vào `THIRD_PARTY_NOTICES.md`.

## A · providers

- Nhánh: `feat/providers`
- IPC: `chat:*`, `providers:*` (kênh chat:* cũ nằm trong src/main/chat.ts; kênh mới đăng ký trong features/providers.ts)
- Lưu ý: `src/core/provider-types.ts` chỉ được THÊM, không đổi chữ ký; `src/core/chat-types.ts` chỉ phần Phase 0 đã chốt.

```files
src/main/providers/**
src/main/modules/assistant.ts
src/main/chat-controller.ts
src/main/chat.ts
src/main/chat-store.ts
src/core/chat-types.ts
src/core/provider-types.ts
src/main/features/providers.ts
src/main/settings-fragments/assistant.ts
tests/providers/**
tests/assistant.test.ts
tests/chat-controller.test.ts
tests/chat-store.test.ts
```

## B · assistant-ui

- Nhánh: `feat/assistant-ui`
- IPC: không (dùng kênh chat của Agent A qua window.island.chat theo hợp đồng src/core/provider-types.ts)

```files
src/renderer/assistant/**
src/renderer/AssistantTab.tsx
src/renderer/Markdown.tsx
src/core/markdown.ts
src/renderer/Wave.tsx
src/renderer/i18n/assistant.ts
src/renderer/i18n/models.ts
src/renderer/styles/assistant.css
src/renderer/types/assistant.d.ts
src/renderer/settings-tabs/assistant.tsx
tests/assistant-ui/**
tests/markdown-speech.test.ts
```

## C · codex-monitor

- Nhánh: `feat/codex-monitor`
- IPC: `codex:*` (KHÔNG dùng lại `codex:install` / `codex:uninstall` đang có trong index.ts — registry sẽ từ chối)

```files
src/adapters/codex.ts
src/adapters/codex-sessions.ts
src/cli/codex-hooks-config.ts
src/cli/codex-cli.ts
hook/codex-hook.js
src/core/codex-usage.ts
src/main/features/codex.ts
src/main/settings-fragments/codex.ts
src/renderer/settings-tabs/codex.tsx
src/renderer/i18n/codex.ts
src/renderer/types/codex.d.ts
tests/codex/**
```

## D · calendar

- Nhánh: `feat/calendar`
- IPC: `calendar:*`

```files
src/main/modules/calendar.ts
src/core/ical.ts
src/core/meeting-link.ts
src/core/calendar-model.ts
src/renderer/CalendarTab.tsx
src/renderer/calendar/**
src/renderer/tabs/calendar.ts
src/renderer/styles/calendar.css
src/renderer/i18n/calendar.ts
src/renderer/types/calendar.d.ts
src/main/features/calendar.ts
src/main/settings-fragments/calendar.ts
src/renderer/settings-tabs/calendar.tsx
tests/calendar/**
```

## E · controls

- Nhánh: `feat/controls`
- IPC: `controls:*`, `mirror:*`

```files
src/main/modules/controls.ts
src/main/modules/controls-win/**
src/platform/windows-controls.ts
src/renderer/ControlsTab.tsx
src/renderer/MirrorTab.tsx
src/renderer/controls/**
src/renderer/tabs/controls.ts
src/renderer/styles/controls.css
src/renderer/i18n/controls.ts
src/renderer/types/controls.d.ts
src/main/features/controls.ts
src/main/settings-fragments/controls.ts
src/renderer/settings-tabs/controls.tsx
tests/controls/**
```

## F · peeks-media

- Nhánh: `feat/peeks-media`
- IPC: `peeks:*`, `notif:*`, `media:*` (chỉ kênh MỚI; `media:cmd`, `media:seek` cũ giữ nguyên trong index.ts)

```files
src/main/modules/peeks.ts
src/main/modules/notifications.ts
src/main/modules/lyrics.ts
src/main/modules/fullscreen-watch.ts
src/main/modules/media-extras.ts
src/core/lyrics-lrc.ts
src/core/peek-rules.ts
src/renderer/PeekView.tsx
src/renderer/NotificationsTab.tsx
src/renderer/media-extras/**
src/renderer/tabs/notifications.ts
src/renderer/styles/peeks.css
src/renderer/styles/media-extras.css
src/renderer/i18n/{peeks,notifications,media}.ts
src/renderer/types/{peeks,notifications,media}.d.ts
src/main/features/{peeks,notifications,media-extras}.ts
src/main/settings-fragments/{peeks,notifications,media}.ts
src/renderer/settings-tabs/{peeks,notifications}.tsx
tests/peeks-media/**
```

## G · release

- Nhánh: `feat/release`
- IPC: `update:*`, `platform:*`
- Đề xuất (không tự sửa) thay đổi `electron-builder.yml`, `package.json` qua NOTES.

```files
.github/**
scripts/** (new)
packaging/**
docs/releases/**
THIRD_PARTY_NOTICES.md
LICENSE
src/main/updater.ts
src/main/autostart.ts
src/main/single-instance.ts
src/main/crash-recovery.ts
src/core/semver.ts
src/core/update-verify.ts
src/renderer/UpdateNotice.tsx
src/renderer/styles/updates.css
src/renderer/i18n/updates.ts
src/renderer/i18n/platform.ts
src/renderer/types/updates.d.ts
src/main/features/release.ts
src/main/settings-fragments/updates.ts
src/renderer/settings-tabs/updates.tsx
tests/release/**
```

## H · hardening

- Nhánh: `feat/hardening`
- IPC: không

```files
src/core/{reducer,activity,arbiter,barge,danger,redact,usage,permission-info,path}.ts
src/main/{server,spool,store,permissions,phone,shelf,launch,launcher-index,paths}.ts
src/adapters/{hooks,transcript,desktop}.ts
hook/hook.js
src/cli/{hooks-config,index}.ts
src/platform/macos.ts
tests/hardening/**
tests/{arbiter,barge,hooks-config,launch,normalize,permission-info,permissions,phone,reducer,shelf,store,usage}.test.ts
NOTES/hardening-report.md
```

## Vùng của lượt M0–M1 (người tích hợp giữ, agent không sửa)

Lượt M0–M1 (nhánh tích hợp `integration/m0-m1`) thêm các vùng dưới đây. Chỉ **người tích hợp** được sửa chúng; agent khác cần đổi thì ghi vào "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong `NOTES/<slug>.md`.
Bảng này cố ý không dùng khối ```files``` và không có tiêu đề dạng `## X ·`, để `scripts/ownership-lib.mjs` vẫn chỉ thấy 8 agent A–H.

| Vùng | Ai giữ | Ghi chú |
|---|---|---|
| `src/main/index.ts` (còn ~200 dòng: khởi động và nối dây) | người tích hợp | File chung như trước. Logic đã chuyển sang `src/main/app/**`. |
| `src/main/app/**` (context, modules, snapshot, tray, actions, windows, hotkeys, settings-apply, enrich, ipc-*, perf, schedule, pointer-watch) | người tích hợp | Cùng quy tắc file chung: trạng thái dùng chung nằm ở `app/context.ts` (`ctx`). Kênh IPC mới thêm ở `app/ipc-*.ts` hoặc theo feature, không thêm vào `index.ts`. |
| `src/core/island-state.ts`, `src/core/scheduler.ts`, `src/core/perf-summary.ts` | người tích hợp | Hàm thuần, có test ở `tests/core/**`. Đổi chữ ký phải đi qua người tích hợp. |
| `tests/core/**`, `tests/paths.test.ts` | người tích hợp | Test của ba file core trên và của `src/main/app/{schedule,pointer-watch}.ts`. |
| `scripts/perf-run.mjs`, `scripts/measure-process-tree.ps1`, `NOTES/perf-baseline.md`, `NOTES/improvement-plan.md`, `NOTES/report-*.md`, `NOTES/inbox-design.md` | người tích hợp | Đo hiệu năng, kế hoạch, báo cáo, thiết kế hộp thư. |
| `src/main/integrate.ts` | người tích hợp | Cầu nối main ↔ broker (`ResLike`, `codexResponse`). Trước đây không thuộc ai. |
| `src/main/paths.ts` (`dataDir`, `AGENT_ISLAND_HOME`) | H · hardening | Giữ nguyên chủ cũ; lượt này người tích hợp chỉ thêm `dataDir()` và test. |

Việc các nhánh agent của lượt này đã sửa (đã được người tích hợp gộp, ghi lại để biết ai đụng vào đâu):

- `feat/split-index`: chỉ `src/main/index.ts` và `src/main/app/**` (không đổi hành vi).
- `feat/update-signing` (vùng G): `updater.ts`, `update-verify.ts`, `features/release.ts`, `scripts/{gen-update-key,make-update-manifest,release-check}.mjs`, `.github/workflows/release.yml`, `docs/releases/SIGNING.md`, `tests/release/**`.
- `feat/permission-robustness` (vùng H, và hai file của C): `hook/hook.js`, `src/core/{danger,redact,permission-info}.ts`, `src/main/{permissions,phone,server}.ts`, `src/adapters/hooks.ts`, `tests/hardening/**`; ngoài vùng H còn `hook/codex-hook.js` và `src/adapters/codex.ts` (vùng C). Người giữ vùng C cần xem lại hai file này.
- `feat/island-state`: chỉ `src/core/{island-state,scheduler}.ts` và `tests/core/**` (chưa nối vào app).

Điều chỉnh khi rà soát: `tests/rails/ownership.test.ts` kiểm danh sách file chung và 8 agent; thêm agent mới phải sửa cả test đó (việc của người tích hợp).

## Vùng của M2 (hộp thư hợp nhất): ba agent làm song song, người tích hợp nối

Hợp đồng chung (đã chốt, chỉ người tích hợp đổi): `src/core/inbox-types.ts`, `src/core/inbox-ipc.ts`, `src/main/inbox/source.ts`.

| Vùng | Ai giữ | File |
|---|---|---|
| M2-core (thuần) | agent core | `src/core/inbox-{normalize,decide,digest,health,remind}.ts`, `tests/inbox/core-*.test.ts` |
| M2-store (lưu trữ) | agent store | `src/main/inbox/{sqlite,migrations,crypto,store,search}.ts`, `tests/inbox/store-*.{test.ts,ts}` (kèm `store-helpers.ts`, `store-child.ts`) |
| M2-ui (giao diện) | agent ui | `src/renderer/InboxTab.tsx`, `src/renderer/inbox/**`, `src/renderer/i18n/inbox.ts`, `src/renderer/styles/inbox.css`, `src/renderer/types/inbox.d.ts`, `tests/inbox-ui/**` |
| M2-nối | người tích hợp | `src/main/features/inbox.ts`, `src/main/modules/inbox.ts`, `src/main/inbox/{service,sources/**}.ts`, `src/main/settings-fragments/inbox.ts`, đăng ký tab/feature/settings, `index.ts`, `tests/inbox/wire-*.test.ts` |

Agent không sửa file chung; cần đổi thì ghi vào `NOTES/inbox-<vùng>.md` mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

## Vùng của M3 (lịch và lịch trình): bốn agent làm song song, người tích hợp nối

Hợp đồng chung (đã chốt, chỉ người tích hợp đổi): `src/core/calendar-types.ts` (và phần `CalItem` trong `src/core/calendar-model.ts`).

| Vùng | Ai giữ | File |
|---|---|---|
| M3-ical (trình phân tích) | agent ical | `src/core/ical.ts`, `tests/calendar/ical-m3*.test.ts`, `tests/calendar/fixtures/m3/**` |
| M3-core (logic thuần) | agent core | `src/core/calendar-{remind,meeting,conflicts,timeline}.ts`, `tests/calendar/core-*.test.ts` |
| M3-providers (Google, Graph, CalDAV, OAuth) | agent providers | `src/main/calendar/**`, `tests/calendar-providers/**` |
| M3-ui (giao diện) | agent ui | `src/renderer/TodayTab.tsx`, `src/renderer/CalendarTab.tsx`, `src/renderer/calendar/**`, `src/renderer/today/**`, `src/renderer/i18n/calendar.ts`, `src/renderer/styles/calendar*.css`, `src/renderer/settings-tabs/calendar.tsx`, `tests/calendar-ui/**` |
| M3-nối | người tích hợp | `src/main/modules/calendar.ts`, `src/main/features/calendar.ts`, `src/main/settings-fragments/calendar.ts`, `src/core/calendar-model.ts` (`toItems`), đăng ký tab/feature/settings, `tests/calendar/wire-*.test.ts` |

Agent không sửa file chung; cần đổi thì ghi vào `NOTES/calendar-<vùng>.md` mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

## Vùng của M4 (hồ sơ ngữ cảnh và trọng tài)

Hợp đồng: `src/core/profile-types.ts` (người tích hợp giữ). Agent không sửa file chung; cần đổi thì ghi vào `NOTES/profile-<vùng>.md` mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

| Vùng | Ai giữ | File |
|---|---|---|
| M4-core (nhận diện, máy trạng thái) | agent core | `src/core/profile-detect.ts`, `src/core/profile-engine.ts`, `tests/profiles/core-*.test.ts` |
| M4-policy (chính sách, trọng tài) | agent policy | `src/core/profile-policy.ts`, `src/core/profile-aftercare.ts`, `src/core/arbiter.ts`, `tests/arbiter*.test.ts`, `tests/profiles/policy-*.test.ts` |
| M4-signals (tín hiệu Windows) | agent signals | `src/main/profiles/**`, `tests/profiles-signals/**` |
| M4-ui (giao diện) | agent ui | `src/renderer/profiles/**`, `src/renderer/i18n/profiles.ts`, `src/renderer/styles/profiles*.css`, `src/renderer/settings-tabs/profiles.tsx`, `tests/profiles-ui/**` |
| M4-nối | người tích hợp | `src/main/modules/profile.ts`, `src/main/features/profile.ts`, `src/main/settings-fragments/profiles.ts`, `src/main/app/snapshot.ts`, đăng ký module/feature/preload/tab |

## Vùng của M5 (giải trí: media, âm thanh, game, chip, học tập)

Hợp đồng: `src/core/ent-types.ts` (người tích hợp giữ). Agent không sửa file chung; cần đổi thì ghi vào `NOTES/ent-<vùng>.md` mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

| Vùng | Ai giữ | File |
|---|---|---|
| M5-media | agent media | `src/main/modules/media.ts`, `src/main/modules/lyrics.ts`, `src/core/lyrics-lrc.ts`, `src/core/art-contrast.ts`, `tests/media-pro/**` |
| M5-audio | agent audio | `src/main/audio/**`, `tests/audio/**` |
| M5-game | agent game | `src/core/ent-game.ts`, `src/main/game/**`, `tests/game/**` |
| M5-work | agent work | `src/core/ent-study.ts`, `src/main/chips/**`, `src/main/study/**`, `src/main/modules/pomodoro.ts`, `tests/work/**` |
| M5-ui | agent ui | `src/renderer/MediaTab.tsx`, `src/renderer/ent/**`, `src/renderer/i18n/ent.ts`, `src/renderer/styles/ent*.css`, `src/renderer/settings-tabs/ent.tsx`, `tests/ent-ui/**` |
| M5-nối | người tích hợp | `src/main/modules/{audio,game,chips,study}.ts`, `src/main/features/{ent,media-extras}.ts`, `src/main/settings-fragments/ent.ts`, đăng ký module/feature/preload/tab |

## Vùng của M6 (theo dõi AI agent: quyền, adapter, từ xa, phiên, trợ lý)

Hợp đồng: `src/core/agent-types.ts` (người tích hợp giữ). Agent không sửa file chung; cần đổi thì ghi vào `NOTES/agents-<vùng>.md` mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP". Mỗi agent chỉ giao DỊCH VỤ thuần + thành phần giao diện; module, IPC (`features/*`), fragment `agents`, preload, đăng ký tab/Cài đặt do người tích hợp nối.

| Vùng | Ai giữ | File |
|---|---|---|
| M6-rules (quy tắc, danger, nhật ký) | agent rules | `src/core/danger.ts`, `src/core/perm-rules.ts`, `src/core/permission-info.ts`, `src/main/permrules/**`, `src/renderer/perm/**`, `src/renderer/i18n/perm.ts`, `src/renderer/styles/perm*.css`, `tests/perm-rules/**`, `tests/permission-info.test.ts`, `tests/hardening/danger-*.test.ts` |
| M6-queue (hàng đợi, trùng, stale, điện thoại) | agent queue | `src/main/permissions.ts`, `src/main/phone.ts`, `src/core/reducer.ts`, `src/renderer/Notice.tsx`, `src/renderer/permq/**`, `src/renderer/i18n/permq.ts`, `src/renderer/styles/permq*.css`, `tests/permq/**`, `tests/permissions.test.ts`, `tests/phone.test.ts`, `tests/reducer.test.ts`, `tests/hardening/{permission-*,phone-*,reducer-*}.test.ts` |
| M6-adapters (AgentAdapter, agent mới) | agent adapters | `src/adapters/**`, `src/cli/**`, `hook/*-hook.js` (trừ `hook/hook.js`), `src/main/adapters/**`, `src/renderer/adapters/**`, `src/renderer/i18n/adapters.ts`, `tests/adapters/**`, `tests/codex/**`, `tests/normalize.test.ts`, `tests/hooks-config.test.ts`, `NOTES/agent-compat.md` |
| M6-remote (WSL2/SSH/container, fuzz máy chủ hook) | agent remote | `hook/hook.js`, `src/main/server.ts`, `src/core/remote-env.ts`, `src/main/remote/**`, `src/renderer/remote/**`, `src/renderer/i18n/remote.ts`, `tests/remote/**`, `tests/hardening/{server,spool-hook,hook-home,lan-servers,fuzz-*}.test.ts` |
| M6-session (phiên, tóm tắt, cảnh báo) | agent session | `src/core/session-insight.ts`, `src/core/usage.ts`, `src/core/codex-usage.ts`, `src/main/agentx/**`, `src/platform/**`, `src/renderer/agents/**`, `src/renderer/{AgentsTab,Timeline,UsageRings}.tsx`, `src/renderer/i18n/agentx.ts`, `src/renderer/styles/agentx*.css`, `tests/agentx/**`, `tests/usage.test.ts` |
| M6-assistant (riêng tư trợ lý) | agent assistant | `src/core/prompt-guard.ts`, `src/core/actions.ts`, `src/main/modules/assistant.ts`, `src/main/chat*.ts`, `src/main/providers/**`, `src/renderer/assistant/**`, `src/renderer/AssistantTab.tsx`, `src/renderer/i18n/assistant.ts`, `tests/prompt-guard/**`, `tests/providers/**`, `tests/assistant*.test.ts`, `tests/assistant-ui/**`, `tests/chat-*.test.ts` |
| M6-nối | người tích hợp | `src/main/modules/agentx.ts`, `src/main/features/{perm,adapters,remote,agentx}.ts`, `src/main/settings-fragments/agents.ts`, `src/main/index.ts`, `src/main/app/*`, đăng ký module/feature/preload/tab, Cài đặt › Agent |

## Ma trận namespace

| Agent | IPC (main) | window.island.<ns> | i18n ns | settings.features.<ns> | Module nền |
|---|---|---|---|---|---|
| A | `chat:*`, `providers:*` | chat, providers | — | assistant | (assistant có sẵn) |
| B | — | (dùng chat) | assistant, models | (đọc assistant) | — |
| C | `codex:*` | codex | codex | codex | codex |
| D | `calendar:*` | calendar | calendar | calendar | calendar |
| E | `controls:*`, `mirror:*` | controls, mirror | controls | controls | controls |
| F | `peeks:*`, `notif:*`, `media:*` | peeks, notif, media | peeks, notifications, media | peeks, notifications, media | peeks, notifications, lyrics |
| G | `update:*`, `platform:*` | update, platform | updates, platform | updates | updater |
| H | — | — | — | — | — |

Lưu ý chéo: `settings.features.assistant` thuộc A (main); B đọc/ghi qua trang Cài đặt của mình — hai bên thống nhất trường trong NOTES.
