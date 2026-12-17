# la-core — lõi thuần của Live Activity API (M9)

Nhánh `feat/la-core`. Tất cả nằm ở `src/core/la-*.ts` (không import electron, không import node; token tự cài SHA-256/base64url nên `tsc -p tsconfig.renderer.json` cũng qua). Mọi hàm trả `LaResult` hoặc giá trị thường, **không ném** với đầu vào xấu (ngoại lệ duy nhất: `generateToken` ném khi bộ sinh ngẫu nhiên trả sai số byte, vì đó là lỗi lập trình).

## Trạng thái
- ✅ `npm run typecheck` sạch.
- ✅ `npx vitest run tests/la-core`: 5 tệp, 167 test qua (schema, svg, limits+store, token+manifest+url+map, fuzz+hiệu năng).
- ✅ Fuzz hạt giống cố định (mulberry32), ~27 000 đầu vào: 12 000 + 3 000 (validateActivity), 5 000 (sanitizeSvg), 4 000 (validateManifest), 5 000 (parseIslandUrl). Không ném; mọi `ok:true` thỏa bất biến. Cả tệp fuzz chạy ~2 giây.
- ✅ Hiệu năng: `validateActivity` trung vị < 0,2 ms (ngưỡng trong test). Chuỗi 1 MB (activity, SVG, URL, byteLength, redactTokens) trả trong vài chục ms.
- ⚠️ Chưa thử tích hợp với máy chủ/renderer thật (việc của la-server, la-ui và người tích hợp).

## API chính xác
```ts
// la-schema.ts
interface LaValidateCtx { source: string; now: number; grants: readonly LaPermission[]; previous?: LiveActivity }
validateActivity(input: unknown, ctx: LaValidateCtx): LaResult<LiveActivity>
// la-svg.ts
sanitizeSvg(svg: string): LaResult<string>            // lỗi luôn code "bad_icon", field "icon"
// la-limits.ts
byteLength(s: string): number                          // UTF-8, surrogate lẻ = 3 byte
createRateLimiter({ perSec, maxKeys? }): { take(key, now): {ok:true}|{ok:false;retryAfterSec}; forget(key); size() }
// la-store.ts
createLaStore({ onChange? }): LaStore                  // upsert, remove, purgeSource, sweep, nextExpiry, list, listBySource, get, countBySource, size
// la-token.ts
generateToken(rand), hashToken(t), verifyToken(t, hash), tokenPrefix(t), looksLikeToken(s), redactTokens(text)
// la-manifest.ts
validateManifest(input: unknown): LaResult<PluginManifest>; permissionLevel(p); slugToId(name); isPublicHostname(h); MANIFEST_MAX_BYTES
// la-url.ts
parseIslandUrl(url: string): LaResult<LaUrlAction>
// la-map.ts
toActivity(a), toView(a, sourceName), maskPrivate(v); hằng LA_MODULE_ID="liveactivity", LA_FALLBACK_ICON="activity", LA_MASK="****"
// la-text.ts (dùng chung)
cleanText(s), codePointLength(s), safeFieldName(k), isPlainObject(v)
```

## Quyết định thiết kế (và hành vi cần biết)
**validateActivity**
- Thứ tự: thiếu `liveActivity.write` → `forbidden` (không đụng input) → input không phải object thuần → chụp bản sao + đo kích thước → `v` → khóa lạ → từng trường. `v` kiểm TRƯỚC khóa lạ, nên payload phiên bản tương lai trả `unsupported_version` chứ không `bad_schema`.
- Kích thước = độ dài UTF-8 đúng của JSON (khớp `JSON.stringify`), đo bằng bộ duyệt có ngân sách (độ sâu 6, ≤ 2000 nút, dừng ngay khi vượt) nên chuỗi 1 MB/vòng tham chiếu/BigInt/getter ném/toJSON lạ không gây crash. Đúng 4096 byte qua, 4097 → `too_large`. Mọi lỗi cấu trúc JSON (NaN, Infinity, BigInt, hàm, vòng) → `bad_schema`; getter/Proxy ném → `bad_schema` hoặc `internal`.
- Bản sao dùng đối tượng không prototype, rồi mọi trường đọc từ bản sao (không có TOCTOU với getter). Kết quả dựng bằng literal nên `__proto__`/`constructor` không gây ô nhiễm; chúng chỉ là "khóa lạ".
- `source`, `createdAt`, `updatedAt`, `expiresAt` trong input bị từ chối như khóa lạ (field = tên khóa, đã làm sạch, ≤ 40 ký tự). `message` KHÔNG chứa nội dung; `field` chỉ chứa tên trường hợp lệ hoặc tên khóa lạ (đã cắt/làm sạch).
- Văn bản (title/subtitle/label/value): loại ký tự điều khiển, bidi (202A–202E, 2066–2069, LRM/RLM/ALM), ký tự vô hình (ZWSP, WJ, BOM, soft hyphen, filler Hangul, braille trống, tag…), surrogate lẻ; xuống dòng/tab/khoảng trắng Unicode → một dấu cách; NFC; tối đa 3 dấu tổ hợp liên tiếp; trim. **Giữ** ZWJ/ZWNJ và VS15/16 để emoji ghép không hỏng. Độ dài tính theo điểm mã (emoji = 1) SAU khi làm sạch; vượt → `bad_schema`, không cắt ngầm.
- `null` được coi như vắng cho các trường tùy chọn (subtitle, icon, progress, endsAt, items, actions, priority, tone, privacy). `subtitle` rỗng sau làm sạch → bị bỏ.
- `endsAt`: epoch ms (số hữu hạn 0..8,64e15, làm tròn xuống) hoặc ISO-8601 chặt: `YYYY-MM-DD` (UTC) hoặc `YYYY-MM-DDThh:mm[:ss[.fff]]` **bắt buộc kèm `Z` hoặc `±hh:mm`** (thiếu múi giờ → lỗi, tránh lệch giờ ngầm). Kiểm ngày hợp lệ thật (30/2 bị từ chối; V8 thì chấp nhận).
- `actions` luôn được kiểm cấu trúc; thiếu `actions.callback` thì kết quả `actions: []` (không lỗi). `priority:"high"` thiếu `priority.high` → `normal`. `list` bắt buộc ≥ 1 item; `items` ở kind khác → lỗi.
- Hạn mức `maxPerPlugin`/tần suất KHÔNG nằm ở đây (store và rate limiter).

**sanitizeSvg**: allowlist, bộ phân tích XML tối giản một lượt (không regex trên đầu vào lớn). Giới hạn byte trước khi parse; chỉ ASCII in được; từ chối mọi chuỗi con nguy hiểm (`<!`, `<?`, `&`, `url(`, `javascript:`, `data:`, `href`, `xlink`, `<style`, `<script`…) rồi mới parse. Phần tử: svg, g, path, circle, ellipse, rect, line, polyline, polygon (không `title`). Mỗi phần tử có tập thuộc tính riêng; giá trị được kiểm và **chuẩn hóa lại** (số, danh sách số, `d` chỉ gồm ký tự path, `transform` chỉ translate/scale/rotate/matrix/skewX/skewY với số). Đầu ra luôn `<svg xmlns="http://www.w3.org/2000/svg" …>`; lũy đẳng. Thuộc tính `style`/`class`/`id` bị từ chối.

**Store**: `upsert` mới của source đã đủ 5 mục còn sống (expiresAt > updatedAt của bản mới) → `quota_exceeded`; mục đã hết hạn nhưng chưa `sweep` không chiếm hạn mức. Activity lưu bị `Object.freeze` sâu (đừng sửa tại chỗ; dùng `{...a}`). `list()` ổn định theo `createdAt` rồi thứ tự tạo; cập nhật không đổi vị trí. `onChange` bọc try/catch.

**Rate limiter**: cửa sổ trượt; đồng hồ lùi bỏ các mốc tương lai nên không khóa vĩnh viễn; số khóa bị chặn bởi `maxKeys` (mặc định 1024).

**Token**: `ail_` + 43 ký tự base64url. `redactTokens` che cả token cắt cụt (`ail_` + ≥ 8 ký tự) và giá trị sau `Bearer`.

**Manifest**: bắt buộc name/version/author/description/permissions (mảng, có thể rỗng); tùy chọn displayName (≤ 48), apiVersion, network. author ≤ 80, description ≤ 280, version semver đơn giản. `network` chỉ nhận tên miền công khai chữ thường (≥ 2 nhãn, TLD chữ, không IP/localhost/`.local`/`.internal`/`.lan`/…/wildcard/cổng/đường dẫn), không trùng, ≤ 8; được chuẩn hóa về chữ thường. Không bắt buộc có quyền `network` khi khai `network` (chỉ ghi nhận).

**island://**: tự phân tích. Scheme không phân biệt hoa/thường, host chuẩn hóa chữ thường, tham số giữ nguyên (tab phải chữ thường theo regex). Từ chối mọi `%`, `@`, `?`, `#`, `\`, `:` ở host, ký tự không phải ASCII in được, đoạn rỗng (`//`, dấu `/` cuối), dài > 200.

**Ánh xạ**: `class` luôn `"normal"` (plugin không bao giờ được hưởng đặc quyền "việc khẩn" như cuộc gọi/báo thức); `priority` 1/2/3, không bao giờ 4; `createdAt` giữ từ lần đầu nên cập nhật không bung thông báo lại; `key = la:<source>:<id>`; `data` là chính LiveActivity. `maskPrivate` che cả nhãn nút (id nút giữ nguyên) và bỏ icon SVG (icon theo tên được giữ).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP / la-server / la-ui
1. **Luồng chuẩn trong máy chủ**: giới hạn thân (maxBodyBytes) → `limiter.take(source, now)` (`createRateLimiter({perSec: LA_LIMITS.maxUpdatesPerSec})`, khóa = id plugin) → `validateActivity(json, {source, now, grants, previous: store.get(source, id)})` → `store.upsert(a)` → `toActivity`/`toView`. Gọi `store.sweep(now)` trước `upsert` nếu muốn dọn sớm (không bắt buộc cho đúng hạn mức).
2. **Một timer duy nhất**: sau mỗi `onChange`, đặt lại `setTimeout` tới `store.nextExpiry()` (nếu có), tới giờ gọi `sweep(Date.now())`. Không poll. Tắt tính năng thì hủy timer.
3. **Thu hồi/đổi quyền/tắt plugin**: `store.purgeSource(id)` (biến mất ngay, một lần onChange); mất quyền `liveActivity.write` thì cũng purge. Mất `actions.callback`/`priority.high` thì activity đang sống vẫn mang giá trị cũ: nên kiểm lại bằng cách validate lại hoặc purge.
4. **Lỗi → HTTP**: dùng `LA_ERROR_HTTP[error.code]`; `rate_limited` lấy `retryAfterSec` từ limiter (header `Retry-After`). `field` là chuỗi đã làm sạch, an toàn để trả về; `message` không chứa nội dung activity.
5. **Log**: luôn qua `redactTokens()`; không ghi title/subtitle/items.
6. **Lưu token**: `generateToken((n) => new Uint8Array(crypto.randomBytes(n)))`; chỉ lưu `hashToken(token)` và `tokenPrefix(token)`; xác thực bằng `verifyToken(token, record.tokenHash)` (trước đó có thể lọc nhanh bằng `looksLikeToken`).
7. **Tên icon**: `toActivity` đặt `summary.icon` = tên icon của plugin nguyên văn (đã khớp `^[a-z][a-z0-9-]{0,31}$`) hoặc `"activity"`. Pill/renderer cần rơi về icon mặc định khi tên không có trong bộ icon (renderer hiện có thể không nhận ra tên lạ).
8. **Quyền riêng tư**: `data.privacy === "private"` nằm trong `Activity.data`; trọng tài hiện che nội dung theo hồ sơ chứ không theo trường này. Muốn pill che nội dung riêng tư khi chia sẻ màn hình, người tích hợp cần dùng `maskPrivate` trên `LaActivityView` trước khi gửi renderer, hoặc đổi `summary.text` tương ứng ở tầng module `liveactivity`.
9. **Khi nhận lệnh `island://`**: `parseIslandUrl` chỉ trả `{host, arg}`; người tích hợp tự ánh xạ `open/<tab>` với danh sách tab thật (từ chối tab không tồn tại) và `activity/<id>` với kho. Hành động có hại vẫn cần xác nhận trong island.
10. **Không có thay đổi nào** cần ở file chung (m9-types, package.json, tsconfig). Không thêm phụ thuộc.

## Giới hạn
- Không phát hiện trùng lặp nội dung/spam ngoài hạn mức và tần suất.
- `validateManifest` với object truyền vào dùng `JSON.stringify` để đo (người gọi nên giới hạn kích thước trước khi dựng object; đường chuỗi đã chặn 8 KB trước khi parse).
- SVG: không hỗ trợ gradient/clip-path/text/mask (cố ý). Màu giới hạn ở currentColor/none/hex/22 tên.
