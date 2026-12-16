# Agent B — Giao diện Trợ lý + bộ chọn model

Nhánh `feat/assistant-ui` · spec: [assistant-ui-spec.md](assistant-ui-spec.md) · chạy trên lớp provider của Agent A (PR #7, đã merge).

## Đã làm gì
- Tab Trợ lý viết lại thành các component nhỏ trong `src/renderer/assistant/`; `AssistantTab.tsx` chỉ còn là vỏ re-export
  (giữ tên + props để không phải sửa file chung).
- **Bộ chọn model** (thanh trên): biểu tượng nhà cung cấp + tên model ngắn + mũi tên; popover (Ctrl+/), gõ để lọc (không dấu),
  ↑↓ Enter Esc, giữ Tab trong popover; nhóm Claude / Codex, mỗi mục có mô tả 1 dòng, nhãn tầng Nhanh / Cân bằng / Sâu, chấm trạng thái
  (xanh sẵn sàng, vàng chưa đăng nhập, xám chưa cài) từ `chat:providers`; mục của nhà cung cấp chưa sẵn sàng bị mờ, bấm → hướng dẫn 1 dòng
  + "Kiểm tra lại". Mục **Tự động** (`assistant/auto-model.ts`, hàm thuần có test): câu ngắn → model nhanh, code/phân tích dài → model sâu,
  provider lỗi → đề xuất chuyển và **hỏi trước khi gửi**; hiện lý do, ghi đè được. Effort 3 mức chỉ hiện khi model hỗ trợ.
  "Thêm model…" (id tự nhập, kiểm tra định dạng), ghim model, nhớ model theo hội thoại (`chat:set-model` + localStorage) và mặc định toàn cục.
  Popover cao tối đa nửa island và không vượt đáy khung (đo lúc mở).
- **Khung chat**: ngăn kéo hội thoại (tìm kiếm, đổi tên, xóa, nhóm Hôm nay / Hôm qua / Cũ hơn), hội thoại mới, ô nhập tự giãn
  (Enter gửi, Shift+Enter xuống dòng, không gửi khi đang gõ dấu IME), Dừng, Tạo lại, Sao chép (cả khối code), sửa tin cuối,
  Mở rộng / Thu nhỏ khung (chuyển từ #5).
- **Stream**: nhận `chat:stream` (và `chat:event` cũ, không nhân đôi chữ), gom dispatch một lần mỗi khung hình (rAF), tin cũ `memo`,
  tự cuộn khi đang ở cuối, dừng khi người dùng cuộn lên + nút "Xuống cuối", khối "Quá trình suy nghĩ" thu gọn được.
- **Markdown**: tiêu đề tới h6, danh sách, bảng (GFM), khối code tô màu bằng tokenizer tự viết (ts/js/json/bash/powershell/python),
  liên kết chỉ http(s) qua `chat:link`; không `dangerouslySetInnerHTML`; có test XSS.
- **Thẻ hành động** giữ cơ chế xác nhận cũ (main lấy dữ liệu từ kho, không tin renderer), hiển thị pending/done/dismissed/failed.
- **Giọng nói**: giữ mic + Ctrl+Shift+M, màn nói trực tiếp, đọc to theo câu.
- **Trạng thái**: rỗng (4 câu gợi ý), lỗi theo mã (`not_installed`, `not_logged_in` kèm lệnh đăng nhập, `rate_limited`, `timeout`, `failed`)
  với nút phù hợp (Cài đặt / Kiểm tra lại / Thử lại / **Thử bằng <provider kia>** — ưu tiên gợi ý `suggest` của main, chỉ chuyển khi bấm),
  offline, đang dừng.
- **Cài đặt › Trợ lý** (chèn cuối trang có sẵn): trạng thái 2 nhà cung cấp + Kiểm tra lại, model mặc định (ghi cả `features.assistant.provider/models`
  của A để hỏi nhanh/lịch dùng chung), bật Tự động chọn model, hiện token/chi phí, model đã ghim, đường dẫn Claude/Codex CLI,
  thời gian chờ (30–1800 s, khớp A), xóa lịch sử (bấm hai lần).

## Đợt tiếp quản này (sau khi A merge)
Phiên trước làm phần lớn giao diện (1 commit logic thuần + phần UI chưa commit). Phiên này: commit phần dở, gộp main (#5, #7, #8, #9) và:
- reducer nhận đúng sự kiện thật của A: `start` khi tạo lại (`regenerate: true, userMsgId`, không có `userMsg` — trước đó sẽ lỗi
  `ev.userMsg.id`), lỗi có `code/hint/suggest`, `done.stopped` trên `chat:stream`, model/usage trên `done`;
- bỏ đường `chat:mock-run`: với `AGENT_ISLAND_MOCK_CHAT=1`, main dùng provider giả cho chính `chat:send` (hội thoại lưu, tạo lại, dừng như thật);
- sửa tin cuối gửi như tin mới (xem yêu cầu 1 bên dưới);
- `LOGIN_CMD` chuyển sang `assistant/errors.ts` (trang Cài đặt không kéo ModelPicker + icons.tsx vào test registry → hết lỗi "React is not defined");
- popover bộ chọn model bị thanh dưới cắt → giới hạn theo nửa island / đáy khung.

## File đã đổi
`src/renderer/assistant/**`, `src/renderer/AssistantTab.tsx`, `src/renderer/Markdown.tsx`, `src/core/markdown.ts`,
`src/renderer/i18n/{assistant,models}.ts`, `src/renderer/styles/assistant.css`, `src/renderer/types/assistant.d.ts`,
`src/renderer/settings-tabs/assistant.tsx`, `tests/assistant-ui/**`, `NOTES/assistant-ui*.md`. Không file chung nào.

## Kiểm thử
- `npm run typecheck`, `npm test` (464 test, 44 file), `npm run build`: xanh. `node scripts/check-ownership.mjs B HEAD --base origin/main`: đạt.
- Chạy thật Windows 11 (bản build, dữ liệu cô lập: USERPROFILE/APPDATA tạm, cổng 47701), lái bằng Playwright `_electron`, có ảnh chụp:
  - provider giả: mở tab, bộ chọn model (nhóm Claude/Codex, tầng, trạng thái), chọn bằng phím, gửi → stream, Dừng → giữ phần đã nhận + "Đã dừng",
    Tạo lại → thay câu trả lời, ngăn kéo lịch sử, Mở rộng (cao 468 → 796 px) / Thu nhỏ, trang Cài đặt (ô đường dẫn + thời gian chờ đã mở khóa);
  - **Claude CLI thật** (Haiku): "7 nhân 6 bằng 42." — chữ hiện sau ~13,7 s, tổng 15,7 s (lần đầu, gồm dò CLI + khởi động CLI);
  - **Codex CLI thật**: tài khoản hết credit → thẻ "Đã chạm giới hạn sử dụng" + nút "Thử bằng Claude" + "Thử lại"; không tự chuyển.

### Cách kiểm thử thủ công
1. `AGENT_ISLAND_MOCK_CHAT=1 npm run dev` → tab Trợ lý: Ctrl+/ mở bộ chọn, gõ "deep", Enter; gửi câu dài; bấm Dừng; bấm Tạo lại.
2. Bỏ biến mock, chọn Haiku, hỏi một câu → trả lời thật; chọn "Mặc định của Codex" → thẻ lỗi theo mã (nếu Codex hết hạn mức) + "Thử bằng Claude".
3. Đăng xuất Claude (`claude auth logout`) → bộ chọn hiện chấm vàng, mục Claude mờ, bấm → lệnh `claude auth login` + "Kiểm tra lại".
4. Gõ tiếng Việt bằng Unikey/IME, nhấn Enter khi đang gõ dấu → không gửi.
5. Bật "Giảm chuyển động" của Windows → popover/ngăn kéo không chạy hoạt ảnh.

## Chưa kiểm chứng
- Gõ IME tiếng Việt bằng bàn phím thật (chỉ có test hàm quyết định Enter `compose-keys.ts`).
- Trình đọc màn hình (NVDA/Narrator) với `aria-live` / popover; chưa đo fps khi stream dài (chỉ thiết kế: rAF + memo).
- Độ tương phản ở 6 theme: kiểm bằng đọc CSS (cả 6 theme đều nền tối; nút chính chữ tối trên màu nhấn sáng), chưa đo bằng công cụ.
- Codex trả lời thành công qua giao diện (tài khoản hết credit).
- Micro / nói trực tiếp sau khi gộp #8 (voiceClient mới): typecheck + test xanh, chưa nói thử bằng mic thật trong phiên này.

## Nguồn tham khảo
Quiera Island (GPL-3.0): không chép mã hay tài nguyên vào nhánh này (không có tham chiếu nào trong `src/renderer/assistant/`).
Biểu tượng Claude/Codex trong `ProviderIcon.tsx` là SVG tự vẽ đơn giản, không dùng logo gốc.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Agent A / main**: `chat:regenerate` chưa nhận nội dung mới, nên "sửa tin cuối" hiện gửi bản sửa như **tin mới** (tin cũ vẫn còn).
   Đề nghị thêm `ChatSendOptions.text?: string` (tùy chọn, ≤ 8000 ký tự) để `ChatController.regenerate` thay nội dung tin người dùng cuối;
   khi có, `AssistantView.submit` gọi `io.regenerate(convId, { ...opts, text })` thay vì gửi mới.
2. `AssistantTab.tsx` trên main (#9: gộp stream theo rAF) được thay bằng vỏ re-export: logic đó nằm ở `assistant/hooks.ts`
   (mọi sự kiện stream/event xếp hàng, dispatch một lần mỗi khung hình, đúng thứ tự). Khi gộp, giữ bản vỏ.
3. `island.css` (#5) có `.ai-thread.filled { height: 270px }` và `.ai.morph …` — giao diện mới dùng lại (`aix-thread filled`, `morph`), không cần đổi.
4. Kênh `chat:mock-run` / `chat:mock-stop` (features/providers.ts của A) không còn được giao diện dùng; có thể giữ cho thử nghiệm hoặc gỡ.
