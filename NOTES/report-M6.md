# Báo cáo M6 — Nâng cấp theo dõi AI agent

Gói 6 (Prompt mục 10). Mọi thứ mới đều mặc định ở mức an toàn nhất: môi trường từ xa TẮT, agent mới chỉ bật khi bạn bấm Cài hook, "Tự duyệt lệnh an toàn" TẮT, duyệt từ điện thoại cho lệnh nguy hiểm TẮT.

## Đã làm
- **Luồng duyệt quyền đáng tin hơn**: hàng đợi "1/3" có điều hướng, duyệt/từ chối hàng loạt có hộp xác nhận (lệnh nguy hiểm, câu hỏi, lệnh bị cắt không vào duyệt hàng loạt); đếm ngược 10 phút; hết giờ thì trả cho terminal (không tự allow); sửa 3 lỗi phiên "kẹt" trong reducer (timeline cắt mất lệnh đang chạy, `tool_end` thiếu id, trần 4 giờ).
- **"Luôn cho phép" do island quản lý**: phạm vi (đúng lệnh trong dự án / công cụ trong dự án / công cụ trong thư mục), hạn (phiên, 1 giờ, 1 ngày, vĩnh viễn kèm nhắc 30 ngày), thu hồi và gia hạn trong Cài đặt › Agent. Island **không còn ghi** quy tắc vĩnh viễn vào cấu hình Claude Code; câu trả lời cho hook là `allow` sạch.
- **Phân loại nguy hiểm 10 nhóm** (xóa hàng loạt, force-push, pipe vào shell, ghi ngoài dự án…): lệnh nguy hiểm luôn hỏi từng lần, không bao giờ có quy tắc, thẻ giải thích lý do. Danh sách lệnh an toàn (tùy chọn, mặc định TẮT) và nhật ký quyết định 30 ngày (che bí mật, xuất JSON, xóa).
- **Lớp `AgentAdapter`**: Claude, Codex và thêm Gemini CLI, Cursor, Copilot CLI (hook), OpenCode, Aider (theo dõi tiến trình), mỗi agent một bộ chuẩn hóa + trang trạng thái Cài/Gỡ hook. Chỉ thêm agent khi tài liệu chính thức có cơ chế hook (`NOTES/agent-compat.md`).
- **Môi trường từ xa (WSL2/SSH/container)**: token riêng mỗi môi trường (chỉ lưu băm), thu hồi được, nhãn lấy từ kho chứ không từ phong bì; listener thứ hai chỉ cho WSL NAT, bind một địa chỉ vEthernet riêng; script cài sinh sẵn; hook có hạn kết nối 3 giây và cắt phản hồi 1 MB.
- **Trải nghiệm phiên**: tóm tắt lượt vừa xong, cảnh báo (ngữ cảnh đầy, hạn mức sắp hết, vòng lặp lỗi, chạy lâu không tiến triển), ghim/đổi tên phiên, nhóm theo dự án, bộ lọc "Cần tôi", ẩn phiên cũ, focus cửa sổ có lý do khi thất bại.
- **Riêng tư trợ lý**: bảng "Gửi đi những gì" xem trước đúng nội dung sắp gửi, làm sạch chống chèn lệnh vào prompt, ngữ cảnh hộp thư (mặc định TẮT, loại mục nhạy cảm), bảng an toàn nhà cung cấp, `--disallowedTools` cho Claude.
- **Duyệt từ điện thoại**: lệnh nguy hiểm chỉ khi bạn bật `phone.allowDanger`, và phải qua xác nhận hai bước (nonce hết hạn 20 giây).
- **Nối**: fragment `agents` (kiểm chặt), kênh IPC `perm:/adapters:/remote:/agentx:`, tab Cài đặt › Agent, `perm:decide`/`perm:decideBatch`, tự duyệt theo quy tắc trong `onPermission`.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 214 file / 3375 | 268 file / 4685 pass (10 skip cần phần cứng) |
| typecheck / build | sạch | sạch |
| Quy tắc khớp → trả lời hook | — | 4 ms, không vào hàng đợi (E2E) |

## Kiểm chứng
| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Phân loại nguy hiểm, quy tắc, nhật ký, hàng đợi, adapters, remote (logic thuần) | ✅ | 534 test quy tắc, 156 test hàng đợi, 792 test adapters, 135 test remote + fuzz máy chủ hook |
| E2E app cô lập (dữ liệu tạm, cổng 47790, CDP, 24/24 bước) | ✅ | `/event` + `/permission` thật qua HTTP: 3 phiên, hàng đợi 3 yêu cầu, lệnh nguy hiểm có `dangerInfo` và không có "Luôn cho phép"; nguy hiểm + `alwaysChoice` bị từ chối; allow + `alwaysChoice` tạo quy tắc, hook nhận `allow` sạch; lần sau tự duyệt (4 ms); lệnh khác/nguy hiểm vẫn hỏi; terminal trả `{}`; thu hồi thì hỏi lại; nhật ký đủ allow/deny/auto-rule/terminal, không chứa token |
| `remote:create` không lưu token gốc | ✅ | `remote-envs.json` không chứa token; `remote:list` không có token/băm |
| Giao diện hàng đợi "1/3" trong Electron | ✅ | ảnh chụp (đã sửa tiêu đề đi theo yêu cầu đầu hàng đợi) |
| Cài đặt › Agent trong Electron | ✅ | ảnh chụp: quy tắc, lệnh an toàn, nhật ký, mặc định, cảnh báo phiên |
| `adapters:status` | ✅ | trả 7 agent; Claude và Codex được nhận ra trên máy |
| Claude Code/Codex thật hủy hook khi bạn trả lời ở terminal | ⚠️ | chưa thử; island xử lý `onClosed` bằng test |
| Gemini CLI, Cursor, Copilot CLI, OpenCode, Aider thật | ⚠️ | chỉ có test chuẩn hóa theo tài liệu; máy thử không cài các công cụ này |
| Môi trường từ xa WSL2/SSH/container thật | ⚠️ | listener vEthernet và hook từ xa thử bằng tiến trình con; chưa có WSL2/SSH thật. Sự kiện token môi trường gửi vào cổng loopback chính nhận 401 (đúng thiết kế: cổng chính chỉ nhận token chính, token môi trường đi qua listener từ xa) |
| Duyệt từ điện thoại thật | ⚠️ | chỉ có test; HTTP + token trong URL |
| `--disallowedTools` với mô hình thật | ⚠️ | chưa thử |
| Đẩy thông báo thật tới điện thoại | ❌ | cần dịch vụ ngoài, trái ràng buộc không dịch vụ trả phí/không telemetry |
| TLS cho môi trường từ xa | ❌ | không làm (ghi trong `NOTES/agents-remote.md`) |

## Giới hạn nền tảng
- Chỉ Claude Code và Codex có hook cho phép/từ chối quyền; các agent khác chỉ theo dõi trạng thái.
- OpenCode/Aider theo dõi bằng tiến trình nên không có nội dung lệnh; hàm quét định kỳ đã viết nhưng **chưa nối** vào vòng quét.
- WSL NAT cần tường lửa Windows cho phép cổng listener; island sinh sẵn lệnh nhưng không tự chạy.

## Rủi ro / chưa nối
- `phone.allowDanger` (mặc định TẮT) tồn tại vì liên kết điện thoại là HTTP kèm token trong URL; nên để TẮT cho tới khi M7 có ghép đôi.
- Codex vẫn có công cụ shell đọc được tệp, nên khi bật ngữ cảnh hộp thư nên dùng Claude.
- `assistant:confirm` vẫn nhận hành động thô từ renderer (giao diện không còn gọi; đã kiểm bằng `validateAction`); nên gỡ hẳn.
- `StopFailure` chưa gắn `ok=false` cho phiên nên tóm tắt lượt lỗi có thể hiện là xong.
- Chiều cao thông báo với hàng đợi rất dài chưa kiểm ở màn hình nhỏ.
- Hook đã cài của Gemini/Cursor/Copilot chưa được gỡ bởi trình gỡ cài đặt NSIS và chưa tự đồng bộ khi cập nhật app.

## Việc cần bạn làm
1. Sửa thanh toán GitHub để CI chạy lại.
2. Cho biết bạn thật sự dùng agent nào ngoài Claude/Codex để ưu tiên thử thật.
3. Thử thật: trả lời ở terminal khi island đang hiện thẻ quyền (Claude Code, Codex); WSL2 hoặc SSH nếu bạn dùng.
4. Xác nhận chính sách mặc định của "Luôn cho phép": hiện là **1 giờ** và phạm vi **đúng lệnh trong dự án**.
5. Giữ `phone.allowDanger` TẮT.

## Gói tiếp theo
M7 — giao diện, icon, chuyển động (Prompt mục 11) và ghép đôi điện thoại (mục 14.3).
