# Báo cáo M1 (Đáng tin)

Đã vào `main` qua PR #78 (ký cập nhật), #80 (duyệt quyền, lọc bí mật), #76 (thiết kế hộp thư). CI trên GitHub không chạy được lúc merge (lỗi thanh toán của tài khoản); kiểm tra dựa trên chạy local.
Chi tiết kỹ thuật: `NOTES/update-signing.md`, `NOTES/permission-robustness.md`, `docs/releases/SIGNING.md`.

## Đã làm (≤ 8 gạch)

1. **Cập nhật có chữ ký Ed25519, fail-closed.** Mã kiểm đã có sẵn nhưng thiếu khóa, công cụ và chế độ thất bại an toàn. Nay: `parsePublicKey`, lỗi `bad-key` (khóa hỏng thì từ chối thay vì bỏ qua), cờ `requireSignature`, thiếu hoặc sai chữ ký đều từ chối, UI báo lỗi riêng (`updates.errKey`).
2. **Công cụ khóa và hướng dẫn, không có khóa thật.** `scripts/gen-update-key.mjs` ghi khóa riêng ra ngoài repo; `make-update-manifest.mjs`, `release-check.mjs`, `release.yml` ký bằng secret `UPDATE_SIGNING_KEY`; `docs/releases/SIGNING.md`. `UPDATE_PUBLIC_KEY` **vẫn rỗng**. `.gitignore` chặn `*.pem`, `*.key`, `agent-island-update*`.
3. **Luồng duyệt quyền bền hơn.** Island tắt hoặc sập: hook thoát 0, không in gì, terminal tự hỏi (đã chạy `hook.js` thật bằng tiến trình con). Nhiều yêu cầu cùng lúc: mỗi hook nhận đúng quyết định của mình. Trả lời trùng (island và điện thoại cùng lúc): chỉ lần đầu thắng.
4. **Sửa lỗi thật tìm được**, mỗi lỗi có test đỏ trước khi sửa: `hook.js` in nguyên thân phản hồi lạ của server; `decide()` báo thành công giả khi kết nối đã chết; điện thoại duyệt được lệnh bị cắt; yêu cầu "ma" không được dọn; ReDoS bậc hai trong `redact` và `danger`.
5. **Lọc bí mật.** Viết lại `redact` (tên khóa xét theo từ: `API_KEY`, `apiKey`, `x-api-key` bị che, `monkey`, `keyboard`, `tokenizer` thì không), che theo khối cho khóa PEM nhiều dòng, che URL có token, câu hỏi `AskUserQuestion`, lý do `StopFailure`.
6. **Lệnh nguy hiểm trên Windows.** `danger.ts` bắt thêm các biến thể (`git -C dir push -f`, `cmd /c rd /s /q`, `Remove-Item -Recurse -Force`, `curl | /bin/bash`, `iex (…DownloadString…)`, `vssadmin delete`, `bcdedit`, v.v.), có bộ đối chứng không báo nhầm. Đây là lớp cảnh báo, không phải ranh giới bảo mật.
7. **Nối các đề xuất vào file chung.** `src/main/integrate.ts` nhận biết kết nối đã chết (`destroyed/writableEnded/socket`) cho cả Claude và Codex; `hook.js` và `codex-hook.js` tôn trọng `AGENT_ISLAND_HOME` giống app.
8. **Thiết kế cho M2** (chưa làm nguồn nào): `NOTES/inbox-design.md` (mô hình `InboxItem`, schema SQLite, mã hóa cột, tìm kiếm).

## Số đo trước và sau

Không có số "tốc độ" cho M1; bằng chứng là test.

| Chỉ số | Trước | Sau |
|---|---|---|
| Toàn bộ test | 110 file, 1228 pass, 3 skipped | **125 file, 1810 pass, 3 skipped** |
| `redact` với đầu vào xấu 1 MB (`"KEY".repeat(333333)`) | 238 s (agent đo, chặn tiến trình chính) | 1–50 ms (tôi chạy lại) |
| `danger` với `"base64 ".repeat(142857)` | 89 s | 0 ms (tôi chạy lại); lệnh > 200 000 ký tự coi là nguy hiểm |
| Test cũ bị xóa hoặc nới lỏng | — | 0 (không xóa assertion nào) |

## Bảng trạng thái

| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Ký và kiểm Ed25519: round-trip gen → ký → verify, đổi manifest, khóa sai, khóa hỏng, thiếu chữ ký | ✅ | `tests/release/update-signing.test.ts` (50 ca), `update-key.test.ts` (15 ca) |
| Quy trình phát hành bằng khóa thật | ⚠️ | không có khóa thật; bạn phải tự tạo (mục "Việc cần bạn làm") |
| Cập nhật tự động trên máy thật qua GitHub Releases | ⚠️ chưa thử | cần một bản phát hành thật có chữ ký |
| Hook timeout quyền = 600 s (hook chờ 590 s) | ✅ | `tests/hardening/permission-timeouts.test.ts` đọc đúng file cài ra. **Giả định "thiếu timeout" của Prompt 1.3 sai.** |
| Island tắt/sập khi đang treo yêu cầu | ✅ | hook thật bằng tiến trình con: thoát 0, không in gì |
| 12 hook đồng thời từ 3 phiên | ✅ | `permission-concurrency.test.ts`, chạy 3 lần đều xanh; vượt `maxPending` thì 503 và hook rơi về terminal |
| Trả lời trùng | ✅ | `permissions.test.ts`: chỉ lần đầu thắng, không ghi thêm |
| Hết giờ không bao giờ "allow" | ✅ | hết giờ → hook thoát không in gì, terminal hỏi |
| `redact`: không lọt khóa/token trong bộ mẫu | ✅ với bộ mẫu | `redact-corpus.test.ts`, kèm bộ "không báo nhầm" (hash git, UUID, đường dẫn, câu thường) |
| `redact`: mọi dạng bí mật | ⚠️ còn lọt | mật khẩu URL cơ sở dữ liệu chứa `@` và `/` chưa mã hóa (`postgres://u:p@w0rd/x@h:5432/db`) vẫn lộ đuôi `w0rd/x@h`; chuỗi hex 64 ký tự trần không bị che (tránh che nhầm hash) |
| `danger`: biến thể Windows | ✅ với bộ mẫu | `danger-windows.test.ts` (36 ca đỏ trước đã xanh), tôi thử tay thêm `git -C repo push -f`, `cmd /c rd /s /q`, `curl|/bin/bash`; không báo `echo "rm -rf /"`, `git push origin main` |
| Điện thoại không duyệt được lệnh bị cắt | ✅ | `phone-robustness.test.ts` |
| Ghép đôi điện thoại an toàn (token trong URL, HTTP thuần, đếm sai token dùng chung) | ❌ không làm | thuộc M7; đề xuất ghi trong `permission-robustness.md` |
| E2E thật với Claude Code | ⚠️ chưa thử | cần Claude Code đăng nhập; tôi dựng hook thật nhưng không chạy phiên Claude thật |
| **Codex thật** | ❌ chưa kiểm chứng | không có Codex thật; mọi test dựa trên payload tự dựng theo schema. Chỉ thấy 2/7 sự kiện thật trước đó |
| Toàn bộ kiểm tra tại đầu nhánh | ✅ | typecheck sạch; 125 file, 1810 pass; `npm run build` xong |
| Không có khóa/token thật trong repo | ✅ | `UPDATE_PUBLIC_KEY` rỗng; không file khóa nào được thêm |
| Không telemetry, không tự duyệt lệnh nguy hiểm, không tự allow khi hết giờ | ✅ | không có mã nào làm vậy; hết giờ trả về cho terminal |

## Giới hạn nền tảng

- `danger` và `redact` dựa trên mẫu, **không phải ranh giới bảo mật**: người cố tình che giấu sẽ qua được. Mục đích là cảnh báo người dùng trước khi bấm duyệt.
- `trusted_hash` của Codex tính theo lệnh, không theo nội dung `codex-hook.js`; đổi nội dung mà không đổi lệnh thì không buộc tin cậy lại. Chưa thử với Codex thật.
- Trình cài nhận diện mục của mình bằng chuỗi `agent-island` trong lệnh; chạy trực tiếp từ thư mục có gạch dưới (`Agent_Island`) thì gỡ/cập nhật không nhận ra mục cũ. Bản cài thật không bị ảnh hưởng.
- Phone vẫn HTTP thuần trên LAN, token trong đường dẫn URL. Chưa siết (M7).

## Rủi ro

1. Chưa chạy với Claude Code và Codex thật: lỗi hành vi chỉ lộ ra khi duyệt thật.
2. `hook/codex-hook.js` và `src/adapters/codex.ts` thuộc vùng C nhưng nhánh permission-robustness đã sửa; cần người giữ vùng C xem lại.
3. Triển khai: `hook.js` mới chỉ được sao chép khi khởi động nếu đã cài hook; `codex-hook.js` có cơ chế riêng ở `features/codex.ts`. Cần kiểm sau khi nâng cấp.
4. Nếu bật `requireSignature` khi chưa có khóa công khai, cập nhật sẽ từ chối hết (đúng thiết kế fail-closed, nhưng người dùng sẽ không nhận được bản mới).

## Việc cần bạn làm

1. Tự tạo khóa Ed25519: `node scripts/gen-update-key.mjs`, làm theo `docs/releases/SIGNING.md`. Giữ khóa riêng **ngoài** repo; đặt secret `UPDATE_SIGNING_KEY` trên GitHub; dán khóa công khai vào `UPDATE_PUBLIC_KEY` qua một PR.
2. Phát hành thử một bản có chữ ký và kiểm cập nhật tự động trên một máy cài bản cũ.
3. Thử E2E duyệt quyền với Claude Code thật: một phiên, lệnh cần quyền, bấm Cho phép/Từ chối ở island; thử đóng island giữa chừng (terminal phải tự hỏi); thử hai phiên cùng xin quyền.
4. Thử với Codex thật nếu dùng Codex (hiện chưa kiểm chứng), đặc biệt đường dẫn stdout qua PowerShell.
5. Xác nhận trần timeout hook thực tế của Claude Code và Codex theo tài liệu bản bạn đang dùng.
6. Quyết có mở rộng `redact` cho mật khẩu URL chứa `@` hoặc `/` không (đổi lại có thể che nhầm).
7. Quyết ba điểm của `inbox-design.md` trước M2: bỏ Node 20 khỏi CI (đổi 22 và 24); mặc định lưu bền hộp thư tắt hay bật; chấp nhận mất hộp thư cũ khi không giải mã được, và có cho FTS5 không mã hóa hay không. `node:sqlite` trong Electron x64/ARM64 **chưa kiểm chứng chạy thật**.
8. Kiểm tra và xử lý lỗi thanh toán/hạn mức GitHub Actions để CI chạy lại, rồi chạy lại CI trên `main`. PR #83 (lập lịch, dò con trỏ) đã merge; vẫn cần bạn thử rời chuột thật như ở báo cáo M0.

## Gói tiếp theo

**Dừng ở đây.** Chờ bạn chạy prompt rà soát (mục 21). Sau đó: nối máy trạng thái island vào `App.tsx`, helper native thay PowerShell (M0b), rồi M2 (hộp thư) theo `NOTES/inbox-design.md`.
