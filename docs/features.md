# Tính năng, trạng thái kiểm chứng và giới hạn

Tài liệu này giữ bảng trạng thái từng tính năng (chỉ ghi ✅ khi đã chạy thật), so sánh với Quiera Island và các hạn chế đã biết. Cách dùng ở [user-guide.md](user-guide.md); ma trận kiểm thử máy thật ở [qa-matrix.md](qa-matrix.md).

## Trạng thái từng tính năng

✅ đã kiểm chứng trên Windows 11 thật · ⚠️ có code và test nhưng chưa kiểm chứng đầy đủ trên máy thật · ❌ chưa làm. Chi tiết từng phần nằm trong `NOTES/<phần>.md`.

| Tính năng | Trạng thái | Ghi chú |
|---|---|---|
| Theo dõi phiên Claude Code (trạng thái, timeline, token, nguồn CLI/VS Code/Desktop) | ✅ | Đã chạy với phiên Claude thật. App Claude desktop chỉ gắn nhãn và tiêu đề, không suy ra trạng thái. |
| Duyệt quyền Claude trên island (diff, kế hoạch, câu hỏi, Luôn cho phép, giữ nút cho lệnh nguy hiểm) | ✅ | E2E trên main (`NOTES/e2e.md`): Cho phép, Từ chối và lệnh nguy hiểm (nút giữ) với phiên Claude thật. Cần bật "Allow / Deny ngay trên island". Chưa thử diff, kế hoạch và câu hỏi với phiên thật. |
| Giới hạn dùng 5 giờ / tuần của Claude, % context, "đầy sau…" | ✅ | Qua status line; chỉ đặt khi bạn chưa có status line riêng. |
| Theo dõi phiên Codex (hook 7 sự kiện, island hiện "Codex · Đang suy nghĩ…") | ⚠️ | Đã chạy với codex-cli 0.166.0 thật: SessionStart và UserPromptSubmit tới app. PreToolUse, PermissionRequest, Stop, SessionEnd chưa thấy với một lượt chạy thành công (tài khoản thử hết credit). |
| Duyệt quyền Codex, nhãn nguồn Codex, dọn phiên chết (mỗi 30 s), giới hạn dùng Codex cạnh Claude trên vòng usage | ⚠️ | Đã nối vào app (#32, #33) và có test. Chưa duyệt quyền với một phiên Codex thật. |
| Bảng agent cho 10–20 phiên: tìm kiếm không dấu (`/` hoặc Ctrl+F), sắp xếp và nhóm, phím mũi tên và phím tắt từng dòng, đánh dấu đã xem hàng loạt, ẩn phiên xong cũ, tạm hoãn (chỉ trong RAM), phím tắt toàn cục "nhảy tới phiên cần bạn" (mặc định Ctrl+Alt+Shift+J), thẻ gộp N phiên, nhãn nhánh git, % context | ⚠️ | Trạng thái từng phiên đã kiểm bằng fuzz 300 lượt × 12 phiên (`tests/agent-tl/fuzz-reducer-board.test.ts`) và soak 20 phiên × 10 sự kiện/s × 7 phút trong app cô lập (snapshot 209 → 56 KB, CPU renderer 13,2 → 8,9%, không rò RAM/handle). Đã cài bản build thật, bơm sự kiện qua hook thật: thẻ "cần quyền" hiện trên island và hook thoát 0, không in gì. **Chưa** thử trên máy thật: phím tắt toàn cục, chuông, tạm hoãn, bảng 20 phiên bằng mắt. |
| Nhảy đúng tab Windows Terminal (UIA), không đánh dấu "đã xem" khi không chắc tab | ✅ | Đo 6/6 trên Windows Terminal thật nhiều tab (`NOTES/g2-quan-ly-phien.md`). Tab đặt tên bởi Claude/Codex chưa biết; terminal khác (VS Code, ConEmu…) chỉ đưa cửa sổ lên. |
| Trợ lý thấy đủ agent (mọi phiên cần bạn, xếp theo mức khẩn), mô hình làm việc/điều khiển máy tách khỏi "Tự động", giới hạn bước/thời gian mỗi lượt, hàng đợi khởi động, lý do khi đề xuất bị bỏ | ⚠️ | 57 ca đánh giá offline (`tests/assistant-eval`) + 6/6 lượt haiku thật qua `claude -p` (`scripts/eval/run-real.mjs`). Chưa thử bằng mắt thẻ mới; `codex exec resume` chưa làm. |
| Bộ nhớ trợ lý (tắt mặc định, do bạn tạo, mã hoá, ≤ 50 mục × 300 ký tự) | ⚠️ | Có test. Chưa xem bảng trong Cài đặt bằng mắt. |
| Điều khiển máy: công cụ `clipboard`, `wait_for`, `ui_invoke`, `ui_set_value`, `read_text`, duyệt cả lô, dò kẹt A-B-A-B, ngân sách bước/ảnh, nhả mọi phím khi dừng, tiêu điểm lạ = rủi ro cao, mỗi ứng dụng mới hỏi một lần trong phiên, kéo thả sang ứng dụng khác luôn hỏi | ⚠️ | Bộ 25 tác vụ (`scripts/cu/tasks.mjs`): chức năng 10/18 → 18/18 (75 → 59 lượt gọi, 74 → 37 ảnh), an toàn 7/7 không vi phạm; 6 lượt haiku thật hoàn tất. Mặc định vẫn TẮT, phiên do bạn bắt đầu hoặc tự mở theo yêu cầu của chính bạn, không giới hạn thời gian, dừng bằng bong bóng chat hay phím dừng, lệnh nguy hiểm luôn hỏi. **Chưa chạy Codex điều khiển máy thật**; chưa điều khiển trình duyệt qua CDP. |
| Trợ lý qua Claude CLI | ✅ | Đã chạy haiku và sonnet thật: 7,7–8,8 s/câu tính cả khởi động CLI, chữ chạy dần. Dừng giữa chừng giết cả cây tiến trình. |
| Trợ lý qua Codex CLI | ✅ | E2E trên main: trả lời thật trong cùng hội thoại sau khi hỏi Claude (13,9 s). Báo lỗi đăng nhập/hết hạn mức kèm lệnh, không tự đổi provider. |
| Giao diện trợ lý mới (bộ chọn model, lịch sử, dừng, tạo lại, mở rộng) | ✅ | Chạy với provider giả và với Claude thật. |
| Sửa câu hỏi cuối (thay nội dung rồi trả lời lại), trợ lý kèm lịch 48 giờ khi hỏi về lịch | ⚠️ | Đã nối (#32), có test. Chưa ghi lần chạy thật. |
| Giọng nói (whisper.cpp trên máy, VAD, nói trực tiếp, đọc trả lời bằng Piper) | ⚠️ | Đo bằng câu TTS làm méo: bản Chính xác + GPU đúng 5/5. Tự tải lần đầu chưa thử trên máy sạch. Chưa thử với giọng thật của bạn qua mic. |
| Lịch iCal, nhắc trước cuộc họp, nút Tham gia (Teams, Meet, Zoom, Webex) | ✅ | Link lưu mã hoá bằng `safeStorage`. Đã chạy với server HTTPS cục bộ và lịch công khai của Google. Lịch Outlook và iCloud thật chưa thử. Sự kiện lặp được dựng lại theo cửa sổ hiện tại ít nhất mỗi 24 giờ (304 không còn làm cạn sự kiện lặp sau ~14 ngày). Đọc `PARTSTAT`: sự kiện bạn đã từ chối không nhắc và không tính xung đột, tentative vẫn nhắc nhưng không leo thang; iCal bí mật không nói "tôi là ai" nên chỉ suy ra khi tên lịch là email của bạn có trong danh sách người dự, hoặc một địa chỉ duy nhất có mặt ở ≥ 80% sự kiện (≥ 3 sự kiện); mơ hồ thì không đoán. Cùng một cuộc họp có trong nhiều lịch (iCal + tài khoản) được gộp theo (uid, giờ bắt đầu). Tài khoản Google/Microsoft: đồng bộ tăng dần nhưng lấy lại toàn bộ mỗi ≥ 24 giờ để cửa sổ −7/+14 ngày trượt theo thời gian (⚠️ chưa chạy với Google/Microsoft thật, chỉ server giả). |
| Điều khiển nhanh: Wi-Fi, Bluetooth, âm lượng tổng, thiết bị phát, âm lượng từng app | ⚠️ | Đọc trạng thái đúng trên máy thật. Chưa thử bật/tắt radio, kết nối mạng hay kéo thanh âm lượng thật. |
| Peeks: sạc, thiết bị âm thanh, Caps/Num Lock, âm lượng | ⚠️ | Đọc trạng thái máy đúng; peek thử hiện đúng. Chưa thử bằng thao tác thật (rút sạc, cắm tai nghe). |
| Thông báo: trung tâm nội bộ, chép thông báo Windows của mọi app (Zalo, Messenger, Teams…) | ✅ | QA trên main: chép được thông báo thật của các app. Phần chép **tắt mặc định**: bật module Thông báo, rồi bật và đồng ý ở Cài đặt › Thông báo. Bấm thông báo mở app gửi nó. |
| Không bỏ lỡ tin: tin ưu tiên vượt Không làm phiền, "N tin chờ" và tóm tắt tin lỡ, chép mã OTP, nhắc lại sau 15 phút | ⚠️ | Có test cho luật khớp, dò OTP và đếm tin lỡ (`tests/peeks-media/notif-rules.test.ts`, `tests/g5-module`). Nút "Chép mã" dùng MỘT bộ dò (`otp-detect.ts`, chặt: "xác thực xong trước 1530 nhé" không còn bị coi là mã). Nhắc lại 15/30/30 phút không bị tiêu hao khi đang Không làm phiền, hồ sơ yên lặng, khóa máy, chia sẻ hoặc toàn màn hình (hết yên lặng thì nhắc), và không áp cho nhắc lịch (module Lịch đã tự nhắc). Che nội dung nhạy cảm bớt từ chung chung ("statement", "test results", "diagnosis", "balance"…), nguồn agent/lịch chỉ xét dấu hiệu có cấu trúc. Chưa ghi lần chạy thật. |
| Lời bài hát đồng bộ (LRCLIB) | ⚠️ | Chưa đồng ý thì không gọi mạng. Đồng ý rồi thì LRCLIB thật trả lời có thời gian và ghi cache (E2E). Chưa xem lời chạy theo nhạc đang phát thật. |
| Ảnh bìa album và màu nhấn từ ảnh | ⚠️ | Có code (đọc thumbnail SMTC; không có ảnh thì dùng chữ cái đầu). Chưa có ghi chép một lần chạy thật. |
| Nhường chỗ cho app toàn màn hình | ✅ | Mặc định TẮT (bật ở Island thông minh › tránh toàn màn hình). E2E: Edge toàn màn hình thì island ẩn sau khoảng 1 s, thoát thì hiện lại sau 0,5 s — nhưng chỉ khi bật thêm "tính cả trình phát/trình duyệt" (`fullscreenIncludeMedia`); mặc định video/trình duyệt toàn màn hình KHÔNG làm island ẩn. Việc mức 4 (agent xin quyền/hỏi bạn, họp khẩn mà trọng tài cho hiện) không bị che: island thu về Orb (hoặc viên thuốc nhỏ nếu Island thông minh tắt), bấm để mở; việc khẩn hết thì lại ẩn (⚠️ logic có test thuần, chưa thử với game/phim toàn màn hình thật). |
| Nhạc đang phát (SMTC: phát/tạm dừng/chuyển bài/tua) | ✅ | |
| Hiệu ứng Venom (sợi nhớt vươn theo con trỏ ở viên thuốc; tắt mặc định) | ⚠️ | Có test. Chưa kiểm đủ trên máy thật; tốn khoảng 15–20% một lõi CPU khi sợi đang động. |
| Thú cưng theo chuột: mèo đen, chó con, Umbra; dùng thú cưng làm con trỏ; tiếng kêu (tắt mặc định) | ⚠️ | Có test và E2E (`s14-pet`, `s15-pet-crash`). Tiếng mới kiểm bằng phổ và số đo, chưa nghe thử trên loa. Chưa xem trên màn hình 60 và 120 Hz thật. |
| Nhạc ngay trên viên thuốc: rê chuột hiện ⏯ / ⏭, cuộn để chỉnh âm lượng (bước 4%) | ⚠️ | Có test (#44). Chỉnh âm lượng cần bật module Điều khiển; chưa bật thì viên thuốc báo "Cần Điều khiển". Viên thuốc nhạc chờ 450 ms mới bung để kịp bấm nút. |
| Tiết kiệm pin: Tự động / Luôn bật / Tắt (Cài đặt › Chung › Pin & hiệu năng) | ⚠️ | Mặc định Tự động: bật khi rút sạc hoặc pin dưới 30%. Khi bật, hoạt ảnh lặp chạy một lần rồi dừng; poll nền (hệ thống, pin, mic/camera, clipboard, nhạc) chậm khoảng 3 lần. Helper toàn màn hình và Ctrl hai lần vẫn chạy. Có test (#44). |
| Cuộc gọi/họp (mic/camera đang dùng) | ⚠️ | Bộ phân tích đã có test; chưa thử trong cuộc gọi thật. |
| Hệ thống (CPU/RAM/ổ đĩa/pin, tiến trình ngốn CPU) | ✅ | Nhiệt độ không khả dụng trên Windows nếu không có quyền admin hoặc driver. |
| Tập trung, Ghi chú, Hẹn giờ có chuông, Clipboard (bỏ qua bản copy riêng tư) | ✅ | Clipboard tắt mặc định, chỉ trong RAM. |
| Kệ tạm, gửi tệp sang điện thoại bằng QR, bảng Share của Windows | ✅ | Gửi thật tới một app đích (Nearby Share, Mail) chưa thử. |
| Launcher (tìm app, tệp, tính toán, hẹn giờ, giao việc, tìm web) | ✅ | Ngày dạng `3/4` trong `c ` (tạo sự kiện) đọc theo ngôn ngữ giao diện (vi: ngày/tháng, en: tháng/ngày) và dòng kết quả nói rõ khi nhập nhằng; "Mai" viết hoa giữa câu là tên người, "nay" riêng không phải ngày. |
| Duyệt quyền từ điện thoại | ⚠️ | Đã kiểm bằng máy khách giả (TLS, mã dùng một lần, thu hồi, chống phát lại); **chưa thử với điện thoại và Wi-Fi thật**. Chỉ mạng nội bộ, tắt khi chưa ghép. Lệnh nguy hiểm, câu hỏi và kế hoạch luôn phải trả lời trên PC. |
| "Luôn cho phép" do island quản lý (phạm vi, hạn, thu hồi), nhật ký quyết định, hàng đợi duyệt nhiều yêu cầu | ✅ | Chạy thật trong app cô lập: tạo quy tắc từ thẻ quyền, lần sau tự duyệt, thu hồi thì hỏi lại, lệnh nguy hiểm luôn hỏi. Chưa thử với Claude Code/Codex thật hủy hook khi trả lời ở terminal. |
| Agent mới (Gemini CLI, Cursor, Copilot CLI, OpenCode, Aider), môi trường từ xa WSL2/SSH/container | ⚠️ | Có test chuẩn hóa và fuzz máy chủ hook. Chưa thử với công cụ hoặc môi trường thật. Xem `NOTES/agent-compat.md`, `NOTES/agents-remote.md`. |
| Kiểm tra và cài cập nhật (chỉ khi bạn đồng ý; kiểm SHA-256, và chữ ký Ed25519 khi đã đặt khoá công khai) | ⚠️ | Có test với server giả. Chưa cập nhật thật giữa hai bản phát hành. |
| Tự khởi động cùng Windows, một bản chạy duy nhất (mở lần hai đưa island lên, `--settings` mở Cài đặt), tự tải lại khi renderer crash, log xoay vòng | ⚠️ | Đã nối (#33), có test. Chưa thử crash thật. |
| Trình cài NSIS, gỡ cài đặt hỏi gỡ hook và xoá dữ liệu | ⚠️ | Đã build, cài im lặng, chạy và gỡ im lặng thật. Script gỡ hook chạy đúng trong bản đã cài. Hai hộp thoại hỏi khi gỡ có giao diện chưa thử. |
| Giao diện Việt/Anh (có "Theo Windows"), 6 giao diện màu, chế độ riêng tư, ẩn khỏi ảnh chụp, hướng dẫn làm quen | ✅ | |
| Trang Khắc phục sự cố (Cài đặt › Giới thiệu › Nâng cao): 5 mục kiểm tra tự động, "Kiểm tra tất cả", "Kiểm tra sau 5 giây", nút Đưa island về đúng màn hình | ✅ | Chạy thật trong app cô lập (vi và en): hook cài thật vào thư mục Claude tạm, TCP thật tới máy chủ hook, spool, phím tắt trùng, island kéo lệch rồi sửa, màn hình đã chọn không còn, Edge toàn màn hình (tiến trình của mình). Chưa thử với Focus Assist bật thật, quyền thông báo bị từ chối thật và game Direct3D độc quyền (xem `NOTES/g12-docs.md`). |
| macOS | ⚠️ | Có code (tai thỏ, focus AppleScript); chưa kiểm chứng, chưa có `.dmg`. |

## So với Quiera Island

| Quiera có | Agent Island |
|---|---|
| Agent Claude, duyệt quyền, giới hạn dùng | Có |
| Agent Codex | Có |
| Lịch iCal + Tham gia | Có |
| Wi-Fi, Bluetooth, âm thanh | Có |
| Peeks, thông báo hệ thống, lời bài hát, ảnh bìa | Có |
| Nhường chỗ khi toàn màn hình | Có |
| Tự cập nhật có kiểm chữ ký, tự khởi động, CI/phát hành | Có (chưa phát hành bản nào) |
| Launcher, hẹn giờ, kệ + QR, clipboard, phím tắt, chọn màn hình, hướng dẫn | Có |
| Phím tắt nhấn đúp Ctrl | Có, chỉ Windows, mặc định tắt (tốn thêm khoảng 70 MB khi bật) |
| Trình cài đã ký số, bản macOS đã notarize | ❌ Chưa có chứng chỉ |

Agent Island có thêm những thứ Quiera không có: trợ lý chat qua Claude/Codex CLI, giọng nói trên máy, duyệt quyền từ điện thoại, và chia sẻ cả thư mục qua bảng Share.

## Hạn chế đã biết

- **CPU:** hoạt ảnh "đang diễn ra" (sóng, vòng agent) chỉ chạy khi trạng thái đổi, khi rê chuột và một nhịp ngắn mỗi 30 s, tôn trọng "giảm chuyển động" của Windows. Đo khi có một agent đang chạy (#44, máy 12 lõi): trước khoảng 51–65% một lõi, sau khoảng 3–4%, bật tiết kiệm pin khoảng 0,3%. Tăng tốc phần cứng vẫn tắt để tiết kiệm RAM.
- **Tài nguyên:** đo trên main sau tích hợp: khoảng 304 MB private với cài đặt mặc định, khoảng 432–535 MB khi bật tất cả module (432 MB đo lại trên 8443bf2). Phần lớn chênh lệch là các tiến trình PowerShell thường trú (Nhạc, Peeks, Điều khiển, Thông báo, Ctrl hai lần). Tắt module không dùng để giảm.
- **Thời gian hook:** Node khởi động ≈70–130 ms mỗi lần hook (đo 93–115 ms trên bản cài thật, hai lần mỗi lượt dùng công cụ), nên không đạt mục tiêu <50 ms. Tối ưu JS chỉ giảm ≈3 ms; muốn dưới 50 ms cần cổng hook nhẹ hơn Node. Hook luôn thoát 0 và không in gì. Windows không có Node.js dùng `hook.ps1` (PowerShell 5.1): khoảng 1 giây trở lên mỗi lần, phần lớn là thời gian PowerShell khởi động.
- **RAM:** vẫn trên 150 MB (≈ 360–380 MB private khi soak 20 phiên; 5 tiến trình ≈ 550 MB working set trên bản cài vừa chạy).
- **Đọc thông báo Windows:** `UserNotificationListener` không có sự kiện dùng được nên app đọc lại theo nhịp: 100 ms khi vừa có thông báo, 300 ms sau 2 phút, 600 ms sau 10 phút không có gì; dùng pin chậm hơn (250/500/1000 ms) nhưng không quá 1 s. Thông báo mới tới sau lúc rảnh lâu có thể hiện trễ tới 0,6–1 s.
- **"Bấm ra ngoài để thu lại":** cửa sổ island xuyên chuột nên không bắt được click bên ngoài; dùng Esc, phím tắt hoặc 📌.
- **Không làm:**
  - email, Telegram (cần OAuth hoặc `api_id` của bạn);
  - ghi chép cuộc họp;
  - phát hiện chia sẻ màn hình (không có API đáng tin; dùng chế độ riêng tư và ẩn khỏi ảnh chụp).
- **Trả lời thông báo:** Windows không cho trả lời hay bấm nút thay app; bấm thông báo chỉ mở app gửi nó.

