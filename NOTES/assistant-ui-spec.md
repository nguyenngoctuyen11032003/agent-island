# Spec — Agent B · assistant-ui (giao diện Trợ lý kiểu ChatGPT/Gemini + chọn model)

## Mục tiêu
Viết lại tab Trợ lý thành khung chat hiện đại trên hợp đồng `src/core/provider-types.ts`, chạy được ngay với
backend hiện có (kênh `chat:*` cũ + `chat:event`) và với MockProvider (`AGENT_ISLAND_MOCK_CHAT=1`), tự nhận kênh
mới của Agent A (`chat:stream`, `chat:providers`, `chat:models`, `chat:regenerate`, `chat:set-model`) khi có.

## Ràng buộc
- Chỉ sửa file trong OWNERSHIP mục B. Không dependency mới. Không `dangerouslySetInnerHTML`.
- Kênh chưa có handler ("No handler registered") → trạng thái "chưa khả dụng" mềm, không lỗi thô.
- Sở thích chỉ thuộc giao diện (ghim, model tự thêm, model mặc định, tự động chọn, hiện chi phí, model theo hội thoại
  khi `chat:set-model` chưa có) lưu ở `localStorage` khóa `agent-island.assistant.prefs.v1` (cùng origin cho island + Cài đặt;
  đồng bộ qua sự kiện `storage`). Trường cài đặt cần ở main (đường dẫn binary, timeout) ghi vào `features.assistant`
  — fragment của A; khi fragment chưa có trường thì ô nhập bị khóa kèm ghi chú.

## Kiến trúc (src/renderer/assistant/)
| File | Vai trò | Thuần? |
|---|---|---|
| chat-state.ts | reducer: tải/đổi hội thoại, sự kiện `chat:event` (cũ) + `chat:stream` (mới), hủy, lỗi, hành động; chống nhân đôi delta khi cả hai kênh cùng phát | ✓ test |
| auto-model.ts | phân loại câu hỏi → tầng (fast/balanced/deep) → model; nhà cung cấp lỗi → đề xuất chuyển (cần xác nhận) | ✓ test |
| models.ts | khóa model, lọc bỏ dấu, nhóm Claude/Codex + Ghim, trạng thái provider, model tự thêm | ✓ test |
| history.ts | nhóm hội thoại Hôm nay/Hôm qua/Cũ hơn + tìm kiếm | ✓ test |
| highlight.ts | tokenizer tô màu ts/js/json/bash/powershell/python | ✓ test |
| errors.ts | phân loại lỗi (mã / thông điệp cũ) → hành động gợi ý | ✓ test |
| composer.ts | quyết định Enter-gửi (IME: isComposing / keyCode 229) | ✓ test |
| prefs.ts | đọc/kiểm tra/ghi sở thích | ✓ test (parse) |
| transport.ts | gọi IPC; nhận diện "chưa khả dụng"; chế độ mock (`chat:mock-run`) khi mọi provider là mock | – |
| AssistantView.tsx + components | vỏ, ModelPicker, Drawer, Thread/MessageItem, Composer, ActionCard, LiveView, ProviderIcon | – |

`src/core/markdown.ts` thêm bảng (GFM) + tiêu đề tới h6; `Markdown.tsx` dùng tokenizer cho khối code.
`AssistantTab.tsx` chỉ còn vỏ re-export.

## Hành vi chính
- Stream: gom sự kiện theo `requestAnimationFrame` (một lần dispatch mỗi khung hình), tin cũ `memo`, chỉ tin đang stream đổi.
- Tự cuộn khi đang ở cuối; người dùng cuộn lên → dừng, hiện nút "Xuống cuối".
- Model picker: Ctrl+/ mở, gõ để lọc, ↑↓ Enter Esc, Tab bị giữ trong popover, cao tối đa 50% island.
- Tự động: gợi ý trực tiếp khi gõ ("Tự động → X · lý do"); bấm để ghi đè (mở picker). Provider ưu tiên không sẵn sàng
  → thanh xác nhận "Chuyển sang …?" trước khi gửi.
- Lỗi theo mã: not_installed / not_logged_in / rate_limited / timeout / failed + offline + đang hủy.

## Tiêu chí xong
typecheck, test, build xanh; check-ownership đạt; chạy thật trên Windows 11 với mock (dữ liệu cô lập, cổng 47701).
