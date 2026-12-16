# Kịch bản E2E thủ công (Prompt I, mục 4)

## Trạng thái

**Chưa chạy trọn kịch bản trên bản tích hợp.** Phần nối còn treo đã merge vào `main` qua #32 (9bdcc14) và #33 (7296777): duyệt quyền Codex, dọn phiên Codex chết, toàn màn hình, bấm lịch/thông báo/peek trên island, sửa câu hỏi cuối, một bản chạy duy nhất, phục hồi crash, icon và NSIS. Kịch bản cần chạy từ đầu trên `main` mới.

Bảng dưới ghi bằng chứng **đã có** cho từng bước, lấy từ lần chạy thật của từng agent trên nhánh riêng (Windows 11, dữ liệu cô lập). Ô "Trên bản tích hợp" để trống nghĩa là chưa chạy. Không bước nào được đánh dấu đạt nếu chưa có lần chạy thật.

Ký hiệu: ✅ đã chạy thật và đạt · ⚠️ chỉ có test hoặc chạy một phần · ⬜ chưa chạy.

## Chuẩn bị

1. Build trình cài bằng `npm run dist`, hoặc chạy bản dev bằng `npm run build && npm start`.
2. Dùng HOME tạm để không đụng dữ liệu thật: `USERPROFILE`, `HOME`, `APPDATA` và `LOCALAPPDATA` trỏ vào một thư mục trống. Ghi `~/.agent-island/config.json` với cổng riêng (ví dụ `{"port":47701}`).
3. Cài Claude Code và Codex CLI, đã đăng nhập. Ghi lại phiên bản.
4. Vào Cài đặt › Tính năng, bật Lịch, Điều khiển, Peeks, Thông báo, Lời bài hát, Cập nhật, Codex.

## Kịch bản

| # | Bước | Kết quả mong đợi | Bằng chứng từ nhánh agent | Trên bản tích hợp |
|---|---|---|---|---|
| 1 | Cài hook Claude (`install-hooks --permissions`) và hook Codex (Cài đặt › Codex › Cài, rồi `/hooks` trong Codex) | Hook được gộp, có sao lưu `.agent-island.bak`; "Kiểm tra kết nối" Codex ✓ 4 bước | ✅ Codex: `hooks.json` đúng định dạng, kiểm tra kết nối ✓ 4/4 (`codex-monitor.md`). Claude: hook đã chạy thật từ trước (README cũ). | ⬜ |
| 2 | Mở một phiên Claude và một phiên Codex | Island hiện 2 agent kèm nhãn nguồn; Codex hiện "Codex · Đang suy nghĩ…" | ✅ Codex 0.166.0: SessionStart và UserPromptSubmit tới app, island hiện đúng (`codex-monitor.md`). ⚠️ PreToolUse, Stop, SessionEnd của Codex chưa thấy với lượt chạy thành công (tài khoản hết credit). | ⬜ |
| 3a | Duyệt quyền: Cho phép | Lệnh chạy tiếp trong agent | ⚠️ Claude: chỉ test broker và đường hook → server; chưa bấm Allow với phiên thật. Codex: đã nối qua `normalizeCodex` và schema quyền của Codex (#33), có test; chưa chạy với phiên thật. | ⬜ |
| 3b | Duyệt quyền: Từ chối | Agent nhận từ chối và dừng lệnh | ⚠️ như 3a | ⬜ |
| 3c | Lệnh nguy hiểm (ví dụ `rm -rf`) | Nút phải giữ mới chấp nhận; không duyệt được từ điện thoại | ⚠️ có test ở `core/`; chưa chạy với phiên thật | ⬜ |
| 4 | Trợ lý hỏi bằng Claude, đổi sang Codex giữa cuộc trò chuyện | Model nhớ theo cuộc trò chuyện; Codex trả lời, hoặc báo lỗi rõ kèm nút "Thử bằng Claude"; không tự đổi provider | ✅ Claude Haiku thật trả lời "7 nhân 6 bằng 42." (`assistant-ui.md`, `providers.md`). ⚠️ Codex: chỉ thấy thẻ "Đã chạm giới hạn sử dụng" (tài khoản hết credit); đường thành công chỉ test bằng fixture. | ⬜ |
| 5 | Bấm Dừng giữa stream | Giữ phần đã nhận, hiện "Đã dừng"; `claude.exe` / `codex.exe` và tiến trình con biến mất | ✅ với provider giả qua Playwright (`assistant-ui.md`). Giết cả cây tiến trình đã kiểm ở lớp provider (`providers.md`). | ⬜ |
| 6 | Lịch: cuộc họp có link Meet bắt đầu sau ~3 phút | Island đếm ngược; tab Lịch có thẻ nổi bật và nút Tham gia; bấm thì mở đúng link | ✅ server HTTPS cục bộ: thẻ "Bắt đầu sau 3 phút", đếm ngược "2:49", Tham gia gọi `shell.openExternal('https://meet.google.com/abc-defg-hij')` (hàm bị chặn nên trình duyệt chưa mở thật) (`calendar.md`). Bấm biểu tượng lịch trên island mở tab Lịch đã nối (#32), chưa chạy lại. | ⬜ |
| 7 | Điều khiển: Wi-Fi, Bluetooth, âm lượng tổng, âm lượng từng app | Thao tác có hiệu lực thật; lỗi hiện ⚠ trên module | ⚠️ Đọc trạng thái đúng trên máy thật (PR #21, #24). Chưa bật/tắt radio hay kéo âm lượng thật. | ⬜ |
| 8 | Peek sạc: rút hoặc cắm sạc | Peek "Đã cắm sạc" / "Đang dùng pin" hiện ngắn rồi tự ẩn | ⚠️ Đọc trạng thái máy đúng, peek thử hiện đúng (`peeks-media.md`). Chưa rút sạc thật. | ⬜ |
| 9 | Nhạc có lời và ảnh bìa (Spotify hoặc trình duyệt) | Ảnh bìa và màu nhấn đúng; đồng ý LRCLIB thì lời chạy theo nhạc; chưa đồng ý thì không gọi mạng | ⚠️ Ảnh bìa: có code sẵn (`media.ts`, `art.ts`, theo `peeks-media.md` mục 5), chưa có ghi chép chạy thật. Lời bài hát: màn hình xin đồng ý và việc không gọi mạng đã kiểm; chưa chạy với LRCLIB thật (`peeks-media.md`). | ⬜ |
| 10 | Mở một app toàn màn hình (video, game, trình chiếu) | Island nhường chỗ; app trong danh sách ngoại lệ thì không | ⚠️ Có hàm quyết định, watcher và test; đã nối vào cửa sổ island (#33), chưa thử với app thật. | ⬜ |
| 11 | Kiểm tra cập nhật | Không có bản mới → báo đã mới nhất. Có bản mới → tải, kiểm SHA-256 và Ed25519, chỉ cài khi bấm | ⚠️ Test với server giả. Chưa có bản phát hành thật thứ hai để thử (`release.md`). | ⬜ |
| 12 | Gỡ cài đặt | Hỏi gỡ hook và xoá dữ liệu; chỉ gỡ mục của Agent Island; hook của người dùng giữ nguyên | ✅ Gỡ im lặng: mã thoát 0, xoá thư mục cài, lối tắt và mục Programs and Features. Script dọn hook trong bản đã cài chỉ gỡ mục của Agent Island, có `.bak` (`release.md`). ⚠️ Hai hộp thoại hỏi khi gỡ có giao diện chưa thử. | ⬜ |

## Đo thêm khi chạy

- **RAM:** tổng private bytes khi bật tất cả module (Task Manager → Chi tiết, cộng các tiến trình `Agent Island.exe` và `powershell.exe` con). Phiên điều phối đo trên main sau tích hợp: khoảng 304 MB với cài đặt mặc định, khoảng 535 MB khi bật tất cả module. Đo lại khi chạy kịch bản.
- **Kích thước trình cài:** bản 0.1.0 dựng trên máy là 104 MB (`release.md`).

## Ghi kết quả

Với mỗi bước, ghi vào cột "Trên bản tích hợp": ✅ hoặc ❌, commit `main` đã chạy, phiên bản Claude / Codex, và một câu mô tả nếu lỗi. Lỗi thì mở issue và ghi số issue ở đây. Không ghi ✅ cho bước chưa thực sự làm.
