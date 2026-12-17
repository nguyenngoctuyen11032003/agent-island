# M6-assistant — Riêng tư và an toàn của Trợ lý (mục 10.6)

Nhánh `feat/agents-assistant`. Vùng: `src/core/prompt-guard.ts`, `src/core/actions.ts`, `src/main/modules/assistant.ts`, `src/main/chat*.ts`,
`src/main/providers/**`, `src/renderer/assistant/**`, `src/renderer/i18n/assistant.ts`, `src/renderer/styles/assistant-privacy.css`, `tests/…` tương ứng.
Không file chung nào bị sửa. Nhánh này CHƯA nối vào ứng dụng: các việc nối nằm ở "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

## Bảng kiểm toán hiện trạng

| # | Hạng mục (10.6) | Trước khi làm | Kết luận |
|---|---|---|---|
| 1 | Lọc dữ liệu nhạy cảm trước khi vào ngữ cảnh | Chỉ `redact()` (token/khóa/"mật khẩu: …") áp lên **câu hỏi hiện tại**. Tin cũ của hội thoại (`past`), OTP, số thẻ, CCCD, IBAN, mã khôi phục **không** được che; kênh API/CLI đều gửi nguyên `past`. | **Thiếu → đã sửa**: `sanitizeForModel` áp lên mọi nguồn trong `composeOutgoing` |
| 2 | "Sẽ gửi: …" + bật/tắt nguồn | Chưa có. Trạng thái agent kèm mặc định, không công tắc từng lượt; lịch tự kèm theo từ khóa, người dùng không thấy. | **Thiếu → đã làm** (dịch vụ + giao diện + test lệch) |
| 2b | Tin hộp thư vào ngữ cảnh | Đã kiểm `src/main/inbox/**` và `modules/assistant.ts`: **không có đường nào** đưa dữ liệu hộp thư vào trợ lý (đúng quy tắc riêng tư mặc định). | **Đạt**; dựng sẵn điểm nối có điều kiện (xem dưới) |
| 3 | Quyền hạn CLI | Claude: `--tools ""` (hoặc chỉ WebSearch/WebFetch), `--strict-mcp-config`, `--disable-slash-commands`, không lưu phiên. Codex: `-s read-only`, `approval_policy="never"`, `--ignore-user-config`, `--ignore-rules`, `--ephemeral`, tắt hooks/plugins/apps/browser/computer_use/memories. Không cờ nới quyền. Không có test chặn cờ nới quyền, không có cách hiển thị quyền thực sự. | **Đạt phần lớn**; thêm phòng thủ nhiều lớp + `describeProviderSafety` + test fuzz cờ. **Còn rủi ro**: Codex vẫn có công cụ shell đọc được tệp (xem "Giới hạn") |
| 4 | Hành động có tác dụng ngoài | 7 loại (`remind/ask/timer/note/agent/open/search`) đều chỉ thành thẻ "pending"; chạy qua `ChatController.decide` lấy dữ liệu **từ kho, kiểm tra lại**, đánh dấu trước khi chạy (không chạy hai lần). Không có loại gửi tin / email / tạo sự kiện. | **Đạt**. Thêm: bảng chính sách bắt buộc `confirm: true` (thêm loại mới mà quên khai báo = lỗi biên dịch), chặn ký tự đảo chiều/vô hình trong văn bản thẻ, test tiêm lệnh. Không hành động nào tự chạy. |
| 5 | Streaming / Dừng / lỗi + Thử lại | Có đủ: `chat:stream` gộp 40 ms, nút Dừng giữ phần đã nhận, thẻ lỗi theo mã với Thử lại / Thử bằng provider kia, `errors.ts` phân loại, cài đặt `hint` lệnh đăng nhập. | **Đạt**; lấp 2 khoảng trống thật: (a) hướng dẫn từng bước + nút sao chép lệnh; (b) **độ trễ**: sau 60 s im lặng mỗi lượt hỏi phải chờ dò lại CLI (2 tiến trình) → nay dùng bản dò cũ ngay, làm mới ở nền |

## Đã làm

- `src/core/prompt-guard.ts` (thuần, dùng được ở main lẫn renderer)
  - `sanitizeForModel`: OTP/mã xác thực (Việt/Anh, có/không dấu, 4–8 số, kiểu `123 456`, cả "mã … số" lẫn "số … is your code"), mật khẩu (`mật khẩu: x`, `mật khẩu wifi nhà là x` — dạng "là/is" chỉ che khi giá trị trông như mật khẩu), mã khôi phục (sau từ khóa "recovery/backup/mã dự phòng…" và dạng `XXXX-XXXX-XXXX` hoa/số), số thẻ (Luhn **và** đầu số của một mạng thẻ, hoặc Luhn + từ khóa thẻ ở cạnh — tránh nhầm mã đơn hàng/dấu thời gian), CCCD/CMND 9/12 số + SSN + hộ chiếu (cần từ khóa), IBAN (mod 97), token/khóa (bọc `redact.ts`, phân `token` / `secret-key`).
  - Dấu che là ký tự vùng riêng trong lúc xử lý rồi đổi thành chữ `[đã che: …]`; `redact.ts` chạy theo từng đoạn nên không nuốt dấu che (trước khi sửa, `mật khẩu: [đã che…]` bị biến thành `*** che: …]`). Chạy lại trên kết quả không đổi gì (idempotent).
  - `composeOutgoing` / `buildOutgoingPreview`: **một** hàm ghép lời nhắc cho cả gửi thật lẫn xem trước.
- `src/main/chat-context.ts` (thuần): `buildParts` quyết định nguồn nào được **đọc** và gửi; `describeSources`; `sanitizeChoice`; `setInboxContextSource`.
- `modules/assistant.ts`: `converse` ghép bằng `composeOutgoing(buildParts(...))`; thêm `preview()`, `safety()`; `ask`/`send`/`buildRequest`/`cliPrompt` (đường cũ) cũng qua bộ lọc.
- `chat-controller.ts`: `context` đi cùng tham số thứ 4 của `chat:send`/`chat:regenerate` (đã làm sạch), `ChatController.preview()`.
- `providers/safety.ts`: `describeProviderSafety`, `unsafeReasons` (bảng trắng cờ/khóa `-c`).
- `claude-cli.ts`: thêm `--disallowedTools Bash,Edit,Write,NotebookEdit,Task,Agent,PowerShell,MultiEdit` (cờ có trong `claude --help` 2.1.348).
- `cli-base.ts`: `Detector.getFast()` (làm mới bản dò ở nền), dùng khi gửi.
- `actions.ts`: `ACTION_POLICY`, `requiresConfirmation`, `hasExternalEffect`, `clean` bỏ ký tự đảo chiều/vô hình.
- Giao diện: `OutgoingRow.tsx` (hàng "Sẽ gửi", thu gọn được, `aria-expanded`, hộp kiểm có nhãn, bàn phím), `ErrorSteps.tsx`, `SafetyPanel.tsx`, `outgoing-model.ts`, i18n vi+en, CSS `asp-*` (giảm chuyển động, tương phản có test).

## Kiểm chứng

| Hạng mục | Kết quả |
|---|---|
| `npm run typecheck` | ✅ |
| Test vùng này: `tests/prompt-guard`, `tests/providers`, `tests/assistant*.test.ts`, `tests/assistant-ui`, `tests/chat-*.test.ts`, `tests/actions.test.ts` | ✅ 313/313 (27 file) |
| Toàn bộ `npx vitest run` | ✅ 3500 pass, 1 fail: `tests/inbox/store-bench.test.ts` (p95 57,8 ms > ngưỡng 50 ms; không đụng `src/main/inbox`, cũng đỏ khi chạy riêng — phụ thuộc máy) |
| `tests/integrate/cross-check.test.ts` (không trùng CSS lõi, không trùng IPC) | ✅ |
| ReDoS: 11 mẫu 1 MB (chữ số liền, "otp otp…", "mật khẩu …", gạch, IBAN giả…) | ✅ mỗi mẫu < 2 s (đo 40–420 ms; chậm nhất là 1 MB "1 1 1 …") |
| Đối số CLI không nới quyền với hàng chục nghìn tổ hợp model/effort/system/cwd chứa chuỗi độc hại (claude và codex); bộ phát hiện bắt 19 kiểu cờ xấu | ✅ |
| `claude --help` 2.1.348: `--tools`, `--disallowedTools`, `--permission-mode`, `--setting-sources`… tồn tại; dựng đúng danh sách đối số mới rồi để commander báo lỗi ở cờ cuối (`--output-format bogus`) → mọi cờ trước đó được nhận | ✅ (chỉ phân tích đối số, không gọi mô hình) |
| `codex exec --help` 0.166.0 + `codex features list` | ✅ đối chiếu; xem phát hiện về `unified_exec` |
| Chạy `claude -p` / `codex exec` thật với đối số mới | ⚠️ KHÔNG chạy (tốn token, ngoài phạm vi): `--disallowedTools` mới thêm chưa được thử với mô hình thật |
| Giao diện trong Electron thật (hàng "Sẽ gửi", đọc bằng trình đọc màn hình, màu ở 6 theme) | ⚠️ chỉ kiểm bằng dựng `react-dom/server` + test tương phản số học; chưa mở ứng dụng, chưa NVDA |
| `chat:preview`, `chat:safety`, nối hộp thư | ⚠️ chưa nối (chờ người tích hợp); giao diện tự ẩn khi kênh chưa có |

### Lỗi thật tìm được (đỏ trước, rồi sửa)

1. **Tin cũ gửi nguyên văn cho CLI/API**: `converse` chỉ `redact(question)`; `o.past` (mọi tin trước của hội thoại, cả người dùng lẫn trợ lý) đi thẳng — OTP/thẻ/CCCD gõ ở lượt trước bị gửi lại ở mọi lượt sau. Test `tests/assistant-privacy.test.ts › câu hỏi, tin cũ, trạng thái agent đều được che` (đã đỏ trước khi chuyển sang `composeOutgoing`).
2. **Dấu che bị `redact.ts` nuốt**: `mật khẩu: [đã che: mật khẩu]` → `mật khẩu: *** che: mật khẩu]` (mẫu tiếng Việt của redact ăn giá trị đầu tiên, kể cả dấu che). Test `dấu che không bị redact.ts nuốt…` đỏ → sửa bằng dấu hiệu tạm + redact từng đoạn.
3. **Mã khôi phục bắt nhầm số thẻ** `4111-1111-1111-1111` (4 nhóm hoa/số) → sửa thứ tự (thẻ trước).
4. **Ký tự đảo chiều / vô hình trong thẻ xác nhận**: `validateAction` chỉ bỏ ký tự điều khiển, nên `U+202E` (đảo chiều chữ) hay `U+200B` lọt vào văn bản đề xuất và có thể làm thẻ hiển thị khác với thứ sẽ chạy. Test `ký tự đảo chiều/vô hình…` đỏ → sửa `clean`.
5. **Độ trễ mỗi lượt hỏi sau 60 s im lặng**: `run()` gọi `Detector.get()` hết hạn → chờ chạy `--version` + trạng thái đăng nhập (hai tiến trình) trước khi hỏi. Test `quá hạn 60 s…` đỏ (treo tới 5 s timeout) → `getFast()` xanh. Cache xấu (chưa cài/chưa đăng nhập) vẫn dò lại đồng bộ.
6. **Phát hiện sai giả định (đã thu hồi)**: định tắt công cụ shell của Codex bằng `--disable shell_tool --disable unified_exec`. `codex features list` cho thấy `shell_tool` tắt được nhưng `unified_exec` (đường chạy lệnh thứ hai) vẫn `true` dù có `--disable unified_exec` → không tắt hẳn được ở 0.166.0. Đã **không** thêm cờ nào vào danh sách khóa (khỏi hứa điều không giữ được); `describeProviderSafety("codex")` mô tả trung thực "shell còn bật, ĐỌC được tệp".

## API cho người tích hợp (chữ ký chính xác)

```ts
// src/core/prompt-guard.ts
type RedactionKind = "otp" | "password" | "recovery-code" | "card" | "token" | "secret-key" | "id-number" | "iban"; // "iban" thêm so với yêu cầu gốc
interface Redaction { kind: RedactionKind; count: number }
function sanitizeForModel(text: string, opts?: { disable?: readonly RedactionKind[] }): { text: string; redactions: Redaction[] };

interface OutgoingItem { id: "history" | "question" | "agents" | "calendar" | `inbox:${string}` | `attachment:${string}`; label: string; chars: number; redactions: Redaction[]; included: boolean; reason?: "off" | "not-relevant" | "not-selected" | "inbox-opt-out" | "empty"; sample?: string }
function buildOutgoingPreview(parts: OutgoingParts): { items: OutgoingItem[]; total: number };   // total = tổng ký tự thực sự gửi
function composeOutgoing(parts: OutgoingParts): { messages: Array<{ role: "user" | "assistant"; content: string }>; items: OutgoingItem[]; total: number };
interface ContextChoice { agents?: boolean; calendar?: boolean; inbox?: string[] }

// src/main/providers/safety.ts
function describeProviderSafety(id: "claude" | "codex", opts?: { web?: boolean; args?: readonly string[] }):
  { sandbox: "read-only" | "restricted" | "unknown"; tools: string[]; webSearch: boolean; note: string; violations: string[] };
function unsafeReasons(args: readonly string[]): string[];

// src/main/chat-context.ts
function setInboxContextSource(s: InboxContextSource | null): void;
interface InboxContextSource {
  list(): Array<{ id: string; label: string; sensitive?: boolean }>;           // chỉ id + nhãn ngắn
  read(ids: string[]): Array<{ id: string; label?: string; text: string }>;    // chỉ gọi cho id người dùng đã chọn
}
// modules/assistant.ts (trên module trả về bởi createAssistant)
preview(o: { question: string; past?: Array<{role; content}>; context?: ContextChoice }): { items; total; sources: SourceInfo[] };
safety(): Record<"claude" | "codex", ProviderSafety>;
// ChatController
preview(convId: string | null, text: string, context?: unknown): (OutgoingPreview & { sources?: unknown[] }) | null;
```

Kênh IPC đề xuất: `chat:preview(convId: string | null, text: string, context?: ContextChoice) → OutgoingPreviewResult | null`, `chat:safety() → { claude, codex }`.
`context` đã đi sẵn trong tham số thứ 4 của `chat:send` / `chat:regenerate` (`opts.context`), không cần kênh mới để gửi.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`src/main/app/ipc-assistant.ts`** (trong `new ChatController({…})`, thêm một dòng; đồng thời đăng ký 2 kênh mới):
   ```ts
   outgoing: (o) => assistantMod.preview(o),
   // …sau registerChatIpc(...)
   h("chat:preview", (_e, convId: unknown, text: unknown, context: unknown) => chat.preview(typeof convId === "string" ? convId : null, String(text ?? ""), context));
   h("chat:safety", () => assistantMod.safety());
   ```
   (Nếu muốn giữ tập trung trong `chat.ts`: thêm `h("chat:preview", (c, t, x) => c.preview(c ? str(c) : null, str(t, 8000), x))` ở `registerChatIpc` — file này thuộc vùng M6-assistant nên có thể nhờ agent này làm.) Không cần sửa `preload.ts` nếu `api("chat")` là proxy theo tên (đã đúng với `chat.send`…); nếu có danh sách kênh cho phép thì thêm `chat:preview`, `chat:safety`.
2. **Cài đặt mới** (mảnh `src/main/settings-fragments/assistant.ts`, hiện thuộc Agent A): thêm `inboxContext: boolean` mặc định `false`, validate đúng `=== true`. Mã main đọc `features.assistant.inboxContext === true` (thiếu → tắt). Trang Cài đặt › Trợ lý: công tắc "Cho phép đưa tin hộp thư vào ngữ cảnh trợ lý (từng mục, do bạn chọn)" tắt mặc định, kèm giải thích; và mount `<SafetyPanel />` (`src/renderer/assistant/SafetyPanel.tsx`, tự gọi `chat:safety`) trong `settings-tabs/assistant.tsx`.
3. **Nối nguồn hộp thư** (lúc khởi động, sau khi tạo InboxService): 
   ```ts
   import { setInboxContextSource } from "./chat-context";
   setInboxContextSource({
     list: () => inbox.list({ limit: 20, state: "unread" }).map((i) => ({ id: i.id, label: `${i.logicalSource}: ${i.title || "Tin mới"}`.slice(0, 80), sensitive: i.sensitivity !== "none" })),
     read: (ids) => ids.map((id) => inbox.get(id)).filter(Boolean).map((i) => ({ id: i!.id, label: i!.title, text: `${i!.sender?.name ?? ""}\n${i!.title}\n${i!.preview}` })),
   });
   ```
   (tên hàm `list/get` của InboxService chỉ là minh họa — dùng đúng API thật; điều kiện bắt buộc: `sensitive` = `sensitivity !== "none"`, và `text` lấy từ trường **đã redact** của hộp thư, không lấy nội dung gốc.) Không nối thì không có tin hộp thư nào vào ngữ cảnh.
4. `assistant:confirm` (ipc-assistant.ts) nhận hành động thô từ renderer rồi chạy: giao diện hiện tại không còn gọi kênh này (chỉ `chat:action` lấy dữ liệu từ kho). Nên gỡ hoặc giữ nhưng biết rằng nó là đường duy nhất chạy hành động mà không đọc từ kho.
5. `app/ipc-assistant.ts` › `preview(a)` cho hành động `open`: khi chỉ mục chưa dựng, thẻ xác nhận chỉ ghi "Sẽ tìm trên máy khi bạn xác nhận" nên người dùng **không thấy đích** (có thể là tệp thực thi). Đề nghị `await launcherIndex.refresh()` rồi hiện đường dẫn, hoặc từ chối `open` tới `.exe/.bat/.cmd/.ps1/.lnk` không qua danh sách ứng dụng.
6. Cân nhắc đổi `ChatSendOptions` (core/provider-types.ts) thêm `context?: ContextChoice` cho tường minh; hiện đi qua `ChatSendOptionsX` ở `chat-controller.ts`.

## Giới hạn

- **Codex vẫn có công cụ shell** (sandbox read-only): đọc được mọi tệp người dùng đọc được. Nếu dữ liệu không tin cậy (hộp thư, lịch) tiêm lệnh thành công, mô hình có thể đọc tệp ngoài ngữ cảnh. Giảm thiểu hiện có: thư mục làm việc trung lập, dữ liệu đóng khung `<untrusted_data>` + lời dặn, hộp thư tắt mặc định, mọi hành động cần xác nhận. Khuyến nghị: khi bật ngữ cảnh hộp thư, dùng Claude (không công cụ).
- Tra web bật = công cụ `WebFetch`/`codex web_search` có thể mang truy vấn ra ngoài (đã nói trong `note`).
- Bộ lọc là heuristic: OTP/số định danh cần từ khóa cạnh bên; mã khôi phục dạng chữ thường rời rạc không từ khóa không bị bắt; số thẻ không đúng đầu số và không có từ khóa không bị che. `redact.ts` (không sửa) vẫn che cả câu "mật khẩu là gì" thành `mật khẩu là ***` — hành vi có sẵn.
- Lịch sử trò chuyện trên đĩa (`chat-store`) vẫn lưu nguyên văn người dùng gõ (chỉ phần gửi đi mới được che).
- Ngữ cảnh từ `claude` dùng `--setting-sources` mặc định: cấu hình/hook riêng của người dùng trong `~/.claude` vẫn được nạp (chỉ hook của Agent Island bị bỏ qua nhờ `AGENT_ISLAND_INTERNAL=1`); không dùng `--bare` vì nó bỏ đăng nhập OAuth.
- Xem trước đọc nội dung các mục hộp thư đã chọn mỗi khi bạn gõ (debounce 300 ms) — chỉ trong tiến trình main, không gửi đi đâu.
- `--disallowedTools` là cờ mới thêm vào lệnh gọi `claude -p`: đã kiểm phân tích đối số, chưa kiểm với mô hình thật.
