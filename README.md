# Agent Island

Dynamic Island nhỏ ở giữa mép trên màn hình, cho bạn biết các agent Claude (Claude Code CLI, extension VS Code, app Claude) đang làm gì: bao nhiêu agent, project nào, nguồn nào, đang chạy / chờ bạn duyệt / đã xong / im lặng bất thường.

- **Electron + TypeScript + React + Motion.** Giao diện và ý tưởng (viên thuốc, bung/thu, hold-to-allow cho lệnh nguy hiểm) tham khảo `quiera-island` (GPL-3.0), viết lại bằng TypeScript; vì vậy dự án này cũng theo **GPL-3.0-or-later**.
- **Riêng tư:** mọi dữ liệu ở trên máy, không gọi mạng ra ngoài, không telemetry, không tự cập nhật. Server chỉ bind `127.0.0.1`, bắt buộc token, từ chối request có `Origin`.
- **Không làm phiền:** tắt Agent Island thì Claude vẫn chạy bình thường; hook luôn thoát mã 0, không in gì, và ghi dự phòng vào spool.

## Yêu cầu
Node.js 20+ (đã thử với Node 24), Windows 10/11 (đã kiểm chứng) hoặc macOS (code có, **chưa kiểm chứng**), Claude Code đã cài (đã thử với 2.1.347).

## Cài đặt và chạy (phát triển)
```sh
npm install
npm run build          # tsc (main) + vite (renderer)
npm start              # build rồi chạy app (khay hệ thống + island)
npm run dev            # chạy với vite dev server
npm test               # unit test (vitest)
```
Cài hook vào Claude Code (có sao lưu, gộp, không ghi đè hook của bạn):
```sh
npm run install-hooks              # chỉ đọc (khuyến nghị)
node dist/main/cli/index.js install-hooks --permissions   # thêm hook PermissionRequest (duyệt quyền từ island)
npm run uninstall-hooks            # gỡ đúng các mục của Agent Island
```
Phiên Claude **đang mở** phải khởi động lại để nhận hook. Hoặc dùng nút trong **Cài đặt** của app.
Thử không cần Claude: `npm run simulate` (app phải đang chạy).


## Module (trợ lý đa năng)
Mỗi tính năng là một module độc lập (bật/tắt ở Cài đặt › Module; module tắt thì không chạy và không đọc dữ liệu). Module lỗi tự tắt, hiện ⚠ trong Cài đặt, module khác vẫn chạy. Lõi chỉ có **trọng tài** (`src/core/arbiter.ts`, hàm thuần có test): ưu tiên 4 (agent xin quyền, cảnh báo hệ thống) tự bung và giữ; 3 (đang gọi, đang tập trung) compact liên tục; 2 (agent xong, hết giờ) bung ngắn; 1 (nhạc, agent đang chạy) compact; 0 chỉ khi bung thủ công. Tối đa 2 chip trái/phải, còn lại là chấm `+n`. Không làm phiền (thủ công, đang họp, đang tập trung) chỉ cho qua mức 4.

| Module | Trạng thái trên Windows 11 (đã thử) |
|---|---|
| Agent | ổn định (đã chạy với phiên Claude thật) |
| Nhạc | **hoạt động**: đọc System Media Transport Controls (Chrome/YouTube thật) và điều khiển phát/tạm dừng; chưa có ảnh bìa; macOS TODO |
| Cuộc gọi/họp | đọc registry `CapabilityAccessManager` (mic/camera đang dùng, tên ứng dụng); đã test bộ phân tích, chưa thử trong cuộc gọi thật; không phân biệt cuộc gọi với ghi âm khác |
| Hệ thống | CPU/RAM/ổ đĩa/pin/tiến trình ngốn CPU (đánh dấu nếu thuộc phiên Claude); **nhiệt độ: không khả dụng** trên Windows nếu không có quyền admin/driver (macOS dùng thermal state, chưa thử) |
| Tập trung, Ghi chú, Clipboard | hoạt động (clipboard tắt mặc định, chỉ trong RAM) |
| Trợ lý Claude | **Kết nối CLI (mặc định)**: chạy `claude -p` đã đăng nhập sẵn (thư mục trung lập, tắt công cụ + MCP, không lưu phiên, hook bỏ qua nó; ~6 s/câu, ≈ 0,01 USD vào gói của bạn — đã chạy thật). API key là lựa chọn phụ (chưa chạy thật vì chưa có key). Trợ lý chỉ **đề xuất** nhắc/hẹn giờ/ghi chú/lịch "hỏi Claude"; bạn bấm xác nhận trên thẻ (đã test phần kiểm tra đề xuất; thẻ xác nhận chưa bấm thử bằng tay) |
| Giọng nói | Mic trong trợ lý + phím tắt; nhận dạng bằng whisper.cpp **trên máy**, tải một lần ở Cài đặt › Giọng nói (kiểm SHA-256). Hai mức: **Chính xác** (large-v3-turbo, 574 MB) và **Nhanh** (small, 181 MB); máy có GPU NVIDIA tải thêm bản CUDA (≈ 700 MB) để bản Chính xác chạy ≈ 0,5–1 s mỗi câu thay vì ≈ 20 s trên CPU (whisper giữ mô hình đã nạp trong tiến trình nền chỉ nghe 127.0.0.1, bắt đầu nạp khi bạn bấm mic và tự tắt sau 5 phút không dùng). Trước khi nhận dạng: cắt im lặng đầu/cuối, tăng âm lượng mic nhỏ (tối đa ×8), Silero VAD chỉ đưa đoạn có tiếng nói vào (đệm 300 ms), lọc câu Whisper hay bịa ("Hãy subscribe cho kênh…", "Cảm ơn các bạn đã theo dõi"…) và câu lặp. Tắt bộ lọc ồn của trình duyệt theo mặc định (làm méo giọng). Chọn mic theo tên; nút **Thử mic** cho xem chữ, thời gian, GPU/CPU và nghe lại đúng những gì mic thu. **Đã đo** (RTX 3050, 5 câu tiếng Việt do TTS đọc rồi làm méo như mic laptop: cắt > 3,4 kHz, nhỏ, có ồn): Chính xác+GPU đúng 5/5 (chỉ khác cách viết số "3 giờ"), Nhanh sai 4/5; đoạn chỉ có tiếng ồn → rỗng. **Chưa thử**: giọng thật của bạn qua mic. |
| Lịch | `~/.agent-island/schedules.json`; chỉ chạy khi app đang mở (tắt app đúng giờ thì lần sau báo "trễ"). Lịch "hỏi Claude" chỉ trả lời từ kiến thức sẵn có, trừ khi bạn bật "cho phép tra web" |

Giao diện Việt/Anh (i18n), màu nhấn, ẩn island khỏi ảnh chụp, chế độ riêng tư (làm mờ nội dung), trang "Dữ liệu của bạn" ở Cài đặt, chế độ demo (Cài đặt › Nâng cao).

## Giao diện kiểu iPhone, hướng dẫn, giao diện màu

- Island chỉ hiện thẻ khi có dữ liệu thật: nhạc (thẻ có nút lớn), cuộc gọi, hẹn giờ, agent, cảnh báo máy, lịch. Chưa dùng thì không có nút (dock chỉ hiện nút Agent khi đã có phiên, Clipboard khi có nội dung).
- 6 giao diện màu (Cổ điển, Cực quang, Rừng đêm, Hoàng hôn, Hoa hồng, Đơn sắc) ở Cài đặt; hướng dẫn làm quen 6 bước chạy lần đầu, chạy lại ở Cài đặt › Nâng cao.
- Ảnh bìa album chưa có (thay bằng chữ cái đầu trên nền gradient).

## Cửa sổ Cài đặt

Thanh bên trái 7 mục (Chung, Tính năng, Claude & Trợ lý, Giọng nói, Thông báo & tập trung, Riêng tư & dữ liệu, Nâng cao). Cửa sổ co theo màn hình (tối đa 900×640) và mở thấp hơn island 72 px để không bị che; dưới ~820 px thanh bên thu thành cột icon. Mở thẳng một trang khi phát triển: `AGENT_ISLAND_SETTINGS=#voice` (tên trang: general, features, assistant, voice, notify, privacy, advanced).

## Giới hạn đã biết (module mở rộng)
- **Thông báo Zalo/Messenger/Telegram:** API `UserNotificationListener` của Windows cần ứng dụng có *package identity* (đóng gói MSIX); bản NSIS hiện tại không có. Chưa thử và **chưa làm**. macOS: cần Full Disk Access/Accessibility, không chính thức. Không làm scraping/đăng nhập giả.
- **Email, lịch, Telegram:** chưa làm (cần OAuth client của bạn / `api_id` Telegram).
- **Ghi chép họp:** chưa làm. Thu âm thanh hệ thống bằng WASAPI loopback khả thi trên Windows nhưng chưa khảo sát. (Giọng nói để hỏi trợ lý đã có, xem bảng module.)
- **Phát hiện đang chia sẻ màn hình:** không có API đáng tin; hiện dùng "mic/camera đang dùng" hoặc chế độ riêng tư thủ công để làm mờ nội dung, và `setContentProtection` để ẩn island khỏi ảnh chụp (chưa kiểm tra với từng phần mềm quay).
- **Onboarding 60 giây, theme, hiệu ứng giải trí:** chưa làm. Một số chuỗi trong timeline vẫn chỉ có tiếng Việt.
- **Tài nguyên:** tất cả module bật: ≈264 MB private (Electron ≈200 MB + PowerShell thường trú của module Nhạc ≈64 MB), CPU ≈0,3%: **vượt nhẹ ngưỡng 250 MB**; tắt module Nhạc để giảm.

## Duyệt quyền, giới hạn dùng, Codex (mới)
- **Duyệt quyền đầy đủ trên island:** hiện diff (Edit/MultiEdit/Write), kế hoạch (ExitPlanMode), trả lời câu hỏi (AskUserQuestion: chọn hoặc gõ câu trả lời khác), nút **Luôn cho phép** dùng đúng quy tắc `permission_suggestions` mà Claude Code đề xuất. Lệnh nguy hiểm (`src/core/danger.ts`: tách lệnh ghép, bỏ chuỗi trong nháy, nhận `sudo`/git/rm/SQL/terraform/curl|sh…) phải **giữ nút**, không bao giờ có "Luôn cho phép". Lựa chọn từ renderer luôn được kiểm tra lại ở main; lệch bất kỳ thì trả về terminal, không đoán.
- **Giới hạn dùng 5 giờ / tuần và % context:** qua status line (`hook.js --status`, không in gì). Chỉ đặt khi bạn chưa có status line riêng; gỡ hook cũng chỉ gỡ mục của mình. Có ước tính "đầy sau…" theo tốc độ dùng 1 giờ gần nhất.
- **Codex:** Cài đặt › Codex ghi `~/.codex/hooks.json` (qua PowerShell). Codex chỉ nhận cho phép/từ chối đơn giản. Mở Codex, gõ `/hooks` để tin cậy hook một lần. **Chưa kiểm chứng với Codex thật.**
- **Bước có thể mở:** nút ↗ trong timeline hiện file trong thư mục hoặc mở URL (không bao giờ chạy file). "File sửa" đếm file khác nhau.
- **Giao việc cho agent** từ tab Agent (mở terminal mới, tác vụ truyền qua biến môi trường nên không tiêm lệnh được). Chỉ Windows.
- **Duyệt từ điện thoại:** Cài đặt › Trả lời từ điện thoại → QR. Máy chủ chỉ mở khi bạn tạo liên kết (cổng ngẫu nhiên, mã 128 bit trong đường dẫn, 8 giờ, chỉ nhận kết nối từ mạng nội bộ). Lệnh nguy hiểm, câu hỏi, kế hoạch luôn phải trả lời trên PC (cả khi gọi thẳng API). Trang phải mở sẵn, không phải thông báo đẩy; HTTP thường nên chỉ dùng ở Wi-Fi tin cậy.
- **Launcher (Alt+Space, đổi được trong `config.json`: `launcherHotkey`):** cửa sổ riêng. Tìm app (Start Menu) và tệp trên các ổ cố định theo tên không dấu hoặc theo loại ("images", "ảnh cat"), tính toán (bộ phân tích riêng, không dùng eval), hẹn giờ ("5 min", "1h30", "pomodoro"), giao việc ("claude fix the tests"), tìm web ("g …"). Enter mở, Shift+Enter hiện trong thư mục. Chỉ mục nằm trong RAM (~20 MB cho ~100k tệp, dựng nền vài giây, bỏ `node_modules`, `.git`, `Windows`, `Program Files`, `AppData`…; tối đa 150k tệp, sâu 9 cấp) nên tệp mới tạo có thể chưa thấy tới lần làm mới sau (20 phút).
- **Kệ tạm (Shelf):** thả tệp vào island đang bung (ghim bằng Ctrl+Shift+A trước, vì Windows không báo kéo-thả vào cửa sổ đang xuyên chuột), kéo ra lại bằng kéo-thả của hệ điều hành, hoặc **gửi sang điện thoại** bằng QR (liên kết 10 phút, chỉ mạng nội bộ, tải trực tiếp, không cần app). Kệ chỉ giữ đường dẫn (không sao chép tệp); thư mục kéo ra được nhưng chưa gửi được. Chưa có bảng Share của Windows.
- Chưa làm so với Quiera (đang làm ở nhánh D/E/F/G): lịch iCal, điều khiển Wi-Fi/Bluetooth/âm lượng, peeks (sạc, Caps Lock, tai nghe…), thông báo hệ thống, lời bài hát, tự cập nhật, webcam gương.
- **Kệ › Chia sẻ…:** mở bảng Share của Windows (Nearby Share, Mail, Teams…) cho mọi tệp/thư mục trên kệ (lần đầu ≈ 11 s, sau ≈ 7 s vì chạy qua PowerShell). Cài đặt › Riêng tư: tắt "Giữ tệp trên Kệ" để kệ trống mỗi lần mở app.
- **Clipboard** bỏ qua bản copy mà trình quản lý mật khẩu đánh dấu riêng tư (`ExcludeClipboardContentFromMonitorProcessing`, `CanIncludeInClipboardHistory` = 0), giống Lịch sử clipboard của Windows.
- **Cài đặt › Chung › Island:** rê chuột để bung hoặc phải bấm, bấm xuyên viên thuốc (dừng chuột ~0,4 s mới bung), hoạt ảnh (Theo Windows / Giảm / Đầy đủ), sắp xếp và ẩn tab của dock. Ngôn ngữ có thêm "Theo Windows".

## Dùng
- Thu gọn: viên thuốc có chấm màu + số agent theo trạng thái.
- Khi có agent **chờ bạn** hoặc **xong**: island tự hiện (có âm báo, có thể tắt). *Chờ* không tự thu lại; *xong* thu lại sau ~6 giây (đổi được).
- Rê chuột 150 ms: bung danh sách; bấm một dòng: timeline (prompt, từng tool, thời lượng, subagent thụt lề, bước lỗi màu đỏ), thống kê (số tool, file sửa, token).
- Nút **Focus** đưa terminal/VS Code lên trên (best-effort, không tìm thấy thì báo rõ). Nút **×** ẩn dòng. Chuột phải: menu nhanh (tạm tắt thông báo 30 phút / 1 giờ, cài đặt, thoát).
- Ghim bằng 📌 / bấm vùng trống / phím tắt **Ctrl/Cmd+Shift+A** (đổi được). Esc thu lại khi đang ghim.
- Lịch sử 24 giờ: mục "Lịch sử" trong danh sách, có nút xóa.

### Trạng thái
| Trạng thái | Nguồn |
|---|---|
| idle | `SessionStart`; hoặc `Interrupt` (bạn nhấn Esc) |
| running | `UserPromptSubmit`, `PreToolUse`, `PostToolUse` |
| waiting | `Notification` loại `permission_prompt` / `elicitation_*` / `agent_needs_input`; hoặc có yêu cầu quyền đang giữ |
| done | `Stop` / `StopFailure` |
| stale | đang running nhưng không có hook **và** transcript không đổi trong ngưỡng (mặc định 120 s) |
| ended | `SessionEnd`, hoặc PID Claude không còn |

`idle_prompt` (Claude nhắc "đang chờ bạn" sau khi đã xong) bị bỏ qua có chủ đích để không kéo phiên đã *done* về *waiting*. Không có trạng thái "error": tool lỗi chỉ tô đỏ bước đó.

## Nguồn dữ liệu (đã kiểm chứng trên máy thật, Claude Code 2.1.347)
- **Hooks** → payload thật gồm `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `tool_name`, `tool_input`, `tool_use_id`, `duration_ms` (PostToolUse)...
- **Phân biệt nguồn:** biến `CLAUDE_CODE_ENTRYPOINT` (quan sát được `claude-vscode`; CLI là `cli`), `CLAUDE_PID` (PID tiến trình Claude, dùng kiểm tra còn sống). Nếu không có biến entrypoint thì suy yếu theo `TERM_PROGRAM`/`WT_SESSION`, nếu không nữa thì `unknown`.
- **Transcript** (`~/.claude/projects/*/<id>.jsonl`, chỉ đọc, đọc tăng dần): lấy token (cộng `input + output + cache_creation` mỗi message, loại trùng theo `message.id`) và tiêu đề `ai-title`. Định dạng có thể đổi theo phiên bản.
- **App Claude desktop** (khảo sát trên Windows, MSIX): không có hook công khai. App lưu phiên "Code" ở `%LOCALAPPDATA%\Claude-Data\<pkg>\claude-code-sessions\...\local_*.json` (có `cliSessionId` trùng `session_id` của hook, `cwd`, `title`, `lastActivityAt`). Adapter chỉ **đọc đúng các trường đó** để gắn nhãn `Desktop` + tiêu đề cho phiên đã thấy qua hook, **không suy ra trạng thái**. App đang mở thì hiện chip "app Claude: đang mở" (không có dữ liệu chi tiết). Khi khảo sát app đang tắt nên **chưa kiểm chứng lúc app chạy**; macOS chưa khảo sát (TODO).

## Cài đặt, dữ liệu
Thư mục `~/.agent-island/`: `config.json`, `token` (quyền 600 trên macOS), `spool.ndjson`, `sessions.json`, `hook.js` (bản chép của hook; đường dẫn chứa `agent-island` để gỡ chính xác). Che thông tin nhạy cảm (khóa `sk-…`, `Bearer`, `KEY=`, `--password`, `user:pass@`…) trước khi hiển thị/lưu; prompt và lệnh chỉ lưu tối đa 80 ký tự (tắt hẳn được trong Cài đặt).

## Đóng gói
```sh
npm run dist     # electron-builder: NSIS (Windows) / dmg (macOS)
```
Chưa ký số. Windows: SmartScreen có thể cảnh báo ("More info → Run anyway"). macOS: chưa notarize nên mở bằng **chuột phải → Open** lần đầu. Đã dựng được `release/Agent Island Setup 0.1.0.exe` (NSIS) và chạy được bản `win-unpacked`; **chưa cài thử installer trên máy sạch**.

## Khắc phục sự cố
- *Island trống:* kiểm tra hook đã cài (Cài đặt) và phiên Claude đã khởi động lại sau khi cài. `~/.agent-island/spool.ndjson` phình lên nghĩa là hook không gửi được (app tắt / sai cổng / sai token).
- *Cổng bận:* đổi cổng ở Cài đặt rồi khởi động lại app; không cần cài lại hook vì hook đọc cổng từ `config.json`.
- *settings.json hỏng JSON:* `install-hooks` dừng và báo lỗi, không tự sửa.
- *Gỡ hoàn toàn:* `npm run uninstall-hooks`, thoát app, xóa `~/.agent-island/`.

## Thư viện (chỉ những gì cần)
`electron` (cửa sổ trong suốt/luôn trên cùng/tray), `qrcode-generator` (mã QR cho điện thoại, MIT, không phụ thuộc), `react` + `react-dom` (UI), `motion` (spring cho island), `vite` + `@vitejs/plugin-react` (build UI), `typescript`, `vitest` (test), `electron-builder` (đóng gói), `concurrently`/`wait-on`/`cross-env` (chỉ cho `npm run dev`).

## Hạn chế đã biết / TODO
- **RAM/CPU:** Electron đo được ≈145 MB private (4 tiến trình) và CPU ≈0.3% khi rảnh trên Windows; sát ngưỡng 150 MB, không dưới được nhiều hơn với Electron.
- **Thời gian hook:** `node` khởi động ≈70 ms trên máy thử, hook thêm ≈15 ms; **không đạt** mục tiêu <50 ms/lần vì chi phí khởi động Node. (Hook gửi `async` không được dùng vì cần ghi spool đồng bộ.)
- Nhấn Esc: tài liệu nói có sự kiện `Interrupt` (và `Stop` không chạy); **chưa tự kiểm chứng bằng phím Esc thực** trong phiên tương tác. Dự phòng: stale → ended theo PID.
- "Bấm ra ngoài để thu lại": cửa sổ island xuyên chuột nên không bắt được click ngoài; dùng Esc / phím tắt / 📌.
- macOS (tai thỏ, focus AppleScript, tray template) **chưa kiểm chứng**; chưa có `.dmg`.
- Chưa cài thử installer NSIS trên máy sạch.
- Chưa kiểm chứng PermissionRequest với phiên Claude thật bấm Allow trên island (đã test broker bằng unit test và đường hook→server).

## Trò chuyện với trợ lý (ngay trên island)

Mở tab Trợ lý trên island (phím tắt mở trợ lý, hoặc menu khay).

- Thanh trên: ⟲ lịch sử các cuộc trò chuyện (tìm, xóa từng cái hoặc xóa hết), ✎ cuộc trò chuyện mới.
- Thanh soạn tin: micro (nói để nhập chữ), nút **nói chuyện trực tiếp** (mặc định `Ctrl+Alt+L`), gửi/dừng.
- Nói trực tiếp: nghe → trả lời và đọc từng câu → nghe tiếp; có thể nói chen ngang khi trợ lý đang nói (nên dùng tai nghe).
- Làm việc: nhắc việc, hẹn giờ, ghi chú, mở ứng dụng/tệp, tìm web, giao việc cho Claude/Codex. Mọi hành động **chỉ chạy khi bạn bấm Xác nhận**.
- "Kèm trạng thái agent", cách kết nối, model, tra web: trong Cài đặt › Trợ lý.
- Riêng tư: hội thoại lưu cục bộ ở `~/.agent-island/conversations.json`; tên dự án và (nếu bật) trạng thái agent được gửi cho mô hình.
