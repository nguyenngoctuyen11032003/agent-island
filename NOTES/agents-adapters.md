# M6 · adapters (Prompt mục 10.3, 10.8) — AgentAdapter, agent mới, Cài đặt › Agent

Hợp đồng: `src/core/agent-types.ts` (không sửa). Vùng: `OWNERSHIP.md` mục "M6-adapters". Mọi file mới KHÔNG import `electron`; đường dẫn home, `run`, đồng hồ đều truyền vào.
Tất cả test cài đặt dùng thư mục tạm (`tests/adapters/fixtures.ts › tempHome`): không bao giờ ghi `~/.claude`, `~/.codex`, `~/.gemini`, `~/.cursor`, `~/.copilot` hay `~/.agent-island` thật.

## Đã làm

### 1. Lớp trừu tượng `AgentAdapter` (`src/adapters/agent-adapter.ts`) và registry (`registry.ts`)
- `AgentAdapter { id, name, docsUrl, caps, detectCommands, processNames?, normalize(env, opts), permission?, usage?, hooks?, detect(io) }`.
  - `normalize(env, opts) → AgentEvent | null`, luôn gắn `ev.agent = id`. `opts = { storePrompt?, resolveOriginator? }` (`resolveOriginator(transcriptPath)` chỉ Codex dùng: người tích hợp truyền `codexOriginator` có nhớ đệm).
  - `permission?: { extras(payload), respond(decision, payload, opts), wrapResponse?(res) }`. Claude: `permissionExtras` / `decisionOutput(…, "claude")`, không cần bọc. Codex: `codexPermissionExtras` / `codexDecisionOutput` / `wrapResponse = wrapResponseWith(res, sanitizeCodexDecision)` (hành vi y hệt `codexResponse` trong `main/integrate.ts`, có test so sánh trực tiếp). Copilot: xem dưới.
  - `hooks?: { install(opts), uninstall(paths), state(paths, platform) }` (chỉ khi `caps.install`), `usage?: { source: "statusline" | "rollout", read?(paths) }` (Claude: statusline; Codex: `readCodexUsage`).
  - `detect(io) → { found: boolean | null, version: string | null }` qua `io.run` với lệnh CỐ ĐỊNH (`detectCommands`); `parseVersion` chỉ lấy số phiên bản (không bao giờ trả đường dẫn).
- Registry: `registerAdapter`, `adapterFor(id)`, `listAdapters()` (đúng thứ tự `AGENT_IDS`), `normalizeEnvelope(env, opts)`: chọn adapter theo `env.agent` (mặc định `claude`); id lạ/`null`/payload hỏng/adapter ném lỗi ⇒ `null`, KHÔNG ném.
- Claude (`claude-adapter.ts`) và Codex (`codex-adapter.ts`) là adapter MỎNG bọc `normalizeHook` / `normalizeCodex` / trình cài sẵn có. Khác duy nhất: sự kiện có thêm `agent`. Test hiện có (`tests/normalize.test.ts`, `tests/codex/**`, `tests/hooks-config.test.ts`, `tests/hardening/**`) chạy KHÔNG sửa kỳ vọng; `tests/adapters/registry.test.ts` so `normalizeEnvelope` với hàm cũ trên cả chục payload.
- Thêm agent mới = một file `src/adapters/<id>.ts` + một dòng trong `registry.ts` (hoặc `registerAdapter` ở nơi khác). Không sửa reducer.

### 2. Dịch vụ `src/main/adapters/service.ts`
`createAdapterService({ homeDir, run, log?, now?, env?, platform?, ttlMs?, approveFromIsland?, hasNode?, adapters?, hookSource? })`:
- `status(): Promise<AdapterStatusEx[]>` — đủ mọi `AgentId`, theo thứ tự `AGENT_IDS`. `found`/`version` qua `run` (TTL cache mặc định 60 s); trạng thái hook đọc mới mỗi lần. `AdapterStatusEx extends AdapterStatus` thêm `hookState?: { permissions, outdated? }` (để giao diện nói "cần cài lại"/"có duyệt quyền").
- `install(id, opts?: { permissions? })` / `uninstall(id)` → `AdapterActionResult { ok, id, changed, backup?, warning?, error?, status? }`, KHÔNG BAO GIỜ ném (lỗi → `ok:false`, `error` là mã ngắn `unsupported`/`invalid-agent` hoặc câu tiếng Việt đã che home thành `~`). Cài/gỡ được tuần tự hóa (không hai thao tác ghi chồng nhau). Mặc định `permissions = approveFromIsland?.() ?? false`.
- `refresh()` bỏ cache rồi dò lại. `pollProcesses(enabled?)` cho mức "process" (xem dưới).
- `createRun()`: `run` thật bằng `execFile`; chỉ nhận lệnh trong `ALLOWED_COMMANDS` + đối số an toàn; Windows: `where.exe` kiểm tồn tại (mã thoát không phụ thuộc ngôn ngữ) rồi chạy qua `cmd.exe /d /s /c` (shim `.cmd` của npm). Không có đường nào đưa dữ liệu người dùng vào lệnh.

### 3. Trình cài (`src/cli/*`)
- `hook-json.ts` (đọc chịu BOM, JSON hỏng → `HookConfigError` KHÔNG tự sửa, thêm/gỡ CHỈ mục của Agent Island, so sánh không phụ thuộc thứ tự khóa nên cài lại là no-op, ghi nguyên tử + sao lưu qua `writeSettingsAtomic` sẵn có) và `json-hooks.ts` (nhà máy `createJsonHooks(spec)`: không tạo thư mục cấu hình của công cụ chưa cài, đọc cấu hình TRƯỚC khi chép hook, `state()` biết `outdated`).
- `gemini-hooks-config.ts`, `cursor-hooks-config.ts`, `copilot-hooks-config.ts`: chỉ khai báo spec. File hook được chép thành `~/.agent-island/agent-island-<id>-hook.js` (tên chứa "agent-island" để nhận diện/gỡ chính xác kể cả khi `AGENT_ISLAND_HOME` bị đổi).
- `adapter-hooks.ts`: bọc `hooks-config.ts` (Claude) và `codex-cli.ts` (Codex) thành `AdapterHooks`; nhận `AdapterPaths` thay vì đọc `~`.
- Gỡ: Cursor/Copilot sao lưu rồi xóa hẳn file nếu chỉ còn `{ "version": 1 }`; Gemini/Claude giữ nguyên `settings.json` còn lại.

### 4. Nghiên cứu tài liệu CHÍNH THỨC (đọc ngày 2026-12-17, bằng WebFetch/WebSearch)

Quy ước: ✅ = đã xác nhận bằng tài liệu chính thức; ⚠️ = chưa kiểm chứng với công cụ THẬT (không có công cụ trên máy này, hoặc tài liệu không nêu).

#### Gemini CLI — adapter mức **hooks** (`src/adapters/gemini.ts`, `hook/gemini-hook.js`)
- Nguồn: https://geminicli.com/docs/hooks/ , https://geminicli.com/docs/hooks/reference/ , https://geminicli.com/docs/hooks/writing-hooks/ , https://geminicli.com/docs/cli/settings/ ; mã nguồn `google-gemini/gemini-cli` › `packages/core/src/hooks/hookRunner.ts` (raw.githubusercontent.com, đọc cùng ngày).
- ✅ Có hệ thống hook. 11 sự kiện: `SessionStart, SessionEnd, BeforeAgent, AfterAgent, BeforeModel, AfterModel, BeforeToolSelection, BeforeTool, AfterTool, PreCompress, Notification`. Ta dùng 7 (bỏ BeforeModel/AfterModel/BeforeToolSelection/PreCompress: dày, không đổi trạng thái phiên).
- ✅ stdin JSON: chung `{ session_id, transcript_path, cwd, hook_event_name, timestamp (ISO 8601) }`; `BeforeAgent { prompt }`, `AfterAgent { prompt, prompt_response, stop_hook_active }`, `BeforeTool { tool_name, tool_input, mcp_context?, original_request_name }`, `AfterTool { …, tool_response: { llmContent, returnDisplay, error? } }`, `Notification { notification_type: "ToolPermission", message, details }`, `SessionStart { source: startup|resume|clear }`, `SessionEnd { reason }`.
- ✅ stdout: chỉ MỘT đối tượng JSON; exit 0 = thành công (JSON được phân tích), exit 2 = chặn (stderr là lý do), mã khác = cảnh báo không chặn. Theo mã nguồn: stdout rỗng thì dùng stderr, cả hai rỗng thì không phân tích. Hook của ta luôn in `{}` và thoát 0, không in stderr.
- ✅ Cấu hình `~/.gemini/settings.json` (người dùng) · `.gemini/settings.json` (dự án): `{"hooks":{"<Sự kiện>":[{"matcher":"*","hooks":[{"name","type":"command","command","timeout":<ms>}]}]}}`; `timeout` tính bằng **mili-giây** (mặc định 60000); `hooksConfig.enabled` mặc định `true`.
- ✅ Biến môi trường cho hook: `GEMINI_PROJECT_DIR, GEMINI_PLANS_DIR, GEMINI_SESSION_ID, GEMINI_CWD, CLAUDE_PROJECT_DIR` (không dùng).
- ✅ KHÔNG có hook xin quyền: `Notification` "chỉ để quan sát, không thể cấp quyền" ⇒ `caps.permissions = false`; `BeforeTool` là trước khi chạy công cụ, không phải màn hình xin duyệt.
- ⚠️ Không kiểm chứng với Gemini CLI thật (không có lệnh `gemini` trên PATH). Hook chạy qua shell do `getShellConfiguration()` chọn (Windows có thể là PowerShell hoặc cmd; mã chỉ nói có nhánh PowerShell) nên lệnh cài là `node "<đường dẫn>" --source gemini` — dạng chạy được ở cả hai; đã thử riêng stdin qua `powershell.exe -Command` trên máy này (stdin được chuyển cho `node`).
- Hạn chế đã ghi: không có `tool_use_id` ⇒ ghép "trước/sau" công cụ bằng mã băm (phiên, tên, đầu vào); hai lệnh GIỐNG HỆT liên tiếp dùng chung mã.

#### Cursor — adapter mức **hooks, chỉ quan sát** (`src/adapters/cursor.ts`, `hook/cursor-hook.js`)
- Nguồn: https://cursor.com/docs/hooks và https://cursor.com/docs/agent/hooks — ⚠️ hiện chuyển hướng vĩnh viễn (HTTP 308) tới https://docs.grok.com/build/agents-window/hooks (trang "Grok Build › Agents Window", vẫn dùng đường dẫn `.cursor/`, biến `CURSOR_*`, `cursor_version`); cũng đối chiếu https://blog.gitbutler.com/cursor-hooks-deep-dive (Cursor 1.7 beta, ghi chú "API có thể đổi"). `docs.cursor.com/en/agent/hooks` chuyển về `https://cursor.com/docs` (không có nội dung hook).
- ✅ (theo trang đích của chuyển hướng) Có hook: `~/.cursor/hooks.json` (người dùng), `<dự án>/.cursor/hooks.json`; `{"version":1,"hooks":{"<sự kiện>":[{"command","type":"command","timeout":<giây>,"failClosed","matcher"}]}}`. Windows: Cursor chạy lệnh qua PowerShell và pipe JSON vào.
- ✅ Sự kiện: `sessionStart, sessionEnd, preToolUse, postToolUse, postToolUseFailure, subagentStart, subagentStop, beforeShellExecution, afterShellExecution, beforeMCPExecution, afterMCPExecution, beforeReadFile, afterFileEdit, beforeSubmitPrompt, preCompact, stop, afterAgentResponse, afterAgentThought` (+ Tab, workspaceOpen).
- ✅ stdin chung: `conversation_id, generation_id, model, hook_event_name, cursor_version, workspace_roots, user_email, transcript_path`; riêng: `beforeSubmitPrompt {prompt, attachments}`, `afterShellExecution {command, output, duration, sandbox}`, `afterFileEdit {file_path, edits[{old_string,new_string}]}`, `stop {status: completed|aborted|error, loop_count}`, `sessionStart/End {session_id, …}`, `preToolUse/postToolUse {tool_name, tool_input, tool_use_id, cwd, …}`.
- ✅ stdout: hook quyền (`beforeShellExecution`, `beforeMCPExecution`, `preToolUse`…) trả `{"permission":"allow"|"deny"|"ask","user_message","agent_message"}`; `beforeSubmitPrompt` trả `{"continue":bool,"user_message"}`; exit 2 = chặn; mã khác = hook lỗi, hành động vẫn chạy trừ khi `failClosed:true`. Tài liệu: "với hook quyền, JSON sai hoặc sai schema CHẶN hành động".
- Quyết định: KHÔNG đăng ký hook quyền (không `beforeShellExecution`/`preToolUse`) ⇒ `caps.permissions = false`; chỉ đăng ký `sessionStart, sessionEnd, beforeSubmitPrompt, afterShellExecution, afterFileEdit, stop`. `beforeSubmitPrompt` là cổng gửi lượt nên hook luôn in `{"continue":true}`. Không có sự kiện "bắt đầu công cụ" không-quyền ⇒ chỉ thấy công cụ khi đã xong (`tool_end`).
- ⚠️ Không kiểm chứng với Cursor thật (không có `cursor`/`cursor-agent` trên PATH); đường dẫn tài liệu chuyển sang trang của sản phẩm khác nên có thể lệch phiên bản. `session_id` của `sessionStart` có trùng `conversation_id` hay không: tài liệu không nói ⇒ dùng `conversation_id` trước, `session_id` dự phòng. Đơn vị `duration` không rõ ⇒ không dùng.

#### GitHub Copilot CLI — adapter mức **hooks** (`src/adapters/copilot.ts`, `hook/copilot-hook.js`)
- Nguồn: https://docs.github.com/en/copilot/how-tos/copilot-cli/use-hooks và https://docs.github.com/en/copilot/reference/hooks-configuration .
- ✅ Có hook. Cấu hình: `.github/hooks/*.json` (dự án), `~/.copilot/hooks/*.json` (`%USERPROFILE%\.copilot\hooks\`; đổi bằng `COPILOT_HOME`), `~/.copilot/settings.json` (khối `hooks` nội tuyến). `{"version":1,"hooks":{"<sự kiện>":[{"type":"command","bash","powershell","cwd","env","timeoutSec"}]}}`; mặc định 30 s; `sessionEnd` bị giới hạn 1,5 s; Windows cần PowerShell 7+ cho khóa `powershell`; thay đổi nạp khi CLI khởi động.
- ✅ Sự kiện (camelCase / PascalCase kiểu VS Code): `sessionStart, sessionEnd, userPromptSubmitted/UserPromptSubmit, preToolUse, permissionRequest (chỉ CLI), postToolUse, postToolUseFailure, agentStop/Stop, subagentStart, subagentStop, errorOccurred, preCompact, notification (chỉ CLI)`.
- ✅ stdin camelCase: `{sessionId, timestamp (ms), cwd, toolName, toolArgs, toolResult:{resultType,textResultForLlm}, prompt, source|reason|stopReason, error, transcriptPath, …}`; dạng PascalCase: `{hook_event_name, session_id, timestamp (ISO), cwd, tool_name, tool_input}`. Payload camelCase KHÔNG chứa tên sự kiện ⇒ cấu hình truyền `--event <tên>` và hook gắn vào `hook_event_name`.
- ✅ `permissionRequest` (chạy TRƯỚC luật/ hộp thoại hỏi, allow/deny chặn mạch hỏi): stdout `{"behavior":"allow"|"deny","message","interrupt"}`; rỗng/`{}` = quy trình bình thường; exit 2 = deny; lỗi khác/hết giờ = bỏ qua (fail-open). Chỉ `preToolUse` là fail-closed ⇒ KHÔNG đăng ký `preToolUse`.
- ⚠️ Tài liệu KHÔNG nêu schema stdin của `permissionRequest` và không nói `toolArgs` là object hay chuỗi ⇒ adapter đọc `toolName|tool_name`, `toolArgs|toolInput|tool_input` (object hoặc chuỗi JSON). Không kiểm chứng với Copilot CLI thật (máy chỉ có `copilot` shim của VS Code, chưa chạy).
- Cài: file RIÊNG `~/.copilot/hooks/agent-island.json` (gỡ = bỏ mục của mình, xóa file khi chỉ còn `version`). Chỉ đăng ký `sessionStart, sessionEnd, userPromptSubmitted, postToolUse, postToolUseFailure, agentStop, notification` (+ `permissionRequest` khi bật duyệt từ island). Không có `tool_start` (đổi lại an toàn).

#### OpenCode — mức **process** (`src/adapters/opencode.ts`), KHÔNG dựng hook
- Nguồn: https://opencode.ai/docs/plugins/ , https://opencode.ai/docs/build/plugins , https://opencode.ai/docs/build/plugins/server .
- ✅ Chỉ có plugin chạy TRONG tiến trình OpenCode (`Plugin.define({ id, setup(ctx) })`, `ctx.<domain>.hook(...)`, `ctx.event.subscribe(...)`; thư mục `.opencode/plugins/`, `~/.config/opencode/plugins/`). KHÔNG có hook lệnh nhận JSON qua stdin.
- ⚠️ Tài liệu không liệt kê tên sự kiện/schema payload (chỉ liên kết `V2EventEncoded`), nêu hai thế hệ API (V1 `"tool.execute.before"`, V2 `ctx.session.hook`), không nói đường dẫn Windows. Không đủ căn cứ để dựng plugin ⇒ chỉ theo dõi tiến trình (`opencode.exe`), `caps.limitation = adapters.limit_process`.

#### Aider — mức **process** (`src/adapters/aider.ts`), KHÔNG dựng hook
- Nguồn: https://aider.chat/docs/config/options.html , https://aider.chat/docs/usage/notifications.html .
- ✅ Không có hook/sự kiện. Chỉ `--notifications` / `--notifications-command` (biến `AIDER_NOTIFICATIONS(_COMMAND)`, `.aider.conf.yml`): chạy một lệnh khi LLM trả lời xong và chờ bạn; tài liệu nói lệnh KHÔNG nhận dữ liệu nào ⇒ không có phiên/thư mục để dựng phiên đúng. Không sửa cấu hình Aider của bạn; chỉ theo dõi tiến trình (`aider.exe`).
- ⚠️ Aider chạy qua `python.exe` (cài kiểu khác) sẽ không khớp tên tiến trình; danh sách tiến trình chỉ có tên/PID, không có dòng lệnh (không đoán).

#### Mức "process" (`src/adapters/process-watch.ts`, thuần)
`parseTasklistCsv` (đầu ra `tasklist /FO CSV /NH`), `matchAgentProcesses`, `diffProcesses`, `processEvents`: tiến trình xuất hiện → `session_start` (rảnh, không cwd); biến mất → `turn_stop` ("Tiến trình đã kết thúc") rồi `session_end`. `service.pollProcesses()` chạy `tasklist` qua `run` cố định (chỉ Windows); `tasklist` lỗi ⇒ trả `[]`, không bịa "đã kết thúc". Không đọc màn hình, không bắt phím.

### 5. Giao diện `src/renderer/adapters/` + `i18n/adapters.ts`
`AdaptersSection` (nối IPC) / `AdaptersSectionView` (thuần): mỗi agent hiện tên, mức hỗ trợ, đã tìm thấy/phiên bản, trạng thái hook (Đã cài / Chưa cài / Cần cài lại / Có duyệt quyền), khả năng (quyền/mức dùng/cài tự động), lời hạn chế bằng chữ thường (từ `caps.limitation`), liên kết tài liệu (chỉ https, `rel=noopener`), nút Cài/Cài lại/Gỡ (gỡ cần bấm hai lần, 4 giây), công tắc theo dõi (khi truyền `enabled`+`onToggle`), nút Làm mới, trạng thái tải/lỗi/rỗng, thông báo kết quả (`role=status`/`alert`). i18n vi+en (`makeTa`, chạy được trước khi đăng ký namespace), CSS `adp-` (`adapters.css`, tương phản ≥ 4,5:1 có test, `:focus-visible`, giảm chuyển động, nút ≥ 32 px, `forced-colors`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

### A. `applyEnvelope` (src/main/app/snapshot.ts) — thay nhánh if codex
```ts
import { normalizeEnvelope } from "../../adapters/registry";   // bỏ import normalizeHook/normalizeCodex
export function applyEnvelope(env: HookEnvelope) {
  if (!modOn("agents")) return;
  // cờ theo agent: settings.features.agents.adapters[id] (mặc định claude/codex bật, còn lại tắt — xem DEFAULT_AGENTS_SETTINGS)
  const id = env.agent ?? "claude";
  if (agentsSettings().adapters[id] === false) return;
  const ev = normalizeEnvelope(env, { storePrompt: ctx.settings.storePrompt, resolveOriginator: codexOriginator });
  if (ev) store.apply(ev);
}
```
`codexOriginator` có sẵn chữ ký `(path: unknown) => string | undefined`. Id lạ → `null` (bỏ qua), không ném.

### B. `onPermission` (src/main/index.ts) — thay nhánh `if (env.agent === "codex")`
```ts
import { adapterFor } from "../adapters/registry";
onPermission: (env, res) => {
  if (!ctx.settings.approveFromIsland || !modOn("agents")) { res.writeHead(200); return void res.end("{}"); }
  const a = adapterFor(env.agent ?? "claude");
  if (!a?.permission || agentsSettings().adapters[a.id] === false) { res.writeHead(200); return void res.end("{}"); }
  const p = (env.payload ?? {}) as Record<string, unknown>;
  const sessionId = String(p.session_id ?? p.sessionId ?? "");        // Copilot camelCase dùng sessionId
  applyEnvelope({ ...env, payload: { session_id: sessionId, cwd: p.cwd, transcript_path: p.transcript_path, hook_event_name: "Notification", notification_type: "permission_prompt", message: `Xin quyền: ${String(p.tool_name ?? p.toolName ?? "")}` } });
  const wrapped = a.permission.wrapResponse ? a.permission.wrapResponse(res) : res;   // dịch câu trả lời kiểu Claude → schema của agent
  const req = broker.add(sessionId, p, wrapped, a.id === "claude" ? "claude" : "codex");  // "codex" = không có "luôn cho phép"/câu hỏi
  if (a.id !== "claude") applyCodexExtras(req, a.permission.extras(p));                  // (hàm trong integrate.ts; đổi tên chung nếu muốn)
  inboxTap.agent?.({ type: "permission", sessionId, project: String(p.cwd ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "", agent: a.id, tool: String(p.tool_name ?? p.toolName ?? ""), at: Date.now(), requestId: req.id });
}
```
Lưu ý: `PermissionBroker.add(…, source)` hiện chỉ nhận `"claude" | "codex"`; agent mới truyền `"codex"` cho tới khi vùng M6-queue mở rộng kiểu. Chỉ Claude, Codex, Copilot có `permission` (Copilot ⚠️). `respond(decision, payload, opts)` là đầu ra NATIVE của agent (dùng cho test/điện thoại nếu cần trả lời trực tiếp); luồng broker dùng `wrapResponse`.

### C. Dịch vụ — `src/main/features/adapters.ts` (người tích hợp viết)
```ts
import { homedir } from "node:os";
import { createAdapterService, createRun } from "../adapters/service";
const svc = createAdapterService({
  homeDir: homedir(), env: process.env, run: createRun(), log: (m) => releaseLog()(m),
  approveFromIsland: () => ctx.settings.approveFromIsland, hasNode: undefined /* mặc định dò `node --version` */,
});
// ADAPTERS_CHANNELS (agent-types.ts):
//   status    → () => svc.status()                 : Promise<AdapterStatusEx[]>
//   install   → (id: unknown) => svc.install(id)   : Promise<AdapterActionResult>   (không ném; id kiểm bên trong)
//   uninstall → (id: unknown) => svc.uninstall(id) : Promise<AdapterActionResult>
//   refresh   → () => svc.refresh()                : Promise<AdapterStatusEx[]>
// Mức "process": gọi trong vòng quét định kỳ (≈ 20 s, thưa hơn khi tiết kiệm pin):
//   for (const ev of await svc.pollProcesses((id) => agentsSettings().adapters[id])) store.apply(ev);
```
Chữ ký đầy đủ: `createAdapterService(deps: AdapterServiceDeps): AdapterService` với `AdapterService { status(); install(id: unknown, opts?: { permissions?: boolean }); uninstall(id: unknown); refresh(); pollProcesses(enabled?: (id: AgentId) => boolean): Promise<AgentEvent[]> }`. `IslandNsName` (global.d.ts) và `NAMESPACES` (preload.ts) cần thêm `"adapters"`. Khi `settings.features.agents.adapters[id]` đổi từ tắt → bật, nên gọi `svc.refresh()`.

### D. Giao diện Cài đặt › Agent
```tsx
import { AdaptersSection } from "../adapters";
<AdaptersSection lang={lang} enabled={agents.adapters} onToggle={(id, on) => setFeature("agents", { adapters: { ...agents.adapters, [id]: on } })} />
```
- CSS: chép `src/renderer/adapters/adapters.css` thành `src/renderer/styles/adapters.css` (thư mục `styles/` được nạp tự động qua `import.meta.glob`; vùng M6-adapters không có quyền ghi vào đó). Test `tests/adapters/ui.test.ts` đọc tệp ở vị trí hiện tại — nếu chuyển thì sửa đường dẫn trong test.
- i18n: thêm `adapters` vào `NAMESPACES` trong `i18n.ts` (không bắt buộc: `AdaptersSection` dùng `makeTa` đọc thẳng dict).
- Thông báo lỗi từ main bằng tiếng Việt (đã che home); giao diện tiếng Anh vẫn hiện nguyên câu đó (mã ngắn `unsupported`/`invalid-agent` thì được dịch).

### E. Dọn khi gỡ ứng dụng (`packaging/uninstall-cleanup.cjs`, vùng release)
Hiện chỉ gỡ hook Claude + Codex. Hook của Gemini/Cursor/Copilot cũng cần gỡ khi người dùng đồng ý:
```js
const { resolveAdapterPaths } = require(path.join(dist, "adapters", "paths.js"));
const p = resolveAdapterPaths(os.homedir(), process.env);
for (const m of ["gemini-hooks-config.js:geminiHooks", "cursor-hooks-config.js:cursorHooks", "copilot-hooks-config.js:copilotHooks"]) {
  const [f, n] = m.split(":"); try { require(path.join(dist, "cli", f))[n].uninstall(p); } catch { /* im lặng */ }
}
```
(Đường dẫn `dist/...` theo cấu trúc build hiện có của file đó.)

### F. Khác
- Phiên của agent mới có `source: "cli"` (Gemini, Copilot, process) hoặc `"unknown"` (Cursor); danh tính agent nằm ở `Session.agent`. `main/launch.ts` (`s.source !== "codex"` coi là Claude) và nhãn nguồn trong `AgentsTab/Home` nên đọc `agent` (vùng M6-session / nối).
- Hook từ xa (WSL/SSH/container): `hook/hook.js` (vùng remote) sẽ nhận `envId`/token riêng; ba hook mới (`gemini|cursor|copilot-hook.js`) dựng phong bì qua `buildEnvelope` (đã export) và CHƯA có `envId`. Nếu remote đổi giao thức phong bì, cần đồng bộ ba hàm này (và `codex-hook.js`).
- `electron-builder.yml` đã đóng gói cả thư mục `hook/` nên hook mới đi theo; `main/index.ts` chỉ đồng bộ lại `hook.js` đã cài (chưa đồng bộ `agent-island-<id>-hook.js`): nên gọi `svc.install(id)` lại khi app cập nhật nếu `status().hookState.outdated`, hoặc thêm bước chép tương tự dòng `copyFileSync(hookJsSource(), t)`.
- `scripts/check-ownership.mjs` chưa biết các agent M6 (báo "Không biết agent adapters"); tệp đã thay đổi đều nằm trong vùng M6-adapters của `OWNERSHIP.md`.

## Kiểm thử
`tests/adapters/` (xem số liệu trong báo cáo cuối): `registry` (so với hàm cũ), `gemini` / `cursor` / `copilot` (chuẩn hóa từ ví dụ trong tài liệu — ghi nguồn ở đầu mỗi file — cộng bộ kiểm trình cài chung `installer-suite.ts`: sao lưu, gỡ sạch, BOM, JSON hỏng, cấu trúc lạ, không ghi được, đổi dataDir, thiếu Node, đường dẫn có dấu cách/Unicode), `hook-scripts` (spawn `node` thật + máy chủ giả: gửi/spool/stdin rác/quyền allow-deny/hết giờ/sập), `claude-codex-hooks`, `service`, `process-watch`, `ui` (react-dom/server + tương phản CSS), `client`.
