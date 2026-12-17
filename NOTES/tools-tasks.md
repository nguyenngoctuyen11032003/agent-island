# tools-tasks: Việc cần làm (M8, Prompt 12.2 và 7.6)

Nhánh `feat/tools-tasks`. Vùng: `src/core/task-*.ts`, `src/main/tasks/**`, `src/main/features/task.ts`, `src/renderer/tasks/**`, `src/renderer/styles/tasks.css`, `tests/tasks/**`, file này. Không sửa file chung, không sửa `src/main/calendar/**`. Không thêm gói npm. Mặc định cả hai nguồn ngoài TẮT.

Quy ước: ✅ = đã chạy thật trong test (máy chủ giả `node:http` trên 127.0.0.1, không mạng thật, không tài khoản thật). ⚠️ = mã đã viết nhưng chưa thử với dịch vụ/tài khoản thật. ❌ = chưa làm.

## Đã làm

| Lớp | File | Nội dung |
|---|---|---|
| Lõi thuần | `core/task-model.ts` | `normalizeTask` (kiểm hình dạng từng phần tử), `createTask/addTask/editTask/toggleTask/removeTask`, liên kết (`linkTask`, `linkOf`, `tasksForEvent`, `tasksForFocus`, `focusTarget`), id cục bộ. Không có đồng hồ/ngẫu nhiên thật. |
| | `core/task-sort.ts` | `bucketOf`, `sortTasks`, `groupTasks`: quá hạn → hôm nay → sắp tới → không hạn; xong ở cuối. Hạn chỉ-ngày (nửa đêm địa phương) chỉ quá hạn khi ngày đã qua; hạn có giờ quá hạn ngay khi qua giờ. |
| | `core/task-merge.ts` | `mergeSource`: gộp hai chiều, khóa `(source, remoteId)`, bản `updatedAt` mới hơn thắng, xa xóa thì chỉ xóa bản sạch; bản có thay đổi chưa đồng bộ được tách thành việc cục bộ. `markPushed`. |
| | `core/task-quick.ts` | Cú pháp thêm nhanh `t <nội dung>`: tách tiêu đề và hạn, vi + en, có/không dấu (xem "Cú pháp"). |
| | `core/task-remote.ts` | Ánh xạ JSON Google Tasks / Graph To Do ↔ `TaskItem`, thân PATCH. |
| | `core/task-source.ts` | Kiểu `SourceState`/`SourceStatus` dùng chung main và renderer. |
| Main | `main/tasks/store.ts` | `tasks.json`: ghi nguyên tử, JSON hỏng/quá 2 MiB/sai hình dạng → `.corrupt-<ms>`, phần tử hỏng bị bỏ (và sao bản gốc), trần 2000 việc. |
| | `main/tasks/http.ts` | Một lời gọi REST có token: không token thì không gọi mạng; 401 thử lại một lần; 403 forbidden (hoặc hạn mức nếu thân báo `rateLimitExceeded`); 429/503 theo `Retry-After` (chờ nếu ≤ 30 s, tối đa 2 lần); 5xx và lỗi mạng lùi mũ 0,5 s, 1 s (trần 8 s). Không bao giờ ném. |
| | `main/tasks/google.ts`, `microsoft.ts` | `GoogleTasksSource` (Tasks API v1) và `MicrosoftTodoSource` (Graph `/me/todo/lists/{id}/tasks`). Nhận `fetch` và `getToken()` truyền vào. Không đăng nhập, không lưu token. |
| | `main/tasks/service.ts` | `createTaskService`: thao tác cục bộ + đồng bộ + timer. Không import electron. |
| Feature | `main/features/task.ts` | Thi hành đủ `TASK_CHANNELS`, tham số `unknown` kiểm chặt, phát `task:changed`. |
| Renderer | `renderer/tasks/{TasksPanel,TasksView,TasksSettings}.tsx`, `api.ts`, `model.ts`, `i18n.ts` | Khung việc (thêm nhanh, nhóm theo hạn, tích xong, sửa, xóa, "Bắt đầu tập trung"), trang cài đặt, i18n vi+en tự chứa. |
| CSS | `renderer/styles/tasks.css` | Tiền tố `tsk-`, chỉ `var(--ai-*)`, chỉ animate `opacity`. |

## Trạng thái kiểm chứng

| Hạng mục | | Ghi chú |
|---|---|---|
| Lõi: mô hình, sắp xếp, gộp, liên kết | ✅ | `tests/tasks/{model,sort,merge}.test.ts` |
| Cú pháp thêm nhanh vi + en (hạn tương đối, thứ, ngày, giờ, buổi, không dấu, tên người "Mai", 5g = 5 gam) | ✅ | `quick.test.ts`, 27 ca |
| Lưu `tasks.json` (nguyên tử, hỏng, quá lớn, phần tử hỏng, trần) | ✅ | `store.test.ts` |
| Adapter Google Tasks với máy chủ HTTP giả: phân trang, trạng thái xong, bỏ việc xóa, 401, 403 (thiếu scope / hạn mức), 429 `Retry-After`, 5xx, mạng đứt, JSON hỏng, thân quá lớn, trần trang, 404 danh sách, PATCH | ✅ | `google.test.ts`. Phản hồi mô phỏng theo tài liệu API, KHÔNG phải dịch vụ thật. |
| Adapter Microsoft To Do với máy chủ giả: `@odata.nextLink`, chặn nextLink sang origin lạ (không gửi token), id có `=`, PATCH | ✅ | `microsoft.test.ts` |
| Dịch vụ: không timer khi không nguồn nào bật; chu kỳ ≥ 5 phút; bật nguồn thì đồng bộ ngay và có đúng một timer; tắt thì timer biến mất; single-flight; sửa trong lúc đang kéo không bị ghi đè; đẩy 403 → `read-only`; đẩy 404 → thành việc cục bộ; xóa việc ngoài không PATCH/DELETE | ✅ | `service.test.ts` (đồng hồ và timer giả) |
| Tích hợp dịch vụ + adapter thật + máy chủ giả (không token → không request; có token → PATCH đúng) | ✅ | `service.test.ts` |
| IPC: đủ kênh, kiểm tham số, token không lọt vào kết quả/sự kiện | ✅ | `feature.test.ts` |
| Giao diện: dựng bằng `react-dom/server` (nhóm, aria, nút icon có nhãn, trạng thái, thoát HTML, vi + en, CSS chỉ token) | ✅ | `ui.test.ts`. Repo không có jsdom nên KHÔNG thử được thao tác bấm/gõ thật của `TasksPanel` (phần giữ trạng thái). |
| Thử đột biến (bỏ kiểm bẩn, bỏ `complete`, bỏ kiểm token, bỏ phân biệt 403 hạn mức, bỏ tắt timer, bỏ sàn 5 phút, bỏ kiểm origin, bỏ bỏ-qua-không-đổi) | ✅ | Mỗi đột biến làm đỏ ít nhất một test. |
| `npm run typecheck`, `tests/design-gates`, `tests/integrate/cross-check.test.ts` | ✅ | Xanh. Vùng này: **160 test / 10 file** (tests/tasks). |
| Google Tasks / Microsoft To Do THẬT (đăng nhập, đọc, PATCH, mã lỗi thực tế, định dạng ngày thực tế) | ⚠️ | Chưa thử. Xem mục dưới. |
| Hiển thị trong app thật (cửa sổ island/Cài đặt), bấm nút "Bắt đầu tập trung" nối module focus | ⚠️ | Chưa nối (việc của người tích hợp), chưa chạy app. |

## ⚠️ Quyền (scope) và đồng ý lại: CHƯA THỬ THẬT

- **Đọc** việc cần scope Tasks chỉ đọc. Mã đăng nhập lịch hiện có đã xin sẵn: Google `tasks.readonly`, Microsoft `Tasks.Read` (`calendar/oauth.ts`: `GOOGLE_READ_SCOPES`, `MS_READ_SCOPES`). Nên chỉ cần một kết nối lịch hiện có, không phải đăng nhập lại để đọc.
- **Đánh dấu xong/đổi tiêu đề/đổi hạn** (PATCH) cần scope GHI: Google `https://www.googleapis.com/auth/tasks`, Microsoft `Tasks.ReadWrite` (`GOOGLE_WRITE_SCOPES`, `MS_WRITE_SCOPES`). Người dùng đã kết nối ở chế độ chỉ đọc phải **kết nối lại với `scopes: "write"` (`ConnectOpts`) và đồng ý lại** màn hình cấp quyền. Trước đó PATCH trả 403: dịch vụ báo trạng thái `read-only`, việc xong vẫn giữ ở máy này và được đẩy lại ở lần đồng bộ sau khi đã có quyền; giao diện hiển thị chỉ dẫn kết nối lại.
- Google: API **Google Tasks API** phải được bật trong project Cloud (đã có trong hướng dẫn `NOTES/calendar-providers.md`). Thiếu thì 403 → trạng thái `forbidden` kèm chỉ dẫn.
- Chưa kiểm chứng với dịch vụ thật: `PATCH` Google có chấp nhận `completed: null` khi mở lại việc không; Graph có chấp nhận `dueDateTime: null` để xóa hạn không; hạn Google luôn là nửa đêm UTC của ngày, đọc về thành nửa đêm địa phương của cùng NGÀY (có thể lệch ngày với người ở múi giờ rất xa UTC khi hạn do máy khác đặt); Graph To Do chỉ giữ ngày hay cả giờ. Nếu thực tế khác, sửa trong `core/task-remote.ts` (một chỗ).

## Cú pháp thêm nhanh (`core/task-quick.ts`)

`stripTaskPrefix("t mua sữa")` → `"mua sữa"`; `parseQuickTask(text, now)` → `{ title, due?, hasTime? }`; `parseLauncherTask(input, now)` = cả hai (null nếu không có tiền tố `t `).

- Giờ: `17h`, `17h30`, `5 giờ chiều`, `5 giờ rưỡi`, `17:30`, `5pm`, `5:30 pm`, `5g30`. `5g` đơn lẻ KHÔNG là giờ (dễ nhầm 5 gam). Chỉ có giờ: hôm nay nếu còn ở tương lai, nếu không thì ngày mai.
- Ngày: hôm nay, ngày mai, ngày kia/mốt, thứ hai..chủ nhật (lần kế tiếp, kèm `tuần sau`/`tuần này`), tuần sau (= thứ hai tuần sau), cuối tuần, `ngày 15`, `15 tháng 12`, `15/12`, `15/12/2026`, `2026-12-15`; en: today, tomorrow, tonight, monday.., next week, `dec 15`, `15 dec`. Ngày đã qua trong năm/tháng → năm/tháng sau. Chỉ có ngày: hạn là nửa đêm địa phương (việc cả ngày).
- Buổi: sáng/trưa/chiều/tối/đêm + nay/mai (không giờ cụ thể thì 9h/12h/15h/20h/22h), tonight, tomorrow morning...
- Tương đối: `sau 3 ngày`, `2 ngày nữa`, `sau 2 giờ`, `sau 30 phút`, `in 3 days`, `in 45 min`.
- Từ nối ngay trước ngày/giờ bị bỏ khỏi tiêu đề (lúc, vào, trước, by, at, on, before, due...).
- Không hạn → cả câu là tiêu đề. Chỉ có hạn không tiêu đề → cả câu là tiêu đề, không hạn.
- Cố ý KHÔNG nhận "mai" đứng một mình (trùng tên người "Mai"): cần "ngày mai", "chiều mai" hoặc đứng sát giờ ("17h mai").
- Giới hạn: `d/m` theo thứ tự ngày/tháng của Việt Nam; `1/2` (nửa) sẽ bị hiểu là ngày 1 tháng 2. "next friday" coi như "friday". Repo trước M8 chưa có bộ phân tích ngày giờ dùng chung nên tự có bản gọn riêng; tools-remind có thể có bản riêng của nó, có thể gộp sau.

## API

### Kênh IPC (`window.island.task.invoke("<tên>", …)`)

| Kênh | Tham số | Trả về |
|---|---|---|
| `list` | không | `TaskItem[]` đã sắp |
| `add` | chuỗi (= thêm nhanh) hoặc `{ title, due?: number\|null, quick?: boolean }` | `{ ok: true, task }` hoặc `{ ok: false, error: "invalid"\|"full"\|"disabled" }` |
| `toggle` | `id`, `done?: boolean` (bỏ trống = đảo) | như trên (`not-found` nếu không có id) |
| `edit` | `id`, `{ title?, due?: number\|null }` | như trên |
| `remove` | `id` | `{ ok }`. Việc nguồn ngoài: chỉ xóa trên máy này, nhớ lại để không nhập lại, KHÔNG xóa ở Google/Microsoft |
| `link` | `id`, `{ kind: "event"\|"focus", id }` hoặc `null` (gỡ) | như `add` |
| `sources` | không | `SourceStatus[]` (`source`, `enabled`, `state`, `syncing`, `count`, `lastSyncAt?`, `detail?`, `retryAfterMs?`) |
| `sync` | `source?: "google"\|"microsoft"` | `SourceStatus[]` sau khi đồng bộ ngay |

`state`: `off` (chưa bật), `idle`, `ok`, `read-only`, `needs-login`, `forbidden`, `rate-limited`, `error`. `detail` chỉ là mã ngắn, không bao giờ có nội dung phản hồi hay token.
Sự kiện: `task:changed` với `{ reason: "local"|"sync"|"settings", count }`. Renderer nạp lại bằng `list`.

### Giao diện `TaskDeps` (`main/tasks/service.ts`, hàm `configureTasks` ở `main/features/task.ts`)

```ts
interface TaskDeps {
  /** Access token còn hạn của tài khoản đã đăng nhập cho nguồn đó, hoặc null. Tự làm mới nếu cần. */
  getTokenFor(source: "google" | "microsoft"): Promise<string | null>;
  /** Mặc định fetch toàn cục. Khuyên dùng net.fetch của Electron (proxy hệ thống). */
  fetch?: FetchLike;
}
```

Chưa gọi `configureTasks` → mọi nguồn ngoài báo `needs-login` và không gọi mạng.

### Đồng bộ

Chỉ chạy khi `tasks.enabled` và `tasks.google|microsoft` bật. Có token mới gọi mạng. Lần đầu sau khởi động hẹn 3 giây; sau đó mỗi 10 phút (sàn 5 phút, một timer duy nhất, tự biến mất khi tắt hết nguồn); bấm "Đồng bộ ngay" (`task:sync`) chạy tức thì; bật một nguồn thì đồng bộ ngay; tích xong/sửa một việc nguồn ngoài thì đẩy sớm. Mỗi nguồn một lần tại một thời điểm.
Trần: tối đa 20 danh sách, 5 trang × 100 việc mỗi danh sách, 1000 việc mỗi nguồn; vượt trần thì `complete=false` và dịch vụ KHÔNG xóa gì vì "không thấy".

## Giới hạn đã biết

- Chỉ KÉO việc có sẵn ở Google/Microsoft và ĐẨY tiêu đề/xong/hạn (phần ngày) của việc đó. Việc thêm ở máy này luôn là việc cục bộ, không tự tạo lên Google/Microsoft.
- Giờ trong hạn của việc nguồn ngoài không đồng bộ được (cả hai dịch vụ chỉ có ngày); hạn có giờ chỉ giữ ở máy này cho tới khi nguồn có bản mới hơn.
- Việc lặp lại, việc con, danh sách/nhóm, ghi chú, mức quan trọng không được đồng bộ.
- Bản mới hơn thắng theo đồng hồ: lệch đồng hồ giữa máy và dịch vụ có thể làm sai thứ tự khi hai phía sửa trong vài giây.
- `tasks.json` là văn bản thường (không mã hóa) trong `~/.agent-island/` (hoặc `AGENT_ISLAND_HOME`): tiêu đề việc có thể riêng tư; token KHÔNG bao giờ ghi vào đây.
- Không có "hoàn tác xóa". Xóa việc nguồn ngoài chỉ ẩn ở máy này (danh sách ẩn tối đa 1000 mục).
- Chưa có thông báo "đến hạn" (thuộc vùng tools-remind). `TasksPanel` không có timer: ranh giới ngày chỉ cập nhật khi nạp lại.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Cấp token** (bắt buộc để nguồn ngoài chạy). `main/index.ts`, trước hoặc sau `registerFeatures` đều được:

   ```ts
   import { net } from "electron";
   import { configureTasks } from "./features/task";
   configureTasks({
     getTokenFor: async (source) => calendarEngine.accessToken(source), // xem dưới
     fetch: (url, init) => net.fetch(url, init),
   });
   ```

   `createAccountEngine` hiện KHÔNG lộ token (`TokenManager.access(accountId)` nằm nội bộ trong `calendar/engine.ts`). Cách nối mỏng, sửa ở phía engine (file không thuộc vùng này): thêm `accessToken(provider: "google"|"microsoft"): Promise<string|null>` vào `AccountEngine`: chọn tài khoản đầu tiên của nhà cung cấp đó, `try { return await tokens.access(accountId) } catch { return null }`; trả null nếu chưa có tài khoản hoặc tài khoản đang `needs-auth`. KHÔNG log token. Tài khoản Microsoft/Google dùng chung với lịch, không thêm màn đăng nhập.
2. **Đồng ý lại để ghi**: giao diện kết nối lịch cần có lựa chọn kết nối `scopes: "write"` cho Google/Microsoft (hiện `ConnectOpts` đã hỗ trợ). Chỉ dẫn hiển thị trong `TasksSettings` trỏ người dùng tới "Cài đặt, mục Lịch".
3. **Cài đặt**: ráp `TasksSettings` vào trang "Công cụ":

   ```tsx
   import { TasksSettings } from "./tasks/TasksSettings";
   <TasksSettings vi={lang === "vi"} settings={fragment("tasks")} onSettings={(next) => setFeature("tasks", next)} />
   ```

   Component chỉ chỉnh `enabled/google/microsoft/showInToday`; `remindersEnabled/appReminders` giữ nguyên (thuộc tools-remind, truyền nguyên đối tượng nên không bị mất). Khi lưu, `features/task.ts` tự nghe `onSettings`: bật/tắt timer, đồng bộ ngay khi vừa bật nguồn.
4. **Tab/khung việc**: `<TasksPanel onFocus={(task) => …} />`. Nối focus: `const { task: name, taskId } = focusTarget(task)` (từ `core/task-model`) rồi gọi `window.island.focus.invoke("start", …)` theo hợp đồng của tools-focus (`FocusSessionState.task/taskId`); nếu muốn lưu quan hệ ngược, sau khi có id phiên gọi `window.island.task.invoke("link", task.id, { kind: "focus", id: sessionId })`. Không truyền `onFocus` thì nút không hiện.
5. **Launcher** (tools-launcher): tiền tố `t`: dùng `parseLauncherTask(input, Date.now())` (core, thuần) để xem trước "tiêu đề + hạn", rồi `window.island.task.invoke("add", { title: <phần sau "t ">, quick: true })` khi người dùng Enter. Hoặc truyền thẳng chuỗi: `invoke("add", "mua sữa ngày mai")` (chuỗi trần luôn được phân tích như thêm nhanh).
6. **Tab Hôm nay** (`TodayTab`/`today/**`): `showInToday` chỉ là cờ; dữ liệu nối bằng `task:list` (lọc `bucketOf` = `overdue`/`today` từ `core/task-sort`). Hiện `TodayTab` đọc việc từ engine lịch (`calendar/engine.ts: tasks()`, kiểu `TaskItem` của `core/calendar-types`); nếu bật cả hai sẽ trùng việc Google/Microsoft: nên chuyển TodayTab sang nguồn `task:list` khi `tasks.enabled`.
7. **CSS**: `styles/tasks.css` tự nạp qua glob của `feature-styles.*` (không import CSS trong component).
8. **Không cần** sửa `features/index.ts`, preload, `global.d.ts` (đã có sẵn `task`). Không có hook dừng dịch vụ khi thoát app (timer đã `unref`, không giữ tiến trình).
9. **Quyền riêng tư**: bản đồng bộ thật chỉ chạy khi người dùng bật nguồn. Dòng giải thích đã nằm trong `TasksSettings` và `dataNotice` của mảnh cài đặt `tasks`.
10. **Thử với tài khoản thật** (việc còn lại, ⚠️): kết nối Google và Microsoft ở chế độ ghi, đồng bộ, tích xong một việc ở app rồi kiểm tra ở Google Tasks / To Do, tích xong ở dịch vụ rồi bấm "Đồng bộ ngay", thu hồi quyền (kỳ vọng `needs-login`), tắt mạng (kỳ vọng `error`/`network`, việc cục bộ không mất).
