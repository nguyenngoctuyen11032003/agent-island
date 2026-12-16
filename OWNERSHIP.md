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
