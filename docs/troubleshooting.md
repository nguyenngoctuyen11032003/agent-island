# Khắc phục sự cố

Trang này đi cùng trang **Cài đặt › Giới thiệu › Nâng cao › Khắc phục sự cố** trong app (nằm ngay dưới "Sức khỏe & chẩn đoán"). Mỗi mục bên dưới có một nút **Kiểm tra tự động** chạy thật trên máy bạn, rồi cho biết app thấy gì và cách sửa. Bạn có thể đọc tài liệu này trước, hoặc mở thẳng trang trong app và bấm nút.

![Trang Khắc phục sự cố sau khi bấm "Kiểm tra tất cả"](img/troubleshooting-vi.png)

*Ảnh chụp thật từ một lần chạy trên máy phát triển. Trong lần chụp này ba phím tắt bị báo "không đăng ký được" vì một bản Agent Island khác đang chạy trên cùng máy đang giữ chúng; máy của bạn sẽ cho kết quả khác.*

## Các nút trong app

- **Kiểm tra tất cả** chạy lần lượt cả năm mục. Dòng tóm tắt hiện số mục đã kiểm, số vấn đề và số điều nên xem.
- **Kiểm tra tự động** (mỗi mục) chạy riêng mục đó; sau khi chạy nút đổi thành **Kiểm tra lại**. Mỗi mục ghi giờ kiểm và thời gian chạy.
- Mỗi kết quả có một mức: **Ổn**, **Lưu ý**, **Cần xem** hoặc **Có vấn đề**, kèm dòng **Cách sửa** khi cần hành động.
- Nút **Mở …** dưới kết quả đưa bạn tới đúng trang Cài đặt của app hoặc đúng trang Cài đặt Windows liên quan. Nút **Đưa island về đúng màn hình** là nút sửa thật duy nhất: nó yêu cầu island đặt lại vị trí rồi kiểm lại.

Trong các bảng bên dưới, phần trong ngoặc nhọn như `{exe}` là chỗ app điền giá trị thật (tên ứng dụng, cổng, tên phím tắt…). Cột **Mã** là mã nội bộ của từng phát hiện, hữu ích khi báo lỗi.

## Quyền riêng tư của việc kiểm tra

- Mọi phép kiểm chạy trên máy bạn và **không gửi gì ra mạng**. Phép dò cổng chỉ nối vào `127.0.0.1`.
- Mục *Thông báo không hiện* gửi **một** thông báo thử lên island của chính bạn (có ghi chú trên trang).
- Mục *Game hoặc toàn màn hình chặn island* nhìn một lần xem ứng dụng nào đang ở phía trước và có toàn màn hình không; tên ứng dụng chỉ nằm trong kết quả đang hiện trên màn hình, **không được ghi lại**.
- Các phép kiểm **không đổi cài đặt** của app hay của Windows. Việc duy nhất app tự làm là nút **Đưa island về đúng màn hình**.

## 1. Thông báo không hiện

**Triệu chứng:** đang chờ tin từ Zalo, Teams… mà island không bung, hoặc không thấy thông báo nào.

**Nút kiểm tra làm gì:** gửi một thông báo thử tới trung tâm thông báo của island; kiểm tra module Thông báo có bật không; hỏi Windows xem thông báo có đang bị giấu (Không làm phiền / Focus Assist, ứng dụng toàn màn hình hoặc trình chiếu); kiểm tra Windows có cho island đọc thông báo không; xem bạn có đang tạm tắt thông báo, đang họp hoặc đang tập trung; kiểm tra các nguồn Hộp thư đang lỗi.

| Mã | Mức | App báo | Cách sửa |
| --- | --- | --- | --- |
| `moduleError` | Có vấn đề | Module đang ở trạng thái lỗi: {error} | Mở Sức khỏe & chẩn đoán để xem chi tiết, rồi tắt và bật lại module ở Cài đặt › Tính năng. |
| `moduleOff` | Cần xem | Module Thông báo đang tắt nên island không nhận thông báo nào. | Bật module Thông báo ở Cài đặt › Thông báo. |
| `testOk` | Ổn | Thông báo thử đã tới trung tâm thông báo của island (hãy nhìn dòng vừa hiện trên island). | — |
| `testFail` | Có vấn đề | Thông báo thử không tới được trung tâm thông báo của island. | Tắt rồi bật lại module Thông báo. Nếu vẫn lỗi, xuất gói chẩn đoán ở mục Sức khỏe & chẩn đoán. |
| `dndManual` | Cần xem | Bạn đang tạm tắt thông báo (Không làm phiền): thông báo thường chỉ được đếm, không bung ra. | Bấm chuột phải biểu tượng Agent Island ở khay hệ thống rồi chọn Bật lại thông báo. |
| `dndHost` | Lưu ý | Một module đang giữ Không làm phiền (đang họp, đang gọi hoặc đang tập trung). | — |
| `focusSession` | Lưu ý | Đang trong phiên tập trung: thông báo thường bị nuốt hoặc chỉ được đếm. | — |
| `focusAssist` | Cần xem | Windows đang bật Không làm phiền (Focus Assist): thông báo của các ứng dụng khác bị giấu, kể cả thông báo Windows mà island chép. | Mở Cài đặt Windows › Hệ thống › Thông báo và tắt Không làm phiền (hoặc cho phép các ứng dụng bạn cần). |
| `winFullscreen` | Lưu ý | Windows đang thấy một ứng dụng toàn màn hình hoặc trình chiếu nên tạm giấu thông báo hệ thống. | — |
| `winBusy` | Lưu ý | Windows đang coi ứng dụng phía trước là ứng dụng bận (thường là toàn màn hình). | — |
| `winAccepts` | Ổn | Windows đang cho hiện thông báo (không ở chế độ Không làm phiền). | — |
| `qnsUnknown` | Lưu ý | Không đọc được trạng thái Không làm phiền của Windows (phần này được bỏ qua). | — |
| `accessOk` | Ổn | Windows cho phép island đọc thông báo. | — |
| `accessDenied` | Có vấn đề | Windows đang CHẶN island đọc thông báo (quyền truy cập thông báo bị từ chối). | Mở Cài đặt Windows › Quyền riêng tư & bảo mật › Thông báo và bật cho phép ứng dụng truy cập thông báo của bạn. |
| `accessUnspecified` | Cần xem | Windows chưa cấp quyền đọc thông báo cho island. | Mở trang quyền, bật quyền cho Agent Island rồi quay lại bấm Kiểm tra lại. |
| `accessError` | Cần xem | Phần đọc thông báo Windows gặp lỗi. | Tắt rồi bật lại “Chép thông báo Windows” ở Cài đặt › Thông báo; xem thêm mục Sức khỏe & chẩn đoán. |
| `accessPending` | Lưu ý | Phần đọc thông báo Windows đang khởi động hoặc chưa chạy. | — |
| `mirrorOff` | Lưu ý | Island không chép thông báo của các ứng dụng khác (Zalo, Teams…) vì phần này đang tắt. | Bật ở Cài đặt › Thông báo (cần bạn đồng ý quyền riêng tư). |
| `sourceBad` | Cần xem | Nguồn hộp thư “{label}” đang {status}. | Mở Cài đặt › Thông báo › Hộp thư để xem nguyên nhân và cách sửa của nguồn đó. |
| `privacyBody` | Lưu ý | Chế độ riêng tư đang bật: island chỉ hiện tên ứng dụng, không hiện nội dung thông báo. | — |

**Sửa bằng tay:**

1. Bật module **Thông báo** và phần chép thông báo Windows ở Cài đặt › Thông báo (phần này tắt mặc định và cần bạn đồng ý).
2. Mở Cài đặt Windows › Hệ thống › Thông báo và tắt **Không làm phiền** (hoặc cho phép từng ứng dụng bạn cần).
3. Mở Cài đặt Windows › Quyền riêng tư & bảo mật › Thông báo và cho phép ứng dụng truy cập thông báo.
4. Quay lại trang này, bấm **Kiểm tra lại**.

Giới hạn: Windows không cho trả lời hay bấm nút thay ứng dụng khác; bấm thông báo trên island chỉ mở ứng dụng đã gửi nó.

## 2. Hook không hoạt động

**Triệu chứng:** chạy Claude Code hoặc Codex mà island không thấy phiên nào.

**Nút kiểm tra làm gì:** đọc cấu hình hook của từng agent đang hỗ trợ và cho biết đã cài chưa, có đúng phiên bản chưa; dò xem có Node.js không (hook là script Node; Windows không có Node.js thì hook của Claude Code và Codex chạy bằng PowerShell); thử nối vào máy chủ nhận hook ở `127.0.0.1` và cổng đang cấu hình; xem tệp spool (`spool.ndjson`) có sự kiện kẹt không; cho biết lần cuối island nhận sự kiện từ agent. Agent nào chưa thấy lệnh trên PATH thì được gộp thành một dòng "Lưu ý" và bỏ qua, vì bạn vẫn có thể dùng agent đó qua tiện ích VS Code hoặc ứng dụng.

| Mã | Mức | App báo | Cách sửa |
| --- | --- | --- | --- |
| `moduleError` | Có vấn đề | Module đang ở trạng thái lỗi: {error} | Mở Sức khỏe & chẩn đoán để xem chi tiết, rồi tắt và bật lại module ở Cài đặt › Tính năng. |
| `agentsOff` | Cần xem | Module Agent đang tắt nên island không hiển thị các agent. | Bật module Agent ở Cài đặt › Tính năng. |
| `serverDown` | Có vấn đề | Máy chủ nhận sự kiện hook không nghe ở cổng {port}. | Đổi cổng ở Cài đặt › Giới thiệu › Nâng cao rồi khởi động lại app. Hook đọc cổng từ config.json nên không cần cài lại. |
| `serverOk` | Ổn | Máy chủ nhận hook đang nghe ở cổng {port}. | — |
| `nodeMissing` | Có vấn đề | Không tìm thấy Node.js trên PATH: hook là script Node nên sẽ không chạy. | Cài Node.js bản mới (nodejs.org; bản 22 trở lên là bản được kiểm thử), mở lại terminal rồi bấm Cài lại hook ở trang Trợ lý & Agent. Trên Windows, riêng Claude Code và Codex chỉ cần bấm Cài lại: hook sẽ chạy bằng PowerShell. |
| `nodeFallback` | Lưu ý | Không có Node.js: hook của Claude Code và Codex chạy bằng PowerShell có sẵn của Windows. | — |
| `agentError` | Cần xem | Không đọc được cấu hình hook của {name}: {error} | Mở trang Trợ lý & Agent. Nếu tệp cấu hình bị hỏng JSON, hãy sửa tay rồi bấm Cài. |
| `hookOutdated` | Cần xem | Hook của {name} là bản cũ (đường dẫn hoặc phiên bản đã đổi). | Mở trang Trợ lý & Agent và bấm Cài lại. Phiên agent đang mở cần khởi động lại để nhận hook mới. |
| `hookOk` | Ổn | Hook của {name} đã cài và đúng phiên bản. | — |
| `agentNotFound` | Lưu ý | Chưa thấy lệnh của {name} trên PATH (bỏ qua). Nếu bạn dùng qua tiện ích VS Code hoặc ứng dụng, vẫn nên cài hook ở trang Trợ lý & Agent. | — |
| `hookMissing` | Cần xem | Chưa cài hook cho {name}. | Mở trang Trợ lý & Agent và bấm Cài. Phiên agent đang mở cần khởi động lại. |
| `spool` | Cần xem | Có khoảng {kb} KB sự kiện hook đang xếp hàng: hook từng không gửi được cho app (app tắt, sai cổng hoặc sai token). | Kiểm tra cổng ở trên. Sự kiện xếp hàng sẽ được đọc lại khi app khởi động lần sau. |
| `noEvents` | Lưu ý | Chưa nhận sự kiện nào từ agent kể từ lúc app mở. | — |
| `lastEvent` | Ổn | Sự kiện gần nhất từ agent cách đây {min} phút; {live} phiên đang mở. | — |

**Sửa bằng tay:**

1. Mở **Cài đặt › Trợ lý & Agent**, bấm **Cài** (hoặc Cài lại) cho agent bạn dùng. Phiên đang mở phải khởi động lại để nhận hook.
2. Với Codex: sau khi cài, mở Codex, gõ `/hooks` và tin cậy các hook của Agent Island (một lần).
3. Chưa có Node.js: trên Windows, bấm Cài lại cho Claude Code và Codex (hook sẽ chạy bằng PowerShell). Agent khác cần Node.js bản mới (bản 22 trở lên là bản được kiểm thử); cài xong mở lại terminal.
4. Spool phình lên: hook từng gửi không được cho app (app tắt, sai cổng, sai token). Sự kiện được đọc lại ở lần mở app sau; đừng xóa tay trừ khi bạn chắc không cần.
5. Cổng bị chiếm: đổi cổng ở Cài đặt › Giới thiệu › Nâng cao, rồi khởi động lại app. Hook đọc cổng từ `config.json` nên không cần cài lại.
6. Muốn kiểm sâu hơn: **Cài đặt › Giới thiệu › Nâng cao › Sức khỏe & chẩn đoán** có gói chẩn đoán (đã che bí mật) để đính kèm khi báo lỗi.

## 3. Island ở sai màn hình

**Triệu chứng:** island nằm ở màn hình phụ, nằm ngoài màn hình sau khi rút màn hình hoặc đổi độ phân giải, hoặc không nằm ở màn hình bạn đã chọn.

**Nút kiểm tra làm gì:** đọc danh sách màn hình mà Windows báo, so với màn hình bạn chọn ở Cài đặt, và xem tâm cửa sổ island có nằm trong một màn hình thật không.

| Mã | Mức | App báo | Cách sửa |
| --- | --- | --- | --- |
| `islandGone` | Có vấn đề | Cửa sổ island không tồn tại. | Thoát rồi mở lại Agent Island. |
| `noDisplays` | Lưu ý | Không đọc được danh sách màn hình. | — |
| `offscreen` | Có vấn đề | Island đang nằm ngoài mọi màn hình (có thể màn hình đã bị rút hoặc đổi độ phân giải). | Bấm Đưa island về đúng màn hình. |
| `chosenMissing` | Cần xem | Màn hình bạn đã chọn không còn; island đang dùng {now}. | Cắm lại màn hình đó, hoặc chọn màn hình khác ở Cài đặt › Chung › Màn hình hiển thị. |
| `movedAway` | Cần xem | Island đáng lẽ ở {expected} nhưng đang ở {actual}. | Bấm Đưa island về đúng màn hình. |
| `onCursorDisplay` | Ổn | Island đang ở {name} (đi theo màn hình có chuột), {w}×{h}, tỉ lệ {scale}%. | — |
| `placedOk` | Ổn | Island đang ở {name}, {w}×{h}, tỉ lệ {scale}%. | — |
| `manyDisplays` | Lưu ý | Máy có {n} màn hình: {list} (dấu * là màn hình chính). | Đổi màn hình của island ở Cài đặt › Chung › Màn hình hiển thị; đổi cách sắp xếp màn hình ở Cài đặt Windows. |
| `islandHidden` | Lưu ý | Island đang ẩn lúc này (nhường chỗ cho ứng dụng toàn màn hình, ẩn khi chụp màn hình hoặc do bạn tạm ẩn). | — |

**Nút sửa:** **Đưa island về đúng màn hình** yêu cầu island tính lại vị trí rồi app tự kiểm lại.

**Sửa bằng tay:** chọn màn hình ở **Cài đặt › Chung › Màn hình hiển thị**. Nếu màn hình bạn chọn đã bị rút, cắm lại hoặc chọn màn hình khác. Cách sắp xếp màn hình đổi ở Cài đặt Windows › Hệ thống › Màn hình.

## 4. Trùng phím tắt

**Triệu chứng:** bấm phím tắt mà không có gì xảy ra.

**Nút kiểm tra làm gì:** với từng phím tắt toàn cục đang bật, kiểm tra tổ hợp có hợp lệ không, có hai chức năng trùng nhau không, và hỏi Windows xem tổ hợp đó có đang được đăng ký cho Agent Island không. Nếu không, tức là một ứng dụng khác (thường là trình chụp màn hình, bộ gõ, công cụ ghi hình) đang giữ nó. Chức năng "Nhấn Ctrl hai lần" không phải phím tắt toàn cục nên không bao giờ trùng.

| Mã | Mức | App báo | Cách sửa |
| --- | --- | --- | --- |
| `invalid` | Có vấn đề | Phím tắt “{key}” có giá trị không hợp lệ: {acc}. | Đặt lại tổ hợp ở Cài đặt › Phím tắt. |
| `duplicate` | Có vấn đề | “{a}” và “{b}” dùng cùng tổ hợp {acc}: chỉ một trong hai hoạt động. | Đổi một trong hai tổ hợp ở Cài đặt › Phím tắt. |
| `taken` | Có vấn đề | {acc} (“{key}”) không đăng ký được vì ứng dụng khác đang dùng tổ hợp này. | Chọn tổ hợp khác ở Cài đặt › Phím tắt, hoặc đóng ứng dụng đang chiếm phím (thường là trình chụp màn hình hoặc bộ gõ). |
| `notRegistered` | Cần xem | {acc} (“{key}”) hiện chưa được đăng ký với Windows. | Đặt lại tổ hợp ở Cài đặt › Phím tắt. Nếu vẫn vậy, khởi động lại app. |
| `registeredOk` | Ổn | {n} phím tắt đã đăng ký với Windows. | — |
| `noHotkeys` | Lưu ý | Không có phím tắt toàn cục nào đang bật. | — |
| `doubleCtrl` | Lưu ý | Nhấn Ctrl hai lần đang bật (dùng một tiến trình riêng, không phải phím tắt toàn cục nên không thể trùng). | — |

**Sửa bằng tay:** mở **Cài đặt › Phím tắt**, đặt tổ hợp khác (bộ mặc định đã tránh các phím Windows và ứng dụng phổ biến), hoặc đóng ứng dụng đang giữ phím.

Lưu ý khi thử trên một máy có nhiều bản Agent Island cùng chạy (ví dụ bản đã cài và bản chạy từ mã nguồn): chúng tranh nhau cùng tổ hợp, nên bản chạy sau sẽ báo "không đăng ký được".

## 5. Game hoặc toàn màn hình chặn island

**Triệu chứng:** island biến mất khi xem video hoặc chơi game; hoặc ngược lại, island đè lên ứng dụng toàn màn hình.

**Nút kiểm tra làm gì:** dò một lần ứng dụng đang ở phía trước (không ghi lại), xem nó có toàn màn hình không, rồi đối chiếu với việc island đang nhường chỗ hay không, kèm công tắc "Ẩn khi ứng dụng khác toàn màn hình" (Cài đặt › Giao diện › Island thông minh, mặc định tắt), danh sách ngoại lệ và chế độ Island thông minh (orb, tự ẩn).

| Mã | Mức | App báo | Cách sửa |
| --- | --- | --- | --- |
| `probeFail` | Cần xem | Không dò được ứng dụng đang ở phía trước (PowerShell bị chặn hoặc quá chậm). | Kiểm tra PowerShell có chạy được không (chính sách bảo mật hoặc phần mềm diệt virus); xem mục Sức khỏe & chẩn đoán. |
| `yielding` | Lưu ý | Island đang nhường chỗ vì {exe} đang toàn màn hình. Thoát toàn màn hình thì island tự hiện lại. | — |
| `mediaExempt` | Lưu ý | {exe} (trình duyệt/trình phát video) đang toàn màn hình; island vẫn hiện vì “Cả trình duyệt và trình phát video” đang tắt (mặc định). | — |
| `excepted` | Lưu ý | {exe} đang toàn màn hình nhưng nằm trong danh sách ngoại lệ nên island không nhường chỗ. | — |
| `exclusiveAvoidOff` | Cần xem | {exe} đang toàn màn hình độc quyền (game Direct3D hoặc trình chiếu) nhưng “Ẩn khi ứng dụng khác toàn màn hình” đang tắt: island có thể bị che hoặc đè lên ứng dụng. | Bật “Ẩn khi ứng dụng khác toàn màn hình” ở Cài đặt › Giao diện › Island thông minh (mặc định tắt: island luôn hiện). |
| `avoidOff` | Lưu ý | {exe} đang toàn màn hình; island vẫn hiện vì “Ẩn khi ứng dụng khác toàn màn hình” đang tắt (mặc định). | Bật “Ẩn khi ứng dụng khác toàn màn hình” ở Cài đặt › Giao diện › Island thông minh (mặc định tắt: island luôn hiện). |
| `exclusiveNotYielding` | Cần xem | {exe} chạy toàn màn hình độc quyền nhưng island chưa nhường chỗ (có thể game ở màn hình khác với island). | Windows không cho cửa sổ nào hiện lên trên game toàn màn hình độc quyền. Đổi game sang chế độ cửa sổ không viền (Borderless) nếu bạn cần thấy island hoặc orb. |
| `fullscreenNotYielding` | Cần xem | {exe} đang toàn màn hình nhưng island chưa nhường chỗ (có thể nó ở màn hình khác island, hoặc Island thông minh đang giữ island). | Kiểm tra “Ẩn khi ứng dụng khác toàn màn hình” và danh sách ngoại lệ ở Cài đặt › Giao diện › Island thông minh. |
| `noFullscreenNow` | Ổn | Không có ứng dụng toàn màn hình nào đang chặn island (ứng dụng phía trước: {exe}). | — |
| `selfForeground` | Lưu ý | Ứng dụng đang ở phía trước lúc này là chính Agent Island (cửa sổ Cài đặt chứa nút bạn vừa bấm), nên chưa thể biết game hay ứng dụng khác có chặn island không. | — |
| `orbMode` | Lưu ý | Island thông minh đang thu island thành orb (chơi game hoặc trợ lý đang trao đổi). Bấm orb để mở lại. | — |
| `smartHidden` | Lưu ý | Island thông minh đang ẩn island theo quy tắc bạn đặt. | — |
| `avoidDisabled` | Lưu ý | “Ẩn khi ứng dụng khác toàn màn hình” đang tắt: island luôn hiện, kể cả khi bạn xem video hay chơi game toàn màn hình (đây là mặc định). | — |

**Sửa bằng tay:**

- Bật **Nhường chỗ khi app khác toàn màn hình** ở Cài đặt › Thông báo.
- Game toàn màn hình *độc quyền* (Direct3D) che mọi cửa sổ khác, kể cả island và orb: đổi game sang chế độ cửa sổ không viền (Borderless) nếu bạn cần thấy island.
- Island đang là orb: bấm orb để mở lại; quy tắc nằm ở Cài đặt › Giao diện › Island thông minh.

**Vì sao có nút "Kiểm tra sau 5 giây":** khi bạn bấm nút trong cửa sổ Cài đặt thì cửa sổ Cài đặt đang ở phía trước, nên phép dò thấy chính Agent Island chứ không thấy game hay video của bạn (app báo mã `selfForeground`, không dám khẳng định "không có gì chặn"). Hãy bấm **Kiểm tra sau 5 giây**, chuyển sang game hoặc ứng dụng cần thử trong lúc đếm ngược, và app sẽ dò đúng lúc đó.

## Chưa có nút kiểm tra tự động

Những việc dưới đây nằm ngoài khả năng kiểm của app nên **không có nút giả**; hãy làm theo hướng dẫn:

- **Trợ lý báo chưa đăng nhập / chưa có CLI:** vào **Cài đặt › Trợ lý & Agent & Agent** bấm **Đăng nhập** (hoặc **Cài đặt và đăng nhập** nếu máy chưa có CLI). Nếu trình duyệt không mở, dùng liên kết/ô dán mã ngay tại đó. Cách thủ công: chạy lệnh app hiện (`claude auth login` hoặc `codex login`) ở terminal rồi bấm "Kiểm tra lại" ở trợ lý.
- **`settings.json` hoặc `hooks.json` của agent bị hỏng JSON:** trình cài dừng và báo lỗi, không tự sửa; hãy sửa tay tệp đó.
- **SmartScreen cảnh báo khi cài:** bản hiện chưa ký số; xem [`docs/releases/PROCESS.md`](releases/PROCESS.md#kiểm-tra-bản-tải-về-dành-cho-người-dùng-cuối).
- **Gỡ hoàn toàn:** xem mục "Gỡ cài đặt" trong [README](../README.md).

## Lịch sử clipboard và bộ gõ tiếng Việt

**Triệu chứng:** lịch sử clipboard đầy những mẩu chữ như "á", "iể" (nguồn ghi `UniKeyNT.exe`), hoặc dán ra mẩu chữ vừa gõ thay vì nội dung bạn đã sao chép.

**Nguyên nhân:** UniKey bật **Luôn sử dụng clipboard cho unicode** thì gõ tiếng Việt bằng cách đặt từng mẩu chữ vào clipboard thật của Windows rồi dán, và không trả nội dung cũ lại. Bộ gõ khác gõ qua clipboard cũng vậy.

**Cách sửa:** trong bảng điều khiển UniKey, bỏ chọn **Luôn sử dụng clipboard cho unicode**. Đây là cách duy nhất để Ctrl+V không bị mất nội dung.

Agent Island không lưu chữ do UniKey, EVKey, OpenKey, GoTiengViet hoặc VietKey đặt vào clipboard (nhận theo tên tiến trình), nhưng không ngăn được bộ gõ ghi đè clipboard. Giới hạn:

- Nếu không đọc được tên ứng dụng nguồn (PowerShell bị chặn hoặc quá chậm), mẩu chữ vẫn có thể được lưu.
- OpenKey khi tắt "Gửi từng phím" ghi clipboard mà không khai chủ, nên chưa nhận ra được. Hãy bật lại tùy chọn đó.
- Chữ do công cụ chuyển mã của bộ gõ tạo ra cũng không vào lịch sử (bản gốc bạn sao chép vẫn còn).

## Nói trực tiếp nghe mãi mà không trả lời

**Nguyên nhân thường gặp:** máy thiếu thư viện **Microsoft Visual C++ 2015–2022 (x64)** (ví dụ `VCOMP140.DLL`), nên bộ nhận dạng whisper.cpp đã tải không khởi chạy được (mã `0xC0000135`).

**Cách sửa:** bộ cài và bản zip đã kèm sẵn các thư viện này (`resources/vcrt`); app tự chép vào cạnh bộ nhận dạng, không cần bấm gì. Nếu vẫn báo lỗi (chạy từ mã nguồn chưa `npm run vcrt`, hoặc phần mềm diệt virus đã xóa tệp), màn nói trực tiếp và **Cài đặt › Trợ lý & Agent › Giọng nói** báo lỗi này kèm nút **Sửa ngay**. App tải bộ cài từ liên kết chính thức của Microsoft, kiểm chữ ký, rồi chạy; Windows hỏi quyền quản trị trước khi cài. App không tự cài thư viện khi bạn chưa bấm.

## Vẫn chưa được?

Mở **Cài đặt › Giới thiệu › Nâng cao › Sức khỏe & chẩn đoán**, xuất gói chẩn đoán (đã che bí mật, bạn chọn nơi lưu) và kèm vào báo lỗi. Lỗ hổng bảo mật báo riêng theo [`SECURITY.md`](../SECURITY.md).
