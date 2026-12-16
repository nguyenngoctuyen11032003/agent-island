# Spec — Agent C · codex-monitor (nhánh `feat/codex-monitor`, IPC `codex:*`)

> Sub-agent làm theo brief đã chốt của điều phối viên (BRIEF C). Không có vòng duyệt spec với người dùng:
> giả định ghi rõ bên dưới; điều phối viên duyệt khi review.

## Mục tiêu
Theo dõi Codex (CLI / VS Code / app) như Claude: phiên + bước làm, duyệt quyền từ island, giới hạn dùng 5 giờ/tuần,
cài/gỡ hook an toàn, tab Cài đặt › Codex. Mọi thứ nằm trong file của C; phần cần nối vào file chung → "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

## Sự thật đã kiểm trên máy (Windows 11, `codex-cli 0.166.0`)
- `codex features list` → `hooks stable true`.
- Schema hook nhúng trong `codex.exe` (trích ra, chỉ đọc): input của SessionStart/UserPromptSubmit/PreToolUse/PermissionRequest/
  PostToolUse/Stop/SessionEnd có `session_id, cwd, hook_event_name, transcript_path (nullable), model, permission_mode, turn_id…`
  (giống Claude Code). Output PermissionRequest: `{"hookSpecificOutput":{"hookEventName":"PermissionRequest","decision":{"behavior":"allow"|"deny","message"?}}}`;
  `updatedInput`/`updatedPermissions`/`interrupt:true` → Codex "fail closed". Handler: `type:"command", command, commandWindows?, timeout, async?, statusMessage?`.
- Tin cậy hook: Codex lưu `trusted_hash` theo nội dung lệnh → lệnh phải ổn định (cài lại y hệt không bắt tin cậy lại).
- `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`: bản ghi `event_msg/token_count` có `payload.rate_limits.primary|secondary
  {used_percent, window_minutes, resets_at}` và `payload.info.{last_token_usage.total_tokens, model_context_window}`.
  Dòng đầu `session_meta` có `originator` (`codex_vscode`, `codex_exec`, …).
- Máy KHÔNG có `~/.codex/hooks.json` → dùng fixture + CODEX_HOME tạm.

## Giả định
1. Tên tool Codex (`Bash`/`shell`/`exec_command`/`apply_patch`/`mcp__*`) chưa thấy tận mắt → adapter nhận nhiều tên, ghi "chưa kiểm chứng".
2. Windows: `command` là dòng PowerShell (đọc stdin rồi pipe cho `node`, như Quiera); macOS/Linux: `node "<hook>" --source codex`. Không dùng `commandWindows` (chưa kiểm chứng).
3. Không lấy được PID Codex rẻ trong hook (hook chạy dưới PowerShell) → phiên chết = không còn tiến trình `codex(.exe)` nào HOẶC im lặng quá ngưỡng.
4. Không sửa reducer/store/index.ts/UsageRings → cung cấp hàm thuần + yêu cầu tích hợp.

## Thành phần (file sở hữu)
| File | Vai trò |
|---|---|
| `src/cli/codex-hooks-config.ts` | Thuần + IO: thêm/gỡ/trạng thái hook trong hooks.json; sao lưu; ghi nguyên tử; JSON hỏng → `CodexHooksError`, không ghi. |
| `hook/codex-hook.js` | Hook Node: im lặng, luôn exit 0, `agent:"codex"`, 127.0.0.1 + token, spool; PermissionRequest chờ ≤590 s, chỉ in output Codex hợp lệ đã lọc. |
| `src/adapters/codex.ts` | `normalizeCodex` (payload → `AgentEvent`), tóm tắt tool Codex, `codexDecisionOutput`, nhận diện nguồn (originator). |
| `src/adapters/codex-sessions.ts` | IO chỉ đọc: tìm rollout mới nhất, đọc đuôi file lấy số; đọc `originator`; kiểm tra tiến trình codex; phân loại phiên chết. |
| `src/core/codex-usage.ts` | Thuần: rate_limits → `UsageWindow[]`, % context, ước tính "đầy sau…". |
| `src/main/features/codex.ts` | IPC `codex:status|hooks-install|hooks-uninstall|test|usage` + module nền `codex` (đọc giới hạn mỗi 60 s). |
| `src/main/settings-fragments/codex.ts` | `{ readUsage: true, quietMin: 30 }`. |
| `src/renderer/settings-tabs/codex.tsx` + `i18n/codex.ts` + `types/codex.d.ts` | Trang Cài đặt › Codex. |
| `src/cli/codex-cli.ts` | `install-codex [--permissions]`, `uninstall-codex`. |

## Tiêu chí xong
- Test: converter payload; hooks.json (chưa có / có hook người dùng / JSON hỏng / cài 2 lần / gỡ); usage từ fixture; định dạng trả lời quyền;
  hook thật (spawn `node codex-hook.js`) gửi event, spool khi app tắt, 2 yêu cầu quyền song song không lẫn, output đã lọc.
- typecheck/test/build xanh, check-ownership đạt, chạy app thật cô lập (USERPROFILE tạm, cổng 47702) xem tab Codex + "Kiểm tra kết nối".

## Ranh giới
- Luôn: CODEX_HOME tạm khi thử; validate tham số IPC; spawn bằng mảng tham số.
- Không: ghi ~/.codex thật, đọc nội dung hội thoại, thêm dependency, sửa file chung, dùng lại `codex:install`/`codex:uninstall`.
