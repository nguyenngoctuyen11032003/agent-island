# Agent C — Theo dõi Codex (hooks, quyền, giới hạn dùng)

Nhánh `feat/codex-monitor`. Thiết kế chi tiết: `NOTES/codex-monitor-spec.md`.

## Đã làm

1. **Ghi/gỡ `hooks.json`** (`src/cli/codex-hooks-config.ts`, `src/cli/codex-cli.ts`).
   - Đường dẫn: `$CODEX_HOME/hooks.json`, mặc định `~/.codex/hooks.json`.
   - Hook cho 7 sự kiện: SessionStart, UserPromptSubmit, PreToolUse, PermissionRequest, PostToolUse, Stop, SessionEnd.
   - Mục của app nhận diện bằng dấu `agent-island` trong lệnh. Gộp vào hook sẵn có của người dùng, không ghi đè.
   - Sao lưu trước khi ghi. Cài hai lần không đổi gì. JSON hỏng hoặc sai cấu trúc thì dừng và báo `CodexHooksError`, không ghi.
   - Trên Windows, lệnh hook là một dòng PowerShell. Nó đọc stdin dạng UTF-8 rồi chuyển cho `node "<hook>" --source codex`.
   - Thời gian chờ: PermissionRequest 600 s, SessionEnd 3 s, các sự kiện khác 10 s.
   - Lệnh con `install-codex [--permissions]` và `uninstall-codex` nằm trong `runCodexCli`. Chưa nối vào `src/cli/index.ts` (xem yêu cầu tích hợp).
2. **Hook `hook/codex-hook.js`.**
   - Luôn thoát mã 0 và không in gì, trừ câu trả lời quyền.
   - Bỏ qua khi có `AGENT_ISLAND_INTERNAL`.
   - Đọc cổng, token và `approveFromIsland` trong `~/.agent-island`.
   - POST tới `127.0.0.1` với phong bì `{v:1, agent:"codex", …}`. Lỗi mạng thì ghi spool như hook Claude.
   - Câu trả lời quyền được lọc, chỉ giữ `allow` hoặc `deny` (kèm `message`). Mọi thứ khác, hoặc khi hết 590 s, hook không in gì, nên Codex tự hỏi ở terminal.
3. **Chuyển đổi sự kiện** (`src/adapters/codex.ts`).
   - `normalizeCodex` đi qua `normalizeHook` có sẵn, nên reducer không phải sửa.
   - Nó thêm nhãn nguồn `codex-cli`, `codex-exec`, `codex-vscode` hoặc `codex-app`, tóm tắt lệnh shell và `apply_patch`, và đánh dấu lỗi công cụ.
   - `codexPermissionExtras` lấy lệnh hoặc diff và cờ nguy hiểm theo `core/danger.ts`. Nó luôn tắt "Luôn cho phép" và phần câu hỏi.
   - `codexDecisionOutput` dựng câu trả lời đúng schema Codex.
4. **Giới hạn dùng.**
   - `src/adapters/codex-sessions.ts` chỉ đọc phần đuôi của file rollout mới nhất trong `sessions/`. Nó chỉ lấy `rate_limits` và `token_count`, không đọc nội dung hội thoại.
   - `src/core/codex-usage.ts` gồm các hàm thuần: cửa sổ 5 giờ và tuần, % ngữ cảnh, ước tính "đầy sau…", và lọc bỏ cửa sổ đã qua giờ reset.
5. **Nguồn và phiên chết.**
   - `readOriginator` đọc `originator` ở dòng đầu rollout; `codexOrigin` đổi nó ra nhãn nguồn.
   - `codexRunning` dùng `tasklist`. `codexDeadSessions` trả về các phiên đã im lặng quá lâu khi không còn `codex.exe`. Codex không cho PID qua hook.
6. **Cài đặt › Codex** (`src/renderer/settings-tabs/codex.tsx`, IPC `codex:*` trong `src/main/features/codex.ts`).
   - Trang hiện phiên bản Codex, thư mục, Node.js và trạng thái hook.
   - Có nút Cài, Gỡ, công tắc duyệt quyền trên island và hướng dẫn tin cậy hook bằng `/hooks`.
   - Nút "Kiểm tra kết nối" chạy hook thật với chuỗi sự kiện giả, rồi báo 4 bước kiểm tra.
   - Trang báo rõ khi máy chưa cài Codex hoặc Node.js, và có trạng thái đang tải và lỗi.
7. **Test** `tests/codex/*` có 7 file và 77 test. Chúng phủ:
   - bộ chuyển đổi payload;
   - ghi và gỡ `hooks.json`: chưa có file, có hook người dùng, JSON hỏng, cài hai lần, gỡ chính xác;
   - hook chạy thật bằng `node` với server giả, gồm cả spool và lọc câu trả lời;
   - usage từ fixture sessions và định dạng câu trả lời quyền.

## File đã đổi

Tất cả đều thuộc danh sách sở hữu của Agent C.

- Mới: `hook/codex-hook.js`, `src/adapters/codex.ts`, `src/adapters/codex-sessions.ts`, `src/cli/codex-cli.ts`, `src/cli/codex-hooks-config.ts`, `src/core/codex-usage.ts`, `tests/codex/*.test.ts`, `NOTES/codex-monitor-spec.md`, `NOTES/codex-monitor.md`.
- Sửa: `src/main/features/codex.ts`, `src/main/settings-fragments/codex.ts`, `src/renderer/settings-tabs/codex.tsx`, `src/renderer/i18n/codex.ts`, `src/renderer/types/codex.d.ts`.

## Kiểm tra tự động

`npm run typecheck`, `npm test` (61 file, 655 test, sau khi gộp main mới nhất) và `npm run build` đều đạt. `node scripts/check-ownership.mjs C HEAD --base origin/main` cũng đạt.

## Đã chạy thật trên Windows 11

Máy dùng codex-cli 0.166.0. Mọi lần chạy dùng HOME và CODEX_HOME tạm; `~/.codex` thật không bị ghi.

- `install-codex` ghi `hooks.json` đúng định dạng. Codex 0.166 chạy hook qua PowerShell (lần thử dùng `--dangerously-bypass-hook-trust`).
- Server nhận đúng SessionStart và UserPromptSubmit qua `127.0.0.1`, có token và `agent:"codex"`.
  - Khóa của SessionStart: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `model`, `permission_mode`, `source`.
  - UserPromptSubmit có thêm `turn_id` và `prompt`.
- Chạy app cô lập của nhánh này cùng Codex thật: island hiện "Agent · cx-work · Codex · Đang suy nghĩ…". Sau khi lượt chạy kết thúc, island trở về trạng thái nghỉ.
- Cài đặt › Codex nhận đúng phiên bản, thư mục, Node.js và hook đã cài. "Kiểm tra kết nối" báo ✓ cả 4 bước, và phiên giả hiện trên island.
- Đọc usage từ `~/.codex` thật (chỉ đọc, chỉ lấy con số): nhận được cửa sổ 300 phút (3%) và 10080 phút (16%). Cả hai đã qua giờ reset nên bị lọc bỏ đúng. Ngữ cảnh 2.9%.

## Cách kiểm thử thủ công

1. `npm run build`, mở app, vào Cài đặt › Codex, bấm **Cài**. Bật "Duyệt quyền trên island" nếu muốn duyệt quyền ở island.
2. Chạy `codex`, gõ `/hooks` và tin cậy các hook của Agent Island. Việc này chỉ cần làm một lần.
3. Gửi một câu hỏi. Island phải hiện phiên Codex đang suy nghĩ, rồi hiện xong.
4. Yêu cầu Codex chạy một lệnh cần quyền. Island phải hiện lệnh, nút Cho phép và Từ chối, và không có "Luôn cho phép". Bỏ qua thì sau khoảng 10 phút câu hỏi quay về terminal.
5. Bấm **Kiểm tra kết nối** để thử mà không cần Codex. Bấm **Gỡ** thì `hooks.json` chỉ còn hook của người dùng.

## Chưa kiểm chứng

- PreToolUse, PermissionRequest, PostToolUse, Stop và SessionEnd với một lượt Codex chạy thành công thật.
  - Home tạm chưa đăng nhập nên lượt chạy lỗi 401 trước khi tới công cụ.
  - Định dạng câu trả lời PermissionRequest theo tài liệu Codex và đã có test, nhưng chưa thấy Codex thật nhận nó.
- Luồng tin cậy `/hooks` trong TUI: chỉ đã thử bằng cờ bỏ qua tin cậy.
- Giá trị `originator` của VS Code extension và Codex app: máy chỉ có CLI.
- Duyệt quyền Codex và hold-to-allow trên island: phần này cần người tích hợp nối vào (xem dưới).
- Giới hạn dùng còn hiệu lực trên UsageRings: dữ liệu trên máy đã hết hạn, và UsageRings chưa được nối.

## Nguồn tham khảo

Hành vi Codex đối chiếu với `docs/agents.md` của quiera-island (GPL-3.0, chỉ đọc), rồi kiểm lại trên codex-cli 0.166.0 thật. Không chép mã; dòng lệnh PowerShell tự viết theo cùng cách làm.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`src/main/index.ts`, khi nhận sự kiện có `env.agent === "codex"`:** dùng `normalizeCodex(env, opts, readOriginator(payload.transcript_path))` thay cho `normalizeHook`. Khi đó island có nhãn nguồn, tóm tắt lệnh và trạng thái lỗi của công cụ.
2. **`index.ts`, yêu cầu quyền của Codex:**
   - lấy thông tin hiển thị bằng `codexPermissionExtras(payload)` thay cho `permissionExtras`;
   - trả lời bằng `codexDecisionOutput(...)`. Hết hạn thì trả chuỗi rỗng, để Codex hỏi ở terminal.
   - Lưu ý: `broker.add(…, "codex")` đã bỏ "Luôn cho phép".
3. **`index.ts`, phiên chết:** định kỳ (khoảng 30 s) gọi `codexRunning()` và `codexDeadSessions(sessions, {now, codexRunning, quietMs})`, rồi kết thúc các phiên được trả về.
4. **`index.ts`, trình cài cũ:** gỡ handler `codex:install` và `codex:uninstall`, và phần `codex` trong `hooksStatus()`. Chúng ghi hook bằng định dạng cũ, nên có hai trình cài ghi hai kiểu lệnh khác nhau. Trang Cài đặt › Codex mới dùng `codex:status`, `codex:hooks-install` và `codex:hooks-uninstall`.
5. **UsageRings.tsx:** hiển thị Codex cạnh Claude từ IPC `codex:usage`, hoặc từ `liveCodexWindows(readCodexUsage()?.windows ?? [], Date.now())`. Mỗi cửa sổ có `minutes`, `used` (%), `resetsAt` (giây) và `fullIn` (phút, có thể không có).
6. **`src/cli/index.ts`:**
   - nối các lệnh con: `const code = runCodexCli(cmd, rest); if (code !== null) { process.exitCode = code; return; }`;
   - thêm `CODEX_CLI_HELP` vào phần trợ giúp.
7. **Ngoài phạm vi C:** trong worktree này có thay đổi chưa commit ở `src/main/index.ts` (kiểm tra `isDestroyed()`) và `src/renderer/styles/assistant.css` (sửa `*/` làm đóng sớm comment). Chúng không phải của Agent C nên không được commit ở đây. Chủ file nên xem lại.
