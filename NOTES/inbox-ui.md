# Hộp thư — giao diện (vùng M2-ui)

Gói 2, Prompt mục 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 11. Hợp đồng `src/core/inbox-ipc.ts`, `src/core/inbox-types.ts` giữ nguyên, không sửa.

## Trạng thái kiểm chứng

| Hạng mục | Trạng thái |
| --- | --- |
| Logic thuần (lọc, nhóm, ảo hóa, phím tắt, sức khỏe nguồn, huy hiệu, i18n): 45 test `tests/inbox-ui/**` | ✅ đã chạy |
| Dựng HTML bằng `react-dom/server` (hàng tin nhạy cảm không lộ nội dung, 99+, dòng "Gmail: chưa đồng bộ được 40 phút, đăng nhập lại") | ✅ đã chạy |
| `npm run typecheck`, `npx vitest run` toàn bộ, `npm run build` | ✅ đã chạy (xem báo cáo cuối) |
| Giao diện trong island thật (bố cục, màu, cuộn 10.000 tin, J/K, Narrator, tương phản cao) | ⚠️ chưa nhìn bằng mắt: tab chưa được đăng ký và main chưa có kênh `inbox:*` |
| Tương tác (click, phím, popover, xác nhận 2 bước) | ⚠️ chưa chạy: repo không có jsdom/testing-library; logic tách ra hàm thuần đã test |

## File

```
src/renderer/InboxTab.tsx            component gốc của tab (+ re-export InboxBadge)
src/renderer/inbox/model.ts          lọc, nhóm theo conversationId, hàng phẳng, hành động chính, nhãn trạng thái, huy hiệu
src/renderer/inbox/virtual.ts        cửa sổ hàng cần dựng + cuộn để lộ hàng (J/K)
src/renderer/inbox/keys.ts           J/K/E/H/Enter, bỏ qua khi đang gõ hoặc có Ctrl/Alt/Win
src/renderer/inbox/health.ts         chọn nguồn hỏng, số phút chưa đồng bộ, isSafeFixUri
src/renderer/inbox/debounce.ts       debounce ô tìm
src/renderer/inbox/i18n.ts           useTi(): tra thẳng dict "inbox" (chạy được trước khi đăng ký namespace)
src/renderer/inbox/client.ts         client IPC qua window.island.inbox; thiếu cầu → reject, giao diện hiện lỗi
src/renderer/inbox/useInbox.ts       tải list/health/digest, gom sự kiện "changed" (400 ms), tải thêm theo trang 200
src/renderer/inbox/VirtualList.tsx   listbox ảo hóa (role/aria-activedescendant/setsize/posinset)
src/renderer/inbox/ItemRow.tsx       một hàng 68 px, 3 dòng cố định
src/renderer/inbox/HealthStrip.tsx   dải Source Health + nút "Gửi thông báo thử"
src/renderer/inbox/MissedCard.tsx    thẻ "Bạn đã bỏ lỡ"
src/renderer/inbox/ExplainPopover.tsx "Vì sao tôi thấy điều này"
src/renderer/inbox/InboxBadge.tsx    huy hiệu viên thuốc (export riêng)
src/renderer/inbox/icons.tsx         InboxIcon (dock), SearchIcon — tự vẽ, lưới 24, nét theo strokeFor
src/renderer/tabs/inbox.ts           mô tả tab "inbox"
src/renderer/settings-tabs/inbox.tsx trang Cài đặt › Hộp thư
src/renderer/i18n/inbox.ts           vi + en đầy đủ
src/renderer/styles/inbox.css        CSS, tiền tố .inb-
src/renderer/types/inbox.d.ts        IslandApi["inbox"]
tests/inbox-ui/*.test.ts             45 test
```

## Bố cục (mô tả, chưa chụp)

```
┌ ← Hộp thư ──────────────────────────────────────┐   (thanh đầu do Expanded.tsx vẽ)
│ [(kính lúp) Tìm tin, người gửi…                     ×]  │
│ (Tất cả)(Khẩn 2)(Người)(Công việc)(Khác)(Đã im lặng 5) │
│ • Gmail: chưa đồng bộ được 40 phút, đăng nhập lại [Sửa ngay] │  ← chỉ khi có nguồn hỏng
│ [Gửi thông báo thử]                              │
│ ┌ Bạn đã bỏ lỡ · 9 tin khi bạn vắng mặt      × ┐ │  ← chỉ khi main có digest
│ │ ▌Sếp        Teams                         7  │ │
│ │ ▌An         Zalo                          2  │ │
│ │ [Xem tất cả] [Đánh dấu đã đọc tất cả] [Hoãn 1 giờ] │
│ └───────────────────────────────────────────────┘ │
│ ┌ listbox ảo hóa (cao theo --tall-h) ────────────┐ │
│ │▌(Z) Zalo  An · Nhóm dự án  [Khẩn]   3   5 phút ●│ │  hàng 68 px: meta / tiêu đề / xem trước
│ │     Họp lúc 3 giờ                             │ │
│ │     Nhớ mang báo cáo…                         │ │
│ │ (V) Vietcombank                       12 phút ●│ │
│ │     Tin từ Vietcombank                        │ │  ← tin nhạy cảm
│ │     Nội dung nhạy cảm được ẩn                 │ │
│ └───────────────────────────────────────────────┘ │
│ [Mở cuộc trò chuyện] [Đã xử lý] [Hoãn 1 giờ]  (✦) │  ← thanh hành động của tin đang chọn; ✦ = Vì sao…
│ Phím tắt: J/K di chuyển, E đã xử lý…  [Xóa toàn bộ hộp thư] │
└──────────────────────────────────────────────────┘
```

## Quyết định

1. **Ảo hóa tự viết, hàng cao cố định 68 px.** `visibleWindow` chỉ dựng hàng trong khung nhìn + 4 hàng overscan: 10.000 tin vẫn ~15 nút DOM. Cuộn gộp theo `requestAnimationFrame`. Chiều cao cố định đổi lấy sự đơn giản và không giật; nội dung dài bị cắt một dòng (Prompt 11.1: thẻ tối đa 2 dòng chữ, chi tiết mở ở app gốc).
2. **Nhóm theo cuộc trò chuyện ở renderer** (`groupByConversation`, 10.000 tin < 100 ms trong test). Nhóm là một hàng (tin mới nhất + số tin); bấm/Enter mở nhóm thành các hàng con. Hành động trên nhóm đang thu gọn (E, H) áp cho cả nhóm qua `markAll`/`snooze(ids)`.
3. **Sắp xếp:** mức khẩn cao nhất của nhóm, rồi tin mới nhất.
4. **Listbox chuẩn truy cập:** hàng là `role="option"` không chứa nút; hành động của tin đang chọn nằm trên thanh công cụ (`role="toolbar"`) bên dưới. `aria-activedescendant`, `aria-setsize`, `aria-posinset` cho trình đọc màn hình biết vị trí dù hàng không nằm trong DOM. Mức khẩn có nhãn chữ (không chỉ màu); `forced-colors` có viền riêng; `prefers-reduced-motion` và lớp `.rm` của app tắt chuyển màu.
5. **Phím tắt chỉ khi tab giữ focus.** Bắt ở `onKeyDown` của gốc tab, không listener toàn cục; bỏ qua khi đang gõ ô tìm hoặc có Ctrl/Alt/Win; Enter trên một nút là bấm nút. Island mặc định không nhận phím: tab chỉ xin `island:keyboard` khi người dùng bấm vào tab và trả lại khi focus rời tab.
6. **Lọc hai lớp:** gửi `filter` cho main (InboxQuery) và lọc lại ở renderer (`matchesFilter`) để kết quả cũ không lẫn khi đổi bộ lọc. Tin im lặng chỉ nằm ở "Đã im lặng". Khẩn = priority ≥ 3.
7. **Trả lời:** nút "Trả lời" CHỈ khi `actions` có `"reply"`; không có thì tin nhắn hiện "Mở cuộc trò chuyện" (tooltip nói rõ nguồn chỉ có thông báo Windows), loại khác "Mở". Hợp đồng chưa có kênh soạn trả lời nên cả hai đều gọi `open(id)` (mở app gốc tại cuộc trò chuyện).
8. **Riêng tư:** tin `sensitive` hiện "Tin từ <sourceLabel>", không có xem trước, không hiện người gửi. Tiêu đề/xem trước/người gửi mang lớp `.sens` để chế độ riêng tư sẵn có của island (`.private .sens`) làm mờ.
9. **Liên kết sửa nhanh:** chỉ hiện khi `fixUri` khớp `ms-settings:` hoặc `https://` (`isSafeFixUri`). Bấm thì gửi `open("fix:<sourceId>")`: main mở URI do CHÍNH NÓ giữ, renderer không chuyển URI cho main mở (kênh `open:link` có sẵn cũng không nhận `ms-settings:`).
10. **i18n tra thẳng dict** (`inbox/i18n.ts`) nên tab chạy đúng chữ cả trước khi người tích hợp đăng ký namespace; nhãn dock vẫn cần đăng ký.
11. **Client không dùng `api("inbox")`** vì `"inbox"` chưa có trong `IslandNsName` (global.d.ts). Thiếu cầu ở preload → lời gọi reject → giao diện hiện trạng thái lỗi có nút Thử lại.
12. **Cài đặt đọc/ghi qua `inbox:settings` / `inbox:setSettings`** (không qua `settings.features`). Lưu bền mặc định tắt; bật phải qua hàng xác nhận giải thích; khi tắt, mô tả nói rõ "tin sẽ MẤT khi tắt Agent Island".
13. **Không thêm thư viện, không telemetry.** Icon hộp thư/kính lúp tự vẽ.

## Chữ ký IPC phía renderer (đề xuất cho người làm main)

Hợp đồng chỉ chốt tên kênh và kiểu trả về; tham số do renderer gọi như sau (khai báo ở `types/inbox.d.ts`):

```ts
list(q: InboxQuery): InboxListResult
mark(id: string, action: InboxMarkAction): boolean
markAll(action: "read" | "handled", ids?: string[]): number            // ids thiếu = mọi tin chưa đọc
snooze(ids: string[], until: number /* epoch ms */): boolean
explain(id: string): InboxExplain | null
health(): InboxHealthView[]
selfTest(): InboxSelfTestResult
wipe(): boolean
settings(): InboxSettings
setSettings(patch: Partial<InboxSettings>): InboxSettings              // trả bản đã kiểm tra và lưu
digest(): InboxDigest | null                                           // null hoặc total 0 = không hiện thẻ
open(id: string): boolean                                              // id tin, hoặc "fix:<sourceId>"
event "changed": { counts?: InboxCounts; topPriority?: number } | undefined   // renderer tải lại list/health/digest
```

## Giới hạn

- Hàng cố định 68 px: tiêu đề/xem trước dài bị cắt một dòng; chữ phóng to 200% có thể bị cắt trong hàng (chưa thử).
- Danh sách có thanh cuộn riêng bên trong vùng cuộn của island (bắt buộc để ảo hóa); chiều cao `clamp(180px, var(--tall-h) - 250px, 460px)`.
- Tải thêm bằng cách tăng `limit` (200, 400, …) chứ không dùng `offset`: đơn giản và không lệch khi tin mới chèn đầu; với 10.000 tin, main trả nhiều dữ liệu hơn ở trang sau (chấp nhận được vì main truy vấn theo chỉ mục, cần đo).
- Thẻ "Bạn đã bỏ lỡ": renderer không tự kiểm "đang gõ / đang trong hồ sơ yên lặng khác"; main quyết định bằng việc có trả `digest()` hay không.
- "Che nội dung khi chia sẻ màn hình" là cài đặt; việc che thật (khi chia sẻ/khóa máy) do main làm bằng cách gửi bản xem đã che hoặc bật chế độ riêng tư của island.
- Chưa có nút "Ghim", "Tạo nhắc việc", "Tạo sự kiện", "Chép mã" trong thanh hành động (actions có mã nhưng hợp đồng chưa có kênh tương ứng ngoài `mark`).
- Chưa đo khung hình khi cuộn 10.000 tin trong cửa sổ thật.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `src/main/preload.ts` — thêm namespace:
   ```ts
   const NAMESPACES = [..., "platform", "inbox"];
   ```
2. `src/renderer/global.d.ts` — thêm `"inbox"` vào `IslandNsName`:
   ```ts
   type IslandNsName = "chat" | ... | "platform" | "inbox";
   ```
   (Sau đó `inbox/client.ts` có thể đổi sang `api("inbox")`; không bắt buộc.)
3. `src/renderer/i18n.ts`:
   ```ts
   import inbox from "./i18n/inbox";
   export const NAMESPACES = { ..., platform, inbox };
   ```
   Sau bước này có thể bỏ ép kiểu `as Key` trong `tabs/inbox.ts` và `settings-tabs/inbox.tsx`.
4. `src/renderer/tabs-registry.ts`:
   ```ts
   import { tabs as inbox } from "./tabs/inbox";
   export const ISLAND_TABS = buildTabs([...calendar, ...controls, ...notifications, ...inbox]);
   ```
   Khi Hộp thư thay hẳn tab thông báo/lịch rời rạc: bỏ `...notifications` (giữ "lyrics") và `...calendar` khỏi danh sách hoặc để `show` của chúng trả false khi `modules.inbox` bật — quyết định của người tích hợp.
5. `src/renderer/settings-tabs/index.ts`:
   ```ts
   import { tab as inbox } from "./inbox";
   export const SETTINGS_TABS = [assistant, codex, calendar, controls, peeks, notifications, inbox, updates, power].filter(...);
   ```
6. `src/renderer/App.tsx` (hoặc `Pill.tsx`) — huy hiệu viên thuốc:
   ```tsx
   import { InboxBadge } from "./InboxTab";
   import type { InboxSnapData } from "./tabs/inbox";
   const ib = snap.data.inbox as InboxSnapData | undefined;
   {snap.settings.modules.inbox && <InboxBadge counts={ib?.counts} topPriority={ib?.topPriority} />}
   ```
   Huy hiệu tự ẩn khi không có tin chưa đọc; lớp `.inb-badge` không tự định vị, đặt trong khối có sẵn của viên thuốc.
7. Main (module/feature inbox): `ctx.setData("inbox", { counts, topPriority })` mỗi khi số đếm đổi (dock và viên thuốc đọc ở đây), đăng ký 12 kênh `inbox:*` theo chữ ký ở trên, phát `inbox:changed`, và xử lý `open("fix:<sourceId>")` bằng `shell.openExternal(fixUri)` CHỈ khi fixUri của nguồn đó là `ms-settings:` hoặc `https:`.
8. Module bật/tắt: tab dùng `snap.settings.modules.inbox === true`; cần khóa `inbox` trong danh sách module mặc định của `settings.ts`.
