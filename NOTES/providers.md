# Agent A — Lớp provider cho Trợ lý (Claude CLI + Codex CLI)

Nhánh `feat/providers` · spec: [providers-spec.md](providers-spec.md) · hợp đồng: `src/core/provider-types.ts`.

## Đã làm gì
- Trợ lý (khung Chat, hỏi nhanh, lịch "hỏi Claude") chạy qua lớp `ChatProvider` thay vì gọi thẳng `claude -p`.
  Có 2 provider dùng CLI đã đăng nhập sẵn, không API key: **Claude Code** (`claude -p`, stream-json, có partial message)
  và **Codex** (`codex exec --json`, sandbox read-only). Đường "api" (khóa Anthropic riêng) vẫn giữ, chỉ dùng cho Claude.
- An toàn giữ nguyên hoặc chặt hơn: cwd trung lập `~/.agent-island/assistant-cwd`; Claude tắt tool (`--tools ""`, web chỉ khi bật),
  `--strict-mcp-config`, `--disable-slash-commands`, `--no-session-persistence`; Codex `-s read-only`, `approval_policy="never"`,
  `--ephemeral`, `--ignore-user-config`, `--ignore-rules`, tắt hooks/plugins/apps/browser_use/computer_use/memories, web search tắt trừ khi bật.
  Mọi tiến trình có env `AGENT_ISLAND_INTERNAL=1`. Trợ lý chỉ ĐỀ XUẤT hành động; người dùng xác nhận trên thẻ (không đổi).
- `spawn.ts`: mảng tham số, không shell, prompt qua stdin, timeout (Cài đặt, 30–1800 s, mặc định 300), AbortSignal giết cả cây
  (`taskkill /PID … /T /F`), giới hạn 8 MB/2 MB mỗi dòng, bỏ ANSI, stderr đã che secret (`core/redact.ts`).
- `detect()`: đường dẫn tự đặt → PATH (`where`) → npm global (giải shim `codex.cmd` thành `codex.exe` thật) → `~/.local/bin` →
  WindowsApps; đọc `--version`; kiểm tra đăng nhập KHÔNG tốn token (`claude auth status --json`, `codex login status`); cache 60 s.
- Lỗi phân loại: `not_installed` (kèm hướng dẫn cài), `not_logged_in` (kèm lệnh `claude auth login` / `codex login`), `rate_limited`,
  `timeout`, `cancelled`, `failed`. Provider đang chọn không dùng được mà provider kia dùng được → lỗi kèm `suggest`
  `{provider, model?, reason}`; **main không bao giờ tự đổi provider**.
- Model: Claude có alias mặc định (fable/opus/sonnet/haiku) + "Mặc định của Claude Code"; Codex đọc `~/.codex/models_cache.json`
  (chỉ model `visibility: "list"`). Ghi đè/thêm model ở `features.assistant` trong config.json (`modelOverrides`, `customModels`).
  Effort: Claude low…max; Codex chỉ gửi mức mà model hỗ trợ (theo cache).
- ChatController: nhận `{provider, model, effort}` (kiểm tra whitelist/định dạng ở main), nhớ model/provider theo hội thoại,
  phát `chat:stream` gộp delta mỗi 40 ms, `chat:stop`, `chat:regenerate`, `chat:set-model`, ghi `model/provider/usage/thinking`
  vào tin trả lời, tự đặt tiêu đề theo câu hỏi đầu (có sẵn). Vẫn phát `chat:event` cũ (khung Chat hiện tại chạy như trước).
- Migrate nhẹ khi nạp `chats.json`: tin trợ lý cũ không có model → `model: "unknown"`; không xóa/đổi trường nào khác.

## File đã đổi
Mới: `src/main/providers/{spawn,binary,errors,models,parse-claude,parse-codex,cli-base,claude-cli,codex-cli,registry,runtime}.ts`,
`tests/providers/**` (fixture thật + tiến trình giả), `NOTES/providers-spec.md`, `NOTES/providers.md`.
Sửa: `src/main/modules/assistant.ts`, `src/main/chat-controller.ts`, `src/main/chat-store.ts`, `src/main/chat.ts`,
`src/main/features/providers.ts`, `src/main/settings-fragments/assistant.ts`,
`src/core/provider-types.ts` (chỉ THÊM: `ModelInfo.effortLevels?`, `ModelInfo.isDefault?`, lỗi `hint?`/`suggest?`,
`ProviderSuggestion`, `done.stopped?`), `src/core/chat-types.ts` (chỉ THÊM `ChatMessage.provider?`).
`node scripts/check-ownership.mjs A HEAD --base origin/main` → đạt.

## IPC cho giao diện (Agent B)
| Kênh | Tham số → kết quả |
|---|---|
| `chat:send` | `(convId|null, text, "text"|"voice", opts?: ChatSendOptions)` — opts sai → `{ok:false, message}` |
| `chat:providers` | `() → ProviderStatus[]` (`loggedIn: true|false|"unknown"`) |
| `providers:refresh` | `() → ProviderStatus[]` (bỏ cache, nút "Kiểm tra lại") |
| `chat:models` | `(provider?) → ModelInfo[]` (mục `isDefault` id `""` đứng đầu mỗi provider) |
| `chat:regenerate` | `(convId, opts?) → {ok, convId, assistantMsg} | {ok:false, message}` |
| `chat:set-model` | `(convId, model, provider) → {ok} | {ok:false, message}` (`model ""` = để CLI tự chọn) |
| `chat:stream` (sự kiện) | `ChatStreamPayload`: `start` → `thinking`* / `delta`* → `usage`? → đúng 1 `done` (`stopped?`) hoặc `error` (`code, hint?, suggest?`) |

Renderer: `window.island.chat.invoke("regenerate", convId)`, `window.island.chat.on("stream", cb)`,
`window.island.providers.invoke("refresh")`. `chat:event` `start` khi tạo lại có `regenerate: true, userMsgId` (không có `userMsg`):
bỏ mọi tin sau `userMsgId` rồi thêm `assistantMsg`. `chat:event` `error` giờ cũng có `code/hint/suggest`.

## Cách kiểm thử thủ công
1. `npm run dev`. Cài đặt › Trợ lý: kết nối CLI. Hỏi "7 nhân 6?" trong khung Chat → chữ chạy dần, xong có trả lời.
2. Gửi kèm `{provider:"codex"}` (khi B có bộ chọn, hoặc DevTools: `island.chat.invoke("send", null, "hi", "text", {provider:"codex"})`)
   → nếu Codex hết hạn mức: lỗi `rate_limited` + `suggest: {provider:"claude"}`; Chat KHÔNG tự chạy lại bằng Claude.
3. Bấm dừng giữa chừng → tiến trình `claude.exe`/`codex.exe` biến mất trong Task Manager (cả tiến trình con).
4. Đặt `claudePath` sai trong config.json (`features.assistant.claudePath`) → `chat:providers` báo chưa cài, không tự dùng PATH.
5. Đăng xuất (`claude auth logout`) → lỗi `not_logged_in` kèm `claude auth login`; không spawn câu hỏi.
6. `chats.json` cũ → mở app, tin cũ hiện model `unknown`, nội dung/hành động giữ nguyên.
7. `AGENT_ISLAND_MOCK_CHAT=1 npm run dev` → provider giả, không tốn token.

## Chạy thật (máy dev, Windows 11, 2026-12-16, qua lớp provider — không qua Electron)
Câu hỏi "7 nhân 6 bằng bao nhiêu?", system prompt ngắn. Thời gian tính từ lúc spawn (gồm khởi động CLI + hook của Claude Code).
| Provider · model | detect | token đầu | tổng | Kết quả |
|---|---|---|---|---|
| Claude 2.1.348 · haiku | 1,8 s (lần đầu) | 5,2 s | 7,7 s | "7 nhân 6 bằng 42.", usage 947/16, $0.00033 |
| Claude 2.1.348 · sonnet, effort low | 0,4 s | 6,1 s | 8,8 s | "7 nhân 6 bằng 42.", $0.0040 |
| Codex 0.166.0 · mặc định | 1,1 s (đăng nhập: có; 10 model từ cache) | — | 8,7 s | lỗi `rate_limited`: "Your workspace is out of credits" |

**Codex: chưa kiểm chứng với Codex thật (tài khoản hết credit)** — đường thành công của parser Codex chỉ test bằng fixture
tổng hợp `codex-success.synthetic.jsonl` (theo định dạng docs + các sự kiện thật thu được khi lỗi).

## Chưa kiểm chứng
- Codex trả lời thành công (xem trên); `-c model_reasoning_effort` khi chạy thật.
- Claude cài qua npm (`@anthropic-ai/claude-code/cli.js` chạy bằng node) — máy này dùng bản native `~/.local/bin/claude.exe`.
- Fixture `claude-thinking.synthetic` và `claude-rate-limited.synthetic` là tổng hợp (chưa gặp thật).
- Codex trên ARM64 (đường dẫn `aarch64-pc-windows-msvc` suy theo cấu trúc gói x64).
- Sandbox read-only của Codex vẫn ĐỌC được file ngoài cwd (giới hạn của Codex, không phải của Island) — trợ lý không được cấp
  tool ghi/chạy lệnh nào.
- Chạy qua Electron thật (`npm run dev`) chưa làm trong phiên này: kiểm tra bằng test + script gọi thẳng provider.

## Nguồn tham khảo
- Claude Code CLI: `claude --help`, `claude auth --help` (2.1.348) trên máy.
- Codex CLI: `codex exec --help`, `codex login --help` (0.166.0); https://learn.chatgpt.com/docs/non-interactive-mode,
  https://learn.chatgpt.com/docs/config-file/config-reference.
- Quiera Island (GPL-3.0): chỉ đọc để tham khảo; **không chép mã** vào nhánh này → không cần thêm vào THIRD_PARTY_NOTICES.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **index.ts không cần sửa.** Nối qua điểm có sẵn: `createAssistant()` khởi tạo registry; `registerChatIpc()` gửi controller cho
   `features/providers.ts`; `ChatController` phát `chat:stream` qua `ctx.send` (chỉ cửa sổ island).
   Nếu cửa sổ khác cần stream, đổi `ctx.send` → `ctx.broadcast` trong `features/providers.ts` (file của A).
2. `ChatDeps.converse` trong index.ts đang là `(o) => assistantMod.converse(o)` — giữ nguyên, kiểu đã khớp.
3. Kênh cũ `assistant:*` (hỏi nhanh) và `assistant:cli-status` giữ nguyên; giờ chạy qua provider Claude.
4. Agent C (hook Codex): bỏ qua tiến trình có `AGENT_ISLAND_INTERNAL=1` (Island đã tắt `hooks` của Codex bằng `--disable hooks`,
   biến env là lớp thứ hai).
5. Agent B (UI): bộ chọn provider/model dùng `chat:models` + `chat:set-model`; hiển thị `hint` dạng lệnh để copy (không tự chạy);
   `suggest` → nút "Chuyển sang X" gọi `chat:regenerate(convId, {provider: X, model})`.
6. README/Cài đặt: nêu dữ liệu câu hỏi được gửi qua CLI của nhà cung cấp tương ứng (`dataNotice` trong fragment assistant có sẵn vi/en).
