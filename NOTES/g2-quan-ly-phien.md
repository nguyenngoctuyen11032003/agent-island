# Gói G2 — Quản lý 10–20 phiên agent (2026-12-23, nhánh `feat/g2-quan-ly-phien`)

Ký hiệu: ✅ đã chạy thật (trên máy này) và đạt · ⚠️ chỉ có test/suy ra hoặc làm một phần · ⬜ chưa làm.

## Tóm tắt từng mục

| # | Mục | Trạng thái | Ghi chú |
|---|-----|-----------|---------|
| 1 | Ô tìm không dấu, "/" · Ctrl+F · Esc | ⚠️ | Mô hình tìm (`arrange.ts`: bỏ dấu, đ→d, AND các từ) và phím (`keys.ts`) có test; giao diện dựng tĩnh (SSR) có test. Chưa gõ thử trong app thật. |
| 2 | Sắp xếp/nhóm status · project · recent, lưu trong cài đặt | ⚠️ | `sessions.sortMode` có `validate` (rác → "status"), có trong xuất/nhập cài đặt; test settings. Chưa bấm thử trong app. |
| 3 | Bàn phím từng hàng + phím tắt toàn cục "nhảy tới phiên cần tôi" | ⚠️ | Roving tabindex (1 điểm dừng Tab), P/H/O/R/Z; phím toàn cục mặc định `CommandOrControl+Alt+Shift+J` (đổi được ở Cài đặt → Agent). Test thuần (`next-needs`, `hotkey-next-needs`); chưa nhấn phím thật. |
| 4 | Hàng loạt: Đã xem tất cả, Ẩn Xong cũ, nhắc lại sau N phút | ⚠️ | "Ẩn Xong cũ" (≥30 phút) có xác nhận inline 8 s. Nhắc lại 5/15/30/60 phút gắn với mốc tin (`needStamp`): tin MỚI hơn mốc hẹn thì hết hẹn, nên không bao giờ mất tin; hẹn chỉ nằm RAM. Đúng mốc mà phiên vẫn cần bạn thì đẩy lại thông báo + chuông. Chưa chờ hết hẹn thật. |
| 5 | Giảm render > 30 phiên | ⚠️ | Chỉ dùng `content-visibility:auto` + `contain-intrinsic-size` khi > 30 hàng (`ab-many`). **Không** làm windowing thật (sẽ phá roving tabindex/aria). Chưa đo FPS với 20–50 phiên thật. |
| 6 | Cổng chuông chung, thẻ gộp N phiên, B3/B4 | ⚠️ một phần | Cổng chuông ở main (`chime-gate.ts`): ≤1 tiếng/2 s, tin quan trọng được hoãn đúng một lần chứ không mất. Thẻ gộp `ask:multi`/`done:multi` (chọn cũ nhất làm chính, bấm mở từng phiên). **B4 đã sửa** (thẻ chính là phiên chờ lâu nhất, `byCreated` trong `arbiter.ts`). **B3 KHÔNG làm** — xem dưới. |
| 7 | "Mở cửa sổ" đúng TAB | ✅ một phần | Xem mục riêng bên dưới. |
| 8 | Nhãn thông minh: nhánh git, thời gian mở, % context | ⚠️ | Nhánh đọc `.git/HEAD` bất đồng bộ, cache 15 s, tối đa 100 mục; thời gian "mở 1h"; % context chỉ hiện khi có dữ liệu. Test SSR + `git-branch.test.ts`. |

## Mục 7 — mở đúng tab Windows Terminal

Cách làm: worker PowerShell sống lâu (`src/platform/windows.ts`) thêm lệnh `tabs` / `seltab` dùng UI Automation (nạp lười). `pickTab` (`window-pick.ts`) chỉ chọn khi **đúng một** tab khớp tên phiên, rồi đúng một tab khớp tên dự án; tên < 3 ký tự không dùng; nhiều khớp → không chọn. Chọn tab chạy TRƯỚC khi đưa cửa sổ lên (UIA không cần foreground).

Số đo thật trên máy này (Windows Terminal, 3 tab) ✅:
- Liệt kê tab ≈ 148 ms; `Select()` ≈ 30–60 ms.
- Chọn thẳng bằng UIA: 4/4 đúng (xác nhận bằng tiêu đề cửa sổ).
- Đầu-cuối `focusWindow` (PID → chuỗi cha → cửa sổ WT → UIA): **6/6 đúng tab** (2 lượt × 3 tab).
- Ca mơ hồ (tên dự án khớp nhiều tab): **không đụng tab nào**, trả `tab-unknown`.
- Mô phỏng quyết định (`tab-pick.test.ts`): 7/12 chọn đúng, 0 chọn sai, còn lại bỏ cuộc (an toàn).
- Kiểm thật tùy chọn: `G2_REAL_WT=1 npx vitest run tests/agent-tl-g2/real-wt.test.ts` (mặc định bỏ qua).

Khi không chắc tab (A13): trả `{ok:true, reason:"tab-unknown"}`; `focusSession` **không** gọi `markSessionSeen` (cũng không đánh dấu khi `ambiguous`); renderer hiện toast + dải ghi chú `role=status` có nút "Sao chép tên phiên" để người dùng tự chọn tab.

Giới hạn trung thực ⚠️:
- Trong môi trường chạy công cụ này, `raise` luôn báo "blocked" (khóa foreground của Windows), nên **chưa đo** việc đưa cửa sổ lên trên desktop tương tác thật.
- Chưa xác minh Claude Code/Codex đặt tiêu đề tab Windows Terminal là gì; heuristic dựa vào tên phiên/dự án có mặt trong tiêu đề tab. Nếu tiêu đề chung chung (ví dụ chỉ "Claude Code") thì sẽ rơi vào `tab-unknown`, không chọn sai.
- VS Code: chỉ đến mức cửa sổ, không chọn terminal/tab trong VS Code.
- Terminal khác Windows Terminal (cmd/conhost, PowerShell cửa sổ riêng): giữ hành vi cũ "đúng cửa sổ".

### Lỗi có sẵn đã phát hiện và sửa
Worker chạy `windowsHide:true`, nên lần `ShowWindow` đầu tiên của tiến trình dùng SW_HIDE (từ STARTUPINFO). `ShowWindow(h,5)` trong `Raise` vì vậy làm Windows Terminal **biến mất** (MainWindowHandle=0, IsWindowVisible=False) khi `SetForegroundWindow` bị chặn. Tái hiện thật bằng PowerShell ẩn. Sửa: khôi phục bằng `SC_RESTORE` (SendMessage) và chỉ `ShowWindow(h,5)` khi cửa sổ chưa visible. Có test hồi quy tĩnh `raise-no-hide.test.ts`.

## B3 vì sao không làm
B3 là đổi `needs-you` (island giữ mở) để cả "hỏi tiếp"/"lỗi" cũng giữ island. `tests/board/board.test.ts:131` mã hóa **có chủ ý** "chỉ cần bạn CHẶN mới giữ island". Đổi là đổi hành vi đã chốt, không phải sửa lỗi nên bỏ qua. Hỏi-tiếp/lỗi vẫn được đếm trong `board.counts.needs`, viên thuốc, tooltip và popup ask (nay đã gộp).

## Kết quả kiểm chứng đã chạy ✅
- `npm run typecheck`: sạch (lần cuối sau commit mục 7).
- Vitest các thư mục `tests/agent-tl-g2 board roster a11y settings-ui i18n design-gates island-views hotkeys agentx notif inbox trouble`: **110 file đạt, 1 skipped; 1699 test đạt, 3 skipped** (skipped: `real-wt` và một số có sẵn).
- `node scripts/i18n-check.mjs`: 56 từ điển, 4963 khóa, 0 lỗi, 13 cảnh báo (có sẵn). `--hardcoded`: 8 chuỗi/4 tệp (nền có sẵn).
- `npm run build`: xong.
- `npm run visual` ⚠️ **không có kết luận**: lần chạy đầy đủ báo lỗi hạ tầng ở cảnh `expanded-home` ("Hết giờ đợi: về trang chủ"; cú bấm CDP không được cấp foreground trong môi trường này). Chạy riêng `--scenes settings --langs vi --dprs 1`: cả 24 ảnh lệch 43–89 % điểm ảnh, kể cả trang không liên quan (Giới thiệu, Cập nhật) → khác biệt do môi trường/máy chụp, không quy được cho G2. **Không cập nhật ảnh chuẩn.** Trang Cài đặt → Agent có thêm một hàng phím tắt, nên ảnh chuẩn trang đó cần chụp lại trên máy chuẩn khi gộp.
- Chưa chụp được ảnh tab Agent với 20 phiên mô phỏng (cùng lý do: không bung island được bằng CDP ở đây). Bố cục đã kiểm bằng SSR (17+ test cấu trúc) chứ không bằng mắt.

## Chưa kiểm chứng trên máy thật
- Đưa cửa sổ lên trên desktop tương tác, tiêu đề tab thực của Claude Code/Codex trong Windows Terminal.
- Chuông thật (cổng 2 s), hotkey toàn cục thật, hẹn nhắc lại hết hạn thật, thẻ gộp trong island thật.
- Hiệu năng 30–50 phiên thật; giao diện tab Agent bằng mắt (sáng/tối, vi/en).
- Tích hợp `agentActivities`/`notices` (module phụ thuộc electron): chỉ test các phần thuần (`chime-gate`, `notice-merge`, `snooze`, `arbiter-b4`).

## Quyết định thiết kế đáng nhớ
- Cổng chuông đặt ở main (`notices.ts`) chứ không ở `sound.ts` renderer: main mới biết tin nào "đảm bảo" (không được mất) và chặn trước khi gửi IPC, tránh mỗi cửa sổ tự hoãn một kiểu. `sound.ts` không đổi.
- Hẹn nhắc lại không lưu đĩa (RAM) và gắn mốc tin: khởi động lại app thì phiên hiện lại (an toàn hơn là mất tin).
- Menu nhắc lại dựng inline (không absolute) vì `content-visibility:auto` tạo paint containment cắt popup.
- `.ab-search` không transition box-shadow (cổng `tests/a11y/css.test.ts`).

## Rủi ro xung đột với G1
Không chạm `reducer.ts`, `store.ts`, `spool.ts`, `hooks.ts`, `core/agent-board.ts`. Chạm nhẹ, ít khả năng trùng dòng: `core/arbiter.ts` (hàm `byCreated`), `main/app/snapshot.ts` (views thêm `snoozedUntil`/`branch`, hoạt động `wait:`/`ask:`, gộp thẻ ở cuối), `main/app/notices.ts` (cổng chuông, hết hẹn), `main/app/ipc-core.ts` (`session:focus` → `focusSession`), `main/app/hotkeys.ts` (1 spec), `renderer/App.tsx` (1 chỗ), `core/types.ts` (`SessionView` +2 trường tùy chọn), `core/agent-types.ts` (+2 khóa `sessions`, +kênh `snooze`). Nếu G1 đổi hình dạng `SessionView`/`BoardItem` thì cần rà `arrange.ts` và `snapshot.ts`.

## Tệp chính
Mới: `src/renderer/agents/board/{arrange,keys}.ts`, `src/core/{snooze,chime-gate,notice-merge,next-needs,git-head}.ts`, `src/main/app/{snooze-state,git-branch,session-focus}.ts`, `tests/agent-tl-g2/*`.
Sửa: `BoardView.tsx`, `AgentsTab.tsx`, `board/{model,i18n}.ts`, `board.css`, `platform/{window-pick,windows}.ts`, `Notice.tsx`, các từ điển i18n, `settings-fragments/agents.ts`, `settings-tabs/{agents,hotkey-status}.tsx`.
