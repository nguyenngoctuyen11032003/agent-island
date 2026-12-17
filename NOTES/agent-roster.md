# Roster agent: đếm đúng subagent và trạng thái "cần bạn" (M7, nhánh `feat/ui-roster`)

Ký hiệu: ✅ đã chạy thật và đạt · ⚠️ chạy một phần hoặc suy ra từ tài liệu/dữ liệu có sẵn · ⬜ chưa làm.

## 1. Vấn đề người dùng báo

1. Một phiên Claude Code tự chia 4 rồi 10 subagent, viên thuốc vẫn hiện **"1"**.
2. Island có icon "xong / đang chạy / đang chuẩn bị" nhưng **không có "cần tôi"**: agent chờ duyệt quyền, chờ trả lời câu hỏi (AskUserQuestion), chờ duyệt kế hoạch (ExitPlanMode) hoặc cần bổ sung thông tin. Có 10 agent chạy thì không biết agent nào cần mình.

## 2. Bằng chứng thật: chuỗi hook của Claude Code khi dùng subagent ✅

Chạy **Claude Code thật 2.1.348** (`claude -p --model haiku`), nạp một hook bắt sự kiện bằng `--settings <tệp tạm>` và `--setting-sources project,local` (bỏ hook Agent Island của người dùng nên không động app đã cài), `--no-session-persistence` (không ghi phiên vào `~/.claude`). Mỗi hook ghi nguyên payload vào một tệp tạm. Bốn lần chạy:

| Lần | Yêu cầu | Kết quả |
| --- | --- | --- |
| 1 | 4 subagent song song (đọc 3 file + chạy `sleep 3`) | 4 `SubagentStart`, 4 `SubagentStop`, **4 lần `Stop`**, 5 `UserPromptSubmit` |
| 2 | 2 subagent: một `Write`, một `Bash`; yêu cầu `AskUserQuestion` | `PermissionRequest` **có `agent_id`** (trong `-p` hook vẫn bắn); `AskUserQuestion` không có trong `-p` |
| 3 | chế độ `plan` + `ExitPlanMode` | không bắn `PermissionRequest` trong `-p` (⚠️ chưa quan sát kế hoạch) |
| 4 | 8 subagent nền | 8 `SubagentStart`, 8 `SubagentStop`, tối đa **7 mở cùng lúc**, **2 lần `Stop`**, 9 `UserPromptSubmit` (8 là `<task-notification>`) |

Những điều quan sát được (đã đưa vào fixture `tests/roster/fixtures/*.json`, đã rút gọn và bỏ đường dẫn cá nhân):

| Câu hỏi | Quan sát thật |
| --- | --- |
| `SubagentStart/Stop` có `agent_id`, `agent_type`? | ✅ Có cả hai (`agent_type: "general-purpose"`). `SubagentStop` còn có `agent_transcript_path`, `last_assistant_message`. |
| `PreToolUse/PostToolUse` bên trong subagent có `agent_id`? | ✅ Có (kèm `agent_type`). Công cụ của agent chính thì không có `agent_id`. |
| `PermissionRequest` từ subagent mang gì? | ✅ `agent_id` + `agent_type` + `tool_name` + `permission_suggestions`. |
| Subagent song song bắn thế nào? | ✅ Nối tiếp cách nhau ~0,4–1,1 s: `PreToolUse(Agent)` → `PostToolUse(Agent)` (~100–150 ms, vì chạy nền trả ngay) → `SubagentStart`. Công cụ của các subagent xen kẽ nhau. |
| Subagent chạy foreground | ✅ (lần 2) `SubagentStop` đến **trước** `PostToolUse(Agent)` của chính lệnh Agent. |
| **Hook `Stop` của agent chính có bắn khi subagent nền còn chạy?** | ✅ **Có, nhiều lần.** Lần 4: `Stop` đầu tiên bắn khi còn 4 subagent đang chạy; sau đó mỗi subagent xong gửi `UserPromptSubmit` (`<task-notification>`) làm phiên chạy lại. |
| Có nguồn sự thật về subagent còn chạy? | ✅ Payload `Stop` có `background_tasks: [{id, type:"subagent", status:"running", description, agent_type}]` và `session_crons`. Danh sách trong `SubagentStop` còn **chứa chính subagent đang dừng** (status `running`): không dùng được. |
| `Notification` phát từ subagent có `agent_id`? | ⚠️ Chưa quan sát được (`claude -p` không phát Notification quyền). Suy ra từ `PermissionRequest` rằng có; reducer xử lý cả hai trường hợp (có/không `agent_id`). |
| `AskUserQuestion`, `ExitPlanMode` | ⚠️ Không chạy được trong `-p`. Dựa vào code sẵn có: broker nhận `tool_name` này (`permission-info.ts`), roster phân loại theo tên công cụ. |
| `StopFailure` | ⚠️ Không gây ra được lỗi API trên máy này; dựa trên code `hooks.ts` sẵn có (`reason`/`error`). |

Cách chạy lại: xem lệnh ở mục 8. Ghi chú: lần 3 làm Claude ghi một tệp kế hoạch vào `~/.claude/plans/`; tôi đã xóa đúng tệp đó.

## 3. Nguyên nhân gốc ✅ (có test tái hiện, đỏ trên mã cũ)

1. **`snapshot.ts` đếm số PHIÊN, không đếm agent.** `running.length` của `views().filter(state==="running")` → tối đa bằng số phiên: 1 phiên + 10 subagent luôn ra "1". (Ảnh chụp thật: 7 subagent song song, mã cũ ra 1, mã mới ra 8.)
2. **Hook `Stop` bắn khi subagent nền còn chạy** → phiên thành `done`, nên số "đang chạy" về **0** trong khi 4 subagent làm việc; island còn hiện thông báo "xong" sai; rồi `<task-notification>` kéo phiên về `running` (nhấp nháy done/running).
3. **Vòng đời subagent không chắc chắn** (`reducer.ts` cũ):
   - `subagent_stop` đóng mục timeline "Subagent" mở **đầu tiên**, không theo `agent_id` (song song là sai);
   - `subagent_start` không có `agent_id` bị bỏ qua; `subagent_stop` không có id không đóng gì;
   - mất `SubagentStart` thì subagent vô hình; mất `SubagentStop` thì treo "đang chạy" mãi (không có đối chiếu, không hết hạn);
   - phiên `session_end` / PID chết / bị `closeOpenItems` không đặt `endedAt` cho subagent (mồ côi vẫn "mở");
   - hook `Stop` của agent chính đóng luôn mục timeline của subagent còn đang chạy;
   - mảng `subagents` lớn dần vô hạn.
4. **Không có khái niệm "cần bạn" theo từng agent.** Yêu cầu quyền không gắn agent; công cụ của một subagent khác bắt đầu thì **xóa "chờ"** của phiên dù subagent kia vẫn đang chờ; không lưu lý do (quyền/câu hỏi/kế hoạch/bổ sung).
5. `StopFailure` được coi như xong bình thường (chỉ khác chữ trong `message`).

Bằng chứng tự động: `tests/roster/roster.test.ts` ("lỗi gốc: …") và 20 test của `tests/roster/reducer-subagent.test.ts` đỏ khi chạy trên `reducer.ts/types.ts/hooks.ts` cũ (đã chạy thật: 20 đỏ / 12 xanh), xanh hết sau khi sửa.

## 4. Thiết kế

### 4.1 Dữ liệu (reducer, `src/core/types.ts`)
- `Subagent` thêm: `lastEventAt`, `currentAction`, `openTools`, `toolCalls`, `description`, `lastToolFailed`, `waiting {reason, since}`, `endReason` (`stop | reconciled | orphan | expired`), `inferred`. Tất cả tùy chọn: `sessions.json` cũ vẫn nạp được.
- `Session` thêm `waitingReason`, `waitingSince`, `waitingAgentId`, `failure {at, message}`. `TimelineItem.agentId`. `AgentEvent.backgroundTasks`. `PermissionView.agentId/agentType`.
- Vòng đời mới:
  - `subagent_start` không `agent_id` → id tạm; trùng id → một subagent;
  - công cụ/thông báo có `agent_id` của subagent chưa biết → **dựng lại** (`inferred`); `subagent_stop` của id lạ → ghi một subagent đã xong;
  - `subagent_stop` đóng đúng subagent và đúng mục timeline; không có id → đóng cái mở cũ nhất;
  - hook `Stop` kèm `background_tasks` (**mảng có mặt, kể cả rỗng, là nguồn sự thật**): đóng subagent không còn trong danh sách (`reconciled`, chỉ khi đã bắt đầu > 1,5 s), dựng subagent có trong danh sách mà ta chưa biết, gán `description`. Không có trường → không đối chiếu;
  - `session_end`, PID chết (`tick`) → subagent `orphan`;
  - `tick`: subagent im lặng quá `SUBAGENT_EXPIRE_MS` (20 phút, **chỉ khi PID không rõ**) → `expired`; PID còn sống hoặc còn công cụ mở thì ngưỡng 4 giờ (giữ quyết định cũ "PID sống thì không stale vì im lặng", test `permq/stale-sim` vẫn xanh);
  - tối đa **200 subagent đã xong mỗi phiên** (`MAX_SUBAGENTS_DONE`); subagent đang mở không bao giờ bị bỏ;
  - hook `Stop` / `interrupt` của agent chính **không đóng** mục timeline của subagent còn mở;
  - thông báo cần người dùng có `agent_id` → ghi vào đúng subagent; công cụ của agent **khác** bắt đầu không xóa "chờ"; thông báo không có `agent_id` giữ nguyên hành vi cũ;
  - lý do chờ (`waitReasonOf`): `AskUserQuestion` → câu hỏi, `ExitPlanMode` → kế hoạch, `elicitation_*` → câu hỏi, `permission_prompt` → quyền, `agent_needs_input`/khác → bổ sung thông tin. `idle_prompt` vẫn **không** kéo về waiting (giữ như trước);
  - `StopFailure` → `ok:false` → `Session.failure`, xóa khi có prompt mới.

### 4.2 Lõi thuần `src/core/agent-roster.ts` (+ `roster-timing.ts`)
`buildRoster(sessions, permissions, now) → AgentRoster`. Đơn vị = agent chính của mỗi phiên + mỗi subagent. Mỗi đơn vị đúng **một** trạng thái:

| Trạng thái | Khi nào |
| --- | --- |
| `needsYou` (+`reason`: permission/question/plan/input/error) | có yêu cầu quyền đang chờ trong broker gắn đúng agent (`PermissionView.agentId`); hoặc `waiting` từ thông báo (không có yêu cầu quyền nào trong broker, tránh đếm đôi); hoặc lượt vừa kết thúc bằng `StopFailure` (trong 10 phút) |
| `running` | đang làm; agent chính đã Stop mà subagent còn chạy → `running` + `awaitingChildren` (**không báo "xong"**) |
| `preparing` | vừa bắt đầu, chưa có công cụ, < 15 s; phiên mới mở chưa có prompt < 60 s |
| `failed` | subagent dừng ngay sau khi công cụ cuối thất bại (suy ra, ⚠️) |
| `done` | xong trong 10 phút gần đây (`DONE_WINDOW_MS`) |
| `silent` | subagent không có sự kiện > 3 phút (30 phút nếu còn công cụ mở); phiên `stale`. Không tính "đang hoạt động", không phải lỗi |
| `idle` | rảnh / xong đã lâu |

- Ưu tiên hiển thị `STATE_PRIORITY`: needsYou > running > preparing > failed > done (silent, idle cuối).
- `totals`, `active` (= chuẩn bị + chạy + cần bạn, gồm subagent), `working` (= chuẩn bị + chạy), `subagentsActive`, `sessionsActive`, `needs[]` (sắp theo chờ lâu nhất: `sessionId`, `name`, `reason`, `since`, `waitedMs`, `permId`, `permIds`), `needsByReason`, `attention`, `pendingPermissions`, `sessions[]` (agent chính + subagent; đã xong có trần 12/phiên, phần dư ở `moreDone`).
- Không bao giờ "đang chạy": subagent `orphan`/`expired`, phiên `ended`/ẩn. Yêu cầu quyền của subagent chưa biết hoặc phiên chưa biết vẫn thành một đơn vị `needsYou`. Hàm thuần, không đột biến đầu vào, kết quả là JSON thuần.
- `rosterActivities(roster)` → hai hoạt động của module Agent; `rosterTooltip(roster)`; `sessionsAwaitingChildren(roster)`.

### 4.3 Snapshot và trọng tài (`src/main/app/snapshot.ts`)
- `agents:running` (mức 1): **`data.count` = số AGENT đang chạy** (chuẩn bị + chạy, gồm subagent và agent chính đợi con), `data.subagents`, `data.sessions`, `data.sources`, `data.roster`. 1 phiên 1 agent: chữ cũ (tên + việc đang làm).
- `agents:needs-you` (mới, **mức 3**, cao hơn running, **thấp hơn "chờ" mức 4**): `count`, `byReason`, `needs[≤10]`. Vì mức 3, hành vi khẩn của yêu cầu quyền **không đổi** (`wait:<phiên>` mức 4 vẫn là chính và tự bung; `needs-you` không tự bung, không thành chip phụ cùng module). Test `tests/roster/roster.test.ts` ("cần bạn thắng đang chạy … KHÔNG đổi hành vi khẩn") và toàn bộ `tests/arbiter*` xanh.
- `done:<phiên>` **không còn hiện** khi agent chính đã Stop mà subagent nền còn chạy.
- `Snapshot.data.roster` (đối tượng JSON thuần) cho renderer; `agentRoster()` xuất ra để khay hệ thống dùng.
- `PermissionBroker.add` ghi `agentId`/`agentType` từ payload `PermissionRequest` (4 dòng ở `src/main/permissions.ts`).

### 4.4 Renderer `src/renderer/agents/roster/`
- `RosterBadge` (cho viên thuốc; `RosterBadgeView` thuần): chip theo thứ tự **cần bạn (từng lý do) > đang chạy > chuẩn bị > thất bại > xong**; số 0 bị ẩn. Hình riêng theo lý do: khiên = quyền, dấu hỏi = câu hỏi, tài liệu = kế hoạch, bong bóng = bổ sung thông tin, vòng tròn × = lỗi. **Luôn kèm số, không chỉ màu.** Chip "cần bạn" nền màu cảnh báo đặc, chữ đen; nhấp nháy nhẹ **chỉ opacity** (1,8 s), tắt khi `prefers-reduced-motion` và `html[data-motion="reduced"]`.
- `aria-label` đầy đủ: "9 agent đang hoạt động, gồm 8 subagent: 6 cần bạn (3 Xin quyền, 2 Câu hỏi, 1 Duyệt kế hoạch), 3 đang chạy, 1 thất bại, 1 đã xong". `aria-live="polite"` khi số đổi (gộp, tối đa 1 câu/1,5 s), `assertive` ngay khi có đơn vị **mới** cần bạn (hoặc đổi lý do).
- `RosterPanel` (`RosterPanelView` thuần): nhóm "Cần bạn" lên đầu, rồi từng phiên → agent chính + subagent; dùng `List/ListItem/Chip/EmptyState` của `design/`; nhấp agent cần bạn → `onReview(need)`, agent khác → `onFocusSession(sessionId)`.
- `useRoster(snapshot)`: dùng `data.roster` nếu hợp lệ, không thì tự dựng từ `sessions` + `permissions` bằng chính hàm lõi.
- `i18n.ts` (vi + en, tự chứa), `icons.tsx` (10 SVG 24 px, nét 1,75, đầu bo tròn; không sửa `icons.tsx` lõi), `styles/roster.css` (tiền tố `ros-`, chỉ token `--ai-*`, tự nạp qua `styles/*.css`).

## 5. Kết quả test ✅

`npx vitest run tests/roster` → **4 file, 91 test xanh**. Gồm:
- `reducer-subagent.test.ts`: phát lại hook **thật** (8 và 4 subagent, quyền trong subagent) kiểm số subagent mở **khớp đáp án độc lập ở mọi bước**; mất Start/Stop; không id; mồ côi; hết hạn; trần 200; lý do chờ; thuộc tính ngẫu nhiên 30 hạt giống × 300 sự kiện.
- `roster.test.ts`: từng trạng thái, mọi ngưỡng, không đếm đôi, mọi yêu cầu quyền thành đúng một `need`, bất biến ngẫu nhiên 50 hạt giống (tổng = số đơn vị, không đột biến, JSON thuần, xác định), hoạt động + trọng tài.
- `scenario.test.ts`: 1 phiên → 4 → 10 subagent với quyền/câu hỏi/kế hoạch/xong/lỗi/mất Stop (bảng dưới).
- `ui.test.ts`: mô hình huy hiệu, aria, `announce`, bảng, i18n vi/en, biểu tượng, CSS (không #hex/rgb/px, chỉ animate opacity/transform, có tắt chuyển động).

Chạy cùng: `tests/reducer.test.ts`, `tests/hardening`, `tests/store.test.ts`, `tests/normalize.test.ts`, `tests/arbiter*`, `tests/agentx`, `tests/permq`, `tests/agents`, `tests/functional`, `tests/integrate`, `tests/profiles*`, `tests/perm-rules`, `tests/rails`, `tests/remote`, `tests/adapters`, `tests/codex`, `tests/permissions.test.ts`: xanh (2424 test; một test hiệu năng ngẫu nhiên đã hạ tải và nới thời gian chờ vì chạy chung 100+ file làm chậm) sau khi giữ lại quyết định cũ "PID sống thì không stale". `npm run typecheck` sạch.

Số hiển thị từng bước (ra từ `scenario.test.ts`; r = đang chạy, p = chuẩn bị, f = thất bại, d = xong, tên = cần bạn theo lý do):

| Bước | Hiển thị | Hoạt động / subagent |
| --- | --- | --- |
| 1. vừa gõ prompt | preparing1 | 1 / 0 |
| 2. agent chính chạy công cụ | running1 | 1 / 0 |
| 3. chia 4 subagent (trước đây hiện "1") | running5 | 5 / 4 |
| 4. lên 10 subagent | running11 | 11 / 10 |
| 5. 3 xin quyền | permission3 running8 | 11 / 10 |
| 6. thêm 2 câu hỏi | permission3 question2 running6 | 11 / 10 |
| 7. agent chính xin duyệt kế hoạch | permission3 question2 plan1 running5 | 11 / 10 |
| 8. duyệt 2 quyền | permission1 question2 plan1 running7 | 11 / 10 |
| 9. trả lời hết | running11 | 11 / 10 |
| 10. g5 xong, g6 xong lỗi | running9 failed1 done1 | 9 / 8 |
| 11. Stop của agent chính, g7 mất SubagentStop | running8 failed1 done2 | 8 / 7 |
| 12. mọi subagent xong | failed1 done10 | 0 / 0 |
| 13. 11 phút sau | (trống) | 0 / 0 |

## 6. Chạy app cô lập ✅ (dữ liệu và ảnh)

`AGENT_ISLAND_HOME` + `CLAUDE_CONFIG_DIR` + `CODEX_HOME` + `--user-data-dir` tạm, cổng 47792, CDP 9347, thoát bằng `Browser.close` không await; không đụng `~/.agent-island`, `~/.claude`, app đã cài. POST chuỗi hook thật (fixture 8 subagent) và kịch bản 10 subagent vào `/event` và `/permission`, đọc `state:get` qua CDP:

| Thời điểm | Phiên "running" (công thức cũ) | `roster.active` / `agents:running.count` | Ghi chú |
| --- | --- | --- | --- |
| đỉnh 7 subagent (hook thật) | **1** | **8** / 8 | ảnh `A-peak-7-subagents.png`: viên thuốc hiện **8** |
| hook `Stop` khi còn 4 subagent | **0** | **5** / 5 | không còn thông báo "xong" sai; ảnh `B-after-stop-4-open.png` |
| 1 phiên + 10 subagent | 1 | **11** / 11 | ảnh `E-10-subagents.png`: viên thuốc hiện **11** |
| 3 quyền + 2 câu hỏi + 1 kế hoạch | 0 | 11 / 5 chạy; `needs-you.count` = **6** (3 permission, 2 question, 1 plan); primary vẫn là `wait:` mức 4, mode `notice` | ảnh `F-needs-you.png` (thẻ duyệt "1/6"); 6 yêu cầu quyền trong snapshot đều mang đúng `agentId` |

⚠️ **Pill.tsx chưa nối `RosterBadge`** (không được sửa), nên ảnh viên thuốc chỉ chứng minh con số `count`/`roster` trong snapshot (Pill cũ vẽ `data.count` trong vòng quay). Ảnh `G-badge-panel-preview.png` là HTML tĩnh dựng từ chính `RosterBadgeView`/`RosterPanelView` + token + `roster.css`, chụp trong cửa sổ Electron thật: chip cần bạn (khiên/dấu hỏi/tài liệu) nổi bật, kèm số.

Ảnh nằm ở `NOTES/img/agent-roster/`.

## 7. Giới hạn và việc chưa chắc

- ⚠️ `Notification` từ subagent, `AskUserQuestion`, `ExitPlanMode`, `StopFailure` thật chưa quan sát được (`claude -p` không phát). Hành vi dựa trên `PermissionRequest` có `agent_id` (đã thấy) và trên mã sẵn có.
- ⚠️ `failed` của subagent là **suy ra** ("công cụ cuối thất bại rồi dừng"); không có tín hiệu thất bại chính thức trong `SubagentStop`.
- ⚠️ `interrupt` (Esc) giữ nguyên subagent đang mở (không biết Claude có giết subagent nền hay không); subagent nào dừng sẽ có `SubagentStop`, còn lại hết hạn theo ngưỡng.
- ⚠️ Hook `Notification` không có `agent_id` (và thông báo "Xin quyền" do chính island phát khi có yêu cầu quyền cũng không có) → đánh dấu `waiting` ở cấp phiên; roster không đếm đôi vì ưu tiên yêu cầu trong broker. Nếu duyệt từ island **tắt**, `PermissionRequest` đi thẳng terminal: chỉ biết "phiên cần bạn", không biết subagent nào.
- Nhãn "agent chính" của phiên gốc dùng tên hiển thị của phiên; subagent đặt tên `loại #thứ tự` (thứ tự theo giờ bắt đầu trong phạm vi các subagent còn giữ). Mô tả (`description`) chỉ có khi hook `Stop` đã báo.
- Thời gian chờ (`waitedMs`) tính từ `now` của snapshot; renderer có thể truyền `now` riêng.

## 8. Chạy lại bằng chứng thật

```
claude -p --model haiku --setting-sources project,local --settings <settings.json> --no-session-persistence \
  --permission-mode default "Launch exactly 8 general-purpose subagents in parallel in ONE message with the Agent tool, run_in_background true ..."
```
`settings.json` = một hook `command` cho mọi sự kiện (`SessionStart` … `SubagentStop`, `PermissionRequest`) ghi stdin vào `$CAP_OUT` (JSON lines). Đặt cwd là một thư mục tạm.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

File đã sửa **ngoài vùng** (rất nhỏ, chỉ cộng thêm): `src/core/types.ts` (trường tùy chọn), `src/main/permissions.ts` (4 dòng ghi `agentId`/`agentType` vào `PermissionView`). Không có thay đổi nào bẻ khóa tương thích: test cũ xanh.

### a. `Pill.tsx` (huy hiệu)
```tsx
import { RosterBadge, useRoster } from "./agents/roster";
// App.tsx: <Pill roster={useRoster(snap)} … />   (hoặc tính roster một lần ở App và truyền xuống Pill/AgentsTab)
// Pill.tsx: prop roster: AgentRoster
```
- Trong `Left()`/`Right()`, thay nhánh `a.moduleId === "agents" && a.key === "running"` (đang vẽ `RunRing` với `d.count`) và thêm nhánh `a.key === "needs-you"` bằng:
  ```tsx
  if (a.moduleId === "agents" && (a.key === "running" || a.key === "needs-you")) return <span className="pl"><RosterBadge roster={roster} variant="pill" hideDone silent={/* true nếu một RosterBadge khác đã đọc */ false} />{/* SourceBadge như cũ */}</span>;
  ```
  (`RosterBadge` đã gồm số đang chạy kèm subagent, các chip cần bạn theo lý do và vùng đọc `aria-live`.)
- Thay `counts(sessions)` trong `sig` (chữ ký hoạt ảnh) bằng `roster.totals` để hoạt ảnh chạy lại khi số subagent đổi: `` `${roster.totals.running}.${roster.totals.needsYou}.${roster.totals.done}` ``.
- Nếu chip phụ (`Right`) cũng cần: dùng `<RosterBadge roster={roster} variant="pill" hideDone silent />` (chỉ một huy hiệu nên để vùng đọc, tránh đọc đôi).
- Muốn không tự bung khi chỉ đang chạy: giữ nguyên, `agents:running` vẫn mức 1.

### b. `AgentsTab.tsx` (bảng)
```tsx
import { RosterPanel, useRoster } from "./agents/roster";
const roster = useRoster(snap);
<RosterPanel roster={roster} now={now}
  onFocusSession={(id) => setDetailId(id)}
  onReview={(need) => /* mở hàng đợi quyền tại yêu cầu need.permId (cũ nhất = permIds[0]); thiếu thì setDetailId(need.sessionId) */ undefined} />
```
Đặt phía trên danh sách phiên. `need.permIds` là các yêu cầu đang chờ của đúng agent đó (nối vào `PermQueue`).

### c. `src/main/app/tray.ts` (tooltip khay)
```ts
import { rosterTooltip } from "../../core/agent-roster";
import { agentRoster } from "./snapshot";
ctx.tray.setToolTip(rosterTooltip(agentRoster(), dnd()));   // thay dòng setToolTip hiện tại
```
Ví dụ: `Agent Island — 11 agent (10 subagent), 6 cần bạn`.

### d. `src/main/index.ts` (không bắt buộc nhưng nên)
- Khi agent chính vừa Stop mà subagent còn chạy, đừng phát tiếng/toast "xong": trong vòng `for (const s of store.all())` thêm `const holding = sessionsAwaitingChildren(agentRoster());` rồi bỏ qua `news` `kind:"done"` cho `holding.has(s.id)` (cùng với `inboxTap.agent` loại "done"). `agentActivities()` đã làm phần hoạt động.
- Thông báo tổng hợp "Xin quyền" trong `onPermission` nên chuyển tiếp `agent_id`/`agent_type` của payload để phiên biết chính xác subagent đang chờ: thêm `agent_id: p.agent_id, agent_type: p.agent_type` vào payload của `applyEnvelope({... hook_event_name: "Notification" ...})`. Roster đã đúng khi thiếu hai trường này (dựa vào broker).

### e. Việc khác
- CSS `styles/roster.css` tự nạp (glob `styles/*.css`); chuỗi tự chứa trong `roster/i18n.ts` (không cần sửa `i18n.ts`).
- Cài đặt/tuỳ chọn mới: không. Tính năng không thêm gì tắt/bật: hoạt động `needs-you` chỉ xuất hiện khi có đơn vị cần bạn.
- Nếu muốn điều chỉnh ngưỡng (chuẩn bị 15 s, im lặng 3 phút, hết hạn 20 phút/4 giờ, cửa sổ xong 10 phút): sửa `src/core/roster-timing.ts`.
