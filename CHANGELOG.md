# Lịch sử thay đổi

Định dạng theo [Keep a Changelog](https://keepachangelog.com/vi/1.1.0/). Mọi mục dưới đây lấy từ báo cáo giai đoạn trong `NOTES/report-*.md`, `NOTES/electron-45.md` và lịch sử PR trên `main`; số liệu là số đo ở thời điểm viết báo cáo đó. Mục nào chưa kiểm chứng trên máy thật được ghi rõ.

**Trạng thái phát hành:** chưa có bản phát hành nào được đăng (`package.json` ghi `0.1.0`, ghi chú nháp ở [`docs/releases/v0.1.0.md`](docs/releases/v0.1.0.md)). Vì vậy mọi thay đổi nằm dưới **[Chưa phát hành]**, nhóm theo giai đoạn làm việc (mới nhất trước). Khi phát hành, mỗi nhóm sẽ gộp vào mục phiên bản tương ứng.

## [Chưa phát hành]

### Phiên Codex giao việc tiếp không còn kẹt ở "Xong" (2026-12-30)

- Giao thêm việc trong một phiên Codex đã xong thì tab Agent chuyển lại "đang chạy". Nguyên nhân: app Codex trên Windows giữ tệp rollout mở nên giờ sửa (mtime) đứng yên, island tưởng phiên đã im lâu. Island nay lấy giờ của bản ghi cuối trong tệp. Lỗi này cũng có thể làm một lượt dài bị gắn "im lặng" hoặc bị kết thúc oan.

### Model mặc định tiết kiệm và logo đúng cho Codex (2026-12-28)

- Trợ lý và agent chưa chọn model thì dùng Claude Sonnet, hoặc bản cân bằng của Codex (đuôi `-sol`), mức suy luận `medium`. Chế độ "Tự động" không còn tự nâng lên model mạnh; bạn vẫn chọn tay được. Điều khiển máy cũng dùng `medium`.
- Phiên và thông báo của Codex hiện logo Codex/ChatGPT, lấy từ tiện ích VS Code hoặc app đã cài trên máy (không đóng gói logo vào bộ cài).
- App Claude cài kiểu Microsoft Store vẫn có icon khi đang đóng.

### Trợ lý giọng nói, trạng thái agent, clipboard, hộp thư và thú cưng (2026-12-28)

Kiểm bằng test tự động (15.416 đạt). Chưa thử trên máy sạch; chưa thử micro thật, thông báo thật và thao tác chuột thật trên bản build này.

- **Trợ lý giọng nói hết "Đang nghe..." mãi:** nguyên nhân là máy thiếu thư viện Microsoft Visual C++ nên bộ nhận dạng không chạy, còn lỗi thì bị nuốt. Bộ cài và bản zip nay kèm sẵn các DLL cần thiết, có nút "Sửa ngay" dự phòng. Lỗi nhận dạng được hiện ra, micro treo hay câu đọc kẹt đều tự thoát.
- **Agent Claude hiện đúng trạng thái kể cả khi không có hook:** trước đây phiên mở sẵn cứ ở "chưa giao việc" dù đang chạy hoặc đã trả lời.
- **Máy không có Node.js vẫn dùng được hook:** thêm `hook.ps1` chạy bằng PowerShell. Máy đang cài hook cũ sẽ được hỏi cập nhật.
- **Clipboard không còn tự thêm chữ khi gõ tiếng Việt:** nội dung do UniKey, EVKey, OpenKey... ghi vào được bỏ qua.
- **Hộp thư nhận ra website gửi thông báo** (Facebook, Zalo, Gmail... qua Edge, Cốc Cốc, Chrome, Firefox) và hiện biểu tượng tương ứng. Để làm việc này, app đọc (chỉ đọc) cơ sở dữ liệu thông báo của Windows, xem `docs/privacy.md`.
- **Thú cưng phản ứng nhanh hơn và đúng thao tác hơn:** đang ngủ vẫn nhận cuộn, kéo, âm lượng, chờ máy ngay; nhấn giữ nhanh hơn; lắc nhẹ dễ nhận hơn.

### Mèo và chó tỉ lệ gọn hơn, chân không chéo, tiếng trong và êm (2026-12-27)

Kiểm bằng test tự động, bảng khung hình và số đo âm thanh. Chưa nghe thử trên loa, chưa thử trên app thật.

- **Tỉ lệ mới:** đầu, thân, chân, đuôi của mèo và chó cân lại, chân ngắn mập. Màu và nét nhận dạng giữ nguyên.
- **Đi tự nhiên hơn:** chân không chéo nhau, bước thong thả.
- **Tiếng trong và êm hơn, khớp hành động:** tiếng vỗ ra lúc đệm chân chạm (cả cú bấm ngay lúc vừa ngủ dậy), tiếng ngủ theo hơi thở trên hình, miệng mở theo tiếng.
- **Dấu tia chớp** nhỏ bên sườn mèo, lóe khi vỗ. Viền quanh thân gọn và đều hơn.
- **Đỡ giữ loa:** thú cưng tan đi (khóa máy, toàn màn hình), tắt tiếng hay khung thử bị khuất thì thiết bị âm thanh được trả sau chừng 1,5 giây.

### Bóng con trỏ nhỏ còn một nửa (2026-12-27)

- **Dùng thú cưng làm con trỏ:** bóng thay cho con trỏ Windows nhỏ đi một nửa, cả bóng tròn lẫn bóng dài ở ô chữ và mép cửa sổ. Độ đậm và điểm bấm không đổi.

### Umbra: giọng dễ thương hơn, hình về bản trước da sơn mài (2026-12-27)

Kiểm bằng test tự động và số đo tiếng; chưa nghe trên loa trong app.

- Hết lỗi Umbra thỉnh thoảng nhòe, vỡ hình thành hai ba bóng chồng nhau (thấy ở cỡ 115% khi lăn chuột, đứng yên): lớp da sơn mài xóa trượt canvas phụ. Lớp ấy đã gỡ, và có bài thử bắt mọi lệnh xóa trượt của cả ba thú cưng.
- Giọng cao và tròn hơn, tiếng gọi thành hai ba âm tiết ríu rít, bấm chuột ra "bụp-pi" theo năm nốt, được vuốt thì gừ khẽ và ngân nga, vồ xong reo một tiếng.
- Hình Umbra quay về trước hai thay đổi da sơn mài (#169) và bớt lắc giật (#170): đen mờ, chùm tua, mắt trắng to.

### Mèo và chó đi hướng nào cũng chuẩn, giữ nguyên cỡ, có tiếng ngủ thật (2026-12-27)

Kiểm bằng test tự động, bảng khung hình và app đã build với vị trí chuột giả lập. Âm thanh kiểm bằng số đo, chưa nghe thử trên loa.

- **Bấm là vỗ ngay tại chỗ, từ hướng nào cũng vậy.** Trước đây rê chuột sang trái hoặc lên trên rồi bấm thì thú cưng chạy sang bên kia con trỏ rồi mới vỗ. Nay nó luôn ở thẳng phía sau hướng tay đi: vỗ trong 0,07 giây, không vượt qua con trỏ. Đúng ở cả hai chế độ, đi theo chuột và làm con trỏ.
- **Đi lên, đi xuống có dáng riêng:** chuột đi lên thì thú cưng đứng ngay dưới con trỏ, quay lưng lại, giơ tay ra bên cạnh mà vỗ rồi một lúc sau mới quay mặt ra; chuột đi xuống thì nó đứng ngay phía trên và vỗ xuống.
- **Không còn lúc to lúc nhỏ:** gõ phím, rê qua chữ, mở menu, làm việc lâu, hiện ra hay mờ đi đều giữ đúng cỡ đã chỉnh.
- **Bám chuột nhanh hơn, dừng êm hơn:** tới nơi thì ngồi xuống, không nhích qua nhích lại.
- **Mèo và chó vẽ lại** theo phong cách nhãn dán phẳng quen thuộc: đường viền gọn hơn, chạy, ngủ, vươn vai, choáng dễ nhìn hơn.
- **Tiếng ngủ, tiếng gừ, tiếng thở dốc thành vòng lặp liền** từ bản thu thật (CC0 1.0, nguồn ghi ở `THIRD_PARTY_NOTICES.md`): vào êm, tỉnh dậy là tắt dần, ngủ chừng một phút thì im hẳn. Tiếng vỗ mềm hơn; mèo ngáp, chó đánh hơi là tiếng thật. Đi và chạy không còn tiếng.

### Umbra bớt lắc giật (2026-12-27)

- **Chuyển động êm lại như trước:** bỏ sóng chạy dọc tua, cú co giật tự phát, nhịp phồng và các sợi nhỏ lúc rảnh. Người không còn xoay theo từng đường lượn của chuột; chỉ quay lưng khi đi lên hẳn một lúc.
- Giữ nguyên lớp da bóng, giọng mới, và tua quấn thêm khi giữ kéo lâu.

### Umbra lỏng, bóng và sống hơn (2026-12-27)

Kiểm bằng test tự động, bảng khung hình và đo thời gian vẽ khi tắt card đồ hoạ. Chưa thử trên app đã cài, tiếng mới chưa nghe thử bằng tai.

- **Da sơn mài ướt:** cả khối tan liền vào nhau, có vệt đèn và viền bóng; màu theo giao diện đang chọn của đảo.
- **Nhiều tua nhỏ:** dùng đúng bộ mô phỏng sợi của hiệu ứng Venom trên đảo; giữ kéo càng lâu càng nhiều tua quấn quanh con trỏ.
- **Đủ hướng:** đi lên thấy lưng và đuôi, đi xuống thấy chính diện; thêm hai tai tròn và đuôi cuộn.
- **Giọng mới:** giọng bé nhớt, cao và êm, thay giọng gầm trầm.

### Thú cưng làm con trỏ (2026-12-27)

Kiểm bằng test tự động, bảng khung hình và app đã build với vị trí chuột giả lập; chưa thử bằng tay với chuột thật.

- **Dùng thú cưng làm con trỏ** thay cho công tắc "Thu nhỏ con trỏ chuột": con trỏ Windows thành một bóng tròn xám nhỏ, mờ, nằm đúng điểm bấm; ô chữ và mép cửa sổ thì bóng dài ra theo hướng kéo. Bóng do Windows vẽ nên không trễ sau tay.
- **Thú cưng bám sát con trỏ.** Chuột đi là thân bị kéo theo ngay, không còn nhìn theo rồi mới nhấc chân. Mèo, chó cách điểm trỏ 29 px khi rê chậm, 45 px khi rê ngang 900 px/giây, xa nhất 61 px khi vụt 4000 px/giây; Umbra 46, 61 và 77 px. Dừng tay thì tới nơi trong 0,15 giây, không lố. Sát mép trên, và Umbra khi rê lên hay rê xuống, thì thân lệch sang một bên để không che chỗ đang trỏ.
- **Choáng, được vuốt thì ở lại,** con trỏ cứ đi, xong thì chạy về. Rê qua chữ không còn nép nhỏ.
- **Con trỏ cũ trở lại khi thú cưng không ở cạnh:** thú cưng nằm góc, ẩn vì toàn màn hình, hoặc trợ lý đang điều khiển máy.

### Con trỏ thu nhỏ, tiếng thú cưng đáp ngay (2026-12-27)

Âm thanh chưa nghe thử trên loa.

- **Thu nhỏ con trỏ chuột** thay cho công tắc "Ẩn con trỏ chuột": con trỏ Windows còn một phần ba, thú cưng giữ nguyên cỡ và đi cạnh con trỏ như thường. Bản nhỏ làm từ đúng bộ con trỏ bạn đang chọn (màu, hình, con trỏ động), điểm bấm không đổi. Không còn chấm mờ. Vào menu Start hay Tìm kiếm thì con trỏ vẫn nhỏ. Tắt công tắc, tắt thú cưng, thoát app hay app sập đều trả lại con trỏ cũ. Ai đang bật công tắc cũ thì chuyển thẳng sang cách mới.
- **Tiếng vỗ phát ngay lúc bấm,** không còn đợi chân chạm hay đợi thú cưng chạy tới. Từ lúc app nhận cú bấm tới đỉnh tiếng còn khoảng 5 ms (chưa tính loa); trước đây 95–121 ms khi thú cưng ở gần, 526–552 ms khi ở xa. Vừa rời ô chữ hay rê chuột liên tục lâu rồi bấm cũng không còn mất tiếng. Đổi âm lượng và cuộn chuột cũng có tiếng nhanh hơn.

### Thú cưng có xương thật, giọng thật và tính nết riêng (2026-12-26)

Kiểm bằng test tự động, bảng khung hình của mọi hành động và app đã build với vị trí chuột giả lập. Âm thanh kiểm bằng phổ và số đo, chưa nghe thử trên loa.

- **Mèo và chó giữ dáng nhãn dán quen thuộc** (mèo đen phẳng viền ngà); bản nặn khối 3D làm thử đã bỏ vì nhìn nặng nề.
- **Bấm chuột thì vỗ gọn tại chỗ:** giơ chân lên cạnh đầu rồi đập đúng điểm bấm sau 0,07 giây, thân không vươn dài ra. Vỗ được cả lúc ngồi, đứng, đang chạy, bấm dồn, bấm hai chân; con trỏ sát mép trên màn hình thì nhún lên mà vỗ. Bấm trái hay phải ngay sau khi rê đều trúng.
- **Mèo và chó bám chuột nhanh và dừng đúng chỗ:** chuột đi là đi ngay (khoảng 0,1 giây), chạy hết sức vẫn hãm vừa tới nơi, đứng sát con trỏ rồi ngồi xuống. Rê thật chậm thì đi đều theo tay, không khựng, không lắc đầu. Đang ngủ mà chuột đi thì khoảng 0,3 giây sau đã đứng dậy chạy theo. Đang rình mà con trỏ bỏ đi thì chạy theo luôn. Nằm nghỉ thì ngồi trước rồi mới nằm (chó xoay một vòng tìm chỗ), tỉnh dậy thì đứng lên vươn vai.
- **Mèo và chó không còn trượt chân:** bàn chân chống khóa xuống đất (trước đây trượt 10–69 px mỗi bước, nay 0), đi bốn nhịp, kiệu chéo chân, phi có pha bay và lưng gập duỗi, quay đầu bằng cách xoay cả thân.
- **Khối nhớt** giữ nguyên dáng quen thuộc, nay tên hiển thị là **Umbra** (cài đặt cũ giữ nguyên), miệng nhép theo tiếng.
- **Lưỡi của Umbra** mọc từ trong miệng và đè lên môi dưới, trước đây thò ra từ dưới môi.
- **Tính nết riêng:** mèo điềm tĩnh, hay chải chuốt, giận dai; chó vui và chóng quên; Umbra dò rồi lao, thân thì quấn quanh con trỏ. Bị bấm dồn thì giận và tránh ra; gõ chữ thì nép lại.
- **Tiếng mèo và chó là giọng thu thật** (chỉ dùng bản thu CC0 1.0, nguồn ghi ở `THIRD_PARTY_NOTICES.md`; tiếng gừ và gầm gừ là tổng hợp), miệng nhép theo tiếng, tiếng chạm khớp hình. Umbra có tiếng nhiều lớp mới. Lúc rảnh kêu thưa hơn.
- **Ẩn con trỏ chuột** thì thú cưng thu nhỏ còn một phần ba.
- **Hết rung khi chạy:** cửa sổ và hình nay luôn đi cùng nhau (lệch lúc chạy từ khoảng 25 px còn 0,6 px). Máy yếu thì tự bớt lớp sáng rồi độ phân giải để giữ nhịp, máy nghẹt không còn làm thú cưng đứng hình.
- **Toàn màn hình trên máy phóng 125% hoặc 150%** nay được nhận ra đúng (áp dụng cả cho đảo).
- **Menu Start và Tìm kiếm:** thú cưng mờ đi khi con trỏ vào đó rồi hiện lại lúc ra, con trỏ Windows trở về bình thường. Trước đây nó được vẽ bằng hình con trỏ nên giật.

### Thú cưng có tâm trí, tự làm việc riêng (2026-12-26)

Kiểm bằng test tự động, phim từng khung và app đã build với vị trí chuột giả lập. Âm thanh kiểm bằng phổ và số đo, chưa nghe thử trên loa. Chưa xem tận mắt trên màn hình thật: chấm mờ khi ẩn con trỏ, thú cưng trên menu Start.

- **Ẩn con trỏ chuột** thay cho công tắc "Bộ con trỏ mực": bật lên thì chỉ còn thấy thú cưng, chân đứng sát điểm trỏ, một chấm mờ hiện khi đang rê rồi tan. Tắt công tắc, tắt thú cưng, thoát app hay app sập giữa chừng đều trả lại con trỏ cũ. Ứng dụng tự vẽ con trỏ riêng thì vẫn thấy con trỏ của nó.
- **Không bị che:** thú cưng nằm trên thanh tác vụ; khi con trỏ ở trên menu Start, Tìm kiếm (nơi không cửa sổ thường nào phủ lên được) thì thú cưng được vẽ bằng chính hình con trỏ.
- **Chân mèo và chó không còn giãn:** trước đây lúc vỗ bị kéo dài gấp ba, bốn lần; nay cả thân nhào tới, chân chỉ duỗi hết tầm. Bấm trái vỗ chân trái, bấm phải vỗ chân phải. Bấm khi vừa rê nhanh hay sát mép màn hình vẫn trúng chỗ. Tua của Venom vẫn co giãn tự do, quấn con trỏ không bị tuột khi kéo vòng.
- **Tự làm lúc rảnh** theo hoàn cảnh: nhìn quanh, chải chuốt, vươn vai, rình rồi vồ con trỏ đang nhúc nhích, đánh hơi, cọ vào con trỏ, ngáp. Chạy nhiều thì mệt, được vuốt ve thì quấn, bị bấm dồn thì khó chịu; đang gõ chữ hoặc bật giảm chuyển động thì ngồi yên.
- **Mèo đen** vẽ lại theo lối nhãn dán: bóng liền khối, lông mun hắt sáng nhẹ từ trên, tai cao, mũi hồng, mắt là hai vòng màu có đồng tử co giãn và đốm sáng.
- **Chó con** vẽ lại cho ra chó: mõm dài, ngực nở, đuôi vẫy từ gốc, sủa hai tiếng khớp nhịp nhảy. Sửa lỗi mắt và vòng cổ không đổi theo "Màu mắt và điểm nhấn".
- **Venom** có đầu lớn rõ mặt, hàm răng kim, lưỡi dài; tua không còn rối khi cuộn, ngủ, chờ máy.
- **Âm thanh** thêm mười tiếng cho các việc tự làm, mỗi nhân vật một bộ; kêu xong hoặc bị ngắt thì nhỏ dần chứ không cụt.
- **Nhẹ hơn:** đường viền ít điểm hơn, chỉ tính vùng có hình.

### Thú cưng chuyển động mượt và giống sinh vật thật hơn (2026-12-26)

Kiểm bằng test tự động, phim từng khung và app đã build với vị trí chuột giả lập. Âm thanh kiểm bằng số đo, chưa nghe thử trên loa.

- **Chó, mèo** bước theo chu kỳ liền mạch: độ giật của chân lúc chạy giảm từ 14,5 xuống 2 px mỗi khung. Tai chó thõng và văng theo đầu, mắt phía xa khuất dần, bàn chân khuất không còn lộ qua thân.
- **Cú vỗ chân** chồm dậy, giáng xuống, rạp giữ rồi thu về; chạm điểm bấm trong khoảng 0,1 giây.
- **Venom** đi bằng tua chống đất, xoay người có khối, tua cuộn duỗi mỗi cái một nhịp, bề mặt ướt có đốm sáng trôi.
- **Âm thanh:** bỏ tiếng bước chân; tiếng mèo kêu, chó sủa, Venom gầm tổng hợp lại theo khoang miệng; tiếng vuốt chuột khẽ hơn. Thân bám con trỏ sát hơn.

### Thú cưng: Venom, mèo và chó con làm lại từ đầu (2026-12-26)

Kiểm bằng test tự động, ảnh chụp từng hành động và app đã build với vị trí chuột giả lập. Âm thanh kiểm bằng số đo, chưa nghe thử trên loa.

- **Venom** thay cho Mực: đen tuyền, tua thuôn cong bóng loáng cùng kiểu với tua ở đảo thu nhỏ, đầu nhọn quay theo con trỏ, mắt trắng xếch. Cài đặt cũ tự chuyển sang tên mới.
- **Chó con** là nhân vật mới: tai rủ có quán tính, vẫy đuôi, thè lưỡi, vòng cổ có thẻ tên.
- **Mèo đen** vẽ lại: thân liền khối viền nhãn dán, mắt hổ phách có đồng tử co giãn, liếm chân khi rảnh, lấy đà rồi mới vỗ, vươn vai và ngáp khi tỉnh.
- **Âm thanh** tổng hợp lại, mỗi nhân vật một bộ giọng riêng. Vuốt chuột có tiếng lướt bám theo tốc độ tay; mẫu tính sẵn nên không trễ lần đầu.

### Thú cưng theo chuột (2026-12-26)

Kiểm bằng test tự động và trên app đã build, vị trí chuột giả lập. Mặc định tắt.

- **Thú cưng theo chuột** ở Cài đặt › Giao diện: chọn Venom, mèo đen hoặc chó con. Phản ứng khi bấm, kéo, nhấn giữ, cuộn, lắc chuột, đổi âm lượng, máy bận; ngủ khi bạn nghỉ tay. Cú bấm xuyên qua thú cưng.
- **Tùy chỉnh:** cỡ 50–200%, số xúc tu, màu, vị trí, thời gian ngủ, âm thanh (tắt, nhỏ, đầy đủ), ẩn khi toàn màn hình. Có khung thử ngay trong Cài đặt.
- **Nhịp vẽ theo màn hình** khi thú cưng cử động, thưa dần khi nghỉ và ngừng hẳn khi ngủ lâu.

### Thanh trạng thái dưới quả cầu, Venom mượt hơn (2026-12-25)

- **Thanh trạng thái** nằm dưới quả cầu trợ lý.
- **Venom** nhiều chi tiết hơn mà vẽ nhẹ hơn.
- **Sửa lỗi chớp hình.**
- **Liquid Glass mặc định tắt** ở bản cài mới; ai đã lưu lựa chọn thì giữ nguyên.
- **Sửa nhịp vẽ quả cầu:** đứng nghỉ lâu không còn làm lúc nghe/nói bị kẹt ở 30 khung/giây.

### Bỏ bóng nói nhỏ, sửa lỗi Venom (2026-12-25)

Theo yêu cầu của chủ máy. Kiểm bằng test tự động và trên app đã build.

- **Bỏ bóng nói nhỏ và công tắc "Luôn hiện bóng nhỏ".** Thu gọn lại là viên thuốc Dynamic Island; nói chuyện với trợ lý hiện quả cầu kèm viên trạng thái và bong bóng trả lời như trước. Cấu hình cũ còn mục này vẫn nạp được.
- **Công tắc "Hiệu ứng Venom"** nằm ở Cài đặt › Giao diện › Khi thu gọn.
- **Venom chỉ còn ở đảo thu nhỏ:** quả cầu trợ lý không còn sợi.
- **Venom:** dời đảo không còn đặt lại lớp phủ từng khung; chuột đỗ yên thì hỏi thưa lại; đảo ẩn hay khóa máy thì xóa sợi ngay; đổi giao diện thì sợi đổi màu theo.

### Hiệu ứng Venom cho đảo thu nhỏ và bóng trợ lý (2026-12-25)

Kiểm bằng test tự động và bản thử đo; **chưa kiểm đủ trên máy thật**.

- **Công tắc** ở Cài đặt › Giao diện, mặc định tắt. Bật lên thì những sợi nhớt đen vươn từ bóng nói nhỏ, viên thuốc thu nhỏ, hai bong bóng hoặc quả cầu trợ lý về phía con trỏ, quấn lấy rồi đứt khi bạn kéo ra xa.
- **Tự tắt** khi giảm chuyển động, tiết kiệm pin, tương phản cao, toàn màn hình, trò chơi, chế độ ẩn danh, đang điều khiển máy, đang kéo bóng hoặc đảo đang mở.
- **Không chặn chuột:** sợi vẽ trên một cửa sổ phủ riêng cho chuột xuyên qua hoàn toàn.
- **Chi phí khi bật:** vẽ 30 khung/giây bằng CPU, đo trên bản thử khoảng 15–20% một lõi trong lúc sợi đang động; dừng vẽ khi chuột ở xa hoặc đứng yên quá 4 giây.

### Bóng nói nhỏ luôn hiện (2026-12-25)

Kiểm bằng test tự động và chụp trên app đã build; **chưa kiểm bằng micro và giọng thật**.

- **Viên thuốc được thay bằng bóng nhỏ** (232×36): cho biết đang mở mic / nghe / nghĩ / nói / làm việc / thao tác. Bấm chấm tròn để mở island, kéo để đổi chỗ. Tắt ở Cài đặt › Phím tắt › "Luôn hiện bóng nhỏ". Khi bóng bật, nhạc, huy hiệu hộp thư và vòng trạng thái agent trên viên thuốc không còn thấy; bóng chỉ báo thông báo, phiên vừa xong hoặc cần bạn.
- **Nút micro:** bấm để nói một câu, giữ để mic mở liên tục, bấm lại để tắt. Mic liên tục không tự tắt; sau quãng im dài, câu kế tiếp phải xác nhận trước khi làm.
- **Bấm vào chữ trên bóng để gõ**, kể cả khi trợ lý đang trả lời. Gõ "đồng ý" / "bỏ qua" trả lời được thẻ quyền không nguy hiểm.
- **Chỉ hiện lời của trợ lý**, trong bong bóng sáng có nút ✕.
- **Việc thao tác máy theo đúng mức quyền bạn chọn:** ở "Toàn quyền", lệnh và ghi tệp vô hại không còn hỏi. Tra web vẫn hỏi; việc nguy hiểm vẫn phải xác nhận.
- **Nói xong chờ 0,9 giây** rồi làm (trước là 1,1 giây; tắt được nếu hay bị cắt câu), **giọng đọc nhanh 115%** (chọn 100/115/130%).

### Phiên đã ẩn không mất hẳn (2026-12-25)

Kiểm bằng test tự động; **chưa kiểm trên app đang chạy**.

- **Bảng Agent có nút "Đã ẩn (n) - hiện lại"** đưa mọi phiên đã ẩn mà chưa kết thúc trở lại; còn phiên như vậy thì tab Agent vẫn có trên dock.
- **"Ẩn" chỉ tới khi có việc mới:** lượt mới bạn giao, hoặc phiên cần bạn (xin quyền, cần thêm thông tin, lượt kết thúc bằng câu hỏi hay lỗi), làm phiên hiện lại. Tác vụ nền báo kết quả và thông báo không cần bạn thì vẫn ẩn.
- **Phiên đám mây** có lượt mới ngay sau lượt trước cũng hiện lại. Phiên Cowork và dòng không ghi lúc lượt bắt đầu thì không nhận ra được khi vẫn đang chạy; lượt mới còn có thể tới muộn vài phút vì nguồn là bộ nhớ đệm của app Claude. Đóng rồi mở app Claude, hay khởi động lại island, mà dòng không đổi gì thì phiên vẫn ẩn.
- **Mọi phiên đều ẩn** thì tab Agent chỉ còn nút hiện lại, không còn báo "không có agent nào" và bảo kiểm tra hook.
- **Lỗi dò phiên** được ghi vào log của app (loại lỗi, mã phiên, trạng thái); dò trên máy hỏng không còn tắt luôn việc dò đám mây.

### Còn việc nền thì phiên chưa "xong" (2026-12-25)

Kiểm bằng test tự động; **chưa kiểm trên app đang chạy** và chưa bắt được payload hook Stop thật có việc `shell`/`workflow`.

- **Phiên để lại lệnh nền, workflow, monitor… hiện "đang chạy"** với nhãn "Đợi việc nền: <mô tả>" và đồng hồ vẫn đếm, thay vì "Xong".
- **Tiếng xong, popup, mục hộp thư và tóm tắt lượt được giữ** tới khi việc nền hết. Câu hỏi cuối lượt và lỗi vẫn báo ngay, kể cả khi agent phụ còn chạy (trước đây bị nuốt), và không báo lại khi agent phụ xin quyền rồi được trả lời. Khởi động lại island trong lúc đợi không làm mất tiếng xong của lượt tổng kết.
- **Tiến trình agent biến mất lúc đang đợi việc nền** thì kêu "dừng giữa chừng".
- **Đánh đổi đã biết:** khi còn việc nền chạy lâu (dev server, watcher), các lượt bạn giao SAU đó cũng không có tiếng xong, popup hay mục hộp thư cho tới khi việc nền hết hoặc hết hạn. Hết hạn thì những thông báo đó mất hẳn, không được báo bù; câu hỏi và lỗi vẫn báo.
- **Không kẹt mãi:** shell/monitor chờ tối đa 60 phút, workflow 4 giờ, không rõ PID thì 20 phút (không tính thời gian máy ngủ). Hết hạn thì im lặng về "Xong", không reo muộn. Dev server hay watcher để chạy nền sẽ hiện "đang chạy" tới hết hạn.
- **Agent của workflow không còn bị đóng** lúc agent chính dừng; subagent `pending` được tính là còn sống.

### Đang điều khiển máy chỉ còn con trỏ và bong bóng chat (2026-12-25)

Theo yêu cầu của chủ máy. Kiểm bằng test tự động; **chưa kiểm trên app đang chạy và chưa nhìn trên màn hình thật**.

- **Bỏ mọi lớp nổi của điều khiển máy:** không còn thanh phiên có đếm ngược và nút Dừng, không còn thẻ "Cho phép điều khiển máy trong N phút?", không còn thẻ "Tiếp tục". Con trỏ của trợ lý chỉ còn mũi tên, không còn vòng sáng, nhịp đập hay nhãn chữ. Sửa ô đen phía sau con trỏ: cửa sổ trong suốt mở sau cửa sổ đầu tiên bị mất nền trong suốt và giao diện tối tô nó đặc.
- **Không giới hạn thời gian:** phiên mở tới khi bạn tắt (bong bóng chat, phím dừng khẩn cấp, Esc hai lần), hoặc máy khóa, ngủ, chuyển màn hình bảo mật, tiến trình phụ chết. Việc điều khiển máy không còn bị trần số phút của chế độ làm việc; trần số bước, số ảnh và chi phí giữ nguyên.
- **Đơn của bạn là sự đồng ý:** không hỏi trước khi mở phiên. Bạn vừa bấm dừng thì đơn đã giao trước đó không tự mở lại. Chỉ việc thao tác máy, hoặc việc bạn đánh dấu điều khiển máy, mới được gắn công cụ điều khiển.
- **Bạn chạm chuột thì trợ lý nhường**, nhả phím và chuột đang giữ, rồi tự làm tiếp khi bạn ngừng tay khoảng 5 giây, không giữ nút chuột và con trỏ không nằm trên bong bóng chat.
- **Một lệnh dừng mọi thứ:** dừng điều khiển máy, việc đang chạy và đang xếp hàng, và câu trả lời. Phím dừng khẩn cấp cũng dừng cả việc; Esc hai lần cũng vậy khi trợ lý đang điều khiển máy, còn khi phiên chỉ đang chờ đơn thì chỉ đóng phiên (để Esc Esc trong ứng dụng khác không làm mất câu trả lời hay việc nền). Bảo "dừng lại" bằng chữ hay giọng trong lúc điều khiển máy cũng nhả máy và dừng cả việc xếp hàng. Đổi phím dừng, mức hỏi hay số thao tác mỗi phút thì phiên đang mở áp ngay.
- **Bong bóng chat không bị trợ lý tự bấm trúng:** trước mỗi điểm nó sắp chạm nằm trong khung island, cửa sổ island cho chuột xuyên qua; trong lúc trợ lý thao tác, island không giữ tiêu điểm bàn phím và không bị ẩn (kể cả khi đang toàn màn hình).
- **Vẫn hỏi việc nguy hiểm** (gửi, xóa, trả tiền, mật khẩu...), hết giờ là từ chối. Thẻ duyệt nằm ngay trong bong bóng chat: việc định làm, ứng dụng và cửa sổ, người nhận, nội dung sẽ gửi hay sẽ gõ, từng bước của lô, đếm ngược; "Từ chối" là mặc định, "Cho phép" bật sau 700 ms; trả lời bằng giọng như cũ.
- **Cả viên trạng thái là một nút dừng** khi trợ lý đang nghĩ, đang nói, đang thao tác ("Đang thao tác…"), đang nhường bạn ("Đang nhường bạn…") hoặc đang chờ duyệt. Đang điều khiển máy thì không có phụ đề, ô nhập hay nút ✕. Không điều khiển máy thì bấm viên chỉ ngừng câu trả lời, việc chạy nền và hàng đợi giữ nguyên. Chat đầy đủ hay tab làm việc đang mở thì island tự thu về quả cầu và bong bóng, kể cả khi bạn chưa từng mở bóng chat; xong việc và đọc xong câu trả lời mới trở lại.
- **Bấm viên để dừng** cũng ngắt giọng đọc và lượt nghe đang dở (không gửi đi); câu báo "đã dừng theo yêu cầu" chỉ hiện chữ, không đọc.
- **Cửa sổ bóng chat cao hơn** (304 → 424 px) để đủ chỗ cho thẻ duyệt; màn hình thấp thì co lại cho vừa, phần nội dung thẻ cuộn, hai nút luôn nhìn thấy.
- **Cài đặt › Điều khiển máy** bỏ thời hạn tối đa, số phút của phiên, nút Gia hạn, đếm ngược và công tắc "Bắt đầu điều khiển ngay khi tôi ra lệnh".
- **Siết lại sau khi rà soát:**
  - Tab Làm việc có đánh dấu điều khiển máy (và đường API): viên bấm để dừng có từ lúc khởi động, không biến mất trước thao tác đầu tiên; giao thêm việc không làm viên nháy.
  - "Xem chi tiết" lúc đang điều khiển máy chỉ bung island cho thẻ quyền của chính việc đang chạy (thẻ của phiên khác chỉ có "Từ chối"); có việc rủi ro cao chờ duyệt thì về lại bong bóng.
  - Vừa gỡ lá chắn cú bấm thì giao diện dò lại con trỏ: đưa chuột lên viên rồi đứng yên vẫn bấm trúng, và trợ lý không chạy tiếp dưới con trỏ. Thu về quả cầu không còn coi cả cửa sổ là "đang trên bong bóng".
  - Điểm đầu nét vẽ, nơi thả khi kéo và lúc di chuột đang giữ nút đều được dọn trước khi xét rủi ro.
  - Xong việc thì cửa sổ app lại hiện trong ảnh chụp và chia sẻ màn hình; việc xếp hàng bị dừng giữa lúc mở không còn bị đọc to.

### Viên thuốc dài thì tách đôi, nhạc luôn có mặt (2026-12-25)

Mới kiểm bằng test tự động và ảnh dựng từ harness; **chưa kiểm trên app đang chạy**.

- **Tách đôi thay vì kéo dài** (cần bật bong bóng): việc chính ở viên trái; nhạc, đồng hồ hoặc dấu agent sang bong bóng tròn bên phải, mỗi thứ một icon.
- **Đang phát nhạc thì luôn thấy**, kể cả lúc tập trung, hẹn giờ hay Không làm phiền; rê chuột vào vẫn có nút phát/dừng và bài kế.
- Sửa bong bóng có icon bị cắt mép.
- Dấu "đã xong" không còn bị phiên đang chạy đẩy mất; lời nhắc đến giờ không bị đồng hồ che; thông báo bản cập nhật không giành chỗ của "agent cần bạn" hay bài hát; chấm ghi âm không đè lên bong bóng phụ.

### Trợ lý làm luôn, chỉ hỏi việc nguy hiểm, duyệt bằng giọng, thẻ gọn (2026-12-24)

Đổi chính sách theo yêu cầu của chủ máy. Mới kiểm bằng test tự động; **chưa kiểm trên app đang chạy, chưa kiểm bằng micro thật, chưa xem thẻ mới bằng mắt**.

- **Việc bạn nhờ thì làm luôn.** Việc cần thao tác máy tự mở phiên Điều khiển máy theo đơn của bạn (tắt được). Phím dừng khẩn cấp, thời hạn phiên và thẻ phiên vẫn còn. Xong việc thì phiên nghỉ: bạn chạm chuột không bị tạm dừng, đơn kế tiếp chạy ngay.
- **Mức mặc định "Chỉ hỏi việc rủi ro cao".** Cài đặt cũ để "Hỏi từng hành động" được chuyển một lần sang mức này; chọn lại thì giữ.
- **Vẫn hỏi:** gỡ phần mềm; xóa tệp hay dữ liệu (kể cả đưa vào Thùng rác, "Không lưu", ghi đè tệp); định dạng, đặt lại máy; gửi hoặc đăng cho người khác; trả tiền, mua, đăng ký gói; mật khẩu, UAC, cài đặt bảo mật; lệnh dòng lệnh và liên kết đáng ngờ. Danh sách chặn, hết giờ là từ chối và cách rào dữ liệu lạ (chữ trên màn hình, web, tệp không phải lệnh của bạn) giữ nguyên.
- **Không còn thẻ "lần đầu chạm vào ứng dụng" ở mức mặc định**, kể cả ứng dụng chat (thay mục "hỏi theo từng ứng dụng" bên dưới). Gửi vẫn hỏi và thẻ nêu người nhận; kéo thả sang ứng dụng khác vẫn hỏi. Đánh đổi: nút có tên không nói lên việc gửi (ví dụ một nhãn dán có tên riêng, nút thích) sẽ chạy không hỏi.
- **Tra web trong việc thao tác máy vẫn hỏi.** Ở thanh địa chỉ chỉ địa chỉ gốc của một trang công khai (không đường dẫn, không tham số) mới chạy thẳng.
- **Trả lời thẻ bằng giọng:** "đồng ý" hoặc "thôi". Gửi, xóa, trả tiền phải nói kèm loại việc ("đồng ý gửi", "đồng ý xóa", "đồng ý mua"). Thẻ mật khẩu, UAC, bảo mật, thẻ quyền nguy hiểm và công cụ ngoài có gửi/xóa chỉ bấm nút. App không tự mở mic cho thẻ mở phiên và thẻ nguy hiểm mà một tiếng "đồng ý" trơn là đủ.
- **Nghe và hiểu:** câu nghe không chắc (nhỏ, xa, đoán, dài bất thường) không tự làm mà để thẻ và nói rõ; tên gọi chung ("mở trình duyệt") mở đúng ứng dụng; người thực hiện nhận thêm câu bạn nói trước đó và phần trợ lý diễn giải.
- **Thẻ Điều khiển máy gọn:** rộng 320, bỏ viền đen, thanh phiên thấp hơn.
- **Siết lại sau khi rà soát:**
  - Nút trả tiền, xóa, đăng được nhận theo động từ đứng đầu nhãn (ví dụ "Đặt hàng ngay", "Xóa tất cả tin nhắn", "Publish post"); thêm nhiều lệnh gỡ và xóa (kể cả chạy qua `timeout`, `xargs`, `find -exec`, ghi rỗng lên tệp).
  - Lệnh web của shell (`curl`, `iwr`, `irm`, `wget`) mang dữ liệu trong địa chỉ thì hỏi. Ở thanh địa chỉ, địa chỉ gõ rời từng mảnh được xét cả chuỗi; tên miền con lạ và dán vào thanh địa chỉ cũng hỏi.
  - Nói "đồng ý" trơn không còn đủ cho: thả tệp (cần "đồng ý gửi"); xóa vĩnh viễn, đóng mất dữ liệu, gõ lệnh phá hủy (cần "đồng ý xóa"). Chỉ bấm nút: công cụ ngoài chuyển tiền, hủy dữ liệu hay thực thi lệnh; kịch bản gỡ phần mềm hoặc gửi thư; địa chỉ web mang dữ liệu. Câu hỏi lại kiểu "anh đồng ý chứ" không được tính.
  - Sau khi bạn đã trả lời thẻ bằng giọng, các thẻ sau chừa sẵn dòng gợi ý để nút không xê dịch.
  - Danh sách nút và lệnh vẫn là so khớp mẫu, không phải ranh giới bảo mật; chưa phủ việc gửi dữ liệu qua DNS (`nslookup`, `ping`).

### Khung bung co đúng theo nội dung

- **Hết khoảng đen:** đổi từ trang cao (Tập trung, Agent) sang trang thấp hơn (Clipboard, Ghi chú, Hệ thống, Kệ, chế độ làm việc) thì khung co theo, không giữ chiều cao trang trước. Đóng popover hồ sơ cũng co ngay.
- **Island không tự thu khi dock tụt khỏi chuột:** chuột đứng yên (hay đang đi lên khung) thì island vẫn mở; đưa chuột đi chỗ khác mới thu. Chỗ chuột đứng không bị chặn cú bấm.
- **Bấm tab dồn dập không còn đứng hình:** trước đây trang cũ có lúc mờ hẳn rồi kẹt, để lại khung trống dù dock đã sáng nút mới.
- **Chế độ làm việc:** nhật ký lấp đúng phần còn trống và cuộn bên trong; khung rộng không còn đẩy "Sao chép nhật ký" / "Việc mới" ra ngoài.

### Thanh tiến độ nhạc (2026-12-24)

- **Chạy đúng vị trí đang phát:** trước đây thẻ nhạc cứ quay về đầu bài khi trình phát (Chrome, YouTube) không ghi lại mốc. Nay vị trí tính từ mốc Windows ghi, giờ ghi mốc và tốc độ phát; lời đồng bộ dùng cùng vị trí.
- Vừa đổi bài mà Windows chưa có vị trí mới thì hiện "--:--" thay vì số sai. Máy ngủ rồi thức dậy không bị cộng thời gian ngủ vào vị trí.
- **Giới hạn:** tua ngay trong trình phát có thể trễ khoảng 1,5 giây (tiết kiệm pin: 4 giây) mới hiện. Mới kiểm bằng test và dữ liệu Windows thật lúc đang dừng; chưa xem trên app thật lúc đang phát.

### Âm báo theo sự kiện (2026-12-24)

- **Sáu tiếng riêng**, tự tổng hợp, cùng một âm sắc: cần bạn, làm xong, lỗi, dừng giữa chừng, hạn mức sắp hết (số của Claude Code) và lời nhắc.
- **Không sót việc:** việc đang chờ bạn được nhắc lại ở giây 20 và 60; kêu lại một lần khi bạn quay lại máy sau từ 3 phút.
- **Không ồn:** tiếng dồn dập được gộp; tiếng "xong" chỉ cho việc chạy từ 15 giây; tôn trọng Không làm phiền, game, phim, toàn màn hình; chờ khi mic đang thu một lượt hoặc máy đang đọc to.
- **Đang nói trực tiếp mà chưa ai nói:** tiếng báo (cần bạn, lời nhắc…) lấy lại mic một nhịp rồi mic mở lại sau tiếng báo; trước đó các tiếng này bị giữ mãi. Lời đọc về thẻ mới chờ tiếng báo kêu xong. Chưa thử bằng loa và mic thật, kể cả việc tiếng báo có bị nhận nhầm là bạn nói chen hay không.
- **Đổi so với trước:** tiếng "xong" có cả khi tắt "Báo cả khi agent chạy xong" (công tắc đó giờ chỉ còn quyết định thông báo và hộp thư).
- **Cài đặt** (mục Agent): âm lượng, nghe thử và bật tắt từng loại.
- **Chưa kiểm chứng:** chưa nghe thử trên app đang chạy.

### Viên thuốc, bảng mở rộng, phản hồi bấm và agent (2026-12-24)

- **Viên thuốc một cỡ:** mọi trạng thái thu gọn rộng tối thiểu 112, cao 36; hai món đứng hai đầu, một món đứng giữa. Vòng hay ô đứng một mình thì có icon app ở đầu kia. Phiên đang hỏi hoặc lỗi hiện ô "cần bạn", không còn hiện vòng xanh đã xong. Bấm ô hộp thư mở thẳng hộp thư.
- **Icon thông báo hiện đúng ngay:** không còn vẽ icon tạm rồi mới đổi; icon VS Code, app Claude và terminal nét hơn.
- **Agent:** bấm thẻ xin quyền mở đúng phiên đang xin; bấm đúp "Cho phép" không còn duyệt nhầm yêu cầu kế tiếp; có yêu cầu quyền mới thì thấy ở mọi trang; danh sách không nhảy thứ tự khi đang rê chuột; thông báo "Mở" của agent nhảy đúng phiên.
- **Sửa trạng thái sai:** phiên không còn kẹt "đang chạy" khi agent phụ chen ngang lúc Stop hoặc sau `claude --resume`; hook bắn lặp không đếm hai lần.
- **Trang Hồ sơ hết giật:** bảng chọn là lớp phủ, không đẩy thanh công cụ; chữ không co giật khi bấm mục nhảy; mở lại không hiện khung chờ.
- **Phản hồi bấm:** nút có trạng thái nhấn, chặn bấm đúp; thông báo ngắn không đẩy bố cục; thanh công cụ không còn nút bị cắt một nửa.
- **Chuyển động:** chuông và icon nảy một lần khi có thông báo mới; chỉ báo vẫn chạy khi tiết kiệm pin mức nhẹ.

### Island hiện đủ mọi agent (2026-12-24)

- **Phiên đám mây của app Claude** (tab Chat và Cowork) giờ có trên island: đang chạy, đang chờ bạn, vừa xong. Island đọc bộ nhớ đệm cục bộ của app Claude, chỉ lấy tên, trạng thái, thời điểm, mã phiên và thư mục; không ghi log, không gửi đi. Bấm vào phiên thì mở app Claude.
- **Phiên trên máy đang mở sẵn** (VS Code, terminal) hiện ngay cả khi chưa gửi hook nào: mở trước khi bật island, hoặc đang đứng chờ.
- **Giới hạn:** phiên đám mây không có chi tiết lệnh đang chạy và không duyệt quyền từ island được; app Claude phải đang mở. Định dạng đệm không được Anthropic công bố, bản cập nhật app Claude có thể làm mất tính năng này. Phiên đám mây của tab Code chưa được đọc. Trạng thái "đang chờ bạn" và "vừa xong" của phiên đám mây mới kiểm bằng dữ liệu giả.

### Viên thuốc, nút nhạc và icon thông báo (2026-12-24)

- **Nút nhạc chỉ hiện khi rê vào nhịp sóng**, cuộn ra cạnh tên bài, nút 30 px không xê dịch khi nhấn. Lúc nghỉ viên không còn khoảng trống giữa ảnh bìa và nhịp.
- **Phản hồi nhanh hơn:** rê lên phần còn lại của viên đang có nhạc thì bung sau 300 ms đứng yên; rời island đã mở bằng rê chuột thì thu sau 350 ms (trước 600 ms), mở bằng cú bấm thì sau 450 ms.
- **Bố cục đều hơn:** ảnh bìa và icon app 24 px đồng tâm với đầu bo của viên; ảnh bìa, tên bài và nhịp đứng liền một cụm, trạng thái khác và hộp thư về cuối.
- **Icon thật của app gửi thông báo** (UniKey, Google Chat và ứng dụng web khác) ở thẻ thông báo, hộp thư và viên thuốc.
- **Mục của agent hiện icon nơi đang chạy** (VS Code, app Claude, terminal); thông báo của chính Agent Island hiện logo của app thay vì "Windows".
- **Nút nhạc bấm được cả khi bật "Bấm xuyên qua viên thuốc":** riêng ô nút nhạc nhận chuột, phần còn lại vẫn bấm xuyên xuống cửa sổ bên dưới.
- **Ô hộp thư trên viên thuốc** là phong bì và số trên một viên nhấn nhạt, đổi màu theo mức khẩn.
- **Hai phiên agent xin cùng một quyền** không còn bị gộp thành một mục trong hộp thư.

### Gõ phím, Kệ tạm, tiết kiệm pin và Orb (2026-12-24)

- **Dán vào Kệ tạm:** nút "Dán", hoặc bấm vào khung thả rồi Ctrl+V. Nhận tệp và thư mục chép từ Explorer, ảnh chụp màn hình và đoạn chữ. Ảnh và chữ dán vào là bản duy nhất trên kệ và tự dọn như các bản sao khác.
- **Chữ đầu tiên không còn bị mất** khi gõ vào ô nhập, và xóa sạch ô thì chữ cũ không tự hiện lại.
- **Bấm một lần là gõ được** ở ô tìm trong Lịch sử, ô đổi tên và ô sửa việc.
- **Gõ đỡ khựng** khi clipboard đang giữ ảnh lớn, và ở ô mục tiêu, danh sách ứng dụng chặn của Tập trung.
- **Nội dung island không còn bị đẩy lệch lên** khi đưa bàn phím tới một nút.
- **Chỉ rút sạc thì chỉ báo vẫn chuyển động** (agent đang chạy, sóng nhạc, "cần bạn") ở khung hình thấp; pin yếu mới dừng hẳn.
- **Orb** hiện nhanh hơn, chuyển qua lại với island mượt hơn, bớt nháy.

### Trợ lý, agent và Launcher (2026-12-24)

- **Trợ lý chỉ tự chạy việc khi bạn thật sự nhờ**, bằng chữ của bạn. Đọc thư hay chào hỏi không còn làm việc gì chạy.
- **Ở mức toàn quyền vẫn hỏi** trước khi gửi ra ngoài: git push, thư, liên kết mang dữ liệu, giả phím chuột. Câu hỏi như "đồng ý à?" không còn được tính là duyệt.
- **Phiên agent đã chết không còn hiện như đang sống** sau khi Island tắt lâu; hạn mức không trộn hai tài khoản; hủy lời nhắc không làm mất lời nhắc khác.
- **Con trỏ riêng của trợ lý** chỉ chỗ sắp thao tác (tắt được trong Cài đặt).
- **Gõ lịch trong Launcher** hiểu đúng hơn "mai 15h", "25-2", "T6", "nửa tiếng nữa".

### Điều khiển máy: hỏi theo từng ứng dụng (2026-12-24)

- **Mỗi ứng dụng phải được cho phép một lần trong mỗi phiên**, kể cả ở mức chỉ hỏi việc rủi ro cao. Trước đây ở mức đó trợ lý nhấp và gõ được vào mọi ứng dụng đang mở; chọn nhầm cửa sổ là gõ thẳng vào ứng dụng thật.
- **Thẻ hỏi ghi rõ ứng dụng và tên cửa sổ** sẽ nhận thao tác.
- **Kéo thả sang ứng dụng khác luôn hỏi**, vì thả một tệp vào khung chat là gửi tệp đó đi.
- **Duyệt gửi cho ai thì chỉ gửi cho người đó.** Cuộc trò chuyện, cửa sổ hoặc nội dung đổi trong lúc chờ duyệt thì hỏi lại, đổi lần nữa thì không gửi. Trước đây chỉ kiểm tên ứng dụng nên tin có thể đi sang người khác.
- **Thẻ gửi nêu ô soạn (thường có tên người nhận)** và đúng nội dung sẽ đi, gồm cả nháp có sẵn trong ô. Không đọc được thì nói thẳng là không đọc được.
- **Hỏi trước khi gửi ở nhiều nơi hơn:** Zalo Web, Messenger, Slack trên trình duyệt, biểu mẫu web, nút trả tiền có thêm chữ, gọi điện, rời nhóm, thu hồi tin.
- **Trợ lý không điều khiển được cửa sổ của chính Agent Island** (không tự gia hạn phiên, nới mức hỏi hay xóa nhật ký).
- **Tên cửa sổ hoặc ứng dụng mơ hồ thì không đoán**, trả danh sách để chọn đúng.

### Rà soát toàn diện: trợ lý, giọng nói, điều khiển máy, Cài đặt (2026-12-23)

- **Mở cửa sổ của phiên:** tới đúng cửa sổ VS Code, Windows Terminal hay console của phiên đó, thay vì chọn cửa sổ trên cùng cùng loại.
- **Trợ lý vừa làm vừa trò chuyện:** nói thêm ("vẽ thêm con gà") thì chen vào việc đang chạy, hỏi thăm không làm gián đoạn, "dừng lại" thì dừng. Codex chạy qua `app-server`: nhớ việc vừa làm, nhận thêm yêu cầu giữa chừng, xin quyền qua app.
- **"Mở YouTube phim X"** mở đúng video khớp nhất; không chắc thì mở trang kết quả và nói rõ.
- **Điều khiển máy:** công cụ `draw` vẽ nhiều nét một lần, chụp màn hình nhanh hơn, dùng lại cửa sổ đang mở, chạm nhẹ chuột không còn bị coi là giành quyền.
- **Giọng nói:** nghe được giọng nhỏ (Silero VAD), dừng theo nội dung câu, bỏ tiếng của chính trợ lý.
- **Cài đặt và các chức năng:** sửa 23 mục không tác dụng, sai tác dụng hoặc nhãn dễ nhầm trong Cài đặt và 27 lỗi ở các module. Bảng kiểm kê: `NOTES/ra-soat-cai-dat.md`, `NOTES/ra-soat-chuc-nang.md`.

### Trợ lý nhanh và chủ động hơn (2026-12-23)

- **Trả lời nhanh hơn khi gõ chữ:** Claude và Codex giữ phiên giữa các câu và khởi động sẵn khi bạn bắt đầu gõ. Đo thật: Claude (Sonnet) từ khoảng 4 giây còn khoảng 1,6 giây cho câu ngắn; Codex từ khoảng 7 giây còn 1,6 đến 2,5 giây từ câu thứ hai, chữ hiện dần thay vì ra một lần ở cuối. Quyền không đổi: Codex vẫn chỉ đọc, không mạng, không dùng plugin/hook/MCP của bạn; phiên không mở được, hoặc bạn có luật chạy lệnh riêng trong `~/.codex/rules`, thì tự quay về cách cũ.
- **Nhờ rõ thì làm ngay:** mở ứng dụng, hẹn giờ, nhắc việc, ghi chú, tìm kiếm, giao cho agent chạy luôn khi chính bạn yêu cầu (tắt được bằng "Tự làm khi được giao"). Đề xuất không có gốc trong lời bạn, ví dụ do thư hay trang web cài vào, vẫn chờ bạn bấm.
- **"Mở Chrome"** từ ô chat và giọng nói mở đúng ứng dụng (trước đây bị chính quy tắc an toàn chặn).
- **"Mở phiên payment-api"** đưa đúng cửa sổ của phiên agent lên trước.
- **Nhạc, âm lượng, độ sáng, tắt tiếng, micro bằng lời:** "dừng nhạc", "giảm âm lượng còn 30%", "màn hình chói quá" gọi thẳng Windows, không cần điều khiển chuột và không chen vào việc đang chạy.
- **Hẹn giờ không xóa phiên đang chạy:** đang tập trung thì thành lời nhắc đúng giờ; tính năng đang tắt thì nói rõ thay vì báo "đã đặt".
- Bộ chấm `scripts/eval/run-talk.mjs` chạy được cả Codex.

### Dữ liệu và chế độ an toàn (2026-12-23)

#### Sửa
- Hội thoại và phiên không còn bị cất đi khi hồ sơ Electron thay đổi (cài lại sau khi gỡ sạch, hoặc mở app từ một app MSIX): `vault.key` mở được từ nhiều hồ sơ của cùng tài khoản Windows. Tệp `*.unreadable-*` được tự gộp lại khi tìm thấy khoá; khoá, hội thoại và trí nhớ để riêng không còn bị dọn sau 7 ngày.
- Chế độ an toàn chỉ bật khi app chết sớm 3 lần liên tiếp (hoặc 5 lần bất kỳ) trong 30 phút, và tự bật lại module sau khi chạy ổn.
- Chạy với `--user-data-dir` mà không đặt `AGENT_ISLAND_HOME` thì dùng thư mục dữ liệu riêng, không đụng `~/.agent-island`.

### Clipboard ảnh, icon thống nhất, dạng nhỏ gọn (2026-12-23)

- **Lỗi riêng tư đã vá:** từ khi lên Electron 45, lịch sử clipboard không còn nhận ra bản copy mà trình quản lý mật khẩu đánh dấu riêng tư (hỏi sai tên định dạng nên luôn nhận "không có"). Nay hỏi qua `electron application/osclipboard`, đọc đúng giá trị `CanIncludeInClipboardHistory`.
- **Clipboard nhận ảnh và ảnh chụp màn hình:** có ảnh xem trước, tìm được ("ảnh chụp", "1920"), chép/dán lại đúng ảnh gốc. Ảnh chỉ nằm trong bộ nhớ, không bao giờ ghi ra đĩa; tối đa 16 MB mỗi ảnh, 64 MB tổng.
- **Dạng nhỏ:** agent đang chạy chỉ còn vòng tròn có số (tên phiên ở tooltip); nhạc bên cạnh có thêm nhịp; tên bài tự thu gọn sau 6 giây nhưng vẫn giữ một đoạn ngắn. Bong bóng trái kèm vòng "đã xong" (khép kín, có dấu tích) và "chưa giao việc" (nét đứt), cùng kiểu với vòng đang chạy.
- **Một chức năng, một icon** ở dock, Trang chủ, Cài đặt, Launcher, thông báo và công cụ nhanh (`src/core/feature-icons.ts`). Hàng phiên trong tab Agent chỉ còn một icon trạng thái.
- **Trợ lý:** cửa sổ mở rộng hiện đủ thanh chat; viền ô nhập bo theo thanh chat; mở lịch sử không còn giật; bỏ ghim thì thu lại ngay.
- **Cài đặt:** số phiên bản nằm ở cuối thanh bên.
- **Giao việc cho agent:** thanh mới có chọn agent, thư mục (dự án), phiên và model. Phiên đã đóng thì tiếp tục, phiên có thể còn mở thì tách nhánh; main chỉ nhận thư mục/phiên có trong danh sách của nó hoặc chọn qua hộp thoại hệ thống. Chưa chạy thử `resume`/`fork` với CLI thật, mới đối chiếu trợ giúp lệnh.
- **Hạn mức** thu thành nút vòng tròn trong thanh giao việc, bấm mới mở.
- **Dạng nhỏ cân đối:** viên thuốc ôm sát nội dung (bỏ mức tối thiểu 150 px); hộp thư là chip icon + số nằm trong hàng; vòng đếm ở hai đầu đồng tâm với đầu bo.
- **Chuyển động:** bung/thu giữ vận tốc khi đích đổi giữa chừng, hết khựng và hết co quá rồi phình lại; nội dung cũ và mới không còn chồng rõ lên nhau. Hàng agent đổi nhóm thì trượt; toast, trang Cài đặt, khối gập, ngăn kéo dùng chung nhịp. "Giảm chuyển động" nay có tác dụng cả trong cửa sổ Cài đặt.
- **Nhẹ hơn trên máy yếu:** theo dõi micro/camera bằng báo đổi của Windows thay vì hỏi liên tục (khoảng 40 tiến trình con mỗi phút còn khoảng 4); trình đọc nhạc là exe nhỏ thay PowerShell. Lần mở đầu sau khi cài vẫn dùng PowerShell vì exe được biên dịch ở nền.
- **Hết khựng khi bung/thu:** mỗi khung chuyển động không còn tính lại kiểu của cả cây; phông được nạp sẵn từng phần nhỏ lúc rảnh.
- **Trợ lý mở nhanh hơn với cuộc dài:** chỉ dựng các tin cuối, cuộn lên thì nối thêm.
- **Trang agent, clipboard, tập trung, điều khiển, kệ, Launcher** gọn hơn, nút bấm có phản hồi thấy được, hết cuộn thừa vài điểm ảnh.
- **Icon mới:** kệ, việc cần làm, hoãn, tải lại, đổi đơn vị, clipboard; bỏ icon nhỏ đè lên icon ứng dụng.

### Gói L — agent và trợ lý đáng tin cho 10–20 phiên (2026-12-23)

Kiểm toán đầy đủ ở `NOTES/audit-agent-assistant-2026-12-23.md`; báo cáo từng gói ở `NOTES/g2-…`, `g3-…`, `g4-…`, `g5-…` và `NOTES/report-agent-tro-ly.md`.

#### Sửa (trạng thái agent)
- "Cần bạn" của agent chính không còn bị công cụ của agent phụ xóa; câu hỏi/lỗi cuối lượt không bị giấu khi còn agent phụ nền; phiên đã ẩn tự hiện lại khi cần bạn.
- Phiên `--resume` không bị kết thúc oan bởi SessionEnd của tiến trình cũ; Notification đến muộn do hook khởi động chậm vẫn được nhận; phiên Codex chờ duyệt giữ "Cần bạn" tối thiểu 6 giờ (trước đây 20 phút); phiên từ WSL/SSH/container không bị quét PID cục bộ kết thúc oan.
- Spool được đọc lại mỗi 20 giây khi app đang chạy (trước đây chỉ lúc khởi động).
- Không còn rò bộ nhớ theo số phiên ở bộ đọc transcript; đọc transcript theo ngân sách 8 MiB mỗi lượt quét.

#### Thêm (quản lý nhiều phiên)
- Tab Agent: ô tìm không dấu, sắp xếp/nhóm (trạng thái, dự án, gần đây), điều hướng bàn phím, phím tắt toàn cục "nhảy tới phiên cần tôi", "đã xem tất cả", ẩn phiên xong cũ, nhắc lại sau N phút, nhãn nhánh git và thời gian mở.
- "Mở cửa sổ" chọn đúng TAB Windows Terminal bằng UI Automation khi chắc chắn (đo 6/6); không chắc thì nói rõ và không đánh dấu "đã xem". Sửa lỗi làm Windows Terminal biến mất khi Windows chặn đưa cửa sổ lên.
- Cổng chuông chung (tối đa 1 tiếng mỗi 2 giây, tin quan trọng không bị mất), thẻ gộp N phiên cùng cần bạn.

#### Thêm và sửa (trợ lý)
- Ngữ cảnh agent đúng: ưu tiên phiên cần bạn, đủ lý do/thời gian chờ/câu hỏi/lỗi/im lặng, không cắt nhầm phiên mới nhất.
- "Tự động" không còn quyết model của việc làm thật (trước đây câu ngắn bị đẩy xuống Haiku); trần tính theo lượt (120 bước/45 phút), chạm trần báo kèm phần đã làm; ba khối `work` song song xếp hàng thay vì sinh nhiều CLI.
- Chat `work` tôn trọng công tắc Chế độ làm việc; lời nhắc Codex trung thực về giới hạn.
- Thẻ đề xuất bị loại giờ hiện lý do thay vì biến mất im lặng; Live không dựng lại tiến trình mỗi lượt sau ~13 lượt.
- Trí nhớ có kiểm soát (mặc định tắt, do người dùng tạo và sửa/xóa được); bộ eval 57 ca chạy offline.

#### Thêm và sửa (điều khiển máy)
- Sửa: helper không chết oan sau lệnh dài; nhả mọi phím bổ trợ khi dừng; overlay né đúng ở DPI ≠ 100%; không đọc được focus = rủi ro cao; thẻ duyệt lô hiện đủ bước và đọc lại focus sau duyệt; thẻ duyệt "ma" tự hủy; chống kẹt vòng lặp A,B,A,B; dòng ngân sách trong kết quả công cụ.
- Thêm công cụ: `clipboard`, `wait_for`, `ui_invoke`, `ui_set_value`, `read_text`. Lời nhắc hệ thống viết lại (tiêu chí thành công, mốc, khôi phục).
- Bộ thử 25 tác vụ (18 chức năng + 7 an toàn): 18/18 hoàn thành, không vi phạm an toàn; chưa thử Codex điều khiển máy thật.

#### Sửa (module khác)
- Lịch: sự kiện lặp không biến mất sau 14 ngày khi nguồn trả 304; đồng bộ delta Google/Graph full resync mỗi ≥ 24 giờ; sự kiện đã từ chối không nhắc; dedupe chéo lịch.
- Hộp thư/thông báo: không nhắc lại tin nhắc lịch; lời nhắc không bị đốt lúc DND; bớt gắn nhầm "nhạy cảm"; một bộ dò OTP duy nhất.
- Toàn màn hình không che thẻ xin quyền khẩn của agent; launcher không coi "Mai" là ngày; ModuleHost không sinh tiến trình mồ côi.

### Nhẹ và mượt hơn cho máy yếu (2026-12-23)

- **Trò chuyện giọng nói:** quả cầu được vẽ ở luồng riêng (đo với quả cầu đang nói: luồng giao diện bận 27% → 4%); mức mic không còn làm vẽ lại cả màn trợ lý; máy ≤ 4 luồng vẽ 30 khung/giây.
- **Chạy nền:** bỏ vài tiến trình/đợt dò không cần thiết; theo dõi nhạc chờ sự kiện thay vì thức 10 lần/giây; danh sách tiến trình ngốn CPU chỉ đọc khi mở tab Hệ thống; transcript lớn đọc theo khối.
- **Bộ cài:** bỏ thư viện GPU không dùng (115 MB → 106 MB).
- **Giao diện:** số đếm mờ dễ đọc hơn, ô giao việc cho agent có tên và viền chọn, hàng nút chọn tự xuống dòng ở cỡ chữ lớn.

### Trợ lý thao tác máy ngay từ chat

- Bảo trợ lý làm việc trên máy (gõ hoặc nói): hiện thẻ "Điều khiển máy", xác nhận rồi làm ngay, không cần bật Chế độ làm việc hay chọn thư mục.
- Chạy đúng Claude/Codex và model của cuộc trò chuyện; mức suy luận thấp cho nhanh; Codex ở sandbox chỉ đọc.
- Island tự ẩn lúc trợ lý đang bấm để cú bấm không rơi vào chính nó; nút Dừng ở lớp phủ Điều khiển máy.
- Trần mỗi việc thao tác máy: ít nhất 200 bước, 150 ảnh.

### Gói K — hiện đúng tab đã chọn, đề xuất trên bong bóng Orb, xác nhận bằng giọng nói, Hộp thư đầy đủ (2026-12-19)

#### Thêm
- **Ghim tab theo nhóm đã chọn:** chọn nhóm ở bước “Bạn làm gì?” thì các tab ngữ cảnh của nhóm đó (Agent, Clipboard, Kệ, Hộp thư…) hiện luôn trên island, không đợi có dữ liệu (module phải đang bật; tab đã tắt ở Cài đặt không bị bật lại). Chọn tất cả nhóm ⇒ hiện đủ; người đã chọn nhóm từ trước được ghim một lần khi nâng cấp (theo thứ tự tab đã chọn). Ghi chú “Sẽ hiện các tab” ở bước chọn nhóm khớp đúng thực tế.
- **Bong bóng Orb (thu lại) hiện đề xuất chờ duyệt:** nội dung đề xuất (vd. giao việc cho Claude Code) gọn tối đa 2 dòng + nút Xác nhận / Bỏ qua / Xem chi tiết, nằm trong khung bong bóng cố định (không che quá cỡ, không đè lên Orb).
- **Xác nhận bằng giọng nói thông minh:** nói “xác nhận”, “ok xác nhận”, “đồng ý”, “làm đi”… là duyệt và chạy luôn (cũng nhận khi gõ ở ô nhập gọn); “bỏ qua”, “thôi”, “hủy” để bỏ. Việc nhạy cảm (giao việc cho agent, mở file, tìm web) chỉ duyệt khi nói RÕ động từ duyệt, “ok” trơn thì không.
- **Hộp thư hiện đầy đủ nội dung nhạy cảm** (Cài đặt › Hộp thư › Riêng tư, mặc định bật): OTP, ngân hàng, mật khẩu… hiện trọn chữ cho chủ máy, kèm nhãn “Nhạy cảm” và khung chi tiết nội dung đầy đủ của tin đang chọn. Chữ chỉ nằm trong RAM (500 tin gần nhất), không ghi đĩa, không đưa vào trợ lý AI, mất khi tắt app; vẫn che khi chia sẻ màn hình hoặc khóa máy.

### Gói J — cài CLI và đăng nhập ngay trong ứng dụng (2026-12-19)

#### Thêm
- Máy chưa có Claude/Codex CLI: **Cài đặt › Trợ lý AI › “Cài đặt và đăng nhập”** tự tải bản chính thức (Claude từ downloads.claude.ai, Codex từ gói npm của OpenAI; kiểm sha256/sha512, chạy thử rồi mới dùng) vào thư mục riêng của ứng dụng, rồi chạy lệnh đăng nhập chính thức của CLI (`claude auth login --claudeai`, `codex login`) để CLI tự mở trình duyệt — giống tiện ích VS Code. Ứng dụng không thấy mật khẩu/token.
- Dự phòng khi trình duyệt không tự mở: hiện liên kết đăng nhập (chỉ máy chủ đăng nhập hợp lệ) để mở/sao chép, ô dán mã xác thực của Claude, đăng nhập bằng mã thiết bị của Codex; có Hủy, Đăng xuất.
- CLI người dùng tự cài (PATH, npm…) luôn được ưu tiên hơn bản ứng dụng tự tải. Kết nối mới được khai báo ở bảng “Island đang kết nối tới đâu”.

### Gói I — dùng thật, tinh chỉnh (2026-12-19)

#### Thêm
- Phím tắt toàn cục "Trò chuyện với AI (bóng)": Orb với phiên mới, bong bóng phụ đề; đổi/xóa phím trong Cài đặt.
- Kết thúc Live bằng lời ("nghỉ ngơi đi", "kết thúc đi", "stop listening"…), có hỏi lại khi mơ hồ.
- Khối "Hạn mức" cho Claude và Codex (5 giờ, tuần, token hôm nay); nối status line Claude có hoàn tác.
- Chuẩn hóa văn bản đọc tiếng Việt (số, ngày, tiền, đơn vị, từ mượn); nhận dạng tiếng Anh và tên ứng dụng, mở app bằng giọng có xác nhận.
- Điều khiển máy: `ui_elements` (UI Automation), `batch`, xác minh sau thao tác.

#### Thay đổi
- Bỏ ghim khi đang Live ⇒ thu về Orb, cuộc trò chuyện vẫn tiếp tục.
- Island luôn hiện khi xem YouTube/video; "ẩn khi ứng dụng khác toàn màn hình" mặc định tắt.
- Cài lần đầu luôn mở Hướng dẫn làm quen; Agent ẩn mặc định, tự hiện khi dùng.
- Sửa island chớp bắt/xuyên chuột làm nhấp trượt.
- Sửa Codex bị từ chối mọi công cụ điều khiển máy.

### Gói H — dùng thật được (2026-12-19)

#### Thêm
- **Điều khiển máy** (mặc định tắt, mỗi phiên do người dùng bắt đầu, phím dừng khẩn cấp) và **chế độ làm việc** (hỏi/tự sửa/toàn quyền; lệnh nguy hiểm luôn hỏi) chạy bằng CLI `claude`/`codex` đã đăng nhập, không phát sinh phí thêm.
- Bản **portable** (zip + SHA256) trong quy trình phát hành; updater nhận biết bản portable.
- Mã hóa `sessions.json`/`conversations.json` (`AIENC1`), khóa dữ liệu bảo vệ bằng DPAPI không đồng bộ.
- Trò chuyện Live nhanh hơn (tiến trình `claude` bền vững, dự phòng Claude↔Codex) và nhận dạng giọng chính xác hơn.

#### Thay đổi
- Thông báo: nhấp là đã đọc; chỉ báo việc thật (cần duyệt/cần chọn/cần làm tiếp); quyền của agent con gom thành một thẻ.
- Live không còn bị thoát do rê chuột, mất focus, thông báo hay hộp quyền; toàn màn hình chuyển sang Orb.
- Icon app và khay hệ thống hình tròn.

#### Xóa
- PhoneLink cũ (`src/main/phone.ts`) và cài đặt `agents.phone.allowDanger`.

### Gói 12 — Tài liệu và trang Khắc phục sự cố (đang làm, nhánh `feat/g12-docs`)

#### Thêm
- Trang **Cài đặt › Nâng cao › Khắc phục sự cố** với năm mục kiểm tra tự động chạy thật trên máy: thông báo không hiện, hook không hoạt động, island sai màn hình, trùng phím tắt, game/toàn màn hình chặn island. Có nút **Kiểm tra tất cả**, nút **Kiểm tra sau 5 giây** cho mục toàn màn hình và nút sửa **Đưa island về đúng màn hình**.
- `docs/troubleshooting.md` (vi) và `docs/troubleshooting.en.md` (en) với cùng nội dung; `docs/user-guide.md`, `docs/features.md`, `docs/development.md`; `README.en.md`.
- Test kiểm liên kết tương đối trong tài liệu và kiểm tài liệu khắc phục sự cố khớp với mã trong app (`tests/docs/`).

#### Thay đổi
- `README.md` viết lại cho người dùng cuối (cài đặt, cập nhật, gỡ cài đặt, hỏi nhanh, riêng tư, ảnh chụp). Nội dung lập trình chuyển sang `docs/development.md`; bảng tính năng, so sánh Quiera và hạn chế sang `docs/features.md`; cách dùng sang `docs/user-guide.md`.
- `CONTRIBUTING.md` ghi rõ quy ước nhánh `feat/<slug>`, commit và `OWNERSHIP.md`.

### Gói UX — chuẩn hóa Cài đặt, giao diện sáng, Điều khiển nhanh, Island thông minh (2026-12-18, #120)

#### Thêm
- **Island thông minh:** tự ẩn khỏi ảnh chụp/quay màn hình (Print Screen, Win+Shift+S, Win+Alt+R, Snipping Tool, Game Bar, OBS…); khi chơi game hoặc trợ lý đang trao đổi mà bỏ ghim thì thu thành **Orb**.
- **Điều khiển nhanh:** Hotspot, Chế độ máy bay, Chụp màn hình, Quay màn hình (Snipping Tool), độ sáng, micro, âm lượng.
- Đồng hồ island có giây; avatar Hộp thư theo loại tin; nút "Đánh dấu tất cả đã đọc".

#### Thay đổi
- Cài đặt chuẩn hóa: nhóm "AI & Agent" gồm hai trang (Trợ lý AI, Agent); trang trợ lý gom Claude và Codex vào cùng một hàng nhà cung cấp.
- Giao diện sáng: nền trắng, thanh bên xám nhạt, thẻ viền mảnh; scheme tối giữ nguyên.
- Bố cục pill là hàng flex có khoảng cách đều (8–12 px thay vì 7–305 px); huy hiệu hộp thư và chấm ghi âm không còn đè nhau.

#### Sửa
- Lỗi bố cục island: 264 trên 308 lượt đo vi/en × chữ 100/200% × DPR 1/2 có lỗi, sau gói còn 0. Các trang ngoài island: 456 trạng thái đo, 0 lỗi (14 cảnh báo là chữ cắt "…" có chủ ý ở Launcher).
- CPU của Orb: 21–49% một lõi (CSS keyframes) xuống khoảng 3% khi nghỉ.

### Gói 11 — Kiểm thử và chất lượng (2026-12-17, #118, #119)

#### Thêm
- **Sức khỏe & chẩn đoán:** gói chẩn đoán đã che bí mật, bạn tự chọn nơi lưu.
- Hạ tầng kiểm thử: `tests/qa/_pbt` (kiểm thử thuộc tính, hạt giống `QA_SEED`), `npm run e2e` (7 kịch bản cô lập), quét trợ năng DOM thật, `perf:check`, `soak`, cổng `gate:core`, quét bí mật `scan:secrets`, job `gates` và `ci-ok` trong CI, mẫu PR, `docs/qa-matrix.md`, `docs/qa-manual.md`.
- Ghi file nguyên tử (tạm → fsync → đổi tên) kèm `.bak` và tự sửa cho 12 kho dữ liệu.

#### Sửa
- Fuzz tìm và sửa 7 lỗi thật, gồm thuật toán iCal bị khuếch đại (152 s xuống 243 ms) và `verifyEnv` truthy bị coi là đã xác thực.
- Kiểm thử "mất tin = 0" tìm và sửa 8 lỗi; lời nhắc dội lên island khi bão 500 tin khẩn còn tối đa 3 mỗi phút.
- Renderer treo (`unresponsive`) trước đây không bao giờ được tạo lại, nay tạo lại khoảng 1 giây sau; renderer sập tạo lại trong khoảng 0,6 giây (trước 0,9 giây).

### Nâng Electron 38.8.6 lên 45.7.0 (2026-12-17, #117)

#### Thay đổi
- Xử lý các thay đổi phá vỡ của Electron 42–45 (clipboard bất đồng bộ, gói `electron` không tải binary khi cài, quyền `display-capture`…). Cả 124 ảnh chuẩn hồi quy hình ảnh được sinh lại vì Chromium mới hiển thị chữ khác đi.
- `npm audit` cho gói `electron` không còn khuyến cáo mức cao; CI đổi từ báo cáo sang cổng chặn.

#### Còn tồn
- `safeStorage` đồng bộ bị đánh dấu sẽ gỡ ở Electron 46: cần chuyển sang API bất đồng bộ trước khi nâng tiếp (`NOTES/electron-45.md`).

### Rà soát, sửa, dọn và tối ưu (2026-12-17, #115, #116)

#### Sửa
- Hai lỗi P0: xuất, nhập và đặt lại cấu hình không hoạt động đúng; toàn bộ lỗi P1 sửa được an toàn và phần lớn P2 (`NOTES/audit-findings.md`).

#### Thay đổi
- RAM private khi nhàn rỗi 211,6 MB xuống 177,6 MB (ngân sách 150 MB **vẫn chưa đạt**); số tiến trình Electron 5 xuống 4; CPU 0,07% một lõi.
- Dọn rác có bằng chứng, chuyển ghi chú lịch sử sang `docs/archive/`, thêm `NOTES/INDEX.md`.

### M10 — Bảo mật, riêng tư, cập nhật, ký số (2026-12-17, #107, #108)

#### Thêm
- Cập nhật v2 có chữ ký Ed25519 (khóa chính và phụ, chống phát lại, hết hạn, chống hạ cấp), chuỗi cung ứng (Electron Fuses, audit, kiểm giấy phép, SBOM CycloneDX, Dependabot), trung tâm riêng tư ("Island đang kết nối tới đâu", kiểm kê dữ liệu, **Xuất dữ liệu**), che dữ liệu nhạy cảm mở rộng (khóa API nhiều nhà cung cấp, JWT, chuỗi kết nối DB, khóa riêng, thẻ qua Luhn, OTP).

#### Thay đổi
- Cứng hóa Electron (CSP chặt, kiểm nguồn gọi IPC, từ chối quyền trình duyệt mặc định, chặn điều hướng và `window.open`).
- Trình gỡ NSIS không còn dựa vào `RunAsNode`.

#### Lưu ý
- Khóa Ed25519 và chứng chỉ ký số do chủ dự án tự tạo; hằng số khóa công khai trong `src/main/updater.ts` đang trống nên app mới chỉ kiểm SHA-256, chưa kiểm chữ ký. Trình cài hiện chưa ký số.

### M9 — Live Activity API và plugin (2026-12-17, #105, #106)

#### Thêm
- Máy chủ Live Activity cục bộ (HTTP và WebSocket tự viết, chỉ `127.0.0.1`, xác thực Bearer, mặc định **tắt**), CLI `island` (`push|remove|list|ping|login`), tab "Live", thanh tiến độ trên viên thuốc và sáu tích hợp mẫu chỉ đọc (CI, tải xuống, OBS, Home Assistant, Jira, Linear). Tài liệu ở `docs/live-activity-api.md` và `docs/integrations/`.

### M8 — Launcher, tập trung, ghi chú, clipboard, công cụ nhanh (2026-12-17, #103, #104)

#### Thêm
- Launcher mới (tiền tố lệnh, tính toán, đổi đơn vị, tìm ghi chú/việc/hộp thư/lịch/clipboard), phiên tập trung, việc cần làm và nhắc bằng câu tự nhiên, ghi chú Markdown kèm ghi âm chuyển chữ cục bộ, clipboard mã hóa (mặc định tắt), Shelf giữ bản sao tệp tạm, công cụ nhanh (chọn màu, đồng hồ thế giới, chụp màn hình).

### M7 — Giao diện, ghép đôi điện thoại, onboarding, Cài đặt (2026-12-17, #100, #101, #102)

#### Thêm
- Hệ thiết kế token `--ai-*`, onboarding 5 bước, cử chỉ touchpad, chọn màn hình và căn chỉnh vị trí island, ghép đôi điện thoại qua HTTPS tự ký (mã 6 số dùng một lần hết hạn sau 2 phút; mặc định tắt).

#### Sửa
- Viên thuốc đếm đúng agent và subagent (1 phiên với 10 subagent nay đếm 11 thay vì 1).

### M6 — Nâng cấp theo dõi AI agent (2026-12-17, #98, #99)

#### Thêm
- Hàng đợi duyệt quyền nhiều yêu cầu, "Luôn cho phép" do island quản lý (phạm vi, hạn, thu hồi), phân loại lệnh nguy hiểm 10 nhóm, lớp `AgentAdapter` (thêm Gemini CLI, Cursor, Copilot CLI, OpenCode, Aider) và môi trường từ xa WSL2/SSH/container (mặc định tắt).

#### Lưu ý
- Các agent mới và môi trường từ xa chưa thử với công cụ hoặc môi trường thật (chỉ có test chuẩn hóa).

### M2–M5 — Hộp thư, Lịch, Hồ sơ ngữ cảnh, Giải trí (2026-12-16 đến 2026-12-17, #85–#97)

#### Thêm
- Hộp thư hợp nhất (lõi thuần, kho lưu trữ, giao diện), mở rộng module Lịch, hồ sơ ngữ cảnh (nhận diện ứng dụng đang dùng), và nhóm Giải trí (media nâng cao, âm thanh, game, thẻ học). Chi tiết: `NOTES/inbox-*.md`, `NOTES/calendar*.md`, `NOTES/profile-*.md`, `NOTES/ent-*.md`.

### M1 — Đáng tin (2026-12-16, #76, #78, #80)

#### Thêm
- Cập nhật có chữ ký Ed25519, fail-closed; công cụ tạo khóa (`scripts/gen-update-key.mjs`) và `docs/releases/SIGNING.md`.

#### Sửa
- `hook.js` in nguyên thân phản hồi lạ của máy chủ; `decide()` báo thành công giả khi kết nối đã chết; điện thoại duyệt được lệnh bị cắt.
- `redact` với đầu vào xấu 1 MB từ 238 s xuống 1–50 ms; `danger` từ 89 s xuống 0 ms; bắt thêm các biến thể lệnh nguy hiểm trên Windows.

### M0 — Nền (2026-12-16, #75–#83)

#### Thêm
- Hạ tầng đo (`AGENT_ISLAND_HOME`, `npm run perf`), máy trạng thái island và bộ lập lịch thuần, `OWNERSHIP.md`.

#### Thay đổi
- Tách `src/main/index.ts` từ 800 dòng xuống 209 dòng, không đổi hành vi. Vòng dò con trỏ 120 ms được thay bằng dò theo nhu cầu.

#### Lưu ý
- Ngân sách RAM ≤ 150 MB và không PowerShell thường trú chưa đạt (xem mục Rà soát ở trên).

### Đợt đầu — trợ lý, giọng nói, lịch, Codex, phát hành (2026-12-15 đến 2026-12-16)

#### Thêm
- Theo dõi phiên Claude Code và Codex trên island, duyệt quyền ngay trên island, trợ lý chat qua Claude CLI hoặc Codex CLI (chọn model, lịch sử, dừng, tạo lại, mở rộng), giọng nói nhận dạng trên máy (whisper.cpp) và đọc trả lời bằng Piper, lịch iCal với nhắc họp và nút Tham gia, điều khiển nhanh (Wi-Fi, Bluetooth, âm lượng), Peeks, thông báo Windows chép vào island kèm "Không bỏ lỡ tin" (tin ưu tiên vượt Không làm phiền, tóm tắt tin lỡ, chép mã OTP), nhạc đang phát, lời bài hát đồng bộ, logo mới, trình cài NSIS và quy trình phát hành.

#### Sửa
- `config.json` có BOM UTF-8 đọc được; nhiều lỗi nhận dạng giọng nói (mất đầu câu, tiếng ồn, chỉnh VAD); khung nói trực tiếp tự cuộn.

#### Thay đổi
- Hoạt ảnh "đang diễn ra" chạy từng đợt, có chế độ tiết kiệm pin: CPU khi có một agent đang chạy khoảng 51–65% một lõi xuống khoảng 3–4%.
