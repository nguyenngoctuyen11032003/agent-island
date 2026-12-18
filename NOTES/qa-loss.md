# qa-loss — Prompt 15.2 "mất tin = 0" (M11)

Nhánh `feat/qa-loss`. Vùng: `tests/qa/loss/**` + sửa lỗi THẬT trong `src/main/inbox/**` (đã sửa ở `service.ts`, `source.ts`, `sources/agent.ts`, `sources/calendar.ts`). Không thêm phụ thuộc; thuộc tính dùng `tests/qa/_pbt`.

## Đã làm

| Tệp | Nội dung |
| --- | --- |
| `tests/qa/loss/stream.ts` | Bộ sinh luồng sự kiện có hạt giống: 6 nguồn (toast Zalo/Telegram/Gmail, hook agent, iCal, plugin), kênh toast/api/imap/hook/ical/plugin, trải 6 giờ, trộn HOÀN TOÀN, bản sao đường khác, "cặp sinh đôi", nhạy cảm, phát lại, giao muộn, hỏng. `idOf()` tính lại id độc lập với store. |
| `tests/qa/loss/loss-child.ts` + `loss-kill.test.ts` | Gạch 1. Tiến trình con thật (esbuild → node) đóng vai MỘT NGUỒN đọc luồng theo con trỏ lưu CÙNG giao dịch với tin, khởi động lại thì lùi 0–400 sự kiện. Cha SIGKILL ngẫu nhiên 10 lần trên cùng thư mục, rồi kiểm. |
| `tests/qa/loss/svc-harness.ts` | Khung dịch vụ đầy đủ (kho + nguồn toast/agent/lịch thật + service) với đồng hồ giả, Action Center giả (`resync` phát lại), helper chết/sống. |
| `tests/qa/loss/loss-sleep.test.ts` | Gạch 2 (7 test): ngủ 8 giờ, catch-up, "Bạn đã bỏ lỡ". |
| `tests/qa/loss/loss-health.test.ts` | Gạch 3 (13 test): Source Health, thời gian đo thật. |
| `tests/qa/loss/loss-storm.test.ts` | Gạch 4 (8 test): bão 500 tin/phút. |
| `tests/qa/loss/loss-store-fault.test.ts` | Mở rộng: kho lỗi ghi tạm thời không được làm rơi tin (4 test). |
| `tests/qa/loss/loss-pbt.test.ts` | Thuộc tính arbiter/hộp thư/chống bão (11 test, `_pbt`). |

Chạy: `D=$(pwd -W | sed 's#^d:#D:#'); cd "$D" && npx vitest run tests/qa/loss --testTimeout=600000` (khuyến nghị qua `npm run test:win -- tests/qa/loss` khi `scripts/test-win.mjs` của qa-ci đã gộp). Biến môi trường: `QA_SEED` (mặc định cố định 20261218 trong từng test), `QA_RUNS` (số ca thuộc tính, mặc định 80), `QA_LOSS_EVENTS` (10000), `QA_LOSS_KILLS` (10).

## Đã chạy thật (✅) — số liệu

Tổng `tests/qa/loss`: **44 test xanh**, ~24 s đồng hồ tường trên máy dev (Windows 11, Node 24.19, SQLite 3.53.3); `tests/inbox/**` + `tests/arbiter-property.test.ts` (365 test xanh, 2 skip có sẵn; chạy riêng, không cùng worker nặng khác); `npm run typecheck` xanh. Thử thêm `QA_SEED=1` và `QA_SEED=777` với `QA_RUNS=300`: xanh.

### Gạch 1 — 10.000 sự kiện trộn/trùng/trễ + kill (✅)
Luồng (seed 20261218): **10.000 sự kiện** = first 5.475 + copy-đường-khác 904 + twin 397 + dup 2.617 + giao-muộn 479 + hỏng 128 → **5.872 tin logic**.
- **10 lần SIGKILL** (+1 vòng chạy cuối xong, tổng **11 tiến trình con**), 8 lần kill rơi giữa vòng ghi quyết định (TXN B), 119 lô đã ack, 11.871 sự kiện đã ack (gồm phát lại do lề lùi).
- Kết quả: **5.872 item = 5.872 tin logic**; mọi sự kiện hợp lệ có mặt đúng một lần (kiểm bằng id tính độc lập, `id ∪ alias` không giao nhau, mỗi nhãn đúng một item, không item nuốt hai nhãn); 128 tin hỏng không thành item; chữ ký trạng thái = kho tham chiếu RAM nhập luồng đúng một lần không kill; ~2.110–2.126 item còn `pending` trước reconcile → `svc.start()` quyết định lại hết; `verifyInvariants()` rỗng; `integrity_check = ok`; con trỏ nguồn = 9999; `received` trong DB nằm giữa số đã ack và số đã ack + 160×số kill. Thời gian: **15–16 s**.
- Khác `store-process.test.ts` (3.000 sự kiện, cha phát lại toàn bộ sau kill): ở đây chính tiến trình con tiếp tục theo con trỏ (đúng cách nguồn thật khôi phục), 3,3× quy mô, kill lặp trên cùng thư mục.

### Gạch 2 — ngủ 8 giờ (✅)
Đồng hồ giả nhảy +8 h không tick nào; 120 toast nằm trong Action Center + 3 nhắc lịch bỏ lỡ; dậy → `catchUpAll("resume")`, mở khóa → `catchUpAll("unlock")`, `network-back`: **124 item, mỗi tin một lần**, 240+ lần `replayed`, 0 bản nhân đôi. "Bạn đã bỏ lỡ": 120/120 tin bị giữ (12 nhóm) — kể cả khi **khóa máy rồi ngủ ngay (không có tick nào thấy yên lặng)** và khi có **800 tin** bị giữ. Tin đã xử lý/đã đọc không vào bản tóm tắt. Sau dậy ≤ 3 lời nhắc/phút (trước sửa: 60 lời cùng lúc).

### Gạch 3 — Source Health (✅, có đo)
"Thời gian quy định" Prompt không nêu số; chốt (H1–H5 ở đầu `loss-health.test.ts`) và đo:
| Kiểu lỗi | Trạng thái | Báo trong dịch vụ | `inbox:changed` |
| --- | --- | --- | --- |
| hết token (`token-expired`) | needs-auth, không lịch thử lại | 10 ms thật (0 ms đồng hồ giả) | ngay (1 lần khi đổi + 1 lần khi hồi phục) |
| mất mạng (`offline`) | degraded + nextRetryAt ≤ gốc | 2,5 ms | ngay |
| giới hạn tốc độ (`rate-limited`) | degraded, tôn trọng Retry-After | 0,3 ms | ngay |
| quyền bị thu hồi | needs-auth + liên kết `ms-settings:privacy-notifications` | 0,5 ms | ngay |
| Windows tắt thông báo app | degraded + `ms-settings:notifications` | 0,4 ms | ngay |
| helper chết | degraded → failing từ lần 3 | 0,4 ms | ngay |
- Tự kiểm toast thử phát hiện "tắt thông báo" sau **3.000 ms** đồng hồ giả (trần Prompt 3 s; không kết luận sớm hơn 2,99 s).
- `no-data-24h`: báo **23 s** sau mốc 24 giờ với nhịp tick lệch 23 s (tối đa 60 s theo thiết kế).
- Lỗi lặp 50 lần: vẫn degraded (không leo failing), `inbox:changed` không báo lại; backoff tăng đúng min(trần 300 s, 2 s·2ⁿ⁻¹), đạt trần ở lần 50.
- Nguồn hỏng không làm mất tin đã nhận; I1 đúng.
- Giới hạn: đo thời gian "từ lúc nguồn báo" tới "dịch vụ/giao diện biết", KHÔNG đo thời gian nguồn thật PHÁT HIỆN lỗi (nguồn API thật chưa có trong repo: Gmail/Graph là việc gói sau; ở đây là nguồn giả theo đúng hợp đồng `Source`).

### Gạch 4 — bão 500 tin/phút (✅)
- 500 tin/59 s của MỘT nhóm Zalo (+50 bản phát lại): **3 lần kích hoạt island** (= trần 3/cuộc/phút), **497 gom** (`inbox-only` + `conversation-cooldown` + `grouped`), **500/500 tin trong kho**, 50 replay không thành tin, `onChanged` 554 lần, 0,7–2 s thật.
- Bão 5 phút (2.500 tin): 15 lần kích hoạt, tối đa **3 trong MỌI cửa sổ trượt 60 s**.
- Hai nhóm bão song song: tổng ≤ trần nguồn 6/phút. Bão lúc DND/họp: 0 lần bung, hết họp có tóm tắt đủ 500. Phát lại sau 1 giờ: không nhân đôi, không bung lại.
- Kho ĐĨA đã có 5.873 tin: bão 500 tin xử lý p50 **7,1 ms** / p95 **9,7 ms** / max 19 ms mỗi tin trên luồng chính (≈ 6% một lõi trong phút bão; phần lớn là `store.counts()` mỗi lần `changed()` — xem Giới hạn).
- Sau bão tin khẩn: 6 nhóm × 80 tin → 40 phút chỉ bắn **7** lời nhắc (không phải 480), tối đa 3/phút, cả 6 nhóm đều được nhắc.

### Thuộc tính `_pbt` (✅)
80 ca mỗi thuộc tính (QA_RUNS), seed cố định. **Trọng tài**: bảo toàn (hiện ⊕ ẩn = còn sống, không trùng), mức 4 luôn tới kể cả DND, ổn định khi đảo thứ tự, bão 1 module (không mất). **Hộp thư (kho)**: không mất/không trùng, đảo thứ tự cho cùng chữ ký, lũy đẳng (chỉ `replayed` tăng đúng số sự kiện), lô ⇔ từng tin + I1–I3 sau quyết định ngẫu nhiên. **Quyết định/chống bão**: luôn có quyết định ≥ 1 lý do và tái hiện được, trần cuộc trò chuyện/nguồn ở mọi cửa sổ 60 s, DND chặn mức < 4.
Kiểm đột biến: đặt `MERGE_WINDOW_MS = 0`, cắt hàng đợi trọng tài ở 5, nới trần cuộc trò chuyện 3→5: các thuộc tính tương ứng ĐỎ (kèm `QA_SEED` + ví dụ đã co nhỏ); đã trả mã về như cũ.

## Lỗi THẬT tìm thấy và đã sửa (mỗi lỗi có test đỏ trước, xanh sau)
Tất cả trong `src/main/inbox/**`.
1. **"Bạn đã bỏ lỡ" rỗng sau khi khóa máy rồi ngủ ngay** (`service.ts`, `observeQuiet`): mốc bắt đầu yên lặng lấy lúc thấy yên lặng lần đầu; nếu chưa có tick nào thấy (khóa + ngủ < 1 phút, lúc đóng nắp laptop) mốc = lúc dậy → mọi tin của đêm (receivedAt trước mốc) bị loại: **0/120**. Sửa: khoảng im lặng của bộ quan sát > 3 phút (máy ngủ/treo) thì lấy mốc = lần quan sát không-yên-lặng cuối. Test: `loss-sleep` "khóa máy và ngủ NGAY".
2. **Tóm tắt cắt ở 500 tin** (`service.ts`, `digest`): truy vấn một trang 500 → 800 tin bị giữ chỉ hiện 500. Sửa: phân trang. Test "800 tin bị giữ qua đêm".
3. **Dội lời nhắc lại**: sau bão tin khẩn / sau ngủ, mọi tin mức ≥ 3 cùng quá hạn nhắc 15 phút → mỗi tin một hoạt động `remind|<id>` lên island (đo được **60 lời cùng lúc**; bão 500 tin khẩn sẽ là ~500). Sửa: ≤ 3 lời/phút trượt (`MAX_REMINDS_PER_MIN`), mỗi cuộc trò chuyện một lời (tin còn lại của cuộc đó tính là đã nhắc), cao ưu tiên trước; phần chưa tới lượt giữ nguyên hạn nhắc nhịp sau.
4. **Source Health không báo giao diện khi đổi**: `healthEvent` không phát `inbox:changed` nên người dùng chỉ biết ở vòng hỏi 60 s (và chỉ khi tab hộp thư đang hiện). Sửa: phát khi trạng thái/lý do ĐỔI (không phát lại khi lỗi lặp y hệt).
5. **Retry-After bị bỏ qua**: `reportHealth({nextRetryAt})` của nguồn bị loại → nhà cung cấp bảo chờ 10 phút, dịch vụ thử lại sau ≤ 2 s. Sửa: truyền thành `retryAfterMs` (vẫn do `backoff.honorRetryAfter` quyết).
6. **Rơi tin khi KHO ghi lỗi tạm thời** (đĩa đầy, SQLITE_BUSY do sao lưu…): `emit` nuốt lỗi, trả `rejected`, nguồn bỏ qua ack; không đổi Source Health; không có lần thử lại nào ngoài lúc dậy/khởi động → **hook agent (xin quyền, chờ, xong) và nhắc lịch mất vĩnh viễn**, toast chỉ lấy lại khi lần catch-up kế. Sửa: `EmitAck.transient`; nguồn agent/lịch tự giữ và gửi lại; dịch vụ báo `unknown` ("Không ghi được vào hộp thư, đang thử lại"), nhịp tick gọi `catchUp` cho nguồn đó tới khi ghi được.
7. **Hàng đợi trước khi nguồn start giới hạn 200, bỏ âm thầm** (agent/lịch): 600 sự kiện dồn lại còn 200. Sửa: trần 5.000.
8. **Quyết định lại sau sập (`reconcile`) bỏ qua trần chống bão**: 300 tin `pending` cùng nhóm → 300 "show" (không ghi vào `ShowWindow`). Sửa: ghi vào `ShowWindow` như đường nhập thường. Test "sau SẬP…".

## Phát hiện chưa sửa / giới hạn (trung thực)
- **`verdict: "show"` chưa được nối vào island ở tầng main**: không nơi nào trong `src/main` đổi quyết định `show` thành hoạt động trên arbiter (chỉ `remind` phát `mctx.emit`; toast lên island đi đường module `notifications` riêng). Vì vậy "kích hoạt island" trong gạch 4 = quyết định `show` đã ghi (đếm từ bảng `decisions`) + số lời nhắc bắn thật. Khi người tích hợp nối `show` vào island, phải đếm lại bằng arbiter thật.
- **"Lịch bị lỡ" khi ngủ chưa vào hộp thư**: `modules/calendar.ts` tính `missedOnWake` nhưng chỉ đưa vào tab Lịch (`missedList`); `calendarTap.reminder` chỉ gọi cho nhắc ĐANG hiệu lực (còn trong `REMIND_GRACE_MS`). Cuộc họp trôi qua hoàn toàn lúc ngủ không thành tin hộp thư. Phía hộp thư đã sẵn (nhắc lịch `at` trong quá khứ vào kho, bị giữ, vào tóm tắt — có test), thiếu nối ở phía module lịch (ngoài vùng).
- **Đóng thẻ "Bạn đã bỏ lỡ" không ghi nhớ**: renderer `dropDigest` chỉ ẩn cục bộ; lần hỏi `inbox:digest` kế (60 s hoặc mỗi `inbox:changed`) trả lại cùng thẻ. Đã thêm `svc.dismissDigest()` (đánh dấu đã trình bày, không đổi trạng thái tin) + test; chưa nối IPC (file chung).
- **Chi phí `changed()`**: mỗi tin nhập gọi `store.counts()` (6,4 ms ở 10.000 tin) và phát `inbox:changed`; trong bão 500 tin/phút ≈ 6% một lõi. Chưa gộp (đổi hành vi đồng bộ mà test hiện có dựa vào); đề xuất gộp ≤ 1 lần/100 ms ở lần sau.
- Kiểm `tests/inbox/store-bench.test.ts` (ngưỡng 50 ms) từng đỏ một lần khi chạy cùng lúc với nhiều worker nặng (kill 10.000, bão); chạy riêng: p50 12,9 ms (p95 58,5 ms khi chạy chung với `tests/hardening` + kill 10.000) — nhiễu tải, không phải lỗi; không sửa file này.
- Nguồn API thật (Gmail/Graph) chưa có trong repo nên gạch 3 dùng nguồn giả theo hợp đồng; thời gian phát hiện lỗi của nguồn thật phải đo khi các nguồn đó có mặt.
- Test kill chạm đĩa + tiến trình thật: thời gian 15–16 s máy dev; `HAN_TEST` 600 s (900 s khi `CI`). Số vòng/giữa-quyết-định thay đổi nhẹ giữa các lần chạy (thời điểm kill ngẫu nhiên thật), kết quả đúng/sai thì xác định.

## API / lệnh xuất ra
- `createInboxService(...)` mới: `dismissDigest(): number`; hằng `MAX_REMINDS_PER_MIN` (3) export từ `src/main/inbox/service.ts`.
- `EmitAck.transient?: boolean` (`src/main/inbox/source.ts`): nguồn không đọc lại được PHẢI giữ tin và gửi lại ở `catchUp`.
- Test: `tests/qa/loss/*` như bảng trên.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **package.json** (script tùy chọn): `"test:loss": "node scripts/test-win.mjs tests/qa/loss"`. Nếu CI tách bước nặng: `loss-kill.test.ts` (~16 s) và `loss-storm.test.ts` (~23 s, có kho đĩa) là hai file chậm nhất.
2. **Nối `dismissDigest`** (file chung): `src/core/inbox-ipc.ts` thêm `"dismissDigest"` vào `INBOX_CHANNELS` (cập nhật test hợp đồng kênh nếu có), `src/main/features/inbox.ts`: `ctx.handle("inbox:dismissDigest", () => svc()?.dismissDigest() ?? 0);`, preload whitelist, và `MissedCard` `onDismiss`/`onReadAll`/`onSnooze` gọi `inbox.dismissDigest()` rồi `dropDigest()`.
3. **Nối "lịch bị lỡ" vào hộp thư** (`src/main/modules/calendar.ts`, ngoài vùng): khi `missedOnWake` trả cuộc họp lỡ, gọi `calendarTap.reminder?.({ key, title, start, end, allDay:false, location, joinable, at: <lúc nhắc đáng ra> })` một lần mỗi `key` — hộp thư đã xử lý đúng (idempotent theo `remind|<key>`, giữ khi yên lặng, vào "Bạn đã bỏ lỡ").
4. **Nối `show` vào island** (khi làm): mọi nơi biến `verdict:"show"` thành hoạt động nên đi qua cùng trần chống bão đã có ở `service` (đã đảm bảo ≤ 3/cuộc/phút); nếu thêm đường khác (vd toast → arbiter trực tiếp) phải tự áp trần, và chạy lại gạch 4 với arbiter thật.
5. Hợp nhất giữ nguyên `EmitAck.transient` khi sau này thêm nguồn API (Gmail/Graph): nguồn nhận `transient:true` phải giữ tin và gửi lại ở `catchUp`, không được xóa/đẩy con trỏ tới lô đó.
