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
25. **Thú cưng làm con trỏ (2026-12-27, chủ dự án yêu cầu, theo trang cat-cursor-xi.vercel.app; thay quyết định 21 và 22):** con trỏ Windows thành bóng mờ (ba vòng xám chồng nhau bán kính 7,5/6/4,5 px, thêm vành sáng nhạt cho nền tối), vẽ sẵn thành `.cur` nhiều cỡ, không đọc bộ con trỏ của người dùng nữa. Trang mẫu giấu bóng khi mèo ở gần; ở đây bóng luôn hiện để lúc nào cũng biết điểm bấm. Con trỏ đang đi thì thân bị kéo như buộc dây (`TETHER`, hàm `tow`), không dùng sức chân nên không lố; con trỏ yên 0,35 giây thì chân tự lo như cũ. Đo và xem hình: `node scripts/symbi/tether.mjs`. Khóa lưu vẫn là `hideCursor`.

## Mèo và chó quay về dáng cũ, động tác làm lại (2026-12-27)

Chủ dự án thấy bản nặn khối 3D của mèo và chó xấu và đáng sợ, muốn dáng đen phẳng như trước, còn động tác thì đủ và gọn như con mèo theo chuột ở một trang web tham khảo. Chỉ xem trang đó để học cách chuyển động, không lấy mã, hình hay tiếng của nó. Các quyết định số 1, 5, 6 và mục "Bộ xương mới" ở dưới vì thế không còn đúng với mèo và chó.

- **Dáng:** phần vẽ và số đo thân lấy lại từ `94efb015` (`cat-body.ts`, `dog-body.ts`, `draw-cat.ts`, `draw-dog.ts`, `beast.ts`); bỏ `draw-beast.ts`. Bước chân khóa mặt đất (`gait.ts`) của bản sau thì giữ. `clay.ts` và `clay-canvas.ts` chưa ai dùng trong bản này nhưng để lại vì nhánh làm Umbra đang dùng.
- **Cú vỗ không vươn dài thân nữa.** Bản cũ cho cả thân nhào tới điểm bấm nên con vật dài ra. Nay hông đứng yên, chân giơ cạnh đầu rồi đập thẳng xuống, thân chỉ nhích phần còn thiếu sau khi chân đã duỗi hết (tối đa 9 px). Muốn vậy con vật phải đứng sát: chỗ đứng của mèo và chó còn 0,56 lần `BRAIN.leash`.
- **Bấm chuột phải:** bắt đầu vỗ 0,3 giây rồi mới lùi khỏi chỗ menu sắp mở, tính từ lúc vỗ chứ không từ lúc bấm (con vật có thể còn đang chạy tới); trước đó lùi ngay nên chân hụt tới 35 px.
- **Chạy lố:** não tính quãng hãm như thể chân đáp ngay, trong khi chân trễ khoảng 70 ms, nên lố gần 100 px sau một cú vung 400 px. Nay có `foresee` trong `temper.ts` để hãm sớm đúng chừng ấy: mèo lố dưới 6 px, chó dưới 15.
- **Đi chéo chậm sang trái** thì mèo từng ngồi nguyên mà trượt theo, vì tưởng mình đang lùi. Nay đổi bên sớm hơn, lùi quá một bước (14 đơn vị thân) hoặc con trỏ còn đang đi thì quay người mà bước, và hễ thân đang đi thì không ngồi.
- **Rê rất chậm (30–60 px/s), tay hơi run:** trước đó chạy vọt tới rồi khựng, xoay mặt qua lại chừng 8 lần trong 7 giây. Nay còn đi khi con trỏ còn đi, lấy vận tốc con trỏ đã làm mềm, giữ hướng mặt 0,4 giây sau mỗi bước. Dưới chừng 28 px/s thì vẫn bước từng nhịp rồi dừng.
- **Tỉnh dậy:** mở mắt và đứng lên 0,25 giây rồi mới đi; trước đó hoặc nằm mà trượt tới 390 px (vung nhanh), hoặc đứng yên gần 2 giây (dời gần). `BRAIN.rise` (1,9 giây) chỉ cho mèo và chó.
- **Con trỏ đi ngang qua người** thì để nó qua rồi bước sang một lần. **Đang rình** mà con trỏ chạy quá 150 px/s hoặc rời 40 px thì thôi rình.
- **Bấm sát mép trên:** cả người nhún lên, bóng ở lại dưới đất, thay cho kéo dài thân; mèo và chó được đứng sát mép trên thêm 18 px.
- **Mốc chạm 70 ms** theo quyết định 23: tiếng vỗ phát ngay lúc bấm, hình theo sau.
- **Umbra giữ nguyên:** so với `main` trên 1,48 triệu khung ngẫu nhiên, vị trí, việc đang làm và nhịp vẽ không lệch khung nào.
- **Nghiệm thu lượt này:** 14.860 test đạt, 21 bỏ qua, không đỏ; các cổng kiểm và build đạt; s14 44/44, s15 3/3. Độ bám p95 trên app: mèo 78 px khi đi, 190 khi chạy; chó 78 và 180; Umbra 59 và 112. Chưa nghe trên loa, chưa xem trên màn hình 60 và 120 Hz thật.
- **Test đổi vì hành vi đổi có chủ ý:** mèo không còn ngó rồi mới đi, không ngồi ì nhìn, không đi vòng cung; chó không cố ý chạy lố; Umbra vẫn nhanh nhất nhưng khoảng cách ngắn lại (ít nhất 5% thay vì 15%) vì mèo và chó nay cũng chạy hết sức. Việc rình vồ là ngẫu nhiên nên tách khỏi bài thử ngẫu nhiên, thay bằng bài đếm trong năm phút.

## Umbra dáng mới (2026-12-27, đã bỏ)

**Đã bỏ cùng ngày:** xem bản này xong, chủ dự án muốn Umbra giữ ngoại hình cũ. Mã của Umbra lấy lại nguyên văn từ `59f83eed`; quyết định 13 lại đúng cho cả con. `venom-pose.ts`, `ink.ts` và ca kiểm đi kèm không còn trong cây mã, cần xem lại thì lấy ở `0bd577c5`. Phần dưới giữ lại để biết đã thử gì.

Chủ dự án gửi ảnh mẫu (đầu to, bốn chân, tua lưng có màng thủng), dặn giữ dáng lúc di chuyển và lấy màu theo tua ở đảo thu nhỏ. Quyết định 13 vì thế chỉ còn đúng với dáng chạy.

- **Cách chọn:** dựng ba phương án độc lập, hai lượt chấm (nét vẽ, chuyển động). Lấy phương án sạch nét nhất làm nền, ghép tua dày của phương án thứ hai và chỏm đầu, dáng ngủ của phương án thứ ba, rồi soi hai vòng.
- **Tua có dáng vẽ sẵn** (`venom-pose.ts`): mỗi tua là một dãy góc khóa trong hệ trục của thân, chiếu ra màn hình với gốc và ngọn trễ khác nhau. Nhờ vậy xoay người thì tua ngắn lại và lật qua chứ không duỗi thành gai. Chuỗi lò xo cũ chỉ còn dùng cho dải lúc chạy, cú quật và cú giữ.
- **Dáng chạy chỉ bật khi thân đi đúng hướng mặt,** có khoảng trễ hai đầu. Trước đó rê chuột qua lại nhanh thì chân bay vòng quanh đầu.
- **Chân thu hẳn vào thân rồi mới đổi dáng,** xong mới chảy ra lại, nên số đo bước nhảy lúc dừng gấp và quay đầu vẫn cao dù mắt không thấy: khớp nhảy trong lúc bị thân che.
- **Nhấn giữ yên:** chi đang quấn con trỏ được ưu tiên giữ tiếp. Thiếu nó thì ở vài tư thế hai chi giành nhau khoảng 7 lần mỗi giây, trông như rung.
- **Bước nhảy lớn nhất (px mỗi khung 60 Hz), cũ → mới:** đứng yên 9,1 → 3,5; bấm giữa 22,3 → 6,5; lắc mạnh 12,2 → 4,5; rình vồ 12,0 → 7,2. Cao hơn bản cũ: dừng gấp 20,9 → 28,3; nước kiệu 16,0 → 22,6; quay cọ má 13,2 → 15,6; chạy lên trái 1,0 → 6,4 (chỉ khung đầu).
- **Trên app thật** (`perf.mjs`, xen kẽ với `main`, ba lượt, trung vị): đi 71,9 → 72,0 khung/giây, CPU 50,6 → 57,7% một lõi; chạy 72,0 → 72,0, CPU 56,3 → 57,1%; đứng yên CPU 32,7 → 34,9%. Lệch p95 0,6 px ở cả hai bản.
- **Tầm vươn** xa nhất 121 px ở cỡ 100%, sát mép cửa sổ phủ. Vươn thêm là bị cắt.
- **Nghiệm thu:** 14.871 test đạt, 21 bỏ qua, không đỏ; kiểm kiểu, cổng lõi, quét bí mật, đóng gói, build đạt; s14 44/44, s15 3/3.
- **Chưa làm:** dáng leo, bám mép cửa sổ trong ảnh mẫu, vì thú cưng chưa biết trên màn hình có gì để bám.
- **Chưa kiểm:** xem trực tiếp bằng mắt trên màn hình, màn hình 60 và 120 Hz thật.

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

## Hướng nào cũng như nhau, giữ nguyên cỡ, tiếng ngủ (2026-12-27)

Chủ dự án báo: rê sang trái hoặc lên trên rồi bấm thì con vật chạy sang bên kia con trỏ mới vỗ; gõ phím thì to nhỏ; muốn mèo, chó và âm thanh đẹp như trang cat-cursor-xi.vercel.app. Trang đó chỉ để xem và đo cách chuyển động, không lấy mã, hình hay tiếng.

- **Nguyên nhân chạy sang bên kia:** chỗ đứng quen là "bên trái hoặc bên phải", nhớ từ lần trước, nên đổi hướng rồi bấm thì con vật còn đang đổi bên. Nay chỗ đứng là thẳng phía sau hướng tay đi (`stand()` trong `brain.ts`), đủ tám hướng.
- **Ở chế độ làm con trỏ có thêm hai lỗi cùng kiểu:** con trỏ quay đầu lao qua người thì dây ngắn đẩy con vật chạy trước (vượt 27–45 px); đi chéo thì kẹt thẳng đứng vì đoạn nghiêng dây nhớ phía cũ. Nay để con trỏ xuyên qua rồi theo sau, và mèo chó không dùng đoạn nghiêng dây.
- **Lên và xuống:** đi lên thì đứng ngay dưới con trỏ, quay lưng, giơ tay ra cạnh thân (tính theo màn hình) để không bị đầu che; giữ dáng đó khoảng 1 giây sau cú vỗ.
- **Giữ cỡ:** bỏ hẳn `small` trong khung; hiện ra và tan đi chỉ đổi độ mờ. Umbra không còn thu mình lúc gõ chữ.
- **Test chính:** `tests/symbi/huong.test.ts` (tám hướng, bốn hoàn cảnh, hai chế độ, hai con; trái phải là ảnh gương; không vượt con trỏ; cỡ không đổi). Trên mã cũ 15/17 bài đỏ.
- **So độ bám với trang tham khảo, cùng đường chuột:** trang đó trễ 33–83 ms nhưng thân giật hơn (độ gắt p95 114–473); bản này trễ 100–133 ms, độ gắt 110–237. Vụt thật mạnh thì tụt lại xa hơn trang đó chừng 35 px. Bám sát hơn nữa thì chạy lố và phải lùi lại, đúng lỗi vừa sửa, nên dừng ở đây. Ai muốn bám dính thì bật chế độ làm con trỏ (trễ dưới một khung ở tốc độ thường).
- **Tiếng nền là vòng lặp** (ngủ, gừ, thở dốc, lăn chuột), hẹn sẵn đường to nhỏ vì ngủ sâu thì khung hình ngừng tới. Mỗi lúc nhiều nhất một tiếng nền. Hơi thở của chó lúc ngủ làm từ bản thu hơi thở người hạ cao độ: không tìm được bản chó thở ngủ nào là CC0.
- **Soát chéo tìm thêm các ca cùng gốc, đã sửa, đều có test đỏ trên mã trước đó:** vừa tới nơi mà con trỏ quay đầu thì bị đẩy chạy trước (nay dừng cho nó đi qua, 0/576 lần sai mỗi cỡ); hất ngắn chưa qua người đã đổi bên; rê 20–40 px/giây về phía mình thì lùi suốt đường; đứng thẳng dưới con trỏ thì nhích 6 px là xoay mặt; lướt ngược qua người thì đứng quay lưng tới 0,9 giây; làm con trỏ ở dải sát mép trên thì đứng phía trước; bấm phải xong bỏ con trỏ tới 11 giây (nay tối đa 4).
- **Tiếng gừ** nán lại 1,7 giây sau mỗi lượt vuốt vì dáng được vuốt luôn ngắt quãng khi chuột xoa qua lại. **Tiếng ngủ** nay kêu cả khi chuột nằm yên trên trang chữ; Windows đã giấu con trỏ vì đang gõ thì vẫn im.
- **Còn lại, chấp nhận:** bấm đúng lúc con vật đang quay người thì chân có thể hụt 4–7 px; con vật xoay ngang qua hướng lưng thẳng thì đuôi chó nằm giữa lưng một hai khung; mèo đi ngang có vài khung bốn chân chập vào nhau.
