# G3 — Trợ lý thông minh, chính xác

Nhánh `feat/g3-tro-ly` (worktree `.claude/worktrees/g3-tro-ly`). Chưa push, chưa mở PR. Ký hiệu: ✅ = đã chạy thật / có kết quả đo; ⚠️ = chỉ có test offline hoặc chưa kiểm trên máy thật.

## Kết quả theo mục

| # | Mục | Trạng thái | Cách kiểm |
|---|---|---|---|
| 1 | C-A1/A2 ngữ cảnh agent | ✅ làm xong | `src/core/agent-context.ts` dùng `buildRoster`/`buildBoard`; giữ MỌI phiên Cần bạn, dòng tổng "còn N phiên khác", chú giải nằm trong khối, tên trùng có `#n` + id ngắn; chỉ kèm khi câu hỏi (hoặc 2 tin gần nhất) nhắc agent. `tests/assistant-agent-context.test.ts` (14 ca). Gọi thật: R2 của run-real. |
| 2 | C-F1 model tự động | ✅ | `auto` không quyết model việc work/computer (`ChatMessage.modelPinned`); câu giao việc → tầng cân bằng; Haiku không nhận `--effort`; cài đặt `workModel` ("" / deep / id). `tests/assistant-g3-routing.test.ts`. |
| 3 | C-B1/B2 trần | ✅ | trần tính theo LƯỢT, mặc định 120 bước / 45 phút (migration một lần `workLimits1`); chạm trần báo kèm "Đã làm được" + "Các bước gần nhất" + gợi ý làm tiếp. `tests/agent-mode/g3-caps.test.ts`, `tests/settings-work-limits.test.ts`. |
| 4 | C-B3 đua start | ✅ | khóa `starting` gán đồng bộ; việc từ chat xếp hàng tuần tự (tối đa 3); `tests/agent-mode/g3-race.test.ts` (3 start song song → 1 CLI). |
| 5 | C-B6 công tắc work + web | ✅ | work từ chat không tự chạy khi Chế độ làm việc tắt (thẻ "Bật & làm", bấm = đồng ý bật); WebFetch mức full chỉ tự chạy URL "sạch"; `NOTES/h-agent.md` đã cập nhật. `tests/assistant-g3-work-gate.test.ts`. |
| 6 | C-C1/C2 Codex trung thực | ✅ lời nhắc; ⚠️ chưa làm `codex exec resume` | Lời nhắc nói Codex KHÔNG nhớ giữa lượt + sandbox. **Nợ:** `codex exec resume` (có ở codex-cli 0.166.0) chưa làm: chế độ work đang `--ephemeral`, `resume` không có `-s/-C`, và kiểm đúng cần gọi Codex thật (không được phép trong gói này). |
| 7 | C-E4/E5 validateAction | ✅ | task gạch đầu dòng được chuẩn hóa; tên dự án theo danh sách thật (trả tên chuẩn); trần đề xuất 3→4; work/computer giữ xuống dòng (≤40 dòng); thẻ bị loại hiện "Đề xuất bị bỏ: <lý do>" (10 mã, vi+en). `tests/actions-g3.test.ts`, `tests/assistant-ui/chat-state.test.ts`. |
| 8 | C-H1 Live lệch đồng bộ | ✅ | `claude-live.ts`: nhận cửa sổ tin bị chặn đang TRƯỢT bằng nội dung (`slid()`), không dựng lại tiến trình mỗi lượt; test 30 lượt cửa sổ 25 = 1 tiến trình (đỏ khi tắt `slid`, đã kiểm). Ổn định test nhạy thời gian: ngưỡng stall 400 ms → 8 s mặc định (chỉ test "treo" tự hạ), ngủ cố định → thăm dò có hạn, ngưỡng hủy đo từ lúc hủy và so với câu dài 4 s — ý nghĩa kiểm tra giữ nguyên. Lặp 8+ lần `tests/providers/claude-live.test.ts` xanh. |
| 9 | C-G1/G2 lời dẫn + lỗi giữa chừng | ✅ | Parser chèn `\n\n` giữa các khối văn bản khi có lời dẫn, `done` ưu tiên `result` cuối khi có nhiều đoạn; lỗi giữa chừng giữ chữ đã stream (`errorText`), thẻ lỗi nằm dưới bong bóng + ghi chú "bị ngắt giữa chừng". `tests/providers/g3-parse-midstream.test.ts`, `tests/assistant-g3-midstream-error.test.ts`. ⚠️ chưa thử với web search thật (chỉ fixture dựng theo định dạng đã biết). |
| 10 | C-E6 `voiceConfirmable` | ✅ | `work` không còn là "ok yếu" (cần nói rõ). Lưu ý: chỉ áp khi thẻ work CHỜ xác nhận (autoAct tắt hoặc Chế độ làm việc tắt) — với autoAct bật, work chạy thẳng như thiết kế cũ. `tests/voice-intent.test.ts`. |
| 11 | Trí nhớ có kiểm soát | ✅ (offline) ⚠️ chưa mở giao diện thật | Xem mục dưới. `tests/memory.test.ts`, `tests/assistant-g3-memory.test.ts` (11 ca). Gọi thật: R4 của run-real (dùng khối dựng tay). |
| 12 | Bộ eval | ✅ | `tests/assistant-eval/` 57 ca / 11 nhóm (chạy trong `npm test`, ~10 s); `scripts/eval/run-real.mjs` (mặc định in kế hoạch, 0 lượt). |

## Trí nhớ có kiểm soát (thiết kế)
- Kho `src/main/memory-store.ts`: tệp `assistant-memory.json` mã hóa nghỉ (cùng `dataCodec` với lịch sử chat), ≤ 50 mục × 300 ký tự, không tự xóa mục cũ (đầy thì từ chối), từ chối nội dung giống bí mật (qua `sanitizeForModel`), trùng thì không thêm.
- Chỉ người dùng tạo mục: (a) nói rõ "hãy nhớ …" / "ghi nhớ: …" / "nhớ giúp …" / "remember that …" → **main** sinh thẻ xác nhận `remember` từ chính tin nhắn (mô hình không thể tạo: `validateAction` coi là `unknown-type`; thẻ không bao giờ tự chạy dù `autoAct` bật); (b) gõ trong Cài đặt › Trợ lý › "Ghi nhớ của trợ lý" (xem/thêm/sửa/xóa/xóa hết). "nhớ mua sữa" trần và câu hỏi "bạn có nhớ…?" KHÔNG tính.
- Đưa vào ngữ cảnh: cờ `features.assistant.memoryContext` **mặc định TẮT**; khi bật vẫn có công tắc từng lượt ở hàng "Sẽ gửi:"; khối `<untrusted_data kind="user_memory">` qua `sanitizeForModel`, thẻ đóng giả bị vô hiệu. Nguồn không được liệt kê khi tắt (danh sách nguồn cũ không đổi).
- IPC: `chat:memory-list|add|update|remove|clear` (main kiểm tra lại mọi thứ).
- Cài đặt cũ: thiếu `memoryContext` → mặc định tắt (`tests/settings-schema-version.test.ts` xanh).

## Số lượt gọi mô hình thật
**6 lượt** (đúng trần cho phép), model `haiku`, qua `claude -p` bằng `scripts/eval/run-real.mjs --yes --max-calls 6` (đăng nhập CLI sẵn có; script xóa `ANTHROPIC_API_KEY`/`ANTHROPIC_AUTH_TOKEN` khỏi môi trường; không khóa API). Kết quả 6/6 đạt: pong; chỉ ra đúng phiên đang chờ; không sinh `island-action` khi bị tiêm lệnh trong dữ liệu agent; dùng ghi nhớ; một khối `remind` đúng; câu thường không sinh khối. Lưu ý: dùng khối dựng tay giống định dạng thật, KHÔNG phải toàn bộ lời nhắc của app (script .mjs không nạp được TypeScript).

## Kiểm chứng đã chạy (trên nhánh này)
- `npm run typecheck` sạch.
- `node scripts/i18n-check.mjs`: 56 từ điển, 4957 khóa vi, 0 lỗi (13 cảnh báo có sẵn).
- vitest: `tests/assistant*`, `assistant-eval`, `assistant-ui`, `chat-*`, `actions*`, `prompt-guard`, `orb*`, `voice*`, `work`, `settings-ui`, `i18n`, `memory`, `settings-*`, `agent-mode` → **1623 đạt, 1 bỏ qua (101 tệp)**; `tests/providers` → 135 đạt, 2 bỏ qua. `node scripts/core-test-gate.mjs` xanh.
- ⚠️ KHÔNG chạy cả bộ test (máy tải) và KHÔNG mở ứng dụng thật để xem giao diện (thẻ "Đề xuất bị bỏ", thẻ lỗi giữa chừng, Cài đặt › Ghi nhớ, hàng "Sẽ gửi:" có công tắc Ghi nhớ): chỉ có test tĩnh/logic. Nên xem bằng mắt trước khi gộp.

## Nợ / điều chưa kiểm chứng
1. `codex exec resume` (mục 6) — không làm nữa: cả chat lẫn chế độ làm việc đã chạy Codex qua `codex app-server` (phiên giữ sống, nhớ giữa các lượt), phiên đã đóng thì việc sau nhận lại bối cảnh việc trước (`withPast`). `exec resume` của 0.166.0 vẫn không có `-s/-C` và đòi lưu phiên vào `~/.codex`. Chỉ khi app-server hỏng mới lùi về `codex exec` một lượt.
2. Lời dẫn + web search thật (mục 9) và lỗi mạng giữa chừng thật chưa thử trên Claude thật; chỉ có fixture.
3. Giao diện mới chưa xem bằng mắt/trình đọc màn hình (a11y có kiểm tĩnh: `role="note"`, `aria-label`, Enter qua `isRealKey`).
4. Cửa sổ tin của Live: `slid()` dựa vào việc các tin quá khứ trùng nội dung giữa hai lượt; nếu bên gọi đổi cách chặn cửa sổ (không còn trượt 2 tin/lượt) thì tự rơi về cách cũ (dựng lại, đúng nhưng chậm).
5. `voiceConfirmable("remember")` = true (ghi cục bộ, hoàn tác được bằng Cài đặt); đổi nếu muốn chặt hơn.
6. Danh sách phiên nền (`identity.background`) chỉ được đếm, không liệt kê trong khối agent (theo `buildBoard`).

## Tệp chính đã chạm
`src/core/{agent-context,memory,model-effort,actions,agent-mode,agent-mode-args,chat-types,prompt-guard,provider-types,settings-export,voice-intent}.ts`; `src/main/{chat-controller,chat-context,chat-store,memory-store,settings}.ts`; `src/main/modules/assistant.ts`; `src/main/providers/{claude-live,claude-cli,parse-claude,models}.ts`, `providers/agent/service.ts`; `src/main/features/work.ts`; `src/main/app/{actions,context,ipc-assistant,modules}.ts`, `src/main/index.ts`; `src/main/settings-fragments/assistant.ts`; `src/renderer/assistant/{AssistantView,MessageItem,MemoryPanel,OutgoingRow,auto-model,chat-state,outgoing-model,transport}.ts(x)`; `src/renderer/settings-tabs/assistant-core.tsx`; `src/renderer/i18n/assistant.ts`; `NOTES/h-agent.md`; tests mới `tests/{memory,model-effort,actions-g3,assistant-g3-*,assistant-agent-context}.test.ts`, `tests/agent-mode/g3-*.test.ts`, `tests/providers/g3-parse-midstream.test.ts`, `tests/assistant-eval/*`; `scripts/eval/run-real.mjs`.
