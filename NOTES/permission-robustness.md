# Độ bền của luồng duyệt quyền (permission robustness)

Nhánh `feat/permission-robustness`. Chỉ sửa trong vùng file được giao; việc nối vào app nằm ở mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".
Quy ước: "✅ đã kiểm chứng" = đã chạy lệnh và thấy kết quả trong lượt làm việc này.

## Giả định trong Prompt đã kiểm lại

| Giả định | Kết quả |
|---|---|
| 1.3 "timeout của PermissionRequest còn thiếu" | **Sai.** ✅ đã kiểm chứng bằng `tests/hardening/permission-timeouts.test.ts`: đọc đúng file do trình cài ghi ra (`settings.json` của Claude, `hooks.json` của Codex), `PermissionRequest.timeout = 600 s`, lớn hơn thời gian chờ trong hook (590 s). Sự kiện thường: 5 s (Claude) / 10 s (Codex) cho kết nối 500 ms + ghi spool. |
| Kẹt khi app tắt/sập | **Không kẹt** ✅ (test hook thật, mục 1). Nhưng tìm thấy lỗi khác: hook in thẳng mọi thứ server trả về (xem dưới). |
| Quyết định trùng gây ghi hai lần | **Không** ✅: `decide()` gỡ yêu cầu khỏi map trước khi ghi. Nhưng có hai lỗi ở rìa (dưới). |

## Lỗi thật tìm thấy, test tái hiện, cách sửa

Mỗi lỗi có test đỏ trước khi sửa (đã thấy đỏ rồi mới sửa).

1. **hook.js in nguyên văn thân phản hồi của server** (`tests/hardening/permission-hook-resilience.test.ts`, các ca "200 nhưng thân văn bản/JSON hỏng/sai sự kiện/hành vi lạ/mảng" đỏ trước: 6 ca đỏ; 2 ca đỏ còn lại là ca hết giờ vì chưa có biến môi trường rút hạn).
   Tiến trình nào chiếm cổng 47631 cũng có thể trả chữ `allow`-giống-quyết-định cho Claude Code. Sửa: `validDecision()` chỉ in đúng một quyết định `PermissionRequest` có `behavior` là allow/deny (giữ nguyên `updatedPermissions`/`updatedInput`); mọi thứ khác không in gì. Codex đã có `sanitizeDecision` từ trước.
2. **Không có lưới an toàn cuối trong hook**: thêm `uncaughtException`/`unhandledRejection` → thoát 0, không in gì (cả hai hook). Ghi stdout dùng callback trước khi thoát (tránh cắt cụt trên pipe Windows).
3. **Không kiểm thử được hết giờ** (hạn 590 s cứng): thêm biến môi trường `AGENT_ISLAND_DECISION_TIMEOUT_MS` chỉ để RÚT NGẮN (bị chặn ở 590 s). Không thể dùng để kéo dài hay để "allow".
4. **`decide()` báo thành công giả** khi kết nối đã chết nhưng sự kiện `close` chưa phát (`tests/permissions.test.ts`, 3 ca đỏ trước): trả `true` dù hook không nhận được gì; ghi lên response hỏng có thể ném lỗi ra IPC. Sửa: kiểm `destroyed/writableEnded/socket.destroyed`, bọc try/catch, trả `false` và dọn yêu cầu. Cũng không còn giữ yêu cầu "ma" khi `add()` nhận response đã đóng (sự kiện `close` sẽ không bao giờ dọn nó).
5. **Điện thoại duyệt được lệnh bị cắt** (`tests/hardening/phone-robustness.test.ts`): island buộc duyệt ở terminal khi `truncated` (phần đuôi lệnh >400 ký tự bị ẩn) nhưng `phoneAnswerable` không kiểm cờ này → có thể bấm "Cho phép" một lệnh chưa thấy hết. Sửa: `!p.truncated`.
6. **Điện thoại**: `/decide` không kiểm `enabled()` (tắt "duyệt từ island" mà liên kết còn sống vẫn quyết định được); `start()` gọi hai lần liên tiếp rò một cổng mở (URL cả hai cùng token nhưng hai server). Sửa cả hai (bản bị thay thế đóng cổng và bị từ chối).
7. **ReDoS bậc hai trong `redact`** (`tests/hardening/redact-corpus.test.ts`): `"KEY".repeat(333333)` (1 MB) mất **238 giây** — chặn cả tiến trình chính (mọi lệnh qua `shorten`). Nguyên nhân `[A-Za-z0-9_]*(?:KEY|…)[A-Za-z0-9_]*`. Viết lại: tên khóa được tách thành từ và xét theo tập từ, mọi lượng từ có chặn trên hoặc neo bằng lookbehind. Sau sửa mọi đầu vào xấu 1 MB đã thử ≤ ~100 ms trên máy này (dưới mục tiêu 200 ms; test dùng trần 1500 ms để khỏi flaky).
8. **ReDoS bậc hai trong `danger.ts`**: `"base64 ".repeat(142857)` 89 s, `"powershell ".repeat(…)` 57 s (`.*` giữa hai mẫu). Sửa: hai phép thử rời nhau. Thêm trần `MAX_ANALYZE_CHARS = 200 000`: lệnh dài hơn coi là nguy hiểm (thà báo thừa). Test thời gian trong `tests/hardening/danger-windows.test.ts`.
9. **Bí mật lọt**: hơn 30 mẫu thực tế lọt trong lần chạy đầu (Google `ya29.`/`GOCSPX`, Slack `xapp`/webhook, Discord webhook, Stripe `whsec_`, PyPI, Twilio, SendGrid, Mailgun, Docker PAT, `Authorization: token …`, Cookie/Set-Cookie/`curl -b`, `redis://:pass@`, `curl -u`, `sshpass -p`, `mysql -pPASS`, `docker login -p`, `?sig=`, PGP key block, `ConvertTo-SecureString`, `setx`, `aws configure set`, base64 dài, tiếng Việt "mật khẩu: …", `PASSWORD＝…` full-width).
   Sửa PATTERNS. Cũng giảm báo nhầm: `monkey=banana`, `tokenizer = new X` không còn bị che nữa (tên khóa xét theo từ: `API_KEY`, `apiKey`, `x-api-key`, `AccountKey` bị che; `monkey`, `keyboard`, `tokenizer` thì không). Bộ test KHÔNG báo nhầm: hash git 40/7 ký tự, UUID, đường dẫn Windows/Unix (kể cả `token-store.ts`, `secrets/README.md`), câu thường có chữ "token"/"password"/"mật khẩu", màu hex, email, JSON thường…
   Giới hạn có chủ ý: **hex 64 ký tự trần** (sha256) không che (không phân biệt được với hash) — chỉ che khi đi kèm tên khóa. Base64 trần chỉ che khi ≥ 80 ký tự và có đủ chữ hoa/thường/số.
10. **Rà đường vào UI/log chưa qua `redact`** (trong vùng file): diff của `Write/Edit/MultiEdit` và `apply_patch` che từng dòng nên khóa PEM nhiều dòng lọt phần thân → nay che theo khối rồi mới cắt (cắt trước có thể chặt đôi khóa); `link` của `WebFetch` mang nguyên URL có token → che; câu hỏi/lựa chọn của `AskUserQuestion` chưa che → che; `StopFailure.reason`/`SessionStart.source` chưa che/cắt → `shorten`. Test: `tests/permission-info.test.ts`, `tests/normalize.test.ts`, `tests/codex/adapter.test.ts`.
11. **`danger.ts` lọt** (36 ca đỏ trong `tests/hardening/danger-windows.test.ts`, không ca "an toàn" nào bị báo nhầm trong bộ đối chứng): `git -C dir push -f` / `git -c k=v …` (bị đọc nhầm lệnh con), `cmd /c rd /s /q …` và `powershell -c Remove-Item -Recurse …` không đặt trong nháy, `rmdir /s/q` dính nhau, `del -Recurse`, `-Recurse:$true`, `[IO.Directory]::Delete(…,$true)`, `format.com`, `curl … | /bin/bash`, `eval "$(curl …)"`, `iex (…DownloadString…)`, `base64 -d | zsh/python`, `git checkout -f`/`switch --discard-changes`, và các lệnh Windows: `bcdedit`, `vssadmin delete`, `wmic … delete`, `takeown /r`, `icacls /grant Everyone`, `runas`, `Start-Process -Verb RunAs`, `Set-ExecutionPolicy Unrestricted/Bypass`, `Add/Set-MpPreference`, `certutil -urlcache/-decode`, `bitsadmin /transfer`, `mshta`, `rundll32 javascript:`, `regsvr32 /i:http`. Đây là lớp CẢNH BÁO, không phải ranh giới bảo mật.
12. **Parity TS/JS của Codex**: thông điệp `deny` trong `codex-hook.js` cắt khác `shorten` của bản TS (không gộp khoảng trắng, cắt 300 thay vì 299+"…", thông điệp toàn dấu cách). Sửa cho khớp, thêm ca parity.

## Đã kiểm chứng không có lỗi (không cần sửa)

- ✅ Hook thoát 0 và không in gì khi: cổng đóng, server đóng kết nối ngay, server đóng sau 300 ms, header 200 rồi reset giữa thân, mã 401/403/429/500/503, không phản hồi quá hạn, tắt "duyệt từ island" (không kết nối). Cả `hook.js` và `codex-hook.js`, bằng `child_process` thật + server HTTP giả (45 ca).
- ✅ 12 hook thật đồng thời từ 3 phiên (có phiên trùng): ID duy nhất, mỗi hook nhận đúng quyết định của mình (trả lời theo thứ tự ngược), quyết định một cái không động tới cái khác, vượt `maxPending` → 503 ngay và hook rơi về terminal, chỗ treo được trả lại khi giải phóng; app thoát (`releaseAll` + đóng server) và app sập (đóng kết nối): mọi hook thoát 0 không in gì và broker dọn sạch; hook bị hủy → yêu cầu biến mất và chỗ treo được trả lại. Bộ đếm `pending` của server không rò sau 320 lần client ngắt (kể cả ngắt ngay sau khi gửi). (`tests/hardening/permission-concurrency.test.ts`, chạy 3 lần liên tiếp đều xanh.)
- ✅ `decide()` hai lần cùng id, island+điện thoại cùng lúc, `close` tới trước/sau `decide`: chỉ lần đầu thắng, lần hai `false`, không ghi thêm (đếm số lần `writeHead/end`).
- Server: đã thêm một kiểm tra phòng thủ (bỏ qua yêu cầu `/permission` khi socket đã chết trước lúc xử lý). **Chưa tái hiện được** race này (thử 300 lần ngắt ngay), nên đây là phòng thủ, không phải bản sửa đã chứng minh.

## Phone (`src/main/phone.ts`): ghi chú cho M7 (chưa làm ghép đôi đầy đủ)

Đã sửa các lỗi logic ở mục 5–6. Đề xuất siết khi làm ghép đôi (KHÔNG làm lượt này):

- HTTP thuần trên LAN, token nằm trong đường dẫn URL (16 byte ngẫu nhiên, sống 8 giờ, không xoay vòng, không gắn với thiết bị). Ai trên cùng mạng có URL (ảnh chụp QR, lịch sử trình duyệt) đọc được `/list` (nội dung lệnh) và bấm Cho phép/Từ chối. Đề xuất: ghép đôi một lần (mã 6 số hiển thị trên PC → cookie `HttpOnly; SameSite=Strict` theo thiết bị, token URL chỉ dùng một lần), xoay vòng token sau mỗi lần ghép, danh sách thiết bị đã ghép và nút thu hồi, tắt liên kết khi PC khóa màn hình.
- Bộ đếm sai token (`MAX_BAD_PER_MINUTE=30`) dùng chung cho mọi nguồn: một máy lạ trên LAN gửi 30 yêu cầu sai/phút làm điện thoại thật nhận 429 (từ chối dịch vụ). Đề xuất đếm theo IP nguồn.
- Không có giới hạn tốc độ cho yêu cầu hợp lệ và không có timeout thân request `/decide` (mặc định của Node 300 s).
- Bind `0.0.0.0` là có chủ ý (chỉ lọc theo IP ngang hàng riêng tư). Khi ghép đôi nên bind đúng địa chỉ LAN đã chọn.
- Với `Edit/Write`, điện thoại chỉ thấy tên file + (+n −m) chứ không thấy diff; chấp nhận được nhưng nên nói rõ trên trang điện thoại.

## Codex: kiểm chứng được và không kiểm chứng được nếu không có Codex thật

Nguồn: `NOTES/codex-monitor*.md` (tác giả đã chạy codex-cli 0.166.0 thật nhưng chỉ thấy 2/7 sự kiện hook — SessionStart, UserPromptSubmit — vì home tạm chưa đăng nhập, lượt chạy lỗi 401 trước khi tới công cụ). Tôi KHÔNG có Codex thật trong lượt này.

Kiểm chứng được (và đã chạy, ✅):
- Hợp đồng phía chúng ta: `hooks.json` do trình cài ghi ra có đúng 7 sự kiện, timeout 600 s cho PermissionRequest > 590 s hook chờ; `codex-hook.js` thoát 0 mọi tình huống lỗi, chỉ in allow/deny đúng schema đã nhúng trong `codex.exe` (theo ghi chép của codex-monitor-spec); parity JS/TS của bộ lọc trả lời; xử lý nhiều yêu cầu song song; adapter chuẩn hóa payload theo schema bắt buộc.
- Mọi điều trên chỉ là kiểm chứng **chống lại payload do chính chúng ta dựng theo schema**, không phải chống lại Codex thật.

KHÔNG kiểm chứng được nếu không có Codex thật (không khẳng định đã kiểm chứng):
- Payload thật của PreToolUse/PermissionRequest/PostToolUse/Stop/SessionEnd (tên tool `shell`/`exec_command`/`apply_patch`/`mcp__*` mới là phỏng đoán nhiều tên; dạng `tool_input.command` là chuỗi hay argv; có `tool_response.exit_code` không).
- Codex thật có đọc quyết định `allow/deny` từ stdout qua lớp PowerShell của Windows không (`$d | & node …`): kiểu mã hóa stdout, BOM, dòng thừa do PowerShell chèn vào.
- Codex có thực sự dùng timeout 600 s hay giới hạn riêng; có giết hook khi người dùng trả lời ở terminal không (island dựa vào việc kết nối đóng để dọn yêu cầu; nếu Codex không giết hook, yêu cầu treo tới 590 s rồi tự dọn).
- `trusted_hash` có đổi không khi nội dung `codex-hook.js` đổi (theo ghi chép là băm theo LỆNH, không theo nội dung file; lượt này không đổi lệnh nên không bắt tin cậy lại — chưa thử).
- Luồng tin cậy `/hooks` trong TUI, `originator` của VS Code/Codex app.

## Ghi chú khác

- `tests/hardening/redact-corpus.test.ts` là file mới thay vì nhét vào `redact-variants.test.ts` (giữ nguyên file cũ, mọi ca cũ vẫn xanh). Hai test cũ dùng `"a".repeat(N)` làm chữ độn (`shorten cắt còn 80`, `lệnh Bash dài bị cắt`): không sửa; quy tắc base64 trần yêu cầu đủ chữ hoa/thường/số nên không đụng chúng.
- `src/cli/hooks-config.ts` còn bản Codex cũ (`CODEX_EVENTS`, `addCodexHooks`, `installCodex`) không được app dùng (app dùng `codex-hooks-config.ts` qua `codex-cli.ts`). Nên xóa khi dọn dẹp để khỏi hai nguồn sự thật; chưa xóa lượt này.
- Trình cài nhận diện mục của mình bằng chuỗi `agent-island` trong lệnh. Cài từ thư mục không chứa chuỗi này (ví dụ chạy trực tiếp từ repo `Agent_Island`, gạch dưới) thì gỡ/cập nhật không nhận ra mục cũ. Bản cài thật luôn dùng `~/.agent-island/hook.js` nên không ảnh hưởng người dùng; chỉ lưu ý khi viết test.
- Hiệu năng ghi ở máy phát triển; số liệu thời gian sẽ khác trên máy khác. Test dùng trần rộng.
- Đầu ra của `redact` thay đổi nhỏ: `API_KEY: x` → `API_KEY=***` (như cũ), `Authorization: Bearer x` → `Authorization: ***`, mẫu mới thay bằng `xxx-***`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`src/main/integrate.ts` — `codexResponse` che mất trạng thái kết nối.** Wrapper chỉ có `writeHead/end/on`, nên kiểm tra `destroyed/writableEnded/socket` mới của `PermissionBroker` (xem `gone()` trong `src/main/permissions.ts`) luôn thấy "còn sống" với yêu cầu Codex: `decide()` vẫn báo `true` khi kết nối Codex đã chết (chỉ lỗi "success giả", không gây hại). Đề xuất thêm vào object `wrap`:
   ```ts
   get destroyed() { return (res as { destroyed?: boolean }).destroyed; },
   get writableEnded() { return (res as { writableEnded?: boolean }).writableEnded; },
   get socket() { return (res as { socket?: unknown }).socket; },
   ```
   (cần mở rộng `ResLike` tương ứng). Cách khác: `PermissionBroker.add(..., source)` nhận thêm tham số `rawRes` để kiểm tra.
2. **Triển khai lại `hook.js`/`codex-hook.js` mới** vào `~/.agent-island/` (cơ chế đồng bộ hiện có, ví dụ `syncHookFile`): hook cũ vẫn in nguyên văn thân phản hồi. Lệnh trong `hooks.json`/`settings.json` không đổi nên Codex không bắt tin cậy lại (theo `trusted_hash` theo lệnh — chưa thử trên Codex thật).
3. **`phone:start` có thể từ chối** với "Liên kết điện thoại đã bị thay thế" khi bị gọi hai lần liên tiếp. `h("phone:start", …)` trong `src/main/index.ts` đã bọc try/catch trả `{ ok:false, error }`, không cần đổi; chỉ cần UI đừng coi đó là lỗi nghiêm trọng (bấm đúp nút).
4. **Không đổi**: `PermissionView.truncated` đã có sẵn trong `types.ts`; phone dùng nó. Renderer không cần sửa.
