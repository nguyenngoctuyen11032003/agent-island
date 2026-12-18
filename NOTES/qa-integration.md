# qa-integration — nối các “YÊU CẦU CHO NGƯỜI TÍCH HỢP” của qa-store / qa-recover / qa-loss (Gói 11)

Nhánh `feat/qa-integration` (người tích hợp phụ). Phần việc của người tích hợp chính (package.json, README, docs/qa-matrix.md, .github/**) KHÔNG đụng ở đây.
Không thêm phụ thuộc npm, không đẩy remote, không mở PR.

## 1. Trang Sức khỏe & thông báo khôi phục (qa-store §YÊU CẦU 1–4)

| Việc | Nơi | Trạng thái |
| --- | --- | --- |
| Đăng ký feature `health` (tiền tố `health:`) | `src/main/features/index.ts` | ✅ |
| `health` vào NAMESPACES preload + kiểu `IslandNsName` (kênh `health:snapshot/preview/export`, sự kiện `health:recovered` đi qua cầu `on("recovered")`) | `src/main/preload.ts`, `src/renderer/global.d.ts` | ✅ |
| Trang Cài đặt “Sức khỏe & chẩn đoán” (id `health`, nhóm Nâng cao, icon `system`, màu bằng token `--ai-danger*` để không tăng baseline màu) | `src/renderer/settings-tabs/health.tsx` + `index.ts` | ✅ |
| `GROUP_OF_PAGE` / `PAGE_ORDER` (sau `advanced`, trước `about`) / `PAGE_KEYWORDS` (vi+en, không dấu) | `src/renderer/settings-model.ts` | ✅ |
| Nhãn i18n vi+en (`health.page`), namespace `health` vào `NAMESPACES` (test rails: 17 → 18 namespace) | `src/renderer/health/i18n.ts`, `src/renderer/i18n.ts`, `tests/rails/i18n.test.ts` | ✅ |
| Thông báo khi dữ liệu khôi phục từ `.bak` hoặc bị mất: MỘT thông báo hệ thống mỗi đợt (gom 1,5 s, khử trùng theo kho+loại, nghỉ 60 s giữa các đợt), chỉ nêu tên dữ liệu thân thiện — không đường dẫn/nội dung; nhiều kho → câu tóm tắt trỏ tới Cài đặt › Nâng cao › Sức khỏe | `src/main/health/recovery-notice.ts` (lõi thuần, tiêm bộ nghe/hẹn giờ) + nối ở đầu `boot()` trong `src/main/index.ts` | ✅ |
| Sự kiện renderer `health:recovered` | đã có sẵn trong `features/health.ts` (phát lại sự cố cũ khi feature đăng ký) | ✅ |

Ghi chú: `onRecovery` của safe-fs được gọi là `subscribe` trong lõi thông báo — tên `listen` làm test quét mạng (`tests/priv/net-scan`) báo nhầm “mở cổng”.

## 2. Khôi phục (qa-recover §YÊU CẦU 1, 2, 3, 4)

| Việc | Trạng thái |
| --- | --- |
| `onFatalFlush` cho `store`, `chatStore`, `hub.perm?.rules` (`main/index.ts`, đầu `boot()`) | ✅ |
| `onGiveUp` của island → thông báo hệ thống “Giao diện bị sập liên tục… thử lại sau 1 phút” (`giveUpNoticeText`, vi/en) | ✅ (cửa sổ Cài đặt trong `app/windows.ts` vẫn dùng mặc định — không bắt buộc) |
| Thông báo Windows (`modules/notifications.ts`): `createHelperSupervisor` (backoff 1→30 s, tối đa 8 lần), trạng thái hiển thị `starting` khi đang chạy lại, `error` + `hostRef.fail` khi bỏ cuộc (như hành vi cũ), sau khi chạy lại gọi `notifResync()` để hộp thư bù toast lỡ; `notifSync` dùng `r.sup` thay `r.proc` để không sinh hai tiến trình lúc chờ backoff | ✅ |
| **Lỗi thật tìm thấy khi nối**: lệnh `resync` trong script PowerShell chỉ được xử lý khi `$known` còn rỗng (lượt đầu) ⇒ bù tin sau ngủ/mở khóa (mục `catchUp` của hộp thư) THỰC TẾ không phát lại gì. Đã sửa: xử lý ở mọi lượt, bỏ qua tin “mới” trùng trong lượt phát lại. Cú pháp script đã kiểm bằng parser PowerShell (0 lỗi); hành vi thật của helper WinRT **chưa** chạy (không đụng Action Center thật của người dùng) | ✅ cú pháp + test tĩnh / ⚠️ chưa chạy thật |
| Âm thanh “đang khôi phục”: `AudioState.recovering` (`core/ent-types.ts`), `reason:"recovering"` thêm vào `UnavailableReason`, `recoveringOf()`, `AudioMixer` làm mờ + khóa thanh trượt/nút tắt tiếng/chọn thiết bị + dòng `role=status` “Đang khôi phục trình âm thanh (lần n/N)…” / “Recovering the audio helper (attempt n/N)…”, `sanitizeAudio` giữ cờ (trước đó bị bỏ rơi), CSS `.ent-am.recovering` | ✅ |
| key-tap / gamepad | ⚠️ KHÔNG nối: `key-tap.ts` đã có backoff riêng (13 test) nhưng không phát trạng thái; gamepad/HUD (`profiles/line-process.ts`) backoff vô hạn không có đầu ra trạng thái. Đổi sang giám sát chung cần sửa vòng đời tiến trình của hai module đó mà không có test hiện hữu chạm helper thật — không “đơn giản”, để gói sau |

## 3. Hộp thư (qa-loss §YÊU CẦU 2, 3, 4)

- ✅ `inbox:dismissDigest`: `INBOX_CHANNELS`, handler `features/inbox.ts` (trả 0 khi hộp thư tắt), kiểu `types/inbox.d.ts`; `InboxTab` gọi `inbox.dismissDigest()` rồi ẩn thẻ ở cả bốn nút của “Bạn đã bỏ lỡ” (đóng, xem tất cả, đã đọc hết, hoãn). Lỗi IPC không chặn thao tác.
- ✅ Họp lỡ lúc máy ngủ → hộp thư: `modules/calendar.ts` gọi `calendarTap.reminder({… at: m.start})` đúng một lần mỗi `key` (`missedTapped`, xóa khi đặt lại) khi `missedOnWake` tìm thấy; lỗi hộp thư không làm hỏng module lịch.
- ⚠️ **Mục 4 (nối `verdict:"show"` vào island): KHÔNG nối, cố ý.** Đã đọc: ở main `show` chỉ (a) ghi vào `ShowWindow` (trần chống bão) và bảng `decisions`, (b) quyết định `remind` cho tin khẩn chưa xử lý; đường DUY NHẤT hộp thư phát hoạt động lên island là `remind` (`modules/inbox.ts`, đã qua trần ≤3 lời/phút). Mọi nguồn hiện có đều ĐÃ có đường lên island riêng: toast Windows qua `modules/notifications` (`ingest` → `ctx.emit`), hook agent qua broker/`store.onChange`, lịch qua chính module lịch. Nối thêm một đường “show → island” sẽ làm **mỗi tin hiện hai lần** (toast Windows, nhắc lịch) và chưa có nguồn API nào (Gmail/Graph) cần nó. Khi có nguồn API không có đường island riêng thì nối `show` ở `modules/inbox.ts` và chạy lại `tests/qa/loss/loss-storm` với arbiter thật. Có test canh: `tests/qa/integ/wiring-inbox.test.ts` đòi chỉ một `mctx.emit(` trong `modules/inbox.ts`.

## 4. Kho dữ liệu (qa-store §1c “cao/nên làm”)

- ✅ `modules/assistant.ts` SECRETS và `modules/schedule.ts` → `src/main/modules/small-stores.ts` (`readSecretsFile/writeSecretsFile`, `readScheduleFile/writeScheduleFile`) qua `writeJsonAtomic/readJsonSafe`. Định dạng không đổi; secrets giữ mode 0600.
  **Quyết định an toàn**: secrets ghi với `backup:false` (không `.bak`). Lý do: `setKey(null)` ghi `{}`; nếu có `.bak` thì khóa cũ (dù đã mã hóa DPAPI) vẫn nằm lại đĩa sau khi người dùng xóa khóa. Hỏng file → `lost` (báo ở Sức khỏe), người dùng nhập lại khóa. Schedules có `.bak` bình thường.
  Nhãn mới trong `dataLabel`: `assistant-secrets`, `schedule`.
- ✅ `permrules/rule-store.ts` phía nạp dùng `readJsonVia` (`.tmp`/`.bak`, cách ly `.corrupt-<ms>` giữ tên cũ, báo sự cố; file chính không tồn tại = rỗng, không hồi sinh từ `.bak`).
- Còn lại ở §1c (mức trung bình/thấp: `la/secrets.ts`, `modules/calendar.ts`/`ent.ts`/`profile.ts`, `phone/*`, `remote/env-store.ts`, `study/store.ts`, cache): ⚠️ chưa chuyển, ngoài phạm vi yêu cầu.
- Lưu ý cho người tích hợp chính: `*.bak` / `*.corrupt*` cạnh dữ liệu là “tệp lạ” trong `DATA_RULES` của trang Quyền riêng tư (`core/priv-data.ts`): không bao giờ xuất, **có bị xóa** khi “Xóa toàn bộ dữ liệu”, nhưng hiển thị loại “other”. Có thể thêm luật gom hiển thị sau.

## 5. Test đã chạy (thật)

Thư mục mới `tests/qa/integ/` (8 file, 42 test + 1 bỏ qua): `recovery-notice` (7), `wiring-health` (5), `notif-supervisor` (5, mock `ps`), `audio-recovering` (6), `calendar-missed-inbox` (2), `wiring-inbox` (4), `small-stores` (9 + 1 bỏ qua POSIX), `wiring-recover` (4).

- Sau từng nhóm: `npm run typecheck` ✅.
- Lượt cuối: `npx vitest run tests/qa/integ tests/qa/store tests/qa/recover tests/rails tests/settings-ui tests/inbox tests/inbox-ui tests/perm-rules tests/audio tests/ent-ui tests/design-gates tests/a11y tests/integrate tests/priv tests/calendar tests/calendar-ui tests/peeks-media tests/release tests/redact` → **177 file đạt (1 bỏ qua), 3016 test đạt (5 bỏ qua), 0 lỗi**, ~41 s. Cổng thiết kế (màu/ký tự/i18n parity) không tăng baseline.
- `npm run build` ✅ (exit 0; cảnh báo chunk >500 kB của `settings` là cũ).
- Lỗi gặp và đã sửa khi làm: (1) cổng màu `static-gates` đỏ vì màu hex trong tab mới → dùng token; (2) test rails đòi đúng 17 namespace → 18; (3) CSS `ent-recovering` thiếu luật; (4) từ khóa `listen` bị quét mạng báo nhầm.

## 6. Chưa làm / giới hạn

- Chưa xem trang Sức khỏe bằng mắt trong Electron thật (container `HealthPage`: làm mới 5 s, đo FPS; không có jsdom) — test chỉ phủ `HealthView` tĩnh, wiring, i18n, cổng CSS. Người dùng nên mở Cài đặt › Nâng cao › Sức khỏe & chẩn đoán một lần.
- Chưa chạy helper thông báo Windows thật sau khi sửa script `resync`, chưa kill `powershell.exe` do app sinh ra để xem chạy lại thật (logic kiểm bằng tiến trình giả + đồng hồ giả).
- Thông báo hệ thống (`Notification`) chưa bấm được vào để mở trang Sức khỏe (chỉ chỉ dẫn bằng chữ).
- key-tap/gamepad: xem §2.
