# Kiểm toán agent, trợ lý, điều khiển máy và module còn lại (2026-12-23)

Nhánh `feat/agent-tro-ly-chuan`. Pha 0 là đọc mã, năm mảng (A theo dõi agent, B thông báo/trọng tài/hiệu năng, C trợ lý, D điều khiển máy, E module còn lại). Mức: S1 mất dữ liệu/an toàn, S2 sai trạng thái/kết quả, S3 trải nghiệm kém, S4 nhỏ. "Đã xác minh" = đọc thấy trong mã; "suy đoán" = chưa chứng minh. Mục có dấu ✅test đã có test đỏ → xanh trong nhánh này.

## Baseline đo thật (cây làm việc sạch, máy đang chạy thêm 5 agent đọc mã)

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` | sạch |
| `npm run gate:core` | 197/207 module có test, 9 chưa test (chỉ kiểu/nhỏ) |
| `npm run scan:secrets` | không có phát hiện chưa được cho phép |
| `npm run test:win` (cả bộ) | 12.391 đạt, 15 đỏ: `providers/claude-live` (9), fuzz `hook-server` (2), fuzz `la-core` (4) |
| chạy riêng `claude-live` | còn 2 đỏ, khác nhau giữa các lần: vượt ngưỡng thời gian (286 ms > 250 ms; timeout). Test nhạy tải, không phải lỗi logic. Cần nới/ổn định (nợ T1) |

## Giả thuyết ban đầu (H1–H6)

| | Kết luận | Bằng chứng ngắn |
|---|---|---|
| H1 tab Agent thiếu công cụ cho 10–20 phiên | ĐÚNG | chỉ có lọc 4 trạng thái, ghim, đổi tên; không có ô tìm, nhóm theo dự án, sắp xếp, mũi tên, thao tác hàng loạt, phím tắt "nhảy tới phiên cần tôi"; không ảo hóa (`BoardView.tsx`, `hotkeys.ts`) |
| H2 "Mở cửa sổ" không phân biệt tab trong cùng cửa sổ | ĐÚNG | `windows.ts` chỉ `EnumWindows`+`SetForegroundWindow`; Windows Terminal một HWND cho mọi tab |
| H3 thông báo dồn dập | ĐÚNG với âm thanh và hộp thư, SAI với popup | cổng chống trùng chuông theo từng phiên (`notices.ts:72`), không có cổng chung; popup gộp thành một thẻ nhưng hỏi-tiếp/lỗi bị nuốt (F3) |
| H4 trạng thái từ hook có thể sai | ĐÚNG | mục A1–A12 dưới đây |
| H5 trợ lý chưa "biết" bạn đang làm gì | ĐÚNG | `agentContext` lấy 12 phiên CŨ NHẤT, thiếu `waiting*/followUp/failure` (C-A1/A2) |
| H6 điều khiển máy thiếu đường rẻ, trần chặt, thiếu vòng kiểm chứng | ĐÚNG | không có DOM/CDP, UIA chỉ đọc, trần 60 bước/40 ảnh/30 phút, bộ đếm cộng dồn, kill không tóm tắt |

## A. Theo dõi agent (đã xác minh trong mã)

| # | Mức | Vấn đề | Trạng thái |
|---|---|---|---|
| A1 | S2 | công cụ subagent xóa "chờ" của agent chính (`reducer.ts` `otherWaiting`) | ✅test, đã sửa |
| A2 | S2 | `ts` là giờ KHỞI ĐỘNG hook; Notification trễ bị coi "cũ" và không thành waiting | gói 1 |
| A3 | S2 | "Ẩn phiên" vĩnh viễn, phiên ẩn xin quyền thì không hiện ở đâu | ✅test, đã sửa (xin quyền thì tự hiện lại) |
| A4 | S2 | còn agent phụ nền thì câu hỏi/lỗi cuối lượt bị giấu sau "đợi N agent phụ" | ✅test, đã sửa |
| A5 | S2 | spool chỉ đọc lúc khởi động; hook timeout 500 ms khi main bận thì sự kiện nằm spool tới lần mở sau | gói 1 |
| A6 | S2 | PID tái dùng: chỉ `process.kill(pid,0)` nên phiên chết không bao giờ `ended` | gói 1 |
| A7 | S2 | phiên từ WSL/SSH/container mang PID máy khác nhưng sweep kiểm cục bộ → `ended` trong ≤20 s | gói 1 |
| A8 | S2 | Codex không PID: chờ duyệt >20 phút bị `stale` rồi kết thúc, mất "Cần bạn" | gói 1 |
| A9 | S2/S3 | `SessionStart` của `--resume` tới trước `SessionEnd` cũ → phiên `ended` dù đang sống | gói 1 |
| A10 | S2? | PID = `CLAUDE_PID` hoặc `ppid`; nếu hook chạy qua shell trung gian thì `ppid` chết ngay (chưa rõ, cần đo trên máy thật) | gói 1 (đo) |
| A11 | S2/S3 | mất `Stop` thì phiên "Đang chạy" mãi (chỉ có banner sau 20 phút) | gói 1 |
| A12 | S3 | đồng hồ lùi (NTP) làm sự kiện mới bị coi "cũ" | gói 1 |
| A13 | S3 | `session:focus` đánh dấu "đã xem" dù có thể đưa sai tab → giấu câu hỏi chưa thấy | gói 2 |
| A14 | S3 | "Mở cửa sổ" chỉ đúng cửa sổ, tab thì ngẫu nhiên (Windows Terminal, VS Code, app Claude) | gói 2 |
| A15 | S3 | `TranscriptReader.cursors` không giải phóng; `enrich` đọc transcript đồng bộ trên main (có thể chặn → hook timeout → A5); `flush` ghi cả kho mỗi 5 s | gói 6 |
| A16 | S3 | mỗi sự kiện dựng `views()` tới 3 lần; snapshot đẩy cả 60 mục timeline cho mọi phiên đang chạy, không delta, renderer vẽ hết, không ảo hóa | gói 6 |
| A17 | S3 | chuông chống trùng theo phiên, không có cổng chung: 20 phiên xong = 20 tiếng | gói 2 |
| A18 | S4 | `seenAt` chỉ trong RAM; `waitingSince` bị ghi đè mỗi Notification; `#2` đổi khi phiên đầu đóng | gói 1 |

## B. Thông báo, trọng tài, hiệu năng

| # | Mức | Vấn đề |
|---|---|---|
| B1 | S2 | "ẩn khi toàn màn hình" ẩn luôn thẻ xin quyền mức 4 (`index.ts:258`, `smart.ts:99`); `island-state.ts` (có luật "không ẩn việc khẩn") không được nối |
| B2 | S3 | nhắc lại hộp thư bị đốt trong DND/họp (`inbox/service.ts:352`), lời nhắc mức 3 chỉ là chữ 12 giây |
| B3 | S3 | "hỏi tiếp"/lỗi (mức 2) dễ mất: bị `wait:` mức 4, peek, toast đè; không có tóm tắt "tin lỡ" sau DND; `needs-you` không tính hỏi-tiếp và lỗi |
| B4 | S3 | primary chọn theo `lastEventAt` mới nhất, bảng Agent xếp theo chờ lâu nhất: thẻ nhảy qua lại |
| B5 | S3 | `ModuleHost.activities` không hết hạn; `ModuleHost.sync` không tuần tự → có thể sinh tiến trình mồ côi (đã ghi trong `perf-debt.md`) |
| B6 | S3 | hook Node ≈ 90–130 ms, 2 lần mỗi lần gọi công cụ (Pre+Post); tối ưu mã chỉ giảm ~3 ms → cần cổng nhẹ hơn mới đạt <50 ms |
| B7 | S3 | ngân sách chưa đo ở 20 phiên (soak mặc định 6 phiên); `docs/soak-result.json` cũ (520 KB/22 phiên, CPU 62–74%) |
| B8 | S4 | phiên mới có sự kiện đầu là "waiting" không phát chuông; cổng 8 s nuốt lần chờ thứ hai thật; hồ sơ Ngủ/Trình chiếu vẫn bung thẻ quyền |

## C. Trợ lý

| # | Mức | Vấn đề |
|---|---|---|
| C-A1 | S2 | `agentContext`: `slice(0,12)` lấy 12 phiên CŨ NHẤT, gồm cả phiên `ended` 24 giờ → phiên mới nhất đang chờ bị cắt, trợ lý trả "không có phiên nào cần bạn" |
| C-A2 | S2 | thiếu `waitingReason/waitingSince/followUp/failure/lastEventAt/id/cwd`; không dùng logic phân loại sẵn có của `agent-board.ts` |
| C-B1 | S2 | chạm trần 60 bước/30 phút = kill và chỉ báo lý do dừng, mất kết quả dở; trần cộng dồn qua các lượt nối tiếp |
| C-B3 | S2 | nhiều khối `work`/`computer` trong một tin chạy song song, `AgentService.start` gán `this.run` sau `await` → nhiều CLI, thẻ quyền bị nuốt, nút Dừng không chạm tới (đọc mã; chưa chạy) |
| C-B6 | S2 | chat `work` bỏ qua công tắc `enabled`; với `autoAct` mặc định bật, một khối `work` do mô hình phát chạy ngay; `WebFetch/WebSearch` thuộc `AUTO_TOOLS`; ghi chú `h-agent.md` ("không có đường mã nào tự bật") đã lỗi thời |
| C-C1 | S2 | Codex không nhớ giữa các lượt, nhưng lời nhắc khẳng định "agent còn nhớ việc vừa làm" |
| C-C2 | S2 | Codex `workspace-write`+`approval never`: ghi ngoài cwd/gọi mạng bị chặn, lời nhắc lại hứa làm được |
| C-D1 | S2 | không có trí nhớ bền giữa các cuộc trò chuyện |
| C-F1 | S2 | chọn model tự động đẩy việc `work` câu ngắn xuống Haiku (+ `--effort high`); độ dài câu là đại diện kém cho độ khó |
| C-E4 | S3 | `validateAction` loại thẻ im lặng (task bắt đầu bằng "-", tên dự án có `( + & #`, đề xuất thứ 4 trở đi) |
| C-H1 | S3 | tiến trình Live lệch sau ~13 lượt (`synced = p.n === len-1`, `len` bị chặn 25) → dựng lại toàn bộ mỗi lượt |
| C-E1/E5 | S3 | lịch sử cắt cứng 24×6000 ký tự giữ đầu bỏ đuôi, `clean()` gộp xuống dòng làm mất cấu trúc `task` |
| C-G1/G2 | S3/S4 | Claude+web: lời dẫn dính liền; lỗi giữa chừng ghi đè chữ đã stream |
| C-E6 | S4 | `voiceConfirmable` coi `work` là loại an toàn (một tiếng "ok" yếu đủ duyệt khi `autoAct` tắt) |

## D. Điều khiển máy

| # | Mức | Vấn đề |
|---|---|---|
| D-F1 | S2 | `poll` 150 ms gọi `state` timeout 3 s sau lệnh dài (`hold_key`, quét UIA 3,5 s, `warm` ~2 s) → `stop("helper-died")` oan |
| D-F2 | S2 | dừng giữa `hold_key` có thể kẹt Ctrl/Shift: `ReleaseAll` chỉ nhả chuột, bị `kill` ngay |
| D-F3 | S2 | duyệt lô ở `ask-medium`: thẻ cắt 220/200 ký tự, `type` hiện 60 ký tự; sau khi duyệt mọi bước medium chạy thẳng (blanket) |
| D-F4 | S2 | overlay "né" nhầm đơn vị (pixel vật lý so với DIP) ở DPI ≠ 100% → nhấp rơi vào overlay |
| D-F5 | S2 | `focusInfo` lỗi/timeout trả `null` = coi như không có ô mật khẩu/UAC/shell; nên coi gõ/phím là `high` |
| D-F6 | S2 | limiter 60/phút trả `rate-limited` ngay trong lô, trong khi lời nhắc bảo "STOP"; harness đặt 120/phút che lỗi |
| D-F7 | S2/S3 | `propose()` luôn `ask-medium`, hết 60 s từ chối (không dùng `approvalSec`); không có mức duyệt theo ứng dụng |
| D-F8 | S3 | stuck-detector không bắt chuỗi A,B,A,B; chữ ký phụ thuộc tọa độ chính xác; hành động `stuck` bị từ chối sau khi đã tốn suất |
| D-F9 | S3 | trần 60/40/30 chặt cho việc thật; `computer` 200/150 nên hai đường không nhất quán; kill không tóm tắt |
| D-G | S3 | ghost approval card: CLI/MCP chết nhưng thẻ còn tối đa 60 s, bấm Allow vẫn chạy; MCP bỏ qua `notifications/cancelled` |
| D-T | S2 | thiếu công cụ: DOM/CDP trình duyệt, UIA có hành động (`invoke/set_value`), đọc nội dung, clipboard, `wait_for`, phạm vi theo ứng dụng |
| D-P | S3 | lời nhắc thiếu tiêu chí thành công, kế hoạch/mốc, quy trình khôi phục (Escape, Ctrl+Z), ngân sách còn lại; Codex `effort=low`; timeout MCP Codex 60 s trùng 60 s của thẻ duyệt (suy đoán) |
| D-B | — | benchmark chỉ 8 tác vụ HTML giả, chạy theo kịch bản không có mô hình; cần ≥20 tác vụ thật + an toàn |

## E. Module còn lại (top theo giá trị/công sức)

| # | Mức | Vấn đề |
|---|---|---|
| E-C1 | S2 | iCal 304 giữ `items` cũ: sau ~14 ngày sự kiện lặp biến mất, mất nhắc họp |
| E-C2 | S2 | Graph/Google đồng bộ delta không full resync, cửa sổ −7/+14 ngày đóng băng |
| E-C3/C4 | S3 | iCal không đọc `PARTSTAT` (sự kiện đã từ chối vẫn nhắc); không dedupe chéo lịch theo `(uid,start)` |
| E-I1 | S3 | nhắc hộp thư lặp lại sau khi đã Join/Dismiss |
| E-I2 | S3 | `classifySensitivity` quá rộng (`statement|balance|test results|diagnosis`) xóa nội dung thông báo CI/agent |
| E-I3 | S3 | hai bộ dò OTP (`notif-rules` lỏng vs `otp-detect` chặt) → "Chép mã" có thể chép nhầm số |
| E-L1 | S3 | launcher coi "Mai", "nay" là ngày |
| E-U1 | S2 chặn phát hành | `UPDATE_PUBLIC_KEY=""`: chỉ SHA-256 từ cùng gốc; cần khóa + ký mã (việc của người dùng) |
| E-A1/Q1 | — | đề xuất thu gọn: Live Activity tích hợp CI/Jira/Linear/HA/OBS; điều khiển nhanh Wi-Fi/Bluetooth/máy bay |

## Điểm chưa kiểm chứng (đưa vào tiêu chí kiểm chứng thật)

`ppid` của hook trên Windows (A10); timeout MCP mặc định của Codex; cây UIA Chromium lần đầu; đa DPI hỗn hợp; hành vi syncToken Google; kích thước snapshot thật ở 20 phiên; ẩn đảo khi VS Code toàn màn hình.
