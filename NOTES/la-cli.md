# la-cli — CLI `island` (Prompt 13.2)

Nhánh: `feat/la-cli`. Chỉ dùng `node:http`, `node:fs`, `node:os`, `node:path` (vỏ `island.ts` thêm `node:child_process` để gọi `icacls`). Không phụ thuộc npm.

## Đã làm
- `src/cli/island-args.ts`: phân tích cờ và dựng `LiveActivityInput` (thuần), `CliError`, `EXIT`.
- `src/cli/island-config.ts`: đọc/ghi `island-cli.json`.
- `src/cli/island-http.ts`: gọi API qua `node:http` (host cố định `127.0.0.1`, timeout, giới hạn 64 KB, làm sạch thông điệp lỗi).
- `src/cli/island-cli.ts`: `runCli(argv, io)`, `HELP`, `CLI_VERSION`.
- `src/cli/island.ts`: vỏ mỏng nối `process` vào `runCli`; có `hardenFile` (icacls/chmod) và `readSecret` (nhập token ẩn ký tự khi có TTY).
- `tests/la-cli/{helpers,args.test,cli.test}.ts`: 67 test.

## Cú pháp

```
island push --title <văn bản> [tùy chọn]
island remove <id>
island list
island ping
island login            # đọc token từ stdin
island help | island version | island --version
```

Tùy chọn của `push`:

| Cờ | Ý nghĩa |
| --- | --- |
| `--id <id>` | mặc định `cli`; cùng id = cập nhật |
| `--title` | BẮT BUỘC |
| `--subtitle` | |
| `--kind progress\|timer\|status\|list\|alert` | mặc định: `progress` nếu có `--progress`; `timer` nếu có `--ends-at`; `list` nếu có `--item`; ngược lại `status` |
| `--progress 0..1` | ngoài khoảng → mã 1 |
| `--ends-at` | epoch MILI GIÂY hoặc ISO-8601 (số nhỏ hơn 1e11 bị chặn vì có vẻ là epoch giây) |
| `--expires <giây>` | mặc định 600 (chỉ ghi trong help, không in cảnh báo); phải > 0, máy chủ kiểm khoảng 1..86400 |
| `--icon`, `--tone`, `--privacy public\|private`, `--priority low\|normal\|high` | |
| `--action id:Nhãn` | lặp tối đa 3; tách ở dấu `:` đầu tiên |
| `--item "nhãn=giá trị"` | lặp tối đa 8; tách ở dấu `=` đầu tiên; không có `=` thì chỉ có nhãn |
| `--json '<json>'` hoặc `--json -` | gửi nguyên đối tượng `LiveActivityInput` (`-` = stdin, tối đa 16 KB); không dùng chung với các cờ trường |

Tùy chọn chung:
- `--port <n>`
- `--quiet` / `-q`: im lặng khi thành công; `list` chỉ in id.
- `--json-output`: kết quả ra stdout và lỗi ra stderr dạng JSON một dòng.
- `-h`, `--help`, `-v`, `--version`.

Kết nối:
- Host luôn là `127.0.0.1`. Không có cờ đổi host (test kiểm `--host` bị từ chối).
- Cổng: `--port` > `ISLAND_PORT` > tệp cấu hình > `LA_DEFAULT_PORT` (47841).
- Token: `ISLAND_TOKEN` > tệp cấu hình.
- Tệp cấu hình: `ISLAND_CONFIG` > `AGENT_ISLAND_HOME/island-cli.json` (đường dẫn tuyệt đối) > `~/.agent-island/island-cli.json`.
- Cấu trúc tệp: `{ "token": "ail_…", "port": 47841 }`.
- `--token`, `--password`, `--bearer` bị TỪ CHỐI (mã 1) kèm giải thích; giá trị người dùng gõ không được nhắc lại.
- Header: `Authorization: Bearer <token>`, `Content-Type: application/json`.
- Timeout kết nối 3 s; sau khi kết nối chờ phản hồi tối đa 10 s; thân phản hồi tối đa 64 KB.
- `ping` gửi token nếu có nhưng không bắt buộc.

## Ví dụ

PowerShell:
```powershell
"ail_…token…" | island login --port 47841
island push --title "Build" --progress 0.4 --expires 600
island push --title "Họp" --ends-at 2026-12-31T17:00:00+07:00 --tone warn
island push --id dl --title "Tải xuống" --item "Tệp=setup.exe" --item "Tốc độ=12 MB/s" --action open:Mở
'{"id":"x","kind":"status","title":"Xong","expiresIn":30}' | island push --json -
$env:ISLAND_TOKEN = "ail_…"; island list
island remove cli
```

bash:
```bash
printf '%s\n' "$ISLAND_TOKEN_VALUE" | island login
island push --title "Deploy" --progress 0.75 --subtitle "bước 3/4" --expires 300
island list --quiet | xargs -n1 island remove
island ping --json-output
```

## Mã thoát

| Mã | Ý nghĩa |
| --- | --- |
| 0 | thành công |
| 1 | dùng sai cú pháp / giá trị cờ sai / `--token` / tệp cấu hình hỏng / `--json` hỏng / thân quá 16 KB |
| 2 | không kết nối được (island chưa chạy, cổng tắt, hết thời gian chờ, bị đóng giữa chừng); thông báo hướng dẫn cách bật |
| 3 | máy chủ trả lỗi (in HTTP + mã `LaErrorCode` + thông điệp + trường + thời gian thử lại); cả phản hồi >64 KB hoặc sai dạng |
| 4 | xác thực/quyền: 401/403, hoặc chưa có token cục bộ (không gửi request) |

Lỗi ra stderr (tiền tố `Lỗi: `), kết quả ra stdout.

## An toàn token
- Token không bao giờ vào stdout/stderr/log. Mọi đầu ra qua `redact()` (thay token đã biết bằng `***`) như lưới thứ hai.
- Thông điệp lỗi mạng chỉ dùng mã hệ thống (`ECONNREFUSED`…), không dùng `e.message`.
- Không trích thông điệp của `JSON.parse` vì nó chứa một đoạn đầu vào (có thể là token). Áp dụng cho `--json` và tệp cấu hình hỏng.
- Thông điệp từ máy chủ được bỏ ký tự điều khiển/ANSI và cắt 300 ký tự.
- `login`: đọc dòng đầu không rỗng từ stdin, chỉ nhận dạng `ail_` + [A-Za-z0-9_-]{16,200}, rồi tạo tệp RỖNG với quyền 0600, thu hẹp quyền, RỒI mới ghi token. Trên Windows `island.ts` gọi `icacls <tệp> /inheritance:r /grant:r <USERNAME>:F`; nơi khác `chmod 600`. Không thu hẹp được thì in cảnh báo (không có token) và vẫn trả mã 0. Giữ các khóa khác trong tệp (ví dụ `port`); tệp cũ hỏng thì bị ghi đè.

## Giả định về máy chủ (cần khớp với la-server)
- Lỗi: `{ "error": { "code", "message", "field?", "retryAfterSec?" } }` hoặc dạng phẳng `{ code, message }`; `Retry-After` header cũng được đọc.
- `GET /v1/activities`: mảng, hoặc `{ "activities": [...] }`; mỗi phần tử có `id, kind, title, progress?, expiresAt?`.
- `GET /v1/health`: JSON `{ ok, v }` (đọc `v`/`apiVersion`/`version`, tùy chọn). Nếu health yêu cầu token thì CLI vẫn gửi token khi có.
- Thành công khi HTTP 2xx; CLI không phụ thuộc thân phản hồi của `push`/`remove`.
- `DELETE /v1/activities/<id>`: id được `encodeURIComponent`.

## Đã chạy thật
- ✅ `npx vitest run tests/la-cli`: 2 tệp, 67 test đều qua. Đã thử phá `redact()` thì test rò rỉ token thất bại.
- ✅ `npm run typecheck` sạch.
- ✅ Build `npx tsc -p tsconfig.main.json --outDir <thư mục tạm>` (không ghi đè `dist/`), chạy `node <tạm>/cli/island.js` thật vào máy chủ HTTP giả (127.0.0.1, cổng 0) cho `login`, `ping`, `push` (cờ, `--item`/`--action`, `--json -`), `list`, `remove`, 422→3, token sai→4, `--token`→1, progress sai→1, máy chủ tắt→2. Máy chủ giả nhận đúng method/đường dẫn/header/thân và không có token nào trong đầu ra.
- ✅ `login` thật trên Windows: tệp cấu hình đúng `{"token","port"}`; `icacls` cho thấy chỉ còn `<máy>\<người dùng>:(F)`, không kế thừa.
- ✅ Chạy bằng Electron-as-node (`ELECTRON_RUN_AS_NODE=1 electron.exe island.js version` và `push --json -`) cho kết quả và mã thoát đúng.
- ⚠️ `readSecret` (nhập ẩn ký tự bằng raw mode trên TTY thật) chưa thử trong terminal thật; phần `runCli` gọi hook này đã có test bằng hook giả.
- ⚠️ Chưa chạy qua `app.asar` của bản đóng gói và chưa thử shim `island.cmd` (xem yêu cầu bên dưới).
- ⚠️ Chưa thử với máy chủ la-server thật (đang làm song song); xem mục "Giả định về máy chủ".

## Giới hạn
- Không retry khi 429/lỗi mạng; không hỗ trợ WebSocket; không có `--watch`.
- `--ends-at` chỉ nhận mốc tuyệt đối. Lỗi thông điệp chỉ bằng tiếng Việt.
- `login` không kiểm token với máy chủ (chỉ kiểm định dạng).
- Khi stdin là TTY mà không có `readSecret`, ký tự gõ hiện trên màn hình (có cảnh báo, khuyên dùng ống dẫn).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `package.json`: thêm bin (giữ `agent-island`):
```json
"bin": {
  "agent-island": "dist/main/cli/index.js",
  "island": "dist/main/cli/island.js"
}
```
   Dev: `npm run build:main` rồi `npm link`, hoặc `node dist/main/cli/island.js …`. Có thể thêm script `"island": "node dist/main/cli/island.js"`.

2. Đóng gói: `electron-builder.yml` đã có `files: dist/**`, nên `island.js` nằm trong `app.asar` tại `resources\app.asar\dist\main\cli\island.js`. `island.js` cần `../core/m9-types` (đã được biên dịch cùng `dist/main/core/`). Cách đơn giản nhất không cần thêm tệp JS: dùng Electron làm Node qua shim.

3. Shim `island.cmd` đặt CẠNH `Agent Island.exe` (thư mục cài đặt), chép bằng `packaging/installer.nsh` (`File /oname=$INSTDIR\island.cmd "${BUILD_RESOURCES_DIR}\island.cmd"`, nguồn `build/island.cmd`), nội dung:
```bat
@echo off
setlocal
set ELECTRON_RUN_AS_NODE=1
"%~dp0Agent Island.exe" "%~dp0resources\app.asar\dist\main\cli\island.js" %*
exit /b %ERRORLEVEL%
```
   Cách thay thế: `extraResources` `{ from: build/island.cmd, to: island.cmd }` (shim nằm ở `resources\island.cmd`); khi đó dòng gọi là `"%~dp0..\Agent Island.exe" "%~dp0app.asar\dist\main\cli\island.js" %*`.

4. PATH: để gọi `island` từ terminal, trình cài thêm thư mục chứa `island.cmd` vào PATH người dùng (`HKCU\Environment\Path`, KHÔNG HKLM) và gỡ khi gỡ cài đặt (`packaging/installer.nsh` và `uninstall-cleanup.cjs`). Có thể để tùy chọn "Thêm lệnh island vào PATH", mặc định tắt. Việc này cần thử trên bản đóng gói thật (⚠️ chưa làm).

5. Phối hợp với la-server: xem mục "Giả định về máy chủ" (dạng lỗi, dạng `GET /v1/activities`, `/v1/health`, `DELETE` theo id). Nếu khác thì sửa `parseServerError`/`extractList` trong `island-http.ts`/`island-cli.ts` rồi báo lại.

6. Trang Cài đặt Live Activity (la-ui/người tích hợp): sau khi tạo token plugin, nên hiện gợi ý lệnh `island login` (kèm cổng hiện tại: `island login --port <cổng>`) và nhắc "token chỉ hiện một lần". Văn bản thông báo lỗi của CLI nhắc đường "Cài đặt → Live Activity → Plugin"; sửa chuỗi trong `island-cli.ts` nếu tên mục khác.

7. E2E 13.6 (đẩy bằng CLI thật, đo < 200 ms): CLI khởi động nhanh, nhưng với shim Electron-as-node thời gian khởi động tiến trình cộng thêm; nên đo từ lúc máy chủ nhận request chứ không tính khởi động tiến trình.
