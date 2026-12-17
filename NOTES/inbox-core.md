# Lõi thuần của hộp thư (M2-core)

Ngày: 2026-12-17. Phạm vi: `src/core/inbox-{normalize,decide,remind,digest,health}.ts`, `tests/inbox/core-*.test.ts`, `tests/inbox/helpers/source-contract.ts`. Không sửa file chung, không thêm thư viện. Mọi module thuần: không import electron, không đọc đồng hồ (nhận `now`/`at`), không ngẫu nhiên (PRNG tiêm vào).

## Quyết định

| # | Quyết định | Lý do |
| --- | --- | --- |
| C1 | SHA-256 viết tay (`sha256Hex`) thay `node:crypto` | `tsconfig.renderer.json` biên dịch cả `src/core`; thử `import "node:crypto"` trong core thì `tsc -p tsconfig.renderer.json` lỗi TS2307 (đã chạy). Test so khớp với `node:crypto` trên 58 chuỗi. |
| C2 | Id không có externalId: `sha256("v1|"+sourceId+"|"+senderKey+"|"+textKey+"|"+giây)`, `textKey` = băm CÓ KHÓA của chữ đầy đủ | Thiết kế 6.2 dùng `text_norm` bản rõ; id nằm bản rõ trong DB nên tin ngắn/OTP dò từ điển được. Lệch thiết kế có chủ ý. |
| C3 | Băm có khóa tiêm qua `keyedHash(purpose, data)`; mặc định `UNKEYED_HASH` chỉ cho test/RAM | Core không giữ DEK. |
| C4 | `textNorm` bỏ tiêu đề nếu trùng tên người gửi/tên cuộc trò chuyện | Toast Zalo/Teams đặt tên người ở tiêu đề, API thì không; nếu không bỏ, hai đường không bao giờ cùng `textNorm`. |
| C5 | Phân loại nhạy cảm: otp > credential > bank > health > user-marked; chữ mà `redact()` đổi được ⇒ `credential` (ẩn hẳn, không che một phần) | Ưu tiên an toàn. Tên ngân hàng/ví một mình KHÔNG đủ, phải kèm số tiền/giao dịch. |
| C6 | Tin nhạy cảm: title/preview/tên/handle/`sender.norm`/tên cuộc trò chuyện rỗng; `textNorm="[sensitive]"+nguồn`; mã OTP chỉ trả riêng ở `result.secret` | Mục 4.4, 6.8; property test quét JSON item không thấy mã/tên. |
| C7 | `sameMessage`: khác `route`, cùng nguồn logic, cùng `sender.key`, `textNorm` (48 ký tự) bằng nhau, |Δt| ≤ 90 s, cả hai không nhạy cảm. `findMergeTarget` chọn item sớm nhất (hòa: id nhỏ) | Mục 6.3; chống bắc cầu; không phụ thuộc thứ tự. |
| C8 | `mergeInto`: kênh hạng cao thắng; hòa ⇒ có externalId; hòa ⇒ id nhỏ. Giữ id, state, remind | Giao hoán (P4 phần nội dung); không hồi sinh, không nhắc hai lần (P8). Cần `contentId` để hòa hạng giao hoán. |
| C9 | `decide`: điểm theo loại + tín hiệu → mức (<20,<35,<60,<85); verdict: luật user > mute > hoãn > đã đọc ở nguồn > luật builtin/learned > mặc định (mức ≥ 2 ⇒ show); show mới xét ngữ cảnh (⇒ hold) rồi chống bão (⇒ inbox-only + `grouped`) | Mức 4 vượt mọi ngữ cảnh; VIP vượt DND/họp/tập trung/hồ sơ/toàn màn hình, không vượt khóa máy/chia sẻ màn hình. Trần mặc định 3 show/phút/cuộc trò chuyện, 6/phút/nguồn (mức 4 không bị trần nguồn). |
| C10 | Luật: cùng trường thì nguồn gốc cao hơn thắng; boost chỉ lấy từ nguồn gốc cao nhất có boost; luật không điều kiện không bao giờ khớp | user > builtin > learned (Prompt 20.2). |
| C11 | Nhắc lại chỉ dùng `{count, nextAt}`: `nextAt − now > khoảng` ⇒ đồng hồ đã lùi ⇒ dời; nhảy tiến ⇒ nhắc 1 lần rồi tính từ bây giờ | Không cần thêm cột. |
| C12 | Health: bảng `FAILURE_TABLE`; `helper-died/sync-stalled/unknown` lên `failing` từ lỗi thứ 3; `offline` mãi `degraded`; `token-expired/bad-config/unsupported-os` không tự thử lại | Prompt 6.3 #5. |

## Bằng chứng (đã chạy thật, 2026-12-17)

- ✅ `npx vitest run tests/inbox`: 6 file, 125 test xanh. Property dùng mulberry32 với seed cố định, in `seed=` trong thông báo lỗi.
- ✅ `npm run typecheck`: sạch. ✅ `npx vitest run` toàn bộ: 131 file, 1935 test qua, 3 skipped (có sẵn từ trước).
- TDD: normalize, remind, digest, health, phần siết tên ngân hàng: thấy đỏ (thiếu module / 2 test đỏ) trước khi viết mã. decide và hợp đồng nguồn: test viết trước mã nhưng không chạy bước đỏ riêng.
- Phủ: P7 (sameMessage/findMergeTarget, 90/91 s, cùng đường, khác người, nhạy cảm, toast cắt "…", bắc cầu A–B–C), P8 thuần (mergeInto), P9 (400 seed: ≥1 lý do hợp lệ, chạy lại từ ctx JSON cho cùng Decision, explain không chứa nội dung), P10 phần decide + digest (hold đúng một lần qua nhiều đợt), P11 (500 tin/phút: show ≤ trần, đủ 500 quyết định), P12 phần phân loại (vi+en, 200 seed), P19 (5 kiểu hỏng, backoff, no-data-24h, I1–I3), P20 (`runSourceContract` + 7 nguồn sai bị bắt).

## Giới hạn

- Phân loại theo từ khóa/regex: có dương tính giả (vd chat có chữ "password", số 13–19 chữ số tình cờ qua Luhn ~10%) và âm tính giả (OTP dạng chữ, ngôn ngữ khác vi/en). Chưa đo trên dữ liệu thật.
- `textNorm` so tiền tố 48 ký tự: toast bị cắt trước 48 ký tự sẽ không gộp với bản API (hai item). Gộp nhầm có thể xảy ra nếu hai tin khác nhau chỉ sau ký tự 48 (thiết kế rủi ro 8).
- Tiêu đề email (subject) qua toast Outlook vs API có thể khác bố cục ⇒ không gộp được; chỉ bỏ tiêu đề khi trùng tên người gửi/cuộc trò chuyện.
- `contractChecks.healthIsPure` chỉ kiểm đồng bộ + thời gian + không phát sự kiện, không chặn I/O thật. `backoffAndStop` dùng đồng hồ giả của vitest; nguồn dùng tiến trình con/ timer ngoài `setTimeout/setInterval` cần harness riêng.
- Không có P1–P6, P13–P18 (thuộc store/crypto/DB, ngoài vùng này).

## Thiếu trong hợp đồng kiểu (không sửa, ghi lại)

1. `DecisionContext` thiếu đầu vào của quyết định (hồ sơ yên lặng, số tin cùng người 2 phút, mute, trạng thái nguồn, mức tương tác). Dùng `DecideContext extends DecisionContext`; PHẢI lưu nguyên đối tượng này vào `decisions.ctx` để P9 chạy lại được.
2. `RawInboxItem` không có cờ "agent xin quyền" / giờ bắt đầu sự kiện: suy từ `kind` (`agent`, `invite/reminder`) + `hintPriority ≥ 3`.
3. `ReasonCode` không có mã chung cho luật builtin/learned: dùng `"user-rule"` + `params.origin`. Không có mã cho "đã đọc ở nguồn": dùng `default-inbox-only`.
4. Mã từ chối (`rejected:<code>`) chưa có kiểu chung: `RejectCode` ở `inbox-normalize.ts` (`bad-source|bad-time|bad-kind|bad-channel|empty`).
5. `InboxItem` không có trường cho bản đã cấp nội dung sau gộp: `MergeTarget.contentId` (cần lưu hoặc chấp nhận hòa hạng không giao hoán).
6. `BackoffPolicy` nằm ở `src/main/inbox/source.ts`; core dùng kiểu cấu trúc `BackoffLike` để không import main. Nên chuyển `BackoffPolicy` sang core.
7. `InboxDigest.groups[].key` lộ `senderKey` (băm có khóa) ra renderer; vô hại nhưng có thể băm thêm nếu muốn.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Băm có khóa**: gọi `normalize(raw, { now, keyedHash })` với `keyedHash = (p, d) => HMAC-SHA256(p === "sender" ? K_sender : K_dedupe, d)` (mục 9.2). Không dùng `UNKEYED_HASH` khi lưu bền. Không lưu `sender.norm` (bản rõ) vào DB; chỉ `sender.key`.
2. **OTP**: `result.secret.code` chỉ vào `Map` RAM (như `Entry.code`), không log, không DB. `item.sensitiveUntil` dùng cho xóa payload.
3. **Cài đặt**: truyền `settings.sensitiveKeywords` vào `normalize` (`sensitiveKeywords`), danh sách app ngân hàng người dùng đánh dấu vào `sensitiveApps`; `vipNames/keywords` vào `DecideRules`; `remindMinutes` qua `policyFrom()`.
4. **Gộp**: store tìm ứng viên theo `dedupe_key` ±90 s rồi gọi `findMergeTarget` (đã gồm luật khác đường/nhạy cảm); gộp bằng `mergeInto`, ghi alias.
5. **Quyết định**: dựng `DecideContext` (DND + `dndOwners`, `quietProfile`, `locked`, `screenShare`, `fullscreen`, `storm` từ `ShowWindow.counts()`, `recentFromSender2m`, `mutes` còn hiệu lực, `sourceStatus`, `engagement`); gọi `ShowWindow.record()` CHỈ khi verdict = show; lưu `Decision` nguyên vẹn (kể cả `ctx`) vào bảng `decisions`. `explain(id, decisions)` cho IPC `inbox:explain`.
6. **Nhắc lại**: `initRemind` khi nhập, `remindStep(item, Date.now(), policy)` mỗi phút (scheduler) và sau resume; ghi `{count, nextAt}` cùng giao dịch.
7. **Tóm tắt**: khi hồ sơ yên lặng kết thúc, `buildDigest(items, { since, until, already })`; tăng `released` theo từng id trả về, thêm id vào `already`.
8. **Sức khỏe**: `reduceHealth` cho mọi `reportHealth`/thành công/có tin; gửi `{type:"tick"}` mỗi giờ để bắt `no-data-24h`; `bumpCounter` trong CÙNG giao dịch DB; `verifyCounters` khi mở app; `toHealthView(h, label)` cho IPC `inbox:health`.
9. **Nguồn mới**: mỗi nguồn thêm một dòng `runSourceContract("<tên>", factory)` trong test của nó (`tests/inbox/helpers/source-contract.ts`).
