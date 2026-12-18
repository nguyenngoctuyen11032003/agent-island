# ux-set-agent — gộp Codex vào trang Agent (UX-A)

Nhánh `feat/ux-set-agent` (rẽ từ `feat/ux-set-frame`). Vùng: `settings-tabs/{agents,codex,hook-claude,agent-links}.tsx`, `i18n/{agents,codex,adapters}.ts`, `adapters/**`, `remote/RemoteSection.tsx`, tests/{codex,agentx,perm-rules,adapters,pair-ui,remote}, một dòng trong `tests/settings-ui/frame.test.ts`.

## ĐÃ LÀM
Trang **Agent** (`agents.tsx`) vẽ 5 mục, mỗi mục có `sec()` (thanh nhảy hiện đủ 5 nút):
| mốc | nội dung |
|---|---|
| `chung` | Group "Duyệt quyền trên island" (**Allow / Deny ngay trên island**, chuyển từ trang Trợ lý) → Quy tắc "Luôn cho phép" + Lệnh an toàn + Nhật ký quyết định (PermSettings) → Mặc định phạm vi/hạn → Tóm tắt & cảnh báo phiên → "Phiên và âm báo": **Âm báo khi agent cần bạn**, **Coi là im lặng sau** (staleSec) — chuyển từ trang Thông báo —, Ẩn phiên đã kết thúc sau, liên kết "Mở Nâng cao" (tên hiển thị & ẩn dự án) |
| `claude` | `HookClaude(ctx)`: trạng thái + cài/gỡ hook. **Một chỗ cài duy nhất** cho Claude Code (cờ `HOOK_IN_AGENTS_TAB = true` → trang Trợ lý thôi vẽ) |
| `codex` | toàn bộ codex.tsx, bố cục chuẩn: Cài đặt hook → Trạng thái → Duyệt quyền → Kiểm tra kết nối → Giới hạn dùng → Phiên. `codex.tsx` xuất `CodexSettings` + `codexIndex`, `tab = null` (không vẽ hai lần). Alias `#codex` cuộn đúng mốc này |
| `khac` | `AdaptersSection hide={["claude","codex"]}`: Gemini, Cursor, Copilot, OpenCode, Aider; mỗi agent một `Row` (trạng thái, hook, hạn chế, tài liệu, Cài/Gỡ). Viết lại bằng `Group`/`Row`/nút chuẩn của trang Cài đặt; `adapters.css` thu còn lớp chữ trạng thái |
| `tu-xa` | `RemoteSection` tách 4 Group chuẩn (Môi trường từ xa / Cổng nhận sự kiện / Môi trường đã tạo / Thêm môi trường — bỏ `h4` tự dựng) + Ghép đôi điện thoại (đã dùng Group) |

Chỉ dẫn đã sửa: "Cần bật Allow / Deny … ở trang Trợ lý" (i18n/codex.ts, vi+en) → "ở mục Chung của trang này", kèm nút **Mở mục Chung** (`goSec("chung")`) hiện khi Allow/Deny đang tắt. Hàng này đọc `settings.approveFromIsland` (không đọc trạng thái nạp lúc mở) nên đổi công tắc ở Chung là hàng Codex đổi theo ngay (lỗi tìm thấy khi chạy thật, đã sửa). Liên kết sang trang khác dùng `openSettingsPage("#advanced")` (kênh `app:settings` có sẵn).
Nhãn thống nhất: "Claude Code", "Codex", "Agent khác"/"Other agents", "Từ xa & điện thoại"/"Remote & phone". Tên hàng Claude/Codex khác nhau ("Trạng thái hook Claude Code"/"Trạng thái hook Codex") để neo tìm kiếm không trùng.
Tìm kiếm từng hàng: `agents.tsx` khai báo `index` dùng lại đúng các hàm dựng nhóm của trang (Allow/Deny, mặc định, cảnh báo, phiên, hook Claude, `codexIndex`). PermSettings/Adapters/Remote/Phone là khối có trạng thái nên chỉ tìm ở mức trang (PAGE_KEYWORDS).

### Quyết định lệch so với chữ trong yêu cầu (cần người tích hợp biết)
1. **Công tắc ở "Agent khác"**: không còn công tắc cho agent dùng hook (cờ `adapters.<id>` KHÔNG được mã nào đọc cho nhóm này — công tắc là nút giả). Nhưng **giữ công tắc "Theo dõi Aider/OpenCode"**: đó là cách DUY NHẤT bật việc dò tiến trình (`pollProcesses` đọc `agentsSettings().adapters[id]`, mặc định tắt); bỏ đi thì hai agent này không bao giờ theo dõi được. Claude/Codex không còn ở đây.
2. **"Phiên Codex im lặng" (`quietMin`) KHÔNG gộp với `staleSec`**: khác nghĩa (quietMin = KẾT THÚC phiên Codex sau N phút im lặng, staleSec = hiện "im lặng" sau N giây) và khác đơn vị/cơ chế (`codexSessionsToEnd` vs `store.staleMs`). Giữ hai hàng, đổi nhãn Codex thành "Kết thúc phiên Codex sau khi im lặng" để khỏi nhầm.
3. **"Âm báo" (`settings.sound`)** là công tắc âm báo CHUNG (`chimeFn`: hẹn giờ, lịch, hệ thống, schedule cũng dùng, không chỉ agent). Theo yêu cầu đã chuyển sang Agent › Chung với tên "Âm báo khi agent cần bạn" và mô tả nói rõ nó cũng là công tắc chung. Trang Thông báo nên có hàng liên kết (xem YÊU CẦU).
4. Nhãn trang vẫn "Agent"/"Agents" (không đổi sang "Theo dõi agent" như gợi ý): `i18n/permq.ts` (ngoài vùng) còn viết "Cài đặt › Agent".

## ĐÃ CHẠY THẬT (app cô lập qua CDP, thư mục tạm có chữ "agent-island" vì hook nhận diện theo đường dẫn; CLAUDE_CONFIG_DIR/CODEX_HOME/~ tạm; đã dọn)
Kịch bản `agent-merge` 34/34 đạt: 5 mốc + 5 nút thanh nhảy theo đúng thứ tự; **Claude Code** bấm "Cài hook" → `settings.json` tạm có hook, trạng thái "Đã cài", gỡ 2 bước → sạch; **Codex** 6 nhóm đúng thứ tự, "Cài hook" → `hooks.json` tạm, "Kiểm tra" → 4 bước (Có Codex / Hook đã cài / Node.js / App nhận — kết quả ra đúng; "chưa kết nối" vì PATH cô lập không có node), gỡ → sạch, nút "Mở mục Chung" cuộn đúng, hàng Allow/Deny Codex đổi "Đang bật" khi bật ở Chung; **Agent khác** không có Claude/Codex, công tắc chỉ ở Aider/OpenCode, cài Gemini ghi `~/.gemini/settings.json` tạm rồi gỡ; công tắc Aider ghi `features.agents.adapters.aider`; "Coi là im lặng sau" ghi `staleSec`, Allow/Deny ghi `approveFromIsland`, Âm báo đổi `sound`; "Mở Nâng cao" sang trang Nâng cao; `#codex` mở Agent và cuộn tới mốc `codex`; không lỗi JS renderer.
Ảnh xem bằng mắt: vi tối 100%, en sáng 100%/150%, vi sáng 200% (5 mục × 4 cấu hình): không tràn ngang (script đo), thanh nhảy xuống dòng đúng ở cỡ chữ lớn. Ảnh mẫu: `NOTES/img/ux-set-agent/agent-codex-vi-dark.png`, `agent-khac-vi-dark.png`.
Test: `npm run typecheck` sạch; vitest tests/{codex,agentx,perm-rules,adapters,pair-ui,settings-ui,remote,design-gates,a11y,integrate,rails,priv,cfg}: 88 tệp / 1769 test đạt (có `tests/agentx/agent-page.test.ts` mới, 9 test: mốc, thứ tự, không trùng hàng, alias, chỉ mục khớp trang, i18n vi/en). `tests/adapters/ui.test.ts` viết lại theo markup Row; `tests/settings-ui/frame.test.ts` sửa 2 chỗ (HookClaude đổi tên hàng, khối `ApproveOnIsland`). Baseline màu giảm 57 → 55 (bỏ `codex.tsx`, chỉ giảm).

## GIỚI HẠN / ⚠️
- ⚠️ Ghép đôi điện thoại không bấm thử (bật là mở cổng nghe LAN; luật chỉ 127.0.0.1) — chỉ kiểm hiển thị và bố cục.
- ⚠️ "Kiểm tra kết nối" Codex chưa đạt kết nối thật vì PATH cô lập không có `node` (không chạm node của máy); đường chạy hook→app đã có test `tests/codex`.
- ⚠️ Trang Thông báo vẫn còn hai hàng cũ cho tới khi ux-set-frame gỡ (xem dưới) — trong nhánh này hai nơi cùng sửa một cài đặt; hợp nhất xong sẽ chỉ còn một.
- Mô tả "Chỉ xem được tiến trình…" (orange) đi kèm nhãn "Đầy đủ (hook chính thức)" của Gemini/Cursor/Copilot dễ gây khó hiểu — dữ liệu `caps.level` của adapter, không đổi ở đây.
- Ảnh chuẩn `docs/visual-baseline` không chụp lại (theo luật chung).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **ux-set-frame / Settings.tsx, trang `notify`, Group "Thông báo"**: xoá hai hàng `Row title={vi ? "Âm báo" : "Sound"}` (dòng ~361) và `Row title={vi ? "Coi là im lặng sau" : "Mark as silent after"}` (dòng ~363). Thay bằng MỘT hàng liên kết, ví dụ `Row title="Âm báo & phiên im lặng" desc="Nằm ở Agent › Chung."` với nút "Mở Agent" gọi `onGoto("#agents")` (hoặc `window.island.invoke("app:settings","#agents")`). Giữ nguyên các hàng "Tự thu lại sau", CPU/RAM.
2. **ux-set-frame**: `PAGE_ALIAS`/`SECTION_OF_PAGE` không cần đổi. Có thể thêm alias `claude → agents›claude` (kênh chỉ nhận `/^#[a-z]+$/`) nếu nơi nào cần mở thẳng Claude Code.
3. **ux-set-frame**: `HOOK_IN_AGENTS_TAB` đã `true` → dòng `{!HOOK_IN_AGENTS_TAB && HookClaude(ctx)}` trong Settings.tsx (trang `assistant`) thành mã chết, có thể xoá cùng import `HOOK_IN_AGENTS_TAB`.
4. **Ngoài vùng — `src/renderer/i18n/permq.ts` (dòng 78, 146)**: "Cài đặt › Agent" vẫn đúng tên trang; chỉ cần nếu muốn trỏ vào mục: "Cài đặt › Agent › Chung".
5. **`src/renderer/phone/i18n.ts`**: gọi tên công tắc là "Allow / Deny trên island" (thiếu "ngay"); khớp hàng thật nên đổi thành "Allow / Deny ngay trên island" (en: "Allow / Deny on the island" thay cho "from the island").
6. Chạy `npm run visual:update` sau khi gộp cả ba nhánh (thanh bên và trang Agent đổi nhiều).
