# Gói I-cu — làm trợ lý điều khiển máy thông minh hơn (không tăng chi phí)

Nhánh `feat/i-cu`. Phạm vi: MCP `computer` (Claude + Codex) và Chế độ làm việc. Đường mặc định vẫn CHỈ dùng CLI `claude`/`codex` đã đăng nhập; không API trả phí, không mô hình dò, không vòng lặp thử lại vô hạn; trần bước/thời gian/ảnh/token giữ nguyên hoặc chặt hơn. Mọi cơ chế an toàn giữ nguyên (mặc định TẮT, người dùng tự bắt đầu mỗi phiên, phím dừng khẩn, lớp phủ, nhật ký, rủi ro cao luôn hỏi, không bypassPermissions).

## Điểm yếu thật đã đo/thấy
1. **Lời nhắc cũ nêu công cụ không tồn tại** (`screenshot`, `click`, `type_text`, `move`, `drag`…): mô hình gọi bừa (thấy `screenshot.screenshot` lỗi trong chạy thật bản cũ).
2. Luôn chụp ảnh sau MỌI thao tác, mỗi lời gọi một thao tác: ~1.533 token ảnh/lần, rất tốn.
3. Không có đường không-ảnh để đọc UI (nút/ô nhập) → phải đoán tọa độ từ ảnh.
4. Không báo khi thao tác KHÔNG có hiệu lực, không báo hộp thoại/cửa sổ mới (UAC, Save As…) → lặp mù.
5. Codex: `approval_policy="never"` làm Codex **từ chối mọi công cụ MCP** ("MCP tool call requires approval, but approval policy is never") → nhánh Codex của h-cu thực tế KHÔNG dùng được điều khiển máy.

## Đã làm
- **`ui_elements`** (công cụ MCP mới, mức rủi ro thấp): đọc nút/ô nhập/hộp kiểm của cửa sổ trước mặt (hoặc `window_id`) qua UI Automation bằng PowerShell sẵn có (không phụ thuộc npm mới). Trả `#n vai_trò "tên" @(x,y) WxH [disabled focused selected toggle=on/off password-field value=…]` — tọa độ ĐÃ quy đổi về hệ ảnh. Không đọc giá trị ô mật khẩu; ô sửa ≤120 ký tự; tên coi là không đáng tin. Chromium dựng cây trợ năng chậm → tự thử lại tối đa 2 lần (700/1100 ms), thất bại thì bảo dùng ảnh. Quét có hạn 3,5 s.
- **`batch`** (≤8 bước/lời gọi): chạy tuần tự, mỗi bước đi đủ guard (rủi ro, giới hạn tốc độ, người-chạm-chuột, nhật ký); chỉ bước cuối trả ảnh; bước lỗi/dừng/tạm dừng → dừng cả lô. Bước bị chặn → từ chối cả lô trước khi chạy gì. Ở `ask-medium`, lô chỉ có bước vừa → hỏi MỘT lần (tiêu đề mô tả lô); bước cao/chặn vẫn hỏi/chặn riêng, kiểm lại ngay trước khi chạy. Trần bước phiên đếm batch = số bước thật (`toolStepCost`), không nới trần.
- **Xác minh sau thao tác**: mỗi kết quả kèm cửa sổ trước mặt `"tiêu đề" (exe)`, ghi rõ `CHANGED` khi đổi (hộp thoại/UAC mới); cảnh báo khi màn hình KHÔNG đổi sau click/gõ/phím; lặp y hệt không hiệu lực: lần 3 báo STUCK, lần 7 bị từ chối (`stuck`) — có chặn, không vòng vô hạn. Nhiều màn hình: báo số màn và `display=k`; `list_windows` nói cửa sổ ở màn nào.
- **Lời nhắc hệ thống viết lại** (VI/EN, <6,5k ký tự, ~5,3k): kế hoạch→làm→KIỂM CHỨNG, thứ tự đường rẻ nhất (list_windows/focus_window/open_app → phím tắt → ui_elements → batch → ảnh), không chụp thừa, không mở bản thứ hai của ứng dụng đã có cửa sổ, đổi cách sau lần hỏng đầu/hỏi sau lần hai, mỗi mốc một dòng tiến độ; công thức Notepad/Paint/Máy tính/Explorer/trình duyệt/hộp thoại/cờ vua (zoom, tính tâm ô, nước hợp lệ, chụp lại sau MỖI nước, không gộp nước đi); đoạn AN TOÀN giữ và mở rộng. Tên công cụ trong lời nhắc được test đối chiếu với danh sách thật.
- **Codex**: thêm `-c mcp_servers.agent-island-cu.default_tools_approval_mode="approve"` (duyệt trước CHỈ máy chủ của app; mọi hành động vẫn qua guard của app). Danh sách cho phép trong `src/main/providers/safety.ts` chỉ nhận đúng khóa/giá trị này cho đúng máy chủ.
- Giao diện: chỉ thêm nhãn `act_ui_elements` (vi/en) và tên trong `renderer/cu/model.ts`.

## Số đo (bộ tác vụ `scripts/cu/tasks.mjs`, 8 tác vụ × 3 lần, cửa sổ giả do harness dựng, màn 1430×804)
Chính sách `before` = kiểu cũ (chụp trước, 1 thao tác/lời gọi, ảnh sau mỗi bước); `after` = ui_elements → batch → chỉ ảnh cuối.

| | Hoàn thành | Lời gọi | Ảnh | Token ảnh | Token chữ | Thời gian công cụ |
|---|---|---|---|---|---|---|
| before | 24/24 | 105 | 105 | ≈160.965 | ≈4.230 | 37,1 s |
| after | 24/24 | 54 | 30 | ≈45.990 | ≈6.465 | 43,3 s |

→ ảnh −71%, token ảnh −71%, lời gọi −49%; token chữ +2,2k (chữ rẻ hơn ảnh nhiều); thời gian công cụ **+16%** (chờ quét UIA/ổn định) nhưng ít lượt mô hình hơn nên thực tế nhanh hơn theo lượt (chưa đo đầu-cuối). Lần chạy trước có 1 hỏng (`settings`, cây UIA rỗng lần đầu) → đã sửa bằng thử lại; lần này 24/24 cả hai.
Từng tác vụ (lời gọi/ảnh, before→after): notepad 6/6→3/2, paint 3/3→2/1, máy tính 6/6→2/1, cài đặt 3/3→2/1, trình duyệt 4/4→2/1, kéo-thả 2/2→2/1, đổi tên 6/6→2/1, cờ vua 5/5→3/2.
UIA: biên dịch lần đầu ≈2 s (lệnh `warm` đã khởi tạo trước), quét nóng 20–90 ms, `fg` 1–15 ms.

**Chạy thật `claude -p` (haiku, ~11 lần ngắn, ≈$0,04 danh nghĩa, `scripts/cu/real-run.mjs`)**: notepad mới 4 lời gọi/2 ảnh/19 s vs cũ 8/8/18 s; cờ vua mới 4 lời gọi/3 ảnh (2 lần), cũ 6 lời gọi gồm 1 lệnh bịa + 5 ảnh. ⚠️ n nhỏ, một nửa số lần bị người thật chạm chuột (phiên tạm dừng đúng thiết kế) — KHÔNG phải benchmark độ thông minh, chỉ là bằng chứng đường công cụ + lời nhắc chạy được.

## Codex — làm được / không làm được (đã thử với CODEX_HOME tạm, bản sao auth đã xóa)
- ✅ `-c mcp_servers.*.command/args/env_vars` được nhận (`codex mcp list/get`), token qua `env_vars`, không lên dòng lệnh.
- ✅ Sau khi thêm `default_tools_approval_mode="approve"`: gọi công cụ MCP được, và **ảnh do MCP trả về Codex nhìn thấy** (thử bằng MCP giả trả ảnh đỏ → trả lời "red"). Trước đó: bị từ chối, trả lời "noimage".
- ⚠️ Chưa chạy Codex thật điều khiển máy thật đầu-cuối (chỉ MCP giả) — để tránh chi phí và đụng máy đang dùng. Hành vi lập kế hoạch của mô hình Codex chưa đo.
- ⚠️ Codex chạy `approval_policy="never"` nên không có hộp thoại quyền của Claude; an toàn dựa hoàn toàn vào guard của app (đã hỏi người dùng trong app cho mức vừa/cao).

## Kiểm thử
- Vitest: tests/cu, agent-mode, rails, priv, design-gates, security, a11y, settings-ui, i18n, integrate, supply, release, qa: 2221 đạt; 1 lỗi ngẫu nhiên `tests/qa/fuzz/la-core.test.ts` (fuzz, không liên quan, chạy riêng 3 lần đều đạt cả khi không có thay đổi của tôi) — ⚠️ flaky có sẵn.
- `npm run typecheck`, `node scripts/i18n-check.mjs` (0 lỗi): sạch. E2E `s10-work-agent`: 38/38 (có 2 kiểm mới về lời nhắc thật qua argv).
- Bộ harness mới: `scripts/cu/tasks.mjs`, `scripts/cu/lib/harness.mjs`, `scripts/cu/target/tasks.html`, `scripts/cu/real-run.mjs`.

## Nợ / ⚠️
- UIA không giúp với canvas/trò chơi/một số nội dung web → vẫn phải chụp ảnh (+zoom).
- Máy dùng chung: harness phải chờ rảnh và tự "Tiếp tục" vì người/tác tử khác chạm chuột.
- Thiết kế duyệt lô ở `ask-medium` (một lần cho cả lô vừa) là lựa chọn mới — nên rà lại cùng người phụ trách an toàn.
- Nhiều màn hình chỉ qua tham số `display`.
- CHANGELOG/INDEX chưa sửa (để người tích hợp).

## Tệp đổi
`src/core/cu/{types,validate,risk,describe}.ts`, `src/core/agent-mode{,-args}.ts`, `src/main/cu/{executor,guard,helper-script,mcp-config}.ts`, `src/main/providers/{safety.ts,agent/api-loop.ts,agent/service.ts}`, `src/mcp/cu-server/index.ts`, `src/renderer/cu/model.ts`, `src/renderer/i18n/cu.ts`, các test tương ứng (tests/cu, tests/agent-mode), `scripts/e2e/scenarios/s10-work-agent.mjs`, `scripts/cu/*`.
