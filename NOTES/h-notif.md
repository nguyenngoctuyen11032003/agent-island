# Thông báo của agent: chỉ báo điều THẬT SỰ cần bạn; nhấp = đã đọc (nhánh `feat/h-notif`)

Ký hiệu: ✅ đã chạy thật và thấy đúng · ⚠️ chưa kiểm chứng được thật / suy ra từ mã hoặc tài liệu · ⬜ không làm.

## 0. Tóm tắt cho người dùng

- **Niềm tin "agent chính tự điều phối quyền của agent con" là SAI theo mã và hook thật.** Yêu cầu quyền của subagent đi qua đúng hook `PermissionRequest` như agent chính (chỉ thêm `agent_id`, `agent_type`) và **chặn chờ người dùng** y như agent chính; không có dấu hiệu nào trong payload/mã cho thấy agent chính trả lời thay. Vì vậy island **không bỏ** yêu cầu của subagent (bỏ là agent con đứng chờ vô hạn); thay vào đó **gom** chúng vào một thẻ của phiên (gắn nhãn "Agent con: X"), không thêm âm/mục hộp thư cho từng yêu cầu. ⚠️ Chưa quan sát được ở phiên Claude Code **tương tác** thật (chỉ có `claude -p`, xem `NOTES/agent-roster.md` §2); `AskUserQuestion`/`ExitPlanMode`/`Notification` từ subagent chưa từng thấy trong `-p`.
- Nhấp vào MỌI thông báo trên island (popup, thẻ, chip, roster, mục hộp thư agent) = đã đọc: huy hiệu hộp thư giảm, popup tạm đóng. Thẻ quyền/câu hỏi **chưa quyết** thì nhấp chỉ chuyển sang "Đã xem, chưa quyết" (hết nháy/âm, vẫn chờ, **không bao giờ tự cho phép/từ chối**).
- Chỉ ba loại được báo: **chặn** (quyền, câu hỏi, duyệt kế hoạch, elicitation → có lựa chọn ngay trên island), **cần làm tiếp** (agent chính dừng mà tin nhắn cuối hỏi/đề nghị bước tiếp → popup có trích đoạn + nút "Mở terminal"), còn **thông tin** (xong thường, subagent bắt đầu/xong, tiến độ, idle) thì **im lặng**. Cài đặt mới "Báo cả khi agent chạy xong mà không cần tôi" (mặc định TẮT) bật lại thông báo "xong".

## 1. Bảng: sự kiện → lớp → hiển thị (`src/core/notify-class.ts`, `classifyEvent`)

| Sự kiện hook | Điều kiện | Lớp | Hiển thị |
| --- | --- | --- | --- |
| `PermissionRequest` | công cụ thường | **chặn** (lý do `permission`) | Thẻ quyền: Cho phép / Luôn cho phép… / Từ chối / Để terminal; 1 âm + 1 mục hộp thư |
| `PermissionRequest` | `AskUserQuestion` | **chặn** (`question`) | Thẻ câu hỏi, nút theo từng lựa chọn |
| `PermissionRequest` | `ExitPlanMode` | **chặn** (`plan`) | Thẻ duyệt kế hoạch |
| `PermissionRequest` | có `agent_id` (subagent) | **chặn**, `grouped` | Vào CÙNG hàng đợi/thẻ của phiên ("1/3"), nhãn "Agent con: X"; không âm/mục hộp thư riêng nếu phiên đã có thẻ đang chờ |
| `Notification` | `permission_prompt`, `elicitation_dialog`, `elicitation_url_dialog`, `agent_needs_input`, không loại | **chặn** | Nếu không có thẻ trả lời được: dòng "Cần bạn trả lời ở terminal" + nút **Mở terminal** thật (`session:focus`) — không nút giả |
| `Notification` | `idle_prompt` | bỏ (`idle-merged`) | Chỉ ghi dòng thời gian; gộp với "cần làm tiếp" (không báo hai lần) |
| `Notification` | loại khác | thông tin | Im lặng |
| `Stop` (agent chính) | tin nhắn cuối hỏi/đề nghị bước tiếp | **cần làm tiếp** | Popup ưu tiên 2, không bền: trích đoạn ≤ 140 ký tự (đã che bí mật) + "Mở terminal"; 1 âm + 1 mục hộp thư `ask|…` |
| `Stop` | không hỏi / không đọc được tin nhắn cuối | thông tin | Im lặng (trừ khi bật "Báo cả khi xong") |
| `Stop` kèm subagent còn chạy | — | hoãn | Chưa phải "xong"; báo khi subagent cuối kết thúc (logic cũ giữ nguyên) |
| `StopFailure` | — | cần làm tiếp | Popup với thông báo lỗi ngắn |
| `SubagentStart/Stop`, tiến độ | — | thông tin | Im lặng |
| `PreToolUse`, `PostToolUse(Failure)`, `UserPromptSubmit`, `SessionStart/End`… | — | bỏ | Không thông báo; nhưng dùng để **dọn** (§3) |

Thứ tự ưu tiên khi nhiều thứ cùng có: chặn > cần làm tiếp > thông tin. DND/chế độ tập trung vẫn như cũ (chặn `priority < 4` trừ khi break-through).

Nhận diện "cần làm tiếp" (`detectFollowUp`): thuần, hai ngôn ngữ vi/en, chỉ xét ≤ 1500 ký tự cuối, bỏ khối mã; loại các câu chào kết ("cần gì thêm không", "anything else?"); khớp: kết thúc bằng dấu hỏi, đề nghị ("Bạn có muốn…", "Do you want me to…", "Should I…", "Would you like…", "If you'd like I can…"), danh sách lựa chọn đánh số có dẫn nhập. Văn bản lấy từ `last_assistant_message` của hook `Stop` (Claude Code 2.1.348 có trường này); không đọc được ⇒ coi là chưa biết ⇒ KHÔNG báo (không làm phiền). ⬜ Không làm phương án đọc đuôi transcript (không cần thiết khi payload đã có tin nhắn, và tránh đọc tệp ngoài ý muốn). Văn bản chỉ nằm trong RAM, đã che/cắt, không gửi đi đâu.

## 2. Hành vi subagent tìm được (câu hỏi A)

Nguồn: `NOTES/agent-roster.md` §2 (Claude Code thật 2.1.348, `claude -p`) + mã `src/adapters/hooks.ts`, `src/main/server.ts`, `src/main/permissions.ts`.

- ✅ `PermissionRequest` của subagent có `agent_id`, `agent_type`, `tool_name`, `permission_suggestions`; `PreToolUse/PostToolUse` bên trong subagent có `agent_id`; công cụ của agent chính **không** có `agent_id`.
- ✅ (mã) `/permission` giữ kết nối HTTP mở tới 590 s; hook chờ island hoặc terminal. Với subagent cũng vậy ⇒ **agent con bị chặn chờ người dùng**, không phải agent chính trả lời.
- ✅ Agent chính `Stop` nhiều lần khi subagent nền còn chạy (payload có `background_tasks`); mỗi subagent xong chèn một `UserPromptSubmit` là `<task-notification>` — đây KHÔNG phải người dùng gõ, nên không được coi là "người dùng đã đi tiếp" (cờ `synthetic`, xem §3).
- ⚠️ Chưa kiểm chứng ở phiên tương tác thật: (a) Claude Code **có hủy** hook `PermissionRequest` khi bạn trả lời ở terminal không (đây là điểm ⚠️ còn lại của `report-M6.md`); (b) `AskUserQuestion`/`ExitPlanMode`/`Notification` do subagent phát. Cả hai đã có lưới an toàn (§3) nên đúng cả khi giả định sai.
- Mặc định an toàn giữ nguyên: hết giờ/lỗi ⇒ `{}` (terminal tự hỏi); island **không bao giờ** tự cho phép hay từ chối; "Luôn cho phép" chỉ cho loại không nguy hiểm theo phân loại sẵn có.

## 3. Thông báo không bị cũ (C)

Cơ chế (`stalePerms` trong `notify-class.ts` + `PermissionBroker.release` trong `permissions.ts`; nối ở `src/main/app/notices.ts`):

| Bằng chứng "đã qua" | Gỡ gì |
| --- | --- |
| Hook `/permission` bị đóng kết nối (hook bị hủy/kill) | Thẻ đó (cơ chế cũ `res.on("close")`) |
| `PostToolUse` cùng công cụ + cùng mục tiêu (cùng `agent_id`) | Thẻ khớp cũ nhất; nếu chỉ có một thẻ mà nội dung không xác định thì thẻ đó |
| `UserPromptSubmit` do người dùng gõ / ngắt (interrupt) | Mọi thẻ của phiên (`<task-notification>` tổng hợp **không** tính) |
| `Stop` của agent chính | Thẻ của agent chính (thẻ của subagent giữ nguyên) |
| `SessionEnd` / phiên chết | Mọi thẻ + mục hộp thư chờ của phiên |

`release` chỉ trả `{}` cho hook (terminal hỏi như bình thường) rồi đóng thẻ — **không bao giờ allow/deny**. Mục hộp thư tương ứng chuyển `handled`. Chống trùng âm/mục theo (phiên, loại) trong 8 s (`DedupeGate`).

## 4. Nhấp = đã đọc (D)

- Kênh mới `agentx:ack` (`AckPayload`, kiểm tra chặt ở `src/main/app/notice-ack.ts`): `agent` (theo phiên + khóa `wait|ask|done:<phiên>:<thời điểm>`), `activity` (theo module: `notifications` → toast hộp thư đã đọc + gỡ popup, `calendar` → mục `remind|…`, `inbox` → mục đó).
- Nơi nhấp gửi ack: popup/thẻ agent (`AgentNotice`), thông báo chung (`GenericNotice`), nhắc lịch, chip/bong bóng/viên thuốc (`App.openActivity` → `ackActivity`), roster/danh sách phiên/insight ở `AgentsTab`.
- Thông báo thoáng qua đã ack bị lọc khỏi snapshot (`snapshot()`), nên không hiện lại sau khi tắt; thông báo bền (đang chạy, chờ chưa quyết) giữ nguyên.
- Tooltip khay: thêm " · N chưa đọc" / " · N unread" khi module hộp thư bật (số lấy từ cùng nguồn với huy hiệu).
- ⚠️ Tooltip khay chưa được chụp/đọc ở E2E (CDP không thấy tray); chỉ kiểm bằng mã + typecheck.

## 5. Kiểm chứng thật (E) — `scripts/e2e/scenarios/s9-notif.mjs`

App Electron build của worktree, cô lập (`AGENT_ISLAND_HOME`, `--user-data-dir`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` trong thư mục tạm, cổng hook + CDP riêng), `hook/hook.js` THẬT cho các ca quyền (tiến trình con; kill chỉ theo PID mình sinh), thoát bằng CDP `Browser.close`. Chạy `E2E_LANG=vi|en node scripts/e2e/scenarios/s9-notif.mjs` (cần `npm run build`). Kết quả thật: **31/31 đạt ở vi; 31/31 đạt ở en** (lần chạy en thứ nhất có 1 ca "thoát êm" rơi — Electron không thoát trong 10 s nên thư viện kill theo PID; hai lần chạy lại đều đạt ⇒ ⚠️ có thể chập chờn khi máy bận, không liên quan logic thông báo).

| # | Kịch bản | Kết quả |
| --- | --- | --- |
| i | Quyền agent chính (hook.js thật) → thẻ có nút lựa chọn; nhấp chỉ đánh dấu | ✅ thẻ + nút Cho phép/Từ chối/Để terminal; chưa đọc 1→0; yêu cầu **vẫn chờ**, hook chưa nhận gì; nhãn "Đã xem, chưa quyết"/"Seen, not decided"; quyết deny ở island → hook nhận deny |
| ii | 3 quyền subagent liên tiếp cùng phiên | ✅ cả 3 giữ trong hàng đợi (1/3, "Duyệt tất cả (3)"), nhãn "Agent con: Explore"/"Subagent: Explore"; **1** tiếng báo, hộp thư +1 mục (không +3); từ chối từng cái → 3 hook nhận deny |
| iii | `Stop` với "Bạn có muốn tôi tiếp tục…?" | ✅ popup nêu câu hỏi + nút "Mở terminal" thật; 1 âm; 1 mục hộp thư chưa đọc |
| iv | `Stop` thường | ✅ phiên "done" nhưng không popup/âm/mục hộp thư |
| v | SubagentStart/Stop + công cụ của subagent | ✅ im lặng |
| vi | `idle_prompt` sau Stop-hỏi | ✅ không thêm âm/mục/popup |
| vii-a | Thẻ quyền rồi PostToolUse (đã trả lời ở terminal) | ✅ thẻ tự gỡ, hook.js thoát mã 0 với đầu ra rỗng (không allow/deny), mục hộp thư không còn chưa đọc |
| vii-b | Hook bị kill (giả lập hủy khi trả lời ở terminal) | ✅ thẻ tự gỡ — ⚠️ đây là **giả lập** hành vi Claude Code, không phải Claude thật |
| vii-c | Người dùng gõ prompt mới | ✅ thẻ cũ gỡ, hook nhận `{}` |
| viii | Nhấp thông báo thông tin ("cần làm tiếp") | ✅ huy hiệu −1, mục hộp thư đã đọc, popup đóng |
| ix | Notification `permission_prompt` (hỏi ở terminal, không có thẻ) | ✅ popup + "Mở terminal" thật, không nút Cho phép/Từ chối giả; 1 âm; nhấp → đã đọc + nhãn "đã xem, chưa quyết" (phiên còn chờ nên popup còn) |
| — | SessionEnd khi còn thẻ | ✅ thẻ gỡ, hook nhận `{}` |

Ảnh đã xem bằng Read: thẻ quyền (vi), "Đã xem, chưa quyết" (vi), hàng đợi subagent 1/3 (vi), cần làm tiếp (vi), hỏi ở terminal (en). **Phát hiện và đã sửa nhờ ảnh:** popup "cần làm tiếp"/"hỏi ở terminal" bị cắt chiều cao (khung ép 46 px khi không có thẻ quyền) → `src/renderer/App.tsx` nay đo chiều cao theo nội dung khi có hàng `.pq-term`.

Không kiểm được bằng E2E: bật "Báo cả khi xong" (đã có test đơn vị `newsKind`), âm thanh thật (đo bằng cờ sự kiện `news`, không nghe), tooltip khay.

## 6. Tệp đã thay đổi

Mới: `src/core/notify-class.ts`, `src/main/app/notices.ts`, `src/main/app/notice-state.ts`, `src/main/app/notice-ack.ts`, `tests/notif/{notify-class,followup-pipeline,inbox-agent-read}.test.ts`, `scripts/e2e/scenarios/s9-notif.mjs`.
Sửa (vùng của tôi): `src/core/{types,reducer,agent-types,settings-export}.ts`, `src/adapters/hooks.ts`, `src/main/permissions.ts` (chỉ thêm `release`), `src/main/inbox/{store,service}.ts`, `src/main/inbox/sources/agent.ts`, `src/main/modules/{inbox,notifications}.ts`, `src/main/features/agentx.ts`, `src/main/settings-fragments/agents.ts`, `src/main/app/{snapshot,tray}.ts`, `src/renderer/{Notice,AgentsTab}.tsx`, `src/renderer/calendar/ReminderNotice.tsx`, `src/renderer/agents/client.ts`, `src/renderer/permq/PermParts.tsx`, `src/renderer/settings-tabs/agents.tsx`, `src/renderer/i18n/{agents,permq}.ts`, `src/renderer/styles/permq.css`.
Tệp dùng chung (sửa tối thiểu): `src/main/index.ts` (thay khối `store.onChange` cũ bằng `createAgentNotices()`), `src/renderer/App.tsx` (gọi `ackActivity` ở `openActivity`; đo chiều cao popup có `.pq-term`).

Cài đặt mới: `features.agents.notify.onDone` (mặc định `false`) — trang Cài đặt › Agent, nhóm "Thông tin chi tiết": **"Báo cả khi agent chạy xong mà không cần tôi"** (vi+en).

## 7. Kiểm thử

- `tests/notif`: 3 tệp, 101 ca (bảng phân loại sự kiện, `detectFollowUp` vi/en kể cả ca phủ định, `DedupeGate`, `stalePerms`, chuỗi sự kiện reducer, `broker.release` với 3 quyền subagent + 1 quyền chính, đọc/chưa đọc ở hộp thư gồm id chính xác 7 vs 70 và thoát `LIKE`).
- Cổng chất lượng (không nới): `tests/rails`, `tests/i18n`, `tests/design-gates`, `tests/a11y`, `tests/design`, `tests/island-css`, `tests/island-views`, `tests/docs`, `tests/integrate`, `tests/permq`, `tests/qa/e2e-lib` đều xanh (lần chạy cuối: 57 tệp / 1023 ca ở nhóm UI+cổng; trước đó 41 tệp / 709 ca ở nhóm cổng). `npm run typecheck` sạch.
- Vùng agent đã chạy: tests/permq, roster, agents, agentx, adapters, inbox, inbox-ui, reducer, normalize, permissions, permission-info, perm-rules, store, settings-ui, codex, integrate, settings-schema-version (99 tệp xanh sau khi sửa 2 ca quy tắc CSS `.pq-`).
- ⬜ Chưa chạy toàn bộ vitest của kho (theo luật: chỉ chạy vùng mình).

## 8. Việc người dùng cần làm / còn mở

1. Thử một phiên Claude Code **tương tác thật** với subagent: (a) có hiện thẻ gộp "Agent con" không; (b) trả lời một quyền ở terminal xem thẻ island có tự gỡ không (lưới an toàn `release` đã có nên không bị kẹt, nhưng chưa xác nhận Claude có hủy hook).
2. Nếu thấy agent hỏi mà island không báo (hoặc báo thừa): câu hỏi nhận diện bằng mẹo ngôn ngữ, có thể cần bổ sung mẫu câu — gửi lại câu mẫu.
3. Thông điệp trả về cho hook khi từ chối ("Người dùng đã từ chối…") luôn tiếng Việt kể cả khi ngôn ngữ app là en — nằm ngoài vùng của tôi (`src/main/permissions.ts` phần phản hồi), không sửa.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

- Tệp chung đã sửa tối thiểu, cần gộp cẩn thận với h-logic/h-ram: `src/main/index.ts` (khối `store.onChange` + `inboxTap` permission tap → `createAgentNotices()`; `synthetic` Notification chuyển tiếp `agent_id/agent_type`), `src/renderer/App.tsx` (import `ackActivity`; gọi ở đầu `openActivity`; state `noticeTerm` + nhánh kích thước `noticeTerm` trong `size`; thêm `arb?.primary?.key` vào deps của effect đo). `git diff origin/main...origin/feat/integ-final --stat` lúc kiểm: **rỗng** (integ-final đã nằm trong main) nên không có tệp chồng ở nhánh tích hợp đó; vẫn cần kiểm với các nhánh h-* khác khi gộp.
- `AGENTX_CHANNELS` có thêm `"ack"` (và `tests/rails/ipc-registry` đã khớp); preload không đổi (kênh đi qua `window.island.agentx`).
- `settings-export`: thêm đường dẫn `features.agents.notify.onDone` (nếu h-secure/h-portable có danh sách đường dẫn xuất riêng thì thêm tương ứng).
- `AgentEvent.followUp/synthetic`, `Session.followUp`, `SessionView.noticeSeen` là trường tùy chọn mới ở `src/core/types.ts` — h-logic nếu sửa `types.ts`/`reducer.ts` giữ nguyên các trường này và nhánh xóa `s.followUp` (prompt, interrupt, session_end, tool_start của agent chính).
- Nếu sau này sửa `src/main/permissions.ts`: giữ `PermissionBroker.release(id)` chỉ trả `{}`, tuyệt đối không cho nó allow/deny.
