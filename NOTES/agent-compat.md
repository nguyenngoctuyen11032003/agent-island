# Tương thích agent (M6 · adapters)

Ngày kiểm tra: **2026-12-17**. Máy: Windows 11, Node v24.19.0.
Ký hiệu: ✅ = đã chạy/kiểm chứng thật (ghi rõ cách); ⚠️ = chưa kiểm chứng với công cụ thật (chỉ dựa tài liệu chính thức hoặc mã nguồn).

## 1. Phiên bản đo được trên máy này

Chỉ chạy `--version` (không đăng nhập, không ghi cấu hình):

| Công cụ | Lệnh | Kết quả |
|---|---|---|
| Claude Code | `claude --version` | `2.1.348 (Claude Code)` (`C:\Users\TUYEN\.local\bin\claude.exe`) |
| Codex CLI | `codex --version` | `codex-cli 0.166.0` (cài bằng npm) |
| Gemini CLI | `where gemini` | không có trên PATH |
| Cursor / cursor-agent | `where cursor`, `where cursor-agent` | không có trên PATH |
| GitHub Copilot CLI | `where copilot` | chỉ thấy `copilot-shim` của VS Code, KHÔNG chạy (chưa rõ có phải Copilot CLI) |
| OpenCode | `where opencode` | không có |
| Aider | `where aider` | không có |

Chỉ kiểm tra SỰ TỒN TẠI của thư mục cấu hình, không đọc nội dung: `~/.codex`, `~/.gemini`, `~/.copilot` có; `~/.cursor` không có; `~/.codex/hooks.json` không có (hook Codex chưa cài trên máy này).

## 2. Trường payload đã kiểm chứng trong mã (Claude Code, Codex)

Nguồn kiểm chứng: `src/adapters/hooks.ts` + `tests/normalize.test.ts` (Claude), `src/adapters/codex.ts` + `tests/codex/**` + `NOTES/codex-monitor-spec.md` (Codex). Hai adapter mỏng `claude-adapter.ts` / `codex-adapter.ts` không đổi hành vi (so sánh trực tiếp trong `tests/adapters/registry.test.ts`).

### Claude Code (đọc bởi `normalizeHook`) ✅ (qua test; phiên bản 2.1.348 chưa chạy lại hook trực tiếp trong lần kiểm tra này)
`session_id, cwd, transcript_path, hook_event_name, tool_name, tool_input, tool_use_id, tool_response, duration_ms, notification_type, message, last_assistant_message, agent_id, agent_type, prompt, source, reason/error, session_title, permission_suggestions`.
Quyền: broker ghi `hookSpecificOutput.decision` kiểu Claude (`decisionOutput(…,"claude")`).

### Codex (đọc bởi `normalizeCodex`) ✅ (qua test/hợp đồng; 0.166.0 chỉ đo `--version`)
Trường chung: `session_id, cwd, hook_event_name, transcript_path (có thể null), model, permission_mode, turn_id`.
Sự kiện: SessionStart/End, SubagentStart/Stop, UserPromptSubmit, PreToolUse, PermissionRequest, PostToolUse, PreModelRequest, PostModelRequest, PreCompact, PostCompact, Stop, Interrupt.
Trả lời `PermissionRequest`: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"|"deny","message"?}}}`; `updatedInput`/`updatedPermissions`/`interrupt` làm Codex fail-closed nên bị lọc (`sanitizeCodexDecision`). Mức dùng: `token_count` trong rollout (`readCodexUsage`).
⚠️ Tên công cụ Codex thực tế (`shell`, `apply_patch`, …) chưa kiểm chứng hết với 0.166.0.

## 3. Ma trận hỗ trợ

| Agent | Mức | Duyệt quyền từ island | Mức dùng | Cài tự động | Kiểm chứng | Hạn chế |
|---|---|---|---|---|---|---|
| Claude Code | hooks | có | có (statusline) | có (`~/.claude/settings.json`) | ✅ test + phiên bản 2.1.348 đo; hook thật đã dùng ở các mốc trước | — |
| Codex CLI | hooks | có | có (rollout `token_count`) | có (`$CODEX_HOME/hooks.json`) | ✅ test + `codex-cli 0.166.0` đo `--version`; ⚠️ tên công cụ | `limit_codex`: không có luôn-cho-phép/câu hỏi |
| Gemini CLI | hooks | không (Notification chỉ quan sát) | không | có (`~/.gemini/settings.json`) | ⚠️ chỉ theo tài liệu + mã nguồn; chưa chạy Gemini CLI thật | không có `tool_use_id` (ghép bằng mã băm); chưa rõ shell trên Windows |
| Cursor | hooks (chỉ quan sát) | không (không đăng ký hook quyền, vì JSON sai làm CHẶN hành động) | không | có (`~/.cursor/hooks.json`) | ⚠️ tài liệu chuyển hướng sang trang Grok Build; chưa chạy Cursor thật | chỉ thấy công cụ khi đã xong; không có `tool_start` |
| GitHub Copilot CLI | hooks | có, ⚠️ (schema stdin `permissionRequest` không có trong tài liệu) | không | có (`~/.copilot/hooks/agent-island.json`) | ⚠️ chưa chạy Copilot CLI thật | không đăng ký `preToolUse` (fail-closed); không có `tool_start`; PowerShell cần pwsh 7 |
| OpenCode | process | không | không | không | ⚠️ chỉ qua tài liệu plugin; chưa chạy | chỉ plugin trong tiến trình, tài liệu không nêu tên sự kiện/payload |
| Aider | process | không | không | không | ⚠️ chỉ qua tài liệu; chưa chạy | không có hook; `--notifications-command` không truyền dữ liệu |

"Mức process" = chỉ biết tiến trình bắt đầu/kết thúc (qua `tasklist`), không biết lượt làm việc hay công cụ; không đọc màn hình, không bắt phím.

## 4. Đã chạy thật trong phiên này

- ✅ Test tự động trên thư mục tạm (không chạm cấu hình thật): bộ cài chung cho Gemini/Cursor/Copilot (sao lưu, gỡ sạch, BOM, JSON hỏng, cấu trúc lạ, không ghi được, đổi `AGENT_ISLAND_HOME`, thiếu Node, đường dẫn có dấu cách/Unicode), chuẩn hóa sự kiện từ ví dụ trong tài liệu, ba file `hook/*-hook.js` được spawn bằng `node` thật với máy chủ giả.
- ✅ `powershell.exe -Command` trên Windows 11 chuyển stdin đã pipe cho `node` (dạng lệnh `node "path" --source …` dùng cho Gemini/Cursor); riêng Copilot vẫn dùng khung `ReadToEnd`.
- ⚠️ CHƯA có lần chạy nào với Gemini CLI / Cursor / Copilot CLI / OpenCode / Aider thật — cần người dùng thử: cài hook qua nút trong Cài đặt › Agent, chạy một phiên ngắn, xem island có hiện phiên.
