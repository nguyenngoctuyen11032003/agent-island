# qa-fuzz — tầng Fuzz (M11, Prompt 15.1)

Nhánh `feat/qa-fuzz`. Vùng: `tests/qa/fuzz/**`, file này; sửa lỗi THẬT (kèm test tái hiện) trong `src/core/ical.ts`, `src/core/la-*.ts`, `src/main/la/**`, `src/main/server.ts`.

## Trạng thái

| Mục | Trạng thái |
|---|---|
| Máy chủ hook `src/main/server.ts` (HTTP thật 127.0.0.1:0) | ✅ đã chạy thật, 14 test xanh |
| API Live Activity (`src/core/la-*.ts` + `src/main/la/**`) | ✅ đã chạy thật, 18 (lõi) + 8 (HTTP/WS) test xanh |
| Trình phân tích iCal `src/core/ical.ts` | ✅ đã chạy thật, 12 test xanh |
| Chạy cả thư mục `tests/qa/fuzz` một lần | ✅ 4 file, **52 test xanh, 118 s** (máy dev Windows 11, 4 file song song) |
| `npm run typecheck` | ✅ exit 0 (lưu ý: tsconfig không gồm `tests/`; đã tự kiểm `tsc --strict` riêng cho `tests/qa/fuzz/*.ts` → 0 lỗi) |
| Hồi quy vùng liên quan | ✅ `tests/calendar` 590 test xanh (sau khi sửa ical.ts); lần trước: `tests/la-server tests/la-core tests/la-contract tests/hardening/{server,server-hostorigin,fuzz-server,lan-servers} tests/remote` 617 xanh + 1 đỏ do ngưỡng 6 s của `tests/la-core/fuzz.test.ts` (xem "Giới hạn") |

## Lệnh

```
# toàn bộ tầng fuzz (khoảng 2 phút; hạt mặc định cố định → tất định)
npx vitest run tests/qa/fuzz --testTimeout=600000
# từng phần
npx vitest run tests/qa/fuzz/hook-server.test.ts --testTimeout=120000
npx vitest run tests/qa/fuzz/la-core.test.ts tests/qa/fuzz/la-api.test.ts --testTimeout=120000
npx vitest run tests/qa/fuzz/ical.test.ts --testTimeout=300000
```

Biến môi trường: `QA_SEED=<số>` đổi hạt (không đặt = `20261218`, cố định trong CI); `QA_RUNS=<hệ số>` nhân quy mô; `QA_ONE=1` (ical/la-core) chạy đúng 1 ca để **tái hiện** ca lỗi: lấy "hạt" in ra, trừ độ lệch của test (ical: `SEED+0..6` theo thứ tự test; la-core tương tự) và truyền vào `QA_SEED`. Mỗi lần fail, `forAll` in `QA_SEED`, lần thứ mấy, hạt của ca và ví dụ phản chứng đã co nhỏ.

Chạy từ ổ đĩa viết HOA trên Windows (`cd D:/...`), nếu không vitest nạp hai bản module.

## API xuất ra (cho test khác dùng) — `tests/qa/fuzz/_lib.ts`

`SEED`, `scale()`, `sleep`, `fakeSecrets(rng)` (token giả `sk…`, `ant…`, `aws…`, `gh…`, `ail…`, `aie…`, khóa riêng — **sinh lúc chạy**, không có chuỗi giống khóa trong mã nguồn), `leakedAny(haystack, secrets)` (khớp đủ + khớp đoạn giữa), `capture()` (bắt console/stdout/stderr + uncaughtException/unhandledRejection), `TimeBudget` (hạn mỗi ca, ghi ca chậm nhất), `rawSession(port, steps, opts)` (socket thô: chuỗi/Buffer/`{wait}`/`{chunks,size,every}`/`{end}`/`{destroy}`), `eachBatch`, `HOSTILE` (corpus chuỗi thù địch), `wrongTypes()`, `median`.

## Số ca đã chạy (lần chạy cuối, hạt mặc định)

**Máy chủ hook** (`hook-server.test.ts`):
- Ma trận kiểu sai: 34 đường dẫn trong envelope × 23 giá trị sai kiểu × {/event, /permission, /status} × {token chính, env+id, env hoãn xác thực} = **5.474 ca** qua server thật → `adapterFor().normalize` → reducer; chậm nhất 53 ms; 0 sự kiện bị bỏ do trường phụ. Thêm ma trận rút gọn cho `startRemoteServer` (~780 ca).
- Biên thân `maxBody±6` (Content-Length và chunked), UTF-8 cắt giữa chunk (60), chậm/nhỏ giọt/đóng giữa chừng (7 ca; đóng ở ~705–727 ms với timeout 700 ms), pipelining, bảng ~55 header/request-target lạ, vòng đời quyền (260), gieo bí mật (400 yêu cầu + 40 thô; 20 sự kiện vào đường ống; 36 lần `verifyEnv` ném bí mật → không lộ ra log/phản hồi), chuỗi thù địch 900 KB qua `redact` (69 ca, chậm nhất 179 ms, không ReDoS), `sourceAllowed` 4.000 ca.

**Live Activity lõi** (`la-core.test.ts`): `cleanText` 6.000; chuỗi 1 MB 42 (chậm nhất 559 ms); `validateActivity` 12.000 ngẫu nhiên/biến dị (1.472 hợp lệ, 10.528 bị từ chối) + ma trận 2.160 + 25 ca độc/khổng lồ; `sanitizeSvg` 65 vector XSS + 20.000 biến dị (884 được nhận, bộ kiểm `strictSvg` độc lập) + 18 ca cực đoan; `parseIslandUrl` corpus + 15.000; `validateManifest` 10.000 + 15 cực đoan; `isPublicHostname`, `slugToId`, `redactTokens`/`looksLikeToken` 1 MB (14 ca, ≤ 18 ms).

**Live Activity API** (`la-api.test.ts`, đồng hồ giả): ma trận trường × kiểu sai 468 ca (mã 200:32, 400:6, 413:36, 422:394); bí mật 700 yêu cầu + 40 thô (log 695 dòng, mọi dòng khớp `^\d{3} [a-z-]+ [a-z_]+$`); biên 16384/16385 (CL + chunked) + JSON sâu 7; webhook 65536/65537 + tên provider + handler ném; chậm/nhỏ giọt 6 ca; bảng header 59 biến thể; WebSocket (khung, phân mảnh, mã đóng, ping lũ, auth rác).

**iCal** (`ical.test.ts`): lịch ngẫu nhiên có cấu trúc **2.500** (7.575 VEVENT, 962.116 lần xuất hiện; chậm nhất 1,05 s); RRULE đơn lẻ **12.000** (6.000 × 2 lượt; ≤ 0,76 s); hàm thấp tầng 8.000; biến dị từ tệp mẫu thật 3.000 (≤ 0,32 s); bất biến CRLF/LF/CR + gập dòng tại vị trí bất kỳ 1.500; đơn điệu theo cửa sổ + chia đôi cửa sổ 1.500 (12.098 lần được đối chiếu); cửa sổ/tham số cực đoan 5.808; ~25 hình dạng 1 MB (≤ 137 ms); 9 ca DoS thuật toán; đối chiếu bộ sinh ngây thơ 6.000 ca (121.502 lần xuất hiện); ngân sách không cắt lịch thực tế (400 MONTHLY + 400 WEEKLY).

## Lỗi THẬT tìm thấy → ĐÃ SỬA (đỏ trước, xanh sau, đều có test tái hiện)

1. `src/main/server.ts` — trường phụ trong envelope sai kiểu (`env.entrypoint`, `termProgram`, `wtSession`, `vscode`, `ts`, `claudePid`, `ppid`…) làm adapter Claude ném `TypeError` trong `detectSource` → HTTP 500 / sự kiện bị nuốt (~9 ca 500 trong lần chạy đầu của ma trận). Sửa: `sanitizeEnvelope()` ngay sau khi parse. Test: ma trận 5.474 ca + "TÁI HIỆN LỖI env.entrypoint".
2. `src/main/server.ts` — `verifyEnv` trả giá trị "truthy" bất kỳ (Promise, `true`, `{}`, thiếu/sai `id`, mảng, chuỗi) bị coi là đã xác thực (8/10 biến thể trả 200). Sửa: `safeVerify` yêu cầu đối tượng không-thenable, `r.id === id`, `ENV_ID_RE`, `label` là chuỗi. Test: "verifyEnv vi phạm hợp đồng".
3. `src/core/la-text.ts` — `cleanText` không lũy đẳng: NFC mở rộng U+0344 thành 2 dấu kết hợp làm vượt trần 3 dấu → `cleanText(cleanText(x)) ≠ cleanText(x)` và `validateActivity` báo "title sai" cho chuỗi đã làm sạch. Sửa: lặp tới điểm cố định (tối đa 4 lượt). Test: thuộc tính lũy đẳng + "TÁI HIỆN LỖI U+0344" (đã xác minh đỏ khi stash bản sửa).
4. `src/main/la/server.ts` — thân request không phải UTF-8 hợp lệ bị giải mã thành U+FFFD rồi được nhận (200). Sửa: `TextDecoder("utf-8",{fatal:true})` → 400 `bad_json` ("Thân request không phải UTF-8 hợp lệ") cho cả push và webhook.
5. `src/core/la-text.ts` — `safeFieldName`: khóa lạ mang bí mật (dùng token làm tên trường) bị phản chiếu nguyên văn trong `field` của lỗi. Sửa: bọc `redact(...)`.
6. `src/core/ical.ts` — **khuếch đại thuật toán (DoS)**: mỗi chuỗi lặp có COUNT lớn + DTSTART cũ lặp tới `MAX_PERIODS`=50.000 chu kỳ, nhân với số sự kiện (tối đa 100.000 sự kiện/tệp ⇒ hàng giờ). Đo thật trước khi sửa: 2.000 sự kiện `WEEKLY;BYDAY=7 ngày;COUNT=999999` từ năm 1 = **152 s**; `MONTHLY;BYDAY;BYSETPOS;COUNT` = **50 s**; 2.000 `DAILY;COUNT=999999` từ 1970 = **9–15 s**. Sửa: (a) DAILY/WEEKLY không BYxxx nhảy thẳng tới cửa sổ kể cả khi có COUNT (số lần đã phát = chỉ số chu kỳ); (b) ngân sách công việc chung `MAX_TOTAL_WORK`=1.000.000 đơn vị cho mỗi `expand()` (mỗi chu kỳ tốn 1…300 đơn vị theo tần suất/số BYDAY — xấp xỉ CPU, ~1 µs/đơn vị), đếm số học nên **tất định** (không dùng đồng hồ). Sau sửa: 140 ms / 243 ms / 700 ms. Test: "TÁI HIỆN LỖI khuếch đại" (9,4 s → vài chục ms), 9 ca DoS (đỏ 152 s/50 s trước sửa), "ĐỐI CHIẾU bộ sinh ngây thơ" (chứng minh nhảy COUNT cho đúng kết quả; xanh cả trước lẫn sau), "ngân sách KHÔNG cắt lịch thực tế".

### Hệ quả/đánh đổi của bản sửa 6 (cần người tích hợp biết)
- Lịch **thù địch** có hàng nghìn chuỗi lặp COUNT phức tạp từ DTSTART rất cũ sẽ bị cắt: các chuỗi sau khi hết ngân sách chỉ còn lần đầu (DTSTART). Lịch thực tế (vài trăm chuỗi, mỗi chuỗi ≤ vài trăm chu kỳ trước cửa sổ) cách trần hàng chục lần (đã có test).
- Tương tự đã có từ trước: trần `MAX_PER_EVENT`=10.000 lần/chuỗi phụ thuộc cửa sổ (chuỗi hằng tuần từ năm 0 với DTEND năm 2026 cho kết quả khác nhau theo cửa sổ) — không phải lỗi, test đơn điệu bỏ qua ca chạm trần.

## Điều đã kiểm và KHÔNG phải lỗi (để khỏi báo nhầm)
- Hai VEVENT trùng UID, không RECURRENCE-ID, khác DTEND: bản thắng phụ thuộc cửa sổ (khóa bỏ trùng của `expand` là `uid|start`). Đã thu gọn bằng ddmin; hành vi cố ý với lịch hỏng.
- Node giữ header `Host`/`Authorization` đầu tiên khi trùng; Node nhận dòng yêu cầu HTTP/0.9/1.0/2.0; `::1` bị `sourceAllowed` từ chối (thiết kế chỉ IPv4); `\u2028<svg/>` được nhận vì đầu ra được tuần tự hóa lại.

## Giới hạn / chưa làm
- Vòng lặp đồng bộ vô hạn không thể ngắt trong cùng tiến trình: hạn thời gian mỗi ca chỉ đo **sau** khi ca xong (phát hiện treo kiểu "quá chậm", không phải treo vĩnh viễn). Ngưỡng iCal đã nới (3 s/2,5 s/2 s) để không flake khi máy bận; ca chậm nhất thực đo ≈ 1,05 s (lịch ngẫu nhiên 5–6 KB chứa VTIMEZONE xấu + nhiều chuỗi) — còn chậm nhưng bị chặn.
- `tests/la-core/fuzz.test.ts` (có sẵn, không thuộc vùng): ngưỡng cứng 6 s cho `validateActivity` đo 6,8 s khi chạy cùng ~30 file song song; chạy riêng ~2,8 s (có/không có thay đổi của tôi) → nhạy tải, không phải hồi quy. Đề xuất nới ngưỡng hoặc dùng tỉ lệ.
- Máy chủ hook: handler nhận `cwd/transcriptPath/agentId` **không** qua `redact` (chỉ các trường văn bản dùng `shorten`); nếu một agent đưa bí mật vào đường dẫn thì nó có thể vào trạng thái/UI. Không sửa (ngoài vùng/không phải lỗi hợp đồng) — chỉ ghi nhận.
- `isPhysicalLocation`/`isPublicHostname` không phân giải DNS: tên như `10.0.0.1.nip.io` được coi là công khai (đã biết, thiết kế offline).
- WebSocket LA phản chiếu `r.error` của dịch vụ trong khung lỗi (đã xác minh không chứa bí mật nhập vào nhờ `redact`).
- Không dùng fast-check/coverage; chỉ `tests/qa/_pbt`. Không đo phủ (coverage-v8 bị cấm thêm).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. `package.json` — thêm script (chưa có; tôi không sửa file này):
   `"test:fuzz": "node scripts/test-win.mjs tests/qa/fuzz --testTimeout=600000"` (hoặc `vitest run tests/qa/fuzz --testTimeout=600000`). Tổng ~2 phút; nên xếp vào job riêng/đêm chứ không vào `npm test` mặc định.
2. CI: đặt `QA_SEED` cố định (mặc định đã cố định `20261218`); khi muốn quét ngẫu nhiên chạy tay `QA_SEED=$RANDOM npm run test:fuzz` — nếu đỏ, in sẵn hạt + ví dụ co nhỏ để tái hiện với `QA_ONE=1`.
3. Gói chạy cả vitest: các file trong `tests/qa/fuzz` mở cổng 127.0.0.1:0 và có ca đo thời gian (đóng sau ~0,7–2 s); khi chạy chung hàng chục file song song có thể chậm hơn — các hạn đã chừa biên rộng nhưng đừng bỏ vào nhóm chạy song song nặng.
4. `src/core/ical.ts`: nếu sau này thêm FREQ mới/BYxxx mới vào `expandRule`, nhớ cập nhật `periodCost` (chi phí xấp xỉ CPU) và điều kiện `simple`; test "ĐỐI CHIẾU bộ sinh ngây thơ" sẽ đỏ nếu nhảy COUNT sai.
5. Gợi ý (ngoài vùng): ngưỡng 6 s trong `tests/la-core/fuzz.test.ts` (xem trên); cân nhắc `redact` cho `cwd/transcriptPath/agentId` ở `src/main/server.ts`→reducer nếu muốn phòng thủ chiều sâu (cần quyết định sản phẩm).
