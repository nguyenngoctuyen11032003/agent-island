# sec-supply — chuỗi cung ứng, Electron Fuses, CI, ký mã (M10, Prompt 14.2 / 14.6 / 19.2 / 14.7)

Nhánh `feat/sec-supply`. Ngày chạy thử: 2026-12-18, Windows 11, Node 24.19, npm 11.17, Electron 38.8.6, electron-builder 26.18.0, `@electron/fuses` 1.8.0.

## Tóm tắt trung thực

| Hạng mục | Trạng thái |
|---|---|
| Fuses bật trong bản đóng gói và **có hiệu lực thật** (đã đọc lại + thử tấn công) | ✅ |
| App đóng gói (`win-unpacked`) lên, island nạp, máy chủ hook trả 401 thiếu token, thoát bằng CDP `Browser.close` | ✅ |
| `grantFileProtocolExtraPrivileges` phải để **BẬT** (tắt thì island không nạp được) | ✅ đã thử cả hai; **chưa** đạt mong muốn "tắt" |
| **Xung đột: trình gỡ NSIS (`packaging/installer.nsh`) dựa vào `ELECTRON_RUN_AS_NODE`** | ❌ **vỡ khi fuse tắt** (đã tái hiện): xem mục "Xung đột" — cần quyết định/sửa của người tích hợp TRƯỚC khi phát hành bản có fuse |
| CLI `island` với RunAsNode tắt | ⚠️ shim `ELECTRON_RUN_AS_NODE` của M9 không chạy được; đề xuất đã thử bằng Node hệ thống (✅ chạy), chờ chủ dự án quyết |
| `npm audit --omit=dev` | ✅ 0 lỗ hổng; **nhưng** mù với Electron (devDependency được đóng gói): Electron 38.8.6 có 32 khuyến cáo (9 high) ❌ chưa sửa |
| Kiểm giấy phép, SBOM, audit-gate: chạy thật trên repo thật | ✅ |
| `ci.yml` / `release.yml` / `refresh-manifest.yml` / `dependabot.yml` | ⚠️ chỉ kiểm bằng test văn bản + chạy từng script bằng tay; **chưa chạy trên runner GitHub**, bước SignPath **chưa từng chạy** (không có tài khoản) |
| Electronegativity | ✅ chạy thật: 41 phát hiện, không có mức HIGH (xem bảng) |
| Tài liệu (CODE_SIGNING_POLICY, SECURITY, signpath-application, PROCESS) | ✅ viết; ⚠️ cần chủ dự án điền `<tên>`/email, KHÔNG nộp đơn |

## Sự cố trong lúc làm (cần biết)

Khi thử `--version` trên bản đóng gói tôi chạy nhầm `Agent Island.exe` với `env -i` (xóa môi trường) **không** cô lập, nên app đóng gói (build từ nhánh này, có fuse) khởi động dùng **dữ liệu thật** của người dùng: thư mục `%APPDATA%\Agent Island` (Chromium) và `~\.agent-island`. Nó chạy khoảng 3 phút rồi tôi dừng theo PID (`Stop-Process -Id`, chỉ tiến trình tôi tạo). Hệ quả đã kiểm sau đó:

- `%APPDATA%\Agent Island`: các thư mục Chromium (Cache, Local State…) có mốc giờ 00:36–00:38 ngày 18/12 (tạo mới lúc đó). **Không có tệp `Cookies`** nên fuse `EnableCookieEncryption` (một chiều) không làm hỏng kho cookie nào.
- `~\.agent-island`: app ghi lại các tập lệnh `.ps1` hỗ trợ, và `sessions.json`, `spool.ndjson`, `game.json`, `calendar-extras.json` có mốc ghi trong khoảng lúc app chạy. `config.json` và `token` **không** đổi (mốc cũ). Nội dung chưa được so sánh từng byte với trước đó.
- `~\.claude\settings.json` và `~\.codex\hooks.json`: **không đổi** (mốc 17/12). Không có tiến trình Agent Island nào còn chạy sau đó.
- Có thể máy chủ hook 127.0.0.1 của bản nháp đã nhận một số sự kiện hook thật trong lúc chạy.

Mọi lần thử còn lại đều cô lập hoàn toàn (`AGENT_ISLAND_HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `--user-data-dir` tạm; PATH tối thiểu; cổng ngẫu nhiên). Người dùng nên mở lại app thật để chắc dữ liệu bình thường.

## 1. Electron Fuses (Prompt 14.2)

### Cấu hình
Cấu hình đóng gói thật nằm ở **`electron-builder.yml`** (`package.json` không có khóa `build`; thêm khóa `build` song song sẽ xung đột, nên tôi **không** đặt vào `package.json`; có test giữ điều này). Khóa `electronFuses` (kiểu `FuseOptionsV1` trong `app-builder-lib/out/configuration.d.ts`, đã đối chiếu mã `platformPackager.js::generateFuseConfig`). Không thêm phụ thuộc: `@electron/fuses` đã đi kèm electron-builder.

| Fuse | Giá trị | Lý do |
|---|---|---|
| `runAsNode` | **false** | Ngăn dùng `.exe` đã ký làm trình chạy Node tùy ý (`ELECTRON_RUN_AS_NODE=1 "Agent Island.exe" -e "…"`) |
| `enableNodeOptionsEnvironmentVariable` | **false** | `NODE_OPTIONS=--require evil.js` không tiêm được mã |
| `enableNodeCliInspectArguments` | **false** | `--inspect` không mở cổng gỡ lỗi Node ở tiến trình chính |
| `onlyLoadAppFromAsar` | **true** | Không có thư mục `resources\app` đứng trước để thay mã |
| `enableEmbeddedAsarIntegrityValidation` | **true** | Hoạt động trên Windows (Electron ≥ 30): electron-builder ghi băm header asar vào tài nguyên `.exe` ("updating asar integrity executable resource") |
| `enableCookieEncryption` | **true** | Cookie Chromium mã hóa bằng khóa hệ điều hành. Một chiều: app không dùng cookie đăng nhập, nhưng nếu sau này tắt lại thì kho cookie đã ghi sẽ hỏng |
| `grantFileProtocolExtraPrivileges` | **true** (không muốn, bị buộc) | Xem dưới |

### `grantFileProtocolExtraPrivileges`: vì sao còn `true`
`src/main/app/windows.ts`: `rendererUrl()` trả `pathToFileURL(join(__dirname, "../../../renderer", page))` (bản đóng gói) nên island/Cài đặt/launcher đều nạp bằng `file://` bên trong `app.asar`. **Đã thử với `false`**: cửa sổ island rơi vào `chrome-error://chromewebdata/` (không nạp được trang, `#root` trống). Với `true` thì React render bình thường. Vì vậy giữ `true` và ghi rõ trong `electron-builder.yml`.
Để chuyển sang `false` cần chuyển renderer sang giao thức tùy biến có đặc quyền (`protocol.registerSchemesAsPrivileged` + `protocol.handle("app", …)`, nạp `app://renderer/index.html`) — việc của sec-electron/người tích hợp (động tới `windows.ts`/`window.ts`/CSP), **chưa làm**. Đây cũng là chỗ khớp với khuyến cáo Electron về `file://` và với hai khuyến cáo Electron liên quan đến `file:` và `contextBridge` trong `npm audit` (xem mục 5).

### Đã thử thật (✅) — `npx electron-builder --dir --win` rồi chạy `release\win-unpacked\Agent Island.exe`
Kịch bản: `C:\Users\TUYEN\AppData\Local\Temp\claude\s\268297219117\scratchpad\fuse-smoke.mjs` (ngoài repo). Cô lập hoàn toàn (xem trên), thoát bằng CDP `Browser.close` không đợi phản hồi. Kết quả 10/10 đạt:

1. ✅ `npx @electron/fuses read --app "release\win-unpacked\Agent Island.exe"`: RunAsNode Disabled; EnableCookieEncryption Enabled; EnableNodeOptionsEnvironmentVariable Disabled; EnableNodeCliInspectArguments Disabled; EnableEmbeddedAsarIntegrityValidation Enabled; OnlyLoadAppFromAsar Enabled; GrantFileProtocolExtraPrivileges Enabled.
2. ✅ App lên; cửa sổ island nạp `file:///…/app.asar/dist/renderer/index.html`, `#root` có 3 phần tử, tiêu đề "Agent Island".
3. ✅ Máy chủ hook `127.0.0.1` trả **401** khi thiếu token.
4. ✅ Thoát êm bằng `Browser.close`, mã 0.
5. ✅ **RunAsNode có hiệu lực:** `ELECTRON_RUN_AS_NODE=1 "Agent Island.exe" -e "<ghi tệp>"` KHÔNG ghi tệp, KHÔNG in `RAN_AS_NODE`; thay vào đó cả app GUI khởi động. **Đối chứng:** `node_modules\electron\dist\electron.exe` mặc định chạy script và in `RAN_AS_NODE`.
6. ✅ **NODE_OPTIONS có hiệu lực:** `NODE_OPTIONS=--require marker.js` không tạo marker trong bản đóng gói; đối chứng với electron.exe mặc định thì tạo.
7. ✅ **`--inspect=<cổng>`:** cổng không mở (`/json/version` không phản hồi).
8. ✅ **Toàn vẹn asar có hiệu lực:** trên BẢN SAO, sửa một chữ trong header JSON của `app.asar` → app chết ngay: `FATAL … asar_util.cc:143 Integrity check failed for asar archive`; không có cửa sổ. Bản gốc chạy bình thường (mục 2).
9. ✅ **onlyLoadAppFromAsar có hiệu lực:** trên bản sao, đổi tên `app.asar` đi và đặt `resources\app\main.js` (mã giả ghi tệp "pwned") → mã giả KHÔNG chạy (app thoát mã 1). **Đối chứng:** lật hai fuse đó sang tắt bằng `@electron/fuses write` trên bản sao → mã giả **chạy** (tạo tệp).

Ghi chú: các mục 5–9 kiểm tra rằng fuse có tác dụng; chúng không chứng minh app không còn đường tấn công khác.

### Giới hạn, đừng hiểu nhầm
- **Fuse KHÔNG chặn `--remote-debugging-port` (cờ của Chromium, không phải Node inspect).** Chính các lần thử của tôi dùng cờ này trên bản đã fuse (đó là cách thoát bằng CDP). Kẻ chạy được tiến trình cùng tài khoản vẫn mở được cổng CDP ở bản đóng gói. Đề xuất cho sec-electron/người tích hợp: bản đóng gói (`app.isPackaged`) bỏ qua/từ chối `--remote-debugging-port`/`--remote-debugging-pipe` trừ khi có biến E2E rõ ràng (⚠️ sẽ ảnh hưởng E2E cô lập nếu E2E chạy bản đóng gói; hiện E2E chạy electron dev nên không ảnh hưởng). Chưa làm.
- Fuse không thay cho ký số: sau khi lật fuse, electron-builder ký (nếu có chứng chỉ) nên chữ ký phủ cả fuse. Chưa kiểm vì không có chứng chỉ (⚠️).
- Cảnh báo khi build trong worktree có `node_modules` là junction: `cannot find path for dependency framer-motion/tslib/scheduler`. `app.asar` chỉ chứa `node_modules/motion` + vài gói; renderer đã được vite gộp nên app vẫn chạy. Nhiều khả năng chỉ do junction; **chưa kiểm trên cài đặt sạch** (⚠️), CI sẽ cho thấy.

## 2. XUNG ĐỘT đã biết khi `RunAsNode` tắt

`grep` toàn repo (`src`, `hook`, `scripts`, `packaging`, `tests`, `docs`):

| Chỗ | Dùng ELECTRON_RUN_AS_NODE? | Ảnh hưởng khi tắt fuse |
|---|---|---|
| `hook/*.js`, `install-hooks`, lệnh hook trong `~/.claude/settings.json`, `~/.codex/hooks.json` (`src/cli/hooks-config.ts`, `json-hooks.ts`: `node "<hook.js>"`) | **Không**, dùng `node` của hệ thống | ✅ không ảnh hưởng |
| `src/**` (app) | Không; không có `fork`/`utilityProcess`; `process.execPath` chỉ dùng cho `calls.ts` (so khớp tiến trình) và `la-wire.ts` (đăng ký giao thức ở bản dev) | ✅ không ảnh hưởng |
| `scripts/visual/lib.mjs`, `tests/clip/real/*` | Chỉ `delete env.ELECTRON_RUN_AS_NODE` | ✅ |
| `tests/inbox/store-process.test.ts` | Dùng `electron.exe` của `node_modules` (không phải bản đóng gói, chưa lật fuse) | ✅ |
| **`packaging/installer.nsh` + `packaging/uninstall-cleanup.cjs`** | **CÓ**: trình gỡ NSIS chạy `"$INSTDIR\Agent Island.exe" "$INSTDIR\resources\uninstall-cleanup.cjs" --hooks` với `ELECTRON_RUN_AS_NODE=1` để gỡ hook Claude/Codex | ❌ **VỠ.** |
| **CLI `island` (M9)**, shim `island.cmd` đề xuất trong `NOTES/la-cli.md` | **CÓ**: `set ELECTRON_RUN_AS_NODE=1 && "%~dp0Agent Island.exe" "…app.asar\dist\main\cli\island.js" %*` | ❌ shim đó sẽ không chạy |

### 2a. Trình gỡ NSIS (quan trọng, đã tái hiện)
Chạy đúng lệnh của trình gỡ (kịch bản `…\scratchpad\uninst.mjs`, môi trường cô lập) trên bản đã fuse: **`Agent Island.exe` bỏ qua biến, khởi động cả app GUI và KHÔNG thoát** sau 10 giây, không có đầu ra của script dọn. Suy ra cho trình gỡ thật (`nsExec::ExecToLog` chờ tiến trình thoát; **chưa chạy trình gỡ NSIS thật**): trình gỡ sẽ treo chờ app thoát, và **hook không được gỡ** khỏi `~/.claude/settings.json`/`~/.codex/hooks.json`. Đây là hồi quy thật nếu phát hành bản có fuse mà không sửa. Tôi **không sửa** `packaging/*` (ngoài vùng).

Đề xuất (khuyến nghị, **chưa thử** — cần sửa `src/main/index.ts`): để chính app xử lý cờ, không cần Node:
```ts
// src/main/cleanup-cli.ts (mới) — Trình gỡ NSIS gọi: "Agent Island.exe" --agent-island-cleanup-hooks
import { app } from "electron";
import { uninstall } from "../cli/hooks-config";
import { uninstallCodexHooks } from "../cli/codex-hooks-config";
import { CLAUDE_SETTINGS, CODEX_HOOKS } from "./paths";
export function runCleanupIfRequested(argv: string[]): boolean {
  if (!argv.includes("--agent-island-cleanup-hooks")) return false;
  let code = 0;
  for (const [file, fn] of [[CLAUDE_SETTINGS, uninstall], [CODEX_HOOKS, uninstallCodexHooks]] as const) {
    try { fn(file); } catch { code = 1; }
  }
  app.exit(code);
  return true;
}
// src/main/index.ts, ngay trước app.requestSingleInstanceLock():  if (runCleanupIfRequested(process.argv)) { /* app.exit đã gọi */ }
```
và `packaging/installer.nsh`: thay hai dòng `SetEnvironmentVariable` + lệnh `nsExec` bằng `nsExec::ExecToLog '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --agent-island-cleanup-hooks'`; xóa `uninstall-cleanup.cjs`. Phương án khác (kém hơn): `asarUnpack` mã gỡ hook rồi chạy bằng `node` hệ thống (người dùng đã có Node vì hook chạy bằng `node`, nhưng trình gỡ không đảm bảo thấy `node` trong PATH).

### 2b. CLI `island` — QUYẾT ĐỊNH CẦN CHỦ DỰ ÁN
Shim `ELECTRON_RUN_AS_NODE` không chạy được với fuse tắt. Các lựa chọn (đừng tự nới fuse):

- **A (khuyến nghị): shim gọi `node` của hệ thống**, yêu cầu Node ≥ 18 (CLI chỉ dùng `fetch`/`http`/`fs` có sẵn; mã nguồn CLI chỉ import `node:*`, đã có test giữ). Cần `asarUnpack` để Node đọc được tệp (Node thường không đọc được `app.asar`): thêm vào `electron-builder.yml`
  ```yaml
  asarUnpack:
    - dist/main/cli/island*.js
    - dist/main/core/m9-types.js
  ```
  rồi shim `island.cmd` đặt cạnh `Agent Island.exe`:
  ```bat
  @echo off
  node "%~dp0resources\app.asar.unpacked\dist\main\cli\island.js" %*
  exit /b %ERRORLEVEL%
  ```
  ✅ **Đã thử:** build `--dir` với hai dòng `asarUnpack` (qua `-c.asarUnpack=…`, **không** commit vào cấu hình) → thư mục `app.asar.unpacked\dist\main\cli\` chứa `island.js`, `island-cli/args/config/http.js` và `core\m9-types.js`; `node …\island.js version` in `island 1.0.0 (Live Activity API v1)`, mã thoát 0. ⚠️ Chưa thử shim `.cmd`, thêm vào PATH, hay máy không có Node. Hạn chế: người dùng phải cài Node ≥ 18 (khớp việc hook đã cần `node`).
- **B: ship `island.js` thuần cạnh app** (không `asarUnpack` cả cây, chép `dist/main/cli/island*.js` + `core/m9-types.js` vào `extraResources`) và hướng dẫn `node island.js …` / `npm i -g` từ bản npm sau này. Tương đương A về yêu cầu Node.
- **C: gói một tệp** (esbuild đi kèm vite → `island.cjs`) không phụ thuộc cấu trúc thư mục; cần thêm script build (chưa làm; esbuild chỉ là phụ thuộc gián tiếp của vite, nên cân nhắc).
- **D: không có CLI độc lập; chỉ dùng HTTP/hook** (đã có API; CLI chỉ là tiện).
- **E (không khuyến nghị): bật lại `runAsNode`.** Mở lại đúng đường tấn công mà fuse này đóng (mục 1 bước 5), nên chỉ chọn nếu chấp nhận rủi ro đó.

Chờ quyết định của chủ dự án trước khi sửa `la-cli`/NSIS/`electron-builder.yml`.

## 3. CI, Dependabot, release

### `ci.yml`
- Job `quality` giữ nguyên (typecheck, test, build, Ownership); chỉ ghim action theo SHA và `persist-credentials: false`.
- Job mới `supply` (ubuntu, chỉ cần `package.json`+`package-lock.json`, không `npm ci`, không tải Electron):
  - `npm audit` qua `scripts/audit-gate.mjs --omit dev --level high`: lỗ hổng ≥ high ở phụ thuộc chạy thật → **đỏ**; **lỗi mạng/registry → chỉ `::warning::`, không đỏ và không coi là đạt**; lỗi không rõ → đỏ.
  - Bước báo cáo riêng cho Electron: `--only electron --level high --report` (không bao giờ đỏ) vì `--omit=dev` không thấy Electron (xem mục 5). Khi nâng Electron xong, bỏ `--report` để thành cổng chặn.
  - `scripts/check-licenses.mjs` (+ `scripts/license-policy.json`).
  - `scripts/sbom.mjs` (gọi `npm sbom --sbom-format cyclonedx --package-lock-only`, `--omit dev` cho bản chạy thật + bản đầy đủ), tải lên artifact `supply-chain-reports` cùng `license-report.json`.
- Ghim: `actions/checkout` v4.4.0, `actions/setup-node` v4.4.0, `actions/upload-artifact` v4.6.2, mỗi cái theo SHA commit lấy từ API GitHub ngày 2026-12-18. Tôi chủ ý giữ họ **v4** (đã chạy ổn ở CI hiện tại) thay vì nhảy lên v7 chưa thử; Dependabot sẽ đề xuất nâng. `permissions: contents: read`.

### `dependabot.yml`
npm + github-actions, hằng tuần (thứ Hai 06:00 giờ VN), gom nhóm (`electron-toolchain` riêng, `runtime-minor-patch`, `dev-minor-patch`, `github-actions`), nhãn `dependencies`/`github-actions`, tiền tố commit `chore(deps)`/`chore(ci)`. Chủ dự án cần tạo hai nhãn đó trong kho và bật *Dependabot security updates* (⚠️ không làm được từ mã).

### `release.yml`
- Thêm cổng audit + kiểm giấy phép trước build; SBOM (hai tệp) + `SHA256SUMS` đính kèm Release; ghi chú Release nhắc các tệp đó.
- **SignPath có điều kiện:** ba bước (tải trình cài chưa ký lên → `signpath/github-action-submit-signing-request@f6fab669…` (v3.3, tên đầu vào đã đối chiếu `action.yml`) → thay tệp) chỉ chạy khi `SIGNPATH_ENABLED == 'true'`, tức đủ **bốn** thứ do chủ dự án đặt: secret `SIGNPATH_API_TOKEN` + variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`. Mặc định bỏ qua và ghi chú ghi "Bản CHƯA ký số". Đã cấu hình mà ký lỗi → job **thất bại** (không phát hành bản chưa ký âm thầm). SHA-256 và `latest.json` được tính **sau** khi ký.
- Quyền: workflow `permissions: {}`; job xin `contents: write` + `actions: read`.
- ⚠️ **Chưa chạy trên runner.** Chỉ có test văn bản. Điểm rủi ro cần xem ở lần chạy đầu: `env` cấp job dùng `secrets`/`vars` trong biểu thức `&&`; tên tệp trong zip SignPath; cấu hình "Artifact Configuration" phía SignPath (gốc `zip-file` chứa `pe-file`).
- Chưa kiểm `sha256sum` trên runner Windows (Git Bash có sẵn; lệnh dùng cú pháp chuẩn).
- Thay đổi workflow do **sec-update** đề xuất (`NOTES/sec-update.md` mục 1, đọc từ `origin/feat/sec-update`): **đã áp** ở nhánh này:
  - (a) `release.yml`: `make-update-manifest.mjs … --valid-days 60` (cờ có sẵn ở script trên nhánh sec-update; script hiện ở nhánh này bỏ qua cờ lạ nên không vỡ trước khi gộp);
  - (b) workflow mới `.github/workflows/refresh-manifest.yml` (làm mới `latest.json` ngày 5 hằng tháng; ghim SHA, `permissions` tối thiểu; bỏ qua khi không có `UPDATE_SIGNING_KEY`). **Phụ thuộc cờ `--refresh` của script trên `feat/sec-update`**: chỉ chạy đúng sau khi gộp hai nhánh. ⚠️ chưa chạy thật.
  - Hệ quả tôi tự thêm: `SHA256SUMS` **không** chứa `latest.json` (mỗi tháng nó bị ký lại nên băm đổi).
  - Chưa áp mục 1c (đặt `UPDATE_MIN_SCHEME = 2` trong `src/main/updater.ts`): sau bản v2 có khóa đầu tiên; ngoài vùng tôi.

## 4. Tài liệu
- `CODE_SIGNING_POLICY.md`: theo mẫu SignPath Foundation (vai trò Authors/Reviewers/Approvers với chỗ `<tên>`, riêng tư, MFA, phạm vi chỉ ký trình cài build từ workflow). **Dòng ghi công "Free code signing provided by SignPath.io, certificate by SignPath Foundation" nằm trong khối chú thích HTML** (cả ở tệp này lẫn README), kèm ghi rõ "THÊM SAU KHI ĐƯỢC DUYỆT"; đầu tệp ghi "Trạng thái: CHƯA ký". Test giữ điều này (không hiển thị).
- `docs/signpath-application.md`: checklist 14 điều kiện, ✅/⚠️/❌, việc chủ dự án phải làm, **không nộp đơn**. Nguồn: `signpath.org/terms` (tự nhận là bản **nháp**) + tài liệu SignPath GitHub. Trang `signpath.org/apply` tải bằng JavaScript nên tôi **không đọc được biểu mẫu**: các trường biểu mẫu và số bản phát hành tối thiểu **chưa xác minh**.
- `SECURITY.md`: báo qua GitHub Private Vulnerability Reporting hoặc email `<…>` (chủ dự án điền); xác nhận trong 7 ngày, đánh giá trong 14 ngày (mục tiêu cố gắng, không hợp đồng), công bố tối đa 90 ngày; phạm vi trong/ngoài; không có bug bounty.
- `docs/releases/PROCESS.md`: thêm SignPath, các bước CI mới, mục "Kiểm tra bản tải về" (SHA-256 bằng `Get-FileHash`/`sha256sum -c`, chữ ký Authenticode, Ed25519 qua `release-check.mjs --manifest`) và hướng dẫn SmartScreen ("Thông tin thêm → Vẫn chạy"). **Không sửa `SIGNING.md`.**
- `README.md`: thêm mục "Bảo mật" + khối ghi công dạng chú thích. `THIRD_PARTY_NOTICES.md`: kết quả kiểm giấy phép, công cụ quét.

## 5. Quét độ cứng (số thật)

### `npm audit`
- `npm audit --omit=dev --audit-level=high`: **0 lỗ hổng** (8 gói chạy thật).
- `npm audit` đầy đủ: 18 gói (2 critical, 3 high, 13 moderate). Phân loại mức cao/nghiêm trọng:

| Gói | Mức | Thực tế | Xử lý |
|---|---|---|---|
| **electron 38.8.6** | high (32 khuyến cáo: 9 high, 16 moderate, 7 low) | **Đi kèm bản phát hành** (đóng gói nguyên Electron). Một số khuyến cáo liên quan app này: "File and HTTP protocol handlers allow cross-origin reads without corsEnabled" (renderer nạp bằng `file://`), "Context isolation bypass via Function.prototype.bind hijack", "contextBridge object copy honors prototype setters", sandbox/popup (`window.open`), `<webview>`; nhiều cái khác thuộc tính năng app không dùng (offscreen rendering, extension API, Squirrel.Mac, DevTools). **Chưa phân tích từng khuyến cáo.** | ❌ **Chưa sửa, ngoài vùng** (sửa = nâng `electron` ở `package.json`; `npm audit` đề xuất `electron@45.8.1`, bản chính). Người tích hợp quyết, chạy lại: bộ fuse + `file://` + `contextBridge` + toàn bộ test + thử app đóng gói. Electron chỉ hỗ trợ vài bản chính mới nhất nên 38 nhiều khả năng **đã hết hỗ trợ** (⚠️ chưa đối chiếu lịch phát hành chính thức). Hôm nay CI báo cáo chứ không chặn. |
| extract-zip (high) | high | Phụ thuộc của công cụ tải Electron/`@electron/get` lúc build; không đi kèm bản phát hành | Chấp nhận: chỉ chạy trên máy build, đọc tệp zip từ GitHub Releases chính thức của Electron. Hết khi nâng Electron/electron-builder |
| tar (high) | high | Phụ thuộc của công cụ build (electron-builder), không đi kèm | Chấp nhận như trên |
| vitest (critical) / tinypool (critical) / @vitest/mocker | critical/moderate | Chỉ test; `vitest run` không mở máy chủ; không đi kèm. Sửa = vitest 5 (bản chính, không thuộc vùng này) | Chấp nhận, nên nâng ở một PR riêng (Dependabot) |
| 13 mục moderate | moderate | glob/minimatch/rimraf/semver/… trong chuỗi electron-builder | Chấp nhận (công cụ build); `npm audit fix --force` đề xuất **hạ** electron-builder xuống 25.1.0, không làm |

⚠️ Lưu ý khi đọc kết quả: `npm audit` tự phân loại vitest là "critical" do `tinypool`; tôi chưa đọc từng khuyến cáo ngoài tiêu đề.

### Electronegativity 1.10.3 (Apache-2.0), `npx @doyensec/electronegativity -i . -e 38.8.6 -r -o …csv`
Chạy trong 26 giây; quét cả `src/` và `dist/` nên phát hiện trùng. **41 dòng, không có HIGH.** (Công cụ không nhận ra "38.0.x" nên bộ kiểm "security fixes" không chạy; đã dùng `npm audit` thay.)

| Mã kiểm | Mức | Số | Ở đâu | Phân loại |
|---|---|---|---|---|
| `OPEN_EXTERNAL_JS_CHECK` | MEDIUM (TENTATIVE) | 14 vị trí ở `src` (+ bản `dist` trùng) | `launcher.ts`, `calendar/oauth.ts`, `app/actions.ts`, `ipc-assistant.ts`, `ipc-shelf.ts`, `tools-wire.ts`, `features/controls.ts`, `features/lnc.ts`, `launcher/providers/answers.ts`, `modules/calendar.ts` (3), `modules/inbox.ts` (2) | **Ngoài vùng → ghi cho sec-electron/người tích hợp.** Đã đọc 8 chỗ: có kiểm sơ đồ (`^https?://` ở `ipc-shelf`, `lnc`, `calendar`; `safeUri` ở `inbox`; `isAllowedMeetingUrl` ở `calendar.join`; URL dựng cố định `duckduckgo.com` ở `actions`; `buildMailto` ở `tools-wire`; `settingsUri` whitelist ở `controls`). **Chưa thấy kiểm** ở `launcher.ts:167` (`case "web"`, `a.url`) và `ipc-assistant.ts:68` (URL từ chat): cần xác nhận nguồn URL. Đề xuất một hàm `safeOpenExternal(url)` (chỉ `https:`, `mailto:`, `ms-settings:` tùy ngữ cảnh) dùng chung. Chưa xem hết 14 |
| `AUXCLICK_JS_CHECK` | MEDIUM (FIRM) | 3 | `launcher.ts:84`, `window.ts:48`, `window.ts:110` (`new BrowserWindow`) | **Ngoài vùng** (`window.ts` của sec-electron; `launcher.ts` của tools-launcher). Cần `setWindowOpenHandler` từ chối + chặn `will-navigate` (đã có ở `web-contents-created` toàn cục theo m10-plan). Ghi cho sec-electron xác nhận bằng test |
| `PRELOAD_JS_CHECK` | MEDIUM (FIRM) | 3 | cùng các cửa sổ trên | Báo "xem lại preload". `contextIsolation`/sandbox: sec-electron kiểm. Chấp nhận như thông tin, không phải lỗi tự thân |
| `CSP_GLOBAL_CHECK` | LOW (CERTAIN) | 6 | `index.html`, `launcher.html`, `settings.html` (src + dist): `style-src 'unsafe-inline'`, `script-src 'unsafe-inline' http://localhost:5173` | **Ngoài vùng** (`src/renderer/*.html` thuộc sec-electron, đang làm CSP chặt cho bản đóng gói) |
| `AVAILABLE_SECURITY_FIXES_GLOBAL_CHECK` | INFORMATIONAL | 1 | `package.json` | Thay bằng `npm audit` ở trên |

Không có phát hiện về `nodeIntegration`, `contextIsolation` tắt, `webSecurity` tắt, `allowRunningInsecureContent`, `remote`, `webview`, `shell.openExternal` với dữ liệu không kiểm ở **mức công cụ nhận ra**. Công cụ là quét tĩnh theo mẫu: không thay cho audit thủ công của sec-electron.

### Kiểm giấy phép (`scripts/check-licenses.mjs`)
488 gói trong lock: MIT 395, ISC 44, BSD-3-Clause 17, Apache-2.0 10, BlueOak-1.0.0 9, BSD-2-Clause 6, 0BSD/Python-2.0/CC-BY-4.0 mỗi loại 1, ba biểu thức OR (có MIT/ISC/CC0), WTFPL 1. Không gói chạy thật nào vi phạm. **Một giấy phép lạ được ghi nhận, không bỏ qua:** `truncate-utf8-bytes@1.0.2` (WTFPL), chỉ trong công cụ build (electron-builder → sanitize-filename); đã thêm ngoại lệ **có lý do** vào `scripts/license-policy.json` (WTFPL được FSF xếp là giấy phép tự do tương thích GPL). Không đổi giấy phép của dự án.

## 6. Test `tests/supply/**`
`6` tệp (`fuses`, `workflows`, `dependabot`, `licenses`, `audit-sbom`, `docs`) — số lượng và kết quả chạy cuối ghi ở báo cáo cuối của tôi (xem dưới "Kết quả chạy"). Gồm: giá trị đủ khóa/đúng của `electronFuses` + không khóa lạ; mọi `uses:` ghim SHA + comment tag; không chuỗi giống bí mật; SignPath có điều kiện (đủ bốn thông tin, cả ba bước, tên đầu vào khớp `action.yml`, ký trước khi tính SHA, không `continue-on-error`); dependabot hợp lệ; trình kiểm giấy phép trên cây thư mục giả (giấy phép lạ/thiếu **bị ghi nhận**, ngoại lệ phải có lý do, dev ≠ prod, CLI thoát 0/1/2) và trên repo thật; `audit-gate` (lỗi mạng ≠ lỗ hổng); `npm sbom` thật; tài liệu (ghi công chỉ ở dạng chú thích, SmartScreen, SECURITY). Khối `describe.skipIf` đọc lại fuse trong `release\win-unpacked` khi máy đã build bản đóng gói.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **QUYẾT ĐỊNH (chủ dự án): CLI `island` khi RunAsNode tắt** — chọn A/B/C/D/E ở mục 2b. Khuyến nghị A (Node hệ thống ≥ 18 + `asarUnpack`). Sau khi chọn: sửa `NOTES/la-cli.md` (shim), `electron-builder.yml` (`asarUnpack`/`extraResources`), `packaging/installer.nsh` (chép shim, PATH), không dùng `ELECTRON_RUN_AS_NODE`.
2. **PHẢI sửa trước khi phát hành bản có fuse: trình gỡ NSIS** (mục 2a): thêm `src/main/cleanup-cli.ts` + dòng gọi trong `src/main/index.ts`, sửa `packaging/installer.nsh`, xóa `packaging/uninstall-cleanup.cjs`; **thử** trình gỡ im lặng (`/S`) và có hỏi, trên bản cài build riêng (`appId`/`productName` riêng như đã làm ở `NOTES/release.md`), không đụng bản đã cài.
3. **Nâng Electron** (mục 5): quyết định bản chính mới, rồi chạy lại `npx electron-builder --dir`, `npx @electron/fuses read …`, bộ thử cô lập (kịch bản `fuse-smoke.mjs` ở thư mục tạm của phiên này; có thể đưa vào `scripts/` nếu muốn lưu), toàn bộ test + E2E; bỏ `--report` ở bước Electron trong `ci.yml`.
4. **`grantFileProtocolExtraPrivileges`**: nếu muốn `false`, chuyển nạp renderer sang giao thức tùy biến `app://` (sec-electron: `windows.ts`/`window.ts`/CSP/`web-contents-created`); sau đó đổi `electron-builder.yml` và `tests/supply/fuses.test.ts` (`WANT.grantFileProtocolExtraPrivileges`), thử lại bằng bộ thử cô lập.
5. **`--remote-debugging-port` ở bản đóng gói** (mục 1, giới hạn): quyết định có chặn không (sec-electron).
6. **`openExternal`/AUXCLICK/CSP** (mục 5): chuyển cho sec-electron: một hàm `safeOpenExternal`; kiểm `launcher.ts:167`, `ipc-assistant.ts:68`.
7. **Gộp `feat/sec-update` và `feat/sec-supply`**: workflow đã áp phần đề xuất của sec-update (mục 3); `refresh-manifest.yml` cần script `--refresh` của sec-update. Sau khi gộp, chạy `npx vitest run tests/supply tests/release`; làm các mục sec-update còn lại (UI, `UPDATE_MIN_SCHEME`) theo `NOTES/sec-update.md`.
8. **Cấu hình trên GitHub (chủ dự án, không làm bằng mã được):** bật *Private vulnerability reporting* + *Dependabot security updates*; tạo nhãn `dependencies`, `github-actions`; bảo vệ nhánh `main`; điền `<tên>`/email vào `CODE_SIGNING_POLICY.md` và `SECURITY.md`; đọc `docs/signpath-application.md` rồi tự nộp đơn nếu muốn. Chỉ bỏ chú thích dòng ghi công SignPath (README + `CODE_SIGNING_POLICY.md`) sau khi có bản ký thật; test `tests/supply/docs.test.ts` đang giữ chúng ở dạng chú thích và sẽ cần cập nhật lúc đó.
9. **`.gitignore`**: thêm `/sbom` và `license-report.json` nếu chạy `npm run sbom`/`npm run licenses -- --json` trên máy (tôi không sửa `.gitignore`, ngoài vùng).
10. **`package.json`**: tôi chỉ thêm 4 script (`audit:prod`, `audit:electron`, `licenses`, `sbom`); không đụng dependencies. `package.json` không có khóa `build` (cấu hình ở `electron-builder.yml`).
11. **Trước khi gộp**: chạy CI thật một lần cho job `supply` và (trên nhánh thử, với tag `v0.0.0-rc.0` ở kho phụ hoặc `workflow_dispatch` tạm) toàn bộ `release.yml`; tôi chưa làm được vì không có runner.

## Kết quả chạy (2026-12-18)
- `npx vitest run tests/supply tests/release`: **14 tệp, 238 test đạt** (supply 79 = dependabot 5, docs 13, workflows 22, licenses 19, fuses 9, audit-sbom 11; release 159 không đổi). Trong đó khối đọc fuse từ `release\win-unpacked` có chạy (máy này đã build bản đóng gói); ở máy chưa build thì tự bỏ qua.
- `npm run typecheck`: đạt.
- `node scripts/check-licenses.mjs` (repo thật): đạt. `node scripts/audit-gate.mjs --omit dev --level high`: đạt (0). `node scripts/audit-gate.mjs --only electron --level high` (không `--report`): thoát 1 (đúng, xem mục 5).
