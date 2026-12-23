/**
 * Bảng câu nói/gõ thật → việc app phải làm. Dùng ở routing-table.test.ts.
 *  - Bốn nhóm đầu: mỗi dòng `câu|gõ chữ[|live=nói trực tiếp]`. Không ghi live thì hai đường phải như nhau.
 *  - "để mô hình hiểu": các câu ngăn bằng " / ", app KHÔNG được tự làm gì.
 * Kết quả: thứ:việc[:mức] (media, volume, brightness, sound, mic) | open:<ứng dụng> | web:<địa chỉ> | play:<từ khóa> | model;
 * riêng Live còn có end (kết thúc), ask-end (hỏi lại), ask-open:<ứng dụng> (hỏi "Mở … nhé?"), blocked:<ứng dụng dòng lệnh>.
 * Thêm câu mới khi gặp câu bị hiểu sai ngoài đời; nguyên tắc: thà để mô hình trả lời còn hơn tự làm sai việc.
 */
export const ROUTING: Record<string, string> = {
  "nhạc, âm lượng, độ sáng, micro": `
tăng âm lượng|volume:up
tăng âm lượng lên|volume:up
tang am luong len|volume:up
tăng volume lên|volume:up
tăng âm lượng lên 60 phần trăm|volume:set:60
tăng âm lượng lên sáu mươi phần trăm|volume:set:60
âm lượng năm mươi|volume:set:50
để âm lượng ba mươi phần trăm|volume:set:30
giảm âm lượng xuống hai mươi|volume:set:20
giam am luong|volume:down
giam am luong xuong 30|volume:set:30
âm lượng 100|volume:set:100
vặn nhỏ loa lại|volume:down
vặn nhỏ âm lượng xuống|volume:down
turn up the volume|volume:up
turn the volume down please|volume:down
set the volume to 40 percent|volume:set:40
set volume to forty|volume:set:40
volume to thirty percent|volume:set:30
volume fifty|volume:set:50
tắt tiếng|sound:mute
tắt tiếng đi|sound:mute
tắt tiếng máy tính|sound:mute
tat tieng|sound:mute
bật tiếng|sound:unmute
bật tiếng lên|sound:unmute
bat tieng len|sound:unmute
mở tiếng lại|sound:unmute
mute the computer|sound:mute
bật mic lên|mic:unmute
mute my mic|mic:mute
tắt nhạc|media:pause
tắt nhạc đi|media:pause
tat nhac|media:pause
tat nhac di|media:pause
dừng nhạc|media:pause
dừng nhạc lại|media:pause
tạm dừng nhạc|media:pause
ngừng phát nhạc|media:pause
tắt cái nhạc đi|media:pause
tắt nhạc giúp tôi với|media:pause
dừng video|media:pause
tạm dừng video này|media:pause
dừng phim lại|media:pause
phát tiếp nhạc|media:play
bật nhạc tiếp|media:play
phat tiep nhac|media:play
tiếp tục phát nhạc|media:play
chuyển bài|media:next
chuyen bai|media:next
qua bài|media:next
chuyển sang bài tiếp theo|media:next
bỏ qua bài này|media:next
qua bài khác|media:next
đổi bài khác|media:next
đổi bài|media:next
quay lại bài trước|media:prev
quay lai bai truoc|media:prev
pause the music|media:pause
stop the music please|media:pause
pause music|media:pause
resume the music|media:play
skip this song|media:next
next track|media:next
previous song|media:prev
tăng độ sáng|brightness:up
giảm độ sáng xuống 30%|brightness:set:30
giảm độ sáng xuống ba mươi phần trăm|brightness:set:30
giam do sang|brightness:down
độ sáng bảy mươi|brightness:set:70
độ sáng màn hình 50|brightness:set:50
set brightness to fifty percent|brightness:set:50
turn the brightness down|brightness:down
bật microphone|mic:unmute
mở mic|mic:unmute
mở loa|sound:unmute
tắt loa|sound:mute
loa to lên|volume:up
cho loa to lên|volume:up
cho loa nhỏ lại|volume:down
tăng loa|volume:up
giảm loa đi|volume:down
âm lượng 0|volume:set:0
hạ âm lượng xuống mức mười|volume:set:10
tăng âm lượng thêm mười|volume:up:10
tăng âm lượng mười phần trăm|volume:up:10
giảm âm lượng hai mươi lăm|volume:down:25
âm lượng hai lăm|volume:set:25
âm lượng bảy lăm phần trăm|volume:set:75
âm lượng một trăm|volume:set:100
âm lượng tám chục|volume:set:80
set the volume to twenty five|volume:set:25
set volume to one hundred|volume:set:100
turn the volume up by ten|volume:up:10
bạn ơi tắt nhạc giúp mình với nhé|media:pause
này tắt nhạc đi|media:pause
ê tắt tiếng đi|sound:mute
làm ơn tắt nhạc|media:pause
ok tắt nhạc|media:pause
tắt nhạc ngay|media:pause
tắt video này lại|media:pause
bật lại nhạc|media:play
bật lại nhạc đi|media:play
bật nhạc lại|media:play
phát lại bài này|media:play
phát tiếp|media:play
qua bài tiếp|media:next
next bài|media:next
sang bài khác|media:next
chuyển sang bài khác đi|media:next
chuyển qua bài khác|media:next
về bài trước đó|media:prev
giảm âm lượng xuống 0|volume:set:0
âm lượng xuống năm|volume:set:5
tăng âm lượng lên chín mươi lăm phần trăm|volume:set:95
đặt âm lượng ở mức bốn mươi|volume:set:40
âm lượng bốn chục|volume:set:40
âm lượng ba tư|volume:set:34
am luong 40|volume:set:40
am luong bon muoi|volume:set:40
tang am luong len bay muoi phan tram|volume:set:70
giam do sang xuong hai muoi|brightness:set:20
tang do sang|brightness:up
do sang nam muoi phan tram|brightness:set:50
giảm độ sáng mười|brightness:down:10
độ sáng một trăm phần trăm|brightness:set:100
màn hình sáng lên|brightness:up
màn hình tối lại|brightness:down
cho màn hình tối bớt|brightness:down
bat mic|mic:unmute
volume up|volume:up
volume down please|volume:down
volume at 30|volume:set:30
can you turn the volume up|volume:up
mute the sound|sound:mute
stop the video|media:pause`,
  "mở ứng dụng": `
mở chrome|open:Google Chrome
mo chrome|open:Google Chrome
mở crôm|open:Google Chrome
bật chrome lên|open:Google Chrome
mở notepad|open:Notepad
mở nốt pát|open:Notepad
mở zalo|open:Zalo
mo zalo|open:Zalo
mở da lô đi|open:Zalo
khởi động excel|open:Excel
mở word giúp mình|open:Word
mở máy tính|open:Calculator
mở vs code|open:Visual Studio Code
chạy docker|open:Docker Desktop
open notepad please|open:Notepad
launch chrome|open:Google Chrome
switch to excel|open:Excel
mở claude|open:Claude
mở camera|open:Camera
bật excel|open:Excel
mở maps|open:Maps
mo excel|open:Excel
mo zalo di|open:Zalo
mở zalo được không|open:Zalo
mở app zalo|open:Zalo
mở ứng dụng máy tính|open:Calculator
mở spotify|open:Spotify
bật spotify lên|open:Spotify
mở discord|open:Discord
mở powerpoint|open:PowerPoint
vào teams|open:Microsoft Teams
open excel for me|open:Excel
start excel|open:Excel
run zalo|open:Zalo`,
  "trang và video": `
mở youtube|web:https://www.youtube.com/
mo youtube|web:https://www.youtube.com/
vào facebook|web:https://www.facebook.com/
vào phây búc|web:https://www.facebook.com/
mở gmail|web:https://mail.google.com/
mở trang vnexpress.net|web:https://vnexpress.net/
mở vnexpress|web:https://vnexpress.net/
open youtube|web:https://www.youtube.com/
mở youtube bài lạc trôi|play:bài lạc trôi
mở youtube phim mắt biếc|play:phim mắt biếc
mở bài lạc trôi trên youtube|play:bài lạc trôi
mo bai lac troi tren youtube|play:bai lac troi
mở nhạc trịnh trên youtube|play:nhạc trịnh
play despacito on youtube|play:despacito
tìm bài lạc trôi trên youtube|play:bài lạc trôi
mở youtube lên|web:https://www.youtube.com/
watch youtube|web:https://www.youtube.com/
mở youtube giùm|web:https://www.youtube.com/
mở youtube đi bạn|web:https://www.youtube.com/
mở youtube xem|web:https://www.youtube.com/
mở youtube ra|web:https://www.youtube.com/
mở youtube cho mình với|web:https://www.youtube.com/
mở youtube giúp mình cái|web:https://www.youtube.com/
bật youtube mỹ tâm|play:mỹ tâm
nghe podcast vietcetera trên youtube|play:podcast vietcetera
mở nhạc bolero trên youtube|play:nhạc bolero
vào youtube xem highlight trận hôm qua|play:highlight trận hôm qua
mở youtube bài sao anh chưa về nhà|play:bài sao anh chưa về nhà
mở youtube bài có chắc yêu là đây|play:bài có chắc yêu là đây
mở tiktok|web:https://www.tiktok.com/
mở google|web:https://www.google.com/
mở bản đồ|web:https://www.google.com/maps
mở facebook lên|web:https://www.facebook.com/
mở github|web:https://github.com/
vào google|web:https://www.google.com/
vao facebook|web:https://www.facebook.com/
vào shopee|web:https://shopee.vn/
mở wikipedia|web:https://vi.wikipedia.org/
mở nhạc không lời trên youtube|play:nhạc không lời
mở video dạy nấu phở trên youtube|play:video dạy nấu phở
xem trận việt nam thái lan trên youtube|play:trận việt nam thái lan
mở youtube nghe bài nắng ấm xa dần|play:bài nắng ấm xa dần
youtube nhạc hay|play:nhạc hay
play jazz on youtube|play:jazz`,
  "Live khác gõ chữ": `
tắt micro|mic:mute|live=end
tắt mic đi|mic:mute|live=end
go to sleep|model|live=end
go to bed|model|live=end
kết thúc|model|live=ask-end
kết thúc đi|model|live=end
tạm biệt|model|live=end
tam biet|model|live=end
nghỉ thôi|model|live=end
cảm ơn tạm biệt nhé|model|live=end
kết thúc cuộc trò chuyện|model|live=end
dừng lại|model|live=ask-end
dừng|model|live=ask-end
đủ rồi|model|live=ask-end
goodbye|model|live=end
stop listening|model|live=end
stop|model|live=ask-end
that's all|model|live=end
đi ngủ thôi|model|live=end
hôm nay thế thôi|model|live=end
mở lại chrome|model|live=ask-open:Google Chrome
tắt đi|model|live=ask-end
tắt|model|live=ask-end
tắt mic giúp mình|mic:mute|live=end
tat mic|mic:mute|live=end
mở sờ pót ti phai|model|live=ask-open:Spotify
mở teams họp|model|live=ask-open:Microsoft Teams
mở powershell|model|live=blocked:Windows PowerShell
bye bye|model|live=end
ngủ ngon nhé|model|live=end
thôi nhé|model|live=end
thank you goodbye|model|live=end
cảm ơn bạn tạm biệt|model|live=end
cảm ơn em nghỉ đi|model|live=end`,
  "để mô hình hiểu": `
giảm âm lượng còn một nửa / mở âm lượng tối đa / cho âm lượng lên max / cho nhỏ tiếng lại / nhỏ tiếng lại / to lên chút nữa / nhạc to quá
nhạc to quá nhỏ xuống tí / turn it up / make it louder / đừng tăng âm lượng / đừng giảm âm lượng nữa / không cần tăng âm lượng đâu
tăng âm lượng thế nào / làm sao để tăng âm lượng / âm lượng đang bao nhiêu / âm lượng hiện tại là mấy / tăng âm lượng rồi mở nhạc
tăng âm lượng và giảm độ sáng / tăng âm lượng được không / âm lượng to quá / don't turn the volume up / why is the volume down / is the volume up
đừng tắt tiếng / tắt tiếng kiểu gì / tắt tiếng thông báo / tắt tiếng zalo / tắt tiếng trong 5 phút / unmute / bật tiếng việt / tắt mic trong zoom
đừng tắt mic / dung nhac lai / đừng tắt nhạc / đừng dừng nhạc / đừng tắt nhạc nhé / đừng có tắt nhạc / không tắt nhạc / chưa tắt nhạc vội
thôi không tắt nhạc nữa / thôi đừng tắt nhạc / khoan tắt nhạc / khoan đã đừng tắt nhạc / tắt nhạc thế nào / tắt nhạc kiểu gì / tắt nhạc như thế nào
làm sao tắt nhạc / làm thế nào để tắt nhạc / tắt nhạc bằng cách nào / tắt nhạc ở đâu / tắt nhạc chưa / tắt nhạc được không / bạn tắt nhạc à
ai tắt nhạc / sao lại tắt nhạc / sao bạn tắt nhạc của mình / tắt nhạc rồi tắt đèn / tắt nhạc rồi mở chrome / tắt nhạc và mở zalo
tắt nhạc trong 10 phút nữa / 10 phút nữa tắt nhạc / mười phút nữa thì tắt nhạc / tắt nhạc lúc 11 giờ / sau bài này thì tắt nhạc
hết bài này thì dừng nhạc / tắt nhạc nền trong video này / tắt nhạc chuông / tắt nhạc chờ / bật nhạc / mở nhạc / bật nhạc lên / mở nhạc trịnh
mở nhạc thư giãn / bài khác / bài tiếp / bài trước / đừng chuyển bài / chuyển bài viết sang tiếng anh / chuyển bài này sang tiếng anh
chuyển bài này thành pdf / mở bài tiếp theo trong giáo trình / play music / don't stop the music / how do i pause the music
stop the music in ten minutes / stop the music and open chrome / did you stop the music / màn hình tối quá / màn hình sáng quá / đừng giảm độ sáng
màn hình tối đi / màn hình tối đen rồi / tắt màn hình / brightness up / đừng mở chrome / không mở chrome / mở chrome thế nào / mở chrome chưa
mở chrome không được / mở chrome bị lỗi / sao mở chrome lâu thế / mở chrome rồi vào gmail / mở chrome và mở zalo / mở notepad viết lời chúc sinh nhật
mở word soạn đơn xin nghỉ / mở excel tính lương / đóng chrome / tắt chrome / tắt zalo đi / gỡ zalo / chrome là gì / mở cửa sổ / mở cửa
mở file báo cáo / mở thư mục tải về / mở máy tính bảng ra / chạy bộ / chạy test / chạy lại đi / bật đèn / bật quạt / bật điều hòa / bật wifi
bật bluetooth / bật báo thức / start the meeting / run the tests / open the door / long time no see / mở báo tuổi trẻ / đừng mở youtube
không mở youtube nữa / mở youtube bị lỗi / mở youtube không được / mở youtube thế nào / youtube bị lỗi rồi / youtube chậm quá
youtube hôm nay lag quá / youtube có bao nhiêu người dùng / youtube kiếm tiền thế nào / youtube premium giá bao nhiêu / youtube là gì / tắt youtube
tắt youtube đi / đóng youtube lại / mở youtube rồi tìm nhạc trịnh / xem youtube nhiều có hại không / xem youtube có hại mắt không
mở google tìm giá vàng / tìm trên google giá vàng hôm nay / youtube isn't working / youtube is down / mở nhạc trên youtube
mở kênh youtube của sơn tùng / xem lại lịch sử youtube / hẹn giờ 5 phút / hẹn giờ năm phút / hen gio 5 phut / đặt báo thức 6 giờ sáng mai
nhắc tôi uống nước lúc 3 giờ chiều / đừng nhắc tôi nữa / ghi chú mai mua sữa / tìm giá vàng hôm nay / tạo thư mục báo cáo trên desktop
sắp xếp lại thư mục tải về / set a timer for ten minutes / remind me to call mom at 5 / bảo claude sửa lỗi đăng nhập / nhờ codex viết test
xóa file tạm trên desktop / mở paint vẽ con mèo / bấm nút lưu giúp mình / tắt máy / tắt máy tính / khởi động lại máy / khóa máy / đừng kết thúc
chưa kết thúc đâu / kết thúc cuộc họp lúc mấy giờ / cuộc họp kết thúc chưa / thôi / không / cảm ơn / thanks / tạm biệt tiếng anh là gì
goodbye tiếng việt là gì / tạm biệt trong tiếng nhật nói sao / nói tạm biệt bằng tiếng hàn / mở lòng ra đi / mở rộng thêm ý đó
mở đầu bài viết thế nào / bạn thích gì / bạn tên là gì / bạn khỏe không / bài này khó quá / bài tập về nhà / bảo sao vậy / bao nhiêu tiền
bán nhà ở đâu / bắt đầu từ đâu / bắt đầu đi / chạy đi đâu đấy / chạy bộ buổi sáng tốt không / chạy quảng cáo facebook / cháy nhà rồi / chào buổi sáng
cho mình hỏi chút / cho xem thời tiết / có gì mới không / cô ấy là ai / cô cần gì / đóng zalo / đóng notepad lại / thoát excel / xóa zalo đi
gỡ cài đặt chrome / cài zalo / cài đặt chrome / tải zalo về / dùng chrome tốt hơn edge không / chrome với edge cái nào nhanh / chrome bị treo rồi
excel tính tổng thế nào / word đếm chữ ở đâu / zalo gửi file tối đa bao nhiêu / zalo có tin nhắn mới không / mới cài lại máy / mời bạn ăn cơm
mỗi ngày một câu tiếng anh / một cộng một bằng mấy / máy này bao nhiêu ram / máy tính bị nóng / máy tính chạy chậm quá / mấy giờ rồi / hôm nay thứ mấy
hôm nay là ngày bao nhiêu / thời tiết hôm nay thế nào / kể chuyện cười đi / dịch câu này sang tiếng anh / tóm tắt email này / viết email xin nghỉ phép
giải thích giúp mình / nói lại đi / nói chậm thôi / nói to lên / nói nhỏ thôi / nhắc lại đi / tiếp tục đi / tiếp đi / tiếp / rồi sao nữa / thế à
vậy hả / đúng rồi / hay đấy / ý mình là cái khác / không phải thế / khoan đã / đợi chút / từ từ đã / what time is it / how are you / tell me a joke
start over / start again / run away / run a marathon / open a bank account / open up to me / open source là gì / open ai có gì mới / launch a rocket
lunch time / long day today / play a game with me / play chess / close chrome / quit zoom / switch to english / switch to vietnamese please
go to sleep mode / go to the next question / go to work / stop talking / shut up / be quiet / im đi / im lặng đi / yên lặng chút / mở miệng ra
mở mắt ra / mở mang kiến thức / mở công ty cần gì / mở quán cà phê hết bao nhiêu tiền / mở tài khoản ngân hàng / mở khóa điện thoại / mở phiên claude
mở phiên payment api / mở cửa sổ mới / mở tab mới / mở file mới nhất / mở ảnh vừa chụp / mở email mới nhất / mở lịch hôm nay / mở lịch / mở cài đặt
mở chrome tab ẩn danh / mở hai cửa sổ chrome / mở thêm chrome / bật đèn lên / bật máy lạnh / bật chế độ tối / bật chế độ không làm phiền / bật vpn
bật mí đi / vào việc thôi / vào phòng họp / vào nhà đi / vào zoom / vào zalo xem tin nhắn / xem zalo có gì / tắt chế độ tối / tắt thông báo
tắt cái đó đi / tắt hết đi / tắt excel / tắt đèn / tắt vpn / mở youtube lại đi / mở youtube trên chrome / mở youtube bằng cốc cốc
mở youtube cho con xem / mở youtube để nghe nhạc / mở youtube coi phim / mở youtube tab mới / mở youtube music / mở youtube kids / mở youtube studio
mở youtube shorts / mở youtube toàn màn hình / mo youtube roi tim nhac trinh / mo youtube nghe bai gi do / youtube vừa tăng giá
youtube xóa video của mình / youtube tính tiền sao / youtube nó cứ quảng cáo hoài / youtube với tiktok cái nào hơn
youtube trả bao nhiêu cho một nghìn view / youtube sơn tùng / mở chat gpt / mở facebook của mình / mở facebook không được / mở loa ngoài / loa rè quá
âm lượng tối đa / âm lượng không / tiếng nhỏ quá / tăng âm lượng 2 lần / âm lượng năm / mở nhạc to lên / nhạc nhỏ lại đi / cho nhạc nhỏ lại
tắt nhạc spotify / tắt nhạc trong phòng / tắt video zoom / tắt phim đi con / nghe tiếp / cho qua bài / bài kế tiếp / skip / quay lại bài cũ
lùi lại một bài / tua lại mười giây / âm lượng 150 / chỉnh âm lượng về 50 / giảm sáng màn hình / tăng sáng / tắt mic của anh nam / tat may
tat may tinh / tat chrome / mo nhac son tung / mo cua so / mo file bao cao / mo zalo nhan tin cho lan / mở zalo nhắn tin cho lan / mở giúp mình chrome
mở cho mình chrome / mở giùm cái word / mở trình duyệt / mở trình duyệt web / mở spotify bật nhạc trịnh / mở đít co / mở pao poi / mở github desktop
mở terminal / mở cài đặt windows / mở thùng rác / mở ổ d / mở wifi / mở khóa máy / mở đèn pin / mở nắp máy / mở bài hát mới nhất của mỹ tâm
mở phim trên netflix / mở netflix / mở báo mới / lên youtube / lên google tìm vé máy bay / vào gmail xem thư mới / mở shopee tìm áo khoác
mở vnexpress đọc tin / mở trang chủ / mở trang 5 / mở kênh vtv1 trên youtube / mở lịch sử xem trên youtube / mở youtube mở bài nơi này có anh
youtube bài nơi này có anh / youtube bài này hay quá / youtube phim này hay không / tại sao youtube không có tiếng / sửa lỗi youtube giúp mình
tải video youtube này về / tôi đang xem youtube / hôm qua mình xem youtube thấy bài lạc trôi / đừng mở bài đó trên youtube / đừng bật nhạc
đừng có mở zalo / không được tắt tiếng / chưa cần mở chrome / khoan hãy mở chrome / thôi khỏi mở chrome / dung mo chrome / open the pod bay doors
open my email / open the window / open chrome and search for shoes / start working / start work / let's go / go to google / switch to dark mode
switch to the other window / launch time is ten / close the window / turn off the music / turn off the lights / turn it down / mute
play the next song / stop the timer / play some jazz on youtube / youtube / cảm ơn bạn nhiều nhé / kết thúc bài viết giúp mình / nghỉ hè đi đâu
nghỉ lễ mấy ngày / dừng tiến trình npm / tạm biệt em nhé anh đi làm đây / kết thúc cuộc gọi zoom / im lặng`,
};
