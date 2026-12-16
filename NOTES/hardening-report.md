# Báo cáo củng cố lõi (Agent H) — phần đo đạc và độ phủ

Ngày đo: 2026-12-16, trên `origin/main@cb7fb27`, Windows 11, Node 24.19.0.
Phạm vi: phần H của brief mà phiên điều phối còn thiếu. Nhánh `feat/hardening` đã merge từ trước (#15); báo cáo của chính agent H không còn trong repo, nên file này **chỉ ghi những gì đã đo hoặc đã chạy lại ở phiên này**. Mục nào không chạy lại được thì ghi rõ "chưa kiểm chứng ở phiên này".

## 1. Độ phủ test hiện có (đã chạy lại)

`npx vitest run tests/hardening`: **8 file, 146 test, đều đạt**. Cả bộ: 92 file, 1059 test, `typecheck` và `build` đều đạt trên main trước đó.

| File | Phủ |
|---|---|
| `danger-variants.test.ts` | các biến thể lệnh nguy hiểm của `core/danger.ts` |
| `redact-variants.test.ts` | khóa API, JWT, AWS, GitHub token, chuỗi kết nối DB |
| `server.test.ts`, `lan-servers.test.ts` | server hook 127.0.0.1 + token, server điện thoại/kệ |
| `reducer-property.test.ts` | property-test reducer (không kẹt waiting/running) |
| `hooks-config-fs.test.ts` | ghi cấu hình hook, idempotent, gỡ sạch |
| `spool-hook.test.ts` | spool xoay vòng, hook khi app tắt |
| `macos-desktop.test.ts` | cache phiên desktop, nhận diện app cha macOS |

Đây là bằng chứng ở mức test đơn vị/tích hợp nhẹ, **không** thay cho chạy thật.

## 2. Đo tài nguyên thật (mục 4 của brief)

Cách đo: chạy `electron .` từ bản build, dữ liệu cô lập (`USERPROFILE`/`HOME`/`APPDATA`/`LOCALAPPDATA` và `--user-data-dir` trỏ vào thư mục tạm, cổng 47707, cài đặt mặc định, chưa bật module nào thêm). Cộng toàn bộ cây tiến trình của app (Electron + `powershell` thường trú + `conhost`). 20 phiên giả bằng cách POST sự kiện hook thật tới `/event` (SessionStart, UserPromptSubmit, rồi PreToolUse/PostToolUse mỗi 150 ms mỗi phiên trong 40 s, khoảng 5000 sự kiện, tất cả trả 200). Script đo nằm ngoài repo; chạy hai lần, số dưới đây là lần 2 (lần 1 cho cùng xu hướng).

| Trạng thái | Private | Working set | CPU (% của 1 lõi) |
|---|---|---|---|
| Rảnh, 30 s | 432 MB | 914 MB | 8,3 (lần 1: 2,1) |
| 20 phiên bận, 40 s | 499 MB | 984 MB | 67,6 |
| Sau tải, 20 phiên còn mở "đang chạy", không sự kiện mới | 500 MB | 983 MB | 43,6 |
| Sau khi gửi `Stop` cho cả 20 phiên | 554 MB | 1203 MB | 29,4 |

Tiến trình tốn CPU khi 20 phiên còn "đang chạy" (15 s): renderer của island 29,1%, tiến trình GPU 15,7%, tiến trình Electron chính 3%, các `powershell` thường trú ≈ 0%. Sau `Stop`: renderer island vẫn 11%.

Nhận xét:

- **Không thấy rò rỉ rõ ràng** trong 40 s tải: private tăng 432 → 499 MB rồi đứng yên (500 MB) khi hết sự kiện. Số tiến trình `powershell` thường trú giữ nguyên 3 khi tải. Sau `Stop` xuất hiện thêm một `powershell` và một tiến trình Electron (13 → 14 tiến trình, 554 MB): có vẻ là tiến trình tạm do sự kiện hoàn thành (âm báo/peek); **chưa xác định nguyên nhân và chưa kiểm xem nó tự thoát**. Cần đo dài hơn (vài phút) để kết luận về rò rỉ.
- **CPU của renderer cao khi có nhiều phiên đang chạy**: renderer + GPU ≈ 45% của một lõi dù không có sự kiện mới. Nghi vấn: hoạt ảnh trạng thái "đang chạy" cho mọi phiên cùng lúc, kể cả khi island thu gọn. Đây là file thuộc renderer (không thuộc phạm vi H), chưa kiểm bằng profiler. **Đề xuất cho người tích hợp:** khi island thu gọn hoặc ẩn, tạm dừng hoạt ảnh lặp và giới hạn số hoạt ảnh đồng thời (ví dụ chỉ chip đang hiển thị); đo lại sau khi sửa.
- **Mức RAM so với README**: README ghi "khoảng 304 MB private với cài đặt mặc định, khoảng 535 MB khi bật tất cả module". Số của phiên này (432 MB rảnh, mặc định) cao hơn, nhưng cách đo khác: ở đây dùng `PrivateMemorySize64` (bộ nhớ đã commit) cộng cả cây tiến trình, sau 15 s khởi động. **Hai số không so sánh trực tiếp được**; chưa đo lại bằng đúng phương pháp của README nên không kết luận là tăng hay giảm.
- Chưa đo "trước/sau" cho thay đổi nào, vì phiên này không sửa mã lõi.

### Thời gian hook

`node hook/hook.js` với app đang chạy, 20 lần, gửi một `PostToolUse`:

| | Trung vị | Min | Max |
|---|---|---|---|
| hook.js | 88 ms (lần 1) / 106 ms (lần 2) | 79 / 83 | 135 / 152 |
| `node -e 0` (nền khởi động Node) | 71 ms / 68 ms | — | — |

Phần của hook.js trên nền Node rỗng khoảng 17–38 ms. **Mục tiêu "~70 ms" của brief chưa đạt và gần như không thể đạt chỉ bằng sửa hook.js**, vì khởi động Node đã chiếm ≈ 70 ms. Muốn thấp hơn cần bỏ Node (ví dụ một tệp thực thi nhỏ gọi thẳng HTTP) — đề xuất, chưa thử.

## 3. Các mục brief chưa kiểm chứng ở phiên này

Không chạy được hoặc không chạy lại, **không ghi đạt**:

- Phím Esc thật trong phiên Claude tương tác → sự kiện `Interrupt` (cần phiên tương tác thật). Dự phòng stale → ended theo PID chỉ có test.
- Trạng thái stale/ended theo PID với tiến trình `claude` thật.
- Adapter app Claude desktop lúc app đang chạy (`claude-code-sessions`).
- Thẻ xác nhận hành động của Trợ lý bấm bằng tay.
- Kiểm thử đụng độ ghi `settings.json` của Claude do tiến trình khác (ghi nguyên tử) chỉ có test trên thư mục tạm.
- macOS: không có máy Mac, **không tuyên bố hỗ trợ**.
- Kiểm bảo mật server (Origin/Host lạ, giới hạn body/tốc độ, phone server) chỉ ở mức test; chưa thử tấn công thật từ máy khác trong LAN.
- Rà đầy đủ `danger.ts`/`redact.ts` ngoài các biến thể đã có test: chưa làm lại.

## 4. Việc nên làm tiếp

1. Giảm CPU renderer khi nhiều phiên "đang chạy" (xem trên), rồi đo lại bằng đúng script này.
2. Đo dài (≥ 10 phút) để xác định tiến trình phụ xuất hiện sau `Stop` có tự thoát không.
3. Chạy các mục ở mục 3 trên phiên Claude Code thật.
