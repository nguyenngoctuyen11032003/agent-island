# Kế hoạch cải thiện: M0 (Nền) và M1 (Đáng tin)

Phạm vi lượt này do chủ dự án chốt: **M0 + M1** và thiết kế dữ liệu cho M2. KHÔNG làm gói 2 đến 12.
Quy ước: ✅ đã kiểm chứng bằng cách chạy · ⚠️ có mã/test, chưa kiểm chứng trên máy thật · ❌ chưa làm.
Mã thật luôn thắng mô tả trong Prompt. Mục dưới ghi những chỗ mô tả khác mã.

## 1. Giả định trong Prompt mục 1.3: đúng hay sai (đã đọc mã)

| # | Giả định | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Hook quyền có thể bị Claude ngắt sớm vì timeout trong `settings.json` thiếu | **Sai một phần.** Timeout đã là 600 s cho `PermissionRequest` (Claude và Codex); `hook.js` tự chờ 590 s. Còn lại: không rõ Claude/Codex có trần timeout thấp hơn 600 s hay không. ⚠️ chưa kiểm chứng bằng tài liệu hiện hành | `src/cli/hooks-config.ts:59,176`, `src/cli/codex-hooks-config.ts:40`, `hook/hook.js` |
| 4 | Cập nhật chỉ kiểm SHA-256, chưa có mã kiểm Ed25519 | **Đúng một nửa.** Mã kiểm Ed25519 **đã có** (`verifyManifestSignature`, có test); **thiếu** khóa công khai (`UPDATE_PUBLIC_KEY = ""`), hướng dẫn và kiểm tra fail-closed khi khóa cấu hình hỏng. Khóa riêng do chủ dự án tự tạo | `src/main/updater.ts:17,58,154` |
| 2 | Stale 120 s báo nhầm | ⚠️ chưa đo trên phiên thật. `tick()` đã tính transcript mtime, tool đang mở và PID sống, nên rủi ro thấp hơn mô tả. Để lượt sau (cần phiên Claude thật chạy lâu) | `src/core/reducer.ts:tick` |
| 3 | Trợ lý nhận dữ liệu nhạy cảm | Thuộc M2 (chưa có hộp thư). Chỉ ghi vào thiết kế | — |
| 5 | Duyệt từ điện thoại qua HTTP + link 8 giờ | Đúng. Ghép đôi và chứng chỉ ghim thuộc **M7**, không làm lượt này; chỉ rà logic trong `phone.ts` | `src/main/phone.ts` |
| 6 | Fullscreen-watch chỉ ẩn | Thuộc M3/M5 (hồ sơ ngữ cảnh). Lượt này chỉ đảm bảo trong máy trạng thái có đường cho mức 4 | — |
| 7 | Calls chưa thử cuộc gọi thật | ⚠️ cần máy thật + tài khoản, việc của chủ dự án | — |

Giả định khác đã xác minh:
- "`main/index.ts` ~800 dòng": đúng, 800 dòng.
- "Interval 120 ms kiểm con trỏ": đúng (`index.ts` khoảng dòng 520, `setInterval(..., 120)`).
- "Tắt GPU": đúng (`disableHardwareAcceleration` dòng 110).
- Baseline: xem `NOTES/perf-baseline.md` (818 MB, 14 tiến trình, 8,56% CPU với cấu hình bật hết; 5 PowerShell thường trú ≈ 417 MB).

## 2. Cách làm việc song song (không trùng việc, không xung đột)

Người tích hợp duy nhất (tôi): `src/main/index.ts`, `settings.ts`, `types.ts`, `window.ts`, `App.tsx`, `island.css`, `Expanded.tsx`, `Settings.tsx`, `i18n.ts`, `package.json`, `README.md`, `OWNERSHIP.md`, `electron-builder.yml`.
Agent làm trong **worktree + nhánh riêng**, chỉ sửa vùng của mình, đề xuất thay đổi file chung bằng mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP" trong `NOTES/<slug>.md`.

| Nhánh | Vùng file | Nội dung | Ai |
|---|---|---|---|
| `docs/m0-baseline-plan` | `NOTES/perf-baseline.md`, `NOTES/improvement-plan.md`, `scripts/measure-process-tree.ps1` | Baseline + kế hoạch | Tích hợp |
| `feat/split-index` | `src/main/index.ts` → `src/main/app/*` | Tách file, **không đổi hành vi**. Làm TRƯỚC mọi PR chạm `index.ts` | Tích hợp |
| `feat/island-state` | chỉ file mới: `src/core/island-state.ts`, `src/core/scheduler.ts`, `tests/core/**` | Máy trạng thái hiển thị + bộ lập lịch (thuần, có test) | Agent |
| `feat/update-signing` | vùng G (updater, update-verify, scripts, docs/releases, tests/release) | Ed25519 | Agent |
| `feat/permission-robustness` | vùng H (permissions, permission-info, redact, danger, hook, hooks-config, server, tests/hardening) | Luồng duyệt quyền + lọc bí mật | Agent |
| `docs/inbox-design` | `NOTES/inbox-design.md` | `InboxItem` + schema SQLite cho M2 | Agent |
| `feat/perf-harness` | `package.json`, `paths.ts`, `scripts/perf-*`, `NOTES/` | `AGENT_ISLAND_HOME`, `npm run perf`, đo private bytes trong app, trang sức khỏe | Tích hợp (sau split) |
| `feat/wire-island-state` | `index.ts`/`app/*`, `App.tsx`, `window.ts` | Nối máy trạng thái + scheduler, bỏ interval 120 ms | Tích hợp (sau khi agent xong) |
| `feat/wire-m1` | `app/*` | Nối thay đổi của agent permission/updater vào app | Tích hợp |

Thứ tự gộp: `docs/m0-baseline-plan` → `feat/split-index` → các nhánh agent (độc lập nhau) → `feat/perf-harness` → `feat/wire-*`.
Không có nhánh nào được `push`/gộp vào `main` khi chưa có sự đồng ý của chủ dự án (xem mục "Việc cần bạn làm" của báo cáo).

## 3. Kế hoạch M0

| PR | Việc | Cách kiểm | Đạt miễn phí + Win10? |
|---|---|---|---|
| M0-1 `feat/split-index` | Tách `index.ts` thành các file cố kết (snapshot, tray, actions, settings-apply, hotkeys, IPC theo nhóm, boot). Không đổi hành vi. | typecheck + toàn bộ test xanh; app chạy được, so snapshot IPC trước/sau | ✅ không thêm gì |
| M0-2 `feat/island-state` | Máy trạng thái thuần `hidden/idle/compact/expanded/full/alert/pinned` + watchdog chống "kẹt bung" | Test thuộc tính ngẫu nhiên có seed | ✅ |
| M0-3 | Bộ lập lịch thuần `Scheduler`: gộp đánh thức, eco ×3, paused/resume, đổi giờ hệ thống | Test với đồng hồ giả | ✅ |
| M0-4 `feat/perf-harness` | `AGENT_ISLAND_HOME`, `npm run perf` (đo trong app bằng `getAppMetrics`), trang "Sức khỏe và hiệu năng" (**chỉ phần dữ liệu**, UI tối thiểu) | Chạy thật, ghi JSON | ✅ |
| M0-5 `feat/wire-island-state` | Thay interval 120 ms bằng sự kiện (`setIgnoreMouseEvents(..., {forward:true})` + `pointer-out`), nối máy trạng thái vào `App.tsx`/`window.ts`; nối scheduler cho các timer ở `index.ts` | Chạy thật: hover, rời chuột, đa màn hình; đo CPU nền trước/sau | ✅ |
| M0-6 CI | CI đã có typecheck/test/build. Thêm: job perf không chặn (ghi số, chưa chặn PR), `npm run perf` | CI xanh | ✅ GitHub Actions miễn phí |

**Phần Prompt gói 1 KHÔNG làm lượt này** (vì cần Rust/C# + máy thật, rủi ro cao và không nằm trong yêu cầu "thay polling bằng sự kiện" lượt này): helper native thay toàn bộ PowerShell (5.3), `renderMode` GPU/auto (5.2.1), AppBar docked (5.2.6), thu nhỏ vùng cửa sổ bằng `setShape` (5.2.2). Ghi vào báo cáo là **chưa làm (❌)**, kèm lý do. Thay thế khả thi trong lượt này: scheduler hạ tần suất PowerShell poll khi eco/ẩn/khóa (giảm CPU), chưa giảm RAM.

> Điểm cần chủ dự án biết: mục tiêu RAM ≤ 150 MB **không thể đạt** nếu chưa bỏ PowerShell thường trú, vì 5 PowerShell ≈ 380 MB. Lượt này chỉ giảm CPU nền, không giảm RAM. Giảm RAM cần helper native (đề xuất cho lượt sau, M0b).

## 4. Kế hoạch M1

| PR | Việc | Cách kiểm | Đạt miễn phí? |
|---|---|---|---|
| M1-1 `feat/update-signing` | Test tấn công cho Ed25519 (đổi manifest, khóa sai, khóa hỏng fail-closed, thiếu sig), `gen-update-key` ghi khóa riêng ra ngoài repo, `docs/releases/SIGNING.md`. **Không tạo khóa thật; `UPDATE_PUBLIC_KEY` vẫn rỗng** | Test round-trip gen → ký → verify | ✅ node:crypto |
| M1-2 `feat/permission-robustness` | Island tắt/sập khi đang treo yêu cầu, nhiều yêu cầu cùng lúc, trả lời trùng, hết giờ không bao giờ "allow", rà `phone.ts`, test lọt bí mật + ReDoS, biến thể lệnh nguy hiểm Windows | Test đồng thời + chạy `hook.js` thật bằng child_process | ✅ |
| M1-3 `feat/wire-m1` | Nối các thay đổi cần sửa file chung (nếu có), cập nhật README bảng trạng thái | Toàn bộ test + chạy thật quy trình duyệt quyền | ✅ |
| M1-4 | **E2E thật** luồng quyền với phiên Claude thật | ⚠️ cần Claude Code đăng nhập trên máy này; xem "Việc cần bạn làm" | — |

## 5. Rủi ro đã thấy

1. Tách `index.ts` có nhiều biến trạng thái dùng chung (`settings`, `island`, `settingsWin`, `manualOpen`…): dễ đổi hành vi nếu tách vội. Cách xử lý: một `AppState` có getter, di chuyển nguyên văn mã, so snapshot.
2. Sửa vùng H bởi agent và wiring bởi tôi có thể xung đột nhẹ ở `integrate.ts`. Cách xử lý: agent không được sửa `integrate.ts`, chỉ ghi đề xuất.
3. Đo hiệu năng bằng working set bị thổi phồng; sẽ chuyển sang private bytes trong PR perf.
4. Mục tiêu RAM ≤ 150 MB chưa đạt được lượt này (xem trên).
5. Máy đo chỉ có một màn hình, nên kịch bản đa màn hình/DPI **không thể kiểm chứng** ở đây.
