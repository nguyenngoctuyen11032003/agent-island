# Giao diện ghép đôi điện thoại (ui-pair-ui, Prompt 14.3 + 11.6)

Vùng: `src/renderer/phone/**`, `src/renderer/PhoneSection.tsx`, `tests/pair-ui/**`. Tầng mạng (`ui-pair-net`) và lõi (`ui-pair-core`) do agent khác làm; vùng này chỉ gọi kênh `pair:*` qua `pairApi` mỏng.

## Đã làm
- `PhoneSection` (giữ tên + props `{ vi, enabled }`; thêm tùy chọn `settings`, `onSettings`, `client`). Giao diện thật ở `src/renderer/phone/`:
  - `model.ts` (thuần, 45 test): định dạng mã/đếm ngược/mốc aria-live, thời gian tương đối, nhóm dấu vân tay, kiểm tên thiết bị, lọc/sắp xếp/cửa sổ-ngày nhật ký, chọn giao diện mạng (loại `0.0.0.0`/`::`/loopback/link-local, gắn ảo/WSL), `deriveView` = ánh xạ trạng thái → khối giao diện.
  - `store.ts` (không phụ thuộc React): refresh, start/cancel, rename (kiểm tên trước khi gọi lõi), revoke, revokeAll, setIface, nhật ký; khóa `busy` chống bấm đúp; phát hiện "ghép xong" (mã biến mất + có thiết bị mới).
  - `client.ts`: `pairApi` = `window.island.pair.invoke("status"|"start"|…)`; thiếu cầu thì reject (giao diện hiện lỗi, không vỡ). Giả được trong test.
  - `qr.ts`: URL https → một `<path>` SVG (qrcode-generator, không `dangerouslySetInnerHTML`). Không vẽ QR cho URL không phải https.
  - `i18n.ts`: namespace `phone` (vi + en, 200+ khóa, test cùng khóa/biến). `makeTr(lang)` tra thẳng dict nên chạy được trước khi đăng ký namespace.
  - `PhoneView.tsx` (view thuần, test bằng react-dom/server), `PhoneSectionLive.tsx` (nối kho + client + đồng hồ), `phone.css` (tiền tố `phs-`, chỉ token `--ai-*`).
- (a) Công tắc bật, mặc định TẮT, khối "Tính năng này bảo vệ bạn khỏi điều gì?" nói đúng mô hình đe dọa (bảo vệ khỏi người cùng mạng; KHÔNG bảo vệ khi điện thoại bị mất/chiếm; không hứa bảo mật tuyệt đối). Test chặn các cụm hứa "tuyệt đối".
- (b) Chọn giao diện mạng (không có lựa chọn "tất cả"), cảnh báo ảo/WSL, cảnh báo giao diện đã lưu biến mất, khối cảnh báo nổi bật khi mạng Công cộng (viền + nhãn chữ + `role="alert"`, không chỉ màu).
- (c) "Ghép thiết bị mới": mã 6 chữ số cỡ lớn (`role="img"` + nhãn đọc từng chữ số), nút Sao chép, đếm ngược 2 phút + thanh tiến độ (chỉ `transform`), QR của URL https, dấu vân tay chứng chỉ 16 nhóm x 4 hex (2 hàng) kèm hướng dẫn "KHÁC thì hủy", nút Hủy. Mã hết hạn thì ẩn chữ số và đề nghị tạo mã mới. Khóa tạm (`lockedUntil`) báo rõ và khóa nút.
- aria-live: hai vùng polite ẩn. Vùng mã chỉ đổi ở mốc (tạo mã, dưới 1 phút, 30 s, 10 s, hết hạn); đếm ngược nhìn thấy và thanh tiến độ là `aria-hidden` nên Narrator không đọc từng giây. Vùng thứ hai đọc kết quả hành động (đã ghép/đổi tên/thu hồi/hủy/xóa nhật ký).
- (d) Danh sách thiết bị: tên (đổi tại chỗ, Enter lưu, Esc hủy, mất focus hủy, kiểm tên có thông báo lỗi), ghép lúc, lần cuối thấy, dấu vân tay khóa rút gọn (đầy đủ trong tooltip/title), Thu hồi hai bước (bấm lần hai trong 4 s) và "Thu hồi tất cả" (chỉ khi từ 2 thiết bị). Lỗi thu hồi nói rõ "thiết bị vẫn còn hiệu lực".
- (e) Công tắc "Cho phép lệnh nguy hiểm từ điện thoại" mặc định TẮT; gạt BẬT phải qua hộp xác nhận ("Tôi hiểu, bật" / "Giữ tắt", nút Giữ tắt được focus), gạt TẮT có hiệu lực ngay.
- (f) Nhật ký: lọc theo nhóm (ghép đôi/kết nối/quyết định/bảo mật), tìm theo tên/địa chỉ/chi tiết, giữ N ngày (7/30/90/180/365), xóa (hai bước), mới nhất trước, 20 mục mỗi trang + "Xem thêm". Chi tiết được làm sạch ký tự điều khiển và cắt 160 ký tự; tên được React thoát HTML.
- (g) `tlsOk:false`: khối lỗi "Tính năng bị tắt vì không dựng được TLS" + giải thích + cách sửa + Thử lại; công tắc hiện TẮT và khóa; ẩn khối mạng/ghép; danh sách thiết bị vẫn hiện để thu hồi.
- Ba trạng thái tải (khung xương) / lỗi (nói rõ + cách sửa + Thử lại) / trống (một câu + nút ghép) cho cả trang, danh sách thiết bị và nhật ký.
- Truy cập: mọi nút icon dùng `IconButton` có `aria-label`, vùng bấm 44 px (token `--ai-hit`), toàn bộ điều khiển là phần tử gốc (Tab/Enter/Space/Esc), `forced-colors` (viền `CanvasText`, thanh tiến độ `Highlight`), phóng chữ 200% (mọi cỡ chữ nhân `--ai-text-scale`, hàng `flex-wrap`, chữ dài `overflow-wrap:anywhere`, lưới tự co cột), giảm chuyển động.

## Đã chạy thật
- ✅ `npx vitest run tests/pair-ui`: 6 file, 128 test xanh (model 45, kho 19, QR 4, i18n 7, render tĩnh 40, kiểm tĩnh CSS/TSX 13).
- ✅ `npm run typecheck` (main + renderer) sạch.

## Chưa chạy thật (⚠️)
- ⚠️ Chưa thử với điện thoại thật, chưa thử với handler `pair:*` thật của main (kết quả trả về của kênh là GIẢ ĐỊNH, xem dưới).
- ⚠️ Chưa mở trong Electron: chưa xem bằng mắt (bố cục, 200% chữ, forced-colors, sáng/tối), chưa thử Narrator, chưa thử quét QR bằng camera. Test chỉ dựng tĩnh (repo không có jsdom): tương tác (đổi tên, hai bước xác nhận, bàn phím) kiểm qua mô hình/kho, không qua DOM.
- ⚠️ QR dùng `color-scheme: light` + `Canvas`/`CanvasText` để luôn tối-trên-sáng mà không viết cứng màu. Trong chế độ tương phản cao QR theo màu hệ thống, có thể bị đảo màu: máy quét đa số vẫn đọc, chưa kiểm.
- ⚠️ Sao chép mã ghi vào clipboard hệ thống: module lịch sử clipboard của app (nếu bật) có thể lưu mã. Mã chỉ dùng một lần và hết hạn sau 2 phút nên rủi ro thấp; nếu muốn, người tích hợp có thể loại trừ.

## Giả định về kênh `pair:*` (người làm main/net cần khớp, hoặc báo lại để đổi client)
| Kênh | Tham số | Trả về |
| --- | --- | --- |
| `status` | không | `PairStatus` (BẮT BUỘC có `tlsOk` kiểu boolean, thiếu thì coi là lỗi) |
| `start` | không | `PairStatus` mới có `code`/`codeExpiresAt`; hoặc `{ ok:false, reason }` khi lõi từ chối |
| `cancel` | không | bất kỳ |
| `devices` | không | `PhoneDevice[]` (giao diện tự bỏ `revoked:true`) |
| `rename` | `id, name` | `boolean` (false = từ chối). Giao diện đã chuẩn hóa tên (NFC, gộp khoảng trắng, 1–40 ký tự) |
| `revoke` | `id` | `boolean` |
| `revokeAll` | không | bất kỳ (mảng id) |
| `interfaces` | không | `NetIface[]` (giao diện lọc thêm `internal`, wildcard, `fe80::`) |
| `setIface` | `address` | `boolean` hoặc rỗng. Main PHẢI từ chối `0.0.0.0`/`::`/rỗng-như-tất-cả (giao diện không bao giờ gửi) |
| `network` | không | `boolean` hoặc `{ publicNetwork }` hoặc `{ category }`; chỉ dùng khi `status.publicNetwork` không có |
| `log` | `limit` (200) | `PairingLogEntry[]` |
| `logClear` | không | bất kỳ |
Chuỗi dấu vân tay: lõi/net trả hex bất kỳ (có `:` hay không); giao diện chuẩn hóa viết HOA, nhóm 4 ký tự, 8 nhóm mỗi hàng (`FP_GROUP`, `FP_PER_ROW` trong `model.ts`). Trang web trên điện thoại (ui-pair-net) NÊN hiển thị cùng cách nhóm để người dùng so bằng mắt.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **preload.ts** — thêm `pair` vào `NAMESPACES` (cầu `window.island.pair.invoke(name, ...args)` ánh xạ sang kênh `pair:<name>`, danh sách cho phép = `PAIR_CHANNELS` của `m7-types.ts`; mẫu giống `remote`).
2. **global.d.ts** — thêm `"pair"` vào `IslandNsName`.
3. **i18n.ts** — đăng ký namespace:
   ```ts
   import phone from "./phone/i18n";           // export default defineNs({ vi, en })
   export const NAMESPACES = { …, phone };      // khóa dạng "phone.<khóa>"
   ```
   (Component không phụ thuộc bước này: nó tra thẳng bằng `makeTr`.)
4. **Mount** — `Settings.tsx` đang import `PhoneSection` nhưng KHÔNG render nó. Gắn vào Cài đặt › Agent (hoặc mục Điện thoại riêng của ui-settings):
   ```tsx
   <PhoneSection vi={lang === "vi"} enabled={permEnabled /* "Allow / Deny trên island" */}
     settings={settings.features?.pairing}
     onSettings={(patch) => setFeature("pairing", { ...DEFAULT_PAIRING_SETTINGS, ...settings.features?.pairing, ...patch })} />
   ```
   `settings:set` gộp NÔNG theo namespace nên phải gửi CẢ nhóm `pairing`. Nếu không truyền `settings`/`onSettings`, component dùng `status.enabled` + host của `status.url` để biết bật/giao diện đang nghe và lưu qua `settings:set { features: { pairing: patch } }` (kém chắc chắn hơn: nên truyền).
5. **Mảnh cài đặt `pairing`** (`settings-fragments/`): mặc định `DEFAULT_PAIRING_SETTINGS`; validate `enabled`/`allowDanger` boolean, `iface` chuỗi (từ chối `0.0.0.0`, `::`), `logKeepDays` số nguyên 1–365 (giao diện đưa 7/30/90/180/365, chấp nhận giá trị lạ đang lưu).
6. **Đề xuất cho `m7-types.ts`**: thêm `iface?: string` (giao diện đang chọn) vào `PairStatus` để giao diện không phải suy từ URL khi trang cha không truyền `settings`.
7. **CSS** — `PhoneView.tsx` tự `import "../design/tokens.css"`, `"../design/components.css"`, `"./phone.css"` (Vite loại trùng). Cửa sổ Cài đặt cần đặt `--ai-text-scale` (mặc định 1) để phóng chữ có tác dụng; không có thì hiển thị bình thường.
8. Kênh cũ `phone:*` (`src/main/phone.ts`, liên kết QR theo token) không còn được component này gọi. Khi ui-pair-net thay nó, có thể gỡ.

## Giới hạn
- Nhật ký tải tối đa 200 mục mỗi lần (`log(200)`), hiện 20 mục một trang; cửa sổ "giữ N ngày" ở giao diện chỉ ẩn mục cũ, việc xóa thật do lõi (`prune`).
- Đồng hồ giao diện làm mới mỗi giây chỉ khi có mã (và trạng thái lõi mỗi 2 s để thấy "đã ghép"); lúc rảnh mỗi 30 s.
- Mã đếm ngược dựa `codeExpiresAt` của lõi và đồng hồ máy; lệch đồng hồ chỉ làm đếm ngược lệch, hiệu lực thật do lõi quyết định.
