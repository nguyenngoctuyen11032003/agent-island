import { describe, expect, it } from "vitest";
import {
  digitsVi, extendTtsLexicon, normalizeEnTts, normalizeViTts as n, numberToVi, numStrToVi, prepareForSpeech, TTS_RAW_ENV, ttsLexiconSize, ttsRawFromEnv,
} from "../src/core/tts-normalize-vi";
import { ABBR_VI, EXT_VI, LETTER_EN, LETTER_VI, LEXICON_VI, LEXICON_VI_CS } from "../src/core/tts-lexicon-vi";

/** Bảng viết tay (độc lập với bộ cài đặt): ngữ pháp đọc số tiếng Việt. */
const NUMBERS: Array<[number | string, string]> = [
  [0, "không"], [1, "một"], [2, "hai"], [4, "bốn"], [5, "năm"], [9, "chín"], [10, "mười"], [11, "mười một"], [14, "mười bốn"], [15, "mười lăm"],
  [19, "mười chín"], [20, "hai mươi"], [21, "hai mươi mốt"], [24, "hai mươi bốn"], [25, "hai mươi lăm"], [31, "ba mươi mốt"], [45, "bốn mươi lăm"],
  [55, "năm mươi lăm"], [99, "chín mươi chín"], [100, "một trăm"], [101, "một trăm linh một"], [105, "một trăm linh năm"], [110, "một trăm mười"],
  [111, "một trăm mười một"], [115, "một trăm mười lăm"], [120, "một trăm hai mươi"], [125, "một trăm hai mươi lăm"], [201, "hai trăm linh một"],
  [999, "chín trăm chín mươi chín"], [1000, "một nghìn"], [1001, "một nghìn không trăm linh một"], [1005, "một nghìn không trăm linh năm"],
  [1010, "một nghìn không trăm mười"], [1015, "một nghìn không trăm mười lăm"], [1100, "một nghìn một trăm"], [1999, "một nghìn chín trăm chín mươi chín"],
  [2025, "hai nghìn không trăm hai mươi lăm"], [10000, "mười nghìn"], [10005, "mười nghìn không trăm linh năm"], [100000, "một trăm nghìn"],
  [123456, "một trăm hai mươi ba nghìn bốn trăm năm mươi sáu"], [1000000, "một triệu"], [1000001, "một triệu không trăm linh một"],
  [1010000, "một triệu không trăm mười nghìn"], [2500000, "hai triệu năm trăm nghìn"], [1000000000, "một tỷ"], [1000000005, "một tỷ không trăm linh năm"],
  [2000000000000, "hai nghìn tỷ"], ["007", "không không bảy"], ["0123", "không một hai ba"],
];

/** [đầu vào, đầu ra mong đợi]: đã đối chiếu từng dòng bằng tay (ngữ pháp, nghĩa, dấu ngắt). */
const CASES: Array<[string, string]> = [
  ["15", "mười lăm."],
  ["Có 21 tin nhắn.", "Có hai mươi mốt tin nhắn."],
  ["Còn 5 phút nữa.", "Còn năm phút nữa."],
  ["Có 105 người và 1005 tệp.", "Có một trăm linh năm người và một nghìn không trăm linh năm tệp."],
  ["Tổng 1000 mục, 10000 dòng, 1000000 lượt.", "Tổng một nghìn mục, mười nghìn dòng, một triệu lượt."],
  ["Năm 2025 và 2026.", "Năm hai nghìn không trăm hai mươi lăm và hai nghìn không trăm hai mươi sáu."],
  ["Có 25, 35, 45, 55, 95 mục.", "Có hai mươi lăm, ba mươi lăm, bốn mươi lăm, năm mươi lăm, chín mươi lăm mục."],
  ["Điểm 0 và 10 và 11 và 14.", "Điểm không và mười và mười một và mười bốn."],
  ["Giá 50.000đ.", "Giá năm mươi nghìn đồng."],
  ["Giá 1.250.000 VNĐ.", "Giá một triệu hai trăm năm mươi nghìn đồng."],
  ["Giá 50k hoặc 5tr hoặc 2tỷ.", "Giá năm mươi nghìn hoặc năm triệu hoặc hai tỷ."],
  ["Giá $20.", "Giá hai mươi đô la."],
  ["Giá $1,200.50 nhé.", "Giá một nghìn hai trăm đô la năm mươi xu nhé."],
  ["Giá 100 USD và 30 EUR.", "Giá một trăm đô la và ba mươi ơ rô."],
  ["Phí €15 hoặc £5.", "Phí mười lăm ơ rô hoặc năm bảng Anh."],
  ["Tăng 12% hôm nay.", "Tăng mười hai phần trăm hôm nay."],
  ["Tăng 2.5% so với 0,5%.", "Tăng hai phẩy năm phần trăm so với không phẩy năm phần trăm."],
  ["Giảm -5% còn 10-20%.", "Giảm âm năm phần trăm còn mười đến hai mươi phần trăm."],
  ["Cao 3-4 ngày, 2–3 giờ.", "Cao ba đến bốn ngày, hai đến ba giờ."],
  ["Lúc 14:30.", "Lúc mười bốn giờ ba mươi phút."],
  ["Lúc 8h30 và 9h.", "Lúc tám giờ ba mươi phút và chín giờ."],
  ["Lúc 08:05 sáng.", "Lúc tám giờ năm phút sáng."],
  ["Lúc 3 PM và 11:45 AM và 12 AM.", "Lúc ba giờ chiều và mười một giờ bốn mươi lăm phút trưa và mười hai giờ đêm."],
  ["Từ 9:00-17:00.", "Từ chín giờ đến mười bảy giờ."],
  ["Hạn 16/12/2026.", "Hạn ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu."],
  ["Hạn 16-12-2026 và 16.12.2026.", "Hạn ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu và ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu."],
  ["Hạn 2026-12-19.", "Hạn ngày mười chín tháng mười hai năm hai nghìn không trăm hai mươi sáu."],
  ["Ngày 5/1 họp.", "Ngày năm tháng một họp."],
  ["Hôm nay 3/2 nghỉ.", "Hôm nay ba tháng hai nghỉ."],
  ["Tháng 12/2025 doanh thu tăng.", "Tháng mười hai năm hai nghìn không trăm hai mươi lăm doanh thu tăng."],
  ["Thứ 2, thứ 3, thứ 4, thứ 5, thứ 6, thứ 7 và CN.", "Thứ hai, thứ ba, thứ tư, thứ năm, thứ sáu, thứ bảy và chủ nhật."],
  ["Tháng 1, tháng 4, tháng 12.", "Tháng một, tháng tư, tháng mười hai."],
  ["Quý 1, quý 4.", "Quý một, quý tư."],
  ["Lần thứ 1, lần thứ 2, lần thứ 21.", "Lần thứ nhất, lần thứ hai, lần thứ hai mươi mốt."],
  ["Gọi 0901234567.", "Gọi không chín không một, hai ba bốn, năm sáu bảy."],
  ["Gọi 090-123-4567 hoặc 0901 234 567.", "Gọi không chín không một, hai ba bốn, năm sáu bảy hoặc không chín không một, hai ba bốn, năm sáu bảy."],
  ["Gọi +84 901 234 567.", "Gọi cộng tám bốn, chín không một, hai ba bốn, năm sáu bảy."],
  ["Hotline 1800 6789.", "Hotline một tám không không, sáu bảy tám chín."],
  ["Dài 3km, nặng 2kg, cao 175cm.", "Dài ba ki lô mét, nặng hai ki lô gam, cao một trăm bảy mươi lăm xen ti mét."],
  ["Tải 120GB và 5MB và 1TB.", "Tải một trăm hai mươi di ga bai và năm mê ga bai và một tê ra bai."],
  ["Tốc độ 50Mbps và 10 MB/s.", "Tốc độ năm mươi mê ga bít trên giây và mười mê ga bai trên giây."],
  ["Trễ 250ms và 2s và 5 min.", "Trễ hai trăm năm mươi mi li giây và hai giây và năm phút."],
  ["Chạy 60fps ở 3GHz.", "Chạy sáu mươi khung hình trên giây ở ba di ga héc."],
  ["Nhiệt độ 25°C và -3°C và 98.6°F.", "Nhiệt độ hai mươi lăm độ xê và âm ba độ xê và chín mươi tám phẩy sáu độ ép."],
  ["Diện tích 50m2 và 30m².", "Diện tích năm mươi mét vuông và ba mươi mét vuông."],
  ["Phiên bản v0.1.0.", "Phiên bản không chấm một chấm không."],
  ["Bản 2.1 và v1.5 và version 3.0.", "Bản hai chấm một và phiên bản một chấm năm và vơ sần ba chấm không."],
  ["Node 22.5.1 và Python 3.12.", "Nốt hai mươi hai chấm năm chấm một và pai thon ba chấm mười hai."],
  ["IP 192.168.1.1 cổng 8080.", "Ai pi một chín hai chấm một sáu tám chấm một chấm một cổng tám không tám không."],
  ["Lỗi 404, lỗi 500, mã 1234.", "Lỗi bốn không bốn, lỗi năm không không, mã một hai ba bốn."],
  ["Màn 1920x1080, nhanh 10x.", "Màn một nghìn chín trăm hai mươi nhân một nghìn không trăm tám mươi, nhanh mười lần."],
  ["Kết quả 3/5 và 1/2 và 3/4 và 7/10.", "Kết quả ba trên năm và một phần hai và ba phần tư và bảy trên mười."],
  ["Điểm 9.5/10.", "Điểm chín phẩy năm trên mười."],
  ["Hỗ trợ 24/7.", "Hỗ trợ hai mươi bốn trên bảy."],
  ["AI", "Ây ai."],
  ["API và SDK và CLI.", "Ây pi ai và ét đi kê và xi eo ai."],
  ["CPU, GPU, RAM, SSD, USB, PDF, URL, HTTP, HTTPS, JSON.", "Xi pi diu, di pi diu, ram, ét ét đi, diu ét bi, pi đi ép, diu a eo, ếch ti ti pi, ếch ti ti pi ét, giây sần."],
  ["ID và OK và ok.", "Ai đi và ô kê và ô kê."],
  ["Ai biết? AI biết.", "Ai biết? ây ai biết."],
  ["Notepad, Chrome, Claude, Codex, GitHub.", "Nốt pát, cờ rôm, cờ lót, cô đéc, gít hấp."],
  ["Windows, Wi-Fi, Bluetooth, YouTube, Zalo.", "Uyn đâu, quai phai, bờ lu tút, du túp, da lô."],
  ["macOS, iOS, iPhone, TypeScript, JavaScript.", "mác ô ét, ai âu ét, ai phôn, tai pờ xờ cờ ríp, gia va xờ cờ ríp."],
  ["Mở app, gửi email, tải file.", "Mở áp, gửi i meo, tải phai."],
  ["Đọc file C:\\Users\\An\\bao-cao.docx rồi xong.", "Đọc phai bao cao chấm đóc éc rồi xong."],
  ["Sửa src/core/speech.ts và README.md.", "Sửa tệp speech chấm ti ét và tệp readme chấm em đi."],
  ["Xem ~/.agent-island/tts nhé.", "Xem thư mục ti ti ét nhé."],
  ["Mở https://github.com/a/b/issues/1 xem.", "Mở liên kết gít hấp chấm com xem."],
  ["Vào www.google.com hoặc example.com đi.", "Vào liên kết gu gồ chấm com hoặc example chấm com đi."],
  ["Email an.nguyen@gmail.com nhé.", "I meo an chấm nguyen a còng gmail chấm com nhé."],
  ["Windows/Linux/macOS đều chạy.", "Uyn đâu, li nức, mác ô ét đều chạy."],
  ["và/hoặc", "và hoặc."],
  ["A & B", "A và bê."],
  ["A + B = C", "A cộng bê bằng xê."],
  ["Ctrl+C và Alt+Tab và Ctrl+Shift+F5.", "Cơn trôn cộng xi và ôn cộng táp và cơn trôn cộng xíp cộng ép năm."],
  ["C++ và C# và Node.js và Next.js.", "Xi cộng cộng và xi sắc và nốt giây ét và Next chấm giây ét."],
  ["Q&A và R&D và I/O.", "Hỏi và đáp và nghiên cứu và phát triển và ai âu."],
  ["#1 và #hashtag.", "số một và thẻ hát tách."],
  ["@an gửi.", "a còng an gửi."],
  ["A → B → C và X -> Y.", "A sang bê sang xê và ích xì sang i dài."],
  ["Trợ lý (AI) này.", "Trợ lý, ây ai, này."],
  ["Rất **nhanh** và _gọn_ và `code`.", "Rất nhanh và gọn và cốt."],
  ["## Tiêu đề", "Tiêu đề."],
  ["- mục một", "mục một."],
  ["1. mục hai", "mục hai."],
  ["Xong rồi 😊👍🏻 🎉.", "Xong rồi."],
  ["[liên kết](https://x.com/a) hay.", "liên kết hay."],
  ["Đoạn ```const x = 1``` mã.", "Đoạn đoạn mã mã."],
  ["Tuy nhiên mình nghĩ cách này hơi chậm nhưng ổn định hơn nhiều.", "Tuy nhiên, mình nghĩ cách này hơi chậm, nhưng ổn định hơn nhiều."],
  ["Ví dụ: chạy lệnh.", "Ví dụ: chạy lệnh."],
  ["VD: chạy lệnh.", "Ví dụ: chạy lệnh."],
  ["TP.HCM, Q.1, SĐT, ĐT, CCCD.", "Thành phố Hồ Chí Minh, quận một, số điện thoại, điện thoại, xê xê xê đê."],
  ["PGS.TS Nguyễn An, ThS. Lê Bình.", "Phó giáo sư tiến sĩ Nguyễn An, thạc sĩ Lê Bình."],
  ["v.v. và vân vân.", "vân vân. và vân vân."],
  ["e.g. cái này và i.e. cái kia.", "ví dụ cái này và tức là cái kia."],
  ["RTX 4090 và GPT-4o và GPT-5.", "A ti éc bốn không chín không và di pi ti bốn âu và di pi ti năm."],
  ["mp3 và mp4 và x64 và 3D và 4K và 5G.", "em pi ba và em pi bốn và éc sáu mươi bốn và ba đi và bốn ca và năm di."],
  ["iPhone15 và H264.", "ai phôn mười lăm và hát hai sáu bốn."],
  ["readFile, isEnabled, snake_case_name.", "read phai, is Enabled, snake case name."],
  ["WARNING và IMPORTANT và NASA.", "Warning và important và na xa."],
  ["Phương án A, B, C và vitamin C.", "Phương án a, bê, xê và vitamin xê."],
  ["Chuyển ~5 phút, khoảng ~10%.", "Chuyển khoảng năm phút, khoảng mười phần trăm."],
  ["1.250 và 1,250 và 1.250.000 và 3,14159.", "một nghìn hai trăm năm mươi và một nghìn hai trăm năm mươi và một triệu hai trăm năm mươi nghìn và ba phẩy một bốn một năm chín."],
  ["0123 và 007.", "không một hai ba và không không bảy."],
  ["12345678901234.", "một hai, ba bốn năm, sáu bảy tám, chín không một, hai ba bốn."],
  ["Thời tiết 30 độ.", "Thời tiết ba mươi độ."],
  ["Hello world, this is a test.", "Hello world, this is a tét."],
  ["(đoạn mã)", "đoạn mã."],
  ["Ngày 16 tháng 12 năm 2026.", "Ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu."],
  ["Xin chào!", "Xin chào!"],
  ["Hẹn 10h sáng mai, hoặc 9h-11h chiều thứ 6.", "Hẹn mười giờ sáng mai, hoặc chín giờ đến mười một giờ chiều thứ sáu."],
  ["Năm 2025-2026 doanh thu 50-60% so với kế hoạch.", "Năm hai nghìn không trăm hai mươi lăm đến hai nghìn không trăm hai mươi sáu doanh thu năm mươi đến sáu mươi phần trăm so với kế hoạch."],
  ["Gói $5/tháng hoặc 5 USD/tháng, tốc độ 100km/h.", "Gói năm đô la mỗi tháng hoặc năm đô la mỗi tháng, tốc độ một trăm ki lô mét trên giờ."],
  ["Tệp \"Báo cáo quý 3.docx\" nặng 2,5MB.", "Tệp Báo cáo quý ba chấm đóc éc nặng hai phẩy năm mê ga bai."],
  ["Nhấn Enter để gửi, Esc để huỷ; Shift+Enter xuống dòng.", "Nhấn en tơ để gửi, ét để huỷ; xíp cộng en tơ xuống dòng."],
  ["Cập nhật v0.2.0-beta.1 đã sẵn sàng.", "Cập nhật phiên bản không chấm hai chấm không bê ta một đã sẵn sàng."],
  ["Giá 199.000 ₫/tháng, giảm 20% còn 159.200đ.", "Giá một trăm chín mươi chín nghìn đồng mỗi tháng, giảm hai mươi phần trăm còn một trăm năm mươi chín nghìn hai trăm đồng."],
  ["Đã chạy 3 test, 2 đạt, 1 lỗi (33.3%).", "Đã chạy ba tét, hai đạt, một lỗi, ba mươi ba phẩy ba phần trăm."],
  ["Mở localhost:3000 hoặc 127.0.0.1:8080 nhé.", "Mở localhost cổng ba không không không hoặc một hai bảy chấm không chấm không chấm một cổng tám không tám không nhé."],
  ["Phiên bản Electron 45 và React 19.", "Phiên bản i léc tron bốn mươi lăm và ri ách mười chín."],
  ["Họp lúc 17:00, kéo dài 1h30 phút.", "Họp lúc mười bảy giờ, kéo dài một giờ ba mươi phút."],
  ["Cần 8GB RAM + 256GB SSD.", "Cần tám di ga bai ram cộng hai trăm năm mươi sáu di ga bai ét ét đi."],
  ["ĐÃ XONG! CHÀO BẠN, hãy THỬ ngay.", "Đã xong! chào bạn, hãy thử ngay."],
  ["Mật khẩu: abc123! (12 ký tự).", "Mật khẩu: ây bi xi một hai ba! mười hai ký tự."],
  ["Có 3 mục: (1) mở file, (2) sửa, (3) lưu.", "Có ba mục: một, mở phai, hai, sửa, ba, lưu."],
  ["Gọi 113/114/115 khi khẩn cấp.", "Gọi một trăm mười ba, một trăm mười bốn, một trăm mười lăm khi khẩn cấp."],
  ["Tỷ lệ 16:9 và 4:3.", "Tỷ lệ mười sáu trên chín và bốn trên ba."],
  ["https://claude.ai/chat/abc và http://localhost:3000/api", "liên kết cờ lót chấm ai và liên kết localhost."],
  ["Claude (AI) của Anthropic xin chào.", "Cờ lót, ây ai, của an thờ rốp pích xin chào."],
  ["LED, NAT, SIM và UDP.", "Eo i đi, nat, sim và diu đi pi."],
  ["Bạn có 15 tin nhắn mới và 21 thông báo chưa đọc.", "Bạn có mười lăm tin nhắn mới và hai mươi mốt thông báo chưa đọc."],
  ["Cuộc họp bắt đầu lúc 14:30 ngày 16/12/2026.", "Cuộc họp bắt đầu lúc mười bốn giờ ba mươi phút ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu."],
  ["Báo thức đặt lúc 8h30 sáng thứ 2 và 9h tối thứ 4.", "Báo thức đặt lúc tám giờ ba mươi phút sáng thứ hai và chín giờ tối thứ tư."],
  ["Hạn nộp là ngày 5/1, tức thứ 7 tuần sau.", "Hạn nộp là ngày năm tháng một, tức thứ bảy tuần sau."],
  ["Tháng 4 năm 2025 doanh thu tăng 2.5% so với quý 1.", "Tháng tư năm hai nghìn không trăm hai mươi lăm doanh thu tăng hai phẩy năm phần trăm so với quý một."],
  ["Giá là 50.000đ, tổng cộng 1.250.000 VNĐ.", "Giá là năm mươi nghìn đồng, tổng cộng một triệu hai trăm năm mươi nghìn đồng."],
  ["Bạn đã chi $20 và €15, tương đương 100 USD.", "Bạn đã chi hai mươi đô la và mười lăm ơ rô, tương đương một trăm đô la."],
  ["Tăng 12% và giảm -5% trong 3-4 ngày.", "Tăng mười hai phần trăm và giảm âm năm phần trăm trong ba đến bốn ngày."],
  ["Ổ đĩa còn 120 GB trống, tệp nặng 5MB, tải với 50 Mbps.", "Ổ đĩa còn một trăm hai mươi di ga bai trống, tệp nặng năm mê ga bai, tải với năm mươi mê ga bít trên giây."],
  ["Độ trễ 250ms, nhiệt độ 25°C, quãng đường 3km.", "Độ trễ hai trăm năm mươi mi li giây, nhiệt độ hai mươi lăm độ xê, quãng đường ba ki lô mét."],
  ["AI và API chạy trên CPU hoặc GPU qua cổng USB.", "Ây ai và ây pi ai chạy trên xi pi diu hoặc di pi diu qua cổng diu ét bi."],
  ["Mở file PDF rồi gửi URL qua HTTP hoặc HTTPS.", "Mở phai pi đi ép rồi gửi diu a eo qua ếch ti ti pi hoặc ếch ti ti pi ét."],
  ["ID của bạn là OK, kiểm tra lại ID đó.", "Ai đi của bạn là ô kê, kiểm tra lại ai đi đó."],
  ["Mở Notepad và Chrome rồi vào GitHub.", "Mở nốt pát và cờ rôm rồi vào gít hấp."],
  ["Claude và Codex đang chạy trên Windows với Wi-Fi và Bluetooth.", "Cờ lót và cô đéc đang chạy trên uyn đâu với quai phai và bờ lu tút."],
  ["Xem video trên YouTube hoặc nhắn qua Zalo.", "Xem vi đê ô trên du túp hoặc nhắn qua da lô."],
  ["Tệp nằm ở C:\\Users\\Tuyen\\Documents\\bao-cao.docx nhé.", "Tệp nằm ở tệp bao cao chấm đóc éc nhé."],
  ["Sửa tệp src/core/speech.ts và package.json.", "Sửa tệp speech chấm ti ét và tệp package chấm giây sần."],
  ["Vào https://github.com/anthropics/claude-code/issues để xem.", "Vào liên kết gít hấp chấm com để xem."],
  ["Gửi email cho tuyen.nguyen@gmail.com giúp mình.", "Gửi i meo cho tuyen chấm nguyen a còng gmail chấm com giúp mình."],
  ["Giải pháp A & B + C đều tốt, dùng # 1 hoặc #hashtag.", "Giải pháp a và bê cộng xê đều tốt, dùng thăng một hoặc thẻ hát tách."],
  ["Liên hệ qua @tuyen hoặc a@b.com.", "Liên hệ qua a còng tuyen hoặc a a còng b chấm com."],
  ["Đường dẫn: A → B → C, hoặc A -> B.", "Đường dẫn: a sang bê sang xê, hoặc a sang bê."],
  ["Trợ lý (AI) này rất **nhanh** và _gọn_.", "Trợ lý, ây ai, này rất nhanh và gọn."],
  ["## Tiêu đề lớn", "Tiêu đề lớn."],
  ["- mục thứ nhất", "mục thứ nhất."],
  ["- mục thứ hai", "mục thứ hai."],
  ["Xong rồi 😊👍 chúc mừng 🎉.", "Xong rồi chúc mừng."],
  ["Gọi 0901234567 hoặc +84 912 345 678 nhé.", "Gọi không chín không một, hai ba bốn, năm sáu bảy hoặc cộng tám bốn, chín một hai, ba bốn năm, sáu bảy tám nhé."],
  ["Hotline 1900 1234 hoạt động 24/7.", "Hotline một chín không không, một hai ba bốn hoạt động hai mươi bốn trên bảy."],
  ["Phiên bản v0.1.0 đã phát hành, bản 2.1 sắp tới.", "Phiên bản không chấm một chấm không đã phát hành, bản hai chấm một sắp tới."],
  ["Chạy Node 22.5.1 và Python 3.12 trên IP 192.168.1.1.", "Chạy nốt hai mươi hai chấm năm chấm một và pai thon ba chấm mười hai trên ai pi một chín hai chấm một sáu tám chấm một chấm một."],
  ["Kết quả: 3/5 bước, tỉ lệ 1/2, tức 3/4.", "Kết quả: ba trên năm bước, tỉ lệ một phần hai, tức ba phần tư."],
  ["Màn hình 1920x1080 chạy 60 fps nhanh hơn 10x.", "Màn hình một nghìn chín trăm hai mươi nhân một nghìn không trăm tám mươi chạy sáu mươi khung hình trên giây nhanh hơn mười lần."],
  ["Mã lỗi -5 và nhiệt độ -3°C.", "Mã lỗi âm năm và nhiệt độ âm ba độ xê."],
  ["Nhiệt độ hôm nay là 30 độ, cao hơn hôm qua 2.5 độ.", "Nhiệt độ hôm nay là ba mươi độ, cao hơn hôm qua hai phẩy năm độ."],
  ["TP.HCM, Q.1, SĐT, CCCD của bạn.", "Thành phố Hồ Chí Minh, quận một, số điện thoại, xê xê xê đê của bạn."],
  ["Ví dụ: tắt máy lúc 23:59:59.", "Ví dụ: tắt máy lúc hai mươi ba giờ năm mươi chín phút năm mươi chín giây."],
  ["VD: 3 PM hoặc 12 AM.", "Ví dụ: ba giờ chiều hoặc mười hai giờ đêm."],
  ["Dùng GPT-4o hoặc Claude Sonnet 4.5 cho tác vụ này.", "Dùng di pi ti bốn âu hoặc cờ lót xo nét bốn chấm năm cho tác vụ này."],
  ["Chạy lệnh npm install rồi git commit trong terminal.", "Chạy lệnh en pi em in xờ tôn rồi gít cô mít trong tơ mi nồ."],
  ["Chọn phương án A hoặc B, vitamin C rất tốt.", "Chọn phương án a hoặc bê, vitamin xê rất tốt."],
  ["Quý 3 năm 2024 có 1005 người, 2025 người và 105 người.", "Quý ba năm hai nghìn không trăm hai mươi bốn có một nghìn không trăm linh năm người, hai nghìn không trăm hai mươi lăm người và một trăm linh năm người."],
  ["Số 1000000 và 1001 và 2024 và 10001.", "Số một triệu và một nghìn không trăm linh một và hai nghìn không trăm hai mươi bốn và mười nghìn không trăm linh một."],
  ["Có 0,5 lít, 1,250 gram và 3,14 mét.", "Có không phẩy năm lít, một nghìn hai trăm năm mươi gram và ba phẩy mười bốn mét."],
  ["Trang web example.com và www.google.com đều lên.", "Trang quép example chấm com và liên kết gu gồ chấm com đều lên."],
  ["Bấm Ctrl+C rồi Ctrl+V để sao chép.", "Bấm cơn trôn cộng xi rồi cơn trôn cộng vi để sao chép."],
  ["Điểm số là 9.5/10 và 7/10.", "Điểm số là chín phẩy năm trên mười và bảy trên mười."],
  ["Sự kiện diễn ra từ 9:00-17:00 hàng ngày.", "Sự kiện diễn ra từ chín giờ đến mười bảy giờ hàng ngày."],
  ["Hôm nay là 2026-12-19, tức ngày 19 tháng 12.", "Hôm nay là ngày mười chín tháng mười hai năm hai nghìn không trăm hai mươi sáu, tức ngày mười chín tháng mười hai."],
  ["Lỗi 404 và 500 xuất hiện trên server.", "Lỗi bốn không bốn và năm trăm xuất hiện trên xơ vơ."],
  ["Tuy nhiên mình nghĩ cách này hơi chậm nhưng ổn định hơn.", "Tuy nhiên, mình nghĩ cách này hơi chậm, nhưng ổn định hơn."],
  ["Bước 1: mở Settings, bước 2: chọn Voice.", "Bước một: mở xét tinh, bước hai: chọn voi."],
  ["Dùng RAM 16GB, SSD 512GB, RTX 4090 và Ryzen 9.", "Dùng ram mười sáu di ga bai, ét ét đi năm trăm mười hai di ga bai, a ti éc bốn không chín không và rai den chín."],
  ["Cập nhật lên macOS và iOS mới nhất qua App Store.", "Cập nhật lên mác ô ét và ai âu ét mới nhất qua áp xờ to."],
  ["Nhắn tin qua Telegram, Messenger hoặc WhatsApp.", "Nhắn tin qua te lê gờ ram, mét xần giờ hoặc quát sáp."],
  ["Giá $1,200.50 hoặc 5tr và 50k.", "Giá một nghìn hai trăm đô la năm mươi xu hoặc năm triệu và năm mươi nghìn."],
  ["Phim chiếu 3D, độ phân giải 4K, mạng 5G.", "Phim chiếu ba đi, độ phân giải bốn ca, mạng năm di."],
  ["Mình đã sửa 3 lỗi trong readFile và isEnabled.", "Mình đã sửa ba lỗi trong read phai và is Enabled."],
  ["Cảnh báo: WARNING không được phép! IMPORTANT.", "Cảnh báo: warning không được phép! important."],
  ["Họp lúc 3 PM thứ 5, hạn 12/12.", "Họp lúc ba giờ chiều thứ năm, hạn ngày mười hai tháng mười hai."],
  ["Quá trình mất ~5 phút, khoảng 2-3 giờ.", "Quá trình mất khoảng năm phút, khoảng hai đến ba giờ."],
  ["Tải 2.5 GB với tốc độ 10 MB/s.", "Tải hai phẩy năm di ga bai với tốc độ mười mê ga bai trên giây."],
  ["Hôm nay 16.12.2026 trời đẹp.", "Hôm nay ngày mười sáu tháng mười hai năm hai nghìn không trăm hai mươi sáu trời đẹp."],
  ["Đây là câu rất bình thường, không có gì đặc biệt cả.", "Đây là câu rất bình thường, không có gì đặc biệt cả."],
  ["Tên tôi là An. Ai biết đâu?", "Tên tôi là An. Ai biết đâu?"],
  ["Anh ấy 25 tuổi, cô ấy 31 tuổi, họ 45 tuổi.", "Anh ấy hai mươi lăm tuổi, cô ấy ba mươi mốt tuổi, họ bốn mươi lăm tuổi."],
  ["Mật khẩu có 8 ký tự gồm a-z, 0-9.", "Mật khẩu có tám ký tự gồm a z, không đến chín."],
];

describe("numberToVi: ngữ pháp đọc số tiếng Việt", () => {
  for (const [v, w] of NUMBERS) it(`${v} → ${w}`, () => expect(numberToVi(v)).toBe(w));
  it("chữ số rời", () => { expect(digitsVi("2025")).toBe("hai không hai năm"); expect(digitsVi("0901")).toBe("không chín không một"); });
  it("dấu phân cách hàng nghìn / thập phân kiểu Việt và kiểu Anh", () => {
    expect(numStrToVi("1.250.000")).toBe("một triệu hai trăm năm mươi nghìn");
    expect(numStrToVi("1,250,000")).toBe("một triệu hai trăm năm mươi nghìn");
    expect(numStrToVi("2,5")).toBe("hai phẩy năm");
    expect(numStrToVi("2.5")).toBe("hai phẩy năm");
    expect(numStrToVi("1.250,50")).toBe("một nghìn hai trăm năm mươi phẩy năm mươi");
    expect(numStrToVi("1,250.50")).toBe("một nghìn hai trăm năm mươi phẩy năm mươi");
    expect(numStrToVi("0.05")).toBe("không phẩy không năm");
    expect(numStrToVi("3.14159")).toBe("ba phẩy một bốn một năm chín");
  });
});

describe(`normalizeViTts: ${CASES.length} ca đầu vào → cách đọc`, () => {
  for (const [input, expected] of CASES) it(JSON.stringify(input), () => expect(n(input)).toBe(expected));
});

describe("normalizeViTts: bất biến (không làm đổi nghĩa)", () => {
  const NORMAL = [
    "Bạn có một cuộc họp trong chiều nay, cuộc đầu tiên bắt đầu sau mười lăm phút.",
    "Mình đã sửa xong lỗi đó rồi, bạn thử lại giúp mình nhé.",
    "Hôm nay trời đẹp quá! Bạn có muốn đi dạo không?",
    "Cảm ơn bạn đã chờ, mình sẽ trả lời ngay bây giờ.",
    "Ai cũng biết rằng học tiếng Việt không hề dễ.",
    "Tôi không hiểu ý bạn lắm, bạn nói rõ hơn được không?",
  ];
  it("câu tiếng Việt thường giữ nguyên từng chữ", () => { for (const s of NORMAL) expect(n(s)).toBe(s); });
  it("không còn chữ số, emoji, ký hiệu đọc sai trong đầu ra", () => {
    for (const [input] of CASES) {
      const out = n(input);
      expect(out, input).not.toMatch(/[0-9]/);
      expect(out, input).not.toMatch(/[\p{Extended_Pictographic}*_`#<>{}\\|~^@&%$€£]/u);
      expect(out, input).not.toMatch(/\s{2}/);
      expect(out, input).not.toMatch(/\s[,.;:!?…]/);
    }
  });
  it("kết thúc bằng dấu câu (ngữ điệu hạ xuống, Piper không cắt cụt chữ cuối)", () => { for (const [input] of CASES) expect(n(input), input).toMatch(/[.!?…]$/); });
  it("rỗng/chỉ ký hiệu → chuỗi rỗng", () => { expect(n("")).toBe(""); expect(n("   ")).toBe(""); expect(n("😊🎉")).toBe(""); expect(n("**")).toBe(""); });
  it("đa dòng → ngắt câu", () => { expect(n("Dòng một\nDòng hai")).toBe("Dòng một. Dòng hai."); });
  it("chuỗi dài vẫn nhanh và không treo (3000 ký tự lặp)", () => {
    const t0 = performance.now();
    n("Mở Notepad lúc 14:30 ngày 16/12/2026 với 120GB, giá 50.000đ. ".repeat(50));
    expect(performance.now() - t0).toBeLessThan(250);
  });
  it("đầu vào tạp nham không ném lỗi", () => {
    for (const s of ["(((", "))) ((", "\\\\\\", "////", "....", "1/0", "0/0", "99/99/9999", "25:99", "v", "$", "%", "#", "@", "a@", "@b", "http://", "C:\\", "~/", "-", "+", "--", "1-", "-1-", "999999999999999999999999999999"]) expect(() => n(s)).not.toThrow();
  });
});

describe("tốc độ: chuẩn hóa < 2 ms/câu (không làm chậm tiếng đầu)", () => {
  it("trung bình trên bộ câu mẫu sau khi khởi động", () => {
    const inputs = CASES.map(([a]) => a);
    for (let k = 0; k < 20; k++) for (const s of inputs) n(s);
    const t0 = performance.now();
    const rounds = 40;
    for (let k = 0; k < rounds; k++) for (const s of inputs) n(s);
    const per = (performance.now() - t0) / (rounds * inputs.length);
    expect(per).toBeLessThan(2);
  });
});

describe("từ điển phiên âm", () => {
  const TONES = new Set(["\u0300", "\u0301", "\u0303", "\u0309", "\u0323"]);
  /** null = âm tiết tiếng Việt hợp lệ (vần/phụ âm đầu/thanh theo ngữ âm: p/t/c/ch chỉ mang sắc hoặc nặng). */
  const badSyllable = (syl: string): string | null => {
    if (syl.toLowerCase() === "gi") return "espeak bỏ nguyên âm của \"gi\" đứng riêng (đọc thành z): dùng \"di\"";
    let tone = "", base = "";
    for (const c of syl.normalize("NFD")) { if (TONES.has(c)) tone = c; else base += c; }
    const m = /^(ngh|ng|gh|gi|kh|nh|ph|th|tr|ch|qu|[bcdđghklmnprstvx])?([aăâeêioôơuưy]+)(ch|ng|nh|c|m|n|p|t)?$/.exec(base.normalize("NFC").toLowerCase());
    if (!m) return "không phải âm tiết Việt";
    if (m[3] && /^(ch|c|p|t)$/.test(m[3]) && tone !== "\u0301" && tone !== "\u0323") return "vần p/t/c/ch phải mang thanh sắc hoặc nặng";
    return null;
  };
  const all: Array<[string, Record<string, string>]> = [["LEXICON_VI", LEXICON_VI], ["LEXICON_VI_CS", LEXICON_VI_CS], ["EXT_VI", EXT_VI]];
  it("có ≥ 150 mục thông dụng của máy tính/AI", () => { expect(Object.keys(LEXICON_VI).length + Object.keys(LEXICON_VI_CS).length).toBeGreaterThanOrEqual(150); expect(Object.keys(LEXICON_VI).length).toBeGreaterThanOrEqual(150); });
  for (const [name, table] of all) {
    it(`${name}: mọi âm tiết ở vế phải đều là âm tiết tiếng Việt hợp lệ`, () => {
      const bad: string[] = [];
      for (const [k, v] of Object.entries(table)) for (const syl of v.split(/\s+/)) if (/^\p{L}+$/u.test(syl)) { const e = badSyllable(syl); if (e) bad.push(`${k} → ${v} [${syl}]: ${e}`); }
      expect(bad).toEqual([]);
    });
  }
  it("khóa của bảng không phân biệt hoa/thường đều viết thường; không đụng từ Việt trùng chữ không dấu", () => {
    for (const k of Object.keys(LEXICON_VI)) expect(k, k).toBe(k.toLowerCase());
    for (const vi of ["an", "me", "do", "ban", "can", "ma", "to", "pin", "hot", "so", "la", "da", "ta", "tu", "xe"]) expect(LEXICON_VI[vi], vi).toBeUndefined();
  });
  it("viết tắt tiếng Việt và tên chữ cái đủ bộ 26 chữ", () => {
    for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") { expect(LETTER_VI[c], c).toBeTruthy(); expect(LETTER_EN[c], c).toBeTruthy(); }
    expect(Object.keys(ABBR_VI).length).toBeGreaterThanOrEqual(10);
  });
  it("mở rộng được lúc chạy: thêm từ mới, khóa có chữ hoa phân biệt hoa/thường", () => {
    const before = ttsLexiconSize();
    expect(n("Mở zzqwidget nhé")).toBe("Mở zzqwidget nhé.");
    extendTtsLexicon({ zzqwidget: "quít gét", ZZQ: "dét dét kiu" });
    expect(n("Mở zzqwidget nhé")).toBe("Mở quít gét nhé.");
    expect(n("Dùng ZZQ ngay")).toBe("Dùng dét dét kiu ngay.");
    expect(ttsLexiconSize()).toBe(before + 2);
  });
});

describe("tiếng Anh (nhẹ)", () => {
  const EN: Array<[string, string]> = [
    ["The file is 5MB and takes 250ms at 25°C.", "The file is 5 megabytes and takes 250 milliseconds at 25 degrees Celsius."],
    ["Open https://github.com/a/b and email a.b@gmail.com now.", "Open link to github dot com and email a dot b at gmail dot com now."],
    ["Save to C:\\Users\\An\\notes.txt please.", "Save to file notes dot txt please."],
    ["Open src/core/x.ts please.", "Open file x dot ts please."],
    ["Costs $20 or 50k, up 12%.", "Costs 20 dollars or 50 thousand, up 12 percent."],
    ["Version v1.2.3 is out.", "Version 1 point 2 point 3 is out."],
    ["Press A -> B & C + D @ home #1.", "Press A to B and C plus D at home number 1."],
    ["See (the docs) — it works.", "See, the docs, it works."],
    ["**Bold** and `code` 😊", "Bold and code."],
    ["Speed 60 fps, 3 GHz, 2 GB.", "Speed 60 frames per second, 3 gigahertz, 2 gigabytes."],
  ];
  for (const [a, b] of EN) it(JSON.stringify(a), () => expect(normalizeEnTts(a)).toBe(b));
});

describe("prepareForSpeech: cổng vào duy nhất + công tắc khẩn", () => {
  it("vi: chuẩn hóa đầy đủ; en: nhẹ", () => {
    expect(prepareForSpeech("Có 15 tin lúc 14:30", "vi")).toBe("Có mười lăm tin lúc mười bốn giờ ba mươi phút.");
    expect(prepareForSpeech("Costs $5", "en")).toBe("Costs 5 dollars.");
    expect(prepareForSpeech("Costs $5")).toBe("Costs năm đô la.");
  });
  it(`raw (${TTS_RAW_ENV}=1): nguyên văn, chỉ cắt khoảng trắng đầu/cuối`, () => {
    expect(prepareForSpeech("  Có 15 tin lúc 14:30 😊 ", "vi", { raw: true })).toBe("Có 15 tin lúc 14:30 😊");
    expect(prepareForSpeech("  Notepad ", "en", { raw: true })).toBe("Notepad");
  });
  it("ttsRawFromEnv chỉ bật khi đúng '1'", () => {
    expect(ttsRawFromEnv({ [TTS_RAW_ENV]: "1" })).toBe(true);
    for (const v of [undefined, "", "0", "true", "yes"]) expect(ttsRawFromEnv({ [TTS_RAW_ENV]: v })).toBe(false);
    expect(ttsRawFromEnv({})).toBe(false);
  });
  it("giọng hệ điều hành (os): chỉ dọn ký hiệu, để giọng tự đọc số", () => {
    expect(prepareForSpeech("Xong 😊 lúc 14:30 **nhé** `x`", "vi", { os: true })).toBe("Xong lúc 14:30 nhé x.");
    expect(prepareForSpeech("Xem https://github.com/a/b nhé", "vi", { os: true })).toBe("Xem liên kết github chấm com nhé.");
    expect(prepareForSpeech("Open https://github.com/a/b ok", "en", { os: true })).toBe("Open link github.com ok.");
    expect(prepareForSpeech("Mở A -> B (nhanh)", "vi", { os: true })).toBe("Mở A → B, nhanh.");
  });
});
