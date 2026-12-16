# Agent A — Spec: lớp provider cho Trợ lý (Claude CLI + Codex CLI)

Nhánh `feat/providers` · hợp đồng `src/core/provider-types.ts` (Phase 0) · sở hữu: OWNERSHIP.md › A.

## Mục tiêu
Trợ lý (khung Chat + hỏi nhanh + lịch "hỏi Claude") chạy qua lớp `ChatProvider` thay vì gọi thẳng `claude -p`.
Hai provider dùng CLI đã đăng nhập sẵn (không API key): `claude` và `codex`. Có stream, chọn model + effort, hủy,
timeout, lỗi phân loại rõ, gợi ý chuyển provider (không tự đổi). Đường "api" (khóa Anthropic riêng) giữ nguyên.

## Ràng buộc (không đổi được ở nhánh này)
- `src/main/index.ts` (file chung) đang nối: `new ChatController({ converse: (o) => assistantMod.converse(o), emit → "chat:event", … })`,
  `registerChatIpc(chat, chatStore, openLink)`, `createAssistant(emit, sessions, () => settings)`.
  → Mọi thứ mới phải đi qua các điểm nối đó + `features/providers.ts` (`ctx.handle`/`ctx.send`, tiền tố `chat:`/`providers:`).
- `provider-types.ts`: chỉ THÊM.

## Hành vi an toàn giữ nguyên
| Claude | Codex |
|---|---|
| cwd trung lập `~/.agent-island/assistant-cwd` | như Claude, thêm `-C <cwd>` |
| `--tools ""` (web chỉ khi bật: `WebSearch,WebFetch`), `--strict-mcp-config`, `--disable-slash-commands` | `-s read-only`, `-c approval_policy="never"`, `-c web_search="disabled"` (bật web → `"live"`), `--ignore-user-config`, `--ignore-rules`, `--disable hooks/plugins/apps/browser_use/computer_use/memories` |
| `--no-session-persistence` | `--ephemeral`, `--skip-git-repo-check` |
| env `AGENT_ISLAND_INTERNAL=1` (hook của Island bỏ qua) | như Claude (hook Codex của Agent C cần tôn trọng biến này) |
| prompt qua stdin | prompt qua stdin (`-` ) |
Trợ lý chỉ ĐỀ XUẤT `island-action`; người dùng xác nhận trên thẻ (ChatController.decide — không đổi).

## Định dạng đã kiểm chứng (máy thật, 2026-12-16)
- `claude` 2.1.348: `-p --output-format stream-json --include-partial-messages --verbose`, `--model <alias|id>` (alias fable/opus/sonnet/haiku),
  `--effort low|medium|high|xhigh|max`, `claude auth status --json` → `{loggedIn}` (exit 1 khi chưa đăng nhập).
  NDJSON: `stream_event{event:content_block_delta{delta:text_delta|thinking_delta}}`, `assistant{error?: "authentication_failed"|"model_not_found"|…}`,
  `rate_limit_event{rate_limit_info.status}`, `result{is_error,result,usage,total_cost_usd,api_error_status}`.
- `codex-cli` 0.166.0: `codex exec --json … -` ; JSONL: `thread.started`, `turn.started`, `item.started|updated|completed{item:{id,type:"agent_message"|"reasoning"|"error"|…,text}}`,
  `turn.completed{usage:{input_tokens,cached_input_tokens,output_tokens,reasoning_output_tokens}}`, `error{message}` (không kết thúc: "Reconnecting…"), `turn.failed{error:{message}}`.
  `codex login status` → "Logged in using …" (exit 0) / "Not logged in" (exit 1). Effort: `-c model_reasoning_effort="<lvl>"`.
  Model: `~/.codex/models_cache.json` (`models[].slug, display_name, description, visibility, priority, supported_reasoning_levels[].effort, context_window`).
  Nguồn: `codex exec --help`, learn.chatgpt.com/docs/non-interactive-mode, learn.chatgpt.com/docs/config-file/config-reference.
- Windows: `codex` trên PATH là shim npm (`codex.cmd` → `node codex.js` → `@openai/codex-win32-<arch>/vendor/<triple>/bin/codex.exe`).
  Spawn không shell không chạy được `.cmd` → detect giải shim thành `codex.exe` + env `CODEX_MANAGED_BY_NPM=1`, `CODEX_MANAGED_PACKAGE_ROOT`.

## Thành phần
| File | Vai trò | Test |
|---|---|---|
| `providers/spawn.ts` | spawn mảng tham số, stdin, đọc dòng, timeout, AbortSignal → kill cây (`taskkill /T /F`), giới hạn buffer, bỏ ANSI, log đã redact | tiến trình giả (node -e) |
| `providers/errors.ts` | phân loại lỗi + câu hướng dẫn (`claude auth login`, `codex login`) | bảng |
| `providers/parse-claude.ts`, `parse-codex.ts` | parser trạng thái: dòng → `StreamEvent[]`; kết thúc đúng 1 `done`/`error` | fixture thật |
| `providers/models.ts` | danh sách mặc định (alias Claude; Codex từ cache) + ghi đè/thêm qua `features.assistant` | thuần |
| `providers/binary.ts` | tìm binary: đường dẫn tùy chỉnh → PATH (`where`) → npm global → `~/.local/bin` → WindowsApps; giải shim npm | fs giả |
| `providers/claude-cli.ts`, `codex-cli.ts` | `ChatProvider` (detect có cache 60 s, listModels, run) + hàm dựng tham số thuần | args |
| `providers/registry.ts` | chọn provider, kiểm tra trước khi chạy, gợi ý chuyển, mock khi `AGENT_ISLAND_MOCK_CHAT=1` | provider giả |
| `providers/runtime.ts` | nơi `chat.ts` gửi controller + `features/providers.ts` gắn kênh stream | – |
| `chat-controller.ts` | `{model, provider, effort}`, `chat:stream` gộp 40 ms, stop, regenerate, nhớ model theo hội thoại, usage | deps giả |
| `chat-store.ts` | migrate: tin trợ lý cũ không có model → `"unknown"`; lưu model/provider/usage/thinking | file tạm |
| `settings-fragments/assistant.ts` | `features.assistant` (xem dưới) | validate |

`features.assistant`: `{ provider: "claude"|"codex", models: {claude: string, codex: string}, effort: ""|Effort-level,
claudePath, codexPath, timeoutSec (30–1800, mặc định 300), customModels: ModelSpec[≤30], modelOverrides: {claude?: ModelSpec[], codex?: ModelSpec[]} }`.

## Hợp đồng — phần THÊM
- `StreamEvent` lỗi thêm `hint?` (lệnh cần chạy) và `suggest?: { provider, reason }`.
- `ModelInfo.effortLevels?: string[]` (đủ mức CLI hỗ trợ; `efforts` cũ giữ giao với low/medium/high).
- `ModelInfo.isDefault?: boolean`; `ChatSendOptions.effort` vẫn là `Effort`, thêm `EffortLevel` string mở rộng ở `RunRequest.effort` (đã là string).

## Kênh IPC
Giữ: `chat:list|get|delete|rename|send|status|stop|action|link` (chat.ts). `chat:send` nhận tham số 4 `ChatSendOptions` (đã kiểm tra).
Mới (features/providers.ts): `chat:providers`, `chat:models`, `chat:regenerate`, `chat:set-model`, `providers:refresh`; sự kiện `chat:stream`.
Mock (`AGENT_ISLAND_MOCK_CHAT=1`): registry dùng MockProvider; giữ `chat:mock-run`/`chat:mock-stop` cho Agent B.

## Không làm
UI (Agent B), sửa index.ts/preload (ghi yêu cầu tích hợp), thêm dependency, gọi mạng ngoài ngoài CLI.
