# sec-pair: rà soát bảo mật ghép đôi điện thoại (Prompt 14.3 + 14.7), M10

Nhánh `feat/sec-pair`. Phạm vi: kiểm TỪNG gạch của mục 14.3 với mã thật bằng **test tấn công chạy thật**, sửa chỗ thiếu, ghi trung thực. Mô hình đe dọa đầy đủ: `docs/pairing-threat-model.md`.

## Cách thử (để đọc đúng chữ ✅)

- Giàn thử `tests/pair-net/sec-rig.ts`: **lõi ghép đôi thật** (`createPairingCore`) + **kho tệp thật** (thư mục tạm) + **TLS tự ký thật** + **máy chủ HTTPS thật** trên `127.0.0.1`, cổng `0`, qua `createPairController`. Máy khách là `node:https`/`node:tls`/`node:net` thật. Chỉ có ba thứ là giả: đồng hồ (tiêm vào để "tua" 2 phút/30 giây), danh sách giao diện mạng (một giao diện giả `127.0.0.1`), và broker quyền.
- "Máy lạ" là các địa chỉ loopback khác (`127.0.0.2/3/4`) gắn vào `localAddress` của máy khách: máy chủ thấy `remoteAddress` khác thật sự (kiểm trên Windows 11; CI là `windows-latest`).
- ⚠️ **Chưa thử với điện thoại, trình duyệt di động và Wi-Fi thật** (không có). Mọi ✅ dưới đây là "máy khách giả chạy thật", không phải "đã thử trên điện thoại". Các bước thử tay nằm ở cuối.
- Đã làm **đột biến** để chắc test đỏ khi mã sai: bỏ kiểm đồng hồ lùi → test "chỉnh LÙI" đỏ; bỏ kiểm nguồn → test "NGOÀI mạng con" đỏ; bỏ xóa nonce sau dùng → test "PHÁT LẠI" đỏ.

## Bảng: điều kiện → mã → test → kết quả

Ký hiệu mã `tệp:dòng` theo commit hiện tại. Test: `A` = `tests/pair-net/sec-attack-pairing.test.ts`, `N` = `tests/pair-net/sec-attack-network.test.ts`, `S` = `tests/pair-net/sec-static.test.ts`, `H` = `tests/pair-ui/honesty.test.ts`, `Z` = `tests/pair-net/sec-net.test.ts`. Các test cũ của M7 (`tests/pair-net/server.test.ts`, `controller.test.ts`, `tests/pairing/**`) vẫn chạy và bổ sung (dùng lõi giả hoặc lõi thuần).

### 1. Ghép đôi một lần

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Mã ngẫu nhiên từ CSPRNG | `src/core/pairing.ts:294` `genCode` (lấy mẫu loại bỏ, không lệch modulo) + `src/main/phone/store.ts:16` `systemRandomBytes = crypto.randomBytes` + `src/main/features/pair.ts:26` | A "mã 6 chữ số lấy từ CSPRNG": 3000 mã qua lõi thật, chi-bình phương 9 bậc < 45, trùng < 40; S "không dùng Math.random" (quét mã: chỉ `controller.ts` có 1 chỗ chọn SỐ CỔNG) | ✅ |
| Dùng MỘT lần | `pairing.ts:~416` hủy `codeState` NGAY khi đúng mã, trước mọi bước có thể thất bại | A "dùng đúng MỘT lần"; A "nhiều thiết bị cùng thử MÃ ĐÚNG cùng lúc" (4 nguồn song song → đúng 1 thiết bị) | ✅ |
| Hết hạn 2 phút | `pairing.ts:286` `expireIfDue` (`PAIRING_CODE_TTL_MS`), `:380` `redeem` | A "mã còn sống đúng 2 phút": còn 1 ms dùng được; đủ 2 phút → `410 expired`; sau 10 phút không còn xác nhận "mã từng đúng" | ✅ |
| Thử dùng lại mã / mã hết hạn | `pairing.ts:380-427` | A (hai test trên) | ✅ |
| Đoán mã: giới hạn tốc độ + khóa tạm | `pairing.ts:309` `recordFail` (5 lần sai/nguồn → khóa 5 phút), `:407` `MAX_WRONG_PER_CODE=10` (mọi nguồn cộng lại → HỦY mã), `server.ts:267-285` `/pair` | A "ĐOÁN MÃ: sau 5 lần sai nguồn bị khóa… kể cả khi gõ đúng; hết khóa thì ghép lại được"; A "ĐOÁN MÃ phân tán nhiều nguồn" (3 nguồn × <5 lần = 10 lần sai → mã bị hủy, mã đúng sau đó vô dụng) | ✅ Xác suất đoán trúng ≤ 10/1.000.000 mỗi phiên ghép |
| Nhiều thiết bị cùng thử | như trên | A "nhiều thiết bị cùng thử MÃ ĐÚNG cùng lúc" + "phân tán nhiều nguồn" | ✅ |
| Nhật ký/đĩa không chứa mã | `pairing.ts:262-269` `scrub`; `store.ts` lọc trường | N "nhật ký KHÔNG chứa token/bí mật/nonce/mã ghép/lệnh" (mã ghép không nằm trong bất kỳ trường văn bản nào của nhật ký) | ✅ |

### 2. Mã hóa, khóa riêng từng thiết bị, TLS có ghim

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Khóa riêng cho TỪNG thiết bị | `pairing.ts:~420` bí mật 32 byte ngẫu nhiên mỗi thiết bị (trả đúng một lần), đĩa chỉ giữ băm SHA-256 có tiền tố tách miền | A "mỗi thiết bị có bí mật 256-bit riêng…": bí mật khác nhau, dài 43 ký tự base64url, bí mật của B không dùng cho id của A (401), `paired-devices.json` không chứa bí mật, chỉ chứa băm | ✅ |
| TLS, không HTTP trần | `server.ts:386` từ chối `start()` khi không có TLS; `:389` `https.createServer({ minVersion: "TLSv1.2" })`; không có `http.createServer` trong `src/main/phone/**` | A "socket thật là TLS": gửi HTTP trần vào cổng → KHÔNG nhận được phản hồi `HTTP/…` và có dòng nhật ký "bắt tay TLS thất bại"; A "TLS ≥ 1.2" (TLS 1.0/1.1 không bắt tay được; kết nối thường là 1.2/1.3); S "không HTTP trần" (quét mã) | ✅ |
| TLS tự ký có GHIM + dấu vân tay để đối chiếu | `tls.ts:122` chứng chỉ ECDSA P-256 chỉ có đúng một IP trong SAN, `tls.ts:163` `certFingerprint`; `controller.ts` đưa `certFingerprint` lên island; `page.ts` hiện dãy kèm cảnh báo "chỉ để tham khảo" | A "GHIM": dấu vân tay island == chứng chỉ máy chủ thật (so qua `getPeerCertificate`); máy khách ghim đúng vào được, ghim sai bị chặn; `rejectUnauthorized:true` (không CA) từ chối → ghim là neo tin cậy duy nhất | ✅ ⚠️ **Giới hạn thật thà**: trình duyệt điện thoại KHÔNG ghim được chứng chỉ tự ký; "ghim" nghĩa là NGƯỜI DÙNG so dấu vân tay bằng mắt lúc ghép (đã sửa chuỗi giao diện để nói đúng điều này, xem mục 9). Bỏ qua bước so thì kẻ giả mạo mạng cùng LAN có thể đứng giữa |
| Mỗi thiết bị tự xác thực mọi yêu cầu | `server.ts:236-250` `authenticate` (id + `Bearer` secret, so sánh hằng-thời-gian, phản hồi không phân biệt id lạ/đã thu hồi/sai bí mật) | A "mỗi thiết bị có bí mật…"; N "máy lạ cùng mạng nhưng CHƯA ghép" | ✅ |

### 3. `nonce` + thời hạn ngắn chống phát lại

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Mỗi quyết định cần nonce một lần gắn (thiết bị, yêu cầu), sống 30 s | `pairing.ts:454` `issueNonce`, `:475` `consumeNonce` (xóa ngay khi dùng), `NONCE_TTL_MS=30_000`; `server.ts:~306-335` | A "PHÁT LẠI đúng yêu cầu đã bắt được (cùng nonce, cùng thân)": lần hai `403 nonce`, chỉ quyết định MỘT lần, có dòng nhật ký; A "nonce sống đúng 30 giây": còn 1 ms dùng được, đủ 30 s hết | ✅ |
| Nonce lạ | `consumeNonce` luôn băm + so sánh hằng-thời-gian | A "nonce lạ / sai kiểu / quá dài / của yêu cầu khác / của thiết bị khác": 7 kiểu nonce rác + nonce yêu cầu khác + nonce thiết bị khác đều 403; nonce thật vẫn dùng được sau đó | ✅ |
| Nonce mới thay nonce cũ | `pairing.ts:~463` | A "nonce mới thay nonce cũ" | ✅ |
| Yêu cầu quá hạn | `server.ts` `liveOnly` theo `expiresAt` của hook | A "YÊU CẦU QUÁ HẠN": hết hạn hook thì không thấy và không quyết định được dù nonce còn hạn (409) | ✅ |
| Đồng hồ lệch (điện thoại) | Máy chủ chỉ dùng đồng hồ của chính nó; không đọc `Date`/giờ nào từ điện thoại | A "ĐỒNG HỒ LỆCH (điện thoại)": gửi `Date` năm 1990, `x-client-time`, `ts`/`expiresAt` năm 2100 trong thân → bị bỏ qua, quyết định vẫn đúng | ✅ |
| Đồng hồ lệch (MÁY CHỦ bị chỉnh lùi) | **ĐÃ SỬA** `pairing.ts:37` `CLOCK_BACK_TOLERANCE_MS=2000`; `:287` mã ghép, `:346` + `:487` nonce hết hạn nếu `now < issuedAt − dung sai` | A "máy chủ bị chỉnh LÙI 1 giờ" (đỏ trước khi sửa: nonce từng sống thêm 1 giờ); A "lõi: nhích lùi nhỏ (≤ 2 s, kiểu NTP) không làm hỏng nonce" | ✅ Lỗ hổng thật, đã vá. Không đổi giao thức |

### 4. Danh sách thiết bị: xem, đặt tên, thu hồi NGAY và đóng mọi phiên

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Xem, đặt tên | `controller.ts` `devices`/`rename`; `pairing.ts:148` `sanitizeDeviceName` | N "đặt tên": tên có `<img onerror>`, ký tự bidi, NUL được làm sạch; lưu ra đĩa; còn nguyên sau khởi động lại. Giao diện: `tests/pair-ui/render.test.ts` (cũ) | ✅ |
| Thu hồi hiệu lực NGAY, đóng mọi phiên | `pairing.ts:507` `revoke` (xóa băm khỏi bộ nhớ TRƯỚC, hủy nonce, rồi ghi đĩa); `controller.ts:230` `revoke` → `server.closeDevices`; `server.ts:223` `closeDevices`; `:428` bộ quét 3 s làm lưới an toàn | N "THU HỒI giữa phiên": socket keep-alive đang mở của thiết bị bị đóng trong < 1 s (thực tế vài ms), token cũ → 401, nonce đã xin sẵn → 401 và không quyết định được; thiết bị khác chạy tiếp trên đúng socket cũ; thu hồi thiết bị cuối → cổng đóng (`ECONNREFUSED`). N "thu hồi cả khi yêu cầu đang ở GIỮA CHỪNG" (đã gửi header + nửa thân) → bị cắt, quyết định không thực hiện. N "…thu hồi cũng bền qua khởi động lại" | ✅ |
| Nếu ghi đĩa thất bại | `pairing.ts:~242` giữ `dirty`, thử lại ở `prune`; nhật ký/giao diện báo | `tests/pairing/core.test.ts` (cũ) | ⚠️ Giới hạn đã biết: nếu đĩa đầy VÀ máy tắt trước khi lưu lại được, thiết bị đã thu hồi có thể sống lại sau khởi động. Đã ghi vào tài liệu mô hình đe dọa |

### 5. Phạm vi nghe

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Chỉ nghe giao diện người dùng chọn, không 0.0.0.0/:: | `net.ts:105` `resolveListenAddress`, `:120` `assertListenable`, `server.ts:421` `listen({ host: address })` + chốt chặn cuối `server.ts` so `srv.address()`; `settings-fragments/pairing.ts:10` `BAD_IFACE` | N "không bao giờ 'nghe mọi nơi'" (0.0.0.0, ::, [::], rỗng, 0:0:…, IP công cộng, tên lạ đều bị từ chối); N "cổng THẬT chỉ gắn vào đúng địa chỉ đã chọn": kết nối tới `127.0.0.2` và tới mọi IPv4 khác của máy → bị từ chối; S quét mã (`listen` luôn truyền `host: address`, không có chuỗi `0.0.0.0`) | ✅ |
| **Chỉ nhận máy cùng mạng con của giao diện đã chọn** | **ĐÃ SỬA/THÊM** `net.ts:42` `sameNetwork`, `:55` `sourceAllowed` (mặt nạ từ `os.networkInterfaces`; mặt nạ hỏng → đóng); `server.ts:138` `sourceOk`, kiểm ở `connection` (TRƯỚC bắt tay TLS, `:400`) và lại ở `handle` (`:348`) | Z (10 test thuần: IPv4/IPv6, ánh xạ `::ffff:`, zone, mặt nạ hỏng, địa chỉ công cộng/loopback); N "nguồn NGOÀI mạng con… bị cắt TRƯỚC bắt tay TLS (không lấy được cả chứng chỉ)" + dòng nhật ký + ghép đôi từ máy lạ với mã đúng cũng không được | ✅ Trước đây chỉ kiểm "địa chỉ mạng riêng" (một máy ở 10.x vẫn nói chuyện được với cổng nghe ở 192.168.x). Hệ quả cho người dùng: điện thoại phải cùng mạng con (đã thêm vào giao diện và tài liệu) |
| TẮT khi chưa ghép thiết bị nào | `net.ts:209` `shouldListen`, `controller.ts:148` | N "bật + chọn giao diện nhưng CHƯA ghép… vẫn không nghe"; N "cài đặt MẶC ĐỊNH của sản phẩm: không nghe cổng nào, không tạo chứng chỉ, không gọi PowerShell, không mở được phiên ghép"; N thu hồi thiết bị cuối → cổng đóng | ✅ |
| Cảnh báo mạng "Public" của Windows | `net.ts:138-190` `detectNetworkCategory` (một lần `Get-NetConnectionProfile`), `controller.ts:62,153` **ĐÃ SỬA**: nhận diện lại định kỳ (`NET_RECHECK_MS=120 s`, chỉ khi cổng đang cần mở), trước đây chỉ nhận diện khi đổi IP nên đổi hồ sơ mạng Riêng↔Công cộng mà IP không đổi thì cảnh báo cũ/sai | N "CẢNH BÁO mạng Công cộng": hiện khi phát hiện; chuyển sang Riêng thì tắt cảnh báo sau kỳ nhận diện lại; trong 2 phút không gọi lệnh lần nào nữa; tắt tính năng thì không gọi nữa | ✅ (⚠️ `Get-NetConnectionProfile` thật chưa chạy trong test: dùng hàm giả; phần phân tích đầu ra có test cũ `net.test.ts`) |

### 6. Chống lạm dụng, nhật ký

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Giới hạn tốc độ | `server.ts:57` `DEFAULT_LIMITS` (120 yêu cầu/phút, 20 yêu cầu lỗi/phút, 32 kết nối, 8/nguồn, thân ≤ 2 KB, header 5 s, thân 5 s), `:351` | N "giới hạn tốc độ theo nguồn": quá hạn → 429 kể cả thông tin hợp lệ, cửa sổ trượt 1 phút; test cũ `server.test.ts` (slowloris, body quá lớn, kết nối đồng thời) | ✅ |
| Khóa tạm sau nhiều lần sai | `pairing.ts:309` + `:434` `authenticate` dùng chung bộ đếm | N "xác thực sai 5 lần → khóa nguồn": kể cả thông tin ĐÚNG từ nguồn đó cũng 429; nguồn khác không vạ lây; hết khóa dùng lại được | ✅ |
| Nhật ký MỌI kết nối và quyết định | **ĐÃ SỬA/THÊM** `server.ts`: ghi thêm (a) nguồn ngoài mạng bị cắt trước TLS (`:400`), (b) vượt số kết nối/nguồn (`:402`), (c) bắt tay TLS hỏng (`:411`: máy khách nói HTTP trần, TLS cũ, hủy vì không tin chứng chỉ), (d) người lạ tải trang ghép đôi (`:~259`, kind `connect`). Đã có từ M7: mở/ghép đúng/ghép sai/khóa/connect/decide/thu hồi/reject (Host, Origin, nonce, xác thực) | N "nhật ký ghi ĐỦ mọi loại sự kiện" (8 loại kind + dòng Host + lượt tải trang của người lạ); N các test máy lạ/TLS/số kết nối kiểm đúng dòng log | ✅ ⚠️ **Giới hạn thật thà**: để khỏi bị làm ngập, cùng một (nguồn, loại) chỉ ghi 1 dòng mỗi 30–60 s, nên nhật ký KHÔNG phải bộ đếm từng gói (đã nói trong giao diện `logIntro` và tài liệu) |
| Nhật ký không chứa token/lệnh còn bí mật | `server.ts:336` dòng `decide` chỉ có quyết định + mã yêu cầu + tên công cụ; `pairing.ts:262` `scrub`; `view.ts` `redact` lệnh trước khi gửi điện thoại | N "nhật ký KHÔNG chứa…": lệnh chứa `Bearer …`/`sk-ant-…` → phản hồi `/perms` đã che, tệp nhật ký không có token, bí mật, nonce, bẫy `TOKEN-QQQ…` nhét vào tên/id/thân, không có chuỗi lệnh; S "không console.*"; S "dòng decide không chèn lệnh/đích" | ✅ |

### 7. Lệnh nguy hiểm

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Không duyệt bằng MỘT chạm | `view.ts:31` `phoneMode`; `server.ts:324` `danger-disabled`, `:330` `hold-required`, `:311-319` luồng `/hold` (đốt nonce 1, cấp nonce 2, ghi mốc theo đồng hồ MÁY CHỦ), `:~332` `hold-short` | N "allowDanger TẮT": 'cho phép' bị chặn ở mọi đường (một chạm, `/hold`, thân giả có `hold:true`), 'từ chối' một chạm vẫn được; N "allowDanger BẬT": một chạm 403, nhảy cóc `hold-required`, nhả sớm `hold-short`, giữ quá 30 s 403, đúng quy trình 200, phát lại gói đã bắt 403; N "tắt allowDanger GIỮA lúc đang giữ nút"; N "câu hỏi, kế hoạch, lệnh bị cắt: luôn trả lời trên máy tính" | ✅ Xác nhận lần hai là **GIỮ NÚT ≥ 1,5 s** (không phải "nhập số" như chuỗi giao diện cũ nói: ĐÃ SỬA chuỗi, xem mục 9). ⚠️ Không chặn được điện thoại đã bị chiếm (đã nói rõ trong giao diện + tài liệu) |
| `phone.allowDanger` mặc định TẮT, có test khóa | `m7-types.ts:79`, `settings-fragments/pairing.ts:21` (`bool`: chỉ boolean `true` thật mới bật), `agent-types.ts:266` | S "phone.allowDanger mặc định TẮT": hằng số, mảnh cài đặt, cài đặt cũ; 12 giá trị rác (`"true"`, `1`, `{}`, `null`…) không bao giờ bật được `allowDanger`/`enabled`; mã đọc cài đặt MỖI yêu cầu | ✅ |

### 8. Máy lạ cùng mạng

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| IP ngoài mạng của giao diện đã chọn | xem mục 5 (`sourceAllowed`) | N "nguồn NGOÀI mạng con" | ✅ (đã sửa, xem trên) |
| Thiết bị chưa ghép | `server.ts:236` | N "máy lạ cùng mạng nhưng CHƯA ghép" (401, `reject`, 5 lần → khóa + `lockout`) | ✅ |
| Chứng chỉ sai | `server.ts:411` | N "CHỨNG CHỈ SAI": máy khách `rejectUnauthorized:true` hủy bắt tay → có dòng `reject` "bắt tay TLS thất bại"; A "socket thật là TLS" (HTTP trần) | ✅ (chứng chỉ SAI của PHÍA máy chủ = điện thoại thấy cảnh báo; phía ta chỉ ghi nhận máy khách hủy) |
| Host/Origin lạ (DNS rebinding, trang web độc) | `server.ts:352-363` | N "Origin lạ… Host lạ 421" + dòng log | ✅ |
| Quá số kết nối | `server.ts:402` | N "máy lạ cố vượt hạn mức số kết nối" | ✅ |

### 9. Không hứa "bảo mật tuyệt đối"

| Điều kiện | Mã thực hiện | Test chứng minh | Kết quả / việc đã sửa |
| --- | --- | --- | --- |
| Giao diện/tài liệu không nói quá, mô tả đúng mô hình đe dọa | **ĐÃ SỬA** `src/renderer/phone/i18n.ts` (vi + en): `threatIn` ("không thể tự duyệt… xem lén" → "giảm rủi ro…", kèm điều kiện so dấu vân tay), `threatOut` (thêm: máy tính đã cài mã độc, bỏ qua so dấu vân tay), `threatNote` (thêm: mặc định TẮT, điều kiện mở cổng), `dangerD` (**sai sự thật**: nói có "nhập số hiện trên màn hình" trong khi cơ chế thật chỉ là giữ nút 1,5 s; sửa + thêm "không chặn được người đang cầm điện thoại đã ghép"), `fpHint` (so với thông tin chứng chỉ CỦA TRÌNH DUYỆT, không phải dãy do trang tự hiện), `logIntro` (nói đúng việc gộp lặp, không ghi lệnh), `netHint` (cùng mạng con); `src/main/phone/page.ts` (`threat` vi/en: "làm khó… với điều kiện bạn đã so dấu vân tay"). **MỚI** `docs/pairing-threat-model.md` | H (18 test): quét mọi chuỗi i18n vi/en, `page.ts`, mọi tệp `src/renderer/phone/**`, `PhoneSection.tsx`, mọi `docs/**/*.md`, mảnh cài đặt: không có lời hứa tuyệt đối (trừ trong câu phủ định) hay lời hứa cấm ("unhackable", "không thể bị hack", "military-grade"…); bắt buộc có đủ điều "KHÔNG bảo vệ khi…", "mặc định TẮT", "giữ nút 1,5 giây", tài liệu có đủ mục; bộ quét tự kiểm với câu hứa quá mức giả | ✅ |

## Việc khác đã làm

- `src/main/phone.ts`: lớp `PhoneLink` cũ (HTTP trần, token trong URL, **nghe 0.0.0.0**) vốn không còn được nối vào ứng dụng; đã (a) đánh dấu `@deprecated`, (b) đổi để chỉ nghe đúng địa chỉ truyền vào thay vì `0.0.0.0`, (c) S khóa bằng quét mã: không mã sản phẩm nào được tạo `PhoneLink`. Không xóa được vì `tests/permq/**` (ngoài vùng) còn dùng: xem yêu cầu tích hợp.
- Giao thức không đổi (cùng đường dẫn, cùng trường JSON). `NetIface` thêm trường tùy chọn `netmask` (kiểu `NetIfaceEx` đặt trong `net.ts`, không đổi `m7-types.ts`): tương thích ngược; không có mặt nạ thì giữ luật cũ "chỉ mạng riêng".
- Hai test cũ đã cập nhật theo chuỗi mới: `tests/pair-ui/render.test.ts` (câu `logIntro`).

## Chạy thật (kết quả)

- `npx vitest run tests/pair-net tests/pairing tests/pair-ui`: **19 tệp, 377 test đạt**, trong đó 79 test mới (A 22, N 18, Z 10, S 11, H 18).
- `npx vitest run tests/pair-net tests/pairing tests/pair-ui tests/hardening tests/design-gates tests/a11y` (một lệnh): 1059/1060 đạt; 1 test đỏ là `tests/design-gates/static-gates.test.ts > không có emoji thật… trong src/renderer` do **quá 5 s khi máy đang chạy nhiều tiến trình song song** (tệp quét toàn bộ `src/renderer`), KHÔNG phải sai khẳng định: chạy riêng `npx vitest run tests/design-gates --testTimeout=60000` → 5 tệp, 108 test đạt. `tests/a11y` đạt.
- `npm run typecheck`: sạch.
- Cũng đã chạy `tests/permq/phone.test.ts`, `tests/permq/duplicate-answer.test.ts`, `tests/phone.test.ts` (dùng `PhoneLink` đã đổi địa chỉ nghe): đạt.

## Điều CHƯA làm / chưa chứng minh được

- ⚠️ Chưa thử với điện thoại, trình duyệt di động và mạng thật (xem bước thử tay bên dưới). Chưa kiểm hành vi trình duyệt di động khi chứng chỉ đổi, khi `localStorage` bị chặn, khi màn hình tắt (trang bị treo).
- ⚠️ `Get-NetConnectionProfile` thật chưa được gọi trong test (dùng hàm giả); chỉ logic phân tích và luật gọi lại được kiểm.
- ⚠️ ACL `icacls` của khóa riêng TLS trên Windows là best-effort và test dùng `restrictAcl:false`; chưa kiểm ACL thật bằng `icacls` sau khi ghi.
- ⚠️ Không có biện pháp chống kẻ giả mạo địa chỉ IP nguồn (cần quyền ghi gói tin cùng mạng): khóa tạm theo IP có thể bị lợi dụng để khóa điện thoại thật vài phút (từ chối dịch vụ, không phải duyệt trái phép). Ghi trong tài liệu.
- ⚠️ Cổng chặn nguồn lạ phụ thuộc mặt nạ mạng hệ điều hành báo; mạng có "proxy ARP"/bắc cầu lạ có thể cho máy khác dải vẫn vào cùng mạng con. Lớp xác thực phía sau vẫn áp dụng.
- Windows Firewall: ứng dụng không tự thêm/sửa luật; lần đầu nghe cổng, Windows có thể hỏi. Người dùng nên chọn "Mạng riêng", không chọn "Công cộng".

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Xóa mã HTTP trần cũ** (khuyến nghị): xóa `PhoneLink`, `page()`, `PHONE_CLIENT_LOGIC`, `PHONE_LIFETIME_MS`, `PHONE_CONFIRM_TTL_MS` khỏi `src/main/phone.ts` (giữ `isLocalPeer`, `lanAddress`, `qrSvg` vì `src/main/shelf*.ts` dùng) và xóa cùng các test tham chiếu chúng, đều NGOÀI vùng của tôi: `tests/permq/phone.test.ts`, `tests/permq/duplicate-answer.test.ts`, phần `PhoneLink` trong `tests/phone.test.ts`, `tests/hardening/phone-robustness.test.ts`, phần `PhoneLink` trong `tests/hardening/lan-servers.test.ts`. Sau khi xóa, bỏ khẳng định tương ứng trong `tests/pair-net/sec-static.test.ts` (test "PhoneLink cũ… không còn nghe 0.0.0.0" khi tệp không còn lớp đó vẫn đạt, không cần sửa).
2. **README.md** (do sec-supply/bạn sở hữu): dòng 24 ("liên kết 8 giờ (duyệt)… mã 128 bit") mô tả bản HTTP cũ, đã lỗi thời; thay bằng: "Điện thoại đã ghép (tính năng tắt mặc định): máy bạn mở một cổng HTTPS tự ký trên giao diện mạng bạn chọn khi đang ghép hoặc đã có thiết bị ghép; mã ghép 6 chữ số dùng một lần, hết hạn sau 2 phút; không có máy chủ ngoài." Dòng 116 giữ nhưng thêm "Mặc định TẮT; xem `docs/pairing-threat-model.md`; chưa thử trên điện thoại thật" (README đang ghi ✅ cho tính năng chưa từng thử trên thiết bị thật).
3. **Nối IPC `pair:*`**: `src/main/features/pair.ts` đăng ký qua `f.handle(...)`; việc kiểm `senderFrame` là của sec-electron ở điểm đăng ký chung (`ipc-registry.ts`). Không cần đổi gì thêm ở vùng tôi. Kiểm lại sau khi hợp nhất rằng `pair:*` đi qua điểm đó.
4. **Trang "Island đang kết nối tới đâu"** (sec-privacy): máy chủ điện thoại LAN chỉ nên liệt kê khi `settings.features.pairing.enabled` VÀ (có thiết bị ghép HOẶC đang ghép): khớp `shouldListen` ở `src/main/phone/net.ts:209`; địa chỉ nghe là IP giao diện đã chọn, không phải internet.
5. **Hợp nhất giao diện**: đã thêm khóa i18n không đổi (chỉ đổi nội dung chuỗi sẵn có), không thêm khóa mới, nên không cần sửa `src/renderer/i18n.ts`.
6. Test mới dùng địa chỉ loopback `127.0.0.2/.3/.4` làm "máy lạ" (chạy được trên Windows và Linux; trên macOS cần `ifconfig lo0 alias 127.0.0.2`). CI hiện là `windows-latest`.
7. Không có thay đổi nào cần ở `package.json`, `settings.ts`, `main/index.ts`, `preload.ts`, `.github/**`.

### Các bước thử tay với điện thoại thật (cho người dùng)

Chuẩn bị: một điện thoại và máy tính cùng một mạng Wi-Fi riêng (nhà/văn phòng). Dùng thư mục dữ liệu tạm nếu thử bản dev (`AGENT_ISLAND_HOME`).

1. Cài đặt › Điện thoại: bật "Allow / Deny trên island" ở trên rồi bật "Bật duyệt quyền từ điện thoại". Xác nhận ban đầu **không** có dòng "Đang nghe tại…". Mở PowerShell: `netstat -ano | findstr LISTEN` không thấy cổng mới của Agent Island.
2. Chọn đúng giao diện Wi-Fi của máy. Nếu là mạng "Công cộng" phải thấy cảnh báo; thử đổi hồ sơ mạng sang Riêng/Công cộng trong Cài đặt Windows và chờ tối đa ~2 phút xem cảnh báo cập nhật.
3. Bấm "Ghép thiết bị mới". Ghi lại mã, dấu vân tay và địa chỉ. `netstat` giờ phải thấy cổng nghe CHỈ trên IP Wi-Fi (không `0.0.0.0`, không `[::]`).
4. Trên điện thoại mở địa chỉ (hoặc quét QR). Trình duyệt sẽ cảnh báo chứng chỉ: mở thông tin chứng chỉ, **so SHA-256 với dấu vân tay trên island**. Thử cố ý nhập mã sai 5 lần: phải bị khóa tạm.
5. Nhập mã đúng. Kiểm tra: dùng lại cùng mã trên điện thoại thứ hai (hoặc làm mới và nhập lại) bị từ chối; chờ quá 2 phút rồi nhập mã cũ thì báo hết hạn.
6. Cho agent (Claude Code/Codex) xin một quyền thường: điện thoại phải hiện yêu cầu, lệnh đã che bí mật; bấm Cho phép/Từ chối phải đúng.
7. Gây một lệnh nguy hiểm (ví dụ `rm -rf` trong thư mục thử): mặc định điện thoại chỉ cho Từ chối ("Cho phép… chỉ làm được trên máy tính"). Bật `allowDanger` (có bước xác nhận), thử bấm một chạm: không được; phải giữ nút 1,5 giây.
8. Giữ trang đang mở rồi bấm **Thu hồi** trên island: trang điện thoại phải thoát ra màn hình ghép lại trong vài giây, mọi bấm sau đó bị từ chối. Thu hồi thiết bị cuối → `netstat` không còn cổng.
9. Xem "Nhật ký kết nối và quyết định": phải có ghép, kết nối, quyết định, thu hồi; không có mã/khóa/nội dung lệnh.
10. Từ một máy KHÁC cùng Wi-Fi (laptop thứ hai), mở địa chỉ và thử `curl -k https://IP:cổng/perms`: phải 401; thử nhiều lần phải bị khóa và có dòng `reject`/`lockout`. Nếu có thể, thử từ máy ở mạng/VLAN khác dải (hoặc mạng khách) → kết nối bị cắt và có dòng "nguồn ngoài mạng".
11. Tắt tính năng: cổng đóng ngay; bật lại khi còn thiết bị đã ghép: cổng mở lại, điện thoại vẫn đăng nhập (không cần ghép lại nếu IP/cổng không đổi).
12. Ghi lại mọi điều khác thường (cảnh báo chứng chỉ khác nhau giữa trình duyệt, khóa màn hình làm trang treo…) vào báo cáo M10 để cập nhật mục "Giới hạn đã biết".
