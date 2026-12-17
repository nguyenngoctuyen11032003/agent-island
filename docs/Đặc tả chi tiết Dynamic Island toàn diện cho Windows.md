# Đặc tả chi tiết: Dynamic Island toàn diện cho Windows

Dec 17, 2026 · @Tuyen Nguyen

## 1. Tầm nhìn và nguyên tắc thiết kế

Dynamic Island cho Windows là một lớp “hoạt động trực tiếp” (live activity) cố định ở mép trên màn hình. Nó gom mọi thứ đang diễn ra (nhạc, cuộc họp, tin nhắn, tải xuống, game) vào một chỗ nhỏ, và chỉ bung ra khi bạn cần hành động.

### Khoảng trống trên thị trường

Các ứng dụng hiện có (Notchify, Winisland, DynamicWin, Isle Notch) mạnh ở điều khiển nhạc, xem trước thông báo, clipboard và khay tệp. Chúng còn thiếu bốn thứ: bộ điều phối ưu tiên giữa nhiều hoạt động, nhận biết ngữ cảnh (họp, phim, game), hành động trả lời ngay trên đảo, và việc chừa chỗ cho cửa sổ khác thay vì che lên chúng. Nguồn ở cuối tài liệu.

### Nguyên tắc thiết kế

1. **Mặc định gần như vô hình.** Khi không có gì quan trọng, đảo chỉ là một viên thuốc nhỏ hoặc biến mất. Một công cụ gây phiền sẽ bị gỡ trong ngày đầu.
2. **Mỗi hoạt động có một hành động chính.** Cuộc họp có “Tham gia”, tin nhắn có “Trả lời”, tải xuống có “Mở thư mục”. Người dùng xử lý xong mà không đổi cửa sổ.
3. **Không cướp quyền điều khiển.** Đảo không lấy focus bàn phím khi tự bung ra. Nó chỉ nhận focus khi người dùng chủ động bấm hoặc dùng phím tắt.
4. **Biết ngữ cảnh, biết im lặng.** Khi bạn đang trình chiếu, xem phim hay gõ liên tục, đảo giảm hoặc chặn các thông báo không khẩn.
5. **Nhẹ như một phần của hệ điều hành.** Mục tiêu: dưới 100 MB RAM, gần 0% CPU lúc nhàn rỗi, animation 60 fps.
6. **Riêng tư mặc định.** Dữ liệu tin nhắn xử lý trên máy. Mọi tính năng gửi dữ liệu ra ngoài đều tắt sẵn và cần người dùng bật.
7. **Mặc định tốt, tuỳ biến sâu.** Cài xong dùng được ngay, và ai muốn chỉnh thì chỉnh được từng module.

### Nhóm người dùng mục tiêu

| Nhóm | Nhu cầu chính | Chức năng cốt lõi |
| --- | --- | --- |
| Nhân viên văn phòng | Không lỡ họp, không bị ngắt quãng | Lịch và nút tham gia họp, trạng thái mic, trả lời nhanh, Focus timer |
| Lập trình viên, người làm sáng tạo | Giữ mạch làm việc, theo dõi tác vụ nền | Trạng thái build/CI, tải xuống, clipboard, file shelf |
| Game thủ | Thấy thông tin mà không rời game | HUD mini, Discord, nhiệt độ và FPS, tự ẩn khi cần |
| Sinh viên, người học | Quản lý thời gian học, chống xao nhãng | Pomodoro, đếm ngược deadline, nhạc nền, chặn thông báo |
| Người xem phim, nghe nhạc | Điều khiển mà không thoát khỏi nội dung | Media controls, lyrics, chế độ rạp |

## 2. Mô hình hiển thị và các trạng thái

Đảo có bốn kích thước và một trạng thái cảnh báo tạm thời, và nó ẩn hoàn toàn khi người dùng đang ở ứng dụng toàn màn hình.

*Diagram: Đảo có bốn trạng thái; sự kiện khẩn chỉ bung tạm thời (bốn trạng thái và một trạng thái cảnh báo)*

Sơ đồ đọc từ trái sang phải: càng sang phải đảo càng lớn và càng đòi hỏi sự chú ý. Các mũi tên quay về là cách đảo tự thu nhỏ.

### Quy tắc chuyển trạng thái

| Chuyển | Điều kiện | Chi tiết |
| --- | --- | --- |
| Idle sang Compact | Có hoạt động nền đang chạy (nhạc, timer, tải xuống, cuộc họp) | Animation 250 đến 400 ms |
| Compact sang Expanded | Chuột dừng trên đảo 150 ms, nhấp, chạm, hoặc phím tắt | Đảo ghim thì không tự thu |
| Expanded về Compact | Chuột rời 400 ms, Esc, hoặc nhấp ra ngoài | Trễ lâu hơn khi mở để chuột lướt qua không làm đảo nhấp nháy |
| Expanded sang Full | Nhấn giữ, kéo xuống, hoặc mở clipboard, lịch, file shelf | Full chỉ mở khi người dùng chủ động |
| Bất kỳ sang Alert | Sự kiện khẩn: cuộc gọi, báo thức, người VIP, từ khóa khẩn | Bung 3 đến 5 giây rồi về trạng thái trước. Cuộc gọi đến giữ đến khi xử lý |
| Bất kỳ sang Ẩn | Ứng dụng toàn màn hình, trình chiếu, phim, game | Vùng đảo click-through; chỉ hiện khi chuột chạm mép trên hoặc có sự kiện khẩn mà người dùng đã cho phép |

### Nhiều hoạt động cùng lúc

- Hai hoạt động (ví dụ nhạc và timer) chia hai bên ở Compact: một icon bên trái, một dữ liệu bên phải.
- Từ ba hoạt động trở lên, đảo hiện thêm các chấm nhỏ cạnh viên thuốc. Cuộn chuột hoặc vuốt để đổi hoạt động đang xem.
- Hoạt động nào đứng đầu do bộ điều phối ở mục 3 quyết định.

## 3. Bộ điều phối: island quyết định hiển thị gì, lúc nào

Khi nhiều việc cùng xảy ra (đang nghe nhạc, có tin nhắn, sắp họp, agent xin quyền), island chỉ có một ô nhỏ để hiển thị. Bộ điều phối (arbiter) là bộ não quyết định cái nào được hiện, cái nào xếp hàng, cái nào vào hộp thư. Đây là phần quyết định island “thông minh” hay “gây phiền”.

### 3.1 Dòng chảy xử lý

| Bước | Việc làm |
| --- | --- |
| 1. Thu | Mọi nguồn (thông báo Windows, email, lịch, media, agent, hệ thống) tạo sự kiện chuẩn hóa có định danh |
| 2. Ghi | Lưu vào hộp thư **trước khi** hiển thị, để ẩn đi cũng không mất |
| 3. Lọc và gộp | Bỏ trùng, gộp tin cùng cuộc trò chuyện, chống bão thông báo |
| 4. Chấm điểm | Tính mức ưu tiên theo người gửi, độ gấp, thời hạn, hồ sơ hiện tại |
| 5. Quyết định | Hiện ngay, xếp hàng, thành chip nhỏ, hoặc chỉ vào hộp thư |
| 6. Hiển thị | Chuyển trạng thái mượt, tự thu gọn khi hết việc |
| 7. Giải thích | Mọi quyết định có lý do, người dùng bấm “Vì sao?” để xem và sửa |

### 3.2 Năm mức ưu tiên

| Mức | Tên | Ví dụ | Cách hiển thị |
| --- | --- | --- | --- |
| 4 | Khẩn, cần hành động ngay | Cuộc gọi đến, báo thức, agent xin quyền, pin sắp cạn, họp bắt đầu trong 1 phút | Bung ra và giữ, có âm, vượt qua hầu hết hồ sơ |
| 3 | Quan trọng | Tin từ người VIP, họp trong 10 phút, mã xác thực | Bung ngắn và tự thu, xuống chip nếu đang trong hồ sơ yên lặng |
| 2 | Bình thường | Tin nhắn thường, email, nhắc nhở | Hiện dạng pill ngắn, vào hộp thư |
| 1 | Thấp | Bản tin, quảng cáo, nhóm chát đã tắt tiếng | Chỉ vào hộp thư, có số đếm |
| 0 | Nền | Nhạc đang phát, đồng hồ đếm, tiến trình tải | Hiện dạng pill khi không có gì cao hơn; nhiều hoạt động nền chia 2 bong bóng |

### 3.3 Yếu tố chấm điểm

- **Người gửi:** VIP, người hay nhắn, người lạ, bot. Người dùng tự đặt VIP; hệ thống có thể gợi ý dựa vào tần suất trả lời (có bật mới dùng).
- **Thời hạn:** sự kiện lịch càng gần càng cao; hạn chót từ việc cần làm.
- **Từ khoá và dấu hiệu khẩn:** “gấp”, “ngay”, @người dùng, trả lời tin của mình. Dùng luật rõ ràng trước, mô hình AI chỉ là lớp bổ trợ tùy chọn và có thể tắt.
- **Hồ sơ hiện tại** (mục 4 và mục 9.2): cùng một tin có thể được hiện khi đang làm việc nhưng chỉ vào hộp thư khi đang xem phim.
- **Ngữ cảnh:** đang ở đúng ứng dụng đó thì không báo lại tin của chính ứng dụng; đang nói chuyện với người đó thì hạ thấp.

### 3.4 Quy tắc xếp hàng và chen ngang

- Chỉ một hoạt động ở trạng thái mở rộng. Mức cao hơn chen ngang mức thấp; mức thấp thu về chip và quay lại khi mức cao hết.
- Cùng mức: cái đến trước được hiện; cái sau xếp hàng và hiện số “+2”. Không chen ngang lẫn nhau liên tục (mỗi việc hiện tối thiểu 2,5 giây trừ mức 4).
- Việc mức 4 không bị che khi đang xử lý; người dùng đang gõ vào island thì không bị chen ngang (trừ mức 4).
- Tin từ cùng một cuộc trò chuyện gộp lại thành một mục, không tạo 20 thông báo.
- Khi hết việc, island trở về hoạt động nền trước đó (không tự ẩn hẳn nếu còn nhạc đang phát).
- Tuyệt đối không vứt bỏ: mọi thứ bị ẩn đều có trong hộp thư và có thể truy vết.

## 4. Nhóm giải trí: nhạc, phim, tải xuống

Nhóm này giữ người dùng trong nội dung đang xem hoặc nghe: mọi điều khiển nằm trên đảo, và đảo tự biến mất khi không cần.

### 4.1 Nhạc và âm thanh

| Chức năng | Cách hoạt động | Chi tiết và giới hạn |
| --- | --- | --- |
| Nhận biết trình phát | Đọc phiên media qua Windows System Media Transport Controls (SMTC) | Hoạt động với Spotify, Apple Music, YouTube Music, trình duyệt, VLC, foobar. Ứng dụng không đăng ký SMTC thì không nhận được |
| Hiển thị compact | Ảnh bìa nhỏ bên trái, sóng âm bên phải | Sóng âm lấy từ WASAPI loopback. Chế độ tiết kiệm pin chuyển sang animation giả lập để giảm CPU |
| Hiển thị expanded | Ảnh bìa lớn, tên bài, nghệ sĩ, trước/phát/sau, thanh tua kéo thả, shuffle, lặp | Thanh tua chỉ hiện khi nguồn phát cung cấp thời lượng và vị trí |
| Màu thích ứng | Lấy màu chủ đạo từ ảnh bìa để tô viền, nút và nền | Có ngưỡng tương phản tối thiểu để chữ luôn đọc được |
| Lyrics đồng bộ | Hiển thị từng dòng theo thời gian bài hát | Dùng nguồn mở như LRCLIB hoặc file .lrc của người dùng, lưu cache cục bộ. Chỉ dùng nguồn được cấp phép |
| Nhiều phiên cùng lúc | Tự chọn phiên đang phát; vuốt ngang để đổi giữa Spotify và tab trình duyệt | Cho phép ghim một phiên ưu tiên |
| Âm lượng theo ứng dụng | Thanh trượt âm lượng riêng cho ứng dụng đang phát | Dùng Core Audio (IAudioSessionManager2) |
| Chọn thiết bị phát | Đổi nhanh giữa loa, tai nghe, Bluetooth | Liệt kê thiết bị qua MMDevice API; đổi thiết bị mặc định cần API không chính thức hoặc thư viện bên thứ ba |
| Yêu thích, thêm vào playlist | Nút tim trên đảo | SMTC không có nút này, nên cần tích hợp riêng (ví dụ Spotify Web API, đăng nhập OAuth) |
| Podcast, sách nói | Tốc độ phát, nhảy lùi 15 giây, nhảy tới 30 giây | Hiện khi nguồn được nhận biết là podcast |

### 4.2 Phim và video

| Chức năng | Cách hoạt động | Chi tiết và giới hạn |
| --- | --- | --- |
| Nhận biết đang xem phim | SMTC báo phiên video, cộng với kiểm tra cửa sổ foreground phủ kín màn hình | Nếu chỉ có một trong hai tín hiệu, đảo hỏi lần đầu rồi nhớ lựa chọn |
| Chế độ rạp | Tự ẩn đảo, bật Focus Assist, giảm thông báo và bật lại khi dừng phim | Danh sách ngoại lệ cho cuộc gọi và báo thức |
| Điều khiển khi hover | Đưa chuột lên mép trên để hiện thanh tiến độ, âm lượng, tạm dừng | Không chiếm chuột khi người dùng đang bấm nút của trình phát bên dưới |
| Giờ kết thúc dự kiến | Giờ hiện tại cộng thời lượng còn lại | Chỉ tính được khi nguồn cung cấp thời lượng |
| Hẹn giờ ngủ | “Tắt máy hoặc tạm dừng sau 30 phút” | Nhắc trước 60 giây và cho phép hủy bằng một lần bấm |
| Nhắc nghỉ mắt | Sau 20 phút nhìn màn hình, nhắc nhìn xa 20 giây | Không nhắc lúc đang phim ở chế độ rạp, trừ khi người dùng bật |

### 4.3 Tải xuống và đồng bộ

- **Cách theo dõi:** giám sát thư mục Downloads bằng `FileSystemWatcher`, nhận biết file tạm (`.crdownload`, `.part`, `.tmp`), đọc tiến độ từ kích thước file. Tốc độ và thời gian còn lại ước lượng từ mức tăng kích thước theo thời gian.
- **Tích hợp sâu (tùy chọn):** qBittorrent qua WebUI API, trình duyệt qua extension, và OneDrive hay Google Drive để thấy trạng thái đồng bộ.
- **Hiển thị:** vòng tiến độ ở compact; ở expanded có tên file, tốc độ, thời gian còn lại, nút “Mở”, “Hiện trong thư mục”, và kéo thả file ra cửa sổ khác.
- **Khi xong:** đảo bung ra vài giây, rồi xuống hàng đợi. Người dùng có thể bật quét bằng Microsoft Defender cho file vừa tải và xem kết quả ngay trên đảo.
- **Lỗi:** tải thất bại hiện dấu cảnh báo, với nút thử lại nếu công cụ tải hỗ trợ.

## 5. Nhóm công việc và quản lý thời gian

Nhóm này biến đảo thành bảng điều khiển của người đang làm việc: biết việc gì đang làm, bao lâu, và còn bao lâu nữa tới cuộc họp hoặc hạn chót.

### 5.1 Focus timer và Pomodoro

- **Kiểu phiên:** Pomodoro (mặc định 25/5), phiên sâu 50/10, đếm ngược tùy ý, và đồng hồ bấm giờ.
- **Compact:** vòng tiến độ nhỏ và số phút còn lại. **Expanded:** tạm dừng, bỏ qua nghỉ, thêm 5 phút, đổi tác vụ.
- **Tự động kèm theo:** khi bắt đầu phiên, bật Focus Assist, chặn thông báo không ưu tiên, có thể bật nhạc tập trung hoặc âm thanh nền (mưa, quán cà phê). Hết phiên thì tự khôi phục.
- **Thống kê:** số phiên mỗi ngày, tổng thời gian tập trung, chuỗi ngày liên tiếp. Dữ liệu lưu cục bộ.

### 5.2 Tác vụ hiện tại

- Người dùng gõ “đang làm gì”, đảo hiện tên tác vụ cùng thời gian đã dùng.
- Liên kết với danh sách việc: Microsoft To Do, Todoist, Notion, Jira, GitHub Issues. Hoàn thành tác vụ ngay trên đảo.
- Ghi nhanh: phím tắt toàn cục mở ô gõ ngay trên đảo để thêm ý tưởng hoặc việc mới mà không rời cửa sổ đang làm.

### 5.3 Lịch và cuộc họp

| Chức năng | Cách hoạt động | Chi tiết và giới hạn |
| --- | --- | --- |
| Đồng bộ lịch | Google Calendar, Outlook (Microsoft Graph), lịch CalDAV | Cần đăng nhập OAuth; token lưu trong Windows Credential Manager |
| Đếm ngược | Sự kiện sắp tới hiện ở compact trước 15 phút (tùy chỉnh được) | Nhiều lịch trùng giờ thì hiện cảnh báo xung đột |
| Nút tham gia họp | Tìm link Zoom, Meet, Teams trong sự kiện và mở bằng một lần bấm | Tự nhận dạng định dạng link của từng nền tảng |
| Chế độ họp | Khi ứng dụng họp chạy, hiện đồng hồ cuộc họp, trạng thái mic và camera, nút tắt tiếng | Nhận biết mic và camera đang dùng qua ConsentStore trong registry; tắt tiếng toàn hệ thống qua Core Audio |
| An toàn khi chia sẻ màn hình | Khi nhận biết đang chia sẻ, ẩn nội dung xem trước của thông báo và clipboard | Nhận biết bằng cửa sổ chia sẻ của ứng dụng họp; không hoàn hảo nên có nút ẩn thủ công |
| Ghi chú cuộc họp | Nút ghi âm hoặc ghi chú nhanh, gắn vào sự kiện lịch | Ghi âm phải có cảnh báo và đồng ý của những người tham gia theo luật địa phương |

### 5.4 Clipboard và file shelf

- **Lịch sử clipboard:** lưu văn bản, ảnh, đường dẫn, file. Có tìm kiếm, ghim mục hay dùng, xóa toàn bộ. Giới hạn số mục (mặc định 200) và tự xóa sau 7 ngày.
- **Bảo vệ:** không lưu nội dung từ trình quản lý mật khẩu (cờ `ExcludeClipboardContentFromMonitorProcessing`), và che chuỗi giống mật khẩu hoặc số thẻ.
- **File shelf:** kéo file vào đảo để tạm giữ, rồi kéo ra cửa sổ khác (email, chat, thư mục). Có AirDrop-để-chia-sẻ nội bộ qua Nearby Sharing là mục tiêu dài hạn.
- **Thao tác trên file:** xem trước nhanh, nén thành zip, đổi tên, sao chép đường dẫn.

### 5.5 Theo dõi thời gian và báo cáo

- Tự ghi ứng dụng và tiêu đề cửa sổ đang dùng (đọc foreground window), nhóm theo dự án do người dùng đặt quy tắc.
- Báo cáo cuối ngày: thời gian làm việc sâu, thời gian họp, thời gian xao nhãng (mạng xã hội, giải trí) theo danh sách người dùng định nghĩa.
- Dữ liệu chỉ ở máy; xuất CSV khi cần. Không dùng để giám sát người khác.

### 5.6 Nhắc việc thông minh

- Nhắc nước, đứng dậy, nghỉ mắt theo chu kỳ, và bỏ qua khi người dùng đang họp hoặc trình chiếu.
- Hẹn giờ theo lời nói tự nhiên: “nhắc tôi sau 20 phút gọi khách hàng”.
- Nhắc báo cáo, hạn nộp bài, ngày thanh toán, với mức khẩn tăng dần (đổi màu, rung nhẹ đảo).

## 6. Nhóm giao tiếp và thông báo

Đây là nhóm tạo khác biệt lớn nhất so với thông báo mặc định của Windows: đảo không chỉ hiển thị tin mà còn lọc, gom, và cho trả lời ngay.

### 6.1 Thu thập thông báo

| Nguồn | Cách lấy | Giới hạn |
| --- | --- | --- |
| Thông báo Windows (Zalo, Telegram, Messenger, Slack, Teams, email) | `UserNotificationListener` của WinRT, yêu cầu người dùng cấp quyền “truy cập thông báo” | Đọc được tiêu đề và nội dung ứng dụng đẩy lên toast. App không gửi toast thì không thấy |
| Email | IMAP/Graph/Gmail API, cần đăng nhập | Chỉ lấy tiêu đề và đoạn đầu, không tải toàn bộ thư |
| Chat trực tiếp | API chính thức của nền tảng (Slack, Discord, Telegram Bot) | Mỗi nền tảng có quy định riêng; không dùng cách tự đăng nhập bằng tài khoản người dùng khi nền tảng cấm |
| Điện thoại | Phone Link (Liên kết điện thoại) chuyển thông báo vào Windows, đảo đọc lại | Phụ thuộc cấu hình Phone Link của người dùng |

### 6.2 Hiển thị một thông báo

- **Compact:** ảnh đại diện bên trái và số tin chưa đọc bên phải; bung ra 3 đến 5 giây rồi thu lại.
- **Expanded:** tên người gửi, nội dung tối đa 3 dòng, giờ gửi, biểu tượng ứng dụng, và các hành động.
- **Hành động:** Trả lời, Đánh dấu đã đọc, Hoãn lại 15 phút, Tắt thông báo của cuộc trò chuyện này, Mở ứng dụng.
- **Trả lời nhanh:** ô gõ ngay trên đảo. Windows không có API công khai để trả lời toast của ứng dụng khác; `UserNotificationListener` chỉ đọc và xoá thông báo. Có ba cách: dùng API chính thức của nền tảng (Telegram Bot, Slack), dùng UI Automation để bấm ô trả lời của toast (dễ hỏng khi ứng dụng đổi giao diện), hoặc để nút Trả lời mở cửa sổ ứng dụng. Cần thử nghiệm riêng cho từng ứng dụng.
- **Nhiều tin liên tiếp:** gộp theo cuộc trò chuyện, hiện “3 tin mới từ An”.
- **Lịch sử:** trung tâm thông báo trên đảo giữ 24 giờ, nhóm theo ứng dụng, có tìm kiếm.

### 6.3 Lọc và ưu tiên

| Mức | Ví dụ | Đảo làm gì |
| --- | --- | --- |
| Khẩn | Cuộc gọi đến, người trong danh sách VIP, từ khóa người dùng đặt (“gấp”, “deadline”) | Bung ngay, có âm báo tùy chọn, vượt qua chế độ tập trung |
| Thường | Tin từ người quen, mention trong nhóm | Hiện compact vài giây, lưu vào lịch sử |
| Thấp | Thông báo nhóm ngày thường, quảng cáo, cập nhật ứng dụng | Không bung; gom lại đến khi người dùng nghỉ |
| Im lặng | Ứng dụng người dùng đã chặn | Chỉ đếm số trong lịch sử |

Các quy tắc có thể sửa bằng giao diện kéo thả. Ngoài ra có hai quy tắc tự động: người gửi nhắn lần thứ hai trong vòng 2 phút thì nâng lên mức cao hơn, và thông báo bị người dùng bỏ qua 5 lần liên tiếp thì đảo đề nghị tắt.

### 6.4 Cuộc gọi

- Cuộc gọi đến qua Phone Link, Teams, Zoom, Discord hiện ảnh người gọi, tên, nút Nhận, Từ chối, Nhắn tin từ chối.
- Trong cuộc gọi: đồng hồ, tắt tiếng, loa, kết thúc. Cuộc gọi luôn chiếm đảo ở mức ưu tiên cao nhất.

### 6.5 Trợ lý thông minh cho thông báo

- **Tóm tắt:** sau khi tập trung hoặc khi trở lại máy, đảo gộp tin đã bỏ lỡ thành 2 đến 3 dòng theo người và chủ đề.
- **Gợi ý trả lời:** ba câu trả lời ngắn do AI đề xuất, người dùng sửa hoặc bấm gửi.
- **Trích xuất việc cần làm:** từ tin nhắn “mai gửi báo cáo nhé” tạo sẵn nhắc việc và sự kiện lịch để người dùng xác nhận.
- **Quyền riêng tư:** mặc định dùng mô hình chạy trên máy. Dùng API đám mây chỉ khi người dùng bật, và có bộ lọc không gửi thông báo từ ứng dụng nhạy cảm (ngân hàng, OTP).

## 7. Nhóm chơi game

Trong game, đảo phải trở thành một HUD nhỏ gọn và an toàn: hiện đúng chỉ số cần biết, không chặn thao tác, không can thiệp vào tiến trình game.

### 7.1 Nhận biết game và chế độ hiển thị

- **Nhận biết:** kết hợp `SHQueryUserNotificationState` (báo cửa sổ Direct3D toàn màn hình), danh sách tiến trình game do người dùng chọn hoặc quét thư viện Steam, Epic, Xbox, và mức dùng GPU cao liên tục.
- **Profile theo từng game:** mỗi game lưu các chỉ số muốn hiện, vị trí, và mức thông báo cho phép.
- **Hai cách hiển thị:** với game chạy cửa sổ hoặc borderless, đảo nằm trên cùng như một HUD. Với game fullscreen độc quyền, đảo không vẽ được lên trên, nên chuyển sang báo bằng âm thanh, hiện trên màn hình phụ, hoặc hiện khi người dùng bấm phím tắt. Khả năng này khác nhau theo game và cần kiểm thử.
- **An toàn với anti-cheat:** đảo là một cửa sổ riêng. Không chèn DLL, không hook DirectX, không đọc bộ nhớ game, để không bị nhầm thành công cụ gian lận.

### 7.2 Chỉ số hiệu năng

| Chỉ số | Cách lấy | Ghi chú |
| --- | --- | --- |
| FPS và frame time | Sự kiện ETW của Windows (cùng cách PresentMon đọc) | Cần quyền quản trị để đăng ký ETW; làm rõ việc này lúc cài đặt |
| GPU: mức dùng, nhiệt độ, VRAM | NVML (NVIDIA), ADL (AMD), hoặc bộ đếm hiệu năng “GPU Engine” của Windows | Bộ đếm Windows không có nhiệt độ |
| CPU: mức dùng, xung nhịp | Bộ đếm hiệu năng Windows | Nhiệt độ CPU cần driver cảm biến như LibreHardwareMonitor (cần quyền quản trị) |
| RAM | Bộ đếm hiệu năng Windows |  |
| Ping | ICMP tới máy chủ người dùng chọn, hoặc đọc từ API của game nếu có | Không đảm bảo khớp ping trong game |
| Pin và công suất (máy xách tay, handheld) | Windows Power API; TDP tùy hãng | Chỉnh TDP chỉ làm được khi hãng máy có API |

Có cảnh báo khi nhiệt độ quá ngưỡng, FPS tụt liên tục, hoặc pin dưới 15%.

### 7.3 Giao tiếp trong game

- **Discord:** nhận biết ai đang nói, tắt mic, tắt loa, tin nhắn mới. Dùng Discord RPC/IPC cục bộ, cần đăng ký ứng dụng với Discord.
- **Bạn bè và thành tựu:** trạng thái online và lời mời từ Steam, Xbox qua API chính thức của họ, dùng khóa do người dùng cung cấp.
- **Thông báo trong game:** mặc định chỉ cho cuộc gọi và người trong danh sách ưu tiên; phần còn lại gom lại đến khi thoát game.

### 7.4 Tiện ích cho người chơi

- **Lưu clip:** nút gửi phím tắt tới công cụ ghi hình đang dùng (Xbox Game Bar, ShadowPlay, ReLive). Đảo không tự ghi hình.
- **Đồng hồ chơi game:** hiện thời gian đã chơi trong phiên, nhắc nghỉ sau mốc do người dùng đặt, nhắc uống nước.
- **Giới hạn thời gian:** phụ huynh hoặc chính người chơi đặt giới hạn mỗi ngày; đảo nhắc dần rồi báo khi hết giờ.
- **Điều khiển bằng tay cầm:** với handheld như ROG Ally hay Legion Go, dùng nút và cần gạt để mở đảo, chọn mục, chỉnh âm lượng và độ sáng.
- **Chế độ game tổng thể:** bật Game Mode của Windows, đề xuất danh sách ứng dụng nền có thể đóng (người dùng duyệt, đảo không tự đóng), và khôi phục khi thoát game.

## 8. Nhóm hệ thống và tiện ích

Nhóm này thay cho những biểu tượng nhỏ ở khay hệ thống: một thay đổi trạng thái thì đảo phản hồi bằng animation ngắn, rồi thu lại.

### 8.1 Trạng thái hệ thống

| Chức năng | Hiển thị khi nào | Hành động trên đảo |
| --- | --- | --- |
| Pin và sạc | Cắm sạc, rút sạc, pin 20% và 10%, sạc đầy | Bật chế độ tiết kiệm pin, chỉnh độ sáng |
| Âm lượng và độ sáng | Khi đổi bằng phím cứng hoặc phím tắt | Thanh trượt kéo được, phím tắt riêng cho từng ứng dụng |
| Wi-Fi, mạng | Mất kết nối, đổi mạng, VPN bật hay tắt | Chọn mạng khác, bật tắt VPN, chế độ máy bay |
| Bluetooth và USB | Tai nghe, chuột, phím, ổ USB kết nối hay rút | “Đã kết nối AirPods, pin 82%”, nút tháo ổ USB an toàn |
| Tài nguyên máy | RAM, CPU, ổ đĩa vượt ngưỡng | Xem tiến trình tốn nhất, đóng ứng dụng treo |
| Mic và camera | Khi ứng dụng bắt đầu dùng mic hoặc camera | Chấm đỏ hoặc xanh ở compact, cho biết ứng dụng nào đang dùng. Đây là phần bảo vệ riêng tư quan trọng |
| Cập nhật và khởi động lại | Windows Update chờ khởi động lại | Hoãn lại, khởi động lại ngay |

### 8.2 Nút nhanh và công cụ

- **Nút nhanh:** khóa máy, đổi giao diện sáng tối, chụp màn hình, ghi màn hình, không làm phiền (Do Not Disturb), tắt màn hình, ngủ, khởi động lại, tắt máy (có xác nhận).
- **Chụp và chú thích màn hình:** chụp vùng, cửa sổ hoặc toàn màn hình, vẽ sơ bản, copy hoặc kéo thả vào chat.
- **OCR nhanh:** chụp rồi trích chữ từ ảnh, dùng Windows OCR có sẵn.
- **Máy tính và đổi đơn vị:** gõ “15% của 2.400.000” hoặc “100 USD sang VND” ngay trên đảo.
- **Đồng hồ đa múi giờ:** tiện cho người làm việc với đội nhóm ở nước khác.
- **Thời tiết:** nhiệt độ, cảnh báo mưa theo vị trí (cần quyền định vị, hoặc người dùng nhập thành phố thủ công).
- **Quản lý cửa sổ:** sắp xếp cửa sổ theo mẫu, chuyển ứng dụng, đẩy cửa sổ sang màn hình khác.

### 8.3 Khởi động ứng dụng và tác vụ tự động

- **Quick launch:** một hàng biểu tượng ứng dụng, thư mục, trang web người dùng ghim.
- **Macro đơn giản:** “Chế độ họp” mở Teams, tắt nhạc, bật Do Not Disturb, đặt âm lượng 40%. “Về nhà” tắt các ứng dụng công việc.
- **Điều khiển nhà thông minh:** nút bật tắt đèn và điều hòa qua Home Assistant, Google Home hoặc Matter (tùy chọn).
- **Kích hoạt theo điều kiện:** cắm tai nghe thì mở nhạc, vào công ty (theo Wi-Fi) thì chuyển sang chế độ Làm việc.

## 9. Trí tuệ ngữ cảnh và AI

Đảo thông minh khi nó biết bạn đang làm gì và tự điều chỉnh theo, trong khi người dùng luôn nhìn thấy lý do và ghi đè được. Phần lớn được làm bằng luật rõ ràng; AI chỉ làm những việc luật không làm được.

### 9.1 Tín hiệu ngữ cảnh

| Tín hiệu | Cách đọc | Dùng để |
| --- | --- | --- |
| Ứng dụng đang focus | Foreground window (tên tiến trình) | Biết đang làm việc, họp hay chơi |
| Cửa sổ toàn màn hình | `SHQueryUserNotificationState` | Ẩn đảo, chuyển chế độ phim, game hoặc trình chiếu |
| Mic và camera đang dùng | ConsentStore trong registry | Nhận biết cuộc họp |
| Lịch | Google, Outlook | Biết sắp họp, đang họp |
| Giờ trong ngày, ngày trong tuần | Đồng hồ hệ thống | Phân biệt giờ làm, giờ nghỉ, ban đêm |
| Hoạt động bàn phím và chuột | Số lần gõ và thời gian không thao tác, chỉ đếm nhịp, không ghi nội dung gõ | Biết đang tập trung hay đã rời máy |
| Nguồn điện và pin | Windows Power API | Đổi sang đồ họa nhẹ, tắt hiệu ứng nặng khi pin yếu |
| Mạng Wi-Fi đang kết nối | SSID | Biết đang ở nhà hay công ty |
| Thiết bị kết nối | Tai nghe, màn hình ngoài, máy chiếu | Gợi ý chuyển chế độ, chế độ trình chiếu |

### 9.2 Các chế độ tự động

| Chế độ | Điều kiện | Hành vi của đảo |
| --- | --- | --- |
| Làm việc | Giờ hành chính, ứng dụng công việc đang focus | Hiện lịch, tác vụ, tin nhắn công việc; giảm tin giải trí |
| Họp | Mic hoặc camera đang dùng cùng ứng dụng họp, hoặc sự kiện lịch đang diễn ra | Hiện đồng hồ họp, mic, tắt tiếng; chặn thông báo riêng tư |
| Trình chiếu | Chế độ presentation của Windows, hoặc máy chiếu | Ẩn hoàn toàn, chỉ hiện đồng hồ đếm giờ cho người trình bày nếu được bật |
| Xem phim | Video toàn màn hình | Chế độ rạp |
| Chơi game | Game đã nhận biết | HUD, Discord, giảm thông báo |
| Tập trung sâu | Phiên Focus đang chạy | Chỉ hiện timer, chặn mọi thứ trừ VIP |
| Nghỉ ngơi | Ngoài giờ làm, không dùng ứng dụng công việc | Hiện nhạc, thời tiết, tin cá nhân |

Mỗi chế độ là một bộ luật IF-THEN mà người dùng mở ra sửa được. Có nút ghi đè thủ công ở ngay trên đảo, và dòng nhỏ “Vì sao tôi thấy điều này?” giải thích mỗi quyết định của đảo.

### 9.3 Học thói quen

- **Đếm hành vi:** chỉ đếm và thống kê cục bộ: nút nào hay bấm, thông báo nào hay bị bỏ qua, giờ nào hay mở nhạc.
- **Gợi ý thay vì tự đổi:** “Bạn đã bỏ qua 12 thông báo từ ứng dụng X. Tắt chuông?” Người dùng chấp nhận thì mới áp dụng.
- **Sắp xếp lại:** nút hay dùng lên đầu, module ít dùng gợi ý ẩn đi.
- **Xoá hoàn toàn:** một nút đặt lại dữ liệu học.

### 9.4 Tính năng AI

| Tính năng | Mô tả | Chạy ở đâu |
| --- | --- | --- |
| Phân loại thông báo | Gán mức khẩn cho tin theo người gửi, nội dung, lịch sử tương tác | Mô hình nhỏ chạy trên máy |
| Tóm tắt tin bỏ lỡ | Gộp nhiều tin thành vài dòng | Trên máy; đám mây nếu người dùng bật |
| Gợi ý trả lời | Ba câu trả lời ngắn theo giọng người dùng | Trên máy hoặc đám mây theo lựa chọn |
| Lệnh bằng ngôn ngữ tự nhiên | “Nhắc tôi 3 giờ chiều họp với khách”, “bật chế độ tập trung 50 phút” | Phân tích ý định trên máy cho lệnh đơn giản; đám mây cho lệnh phức tạp |
| Trích việc cần làm | Từ tin nhắn tạo sẵn nhắc việc hoặc sự kiện lịch | Chỉ đề xuất; người dùng xác nhận mới tạo |
| Dịch nhanh | Dịch tin nhắn nước ngoài ngay trên đảo | Trên máy nếu có mô hình, còn không dùng đám mây khi người dùng đồng ý |

**Quy tắc an toàn cho AI:** mọi hành động có tác dụng ra ngoài (gửi tin, tạo sự kiện, xóa, thanh toán) phải do người dùng bấm xác nhận. AI không tự gửi tin thay người dùng.

## 10. Cách tương tác: chuột, bàn phím, cảm ứng, giọng nói

Máy tính Windows dùng chuột và bàn phím là chính, nên đảo cần nhiều cách điều khiển hơn so với màn cảm ứng của iPhone. Mỗi thao tác phải có phản hồi ngay, và mọi thứ dùng chuột đều có cách làm bằng bàn phím.

### 10.1 Chuột và touchpad

| Thao tác | Kết quả |
| --- | --- |
| Đưa chuột vào viên thuốc (trễ 150 ms) | Chuyển từ compact sang expanded |
| Rời chuột (trễ 400 ms) | Thu lại. Trễ dài hơn để không nhấp nháy khi chuột lướt qua |
| Nhấp | Ghim đảo ở trạng thái mở rộng cho tới khi nhấp ra ngoài hoặc nhấn Esc |
| Nhấp đúp | Mở ứng dụng gốc của hoạt động (trình nhạc, cuộc họp, ứng dụng chat) |
| Nhấp chuột phải | Menu: ghim, tạm ẩn 1 giờ, cài đặt, thoát |
| Cuộn chuột trên đảo | Chuyển qua lại giữa các hoạt động đang chạy |
| Cuộn khi giữ Ctrl | Đổi âm lượng của hoạt động đang hiển thị |
| Nhấp chuột giữa | Đóng hoạt động đang hiển thị (ví dụ bỏ qua một thông báo) |
| Kéo thả file vào đảo | Mở file shelf và giữ file |
| Kéo file đi ngang qua mép trên | Đảo tự bung ra để sẵn sàng nhận file |
| Vuốt hai ngón ngang trên touchpad khi đảo đang mở | Đổi hoạt động |

### 10.2 Phím tắt toàn cục

Mọi phím tắt đổi được. Khi đăng ký phím (`RegisterHotKey`) thất bại vì trùng với ứng dụng khác, đảo báo rõ và gợi ý tổ hợp khác.

| Phím gợi ý | Chức năng |
| --- | --- |
| Ctrl+Alt+Space | Mở rộng hoặc thu đảo |
| Ctrl+Alt+Trái, Phải | Chuyển hoạt động |
| Ctrl+Alt+M | Tắt tiếng mic |
| Ctrl+Alt+N | Ghi nhanh |
| Ctrl+Alt+V | Mở lịch sử clipboard |
| Ctrl+Alt+F | Bắt đầu hoặc dừng phiên Focus |
| Ctrl+Alt+P | Phát, tạm dừng nhạc |
| Esc | Đóng đảo đang mở |

Khi đảo mở, Tab và phím mũi tên di chuyển giữa các nút, Enter kích hoạt. Đây cũng là nền tảng cho trợ năng.

### 10.3 Cảm ứng, bút và tay cầm

- **Màn cảm ứng:** chạm để mở, vuốt xuống để mở rộng, vuốt lên để thu, chạm giữ để mở menu. Vùng chạm tối thiểu 44 × 44 px.
- **Tay cầm (handheld):** nút Guide kết hợp nút phụ mở đảo, cần gạt chọn mục, A để xác nhận, B để đóng. Dùng `Windows.Gaming.Input`.

### 10.4 Giọng nói

- **Nhấn để nói (push-to-talk):** giữ một phím tắt để nói lệnh, thả ra thì thực hiện. Không luôn lắng nghe.
- **Nếu muốn đánh thức bằng từ khóa:** là tùy chọn tắt mặc định, nhận dạng chạy trên máy, có biểu tượng khi mic đang mở.
- **Ngôn ngữ:** tiếng Việt và tiếng Anh từ đầu, vì đây là thị trường chính.

### 10.5 Đa màn hình và vị trí

- Chọn đảo ở màn hình chính, màn hình đang dùng, hoặc mỗi màn một đảo.
- Vị trí: giữa mép trên (mặc định), lệch trái hay phải, hoặc kéo tới nơi khác. Người dùng có thể di chuyển đảo, điểm mà một số ứng dụng hiện nay chưa làm được.
- Khi đảo ở trạng thái ẩn, phần ngoài viên thuốc cho chuột xuyên qua (click-through) để không chặn thanh tiêu đề cửa sổ và các nút đóng, thu nhỏ ở mép trên.

## 11. Giao diện, animation và tuỳ biến

Giao diện cần đẹp nhưng trước hết phải đọc được trong một cái liếc mắt, mượt và không gây mệt mắt khi nhìn cả ngày.

### 11.1 Kiểu dáng và kích thước

- **Hai kiểu:** *Notch* (dính mép trên, góc trên phẳng, góc dưới bo tròn) và *Island* (viên thuốc nổi, cách mép trên 8 đến 12 px). Người dùng đổi qua lại được.
- **Kích thước gợi ý** (điều chỉnh sau khi thử với người dùng, nhân theo DPI):

| Trạng thái | Rộng × cao (px) | Góc bo | Nội dung |
| --- | --- | --- | --- |
| Idle | 96 × 24, hoặc ẩn | 12 | Chấm trạng thái, hoặc giờ |
| Compact | 200–320 × 36 | 18 | Icon trái, dữ liệu phải |
| Expanded | 420 × 140–200 | 28 | Điều khiển đầy đủ của một hoạt động |
| Full | 640 × 360 | 28 | Clipboard, lịch, file shelf, cài đặt nhanh |

- **Chủ đề:** tối (mặc định), sáng, theo hệ thống, hiệu ứng kính mờ (Mica hoặc Acrylic) tuỳ chọn. Màu nhấn lấy từ ảnh bìa nhạc hoặc màu hệ thống.
- **Chữ:** Segoe UI Variable; cỡ chữ tối thiểu 12 px, tương phản chữ nền từ 4,5:1 trở lên (chuẩn WCAG AA).

### 11.2 Animation

- **Chuyển trạng thái dạng lò xo (spring):** chiều rộng, chiều cao và độ bo góc đổi cùng lúc, kéo dài khoảng 250 đến 400 ms. Nội dung cũ mờ dần, nội dung mới hiện dần sau khoảng 80 ms.
- **Ngắt giữa chừng:** nếu người dùng rê chuột ra khi đang mở, animation đảo chiều mượt, không nhảy.
- **Hiệu năng:** vẽ trên GPU bằng DirectComposition hoặc Visual Layer, tránh vẽ lại toàn cửa sổ mỗi khung hình. Mục tiêu 60 fps, đồng bộ với tần số quét màn hình khi có thể.
- **Tôn trọng cài đặt giảm chuyển động:** khi Windows bật tắt hiệu ứng hoạt ảnh, đảo chuyển trạng thái bằng mờ dần đơn giản.
- **Âm thanh:** tiếng “ting” nhỏ cho sự kiện khẩn, tắt mặc định, chỉnh được cho từng loại.

### 11.3 Tuỳ biến

| Nhóm | Các lựa chọn |
| --- | --- |
| Giao diện | Kiểu Notch hay Island, chủ đề, màu nhấn, độ mờ, độ trong suốt, góc bo, cỡ chữ, bộ biểu tượng |
| Vị trí và kích thước | Màn hình nào, lệch trái hay phải, hệ số phóng to |
| Module | Bật hay tắt từng module, thứ tự, module nào hiện ở compact trái hay phải |
| Thông báo | Thời gian hiện, ứng dụng được phép, danh sách VIP, từ khóa khẩn, giờ yên lặng |
| Chế độ và luật | Sửa luật IF-THEN, ánh xạ ứng dụng vào chế độ |
| Phím tắt | Đổi từng phím, phát hiện xung đột |
| Âm thanh và chuyển động | Bật tắt, mức độ, giảm chuyển động |
| Dữ liệu | Xuất và nhập hồ sơ (JSON), đồng bộ đám mây tùy chọn, xóa toàn bộ |

### 11.4 Cài đặt lần đầu

1. Chọn một bộ mẫu: Tối giản, Công việc, Giải trí, Game.
2. Cấp quyền từng cái một, mỗi quyền kèm lý do ngắn (thông báo, lịch, định vị).
3. Kết nối tài khoản lịch, email, chat (có thể bỏ qua).
4. Xem thử với dữ liệu mẫu và chỉnh vị trí.
5. Chọn phím tắt và bật tự khởi động cùng Windows.

## 12. Kiến trúc kỹ thuật trên Windows

Mục tiêu của kiến trúc: mượt trên laptop, ít tốn pin, không phụ thuộc mẹo vặt dễ vỡ, và tách biệt rõ phần giao diện, phần lõi và phần nói chuyện với hệ điều hành.

### 12.1 Bốn lớp

| Lớp | Vai trò | Công nghệ gợi ý |
| --- | --- | --- |
| Giao diện (UI) | Vẽ island, chuyển động, nhận thao tác | Electron với React hoặc web nhẹ; hoặc WebView2 trong ứng dụng native nếu cần nhẹ hơn; cửa sổ trong suốt, luôn trên cùng, không cướp focus |
| Lõi (core) | Bộ điều phối, hồ sơ, quy tắc, hộp thư, lập lịch nhắc, máy trạng thái hiển thị | TypeScript thuần, dễ kiểm thử, không gọi trực tiếp API hệ điều hành |
| Adapter | Mỗi nguồn một mô-đun: thông báo Windows, Gmail, Lịch, Graph, media, game, agent | Mỗi adapter chuẩn hóa về sự kiện chung, tự báo sức khỏe, tự khởi động lại |
| Native helper | Nói chuyện với Windows bằng sự kiện thay vì hỏi liên tục | Tiến trình nhỏ viết bằng Rust (crate `windows`) hoặc C# Native AOT, giao tiếp qua named pipe JSON-RPC |

### 12.2 Native helper làm gì

| Nhiệm vụ | API Windows | Ghi chú |
| --- | --- | --- |
| Media đang phát | SMTC (`GlobalSystemMediaTransportControlsSessionManager`) | Sự kiện đổi bài, trạng thái, bìa |
| Thông báo của ứng dụng khác | `UserNotificationListener` | Có thể cần danh tính gói (MSIX thưa); chỉ đọc và xoá, không trả lời được |
| Trạng thái không làm phiền | `SHQueryUserNotificationState` | Nhận diện trình chiếu, toàn màn hình, game |
| Cửa sổ foreground và toàn màn hình | `SetWinEventHook` (`EVENT_SYSTEM_FOREGROUND`) | Thay cho vòng lặp hỏi mỗi 120 ms |
| Mic và camera đang dùng | Registry `ConsentStore` + `RegNotifyChangeKeyValue` | Biết ứng dụng nào đang dùng |
| Âm lượng và thiết bị âm thanh | `IAudioEndpointVolumeCallback`, `IMMNotificationClient`, `IAudioSessionManager2` | Cả âm lượng theo ứng dụng |
| Nguồn điện, pin | `PowerSettingRegisterNotification`, `GetSystemPowerStatus` | Pin, sạc, tiết kiệm pin |
| Màn hình | `WM_DISPLAYCHANGE`, `EnumDisplayMonitors`, `GetDpiForMonitor` | Cắm rút, đổi DPI |
| Phím tắt toàn cục | `RegisterHotKey` hoặc Raw Input | Ưu tiên `RegisterHotKey`, tránh hook bàn phím toàn cục khi không cần |
| Thanh đẩy cửa sổ (tùy chọn) | AppBar (`SHAppBarMessage`) | Để island chiếm chỗ thật, không che nội dung |
| Chuyển người dùng, khóa máy, ngủ | `WTSRegisterSessionNotification`, `powerMonitor` của Electron | Catch-up sau khi dậy |

Một tiến trình duy nhất, sự kiện đẩy lên khi có thay đổi. Không dùng các tiến trình PowerShell chạy thường trú.

### 12.3 Cửa sổ và hiệu năng hiển thị

- Cửa sổ không khung, trong suốt, `alwaysOnTop` mức cao, `focusable:false` để không cướp focus. Khi island ở dạng gọn thì thu nhỏ vùng cửa sổ (`win.setShape` hoặc đổi kích thước) để không chặn chuột ở vùng trong suốt.
- Đợi sự kiện thay vì hỏi: rê chuột dùng `setIgnoreMouseEvents(true, {forward:true})` kết hợp vùng nóng nhỏ thay cho vòng lặp theo dõi con trỏ.
- GPU: đo thật trên laptop rồi quyết định. Nếu GPU tắt gây tốn CPU, bật lại GPU và chỉ tắt trên máy có vấn đề tương thích (có chế độ tự phát hiện).
- Chuyển động chỉ `transform` và `opacity`; ngừng vẽ khi ẩn; giảm tần suất khi dùng pin hoặc tiết kiệm pin.
- Đa màn hình và DPI hỗn hợp: tính toán vị trí theo từng màn hình, cập nhật khi cắm rút.

### 12.4 Lưu trữ và đồng bộ

- SQLite cục bộ cho hộp thư, cấu hình, nhật ký; mã hoá trường nhạy cảm bằng khóa bảo vệ bởi `safeStorage` (DPAPI). Ghi trước khi hiển thị; đổi tên file tạm để ghi an toàn.
- Nguồn đám mây: OAuth loopback có PKCE; Gmail dùng `history`; Google Calendar dùng `syncToken`; Microsoft Graph dùng `delta`. Token lưu bằng `safeStorage`. Lưu ý ứng dụng Google ở chế độ thử nghiệm có refresh token hết hạn sau 7 ngày, nên cần client ID của chính người dùng hoặc xác minh ứng dụng.
- Telegram: nhận qua thông báo Windows là chính; TDLib là tùy chọn cho người dùng nâng cao (cần tự đăng ký `api_id`).
- Tiện ích trình duyệt (Manifest V3) cho Facebook, Instagram, Messenger, Zalo web và Google Chat: chỉ đọc số tin chưa đọc từ tiêu đề tab, không đọc nội dung trang, gửi về ứng dụng qua native messaging.

### 12.5 Quy tắc kỹ thuật không được vi phạm

- Không chèn DLL, không hook vào tiến trình khác, không đọc bộ nhớ ứng dụng hay game.
- Không cào web, không dùng API không công khai của mạng xã hội.
- Mọi tác vụ có tác dụng ra ngoài (gửi, trả lời, chấp nhận mời) cần người dùng xác nhận.
- Mọi adapter phải tự phục hồi và báo sức khỏe, không làm sập toàn ứng dụng.

## 13. Hệ thống plugin và tích hợp

Plugin biến đảo từ một ứng dụng thành một nền tảng. Bên thứ ba thêm “hoạt động trực tiếp” của họ (Jira, CI, giao hàng, nhà thông minh) mà không đụng đến mã lõi, và lõi vẫn giữ quyền ưu tiên và an toàn.

### 13.1 Ba cách tích hợp

| Cách | Dành cho | Cách hoạt động |
| --- | --- | --- |
| Widget web | Nhà phát triển web, người làm nội bộ | HTML, CSS, JS chạy trong WebView2 cách ly; giao tiếp với lõi qua một SDK TypeScript |
| Plugin native | Plugin cần truy cập hệ thống sâu | Chạy trong tiến trình riêng (C# hoặc Rust), nói chuyện với lõi qua named pipe |
| Đẩy từ bên ngoài | Script, CI, ứng dụng có sẵn | Lệnh CLI (`island push`), HTTP hay WebSocket trên localhost, hoặc URI scheme (`island://`) để tạo và cập nhật một activity |

### 13.2 Một activity gồm những gì

Mỗi activity khai báo bằng dữ liệu, không tự vẽ toàn bộ giao diện, để lõi làm animation và giữ giao diện đồng nhất.

```json
{
  "id": "ci-build-1234",
  "title": "Build web-app",
  "priority": "normal",
  "compact": { "icon": "build", "text": "72%" },
  "expanded": {
    "progress": 0.72,
    "lines": ["Test 118/164", "Còn khoảng 2 phút"],
    "actions": [{ "label": "Mở log", "url": "https://ci.example.com/1234" }]
  },
  "expiresIn": 900
}
```

- **Giới hạn:** mỗi activity có hạn sử dụng (`expiresIn`) để không treo mãi trên đảo khi plugin lỗi. Tần suất cập nhật tối đa vài lần mỗi giây; vượt quá thì lõi gộp lại.
- **Mức ưu tiên:** plugin chỉ đề nghị; bộ điều phối quyết định. Plugin không thể đẩy mãi lên mức khẩn để chiếm đảo, và người dùng có thể hạ mức hoặc chặn plugin.

### 13.3 Quyền và cách ly

- **Khai báo quyền trong manifest:** mạng, đọc thông báo, clipboard, thư mục, lịch. Người dùng duyệt từng quyền khi cài.
- **Cách ly tiến trình:** plugin lỗi hoặc treo không kéo đảo sập. Có giới hạn CPU và RAM cho từng plugin, và tự tắt plugin vượt mức.
- **Ký số:** plugin trong kho chính thức được ký và kiểm duyệt. Plugin cài thủ công hiện cảnh báo rõ.
- **Không đọc dữ liệu của plugin khác:** mỗi plugin có thư mục dữ liệu riêng.

### 13.4 Tích hợp nên có sẵn

| Nhóm | Ví dụ |
| --- | --- |
| Lập trình | GitHub Actions, GitLab CI, Docker, WSL, VS Code (build, test), Sentry |
| Quản lý việc | Jira, Linear, Notion, Todoist, Microsoft To Do |
| Giao tiếp | Slack, Discord, Telegram, Teams, Gmail, Outlook |
| Giải trí | Spotify, YouTube Music, Plex, Jellyfin, OBS (đang phát trực tiếp, đang ghi) |
| Nhà thông minh | Home Assistant, Google Home, Matter |
| Đời sống | Theo dõi bưu kiện, giao đồ ăn, chuyến bay, thời tiết, kết quả bóng đá |
| Mạng | VPN, tốc độ mạng, trạng thái router |

### 13.5 Kho plugin và công cụ cho nhà phát triển

- Danh mục plugin trong ứng dụng, có mô tả, quyền cần, đánh giá và số lượt cài.
- SDK TypeScript và C#, tài liệu, trình mô phỏng đảo để thử plugin không cần chạy ứng dụng thật.
- Chế độ nhà phát triển: tải lại nóng, xem log, kiểm tra quy tắc ưu tiên.

## 14. Riêng tư, bảo mật và quyền truy cập

Đảo đọc thông báo, clipboard, lịch và trạng thái mic, nên độ tin cậy là điều kiện sống còn. Nguyên tắc: xử lý trên máy, xin quyền từng phần, và cho người dùng thấy, kiểm soát và xoá được mọi thứ.

### 14.1 Dữ liệu nào ở đâu

| Dữ liệu | Lưu ở đâu | Ra ngoài máy khi nào |
| --- | --- | --- |
| Nội dung thông báo và tin nhắn | Chỉ trong bộ nhớ và lịch sử cục bộ (mã hóa), tự xóa sau 24 giờ | Chỉ khi người dùng bật tóm tắt bằng AI đám mây |
| Clipboard | Mã hóa trên đĩa, giới hạn số mục và thời gian | Không bao giờ tự gửi |
| Lịch, email | Token OAuth trong Windows Credential Manager | Chỉ gửi tới nhà cung cấp tài khoản đó |
| Thống kê thời gian dùng ứng dụng | SQLite cục bộ | Không ra ngoài |
| Dữ liệu dùng ẩn danh của chính đảo (lỗi, hiệu năng) | Chỉ khi người dùng đồng ý, tắt mặc định | Không chứa nội dung cá nhân |

### 14.2 Quyền truy cập

- **Xin quyền đúng lúc:** không xin hết khi cài. Quyền đọc thông báo chỉ xin khi người dùng bật module thông báo, kèm lý do.
- **Bảng quyền:** một trang liệt kê mỗi quyền đã cấp, mỗi module dùng quyền đó để làm gì, và nút thu hồi.
- **Quyền quản trị (admin):** chỉ yêu cầu cho phần thật sự cần (FPS qua ETW, nhiệt độ CPU). Phần này tách thành một dịch vụ phụ, người dùng không cài thì ứng dụng chính vẫn chạy bình thường.
- **Không dùng quyền để theo dõi người dùng:** không ghi nội dung phím gõ, không chụp màn hình nền.

### 14.3 Bảo vệ khi người dùng ở nơi công cộng

- **Che nội dung:** tùy chọn chỉ hiển thị tên ứng dụng, không hiện nội dung tin nhắn trên đảo (“Bạn có tin mới từ Zalo”).
- **Tự ẩn khi chia sẻ màn hình hoặc trình chiếu:** xem mục 9.2.
- **Danh sách ứng dụng nhạy cảm:** ngân hàng, OTP, trình quản lý mật khẩu luôn ở chế độ che nội dung, và không đưa vào AI đám mây.
- **Khóa theo thiết bị:** khi máy khóa, đảo ẩn nội dung nhạy cảm.

### 14.4 Bảo mật ứng dụng

- Ký số bản cài và bản cập nhật; kiểm tra tính toàn vẹn trước khi áp dụng.
- Cửa sổ đảo chạy ở mức quyền người dùng thường; dịch vụ admin chỉ nhận lệnh từ tiến trình đã ký.
- Cổng localhost cho plugin ngoài chỉ mở trên 127.0.0.1, có token, và tắt mặc định để tránh trang web lạ gửi lệnh.
- Tuân thủ quy định bảo vệ dữ liệu cá nhân ở từng thị trường (ví dụ GDPR ở EU, và luật bảo vệ dữ liệu cá nhân hiện hành của Việt Nam). Tôi chưa kiểm tra văn bản mới nhất, nên cần tư vấn pháp lý trước khi phát hành.
- Ghi âm cuộc họp hoặc cuộc gọi phải có thông báo và sự đồng ý của các bên theo luật địa phương.

## 15. Hiệu năng, độ ổn định, cập nhật

Đảo chạy suốt ngày, nên một điểm rò rỉ bộ nhớ hay vài phần trăm CPU lúc nhàn rỗi là đủ để người dùng gỡ ứng dụng. Các mức dưới đây là mục tiêu thiết kế, cần đo lại trên máy thật.

### 15.1 Mục tiêu hiệu năng

| Chỉ số | Mục tiêu |
| --- | --- |
| RAM khi nhàn rỗi (lõi + module mặc định) | Dưới 100 MB |
| CPU khi nhàn rỗi | Gần 0%, dưới 0,5% |
| CPU khi animation hoặc sóng âm | Dưới 5% một nhân |
| Thời gian khởi động | Dưới 2 giây tới khi hiện đảo |
| Thời gian xử lý mỗi khung animation | Dưới 16,6 ms (60 fps) |
| Độ trễ từ sự kiện (tin mới, đổi bài) tới khi hiển thị | Dưới 300 ms |
| Ảnh hưởng tới pin máy xách tay | Không đáng kể; không chặn máy ngủ |

Mốc tham chiếu: bản Windhawk “Dynamic Island for Windows” được TweakTown đo khoảng 62 MB bộ nhớ.

### 15.2 Cách đạt được

- **Hướng sự kiện, không hỏi liên tục:** SMTC, thông báo và ETW đều có sự kiện. Chỉ dùng polling khi không có cách khác, và thưa dần khi đảo ở trạng thái ẩn.
- **Tạm dừng khi không ai nhìn:** màn hình tắt, máy khóa, hoặc remote desktop thì dừng vẽ và giảm tần suất đọc dữ liệu.
- **Tải module theo nhu cầu:** module tắt thì không nạp. Chỉ dùng một tiến trình WebView2 dùng chung cho mọi widget web.
- **Chế độ tiết kiệm:** khi dùng pin hoặc Battery Saver, tắt sóng âm, giảm animation, kéo dài chu kỳ đọc dữ liệu.
- **Trong game:** giảm tần suất lấy chỉ số, không tải ảnh nặng, không chạy tóm tắt AI trên máy khi GPU đang bận.

### 15.3 Độ ổn định

- **Tách tiến trình:** lõi hiển thị, plugin và dịch vụ admin là ba vùng riêng. Một bên sập không kéo bên kia.
- **Watchdog:** tự khởi động lại lõi khi sập. Sau ba lần sập liên tiếp thì vào chế độ an toàn (tắt plugin) và báo người dùng.
- **Sự kiện hệ thống cần xử lý:** Explorer khởi động lại, đổi độ phân giải hay DPI, cắm hoặc rút màn hình, ngủ và thức dậy, chuyển phiên người dùng, bật HDR.
- **Cửa sổ không chiếm focus:** dùng cờ `WS_EX_NOACTIVATE` và `WS_EX_TOOLWINDOW` để đảo không hiện trong Alt+Tab và không lấy bàn phím khi tự bung.
- **Nhật ký và báo lỗi:** log xoay vòng cục bộ; gửi báo lỗi chỉ khi người dùng đồng ý và đã loại nội dung cá nhân.

### 15.4 Tương thích và phân phối

- **Hệ điều hành:** Windows 11 là mục tiêu chính, Windows 10 bản 1809 trở lên hỗ trợ ở mức cơ bản (Mica chỉ có trên Windows 11, dùng Acrylic thay thế). Chạy trên x64 và ARM64.
- **Kênh phân phối:** Microsoft Store, winget, trình cài MSIX hay MSI, và bản portable.
- **Cập nhật:** tự động ở nền, cập nhật chênh lệch (delta), triển khai từng đợt, có thể quay về bản trước. Kênh Stable và Beta.
- **Doanh nghiệp:** cài im lặng, cấu hình qua Group Policy (ADMX), khóa bớt module (ví dụ tắt AI đám mây).

### 15.5 Kiểm thử

- Bộ thử với từng ứng dụng chat, trình duyệt, trình nhạc để chắc thông báo và SMTC đọc đúng.
- Thử với ứng dụng toàn màn hình, game borderless, game có anti-cheat, nhiều màn hình, 4K ở tỉ lệ 150%, và chuyển đổi giữa các màn hình khác DPI.
- Thử tải dài: chạy 72 giờ, đo RAM và handle để tìm rò rỉ.

## 16. Trợ năng và đa ngôn ngữ

Đảo phải dùng được bằng bàn phím, bằng trình đọc màn hình, và với người nhìn kém hoặc nhạy chuyển động. Một đối tượng nhỏ biến mất giữa màn hình thì càng cần làm đúng chuẩn.

### 16.1 Trợ năng

| Yêu cầu | Cách thực hiện |
| --- | --- |
| Trình đọc màn hình (Narrator, NVDA, JAWS) | Dùng UI Automation, đặt tên và vai trò cho mọi nút; thông báo đảo dùng vùng live region để trình đọc đọc tự động |
| Điều khiển hoàn toàn bằng bàn phím | Mọi nút nhận Tab, Enter, Esc; vòng focus nhìn rõ |
| Tương phản cao | Chế độ tương phản cao theo Windows; chữ đạt WCAG AA trở lên |
| Giảm chuyển động | Tôn trọng cài đặt hiệu ứng hoạt ảnh của Windows (xem mục 11.2) |
| Chữ lớn | Theo cỡ chữ hệ thống và hệ số phóng to riêng |
| Thời gian hiển thị | Người dùng kéo dài thời gian thông báo hiện, hoặc giữ mở cho đến khi đóng |
| Không chỉ dùng màu | Trạng thái có thêm biểu tượng và chữ, không chỉ đổi màu (cho người mù màu) |
| Âm thanh thay thế | Có tùy chọn báo bằng âm cho người không nhìn được, và báo bằng hình cho người không nghe được |
| Người dùng một tay hoặc hạn chế vận động | Không đòi hỏi kéo thả chính xác; có cách thay thế cho mọi thao tác kéo |

### 16.2 Đa ngôn ngữ

- **Giao diện:** tiếng Việt và tiếng Anh từ bản đầu. Thêm dần tiếng Trung, Nhật, Hàn, Tây Ban Nha, Indonesia, Thái theo động lực người dùng. Chuỗi giao diện để trong file tài nguyên để cộng đồng dịch.
- **Chữ có dấu và chữ đối tượng:** kiểm tra hiển thị tiếng Việt có dấu trên nền ảnh bìa; phông chữ không cắt dấu. Hỗ trợ viết từ phải sang trái (Ả Rập, Do Thái) ở giai đoạn sau.
- **Định dạng ngày, giờ, số, tiền tệ:** theo cài đặt vùng của Windows.
- **Nhận dạng giọng nói và AI:** ưu tiên tiếng Việt và tiếng Anh; các ngôn ngữ khác ghi rõ mức hỗ trợ.
- **Tích hợp ứng dụng địa phương:** Zalo, MoMo, các ứng dụng phổ biến ở Việt Nam, được đưa vào danh sách thông báo mặc định.

## 17. Mô hình kinh doanh

Nhiều đối thủ hiện nay miễn phí và mã nguồn mở (như Winisland và các mod Windhawk), nên thu tiền phần cơ bản như nhạc và thông báo sẽ khó. Giá trị đáng trả tiền nằm ở phần mà họ chưa làm: bộ điều phối, ngữ cảnh, AI, công việc và quản trị doanh nghiệp. Mức giá cụ thể cần khảo sát thị trường trước khi quyết định.

### 17.1 Các hướng thu tiền

| Hướng | Nội dung | Ưu | Nhược |
| --- | --- | --- | --- |
| Freemium (khuyến nghị làm nền) | Bản miễn phí gồm nhạc, thông báo, timer, hệ thống. Bản Pro gồm AI, đồng bộ lịch, nhiều tài khoản, macro nâng cao, game HUD, đồng bộ cài đặt | Dễ làm quen, cạnh tranh được với bản miễn phí của đối thủ | Phải giữ bản miễn phí đủ tốt để người dùng ở lại |
| Mua một lần | Trả một lần cho bản Pro, cập nhật trong một năm | Người dùng cá nhân ác cảm với gói thuê bao | Doanh thu không đều, phải liên tục ra bản mới |
| Thuê bao | Gói theo năm cho tính năng AI và đồng bộ đám mây | Doanh thu đều, trả được chi phí máy chủ và AI | Người dùng chỉ chấp nhận nếu thấy giá trị rõ |
| Doanh nghiệp | Giấy phép theo ghế, quản lý chính sách tập trung (ADMX), SSO, nhật ký kiểm toán, hỗ trợ | Giá cao hơn, hợp đồng dài hạn | Chu kỳ bán dài, yêu cầu bảo mật và tuân thủ cao |
| Kho plugin | Chia sẻ doanh thu với nhà phát triển plugin trả phí | Mở rộng hệ sinh thái | Cần đủ người dùng trước |

### 17.2 Định vị khác biệt

- **Chức năng khó sao chép:** bộ điều phối ưu tiên, nhận biết ngữ cảnh, trả lời nhanh, chế độ họp an toàn.
- **Niềm tin:** xử lý trên máy, kiểm toán bảo mật độc lập, phần lõi hoặc phần xử lý thông báo mở mã nguồn để cộng đồng kiểm tra.
- **Thị trường địa phương:** tối ưu cho tiếng Việt, Zalo và thói quen dùng của người Việt, nơi các đối thủ quốc tế thường làm chưa tốt.

## 18. Lộ trình, bản tối thiểu khả dụng và chỉ số thành công

Nguyên tắc: ra bản nhỏ nhưng dùng được thật trước, mỗi bản chỉ thêm một nhóm giá trị, và không phụ thuộc dịch vụ trả phí để chạy được lõi. Tất cả phần lõi mục 1 đến 12 phải miễn phí cho người dùng.

### 18.1 Các giai đoạn

| Giai đoạn | Nội dung | Kết quả người dùng thấy |
| --- | --- | --- |
| **MVP (bản 0.x)** | Island mượt 4 trạng thái; media (SMTC) kèm bìa, điều khiển; đồng hồ, Pomodoro; đọc thông báo Windows vào hộp thư; nhắc lịch từ iCal; hồ sơ Họp và Xem phim cơ bản; không làm phiền khi toàn màn hình | “Cái này thay thanh thông báo của tôi và không làm tôi bị phiền” |
| **Bản 1.0** | Gmail, Google Calendar, Microsoft Graph; hồ sơ đầy đủ; Source Health; trợ lý tóm tắt cục bộ; game mode, Discord; onboarding theo nghề | “Tôi không sợ bỏ lỡ tin nữa” |
| **Bản 1.x** | Live Activity API và plugin; tích hợp CI, Home Assistant, OBS; tìm kiếm hộp thư; đa tài khoản; sao lưu cấu hình | “Công cụ của tôi nói chuyện được với island” |
| **Bản 2.0** | Duyệt quyền trên điện thoại an toàn; đồng bộ cấu hình; đa ngôn ngữ cộng đồng; hệ sinh thái plugin hoàn chỉnh | “Dùng cả ngày mà không phải bận tâm” |

### 18.2 Thứ tự ưu tiên trong mỗi giai đoạn

1. Nền ổn định: mượt, ít tốn pin, không cướp focus, chạy tốt trên Windows 10 và 11, máy yếu lẫn máy mạnh.
2. “Không bỏ lỡ”: hộp thư ghi trước khi hiển thị, Source Health, catch-up sau khi ngủ.
3. “Không làm phiền”: hồ sơ ngữ cảnh, bộ điều phối, giải thích quyết định.
4. Thông minh: tóm tắt, gợi ý, học độ ưu tiên, luôn có thể tắt và có lý do.
5. Mở rộng: API, plugin, tích hợp.

### 18.3 Chỉ số thành công

| Nhóm | Chỉ số | Mục tiêu |
| --- | --- | --- |
| Tin cậy | Tin bị mất trong thử nghiệm mô phỏng | 0 |
| Tin cậy | Thời gian phát hiện nguồn bị lỗi và báo cho người dùng | Dưới 5 phút |
| Hiệu năng | RAM lúc rảnh, CPU lúc rảnh, pin hao mỗi giờ | Dưới 150 MB, dưới 0,3%, dưới 1% |
| Hiệu năng | Khung hình khi chuyển trạng thái | 99% đúng hạn ở 60 Hz |
| Trải nghiệm | Thời gian từ lúc tải đến khi thấy thông báo đầu tiên | Dưới 3 phút |
| Trải nghiệm | Số lần bung người dùng bỏ qua rồi phải tắt nguồn | Giảm dần theo tháng |
| Chất lượng | Lỗi nghiêm trọng tồn đọng khi phát hành | 0 |
| Tương thích | Số phiên bản Windows, kiến trúc và dạng máy đã kiểm thử thật | Tăng theo từng bản, ghi trong ma trận QA |

Chỉ số đo cục bộ trên máy người dùng và không tự gửi đi đâu (không telemetry); người dùng chủ động xuất báo cáo khi muốn gửi.

## 19. Rủi ro và lỗi thường gặp

Các rủi ro dưới đây quyết định dự án sống hay chết: chỗ đứng trên màn hình, quyền đọc thông báo, anti-cheat, tài nguyên máy, thay đổi của Windows, pháp lý, và việc quá nhiều tính năng.

### 19.1 Rủi ro kỹ thuật và sản phẩm

| Rủi ro | Hậu quả | Cách giảm |
| --- | --- | --- |
| Windows không “ôm” quanh đảo như macOS | Đảo che nút hoặc thanh tiêu đề của cửa sổ toàn màn hình; phần mềm hiện có bị phàn nàn vì điều này | Dùng AppBar để chừa chỗ hoặc chế độ nổi tự ẩn; cho di chuyển đảo; click-through khi ẩn |
| Không trả lời được thông báo của ứng dụng khác | Tính năng “trả lời nhanh” không hoạt động với mọi ứng dụng | API chính thức từng nền tảng được ưu tiên; ghi rõ ứng dụng nào hỗ trợ; thử riêng từng ứng dụng |
| Anti-cheat và overlay trong game | Bị cấm tài khoản chơi game, hoặc đảo không vẽ được trên game fullscreen độc quyền | Không chèn DLL, không hook; chỉ dùng cửa sổ riêng; ghi danh sách game đã kiểm tra; có chế độ âm thanh thay thế |
| Quyền đọc thông báo bị xem là nhạy cảm | Người dùng không dám cấp quyền, hoặc khó qua được kiểm duyệt của Store | Xử lý cục bộ, giải thích rõ, bảng quyền, kiểm toán bảo mật độc lập |
| Phần mềm diệt virus nghi ngờ | Bị chặn hoặc xóa khi cài | Ký số, không dùng kỹ thuật hook, gửi mẫu cho các hãng AV trước mỗi bản phát hành |
| Tốn tài nguyên | Người dùng gỡ trong ngày đầu | Mục tiêu mục 15, đo liên tục, chế độ tiết kiệm |
| Windows cập nhật đổi hành vi API | Tính năng bỗng hỏng | Tầng trừu tượng tách ứng dụng khỏi API hệ thống; thử trên bản Windows Insider; có cách tắt từng module |
| Quá nhiều tính năng | Giao diện rối, người dùng mới bị ngợp | Bộ mẫu bật ít module; tính năng nâng cao ở trang cài đặt, không trên đảo |

### 19.2 Rủi ro pháp lý và thương hiệu

- **Tên gọi:** “Dynamic Island” là tên tính năng của Apple và có thể là nhãn hiệu đã đăng ký. Nên đặt tên sản phẩm riêng, và kiểm tra nhãn hiệu trước khi ra mắt. Dùng “Dynamic Island” chỉ để mô tả ý tưởng.
- **Đồ họa:** tự thiết kế biểu tượng và animation, không sao chép tài nguyên của Apple hay người khác.
- **Lyrics và ảnh bìa:** chỉ dùng nguồn được cho phép; ảnh bìa lấy từ SMTC của chính trình phát, không lưu viện.
- **Điều khoản API bên thứ ba:** Spotify, Discord, Google, Microsoft đều có điều khoản riêng; đọc kỹ trước khi tích hợp.
- **Dữ liệu cá nhân:** xem mục 14.4.

### 19.3 Lỗi thiết kế hay gặp

- Bắt chước iPhone quá sát. Windows dùng chuột và bàn phím, cần hover, cuộn, phím tắt và kéo thả.
- Hiện thông báo to và liên tục. Đảo phải biết im lặng.
- Đảo tự bung rồi che mất nút của cửa sổ đang dùng.
- Chiếm focus bàn phím lúc người dùng đang gõ.
- Nhồi mọi thứ vào một màn hình mở rộng, thay vì tách thành các hạng mục rõ ràng.
- Quyết định thay người dùng mà không giải thích lý do.
- Làm đẹp mà quên độ trễ và hiệu năng: một animation đẹp nhưng khựng sẽ bị bỏ.

## 20. Nguồn tham khảo

- [Electron: Windows 7, 8, 8.1 deprecation notice](https://www.electronjs.org/blog/windows-7-to-8-1-deprecation-notice)
- [SignPath Foundation: ký mã miễn phí cho mã nguồn mở](https://signpath.org/)
- [Windhawk (mô đun tùy biến Windows)](https://windhawk.net/)

Các ứng dụng đã có (Notchify, Winisland, DynamicWin, Isle Notch, WinIsland) được nêu ở mục 1 từ một lần tìm kiếm web đầu phiên làm việc; tính năng và giới hạn của từng ứng dụng cần kiểm tra lại trên trang chính thức của chúng trước khi quyết định.
