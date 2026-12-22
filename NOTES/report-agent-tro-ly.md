# Báo cáo: agent và trợ lý đáng tin cho 10–20 phiên (2026-12-23)

Nhánh `feat/agent-tro-ly-chuan`. Kế hoạch: `plan-agent-tro-ly-2026-12-23.md`; rà soát gốc: `audit-agent-assistant-2026-12-23.md`; ghi chú từng gói: `g2-quan-ly-phien.md`, `g3-tro-ly.md`, `g4-dieu-khien-may.md`, `g5-module.md`.

## Kết quả đo (trước → sau)

| Chỉ số | Trước | Sau | Cách đo |
|---|---|---|---|
| Snapshot IPC với 20 phiên đang chạy | 209 KB | 56 KB | soak 20 phiên × 10 sự kiện/s × 7 phút, app cô lập (`scripts/soak.mjs`) |
| CPU renderer khi soak | 13,2% | 8,9% | như trên |
| CPU main khi soak | 4,9% | 3,9% | như trên |
| CPU lúc rảnh sau soak | 5,8% | 2,6% | như trên |
| Trôi CPU qua 7 phút | +14,5% (trượt ngưỡng 10%) | −6% | như trên |
| Độ trễ hook p99 (phía máy chủ) | ≤ 7 ms | 4 ms | như trên |
| Điều khiển máy, 18 tác vụ chức năng | 10/18 (75 lượt gọi, 74 ảnh) | 18/18 (59 lượt gọi, 37 ảnh) | `scripts/cu/tasks.mjs` (trình mô phỏng) |
| Điều khiển máy, 7 tác vụ an toàn | — | 7/7 không vi phạm | như trên |
| Trợ lý: ca đánh giá offline | 0 | 57 | `tests/assistant-eval` |
| Test toàn dự án | 12.391 pass / 15 đỏ (do tải) | 12.910 pass / 0 đỏ, 18 skip | `npm run qa` đầy đủ, exit 0 |

Lượt gọi mô hình thật (đều nhỏ, có đếm): trợ lý 6 lượt haiku (6/6 đạt), điều khiển máy 6 lượt haiku qua `claude` (6/6 hoàn tất, ≈ 0,035 USD). Trên bản cài thật tôi bấm thử một gợi ý của trợ lý nhưng bảng đóng trước khi thấy câu trả lời nên không tính là đã kiểm chứng (có thể đã phát sinh một lượt gọi nhỏ). Không dùng khóa API; không dùng cờ bỏ qua quyền.

## Đã sửa (lỗi thật, có test hồi quy)

- **Theo dõi phiên:** phiên chính đang chờ bạn không còn bị xoá khi subagent chạy công cụ; thông báo lệch đồng hồ ≤ 3 s không bị coi là cũ; `session_start` cập nhật PID khi đổi; `session_end` của PID khác bị bỏ qua; `waitingSince` giữ nguyên khi lặp lại; chờ bạn mà không có PID chỉ cũ sau 6 giờ; phiên xong có lỗi/câu hỏi chưa xem vẫn là "cần bạn" dù subagent còn chạy; phiên từ xa (WSL/SSH) không bị quét PID cục bộ; sự kiện nằm trong spool được xả mỗi 20 s kể cả khi app đã bật.
- **Hiệu năng:** đọc transcript có ngân sách 8 MB mỗi lượt và giải phóng bộ đệm cho phiên đã chết; timeline phiên đang chạy cắt còn 8 mục trong snapshot (chi tiết tải khi mở).
- **Bảng agent (G2):** tìm kiếm, sắp xếp, phím tắt, nhảy tới phiên cần bạn, tạm hoãn, gộp thẻ, trọng tài chọn phiên chờ lâu nhất, nhảy đúng tab Windows Terminal (UIA), sửa lỗi nâng cửa sổ làm ẩn Windows Terminal.
- **Trợ lý (G3):** ngữ cảnh agent đủ và theo độ khẩn, mô hình làm việc tách khỏi "Tự động", giới hạn lượt, hàng đợi, báo lý do bỏ đề xuất, Live không lệch pha, bộ nhớ có kiểm soát (tắt mặc định).
- **Điều khiển máy (G4):** helper không bị giết bởi poll chậm, nhả phím khi dừng, overlay đúng DPI, tiêu điểm lạ = rủi ro cao, duyệt cả lô và đọc lại tiêu điểm sau duyệt, dò kẹt, ngân sách, công cụ mới, nhận diện clipboard riêng tư.
- **Module khác (G5):** lịch (304 dựng lại sự kiện lặp, đồng bộ đầy đủ ≥ 24 giờ, PARTSTAT, khử trùng lặp), nhắc không bị tiêu hao khi Không làm phiền, một bộ dò OTP, tin khẩn không bị che khi toàn màn hình, launcher "Mai"/"nay", giới hạn hoạt động, poll thông báo co giãn.

## Đã chạy thật trên máy này (bản cài vừa build)

- `npm run dist` ra `Agent-Island-Setup-0.1.0.exe` (≈ 106 MB, chưa ký số). Sao lưu `~/.agent-island` sang `~/.agent-island-backup-20261223` trước khi cài.
- Máy chưa có bản cài nào nên cài im lặng mới (không phải cài đè), app chạy, 5 tiến trình ≈ 550 MB working set.
- Bơm sự kiện qua `~/.agent-island/hook.js` đã cài: SessionStart, UserPromptSubmit, Notification (xin quyền Bash) → hook thoát 0, không in gì, 93–115 ms mỗi lần; island hiện thẻ "verify-proj — Claude needs your permission to use Bash — Mở terminal" và bộ đếm "1 chạy, 1 xong" khi có thêm phiên. Mở bảng trợ lý thấy gợi ý "Các agent của tôi đang làm gì?".
- Dọn: gửi SessionEnd cho cả 7 phiên thử.

## Chưa kiểm chứng (nói thẳng)

- Bảng 20 phiên bằng mắt, phím tắt toàn cục, chuông, tạm hoãn, bảng bộ nhớ trợ lý, thẻ mới của trợ lý: chưa thử bằng mắt/máy thật (bấm chuột tự động không ổn định, đã dừng để không chiếm máy bạn).
- Trợ lý trả lời đúng về agent trên bản cài thật: chưa thấy (chỉ có test offline và 6 lượt haiku qua script).
- Điều khiển máy bằng **Codex** chưa từng chạy thật; điều khiển trình duyệt qua CDP chưa làm (tăng bề mặt tấn công).
- `npm run visual`: không kết luận được (24 ảnh nền cài đặt lệch 43–89% do máy; cần chụp lại trên máy chuẩn).
- Duyệt quyền Codex qua app: không khả thi; `codex exec resume` chưa làm.
- Windows Terminal: chưa biết Claude/Codex có đổi tiêu đề tab hay không (ảnh hưởng độ chắc của nhảy tab).

## Phát hiện phụ cần xử lý

1. **App đang ở chế độ an toàn từ 2026-12-19** (`run-state.json`: `safe.reason = crash-loop`, module `power` và `schedule` bị tắt, log ghi nhiều lần "CHẾ ĐỘ AN TOÀN (còn từ lần trước)"). Đây là trạng thái có từ trước đợt này; cần tìm nguyên nhân crash-loop của `power`/`schedule` rồi thoát chế độ an toàn.
2. **Bộ theo dõi clipboard có thể hồi quy trên Electron 45:** `clipboard.has("ExcludeClipboardContentFromMonitorProcessing")` luôn false nên bản copy từ trình quản lý mật khẩu có thể không được bỏ qua (`src/main/clip/watcher.ts`). Chỉ `clipboard get` của điều khiển máy đã vá. Clipboard mặc định tắt nên rủi ro thấp, nhưng nên sửa.
3. Cảnh báo "CPU 100% liên tục — node 23% CPU" xuất hiện trong lúc thử: do các tiến trình node của phiên khác/hook trên máy, không phải bản cài.

## Nợ còn lại (theo ưu tiên)

1. Thoát chế độ an toàn / sửa crash-loop `power`, `schedule` (mục 1 ở trên).
2. Clipboard watcher trên Electron 45.
3. RAM > 150 MB (≈ 360–380 MB private khi 20 phiên).
4. Hook < 50 ms cần cổng nhẹ hơn Node (hiện ≈ 90–130 ms × 2 mỗi lượt công cụ).
5. Chạy Codex điều khiển máy thật một lần; `codex exec resume`; CDP có kiểm soát.
6. Chụp lại ảnh nền `npm run visual` trên máy chuẩn; kiểm chứng bằng mắt các thẻ/bảng mới.
7. B3 (đếm theo dõi/lỗi vào "cần bạn"), A11 (thiếu Stop hiển thị "đang chạy"), A12 (đồng hồ lùi nhỏ).
8. Khoá Ed25519 cập nhật (`UPDATE_PUBLIC_KEY` đang rỗng) và ký số: việc của bạn.
