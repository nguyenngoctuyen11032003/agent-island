# M6-rules — Quy tắc "Luôn cho phép", phân loại nguy hiểm, nhật ký quyết định

Vùng: `src/core/danger.ts`, `src/core/perm-rules.ts`, `src/core/permission-info.ts`, `src/main/permrules/**`, `src/renderer/perm/**`,
`src/renderer/i18n/perm.ts`, `src/renderer/styles/perm.css`, `tests/perm-rules/**`, `tests/permission-info.test.ts`, `tests/hardening/danger-*.test.ts`.
Nhánh: `feat/agents-rules`. Không sửa tệp chung nào (xem "YÊU CẦU CHO NGƯỜI TÍCH HỢP").

## Đã làm

### 1. `src/core/danger.ts` — phân loại nguy hiểm theo nhóm
- `classifyDanger(command, { cwd?, home? }) → DangerReport` với 10 nhóm `DangerCategory`: `mass-delete`, `force-push`, `pipe-to-shell`, `permission-change`,
  `write-outside`, `read-secret`, `network-out`, `system-config`, `obfuscated`, `too-long`.
- `classifyToolDanger(tool, input, cwd?, home?)` cho công cụ không phải shell: Edit/Write/MultiEdit/NotebookEdit ghi ngoài dự án, vào tệp nhạy cảm hoặc cấu hình hệ thống → `write-outside`; Read/Grep/Glob vào tệp bí mật → `read-secret`. WebFetch/WebSearch không được phân nhóm (quy tắc cho hai công cụ này chỉ khớp đúng từng mục, không bao giờ rộng).
- `isDangerous(c) === classifyDanger(c).dangerous`. Mọi kiểm tra regex cũ được giữ nguyên và chỉ THÊM nhóm; không nới lỏng: `tests/hardening/danger-*.test.ts` và các test cũ vẫn xanh không sửa.
- Bộ quét theo token (hiểu nháy, toán tử chuyển hướng, `cd` trong chuỗi lệnh, tải-rồi-chạy). Đường dẫn so kiểu Windows: không phân biệt hoa thường, `\` và `/`, ổ đĩa, UNC, `..`, bí danh `~`/`$HOME`/`%USERPROFILE%`/`%TEMP%`.
  Xuất thêm `normalizeFsPath`, `isInsidePath`, `secretInText`, `MAX_ANALYZE_CHARS`.
- Chống ReDoS: giữ test thời gian 1 MB; lệnh dài hơn `MAX_ANALYZE_CHARS = 200 000` → nhóm `too-long` (nguy hiểm) mà không quét.

### 2. `src/core/permission-info.ts`
- `permissionExtras` điền `dangerInfo` (theo `cwd` của payload) và `danger = dangerInfo.dangerous`.
- `always` nay nghĩa là "island ĐỀ NGHỊ tạo quy tắc": true khi KHÔNG nguy hiểm, không có câu hỏi, không bị cắt, công cụ không phải ExitPlanMode/AskUserQuestion và công cụ thuộc danh sách được phép tạo quy tắc (Bash, PowerShell, Edit, Write, MultiEdit, NotebookEdit, WebFetch, WebSearch, Read, Grep, Glob, LS; MCP/Task thì không). Không còn phụ thuộc `permission_suggestions` của Claude.
- **THAY ĐỔI HÀNH VI**: `decisionOutput` KHÔNG còn gắn `updatedPermissions` của Claude khi `always`. Island tự giữ quy tắc của nó, không ghi vào cấu hình của agent.
  Test cũ trong `tests/permission-info.test.ts` đã sửa tương ứng (rm -rf: `always` false và `dangerInfo = {dangerous:true, categories:["mass-delete"]}`; always/updatedPermissions: nay khẳng định KHÔNG có `updatedPermissions`). Schema Codex, deny, câu hỏi giữ nguyên.

### 3. `src/core/perm-rules.ts` (thuần)
- `normalizeCommand`, `ruleFromRequest(req, choice, ctx) → {ok,rule}|{ok:false,error}`, `matchRule(rule, req, now, liveSessions)`, `ruleActive`, `needsReview`/`dueForReview`, `isSafeCommand(command, list, {cwd?})`, `evaluate({req, rules, now, live, safeList}) → {action:"ask"}|{action:"allow", by:"rule"|"safe-list", ruleId?}` (kèm `danger`).
- Lệnh nguy hiểm LUÔN hỏi và KHÔNG bao giờ tạo được quy tắc (`error: "danger"`); cũng từ chối khi: có câu hỏi, bị cắt, chứa bí mật (`"secret"`: quy tắc chỉ lưu lệnh đã che/chuẩn hóa nên lệnh có bí mật bị từ chối), công cụ không được phép, đã đủ `MAX_PERM_RULES = 200`, thiếu cwd/phiên, phạm vi rộng cho đầu lệnh nhạy cảm (rm/curl/ssh/npm install/git push/trình thông dịch…), thư mục quá rộng (gốc ổ đĩa/home).
- Khớp tiền tố chỉ cho lệnh đơn giản (không có `; & | < > \` $ ( ) { }` hay xuống dòng) và đầu lệnh không nhạy cảm; còn lại khớp đúng từng ký tự (đã chuẩn hóa khoảng trắng). `matchRule` kiểm lại nguy hiểm/cắt/câu hỏi (phòng thủ nhiều lớp), cùng agent (hoặc `any`), cùng thư mục (so kiểu Windows).
- Hạn: `session` (chỉ khi phiên còn sống), `1h`, `1d`, `forever` (đặt `remindAt = created + FOREVER_REMIND_DAYS = 30 ngày`; quá hạn nhắc → `dueForReview`, không tự gỡ).
- Danh sách an toàn (mặc định TẮT): chỉ công cụ shell; MỌI đoạn lệnh phải bắt đầu bằng một mục trong danh sách (danh sách của người dùng trống → dùng `DEFAULT_SAFE_COMMANDS`); không có `> < $( ${ \` <( >( --output`; và không nguy hiểm theo `classifyDanger`.

### 4. `src/main/permrules/` (không import electron; đường dẫn, fs, đồng hồ tiêm vào)
- `rule-store.ts` `createRuleStore({file, now, fs?})`: JSON ghi nguyên tử (tệp tạm + rename, dọn tệp tạm khi lỗi), kiểm hình dạng từng quy tắc khi đọc, tệp hỏng → đổi tên `.corrupt-<ms>` và bắt đầu rỗng; `list/get/add/revoke/setExpiry/remind/touch/endSession/prune/dueForReview/flush/lastError`. `touch` gộp ghi ≤ 1 lần/2 giây (gọi `flush()` khi thoát).
- `decision-log.ts` `createDecisionLog({dir, keepDays, enabled, now, fs?, maxBytes?})`: ndjson, mỗi dòng đã che bí mật (`core/redact`) và cắt ≤ 400 ký tự; `append/query/exportTo/clear/prune/lastError`; xoay 2 tệp `decisions.ndjson` + `decisions.1.ndjson` (mỗi tệp ≤ maxBytes/2, mặc định tổng 2 MB); tự dọn mục quá `keepDays` (mặc định 30 ngày) tối đa 6 giờ/lần ngay trong `append` (không timer); mọi lỗi ghi bị nuốt (trả null, `lastError()`), không làm hỏng luồng duyệt quyền.
- `engine.ts` `createPermEngine(...)`: NƠI DUY NHẤT quyết định tự duyệt và ghi nhật ký của quyết định tự động. `evaluate`, `record`, `recordView`, `addFromDecision`, `endSession`. Nhớ ≤ 64 yêu cầu gần nhất (TTL 30 phút, chỉ trong RAM) để `addFromDecision(view, …)` tìm lại cwd/agent/nhóm nguy hiểm từ `view`.
- `index.ts`: `createPermServices({dir, now, safeList, enabled, logEnabled, logKeepDays, home?, live?, fs?})` → `{rules, log, engine}`; tệp: `<dir>/perm-rules.json`, `<dir>/perm-log/decisions.ndjson`.

### 5. Giao diện `src/renderer/perm/` (+ `i18n/perm.ts` vi+en, `styles/perm.css`)
- `PermRulesSection` (danh sách quy tắc: công cụ, phạm vi, thư mục, agent, số lần dùng, hạn; thu hồi; đổi hạn; banner nhắc xem lại quy tắc vĩnh viễn đến hạn với "Giữ thêm 30 ngày"/"Thu hồi"; danh sách lệnh an toàn: công tắc MẶC ĐỊNH TẮT, hiện ĐỦ danh sách đang hiệu lực, tùy chỉnh/thêm/bỏ/dùng lại mặc định, mục thêm được kiểm bằng `validateSafeEntry`).
- `DecisionLogSection` (bảng, lọc theo kết quả/agent, phân trang "Xem thêm", xuất JSON, xóa có xác nhận hai lần, bật/tắt ghi và số ngày giữ).
- `PermSettings`: ghép sẵn hai phần cho Cài đặt › Agent.
- Truy cập: nhãn `aria-label` cho mọi nút/chọn, bảng có `<caption>` và `scope="col"`, vùng cuộn có `tabIndex=0`, thông báo `role=alert|status`, kết quả hiện bằng chữ (không chỉ màu), focus ring 2px, tôn trọng giảm chuyển động và forced-colors, nút ≥ 28px, tương phản chữ ≥ 4,5:1 (test tính bằng số).
- Kiến trúc để test không cần jsdom: view thuần (không hook) + bộ điều khiển `RulesStore`/`LogStore` thuần TS + cầu `window.island.perm.invoke` tiêm được (`createPermApi`).

## Kiểm chứng

Mọi lệnh chạy trong thư mục worktree (Windows 11, Node 24, vitest 3.2.7).

| Mục | Kết quả | Bằng chứng |
|---|---|---|
| Test của vùng | ✅ | `npx vitest run tests/perm-rules` → 10 tệp, **534 test** đều qua (danger-classify 311, perm-rules 47, property 2, rule-store 25, decision-log 29, engine 17, ui-model 37, ui-views 29, ui-store 22, ui-static 15) |
| Test cũ về nguy hiểm/quyền | ✅ | `npx vitest run tests/permission-info.test.ts tests/permissions.test.ts tests/codex tests/hardening tests/phone.test.ts` → 27 tệp, 700 test qua (không nới `tests/hardening/danger-*.test.ts`) |
| Toàn bộ bộ test | ✅ | `npx vitest run` → **224 tệp qua, 2 bỏ qua; 3914 test qua, 10 bỏ qua**; gồm `tests/integrate/cross-check.test.ts` (không đụng lớp CSS lõi) |
| Kiểu | ✅ | `npm run typecheck` (main + renderer) không lỗi |
| Chống ReDoS | ✅ | test thời gian 1 MB (backtick lặp, `>` lặp, nháy lặp…) < 2 s mỗi ca, trong `danger-classify.test.ts` và `tests/hardening` |
| Thuộc tính | ✅ | 2000 lệnh ghép ngẫu nhiên có mảnh nguy hiểm: không bao giờ tạo được quy tắc, `evaluate` luôn "ask" |
| Ghi đĩa | ✅ | ghi nguyên tử, tệp hỏng, lỗi ghi chèn giả (`faultyFs`): chỉ dùng thư mục tạm; không đụng `~/.claude`, `~/.codex`, `~/.agent-island` |
| Giao diện | ⚠️ | kiểm bằng render tĩnh + gọi view thuần + store với `window.island` giả. CHƯA mở app Electron thật để nhìn bằng mắt (bố cục, màu thực tế, focus ring, cỡ chữ ở island hẹp) |
| `node scripts/check-ownership.mjs` | ⚠️ | script chưa biết agent "rules" (chỉ A–H) nên không chạy được; đã tự đối chiếu `git diff --stat main...HEAD`: mọi tệp đổi đều nằm trong vùng M6-rules (không sửa tệp chung) |
| Hook thật Claude Code / Codex | ⚠️ | chưa thử với hook thật: phụ thuộc người tích hợp nối `evaluate`/`addFromDecision` vào `broker` và IPC |
| Đường dẫn Windows thật / WSL / ssh | ⚠️ | so sánh đường dẫn kiểm bằng test thuần (ổ đĩa, UNC, `..`, hoa thường); chưa thử trên máy có WSL/ổ mạng thật |
| Trình duyệt/kho thông tin đăng nhập Windows | ⚠️ | nhóm `read-secret` quét theo mẫu tên tệp/chuỗi; chưa đối chiếu với kho thật |
| CI GitHub | ⚠️ | CI của repo đang hỏng vì thanh toán (không phải do thay đổi này); chỉ có kết quả chạy cục bộ ở trên |

## API cho người tích hợp

### Dựng dịch vụ (main process, một lần khi khởi động)
```ts
import { createPermServices } from "./permrules";
const perm = createPermServices({
  dir: DATA_DIR,                                     // thư mục dữ liệu của app
  now: Date.now,
  safeList: () => getAgentsSettings().safeList,      // { enabled, commands }
  enabled: () => getAgentsSettings().enabled,        // công tắc tổng; tắt → evaluate luôn "ask"
  logEnabled: () => getAgentsSettings().decisionLog.enabled,
  logKeepDays: () => getAgentsSettings().decisionLog.keepDays,
  live: () => sessionStore.liveIds(),                // (tùy chọn) phiên đang sống cho quy tắc "session"
  home: () => os.homedir(),                          // (tùy chọn)
});
perm.rules.prune(Date.now());  perm.log.prune();     // khi khởi động
app.on("before-quit", () => perm.rules.flush());     // BẮT BUỘC: ghi nốt `touch` đang gộp
```

### Luồng quyết định
1. Hook gửi PermissionRequest → `const d = perm.engine.evaluate({ sessionId, agent, tool, input: tool_input, cwd, project?, env? })`.
   - `d.action === "allow"` → trả ngay `decisionOutput(...)` allow cho hook (engine đã ghi nhật ký `auto-rule`/`auto-safe` và đếm lần dùng). KHÔNG đưa vào `broker`.
   - `d.action === "ask"` → `broker.add(...)` như cũ (thẻ có `view.dangerInfo`, `view.danger`, `view.always`).
2. Người dùng bấm "Luôn cho phép" (island hoặc điện thoại) với `{scope, expiry}`: `const r = perm.engine.addFromDecision(view, choice, "island"|"phone")`.
   `r.ok` → tạo quy tắc rồi trả allow cho hook (quyết định này ghi nhật ký `allow` do island); `!r.ok` → vẫn trả allow MỘT LẦN (không tạo quy tắc) và báo lý do (`r.error`: `danger|question|truncated|secret|tool-not-allowed|limit|store-full|no-target|no-cwd|no-session|bad-choice|broad-sensitive|dir-too-broad|bad-dir|scope-unsupported|unknown-request`).
3. Mọi quyết định còn lại → `perm.engine.recordView(view, result, by)`: allow/deny thủ công (`allow`/`deny`, `island`|`phone`), trả lời ở terminal (`terminal`/`terminal`), thẻ đóng (`closed`), hết giờ (`expired`/`system`), trả về terminal khi tắt app (`released`/`system`).
4. Phiên kết thúc → `perm.engine.endSession(sessionId)` (xóa quy tắc `session` của phiên).

### IPC `perm:*` (kênh = `PERM_CHANNELS`; UI gọi `window.island.perm.invoke(name, ...args)`)
| kênh | xử lý ở main |
|---|---|
| `rules` | `perm.rules.list()` |
| `ruleRevoke(id)` | `perm.rules.revoke(id)` |
| `ruleExpiry(id, expiry)` | `perm.rules.setExpiry(id, expiry, Date.now())` (kiểm `expiry` thuộc `session|1h|1d|forever` trước) |
| `ruleRemind(id)` | `perm.rules.remind(id)` |
| `log(q)` | `perm.log.query(q)` (UI gửi `{limit, before?, result?, agent?}`) |
| `logExport` | chọn đường dẫn (Downloads hoặc hộp thoại lưu) → `perm.log.exportTo(path)` → `{ok, path, count}` |
| `logClear` | `perm.log.clear()` (số dòng đã xóa) |
| `safeList` | `settings.features.agents.safeList` đã gộp với mặc định |
| `decideBatch` | thuộc vùng hàng đợi, không phải vùng này |

### Giao diện
```tsx
import { PermSettings } from "../perm";            // trong Cài đặt › Agent
<PermSettings lang={lang} settings={settings} setFeature={setFeature} setMsg={setMsg} saveFailMessage={t("saveFail")} />
```
Hoặc dùng riêng `PermRulesSection` (+ `safeList`, `onSafeList`) và `DecisionLogSection` (+ `settings`, `onSettings`). Cả hai nhận `api?: PermApi` để tiêm cầu IPC (mặc định `window.island.perm`). `mergeSafeList`/`mergeLogSettings` gộp giá trị thô với mặc định.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Vùng M6-rules không sửa tệp chung. Cần làm ở phía tích hợp:

1. **i18n**: trong `src/renderer/i18n.ts` đăng ký namespace `perm`:
   `import perm from "./i18n/perm";` rồi thêm vào `NAMESPACES` (cùng cách `ent`). Giao diện hiện tra thẳng từ từ điển (`makeTp`) nên vẫn chạy khi chưa đăng ký, nhưng đăng ký để lớp i18n lõi (kiểm khóa vi/en) thấy.
2. **CSS**: `src/renderer/styles/perm.css` được nạp theo cơ chế glob hiện có của Cài đặt (như `ent.css`). Nếu cơ chế nạp khác, thêm `import "./styles/perm.css"` ở nơi nạp CSS của tab Cài đặt. Mọi lớp bắt đầu bằng `.perm-`.
3. **preload + `global.d.ts`**: thêm namespace `perm` (kênh `PERM_CHANNELS`) vào `IslandNsName`/`window.island` để `window.island.perm.invoke("rules")` có kiểu. Giao diện hiện dùng cầu bằng kiểu cục bộ (`perm/api.ts`) nên không phụ thuộc việc này nhưng thiếu cầu thì phần UI chỉ hiện trạng thái lỗi "Không tải được".
4. **`features/perm.ts` (main)**: đăng ký các handler `perm:*` theo bảng IPC ở trên; kiểm kiểu từng đối số (id là chuỗi, `expiry` thuộc tập cho phép, `q.limit` số…); `logExport` KHÔNG ghi vào đường dẫn do renderer gửi (main tự chọn Downloads hoặc hộp thoại).
5. **`settings-fragments/agents.ts`**: kiểm `safeList` (`enabled` boolean, `commands` mảng chuỗi ≤ 100 mục, mỗi mục ≤ 60 ký tự — UI cũng kiểm nhưng main là chốt cuối) và `decisionLog` (`enabled` boolean, `keepDays` 1..365). Lưu CẢ nhóm mỗi lần (UI gửi nguyên `safeList` hoặc `decisionLog`).
6. **Broker/hàng đợi**: gọi `evaluate` TRƯỚC `broker.add`; khi `allow` không đưa vào hàng đợi. `PermissionView` cần mang `dangerInfo` (thẻ hiện nhóm nguy hiểm) và `agent`/`envLabel` (để `addFromDecision`/`recordView` ghi đúng). `view.always` nay là "island đề nghị tạo quy tắc": nút "Luôn cho phép" dùng `view.always`, chọn `{scope, expiry}`, rồi gọi `addFromDecision`.
7. **Gọi `engine.recordView`** ở MỌI điểm kết thúc của thẻ (allow/deny thủ công, terminal, đóng, hết giờ, trả về terminal) và `engine.endSession` khi phiên kết thúc. Nếu không, nhật ký thiếu mục.
8. **`decisionOutput`**: không còn `updatedPermissions`. Nếu người tích hợp đang truyền `permission_suggestions` của Claude vào đâu đó, bỏ đi; không thể quay lại gắn vào đầu ra (đó là cách agent ghi quy tắc vào cấu hình riêng của nó — mục tiêu là island giữ quy tắc).
9. **Thoát app**: `perm.rules.flush()`.
10. **Công tắc tổng**: `enabled()` của engine nên nối với `settings.features.agents.enabled`; danh sách an toàn có công tắc riêng (`safeList.enabled`, mặc định TẮT).

## Giới hạn

- **Phân loại nguy hiểm là LỚP CẢNH BÁO, KHÔNG phải ranh giới bảo mật.** Nó dựa trên phân tích văn bản của lệnh; shell, biến môi trường, alias, tệp script đã có sẵn trên đĩa, lệnh tạo ra lúc chạy… có vô số cách vượt. Mục tiêu: bắt các trường hợp phổ biến và các mẫu che giấu thường gặp, rồi LUÔN hỏi người dùng. Người dùng vẫn là chốt cuối. Không dùng nó để cho phép chạy mã không tin cậy.
- Nhóm `read-secret` là phỏng đoán theo tên tệp/chuỗi (`.env`, khóa SSH, token…): có thể bỏ sót bí mật đặt tên lạ và có thể cảnh báo thừa.
- Quy tắc không lưu lệnh có chứa bí mật (bị từ chối, `secret`); quy tắc rộng (`tool-project`/`tool-dir`) bị từ chối cho đầu lệnh nhạy cảm đã biết nhưng danh sách này không thể đầy đủ.
- Danh sách an toàn chỉ nhận lệnh "đơn giản" và không thuộc nhóm nhạy cảm; mục có đối số nguy hiểm vẫn bị `classifyDanger` chặn từng lần.
- `engine` nhớ yêu cầu để `addFromDecision(view, …)` tìm lại: chỉ 64 yêu cầu/30 phút trong RAM; thẻ để quá lâu mới bấm "Luôn cho phép" sẽ báo `unknown-request` (vẫn trả allow một lần).
- Nhật ký chỉ lưu trên máy, đã che bí mật và cắt ≤ 400 ký tự nhưng che bằng mẫu nên không hứa che 100%. Trần tổng 2 MB; mục cũ bị xoay/xóa.
- Quy tắc `session` chỉ có hiệu lực khi người tích hợp cấp `live()`; không có `live` thì coi như phiên còn sống (chỉ kết thúc khi gọi `endSession`).
- Chưa thử với hook thật Claude Code / Codex, chưa xem giao diện trong app Electron thật (xem bảng Kiểm chứng).
