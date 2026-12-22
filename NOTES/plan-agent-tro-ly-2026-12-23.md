# Kế hoạch các gói (Pha 1), dựa trên `audit-agent-assistant-2026-12-23.md`

Quyết định đã tự chốt (người dùng giao toàn quyền), kèm lý do ngắn.

- **Giữ nguyên mặc định an toàn.** Chỉ sửa bug và bổ sung. Riêng "autoAct + work chạy ngay" (C-B6): giữ hành vi (người dùng cần giao việc bằng lời), nhưng chat `work` phải tôn trọng công tắc `enabled` và `WebFetch/WebSearch` không còn nằm trong nhóm tự duyệt ở mức A/B. Lý do: dữ liệu tiêm vào (lịch, thông báo) không được dẫn tới đọc/ghi/ra mạng không hỏi.
- **Không thêm phụ thuộc npm lớn.** DOM/CDP cho trình duyệt làm bằng `ws` tối thiểu hoặc giao thức CDP qua `fetch`+WebSocket có sẵn của Node 24 và chỉ khi người dùng tự bật cờ gỡ lỗi; nếu không khả thi gọn thì ghi nợ, không ép.
- **Không nới an toàn điều khiển máy.** Chỉ thắt chặt: `focusInfo` lỗi = rủi ro cao; thẻ duyệt hiển thị đủ nội dung; thẻ duyệt tự hủy khi tác tử chết.
- **Không tự bật khóa API, không gọi mô hình trả phí ngoài các lần thử ngắn bằng Haiku được ghi lại.**
- **Jump đúng tab:** làm bằng UI Automation (TabItem của Windows Terminal) nếu đo được độ đúng; nếu không thì giữ "đúng cửa sổ" và nói rõ giới hạn trên giao diện, không đánh dấu "đã xem" khi không chắc.

## Gói và thứ tự

| Gói | Nội dung | Vùng tệp | Tiêu chí chấp nhận (đo được) |
|---|---|---|---|
| G1 Trạng thái agent đúng | A1–A12, B8; fuzz reducer+board bất biến | `src/core/reducer.ts`, `agent-board.ts`, `roster-timing.ts`, `src/adapters/hooks.ts`, `src/main/store.ts`, `spool.ts`, `index.ts` | mỗi lỗi có test đỏ→xanh; fuzz 20.000 chuỗi sự kiện: mỗi phiên đúng một trạng thái, đếm ≥ 0, timeline/subagent có trần; spool tự đọc lại khi app chạy |
| G2 Quản lý 10–20 phiên | ô tìm không dấu, nhóm theo dự án, sắp xếp, mũi tên/phím tắt "nhảy tới phiên cần tôi", thao tác hàng loạt, ảo hóa, jump đúng tab, cổng chuông chung, thẻ gộp N phiên | `src/renderer/agents/**`, `AgentsTab.tsx`, `hotkeys.ts`, `notices.ts`, `sound.ts`, `platform/windows.ts` | 20 phiên: 1 chuông/2 s, 1 thẻ gộp; Tab dừng ≤ 3 lần/hàng; render ≤ N hàng nhìn thấy; test a11y và i18n vi+en đạt |
| G3 Trợ lý | C-A1/A2, B1, B3, B6, C1, C2, F1, E4, H1, E5, G1/G2, trí nhớ có kiểm soát, bộ eval | `assistant.ts`, `chat-controller.ts`, `providers/**`, `core/actions.ts`, `auto-model.ts`, `agent-mode*.ts` | hỏi "phiên nào cần tôi" đúng 100% trên 7 ca bảng agent; `work` không còn bị Haiku tự động; chạm trần báo kèm phần đã làm; 3 khối `work` song song không sinh >1 CLI; thẻ bị loại có thông báo |
| G4 Điều khiển máy | D-F1…F9, ghost card, lời nhắc, công cụ thiếu (clipboard, wait_for, UIA invoke/set_value, read_text; DOM/CDP nếu gọn), benchmark ≥ 20 tác vụ | `src/core/cu/**`, `src/main/cu/**`, `src/mcp/cu-server/**`, `agent-mode-args.ts` | helper không chết oan khi `hold_key` 5 s; không kẹt phím khi dừng; overlay né đúng ở 125%/150%; `focusInfo` lỗi → rủi ro cao; harness 20+ tác vụ chạy được |
| G5 Module còn lại | E-C1…C4, I1–I3, L1, B1, B2 (một phần); thu gọn đề xuất | `src/main/modules/calendar.ts`, `src/core/ical.ts`, `src/main/calendar/**`, `src/main/inbox/**`, `src/core/inbox-normalize.ts`, `notifications.ts`, `lnc-parse.ts`, `index.ts` (fullscreen) | mỗi lỗi có test đỏ→xanh |
| G6 Hiệu năng và độ bền | A15, A16, B5, B6; soak 20 phiên | `snapshot.ts`, `enrich.ts`, `transcript.ts`, `session-slim.ts`, `host.ts`, `hook/hook.js` | snapshot p95 ≤ 120 KB ở 20 phiên; ≤ 5 lần đẩy/giây; `activities` ≤ 100 mục sau 24 giờ giả lập; không helper mồ côi sau 50 lần bật/tắt module |

## Cách chạy

Mỗi gói một nhánh/worktree con từ `feat/agent-tro-ly-chuan`, merge vào nhánh tích hợp bằng merge commit, rồi một PR hợp nhất vào `main`. Gói không đụng chung tệp nên làm song song; G1 và G6 chung vài tệp (`snapshot.ts`) nên G6 chạy sau G1.
