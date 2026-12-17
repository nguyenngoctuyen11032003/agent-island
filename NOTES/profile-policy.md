# Chính sách hồ sơ và trọng tài M4 (gói policy)

Phạm vi: `src/core/profile-policy.ts`, `src/core/profile-aftercare.ts`, `src/core/arbiter.ts`; test ở `tests/arbiter*.test.ts`, `tests/profiles/policy-*.test.ts`.
Không đụng `profile-types.ts`/`activity.ts`. Tất cả là code thuần.

## API

- `mergePolicy(primary, overlays)`: lớp phủ chỉ siết. display kín dần `full < meeting-tools < hud-optional < timer-only < edge-reveal < hidden`; normal `show < inbox-silent < inbox`; `hidePrivate` OR; `sound` yên lặng hơn; `permission` thành `chip` nếu bên nào đòi chip; `urgent` và `aftercare` lấy từ hồ sơ chính.
- `viewOf(state, profiles)`: dựng `ProfileView`. Hồ sơ thiếu trong danh sách rơi về `POLICY_TABLE` (bảng 8.3) hoặc `NEUTRAL_POLICY`.
- `classify(activity)`: `class` tường minh thắng; thiếu thì suy (alarm, vip-call, vip-message, agent-permission, system-critical, meeting-soon, normal). `isMustSee()`: mức 4 / system-critical / agent-permission.
- `POLICY_TABLE`, `OVERLAY_POLICY_TABLE`: bảng 8.3 dạng dữ liệu. Hồ sơ dựng sẵn nên lấy từ đây.
- `MEETING_TOOL_MODULES` (calls, calendar, controls) và `TIMER_MODULES` (pomodoro, timer): module được hiện khi display là `meeting-tools` / `timer-only` dù tin thường bị chặn.
- `arbitrate(input)`:
  - Không `profile` và không `overrides`: chạy đúng thuật toán cũ, kết quả `toStrictEqual` bản cũ (không có trường M4).
  - Có `profile` hoặc `overrides`: trả `ArbiterResultM4` = `ArbiterResult` + `hidden`, `explanations`, `chips`, `redact`, `brief`, `urgentFlag?`. Chỉ có `overrides` thì dùng hồ sơ bình thường.
  - `arbitrateM4()` luôn trả kết quả M4. Kiểu `ArbiterInputM4`, `ArbiterInputLegacy`, `ArbiterResultM4`, `ActivityExplanationM4` (thêm `redact`, `brief`) khai báo trong `arbiter.ts`.
- `explain(result, key, moduleId?)`, `explanationI18n(e)` → `{ key: "arbiter.explain.<reason>" | "arbiter.explain.shown", params: { profile, inbox } }`. `text` là câu tiếng Việt mặc định để gỡ lỗi.
- `buildAftercare(ended, {total, important}, opts?)`, `cardTitleKey(card)` → `profile.aftercare.<kind>.title`.

## Quy tắc quyết định (M4)

Thứ tự lọc: hết hạn → DND (như cũ) → mức 0 khi chưa bung thủ công (`low-priority`) → deny → chính sách hồ sơ.

- agent-permission: `permission === "chip"` thì chip (không tự bung), ngược lại hiện đầy đủ và tự bung. Không bao giờ ẩn; `allow` không nới chip; `deny` không áp dụng.
- Việc khẩn khác (vip-call, vip-message, alarm, system-critical, meeting-soon) theo `policy.urgent`: `show`/`per-settings` hiện; `name-only` hiện kèm `redact`; `brief` hiện kèm `brief` (chỉ "notice" trong `noticeMs`); `chip`/`sound-chip` chip; `flag-only` gộp thành hoạt động tổng hợp `moduleId "profile"`, `key "urgent-flag"` (không nội dung, `data.i18n = "profile.urgentFlag"`) và `urgentFlag = {count, keys}`; `alarm-only` chỉ alarm hiện, còn lại vào hộp thư.
- Việc không được bỏ rơi (mức 4, system-critical) mà policy sẽ ẩn thì hạ xuống chip (riêng `flag-only` thì thành cờ khẩn). `deny` không chôn các việc này.
- `allow` biến quyết định "ẩn" thành "hiện đầy đủ" (kèm `redact` nếu `hidePrivate`); không nới chip/brief. `deny` thắng `allow`, lý do `override-deny`, vào hộp thư.
- Tin thường: hiện khi display `full` và normal `show`, hoặc là module công cụ của display (`meeting-tools`, `timer-only`); ngược lại ẩn với lý do `profile-inbox` / `profile-inbox-silent` / `profile-hidden`, đều `toInbox = true`. `dnd` và `low-priority` có `toInbox = false` (như cũ, không vào hộp thư).
- `manual` không vượt chính sách hồ sơ (bung thủ công khi đang trình chiếu vẫn không lộ tin thường).
- Mode: chip và cờ khẩn không bao giờ "notice"; `brief` notice trong `noticeMs`; còn lại như cũ (mức 4 giữ notice).
- Thứ tự ổn định: mức giảm dần, `createdAt` giảm dần, rồi `moduleId`, `key`. Đường cũ giữ nguyên tie-break theo thứ tự đầu vào.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/app/snapshot.ts`: truyền `profile: viewOf(state, profiles)` (và `overrides` từ cài đặt) vào `arbitrate()`. Kết quả M4 có `hidden`: các mục `toInbox === true` cần được ghi vào hộp thư (hoặc đếm "im lặng" cho `profile-inbox-silent`); `hidden.filter(h => h.toInbox).length` là `ProfileSnapshot.hiddenCount`.
2. Renderer cần xử lý `chips` (vẽ chip nhỏ, không bung), `redact` (che tên người/tiêu đề), `brief`, và hoạt động tổng hợp `urgent-flag` (hiện "có việc khẩn" bằng khóa i18n `profile.urgentFlag`). Khóa i18n cần thêm: `arbiter.explain.*` (profile-hidden, profile-inbox-silent, profile-inbox, profile-chip-only, private-content, dnd, override-deny, low-priority, shown; tham số `profile`, `inbox`) và `profile.aftercare.<kind>.title`.
3. `nextWake()` giữ nguyên nên không đánh thức đúng lúc hết `brief` của hoạt động mức khác 2. Nếu cần chính xác, host nên đặt thêm timer tại `createdAt + noticeMs` của hoạt động có trong `result.brief`.
4. `buildAftercare` không biết giờ máy: với kind `morning` (Ngủ), host truyền `{ morning: true }` khi đã sang buổi sáng; `inboxStats` lấy từ hộp thư trong `[from, to]`. Hồ sơ riêng: truyền `{ policy }` để lấy `aftercare` đã vá.
5. Hồ sơ dựng sẵn (gói định nghĩa hồ sơ) nên dùng `POLICY_TABLE`/`OVERLAY_POLICY_TABLE` làm giá trị mặc định để test bảng 8.3 khớp.
6. Danh sách module công cụ (`MEETING_TOOL_MODULES`, `TIMER_MODULES`) là giả định theo tên module hiện có (calls, calendar, controls, pomodoro); đổi tên module thì cập nhật hằng.
7. `person` và `app` của Activity cần được module điền (tên đã fold, exe chữ thường) thì ghi đè theo người/ứng dụng mới có tác dụng; ghi đè theo nguồn dùng `moduleId` nên hoạt động ngay.
