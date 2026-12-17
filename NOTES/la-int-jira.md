# la-int-jira — connector Jira và Linear (M9, Prompt 13.4)

Nhánh `feat/la-int-jira`. Hai connector nội bộ, mặc định TẮT, CHỈ ĐỌC, token của người dùng, poll theo chu kỳ, dùng chung một lõi poll.

## Đã làm
- Connector `jira`: `createJiraConnector(getConfig: () => LaJiraSettings): LaConnector` (`src/main/la-int/jira/connector.ts`).
- Connector `linear`: `createLinearConnector(getConfig: () => LaLinearSettings): LaConnector` (`src/main/la-int/linear/connector.ts`).
- Lõi thuần (không import electron): `src/core/lai-jira-poll.ts` (timer/lùi dần/timeout/giới hạn, dùng chung cả Linear), `lai-jira-map.ts` (`mapJiraIssues`), `lai-linear-map.ts` (`mapLinearIssues`, `inspectLinear`, `LINEAR_QUERY`), `lai-jira-work.ts` (dựng activity danh sách + cảnh báo), `lai-jira-url.ts` (`parseJiraBaseUrl`), `lai-jira-text.ts` (làm sạch văn bản, ngày).
- Giao diện cài đặt: `JiraSettings`, `LinearSettings` (+ `…View` thuần để test), `TokenField`, `createSecretApi`, i18n vi+en tự chứa, CSS `src/renderer/styles/la-int-jira.css` (lớp `lij-`, tự nạp).

## Nguồn đã xác minh (ngày 2026-12-17)
- Jira: `/rest/api/3/search` cũ đã gỡ khỏi Jira Cloud, endpoint hiện hành `GET|POST /rest/api/3/search/jql` (Atlassian KB "Run JQL search query using Jira Cloud REST API", https://confluence.atlassian.com/display/JIRAKB/Run+JQL+search+query+using+Jira+Cloud+REST+API). RFC-61 (https://community.developer.atlassian.com/t/rfc-61-evolving-search-capabilities-addressing-scalability-with-a-new-enhanced-search-api/83027): mặc định chỉ trả `id` nên PHẢI xin `fields`; phân trang bằng `nextPageToken` (thay `startAt`); JQL không có điều kiện (chỉ `ORDER BY`) bị 400. Xác thực Basic `email:apiToken` theo ví dụ `--user` của KB.
  Trang tham chiếu chính thức `developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search` quá dài, công cụ đọc trang chỉ nhận phần cắt cụt nên KHÔNG đối chiếu được từng tham số GET ở đó: tên tham số `jql`, `fields`, `maxResults` lấy từ KB/RFC, dạng phản hồi `{issues:[{key,fields:{…}}],nextPageToken?,isLast?}` từ RFC + kinh nghiệm cộng đồng. ⚠️ Chưa thử với Jira thật.
- Linear: endpoint `https://api.linear.app/graphql`; khóa API CÁ NHÂN gửi nguyên văn `Authorization: <khóa>` KHÔNG có `Bearer`; chỉ token OAuth mới dùng `Authorization: Bearer <token>` (https://linear.app/developers/graphql). `orderBy: updatedAt` và `first` (https://linear.app/developers/pagination); bộ lọc `state.type` với `in`/`nin` (https://linear.app/developers/filtering, trang chỉ minh họa `eq`/`in`; `nin` suy từ danh sách bộ so sánh chuỗi). Schema `User.assignedIssues` nhận `filter`, `orderBy`, `first`, `includeArchived` (Apollo Studio, đồ thị công khai của Linear). Giới hạn tốc độ: HTTP 429, mã `RATELIMITED`, header `Retry-After` (giây) (https://linear.app/developers/rate-limiting). Tài liệu KHÔNG nêu cách báo lỗi xác thực → connector coi 401/403 HOẶC `errors[].extensions.{type,code}` chứa authentication/forbidden/unauthor là sai token.

## Hành vi
- `start(deps)` không chặn: poll đầu chạy ngay (không đợi), rồi cứ sau mỗi lần XONG một chu kỳ `pollMin` phút (kẹp `LA_POLL_MIN..MAX`, rác → 5). Đúng MỘT timer (chuỗi `setTimeout`, không `setInterval`), một yêu cầu tại một thời điểm.
- Timeout 15 s bằng `AbortController`, có đua thêm với tín hiệu hủy (fetch không nghe tín hiệu vẫn bị cắt). Thân phản hồi ≤ 1 MB (đọc luồng, quá thì hủy). Redirect `manual`: 3xx → `fail` (không đi theo).
- 401/403 → `deps.fail("<Dịch vụ>: token/quyền không hợp lệ")`, gỡ activity, NGỪNG poll. 429 → chờ `Retry-After` (kẹp 1 s..1 giờ; thiếu thì lùi dần). 5xx/408/lỗi mạng/JSON hỏng/quá lớn → lùi dần 15 s, 30 s, 60 s… trần = max(5 phút, chu kỳ). Các 4xx khác (400 JQL sai, 404 sai địa chỉ) → `fail` kèm mã HTTP, ngừng. Thiếu/sai cấu hình (baseUrl không https/có `user:pass@`/`file:`, email lạ, thiếu token) → `fail`, KHÔNG gọi mạng.
- Hiển thị: `jira:assigned` / `linear:assigned` (kind `list`, "Jira: N việc", `N+` nếu còn trang sau; ≤ 8 dòng "KEY tiêu đề" + hạn: "hôm nay", "ngày mai", "DD/MM", "quá hạn n ngày"; sắp theo hạn tăng dần, không hạn ở cuối giữ thứ tự gốc), `jira:due` / `linear:due` (kind `alert`, "N việc đến hạn hôm nay" / "N việc quá hạn" / ghép cả hai; tone `warn`, có quá hạn thì `danger`). Hết việc → gỡ activity. `privacy: "private"`, `priority: "normal"`, `expiresIn = 2 × chu kỳ` giây (connector chết thì activity tự biến mất; khi lùi dần lâu hơn 2 chu kỳ activity cũng biến mất, chủ ý: không hiện dữ liệu cũ).
- Văn bản: loại ký tự điều khiển/đổi chiều chữ, gộp khoảng trắng, cắt theo code point (nhãn ≤ 60, giá trị ≤ 20), mọi activity ≤ 4 KB kể cả ký tự 4 byte. Chống `__proto__` (chỉ đọc thuộc tính riêng của JSON.parse, không gộp đối tượng).
- Log chỉ chứa câu cố định + mã HTTP/mã lỗi push; không bao giờ URL, header, email, token, nội dung/ thông báo lỗi gốc (có test).
- Ngày "hôm nay" tính theo múi giờ máy (`mapJiraIssues(json, now, tzOffsetMin?, expiresInSec?)`, `tzOffsetMin` dương = đông UTC, 420 = UTC+7).

## Test (`tests/la-int-jira/**`: 77 test)
`map.test.ts` (ánh xạ, múi giờ, ≤ 8 dòng, ký tự độc, `__proto__`, 4 KB, JSON lạ, Linear + `inspectLinear`), `url.test.ts` (baseUrl độc), `connector.test.ts` (fetch giả có kịch bản 200/401/403/429+Retry-After/500/lỗi mạng/JSON hỏng/treo→timeout bằng đồng hồ giả/khổng lồ/redirect; header xác thực; token không lọt log/URL; một timer; không chồng yêu cầu; ngừng sau 401; `stop()` sạch; chu kỳ), `realnet.test.ts` (✅ chạy thật: `fetch` thật tới máy chủ HTTP giả 127.0.0.1 cổng 0 qua lõi poll — 200, luồng vô hạn bị cắt ở 1 MB, `stop()` đóng kết nối, 401), `ui.test.ts` (i18n vi/en, aria-label, ô token không có value, nhóm `la` được giữ nguyên, CSS chỉ `lij-`). Ghi chú: test chính dùng fetch giả vì baseUrl phải https; test mạng thật dùng lõi poll với `http://127.0.0.1`.
Đã chạy: `tests/la-int-jira` 77/77 ✅; `tests/design-gates tests/a11y tests/integrate` 190/190 ✅; `npm run typecheck` ✅.

## Chưa thử thật ⚠️
CHƯA thử với Jira/Linear thật (không có và không được dùng token thật). Bước thử tay cho người dùng (dùng token RIÊNG, quyền tối thiểu chỉ đọc):
1. Jira: tạo API token ở trang quản lý API token của tài khoản Atlassian. Linear: tạo khóa API cá nhân (Settings › Security & access), nếu được chỉ cấp quyền đọc.
2. Cài đặt › Live Activity: bật cổng; mở trang tích hợp, nhập `https://<site>.atlassian.net`, email, JQL (mặc định `assignee = currentUser() AND resolution = Unresolved ORDER BY duedate ASC`), dán token, Lưu; bật Jira. Với Linear chỉ cần dán khóa và bật.
3. Trong vài giây island phải có activity "Jira: N việc" (tab Live); tạo việc có hạn hôm nay để thấy "N việc đến hạn hôm nay". Thử token sai: connector phải tắt với lý do "token/quyền không hợp lệ" và không còn poll. Xác nhận trên Linear rằng khóa gửi không `Bearer` chạy được và lỗi sai khóa quả là HTTP 401 hay 400 + `errors` (connector xử lý cả hai).
4. Ghi chú chưa kiểm: token Atlassian có phạm vi (scoped) có thể buộc gọi qua `https://api.atlassian.com/ex/jira/<cloudId>` thay vì địa chỉ site; baseUrl cho phép có đường dẫn nên có thể dùng được nhưng chưa thử. Jira Data Center/Server không có `/search/jql` (chỉ hỗ trợ Jira Cloud).

## Giới hạn
Chỉ lấy tối đa 20 việc/lần (Linear: 20 việc cập nhật gần nhất, không phân trang tiếp); chỉ trang đầu. Chuỗi hiển thị của activity (tiêu đề, "quá hạn…") là tiếng Việt cố định theo đặc tả. Không tự làm mới khi người dùng đổi cấu hình giữa chừng ngoài chu kỳ kế tiếp: supervisor nên `stop()`/`start()` khi cài đặt connector đổi (chu kỳ đọc lại `getConfig()` mỗi lần poll; baseUrl/email/JQL/token cũng đọc lại mỗi lần poll).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. Đăng ký connector ở main (khi tạo supervisor), mỗi connector chỉ `start` khi `settings.la.enabled && integrations.<id>.enabled`:
```ts
import { createJiraConnector } from "./la-int/jira";
import { createLinearConnector } from "./la-int/linear";
const connectors = { jira: createJiraConnector(() => store.get().features.la.integrations.jira), linear: createLinearConnector(() => store.get().features.la.integrations.linear) };
```
   `start()` KHÔNG đợi poll đầu (không treo supervisor). Sau `deps.fail(...)` connector tự ngừng poll và gỡ activity; supervisor gọi `stop()` rồi khởi động lại theo `LA_CONNECTOR_MAX_RESTARTS`. Nên `stop()`+`start()` khi cài đặt của connector đổi.
2. Kênh `la:setSecret/hasSecret/clearSecret` với `{connector, name:"token"}` phải ánh xạ tới khóa kho bí mật `la.jira.token` và `la.linear.token` (đúng hai khóa connector đọc: `JIRA_SECRET_KEY`, `LINEAR_SECRET_KEY`). Không bao giờ trả giá trị.
3. `deps.push` của builtin: mỗi lần poll connector đẩy tối đa 2 activity cùng lúc (`<id>:assigned`, `<id>:due`); cần `maxPerPlugin` ≥ 2 cho `builtin:jira`/`builtin:linear` và giới hạn `maxUpdatesPerSec` không làm rớt (2 lần/giây là vừa đủ). Nếu bị `rate_limited`, connector chỉ log mã và thử lại ở chu kỳ sau.
4. Trang Cài đặt (ràng buộc nhóm `la` đủ vì gộp nông):
```tsx
import { JiraSettings } from "./la-int/jira";
import { LinearSettings } from "./la-int/linear";
<JiraSettings vi={vi} settings={features.la} onSettings={(n) => setFeature("la", n)} />
<LinearSettings vi={vi} settings={features.la} onSettings={(n) => setFeature("la", n)} />
```
   `settings` là CẢ nhóm `features.la`; CSS `styles/la-int-jira.css` tự nạp. Hai component dùng `window.island.la.invoke("setSecret"|"hasSecret"|"clearSecret", {connector, name:"token", value?})`.
5. Không cần sửa `m9-types.ts`/mảnh cài đặt: `urlOr` của mảnh `la` đã chỉ nhận https cho `jira.baseUrl`; connector kiểm lại.
