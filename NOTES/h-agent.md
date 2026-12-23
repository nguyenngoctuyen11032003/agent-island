# h-agent — CHẾ ĐỘ LÀM VIỆC của trợ lý (agent mode)

Nhánh `feat/h-agent`. Đường THỨ HAI, tách hẳn khỏi chat thường: người dùng chủ động bật, **mặc định TẮT**.
> **Cập nhật G3 (2026-12-23) — thực tế hiện nay:** công tắc `features.work.enabled` chỉ do NGƯỜI DÙNG bật: ở Cài đặt, hoặc bằng cách bấm nút **“Bật & làm”** trên thẻ đề xuất `work` của chat (thẻ đó mang `needsEnable`, tự chạy bị chặn khi công tắc tắt dù `autoAct` bật). Khi công tắc BẬT và `autoAct` BẬT (mặc định), hành động `work`/`computer` do mô hình đề xuất trong chat chạy ngay KHI người dùng thật sự nhờ việc đó (cập nhật 2026-12-24, `core/job-wish.ts`; không nhờ thì thành thẻ chờ bấm), rồi vẫn qua bộ duyệt từng thao tác. Không có đường mã nào tự bật công tắc mà thiếu cú bấm đó. Chi tiết G3: mục 9.
Chat thường giữ nguyên: bảng cờ chat trong `providers/safety.ts` và `tests/providers/safety.test.ts` không đổi (chỉ **thêm** cuối tệp).

## 1. Đã làm gì

| Phần | Tệp | Ghi chú |
|---|---|---|
| Lõi thuần (không import electron) | `src/core/agent-mode.ts`, `agent-mode-args.ts`, `agent-mode-parse.ts` | mức quyền, cổng quyền `agentGate`, chọn nhà cung cấp, dựng tham số claude/codex, lời nhắc hệ thống, bộ phân tích luồng stream-json/JSONL, làm sạch văn bản |
| Tiến trình + PID | `src/main/providers/agent/process.ts` | tiến trình con sống lâu (stdin mở), sổ PID `work-pids.json`, dọn tiến trình mồ côi theo PID (kiểm tên ảnh), không dùng `taskkill` theo tên |
| Duyệt quyền | `agent/bridge.ts` | đi qua **PermissionBroker** có sẵn (thẻ island, phân loại nguy hiểm, hết hạn, luật "Luôn cho phép"). Hết giờ = TỪ CHỐI |
| Điều khiển máy | `agent/cu-link.ts` | adapter qua interface `CuLink`; nạp lười `src/main/cu` của h-cu (ĐÃ gộp `origin/feat/h-integ`; nối thật `buildMcpConfig()`/`cuService()`), vắng thì báo không khả dụng. KHÔNG sửa tệp h-cu. Theo h-cu bản cuối: công cụ MCP `computer` (17 hành động theo computer_20251124) + open_app/list_windows/focus_window; đường API chuyển nguyên `input` (`action`, `coordinate`, …) tới `POST /v1/action {tool:"computer", args}`; mỗi hành động trả ảnh mới nên mọi ảnh về đều tính vào trần ảnh |
| Dịch vụ phiên | `agent/service.ts` | `AgentService`: start/send/decide/stop/dispose, trần phiên, không tự thử lại, trạng thái hiển thị |
| Đường API | `agent/api-loop.ts` | vòng lặp điều khiển máy qua Messages API (xem mục 5) |
| IPC | `src/main/features/work.ts` (tiền tố `work:`) | status, start, send, stop, decide, cu-propose, pick-dir, state; thumbnail ảnh chụp 360 px; dọn PID khi thoát |
| Cài đặt | `src/main/settings-fragments/work.ts` | ns `work`, mặc định tắt, validate, `api.enabled` bị ép false nếu chưa `acknowledged` |
| An toàn | `src/main/providers/safety.ts` (thêm cuối) | `agentUnsafeReasons(provider,args)` + bảng cờ cấm riêng |
| Giao diện | `src/renderer/assistant/WorkView.tsx`, `WorkSettings.tsx`, `work-model.ts`, `work-hooks.ts`, `work-i18n.ts`, `styles/work.css` | vi + en tự chứa (không thêm namespace i18n) |
| Test | `tests/agent-mode/*` (107 test), `scripts/e2e/scenarios/s10-work-agent.mjs` (36 bước) | CLI giả `tests/agent-mode/fake-claude.mjs` |

### Mức quyền × hành vi

| Mức | Claude (`claude -p …`) | Codex (`codex exec --json …`) |
|---|---|---|
| A "Hỏi từng việc" | chế độ mặc định của CLI; mọi thao tác ghi/lệnh → `can_use_tool` → thẻ duyệt | `-s read-only`, `approval_policy="never"` |
| B "Tự sửa tệp" | `--permission-mode acceptEdits`; lệnh shell vẫn hỏi | `-s workspace-write` |
| C "Toàn quyền trong phiên" | mặc định của CLI + **bộ duyệt của app** tự cho phép phần KHÔNG nguy hiểm (theo `core/danger.ts`); nguy hiểm vẫn hỏi, hết giờ = từ chối | `-s workspace-write` |

Không bao giờ dùng `--dangerously-skip-permissions`, `bypassPermissions`, `danger-full-access`, `--yolo`, `--full-auto`, `--approve-for-me`.
Phiên có: trần thời gian, trần số bước, trần số ảnh chụp, thời gian chờ duyệt; nút **Dừng** luôn hiện khi phiên đang chạy.

### Giao thức duyệt quyền Claude (ĐÃ KIỂM bằng claude 2.1.348 thật)
`claude -p --output-format stream-json --input-format stream-json --verbose --include-partial-messages --no-session-persistence --permission-prompt-tool stdio`:
CLI phát `{"type":"control_request","request":{"subtype":"can_use_tool",tool_name,input,tool_use_id,…}}` rồi CHỜ
`{"type":"control_response","response":{"subtype":"success","request_id","response":{"behavior":"allow"|"deny",…}}}` trên stdin. Tin người dùng: `{"type":"user","message":{"role":"user","content":"…"}}`.
Không cần máy chủ HTTP/MCP riêng trong app. `--permission-prompt-tool` bị ẩn khỏi `--help` (cờ không công bố: nếu bản claude sau đổi, `agentUnsafeReasons` + test cờ sẽ báo sớm, ⚠️ rủi ro nâng cấp).
Quan sát thật: `--permission-mode acceptEdits` tự cho phép `echo hello > hello.txt` trong cwd (không có `control_request`); lựa chọn `--permission-mode` của bản này: acceptEdits, auto, bypassPermissions, manual, dontAsk, plan (không có "default": mặc định = bỏ cờ).

## 2. Ràng buộc bổ sung của người dùng (ưu tiên cao)

**A) Không phát sinh chi phí**
1. Đường mặc định VÀ duy nhất tự chọn là CLI đã đăng nhập (`claude`/`codex` theo gói đăng ký). KHÔNG tự dùng khóa API trả phí. Đường API chỉ chạy khi người dùng tự bật "Dùng khóa API" trong Cài đặt (cảnh báo "sẽ tính phí theo lượng dùng, điều khiển máy tốn nhiều token vì ảnh chụp màn hình", có ước lượng) VÀ bấm xác nhận một lần (`api.acknowledged`) VÀ đã lưu khóa; thêm nữa mỗi phiên phải tự tích ô API trong biểu mẫu (không tích sẵn). `apiRouteAllowed` + validate ép điều này.
2. Mọi phiên có trần: số bước, thời gian, số ảnh chụp; đường API thêm trần token và chi phí ước lượng (chạm trần → dừng + báo, không tự tiếp tục); ảnh cũ bị thu khỏi ngữ cảnh (`trimOldImages`, giữ 3 ảnh gần nhất). Mặc định: 30 phút, 60 bước, 40 ảnh, chờ duyệt 120 s, API 400.000 token / 3 USD.
3. Không tự thử lại vô hạn: CLI lỗi → báo, không thử lại; đường API tối đa **1** lần thử lại (429/5xx/mạng). Không phiên nền tự chạy; không gọi model khi chưa giao việc (không có đường mã nào gọi `start` ngoài IPC do người dùng bấm).
4. Bộ đếm phiên trên thanh tiến độ: số bước, số ảnh, thời gian, token (CLI: từ kết quả của CLI; API: cộng dồn ước lượng) và chi phí (API).
5. Tự kiểm: 2 lần chạy `claude` thật (haiku, rất ngắn) để kiểm giao thức, rồi (sau khi điều phối cấp hạn mức mới) **1** lần chạy thật qua chính mã của app (haiku, một câu, thư mục tạm, mức A): xem mục 4. Kiểm cờ với claude không đăng nhập thì không có cuộc gọi model.

**B) Thứ tự chọn nhà cung cấp**: lựa chọn thủ công > Claude CLI (đã cài + đăng nhập) > Codex CLI (đã cài + đăng nhập) > hướng dẫn cài/đăng nhập (chỉ lệnh để người dùng tự chạy, KHÔNG nút giả). Giao diện hiện nhà cung cấp đang dùng và lý do ("Claude không khả dụng → dùng Codex").

### Khác biệt Claude ↔ Codex (ghi để người dùng/người tích hợp biết)

| | Claude Code | Codex |
|---|---|---|
| Duyệt từng thao tác qua island | CÓ (`--permission-prompt-tool stdio`) | KHÔNG: `codex exec` không có đường chuyển duyệt qua app (chỉ có `--approve-for-me` tự duyệt nội bộ, bị cấm). Giải pháp: `approval_policy="never"` (lệnh cần leo thang bị sandbox từ chối, không treo) + sandbox theo mức. Mức A → `read-only`; B/C → `workspace-write` |
| Lượt tiếp theo trong phiên | CÓ (stdin stream-json) | KHÔNG (một lượt; `exec resume` có nhưng chưa làm) → giao diện báo rõ |
| Điều khiển máy | MCP của h-cu qua `--mcp-config`+`--strict-mcp-config`+`--allowedTools mcp__agent-island-cu*` (đã kiểm CLI chấp nhận cờ) | MCP qua `-c mcp_servers.agent-island-cu.{command,args,env_vars}` từ `buildMcpConfig().codexArgs`; luôn `--disable computer_use` (computer_use dựng sẵn của Codex không phải của ta). ⚠️ chưa chạy thật; ảnh qua MCP với Codex chưa kiểm |
| Model | mặc định của tài khoản (thật: `claude-opus-5-5` khi không ép), `--effort high` | mặc định của công cụ |
| Hiển thị ghi chú | — | thẻ ghi chú `codex-ask-readonly` / `codex-no-escalation` giải thích giới hạn |

## 3. Cái gì ✅ và cái gì ⚠️

✅ (đã chạy và thấy đúng):
- Giao thức duyệt quyền thật với claude 2.1.348: phát `control_request`, nhận `allow` (2 lần chạy haiku trong thư mục cấu hình tạm, thông tin đăng nhập sao chép đã XÓA refreshToken; đã xóa sau khi xong).
- CLI thật chấp nhận mọi cờ do `claudeAgentArgs` dựng (cấu hình ask+điều khiển máy+effort, edits+model+`--setting-sources`): khởi tạo phiên đúng, `permissionMode` = default / acceptEdits, model mặc định tài khoản `claude-opus-5-5`, MCP được nạp (stub nên trạng thái failed là đúng). Chạy KHÔNG đăng nhập ⇒ không có cuộc gọi model.
- **Chạy THẬT qua mã của app** (1 lần, haiku, mức A, thư mục tạm, CLAUDE_CONFIG_DIR tạm với thông tin đăng nhập đã bỏ refreshToken; app tự dọn): availability `claude đã cài + đăng nhập`, `work:start` → thẻ quyền `Write …\hello.txt` sau **5,6 s** (gồm khởi động CLI + model), hàng đợi island có đúng 1 mục, `work:decide allow` → `hello.txt` có nội dung `xin chao`, phiên sang `followup` sau **8,7 s** tổng, 1 bước, ~75k token ghi nhận (phần lớn là prompt hệ thống của Claude Code), chi phí CLI báo ≈ 0,009 USD.
- Luồng đầy đủ trong app thật với CLI giả (`s10-work-agent`, 36/36, gồm nối thật `buildMcpConfig()` của h-cu: phiên điều khiển máy bắt đầu bằng `cu:session-start`, KHÔNG thực hiện hành động nào; CLI nhận `--mcp-config` + `--strict-mcp-config` + `--allowedTools mcp__agent-island-cu`, token chỉ ở biến môi trường, không cờ bỏ qua quyền): mở Trợ lý → nút Giao việc (chỉ hiện khi bật + có CLI) → giao việc → thẻ quyền vừa trong khung vừa trong hàng đợi island → Cho phép → xong + tóm tắt + ô tiếp lượt; việc 2: Từ chối → CLI nhận `deny`; việc 3: Dừng khi đang chờ duyệt → `stopped`, hàng đợi trống; không có ngoại lệ trang; thoát êm bằng CDP.
- Hết giờ = từ chối, Dừng = từ chối, bất kỳ lỗi nào = từ chối (test dịch vụ + cầu duyệt).
- Giới hạn trần, dọn tiến trình theo PID (test dùng tiến trình con thật), dữ liệu không tin cậy được làm sạch (bidi/điều khiển, cắt, che bí mật), thẻ `<script>` hiện dạng văn bản.
- Typecheck sạch; test vùng (`tests/agent-mode`, `providers/safety`, `rails`, `design-gates`, `a11y`, `integrate`, `security`, `settings`): 47 tệp / 583 test đạt.
- Bố cục xem bằng ảnh chụp thật (form, thẻ quyền, xong/tiếp lượt, đã dừng; trang Cài đặt › Trợ lý AI), chỉ tiếng Việt, giao diện tối.

⚠️ (chưa làm hoặc chưa kiểm):
- Chưa chạy claude thật KÈM `--mcp-config` của h-cu (cần chuột/màn hình thật; theo đề để vòng tích hợp cuối). Mới kiểm: cờ + biến môi trường đúng (CLI giả) và CLI thật chấp nhận các cờ này. Lượt thứ hai (tiếp lượt `send`) với claude thật chưa thử.
- Từ chối (`deny`) chỉ kiểm bằng CLI giả + test; `allow` đã kiểm thật.
- Hook `PermissionRequest` trong `-p` KHÔNG kiểm (tài liệu nói không chạy ở `-p`); không dùng.
- Điều khiển máy thật (chuột/bàn phím/ảnh màn hình) KHÔNG thử (theo đề). Đã chạy chung với h-cu đã gộp: bắt đầu phiên thật + dựng `buildMcpConfig()` thật, nhưng không gọi hành động nào.
- Codex: dựng tham số + phân tích JSONL có test, chưa chạy `codex exec` thật; ảnh chụp qua MCP với Codex chưa kiểm.
- Đường API (computer-use): vòng lặp có test với `fetch` giả; chưa gọi Anthropic thật (cần khóa + tốn phí). Bảng công cụ theo model ở mục 5. Nếu vòng tích hợp thấy chưa vững thì giữ CLI là đường chính (đã là mặc định).
- Giọng nói: chưa nối. Có sẵn hàm thuần `voiceApprovable` (giọng không bao giờ duyệt hành động nguy hiểm), `spokenSummary` và nút "Đọc kết quả" thủ công. Giao việc bằng giọng cần xác nhận bằng lời + tự đọc tóm tắt: thuộc `voice-intent.ts` của h-logic (xem YÊU CẦU).
- Chưa thử tiếng Anh / sáng-tối / DPI & cỡ chữ lớn bằng ảnh (chỉ i18n-parity và gate tĩnh đạt).
- Biến `AGENT_ISLAND_WORK_FAKE_CLI` + `AGENT_ISLAND_WORK_FAKE_NODE` (CLI giả cho E2E, chạy bằng node thật, không dùng Electron ở chế độ node) chỉ có tác dụng khi `!app.isPackaged`.
- Trang Riêng tư: thêm nguồn `work` (nhật ký phiên chỉ trong bộ nhớ; chỉ `work-pids.json` trên đĩa) và hai dòng kết nối `work_cli` (qua CLI, cục bộ) và `work_api` (api.anthropic.com, chỉ khi bật + xác nhận tính phí); `NET_CALL_SITES` khai báo `work.ts`, `api-loop.ts`, `cu-link.ts`.

## 4. Đã thực sự chạy (số thật)

- Sau khi gộp h-integ: `npx vitest run tests/agent-mode tests/providers tests/rails tests/design-gates tests/a11y tests/integrate tests/security tests/cu` → **857 test, đạt hết**; `npm run typecheck` sạch.
- `tests/agent-mode`: args 13, core 21, service 34, api-loop 13, process 10, ui 16 = **107** test.
- `npm run typecheck`, `npm run build` sạch.
- `node scripts/e2e/scenarios/s10-work-agent.mjs` → **36/36**.
- Kiểm cờ với claude thật không đăng nhập: 2 cấu hình, cả hai khởi tạo phiên (không "unknown option"), không cuộc gọi model.
- Dữ liệu tạm đã dọn: thư mục cấu hình chứa bản sao thông tin đăng nhập (đã xóa), thư mục tạm e2e (app tự dọn), nhật ký CLI giả.

## 5. Đường API (computer-use) — bảng theo tài liệu đã đọc

Mặc định model `claude-opus-5-5`. Màn hình chụp phải thu nhỏ trước (API không tự thu nhỏ); chỉ công cụ phía máy khách (không bash/text_editor).
- `computer_toolset_20260801` (KHÔNG cần beta header; không có `name`/`display_*`; `tool_use.name` = tên hành động + `toolset_name:"computer"`; `tool_result` phải lặp lại `toolset_name:"computer"`): Fable 5.2, Mythos 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5 (các model này trả 400 với `computer_20251124`).
- `computer_20251124` + header `anthropic-beta: computer-use-2025-11-24` (`name:"computer"`, `display_width_px/height_px`, `input.action`): Fable 5.1/5, Mythos 5.1/5, Opus 5 / 4.8 / 4.7 / 4.6 / 4.5, Sonnet 5 / 4.6.
Mọi hành động đi qua CÙNG máy chủ guard của h-cu (`CuLink.exec`) — không có đường tắt tới chuột/bàn phím.

## 6. Giới hạn đã biết

- Cấu hình người dùng (`userConfig`, mặc định bật để làm việc "như Claude Code quen dùng"): quy tắc cho phép nằm trong `~/.claude/settings*.json` của người dùng có thể cho phép công cụ mà không qua bước hỏi của app (và vượt mức A). Tắt trong Cài đặt nếu muốn app giữ trọn quyền hỏi. Hộp thoại ghi rõ điều này.
- Khung làm việc thu trong vùng nhìn ~21 rem của island (rộng hơn ở chế độ rộng); nội dung dài cuộn trong khung.
- Phiên Claude rảnh 5 phút thì đóng stdin (CLI thoát); tiến trình con luôn bị dọn theo PID khi Dừng/thoát app/khởi động lại.
- Sổ PID dùng kiểm tên ảnh trước khi kill để không giết nhầm tiến trình tái dùng PID.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Tệp dùng chung đã sửa tối thiểu (cần gộp cẩn thận, đều là cộng thêm):**
   - `src/main/features/index.ts` (import + mục `{ id: "work", prefixes: ["work:"], register }`), `src/main/preload.ts` (`"work"` vào NAMESPACES), `src/main/settings-fragments/index.ts` (import + `work` vào FRAGMENTS), `src/renderer/global.d.ts` (`| "work"` vào `IslandNsName`).
   - `src/main/providers/safety.ts`: chỉ thêm cuối tệp (bảng cờ chat không đổi).
   - `src/renderer/assistant/AssistantView.tsx` (chung với h-vfast): 3 điểm — `useWork()`; nút công cụ trong thanh đầu (chỉ hiện khi bật + có CLI); khi `work` thì ẩn thanh đầu chat/khối nhập và dựng `<WorkView/>`. Đọc to nút "Đọc kết quả" dùng `say()` có sẵn.
   - `src/renderer/settings-tabs/assistant-core.tsx`: thêm `{WorkSettings(c)}` sau Group "Kết nối & model".
2. **h-cu:** đã gộp trong nhánh này (`origin/feat/h-integ`; `tsconfig.main` đã có `src/mcp`). Còn lại: vòng kiểm điều khiển máy thật (mức hỏi từng việc) khi tích hợp cuối. Phiên (`ask-medium`/`ask-high`) do h-cu quản; chế độ làm việc chỉ GỌI `proposeCuSession(phút)` khi người dùng tích "Điều khiển máy" và chưa có phiên.
3. **Thẻ quyền ở island:** `PermQueue` hiện nhãn "phiên không rõ" (`sessionUnknown`) cho `sessionId` dạng `work:<id>`. Gợi ý: nhận diện tiền tố `work:` và hiện "Chế độ làm việc". (Không sửa vì `src/renderer/permq/*` ngoài vùng.)
4. **h-logic (`voice-intent.ts`):** để giao việc bằng giọng, cần (a) nhận ý định "giao việc" rồi gọi `window.island.work.invoke("start", …)` SAU khi đọc lại việc và nghe người dùng xác nhận bằng lời, (b) đọc tóm tắt `spokenSummary(run)` khi `state==="done"`, (c) KHÔNG BAO GIỜ duyệt thẻ quyền `danger:true` bằng giọng (dùng `voiceApprovable` trong `work-model.ts`; trong code đã đảm bảo `voiceConfirmable` nằm ngoài đường này).
5. **Mục lục NOTES:** thêm dòng `h-agent` vào `NOTES/INDEX.md` (mục Trợ lý).
6. **E2E:** `scripts/e2e/scenarios/s10-work-agent.mjs` tự được `npm run e2e` quét; không phụ thuộc mạng, không gọi model.
7. **Vòng tích hợp cuối (làm thật, một lần):** app → claude thật ở mức A trong thư mục tạm với việc vô hại ("tạo hello.txt"), duyệt qua island, đo thời gian phản hồi; rồi (khi h-cu đã gộp) thử điều khiển máy thật mức hỏi từng việc.


## 9. G3 — trợ lý chat giao việc (cập nhật 2026-12-23)

- **autoAct thực tế.** `autoAct` (cài đặt trợ lý, mặc định BẬT) cho hành động `work`/`computer` chạy ngay khi mô hình phát khối VÀ lời người dùng là một lời nhờ khớp với nó (từ 2026-12-24; trước đó khối nào cũng chạy). `work` còn cần công tắc Chế độ làm việc bật (xem đầu tệp); `computer` có công tắc Điều khiển máy riêng. Dữ liệu bị tiêm (lịch, thông báo, trang web) vì thế không thể dẫn tới `work` khi công tắc tắt.
- **Tra web.** `agentGate`: ở mức hỏi (A) và tự sửa tệp (B) mọi công cụ đều "ask", gồm WebFetch/WebSearch. Ở mức toàn quyền (C), WebSearch tự chạy; WebFetch chỉ tự chạy với URL công khai KHÔNG mang dữ liệu (không query/fragment/userinfo, không IP/localhost, đường dẫn ngắn: `webFetchBenign`); URL kiểu `https://x/?d=…` luôn hỏi.
- **Model.** "Tự động" (theo câu hỏi) chỉ áp cho chat văn bản (`ChatSendOptions.auto`; tin ghi `modelPinned` chỉ khi người dùng chọn tay). Việc `work`/`computer` dùng model người dùng chọn tay, nếu không thì cài đặt trợ lý `workModel` ("" = mặc định của CLI; "deep" = Opus). `--effort` bỏ khi model là Haiku (`claudeEffortFor`).
- **Trần theo LƯỢT.** Bước/ảnh/thời gian tính từ đầu mỗi lượt (`Run.turn`), tin nối tiếp có ngân sách mới; trần cứng giữ nguyên (500 bước, 240 phút, 300 ảnh). Mặc định mới 120 bước/45 phút (cài đặt cũ 60/30 chưa chỉnh được nâng một lần: `migrateWorkLimits1`). Chạm trần → báo về chat kèm "Đã làm được", các bước gần nhất và gợi ý "làm tiếp" (việc mới nhận phần đã làm từ báo cáo; phiên cũ đã đóng, `--no-session-persistence`).
- **Một CLI một lúc.** `AgentService.start` giành khóa đồng bộ trước mọi await; việc từ chat gặp lúc bận xếp hàng tuần tự (tối đa 3, dừng thì xóa hàng), việc từ khung Chế độ làm việc báo `busy`.
