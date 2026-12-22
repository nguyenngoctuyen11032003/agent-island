# Bảng agent theo phiên (2026-12-22, nhánh `feat/agent-thong-minh`)

Ký hiệu: ✅ đã chạy thật và đạt · ⚠️ một phần/suy ra · ⬜ chưa làm.

## Vấn đề người dùng báo
Mở 5–10 tab AI (terminal, VS Code, app Claude, Codex) thì tab Agent rối: mỗi subagent là một dòng, mỗi phiên bị liệt kê hai lần (roster + danh sách),
phiên `claude -p` do agent khác sinh ra cũng hiện, số trên viên thuốc đếm cả subagent, và 3 tab cùng dự án hiện `Agent_Island · ee8f / · cc59 / · ecce`.

## Bằng chứng thật (Claude Code 2.1.354) ✅
Chạy `claude -p` lồng trong một phiên VS Code với hook ghi biến môi trường:
- Phiên con **kế thừa** `CLAUDE_CODE_ENTRYPOINT=claude-vscode` của phiên cha → entrypoint không phân biệt được.
- `CLAUDE_CODE_SESSION_ATTENDED` = `1` ở phiên tương tác, `0` ở `claude -p` (cả lồng lẫn chạy thẳng). `CLAUDE_CODE_CHILD_SESSION` có ở mọi tiến trình con của claude (kể cả hook) → vô dụng.
- Tên phiên nằm trong transcript: `{"type":"ai-title","aiTitle":"…"}` (cập nhật nhiều lần), tên tự đổi `{"type":"custom-title","customTitle":"…"}`.
- Codex: `$CODEX_HOME/session_index.jsonl` mỗi dòng `{"id","thread_name","updated_at"}`.

## Thiết kế
- `hook/hook.js` gửi `env.attended`; `HostInfo.attended`.
- `src/core/agent-identity.ts`: tên sản phẩm chuẩn (Claude Code, Codex…), nơi chạy (Terminal, Windows Terminal, VS Code, Terminal VS Code, app), phiên nền
  (`attended=false`, entrypoint `sdk-*`, `codex-exec`). Không chắc → coi là phiên thật.
- `src/core/agent-board.ts`: mỗi PHIÊN chính đúng một trạng thái: Cần bạn (quyền/câu hỏi/kế hoạch/thông tin; hoặc lượt xong mà AI hỏi lại / lỗi khi CHƯA XEM)
  > Đang chạy (kể cả agent chính đã Stop mà agent phụ còn chạy) > Xong (`unseen` tới khi bạn mở phiên/nhảy cửa sổ/nhấp thông báo) > Rảnh.
  Subagent gộp vào phiên cha ("3 agent phụ"); subagent xin quyền → phiên cha "Cần bạn · Agent phụ X". Phiên nền ẩn (đếm riêng, nút Hiện), trừ khi giữ thẻ quyền.
- "Đã xem": `notice-state.markSessionSeen` (RAM) khi ack agent hoặc `session:focus` thành công → `SessionView.seenAt`.
- Tên hiển thị (`snapshot.views`): tên phiên (custom-title > ai-title; Codex thread_name) > tên dự án; trùng tên thì `#2` theo lúc mở (không còn mã phiên).
  `enrich` cập nhật tên mỗi lần quét (trước đây chỉ đặt một lần).
- Viên thuốc, khay, hoạt động island, thẻ Agent ở Home, tab Agent đều đếm/hiện theo bảng. Âm báo/hộp thư bỏ qua phiên nền.
- Tab Agent: thanh lọc Tất cả / Cần bạn / Đang chạy / Xong (chấm xanh = có kết quả chưa xem), mục theo trạng thái, mỗi phiên 3 dòng:
  tên phiên + thời gian · trạng thái cụ thể (lệnh đang xin, câu AI hỏi, việc đang làm) · dự án · nơi chạy · agent phụ · prompt gần nhất. Nút "Mở cửa sổ" luôn hiện (đặc khi cần bạn).

## Kiểm chứng
- ✅ `tests/board/*` (18), toàn bộ vitest đạt (riêng `la-core fuzz`, `claude-live` đỏ khi chạy cả bộ lúc máy tải nặng, chạy lại riêng đạt).
- ✅ App đã build, chạy cô lập, bơm 6 phiên như thực tế (3 tab Agent_Island có tên, Codex, `claude -p` nền, phiên rảnh): đúng thứ tự, đúng tên, phiên nền ẩn, ảnh chụp tab Agent.
- ⚠️ Chưa thử: app Claude desktop (entrypoint thật), giá trị ATTENDED trên bản Claude Code cũ (đã có dự phòng `sdk-*`), Codex app thật.
