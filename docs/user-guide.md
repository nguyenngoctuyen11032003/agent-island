# Hướng dẫn sử dụng Agent Island

Tài liệu này dành cho người dùng cuối: kết nối agent, dùng island hằng ngày, cài đặt, dữ liệu trên máy. Cài đặt và gỡ cài đặt ở [README](../README.md); gặp sự cố xem [Khắc phục sự cố](troubleshooting.md). Dành cho người phát triển: [development.md](development.md).

## Mục lục

- [Kết nối agent](#kết-nối-agent)
- [Chọn provider và model cho trợ lý](#chọn-provider-và-model-cho-trợ-lý)
- [Dùng island](#dùng-island)
- [Không bỏ lỡ tin quan trọng](#không-bỏ-lỡ-tin-quan-trọng)
- [Cửa sổ Cài đặt](#cửa-sổ-cài-đặt)
- [Dữ liệu trên máy](#dữ-liệu-trên-máy)
- [Riêng tư và kết nối mạng](#riêng-tư-và-kết-nối-mạng)

## Kết nối agent

Island biết agent đang làm gì nhờ **hook**: một script nhỏ mà Claude Code hoặc Codex gọi mỗi khi có sự kiện. Cài hook ở **Cài đặt › Trợ lý & Agent**; nếu chưa chắc hook đã chạy, dùng nút kiểm tra ở [Khắc phục sự cố](troubleshooting.md#2-hook-không-hoạt-động).

### Hook Claude Code
Cài ở **Cài đặt › Trợ lý & Agent › Claude Code**, hoặc bằng dòng lệnh. Lệnh có sao lưu và chỉ thêm mục của Agent Island, không ghi đè hook của bạn:
```sh
npm run install-hooks                                      # chỉ theo dõi
node dist/main/cli/index.js install-hooks --permissions    # thêm PermissionRequest để duyệt quyền trên island
npm run uninstall-hooks                                    # gỡ đúng các mục của Agent Island
```
Phiên Claude **đang mở** phải khởi động lại để nhận hook.

Để duyệt quyền trên island, cài hook có `--permissions` **và** bật "Allow / Deny ngay trên island" ở **Cài đặt › Trợ lý & Agent** (mặc định tắt; khi tắt, quyền vẫn được hỏi ở terminal). Island chỉ nhận yêu cầu khi Claude thật sự hỏi: ở chế độ quyền auto/bypass, với `claude -p`, hoặc khi Claude tự cho phép một thao tác thì không có gì để duyệt.

### Hook Codex
1. Vào **Cài đặt › Trợ lý & Agent › Codex**: trang hiện phiên bản Codex, thư mục `$CODEX_HOME` (mặc định `~/.codex`), Node.js và trạng thái hook. Bấm **Cài**. Windows không có Node.js thì hook chạy bằng PowerShell có sẵn (Claude Code cũng vậy). Bật "Duyệt quyền trên island" nếu muốn duyệt quyền Codex trên island.
2. Mở Codex, gõ **`/hooks`** và tin cậy các hook của Agent Island. Việc này chỉ cần làm một lần; Codex không chạy hook chưa được tin cậy.
3. Bấm **Kiểm tra kết nối** để chạy hook thật với chuỗi sự kiện giả. Bốn bước kiểm phải ✓, và một phiên "codex-test" hiện trên island.

Trên Windows, Codex chạy hook qua PowerShell. Hook ghi vào `hooks.json` có sao lưu, gộp với hook của bạn, và bấm Gỡ thì chỉ gỡ đúng mục có dấu `agent-island`. Codex chỉ nhận **cho phép / từ chối** đơn giản: không có "Luôn cho phép", không trả lời câu hỏi. Hết thời gian chờ thì câu hỏi quay về terminal.

## Chọn provider và model cho trợ lý
- Bộ chọn model nằm ngay trong khung trợ lý, chia hai nhóm **Claude** và **Codex**. Mỗi nhóm có mục "Mặc định" (để CLI tự chọn) và các model:
  - Claude: các alias fable, opus, sonnet, haiku;
  - Codex: đọc từ `~/.codex/models_cache.json`.
- Model và provider được nhớ theo từng cuộc trò chuyện. Mức suy nghĩ (effort) chỉ hiện những mức mà model hỗ trợ.
- Model mặc định cho hội thoại mới chỉnh ở **Cài đặt › Trợ lý & Agent & Agent**. Ở đó cũng có thời gian chờ (30–1800 s, mặc định 300) và tuỳ chọn tra web.
- Khi provider đang chọn chưa cài, chưa đăng nhập hoặc hết hạn mức:
  - máy chưa có CLI: bấm **Cài đặt và đăng nhập** ở **Cài đặt › Trợ lý & Agent & Agent** (tải bản chính thức một lần, ~330 MB cho Claude, ~170 MB cho Codex, rồi mở trình duyệt để đăng nhập; không cần terminal);
  - trợ lý hiện lệnh cần chạy (ví dụ `claude auth login`, `codex login`) để bạn copy;
  - nếu provider kia dùng được, hiện thêm nút **Chuyển sang …**.
  - App **không bao giờ tự đổi** provider.
- Trợ lý chạy CLI trong thư mục trung lập `~/.agent-island/assistant-cwd`, không có công cụ ghi hay chạy lệnh:
  - Claude: tắt tool và MCP;
  - Codex: sandbox read-only, `approval_policy=never`. Lưu ý: sandbox read-only của Codex vẫn **đọc** được tệp ngoài thư mục đó.
- Việc bạn nhờ bằng tin nhắn hoặc giọng nói (nhắc việc, hẹn giờ, ghi chú, mở app, giao việc, thao tác trên máy) chạy ngay khi **Tự làm khi được giao** đang bật (mặc định). Đề xuất không có gốc trong lời của bạn (ví dụ do thư hay trang web xúi) vẫn là thẻ chờ bạn bấm **Xác nhận**. Thao tác trên máy thì phiên Điều khiển máy tự mở theo yêu cầu đó (không muốn thì tắt Điều khiển máy trong Cài đặt); việc nguy hiểm vẫn hỏi.
- **Nghe không chắc thì không tự làm:** câu nhỏ, ở xa, nhận dạng yếu hoặc dài bất thường (hay gặp khi ti vi đang mở) chỉ hiện thẻ và trợ lý nói rõ là chưa làm. Lượt do chính bạn bấm phím mở thì câu chỉ dài thôi vẫn được tin.
- **Trả lời thẻ bằng giọng nói**: khi có thẻ đang chờ, nói "đồng ý" hoặc "thôi". Gửi, xóa và trả tiền phải nói kèm loại việc: "đồng ý gửi", "đồng ý xóa", "đồng ý mua". Lệnh nguy hiểm khác và thẻ giao việc phải nói rõ "đồng ý", "xác nhận" hoặc "cho phép". Thẻ mật khẩu, UAC, bảo mật, thẻ quyền bị đánh dấu nguy hiểm hoặc chạm bí mật, công cụ ngoài (MCP) có gửi hoặc xóa, và khi nhiều thẻ quyền cùng chờ thì chỉ bấm nút. "Tiếp tục" chỉ trả lời thẻ tạm dừng. Nếu yêu cầu gần nhất là bằng giọng, trợ lý tự mở một lượt nghe, trừ thẻ mở phiên điều khiển và các thẻ mà một tiếng "đồng ý" trơn là đủ để chạy lệnh hay giao việc (bạn tự bấm mic rồi nói). Chỉ nói được khi khung trợ lý còn đang mở hoặc đang nói trực tiếp: island đã thu về viên thì bấm nút trên thẻ.

## Dùng island

- **Thu gọn:** viên thuốc có chấm màu và số agent theo trạng thái. Khi có agent **chờ bạn** hoặc **xong**, island tự hiện, có âm báo (tắt được). *Chờ* không tự thu lại; *xong* thu lại sau ~6 giây (chỉnh được).
- **Bung:** rê chuột (hoặc bấm; chỉnh ở nhóm Island của Cài đặt, tìm "Rê chuột để bung") để xem danh sách. Bấm một dòng để xem timeline: prompt, từng tool, thời lượng, subagent thụt lề, bước lỗi màu đỏ, số tool, file sửa, token.
- **Nút trên mỗi phiên:**
  - **Focus**: đưa terminal hoặc VS Code lên trên (best-effort);
  - **×**: ẩn dòng;
  - ↗: mở file hoặc URL của bước đó (không bao giờ chạy file).
- **Chuột phải**: menu nhanh (tạm tắt thông báo 30 phút / 1 giờ, cài đặt, thoát).
- **Khi có nhiều phiên (10–20 tab):** mỗi phiên chỉ hiện MỘT trạng thái, xếp *cần bạn* trước, rồi *đang chạy*, *xong*, *rảnh*; subagent gộp vào phiên cha.
  - **Tìm:** gõ `/` hoặc Ctrl+F rồi gõ tên dự án, nhánh, nội dung (không cần dấu).
  - **Sắp xếp và nhóm:** chọn kiểu ở thanh trên bảng (nhớ lại lần sau).
  - **Bàn phím:** mũi tên chọn dòng, phím tắt trên dòng để focus, xem chi tiết, ẩn.
  - **Đánh dấu đã xem hàng loạt, ẩn phiên xong cũ, tạm hoãn một phiên:** tạm hoãn chỉ giữ trong bộ nhớ, tắt app là mất.
  - **Nhảy tới phiên cần bạn:** phím tắt toàn cục (mặc định Ctrl+Alt+Shift+J; đổi ở Cài đặt › Phím tắt) đưa terminal của phiên chờ lâu nhất lên. Windows Terminal chọn đúng tab qua UI Automation; terminal khác chỉ đưa cửa sổ lên. Khi không chắc đúng tab, app KHÔNG đánh dấu "đã xem", báo một thông báo nhỏ và cho chép tên phiên.
  - **Chuông:** tối đa một tiếng mỗi 2 giây dù nhiều phiên cùng xong; tin quan trọng chỉ bị hoãn chứ không mất.
- **Trợ lý biết các agent của bạn:** hỏi "agent nào đang cần tôi?" thì trợ lý thấy mọi phiên cần bạn trước. **Bộ nhớ trợ lý** (Cài đặt › Trợ lý) TẮT mặc định, chỉ lưu những gì bạn tự thêm (tối đa 50 mục × 300 ký tự, mã hoá trên máy). Mỗi lượt làm việc có giới hạn bước và thời gian (mặc định 120 bước / 45 phút) và báo cáo một phần khi chạm giới hạn.
- **Điều khiển máy** (tắt mặc định; bật rồi thì phiên mở khi bạn bấm Bắt đầu, hoặc tự mở khi bạn nhờ một việc cần thao tác máy; không giới hạn thời gian, mở tới khi bạn dừng): trong lúc điều khiển chỉ có con trỏ của trợ lý và bong bóng chat, bấm vào bong bóng là dừng mọi thứ (phím dừng khẩn cấp và Esc hai lần cũng vậy; lúc phiên chỉ đang chờ việc thì Esc hai lần chỉ đóng phiên). Trợ lý đi chuột tới từng mục như người thật. Bạn vẫn dùng chuột được, nó không nhường (muốn nó nhường và tự làm tiếp khi bạn ngừng tay thì bật trong Cài đặt › Điều khiển máy). Việc nguy hiểm hiện thẻ ngay trong bong bóng (Từ chối là mặc định, hết giờ là từ chối); thẻ dài thì cuộn phần giữa để đọc hết trước khi cho phép. Có thêm công cụ đọc/ghi clipboard, chờ một phần tử xuất hiện, bấm/điền qua UI Automation, đọc chữ. Lệnh nguy hiểm vẫn luôn hỏi, và khi dừng app nhả mọi phím đang giữ. Mức mặc định chỉ hỏi việc nguy hiểm (gỡ, xóa, định dạng, gửi, trả tiền, mật khẩu và bảo mật, dòng lệnh, liên kết đáng ngờ). Việc xong thì phiên nghỉ: chạm chuột không làm nó phải nhường.
- **Phím tắt** (đổi ở Cài đặt › Phím tắt). Bộ mặc định tránh các phím Windows và ứng dụng phổ biến đã dùng (Alt+Space, Ctrl+Shift+A, Ctrl+Alt+L…):

  | Việc | Mặc định |
  |---|---|
  | Bung / thu island | Ctrl+Alt+K |
  | Mở trợ lý | Ctrl+Alt+G |
  | Nhảy tới phiên agent cần bạn | Ctrl+Alt+Shift+J |
  | Nói để ra lệnh (mic chỉ mở khi bấm) | Ctrl+Alt+W |
  | Tìm nhanh (launcher) | Ctrl+Alt+Space |
  | Nói chuyện trực tiếp với AI (mic mở liên tục) | Để trống, để không vô tình bật mic; gợi ý Ctrl+Alt+Shift+L |
  | Trò chuyện với AI (bóng) | Ctrl+Alt+Shift+O (bật/tắt và đổi phím ở Cài đặt › Phím tắt) |
  | Nhấn Ctrl hai lần để bung / thu | Tắt; chỉ Windows, cần một tiến trình nền (khoảng 70 MB) |

  - **Giọng nói:** Cài đặt › Phím tắt có "Nói xong làm ngay" và "Tốc độ giọng đọc".
  - **Trò chuyện với AI (bóng):** nhấn phím từ bất kỳ ứng dụng nào → island KHÔNG bung mà hiện một quả cầu (Orb) nhỏ kèm bong bóng phụ đề, mở với **cuộc hội thoại MỚI trống** (không kéo ngữ cảnh cũ; hội thoại cũ vẫn ở danh sách). Có giọng nói thì nghe ngay (trạng thái đang nghe / nghĩ / nói / lỗi hiện rõ, chữ tự mờ dần); không có giọng thì hiện ô nhập gọn (gõ, Enter gửi, Esc đóng). Nhấn phím lần nữa để thu bóng (phiên được lưu); nhấn khi đang Live ở phiên khác thì sang phiên mới, phiên cũ vẫn được lưu. Bấm vào quả cầu để bung khung chat đầy đủ mà Live vẫn chạy; nói "kết thúc đi" thì AI tự dừng và bóng thu lại. Ở Cài đặt › Phím tắt có công tắc bật/tắt, ô ghi phím (cảnh báo nếu trùng phím của Windows hoặc phím đã dùng, nút Đặt lại mặc định / xóa) và tùy chọn "Nghe ngay khi mở bóng".
  - **Duyệt đề xuất ngay trên bong bóng:** khi trợ lý đề xuất một việc (nhắc việc, giao việc cho Claude Code/Codex, mở file, tìm web…), bong bóng hiện nội dung gọn (tối đa 2 dòng) kèm nút **Xác nhận / Bỏ qua / Xem chi tiết**. Đang nghe bằng micro thì chỉ cần nói **“xác nhận”**, **“ok xác nhận”**, **“đồng ý”**, **“làm đi”** để duyệt và chạy luôn; nói **“bỏ qua”**, **“thôi”**, **“hủy”** để bỏ (gõ các câu đó ở ô nhập gọn cũng được). Việc nhạy cảm (giao agent, mở file, tìm web) chỉ duyệt khi bạn nói rõ động từ duyệt; chỉ nói “ok” thì chỉ duyệt được việc an toàn như nhắc việc, hẹn giờ, ghi chú.
  - Trong khung trợ lý: Ctrl+/ mở bộ chọn model, Ctrl+Shift+M nói để nhập chữ. Esc thu island lại.
  - Phím bị ứng dụng khác chiếm thì Cài đặt báo rõ phím nào không đăng ký được.
  - Cập nhật từ bản cũ: nếu bạn chưa từng tự đặt phím nào thì app điền bộ mặc định trên một lần; đã tự đặt dù chỉ một phím thì giữ nguyên lựa chọn của bạn.
- **Dock** chỉ hiện tab khi có lý do: module đang bật, có dữ liệu. Sắp xếp và ẩn tab ở Cài đặt (mục "Tab trên island").
- **Lịch sử 24 giờ:** mục "Lịch sử" trong danh sách, có nút xoá.

**Hiệu ứng Venom.** Bật ở Cài đặt › Giao diện (mặc định tắt): đưa chuột lại gần viên thuốc thu nhỏ, những sợi nhớt đen vươn ra đón con trỏ. Sợi không chặn chuột. Nó tự tắt khi bạn giảm chuyển động, tiết kiệm pin, dùng tương phản cao, xem toàn màn hình, chơi game hoặc khi trợ lý đang điều khiển máy. Bật hiệu ứng làm app tốn thêm CPU trong lúc sợi đang động.

**Thú cưng theo chuột.** Bật ở Cài đặt › Giao diện › Thú cưng và con trỏ (mặc định tắt). Có ba con, mỗi con một tính:

- **Mèo đen** lanh lẹ, điềm tĩnh: chuột đi là đi theo, tới nơi thì ngồi xuống cạnh con trỏ; bấm chuột thì vỗ vào điểm bấm; hay chải chuốt, rình rồi vồ; bị bấm dồn thì cụp tai và bỏ ra xa.
- **Chó con** nồng nhiệt: thấy là chạy theo, vẫy đuôi theo mức vui, thè lưỡi, cúi mời chơi; bấm chuột cũng vỗ như mèo; giận chóng quên.
- **Umbra** là khối nhớt đen biết săn mồi: dò bằng tua rồi mới lao tới, thân thì quấn quanh con trỏ, ngủ thì tan thành vũng.

Thú cưng không bao giờ chặn cú bấm. Chuột đi hướng nào mèo và chó cũng theo ngay phía sau: đi lên thì đứng dưới con trỏ và quay lưng lại, đi xuống thì đứng phía trên; Umbra đứng bên cạnh. Khi bạn gõ chữ nó ngồi yên và im tiếng (nếu ứng dụng không giấu con trỏ lúc gõ, thú cưng ngủ rồi thì vẫn có tiếng ngủ khẽ). Cỡ luôn đúng như bạn chỉnh (50–200%), không tự to nhỏ. Chỉnh được màu mắt, số tua, chỗ đứng (theo chuột hoặc nằm góc) và tiếng (tắt, nhỏ, đầy đủ; mặc định tắt). Lúc ngủ, mèo gừ và thở khe khẽ, chó thở đều; ngủ chừng một phút thì im hẳn. Bật **Dùng thú cưng làm con trỏ** thì chuột đi tới đâu thú cưng bị kéo sát theo tới đó, còn con trỏ Windows chỉ còn một bóng tròn nhỏ, mờ, nằm đúng điểm bấm (ở ô chữ và mép cửa sổ thì bóng dài ra theo hướng kéo); lắc chuột thật mạnh thì thú cưng choáng, nằm lại một lúc rồi chạy về với con trỏ. Con trỏ cũ trở lại khi bạn tắt công tắc, tắt thú cưng, cho nó nằm góc, thoát app, cả khi app sập; lúc thú cưng ẩn vì có ứng dụng toàn màn hình hay trợ lý đang điều khiển máy cũng vậy. Ứng dụng tự vẽ con trỏ riêng (một số game, phần mềm vẽ) thì vẫn hiện con trỏ của nó. Khi con trỏ vào menu Start hay ô Tìm kiếm, thú cưng mờ đi; ra khỏi đó thì nó trở lại (thú cưng đang nằm góc thì ở yên).

## Không bỏ lỡ tin quan trọng

Cần module **Thông báo** bật và phần chép thông báo Windows đã được đồng ý (bước "Không bỏ lỡ tin nhắn công việc" trong hướng dẫn làm quen, hoặc Cài đặt › Thông báo). Cài đặt nằm trong nhóm "Không bỏ lỡ tin quan trọng" của trang đó.

- **App hoặc người gửi ưu tiên:**
  - Mặc định trống; có gợi ý Teams, Outlook, Zalo, Slack.
  - Mỗi mục là tên app như Windows hiển thị ("Teams" khớp "Microsoft Teams") hoặc tên người gửi trong tiêu đề thông báo.
  - Không phân biệt hoa thường và dấu, khớp trọn cụm từ ("Teams" không khớp "Steamship").
  - Không dò trong nội dung tin, nên người khác nhắc tên ai đó không làm tin thành ưu tiên.
- **Tin ưu tiên vượt Không làm phiền** (mặc định bật): tin ưu tiên vẫn bung lên island khi Không làm phiền, đang tập trung hay đang họp, và hiện lâu hơn (10 giây so với 6 giây). Đang họp hoặc tập trung thì chỉ hiện tên app kèm "Tin ưu tiên", không hiện nội dung. Tắt mục này thì tin ưu tiên cũng chỉ được đếm như tin thường.
- **Tin thường lúc Không làm phiền** không bung, chỉ được đếm: viên thuốc hiện "N tin chờ".
- **Tóm tắt tin bị lỡ** (mặc định bật): khi hết tập trung, họp hay Không làm phiền, island hiện một lần "Bạn có N tin…" kèm tối đa 3 nguồn; bấm để mở tab Thông báo. Bộ đếm chỉ giữ số tin và tên app, không giữ nội dung.
- **Nhắc việc vượt Không làm phiền** (mặc định bật): nhắc việc bạn tự đặt qua trợ lý vẫn hiện đúng giờ.
- **Nhắc họp** (module Lịch): bung nhắc trước giờ họp theo số phút đã đặt (mặc định 5). Từ 2 phút trước giờ họp, với sự kiện bận hoặc có link họp, lời nhắc lên mức 4: vượt Không làm phiền và Tập trung, có đếm ngược, nút **Tham gia** và **Bỏ qua** ngay trên island, giữ đến khi bạn bấm.
- **Hành động nhanh trên thông báo:**
  - **Chép mã:** khi tin có mã OTP hoặc mã xác thực. App loại số tiền, số điện thoại và ngày giờ. Mã chỉ nằm ở tiến trình chính, không gửi xuống giao diện; bị che sau 10 phút; tự xoá khỏi clipboard sau 60 giây và không vào lịch sử clipboard của island. Lưu ý: lịch sử clipboard của Windows (Win+V) vẫn có thể giữ lại mã.
  - **Nhắc lại sau 15 phút:** gỡ tin khỏi island rồi hiện lại như tin mới. Toast của Windows vẫn giữ trong trung tâm thông báo. Chỉ giữ trong bộ nhớ: tắt module hoặc thoát app thì mất.
  - **Mở:** mở app gửi tin.

## Cửa sổ Cài đặt

Mở bằng chuột phải vào island (hoặc biểu tượng ở khay hệ thống) › Cài đặt. Thanh bên có 8 trang:

| Trang | Trong đó có |
|---|---|
| Chung | Ngôn ngữ, màn hình hiển thị, khởi động cùng Windows, pin và hiệu năng, sao lưu và đặt lại |
| Giao diện | Chủ đề, kính lỏng, hành vi và vị trí island, Island thông minh, hồ sơ ngữ cảnh |
| Tính năng | Công tắc từng tính năng; tùy chọn nằm ngay dưới công tắc (bấm **Tùy chọn**); Công cụ và Điều khiển máy |
| Thông báo | Thông báo, Peeks / toàn màn hình / lời bài hát, Hộp thư |
| Trợ lý & Agent | Kết nối và model, giọng nói, Claude Code, Codex, agent khác, từ xa |
| Phím tắt | Toàn bộ phím tắt |
| Riêng tư | Kết nối mạng, dữ liệu, quyền Windows |
| Giới thiệu | Phiên bản, cập nhật, và mục **Nâng cao** thu gọn (cổng, nhật ký, sức khỏe, khắc phục sự cố) |

- Ô tìm kiếm ở đầu cửa sổ tìm được cả chữ không dấu. Dòng "Mặc định: …" chỉ hiện khi giá trị đã đổi; nút đặt lại chỉ đặt lại trang hoặc khối đang xem.
- Các module mới (Lịch, Điều khiển, Peeks, Thông báo, Lời bài hát, Cập nhật, Codex) mặc định **tắt**; bật ở **Cài đặt › Tính năng**. Module lỗi tự tắt và hiện ⚠, module khác vẫn chạy.
- Cửa sổ co theo màn hình; hẹp thì thanh bên thu thành cột icon.

## Dữ liệu trên máy

Mọi dữ liệu nằm trong `~/.agent-island/`:

| Tệp | Nội dung |
|---|---|
| `config.json`, `token` | Cài đặt và token server |
| `spool.ndjson` | Sự kiện hook khi app tắt, có xoay vòng |
| `sessions.json` | Phiên agent, mã hoá bằng khoá Windows của bạn (`AIENC1:…`) |
| `conversations.json`, `chats.json` | Hội thoại trợ lý, mã hoá như trên |
| `vault.key` | Khoá dữ liệu, được Windows (DPAPI) bảo vệ; **đừng xoá** khi chưa sao lưu |
| `calendars.json` | Link lịch, đã mã hoá |
| `lyrics/` | Cache lời bài hát |
| `logs/` | Log xoay vòng, đã che bí mật |
| `hook.js`, `codex-hook.js`, `hook.ps1` | Bản chép của hook (`hook.ps1` dùng khi máy không có Node.js) |

Phiên và hội thoại chỉ mở được khi đăng nhập đúng tài khoản Windows này. Nếu chuyển sang tài khoản/máy khác (hoặc mất `vault.key`), app **không xoá gì**: tệp không đọc được được giữ lại với tên `*.unreadable-<số>` cạnh tệp gốc, app khởi động trống. Mỗi lần mở, app tự thử mở lại các tệp đó; khoá nào mở được thì hội thoại và trí nhớ được gộp vào dữ liệu hiện tại (không ghi đè hội thoại mới hơn) và tệp đổi tên thành `*.recovered-<số>`. Nếu bạn còn bản sao lưu của `%APPDATA%\Agent Island\Local State` từ lúc đó, chép nó vào `~/.agent-island/key-rescue/` rồi mở lại app. Tệp `.bak` chữ thường của bản cũ chỉ còn tồn tại tới lần ghi sao lưu kế tiếp. **Xuất dữ liệu** (Cài đặt › Riêng tư) cho ra bản chữ thường đọc được để mang sang máy khác: hãy giữ thư mục đó ở nơi an toàn.

Prompt và lệnh chỉ lưu tối đa 80 ký tự; tắt hẳn được trong Cài đặt. Khi gỡ cài đặt, trình gỡ hỏi có xoá thư mục này không (mặc định giữ).

**Nguồn dữ liệu của Claude Code**, đã kiểm trên máy thật với 2.1.347:
- Payload hook: `session_id`, `transcript_path`, `cwd`, `hook_event_name`, `tool_name`, `tool_input`…
- Biến môi trường `CLAUDE_CODE_ENTRYPOINT` (`cli`, `claude-vscode`) và `CLAUDE_PID`.
- Transcript `~/.claude/projects/*/<id>.jsonl`: chỉ đọc tăng dần để lấy token và tiêu đề.

**Nguồn dữ liệu của Codex:**
- Payload hook có `agent:"codex"`.
- Giới hạn dùng đọc từ phần đuôi rollout mới nhất trong `~/.codex/sessions`: **chỉ các con số**, không đọc nội dung hội thoại.

## Riêng tư và kết nối mạng

Không telemetry. Server nội bộ chỉ bind `127.0.0.1`, bắt buộc token và từ chối request có `Origin`. Mọi tham số IPC được kiểm ở main. Tiến trình con chạy bằng mảng tham số, không nối chuỗi shell. Bí mật (khoá `sk-…`, `Bearer`, `KEY=`, `--password`, `user:pass@`…) được che trước khi hiển thị, lưu hay ghi log.

App **chỉ ra mạng trong các trường hợp dưới đây**, mỗi trường hợp gắn với một việc bạn bật hoặc bấm. Trang "Dữ liệu của bạn" trong Cài đặt › Riêng tư liệt kê lại từng mục.

| Khi nào | Gửi tới | Gửi gì |
|---|---|---|
| Bạn hỏi trợ lý | Anthropic (qua `claude` CLI) hoặc OpenAI (qua `codex` CLI) đã đăng nhập trên máy bạn; hoặc `api.anthropic.com` nếu bạn dùng API key riêng | Câu hỏi, lịch sử hội thoại đang mở, tên dự án, trạng thái agent nếu bạn bật "Kèm trạng thái agent", và các sự kiện lịch 48 giờ tới khi module Lịch bật và câu hỏi nói về lịch (đã che bí mật, theo chế độ riêng tư). Tính vào gói hoặc hạn mức của bạn. |
| Bạn bật "Cho phép tra web" của trợ lý (mặc định tắt) | Provider tự tra web từ phía họ | Nội dung tìm kiếm do model tự tạo từ câu hỏi |
| Launcher hoặc thẻ trợ lý mở tìm web | Trình duyệt mở `duckduckgo.com` | Từ khoá tìm kiếm |
| Lịch (module bật, bạn dán link) | Máy chủ lịch trong link iCal (Google, Outlook, iCloud…) | Một yêu cầu `GET` tới link của bạn |
| Lời bài hát (module bật **và** bạn đồng ý) | `lrclib.net` | Tên bài, nghệ sĩ, thời lượng |
| Kiểm tra cập nhật (module bật hoặc bấm "Kiểm tra ngay") | GitHub Releases | Không gửi dữ liệu của bạn; chỉ tải `latest.json` và trình cài |
| Lần đầu dùng giọng nói | GitHub (whisper.cpp), Hugging Face (mô hình nhận dạng, giọng đọc Piper) | Không gửi dữ liệu của bạn; chỉ tải tệp, có kiểm SHA-256 |
| Bạn tạo liên kết cho điện thoại (duyệt quyền, gửi tệp từ Kệ) | Mạng nội bộ của bạn, không ra Internet | Trang duyệt hoặc tệp bạn chọn. Duyệt quyền: chỉ nghe khi đã ghép thiết bị, HTTPS tự ký, mã ghép dùng một lần hết hạn sau 2 phút (xem `docs/pairing-threat-model.md`). Gửi tệp từ Kệ: liên kết 10 phút |
| Bạn bật "Môi trường từ xa" trong Cài đặt › Trợ lý & Agent | Chỉ trên máy này: 127.0.0.1 (WSL mirrored, `ssh -R`, container) và, riêng WSL NAT, MỘT địa chỉ riêng của giao diện ảo vEthernet (WSL). Không bao giờ 0.0.0.0 hay LAN | Sự kiện hook của agent chạy trong môi trường đó (lệnh, tên dự án, yêu cầu duyệt). Xác thực bằng token riêng mỗi môi trường, thu hồi được; mặc định TẮT |

Giọng nói được nhận dạng **trên máy** (whisper.cpp), không gửi âm thanh đi đâu. Thông báo Windows được chép (nếu bạn đồng ý) chỉ giữ trong bộ nhớ.

Chính sách đầy đủ (song ngữ): [`docs/privacy.md`](privacy.md). Trang **Cài đặt › Riêng tư & dữ liệu** liệt kê lại từng kết nối và cho phép xuất hoặc xóa dữ liệu của bạn.
