# Gỡ cài đặt Agent Island

Trình gỡ (NSIS, cài theo từng người dùng) chỉ dọn những gì Agent Island đã tạo. Mặc định nó **giữ** hook của agent và dữ liệu của bạn, trừ khi bạn chọn xóa.

## Việc trình gỡ làm

| Việc | Mặc định | Ghi chú |
| --- | --- | --- |
| Xóa mục "khởi động cùng Windows" | Luôn làm | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` và `...\Explorer\StartupApproved\Run`, giá trị tên `vn.ics.agent-island`. |
| Gỡ hook khỏi Claude Code (`~/.claude/settings.json`) và Codex (`~/.codex/hooks.json`) | **Hỏi, mặc định Không** | Chỉ gỡ đúng mục của Agent Island, có bản sao lưu `*.bak-…` cạnh tệp. Mục của người dùng/công cụ khác giữ nguyên. |
| Xóa dữ liệu `~/.agent-island` và `%APPDATA%\Agent Island` | **Hỏi, mặc định Không** | Gồm cài đặt, lịch sử, nhật ký. |
| Giữ hook nhưng xóa dữ liệu | — | Để lại "bia mộ" `~/.agent-island/hook.js` (một dòng `process.exit(0);`), `codex-hook.js` (cũng vậy) và `hook.ps1` (một dòng `exit 0`) để agent không báo lỗi ở mỗi sự kiện. Cài lại sẽ ghi đè bia mộ bằng hook thật. |

Khi **cập nhật** (trình gỡ của bản cũ chạy với `--updated`) trình gỡ không đụng tự khởi động, hook hay dữ liệu.

Hai hộp thoại đều song ngữ Việt/Anh. Không ai bấm gì (gỡ im lặng `/S`) thì tương đương "Không" cho cả hai.

## Gỡ im lặng (winget / IT)

```
"Agent Island\Uninstall Agent Island.exe" /S --remove-hooks --delete-app-data
```

- `/S`: không hộp thoại.
- `--remove-hooks`: gỡ hook (không hỏi).
- `--delete-app-data`: xóa dữ liệu (không hỏi).
- Không truyền cờ nào: giữ hook và dữ liệu.

## Dọn tay (nếu trình gỡ không chạy được)

1. Gỡ hook mà không cần trình gỡ: `"…\Agent Island.exe" --agent-island-cleanup-hooks` (mã thoát 0 = xong; 1 = tệp cấu hình hỏng, không sửa gì). Lệnh này an toàn khi chạy lặp lại.
2. Xóa `~/.agent-island` và `%APPDATA%\Agent Island` nếu muốn mất dữ liệu.
3. Xóa giá trị `vn.ics.agent-island` ở hai khóa Run nói trên (hoặc tắt "Khởi động cùng Windows" trong Cài đặt trước khi gỡ).

Giới hạn đã biết: Agent Island nhận ra mục của mình qua chuỗi `agent-island` trong lệnh hook. Nếu bạn đặt `AGENT_ISLAND_HOME` ở đường dẫn không chứa chuỗi đó thì hook ở đó không được nhận ra (không kiểm tra, không sửa, không gỡ). Khi đó hãy sửa tay `settings.json`/`hooks.json`.

## Thử mà không đụng máy thật

Mọi thử nghiệm dùng thư mục tạm, không cần trình cài/gỡ thật:

```
npm run build
node tests/install/e2e/real-run.mjs cleanup
```

Script tự tạo thư mục tạm cho `AGENT_ISLAND_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` và hồ sơ Electron, rồi dọn đi. Cần `startupGate` đã nối vào `src/main/index.ts` (xem `NOTES/g12-install-integration.patch`).

Các phần của `tests/install/e2e/real-run.mjs`: `safe | healthy | delay | hooks | cleanup | orphan`. Kiểm đơn vị: `npx vitest run tests/startup tests/install`.

Kiểm trình gỡ thật cần máy sạch (Windows Sandbox/VM): cài `Agent-Island-Setup-<version>.exe`, bật hook, bật khởi động cùng Windows, gỡ, rồi đối chiếu bảng ở trên (xem `NOTES/g12-install.md`, mục ⚠️).
