# Tài liệu cho người phát triển

Dành cho người muốn chạy từ mã nguồn, sửa hoặc phát hành Agent Island. Người dùng cuối xem [README](../README.md) và [user-guide.md](user-guide.md). Quy tắc đóng góp ở [CONTRIBUTING.md](../CONTRIBUTING.md); bản đồ vùng mã ở [OWNERSHIP.md](../OWNERSHIP.md); chỉ mục ghi chú thiết kế ở [NOTES/INDEX.md](../NOTES/INDEX.md).

**Công nghệ:** Electron 45 + TypeScript + React 19 + Motion. Giao diện và ý tưởng tham khảo [Quiera Island](https://github.com/quierapro/quiera-island) (GPL-3.0), viết lại bằng TypeScript, không chép mã; vì vậy dự án theo **GPL-3.0-or-later** (xem `LICENSE`, `THIRD_PARTY_NOTICES.md`).

## Yêu cầu

- Windows 10/11 (đã kiểm chứng trên Windows 11). Code có nhánh macOS nhưng **chưa kiểm chứng**.
- Node.js 22+ (CI chạy Node 22 và 24).
- Claude Code (đã thử 2.1.347–2.1.348) và/hoặc Codex CLI (đã thử 0.166.0) nếu muốn theo dõi hoặc dùng làm trợ lý.

## Chạy từ mã nguồn

```sh
npm install
npm run build          # tsc (main) + vite (renderer)
npm start              # build rồi chạy app (khay hệ thống + island)
npm run dev            # chạy với vite dev server
npm run test:win      # vitest, tự chuẩn hóa chữ ổ đĩa viết hoa (`D:\…`; `d:\…` làm vitest báo "No test suite found")
npm run qa            # typecheck + test + cổng lõi + quét bí mật (xem CONTRIBUTING.md, docs/qa-matrix.md)
npm run simulate       # bơm sự kiện giả khi app đang chạy, không cần Claude
AGENT_ISLAND_MOCK_CHAT=1 npm run dev   # trợ lý dùng provider giả, không tốn token
```

Sau khi build, cài hook bằng dòng lệnh: xem mục hook trong [user-guide.md](user-guide.md#kết-nối-agent) (`npm run install-hooks`, `npm run uninstall-hooks`).

Mở thẳng một trang Cài đặt khi phát triển: biến môi trường `AGENT_ISLAND_SETTINGS=#trouble` (phần sau dấu `#` là mã trang, chữ thường).

## Trạng thái phiên
| Trạng thái | Nguồn |
|---|---|
| idle | `SessionStart`; hoặc `Interrupt` (bạn nhấn Esc; chưa kiểm bằng phím Esc thật, dự phòng theo PID) |
| running | `UserPromptSubmit`, `PreToolUse`, `PostToolUse` |
| waiting | `Notification` loại `permission_prompt` / `elicitation_*` / `agent_needs_input`; hoặc có yêu cầu quyền đang giữ |
| done | `Stop` / `StopFailure` |
| stale | đang running nhưng không có hook **và** transcript không đổi trong ngưỡng (mặc định 120 s) |
| ended | `SessionEnd`, hoặc PID của Claude không còn; Codex không cho PID nên dựa vào tiến trình `codex.exe` và thời gian im lặng |

`idle_prompt` (Claude nhắc "đang chờ bạn" sau khi đã xong) bị bỏ qua có chủ đích, để phiên *done* không bị kéo về *waiting*. Không có trạng thái "error": tool lỗi chỉ tô đỏ bước đó.

## Trọng tài hiển thị
Lõi `src/core/arbiter.ts` (hàm thuần, có test) quyết định thứ tự hiển thị theo mức ưu tiên:

| Mức | Gồm | Cách hiện |
|---|---|---|
| 4 | Agent xin quyền, cảnh báo hệ thống | Tự bung và giữ |
| 3 | Đang gọi, đang tập trung | Compact liên tục |
| 2 | Agent xong, hết giờ, nhắc họp, peek, thông báo | Bung ngắn |
| 1 | Nhạc, agent đang chạy | Compact |
| 0 | Còn lại | Chỉ khi bung thủ công |

Tối đa 2 chip trái và phải, còn lại là chấm `+n`. Chế độ Không làm phiền (thủ công, đang họp, đang tập trung) chỉ cho đi qua: mức 4, hoạt động của chính module đang giữ Không làm phiền, và những mục được phép vượt (tin ưu tiên, nhắc việc bạn tự đặt, số "N tin chờ").

## Nguồn dữ liệu của agent

**Nguồn dữ liệu của Claude Code**, đã kiểm trên máy thật với 2.1.347:
- Payload hook: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `tool_name`, `tool_input`…
- Biến môi trường `CLAUDE_CODE_ENTRYPOINT` (`cli`, `claude-vscode`) và `CLAUDE_PID`.
- Transcript `~/.claude/projects/*/<id>.jsonl`: chỉ đọc tăng dần để lấy token và tiêu đề.

**Nguồn dữ liệu của Codex:**
- Payload hook có `agent:"codex"`.
- Giới hạn dùng đọc từ phần đuôi rollout mới nhất trong `~/.codex/sessions`: **chỉ các con số**, không đọc nội dung hội thoại.

## Phát hành

Quy trình đầy đủ ở [`docs/releases/PROCESS.md`](releases/PROCESS.md):
- Đẩy tag `vX.Y.Z` thì workflow `release.yml` build NSIS, tạo `.exe.sha256` và `latest.json`, rồi tạo GitHub Release từ `docs/releases/vX.Y.Z.md`.
- Ký Authenticode và Ed25519 khi có secret. Thiếu thì vẫn phát hành, và ghi chú ghi rõ "bản chưa ký".

Build trên máy:
```sh
npm run icon     # sinh lại toàn bộ icon/logo (build/icon.*, build/logo*.svg, build/tray, src/renderer/logo.png) từ scripts/make-icon.mjs
npm run dist     # electron-builder: NSIS → release/Agent-Island-Setup-X.Y.Z.exe
```
Trình cài 0.1.0 dựng trên máy khoảng 104 MB, chưa ký số.

**Người phát hành phải tự làm trước bản đầu tiên:** chạy `node scripts/gen-update-key.mjs`, dán khoá riêng vào GitHub secret `UPDATE_SIGNING_KEY`, và dán khoá công khai vào `UPDATE_PUBLIC_KEY` trong `src/main/updater.ts` qua một PR. Hiện hằng số này **đang trống**, nên app chỉ kiểm SHA-256 mà không kiểm chữ ký Ed25519 của bản cập nhật (có thể đặt tạm bằng biến môi trường `AGENT_ISLAND_UPDATE_PUBKEY` khi thử). Hướng dẫn từng bước: [`docs/releases/SIGNING.md`](releases/SIGNING.md).

## Thư viện

- **Đi kèm:** `react`, `react-dom`, `motion`, `qrcode-generator`.
- **Build:** `electron`, `typescript`, `vite`, `@vitejs/plugin-react`, `vitest`, `electron-builder`, `concurrently`/`wait-on`/`cross-env`.

Giấy phép và nguồn: `THIRD_PARTY_NOTICES.md`.

## Kiểm thử và trang Khắc phục sự cố

- `npm run qa` chạy cổng nhanh; chi tiết lệnh kiểm thử ở [CONTRIBUTING.md](../CONTRIBUTING.md).
- Trang **Khắc phục sự cố** (`src/renderer/trouble/`, logic thuần `src/core/trouble-*.ts`, thu sự kiện thật ở `src/main/features/trouble.ts`) có test ở `tests/trouble/`. Mỗi mã phát hiện (`CODE_LEVELS` trong `src/core/trouble-model.ts`) phải có chuỗi vi/en, và có mặt trong [troubleshooting.md](troubleshooting.md) (test `tests/docs/`).
- `npm run layout:pages -- --scenes settings --only settings-21` đo bố cục trang này ở vi/en, sáng/tối, chữ 100/150/200%.
