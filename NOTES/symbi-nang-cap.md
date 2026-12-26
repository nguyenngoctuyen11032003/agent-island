# Nâng cấp thú cưng: nhật ký

Làm trên nhánh `feat/symbi-song-dong` tách từ `main` ở `94efb015`, đưa vào `main` bằng một commit gộp ngày 2026-12-26. Ảnh và số đo thô để ngoài git.

## Danh sách việc

- [x] 0. Công cụ xem ảnh và đo, số gốc
- [x] 1. Độ mượt, hiệu năng (còn một điểm: CPU của mèo cao hơn mốc; chưa kiểm trên màn hình 60 và 120 Hz thật)
- [x] 2. Bộ xương, bước chân (mèo, chó)
- [x] 3. Tạo hình mèo
- [x] 4. Umbra (giữ dáng cũ theo yêu cầu, sửa lưỡi)
- [x] 5. Chó
- [x] 6. Hành vi, tính cách (`temper.ts` giữ tính nết, `acts.ts` giữ luật và bảng ưu tiên)
- [x] 7. Âm thanh (chưa nghe thử trên loa)
- [x] 8. Rà soát, nghiệm thu

## Quyết định

1. **Dựng hình bằng bộ dựng khối 3D nhỏ** (`src/core/symbi/clay.ts`): mỗi con là tập viên thuốc và tam giác bo tròn có chiều sâu, chiếu thẳng góc, tính sáng từng điểm ảnh ở độ phân giải thấp rồi phóng lên;
   mắt, mũi, ria vẽ nét. Lý do: lỗi nhìn từ sau, cuộn tròn, quay đầu ở bản cũ đều do tự xếp lớp hình phẳng bằng tay; có chiều sâu thật thì hướng nào cũng đúng, và một nguồn sáng dùng chung cho cả ba con.
   Không dùng WebGL: phải chạy được khi vẽ bằng con trỏ, trên máy không có GPU, và trong test.
2. **Phần âm thanh** làm song song ở worktree riêng, xong thì lấy commit về.
3. **Chia việc song song** (chủ dự án cho phép dùng nhiều tác nhân ngày 2026-12-26): mỗi phần một worktree và một nhánh phụ, tôi gộp về `feat/symbi-song-dong`.
   Mặt giao tiếp chốt trước: `SymbiFrame` thêm `heed`, `huff`, `glee`, `quiet`; `DrawOptions` thêm `dpr`, `detail`, `res`.

4. **Yêu cầu mới của chủ dự án (2026-12-26, thay đề cũ ở ba chỗ):** linh thú nhớt giữ mặt cười, răng và lưỡi, vẽ lại theo hướng khối tròn liền mặt như hai ảnh mẫu (tên vẫn là Umbra, không biểu tượng);
   bật "Ẩn con trỏ chuột" thì thú cưng thu còn 1/3; xong hết thì merge vào `main` và dọn nhánh.
5. **Mèo:** trong ba biến thể tỉ lệ chọn thân thanh, đầu 13,2, mắt lớn hơn 15%: đầu nhỏ thì mất mắt ở cỡ thật, đầu to thì nặng nề.
6. **Lưỡi:** một hàm chung `tongue()` cho mèo và chó: khoang miệng, gốc lưỡi, lưỡi đè môi dưới, rồi môi trên che gốc. Bản trước vẽ lưỡi như dải dán dưới mũi.
7. **Test độ giật cũ của bàn chân bị thay:** nó giới hạn chân trôi êm so với thân, tức là ép chân phải trượt. Nay chân khóa trên đất nên đo theo mặt đất trong `tests/symbi/beast.test.ts` (trượt dưới 1,5 px, khớp không nhảy, không giãn, có pha bay, quay qua góc giữa).
   Đầu, tai, thân vẫn giữ ngưỡng cũ.
8. **Nhịp nhún của thân** từng nhảy pha đúng lúc đổi từ đi sang kiệu (giật 2,9 px); nay pha trộn dần.
9. **Menu Start và Tìm kiếm:** Windows không cho cửa sổ thường phủ lên vùng này. Cách cũ vẽ thú bằng hình con trỏ thì giật, nên bỏ hẳn: vào vùng đó thú mờ đi và con trỏ thường trở lại, ra thì hiện lại (đúng lựa chọn chủ dự án cho phép).
10. **Âm thanh chỉ nhận CC0 1.0 ghi trên trang của chính tệp.** Đợt đầu có 7 bản ghi "public domain (author released)", không phải CC0 nên đã thay. Lịch sử nhánh còn chứa chúng, vì vậy đưa vào `main` bằng một commit gộp (squash).
11. **Rà soát chéo mèo, chó, não, tiếng** (2026-12-26) tìm ra khoảng 30 lỗi có dẫn chứng, đã sửa; các ca chính có test trong `tests/symbi/brain.test.ts`. Bấm chuột khi thú còn ở xa thì chờ nó tới gần rồi mới vỗ (tối đa 0,45 giây), nên test nhịp khung trễ phải bấm ở gần thay vì sau một cú rê 300 px.
12. **Lớp mặt mèo** từng bị cắt mất nửa miệng ở cỡ từ 150% trên màn hình đậm điểm ảnh: canvas tạm chỉ kiểm bề ngang. Tìm ra nhờ xem bảng cỡ 200%, dpr 2.
13. **Venom quay về dáng cũ (2026-12-26, chủ dự án yêu cầu):** bản nặn khối tròn liền mặt bị chê xấu, nên phần vẽ và chuyển động lấy lại từ `main` (`94efb015`). Khác bản cũ năm chỗ: lưỡi mọc từ họng và đè lên môi dưới (trước bị môi, răng dưới che), miệng nhép theo tiếng, cú quấn của nút giữa chạm cùng lúc với tiếng, nhịp uốn tua cộng dồn pha để không giật khi chạy lâu, và máy yếu thì bớt lớp bóng, giọt, vệt ướt, quầng mắt (mức đủ vẽ như cũ). Quyết định 1 và 4 không còn áp dụng cho con này.

14. **Cửa sổ dời theo khung vừa vẽ xong**, không theo khung vừa tính: lớp phủ báo "khung này đã vẽ" rồi main mới dời cửa sổ. Trước đây hai việc lệch một nhịp nên lúc chạy hình rung khoảng 25 px.
15. **Màn hình từ 116 Hz trở lên thì vẽ cách nhịp**, vẫn từ 58 khung/giây. Vẽ đủ 144 khung thì mượt hơn chút ít nhưng tốn gần gấp rưỡi CPU.
16. **Bộ tự hạ chất lượng** bớt theo thứ tự lớp sáng, độ phân giải khối dựng, sau cùng mới tới nhịp. Tần số thật của màn hình đo ở những nhịp không vẽ gì, vì số Windows báo có khi sai và máy vẽ không kịp trông giống hệt màn hình chậm.
17. **Máy nghẹt:** main từng gửi dồn khung làm lớp phủ đứng hẳn. Nay gửi ba khung không có hồi âm thì chỉ gửi thưa.
18. **Màn hình phóng 125%, 150%:** khung màn hình đổi qua lại giữa hai đơn vị lệch 1–2 px nên không nhận ra app toàn màn hình; nay cho lệch tới 3 px. Sửa này áp dụng luôn cho đảo.

19. **Mệt hay đang nép thì chỉ chậm khi đã ở gần con trỏ.** Trước đó con vật đi chậm cả lúc con trỏ bỏ xa, chạy vài chục giây là tụt lại 300–366 px. Nay còn 123–194 px (mô phỏng, p95).
20. **Kịch bản s14 đo độ bám từ giây thứ ba**, trước là từ nửa giây. Lý do: mèo để ý rồi mới đi, Umbra rình một nhịp, đó là tính nết cố ý. Ngưỡng giữ nguyên 110 px khi đi, 200 px khi chạy (bản cũ chỉ đòi dưới 260 px ở một khung). Kịch bản s15 chờ cả tín hiệu app thoát, cùng thời hạn cũ.

21. **Thu nhỏ con trỏ thay cho ẩn con trỏ (2026-12-27, chủ dự án yêu cầu):** thứ nhỏ đi là con trỏ Windows chứ không phải thú cưng, nên phần 1/3 ở quyết định 4 không còn áp dụng; bỏ luôn chấm mờ và kiểu thú cưng đứng thay con trỏ. Khóa lưu vẫn là `hideCursor`.
22. **Bản nhỏ là tệp `.cur` nhiều cỡ**, làm từ chính bộ con trỏ người dùng đang chọn: khung ảnh và điểm bấm giữ nguyên, chỉ hình bên trong thu lại quanh điểm bấm. Đo trên máy cỡ con trỏ 48, phóng 125%: nạp từ tệp nhiều cỡ thì Windows chọn đúng ảnh nên nét, đưa ảnh thô vào thì bị phóng 1,5 lần nên mờ.
23. **Tiếng vỗ phát ngay lúc bấm.** Đo trước khi sửa: loa trễ 42 ms, thiết bị âm thanh thức dậy 8 ms, im 33 giây rồi phát cũng không chậm hơn, nên loa không phải nguyên nhân. Phần trễ nằm trong app: tiếng bị hoãn 84–106 ms cho khớp lúc chân chạm, cộng tối đa 420 ms đợi thú cưng chạy tới. Nay tiếng đi theo cú bấm, hình theo sau: từ lúc main nhận cú bấm tới đỉnh tiếng, giữa 5 ms, chậm nhất 12 ms (7 lần mỗi loại, đầu ra câm). Im lúc gõ chữ nay xét theo hình con trỏ (`frame.typing`, quá 90 ms), không theo độ co của thân: thân nở lại từ từ nên trước đây rời ô chữ rồi bấm là mất tiếng.
24. **Trả con trỏ không được hụt.** Đặt từng hình và trả bộ gốc dùng chung một khóa, đã trả thì không hình nhỏ nào được đặt thêm; tệp đánh dấu ghi trước khi đổi. Thử bằng hàm Windows giả: ngắt giữa lúc đang đặt thì lệnh cuối luôn là trả bộ gốc.

## Nghiệm thu

- Kiểm kiểu, build, cổng lõi thuần, quét bí mật, đóng gói, giấy phép: đạt.
- Toàn bộ test (chạy bằng vitest, chia hai mảnh): 14.836 đạt, 21 bỏ qua, không đỏ.
- s14: 44/44. s15: 3/3, ba lượt liền. Lượt s15 đầu chạy chung với toàn bộ test có một mục đỏ vì hỏi "app thoát chưa" quá sớm; con trỏ vẫn trở lại đúng.
- Độ bám p95 đo trên app: Umbra 58 px khi đi, 112 khi chạy; mèo 71 và 192; chó 67 và 167.
- Chưa kiểm được: màn hình 60 và 120 Hz thật, hai màn hình thật, menu Start thật, nghe trên loa.

## Độ mượt, trước và sau

`scripts/symbi/perf.mjs`, đo xen kẽ hai bản trên cùng máy, màn hình 144 Hz phóng 125%, ba lượt, lấy trung vị. "Lệch" là khoảng cách giữa hình thú và vị trí cửa sổ trên màn hình. CPU tính theo phần trăm một lõi, cả app.

| Con, việc | Khung/giây | Khoảng khung p95 (ms) | Lệch p95 (px) | CPU (%) |
|---|---|---|---|---|
| Mèo đi | 71,4 → 71,9 | 15,8 → 16,7 | 3,8 → 0,6 | 51,5 → 57,4 |
| Mèo chạy | 71,8 → 72,0 | 15,5 → 16,0 | 25,5 → 0,6 | 51,1 → 56,0 |
| Chó đi | 71,9 → 72,0 | 15,6 → 16,7 | 3,7 → 0,6 | 60,5 → 53,1 |
| Chó chạy | 71,8 → 72,0 | 15,3 → 17,0 | 25,5 → 0,6 | 57,8 → 57,9 |
| Umbra đi | 71,8 → 72,1 | 15,7 → 15,7 | 3,7 → 0,6 | 59,4 → 50,2 |
| Umbra chạy | 72,1 → 72,0 | 15,4 → 15,3 | 25,8 → 0,6 | 55,5 → 51,3 |

Trễ từ chuột tới hình khoảng 14 ms ở cả hai bản. Mèo tốn CPU hơn mốc 5–6 điểm (một lượt đo riêng cho 15–19 điểm): phần nặn khối có tính sáng từng điểm ảnh. Ngủ sâu: 0 khung trong 5 giây, CPU 0,6%. Giới hạn app trong hai luồng CPU: vẫn 72 khung/giây, khoảng khung dài nhất 25 ms, lệch p95 0,6 px.
Giới hạn một luồng: 72 khung/giây, p95 dưới 16 ms, khoảng khung dài nhất 52 ms ở một trong chín lượt mèo và chó đi (đề đòi 50), các lượt khác 16–44 ms. Lệch p95 lúc chạy còn 22–26 px như bản cũ (trung vị 0,5 thay vì 6,5 px): một luồng thì Windows không kịp dời cửa sổ cùng lúc với hình.

## Bộ xương mới, đo cùng cách

Chân chống trượt 0 px ở 60, 150, 300, 600 và 1100 px/s, cả mèo lẫn chó. Pha bay: 0 khi đi, 28% một vòng ở 300 px/s, 45% ở 1100.
Bước nhảy lớn nhất khi bấm: 21–26 px, là chính cú giáng của bàn chân (chạm sau 0,1 giây); khuỷu không còn lật (trước khi sửa 31–33 px). Khi phi 15–21 px, là tốc độ mặt đất trôi ngược dưới bàn chân đang khóa.

## Số gốc (bản `94efb015`)

`node scripts/symbi/measure.mjs --src ../symbi-xem/goc`, 120 khung/giây, cỡ 100%, đi thẳng sang phải. Tỉ lệ = tốc độ bàn chân lúc chống / tốc độ thân.
Số đo tự làm cao hơn số trong đề ở một vài tốc độ của mèo vì đây coi "đang chống" là sát mức thấp nhất trong 0,35 px; kết luận không đổi: chân trượt ở mọi tốc độ.

| px/s | mèo tỉ lệ | mèo px mỗi bước (tệ nhất) | chó tỉ lệ | chó px mỗi bước |
|---|---|---|---|---|
| 60 | 0,59 | 15,9 | 0,31 | 10,3 |
| 150 | 0,68 | 35,1 | 0,40 | 12,1 |
| 300 | 0,81 | 69,0 | 0,62 | 29,5 |
| 600 | 0,91 | 37,4 | 0,73 | 20,7 |
| 1100 | 0,94 | 68,6 | 0,84 | 49,0 |

Bước nhảy lớn nhất của khớp giữa hai khung 60 Hz (px): mèo đi 1,4, chạy 2,5, rình vồ 12,6, bấm 21,2; chó đi 1,9, chạy 4,6, bấm 22,3; Umbra dừng gấp 17,8 (ngọn tua), quay đầu 8,6, bấm giữa 16,6.
