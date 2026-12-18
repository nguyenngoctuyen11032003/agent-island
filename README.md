# Agent Island

Dynamic Island nhỏ ở giữa mép trên màn hình Windows. Island cho bạn biết các agent **Claude Code** (CLI, extension VS Code, app Claude) và **Codex** đang làm gì: bao nhiêu agent, project nào, nguồn nào, đang chạy, chờ bạn duyệt, đã xong hay im lặng bất thường. Bạn duyệt quyền ngay trên island. Ngoài ra island có trợ lý chat qua Claude CLI hoặc Codex CLI, cùng các module tiện ích: lịch họp, điều khiển nhanh, peeks, thông báo, nhạc có lời, giọng nói, ghi chú, hẹn giờ, kệ tệp, launcher.

- **Electron 45 + TypeScript + React 19 + Motion.** Giao diện và ý tưởng tham khảo [Quiera Island](https://github.com/quierapro/quiera-island) (GPL-3.0), viết lại bằng TypeScript, không chép mã. Vì vậy dự án theo **GPL-3.0-or-later** (xem `LICENSE`, `THIRD_PARTY_NOTICES.md`).
- **Không làm phiền:** tắt Agent Island thì Claude và Codex vẫn chạy bình thường. Hook luôn thoát mã 0, không in gì, và ghi dự phòng vào spool khi app tắt.
- **Module độc lập:** mỗi tính năng bật/tắt riêng ở Cài đặt › Tính năng. Module lỗi tự tắt và hiện ⚠, module khác vẫn chạy. Các module mới (Lịch, Điều khiển, Peeks, Thông báo, Lời bài hát, Cập nhật, Codex) **mặc định tắt**.

## Riêng tư và kết nối mạng

Không telemetry. Server nội bộ chỉ bind `127.0.0.1`, bắt buộc token và từ chối request có `Origin`. Mọi tham số IPC được kiểm ở main. Tiến trình con chạy bằng mảng tham số, không nối chuỗi shell. Bí mật (khoá `sk-…`, `Bearer`, `KEY=`, `--password`, `user:pass@`…) được che trước khi hiển thị, lưu hay ghi log.

App **chỉ ra mạng trong các trường hợp dưới đây**, mỗi trường hợp gắn với một việc bạn bật hoặc bấm. Trang "Dữ liệu của bạn" trong Cài đặt › Riêng tư liệt kê lại từng mục.

| Khi nào | Gửi tới | Gửi gì |
|---|---|---|
| Bạn hỏi trợ lý | Anthropic (qua `claude` CLI) hoặc OpenAI (qua `codex` CLI) đã đăng nhập trên máy bạn; hoặc `api.anthropic.com` nếu bạn dùng API key riêng | Câu hỏi, lịch sử hội thoại đang mở, tên dự án, trạng thái agent nếu bạn bật "Kèm trạng thái agent", và các sự kiện lịch 48 giờ tới khi module Lịch bật và câu hỏi nói về lịch (đã che bí mật, theo chế độ riêng tư). Tính vào gói hoặc hạn mức của bạn. |
| Bạn bật "Cho phép tra web" của trợ lý (mặc định tắt) | Provider tự tra web từ phía họ | Nội dung tìm kiếm do model tự tạo từ câu hỏi |
| Launcher hoặc thẻ trợ lý mở tìm web | Trình duyệt mở `duckduckgo.com` | Từ khoá tìm kiếm |
| Lịch (module bật, bạn dán link) | Máy chủ lịch trong link iCal (Google, Outlook, iCloud…) | Một yêu cầu `GET` tới link của bạn |
| Lời bài hát (module bật **và** bạn đồng ý) | `lrclib.net` | Tên bài, nghệ sĩ, thời lượng |
| Kiểm tra cập nhật (module bật hoặc bấm "Kiểm tra ngay") | GitHub Releases | Không gửi dữ liệu của bạn; chỉ tải `latest.json` và trình cài |
| Lần đầu dùng giọng nói | GitHub (whisper.cpp), Hugging Face (mô hình nhận dạng, giọng đọc Piper) | Không gửi dữ liệu của bạn; chỉ tải tệp, có kiểm SHA-256 |
| Bạn tạo liên kết cho điện thoại (duyệt quyền, gửi tệp từ Kệ) | Mạng nội bộ của bạn, không ra Internet | Trang duyệt hoặc tệp bạn chọn. Duyệt quyền: chỉ nghe khi đã ghép thiết bị, HTTPS tự ký, mã ghép dùng một lần hết hạn sau 2 phút (xem `docs/pairing-threat-model.md`). Gửi tệp từ Kệ: liên kết 10 phút |
| Bạn bật "Môi trường từ xa" trong Cài đặt › Agent | Chỉ trên máy này: 127.0.0.1 (WSL mirrored, `ssh -R`, container) và, riêng WSL NAT, MỘT địa chỉ riêng của giao diện ảo vEthernet (WSL). Không bao giờ 0.0.0.0 hay LAN | Sự kiện hook của agent chạy trong môi trường đó (lệnh, tên dự án, yêu cầu duyệt). Xác thực bằng token riêng mỗi môi trường, thu hồi được; mặc định TẮT |

Giọng nói được nhận dạng **trên máy** (whisper.cpp), không gửi âm thanh đi đâu. Thông báo Windows được chép (nếu bạn đồng ý) chỉ giữ trong bộ nhớ.

## Bảo mật

- Báo lỗ hổng **riêng tư** theo [`SECURITY.md`](SECURITY.md) (đừng mở issue công khai).
- Island gửi/lưu gì và kết nối tới đâu: [`docs/privacy.md`](docs/privacy.md); mô hình đe dọa ghép đôi điện thoại: [`docs/pairing-threat-model.md`](docs/pairing-threat-model.md).
- Bản phát hành đi kèm SHA-256 (`SHA256SUMS`) và SBOM CycloneDX; cách tự kiểm SHA-256, chữ ký Ed25519 và xử lý cảnh báo SmartScreen: [`docs/releases/PROCESS.md`](docs/releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
- Trình cài hiện **chưa ký số** (Authenticode); chính sách ký khi có chứng chỉ: [`CODE_SIGNING_POLICY.md`](CODE_SIGNING_POLICY.md).
- App đóng gói bật Electron Fuses (tắt `ELECTRON_RUN_AS_NODE`, `NODE_OPTIONS`, `--inspect`; chỉ nạp mã từ `app.asar`).

<!-- THÊM SAU KHI ĐƯỢC SIGNPATH FOUNDATION DUYỆT và bản phát hành đầu tiên được ký thật (đừng bỏ chú thích trước đó, vì sẽ thành khẳng định sai):

Free code signing provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

-->

## Yêu cầu

- Windows 10/11 (đã kiểm chứng trên Windows 11). Code có nhánh macOS nhưng **chưa kiểm chứng**.
- Node.js 22+ (CI chạy Node 22 và 24).
- Claude Code (đã thử 2.1.347–2.1.348) và/hoặc Codex CLI (đã thử 0.166.0) nếu muốn theo dõi hoặc dùng làm trợ lý.

## Cài đặt và chạy

Bản cài cho người dùng: tải `Agent-Island-Setup-X.Y.Z.exe` ở GitHub Releases. Bản này **chưa ký số**, nên SmartScreen có thể cảnh báo: so SHA-256 ở ghi chú phát hành, rồi chọn "More info" → "Run anyway".

Phát triển:
```sh
npm install
npm run build          # tsc (main) + vite (renderer)
npm start              # build rồi chạy app (khay hệ thống + island)
npm run dev            # chạy với vite dev server
npm run test:win      # vitest, tự chuẩn hóa chữ ổ đĩa viết hoa (`D:\…`; `d:\…` làm vitest báo "No test suite found")
npm run qa            # typecheck + test + cổng lõi + quét bí mật (xem CONTRIBUTING.md, docs/qa-matrix.md)
npm run simulate       # bơm sự kiện giả khi app đang chạy, không cần Claude
AGENT_ISLAND_MOCK_CHAT=1 npm run dev   # trợ lý dùng provider giả, không tốn token
```

### Hook Claude Code
Cài ở **Cài đặt › Claude & Trợ lý**, hoặc bằng dòng lệnh. Lệnh có sao lưu và chỉ thêm mục của Agent Island, không ghi đè hook của bạn:
```sh
npm run install-hooks                                      # chỉ theo dõi
node dist/main/cli/index.js install-hooks --permissions    # thêm PermissionRequest để duyệt quyền trên island
npm run uninstall-hooks                                    # gỡ đúng các mục của Agent Island
```
Phiên Claude **đang mở** phải khởi động lại để nhận hook.

Để duyệt quyền trên island, cài hook có `--permissions` **và** bật "Allow / Deny ngay trên island" ở Cài đặt › Claude & Trợ lý (mặc định tắt; khi tắt, quyền vẫn được hỏi ở terminal). Island chỉ nhận yêu cầu khi Claude thật sự hỏi: ở chế độ quyền auto/bypass, với `claude -p`, hoặc khi Claude tự cho phép một thao tác thì không có gì để duyệt.

### Hook Codex
1. Vào **Cài đặt › Codex**: trang hiện phiên bản Codex, thư mục `$CODEX_HOME` (mặc định `~/.codex`), Node.js và trạng thái hook. Bấm **Cài**. Bật "Duyệt quyền trên island" nếu muốn duyệt quyền Codex trên island.
2. Mở Codex, gõ **`/hooks`** và tin cậy các hook của Agent Island. Việc này chỉ cần làm một lần; Codex không chạy hook chưa được tin cậy.
3. Bấm **Kiểm tra kết nối** để chạy hook thật với chuỗi sự kiện giả. Bốn bước kiểm phải ✓, và một phiên "codex-test" hiện trên island.

Trên Windows, Codex chạy hook qua PowerShell. Hook ghi vào `hooks.json` có sao lưu, gộp với hook của bạn, và bấm Gỡ thì chỉ gỡ đúng mục có dấu `agent-island`. Codex chỉ nhận **cho phép / từ chối** đơn giản: không có "Luôn cho phép", không trả lời câu hỏi. Hết thời gian chờ thì câu hỏi quay về terminal.

### Chọn provider và model cho trợ lý
- Bộ chọn model nằm ngay trong khung trợ lý, chia hai nhóm **Claude** và **Codex**. Mỗi nhóm có mục "Mặc định" (để CLI tự chọn) và các model:
  - Claude: các alias fable, opus, sonnet, haiku;
  - Codex: đọc từ `~/.codex/models_cache.json`.
- Model và provider được nhớ theo từng cuộc trò chuyện. Mức suy nghĩ (effort) chỉ hiện những mức mà model hỗ trợ.
- Model mặc định cho hội thoại mới chỉnh ở **Cài đặt › Claude & Trợ lý**. Ở đó cũng có thời gian chờ (30–1800 s, mặc định 300) và tuỳ chọn tra web.
- Khi provider đang chọn chưa cài, chưa đăng nhập hoặc hết hạn mức:
  - trợ lý hiện lệnh cần chạy (ví dụ `claude auth login`, `codex login`) để bạn copy;
  - nếu provider kia dùng được, hiện thêm nút **Chuyển sang …**.
  - App **không bao giờ tự đổi** provider.
- Trợ lý chạy CLI trong thư mục trung lập `~/.agent-island/assistant-cwd`, không có công cụ ghi hay chạy lệnh:
  - Claude: tắt tool và MCP;
  - Codex: sandbox read-only, `approval_policy=never`. Lưu ý: sandbox read-only của Codex vẫn **đọc** được tệp ngoài thư mục đó.
- Trợ lý chỉ **đề xuất** hành động (nhắc việc, hẹn giờ, ghi chú, mở app, giao việc). Hành động chỉ chạy khi bạn bấm **Xác nhận** trên thẻ.

## Tính năng và trạng thái

✅ đã kiểm chứng trên Windows 11 thật · ⚠️ có code và test nhưng chưa kiểm chứng đầy đủ trên máy thật · ❌ chưa làm. Chi tiết từng phần nằm trong `NOTES/<phần>.md`.

| Tính năng | Trạng thái | Ghi chú |
|---|---|---|
| Theo dõi phiên Claude Code (trạng thái, timeline, token, nguồn CLI/VS Code/Desktop) | ✅ | Đã chạy với phiên Claude thật. App Claude desktop chỉ gắn nhãn và tiêu đề, không suy ra trạng thái. |
| Duyệt quyền Claude trên island (diff, kế hoạch, câu hỏi, Luôn cho phép, giữ nút cho lệnh nguy hiểm) | ✅ | E2E trên main (`NOTES/e2e.md`): Cho phép, Từ chối và lệnh nguy hiểm (nút giữ) với phiên Claude thật. Cần bật "Allow / Deny ngay trên island". Chưa thử diff, kế hoạch và câu hỏi với phiên thật. |
| Giới hạn dùng 5 giờ / tuần của Claude, % context, "đầy sau…" | ✅ | Qua status line; chỉ đặt khi bạn chưa có status line riêng. |
| Theo dõi phiên Codex (hook 7 sự kiện, island hiện "Codex · Đang suy nghĩ…") | ⚠️ | Đã chạy với codex-cli 0.166.0 thật: SessionStart và UserPromptSubmit tới app. PreToolUse, PermissionRequest, Stop, SessionEnd chưa thấy với một lượt chạy thành công (tài khoản thử hết credit). |
| Duyệt quyền Codex, nhãn nguồn Codex, dọn phiên chết (mỗi 30 s), giới hạn dùng Codex cạnh Claude trên vòng usage | ⚠️ | Đã nối vào app (#32, #33) và có test. Chưa duyệt quyền với một phiên Codex thật. |
| Trợ lý qua Claude CLI | ✅ | Đã chạy haiku và sonnet thật: 7,7–8,8 s/câu tính cả khởi động CLI, chữ chạy dần. Dừng giữa chừng giết cả cây tiến trình. |
| Trợ lý qua Codex CLI | ✅ | E2E trên main: trả lời thật trong cùng hội thoại sau khi hỏi Claude (13,9 s). Báo lỗi đăng nhập/hết hạn mức kèm lệnh, không tự đổi provider. |
| Giao diện trợ lý mới (bộ chọn model, lịch sử, dừng, tạo lại, mở rộng) | ✅ | Chạy với provider giả và với Claude thật. |
| Sửa câu hỏi cuối (thay nội dung rồi trả lời lại), trợ lý kèm lịch 48 giờ khi hỏi về lịch | ⚠️ | Đã nối (#32), có test. Chưa ghi lần chạy thật. |
| Giọng nói (whisper.cpp trên máy, VAD, nói trực tiếp, đọc trả lời bằng Piper) | ⚠️ | Đo bằng câu TTS làm méo: bản Chính xác + GPU đúng 5/5. Tự tải lần đầu chưa thử trên máy sạch. Chưa thử với giọng thật của bạn qua mic. |
| Lịch iCal, nhắc trước cuộc họp, nút Tham gia (Teams, Meet, Zoom, Webex) | ✅ | Link lưu mã hoá bằng `safeStorage`. Đã chạy với server HTTPS cục bộ và lịch công khai của Google. Lịch Outlook và iCloud thật chưa thử. |
| Điều khiển nhanh: Wi-Fi, Bluetooth, âm lượng tổng, thiết bị phát, âm lượng từng app | ⚠️ | Đọc trạng thái đúng trên máy thật. Chưa thử bật/tắt radio, kết nối mạng hay kéo thanh âm lượng thật. |
| Gương webcam | ✅ | Mở 640 px, lật gương, tắt camera khi rời tab. Quyền camera chỉ cấp khi module Điều khiển bật (#33). |
| Peeks: sạc, thiết bị âm thanh, Caps/Num Lock, âm lượng | ⚠️ | Đọc trạng thái máy đúng; peek thử hiện đúng. Chưa thử bằng thao tác thật (rút sạc, cắm tai nghe). |
| Thông báo: trung tâm nội bộ, chép thông báo Windows của mọi app (Zalo, Messenger, Teams…) | ✅ | QA trên main: chép được thông báo thật của các app. Phần chép **tắt mặc định**: bật module Thông báo, rồi bật và đồng ý ở Cài đặt › Thông báo & tập trung. Bấm thông báo mở app gửi nó. |
| Không bỏ lỡ tin: tin ưu tiên vượt Không làm phiền, "N tin chờ" và tóm tắt tin lỡ, chép mã OTP, nhắc lại sau 15 phút | ⚠️ | Có test cho luật khớp, dò OTP và đếm tin lỡ (`tests/peeks-media/notif-rules.test.ts`). Chưa ghi lần chạy thật. |
| Lời bài hát đồng bộ (LRCLIB) | ⚠️ | Chưa đồng ý thì không gọi mạng. Đồng ý rồi thì LRCLIB thật trả lời có thời gian và ghi cache (E2E). Chưa xem lời chạy theo nhạc đang phát thật. |
| Ảnh bìa album và màu nhấn từ ảnh | ⚠️ | Có code (đọc thumbnail SMTC; không có ảnh thì dùng chữ cái đầu). Chưa có ghi chép một lần chạy thật. |
| Nhường chỗ cho app toàn màn hình | ✅ | E2E: Edge toàn màn hình thì island ẩn sau khoảng 1 s, thoát thì hiện lại sau 0,5 s. |
| Nhạc đang phát (SMTC: phát/tạm dừng/chuyển bài/tua) | ✅ | |
| Nhạc ngay trên viên thuốc: rê chuột hiện ⏯ / ⏭, cuộn để chỉnh âm lượng (bước 4%) | ⚠️ | Có test (#44). Chỉnh âm lượng cần bật module Điều khiển; chưa bật thì viên thuốc báo "Cần Điều khiển". Viên thuốc nhạc chờ 450 ms mới bung để kịp bấm nút. |
| Tiết kiệm pin: Tự động / Luôn bật / Tắt (Cài đặt › Chung › Pin & hiệu năng) | ⚠️ | Mặc định Tự động: bật khi rút sạc hoặc pin dưới 30%. Khi bật, hoạt ảnh lặp chạy một lần rồi dừng; poll nền (hệ thống, pin, mic/camera, clipboard, nhạc) chậm khoảng 3 lần. Helper toàn màn hình và Ctrl hai lần vẫn chạy. Có test (#44). |
| Cuộc gọi/họp (mic/camera đang dùng) | ⚠️ | Bộ phân tích đã có test; chưa thử trong cuộc gọi thật. |
| Hệ thống (CPU/RAM/ổ đĩa/pin, tiến trình ngốn CPU) | ✅ | Nhiệt độ không khả dụng trên Windows nếu không có quyền admin hoặc driver. |
| Tập trung, Ghi chú, Hẹn giờ có chuông, Clipboard (bỏ qua bản copy riêng tư) | ✅ | Clipboard tắt mặc định, chỉ trong RAM. |
| Kệ tạm, gửi tệp sang điện thoại bằng QR, bảng Share của Windows | ✅ | Gửi thật tới một app đích (Nearby Share, Mail) chưa thử. |
| Launcher (tìm app, tệp, tính toán, hẹn giờ, giao việc, tìm web) | ✅ | |
| Duyệt quyền từ điện thoại | ⚠️ | Đã kiểm bằng máy khách giả (TLS, mã dùng một lần, thu hồi, chống phát lại); **chưa thử với điện thoại và Wi-Fi thật**. Chỉ mạng nội bộ, tắt khi chưa ghép. Lệnh nguy hiểm, câu hỏi và kế hoạch luôn phải trả lời trên PC. |
| "Luôn cho phép" do island quản lý (phạm vi, hạn, thu hồi), nhật ký quyết định, hàng đợi duyệt nhiều yêu cầu | ✅ | Chạy thật trong app cô lập: tạo quy tắc từ thẻ quyền, lần sau tự duyệt, thu hồi thì hỏi lại, lệnh nguy hiểm luôn hỏi. Chưa thử với Claude Code/Codex thật hủy hook khi trả lời ở terminal. |
| Agent mới (Gemini CLI, Cursor, Copilot CLI, OpenCode, Aider), môi trường từ xa WSL2/SSH/container | ⚠️ | Có test chuẩn hóa và fuzz máy chủ hook. Chưa thử với công cụ hoặc môi trường thật. Xem `NOTES/agent-compat.md`, `NOTES/agents-remote.md`. |
| Kiểm tra và cài cập nhật (chỉ khi bạn đồng ý; kiểm SHA-256, và chữ ký Ed25519 khi đã đặt khoá công khai) | ⚠️ | Có test với server giả. Chưa cập nhật thật giữa hai bản phát hành. |
| Tự khởi động cùng Windows, một bản chạy duy nhất (mở lần hai đưa island lên, `--settings` mở Cài đặt), tự tải lại khi renderer crash, log xoay vòng | ⚠️ | Đã nối (#33), có test. Chưa thử crash thật. |
| Trình cài NSIS, gỡ cài đặt hỏi gỡ hook và xoá dữ liệu | ⚠️ | Đã build, cài im lặng, chạy và gỡ im lặng thật. Script gỡ hook chạy đúng trong bản đã cài. Hai hộp thoại hỏi khi gỡ có giao diện chưa thử. |
| Giao diện Việt/Anh (có "Theo Windows"), 6 giao diện màu, chế độ riêng tư, ẩn khỏi ảnh chụp, hướng dẫn làm quen | ✅ | |
| macOS | ⚠️ | Có code (tai thỏ, focus AppleScript); chưa kiểm chứng, chưa có `.dmg`. |

## So với Quiera Island

| Quiera có | Agent Island |
|---|---|
| Agent Claude, duyệt quyền, giới hạn dùng | Có |
| Agent Codex | Có |
| Lịch iCal + Tham gia | Có |
| Wi-Fi, Bluetooth, âm thanh, gương webcam | Có |
| Peeks, thông báo hệ thống, lời bài hát, ảnh bìa | Có |
| Nhường chỗ khi toàn màn hình | Có |
| Tự cập nhật có kiểm chữ ký, tự khởi động, CI/phát hành | Có (chưa phát hành bản nào) |
| Launcher, hẹn giờ, kệ + QR, clipboard, phím tắt, chọn màn hình, hướng dẫn | Có |
| Phím tắt nhấn đúp Ctrl | Có, chỉ Windows, mặc định tắt (tốn thêm khoảng 70 MB khi bật) |
| Trình cài đã ký số, bản macOS đã notarize | ❌ Chưa có chứng chỉ |

Agent Island có thêm những thứ Quiera không có: trợ lý chat qua Claude/Codex CLI, giọng nói trên máy, duyệt quyền từ điện thoại, và chia sẻ cả thư mục qua bảng Share.

## Dùng

- **Thu gọn:** viên thuốc có chấm màu và số agent theo trạng thái. Khi có agent **chờ bạn** hoặc **xong**, island tự hiện, có âm báo (tắt được). *Chờ* không tự thu lại; *xong* thu lại sau ~6 giây (chỉnh được).
- **Bung:** rê chuột (hoặc bấm, tuỳ Cài đặt › Chung › Island) để xem danh sách. Bấm một dòng để xem timeline: prompt, từng tool, thời lượng, subagent thụt lề, bước lỗi màu đỏ, số tool, file sửa, token.
- **Nút trên mỗi phiên:**
  - **Focus**: đưa terminal hoặc VS Code lên trên (best-effort);
  - **×**: ẩn dòng;
  - ↗: mở file hoặc URL của bước đó (không bao giờ chạy file).
- **Chuột phải**: menu nhanh (tạm tắt thông báo 30 phút / 1 giờ, cài đặt, thoát).
- **Phím tắt** (đổi ở Cài đặt › Chung › Phím tắt). Bộ mặc định tránh các phím Windows và ứng dụng phổ biến đã dùng (Alt+Space, Ctrl+Shift+A, Ctrl+Alt+L…):

  | Việc | Mặc định |
  |---|---|
  | Bung / thu island | Ctrl+Alt+K |
  | Mở trợ lý | Ctrl+Alt+G |
  | Nói để ra lệnh (mic chỉ mở khi bấm) | Ctrl+Alt+W |
  | Tìm nhanh (launcher) | Ctrl+Alt+Space |
  | Nói chuyện trực tiếp với AI (mic mở liên tục) | Để trống, để không vô tình bật mic; gợi ý Ctrl+Alt+Shift+L |
  | Nhấn Ctrl hai lần để bung / thu | Tắt; chỉ Windows, cần một tiến trình nền (khoảng 70 MB) |

  - Trong khung trợ lý: Ctrl+/ mở bộ chọn model, Ctrl+Shift+M nói để nhập chữ. Esc thu island lại.
  - Phím bị ứng dụng khác chiếm thì Cài đặt báo rõ phím nào không đăng ký được.
  - Cập nhật từ bản cũ: nếu bạn chưa từng tự đặt phím nào thì app điền bộ mặc định trên một lần; đã tự đặt dù chỉ một phím thì giữ nguyên lựa chọn của bạn.
- **Dock** chỉ hiện tab khi có lý do: module đang bật, có dữ liệu. Sắp xếp và ẩn tab ở Cài đặt › Chung › Island.
- **Lịch sử 24 giờ:** mục "Lịch sử" trong danh sách, có nút xoá.

### Không bỏ lỡ tin quan trọng

Cần module **Thông báo** bật và phần chép thông báo Windows đã được đồng ý (bước "Không bỏ lỡ tin nhắn công việc" trong hướng dẫn làm quen, hoặc Cài đặt › Thông báo & tập trung). Cài đặt nằm trong nhóm "Không bỏ lỡ tin quan trọng" của trang đó.

- **App hoặc người gửi ưu tiên:**
  - Mặc định trống; có gợi ý Teams, Outlook, Zalo, Slack.
  - Mỗi mục là tên app như Windows hiển thị ("Teams" khớp "Microsoft Teams") hoặc tên người gửi trong tiêu đề thông báo.
  - Không phân biệt hoa thường và dấu, khớp trọn cụm từ ("Teams" không khớp "Steamship").
  - Không dò trong nội dung tin, nên người khác nhắc tên ai đó không làm tin thành ưu tiên.
- **Tin ưu tiên vượt Không làm phiền** (mặc định bật): tin ưu tiên vẫn bung lên island khi Không làm phiền, đang tập trung hay đang họp, và hiện lâu hơn (10 giây so với 6 giây). Đang họp hoặc tập trung thì chỉ hiện tên app kèm "Tin ưu tiên", không hiện nội dung. Tắt mục này thì tin ưu tiên cũng chỉ được đếm như tin thường.
- **Tin thường lúc Không làm phiền** không bung, chỉ được đếm: viên thuốc hiện "N tin chờ".
- **Tóm tắt tin bị lỡ** (mặc định bật): khi hết tập trung, họp hay Không làm phiền, island hiện một lần "Bạn có N tin…" kèm tối đa 3 nguồn; bấm để mở tab Thông báo. Bộ đếm chỉ giữ số tin và tên app, không giữ nội dung.
- **Nhắc việc vượt Không làm phiền** (mặc định bật): nhắc việc bạn tự đặt qua trợ lý vẫn hiện đúng giờ.
- **Nhắc họp** (module Lịch): bung nhắc trước giờ họp theo số phút đã đặt (mặc định 5). Từ 2 phút trước giờ họp, với sự kiện bận hoặc có link họp, lời nhắc lên mức 4: vượt Không làm phiền và Tập trung, có đếm ngược, nút **Tham gia** và **Bỏ qua** ngay trên island, giữ đến khi bạn bấm.
- **Hành động nhanh trên thông báo:**
  - **Chép mã:** khi tin có mã OTP hoặc mã xác thực. App loại số tiền, số điện thoại và ngày giờ. Mã chỉ nằm ở tiến trình chính, không gửi xuống giao diện; bị che sau 10 phút; tự xoá khỏi clipboard sau 60 giây và không vào lịch sử clipboard của island. Lưu ý: lịch sử clipboard của Windows (Win+V) vẫn có thể giữ lại mã.
  - **Nhắc lại sau 15 phút:** gỡ tin khỏi island rồi hiện lại như tin mới. Toast của Windows vẫn giữ trong trung tâm thông báo. Chỉ giữ trong bộ nhớ: tắt module hoặc thoát app thì mất.
  - **Mở:** mở app gửi tin.

### Trạng thái phiên
| Trạng thái | Nguồn |
|---|---|
| idle | `SessionStart`; hoặc `Interrupt` (bạn nhấn Esc; chưa kiểm bằng phím Esc thật, dự phòng theo PID) |
| running | `UserPromptSubmit`, `PreToolUse`, `PostToolUse` |
| waiting | `Notification` loại `permission_prompt` / `elicitation_*` / `agent_needs_input`; hoặc có yêu cầu quyền đang giữ |
| done | `Stop` / `StopFailure` |
| stale | đang running nhưng không có hook **và** transcript không đổi trong ngưỡng (mặc định 120 s) |
| ended | `SessionEnd`, hoặc PID của Claude không còn; Codex không cho PID nên dựa vào tiến trình `codex.exe` và thời gian im lặng |

`idle_prompt` (Claude nhắc "đang chờ bạn" sau khi đã xong) bị bỏ qua có chủ đích, để phiên *done* không bị kéo về *waiting*. Không có trạng thái "error": tool lỗi chỉ tô đỏ bước đó.

### Trọng tài hiển thị
Lõi `src/core/arbiter.ts` (hàm thuần, có test) quyết định thứ tự hiển thị theo mức ưu tiên:

| Mức | Gồm | Cách hiện |
|---|---|---|
| 4 | Agent xin quyền, cảnh báo hệ thống | Tự bung và giữ |
| 3 | Đang gọi, đang tập trung | Compact liên tục |
| 2 | Agent xong, hết giờ, nhắc họp, peek, thông báo | Bung ngắn |
| 1 | Nhạc, agent đang chạy | Compact |
| 0 | Còn lại | Chỉ khi bung thủ công |

Tối đa 2 chip trái và phải, còn lại là chấm `+n`. Chế độ Không làm phiền (thủ công, đang họp, đang tập trung) chỉ cho đi qua: mức 4, hoạt động của chính module đang giữ Không làm phiền, và những mục được phép vượt (tin ưu tiên, nhắc việc bạn tự đặt, số "N tin chờ").

## Cửa sổ Cài đặt

- **Các mục cố định:** Chung, Tính năng, Claude & Trợ lý, Giọng nói, Thông báo & tập trung, Riêng tư & dữ liệu, Nâng cao.
- **Trang riêng của module:** Codex, Lịch, Điều khiển & Gương, Peeks & toàn màn hình & lời bài hát, Cập nhật. Cài đặt của module Thông báo nằm trong nhóm "Trung tâm thông báo" của trang Thông báo & tập trung.
- Cửa sổ co theo màn hình (tối đa 900×640). Dưới ~820 px, thanh bên thu thành cột icon.
- Khi phát triển, mở thẳng một trang bằng biến môi trường, ví dụ `AGENT_ISLAND_SETTINGS=#voice`.

## Dữ liệu trên máy

Mọi dữ liệu nằm trong `~/.agent-island/`:

| Tệp | Nội dung |
|---|---|
| `config.json`, `token` | Cài đặt và token server |
| `spool.ndjson` | Sự kiện hook khi app tắt, có xoay vòng |
| `sessions.json` | Phiên agent |
| `conversations.json`, `chats.json` | Hội thoại trợ lý |
| `calendars.json` | Link lịch, đã mã hoá |
| `lyrics/` | Cache lời bài hát |
| `logs/` | Log xoay vòng, đã che bí mật |
| `hook.js`, `codex-hook.js` | Bản chép của hook |

Prompt và lệnh chỉ lưu tối đa 80 ký tự; tắt hẳn được trong Cài đặt. Khi gỡ cài đặt, trình gỡ hỏi có xoá thư mục này không (mặc định giữ).

**Nguồn dữ liệu của Claude Code**, đã kiểm trên máy thật với 2.1.347:
- Payload hook: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `tool_name`, `tool_input`…
- Biến môi trường `CLAUDE_CODE_ENTRYPOINT` (`cli`, `claude-vscode`) và `CLAUDE_PID`.
- Transcript `~/.claude/projects/*/<id>.jsonl`: chỉ đọc tăng dần để lấy token và tiêu đề.

**Nguồn dữ liệu của Codex:**
- Payload hook có `agent:"codex"`.
- Giới hạn dùng đọc từ phần đuôi rollout mới nhất trong `~/.codex/sessions`: **chỉ các con số**, không đọc nội dung hội thoại.

## Phát hành

Quy trình đầy đủ ở `docs/releases/PROCESS.md`:
- Đẩy tag `vX.Y.Z` thì workflow `release.yml` build NSIS, tạo `.exe.sha256` và `latest.json`, rồi tạo GitHub Release từ `docs/releases/vX.Y.Z.md`.
- Ký Authenticode và Ed25519 khi có secret. Thiếu thì vẫn phát hành, và ghi chú ghi rõ "bản chưa ký".

Build trên máy:
```sh
npm run icon     # sinh lại toàn bộ icon/logo (build/icon.*, build/logo*.svg, build/tray, src/renderer/logo.png) từ scripts/make-icon.mjs
npm run dist     # electron-builder: NSIS → release/Agent-Island-Setup-X.Y.Z.exe
```
Trình cài 0.1.0 dựng trên máy khoảng 104 MB, chưa ký số.

**Người phát hành phải tự làm trước bản đầu tiên:** chạy `node scripts/gen-update-key.mjs`, dán khoá riêng vào GitHub secret `UPDATE_SIGNING_KEY`, và dán khoá công khai vào `UPDATE_PUBLIC_KEY` trong `src/main/updater.ts` qua một PR. Hiện hằng số này **đang trống**, nên app chỉ kiểm SHA-256 mà không kiểm chữ ký Ed25519 của bản cập nhật (có thể đặt tạm bằng biến môi trường `AGENT_ISLAND_UPDATE_PUBKEY` khi thử). Hướng dẫn từng bước: [`docs/releases/SIGNING.md`](docs/releases/SIGNING.md).

## Khắc phục sự cố

- **Island trống:**
  - Kiểm tra hook đã cài (trang Cài đặt tương ứng) và phiên Claude đã khởi động lại sau khi cài. Với Codex, kiểm tra đã gõ `/hooks` để tin cậy hook.
  - `~/.agent-island/spool.ndjson` phình lên nghĩa là hook không gửi được: app tắt, sai cổng hoặc sai token.
- **Cổng bận:** đổi cổng ở Cài đặt rồi khởi động lại app. Không cần cài lại hook vì hook đọc cổng từ `config.json`.
- **`settings.json` hoặc `hooks.json` hỏng JSON:** trình cài dừng và báo lỗi, không tự sửa.
- **Trợ lý báo chưa đăng nhập:** chạy lệnh hiện trong thông báo (`claude auth login` / `codex login`) ở terminal, rồi bấm "Kiểm tra lại".
- **Gỡ hoàn toàn:** gỡ ở Settings › Apps và chọn gỡ hook và xoá dữ liệu khi được hỏi. Bản phát triển thì chạy `npm run uninstall-hooks`, gỡ hook Codex ở Cài đặt › Codex, thoát app rồi xoá `~/.agent-island/`.

## Hạn chế đã biết

- **CPU:** hoạt ảnh "đang diễn ra" (sóng, vòng agent) chỉ chạy khi trạng thái đổi, khi rê chuột và một nhịp ngắn mỗi 30 s, tôn trọng "giảm chuyển động" của Windows. Đo khi có một agent đang chạy (#44, máy 12 lõi): trước khoảng 51–65% một lõi, sau khoảng 3–4%, bật tiết kiệm pin khoảng 0,3%. Tăng tốc phần cứng vẫn tắt để tiết kiệm RAM.
- **Tài nguyên:** đo trên main sau tích hợp: khoảng 304 MB private với cài đặt mặc định, khoảng 432–535 MB khi bật tất cả module (432 MB đo lại trên 8443bf2). Phần lớn chênh lệch là các tiến trình PowerShell thường trú (Nhạc, Peeks, Điều khiển, Thông báo, Ctrl hai lần). Tắt module không dùng để giảm.
- **Thời gian hook:** Node khởi động ≈70 ms, nên không đạt mục tiêu <50 ms mỗi lần hook.
- **"Bấm ra ngoài để thu lại":** cửa sổ island xuyên chuột nên không bắt được click bên ngoài; dùng Esc, phím tắt hoặc 📌.
- **Không làm:**
  - email, Telegram (cần OAuth hoặc `api_id` của bạn);
  - ghi chép cuộc họp;
  - phát hiện chia sẻ màn hình (không có API đáng tin; dùng chế độ riêng tư và ẩn khỏi ảnh chụp).
- **Trả lời thông báo:** Windows không cho trả lời hay bấm nút thay app; bấm thông báo chỉ mở app gửi nó.

## Thư viện

- **Đi kèm:** `react`, `react-dom`, `motion`, `qrcode-generator`.
- **Build:** `electron`, `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `electron-builder`, `concurrently`/`wait-on`/`cross-env`.

Giấy phép và nguồn: `THIRD_PARTY_NOTICES.md`.
