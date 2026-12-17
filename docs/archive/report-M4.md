# Báo cáo M4: hồ sơ ngữ cảnh và trọng tài nâng cấp

## Đã làm
- Hợp đồng `src/core/profile-types.ts` (hồ sơ, tín hiệu, chính sách, giải thích, kênh `profile:*`), `Activity` thêm `class/app/person` tùy chọn (PR #93).
- Lõi nhận diện `core/profile-detect.ts` và máy trạng thái `core/profile-engine.ts`: 8 hồ sơ chính + 2 lớp phủ, ưu tiên đổi được, trễ vào/ra (phim, game vào 3 s ra 10 s; họp, trình chiếu ra 30 s), ghi đè thủ công, học "Sai rồi", "Không áp cho ứng dụng này".
- Chính sách bảng 8.3 (`core/profile-policy.ts`), trọng tài `core/arbiter.ts` có `profile`, `overrides`, `hidden`, `explain` (tương thích ngược tuyệt đối), thẻ tóm tắt sau hồ sơ (`core/profile-aftercare.ts`).
- Tín hiệu Windows `src/main/profiles/**`: probe cửa sổ tiền cảnh (exe, đường dẫn, lớp cửa sổ, QUNS), quét thư viện game Steam/Epic/Xbox/GOG, phát hiện chụp màn hình qua ConsentStore, bộ gom `Signals`.
- Nối: module `profile` (mặc định BẬT), 16 kênh `profile:*`, fragment `profiles`, `snapshot.ts` đưa hồ sơ vào trọng tài, hộp thư nhận `quietProfile` và `screenShare`, lịch hoãn nhắc khi Trình chiếu/Phim/Game/Ngủ, phím tắt đổi hồ sơ.
- Giao diện: icon hồ sơ trên viên thuốc và dock, popover "Bật vì…" + Sai rồi + ghi đè + loại ứng dụng, chip "N tin chờ" cho phim, thẻ tóm tắt sau hồ sơ ở Home, tab Cài đặt "Hồ sơ", viên thuốc nhạt dần khi hồ sơ yên lặng và không có việc.

## Số đo
| | Trước | Sau |
|---|---|---|
| Vitest | 173 file, 2571 pass | **192 file, 2952 pass**, 8 skipped |
| `typecheck`, `build` | sạch | sạch |
| Vào hồ sơ Game (thật, cửa sổ Electron toàn màn hình) | không có | 3,6 s và 3,6 s (mục tiêu 3 s + chu kỳ dò 0,5 s) |
| Rời hồ sơ Game sau khi đóng cửa sổ (thật) | không có | 10,1 s và 10,7 s (mục tiêu 10 s) |
| Probe tiền cảnh (agent đo) | không có | ~70 MB RAM, CPU ≈ 0 ms/10 s ở chu kỳ 500 ms |

## Nghiệm thu
| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| Bảng chính sách 8.3 × 7 lớp hoạt động | ✅ | `tests/profiles/policy-table.test.ts` |
| Thuộc tính 8.4 (không bỏ rơi việc khẩn, hồ sơ yên lặng không hiện tin thường, mọi hoạt động ẩn có trong `hidden`, ổn định khi xáo thứ tự, không đột biến) | ✅ | `tests/arbiter-property.test.ts`, 600 mẫu mỗi thuộc tính |
| Tương thích ngược trọng tài cũ | ✅ | `tests/arbiter-compat.test.ts` (deep-equal 600 mẫu) |
| Chống chập chờn, Alt+Tab 200 lần | ✅ | `tests/profiles/core-engine.test.ts` (đồng hồ giả) |
| Game borderless → hồ sơ Game, không chạm tiến trình game | ✅ (cửa sổ thử) | app cô lập + CDP: `game-app` sau 3,6 s, rời sau 10,1 s; chỉ đọc cửa sổ tiền cảnh |
| Pomodoro → Tập trung (thật), hết phiên → trở lại | ✅ | app cô lập: `pomodoro` → `focus`; hủy → rời ngay |
| Ngủ theo khung giờ, lớp phủ Riêng tư khi bật che riêng tư | ✅ | app cô lập, state qua `profile:state` |
| Ghi đè 30 phút/5 phút, id lạ và số phút sai bị từ chối, `excludeApp` chặn đường dẫn lạ | ✅ | app cô lập |
| Tab Cài đặt "Hồ sơ", popover "Bật vì… / Sai rồi" | ✅ | ảnh chụp CDP (island + Cài đặt) |
| Vắng mặt theo thời gian không thao tác | ✅ | app cô lập (máy không thao tác ≥ 5 phút → `idle`) |
| Họp Teams/Zoom/Meet thật, trình chiếu PowerPoint thật | ⚠️ | logic đã test thuần; chưa thử với phần mềm thật |
| Phim toàn màn hình trình duyệt/VLC/Netflix thật | ⚠️ | logic đã test thuần (SMTC + toàn màn hình + trình phát); chưa thử thật |
| Nhận diện chia sẻ màn hình | ⚠️ | cấu trúc ConsentStore đã đọc thật (Snipping Tool có Start<Stop); chưa quan sát phiên chia sẻ thật. Teams ở máy này chỉ có `Value=Prompt`, không có dấu giờ: nhiều app có thể không để lại dấu |
| Thư viện game thật | ⚠️ | máy này không cài Steam/Epic/Xbox/GOG: quét trả rỗng; parser đã test bằng dữ liệu mẫu |
| Agent xin quyền trong Phim/Game | ✅ một phần | trọng tài trả chip, không bung (test); island hiện hoạt động ở dạng compact và bấm vào mở ra duyệt. Chưa có nút Duyệt/Từ chối ngay trên chip |
| ARM64, nhiều màn hình | ⚠️ | chưa thử |

## Giới hạn nền tảng
- Không ép bật Focus của Windows; chỉ đọc `SHQueryUserNotificationState`.
- Không có API chính thức báo "đang chia sẻ màn hình": chỉ là ước đoán, luôn có nút che thủ công.
- Windows 10: khóa `graphicsCapture*` của ConsentStore có thể không có; khi đó chia sẻ màn hình luôn là "không biết".

## Rủi ro
- Probe PowerShell thứ hai (cạnh probe của Peeks khi bật) tốn ~70 MB; mục tiêu RAM ≤150 MB cần helper native (việc M0 còn lại). Hợp nhất hai probe là việc tiếp theo.
- Ghi đè thủ công và thẻ tóm tắt không lưu qua lần khởi động lại.
- Hoạt động của module khác (không phải hộp thư/agent) bị ẩn chưa tự được ghi vào hộp thư; chỉ có đếm `hiddenCount`.
- Hồ sơ Ngủ chưa có khung giờ mặc định: người dùng phải đặt giờ.
- Luật "màn hình mở rộng + toàn màn hình" của Trình chiếu, Game Mode và mức GPU chưa dùng được vì `Signals` chưa có các tín hiệu này.
- `brief` (việc khẩn ngắn) chưa có timer riêng để thu lại đúng giờ; trọng tài vẫn tính lại ở lần cập nhật kế tiếp.

## Việc cần bạn làm
1. Sửa thanh toán GitHub để CI chạy lại (CI vẫn hỏng vì thanh toán, kiểm bằng chạy local).
2. Cung cấp danh sách game, trình phát phim, app họp bạn dùng để thêm vào cài đặt Hồ sơ (mặc định đã có Teams, Zoom, Webex, Slack, Skype, Discord và VLC/MPC/PotPlayer/mpv).
3. Thử thật: họp Teams/Zoom/Meet có chia sẻ màn hình, PowerPoint trình chiếu, phim toàn màn hình (Netflix/YouTube/VLC), rồi báo lại hồ sơ nào nhận sai (nút "Sai rồi" sẽ học).
4. Đặt khung giờ Ngủ ở Cài đặt › Hồ sơ nếu muốn dùng.

## Gói tiếp theo
M5 theo Prompt (xem mục 9 trở đi). Việc M0 còn lại: nối `core/island-state.ts` vào `App.tsx`, helper native thay PowerShell, hợp nhất hai probe cửa sổ.
