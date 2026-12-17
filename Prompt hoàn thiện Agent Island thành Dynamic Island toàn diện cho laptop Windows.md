# Prompt hoàn thiện Agent Island thành Dynamic Island toàn diện cho laptop Windows

Dec 17, 2026 · @Tuyen Nguyen

Tài liệu này gồm một bản đánh giá dự án Agent Island và một prompt hoàn chỉnh để bạn giao cho AI lập trình của mình; phần prompt bắt đầu từ mục 2.

## 1. Đánh giá nhanh dự án hiện tại

Agent Island đã vững ở lõi giám sát agent, duyệt quyền và an toàn, nhưng chưa đạt mục tiêu “Dynamic Island đa năng cho laptop” ở bốn điểm: không bỏ lỡ tin nhắn, hiệu năng và độ mượt trên laptop, hồ sơ ngữ cảnh tự động, và giao diện gọn như iPhone. Phần dưới đây dựa trên tệp mô tả dự án bạn gửi, chưa đọc mã nguồn, nên mỗi mục “cần xác minh” là việc AI phải kiểm tra trong mã trước khi sửa.

### 1.1 Khoảng trống theo khu vực

| Khu vực | Hiện trạng | Thiếu hoặc rủi ro | Gói |
| --- | --- | --- | --- |
| Kết xuất và độ mượt | Tắt GPU (`disableHardwareAcceleration`); cửa sổ trong suốt 560×500 vẽ bằng phần mềm; hoạt ảnh lặp chạy từng đợt ngắn | Khó đạt độ mượt kiểu iPhone, nhất là màn 120 đến 144 Hz và 4K. Cửa sổ lớn luôn phủ vùng trên màn hình | 1, 7 |
| Hit-test chuột | Interval 120 ms kiểm con trỏ, kết hợp `setIgnoreMouseEvents` | Độ trễ hover tới 120 ms, tốn CPU nền, đã từng phải sửa lỗi “island kẹt ở trạng thái bung” | 1 |
| Tiến trình nền | PowerShell hoặc C# thường trú đọc mỗi 150 ms (Peeks), 1,5 s (thông báo), worker PowerShell (Controls), key-tap tốn thêm khoảng 70 MB | Hao pin laptop. Mỗi PowerShell tốn RAM và thời gian khởi động; dùng polling thay vì sự kiện | 1 |
| Tin nhắn và thông báo | Chép thông báo Windows (mặc định tắt), chỉ lưu trong RAM, đọc lại 1,5 s | Chỉ thấy tin khi ứng dụng đẩy toast. Không có hộp thư bền vững, mất tin khi khởi động lại. Không có kết nối riêng cho Gmail, Outlook, Telegram, Google Chat. Không có chỉ báo “việc chép thông báo đang hỏng”, nên người dùng có thể tưởng mình đang an toàn trong khi thực tế đang bỏ lỡ | 2 |
| Lịch | Lịch iCal qua link bí mật (Google, Outlook, iCloud) | iCal của Google cập nhật chậm. Chưa dùng API chính thức, chưa rõ xử lý VALARM, xung đột lịch, giờ làm việc, nhắc leo thang | 3 |
| Không làm phiền | Có dnd, thủ công, họp, tập trung; chỉ cho qua mức 4 và breakThrough | Chưa có hồ sơ tự động theo ngữ cảnh (phim, game, trình chiếu, ngủ). Chưa có bản tóm tắt khi quay lại. Chưa giải thích “vì sao tin này bị chặn” | 4 |
| Giải trí và game | Media SMTC, lyrics LRCLIB, fullscreen-watch ẩn island | Không có chế độ phim hay game riêng, không có HUD, không nhận biết chia sẻ màn hình. “Ẩn” đồng nghĩa với nguy cơ lỡ việc khẩn | 5 |
| Agent | Claude Code, Codex, hook, duyệt quyền | Chưa có Gemini CLI, Cursor, Copilot CLI. Chưa nói tới WSL2 và SSH. “Luôn cho phép” chưa có phạm vi theo project và hạn. Chưa có nhật ký quyết định. Codex mới thấy 2 trên 7 sự kiện hook | 6 |
| Giao diện | Nhiều tab dock: assistant, agents, timer, notes, clip, shelf, system, media, controls, calendar, peeks, notifications, mirror | Dễ rối. Dùng emoji (⏯ ⏭ ⚠) làm icon. Chưa có hệ thống thiết kế thống nhất cho icon, khoảng cách, chuyển động | 7 |
| Mở rộng | Module nội bộ, CLI `simulate` | Chưa có cách cho bên ngoài (CI, Home Assistant, script) đẩy activity vào island | 9 |
| Bảo mật | `UPDATE_PUBLIC_KEY` trống; bản chưa ký số; duyệt từ điện thoại qua mạng nội bộ | Cập nhật chỉ kiểm SHA-256 nên chưa chống được kẻ tấn công thay cả file lẫn mã băm. SmartScreen cảnh báo. Liên kết điện thoại cần ghép đôi, danh sách thiết bị và thu hồi | 10 |
| Kiểm thử | Khoảng 28 file test, lõi thuần test kỹ | Nhiều mục ⚠ chưa thử trên máy thật (cuộc gọi, giọng nói, peeks, cập nhật, crash renderer). Chưa có e2e, kiểm tra hình ảnh, đo hiệu năng trong CI | 11 |
| Phân phối | NSIS khoảng 104 MB, chưa ký | Nặng, SmartScreen, chưa có winget | 12 |
| Cấu trúc mã | `main/index.ts` khoảng 800 dòng, còn gom nhiều IPC handler | Khó thêm nguồn tin mới; cần tách thành giao diện “Source” thống nhất | 1, 2 |

### 1.2 Điểm mạnh cần giữ nguyên

- Hook gửi sự kiện luôn thoát mã 0, có spool khi app tắt, server chỉ bind 127.0.0.1 và kiểm token, Origin, Host.
- Reducer và arbiter là hàm thuần, có test, chống trùng sự kiện và xử lý sự kiện sai thứ tự.
- Mỗi module chạy trong try/catch riêng, lỗi một module không kéo cả ứng dụng.
- Che bí mật trước khi hiển thị, lưu, ghi log. Không telemetry. Mạng chỉ ra ngoài khi người dùng bật.
- Trợ lý chỉ đề xuất hành động, người dùng xác nhận mới chạy, và dữ liệu ngoài được bọc thẻ `<untrusted_data>` để chống prompt injection.
- Danger check ghi rõ là lớp cảnh báo, không phải sandbox.

### 1.3 Điểm cần xác minh hoặc sửa trong luồng hiện tại

1. **Timeout của hook duyệt quyền.** Hook `/permission` giữ kết nối tới 590 giây. Cần xác minh mục hook trong `settings.json` do trình cài ghi có trường timeout đủ dài; nếu không, Claude có thể ngắt hook sớm và quay về hỏi ở terminal mà island không biết.
2. **Trạng thái “stale”.** Ngưỡng 120 giây có thể đánh dấu nhầm một lượt suy nghĩ dài. Cần đo tỉ lệ báo nhầm trên phiên thật, và hiển thị là “im lặng” chứ không phải lỗi.
3. **Trợ lý thấy dữ liệu nhạy cảm.** Khi trợ lý nhận nội dung thông báo, clipboard, lịch, cần lọc OTP, tin ngân hàng, mật khẩu trước khi đưa vào prompt. Sandbox Codex “read-only” vẫn đọc được file ngoài thư mục, nên phải cảnh báo rõ trong giao diện.
4. **Cập nhật.** SHA-256 lấy từ cùng nguồn với file không chứng minh được nguồn gốc. Cần hoàn thành chữ ký Ed25519 trước khi cho người khác dùng.
5. **Duyệt từ điện thoại.** HTTP trên mạng nội bộ với liên kết 8 giờ là rủi ro trên Wi-Fi công cộng. Cần ghép đôi một lần, chứng chỉ tự ký được ghim, danh sách thiết bị và nút thu hồi.
6. **Fullscreen-watch.** Ẩn island sau 1 giây là đúng với phim, nhưng với ứng dụng làm việc mà phóng to toàn màn hình thì người dùng vẫn cần biết việc khẩn. Cần chính sách theo hồ sơ, không chỉ theo trạng thái toàn màn hình.
7. **Module Calls.** Bộ phân tích có test nhưng chưa thử với cuộc gọi thật. Phải thử với Teams, Zoom, Meet, Zalo, Discord trước khi dựa vào nó để bật chế độ họp.

## 2. PROMPT: vai trò, mục tiêu và bối cảnh

*Từ đây đến hết tài liệu là nội dung để bạn sao chép và giao cho AI. Bạn có thể gửi toàn bộ một lần, hoặc giao từng gói (mục 5 đến 16) kèm mục 2, 3, 4 và 18.*

### 2.1 Vai trò

Bạn là kỹ sư trưởng full-stack (Electron, TypeScript, React, native Windows) đồng thời có tư duy thiết kế sản phẩm. Bạn đang làm trong repo **Agent Island** (Electron 38, TypeScript, React 19, Motion, Vite, Vitest, đóng gói NSIS, GPL-3.0-or-later). Nhiệm vụ: hoàn thiện và nâng cấp dự án thành một sản phẩm dùng được thực tế, chạy mượt và đáng tin cậy trên laptop Windows.

### 2.2 Mục tiêu sản phẩm

Biến Agent Island từ bảng giám sát agent AI thành một “Dynamic Island đa năng cho laptop Windows”: một viên thuốc duy nhất ở giữa mép trên màn hình, giúp người dùng ở mọi lĩnh vực (lập trình, văn phòng, sinh viên, sáng tạo nội dung, game thủ, người xem phim và nghe nhạc) thấy đúng thứ cần thấy, đúng lúc, và xử lý ngay tại chỗ. Agent AI vẫn là một module quan trọng, không còn là module duy nhất.

### 2.3 Năm trụ sản phẩm (mọi quyết định thiết kế phải phục vụ năm trụ này)

| Trụ | Ý nghĩa | Dấu hiệu đạt được |
| --- | --- | --- |
| 1. Không bỏ lỡ | Mọi tin nhắn, thông báo, lịch, yêu cầu duyệt của agent đều vào một hộp thư bền vững, dù island đang ẩn hay máy đang ngủ | Sau bất kỳ khoảng vắng nào, người dùng thấy “bạn đã bỏ lỡ” đầy đủ và đúng. Nguồn tin hỏng thì người dùng biết ngay |
| 2. Không làm phiền sai lúc | Island tự hiểu ngữ cảnh (họp, phim, game, trình chiếu, ngủ) và chỉ ngắt khi thật sự đáng | Không bị ngắt khi xem phim hay trình chiếu, nhưng việc khẩn thật sự vẫn tới nơi |
| 3. Một chỗ nhìn, mục nào ra mục đó | Giao diện yên tĩnh, phân lớp rõ, không rối | Người mới dùng được trong 2 phút không cần hướng dẫn |
| 4. Mượt và nhẹ | Mượt như iPhone trên laptop thật, không hao pin | Đạt ngân sách hiệu năng ở mục 3.3 |
| 5. Riêng tư và an toàn mặc định | Xử lý trên máy, xin quyền từng phần, không telemetry | Giữ nguyên cam kết hiện có của dự án |

### 2.4 Những gì đã có và phải giữ, không viết lại

Hãy đọc mã trước, rồi mở rộng trên nền này:

- Kiến trúc 4 lớp: `hook/`, `src/core/` (hàm thuần: reducer, arbiter, redact, danger, actions, ical, usage), `src/adapters/`, `src/main/`, `src/renderer/`. Cầu nối `preload.ts` với danh sách IPC whitelist, kiểm bởi `tests/rails/ipc-registry.test.ts`.
- Luồng sự kiện: hook, `/event`, `/permission`, `/status`, spool, `applyEnvelope`, `normalize*`, `SessionStore`, `reducer`, `pushState`, `snapshot`.
- Trọng tài hiển thị `core/arbiter.ts` (`arbitrate()`, `Activity` với moduleId, priority, persistent, expiresAt, breakThrough) và `ModuleHost` với `MainModule`, `ModuleContext`, cô lập lỗi, `guard()`.
- Các module hiện có: media, calls, system, pomodoro, notes, clipboard, assistant, schedule, power, calendar, controls, peeks, notifications, lyrics, updater, codex, cùng launcher, shelf, voice, TTS.
- Hệ thống feature IPC (`features/index.ts`, tiền tố IPC riêng) và cài đặt theo mảnh (`settings-fragments/<ns>.ts` với `validate()`).
- Lớp an toàn: `redact.ts`, `danger.ts`, whitelist IPC, không telemetry, tiến trình con dùng mảng tham số, `<untrusted_data>`, hành động đề xuất cần xác nhận.
- Luồng duyệt quyền (\`PermissionBroker\`) có cảnh báo lệnh nguy hiểm, nút giữ để cho phép, không bao giờ đề nghị “Luôn cho phép” với lệnh nguy hiểm.

Mọi thay đổi phải tương thích ngược với dữ liệu và cài đặt đang lưu trong `~/.agent-island/` (có migration khi đổi cấu trúc).

### 2.5 Tám kịch bản nghiệm thu tổng thể

Sản phẩm chỉ được coi là xong khi cả tám kịch bản dưới đây chạy đúng trên máy laptop Windows 11 thật (xem mục 15 về cách thử):

1. **Lập trình viên:** Claude Code chạy trong WSL2 xin quyền khi người dùng đang xem YouTube toàn màn hình. Island vẫn báo, người dùng duyệt được không cần thoát video, và quyết định được ghi vào nhật ký.
2. **Nhân viên văn phòng:** đang họp Teams, tin Zalo của sếp (VIP) hiện đúng lúc, tin Facebook thường được giữ lại. Họp xong có bản tóm tắt “bạn đã bỏ lỡ”.
3. **Xem phim:** phim 2 giờ toàn màn hình, island không nhấp nháy, chỉ cuộc gọi từ người VIP và báo thức vượt qua. Phim hết hiện “7 tin mới, 2 tin quan trọng”.
4. **Chơi game:** game borderless, island chuyển sang hồ sơ Game, không chạm vào tiến trình game, không gây tụt FPS, không chạm anti-cheat.
5. **Sinh viên:** lịch học từ Google Calendar, deadline, Pomodoro, nhạc nền. Phiên Focus bật DND tự động và hết phiên thì tóm tắt tin đã chặn.
6. **Rút sạc:** pin còn 30%, chế độ tiết kiệm tự bật, island không làm pin hã nhanh hơn mức cho phép ở mục 3.3.
7. **Đa màn hình:** cắm màn 4K tỉ lệ 150% cùng laptop 125%, island đúng vị trí, nét, không nhòe; rút màn ngoài không làm island mất hoặc lệch.
8. **Ngủ và mở nắp:** sau khi máy ngủ, island hiện lại đúng, các nguồn tự kết nối lại, và tin đến trong lúc ngủ được bù lại (catch-up) trong hộp thư.

## 3. PROMPT: ràng buộc bắt buộc và ngân sách hiệu năng cho laptop

### 3.1 Ràng buộc không được vi phạm

1. **Giấy phép và độc lập mã nguồn.** Giữ GPL-3.0-or-later. Không sao chép mã, đồ họa hay tài nguyên của Apple, Quiera Island hoặc bất kỳ dự án nào khác. Icon, animation và tên gọi tự thiết kế. Không dùng tên “Dynamic Island” làm tên sản phẩm trong giao diện (đó là tên tính năng của Apple), chỉ dùng khi mô tả ý tưởng.
2. **Không telemetry.** Mạng chỉ ra ngoài khi người dùng bật một tính năng cụ thể hoặc bấm một việc cụ thể. Mỗi kết nối mới phải được thêm vào bảng mạng trong README và trang “Riêng tư và dữ liệu”.
3. **Riêng tư mặc định.** Nội dung tin nhắn, email, lịch xử lý trên máy. Lưu bền vững phải mã hóa bằng `safeStorage` (DPAPI), có hạn sử dụng, và có nút xoá toàn bộ. Che bí mật qua `redact.ts` trước khi hiển thị, lưu, ghi log. OTP và thông báo ngân hàng không được đưa vào prompt của trợ lý.
4. **Tuân thủ điều khoản nền tảng.** Không đăng nhập thay người dùng, không cào (scrape) trang web Facebook, Instagram, Zalo, Messenger, không dùng API không chính thức, không tự động hóa giao diện để đọc hoặc gửi tin. Chỉ dùng API chính thức, thông báo do hệ điều hành cung cấp, hoặc tiện ích trình duyệt do chính người dùng cài.
5. **Không can thiệp tiến trình khác.** Không chèn DLL, không hook DirectX hay bộ nhớ của game hay ứng dụng khác, để không bị anti-cheat hoặc phần mềm diệt virus coi là mã độc.
6. **Không chiếm focus.** Cửa sổ island giữ `focusable:false`. Chỉ nhận bàn phím khi người dùng chủ động gõ vào ô nhập.
7. **Hành động có tác dụng ra ngoài cần người dùng xác nhận** (gửi tin, tạo sự kiện, xoá, thanh toán, duyệt quyền nguy hiểm). AI không tự gửi tin thay người dùng.
8. **Tương thích ngược** dữ liệu và cài đặt hiện có. Mọi thay đổi lược đồ có migration và test.
9. **Nền tảng:** chạy được trên mọi máy Windows mà Electron còn hỗ trợ: Windows 10 (bản 1809 trở lên, khuyến nghị 22H2) và Windows 11, kiến trúc x64 và ARM64 (thêm ia32 nếu build không tốn công). Windows 7, 8, 8.1 không nằm trong phạm vi vì Electron từ bản 23 trở đi không chạy trên các bản này, và bản cũ hơn không còn vá lỗi bảo mật; phải nói rõ điều này trong README thay vì hứa suông. Nhánh macOS và Linux không thuộc các gói này. **Mục 19 (miễn phí hoàn toàn và tương thích rộng) có ưu tiên cao hơn mọi mục khác khi có mâu thuẫn.**

### 3.2 Những điều kiện của laptop mà sản phẩm phải xử lý đúng

Laptop khác máy bàn ở chỗ trạng thái liên tục thay đổi. Mỗi dòng dưới đây là một test bắt buộc.

| Tình huống | Yêu cầu |
| --- | --- |
| Đóng nắp, ngủ, Modern Standby, thức dậy | Dừng vẽ và giảm tần suất đọc dữ liệu khi màn hình tắt; khi dậy, tạo lại cửa sổ đúng vị trí, kết nối lại nguồn, bù tin đã lỡ trong lúc ngủ |
| Khóa máy, đăng xuất, đổi người dùng, Remote Desktop | Nội dung nhạy cảm ẩn khi khóa. Không vẽ khi phiên không hoạt động. Không làm hỏng phiên RDP |
| Rút sạc, pin yếu, Battery Saver | Tự chuyển sang chế độ tiết kiệm, giảm animation và chu kỳ poll |
| Cắm hay rút màn hình ngoài, dock, đổi độ phân giải | Bắt `display-added`, `display-removed`, `display-metrics-changed`; đặt lại vị trí; không để island nằm ngoài màn hình |
| Nhiều màn khác DPI (125% và 150%) | Dùng DPI theo từng màn hình; chữ và đường viền sắc nét; không nhòe khi kéo qua lại |
| Tần số quét 60, 120, 144 Hz, VRR | Animation theo tần số quét thực của màn hình đang hiển thị island |
| GPU lai (iGPU cộng dGPU) | Không đánh thức GPU rời chỉ để vẽ island. Ép tiến trình dùng GPU tích hợp |
| Touchpad chính xác, màn cảm ứng, bút | Vuốt hai ngón trên island đổi hoạt động; chạm và giữ thay cho hover; vùng chạm tối thiểu 44×44 px |
| Chế độ tập trung (Focus) của Windows, Do Not Disturb | Đồng bộ hai chiều với trạng thái DND của island khi có thể |
| Ứng dụng toàn màn hình, trình chiếu, chia sẻ màn hình | Xử lý theo hồ sơ ngữ cảnh ở gói 4, không chỉ ẩn đơn thuần |
| Explorer khởi động lại, taskbar đặt ở cạnh trên | Giữ đúng z-order, không che taskbar, có tùy chọn né taskbar |

### 3.3 Ngân sách hiệu năng

Các con số dưới đây là mục tiêu khởi điểm. AI phải **đo hiện trạng trước khi sửa bất cứ thứ gì** (gói 1), ghi kết quả vào `NOTES/perf-baseline.md`, rồi đề xuất điều chỉnh con số nếu có lý do đo được. Ngân sách nào bị vượt thì CI phải báo đỏ.

| Chỉ số | Mục tiêu | Cách đo |
| --- | --- | --- |
| RAM khi nhàn rỗi (mọi tiến trình, module mặc định) | Không quá 150 MB, và giảm ít nhất 25% so với hiện tại nếu hiện tại cao hơn | Process Explorer hoặc `app.getAppMetrics()`, tổng private working set |
| CPU khi nhàn rỗi (60 giây, island ở Idle) | Không quá 0,3% một lõi; không quá 2 lần đánh thức mỗi giây | Windows Performance Recorder, `typeperf` |
| Khung hình animation | ≥ 99% khung hình đúng hạn trên màn 60 Hz; ≥ 95% trên màn 120 Hz | `PerformanceObserver` và đo frame time trong renderer |
| Độ trễ hover | Island bắt đầu mở trong vòng 50 ms sau khi qua ngưỡng trễ | Đo từ sự kiện chuột đến khung hình đầu tiên |
| Từ sự kiện đến hiển thị | Hook: dưới 200 ms. Thông báo Windows: dưới 500 ms. Nhạc đổi bài: dưới 300 ms | Nhãn thời gian trong log đã che bí mật |
| Khởi động tới khi island hiện | Không quá 1,5 giây trên máy có SSD | `performance.now()` từ `boot()` |
| Số tiến trình thường trú | Tối đa 4: main, 1 renderer, GPU (nếu bật), 1 helper native. Không còn PowerShell thường trú | `app.getAppMetrics()` |
| Mức hao pin | Không quá 1% dung lượng mỗi giờ khi nền, không hoạt động; không quá 3% mỗi giờ khi đang hiện nhạc | `powercfg /batteryreport` và `powercfg /energy` |
| Chạy 72 giờ liên tục | RAM tăng không quá 10%, không rò handle | Bài test soak, ghi mỗi 5 phút |
| Dung lượng bộ cài | Không quá 85 MB (hiện khoảng 104 MB) | Kích thước file `.exe` |

## 4. PROMPT: quy trình làm việc cho AI

### 4.1 Thứ tự bắt buộc

1. **Đọc trước, sửa sau.** Đọc `README`, toàn bộ `NOTES/`, `OWNERSHIP.md`, `src/core/`, `src/main/index.ts`, `src/main/features/`, `src/main/modules/`, `src/renderer/`. Chạy `typecheck`, toàn bộ test, và chạy app thật. Ghi lại những gì khác với mô tả trong prompt này. Mô tả dự án trong prompt lấy từ tệp tóm tắt, không phải từ mã, nên mã thật luôn thắng.
2. **Đo baseline** theo mục 3.3 và ghi vào `NOTES/perf-baseline.md` trước khi đổi bất kỳ điều gì liên quan hiệu năng.
3. **Viết kế hoạch** vào `NOTES/improvement-plan.md`: phát hiện, thiết kế đề xuất cho từng gói, rủi ro, thứ tự. Chỉ hỏi tôi khi gặp ngã rẽ không đảo ngược được (ví dụ đổi khung giao diện, đổi cách lưu dữ liệu). Còn lại tự quyết và ghi lại lý do.
4. **Làm theo gói, theo PR nhỏ.** Mỗi gói một hoặc nhiều nhánh `feat/<slug>`, đúng vùng sở hữu trong `OWNERSHIP.md` (nếu cần sửa ngoài vùng, cập nhật `OWNERSHIP.md` trong cùng PR và giải thích). Mỗi PR phải chạy được, không làm hỏng gì đang chạy.
5. **Test trước cho lõi thuần.** Mọi logic mới trong `src/core/` viết test trước. Nhớ quy tắc Windows: chạy Vitest từ đường dẫn ổ viết hoa (`D:\...`).
6. **Trạng thái kèm bằng chứng.** Chỉ ghi “đã kiểm chứng” khi đã chạy trên Windows thật với ứng dụng thật. Phân biệt rõ ✅ đã kiểm chứng, ⚠️ có mã và test nhưng chưa kiểm chứng, ❌ chưa làm. Cập nhật bảng độ hoàn thiện trong README sau mỗi gói.
7. **Thành thật về giới hạn nền tảng.** Nếu một API không tồn tại hoặc bị cấm (ví dụ trả lời thông báo của ứng dụng khác), nói thẳng, đề xuất phương án thay thế trung thực, và đừng làm giả bằng dữ liệu mẫu rồi báo là xong.
8. **Tính năng mới chưa kiểm chứng thì mặc định tắt** và đặt sau cờ tính năng; có cách quay về hành vi cũ.
9. **Việc cần tôi làm.** Với mỗi gói, liệt kê riêng những thứ AI không tự làm được (cần máy thật, tài khoản, khóa ký, chứng chỉ) kèm các bước cụ thể.

### 4.2 Định nghĩa hoàn thành cho mỗi gói

Một gói chỉ xong khi đủ tất cả:

- `typecheck` sạch, toàn bộ test xanh, có test mới cho logic mới.
- Đạt ngân sách hiệu năng mục 3.3, có số đo trước và sau.
- Hoạt động đúng trên laptop Windows 11 thật theo kịch bản nghiệm thu của gói.
- Có chuỗi giao diện tiếng Việt và tiếng Anh, và không còn chuỗi cứng.
- Đạt kiểm tra trợ năng cơ bản: điều khiển bằng bàn phím, tên cho trình đọc màn hình, tương phản chữ từ 4,5:1, tôn trọng giảm chuyển động.
- Bí mật đã được che trong mọi log mới. Bảng mạng trong README được cập nhật nếu có kết nối mới.
- Có migration cho cài đặt, dữ liệu cũ; có cờ tính năng và đường quay lại.
- Tài liệu: cập nhật `NOTES/`, README, và ghi chú phát hành `docs/releases/`.

## 5. Gói 1: nền tảng, hiệu năng và độ mượt trên laptop

**Mục tiêu:** island mượt, phản hồi tức thì, nhẹ pin, không bao giờ kẹt, trên laptop thật (iGPU, màn 60 đến 144 Hz, nhiều màn hình). Đây là gói làm trước, vì các gói sau đều dựa vào nó.

### 5.1 Đo trước, có công cụ đo sẵn

- Viết kịch bản `npm run perf` khởi động app, để ở Idle 60 giây, rồi chạy chuỗi chuyển trạng thái Idle, Compact, Expanded, Full, Alert, và thu RAM, CPU, số lần đánh thức, thời gian khung hình, độ trễ hover. Ghi kết quả JSON để so sánh qua từng PR.
- Trong Cài đặt thêm trang **Sức khỏe và hiệu năng**: RAM và CPU từng tiến trình, `busyMsPerMin` từng module (đã có trong `guard()`), FPS, trạng thái từng nguồn dữ liệu, nút “Xuất báo cáo chẩn đoán” (đã che bí mật).

### 5.2 Kết xuất và cửa sổ

1. **Đánh giá lại việc tắt GPU.** Hiện dự án gọi `disableHardwareAcceleration()` để tiết kiệm RAM, và phải trả giá bằng cửa sổ trong suốt vẽ phần mềm và hoạt ảnh lặp chạy từng đợt. Hãy thử bật GPU với cửa sổ nhỏ và so sánh số đo RAM, CPU, GPU, pin, khung hình trên máy iGPU 60 Hz và 120 Hz. Thêm cài đặt `renderMode`: `auto`, `gpu`, `software`. Chế độ `auto` chọn khi khởi động theo nguồn điện và tần số quét; đổi chế độ cần khởi động lại nên phải hỏi người dùng. Quyết định mặc định dựa trên số đo, ghi trong `NOTES/`.
2. **Thu nhỏ vùng cửa sổ.** Cửa sổ 560×500 luôn phủ một vùng lớn ở mép trên. Thử hai hướng và chọn bằng số đo: (a) giữ cửa sổ nhưng dùng `win.setShape()` để chỉ vùng viên thuốc nhận chuột; (b) đổi kích thước cửa sổ theo trạng thái kèm animation ở renderer. Cả hai phải không nhấp nháy, không chặn click vào thanh tiêu đề và tab trình duyệt bên dưới ở trạng thái Idle và Compact.
3. **Bỏ vòng lặp 120 ms.** Thay `setInterval` kiểm con trỏ bằng sự kiện: `setIgnoreMouseEvents(true, { forward: true })` để nhận `mousemove` và sự kiện rời chuột ở renderer, thêm sự kiện native từ helper (mục 5.3) khi cần. Độ trễ hover phải đạt ngân sách.
4. **Máy trạng thái hình thức cho hiển thị.** Viết một máy trạng thái thuần trong `src/core/` cho `hidden / idle / compact / expanded / full / alert / pinned`, với sự kiện `pointer-enter`, `pointer-leave`, `click`, `esc`, `activity`, `timeout`, `fullscreen`, `display-change`. Mọi chuyển trạng thái đi qua đây. Thêm bộ canh (watchdog): nếu ở Expanded quá N giây mà không có chuột, focus hoặc ghim, tự thu về. Viết test cho lỗi “kẹt ở trạng thái bung” đã từng xảy ra để không tái diễn.
5. **Đa màn hình và DPI.** Chọn màn hình cho island (chính, đang dùng, mỗi màn một island), đặt vị trí theo DPI từng màn, xử lý `display-added`, `display-removed`, `display-metrics-changed`. Có tùy chọn né taskbar đặt cạnh trên và di chuyển island (trái, giữa, phải, kéo tự do).
6. **Né che nội dung.** Ở Idle, island chỉ là một chấm nhỏ hoặc ẩn hẳn, để không che thanh tiêu đề hoặc tab trình duyệt ở giữa mép trên. Thêm chế độ “gắn chỗ” (docked): dùng AppBar (`SHAppBarMessage`) để chừa một dải mỏng ở trên, tuỳ chọn, mặc định tắt.

### 5.3 Helper native thay PowerShell thường trú

PowerShell thường trú và polling là nguyên nhân chính gây hao pin và đánh thức CPU. Hãy thay bằng **một** tiến trình helper native, hướng sự kiện:

- **Công nghệ:** so sánh nhanh bằng prototype giữa Rust (crate `windows`) và C# .NET 8 Native AOT, chọn theo kích thước, thời gian khởi động, RAM và độ dễ bảo trì. Biên dịch cho x64 và ARM64 trong CI.
- **Giao tiếp:** named pipe với tên ngẫu nhiên mỗi phiên, ACL chỉ cho người dùng hiện tại, JSON từng dòng có phiên bản giao thức. Main khởi động, giám sát, tự khởi động lại khi helper chết, và phân biệt rõ “chưa có helper” với “helper lỗi”.
- **Sự kiện thay cho polling:** phiên media SMTC (`SessionsChanged`, `MediaPropertiesChanged`, `PlaybackInfoChanged`); thông báo Windows qua `UserNotificationListener` (dùng sự kiện `NotificationChanged` nếu môi trường cho phép, nếu không thì đọc lại thưa và thích ứng); âm lượng và thiết bị âm thanh qua `IAudioEndpointVolumeCallback` và `IMMNotificationClient`; nguồn điện và pin qua `PowerSettingRegisterNotification`; cửa sổ foreground qua `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)`; trạng thái toàn màn hình qua `SHQueryUserNotificationState`; mic và camera đang dùng qua theo dõi registry `CapabilityAccessManager\ConsentStore` bằng `RegNotifyChangeKeyValue`; cắm rút thiết bị qua `WM_DEVICECHANGE`.
- **Phím Caps, Num, Scroll Lock và nhấn Ctrl hai lần:** dùng Raw Input trong helper, chỉ xử lý đúng các phím này, không ghi hay chuyển tiếp phím khác. Ghi rõ điều này trong trang Riêng tư. Nhờ đó bỏ được khoảng 70 MB của `key-tap.ts`.
- **Xác minh một điều kiện:** `UserNotificationListener` có thể yêu cầu ứng dụng có package identity. Hãy kiểm tra cách hệ thống đang chép thông báo hiện nay hoạt động vì sao và dựa vào điều gì. Nếu cần, thêm sparse MSIX package để cấp identity mà không đổi cách cài đặt.
- **Suy giảm êm:** khi helper không chạy, tính năng tương ứng hiện thông báo rõ ràng và có nút sửa, không im lặng hỏng.

### 5.4 Bộ lập lịch thống nhất và quản lý nguồn điện

- Thay mọi `setInterval` rải rác bằng một `Scheduler` trung tâm có bốn lớp: `realtime`, `active`, `background`, `idle`. Gom các timer gần nhau để giảm số lần đánh thức CPU. Tạm dừng khi màn hình tắt, máy khóa, hay phiên không hoạt động.
- Dùng sự kiện `powerMonitor` của Electron (`suspend`, `resume`, `lock-screen`, `unlock-screen`, `on-ac`, `on-battery`, `thermal-state-change`, `speed-limit-change`) và trạng thái Battery Saver.
- Mở rộng module **Power**: ngoài “Tự động, Luôn bật, Tắt”, thêm hồ sơ theo nguồn điện. Khi dùng pin: tắt hoạt ảnh lặp, dừng sóng âm thật, kéo dài chu kỳ đọc, tắt các module không thiết yếu tạm thời.
- Sau khi thức dậy: tạo lại cửa sổ nếu mất, đặt lại vị trí, kết nối lại nguồn, và chạy bù tin (xem gói 2).

### 5.5 Tách `main/index.ts`

Chuyển phần IPC handler còn lại trong `main/index.ts` (khoảng 800 dòng) sang `features/`, mỗi feature có tiền tố IPC riêng, giữ nguyên hành vi, `tests/rails/ipc-registry.test.ts` vẫn xanh. Định nghĩa giao diện `Source` dùng chung cho mọi nguồn dữ liệu (agent, thông báo, lịch, email) để gói 2, 3, 6 có chỗ cắm vào.

### 5.6 Nghiệm thu gói 1

- Bảng số đo trước và sau, đạt ngân sách mục 3.3 trên ít nhất hai laptop (một iGPU, một GPU lai), hai tần số quét.
- Không còn tiến trình PowerShell thường trú. Không còn `setInterval` 120 ms.
- Ba kịch bản 6, 7, 8 trong mục 2.5 và bảng laptop ở mục 3.2 đều qua.
- Test cho máy trạng thái hiển thị, bao gồm ca kẹt, ca đổi màn hình, ca ngủ rồi dậy.

**Việc cần bạn làm:** cung cấp số đo từ máy thật (ít nhất hai laptop, một màn ngoài 4K), chạy `powercfg /batteryreport` sau 1 giờ, và xác nhận cảm giác mượt bằng mắt.

## 6. Gói 2: hộp thư hợp nhất, không bỏ lỡ tin nhắn và thông báo

**Mục tiêu:** mọi tin nhắn, email, thông báo, lời mời lịch và yêu cầu duyệt của agent đi vào **một hộp thư hợp nhất bền vững**. Island chỉ là cách hiển thị hộp thư đó. Nguồn nào hỏng thì người dùng biết ngay, chứ không im lặng mất tin.

### 6.1 Mô hình dữ liệu và lưu trữ

- **`InboxItem`:** `id` ổn định (băm từ nguồn, tài khoản, mã ngoài; nếu không có mã ngoài thì băm nội dung cộng thời điểm), `source`, `account`, `threadId`, `sender` (tên, mã, cờ VIP), `preview` (đã che bí mật, cắt khoảng 200 ký tự), `kind` (message, mention, email, invite, reminder, agent, system, missed-call), `receivedAt`, `urgency` kèm danh sách lý do, `state` (new, seen, read, snoozed, handled, dismissed), `captureChannel`, `reliability`, `actions`, `expiresAt`.
- **Lưu bền:** SQLite (ví dụ `better-sqlite3`, nhớ xử lý rebuild cho Electron và ARM64), cột nội dung mã hóa bằng khóa lấy từ `safeStorage`. Mặc định giữ 7 ngày với tin và 30 ngày với lịch, người dùng đổi được, có nút xoá toàn bộ. Lưu bền là **tùy chọn bật khi onboarding**, kèm lời giải thích rõ. Nếu tắt, chỉ giữ trong RAM và hiện cảnh báo “tin sẽ mất khi tắt ứng dụng”.
- **Ghi trước, hiển thị sau:** một item phải được ghi vào hộp thư trước khi `arbiter` quyết định có hiện hay không. Vậy DND, đang họp, đang phim hay app crash đều không làm mất tin.
- **Khử trùng và gộp:** cùng một tin đến từ toast và từ API chỉ tạo một item, ghi nhớ cả hai kênh nhận.

### 6.2 Ma trận nguồn: mỗi nền tảng nhận tin bằng cách nào

Mục tiêu của người dùng là “gần như mọi ứng dụng và mạng xã hội đều tương tác tốt”. Điều này làm được bằng hai lớp, theo thứ tự ưu tiên: **API chính thức** nếu nền tảng cung cấp, và **thông báo Windows** cho mọi thứ còn lại. Bảng dưới đây là ranh giới thật, AI không được vượt qua bằng cách cào hay tự đăng nhập.

| Nguồn | Kênh chính | Kênh dự phòng | Trả lời từ island | Giới hạn cần nói rõ |
| --- | --- | --- | --- | --- |
| Mọi ứng dụng có toast (Zalo PC, Telegram Desktop, Slack, Teams, Discord, WhatsApp, Outlook) | `UserNotificationListener` trong helper | Đọc lại Action Center khi khởi động, dậy, mở khoá | Không; nút “Mở cuộc trò chuyện” kích hoạt ứng dụng gốc | Chỉ thấy tin nếu ứng dụng đang chạy và thông báo của nó không bị tắt trong Windows. Nội dung xem trước có thể bị cắt |
| Gmail | Gmail API, OAuth loopback có PKCE, `history.list` để đồng bộ tăng dần; hỏi 30 đến 60 giây khi đang dùng, 5 phút khi nền | IMAP IDLE với OAuth | Có (soạn trả lời, người dùng xác nhận mới gửi) | Ứng dụng OAuth ở chế độ Testing của Google có refresh token hết hạn sau 7 ngày. Phải chọn: xin xác minh ứng dụng, hoặc cho người dùng tự tạo OAuth client của họ (BYO client ID) |
| Outlook, Microsoft 365 | Microsoft Graph (MSAL, public client), delta query cho mail và lịch, hỏi 30 đến 60 giây | IMAP, toast của Outlook | Có, cùng quy tắc xác nhận | Tenant công ty có thể chặn consent, cần admin duyệt. Khi đó dùng toast và iCal |
| Google Calendar | Calendar API với `syncToken` (xem gói 3) | iCal URL hiện có | Chấp nhận, từ chối lời mời (xác nhận) | iCal cập nhật chậm nên chỉ làm dự phòng |
| Telegram | Toast của Telegram Desktop | Tùy chọn, mặc định tắt: TDLib đăng nhập bằng `api_id` riêng của người dùng. Bot API cho bot do chính họ tạo | Chỉ qua TDLib hoặc Bot | TDLib nặng, cần đo RAM trước khi cho phép |
| Zalo | Toast của Zalo PC | Zalo Official Account API, chỉ cho tài khoản doanh nghiệp | Không | Không có API cá nhân chính thức. Không dùng công cụ không chính thức |
| Facebook, Messenger, Instagram | Thông báo đẩy (web push) của Chrome hoặc Edge hiện thành toast Windows, nên bắt bằng helper và nhận ra trang nguồn từ thuộc tính của toast | Tiện ích trình duyệt do dự án viết và người dùng tự cài (Manifest V3): chỉ đọc số tin chưa đọc hiển thị công khai trên tiêu đề tab, không đọc nội dung tin | Không | Người dùng phải bật thông báo cho trang trong trình duyệt. Không cào trang, không dùng API không chính thức |
| Google Chat | Web push của Chrome hoặc ứng dụng PWA | Google Chat API (xác thực người dùng, phạm vi hạn chế, chủ yếu cho Workspace) | Giới hạn | Kiểm tra thực tế quyền trước khi hứa tính năng |
| Slack, Teams, Discord | Toast | Slack API chính thức, Teams qua Graph (cần admin), Discord RPC cục bộ | Tùy nền tảng | Từng nền tảng có điều khoản riêng, đọc trước khi tích hợp |
| SMS, cuộc gọi nhỡ từ điện thoại | Phone Link đẩy toast vào Windows | Không | Không | Phụ thuộc cấu hình Phone Link |
| Agent (Claude Code, Codex...) | Hook hiện có | Transcript | Duyệt quyền (hiện có) | Giữ nguyên |
| Lịch không có API (trường, công ty) | iCal hoặc file `.ics` | Không | Không | Độ trễ theo nguồn |

Mỗi dòng phải có `SourceAdapter` riêng theo giao diện `Source` (mục 5.5), có hồ sơ độ tin cậy (`high`, `medium`, `best-effort`) hiển thị trong Cài đặt, để người dùng hiểu nguồn nào không được đảm bảo 100%.

### 6.3 Bảo đảm “không bỏ lỡ”

1. **Chỉ báo sức khỏe nguồn (Source Health).** Mỗi nguồn có trạng thái `ok`, `degraded`, `failing`, `needs-auth`, `disabled`, cùng `lastEventAt`, `lastSuccessAt`, và lý do. Island hiện một chấm cảnh báo nhỏ khi có nguồn quan trọng hỏng; trong hộp thư có dòng “Gmail: chưa đồng bộ được 40 phút, đăng nhập lại”.
2. **Tự kiểm tra đầu cuối.** Nút “Gửi thông báo thử”: app tự phát một toast và xác nhận nhận lại trong 3 giây. Tự chạy khi khởi động và sau khi máy thức dậy, và báo kết quả.
3. **Cảnh báo thiết lập làm mất tin.** Phát hiện khi thông báo của một ứng dụng bị tắt trong Windows (cài đặt thông báo theo từng AUMID trong registry), ứng dụng nguồn không chạy, quyền listener bị thu hồi, hoặc trình duyệt chặn thông báo của trang. Hiện “Zalo đang tắt thông báo trong Windows, island sẽ không thấy tin Zalo. Sửa ngay?” kèm liên kết mở `ms-settings:notifications`.
4. **Bù tin sau khi ngủ, khoá, mở lại app.** Khi thức dậy hoặc khởi động: đọc lại toàn bộ Action Center (`GetNotificationsAsync`), chạy đồng bộ tăng dần cho Gmail (`history`), Graph (`delta`), Calendar (`syncToken`).
5. **Mất mạng.** Thử lại với exponential backoff có jitter, chuyển sang `degraded`, không làm phiền người dùng bằng thông báo lỗi lặp lại.
6. **Đồng bộ trạng thái đọc.** Khi toast bị gỡ khỏi Action Center (người dùng đã đọc ở app gốc) hoặc nhà cung cấp báo đã đọc, island tự đánh dấu đã đọc, không nhắc thừa.
7. **Chống bão tin.** Giới hạn số item hiển thị mỗi phút mỗi nguồn, phần còn lại gộp theo cuộc trò chuyện; tuyệt đối không bỏ item khỏi hộp thư.

### 6.4 Ưu tiên và thông minh

- **Người quan trọng (VIP):** chọn từ danh sách người gửi đã thấy, nhận diện theo tên hiển thị và nguồn, gộp bí danh giữa các nền tảng (cùng một người trên Zalo và Telegram).
- **Tín hiệu tăng mức:** từ khóa người dùng đặt, `@mention` trực tiếp, cùng người nhắn lần thứ hai trong 2 phút, cuộc gọi nhỡ kèm tin nhắn, tin trong cuộc trò chuyện người dùng hay trả lời nhanh.
- **Tín hiệu giảm mức:** nhóm đã tắt tiếng, ứng dụng người dùng hay bỏ qua, quảng cáo.
- **Nhắc lại tin khẩn chưa xử lý:** một chính sách rõ (ví dụ sau 15 phút, rồi 30 phút, tối đa 3 lần), mở rộng từ quy tắc “nhắc lại sau 15 phút” hiện có.
- **Giải thích được:** mỗi item có nút “Vì sao tôi thấy điều này”, hiện điểm và các lý do, cùng nút “Luôn coi là quan trọng” hoặc “Không hiện loại này nữa”.

### 6.5 Bản tóm tắt “Bạn đã bỏ lỡ”

Sau khi kết thúc một hồ sơ yên lặng (họp, phim, game, tập trung, khóa máy lâu, ngủ), island hiện một thẻ tóm tắt gom theo người và nguồn, xếp theo mức khẩn, kèm “Xem tất cả”, “Đánh dấu đã đọc tất cả”, “Hoãn 1 giờ”. Không hiện khi người dùng đang gõ hoặc đang trong hồ sơ yên lặng khác. Có thể nhờ trợ lý tóm tắt bằng dữ liệu đã lọc (không OTP, không nguồn nhạy cảm).

### 6.6 Trả lời và hành động

- Chỉ hiện nút Trả lời khi có kênh chính thức (Gmail, Graph, Slack, Bot). Với nguồn chỉ có toast, nút là “Mở cuộc trò chuyện”, dùng thuộc tính `launch` của toast hoặc kích hoạt ứng dụng qua AUMID; nói rõ trong giao diện.
- Trợ lý có thể soạn bản nháp trả lời (tùy chọn). Người dùng xem, sửa và bấm gửi. Không bao giờ tự gửi.
- Hành động chung: Đánh dấu đã đọc, Hoãn, Ghim, Tạo nhắc việc, Tạo sự kiện lịch (người dùng xác nhận), Tắt loại thông báo này.

### 6.7 Giao diện hộp thư

Một tab **Hộp thư** duy nhất thay cho các tab thông báo, lịch rời rạc. Bộ lọc: Khẩn, Người, Công việc, Khác. Nhóm theo cuộc trò chuyện. Danh sách ảo hóa để 10.000 item vẫn mượt. Huy hiệu số tin trên viên thuốc (tối đa 99+), màu theo mức khẩn cao nhất. Phím tắt: `J` `K` di chuyển, `E` đã xử lý, `H` hoãn, `Enter` mở.

### 6.8 Riêng tư cho hộp thư

- Nguồn nhạy cảm (ngân hàng, OTP, mật khẩu, y tế): chỉ hiện “Tin từ <ứng dụng>”, không lưu nội dung, không đưa vào trợ lý. Danh sách nhận diện mặc định theo từ khóa (OTP, mã xác thực, mật khẩu) và người dùng chỉnh được.
- Tự che nội dung khi chia sẻ màn hình, trình chiếu, khóa máy. Có nút che thủ công.
- OTP: giữ cơ chế hiện có (chép một lần, tự xóa khỏi clipboard sau 60 giây, không vào lịch sử clipboard).

### 6.9 Nghiệm thu gói 2

- **Thử “mất tin bằng 0”:** phát 200 toast giả và 50 tin API giả trong khi island ở nhiều hồ sơ khác nhau, có lúc kill app giữa chừng, ngủ rồi dậy, mất mạng. Mọi tin phải xuất hiện trong hộp thư đúng một lần.
- Source Health phát hiện đúng ít nhất năm kiểu hỏng: quyền bị thu hồi, ứng dụng tắt thông báo, token hết hạn, mất mạng, helper chết.
- Thử trên máy thật, có bằng chứng cho từng dòng của ma trận: Zalo PC, Telegram Desktop, Messenger, Facebook và Instagram qua web push, Google Chat, Outlook, Gmail API, Teams, Slack, Discord, WhatsApp, Phone Link.
- Độ trễ toast tới island dưới 500 ms. Hộp thư 10.000 item truy vấn dưới 50 ms.

**Việc cần bạn làm:** tạo OAuth client Google (loại Desktop) và đăng ký ứng dụng Azure (public client); cài các ứng dụng để thử và chuẩn bị tài khoản thử; quyết định xin xác minh ứng dụng với Google hay dùng mô hình người dùng tự mang client ID.

## 7. Gói 3: lịch và lịch trình

**Mục tiêu:** nhắc đúng giờ, không trễ, không trùng, đúng múi giờ, kể cả khi máy ngủ hoặc mất mạng. Biết lúc nào người dùng đang họp. Cho tham gia họp bằng một lần bấm.

### 7.1 Nguồn lịch

| Nguồn | Cách làm |
| --- | --- |
| Google Calendar | Calendar API, OAuth loopback có PKCE. Dùng `events.list` với `syncToken` để đồng bộ tăng dần, `singleEvents=true` để mở rộng sự kiện lặp. Gặp mã 410 thì đồng bộ lại toàn bộ. Hỗ trợ nhiều lịch, chọn lịch nào hiện, màu theo lịch |
| Outlook, Microsoft 365 | Microsoft Graph, `calendarView/delta`, lấy `onlineMeeting.joinUrl` |
| CalDAV (iCloud, Nextcloud, Fastmail) | Mật khẩu ứng dụng riêng, tùy chọn |
| iCal URL và file `.ics` | Giữ như nguồn dự phòng. Nâng cấp trình phân tích: `VALARM`, `EXDATE`, `RECURRENCE-ID` (sửa riêng một lần lặp), `RRULE` phức tạp (`BYSETPOS`, `WKST`), sự kiện cả ngày (`VALUE=DATE`), `TZID` dùng tên múi giờ Windows (ví dụ `SE Asia Standard Time`), chuyển giờ mùa hè, giờ trôi nổi |

Cache lịch 7 ngày tới trên đĩa (mã hóa) để nhắc vẫn chạy khi mất mạng. Quyền mặc định là chỉ đọc. Quyền ghi (chấp nhận, từ chối lời mời) là scope riêng, chỉ xin khi người dùng dùng tính năng đó và có nút thu hồi.

### 7.2 Quy tắc nhắc

- **Mặc định:** 10 phút trước, 2 phút trước (nâng lên mức 4 như hiện tại), và đúng giờ. Chỉnh được theo từng lịch và từng sự kiện, có tùy chọn tôn trọng `VALARM` của sự kiện.
- **Leo thang với sự kiện quan trọng** (nhiều người, có link họp, hoặc người dùng gắn sao): 15 phút bung ngắn; 5 phút hiện nổi ở Compact; 1 phút bung và giữ, kèm âm.
- **Theo hồ sơ ngữ cảnh:** trong Xem phim, Game, Trình chiếu, cuộc họp trong vòng 2 phút vẫn vượt qua nếu người dùng bật “Họp vượt mọi hồ sơ” (mặc định bật). Còn lại xếp vào bản tóm tắt.
- **Thời gian di chuyển hoặc chuẩn bị:** số phút người dùng đặt cho sự kiện có địa điểm vật lý. Không tự tính đường đi.
- **Hoãn:** 1, 5, 10 phút, hoặc “nhắc lại khi tôi rảnh” (sau khi hồ sơ yên lặng kết thúc).
- **Không bỏ lỡ khi máy ngủ:** nếu máy ngủ qua giờ nhắc, khi dậy hiện “Bạn lỡ cuộc họp X lúc 09:00 (12 phút trước)” và nút **Tham gia ngay** nếu cuộc họp còn đang diễn ra.

### 7.3 Trạng thái “đang họp” chính xác

Kết hợp ba tín hiệu, không chỉ một:

| Tín hiệu | Ý nghĩa |
| --- | --- |
| Lịch có sự kiện đang diễn ra, đã chấp nhận, hiển thị là “bận”, không phải sự kiện cả ngày | Có thể đang họp |
| Mic hoặc camera đang dùng bởi ứng dụng họp (module Calls) | Đang gọi |
| Cả hai cùng lúc | Chắc chắn đang họp, bật hồ sơ Họp |

Sự kiện đánh dấu “rảnh” không tính là họp. Người dùng có nút “Tôi không họp” để sửa khi đoán sai, và hệ thống ghi nhớ để đoán tốt hơn.

### 7.4 Tham gia họp và chuẩn bị họp

- **Link họp:** nhận diện Teams, Meet, Zoom, Webex từ `conferenceData`, `location`, `description`. Nút **Tham gia** mở ứng dụng nếu đã cài (giao thức `msteams:`, `zoommtg:`), nếu không thì mở trình duyệt. Island không tự bấm nút tham gia trong ứng dụng họp.
- **Thẻ Chuẩn bị (tùy chọn):** 5 phút trước họp hiện người tham dự, tài liệu đính kèm (link), tin gần đây từ những người đó trong Hộp thư (nếu bật), và tóm tắt bằng trợ lý trên dữ liệu đã lọc.
- **Sau họp:** gợi ý “Ghi chú nhanh” và “Tạo việc cần làm”.

### 7.5 Xung đột, giờ làm việc, múi giờ

- Cảnh báo xung đột khi hai sự kiện trùng giờ, hiện khi xem lịch và trước giờ họp 10 phút.
- Giờ làm việc và ngày nghỉ có thể đặt, dùng cho hồ sơ ngữ cảnh (gói 4).
- Khi múi giờ máy đổi (đi công tác), hiện thông báo “Múi giờ đã đổi” và nhắc theo giờ mới đúng.

### 7.6 Việc cần làm trong ngày

Tích hợp Google Tasks và Microsoft To Do (đọc và đánh dấu hoàn thành). Tab **Hôm nay** hiển thị một dòng thời gian gọn: lịch, việc, nhắc đã đặt. Pomodoro gắn được với một việc.

### 7.7 Nghiệm thu gói 3

- Bộ test trình phân tích iCal tối thiểu 40 ca: chuyển giờ mùa hè, `TZID` Windows, lặp phức tạp, ngoại lệ một lần, sự kiện cả ngày, đổi múi giờ.
- Thử với Google và Outlook thật: tạo, sửa, xoá sự kiện thì island cập nhật trong 60 giây.
- Nhắc đúng giờ sai lệch không quá 2 giây. Ngủ qua giờ họp thì có thẻ “bạn lỡ”. Mất mạng vẫn nhắc từ cache.

**Việc cần bạn làm:** tài khoản Google và Microsoft để thử, OAuth client, và một lịch có sự kiện lặp phức tạp thật của bạn để AI dùng làm ca thử (đã xoá thông tin riêng tư).

## 8. Gói 4: hồ sơ ngữ cảnh và trọng tài nâng cấp

**Mục tiêu:** island tự biết người dùng đang họp, xem phim, chơi game, trình chiếu hay đang vắng mặt, và áp chính sách thông báo phù hợp. Không làm phiền sai lúc, nhưng không để lỡ việc khẩn. Mọi quyết định giải thích được và ghi đè được.

### 8.1 Hồ sơ (`Profile`)

Mỗi hồ sơ gồm `id`, tên, icon, luật nhận diện, và chính sách. Có hai loại: **hồ sơ chính** (một lúc chỉ một) và **lớp phủ** (chồng lên hồ sơ chính). Người dùng sửa, nhân đôi, tạo hồ sơ riêng được.

| Hồ sơ | Loại | Tín hiệu nhận diện |
| --- | --- | --- |
| Bình thường | Chính | Mặc định khi không có hồ sơ khác |
| Họp | Chính | Sự kiện lịch đang diễn ra, mic hoặc camera đang được ứng dụng họp dùng (`ConsentStore`), ứng dụng họp đang ở foreground |
| Tập trung | Chính | Phiên Pomodoro hay Focus của island đang chạy |
| Trình chiếu và chia sẻ màn hình | Chính | `QUNS_PRESENTATION_MODE` từ `SHQueryUserNotificationState`, cửa sổ slideshow PowerPoint, máy chiếu hoặc màn hình mở rộng cùng cửa sổ toàn màn hình, ứng dụng họp đang chia sẻ |
| Xem phim và video | Chính | Cửa sổ foreground toàn màn hình kèm phiên video đang phát qua SMTC, hoặc trình phát quen thuộc (VLC, MPC, ứng dụng Netflix, trình duyệt phát video toàn màn hình), và không phải game |
| Chơi game | Chính | Tiến trình thuộc danh sách game (quét thư viện Steam, Epic, Xbox, GOG), hoặc `QUNS_RUNNING_D3D_FULL_SCREEN` cộng mức dùng GPU cao, hoặc cờ Game Mode của Windows. Người dùng thêm bớt thủ công |
| Ngủ (giờ yên lặng) | Chính | Khung giờ do người dùng đặt |
| Vắng mặt | Chính | Máy khóa hoặc không thao tác quá 5 phút (đổi được) |
| Pin yếu | Lớp phủ | Dưới 20% và không sạc |
| Riêng tư khi chia sẻ | Lớp phủ | Đang chia sẻ màn hình hoặc bật chế độ riêng tư thủ công |

Với “đang chia sẻ màn hình”: hãy kiểm tra xem Windows 11 có dấu vết nào dùng được (ví dụ khóa ConsentStore liên quan đến capture). Nếu không, dùng heuristic theo ứng dụng họp cộng cửa sổ chia sẻ, kèm **nút che thủ công luôn sẵn sàng**. Không hứa nhận diện chính xác nếu không kiểm chứng được.

### 8.2 Khi nhiều hồ sơ cùng khớp

- Thứ tự ưu tiên mặc định: Trình chiếu, Họp, Chơi game, Xem phim, Tập trung, Ngủ, Vắng mặt, Bình thường. Người dùng đổi được.
- **Tránh chập chởn:** vào hồ sơ phim hay game sau khi tín hiệu ổn định ít nhất 3 giây; rời hồ sơ sau 10 giây không còn tín hiệu (để Alt+Tab không làm island nhấp nháy); với Họp và Trình chiếu rời sau 30 giây.
- **Ghi đè thủ công:** “Đặt hồ sơ trong 1 giờ” và “Không áp hồ sơ này cho ứng dụng này nữa”.

### 8.3 Chính sách theo hồ sơ

| Hồ sơ | Island hiển thị | Việc khẩn (cuộc gọi VIP, báo thức, pin dưới 5%) | Tin thường | Sau khi kết thúc |
| --- | --- | --- | --- | --- |
| Bình thường | Đầy đủ theo trọng tài | Hiện ngay | Hiện theo mức ưu tiên | Không có |
| Họp | Chỉ công cụ họp (đồng hồ, mic, tắt tiếng); ẩn nội dung riêng tư | Hiện tên người, không hiện nội dung | Vào hộp thư im lặng | Bản tóm tắt sau họp |
| Tập trung | Chỉ timer | Hiện ngắn | Vào hộp thư im lặng | Bản tóm tắt sau phiên |
| Trình chiếu, chia sẻ | Ẩn hoàn toàn, không hiện nội dung nào | Chỉ “có việc khẩn” không nội dung, hoặc âm rất nhẹ | Vào hộp thư im lặng | Bản tóm tắt khi kết thúc |
| Xem phim | Ẩn; chạm mép trên để thấy điều khiển và số tin chờ | Chip nhỏ tự thu sau vài giây | Vào hộp thư im lặng | Bản tóm tắt sau phim |
| Chơi game | Ẩn hoặc HUD nhỏ tùy chọn | Âm báo ngắn, chip nhỏ nếu game cho phép vẽ | Vào hộp thư im lặng | Bản tóm tắt khi thoát game |
| Ngủ | Ẩn | Chỉ báo thức và người dùng cho phép | Vào hộp thư im lặng | Bản tóm tắt buổi sáng |
| Vắng mặt | Ẩn | Theo cài đặt, có thể chuyển đến điện thoại nếu người dùng bật | Vào hộp thư | Bản tóm tắt khi quay lại |

**Agent xin quyền trong hồ sơ yên lặng:** yêu cầu duyệt quyền ở mức 4 hiện tự bung và giữ. Trong Xem phim và Game, đổi thành chip nhỏ không tự bung (người dùng chọn). Không được làm hỏng luồng hook: nếu người dùng không trả lời kịp, terminal tự hỏi lại như hiện nay.

### 8.4 Nâng cấp `core/arbiter.ts`

- Đưa hồ sơ hiện tại và chính sách của nó vào `arbitrate()` dưới dạng dữ liệu thuần (bảng chính sách), giữ nguyên tính thuần và khả năng test. Thay các cờ rời rạc (`dnd`, thủ công, đang họp, tập trung) bằng một đầu vào hồ sơ thống nhất, nhưng vẫn tương thích ngược (`breakThrough`, module giữ DND).
- Thêm hàm `explain()` trả về danh sách lý do cho từng activity: “bị ẩn vì hồ sơ Xem phim, đã vào hộp thư”.
- Thêm ghi đè theo người, theo ứng dụng, theo nguồn.
- Thêm test theo thuộc tính (property-based): không bao giờ bỏ rơi việc khẩn; trong hồ sơ yên lặng không có tin thường nào được hiển thị; mọi activity bị ẩn đều có mặt trong hộp thư; kết quả ổn định khi đầu vào đổi thứ tự.

### 8.5 Giải thích và điều khiển

- Icon hồ sơ hiện tại nhỏ gọn trên island; mở ra có dòng “Bật vì: đang họp Teams (lịch và mic)”, cùng nút **Sai rồi** để sửa. Hệ thống ghi nhớ lựa chọn để lần sau đoán đúng.
- Phím tắt đổi hồ sơ nhanh.
- Đồng bộ với Windows: **chỉ đọc** trạng thái Focus và giờ yên lặng (qua `SHQueryUserNotificationState`) để island tuân theo. Không có API công khai để ép bật Focus của Windows, nên không hứa làm chiều ngược lại.

### 8.6 Nghiệm thu gói 4

- Test thuần cho bảng chính sách và các thuộc tính ở mục 8.4.
- Thử trên máy thật: phim toàn màn hình trong trình duyệt, VLC, ứng dụng Netflix; PowerPoint trình chiếu; game borderless; họp Teams, Zoom, Meet. Alt+Tab liên tục không làm island nhấp nháy. Bản tóm tắt sau mỗi hồ sơ đúng và đủ.
- Bốn kịch bản 2, 3, 4, 5 trong mục 2.5 qua.

**Việc cần bạn làm:** cung cấp danh sách game, trình phát phim và ứng dụng họp bạn thật sự dùng để thử; xác nhận cách Teams, Zoom, Meet hiện dấu vết chia sẻ màn hình trên máy của bạn.

## 9. Gói 5: giải trí, xem phim, nghe nhạc, chơi game

**Mục tiêu:** người xem phim, nghe nhạc, chơi game thấy island hữu ích mà không bao giờ bị làm phiền hay làm giật hình. Mọi tính năng dưới đây mặc định TẮT hoặc ở mức nhẹ nhất, bật qua onboarding hoặc Cài đặt.

### 9.1 Nhạc và media (nâng cấp module `media`)

- **Nguồn:** SMTC (Windows System Media Transport Controls) cho mọi trình phát hỗ trợ: Spotify, Apple Music, YouTube Music, trình duyệt, VLC, foobar2000. Chọn phiên (session) đang phát làm chính, các phiên khác nằm trong danh sách chuyển nhanh.
- **Bìa album và màu chủ đạo:** lấy màu từ bìa album, làm nền island và thanh tiến trình, có kiểm tra độ tương phản chữ (WCAG AA). Khi không có bìa, dùng icon theo ứng dụng.
- **Điều khiển:** phát/tạm dừng, trước/sau, tua, đổi âm lượng, thích bài (nếu SMTC của app hỗ trợ). Ẩn nút không được app hỗ trợ thay vì để nút chết.
- **Visualizer nhẹ:** chỉ dùng loopback âm thanh khi island đang mở rộng và nhìn thấy; tắt hoàn toàn khi đã thu gọn để tiết kiệm pin. Có tuỳ chọn tắt.
- **Lời bài hát (module `lyrics`):** giữ nguồn hiện có, thêm bộ nhớ đệm lời trên đĩa, chỉnh lệch thời gian bằng tay, và chỉ hiện lời ở trạng thái mở rộng. Không tự tải lời từ nguồn không rõ giấy phép; liệt kê rõ các nguồn đang dùng trong Cài đặt.
- **Âm lượng theo ứng dụng:** thanh trượt cho từng ứng dụng đang phát, qua Core Audio (`IAudioSessionManager2`), kèm tắt tiếng nhanh.
- **Thiết bị âm thanh:** đổi loa/tai nghe nhanh (đọc qua `IMMNotificationClient`); hiện pin tai nghe Bluetooth nếu Windows cung cấp. Đổi thiết bị mặc định bằng API không công khai thì phải ghi rõ là không chính thức và cho tắt.
- **Podcast và video trên trình duyệt:** chip hiện tên tab đang phát, bấm để về đúng tab (nếu có tiện ích mở rộng ở gói 2).

### 9.2 Chế độ xem phim

- Bật tự động qua hồ sơ Xem phim (gói 4) hoặc thủ công. Island ẩn hẳn khi phim đang phát toàn màn hình; chạm mép trên (hoặc phím tắt) mới hiện điều khiển nhỏ và số tin đang chờ.
- **Không điều khiển phát phim bằng cách giả lập phím vào cửa sổ khác.** Chỉ dùng SMTC. Nếu ứng dụng không hỗ trợ SMTC thì không hiện nút điều khiển.
- Sau khi phim tạm dừng quá 2 phút: có thể hiện tóm tắt tin đã nhận (nếu người dùng bật). Khi kết thúc: hiện bản tóm tắt.
- Chống giật hình: khi phát video toàn màn hình, island không được tạo composite nặng. Kiểm tra bằng đo khung hình của video khi island xuất hiện (mục tiêu: không rớt khung hình khi island hiện và ẩn).
- Cân nhắc báo cho người dùng khi Windows HDR đang bật: island phải hiển thị đúng độ sáng, không bị cháy hay xám (kiểm thử trên màn hình HDR thật nếu có).

### 9.3 Chơi game

**Nguyên tắc cứng:** không chèn DLL, không hook vào tiến trình game, không đọc bộ nhớ game, không dùng overlay chèn vào đồ hoạ. Nhiều game có chống gian lận và sẽ cấm. Mọi thứ chỉ dựa trên API công khai của hệ điều hành.

- **Nhận diện game:** như bảng hồ sơ ở gói 4. Quét thư viện Steam, Epic, Xbox, GOG (đọc file manifest, chỉ đọc) để có danh sách tên tiến trình. Người dùng thêm và loại bớt thủ công.
- **Trong lúc chơi:** island ẩn. Thông báo khẩn vào dạng chip nhỏ hoặc âm báo ngắn (người dùng chọn). Game chạy exclusive fullscreen thì không vẽ được lên trên; khi đó dùng âm báo và nói rõ giới hạn này trong Cài đặt. Gợi ý người dùng dùng borderless windowed nếu muốn thấy chip.
- **HUD hiệu năng (tuỳ chọn, mặc định tắt):** chỉ hiển thị khi island mở rộng bằng phím tắt: FPS qua ETW của hệ điều hành (theo cách PresentMon, không chèn vào game), nhiệt độ và tải CPU/GPU qua NVML/ADL hoặc API Windows. Ghi rõ: nếu thiếu quyền hoặc driver không hỗ trợ thì ẩn mục đó, không hiện số bịa. Đo mức tốn tài nguyên của chính HUD và giữ dưới 1% CPU.
- **Discord:** hiện ai đang nói trong kênh thoại và nút tắt mic, qua Discord RPC chính thức (cần người dùng cho phép ứng dụng; ghi rõ phạm vi quyền).
- **Nhắc nghỉ ngơi:** nhắc uống nước, nghỉ mắt sau X giờ, không làm gián đoạn giữa trận (chờ đến khi thoát game hoặc người dùng đang ở màn hình chờ nếu phát hiện được).
- **Tay cầm:** hỗ trợ điều khiển island bằng tay cầm khi ở desktop (XInput, chỉ khi không có game ở foreground).
- **Máy cầm tay (kiểu ROG Ally, Steam Deck chạy Windows):** hồ sơ riêng với nút lớn hơn, không cần chuột.
- **Bản tóm tắt sau game:** thời gian chơi, tin nhắn bỏ lỡ, thông báo quan trọng.

### 9.4 Đọc sách, học tập, sáng tạo (mở rộng đối tượng người dùng)

- **Học tập:** Pomodoro gắn môn học, thẻ ghi nhớ nhanh từ ghi chú, đếm ngược tới hạn nộp bài lấy từ lịch.
- **Sáng tạo (dựng phim, thiết kế, âm nhạc):** chip tiến độ render nếu ứng dụng cho tiến trình có thể đọc (qua thanh tiến trình trên taskbar hoặc hook CLI của Live Activity API ở gói 9); không đọc bộ nhớ ứng dụng.
- **Tải xuống và sao chép lớn:** chip tiến độ cho tải file (qua tiện ích mở rộng trình duyệt hoặc theo dõi thư mục tải) và sao chép file.

### 9.5 Nghiệm thu gói 5

- Phát video toàn màn hình 4K 60 khung hình trong 10 phút, island hiện và ẩn 20 lần: không rớt khung hình bất thường so với khi không có island.
- Chơi ít nhất 3 game (một game borderless, một exclusive fullscreen, một game có chống gian lận như Easy Anti-Cheat hoặc BattlEye): không bị cảnh báo hay chặn, không gây giật. Ghi lại kết quả từng game trong `NOTES/game-compat.md`.
- Nhạc: chuyển bài liên tục giữa Spotify, YouTube Music trong trình duyệt, VLC; island luôn đúng bài, bìa, tiến trình.
- Visualizer và HUD tắt thì không tốn CPU (đo bằng bộ đo ở gói 1).

**Việc cần bạn làm:** cung cấp danh sách game và ứng dụng giải trí bạn dùng, ít nhất một màn hình HDR hoặc tần số quét cao nếu có, và tài khoản Discord để thử.

## 10. Gói 6: nâng cấp theo dõi AI agent

**Mục tiêu:** giữ thế mạnh lớn nhất của Agent Island (duyệt quyền, theo dõi phiên) và làm nó an toàn, đáng tin, không làm hỏng luồng của agent. Đây là phần cần chú ý nhất về độ đúng đắn vì quyết định ở đây có tác động thật lên máy người dùng.

### 10.1 Sửa độ tin cậy luồng duyệt quyền

- **Timeout của hook:** hook `PermissionRequest` chờ island trả lời. Kiểm tra giá trị `timeout` mà installer ghi vào `settings.json` của Claude Code và `hooks.json` của Codex: phải đủ dài (≥ 600 giây) để người dùng kịp đọc, và phải có hành vi rõ khi hết giờ (trả về “hỏi lại trong terminal”, không tự cho phép, không tự từ chối).
- **Island tắt hoặc sập khi hook đang chờ:** hook phải phát hiện (kết nối 127.0.0.1:47631 thất bại hoặc đứt) và nhả quyền về terminal ngay lập tức. Viết test chặt cho đường này: island không chạy, đang khởi động, vừa sập giữa chừng, cổng bị chiếm.
- **Nhiều yêu cầu cùng lúc:** hàng đợi có thứ tự, hiện số “1/3”, duyệt hàng loạt có xác nhận, không để yêu cầu cũ bị chôn dưới yêu cầu mới.
- **Trả lời trùng:** nếu người dùng đã trả lời trong terminal trước, island phải tự đóng thẻ, không gửi quyết định muộn.
- **“Stale” nhầm:** rà lại ngưỡng đánh dấu phiên cũ. Một phiên đang chạy lệnh dài (build, test) không được bị gắn “ngừng” sai. Dùng tín hiệu từ hook (`PreToolUse` chưa có `PostToolUse` tương ứng) thay vì chỉ dùng thời gian.

### 10.2 “Luôn cho phép” an toàn

- Quy tắc cho phép luôn có **phạm vi** (dự án, thư mục, lệnh cụ thể), **hạn dùng** (phiên, 1 giờ, 1 ngày, vĩnh viễn có nhắc lại) và có thể xem, sửa, thu hồi trong một trang riêng.
- Không bao giờ tạo quy tắc rộng cho lệnh nguy hiểm: mở rộng `core/danger.ts` để phân loại (xoá hàng loạt, `git push --force`, `curl | sh`, đổi quyền, ghi ngoài thư mục dự án, đọc file bí mật, lệnh mạng ra ngoài). Lệnh nguy hiểm luôn cần xác nhận từng lần, và hiển thị cảnh báo rõ ràng kèm lý do.
- **Danh sách lệnh an toàn tự duyệt (tuỳ chọn, mặc định tắt):** ví dụ chỉ đọc (`git status`, `ls`). Người dùng bật rõ ràng và xem được danh sách.
- **Nhật ký quyết định:** ghi lại mọi quyết định (thời gian, agent, lệnh đã được che bí mật, kết quả, ai duyệt: island, điện thoại hay terminal). Có thể xuất, mặc định lưu cục bộ 30 ngày.

### 10.3 Thêm agent bằng một lớp trừu tượng (`AgentAdapter`)

Hiện tại Claude Code và Codex được xử lý riêng. Tạo giao diện chung `AgentAdapter` (cách cài hook, chuẩn hoá sự kiện, cách trả lời quyền, đọc mức dùng) và đăng ký các adapter qua registry, để thêm agent mới chỉ cần thêm một adapter, không sửa reducer. Thứ tự đề xuất, **chỉ làm khi xác nhận tài liệu chính thức của từng công cụ có cơ chế hook hoặc sự kiện**:

- Gemini CLI, Cursor (agent), GitHub Copilot CLI, OpenCode, Aider.
- Nếu một công cụ không có hook chính thức, chỉ hỗ trợ ở mức theo dõi tiến trình và thông báo hoàn tất qua tiến trình, ghi rõ là hạn chế. Không đọc màn hình hay bắt phím để đoán.

### 10.4 Chạy trong WSL2, SSH, container

- Agent chạy trong WSL2 hoặc máy từ xa: hook gửi sự kiện tới island qua kênh có xác thực (token riêng cho mỗi môi trường, TLS hoặc đường hầm SSH). Không mở cổng lắng nghe ra mạng nếu không cần. Đọc kỹ cách WSL2 truy cập `localhost` của Windows (chế độ mirrored hay NAT) và xử lý cả hai.
- Hiện rõ nhãn môi trường (WSL: Ubuntu, ssh: máy-chủ) trên thẻ phiên.

### 10.5 Trải nghiệm phiên

- **Chuyển sang đúng cửa sổ:** bấm một phiên thì đưa terminal hoặc IDE tương ứng lên trước, kể cả khi có nhiều màn hình. Kiểm tra khi cửa sổ đã đóng thì hiện lời giải thích rõ ràng.
- **Tóm tắt khi xong:** một dòng kết quả thật (thành công, lỗi, cần bạn quyết định), số file thay đổi, thời gian chạy. Không bịa; nếu hook không đưa đủ dữ liệu thì chỉ hiện điều có thật.
- **Cảnh báo ngữ cảnh và hạn mức:** cảnh báo khi cửa sổ ngữ cảnh ≥ 80% (nếu dữ liệu có sẵn), hiện mức dùng và thời điểm reset, ghi rõ nguồn dữ liệu và độ trễ. Kiểm tra lại cách đọc `core/usage` còn đúng với phiên bản công cụ mới nhất.
- **Nhiều phiên và nhiều dự án:** nhóm theo dự án, ghim, đặt tên, ẩn phiên cũ, lọc “cần tôi”.
- **Cảnh báo bất thường:** agent lặp lệnh lỗi nhiều lần, chạy quá lâu không tiến triển, hoặc tiêu hạn mức nhanh.

### 10.6 Trợ lý trò chuyện

- **Rà quyền riêng tư dữ liệu gửi cho CLI:** hộp thoại trợ lý chỉ được gửi cho Claude hoặc Codex những gì người dùng chủ động chọn (hiển thị rõ “sẽ gửi: …”). Lọc mã OTP, mật khẩu, mã khôi phục, số thẻ, token trước khi đưa vào ngữ cảnh. Tin nhắn riêng tư từ hộp thư chỉ vào ngữ cảnh khi người dùng bật và chọn từng mục.
- **Quyền hạn của CLI mà trợ lý gọi:** xác nhận trợ lý chạy ở chế độ chỉ đọc hoặc với danh sách công cụ bị hạn chế, không thể sửa file hay chạy lệnh ngoài ý muốn. Với Codex, kiểm tra sandbox thực sự có hiệu lực và ghi rõ trong Cài đặt.
- **Hành động có tác dụng ngoài (gửi tin, tạo sự kiện, gửi email):** trợ lý chỉ soạn nháp; người dùng xem và xác nhận trên island rồi mới gửi. Không tự gửi.
- **Phản hồi nhanh:** hiện chữ ngay khi nhận (streaming), có nút dừng, có trạng thái lỗi và thử lại rõ ràng; thiếu CLI hoặc chưa đăng nhập thì hướng dẫn từng bước thay vì lỗi trống.

### 10.7 Duyệt trên điện thoại

Xem mục 14.3 (siết bảo mật ghép đôi). Ở đây chỉ nêu yêu cầu chức năng: thông báo đẩy khi có yêu cầu quyền, duyệt hoặc từ chối nhanh, hiện lệnh đã che bí mật, tự hết hạn khi hook đã hết giờ, và không bao giờ cho phép lệnh nguy hiểm chỉ bằng một chạm mà không có xác nhận thứ hai.

### 10.8 Nghiệm thu gói 6

- Test mô phỏng đủ các tình huống ở mục 10.1, kể cả island sập giữa chừng: agent luôn rơi về terminal, không treo, không tự cho phép.
- Thử với Claude Code và Codex thật ở phiên bản mới nhất, ghi lại phiên bản trong `NOTES/agent-compat.md`.
- Fuzz máy chủ hook (đầu vào lỗi, quá lớn, sai kiểu): không sập, không rò bí mật vào log.
- Mỗi adapter mới có bộ test chuẩn hoá sự kiện riêng.

**Việc cần bạn làm:** cho biết agent nào bạn thật sự dùng (để ưu tiên), cung cấp môi trường WSL2 hoặc SSH để thử, và xác nhận chính sách “Luôn cho phép” bạn muốn (phạm vi và hạn mặc định).

## 11. Gói 7: giao diện, icon, chuyển động kiểu iPhone cho laptop

**Mục tiêu:** đẹp, sạch, “mục nào ra mục đó”, mượt như iPhone nhưng dùng tốt bằng chuột, bàn phím, touchpad và cả màn hình cảm ứng. Không phải sao chép Apple: học nguyên tắc (hệ thống chuyển động, phân cấp, nhất quán), tự thiết kế icon và hình dáng riêng, không dùng tài sản của Apple.

### 11.1 Kiến trúc thông tin: 3 tầng, không trộn lẫn

| Tầng | Chứa gì | Khi nào hiện |
| --- | --- | --- |
| **Live (Đang diễn ra)** | Việc đang xảy ra ngay lúc này: nhạc, cuộc gọi, đồng hồ đếm, tiến trình agent, yêu cầu quyền, họp sắp tới | Tự hiện theo mức ưu tiên, tự thu gọn khi hết |
| **Inbox (Hộp thư hợp nhất)** | Tin nhắn, thông báo, lịch, bỏ lỡ, theo nguồn và ưu tiên (gói 2) | Khi người dùng mở, hoặc có tin mới cần chú ý |
| **Tools (Công cụ)** | Launcher, ghi chú, clipboard, shelf, tìm kiếm, cài đặt | Khi người dùng chủ động gọi |

Quy tắc chống rối:

- Dock/tab chỉ hiện những mục **có nội dung hoặc người dùng đã bật**. Không hiện tab trống. Mỗi người dùng có thể ghim, ẩn, sắp xếp tab.
- Một thời điểm chỉ một hoạt động chính ở trạng thái mở rộng. Hoạt động khác thu về dạng chip hoặc bong bóng phụ.
- Mỗi màn hình có một hành động chính nổi bật, các hành động phụ để dưới menu “…”.
- Văn bản tối đa 2 dòng ở thẻ; nội dung dài vào màn hình chi tiết. Không cuộn trong cuộn.
- Tất cả tính năng chưa dùng nằm trong Cài đặt, bật dần khi cần (onboarding gợi ý theo nghề, mục 16).

### 11.2 Trạng thái island và chuyển động

Bốn trạng thái: **Ẩn**, **Gọn (pill)**, **Mở vừa**, **Mở rộng**. Thêm **Hai bong bóng** (kiểu iPhone khi có hai hoạt động, ví dụ nhạc và đồng hồ) khi đủ chỗ.

- Dùng hệ thống chuyển động tập trung (một file token): lò xo (spring) cho thay đổi kích thước, thời lượng 220 đến 380 ms tuỳ khoảng cách; nội dung chuyển bằng cross-fade kèm mờ nhẹ (blur) và dịch chuyển rất ngắn; không bao giờ để chữ nhảy khi kích thước đổi (giữ lề cố định, đo trước khi động).
- Chỉ animate `transform` và `opacity`. Không animate `width`, `height`, `box-shadow`, `filter: blur` lớn liên tục. Với kích thước, dùng `transform: scale` có bù trừ nội dung hoặc FLIP; nếu cần đổi cỡ cửa sổ thật thì làm một lần, không mỗi khung hình.
- Có **Giảm chuyển động**: theo `prefers-reduced-motion` và cài đặt riêng; thay lò xo bằng fade ngắn 120 ms.
- Rung nhẹ, âm thanh tinh tế tuỳ chọn (mặc định tắt âm, chỉ bật cho việc khẩn).
- Có kiểm thử trực quan từng trạng thái và từng chuyển tiếp (gói 11).

### 11.3 Hệ thống thiết kế (design system)

- Tạo `src/renderer/design/` gồm token (màu, cỡ chữ, khoảng cách, bo góc, bóng, thời lượng, easing) và các thành phần dùng chung (`Button`, `IconButton`, `Chip`, `Toggle`, `Slider`, `Card`, `List`, `Sheet`, `Tooltip`). Mọi màn hình chỉ dùng thành phần này, cấm giá trị màu và kích thước viết cứng.
- **Lưới 8 điểm** (4 điểm cho chi tiết nhỏ). Bo góc liên tục (squircle gần đúng bằng `border-radius` lớn hoặc `corner-shape` khi có).
- **Chữ:** Segoe UI Variable (Windows 11), dự phòng Segoe UI. Thang chữ rõ ràng (caption 11, body 13, title 15, headline 18, display 24). Số dùng tabular figures cho đồng hồ và đếm.
- **Màu:** nền island tối gần đen (phù hợp viền màn hình), màu nhấn theo ngữ cảnh (nhạc lấy màu bìa album, lịch theo màu lịch, cảnh báo đỏ/cam/vàng/xanh có ý nghĩa nhất quán). Chế độ sáng và tối, theo hệ thống; kiểm tra độ tương phản AA (4.5:1 cho chữ thường, 3:1 cho chữ lớn và icon).
- **Vật liệu:** có thể dùng nền mờ kiểu acrylic ở trang cài đặt, nhưng giữ island **đặc** để dễ đọc và đỡ tốn GPU.

### 11.4 Icon và nút chuyên nghiệp

- **Thay toàn bộ emoji và ký tự (⏯ ⏭ ⚠ …) bằng một bộ icon vector đồng nhất** (SVG, lưới 24 px, nét 1.5 hoặc 2 px, đầu nét bo tròn, có biến thể đặc và viền). Có thể dùng bộ có giấy phép rõ ràng như Lucide hoặc Phosphor (ISC/MIT), hoặc tự vẽ; ghi nguồn và giấy phép trong `THIRD_PARTY_LICENSES`. Không dùng icon của Apple (SF Symbols) vì giấy phép chỉ cho nền tảng Apple.
- Icon ứng dụng/nguồn (Gmail, Zalo, Telegram …) lấy từ chính ứng dụng qua đường dẫn exe hoặc AUMID; khi không có, dùng chữ cái đầu trên nền màu ổn định theo tên. Không nhúng logo thương hiệu có bản quyền vào repo.
- **Nút:** mục tiêu chạm tối thiểu 44×44 px (nhỏ hơn cho chuột thì vẫn có vùng bấm 44 px), trạng thái rõ: mặc định, rê chuột, nhấn (co nhẹ 0.96), vô hiệu, đang tải, lỗi. Vòng focus bàn phím rõ ràng (2 px, tương phản cao).
- **Nhãn:** nút chỉ có icon phải có tooltip và `aria-label`. Nút nguy hiểm (từ chối, xoá) dùng màu đỏ nhẹ, có xác nhận khi không hoàn tác được.

### 11.5 Tương tác phù hợp laptop

- **Chuột:** rê vào mép trên để mở (có độ trễ nhỏ chống mở nhầm, vùng nóng chỉnh được), nhấp để mở rộng, nhấp ngoài hoặc Esc để thu, cuộn chuột để đổi âm lượng khi rê lên khối nhạc.
- **Touchpad:** vuốt hai ngón ngang để đổi tab, vuốt xuống để mở rộng, vuốt lên để thu. Chỉ bật cử chỉ khi con trỏ đang ở trên island, tránh xung đột với cử chỉ của Windows. Nếu Electron không nhận được wheel/gesture mượt, ghi rõ giới hạn.
- **Cảm ứng:** nhấn giữ để xem nhanh (peek), kéo để thu.
- **Bàn phím:** phím tắt toàn cục chỉnh được và phát hiện xung đột; có thể điều khiển hoàn toàn bằng bàn phím (Tab, mũi tên, Enter, Esc, phím chữ cho hành động chính).
- **Nhiều màn hình và DPI:** island nằm trên màn hình người dùng chọn (chính, đang dùng chuột, hoặc cố định), cập nhật khi cắm rút màn hình, tỷ lệ 100% đến 250%, màn hình mix DPI.
- **Vị trí tuỳ biến:** giữa trên (mặc định), lệch trái hoặc phải, thấp xuống để né webcam hoặc notch thật của laptop, có tuỳ chọn “đẩy cửa sổ xuống” (AppBar, gói 1) để không che nội dung.

### 11.6 Trạng thái trống, tải, lỗi

Mỗi màn hình phải có ba trạng thái được thiết kế: **trống** (câu ngắn gọn và một hành động hữu ích), **đang tải** (khung xương, không spinner chung chung), **lỗi** (nói rõ chuyện gì xảy ra, cách sửa, nút “Thử lại”). Không bao giờ hiện lỗi thô hay màn hình trắng.

### 11.7 Truy cập (accessibility)

- Tương thích Narrator và UI Automation: vùng thông báo trực tiếp (`aria-live`) phân mức lịch sự (polite) và khẩn (assertive), vai trò và nhãn đúng.
- Chế độ tương phản cao của Windows (`forced-colors`), phóng chữ theo cài đặt hệ thống đến 200%, không phụ thuộc chỉ vào màu để truyền nghĩa.
- Người dùng không dùng chuột: mọi thao tác có phím tắt. Lưu ý cửa sổ island `focusable:false`: cần cơ chế nhận phím riêng khi người dùng chủ động “tập trung vào island” (ví dụ phím tắt toàn cục chuyển tạm sang `focusable:true` rồi trả về), và phải kiểm thử kỹ để không cướp focus khỏi ứng dụng đang dùng.

### 11.8 Nghiệm thu gói 7

- Chụp ảnh chuẩn (visual regression) cho từng trạng thái, từng tab, sáng và tối, 100% và 200% DPI, tiếng Việt và tiếng Anh (độ dài chữ khác nhau không vỡ bố cục).
- Đo khung hình khi chuyển trạng thái: đạt ngân sách ở mục 3. Không có chữ nhảy, không nhấp nháy khi đổi kích thước.
- Không còn emoji hay ký tự đặc biệt dùng làm icon (có kiểm tra tự động bằng regex trong CI).
- Người dùng mới không cần hướng dẫn vẫn mở được hộp thư, tắt thông báo, đổi hồ sơ trong 30 giây (kiểm thử với ít nhất 3 người thật nếu có thể).
- Kiểm tra độ tương phản và Narrator cho các màn hình chính.

**Việc cần bạn làm:** chọn phong cách màu và bộ icon bạn thích sau khi xem 2 đến 3 bản thử do AI dựng; cho biết kích thước màn hình và tỷ lệ DPI của các máy bạn dùng; nếu có thể, nhờ vài người ở các ngành khác nhau thử và phản hồi.

## 12. Gói 8: công cụ làm việc và Launcher

**Mục tiêu:** giúp người đi làm, sinh viên, người sáng tạo xử lý việc nhỏ ngay trên island mà không phải mở thêm cửa sổ. Mỗi công cụ phải nhanh (mở dưới 150 ms), dùng được bằng bàn phím, và không chiếm tài nguyên khi không dùng.

### 12.1 Launcher và bảng lệnh (command palette)

- Phím tắt toàn cục (mặc định `Alt+Space`, chỉnh được, báo xung đột). Một ô nhập duy nhất, kết quả gộp theo nhóm: ứng dụng, file gần đây, lệnh của island, hộp thư, lịch, ghi chú, clipboard, tính toán, đổi đơn vị, giờ các múi giờ.
- Tìm mờ (fuzzy) có xếp hạng theo mức dùng gần đây. Chỉ mục (index) tạo nền, ưu tiên thấp, có thể tắt và chọn thư mục. Không quét ổ đĩa mà người dùng không cho phép.
- Lệnh nhanh có tiền tố: ` >  ` lệnh island, ` =  ` tính toán, ` t  ` thêm việc, ` n  ` ghi chú, ` m  ` soạn tin nháp, ` c  ` tạo sự kiện lịch (soạn trước, xác nhận mới gửi).
- Kết quả hiển thị tối đa 8 dòng, không cuộn trong cuộn. Phím mũi tên, Enter, `Ctrl+Enter` cho hành động phụ, Esc đóng.

### 12.2 Tập trung và việc cần làm

- **Focus session:** gộp Pomodoro hiện có với tên việc đang làm, danh sách ứng dụng bị chặn thông báo (qua hồ sơ Tập trung ở gói 4), đếm thời gian tập trung theo ngày, thống kê tuần gọn. Mặc định không khóa người dùng khỏi ứng dụng nào.
- **Việc cần làm:** đọc và đánh dấu xong từ Google Tasks và Microsoft To Do (mục 7.6), thêm việc nhanh bằng launcher, gắn với phiên focus và sự kiện lịch.
- **Nhắc theo thời gian hoặc theo ngữ cảnh:** nói “nhắc tôi 3 giờ chiều” hoặc “nhắc khi tôi mở VS Code”. Chỉ dùng điều kiện mở ứng dụng, không dùng vị trí.

### 12.3 Ghi chú và ghi nhanh

- Ghi nhanh bằng phím tắt: ô nhập nhỏ, lưu ngay không cần đặt tên, gắn thẻ tự động theo ứng dụng đang dùng (người dùng tắt được).
- Lưu cục bộ dạng Markdown, mở được bằng app khác; xuất nhanh sang thư mục người dùng chọn. Không đồng bộ đám mây nếu người dùng chưa chọn.
- Ghi âm giọng nói thành ghi chú (module `voice` và whisper.cpp hiện có): chạy cục bộ, nút bắt đầu và dừng rõ ràng, báo hiệu đang ghi bằng chấm đỏ trên island. Không ghi âm khi người dùng chưa bấm.

### 12.4 Clipboard và Shelf

- Lịch sử clipboard: giới hạn số mục và thời gian giữ, **tự bỏ qua nội dung từ trình quản lý mật khẩu** (nhận diện cờ `ExcludeClipboardContentFromMonitorProcessing` và định dạng ẩn của Windows, cùng danh sách ứng dụng loại trừ), không lưu mục trông giống mật khẩu hoặc mã OTP, mã hoá cục bộ.
- Hành động nhanh trên mục: dán dạng văn bản thuần, ghim, xoá, tìm kiếm.
- Shelf (khay tạm kéo thả file): kéo file vào island để giữ tạm rồi kéo ra thả vào ứng dụng khác, tự dọn sau thời gian đặt, hiển thị dung lượng. Không sao chép file lớn nếu chỉ cần giữ tham chiếu (chọn “giữ đường dẫn” hoặc “sao chép”).

### 12.5 Công cụ nhanh cho từng nhóm người dùng

Các mục này bật theo hồ sơ onboarding (mục 16), không hiện mặc định:

| Nhóm | Công cụ gợi ý |
| --- | --- |
| Lập trình | Trạng thái build và CI (qua Live Activity API), phiên agent, chuyển repo, mở nhanh terminal |
| Văn phòng | Hôm nay (lịch và việc), chuẩn bị họp, soạn nháp trả lời, đồng hồ nhiều múi giờ |
| Học sinh, sinh viên | Hạn nộp bài, thẻ ghi nhớ, Pomodoro theo môn |
| Sáng tạo | Tiến độ render, bảng màu nhanh (chọn màu từ màn hình bằng EyeDropper), chụp màn hình |
| Người chơi game | Hồ sơ Game, HUD, Discord (gói 5) |
| Người xem phim và nghe nhạc | Media và lời bài hát, hồ sơ Xem phim |

### 12.6 Nghiệm thu gói 8

- Launcher mở trong dưới 150 ms từ khi nhấn phím tắt (đo ở trạng thái lạnh và nóng), 60 khung hình khi gõ tìm.
- Test clipboard: nội dung từ KeePass, Bitwarden, 1Password không bao giờ bị lưu; kiểm tra bằng thao tác thật.
- Shelf: kéo thả file thật vào Explorer, Outlook, trình duyệt, không mất file.
- Mỗi công cụ không dùng thì không tốn CPU (đo ở gói 1).

**Việc cần bạn làm:** cho biết 5 việc bạn hay làm nhất hằng ngày để AI ưu tiên công cụ phù hợp; xác nhận phím tắt bạn muốn.

## 13. Gói 9: Live Activity API và plugin

**Mục tiêu:** để bất kỳ công cụ nào (CI, Jira, Home Assistant, OBS, script của người dùng) đẩy trạng thái lên island theo một chuẩn chung, an toàn, thay vì mỗi thứ là một module viết cứng. Đây là cách giúp sản phẩm “không lỗi thời”: hệ sinh thái mở rộng mà lõi vẫn gọn.

### 13.1 Mô hình Live Activity

Một activity là một đối tượng JSON có schema cố định (kiểm tra bằng JSON Schema, từ chối nếu sai):

- `id` (ổn định, để cập nhật tiếp), `source` (tên plugin), `kind` (`progress`, `timer`, `status`, `list`, `alert`), `title`, `subtitle`, `icon` (tên trong bộ icon, hoặc dữ liệu SVG đã được làm sạch), `progress` (0 đến 1 hoặc không xác định), `endsAt`, `actions` (tối đa 3, mỗi cái có `id` và nhãn), `priority` (chỉ chọn trong `low`, `normal`, `high`; mức khẩn do người dùng cấp quyền), `expiresIn` (bắt buộc, giây, tối đa 24 giờ), `privacy` (`public`, `private`: nội dung `private` bị ẩn khi chia sẻ màn hình).
- Giới hạn kích thước (ví dụ 4 KB mỗi activity), số activity mỗi plugin (ví dụ 5), tần suất cập nhật (ví dụ 2 lần mỗi giây). Vượt giới hạn thì loại bỏ và ghi log, không làm treo island.
- Activity tự hết hạn khi quá `expiresIn`; plugin chết thì activity biến mất, không để “ma” trên island.
- Nội dung luôn hiển thị như văn bản thuần (không HTML), icon SVG phải qua bộ lọc (không script, không tham chiếu ngoài).

### 13.2 Cách gửi vào

| Đường | Dùng cho | Ghi chú |
| --- | --- | --- |
| Máy chủ cục bộ HTTP và WebSocket | Công cụ chạy trên máy | Chỉ nghe `127.0.0.1`, mỗi plugin một **token** riêng do người dùng cấp, token có thể thu hồi, giới hạn tốc độ |
| Lệnh `island push` (CLI nhỏ) | Script, CI, cron | Đọc token từ biến môi trường hoặc tệp cấu hình; ví dụ `island push --title "Build" --progress 0.4 --expires 600` |
| Đường dẫn `island://` | Liên kết bấm từ ứng dụng hoặc trình duyệt | Chỉ mở màn hình, **không** thực hiện hành động có hại; mọi hành động cần xác nhận |
| Gói kèm manifest | Plugin phát hành chính thức | Xem 13.3 |

Không được dùng cổng này để điều khiển máy (chạy lệnh, đọc file). Cổng chỉ nhận dữ liệu hiển thị và trả về lựa chọn người dùng đã bấm.

### 13.3 Manifest và quyền

- Mỗi plugin có `manifest.json`: tên, phiên bản, tác giả, mô tả, các quyền xin (đọc hộp thư không có; chỉ như `liveActivity.write`, `notifications.write`, `network` tới tên miền cụ thể, `actions.callback`).
- Màn hình cấp quyền rõ ràng, người dùng xem và thu hồi trong Cài đặt. Mặc định plugin **không** có quyền gì; quyền nhạy cảm (mạng ra ngoài, nhận phản hồi hành động) cần bật riêng.
- Plugin chạy **tách tiến trình** (utility process hoặc worker không có Node), giao tiếp qua kênh IPC có kiểm tra schema, không truy cập trực tiếp hệ thống tệp hay mạng ngoài những gì manifest cho phép. Nếu chưa làm được cách ly thật, **ghi rõ giới hạn** và chỉ cho phép plugin dữ liệu thuần (chỉ gửi activity qua API), không cho chạy mã tuỳ ý.
- Plugin lỗi hoặc treo: tự khởi động lại tối đa vài lần rồi tắt, hiện lý do, không kéo theo island.

### 13.4 Tích hợp mẫu (làm để chứng minh API, mỗi cái nhỏ và tuỳ chọn)

- **CI:** GitHub Actions và GitLab (qua webhook gửi tới script cục bộ hoặc CLI trên máy chạy build), hiện tiến độ và kết quả.
- **Quản lý công việc:** Jira, Linear: số việc được giao cho tôi, việc sắp đến hạn (dùng API chính thức, token của người dùng).
- **Nhà thông minh:** Home Assistant (WebSocket API chính thức): bật tắt, cảnh báo.
- **Phát trực tiếp và quay:** OBS (obs-websocket): đang ghi hình, đang phát, thời gian.
- **Giao hàng, chuyến bay, tải xuống:** qua CLI hoặc script người dùng viết; tải xuống theo dõi thư mục.

Mỗi tích hợp có tài liệu ngắn (cách cấu hình, quyền cần, cách gỡ) trong `docs/integrations/`.

### 13.5 Tài liệu cho nhà phát triển

- `docs/live-activity-api.md` với schema, ví dụ bằng curl, PowerShell, Python, Node; bảng mã lỗi; giới hạn.
- Gói mẫu tối thiểu (`examples/`) và test hợp đồng (contract test) đảm bảo thay đổi API không làm hỏng plugin cũ (đánh số phiên bản API, giữ tương thích ngược ít nhất một phiên bản chính).

### 13.6 Nghiệm thu gói 9

- Fuzz và kiểm thử đầu vào xấu (quá lớn, sai kiểu, tần suất cao, token sai hoặc đã thu hồi): island vẫn mượt, không sập, không lộ thông tin.
- Một plugin bị thu hồi quyền thì activity của nó biến mất ngay.
- Từ lúc chạy `island push` đến lúc hiện trên island dưới 200 ms.
- Ít nhất 2 tích hợp mẫu chạy được từ đầu đến cuối với dịch vụ thật hoặc giả lập, ghi rõ cái nào đã thử thật.

**Việc cần bạn làm:** chọn 2 đến 3 tích hợp bạn thực sự dùng để làm trước; cung cấp token thử (cấp riêng, quyền tối thiểu) hoặc tài khoản thử cho các dịch vụ đó. Không gửi token thật vào repo hay prompt.

## 14. Gói 10: bảo mật, riêng tư, cập nhật, ký số

**Mục tiêu:** sản phẩm đọc thông báo, thư và lịch của người dùng nên phải đáng tin hơn mức “tạm được”. Phần này có nhiều rủi ro nhất nếu bỏ qua. Làm xong trước khi phát hành bản công khai.

### 14.1 Cập nhật tự động an toàn

- `UPDATE_PUBLIC_KEY` đang để trống nên hiện chỉ kiểm SHA-256, mà hash đó tải về cùng nguồn với file nên **không chống được kẻ tấn công thay cả hai**. Triển khai chữ ký **Ed25519** thật: khoá riêng giữ ngoài repo (offline hoặc trong kho bí mật của CI), khoá công khai nhúng vào bản build, kiểm chữ ký của file manifest và file cài trước khi chạy. Khi chữ ký sai hoặc thiếu thì từ chối, không có chế độ “bỏ qua” trong bản phát hành.
- Chống hạ cấp (rollback attack): manifest có số phiên bản tăng dần và thời hạn hiệu lực; từ chối bản cũ hơn bản đang chạy trừ khi người dùng tự chọn.
- Chỉ tải qua HTTPS từ miền cố định. Hiện thông báo cập nhật trước khi cài, cho phép hoãn, giữ lại bản cũ để quay lại nếu bản mới lỗi khởi động (kiểm tra sức khoẻ sau cập nhật, tự rollback sau 2 lần crash liên tiếp).
- Viết hướng dẫn tạo và bảo quản khoá, và quy trình xoay khoá khi nghi lộ (phải cập nhật được dù khoá cũ bị thu hồi: dự trù khoá phụ).

### 14.2 Ký mã (code signing)

- Bản cài hiện chưa ký nên SmartScreen cảnh báo và nhiều người dùng sẽ bỏ cuộc. Chỉ dùng cách miễn phí (xem mục 19.2): nộp đơn xin SignPath Foundation, chương trình ký mã miễn phí cho dự án mã nguồn mở có giấy phép OSI, kho mã công khai và build trên CI công khai; dự án GPL-3.0-or-later đủ điều kiện về giấy phép. Không mua chứng chỉ OV hay EV, không dùng dịch vụ ký trả phí. Ký cả file cài, file thực thi chính và native helper, có dấu thời gian (timestamp).
- Ghi rõ trong `docs/release.md` cách ký trong CI mà **không** để khoá hay token trong repo. Trong lúc chờ đơn được duyệt (hoặc nếu bị từ chối), bản phát hành vẫn chạy được: ghi rõ trên trang tải là chưa ký, hướng dẫn bấm "Thông tin thêm, Vẫn chạy" của SmartScreen, và cách kiểm tra SHA-256 cùng chữ ký Ed25519 của chính dự án. Không giả vờ là đã ký. Chữ ký Ed25519 của cơ chế cập nhật (mục 14.1) miễn phí và không phụ thuộc chứng chỉ Windows.

### 14.3 Duyệt quyền trên điện thoại (siết bảo mật ghép đôi)

Hiện tính năng này mở kênh trong mạng LAN để duyệt quyền của agent. Một quyết định “cho phép chạy lệnh” là quyền thực thi trên máy người dùng nên phải coi như cổng nhạy cảm nhất của sản phẩm.

- **Ghép đôi một lần:** mã ghép sinh ngẫu nhiên, dùng một lần, hết hạn sau 2 phút, hiện trên island và nhập hoặc quét bằng điện thoại. Sau ghép tạo khoá riêng cho từng thiết bị.
- **Mã hoá và xác thực hai chiều:** TLS với chứng chỉ tự ký được ghim (pinning) trong lúc ghép, hoặc kênh Noise protocol; không dùng HTTP trần trong LAN. Mỗi yêu cầu duyệt gắn với `nonce` và thời hạn ngắn để chống phát lại.
- **Danh sách thiết bị:** xem, đặt tên, thu hồi từng thiết bị; thu hồi có hiệu lực ngay và đóng mọi phiên.
- **Phạm vi:** chỉ nghe trên giao diện mạng người dùng chọn (không mặc định 0.0.0.0), tắt khi chưa ghép thiết bị nào, cảnh báo khi đang ở mạng công cộng (nhận diện profile mạng công cộng của Windows).
- **Chống lạm dụng:** giới hạn tốc độ thử, khoá tạm sau nhiều lần sai, ghi nhật ký mọi kết nối và quyết định.
- **Lệnh nguy hiểm:** không cho duyệt chỉ bằng một chạm trên điện thoại, cần xác nhận lần hai (ví dụ nhập số hoặc giữ nút), hoặc buộc quay lại máy tính.
- **Không hứa hẹn quá mức** về “bảo mật tuyệt đối” trong giao diện hay tài liệu. Mô tả đúng mô hình đe doạ: bảo vệ khỏi người cùng mạng, không bảo vệ khi điện thoại bị chiếm.
- Nếu không thể làm đủ các điều trên, **tắt tính năng theo mặc định** và ghi rõ trong tài liệu.

### 14.4 Dữ liệu nhạy cảm

- Mở rộng `core/redact.ts`: khoá API (mẫu của nhiều nhà cung cấp), JWT, chuỗi kết nối cơ sở dữ liệu, khoá riêng, mã OTP 4 đến 8 chữ số trong tin nhắn, số thẻ (kiểm Luhn), số tài khoản. Kiểm bằng bộ test có dữ liệu giả; theo dõi tỷ lệ bỏ sót và dương tính giả, ghi vào `NOTES/redact-eval.md`.
- **Tin nhắn có mã OTP:** hiện “Mã xác thực từ Ngân hàng A” kèm nút sao chép, che mã khi đang chia sẻ màn hình, không lưu mã vào hộp thư lâu dài, không đưa vào trợ lý AI, tự xoá sau vài phút.
- Nhật ký (log) chỉ chứa siêu dữ liệu đã che; không ghi nội dung tin nhắn hay lệnh còn bí mật vào file log.
- Đưa dữ liệu ra ngoài (gửi vào CLI của AI, tới điện thoại, đồng bộ) luôn qua bộ lọc này và có chỉ báo rõ trên giao diện.

### 14.5 Quyền và dữ liệu cá nhân

- Mỗi nguồn dữ liệu (thông báo Windows, Gmail, Lịch, Graph, Telegram, tiện ích trình duyệt) có công tắc riêng, mặc định tắt, giải thích bằng ngôn ngữ thường: đọc gì, lưu ở đâu, lưu bao lâu.
- Cơ sở dữ liệu cục bộ mã hoá bằng khoá bảo vệ qua `safeStorage` (DPAPI), thời hạn giữ và dung lượng tối đa chỉnh được, nút **“Xoá toàn bộ dữ liệu của tôi”** và **“Xuất dữ liệu”**. Token OAuth lưu bằng `safeStorage`, không đặt trong file cấu hình thường.
- **Không có telemetry**, không gọi ra ngoài nếu người dùng chưa bật tính năng cần mạng. Trang “Island đang kết nối tới đâu” liệt kê mọi kết nối mạng ra ngoài.
- OAuth: tối thiểu quyền (scope chỉ đọc nếu có thể), thông báo rõ khi cần quyền ghi, có nút ngắt kết nối và thu hồi token ở phía nhà cung cấp. Khi dùng client ID của riêng người dùng, ghi hướng dẫn tạo từng bước (vì ứng dụng Google ở chế độ thử nghiệm có refresh token hết hạn sau 7 ngày).
- Tuân thủ luật bảo vệ dữ liệu cá nhân hiện hành khi phát hành rộng; có chính sách quyền riêng tư viết bằng ngôn ngữ đơn giản. Cần tham khảo ý kiến pháp lý khi phát hành thương mại, vì luật thay đổi.

### 14.6 Chuỗi cung ứng và độ cứng của ứng dụng

- Quét lỗ hổng phụ thuộc (`npm audit`, Dependabot hoặc Renovate), ghim phiên bản, kiểm giấy phép phù hợp GPL-3.0-or-later, cập nhật Electron đều đặn (lỗ hổng Chromium cần vá nhanh), SBOM kèm mỗi bản phát hành.
- Cứng hoá Electron: `contextIsolation`, `sandbox`, tắt `nodeIntegration` trong renderer, CSP chặt, chặn điều hướng và `window.open` lạ, kiểm tra nguồn IPC (`senderFrame`), danh sách IPC trắng, bật các `Fuses` của Electron (tắt `RunAsNode`, tắt `--inspect`, bật chỉ tải từ `asar`), không tải nội dung từ xa vào cửa sổ có quyền.
- Máy chủ hook chỉ nghe `127.0.0.1`, xác thực bằng token trong tiêu đề, giới hạn kích thước và tốc độ, kiểm tra `Host` và `Origin` để chống DNS rebinding và trang web độc hại gọi vào `localhost`.
- Native helper: kiểm tra chữ ký trước khi chạy, kênh named pipe chỉ cho đúng người dùng truy cập (ACL), không nhận lệnh từ tiến trình khác.

### 14.7 Nghiệm thu gói 10

- Bản cập nhật có chữ ký sai, thiếu chữ ký, cũ hơn bản đang chạy, hay bị thay giữa đường đều bị từ chối (có test tự động và một lần thử thủ công).
- Thử ghép đôi, thu hồi, phát lại yêu cầu cũ, kết nối từ máy lạ cùng mạng: đều bị chặn hoặc ghi log đúng.
- Bộ test redact đạt tỷ lệ phát hiện đề ra (mục tiêu 99% với dữ liệu giả có định dạng đã biết) và có số dương tính giả được ghi nhận.
- Chạy công cụ quét (Electronegativity hoặc tương đương, `npm audit`) không còn lỗi mức cao chưa xử lý; danh sách còn lại có giải thích.
- Đưa bản build cho một người ngoài dự án thử cài trên máy sạch: không có cảnh báo bất ngờ nào ngoài thông tin đã ghi trong tài liệu.

**Việc cần bạn làm:** quyết định chọn nhà cung cấp chứng chỉ ký mã và mua; tạo và cất giữ khoá Ed25519 (AI không được tự tạo và đưa khoá riêng vào repo); chuẩn bị điện thoại và mạng để thử ghép đôi; xem lại chính sách quyền riêng tư trước khi phát hành công khai.

## 15. Gói 11: kiểm thử và chất lượng

**Mục tiêu:** “không bug” là kết quả của quy trình kiểm thử, không phải lời hứa. Hiện có bộ test Vitest cho phần lõi thuần túy; phần dễ lỗi nhất (giao diện, cửa sổ, hệ điều hành, thiết bị thật) chưa được phủ. Gói này lấp khoảng trống đó và biến các mục ⚠️ trong mục 1 thành ✅ có bằng chứng.

### 15.1 Tầng kiểm thử

| Tầng | Công cụ | Phủ gì |
| --- | --- | --- |
| Đơn vị (unit) | Vitest | `core/*` thuần (reducer, arbiter, redact, danger, ical, usage, chính sách hồ sơ, quy tắc nhắc), đầu vào rỗng, biên, thời gian (dùng đồng hồ giả `vi.useFakeTimers`) |
| Thuộc tính (property-based) | `fast-check` | Bất biến của arbiter và hộp thư: không mất tin, không trùng, kết quả ổn định khi đảo thứ tự đầu vào |
| Tích hợp | Vitest kèm máy chủ hook thật, SQLite tạm | Luồng hook tới snapshot tới IPC; nguồn hộp thư giả (mô phỏng Gmail, Graph, toast); catch-up sau ngủ; chịu lỗi khi mạng chập chởn |
| End-to-end | Playwright cho Electron (`_electron.launch`) | Mở island, chuyển trạng thái, duyệt quyền, đổi hồ sơ, nhập liệu cài đặt; chụp ảnh để so sánh |
| Hồi quy hình ảnh | Playwright `toHaveScreenshot` | Mỗi trạng thái, tab, sáng và tối, DPI 100 và 200%, vi và en; ảnh chuẩn lưu trong repo, ngưỡng sai lệch có lý do |
| Hiệu năng | Script `npm run perf` (gói 1) | Ngân sách ở mục 3 chạy trong CI trên máy cố định; so với baseline, fail nếu xấu đi quá 10% |
| Soak (chạy dài) | Script chạy 72 giờ với tải mô phỏng | RAM, handle, số tiến trình, CPU không tăng quá 10% (mục 3) |
| Fuzz | `fast-check` hoặc Jazzer.js cho máy chủ hook, API Live Activity, trình phân tích iCal | Không sập, không treo, không rò bí mật vào log |
| Truy cập | `axe-core`, kiểm thủ công Narrator | Vai trò, nhãn, tương phản, thao tác bàn phím |

Lưu ý môi trường đã biết: chạy Vitest phải từ đường dẫn ổ đĩa viết hoa (`D:\…`). Viết vào `package.json` hoặc script kiểm tra để không ai vấp lại, và cân nhắc làm script chạy đúng ở CI Windows.

### 15.2 Test cho lõi “không bỏ lỡ tin” (quan trọng nhất)

Biến “mất tin = 0” (mục 6) thành test tự động, chạy trên mỗi lần gộp mã:

- Tạo 10.000 sự kiện giả từ nhiều nguồn, trộn thứ tự, trùng lặp, trễ; kết quả: mọi sự kiện đều có mặt đúng một lần trong hộp thư, không có sự kiện bị nuốt khi ứng dụng bị tắt đột ngột (kill giữa chừng, khởi động lại).
- Mô phỏng ngủ 8 giờ (dừng đồng hồ, rồi chạy tiếp): catch-up lấy đủ tin và lịch bị lỡ và hiện “Bạn đã bỏ lỡ”.
- Nguồn lỗi (hết token, mất mạng, bị giới hạn tốc độ, Windows tắt thông báo): Source Health chuyển đúng trạng thái và báo cho người dùng trong thời gian quy định.
- Bão thông báo (500 tin trong 1 phút từ một nhóm chat): island không nhấp nháy liên tục, gom lại, không mất tin.

### 15.3 Kiểm trên máy thật (không thể thay bằng test tự động)

Tạo `docs/qa-matrix.md`, mỗi dòng có kết quả ✅/⚠️/❌, ngày, phiên bản, người thử:

- **Hệ điều hành:** Windows 10 22H2, Windows 11 23H2 và 24H2/25H2, ARM64 nếu có (máy Snapdragon X).
- **Màn hình:** một màn; hai màn khác DPI; cắm rút nóng; độ phân giải 1366×768 đến 4K; tần số 60, 120, 144 Hz; HDR bật và tắt.
- **Nguồn điện:** cắm sạc, dùng pin, tiết kiệm pin; ngủ rồi dậy; đóng nắp (lid); chuyển người dùng.
- **Ứng dụng:** Teams, Zoom, Meet, Slack, Discord, Telegram Desktop, Zalo, Outlook cổ điển và mới, Gmail trong Chrome và Edge, Spotify, YouTube Music, VLC, Netflix.
- **Game:** ít nhất 3 (borderless, exclusive fullscreen, có chống gian lận).
- **Máy yếu:** 8 GB RAM, ổ HDD hoặc CPU cấp thấp; ghi kết quả hiệu năng.
- **Các mục ⚠️ cần biến thành ✅ hoặc ❌ có lý do:** Calls, Voice, Peeks, Controls, updater, lyrics, khôi phục khi renderer sập.

Phần nào AI không thể tự kiểm trên máy thật, phải liệt kê riêng ở “Việc cần bạn làm” kèm các bước thử cụ thể, không đánh dấu ✅.

### 15.4 Khôi phục khi lỗi

- Cửa sổ renderer sập (`render-process-gone`, `unresponsive`): tự tạo lại trong dưới 2 giây, giữ nguyên hàng đợi quyền đang chờ (không để hook treo), ghi nhật ký lỗi đã che bí mật.
- Tiến trình chính có bắt `uncaughtException` và `unhandledRejection`, đóng gói an toàn, không để mất dữ liệu hộp thư.
- Native helper chết: giám sát và khởi động lại có backoff, các module phụ thuộc hiện trạng thái “đang khôi phục” thay vì trống.
- Ghi file an toàn (ghi ra file tạm rồi đổi tên) cho mọi file cấu hình và dữ liệu; có bản sao lưu cấu hình và tự sửa khi file hỏng.
- Trang **“Sức khỏe”** (gói 1) cho người dùng gửi gói chẩn đoán đã che bí mật khi báo lỗi, theo cách họ tự chọn xuất file, không tự gửi.

### 15.5 Cổng chất lượng trong CI

- Chạy trên runner Windows: `typecheck`, lint, Vitest, build, Playwright, `npm run perf` (nhẹ), quét bí mật (gitleaks), `npm audit`.
- Mỗi PR đạt đủ mới được gộp; PR sửa `core/*` phải kèm test mới. Độ phủ dòng của `core/*` giữ ≥ 90%, không được giảm.
- Quy tắc “sửa lỗi thì thêm test tái hiện lỗi trước”.

### 15.6 Nghiệm thu gói 11

- CI xanh trên toàn bộ tầng ở mục 15.1, có báo cáo độ phủ.
- Test “mất tin = 0” và soak 72 giờ đạt.
- `docs/qa-matrix.md` không còn ô trống hoặc ⚠️ không có lý do; mục nào ❌ có kế hoạch hoặc lý do chấp nhận.

**Việc cần bạn làm:** cho AI biết bạn có những máy và màn hình nào để thử (hoặc nhờ bạn bè thử); trực tiếp chạy các bước thử thủ công mà AI liệt kê và ghi kết quả vào `docs/qa-matrix.md`.

## 16. Gói 12: đóng gói, cài đặt, onboarding, đa ngôn ngữ

**Mục tiêu:** người lạ tải về, cài trong vài phút, chọn đúng bộ tính năng cho công việc của mình và thấy island hữu ích ngay trong ngày đầu. Đây là gói làm sản phẩm “có thể đưa vào sử dụng thực tế”, không chỉ là dự án kỹ thuật.

### 16.1 Cài đặt và phân phối

- **Dung lượng:** bản cài NSIS hiện khoảng 104 MB. Mục tiêu ≤ 85 MB: loại locale Chromium không dùng, nén tốt hơn, tách các mô hình đọc giọng nói (whisper.cpp) và giọng TTS (Piper) ra gói tải thêm tùy chọn khi người dùng bật, có kiểm tra SHA-256 và chữ ký. Phân tích kích thước (ví dụ `electron-builder` kèm `webpack-bundle-analyzer` hoặc tương đương) để thấy cái gì chiếm chỗ.
- **Cài theo người dùng (per-user)** mặc định, không cần quyền quản trị. Cho phép cài cho máy (all users) nếu cần.
- **Kênh phân phối** (đều miễn phí): GitHub Releases (có sẵn), thêm winget (gửi manifest vào kho cộng đồng winget-pkgs, miễn phí; bản không ký vẫn nhận được nhưng người dùng có thể thấy cảnh báo SmartScreen), bản portable (zip) cho người không muốn cài hoặc máy bị khoá quyền cài. Về quyền đọc thông báo Windows qua `UserNotificationListener` (có thể đòi danh tính gói), xem mục 19.3: phải có đường đi không cần chứng chỉ trả phí.
- **Gỡ cài sạch:** gỡ xong không để lại hook trong `settings.json` của Claude Code hay Codex, không để lại mục khởi động cùng Windows, không để tiến trình mồ côi. Hỏi người dùng có xoá dữ liệu hay không. Nếu hook bị để lại mà island không còn, agent vẫn phải chạy bình thường (hook thất bại ở dạng không chặn).
- **Cập nhật hook khi đổi phiên bản:** kiểm tra và sửa cấu hình hook nếu đường dẫn đổi; hỏi trước khi ghi vào file cấu hình của công cụ khác, tạo bản sao lưu trước.
- **Khởi động cùng Windows:** tùy chọn, khởi động trễ vài giây sau khi đăng nhập để không làm chậm máy; nếu lần trước tắt đột ngột thì đưa người dùng vào chế độ an toàn (tắt các mô-đun tùy chọn).

### 16.2 Onboarding lần đầu (dưới 3 phút)

1. **Chào và ngôn ngữ.** Chọn tiếng Việt hoặc English (tự đoán theo hệ thống, cho đổi).
2. **Bạn làm gì?** Chọn một hoặc nhiều: Lập trình, Văn phòng, Học sinh và sinh viên, Sáng tạo, Chơi game, Xem phim và nghe nhạc. Mỗi lựa chọn đặt sẵn bộ hồ sơ, tab và công cụ ở mục 12.5. Tất cả đều có thể đổi sau.
3. **Kết nối (bỏ qua được từng cái):** bật đọc thông báo Windows (kèm kiểm tra Windows chưa tắt thông báo của các ứng dụng đó), Google, Microsoft, Telegram, tiện ích trình duyệt, hook cho Claude Code và Codex. Mỗi bước nói rõ sẽ đọc gì, lưu ở đâu, và có nút **Thử ngay** (gửi thông báo thử và thấy nó hiện, như mục 6).
4. **Chọn vị trí và độ nhạy:** vị trí island theo màn hình, độ trễ rê chuột, âm thanh bật hay tắt, giao diện sáng hay tối.
5. **Thử trực tiếp:** một màn hình chạy thử một cuộc họp giả, một tin nhắn giả, một bài nhạc, để người dùng thấy island hoạt động và hiểu các cử chỉ.

**Bộ mặc định theo nhóm (preset):** mỗi preset chỉ bật đúng vài mục, để giao diện sạch ngay từ đầu, phù hợp mục 11.1. Tạo sẵn: Lập trình, Văn phòng, Sinh viên, Sáng tạo, Game thủ, Giải trí. Tất cả tính năng khác nằm trong Cài đặt, có tìm kiếm.

### 16.3 Trang Cài đặt

- Có ô tìm kiếm; nhóm theo mục (Chung, Giao diện, Thông báo và Nguồn, Lịch, Hồ sơ, Media và Game, Agent, Phím tắt, Quyền riêng tư, Nâng cao, Giới thiệu).
- Mỗi cài đặt có mô tả một dòng và giá trị mặc định. Nút **Đặt lại** theo từng mục và toàn bộ.
- Xuất và nhập cấu hình (không kèm bí mật, không kèm token), phục vụ người dùng chuyển máy.
- Chế độ “Nâng cao” ẩn các tùy chỉnh kỹ thuật (render mode, cổng, log) để người thường không bị rối.

### 16.4 Đa ngôn ngữ và định dạng

- Hạ tầng i18n (ví dụ `i18next` hoặc bảng chuỗi tự viết nhẹ): không có chuỗi viết cứng trong mã giao diện; hỗ trợ số ít, số nhiều, ngày giờ theo vùng (`Intl`), định dạng số, tiền tệ.
- **Việt và Anh đầy đủ trước.** Thêm khung dễ dàng cho ngôn ngữ khác (cộng đồng đóng góp bằng file JSON, có kiểm tra thiếu chuỗi trong CI).
- Kiểm thử hiển thị dấu tiếng Việt (không cắt dấu, đủ chiều cao dòng), chữ dài trong nút không vỡ bố cục, hỗ trợ nhập liệu bằng bộ gõ (IME) tiếng Việt hoặc Trung, Nhật, Hàn trong ô tìm kiếm và ghi chú.
- Nhận diện OTP và quy tắc VIP phải hoạt động với tin nhắn tiếng Việt (ví dụ “mã xác thực”, “mã OTP”) và tiếng Anh.

### 16.5 Tài liệu và hỗ trợ

- `README` ngắn gọn cho người dùng cuối (ảnh chụp, cách cài, câu hỏi thường gặp), tách riêng khỏi tài liệu lập trình.
- Trang **“Khắc phục sự cố”**: thông báo không hiện (Focus Assist, quyền thông báo của ứng dụng, cài đặt Windows), hook không hoạt động, island ở sai màn hình, trùng phím tắt, game chặn; mỗi mục có nút kiểm tra tự động mở ngay từ Source Health.
- `CHANGELOG`, `SECURITY.md` (cách báo lỗ hổng), `CONTRIBUTING.md`, quy ước commit; giữ quy tắc nhánh `feat/<slug>` và `OWNERSHIP.md` hiện có.

### 16.6 Nghiệm thu gói 12

- Cài sạch và gỡ sạch trên máy chưa từng cài (máy ảo hoặc Windows Sandbox), cả Windows 10 và 11.
- Một người ngoài dự án hoàn tất onboarding dưới 3 phút và thấy thông báo thử hiện đúng.
- Bản cài ≤ 85 MB (hoặc ghi rõ lý do nếu không đạt, kèm số liệu phân tích).
- Kiểm tra chuỗi thiếu bản dịch trong CI, giao diện không vỡ ở cả hai ngôn ngữ.

**Việc cần bạn làm:** chọn ngôn ngữ ưu tiên thêm ngoài Việt và Anh; cho biết có muốn đăng lên winget hay không; tìm 3 người ngoài dự án (mỗi người một ngành) thử onboarding và gửi phản hồi.

## 17. Thứ tự thực hiện và cột mốc

Làm theo thứ tự này. Mỗi cột mốc chỉ được coi là xong khi đạt **cổng nghiệm thu** của các gói bên trong nó, và báo cáo theo mẫu mục 18. Không nhảy cóc sang gói sau khi gói trước còn ❌.

| Cột mốc | Gói | Vì sao đặt ở đây | Cổng nghiệm thu |
| --- | --- | --- | --- |
| **M0. Nền** | Đo baseline (mục 3), gói 1 (hiệu năng, ổn định), một phần gói 11 (khung CI, Playwright, `npm run perf`) | Mọi thứ sau dựa vào nền mượt và được đo. Không đo thì không biết đang tốt lên hay xấu đi | Ngân sách mục 3 đạt hoặc có kế hoạch rõ cho phần chưa đạt; CI chạy xanh; native helper thay PowerShell thường trú |
| **M1. Đáng tin** | Gói 10 (phần 14.1, 14.4, 14.6), gói 6 (mục 10.1) | Sửa lỗi có thể gây hại thật (cập nhật không chữ ký, luồng duyệt quyền) trước khi thêm tính năng mới | Ed25519 hoạt động; test hook đầy đủ; không còn cách làm agent treo hoặc tự cho phép |
| **M2. Không bỏ lỡ** | Gói 2 (hộp thư hợp nhất) kèm lớp bảo mật dữ liệu gói 10 (14.4, 14.5) | Đây là yêu cầu cốt lõi của bạn: tin nhắn và thông báo từ mọi nơi | Test “mất tin = 0”; Source Health; thử thật với ít nhất Windows toast, Gmail, Google Calendar, Telegram, Zalo (qua toast) |
| **M3. Thông minh** | Gói 4 (hồ sơ ngữ cảnh), gói 3 (lịch) | Cần hộp thư trước thì mới quyết định “ẩn mà không mất” được | Các kịch bản 2 đến 5 ở mục 2.5 qua trên máy thật; nhắc lịch đúng giờ |
| **M4. Đẹp và dễ dùng** | Gói 7 (giao diện, icon, chuyển động), gói 12 phần onboarding và Cài đặt | Giao diện sẽ đổi theo cấu trúc 3 tầng, nên làm sau khi chức năng ổn định để tránh làm lại | Hồi quy hình ảnh xanh; không còn emoji làm icon; người mới onboarding dưới 3 phút |
| **M5. Giải trí và công cụ** | Gói 5 (media, phim, game), gói 8 (launcher, ghi chú, clipboard) | Tính năng mở rộng người dùng, dựa trên hồ sơ và giao diện đã chắc | Nghiệm thu gói 5 và 8; `NOTES/game-compat.md` |
| **M6. Mở rộng** | Gói 9 (Live Activity API), phần agent mới của gói 6 (10.3, 10.4) | Cần lõi vững mới mở API ra ngoài; API đã công bố thì khó đổi | Fuzz và contract test; ít nhất 2 tích hợp mẫu |
| **M7. Phát hành** | Gói 10 phần còn lại (ký mã, ghép đôi điện thoại), gói 11 phần còn lại (soak, QA matrix), gói 12 phần cài đặt | Đóng gói và bằng chứng cuối cùng | Soak 72 giờ; `docs/qa-matrix.md` đầy; cài sạch trên máy mới; bản ký |

### 17.1 Quy tắc phân nhánh và gộp

- Mỗi gói (hoặc phần lớn của gói) là một hoặc vài nhánh `feat/<slug>`, PR nhỏ, mỗi PR làm một việc. Giữ phân quyền theo `OWNERSHIP.md`: nếu một gói chạm vào file của agent khác, nêu rõ trong PR thay vì sửa im lặng.
- Thứ tự trong cùng một gói: test cho lõi thuần trước, rồi adapter, rồi giao diện. Tính năng mới mặc định TẮT hoặc TẮT tùy mục ghi rõ trong gói; không đổi hành vi hiện có đang ổn định mà không nói.
- Nếu một gói bị chặn bởi việc chỉ người dùng làm được (khóa, tài khoản, chứng chỉ, thiết bị), làm phần còn lại, ghi rõ phần bị chặn, và chuyển sang gói tiếp theo không phụ thuộc.
- Khi phát hiện điều không đúng với nhận định trong mục 1 (ví dụ một điểm “cần xác minh” thực ra đã ổn, hoặc một giả định về API Windows không đúng), **dừng và báo**, cập nhật `NOTES/improvement-plan.md` rồi đi tiếp, đừng làm theo bản mô tả sai.

### 17.2 Khi nào dừng lại hỏi tôi

AI dừng và hỏi (gộp tất cả câu hỏi thành một danh sách ngắn) chỉ khi: (1) cần quyết định không thể đảo ngược (xoá dữ liệu người dùng, đổi định dạng lưu trữ không tương thích ngược, đổi giấy phép); (2) cần thông tin hoặc quyền chỉ người dùng có (tài khoản, khoá, thiết bị); (3) hai hướng đều hợp lý và đổi hướng sau này tốn kém. Các trường hợp còn lại tự quyết định theo mục 3 và ghi lại lý do.

## 18. Mẫu báo cáo và điều cấm

### 18.1 Báo cáo sau mỗi gói

Sau mỗi gói (hoặc cột mốc), AI viết một báo cáo ngắn vào `NOTES/report-<gói>.md` và tóm tắt cho tôi bằng tiếng Việt đơn giản, theo đúng bố cục này:

1. **Đã làm gì:** tối đa 8 gạch đầu dòng, nêu tên nhánh và PR.
2. **Số đo trước và sau:** bảng RAM, CPU, khung hình, độ trễ, dung lượng (những số liên quan đến gói), kèm máy dùng để đo và lệnh đã chạy. Không đo thì ghi “chưa đo”, không đoán.
3. **Bằng chứng từng tiêu chí nghiệm thu:** mỗi tiêu chí một dòng với trạng thái ✅ (đã kiểm chứng, nêu cách kiểm và kết quả), ⚠️ (chỉ kiểm được một phần, nêu phần nào chưa), ❌ (chưa đạt hoặc chưa làm, nêu lý do).
4. **Giới hạn của nền tảng:** những gì Windows, Electron hoặc nhà cung cấp không cho làm (ví dụ không trả lời được toast của ứng dụng khác, Facebook và Zalo không có API tin nhắn cá nhân) kèm cách làm gần nhất đã chọn.
5. **Rủi ro còn lại và nợ kỹ thuật:** cái gì có thể hỏng, cần theo dõi gì.
6. **Việc cần bạn làm:** danh sách đánh số, từng việc có bước cụ thể, dùng thuật ngữ đơn giản (ví dụ tạo khoá, thử trên máy thật, cấp quyền).
7. **Gói tiếp theo** và dự kiến rủi ro của nó.

Nếu AI có thể chụp ảnh hoặc quay màn hình island ở các trạng thái, đính kèm vào báo cáo để tôi xem được mà không cần chạy mã.

### 18.2 Quy tắc trung thực

- Chỉ ghi ✅ khi đã thực sự chạy và thấy kết quả đúng. “Code đã viết xong” không phải là ✅. “Test đều xanh” chỉ đúng khi test thực sự kiểm điều cần kiểm.
- Không dùng dữ liệu giả rồi trình bày như dữ liệu thật. Dữ liệu mẫu phải có nhãn “mẫu” trên giao diện và trong báo cáo.
- Không sửa test cho qua bằng cách nới lỏng điều kiện. Nếu test sai thì giải thích và sửa test kèm lý do.
- Nếu gặp điều mâu thuẫn với prompt này hoặc với mã hiện có, nói rõ thay vì đoán.

### 18.3 Điều cấm (và vì sao)

| Điều cấm | Lý do |
| --- | --- |
| Telemetry, gửi dữ liệu dùng ra ngoài khi người dùng chưa bật rõ | Riêng tư, là cam kết của dự án |
| Cào web, dùng API không công khai, giả đăng nhập Facebook, Zalo, Instagram, Messenger để đọc tin | Vi phạm điều khoản, dễ bị khoá tài khoản người dùng, dễ vỡ khi nền tảng đổi. Chỉ dùng thông báo hệ điều hành, API chính thức, hoặc tiện ích trình duyệt do người dùng tự cài và chỉ đọc số tin chưa đọc |
| Chèn DLL, hook vào tiến trình khác, đọc bộ nhớ game, overlay chèn vào đồ hoạ | Bị chống gian lận chặn, có thể làm người dùng bị khoá tài khoản game |
| Tự gửi tin nhắn, email, lời mời, phản hồi sự kiện khi người dùng chưa xác nhận | Hành động có tác dụng ngoài, không hoàn tác được |
| Tự duyệt lệnh nguy hiểm hoặc tự cho phép khi hết giờ | Rủi ro thực thi mã trên máy người dùng |
| Đưa tin nhắn riêng tư, OTP, mật khẩu, token vào prompt của AI mà người dùng không chọn | Lộ dữ liệu nhạy cảm |
| Lưu khoá riêng, token, mật khẩu thật trong repo, log, hoặc báo cáo | Rò rỉ bí mật |
| Giả vờ đã ký mã hoặc đã có bảo mật khi chưa làm thật | Gây hiểu lầm nguy hiểm cho người dùng |
| Copy giao diện, icon, âm thanh, tài sản của Apple hoặc bên thứ ba không có giấy phép | Vi phạm bản quyền và giấy phép GPL-3.0-or-later |
| Tự ý đổi giấy phép, xóa lịch sử git, `git push --force`, merge vào nhánh chính mà không review | Mất công sức và gây rủi ro pháp lý |
| Thêm dịch vụ phía máy chủ của riêng dự án (thu thập tin nhắn, đồng bộ đám mây) khi người dùng chưa yêu cầu | Thay đổi mô hình riêng tư và pháp lý của sản phẩm |

### 18.4 Lệnh đầu tiên cho AI

Khi nhận prompt này, AI làm ngay theo thứ tự: (1) đọc `OWNERSHIP.md`, cấu trúc mã, và các mục “cần xác minh” ở mục 1; (2) đo baseline theo mục 3 và viết `NOTES/perf-baseline.md`; (3) viết `NOTES/improvement-plan.md` nêu giả định đúng, sai, và kế hoạch PR cho cột mốc M0; (4) gửi tóm tắt ngắn cho tôi và bắt đầu M0 mà không chờ phê duyệt, trừ khi gặp điều kiện dừng ở mục 17.2.

**Bổ sung sau rà soát lần 2:** trước bước (1), đọc kỹ mục 19 (miễn phí và tương thích mọi máy Windows) và mục 20 (luồng còn thiếu, logic cần sửa). Hai mục này ghi đè các mục khác khi mâu thuẫn. Trong bản kế hoạch `NOTES/improvement-plan.md`, thêm cột “Đạt yêu cầu miễn phí và tương thích?” cho từng gói. Sau mỗi cột mốc, người dùng sẽ chạy prompt rà soát ở mục 21 trên một phiên mới, và bạn phải sửa các lỗi nghiêm trọng trước khi sang cột mốc tiếp.

## 19. Miễn phí hoàn toàn và chạy trên mọi máy Windows (ưu tiên cao nhất)

Mục này **ghi đè** mọi mục khác khi có mâu thuẫn. Người dùng dự án không muốn mua hay đăng ký thêm bất cứ gì, và muốn sản phẩm cài được trên toàn bộ máy Windows thực tế.

### 19.1 Quy tắc miễn phí

- Không cần thẻ tín dụng, không cần gói trả phí, không cần mua chứng chỉ, tên miền hay máy chủ, cả cho tác giả lẫn người dùng cuối. Tính năng nào bắt buộc phải trả phí thì bỏ khỏi bản lõi hoặc thay bằng cách miễn phí, và nói rõ giới hạn.
- Trợ lý AI chỉ dùng chính CLI `claude` hoặc `codex` mà người dùng đã có. Không thêm khoá API trả phí. Mọi tính năng cốt lõi (hộp thư, lịch, hồ sơ, media, agent) phải chạy tốt khi **không có** AI.
- Không thêm dịch vụ máy chủ riêng, không dùng dịch vụ theo dõi lỗi trả phí. Nhật ký và báo lỗi là file cục bộ do người dùng tự gửi.
- Hạ tầng: GitHub (kho mã, Releases, Pages, Actions miễn phí cho kho công khai). Icon dùng bộ giấy phép tự do (Lucide, Phosphor). Chữ: font hệ thống (Segoe UI Variable trên Windows 11, Segoe UI trên Windows 10), không đóng gói font có bản quyền.

| Đã đề xuất ở mục khác | Vấn đề | Thay bằng (miễn phí) |
| --- | --- | --- |
| Chứng chỉ ký mã OV, EV, Azure Artifact Signing (14.2) | Trả phí | SignPath Foundation (mục 19.2); nếu chưa được duyệt thì phát hành không ký, minh bạch |
| Xác minh ứng dụng Google cho Gmail (gói 2) | Quyền đọc thư thuộc nhóm quyền hạn chế, ứng dụng phát hành rộng phải xác minh, có thể kèm đánh giá bảo mật tốn phí | Mục 19.4: đường không cần OAuth, hoặc mỗi người tự tạo client của riêng mình |
| MSIX thưa để đọc thông báo (gói 1, 2, 12) | MSIX cần ký bằng chứng chỉ được máy tin cậy | Mục 19.3: bậc thang phương án, có đường không cần danh tính gói |
| Giả định “Windows 11 là chính” | Một lượng lớn người dùng vẫn ở Windows 10 | Mục 19.5: Windows 10 là mục tiêu ngang hàng, có bản dự phòng cho từng API |
| Buộc dùng WebView2 hoặc .NET runtime | Có thể chưa cài sẵn | Giữ Electron (tự chứa Chromium), helper liên kết tĩnh (Rust `crt-static` hoặc C# Native AOT), không đòi runtime ngoài |

### 19.2 Ký mã miễn phí bằng SignPath Foundation

- Chương trình dành cho dự án mã nguồn mở: cần giấy phép được OSI chấp nhận (GPL-3.0-or-later đạt, không được song giấy phép), kho mã công khai, bản build phải do CI công khai tạo ra từ đúng kho đó, mọi thành viên bật xác thực hai lớp cho SignPath và GitHub, có trang chính sách ký mã (`CODE_SIGNING_POLICY.md`) nêu vai trò tác giả, người duyệt, người phê duyệt, và dòng ghi công “Free code signing provided by SignPath.io, certificate by SignPath Foundation” trong README và trang tải.
- Chứng chỉ được cấp cho SignPath Foundation, nên tên nhà phát hành hiển trên Windows sẽ là SignPath Foundation. Đơn cần được họ duyệt, thời gian không đảm bảo. AI chuẩn bị toàn bộ hồ sơ (policy, workflow Actions, hướng dẫn), còn **nộp đơn là việc của chủ dự án** (xem “Việc cần bạn làm” cuối mục).
- Chứng chỉ ký không đảm bảo SmartScreen im lặng ngay: uy tín tăng dần theo số lượt tải. Ghi rõ điều này, không hứa.
- Khi chưa được duyệt hoặc bị từ chối: phát hành bản không ký, hướng dẫn người dùng cách vượt SmartScreen và kiểm tra SHA-256 cùng chữ ký Ed25519. Gửi báo cáo nhầm lẫn (false positive) miễn phí cho Microsoft Defender và các hãng diệt virus lớn khi bản mới bị đánh dấu sai.
- Tuyệt đối không tự tạo chứng chỉ tự ký rồi bảo người dùng cài vào kho tin cậy của Windows: đó là thói quen nếu bảo mật xấu.

### 19.3 Đọc thông báo Windows mà không cần chứng chỉ trả phí (bậc thang)

Nâng lực đọc thông báo của hệ điều hành là nền của “không bỏ lỡ tin”, nên phải có đường chạy được cho mọi người. AI **phải thử thực nghiệm trên Windows 10 và 11 thật** trước khi chọn, ghi kết quả vào `NOTES/notification-capture.md`, không suy đoán từ tài liệu.

| Bậc | Cách làm | Điều kiện và rủi ro |
| --- | --- | --- |
| 1 | `UserNotificationListener` (API chính thức) qua gói MSIX thưa (sparse) để có danh tính gói | Cần gói được ký bằng chứng chỉ máy tin cậy: chỉ khả thi nếu SignPath Foundation duyệt và ký cả gói MSIX. Người dùng phải cấp quyền “Truy cập thông báo” trong Cài đặt Windows. Kiểm thử trên Windows 10 và 11 |
| 2 | Đọc trực tiếp từ ứng dụng nguồn bằng kênh chính thức miễn phí: Gmail, Google Calendar, Microsoft Graph, Telegram, tiện ích trình duyệt | Không phụ thuộc danh tính gói. Không phủ Zalo, Messenger, Facebook, Instagram nếu không có toast |
| 3 | Chế độ thử nghiệm, mặc định TẮT, ghi rõ “không chính thức”: đọc chỉ-đọc cơ sở dữ liệu thông báo cục bộ của Windows (`wpndatabase.db`) hoặc chụp banner toast bằng UI Automation | Không chính thức, định dạng có thể đổi theo bản Windows, file có thể bị khoá, có thể thiếu tin. Chỉ bật khi AI kiểm chứng chạy ổn định và người dùng đồng ý sau cảnh báo rõ. Dữ liệu vẫn đi qua `redact.ts` và chỉ đọc, không ghi, không sao chép ra ngoài máy |
| 4 | Không đường nào dùng được | Source Health báo rõ “không đọc được thông báo Windows trên máy này”, kèm hướng dẫn dùng bậc 2. Không giả vờ là đang theo dõi |

Do bậc 1 phụ thuộc chứng chỉ, và bậc 3 mỏng manh, **điểm mạnh nhất của sản phẩm phải là bậc 2** (kết nối trực tiếp, miễn phí, ổn định), còn thông báo Windows là lớp bổ sung cho ứng dụng không có API. Nếu máy đã dùng được cách đọc thông báo hiện tại của Agent Island (xem điểm “Xác minh một điều kiện” trong mục 5.3), hãy bắt đầu từ việc hiểu cách đó đang hoạt động vì sao trước khi thay.

### 19.4 Gmail, Outlook, lịch: đường miễn phí theo thứ tự

1. **Không cần đăng ký gì:** thông báo của Gmail hoặc Outlook (trong trình duyệt, ứng dụng, hoặc ứng dụng Thư của Windows) đi qua thông báo Windows như mục 19.3. Lịch Google và Outlook.com có “địa chỉ bí mật dạng iCal”: dán URL đó vào island, không cần OAuth, miễn phí. Nhược điểm: nguồn iCal có thể cập nhật chậm (đôi khi nhiều giờ), nên island phải ghi “cuối cùng cập nhật lúc …” và cảnh báo khi sự kiện mới tạo có thể chưa hiện.
2. **Đồng bộ gần thời gian thực, tự tạo client OAuth:** hướng dẫn từng bước cho người dùng tự tạo dự án Google Cloud miễn phí, bật Gmail API và Calendar API, đặt trạng thái “In production” (không để “Testing” vì ở đó refresh token hết hạn sau 7 ngày), chấp nhận màn hình “ứng dụng chưa được xác minh” vì đây là ứng dụng dùng cá nhân dưới 100 người. AI phải đọc lại tài liệu Google hiện hành để viết đúng các bước và giới hạn, vì chính sách thay đổi. Island không đóng gói client ID chung để rồi bị giới hạn 100 người và bị khoá cho cả cộng đồng.
3. **Microsoft (Outlook, Microsoft 365):** đăng ký ứng dụng trong Microsoft Entra là miễn phí; dùng loại “public client” với quyền chỉ đọc (Mail.Read, Calendars.Read), PKCE, không secret. Ghi hướng dẫn và kiểm tra yêu cầu hiện hành. Tài khoản công ty có thể bị quản trị chặn cấp quyền: khi đó dùng bậc thông báo Windows.
4. **IMAP với mật khẩu ứng dụng (tùy chọn cuối cùng, mặc định tắt):** chỉ cho nhà cung cấp còn cho phép; mật khẩu ứng dụng lưu bằng `safeStorage`, cảnh báo rõ về phạm vi quyền.

Mọi nguồn đều hiện “cách kết nối đang dùng” và độ trễ ước tính trong Source Health, để người dùng hiểu vì sao một tin có thể đến muộn.

### 19.5 Tương thích mọi máy Windows (mục tiêu, cách làm, cách kiểm)

| Loại máy hoặc tình huống | Cách xử lý bắt buộc |
| --- | --- |
| Windows 10 (1809 trở lên) và Windows 11 | Không dùng API chỉ có trên Windows 11 mà không có bản dự phòng. Bo góc, vật liệu Mica, font Segoe UI Variable: phát hiện số build, nếu không có thì dùng nền đặc và Segoe UI. Mỗi tính năng phụ thuộc API mới phải kiểm tra số build và tự tắt một cách êm |
| x64, ARM64 (và ia32 nếu khả thi) | Native helper, whisper.cpp, Piper biên dịch cho từng kiến trúc. Nếu một thành phần không có bản ARM64, tắt tính năng đó trên ARM64 và ghi rõ. Build bản x64 và ARM64 riêng trên CI |
| Máy yếu (4 GB RAM, CPU 2 nhân, ổ HDD, GPU rất cũ) | “Chế độ nhẹ” tự bật theo đo thực: tắt blur và visualizer, giảm chuyển động, giảm tần suất đọc, không nạp các mô-đun tùy chọn. Trình điều khiển đồ họa cũ gây lỗi: tự chuyển về vẽ bằng phần mềm và nhớ lựa chọn |
| Bản Windows N, KN (thiếu Media Feature Pack) | Phát hiện thiếu SMTC và các thành phần media, tắt tính năng media và hướng dẫn cài gói bổ sung (miễn phí từ Microsoft) |
| Máy công ty, GPO, AppLocker, không có quyền quản trị | Cài theo người dùng và bản portable; không ghi vào `HKLM` hay `Program Files`; không tự sửa cấu hình máy. Nếu bị chặn, báo rõ lý do |
| Tài khoản Windows cục bộ (không Microsoft), không Microsoft Store | Không đòi đăng nhập Microsoft hay Store. Không đòi winget (bản Windows 10 cũ có thể thiếu) |
| Nhiều người dùng Windows, chuyển đổi nhanh | Dữ liệu và token tách theo từng người dùng Windows; không đọc dữ liệu của người khác; tạm dừng khi phiên bị khoá hoặc đổi người |
| Phần mềm diệt virus báo nhầm | Không dùng hook bàn phím toàn cục khi không cần; helper liên kết tĩnh, có mô tả phiên bản, mã nguồn mở; gửi báo cáo nhầm lẫn miễn phí cho các hãng; kiểm bằng VirusTotal từ chính tài khoản miễn phí trước khi phát hành |
| Mất mạng, mạng chậm, VPN, proxy công ty | Mọi nguồn đám mây có backoff, chạy được offline với cache, hỗ trợ proxy hệ thống |
| Ngôn ngữ Windows khác, định dạng ngày giờ và múi giờ khác, IME | Dùng `Intl`, đọc múi giờ Windows qua IANA khi cần, kiểm thử với ít nhất vi, en, ja và một ngôn ngữ phải sang trái (RTL) để không vỡ bố cục |

**Cách kiểm miễn phí:** máy ảo Hyper-V hoặc VirtualBox, Windows Sandbox (có sẵn trong Windows bản Pro), runner Windows của GitHub Actions (miễn phí cho kho công khai), và nhờ bạn bè thử trên máy thật. Ghi kết quả từng máy vào `docs/qa-matrix.md` (mục 15.3).

**Việc cần bạn làm (miễn phí):** (1) nộp đơn SignPath Foundation theo bộ hồ sơ AI chuẩn bị (cần tài khoản GitHub có bật xác thực hai lớp); (2) tự tạo dự án Google Cloud miễn phí cho chính bạn nếu muốn Gmail và Lịch gần thời gian thực; (3) dán URL iCal bí mật của lịch nếu muốn cách không cần đăng ký; (4) cho 2 đến 3 bạn bè dùng máy Windows 10, máy cũ hoặc máy ARM thử giúp.

## 20. Rà soát lần 2: luồng còn thiếu và logic cần thông minh hơn

Mục này bổ sung những gì sau lần rà soát thứ hai thấy còn thiếu hoặc chưa chặt. Mỗi mục thuộc một gói có sẵn (cột “Gói”); AI làm cùng gói đó theo thứ tự ở mục 17.

### 20.1 Luồng và tính năng còn thiếu

| # | Luồng hoặc tính năng | Vì sao cần | Gói |
| --- | --- | --- | --- |
| 1 | **Hành động nhanh trên mỗi tin**: đánh dấu đã xử lý, nhắc lại sau (15 phút, 1 giờ, sáng mai), biến thành việc cần làm, mở đúng cuộc trò chuyện trong ứng dụng gốc (liên kết sâu: `tg://`, `mailto:`, URL trình duyệt, giao thức của ứng dụng nếu có) | Hộp thư mà không có hành động chỉ là danh sách để nhìn | 2 |
| 2 | **Im lặng theo cuộc trò chuyện, theo nguồn, theo thời gian** (“Im cuộc này 1 giờ”) và luật do người dùng tự tạo (nếu … thì …) có giao diện đơn giản | Mỗi người có nhóm chat ồn ào khác nhau | 2, 4 |
| 3 | **Nhiều tài khoản** (2 Gmail, 1 Outlook, 2 lịch) có nhãn màu, bộ lọc theo tài khoản, và mỗi tài khoản bật tắt riêng | Người dùng thật hiếm khi chỉ có một tài khoản | 2, 3 |
| 4 | **Cuộc gọi đến và cuộc gọi nhỡ từ ứng dụng chat** (Zalo, Telegram, Messenger, Teams): nhận qua toast, đưa lên mức 4, nút “Mở ứng dụng”; cuộc nhỡ thành mục “Cuộc gọi nhỡ” trong hộp thư. Quy tắc nhận diện theo từ khoá từng ứng dụng, có test với toast thật | Cuộc gọi là việc khẩn nhất và dễ lỡ nhất | 2, 4 |
| 5 | **Tránh làm phiền khi người dùng đang thao tác**: không bung (trừ mức 4) khi đang giữ nút chuột để kéo thả, đang vẽ, đang cuộn nhanh; phát hiện bằng trạng thái nút chuột (không ghi phím gõ, không đọc nội dung đang gõ) | Island bung đúng lúc kéo file là khó chịu nhất | 1, 4, 7 |
| 6 | **Trạng thái kết nối máy tính**: mất Wi-Fi, đổi mạng, VPN bật hay tắt, Bluetooth kết nối hay ngắt (tai nghe), cắm USB hay rút, pin yếu và cắm sạc, đầy ổ đĩa, chụp màn hình xong, tải xong. Mức thấp, tắt được từng loại | Người dùng laptop mong thấy những thứ này như trên điện thoại | 1, 8 |
| 7 | **Khóa màn hình và đổi người dùng**: không hiển thị nội dung khi màn hình khóa; khi mở khóa, hiện “con số tin chờ” trước, chạm mới thấy chi tiết | Riêng tư nơi công cộng | 2, 4 |
| 8 | **Phím tắt “chế độ riêng tư” tức thì** (ẩn mọi nội dung, chỉ hiện số) dùng khi chia sẻ màn hình hoặc có người đứng sau | Không phải lúc nào cũng nhận diện được chia sẻ màn hình (mục 8.1) | 4 |
| 9 | **Tìm kiếm và bộ lọc trong hộp thư** (theo người, nguồn, khoảng thời gian, “chưa xử lý”), lưu bộ lọc thường dùng | Hộp thư lớn không tìm được là vô dụng | 2, 7 |
| 10 | **Sao lưu, khôi phục và chuyển máy**: xuất cấu hình, hồ sơ, luật, danh sách VIP (không kèm token, mật khẩu); sau khi nhập, người dùng đăng nhập lại từng nguồn | Đổi máy là việc thường gặp | 12 |
| 11 | **Chế độ “sắp họp” thông minh**: 2 phút trước họp, nếu người dùng đang ở trong game hoặc phim thì chip nhỏ kèm nút “Tham gia” chứ không bung (mục 7.2, 8.3) | Hai quy tắc có thể đối lập nhau | 3, 4 |
| 12 | **Chứng minh “không bỏ lỡ” cho người dùng**: màn hình “Hôm nay island đã bắt được X tin, hiển thị Y, ẩn Z, vào hộp thư W; nguồn nào đang lỗi” | Tạo niềm tin và giúp phát hiện nguồn đã chết | 2 |
| 13 | **Chế độ dùng thử và máy mới**: nếu một nguồn chưa có dữ liệu nào trong 24 giờ, gợi ý kiểm tra thay vì im lặng | Phát hiện sớm cấu hình sai | 2, 12 |

### 20.2 Logic cần sửa cho chính xác và thông minh hơn

| Chỗ dễ sai | Cách làm thông minh và chính xác hơn |
| --- | --- |
| **Cùng một tin đến từ hai đường** (ví dụ Gmail qua API và qua toast của trình duyệt) | Khóa gộp định danh: nguồn logic, người gửi chuẩn hóa, văn bản đã chuẩn hóa và bam, cửa sổ thời gian ±90 giây. Giữ bản nhiều thông tin hơn (API), không đếm hai lần, không nhắc hai lần |
| **Số tin chưa đọc lấy từ tiêu đề tab hoặc badge** | Chỉ là ước lượng: hiện dấu “≈”, không dùng số này để kết luận “đã đọc hết” |
| **Thông báo nhiễu của Windows** (gợi ý, quảng cáo, cập nhật) lẫn với tin thật | Bộ lọc theo ứng dụng nguồn (AUMID) với danh sách đen mặc định cho các nguồn nhiễu của hệ thống, người dùng sửa được; nhóm nhiễu vào mức 1 |
| **Nhận diện hồ sơ bằng một tín hiệu** dễ nhầm | Mỗi tín hiệu có độ tin cậy và trọng số, cộng điểm rồi so với ngưỡng; có trễ vào và trễ ra (hysteresis). Độ tin cậy thấp thì chỉ áp chính sách nhẹ và hỏi người dùng một lần (“Đang họp à?”). Học từ lần người dùng sửa |
| **Bung liên tục khi chat sôi nổi** | Mỗi cuộc trò chuyện có thời gian nghỉ sau lần bung (ví dụ 60 giây), gom lại thành “5 tin mới”; tổng số lần bung mức 2 trong một giờ có trần; nếu người dùng bỏ qua 5 lần liên tiếp, tự hạ thành chip và gợi ý “Im cuộc này?” |
| **Độ ưu tiên học được độc lập với luật người dùng** | Luật rõ ràng của người dùng luôn thắng phần học; phần học chỉ gợi ý, chỉ chạy cục bộ, tắt được, xoá được, phải giải thích được “vì sao” |
| **Nhắc lịch dùng đồng hồ treo hoặc đồng hồ đơn** | Dùng thời gian thực (UTC) làm chuẩn, đặt lại toàn bộ bộ hẹn sau khi máy dậy, sau khi đổi múi giờ, sau khi người dùng sửa giờ hệ thống (`WM_TIMECHANGE`) |
| **Nhắc xuyên suốt nhiều lần cho cùng một cuộc họp** | Mỗi mức nhắc (15, 5, 1 phút) chỉ tối đa một lần, và dừng hẳn sau khi người dùng bấm “Tham gia” hoặc “Bỏ qua”, hoặc khi mic hoặc camera bắt đầu dùng cho ứng dụng họp |
| **Duyệt quyền của agent trên nhiều thiết bị** | Ai trả lời trước thì thắng, các nơi còn lại tự đóng thẻ và ghi “đã duyệt từ điện thoại”; không để hai quyết định mâu thuẫn đến hook |
| **Định dạng OTP và tin ngân hàng tiếng Việt** | Bộ mẫu cho cụm từ tiếng Việt (“mã xác thực”, “OTP”, “số dư”, “giao dịch”), không đưa nội dung vào prompt AI, test với tin mẫu nhiều ngân hàng |
| **“Hoàn” bị mất khi tắt ứng dụng** | Trạng thái nhắc, hoãn, im lặng lưu bền trong cơ sở dữ liệu và khôi phục khi khởi động lại |
| **Quyết định “ẩn mà không mất” không kiểm chứng được** | Test thuộc tính (mục 8.4) và bảng “X tin vào, X tin ra hộp thư hoặc hiển thị” trên trang Source Health |

### 20.3 Mâu thuẫn tiềm ẩn giữa các mục, AI phải chốt và ghi lại

| Mâu thuẫn | Quyết định đề xuất |
| --- | --- |
| Ngân sách “≤4 tiến trình” (mục 3) so với helper, plugin, mô hình giọng nói, trợ lý | Tính riêng “tiến trình thường trú” (main, renderer, GPU, helper) và “theo yêu cầu” (voice, plugin, trợ lý); chỉ tiến trình theo yêu cầu được phép tồn tại khi đang dùng, và phải tự tắt sau khi rảnh |
| “Nhiều cử chỉ touchpad” (mục 11.5) so với khả năng thực của Electron trên Windows | Kiểm thử thực nghiệm; cử chỉ nào không nhận được thì thay bằng nút và phím tắt, ghi vào báo cáo, không hứa |
| “Tắt mọi thứ mặc định” so với “không bỏ lỡ tin” | Mặc định đúng là: nguồn không cần cấp quyền nào (thông báo Windows) được **gợi ý bật ngay trong onboarding** với một nút; các nguồn cần đăng nhập để người dùng chọn |
| Hook timeout ≥ 600 giây (mục 10.1) | Kiểm tra giới hạn tối đa của từng công cụ trong tài liệu hiện hành; dùng giá trị cao nhất được phép, đồng thời thiết kế để hết giờ thì rơi về terminal an toàn |
| “Đã duyệt, đã bỏ lỡ” giữa phiên bản portable và bản cài | Một đường dẫn dữ liệu rõ ràng cho mỗi dạng, tránh hai bản cùng ghi vào một cơ sở dữ liệu (khóa file, cảnh báo) |

### 20.4 Nghiệm thu phần bổ sung

- Mỗi mục ở 20.1 được đưa vào gói tương ứng, có test và bằng chứng theo mẫu mục 18. Mục nào AI quyết định không làm phải nêu lý do trong `NOTES/improvement-plan.md`.
- Mỗi dòng ở 20.2 có ít nhất một test tự động tái hiện tình huống sai rồi chứng minh đã sửa.
- Mỗi dòng ở 20.3 có một quyết định được ghi trong `docs/decisions.md` (ngày, lý do, phương án đã bỏ).

## 21. Prompt rà soát độc lập (gửi cho AI sau mỗi cột mốc, hoặc gửi ngay để rà lại hiện trạng)

Dùng prompt này để AI (tốt nhất là một phiên mới, không nhớ quá trình viết mã) kiểm tra lại toàn bộ kết quả. Phiên mới giúp AI không chấm điểm bài của chính mình. Dán nguyên khối dưới đây; muốn rà một gói cụ thể thì thêm dòng “Chỉ rà gói N” ở cuối.

```
Bạn là kỹ sư rà soát độc lập cho dự án Agent Island (Electron, TypeScript, React, Windows 10 và 11). Bạn KHÔNG phải người viết mã này. Nhiệm vụ: tìm ra những gì còn thiếu, sai, không thông minh, không an toàn, không đúng với yêu cầu, và báo cáo trung thực. Người sở hữu dự án nói tiếng Việt: mọi báo cáo viết bằng tiếng Việt đơn giản, dễ hiểu.

TÀI LIỆU GỐC: đọc đầy đủ bản “Prompt hoàn thiện Agent Island” (các mục 1 đến 20), đặc biệt mục 3 (ràng buộc và ngân sách), mục 19 (miễn phí và tương thích, ưu tiên cao nhất) và mục 18.3 (điều cấm). Mã nguồn và các file NOTES/ trong repo là “suự thật hiện tại”.

QUY TẮC LAM VIỆC
1. Chỉ rà soát và báo cáo. Không tự ý viết lại tính năng. Chỉ sửa ngay những lỗi chắc chắn, nhỏ, không đổi hành vi, mỗi lỗi một PR riêng trên nhánh fix/<slug>, còn lại để trong báo cáo.
2. Mọi kết luận phải có bằng chứng: đường dẫn file và số dòng, lệnh đã chạy và kết quả, hoặc chụp màn hình. Không có bằng chứng thì ghi “chưa xác minh”, không đoán.
3. Chạy thật: build, typecheck, test, perf, chạy ứng dụng, thử các kịch bản. “Test xanh” chỉ có giá trị khi test thực sự kiểm điều cần kiểm; hãy tìm test yếu, test bị nới lỏng, test luôn đúng.
4. Trên mỗi phần không thể tự kiểm (cần máy thật, tài khoản, thiết bị), liệt kê riêng kèm các bước người dùng phải làm. Không đánh dấu đạt.
5. Tuân thủ mục 18.3: không nhập khoá, token, mật khẩu thật; không gửi tin, email, lời mời; không đăng ký dịch vụ; không mua gì. Nếu bước kiểm cần những thứ đó, dừng và ghi cho người dùng.

BƯỚC 1 — RÀ RÀNG BUỘC CỨNG (đạt hay không, không có đạt một phần)
- MIỄN PHÍ: tìm mọi dependency, dịch vụ, API, chứng chỉ, SDK đòi trả phí, thẻ tín dụng, hoặc đăng ký tài khoản có phí. Liệt kê từng cái kèm file và đề xuất thay thế miễn phí.
- TƯƠNG THÍCH: chạy cài sạch trên Windows 10 22H2 và Windows 11 (máy ảo hoặc Sandbox), x64 và ARM64 nếu có thể. Kiểm tra: không cần quyền quản trị, không cần runtime ngoài (WebView2, .NET, VC++), không cần đăng nhập Microsoft, có bản portable, gỡ sạch. Mỗi API chỉ có trên Windows 11 cần có dự phòng cho Windows 10. Kiểm tra chế độ nhẹ trên máy yếu.
- KHÔNG vi phạm: telemetry, cào web hay API không chính thức của Facebook, Zalo, Instagram, Messenger, chèn DLL hay hook tiến trình khác, chiếm focus, tự gửi tin, hook để lại khi gỡ cài, token hoặc khoá riêng trong repo hay log. Dùng gitleaks và grep để chứng minh.

BƯỚC 2 — RÀ LUỒNG HOẠT ĐỘNG (chạy từng luồng từ đầu đến cuối, không chỉ đọc mã)
A. Không bỏ lỡ: từng nguồn (thông báo Windows, Gmail, Lịch, Microsoft, Telegram, Zalo/Facebook/Instagram/Messenger qua toast hoặc tiện ích, agent). Với mỗi nguồn: tin đến → chuẩn hóa → ghi hộp thư → quyết định hiển thị → hành động của người dùng. Thử: tắt app đột ngột, ngủ 8 giờ, mất mạng, hết token, bão 500 tin, tin trùng từ hai đường. Kết quả mong đợi: mất tin = 0.
B. Lịch: nhắc đúng giờ, đúng múi giờ, sự kiện lặp, cả ngày, đổi giờ mùa hè, máy ngủ qua giờ họp, đổi múi giờ, chỉnh đồng hồ.
C. Hồ sơ: Họp, Xem phim, Game, Trình chiếu, Tập trung, Ngủ. Với mỗi hồ sơ: bật đúng lúc, tắt đúng lúc, Alt+Tab không nhấp nháy, việc khẩn vẫn tới, tin thường vào hộp thư, có bản tóm tắt khi kết thúc, có nút sửa khi đoán sai.
D. Agent: hook → duyệt quyền → trả lời. Thử island tắt, sập giữa chừng, hết giờ, nhiều yêu cầu cùng lúc, trả lời trùng, lệnh nguy hiểm. Agent không được treo và không được tự cho phép.
E. Giải trí: nhạc (nhiều trình phát), phim toàn màn hình (không rớt khung hình), game borderless và exclusive (không bị anti-cheat chặn).
F. Cài, cập nhật, gỡ: cài sạch, onboarding dưới 3 phút, cập nhật chữ ký sai bị từ chối, rollback, gỡ sạch.

BƯỚC 3 — RÀ LOGIC VÀ ĐỘ THÔNG MINH
- Đọc core/arbiter, hồ sơ, quy tắc nhắc, khử trùng, chấm điểm ưu tiên. Tìm: điều kiện biên, xung đột giữa quy tắc, trạng thái kẹt, không giải thích được quyết định, lúc nào island bị phiền (bung quá nhiều, bung sai lúc) hoặc lúc nào bỏ sót (ẩn quá tay).
- Dùng fast-check hoặc sinh dữ liệu ngẫu nhiên để thử bất biến: không mất tin, không trùng, việc khẩn luôn tới, kết quả ổn định khi đảo thứ tự đầu vào.
- So sánh hành vi thực với các mục 7, 8, 20 của prompt gốc; liệt kê chỗ khác nhau.

BƯỚC 4 — RÀ HIỆU NĂNG VÀ ỔN ĐỊNH
- Đo lại theo mục 3 (RAM, CPU, khung hình, độ trễ, pin, dung lượng cài, khởi động), so với NOTES/perf-baseline.md. Nêu số thật, không làm tròn.
- Tìm rò rỉ bộ nhớ, handle, tiến trình mồ côi, vòng lặp polling còn sót, PowerShell thường trú, listener không được gỡ, timer không dừng khi ẩn.
- Thử chạy lâu (ít nhất vài giờ, nêu rõ nếu chưa đủ 72 giờ) và thử ngủ/dậy, đóng nắp, cắm rút màn hình, đổi DPI.

BƯỚC 5 — RÀ BẢO MẬT VÀ RIÊNG TƯ
- Electron: contextIsolation, sandbox, CSP, IPC chỉ cho phép kênh đã khai báo, Fuses. Máy chủ hook: chỉ 127.0.0.1, token, kiểm Host và Origin.
- redact: thử OTP tiếng Việt, khoá API, JWT, số thẻ. Tìm chỗ nội dung nhạy cảm rò ra log, ra prompt trợ lý, ra clipboard lịch sử.
- Cập nhật: chữ ký Ed25519 có bắt buộc thật không. Duyệt điện thoại: ghép đôi, mã hóa, thu hồi, chống phát lại. Plugin: quyền, giới hạn, hết hạn.

BƯỚC 6 — RÀ GIAO DIỆN VÀ TRẢI NGHIỆM
- Chụp ảnh mỗi trạng thái, tab, sáng và tối, 100% và 200% DPI, tiếng Việt và Anh. Tìm: chữ nhảy, nhấp nháy, đứt khung, emoji dùng làm icon, nút nhỏ hơn 44 px, thiếu trạng thái trống, tải, lỗi, thiếu tooltip, tương phản dưới AA, không dùng được bằng bàn phím, Narrator đọc sai.
- Đếm số bước để làm 8 việc thường gặp (xem tin mới, nhắc lại, duyệt quyền, đổi hồ sơ, tắt thông báo một cuộc chat, thêm việc cần làm, mở lịch, tạm ẩn island). Với mỗi việc, nêu nếu hơn 2 bước.
- Kiểm tra giao diện sạch: không tab rỗng, không hai thứ giành chỗ cùng lúc, một hoạt động chính một lúc.

BƯỚC 7 — TÌM TÍNH NĂNG CÒN THIẾU
So mục 6 đến 16 và 20.1 với hiện trạng. Với mỗi mục: đã có / có một phần / chưa có. Thêm ít nhất 10 đề xuất của riêng bạn về luồng hoặc tính năng hữu ích chưa có trong prompt gốc cho: người làm việc văn phòng, lập trình, sinh viên, người sáng tạo, game thủ, người xem phim nghe nhạc. Mỗi đề xuất nêu: giá trị cho người dùng, cách làm miễn phí, độ khó, rủi ro, có gây rối giao diện không.

BƯỚC 8 — BÁO CÁO (ghi vào NOTES/review-<ngày>.md và tóm tắt cho tôi)
1. Kết luận một câu: sẵn sàng phát hành hay chưa, vì sao.
2. Bảng lỗi, sắp theo mức: NGHIÊM TRỌNG (mất tin, rò dữ liệu, treo agent, vi phạm miễn phí hay tương thích), CAO, TRUNG BÌNH, THẤP. Mỗi lỗi: mô tả, bằng chứng, cách tái hiện, đề xuất sửa, độ khó.
3. Bảng ✅, ⚠️, ❌ cho từng tiêu chí nghiệm thu của các gói đã làm, có bằng chứng.
4. Số đo hiệu năng so với ngân sách.
5. Danh sách “Việc cần bạn làm” đánh số, thuật ngữ đơn giản.
6. 10 đề xuất tính năng ở bước 7, xếp theo giá trị trên công sức.
7. Những điều bạn không kiểm được và vì sao.

NGUYÊN TẮC: chỉ ghi ✅ khi đã chạy và thấy kết quả đúng. Không dùng dữ liệu giả rồi báo như thật. Không sửa test để cho qua. Nếu gặp điều mâu thuẫn với tài liệu gốc, nói rõ. Nếu mục nào tài liệu gốc viết sai về kỹ thuật Windows hay API của bên thứ ba, chỉ ra và đề xuất cách đúng.
```

**Cách dùng gợi ý:** gửi sau mỗi cột mốc M0 đến M7 (mục 17), và gửi một lần cuối trước khi phát hành. Mỗi lần rà mới, nhớ để AI chạy trên phiên mới để độc lập. Lỗi NGHIÊM TRỌNG phải sửa xong rồi mới sang cột mốc tiếp.
