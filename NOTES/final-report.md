# Báo cáo cuối: hoàn thiện Agent Island (Prompt I, mục 7)

Ngày: 2026-12-16. Viết lần đầu trên `main` ở `dd8ef59` (#51); cập nhật lần cuối trên `9c0553a` (sau #67).

Kiểm trên `9c0553a`, máy dev Windows 11:
- `npm run typecheck` đạt, `npm run build` đạt;
- `npm test`: 1185/1185 đạt ngay lần đầu.

Lần kiểm trước trên `f0d0c7f`: lần đầu 3/1173 test lỗi khi máy đang bận (chưa xác định test nào), chạy lại thì đạt hết; CI đạt.

Báo cáo tổng hợp từ các ghi chú đã có trong repo, không thêm kết luận mới chưa kiểm chứng:
- `NOTES/e2e.md`: kịch bản E2E chạy thật trên main;
- `NOTES/hardening-report.md`: đo tài nguyên, thời gian hook;
- `NOTES/release.md`: phát hành thử (build, ký manifest, cài/gỡ);
- `NOTES/<agent>.md`: ghi chú của từng agent;
- README.

## 1. Đã làm

Đợt hoàn thiện gồm 67 PR (#1–#67): 61 PR đã merge, 5 PR đóng vì trùng hoặc được thay (#3, #10, #26, #28, #30), 1 PR còn mở lúc viết: #61 (giọng đọc tiếng Việt đọc đúng số, tiền, viết tắt). Việc theo từng phần:

| Phần | PR chính | Nội dung |
|---|---|---|
| Phase 0: nền mở rộng | #2, #4, #6 | Đăng ký tính năng theo namespace IPC, mảnh cài đặt `features.<ns>`, module độc lập tự tắt khi lỗi, `check-ownership` cho từng agent. |
| A: lớp provider | #7 | Trợ lý chạy qua Claude CLI hoặc Codex CLI. Thư mục trung lập, không có công cụ ghi; báo lỗi đăng nhập/hạn mức kèm lệnh, không tự đổi provider. |
| B: giao diện trợ lý | #14, #5, #9, #1 | Bộ chọn model Claude/Codex, lịch sử, dừng, tạo lại, sửa tin cuối, mở rộng; stream vẽ tối đa một lần mỗi khung hình. |
| C: theo dõi Codex | #17 | Hook Codex 7 sự kiện, duyệt quyền Codex, giới hạn dùng Codex, dọn phiên chết. |
| D: lịch | #13, #18, #19 | Lịch iCal (link mã hoá bằng `safeStorage`), nhắc trước cuộc họp, nút Tham gia Teams/Meet/Zoom/Webex. |
| E: điều khiển | #21, #24 | Wi-Fi, Bluetooth, âm lượng tổng, thiết bị phát, âm lượng từng app, gương webcam. |
| F: peeks và media | #22 | Peeks (sạc, âm thanh, Caps/Num, âm lượng), thông báo Windows, lời bài hát LRCLIB, nhường toàn màn hình. |
| G: phát hành | #16, #23 | Tự cập nhật có đồng ý và kiểm chữ ký, tự khởi động, một bản chạy duy nhất, CI matrix, workflow phát hành, trình gỡ cài đặt an toàn. |
| H: củng cố lõi | #15, #46, #48 | Chặn input lỗi/độc hại ở hook, server, spool; báo cáo đo tài nguyên và thời gian hook. |
| Ngoài kế hoạch A–H | #12, #8, #20, #31, #40, #27 | Tính năng Quiera còn thiếu; giọng nói (chọn mic, nhận dạng khoảng 0,5 s/câu trên GPU, tự tải lần đầu, đọc trả lời); onboarding. |
| I: tích hợp | #32, #33, #34 | Nối phần main và renderer cho mọi agent: Codex, single-instance, phục hồi crash, toàn màn hình, quyền media, Ctrl hai lần, sửa tin cuối, icon và NSIS, phím tắt mặc định mới, nhắc họp trên island. |
| Sau tích hợp | #37, #41, #43, #44, #45 | Không bỏ lỡ tin (VIP vượt Không làm phiền, OTP, nhắc lại); logo mới; hoạt ảnh chạy từng đợt, tiết kiệm pin, nút nhạc trên viên thuốc; giảm CPU renderer. |
| Kiểm và tài liệu | #36, #35, #39, #42, #47, #49 | Test kiểm tra chéo (IPC, cài đặt, CSS, phím tắt, ưu tiên arbiter); README viết lại; kết quả E2E. |
| Sau báo cáo đầu | #50, #52–#55, #57, #63–#66 | Nói trực tiếp với trợ lý: khung kiểu ChatGPT không bị dock cắt, không gửi/đọc tiếp sau khi bấm Kết thúc, không mất đầu câu (kể cả khi nói ngay lúc vừa bấm); gợi ý từ vựng cho whisper. Nút Sao chép trên island ghi được vào clipboard. Nhận dạng tiếng Việt chính xác hơn: chỉnh VAD, đệm im lặng đầu câu, bíp báo mic sẵn sàng (#65). Gỡ hook Codex không còn để lại `hooks.json` rỗng và bản sao lưu thừa; trang Cài đặt Codex nhắc tin cậy hook bằng `/hooks` (#66). |
| Phát hành thử | #56, #58, #59, #60 | `npm run dist`, ký thử manifest, cài/gỡ im lặng bản cài trên main; sửa lỗi `config.json` có BOM tìm thấy khi thử, rồi chạy lại để xác nhận. |
| Sửa CI | #11, #25, #29, #38 | JSX trong vitest, dọn thư mục tạm bất đồng bộ cho Node 20, CI ownership bỏ qua nhánh ngoài A–H. |

**Kiểm chứng thật trên main** (Windows 11, dữ liệu cô lập, chi tiết trong `NOTES/e2e.md`):
- theo dõi phiên Claude thật;
- duyệt quyền Claude trên island: Cho phép, Từ chối, lệnh nguy hiểm phải giữ nút;
- trợ lý Claude rồi Codex trong cùng hội thoại;
- dừng giữa stream, không còn tiến trình con;
- nhắc họp và Tham gia trên island;
- âm lượng thật;
- peek âm lượng;
- LRCLIB thật;
- nhường app toàn màn hình;
- kiểm tra cập nhật `no-release`;
- phát hành thử trên `cc1bb24` (`NOTES/release.md`): trình cài 99,6 MiB, manifest ký Ed25519 bị từ chối khi bị sửa, cài im lặng, app đã cài và `hook.js` đọc đúng `config.json` có BOM, dọn hook giữ mục của người dùng, gỡ im lặng không đụng bản cài thật.

## 2. Còn thiếu và lý do

| Mục | Trạng thái | Lý do |
|---|---|---|
| Phát hành bản 0.1.0 | Chưa | Chưa đẩy tag; `UPDATE_PUBLIC_KEY` còn trống, chưa có chứng chỉ Authenticode. Đây là việc của người phát hành (`docs/releases/PROCESS.md`). |
| Trình cài đã ký số | ❌ | Chưa có chứng chỉ. SmartScreen sẽ cảnh báo. |
| Cài/gỡ trên máy sạch, hai hộp thoại khi gỡ | ⚠️ | Đã cài/gỡ im lặng trên main sau tích hợp (#56, #60), dùng appId riêng để không đụng bản cài thật. Chưa thử trên máy sạch hay Windows Sandbox, chưa thử hai hộp thoại khi gỡ có giao diện. |
| Phiên Codex thật qua hook | ⚠️ | Đã thấy SessionStart và UserPromptSubmit. PreToolUse, PermissionRequest, Stop, SessionEnd với lượt chạy thành công chưa thử: cần tin cậy hook bằng `/hooks` trên `~/.codex` thật. Từ #66, trang Cài đặt nhắc việc này; app không biết hook đã được tin cậy hay chưa. |
| Bật/tắt Wi-Fi và Bluetooth | ⚠️ | Chỉ đọc trạng thái. Bật/tắt thật sẽ cắt mạng của máy đang chạy kiểm thử. |
| Peek sạc, thiết bị âm thanh | ⚠️ | Cần thao tác tay (rút sạc, cắm tai nghe). |
| Ảnh bìa, lời chạy theo nhạc, nút nhạc trên viên thuốc | ⚠️ | Có code và test; chưa thử khi đang phát nhạc thật. |
| Nhắc họp và tin VIP vượt Không làm phiền | ⚠️ | Có test; chưa chạy thật trong lúc bật Không làm phiền. |
| Tiết kiệm pin khi rút sạc thật | ⚠️ | Có test luật bật/tắt. CPU đã đo khi cắm sạc, ép chế độ; chưa rút sạc thật. |
| Giọng nói với mic và giọng thật | ⚠️ | Mới đo bằng giọng tổng hợp: #65 đo 24 câu lệnh do Piper đọc, WER khi nói ngay giảm từ 10,1% xuống 6,3%, 6 bản ghi chỉ có tiếng ồn không ra chữ. Chưa đo với mic và giọng người thật. |
| Phím Esc thật (sự kiện `Interrupt`), app Claude desktop đang chạy | ⚠️ | Chưa có phiên tương tác để thử (`NOTES/hardening-report.md` mục 3). |
| macOS | ⚠️ | Có code, không có máy Mac để kiểm; không tuyên bố hỗ trợ. |
| Email, Telegram, ghi chép cuộc họp, phát hiện chia sẻ màn hình | ❌ | Ngoài phạm vi. Cần OAuth hoặc khoá của người dùng, hoặc không có API đáng tin. |
| Trả lời thông báo thay app | ❌ | Windows không cho phép. |

## 3. Rủi ro

1. **Duyệt quyền dễ "không thấy gì".**
   - Cần đủ ba điều kiện: hook có `--permissions`, bật "Allow / Deny ngay trên island" (mặc định tắt), và Claude thật sự hỏi quyền.
   - Không có yêu cầu nào với `claude -p`, ở chế độ quyền auto/bypass, hay khi Claude tự cho phép.
   - Người dùng có thể nghĩ tính năng hỏng. README đã ghi rõ; trong app chưa có gợi ý nào.
2. **Cập nhật không kiểm chữ ký** cho tới khi có `UPDATE_PUBLIC_KEY`. Trong lúc đó app chỉ kiểm SHA-256 qua HTTPS: nếu ai chiếm được repo phát hành thì đẩy được bản độc.
3. **RAM cao.** Khoảng 304 MB mặc định; 432–535 MB khi bật mọi module. Phần lớn là các helper PowerShell thường trú, mỗi module một tiến trình. Máy 8 GB có thể thấy rõ.
4. **Thời gian hook khoảng 70–100 ms mỗi sự kiện**, do khởi động Node. Không chặn Claude, nhưng cộng dồn khi nhiều tool chạy liên tiếp.
5. **CPU renderer vẫn phụ thuộc hoạt ảnh.**
   - Cửa sổ trong suốt được vẽ bằng CPU vì tăng tốc phần cứng bị tắt.
   - #44 và #45 giảm còn khoảng 1,7% một lõi với 20 phiên.
   - Hoạt ảnh mới thêm sau này mà không theo `live-motion.ts` sẽ đưa CPU về mức 30–60%.
   - Chưa đo khi island đang bung với nhiều phiên.
6. **Tiến trình phụ xuất hiện sau `Stop`** (13 → 14 tiến trình, +54 MB) chưa rõ nguyên nhân và chưa kiểm xem có tự thoát không.
7. **Dữ liệu gửi ra ngoài phụ thuộc lựa chọn người dùng.**
   - Câu hỏi trợ lý đi tới Anthropic/OpenAI qua CLI, kèm lịch 48 giờ khi hỏi về lịch.
   - Lời bài hát gửi tên bài tới LRCLIB.
   - Mọi đường này đều cần bật hoặc đồng ý và đã ghi trong README, nhưng là nơi dễ bị hỏi nhất khi rà riêng tư.
8. **Đã xử lý ở #58: `config.json` có BOM làm mất cài đặt mà không báo.**
   - Thấy khi phát hành thử (`NOTES/release.md`): tệp có BOM (ghi bằng PowerShell 5.1) làm `JSON.parse` lỗi, mọi giá trị rơi về mặc định, kể cả cổng.
   - #58 bỏ BOM trước khi parse ở `src/main/settings.ts`, `hook/hook.js` (config và payload stdin) và `hook/codex-hook.js`; có test `tests/hardening/config-bom.test.ts`.
   - Còn lại: `config.json` hỏng vì lý do khác (JSON sai cú pháp) vẫn lặng lẽ rơi về mặc định, chưa có thông báo cho người dùng.
9. **Phối hợp nhiều phiên.** Trong đợt này, worktree của một phiên bị xoá giữa chừng mà không rõ ai xoá. Không mất dữ liệu, nhưng cho thấy việc dọn worktree giữa các phiên chưa có quy ước.

## 4. Việc nên làm tiếp

Theo thứ tự ưu tiên:

1. **Phát hành 0.1.0**:
   - chạy `scripts/gen-update-key.mjs`, đưa khoá công khai vào `UPDATE_PUBLIC_KEY`, đặt secret `UPDATE_SIGNING_KEY`;
   - mua chứng chỉ ký mã hoặc ghi rõ "bản chưa ký";
   - đẩy tag theo `docs/releases/PROCESS.md`.
2. **Thử tay các mục ⚠️ ở mục 2**, ghi vào `NOTES/e2e.md`:
   - phiên Codex thật;
   - rút/cắm sạc;
   - phát nhạc thật;
   - bật Không làm phiền khi có cuộc họp và tin VIP;
   - cài/gỡ trong Windows Sandbox.
3. **Gợi ý trong app khi duyệt quyền chưa sẵn sàng**: hook chưa có `--permissions`, chưa bật Allow/Deny, hoặc Claude đang ở chế độ auto/bypass.
4. **Giảm RAM**: gộp các helper PowerShell thường trú thành một tiến trình; hoặc chỉ chạy helper khi tab tương ứng đang mở.
5. **Hook nhanh hơn**: thử một tệp thực thi nhỏ gọi thẳng HTTP thay cho `node hook.js` (đề xuất trong `NOTES/hardening-report.md`).
6. **Đo dài**: chạy ≥ 10 phút để kết luận về tiến trình phụ sau `Stop`; đo CPU khi island đang bung.
7. **Báo khi `config.json` hỏng**: JSON sai cú pháp hiện lặng lẽ rơi về mặc định (rủi ro 8); nên giữ bản hỏng và báo cho người dùng thay vì im lặng.
8. **Quy ước dọn worktree**: chỉ phiên tạo worktree mới được xoá nó; phiên khác hỏi trước.
