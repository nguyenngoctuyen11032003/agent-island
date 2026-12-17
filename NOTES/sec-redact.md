# sec-redact — Gói 10 (M10), Prompt 14.4 / 14.7

Nhánh: `feat/sec-redact`. Số đo chi tiết: `NOTES/redact-eval.md`. Ký hiệu: ✅ = đã chạy và thấy đúng; ⚠️ = chưa kiểm được / có giới hạn / lệch yêu cầu.

## Đã làm
### 1. `redact()` mở rộng (`src/core/redact.ts`, `src/core/redact-validators.ts`) — ✅
- Giữ nguyên API cũ và hành vi cũ (dấu `***`; 183 ca cũ `tests/hardening/redact-*` vẫn xanh, không nới). Luật M10 mới dùng `REDACT_MASK` (`••••`).
- Khóa API nhiều nhà cung cấp mới (Shopify, DigitalOcean, Mailchimp, Linear, Atlassian, Grafana, Square, Facebook, PlanetScale, Supabase, Telegram bot, Azure AD/AccountKey, Razorpay, cặp AWS key+secret…) mỗi nhà có 1 test dương + 1 âm (`tests/redact/redact-m10.test.ts`); JWT; URL DB có `user:pass@`; khóa riêng PEM/OpenSSH/PuTTY nhiều dòng; thẻ 13–19 chữ số CHỈ khi qua Luhn + đầu số mạng thẻ (hỗ trợ dấu cách/gạch/chấm); IBAN mod-97 (bảng độ dài theo nước); số tài khoản VN 8–16 chữ số CHỈ khi có ngữ cảnh (STK/số tài khoản/account…); `password=`, `mật khẩu:`, `pwd:`, `mk:`, PIN; OTP 4–8 chữ số có ngữ cảnh vi+en.
- Chống ReDoS: lượng từ có chặn trên, neo lookbehind; test 25 chuỗi đối kháng × 1 MB cho mọi luật mới (ngưỡng 2 s, đo ≈ 0,4–0,7 s).
- API mới: `redact(text, { pii?, skip? })`, `redactWithReport(text, opts) → { text, hits: [{ kind, count }] }` (không bao giờ chứa giá trị), `RedactOptions`, `RedactReport`; `isCardNumber/luhnOk/isIban/cardNetworkOk`. Email/số điện thoại chỉ che khi `pii: true` (test an toàn cũ yêu cầu giữ nguyên chúng theo mặc định).

### 2. OTP — ✅ (trừ các mục ⚠️ bên dưới)
- `src/core/otp-detect.ts` (thuần, không electron): `detectOtp(text, sender?) → OtpHit | null`, `findOtps(text, sender?) → OtpHit[]`, `maskOtps(text, mask?)`, `OTP_MAX_CANDIDATES`. Chỉ theo ngữ cảnh; loại trừ số điện thoại, mã đơn hàng, tiền, ngày, mã bưu điện/zip/promo/error code, số tài khoản, hóa đơn… (74+ test). `issuer` chỉ lấy từ tham số gửi/ứng dụng, `[Tên]`/`Tên:` đầu tin, "từ/from/by <Tên>", "<Tên> verification code", "của/of/your <Tên>"; không suy ra được thì để trống (hiện "Mã xác thực").
- Luồng hộp thư (`src/core/inbox-normalize.ts`, `src/main/inbox/{store,service}.ts`): mã chỉ nằm trong `Map` RAM của `InboxStore`; **không** vào SQLite/log/thông báo/giải thích/tóm tắt/đếm/tìm kiếm (test quét MỌI tệp của kho SQLite mã hóa đang mở và sau khi đóng, log dịch vụ, mọi đầu ra của service, `onChanged` + `remind`). Tự xóa sau `PrivSettings.otpTtlMin` (kẹp 1–30, mặc định 5) theo đồng hồ tiêm vào (test đồng hồ giả 1/2/5/30 phút); `tick` quét RAM, không có mã thì không đụng DB và không có timer; đánh dấu đã xử lý/bỏ → xóa ngay; tin cũ phát lại sau khi quá hạn không có mã. `aiEligible=false`, `sensitive=true`.
- Kênh IPC mới (namespace `inbox`): `inbox:otp` → `InboxOtpView[]` (`code = null` và `masked = true` khi đang chia sẻ màn hình hoặc `PrivSettings.maskOnShare`), `inbox:copyCode(id)` → boolean (chép làm ở main, mã không qua renderer).
- Sao chép riêng tư (`src/main/inbox/otp-copy.ts`: `createOtpCopier`, `OTP_CLIPBOARD_CLEAR_MS = 30 000`): gọi `skipClipHistory(code)` (cơ chế có sẵn của module clipboard) trước khi ghi; sau 30 s xóa clipboard CHỈ KHI nội dung vẫn đúng là mã; không có lần chép → không có timer; `stop()` của module `flush()`.
- UI (`src/renderer/inbox/OtpStrip.tsx`, `useOtp.ts`, `styles/inbox-otp.css`, `InboxTab.tsx`, `ItemRow.tsx`, `model.ts`, `i18n/inbox.ts`): dải "Mã xác thực từ <Nơi gửi>" / "Mã xác thực", nút Sao chép có `aria-label`, vùng đọc `role="region"` + `aria-live="polite"`, `••••` kèm chữ ẩn cho trình đọc màn hình khi che, "Mã tự xóa sau N phút", phản hồi "Đã sao chép/Không sao chép được". Chuỗi vi+en đủ (kiểm đủ khóa/biến). Không có mã nào → không vẽ và không có timer; có mã → 1 nhịp hỏi 2 s + 1 hẹn giờ đúng lúc hết hạn.
- Đã lọc thêm: `skip` để `prompt-guard` tắt riêng "otp" theo `disable`; đếm dấu che mới (`REDACT_MASK`) trong báo cáo "Sẽ gửi".

### 3. Log — ✅
- `sanitizeForLog` (chỉ hàm này trong `crash-recovery.ts`): nay che cả email/số điện thoại (`pii: true`), cắt dài SAU khi che, lỗi bất ngờ → trả hằng số (thất bại thì đóng). Test với dữ liệu giả cho `sanitizeForLog` và `RotatingLog` ghi tệp thật trong thư mục tạm (quét tệp log).
- Kiểm toán tĩnh: `tests/redact/log-scan.ts` quét `src/main` tìm chỗ log/console nội suy trường nội dung (body, preview, command, prompt, content, transcript): hiện 0 chỗ. Đã duyệt tay các chỗ `console.*`/`log(`: chỉ ghi mã lỗi/`e.message`/tên nguồn; `context.log` chỉ ra console khi DEV. ⚠️ `e.message` của lỗi bên thứ ba vẫn có thể chứa chữ bất kỳ; chỉ các log đi qua `RotatingLog` mới được lọc (các `console.error` trực tiếp thì không).

### 4. Đo — ✅ (kèm hạn chế)
- 617 mẫu dương (564 standard + 53 hard), 353 mẫu âm; standard 100 % mọi nhóm; hard 14/53; dương tính giả 1/353 (số 16 chữ số ngẫu nhiên đúng Luhn + đầu số JCB). Test FAIL nếu nhóm định dạng cố định < 0,99 hoặc FP > 2 %. ⚠️ Bộ mẫu do cùng tác giả viết → số standard là cận trên; xem `NOTES/redact-eval.md`.

## Danh sách đường dữ liệu ra ngoài đã kiểm
| Đường | Kết luận | Bằng chứng |
|---|---|---|
| CLI/mô hình AI (`prompt-guard.composeOutgoing/sanitizeForModel` → `chat-controller`) | ✅ mọi đoạn (câu hỏi, tin cũ, agent, lịch, hộp thư, tệp) qua `sanitizeForModel` + `redact` (nay có mọi loại M10); hộp thư tắt/không chọn thì không vào | `tests/redact/outbound-audit.test.ts` |
| Ngữ cảnh trợ lý từ hộp thư (`chat-context.buildParts`, `ipc-assistant.ts`) | ✅ tin `sensitive` (mọi tin OTP) không bao giờ được `read` | `outbound-audit.test.ts` |
| Launcher/tìm kiếm (`app/tools-wire.ts`) | ✅ lọc `!sensitive`; tin OTP có title/preview rỗng | đọc mã + `otp-flow.test.ts` |
| IPC hộp thư (`list/explain/digest/health/settings/counts`) | ✅ không có mã/chữ tin OTP | `otp-flow.test.ts` |
| Snapshot island (`setData({counts, topPriority})`, `inbox:changed`) và `remind` | ✅ chỉ số đếm/nhãn nguồn | `otp-flow.test.ts` |
| Đĩa (SQLite mã hóa) | ✅ mã và chữ tin OTP không có trong tệp nào | `otp-flow.test.ts` |
| Nhật ký (`RotatingLog`/`sanitizeForLog`) | ✅ | `log-sanitize.test.ts` |
| Hồ sơ (`modules/profile.ts`) | ✅ chỉ đếm | đọc mã |
| Điện thoại (`src/main/phone*`, `phone/**`) | ✅ không có đường nào gửi nội dung hộp thư (chỉ yêu cầu quyền agent) | grep, không có test riêng (ngoài vùng) |
| Live Activity (`src/main/la/**`) | ✅ không đọc hộp thư | grep |
| Module **Thông báo** (`modules/notifications.ts`) | ⚠️ NGOÀI vùng: giữ mã trong `e.code` và chữ gốc trong `title/body` tới hết TTL riêng của nó (xem YÊU CẦU 2) | đọc mã |
| Xuất dữ liệu/đồng bộ | ⚠️ chưa có trong mã tại thời điểm này (sec-privacy); hộp thư không có kênh xuất mã |  |

## Lệch yêu cầu / giới hạn (⚠️)
1. **Không lưu "phần còn lại của tin" cho tin OTP.** Đề bài: lưu tin bình thường nhưng thay mã bằng dấu che. Test cũ của kho (P7) bắt buộc tin nhạy cảm có tiêu đề/xem trước rỗng, nên tin OTP lưu title/preview rỗng (chặt hơn đề bài: không có chữ nào của tin ở đĩa). Hiển thị chỉ gồm "Mã xác thực từ X". Nếu muốn lưu phần chữ còn lại, cần đổi test P7 (ngoài phạm vi tôi tự quyết).
2. **Cờ loại khỏi clipboard của Windows.** Electron không ghi được `ExcludeClipboardContentFromMonitorProcessing` cùng văn bản (mỗi lần ghi định dạng riêng sẽ làm rỗng clipboard). Cơ chế dùng là `skipClipHistory` (lịch sử của island) + tự xóa sau 30 s nếu vẫn là mã. **Lịch sử Win+V / clipboard đám mây của Windows có thể vẫn thấy mã** — cần helper gốc (xem YÊU CẦU 4).
3. Che khi chia sẻ màn hình dựa vào `inbox:otp` trả `masked` tại thời điểm hỏi + renderer hỏi lại mỗi 2 s khi có mã; có độ trễ tối đa ~2 s sau khi bắt đầu chia sẻ. Tín hiệu chia sẻ lấy từ `profileScreenShare()` sẵn có.
4. Renderer nhận mã thật (qua `inbox:otp`) khi không che → nằm trong bộ nhớ renderer; không ghi storage/console (test tĩnh kiểm).
5. Chưa chạy app Electron thật (không có phiên chạy tương tác) → giao diện mới chỉ được kiểm bằng dựng HTML tĩnh + cổng thiết kế/a11y/CSS, **chưa xem bằng mắt/ảnh chụp**. Chưa chạy trên Windows Narrator.
6. `tests/inbox/store-bench.test.ts` ("10 000 item … < 50 ms") **không ổn định khi chạy song song với nhiều file** (2 lần đỏ khi chạy cả thư mục: 50,98 ms và hết giờ; chạy riêng 2/2 lần xanh; lần chạy cuối cùng cả bộ xanh). Tôi không đổi truy vấn `list`; coi là nhiễu tải nhưng chưa tách bằng đo trước/sau thay đổi.
7. Khóa nhà cung cấp theo định dạng đã biết; hex 40 ký tự trần cố ý không che; mã OTP chữ-số/tiếng Pháp/cách từng chữ số không che; xem bảng hard trong `redact-eval.md`.

## Kết quả kiểm
- `npx vitest run tests/redact tests/hardening tests/inbox tests/inbox-ui` + `tests/prompt-guard tests/release tests/assistant-ui` + `tests/normalize.test.ts tests/assistant-actions-safety.test.ts` + `tests/design-gates tests/a11y tests/integrate`: xanh, ngoại trừ `store-bench` khi chạy song song (mục 6). Đã bắt và sửa 2 hồi quy do `redact` mới gây ra ở `tests/prompt-guard/sanitize.test.ts` (zip code; `disable: ["otp"]`).
- `npm run typecheck` (main + renderer): sạch.
- Test thêm (số ca chạy thật): `tests/redact/` 233 ca (otp-detect, redact-m10 105+, corpus 22, log-sanitize 8, outbound-audit 4), `tests/inbox/otp-flow.test.ts` 22, `tests/inbox-ui/otp.test.ts` 17 (+ `css-tokens` thêm `inbox-otp`). Lần chạy cuối của bộ `tests/redact tests/hardening tests/inbox tests/inbox-ui tests/prompt-guard tests/release tests/assistant-ui …`: 1473 ca xanh, 2 bỏ qua; `design-gates a11y integrate`: 195 xanh.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **`src/renderer/types/inbox.d.ts`** (file chung, ngoài vùng): thêm vào `methods` hai phương thức `otp(): Promise<InboxOtpView[]>` và `copyCode(id: string): Promise<boolean>` (kiểu `InboxOtpView` ở `src/core/inbox-ipc.ts`). Hiện `src/renderer/inbox/client.ts` dùng `inboxOtp` khai báo kiểu cục bộ nên vẫn chạy; sau khi thêm có thể gộp vào `inbox`.
2. **Module Thông báo** (`src/main/modules/notifications.ts` ~dòng 190 `detectOtp(\`${n.title}\\n${n.body}\`)`, `src/core/notif-rules.ts`): hiện giữ chữ gốc có mã trong `title/body` tới hết TTL rồi mới `maskOtp`. Đề nghị (vùng sở hữu khác): dùng `detectOtp`/`maskOtps` từ `src/core/otp-detect.ts` (chính xác hơn, chống nhầm số điện thoại/đơn hàng), che chữ NGAY khi nhận (chỉ giữ mã trong RAM cho nút "Chép mã"), TTL lấy từ `PrivSettings.otpTtlMin`, và ẩn mã khi chia sẻ màn hình/`maskOnShare`. `notif:copy-code` đã dùng `skipClipHistory` + xóa sau 60 s.
3. **Kiểm tra frame gửi cho kênh mới** `inbox:otp`, `inbox:copyCode` (sec-electron: điểm đăng ký chung `ctx.handle` sẽ áp tự động nếu đã có kiểm `senderFrame`). Hai kênh này trả/dùng mã nên ưu tiên chặn frame lạ.
4. **Helper gốc (tùy chọn, ngoài vùng)**: để mã không vào Win+V/clipboard đám mây cần ghi clipboard kèm định dạng `ExcludeClipboardContentFromMonitorProcessing` đồng thời với văn bản (Electron không làm được). Nếu làm helper nhị phân, thay `copyText` trong `src/main/modules/inbox.ts` (đã bọc qua `createOtpCopier({ clipboard })`, chỉ đổi lớp `clipboard`).
5. **Mọi `console.error` trực tiếp** ở `src/main/index.ts:169,261`, `app/windows.ts:26`, `app/perf.ts:33`, `modules/ent.ts`, `modules/calendar.ts` (logSink) không đi qua `sanitizeForLog`; hiện chỉ ghi mã lỗi/`e.message`. Nếu sau này có log ra tệp, hãy định tuyến qua `RotatingLog`/`sanitizeForLog`.
6. **Xuất/đồng bộ dữ liệu (sec-privacy)**: không đưa nội dung hộp thư OTP vào gói xuất (kho đã không lưu chữ của tin OTP; mã chỉ ở RAM). Nếu xuất `inbox.db`, dùng đúng khóa/cột mã hóa hiện có.
7. Mảnh `priv` (`src/main/settings-fragments/priv.ts`) đã có trong `FRAGMENTS`; trang Cài đặt cần có điều khiển cho `otpTtlMin` (1–30) và `maskOnShare` (sec-privacy/người tích hợp).
8. `src/renderer/styles/inbox-otp.css` tự nạp qua `import.meta.glob` như các CSS khác — không cần thêm gì; nếu `ItemRow`/`InboxTab` bị gộp, giữ `<OtpStrip onToast={setToast} />` đặt trước `<HealthStrip …/>`.
