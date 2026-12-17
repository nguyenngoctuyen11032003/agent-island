# M6-queue: hàng đợi yêu cầu quyền, trả lời trùng, "stale" nhầm, duyệt trên điện thoại (Prompt 10.1 + 10.7)

Nhánh `feat/agents-queue`. Chỉ sửa trong vùng "M6-queue" của `OWNERSHIP.md`. Việc nối vào app nằm ở mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".
Quy ước: ✅ = đã chạy lệnh và thấy kết quả trong lượt này; ⚠️ = cần Claude Code/Codex/điện thoại/cửa sổ Electron thật, CHƯA kiểm chứng.
Lượt trước (`NOTES/permission-robustness.md`) đã kiểm chứng và KHÔNG làm lại: timeout PermissionRequest 600 s > 590 s chờ trong hook; hook thoát 0 khi cổng đóng/server sập/mã lỗi; 12 hook đồng thời; `decide()` hai lần chỉ thắng một.

## Đã làm

### `src/main/permissions.ts` (PermissionBroker)
- `add(sessionId, payload, res, source = "claude", meta?: { agent?, envLabel? })`: view có thêm `agent` (mặc định theo nguồn), `envLabel`, `dangerInfo` (từ `PermissionExtras.dangerInfo`), `expiresAt = createdAt + 590 s`. `danger = x.danger || dangerInfo.dangerous` (không bao giờ lỏng hơn phân loại chi tiết; nguy hiểm thì không có `always`).
- `list()` theo thứ tự đến trước-trước (Map giữ thứ tự thêm, id tăng dần).
- `onDecided(view, result: "allow"|"deny"|"terminal", opts, by: "island"|"phone"|"system")`: gọi SAU khi đã ghi thành công cho hook. `releaseAll()` báo `by = "system"`. `opts` là bản đã kiểm (có `alwaysChoice` hợp lệ nếu có); broker KHÔNG tạo quy tắc.
- `onClosed(view, reason: "closed"|"expired")`: hook đóng kết nối mà island chưa quyết. "expired" khi đóng trong 5 s cuối trước `expiresAt` hoặc khi hẹn giờ dự phòng của island chạy; còn lại "closed" (thường = đã trả lời ở terminal). Phân biệt chỉ là suy đoán theo thời gian, vì phía island không có cách nào biết hook bị hủy vì lý do gì.
- Hẹn giờ dự phòng: nếu hook không đóng sau `expiresAt + 5 s` (agent không giết hook, ví dụ Codex chưa kiểm chứng), island tự ghi `"{}"` (trả về terminal), dọn thẻ, `onClosed("expired")`. KHÔNG BAO GIỜ allow/deny khi hết giờ.
- `decide(id, decision, opts)`: `opts.by` ("island"|"phone", giá trị lạ → island); `opts.alwaysChoice` hợp lệ CHỈ khi `decision === "allow"`, yêu cầu không nguy hiểm, `view.always`, không câu hỏi, đúng hình dạng (`scope` ∈ RuleScopeKind, `expiry` ∈ RULE_EXPIRIES); sai ⇒ `false`, không ghi gì, yêu cầu còn nguyên. Khi có `alwaysChoice` broker trả `allow` SẠCH (không `updatedPermissions`); quy tắc do island quản lý. Quyết định muộn (hook đã đóng, sự kiện `close` chưa tới) ⇒ `false`, KHÔNG ghi gì, `onClosed` đúng một lần.
- `decideBatch(ids, "allow"|"deny", { by })` → `{ done, skipped }` (thứ tự theo đầu vào, bỏ trùng). `allow` chỉ cho yêu cầu `batchAllowable` (không nguy hiểm, không bị cắt, không câu hỏi, không phải kế hoạch `ExitPlanMode`); `deny` cho mọi yêu cầu không có câu hỏi. Không bao giờ tạo quy tắc. Id lạ/không nguyên/đã đóng ⇒ `skipped`.
- Callback ném lỗi bị nuốt (nhật ký hỏng không làm hỏng luồng duyệt). Tùy chọn `new PermissionBroker({ holdMs })` chỉ để RÚT NGẮN hạn khi thử.

### `src/main/phone.ts` (điện thoại, 10.7)
- **Lệnh nguy hiểm không bao giờ allow bằng một chạm**: trang bước 1 hiện lệnh đã che bí mật + lý do (nhóm nguy hiểm, vi/en) và nút "Cho phép…"; bước 2 là màn xác nhận riêng (nút "Xác nhận cho phép" chỉ bật sau 1,5 s). Máy chủ: `POST /confirm {id}` cấp nonce (18 byte ngẫu nhiên, một lần, gắn id, hết hạn `PHONE_CONFIRM_TTL_MS = 20 s`; xin lại thì nonce cũ vô hiệu; tối đa 50 nonce); `POST /decide` allow cho yêu cầu nguy hiểm thiếu nonce hợp lệ ⇒ 403, nonce bị đốt ngay cả khi lát sau broker từ chối. Từ chối (deny) vẫn một chạm. Lệnh bị cắt/câu hỏi/kế hoạch vẫn chỉ trả lời trên PC.
- Lệnh hiện ra được che bí mật LẦN NỮA ở `phoneView` (phòng thủ nhiều lớp). `phoneView(list, now, allowDanger = true)` thêm `danger`, `reasons`, `ttl` (ms còn lại theo đồng hồ máy chủ), `env`.
- Tự hết hạn: `/list` bỏ yêu cầu quá `expiresAt`; `/decide`/`/confirm` cho yêu cầu quá hạn ⇒ 409. Trang: thẻ biến mất khỏi danh sách hoặc quá hạn ⇒ chuyển "Đã hết hạn hoặc đã trả lời ở nơi khác", vô hiệu nút, giữ 8 s rồi xóa; đếm ngược "còn m:ss"; `/decide` 409 ⇒ thẻ hết hạn.
- Thông báo: trang (đang mở) rung (`navigator.vibrate`), đổi tiêu đề "(n) Agent Island", báo vùng `aria-live`, và dùng `Notification` nếu người dùng bấm "Bật thông báo". Nội dung thông báo KHÔNG chứa lệnh (tránh lộ ở màn hình khóa). ⚠️ KHÔNG có đẩy thật (xem giới hạn).
- `by: "phone"` truyền vào `broker.decide(id, decision, { by: "phone" })`.
- Tùy chọn `new PhoneLink(broker, enabled, address, { now?, confirmTtlMs?, allowDanger? })`. `allowDanger: () => false` quay về hành vi cũ (điện thoại chỉ từ chối được lệnh nguy hiểm). Giữ nguyên mọi sửa lỗi lượt trước (cắt, tắt duyệt, start hai lần, JSON `null`).
- `PHONE_CLIENT_LOGIC`: phần logic thuần của trang (`reconcile`, `fmtLeft`) là chuỗi JS nhúng nguyên văn và được test chạy lại trong `vm`.

### `src/core/reducer.ts` ("stale" nhầm)
Rà `tick` và các ngưỡng; tìm được 3 lỗi thật (mục "Lỗi thật tìm được").
- Cắt timeline (`MAX_TIMELINE = 200`) bỏ mục ĐÃ ĐÓNG cũ nhất trước, chỉ bỏ mục mở khi toàn bộ đều mở.
- `tool_end` không có `tool_use_id` đóng mục mở CŨ NHẤT cùng tên tool, cùng cấp (agent chính/subagent) và cũng không có id.
- Lệnh dài khi KHÔNG biết PID: ngưỡng `staleMs × TOOL_OPEN_STALE_FACTOR (10)` nhưng không quá `TOOL_OPEN_STALE_MAX_MS (4 giờ)` và không dưới `staleMs`. PID biết là sống ⇒ không bao giờ stale vì lệnh dài (như cũ).

### Giao diện (`src/renderer/permq/**`, `Notice.tsx`, `i18n/permq.ts`, `styles/permq.css`)
- `PermQueue` / `PermQueueView`: thẻ đang xem + "1/3", nút trước/sau, phím mũi tên/Home/End/PageUp/PageDown (không bắt phím khi đang gõ hay đang mở hộp xác nhận), mặc định xem yêu cầu CŨ NHẤT; xem yêu cầu khác thì luôn có chỉ báo "Cũ nhất đã chờ m:ss, còn m:ss" + nút "Xem" (đổi màu cảnh báo khi sắp hết giờ); đếm ngược `expiresAt` ("Sắp hết giờ" dưới 60 s, hết giờ ⇒ "Đã hết giờ: sẽ hỏi lại ở terminal"); "Duyệt tất cả (n)" CHỈ khi ≥ 2 yêu cầu đủ điều kiện, mở hộp xác nhận `alertdialog` liệt kê từng yêu cầu (phiên + lệnh), mặc định focus "Hủy", Esc đóng, danh sách đóng băng lúc mở; kèm "Từ chối tất cả (n)" cùng hộp xác nhận. Kết quả "Đã xử lý n, bỏ qua m".
- `PermCard` (Notice.tsx): nhãn agent/môi trường; khối lý do nguy hiểm (nhãn i18n vi+en cho CẢ 10 `DangerCategory`, cảnh báo rõ; không có nhóm ⇒ nói thẳng "không rõ nhóm"); nút giữ để cho phép giữ nguyên và thêm giữ bằng phím Space/Enter; "Luôn cho phép…" chỉ khi `always` và không nguy hiểm/không bị cắt, mở bộ chọn phạm vi (`RuleScopeKind`) + hạn (`RuleExpiry`) với mặc định từ `defaults`, cảnh báo khi phạm vi rộng/vĩnh viễn, gửi `alwaysChoice`; `decide` trả `false` ⇒ thẻ khóa nút và hiện "đã được trả lời ở nơi khác hoặc đã hết hạn"; lỗi IPC ⇒ "không gửi được", cho thử lại. Chữ ký cũ `<PermCard perm />` vẫn chạy (thêm `defaults?`, `onDecide?`).
- `AgentNotice`: từ 2 yêu cầu dùng `PermQueue` (props mới tùy chọn `sessions`, `defaults`).
- i18n: `i18n/permq.ts` (vi+en, TypeScript ép đủ khóa); `permq/i18n.ts` (`makeTq/useTq`) tra thẳng dict nên chạy được trước khi đăng ký namespace.
- CSS: mọi lớp `pq-`; biến `--pq-*` để test đọc tương phản (≥ 4,5:1); focus ring, giảm chuyển động, không hoạt ảnh lặp.

## Kiểm chứng

### 10.1, từng kịch bản (hook thật bằng `child_process` + `startServer` thật + `PermissionBroker` thật)
| Kịch bản | Bằng chứng |
|---|---|
| Island không chạy (cổng đóng) | ✅ đã có `tests/hardening/permission-hook-resilience.test.ts` ("app không chạy", cả `hook.js` và `codex-hook.js`) |
| Đang khởi động | ✅ `tests/permq/hook-scenarios.test.ts`: hook gặp cổng đóng thoát ngay <5 s không in gì, mở cổng xong hook mới được nhận và nhận allow; chưa có token ⇒ 401 ⇒ không in; xử lý ném lỗi (app đang dựng) ⇒ 500 ⇒ không in |
| Vừa sập giữa chừng | ✅ đã có `permission-concurrency.test.ts` ("app sập đột ngột", "app thoát") + `permission-hook-resilience.test.ts` ("đóng sau 300 ms", "reset giữa thân"); bổ sung ở `hook-scenarios.test.ts`: broker thật báo `onClosed`, quyết định muộn `false` không ghi; sập rồi khởi động lại cùng cổng ⇒ hook cũ không sống lại |
| Cổng bị tiến trình lạ chiếm | ✅ đã có: mã 401/403/429/500/503, thân rác/sai sự kiện/hành vi lạ/mảng, treo + hạn ngắn. Bổ sung: lạ trả byte không phải HTTP; lạ nhận kết nối rồi im lặng (hook chờ đúng hạn rồi thoát); lạ trả 200 + quyết định allow giả + 2 MB rác; `startServer` báo `EADDRINUSE` khi cổng đã bị chiếm; cùng quy tắc với `codex-hook.js` |
| Hết giờ ⇒ terminal | ✅ `permission-timeouts.test.ts` (timeout 600 s > 590 s) + `hook-resilience` (hạn không kéo dài quá 590 s). Bổ sung: hook hết hạn trước ⇒ thoát 0 không in, `onClosed`, thẻ biến mất; island tự hết hạn trước ⇒ ghi `{}`, hook thoát 0 không in, `onClosed("expired")` |

### Trả lời trùng, đầu-cuối (`tests/permq/duplicate-answer.test.ts`) ✅
hook thật bị hủy (terminal trả lời): thẻ island + điện thoại cùng biến mất, island/điện thoại quyết muộn đều thất bại không ghi, nhật ký không có `onDecided`; island và điện thoại cùng bấm ⇒ đúng một bên thắng, hook in đúng một quyết định, một dòng nhật ký; điện thoại bấm đúp; lệnh nguy hiểm qua điện thoại (một chạm 403 ⇒ `/confirm` ⇒ allow ⇒ hook nhận allow, `by=phone`, phát lại nonce bị từ chối); quá `expiresAt` ⇒ điện thoại không còn thấy/409.

### "Stale" (`tests/permq/stale-sim.test.ts`, đồng hồ giả quét mỗi 5 s) ✅
PID sống: 45 phút im lặng vẫn running ở mọi lần quét, PostToolUse đóng đúng mục; sau khi lệnh xong im lặng > 2 phút mới stale (không sớm hơn); không rõ PID: stale đúng ở ngưỡng có trần, PostToolUse muộn đưa về running; PID chết ⇒ ended ngay; transcript còn ghi ⇒ không stale; 3 tool song song (kể cả subagent) đóng lần lượt; subagent chạy lâu; timeline đầy 250 sự kiện không làm mất lệnh dài; PostToolUse thiếu id; chờ duyệt lâu + PID sống. Property test (`tests/hardening/reducer-property.test.ts`, 400 hạt giống) vẫn xanh và có thêm 3 thuộc tính.

### Còn lại ✅
- Broker: `tests/permq/broker.test.ts`, `broker-dangerinfo.test.ts`, `tests/permissions.test.ts`.
- Điện thoại: `tests/permq/phone.test.ts`, `tests/phone.test.ts` (đổi một ca: lệnh nguy hiểm nay `pc:false` + allow thiếu nonce 403), `tests/hardening/phone-robustness.test.ts` (không đổi, vẫn xanh).
- Giao diện: `tests/permq/ui-model.test.ts` (điều kiện, đếm ngược, reducer, `runBatch` với dịch vụ giả), `ui-actions.test.ts` (`window.island.invoke` giả: kênh `perm:decide` / `perm:decideBatch` + tham số), `ui-render.test.ts` (react-dom/server: "1/3", chỉ báo cũ nhất, hộp xác nhận, 10 nhóm nguy hiểm vi/en, bộ chọn Luôn cho phép, aria), `ui-css.test.ts` (tiền tố `pq-`, mọi lớp dùng có quy tắc, tương phản đọc từ `--pq-*`, giảm chuyển động).
- `npm run typecheck` xanh; toàn bộ `npx vitest run` xanh (số liệu cuối ở báo cáo của lượt).

### ⚠️ Chưa kiểm chứng (cần phần mềm/phần cứng thật)
- Claude Code/Codex thật: có hủy hook khi người dùng trả lời ở terminal không (island DỰA vào kết nối đóng; nếu không hủy thì hẹn giờ dự phòng dọn sau 590 + 5 s). Cách phân biệt "terminal trả lời" với "hết giờ" trong `onClosed` chỉ là suy đoán theo thời gian.
- Hộp xác nhận, phím mũi tên, nút giữ bằng bàn phím, focus: chỉ kiểm bằng render tĩnh + logic thuần; CHƯA chạy trong cửa sổ Electron/trình duyệt thật, chưa có ảnh chụp, chưa thử với trình đọc màn hình. Chiều cao thông báo trong `App.tsx` (đo bằng `useMeasured`) chưa thử với hàng đợi dài.
- Điện thoại thật: trang chưa chạy trên trình duyệt di động. Rung chỉ hoạt động trên Android sau khi người dùng chạm trang; iOS Safari không có `vibrate`. `Notification` trên liên kết HTTP (không phải ngữ cảnh bảo mật) thường bị trình duyệt chặn hoặc không có; nút "Bật thông báo" chỉ hiện khi API tồn tại. KHÔNG có đẩy thật (web push cần HTTPS + service worker + dịch vụ đẩy bên ngoài, ngoài phạm vi và trái ràng buộc không telemetry/dịch vụ ngoài). Hiện chỉ báo khi trang đang mở.

## Lỗi thật tìm được (ca đỏ trước khi sửa)
1. **Timeline cắt mất lệnh đang chạy** (`reducer.ts`): `MAX_TIMELINE = 200` cắt mục cũ nhất không phân biệt mở/đóng; lệnh build dài mở từ đầu + hàng trăm sự kiện của subagent ⇒ mục "đang chạy" biến mất ⇒ `tick` coi như không có tool mở ⇒ gắn "stale" sau 2 phút dù PID còn sống. Đỏ trước: `stale-sim` (2 ca), `reducer-property` ("mục đang chạy … không bị cắt", "PostToolUse … đến muộn"), `reducer.test` ("timeline đầy").
2. **`PostToolUse` không có `tool_use_id` không bao giờ đóng mục mở** (tạo thêm một mục đã đóng, mục gốc mở mãi tới `turn_stop`): ngưỡng stale bị nới sai suốt lượt. Đỏ trước: `stale-sim` (2 ca), `reducer.test`.
3. **Không có trần cho ngưỡng lệnh dài khi không biết PID**: `staleSec` tối đa 3600 s ⇒ ×10 = 10 giờ. Nay trần 4 giờ. Đỏ trước: `stale-sim` ("trần tuyệt đối"), `reducer.test`.
4. Ở đợt đỏ ban đầu của broker (`tests/permq/broker.test.ts`, 30/34 đỏ vì API chưa có) và điện thoại (toàn bộ file đỏ vì chưa có `PHONE_CLIENT_LOGIC`/`phoneConfirmable`) là kiểm thử tính năng mới, không phải lỗi cũ. Không tìm thấy lỗi mới ở đường hook (mọi kịch bản 10.1 xanh ngay lần chạy đầu), nên KHÔNG sửa `hook.js`/`server.ts`.
- Hành vi cũ đã đổi có chủ ý: điện thoại từng KHÔNG được thấy nút cho lệnh nguy hiểm; nay có nút Từ chối (một chạm) và Cho phép… (hai bước). Xem rủi ro bên dưới.

## API cho người tích hợp

```ts
// src/main/permissions.ts
export const PERMISSION_HOLD_MS = 590_000;
export type PermissionRequest = PermissionView & { expiresAt?: number };
export interface PermissionMeta { agent?: AgentId; envLabel?: string }
export type DecidedBy = "island" | "phone" | "system";
export type ClosedReason = "closed" | "expired";
export interface BatchResult { done: number[]; skipped: number[] }
export const batchAllowable: (p: PermissionView) => boolean;
class PermissionBroker {
  constructor(opts?: { holdMs?: number });
  onChange: () => void;
  onDecided: (view: PermissionRequest, result: "allow" | "deny" | "terminal", opts: DecideOptions, by: DecidedBy) => void;
  onClosed: (view: PermissionRequest, reason: ClosedReason) => void;
  add(sessionId: string, payload: Record<string, unknown>, res: ServerResponse, source?: "claude" | "codex", meta?: PermissionMeta): PermissionRequest;
  list(): PermissionRequest[];                                   // cũ nhất trước
  decide(id: number, decision: "allow" | "deny" | "terminal", opts?: DecideOptions): boolean;
  decideBatch(ids: number[], decision: "allow" | "deny", opts?: { by?: "island" | "phone" }): BatchResult;
  releaseAll(): void;
}
// src/main/phone.ts
export const PHONE_CONFIRM_TTL_MS = 20_000;
interface PhoneBroker { list(): (PermissionView & { expiresAt?: number })[]; decide(id: number, decision: "allow" | "deny", opts?: { by: "phone" }): boolean }
new PhoneLink(broker, enabled, address?, opts?: { now?: () => number; confirmTtlMs?: number; allowDanger?: () => boolean })
// src/renderer/permq/index.ts
interface PermQueueProps {
  perms: PermissionView[];      // TẤT CẢ yêu cầu (mọi phiên), không lọc theo phiên
  sessions: SessionView[];
  defaults: Partial<AlwaysChoice>;   // { scope, expiry } từ settings.features.agents.rules.{defaultScope, defaultExpiry}
  onDecide: (id, "allow"|"deny"|"terminal", opts?: { picked?, always?, alwaysChoice? }) => Promise<boolean | void> | boolean | void;  // false = đã không còn
  onDecideBatch: (ids: number[], decision: "allow"|"deny") => Promise<{ done: number[]; skipped: number[] }>;
  now: number;
}
windowActions(): { onDecide, onDecideBatch }   // dùng window.island.invoke("perm:decide" | "perm:decideBatch", …)
```
`PermCard` (Notice.tsx): `{ perm, defaults?, onDecide? }`. `AgentNotice`: thêm `sessions?`, `defaults?`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`src/core/types.ts`** — `PermissionView` thêm (các mục khác như `dangerInfo/agent/envLabel` đã có):
   ```ts
   /** Mốc hook hết giờ (ms UTC); sau mốc này island không còn giữ yêu cầu. */
   expiresAt?: number;
   ```
   Sau đó có thể bỏ kiểu `QueuedPerm`/`PermissionRequest & { expiresAt }` cục bộ (không bắt buộc, kiểu giao nhau vẫn hợp lệ).
2. **`src/main/app/context.ts`** — điện thoại phải truyền `by`:
   ```ts
   export const phone = new PhoneLink({ list: () => broker.list(), decide: (id, d, o) => broker.decide(id, d, o) }, () => ctx.settings.approveFromIsland && modOn("agents"));
   ```
   (Khuyến nghị: thêm `{ allowDanger: () => ctx.settings.features.agents?.phoneAllowDanger === true }` cho tới khi M7 làm ghép đôi; xem "Giới hạn".)
3. **`src/main/app/ipc-core.ts`** — `perm:decide` hiện bỏ rơi `alwaysChoice` và `by`:
   ```ts
   h("perm:decide", (_e, id: number, d: Decision, opts?: { picked?: unknown; always?: boolean; alwaysChoice?: unknown }) =>
     broker.decide(id, d, { picked: opts?.picked as never, always: opts?.always === true, alwaysChoice: opts?.alwaysChoice as never, by: "island" }));
   h("perm:decideBatch", (_e, ids: unknown, d: unknown, confirm: unknown) => {
     if (confirm !== true || (d !== "allow" && d !== "deny") || !Array.isArray(ids) || ids.length > 100 || !ids.every((n) => Number.isInteger(n))) return { done: [], skipped: Array.isArray(ids) ? ids.filter((n) => Number.isInteger(n)) : [] };
     return broker.decideBatch(ids as number[], d, { by: "island" });
   });
   ```
   (`perm:decide` đã trả boolean; renderer coi `false` là "đã trả lời ở nơi khác".) Broker kiểm lại mọi điều kiện, nên đây chỉ là lớp bọc.
4. **`src/main/index.ts`** (nhật ký + quy tắc "Luôn cho phép"):
   ```ts
   broker.onDecided = (v, result, opts, by) => {
     // result "allow" kèm opts.alwaysChoice ⇒ tạo quy tắc qua dịch vụ perm-rules (phạm vi từ v.tool + cwd của phiên v.sessionId, agent v.agent), by: "island" | "phone"
     // nhật ký: result "terminal" + by "system" ⇒ DecisionResult "released"; còn lại result/by khớp DecisionLogEntry.
   };
   broker.onClosed = (v, reason) => { /* "closed" ⇒ result "terminal", by "terminal"; "expired" ⇒ result "expired", by "system" */ };
   // add(): truyền meta để thẻ có nhãn môi trường
   broker.add(sessionId, p, res, "claude", { agent: "claude", envLabel: <nhãn từ envId của phong bì hook từ xa> });
   ```
   Vì `decisionOutput` không còn đính `updatedPermissions` khi có `alwaysChoice`, island phải tự duyệt lần sau bằng quy tắc của nó (`onDecided` ghi quy tắc TRƯỚC khi hook kế tiếp tới; trong `server.ts`/`index.ts` kiểm quy tắc trước khi gọi `broker.add`).
5. **Gắn giao diện**: `App.tsx` truyền `perms = snap.permissions` (mọi phiên) thay vì lọc theo `agentSession` để hàng đợi không chôn yêu cầu của phiên khác; `AgentNotice` nhận `sessions={snap.sessions}`, `defaults={{ scope: agents.rules.defaultScope, expiry: agents.rules.defaultExpiry }}`. `AgentsTab.tsx` (M6-session) thay vòng `snap.permissions.map(<PermCard>)` bằng `<PermQueue perms sessions defaults now {...windowActions()} />`. Cân nhắc nới `SIZE.permMaxH` (340) khi có hàng đợi (hộp xác nhận cao ~220 px). CSS tự nạp (`styles/permq.css`). Đăng ký `permq` vào `NAMESPACES` là TÙY CHỌN (component dùng `permq/i18n.ts`); nếu đăng ký thì bỏ cặp `makeTq` được.
6. **Triển khai lại `hook/hook.js`** chỉ khi remote đổi; lượt này KHÔNG đổi hook.
7. **`PermissionBroker` hiện giữ tối đa `server.maxPending` (64)** kết nối; không đổi.
8. Cân nhắc đổi `DecisionResult` ghi `"expired"` khi `onClosed("expired")` và `"terminal"/by "terminal"` khi `"closed"` (đã nêu ở mục 4).

## Giới hạn và rủi ro còn lại
- **Điện thoại + lệnh nguy hiểm (rủi ro mới do yêu cầu 10.7):** liên kết vẫn là HTTP thuần trên LAN, token nằm trong URL, chưa ghép đôi (M7). Ai trên cùng mạng có URL (chụp QR, lịch sử trình duyệt) bây giờ có thể gọi `/confirm` rồi `/decide` để cho phép lệnh nguy hiểm bằng hai yêu cầu. Nonce ngăn LỠ TAY, không ngăn kẻ có URL. Tôi đề nghị bật tùy chọn `allowDanger` mặc định TẮT cho tới khi M7 có ghép đôi + cookie theo thiết bị; hiện mặc định của lớp là bật theo đúng yêu cầu. Lỗ hổng cũ (đếm sai token dùng chung, không giới hạn tốc độ `/decide`, không xoay vòng token) đã ghi ở `permission-robustness.md`; thêm: `/confirm` chưa giới hạn tốc độ riêng (tối đa 50 nonce sống cùng lúc).
- Điện thoại chỉ thấy tên file + (+n −m) với Edit/Write, không thấy diff.
- "Duyệt tất cả" không gồm kế hoạch (`ExitPlanMode`), câu hỏi, lệnh bị cắt, lệnh nguy hiểm (chặt hơn đặc tả tối thiểu). Từ chối hàng loạt gồm cả lệnh nguy hiểm và kế hoạch.
- Yêu cầu Codex: không có "Luôn cho phép" (broker đã tắt `always` cho Codex) nên bộ chọn không hiện.
- `pid` của phiên lấy từ `claudePid ?? ppid` của hook: nếu `ppid` là shell trung gian thoát ngay thì `pidAlive` sai (phiên bị coi "ended" sớm). Không kiểm chứng được nếu không có Claude Code thật và không thuộc vùng của tôi (adapter); ghi lại để M6-adapters/remote kiểm.
- Hết giờ phía island dùng đồng hồ của island (`Date.now()`); máy ngủ/đổi giờ có thể làm đếm ngược lệch, nhưng quyết định thật vẫn nằm ở hook (590 s) nên không gây allow/deny sai.
