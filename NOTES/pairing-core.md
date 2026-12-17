# Lõi ghép đôi điện thoại (ui-pair-core)

Vùng: `src/core/pairing.ts` (thuần), `src/main/phone/store.ts` (tệp), `tests/pairing/**`. Hiện thực `PairingCoreApi` trong `src/core/m7-types.ts` (Prompt 14.3). Không làm mạng/TLS/giao diện: tầng truyền tải (ui-pair-net) chỉ gọi `PairingCoreApi`.

## Đã làm / đã chạy

- ✅ `createPairingCore({ store, randomBytes, now?, logKeepDays?, maxDevices? })` trả `PairingCore` (= `PairingCoreApi` + `deviceLimit` + `canPair()`).
- ✅ `createFilePairingStore({ dir? })` (cổng `PairingStorePort`) + `systemRandomBytes` (CSPRNG của HĐH, để tiêm vào lõi).
- ✅ `npx vitest run tests/pairing`: 3 tệp, 63 test đạt (vòng đời, mã dùng một lần/hết hạn/thay mã, khóa tạm, nonce, thu hồi, tên độc hại, giới hạn thiết bị, store hỏng/thiếu, khởi động lại, thuộc tính với PRNG hạt giống cố định, quét mọi tệp tìm bí mật/mã/nonce). Đã thử "đột biến" (tắt bước che bí mật trong nhật ký) và test quét bí mật báo đỏ đúng.
- ✅ `npm run typecheck` sạch (lõi không import `node:*` vì `tsconfig.renderer.json` cũng biên dịch `src/core`; SHA-256 dùng lại `sha256Hex` của `inbox-normalize.ts`, so sánh hằng-thời-gian viết tay `ctEqual`, có test đối chiếu `node:crypto`).
- ⚠️ Chưa chạy: toàn bộ vitest (theo luật M7 chỉ chạy vùng mình), thử với app thật, thử trên điện thoại. Chưa có tầng mạng nên chưa kiểm tích hợp.

## Mô hình đe dọa (mô tả đúng, không hứa tuyệt đối)

Bảo vệ khỏi: người/máy KHÁC trong cùng mạng LAN muốn (a) đoán mã ghép, (b) dò/đoán bí mật thiết bị, (c) phát lại một yêu cầu duyệt đã bắt được, (d) quét tìm thiết bị đã ghép; và khỏi việc tệp dữ liệu trên máy lộ ra bí mật dùng được ngay (chỉ có băm của bí mật 256-bit).

KHÔNG bảo vệ khi:
- điện thoại đã ghép bị chiếm/mất khi đang mở khóa (kẻ giữ bí mật thiết bị duyệt được mọi thứ thiết bị đó duyệt được; cách xử lý là thu hồi ngay trên máy tính);
- máy tính đã bị chiếm (kẻ đó chạy lệnh trực tiếp, không cần điện thoại);
- kẻ ở giữa đường khi TLS không được ghim đúng (bảo mật kênh là việc của tầng mạng, lõi chỉ giả định kênh đã mã hóa và xác thực máy chủ);
- kẻ đứng cạnh nhìn thấy mã 6 chữ số trên island trong 2 phút và gõ vào trước chủ máy (mã dùng một lần: ai gõ đúng trước thì ghép được; người dùng nên kiểm tên/dấu vân tay thiết bị vừa xuất hiện và thu hồi nếu lạ);
- tấn công từ chối dịch vụ: kẻ trong LAN có thể cố ý gõ sai để khóa nguồn của chính nó hoặc để đốt mã đang mở (xem MAX_WRONG_PER_CODE); hậu quả chỉ là phải bấm "ghép" lại.

Giao diện/tài liệu người dùng KHÔNG được ghi "an toàn tuyệt đối" hay "không thể bị tấn công".

## API (xem m7-types.ts cho kiểu)

| Hàm | Hành vi |
| --- | --- |
| `startPairing(now)` | Mã 6 chữ số (lấy mẫu loại bỏ, đều), sống `PAIRING_CODE_TTL_MS`. Thay mã cũ (mã cũ thành "bad-code"). **Ném `PairingError("device-limit")`** nếu đã đủ thiết bị (hãy kiểm `canPair()` trước; handler IPC `pair:start` phải bắt). |
| `cancelPairing()` | Hủy mã đang mở. |
| `pairingState(now)` | `{code, expiresAt}` nếu còn hạn; `lockedUntil` = hạn khóa xa nhất của bất kỳ nguồn nào đang bị khóa (để giao diện hiện cảnh báo). Mã chỉ để HIỂN THỊ trên island. |
| `redeem(code, remote, name, now)` | Xem "Quyết định" dưới. Thành công: `{ok, device, secret}`; `secret` (43 ký tự base64url = 32 byte) chỉ xuất hiện ở đây. Chấp nhận "123 456"/"123-456". |
| `authenticate(id, secret, remote, now)` | Thiết bị hoặc `null`. Id lạ/đã thu hồi/sai bí mật không phân biệt được. Nguồn đang bị khóa: luôn `null`, không đánh giá bí mật. |
| `issueNonce(id, permId, now)` | Nonce 16 byte, sống `NONCE_TTL_MS` = 30 giây, một nonce hiệu lực cho mỗi (thiết bị, permId): cấp mới thì nonce cũ vô hiệu. Thiết bị không tồn tại (thu hồi giữa chừng): trả nonce "giả" không dùng được, KHÔNG ném (để tầng mạng không sập). |
| `consumeNonce(id, permId, nonce, now)` | `true` đúng một lần nếu đúng thiết bị + permId + nonce, chưa hết hạn, thiết bị còn tồn tại. |
| `listDevices()` / `rename(id,name)` | Không bao giờ có bí mật/băm. Tên làm sạch ≤ 40 ký tự (bỏ điều khiển/bidi/`<>&"'` và dấu backtick), mặc định "Điện thoại N" (N nhỏ nhất chưa dùng). `rename` trả `false` nếu id lạ hoặc tên rỗng sau khi làm sạch. |
| `revoke(id)` / `revokeAll()` | Xóa thiết bị (và băm bí mật) khỏi bộ nhớ + đĩa, hủy mọi nonce của nó, ghi log `revoke`; trả id để tầng mạng ĐÓNG PHIÊN/SSE NGAY. Thiết bị bị thu hồi biến mất khỏi danh sách (không có "xác chết"; lịch sử nằm ở nhật ký), nên trường `revoked` của `PhoneDevice` không bao giờ được đặt. |
| `isLocked(remote, now)` | Tầng mạng nên gọi TRƯỚC mọi việc (kể cả trả 429 sớm). |
| `log(e)` / `readLog(limit)` / `clearLog()` | `log` lọc `kind`, làm sạch từng trường, che bí mật. `readLog` trả MỚI NHẤT TRƯỚC. `clearLog` trả số dòng đã xóa và không tự ghi thêm dòng. |
| `prune(now)` | Dọn mã/nonce/bộ đếm hết hạn, thử lưu lại nếu lần lưu trước lỗi, cắt nhật ký theo ngày (`logKeepDays`) và số dòng (2000). Gọi định kỳ (mỗi phút). |

Lõi tự ghi nhật ký: `pair-start`, `pair-ok`, `pair-fail` (kèm lý do nội bộ), `lockout`, `reject` (xác thực/nonce thất bại, cấp nonce cho thiết bị lạ, đủ thiết bị), `revoke`, `connect` (chỉ ở đầu phiên: thiết bị im > 5 phút). Tầng mạng tự ghi `decide` (và `connect` nếu muốn) qua `log()`. Khi đang khóa, các yêu cầu bị từ chối KHÔNG ghi thêm (chống ngập nhật ký).

## Quyết định thiết kế

1. **Bí mật thiết bị dạng bearer qua TLS, không HMAC từng yêu cầu.** HMAC cần phía máy giữ khóa còn khôi phục được (hoặc dùng băm làm khóa, khi đó băm lưu trên đĩa tương đương mật khẩu), nghĩa là lộ tệp `paired-devices.json` là mạo danh được. Bearer + băm một chiều thì lộ tệp không cho kẻ trộm bí mật nào dùng được. Đổi lại, ai bắt được bí mật trên đường truyền dùng lại được, nên TLS với chứng chỉ được ghim là BẮT BUỘC (tầng mạng; Prompt 14.3 cấm HTTP trần). Nonce bảo vệ phần khác: một yêu cầu "duyệt quyền X" bắt được không phát lại được và không áp sang yêu cầu khác; nó KHÔNG thay TLS và không giúp khi kẻ tấn công đã có bearer.
2. **Băm**: SHA-256 một vòng với tiền tố tách miền (`agent-island/pair/v1/secret`). Bí mật 256-bit ngẫu nhiên nên không cần KDF chậm/muối; tránh bcrypt/scrypt/argon2 vì thêm phụ thuộc và vì tốn CPU cho mỗi yêu cầu. Dấu vân tay = 20 hex đầu của SHA-256(băm), chia nhóm: không suy ngược được bí mật.
3. **Lý do thất bại của `redeem`** (kênh thất bại là kênh rò rỉ):
   - `locked`: trả khi NGUỒN ĐANG BỊ KHÓA hoặc lần sai này vừa gây khóa (kèm `lockedUntil`). Không nói gì về mã; kiểm khóa TRƯỚC khi xét mã nên mã đúng gửi trong lúc khóa vẫn bị từ chối.
   - `expired`: CHỈ khi người gọi gõ ĐÚNG mã vừa hết hạn (lõi nhớ băm mã đó 10 phút trong bộ nhớ). Kẻ đoán không nhận được tín hiệu "mã này từng đúng" trừ khi đã đoán trúng mã cũ, và khi đó nó vô dụng. Mã khác trả `bad-code`.
   - `bad-code`: mọi mã sai/sai định dạng khi có (hoặc vừa có) phiên ghép. Không phân biệt "sai chữ số" với "mã cũ đã bị thay".
   - `no-pairing`: không có phiên ghép nào (chưa mở, đã hủy, đã dùng, bị đốt, hoặc đã đủ thiết bị). Không rò thông tin về giá trị mã. Vẫn tính một lần sai cho nguồn gọi.
   Thời gian xử lý: luôn băm + so sánh hằng-thời-gian kể cả khi không có mã/thiết bị (so với băm giả), để không lộ trạng thái qua thời gian.
4. **Khóa theo nguồn**: `remote` chuẩn hóa (`::ffff:a.b.c.d` → IPv4, bỏ vùng `%`, IPv6 gộp theo /64). Quá `PAIR_MAX_FAILS` (5) lần sai trong cửa sổ 10 phút → khóa `PAIR_LOCKOUT_MS` (5 phút), áp cho cả `redeem` lẫn `authenticate`. Không leo thang (khóa sau không dài hơn). Bảng theo dõi tối đa 256 nguồn (đẩy nguồn cũ nhất chưa khóa ra trước). Thành công KHÔNG xóa bộ đếm sai của nguồn (kẻ cùng NAT không "rửa" được).
5. **Giới hạn đoán mã trên MỖI mã**: mọi nguồn cộng lại, sai quá `MAX_WRONG_PER_CODE` (10) thì mã bị hủy. Có lớp này vì khóa theo nguồn không chặn kẻ có nhiều địa chỉ (xác suất đoán trúng ≤ 10/10⁶ cho mỗi mã). Đánh đổi: kẻ trong LAN có thể làm hỏng một lần ghép (DoS nhẹ, người dùng bấm lại).
6. **Nonce**: chỉ lưu băm; khóa theo (thiết bị, permId); tối đa 16 nonce/thiết bị và 256 tổng (đẩy cái cũ nhất ra); hết hạn bị dọn khi cấp mới và ở `prune`. Nonce sai thiết bị/permId KHÔNG tiêu hủy nonce thật (nó không biết nonce, và nonce 128-bit không đoán được).
7. **Thiết bị tối đa 8**. `startPairing` ném lỗi thay vì âm thầm cấp mã không dùng được; `redeem` kiểm lại phòng đua.
8. **Lưu lỗi**: bộ nhớ là nguồn sự thật; nếu `saveDevices` ném, lõi đặt cờ bẩn và thử lại ở `prune` và lần lưu kế. Rủi ro còn lại: thu hồi xong mà ghi đĩa lỗi rồi tắt máy trước khi thử lại → thiết bị sống lại sau khởi động. Hiếm (đĩa đầy/bị khóa tệp); giao diện nên báo nếu cần. Nhật ký lỗi không bao giờ làm hỏng luồng bảo mật.
9. **Che bí mật trong nhật ký**: mọi `detail` đi qua `redact()`, bỏ ký tự điều khiển, che chuỗi ≥ 24 ký tự base64url/hex, che mọi dãy đúng 6 chữ số, che mã đang mở, cắt 200 ký tự; kho tệp lọc lại theo danh sách trường cho phép. Lõi không bao giờ đưa bí mật/mã/nonce xuống kho.
10. **Kho tệp**: `paired-devices.json` ghi tmp → rename, `0o600` (Windows dùng ACL thư mục người dùng như `TOKEN_FILE`); tệp hỏng/sai dạng → danh sách rỗng và đổi tên thành `.corrupt` (không ném, không ghi đè mất dấu). `phone-log.ndjson`: một JSON mỗi dòng, quá 512 KB thì giữ nửa mới nhất (tối đa 2000 dòng), dòng hỏng bị bỏ.

## Giới hạn đã biết

- Không có xác thực lẫn nhau cho lõi: tính xác thực của MÁY CHỦ với điện thoại là việc của TLS/ghim chứng chỉ (ui-pair-net).
- `lastSeenAt` chỉ được ghi ra đĩa tối đa mỗi 60 giây.
- Bộ đếm khóa, mã, nonce chỉ ở bộ nhớ: khởi động lại ứng dụng xóa khóa tạm (kẻ tấn công không điều khiển được việc khởi động lại ứng dụng của người dùng, nhưng đây là điểm yếu nhỏ).
- Mã ghép nằm trong bộ nhớ tiến trình dạng rõ (cần để hiển thị trên island).
- Không có thông báo "thiết bị mới vừa ghép" ở lõi; giao diện nên tự hiện khi `listDevices()` đổi.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Tạo lõi ở main** (một lần, khi bật fragment `pairing`):
   ```ts
   import { createPairingCore } from "../core/pairing";
   import { createFilePairingStore, systemRandomBytes } from "./phone/store";
   const pairing = createPairingCore({
     store: createFilePairingStore(),            // DATA_DIR
     randomBytes: systemRandomBytes,
     logKeepDays: () => settings.pairing.logKeepDays,
   });
   ```
   Truyền `pairing` cho tầng mạng (ui-pair-net) và cho handler IPC `pair:*`.
2. **Đăng ký fragment `pairing`** trong `settings-fragments/index.ts` theo `PairingSettings` / `DEFAULT_PAIRING_SETTINGS` (mặc định `enabled: false`, `iface: ""`, `allowDanger: false`, `logKeepDays: 30`), và bản chuẩn hóa: `logKeepDays` kẹp 1–365 (lõi cũng kẹp).
3. **Prune định kỳ**: `setInterval(() => pairing.prune(Date.now()), 60_000).unref()` khi tính năng bật; gọi thêm một lần khi khởi động.
4. **Ánh xạ kênh `pair:*`**: `start` → `if (!pairing.canPair()) trả lỗi "đủ thiết bị"; else pairing.startPairing(Date.now())` (bọc try/catch cho `PairingError`); `cancel` → `cancelPairing`; `devices` → `listDevices`; `rename` → `rename(id, name)`; `revoke` → `const ok = pairing.revoke(id)` rồi BÁO tầng mạng đóng phiên của `id`; `revokeAll` → `ids = pairing.revokeAll()` rồi đóng phiên của từng id; `log` → `readLog(n)` (mới nhất trước); `logClear` → `clearLog()`. `PairStatus.code/codeExpiresAt/lockedUntil` lấy từ `pairingState(Date.now())`.
5. **Tầng mạng phải**: gọi `isLocked(remote)` trước; `authenticate` cho mỗi yêu cầu có thông tin xác thực; `issueNonce` khi gửi yêu cầu duyệt cho điện thoại và `consumeNonce` khi nhận quyết định (từ chối nếu `false`); ghi `decide` qua `log()` (đừng đưa lệnh nguy hiểm còn bí mật vào `detail`); đóng phiên theo id được `revoke`/`revokeAll` trả về; tắt hẳn việc nghe khi `listDevices()` rỗng và không có mã đang mở (Prompt 14.3).
6. **Không sửa** `src/main/phone.ts` cũ trong gói này; khi chuyển sang tầng mới, bí mật/token cũ (`PhoneLink`) phải bị loại bỏ.
7. Giao diện hiển thị `lockedUntil`, tên + dấu vân tay thiết bị mới ghép, và nhắc người dùng thu hồi nếu thấy thiết bị lạ.
