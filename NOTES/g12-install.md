# Gói 12 — g12-install (gỡ cài, cập nhật hook, khởi động trễ, chế độ an toàn)

Nhánh `feat/g12-install`. Chỉ sửa trong vùng của agent này, cộng ba dòng đăng ký (`features/index.ts`, `preload.ts` NAMESPACES, `global.d.ts`). Mọi chỗ ngoài vùng nằm ở "YÊU CẦU CHO NGƯỜI TÍCH HỢP" bên dưới. Hướng dẫn người dùng: `docs/uninstall.md`.

## Đã làm

### 1. Gỡ cài sạch — `packaging/installer.nsh`, `packaging/island.cmd`, `src/core/startup-uninstall.ts`
- Xóa giá trị Run và StartupApproved\Run (tên = appId). Hai hộp thoại song ngữ (hook / dữ liệu) mặc định Không, `/SD IDNO`. Cờ gỡ im lặng `--remove-hooks`, `--delete-app-data`. Cập nhật (`isUpdated`) không đụng gì.
- Gỡ hook qua `"$INSTDIR\Agent Island.exe" --agent-island-cleanup-hooks` (đã có trong `src/main/cleanup-cli.ts`, trước khóa một-bản).
- Giữ hook mà xóa dữ liệu → ghi "bia mộ" `~/.agent-island/hook.js` (`process.exit(0);`). Test đối chiếu chuỗi trong NSIS với `TOMBSTONE_HOOK_JS`.
- Sửa lỗi có sẵn: `installer.nsh` không có BOM UTF-8 nên tiếng Việt thành chữ loạn (đo bằng makensis 3.0.4.1). Đã thêm BOM + test chặn lỗi quay lại.
- `island.cmd`: nếu không có `node` thì báo lỗi song ngữ ra stderr, thoát 127 (một dòng, vì `.gitattributes` ép LF).

### 2. Cập nhật hook khi đổi phiên bản — `src/core/startup-hooks.ts`, `src/main/hooks-repair/{check,flow}.ts`
- `analyzeHooks` (thuần): so với bản hook "kỳ vọng" của phiên bản đang chạy: trạng thái `absent | ok | drift`, lý do `path | command | events | script-missing | status-line`. Dấu vân tay FNV-1a của trạng thái lệch.
- `checkHooks` chỉ ĐỌC. Chỉ khi lệch mới hỏi (luôn qua hộp thoại, không tự sửa). Chọn "Cập nhật": sao lưu nguyên văn tệp rồi sửa đúng mục của Agent Island (giữ mục người dùng, giữ PermissionRequest). "Để sau": không đổi tệp nào. "Đừng hỏi nữa": nhớ dấu vân tay ở `DATA_DIR/hooks-repair.json`, hỏi lại chỉ khi trạng thái lệch đổi.
- Lưới an toàn: nếu `hookTarget` không chứa chuỗi `agent-island` thì không nhận ra được mục của mình → báo lỗi `hook-target-not-recognizable`, không ghi gì.
- Không có hook nào được cài thì không hỏi, không ghi.

### 3. Khởi động cùng Windows trễ — `src/core/startup-delay.ts`, `src/main/autostart.ts`
- Mục Run ghi kèm `--autostart`. Chỉ khi có cờ này app mới chờ `features.startup.delaySec` (mặc định 8, 0–120). Chạy tay không bị chậm. Mở bản thứ hai trong lúc chờ thì cắt ngắn chờ.
- Hạ ưu tiên tiến trình 60 s sau khi tự khởi động.
- `applyAutostart(a, wanted)`: bật → luôn ghi; tắt → chỉ gỡ khi đang bật (không ghi thừa).

### 4. Chế độ an toàn sau tắt bất thường — `src/core/startup-safe.ts`, `src/main/startup/{run-state,gate,index}.ts`, `src/main/features/startup.ts`
- `DATA_DIR/run-state.json`: cờ "đang chạy", thành `healthy` sau 90 s, thành `clean` khi before-quit / session-end / thoát tiến trình.
- `decideStartMode` (hàm thuần): lần đầu → bình thường; thoát sạch → bình thường; đổi phiên bản → bình thường (cập nhật không phải sự cố); 3 lần chết sớm (trước mốc khỏe) liên tiếp, hoặc 5 lần tắt bất thường bất kỳ, trong 30 phút → an toàn; ít hơn → bình thường, chỉ ghi nhật ký. (Đổi 2026-12-23: trước đó một lần bị giết sớm là đủ, nên script cài đặt/dev giết app đã làm người dùng mất module mà không có crash nào.)
- An toàn = tắt module tùy chọn TRONG BỘ NHỚ trước `mods.host.sync` (không sửa `config.json` của người dùng), giữ `agents` và `updater`. Bản gốc ghi trong `run-state.safe.restore`. Tự kết thúc (`src/main/startup/auto-restore.ts`): chạy ổn khoảng 95 s ở chế độ an toàn → tự bật lại mọi module và theo dõi; chết trong lúc theo dõi → an toàn lại ngay, lần thử sau chờ 10 phút, 1 giờ, rồi 6 giờ. Trong lúc an toàn, lưu cài đặt không ghi giá trị tắt tạm xuống `config.json`. Người dùng vẫn thoát ngay được bằng một nút.
- Hộp thoại giải thích khi vào chế độ; thông báo bấm được khi vẫn còn trong chế độ.
- IPC `startup:status | exit-safe | enable-module | hooks-repair`, sự kiện `startup:changed`.

**Lệch có chủ ý so với kế hoạch:** kế hoạch viết "cờ sót → an toàn". Làm đúng chữ thì mỗi lần máy tắt điện/hết pin sau cả ngày chạy ổn cũng thành chế độ an toàn. Mặc định `strict:false`: tắt bất thường SAU mốc khỏe chỉ tính một lần, vòng lặp mới vào an toàn. Muốn đúng chữ: `features.startup.strictSafeMode = true` (đã chạy thật, xem dưới).

## Đã chạy thật

Bảng dưới là số đo của chính sách cũ. Chính sách 2026-12-23: `real-run.mjs safe` và `real-run.mjs auto` (tự bật lại sau 97 s, chết ngay sau đó thì an toàn lại).

Cách chạy: Electron chưa đóng gói, build `dist/`, thư mục tạm cho `AGENT_ISLAND_HOME`, `--user-data-dir`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, cổng CDP riêng, thoát bằng `Browser.close`; chỉ kill PID do script mở. Không đụng `~/.claude`, `~/.codex`, `~/.agent-island`, registry, bản đã cài. (Bản dev không ghi run-state, trừ khi `AGENT_ISLAND_STARTUP_GUARD=1`.)

| Việc | Kết quả |
| --- | --- |
| Test đơn vị `tests/startup` + `tests/install` | ✅ 101/101, 9 tệp |
| `npm run typecheck` | ✅ |
| Test cũ (`rails release integrate supply qa/recover qa/integ`) sau khi nối | ✅ 590 đạt, 2 bỏ qua (43 tệp) |
| E2E `safe` | ✅ 24/24: lần đầu bình thường; kill theo PID → lần sau `unclean-early` an toàn; media/pomodoro/notes/power/schedule tắt, `agents` vẫn nhận sự kiện hook thật; `config.json` không đổi từng byte; ít helper PowerShell hơn (2 so với 3); bật lại một module; thoát an toàn lưu lại; đóng sạch → `clean-exit`; an toàn dính qua lần khởi động sạch |
| E2E `healthy` | ✅ 3/3: sau 95 s `healthy=true`; kill sau khi khỏe → `unclean-late` bình thường; `strictSafeMode=true` → `unclean-strict` an toàn |
| E2E `delay` | ✅ chạy tay: cửa sổ ~0.85–1.0 s; `--autostart` + `delaySec=5`: cửa sổ sau 5789 ms, trong lúc chờ không có run-state/cửa sổ; bản thứ hai cắt chờ 60 s còn ~3.3 s |
| E2E `hooks` + `cleanup` | ✅ 28/28: "Để sau" giữ nguyên từng byte; "Cập nhật" sao lưu nguyên văn, giữ mục người dùng và PermissionRequest; "Đừng hỏi" nhớ; chưa cài hook → không hỏi/không ghi; `--agent-island-cleanup-hooks` thật thoát 0 sau ~450 ms, khôi phục đúng cả hai tệp, chạy lặp không đổi, `settings.json` hỏng → thoát 1 và không sửa |
| E2E `orphan` | ✅ 4 helper PowerShell, kill PID chính (không kill cây) → hết sau 6 s |
| **Biên dịch NSIS thật** | ✅ `npx electron-builder --win nsis` ra thư mục tạm (không ký, KHÔNG chạy bộ cài; xóa sau đó; `release/` không đụng): bộ cài + `__uninstaller` dựng được với `installer.nsh` mới (126 MB). Chỉ chứng minh **biên dịch được**, không chứng minh hành vi lúc chạy. |

## ⚠️ Cần máy sạch (Windows 10/11 VM hoặc Sandbox) — chưa chạy được ở đây

1. Chạy bộ cài thật rồi gỡ: hộp thoại tiếng Việt hiển thị đúng (BOM mới chỉ kiểm qua tập lệnh nhỏ bằng makensis), mặc định Không, `/S` → giữ hết.
2. `Uninstall Agent Island.exe /S --remove-hooks --delete-app-data`: hook và dữ liệu biến mất, tombstone chỉ ghi khi giữ hook + xóa dữ liệu (`/S --delete-app-data`).
3. Registry thật: sau khi bật "Khởi động cùng Windows" giá trị Run có `--autostart` (Electron đọc lại khớp tham số); sau gỡ cả hai giá trị bị xóa. Cố ý không đụng HKCU thật.
4. Đăng xuất/tắt máy Windows có đánh dấu `clean` (sự kiện `session-end`) hay không.
5. Khởi động Windows thật: `--autostart` + trễ 8 s, tiến trình hạ ưu tiên.
6. Bộ cài của người dùng khác/máy cài toàn máy: nhánh `$PROFILE` có thể trỏ nhầm tài khoản.
7. Cập nhật đè bản cũ (`--updated`): trình gỡ bản cũ không đụng hook/dữ liệu.

## Giới hạn / ghi chú
- Chưa có giao diện renderer (không có ô "Trễ khởi động" trong Cài đặt, không có biểu ngữ chế độ an toàn). Hiện dùng hộp thoại và thông báo gốc của hệ điều hành. IPC `startup:*` sẵn để làm UI sau.
- Mục hook có đường dẫn không chứa `agent-island` không được nhận ra (đã có từ trước; thêm lưới an toàn cho sửa hook).
- electron-builder đã tự đóng app đang chạy trước `customUnInstall`; hai hộp thoại hiện ra sau đó.
- Không sửa `crash-recovery.ts` (Gói 11): mọi thứ thêm vào, không đổi hành vi cũ.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Áp patch** `NOTES/g12-install-integration.patch` (`git apply NOTES/g12-install-integration.patch`; đã kiểm `--check` đạt): (a) `src/main/index.ts`: `import { startupGate } from "./startup";` và `app.whenReady().then(() => startupGate()).then(boot)`. Cần cho chế độ an toàn SỚM và trễ khởi động. Nếu không áp, `features/startup.ts` vẫn tự chạy cổng ở muộn (không có trễ, không chặn module nào khởi động trước đó). (b) `src/main/settings-fragments/index.ts`: nhập và thêm `startup` vào `FRAGMENTS` (mặc định `delaySec:8, strictSafeMode:false, checkHooks:true`).
2. (Tùy chọn) Thay hai chỗ gọi thẳng `app.setLoginItemSettings` ở `src/main/index.ts` (~dòng 239) và `src/main/app/settings-apply.ts` (~dòng 66) bằng `applyAutostart` trong `src/main/autostart.ts` để luôn ghi kèm `--autostart`. `electronAutostart()` mặc định đã có cờ nên `release.ts` vẫn khớp.
3. (Tùy chọn) UI: ô "Trễ khởi động (giây)" trong Cài đặt → `features.startup.delaySec`; biểu ngữ ở Sức khỏe/Island khi `startup:status` trả `mode:"safe"` kèm nút gọi `startup:exit-safe` / `startup:enable-module`; sự kiện `startup:changed` để làm mới.
4. (Tùy chọn) Thêm `*.cmd text eol=crlf` vào `.gitattributes` nếu muốn `island.cmd` CRLF trong repo; hiện LF vẫn chạy (script một dòng).
