# Hiệu ứng Venom cho viên thuốc và bóng trợ lý — bản thiết kế

Ngày: 2026-12-25. Trạng thái: đã duyệt; sửa sau lượt soát độc lập (các chỗ sửa ghi ở mục 13).

Tài liệu này đủ để một người dựng lập kế hoạch mà không cần hỏi lại người đặt hàng.
Chỗ nào ghi **(tôi quyết)** là lựa chọn của người viết thiết kế, chưa được người đặt hàng
nói rõ; các chỗ còn lại là điều họ đã nói hoặc đã đồng ý.

## 1. Ý định

Khi đảo thu về viên thuốc nhỏ, và khi thu thành bóng trợ lý, thân đảo "săn" con trỏ chuột:
chuột lại gần thì các sợi nhớt mảnh mọc ra và mò về phía chuột, tới sát thì vồ lấy và quấn
quanh đầu con trỏ, kéo chuột ra xa thì sợi dãn, đứt, co về và thân rung nhẹ, trồi vài gai
nhọn rồi lặn. Hình mẫu: Venom Button (https://exteestudio.github.io/venom-button/ và bản
Nexus UI cùng tên), cùng ba ảnh chụp người đặt hàng gửi.

Vì sao: đây là chi tiết tạo cá tính cho đảo. Nó chỉ có giá trị nếu mượt; một hiệu ứng giật
hoặc làm hỏng thao tác bấm thì tệ hơn không có.

## 2. Mục tiêu, ngoài phạm vi, điều cấm

**Mục tiêu**

1. Hiệu ứng chạy trên viên thuốc thu nhỏ (kể cả chế độ hai bong bóng) và trên bóng trợ lý.
2. Một công tắc bật/tắt trong Cài đặt → Giao diện → nhóm "Đảo", cạnh "Hai bong bóng".
   Khóa `features.ui.venom`, mặc định **tắt**.
3. Một lối vào trên giao diện để chuyển sang dạng bóng chat (hiện chỉ có phím tắt).
4. Mượt: xem ngân sách ở mục 8.

**Ngoài phạm vi**

- Bàn tay hoạt hình thay con trỏ, chế độ tự diễn (autoplay), hỗ trợ cảm ứng.
- Hiệu ứng khi đảo đang mở rộng, đang hiện thông báo, hoặc đang chuyển hình.
- Công tắc nhanh ngoài cửa sổ Cài đặt (khay, menu chuột phải).
- Bật lại GPU. `app.disableHardwareAcceleration()` giữ nguyên.
- macOS/Linux: không được làm hỏng, nhưng chỉ cần chạy đúng trên Windows. Nếu nền tảng
  khác không đáp ứng được lớp phủ, hiệu ứng tự tắt ở đó.

**Điều cấm (làm vậy là thất bại dù hiệu ứng có chạy)**

- Chặn hoặc nuốt bất kỳ cú bấm nào xuống ứng dụng bên dưới.
- Làm thay đổi hành vi bấm, rê-để-mở, kéo bóng, hay hình dạng cửa sổ đảo hiện có.
- Tốn CPU đáng kể khi chuột ở xa, hoặc khi công tắc tắt (tắt = không cửa sổ, không hẹn giờ).
- Chép mã nguồn `venom-button.tsx` của Nexus UI (xem mục 10).
- Thêm gói npm mới.

## 3. Ràng buộc từ dự án (đã đọc từ mã nguồn, chưa chạy đo)

- GPU tắt toàn ứng dụng (`src/main/index.ts:89-97`). Cửa sổ trong suốt được vẽ bằng CPU.
  Bốn thanh sóng lặp vô hạn từng tốn khoảng một phần tư lõi CPU (`src/renderer/live-motion.ts:3-13`).
  Mọi cửa sổ dùng chung một tiến trình renderer.
- Cửa sổ đảo 660×820, trong suốt, không đổi kích thước. Trên Windows `setShape` cắt cả
  **vùng vẽ lẫn vùng nhận chuột** về khung đảo + 16px (`src/main/window.ts:138-172`,
  `src/renderer/island/useIslandShape.ts:7-11`). Ra ngoài vùng đó renderer không nhận được mousemove.
- Bóng trợ lý dùng chính cửa sổ đảo: 104×104 quanh quả cầu khi là bóng thường, 520×424 (sàn
  304) khi là bóng chat, bám một cạnh vùng làm việc (`src/core/orb-geometry.ts:10-25,145-148`).
  Nếu đổi kích thước cửa sổ thất bại, bóng được vẽ ngay trong cửa sổ 660 (`src/renderer/orb/phase.ts:77`).
  Ở chế độ bóng, cửa sổ không dùng `setShape` mà dùng chuyển tiếp chuột. Kéo bóng: main gọi
  `setBounds` mỗi 16ms.
- Bóng có hai cách vẽ (`src/renderer/orb/Orb.tsx:41,65`): quả cầu CSS 60px khi trợ lý rảnh
  (phóng tới khoảng 1,15 lần khi nghe); và canvas `VoiceSphere` trong hộp 90px khi trợ lý
  không rảnh hoặc khi là bóng chat. `VoiceSphere` tự chạy vòng vẽ 30–60 khung/giây trên cùng
  luồng renderer.
- Bóng xuất hiện vì bốn lý do (`src/renderer/App.tsx:151`): Smart Island tự thu (trò chơi,
  toàn màn hình, trợ lý không ghim), Live, bóng chat, và đang điều khiển máy.
- Main không theo dõi chuột khi rảnh; chỉ có `pointer-watch` 120ms khi chuột đang ở trên đảo
  (`src/main/app/pointer-watch.ts:27-48`).
- Đã có tiền lệ cửa sổ phủ thuần túy: cửa sổ con trỏ của trợ lý, trong suốt, luôn-nổi mức
  `screen-saver`, `focusable:false`, `setIgnoreMouseEvents(true)` không chuyển tiếp
  (`src/main/cu/pointer-window.ts:20-28`). Cửa sổ trong suốt mở sau cửa sổ đầu cần
  `keepTransparent` (`src/main/transparent-window.ts:1-16`).
- Viên thuốc: cao 36px (tới 48px khi cỡ chữ 200%), bán kính góc cố định 18, rộng 112..380
  theo nội dung và đổi liên tục. Đổi kích thước bằng FLIP: `.iv-frame` nhảy ngay về kích
  thước đích, `.iv-clip` (là `boxRef` của App) mới là hình đang thấy; khi đang chạy có
  `data-flip` (`src/renderer/island/IslandFrame.tsx:236-261`).
- Rê chuột vào trong 4px quanh viên thuốc (hoặc vùng nóng 320×6 ở mép trên) 120ms là đảo mở
  (`src/renderer/App.tsx:286-302`). Rê lên bóng 650ms hoặc bấm là rời bóng.
- Màu thân không phải đen cứng: sáu theme nền gần đen (`src/renderer/themes.ts:5-21`); kính
  mờ bật mặc định làm nền thân còn 72% độ đục (`--bg` × `--g-tint`); màu nhuộm bìa nhạc và
  ánh kính **không** nằm trong màu nền mà là dải màu chuyển trên `::after`
  (`src/renderer/island.css:386-389,443-449,698-701`).
- Cổng chất lượng: `@keyframes` chỉ được đổi transform/opacity; tệp `.css/.tsx` mới không
  được có màu viết cứng; không `[style]` selector; khóa cài đặt phải có nơi đọc ngoài mã cài
  đặt (wiring guard); kênh IPC mới phải vào danh sách cho phép của preload và test của nó;
  PR chạm `src/core/**` phải thêm/sửa test. `App.tsx`, `island.css`, `Settings.tsx`,
  `src/main/preload.ts`, `src/main/index.ts` là tệp dùng chung, chỉ người tích hợp được sửa
  (`OWNERSHIP.md:12-19`). Việc này làm với quyền người tích hợp (chủ dự án đã giao quyền điều
  phối), vẫn sửa tối thiểu và nêu rõ trong PR.

## 4. Các cách đã cân nhắc

| Cách | Được | Mất | Kết quả |
|---|---|---|---|
| **A. Lớp phủ riêng**: cửa sổ trong suốt thứ hai, click xuyên hoàn toàn, chỉ vẽ sợi; main theo dõi chuột | Không đụng cơ chế bấm/hình dạng của đảo; không thể chặn click; cửa sổ bóng giữ 104px | Phải khớp vị trí hai cửa sổ; gốc sợi phải nối liền mép thân; hai điểm chưa đo (mục 9) | **Được chọn** |
| B. Vẽ trong cửa sổ đảo, nới `setShape` khi chuột gần | Một cửa sổ, gốc sợi liền tuyệt đối | Vùng vẽ = vùng nuốt click, mà sợi lại quấn đúng chỗ con trỏ; bóng phải nới cửa sổ và sửa toàn bộ phép tính vị trí | Loại |
| C. Bỏ `setShape` cho viên thuốc, dùng `setIgnoreMouseEvents(true,{forward:true})` | Vẽ được khắp cửa sổ | Mã nguồn ghi là không tin cậy trên Windows cho viên thuốc (chuột đứng yên thì click lọt), nên viên thuốc đã chuyển sang `setShape`. Cơ chế này vẫn đang dùng cho bóng, trạng thái ẩn và viên thuốc xuyên chuột | Loại |

Người đặt hàng chọn A vì hai yêu cầu "không giật" và "không phá cái đang chạy" đều nghiêng về nó.

Cách vẽ: chỉ có một lựa chọn hợp lý. Mô phỏng dây trên CPU, vẽ bằng canvas 2D, không bộ lọc.
WebGL như hình mẫu sẽ chạy bằng phần mềm khi GPU tắt; bộ lọc nhòe SVG/CSS là thứ dự án đã đo
thấy nặng và cấm chạy liên tục (`src/renderer/design/motion.ts:5-20`).

## 5. Kiến trúc

Ba phần, mỗi phần một việc:

```
đảo (renderer)  ──thân: hình, màu, có đủ điều kiện không──►  main  ──►  lớp phủ (renderer)
                                                            main  ──vị trí chuột──►  lớp phủ
```

### 5.1 Đảo báo "thân"

Renderer của đảo gửi cho main một bản mô tả thân mỗi khi nó **đổi** (không gửi theo khung hình):

- `bodies`: 1 hoặc 2 hình viên thuốc `{x, y, w, h, r}` theo toạ độ màn hình (DIP). Viên thuốc
  thường: 1 hình lấy từ `getBoundingClientRect()` của `boxRef`. Hai bong bóng: 2 hình, lấy từ
  từng `.iv-bubble`. Bóng: 1 hình tròn (w = h) khớp với quả cầu **đang thấy**, đo từ DOM chứ
  không dùng hằng số: quả cầu CSS (60px, lấy cả tỉ lệ phóng hiện tại) hoặc đường tròn mà
  `VoiceSphere` vẽ trong hộp 90px. Đo từ DOM nên trường hợp bóng vẽ ngay trong cửa sổ 660
  cũng đúng.
- `color`: giá trị `--bg` của theme hiện tại, **đục hoàn toàn**, dạng chuỗi CSS **(tôi
  quyết)**. Không tái tạo dải màu nhuộm bìa nhạc hay ánh kính trên sợi: sợi chỉ dày 1–2,5px,
  vẽ bán trong suốt thì chỗ sợi chồng nhau và chỗ chụm ở con trỏ sẽ tối loang lổ.
- `avoid`: các hình chữ nhật mà chuột ở trong đó thì coi như "không có chuột" (bong bóng chat
  và các thẻ của bóng).
- `eligible`: đúng khi **tất cả** điều sau đúng; sai thì lớp phủ rút sợi và dừng.
  - `features.ui.venom` bật.
  - Chế độ là `pill` (kể cả hai bong bóng), hoặc bóng đang ở pha `orb` đứng yên.
  - Nếu là bóng: không phải bóng do Smart Island tự thu vì trò chơi hay ứng dụng toàn màn
    hình **(tôi quyết: sợi săn chuột giữa lúc chơi game là phiền và tốn CPU đúng lúc cần)**.
    Bóng Live, bóng chat, và bóng do trợ lý không ghim thì có hiệu ứng.
  - Không đang FLIP (`data-flip`), không đang kéo bóng hay trượt bám cạnh, không ở các pha
    chuyển của bóng.
  - Không giảm chuyển động (cả ba dạng: cài đặt `motion`, hệ điều hành, và `full` thắng hệ
    điều hành), không `.eco`/`.eco-hard`, không `forced-colors`, không viên thuốc mờ
    (`.prf-ghost`), cửa sổ không ẩn, không bị ẩn do toàn màn hình.
  - Không đang điều khiển máy (`cuBusy` / khiên chuột).

Dùng lại các hàm sẵn có (`useMotionPrefs`, `reducedMotionNow`, `motionReduced`, `livePlaying`
làm mẫu). Đây là nơi đọc `venom` nên thỏa wiring guard.

### 5.2 Main: cửa sổ phủ và nguồn vị trí chuột

**Cửa sổ phủ**, dựng theo mẫu `src/main/cu/pointer-window.ts`:

- Trong suốt, không khung, `focusable:false`, không lên thanh tác vụ, luôn-nổi mức
  `screen-saver`, `setIgnoreMouseEvents(true)` **không** chuyển tiếp, dùng `keepTransparent`.
- Chỉ tồn tại khi công tắc bật. Tắt công tắc thì hủy cửa sổ và dừng mọi hẹn giờ.
- Vị trí: bao quanh thân với lề `HALO = 170px` mỗi phía (150 tầm cảm nhận + 20 cho sợi đung
  đưa), cắt gọn trong màn hình chứa thân; không bao giờ tràn sang màn hình khác. Viên thuốc
  rộng nhất cho cửa sổ khoảng 720×215; bóng khoảng 400×400 (430×430 với `VoiceSphere`). Với
  bóng chat, lớp phủ sẽ nằm chồng lên phần lớn cửa sổ 520×424 của bóng; điều đó không sao vì
  lớp phủ click xuyên hoàn toàn, nhưng thứ tự chồng lớp (mục 9) quyết định sợi nằm trên hay
  dưới bong bóng hội thoại, và vùng `avoid` giữ cho sợi không vươn vào đó.
- Đặt lại vị trí chỉ khi thân đứng yên ở chỗ mới (thân đổi thì `eligible` đã sai trong lúc
  chuyển, nên không bao giờ phải dời cửa sổ khi đang có sợi).
- Giữ cửa sổ hiện sẵn nhưng trống, hay ẩn/hiện theo nhu cầu: quyết bằng số đo ở mục 9.

**Nguồn vị trí chuột**: một bộ hẹn giờ gọi `screen.getCursorScreenPoint()`, ba mức:

| Tình huống | Tần suất |
|---|---|
| Công tắc tắt, hoặc `eligible` sai, hoặc máy khóa/ngủ | dừng hẳn |
| Chuột cách thân hơn 400px | 10 lần/giây |
| Chuột trong 400px | 60 lần/giây, gửi sang lớp phủ |

Chuyển mức có trễ để không dao động (vào gần ở 400, ra xa ở 460) **(tôi quyết)**. Kênh IPC
mới phải thêm vào danh sách cho phép trong `src/main/preload.ts` và test của nó. Không dùng
lại hay sửa `pointer-watch`.

Lưu ý trung thực: khi công tắc bật và chuột ở xa, có 10 lần đánh thức mỗi giây. Chi phí rất
nhỏ nhưng không phải bằng không. Bằng không chỉ đúng khi công tắc tắt (mặc định), và bài đo
`npm run perf` chạy với hồ sơ mặc định nên không bị ảnh hưởng.

### 5.3 Lớp phủ: mô phỏng và vẽ

Một trang renderer riêng, một `<canvas>` 2D. Không React nếu không cần **(để người dựng)**.

- Vòng `requestAnimationFrame` chỉ chạy khi trạng thái khác `idle`. Ở `idle` không có khung
  hình nào. Trần 60 khung/giây kể cả trên màn 144Hz **(tôi quyết)**.
- Mỗi khung chỉ xóa và vẽ lại hình bao của các sợi (cộng lề nhỏ), không xóa cả canvas.
- Phần tính toán thuần (hình học viên thuốc, máy trạng thái, bước mô phỏng) đặt trong
  `src/core/` để kiểm thử được, nhận thời gian và nguồn ngẫu nhiên từ ngoài vào.

## 6. Hành vi

Mọi khoảng cách tính từ **mép thân** tới đầu con trỏ. Với hai bong bóng, thân là bong bóng
gần chuột nhất.

| Trạng thái | Vào khi | Thấy gì |
|---|---|---|
| `idle` | mặc định | Không có gì. Không vẽ. |
| `seek` (mò) | D < 150 | Mép thân phía chuột phồng lên; sợi ngắn mọc ra, đung đưa, dài dần khi chuột tới gần, thỉnh thoảng thò nhanh ra rồi rụt lại. Chưa chạm chuột. |
| `grab` (vồ, rồi giữ) | D < 70 | Trong khoảng 0,3 giây các đầu sợi lao tới, xoáy nhẹ rồi chụm quanh đầu con trỏ. Sau đó bám theo chuột; sợi mảnh dần khi bị kéo dãn; hiện tơ ngang giữa các sợi kề nhau. |
| `snap` (đứt) | đang giữ mà D > 110 | Sợi buông đầu, co nhanh về gốc; thân rung; trồi vài gai nhọn tại các gốc sợi rồi lặn trong khoảng 1,1–1,7 giây. |
| rút êm | đang mò mà D > 170, hoặc `eligible` thành sai, hoặc chuột vào vùng `avoid` | Sợi rút về không gai, không rung. |

Chi tiết:

- **Không có bàn tay.** Đầu sợi chụm vào các điểm lệch nhỏ quanh đầu con trỏ thật (vòng bán
  kính khoảng 5px **(tôi quyết)**).
- **Gốc sợi** trượt dọc chu vi thân về phía điểm gần chuột nhất và xòe ra hai bên, nên sợi
  luôn mọc từ phía có chuột. Viên thuốc sát mép trên màn hình nên thực tế sợi mọc xuống và
  sang ngang; bóng ở cạnh dưới hay cạnh bên thì mọc lên hoặc mọc ngang.
- **Chuột chạm thân** (vào vùng 4px hiện đang kích hoạt rê-để-mở, hoặc vùng chạm của bóng):
  đầu sợi kẹp lại ở điểm trên mép thân gần chuột nhất, sợi ngắn lại thành một chỗ phồng. Nếu
  đảo mở ra (hoặc bóng rời đi) thì `eligible` thành sai và sợi rút êm, xong trước khi thân
  kịp đổi hình rõ rệt (mục tiêu ≤ 120ms). Nếu người dùng đã tắt "mở khi rê chuột", chỗ phồng
  giữ nguyên chừng nào chuột còn ở trên thân.
- **Số lượng** **(tôi quyết, chỉnh theo số đo)**: viên thuốc 5 sợi dày + 4 sợi tơ; bóng 4 +
  3. Mỗi sợi 10 điểm. Sợi dày khoảng 2,5px ở gốc, thuôn về khoảng 1px ở đầu. Tơ ngang: 1
  sợi cho mỗi cặp kề nhau, chỉ khi đang giữ. Gai: tối đa 5, dài 5–12px; ở mép trên viên
  thuốc chỉ có 8px tới mép màn hình nên gai bị giới hạn theo chỗ trống. Giọt văng: bỏ
  **(tôi quyết)**.
- **Màu**: sợi, gai, chỗ phồng dùng `color` do đảo gửi. Vệt bóng dọc sợi dùng một token sáng
  sẵn có với độ mờ thấp. Không màu viết cứng. Chỗ phồng vẽ **bên ngoài** mép thân, không
  chồng lên thân, để thân kính mờ không bị tối đi hai lần **(tôi quyết)**.
- **Bóng trợ lý**: quả cầu có màu theo theme (hoặc là `VoiceSphere`), không đen. Sợi vẫn
  dùng màu nền tối của đảo (`--bg`) và gốc sợi bám trên đường tròn đang thấy **(tôi quyết —
  cần người đặt hàng xem khi thử)**. Khi bóng chat đang hiện bong
  bóng hội thoại, vùng bong bóng nằm trong `avoid`, nên đưa chuột vào gõ chữ không bị sợi bám.

Mô hình chuyển động (tham số khởi điểm, người dựng tinh chỉnh bằng mắt):

- Dây Verlet: giảm chấn vận tốc 0,92 (0,86 khi đứt), trọng lực nhẹ hướng xuống, lực uốn lượn
  hình sin dọc thân sợi, ràng buộc khoảng cách lặp vài lần, làm mượt góc gập.
- Mò: độ dài sợi tỉ lệ với mức gần `clamp((150−D)/(150−70), 0, 1)` đã làm mượt; đầu sợi bám
  mục tiêu theo hệ số `1−exp(−dt·6)`.
- Vồ: đầu sợi bám nhanh (`1−exp(−dt·(20+k))`), cộng một vòng xoáy co dần về 0.
- Giữ: độ mảnh giảm theo `min(1, D/110)`; có nhịp phồng chạy dọc sợi.
- Đứt: độ dài nghỉ co theo `exp(−dt·5,5)`; kết thúc khi mọi sợi ngắn hơn khoảng 1,5px.
- Chỗ phồng: lò xo giảm chấn; cú đứt đẩy ngược một xung để tạo rung.
- `dt` kẹp trong [1/240, 1/30] giây để một khung trễ không làm nổ mô phỏng.

## 7. Công tắc và nút bóng chat

**Công tắc** `features.ui.venom` (boolean, mặc định `false`). Các bước theo mẫu của `bubbles`:

1. `src/core/m7-types.ts`: thêm vào `UiSettings` và `DEFAULT_UI_SETTINGS`.
2. `src/main/settings-fragments/ui.ts`: thêm vào `validate()`.
3. `src/renderer/design/apply.ts`: `normalizeUi()` phải giữ trường này.
4. `src/renderer/settings-tabs/appearance.tsx`: một hàng + công tắc trong nhóm có nhãn
   "Island" (nhãn này giống nhau ở cả hai ngôn ngữ), ngay dưới "Hai bong bóng". `appearance-i18n.ts`: tiêu đề và mô tả, đủ `vi` và `en`.
5. `src/core/settings-export.ts`: thêm vào `FEATURE_EXPORT.ui` và mục `appearance` (để xuất,
   nhập, đặt lại); thêm từ khóa tìm kiếm ở đó và ở `PAGE_KEYWORDS.appearance`.
6. `scripts/e2e/settings-controls.json`: thêm dòng cho công tắc mới.

Chữ hiển thị **(tôi quyết)**: "Hiệu ứng Venom" / "Venom effect". Mô tả: "Sợi nhớt vươn theo
con trỏ khi chuột lại gần đảo thu nhỏ hoặc bóng trợ lý." Bật/tắt có hiệu lực ngay, không cần
khởi động lại.

**Nút "Thu thành bóng chat".** Người đặt hàng quyết: nút này **giữ cuộc trò chuyện đang
có** và thu nó thành bóng. Đây là hành động mới, khác phím tắt.

- Phím tắt hiện có (`toggleOrbChat`, mặc định Ctrl+Alt+Shift+O) **không đổi**: vẫn mở phiên
  mới, mặc định mở mic ngay, và làm mới cuộc trò chuyện đang hiện
  (`src/renderer/orb/useOrbChat.ts:168-182`, `src/core/orb-chat.ts:52-56`,
  `src/renderer/assistant/AssistantView.tsx:299`).
- Hành động mới, gọi là "thu thành bóng": vào bóng chat gắn với phiên trợ lý **đang mở**;
  không tạo phiên mới; không xóa hay làm mới tin nhắn; **không tự mở mic**. Bong bóng hội
  thoại của bóng hiện ô nhập gọn như bóng chat thường, người dùng gõ hoặc tự bấm mic nếu muốn.
- Rời bóng (bấm vào bóng, hoặc mục "Rời bóng chat") quay về đảo với đúng cuộc trò chuyện đó,
  còn nguyên tin nhắn, kể cả tin đã trao đổi khi đang ở bóng.
- Nếu trợ lý đang trả lời dở khi bấm nút, câu trả lời tiếp tục chạy trong bóng, không bị hủy
  **(tôi quyết)**.
- Nếu chưa có cuộc trò chuyện nào, nút vẫn thu thành bóng với phiên hiện tại đang trống,
  không mở mic **(tôi quyết)**.

Hai lối vào, cùng hành động mới này:

1. Một mục trong menu khay / menu chuột phải của đảo và của bóng (`src/main/app/tray.ts`,
   `buildMenu`): "Thu thành bóng chat" (en: "Collapse to chat orb"). Khi đang ở bóng chat,
   mục đó đổi thành "Rời bóng chat" (en: "Leave chat orb"); trạng thái này phải vào khóa bộ
   đệm của menu. Không kèm gợi ý phím tắt, vì phím tắt làm việc khác.
2. Một nút trong ô nhập của trợ lý, cạnh nút Live, có nhãn trợ năng và chú thích.

Phối hợp: một phiên làm việc khác đang dựng "bóng nói nhỏ" cho trợ lý trong cùng vùng mã
(`src/renderer/orb`, `src/renderer/assistant`, `src/core/orb-*`). Phần nút này phải dựng
**sau khi** bản đó vào `main`, và người dựng phải đọc lại `useOrbChat` lúc đó trước khi làm.

## 8. Ngân sách "mượt"

Đo trên máy chuẩn của dự án (i5-11400H) với bản build thật, GPU tắt. CPU là **tổng mọi tiến
trình của ứng dụng** (như `scripts/perf-run.mjs` đang đo), tính theo **phần tăng thêm** so với
cùng kịch bản khi công tắc tắt, trung bình trên 60 giây **(tôi quyết)**. Với bóng đang chạy
`VoiceSphere`, mức so sánh là chính bóng đó khi tắt hiệu ứng.

| Đại lượng | Mức phải đạt |
|---|---|
| Công tắc tắt | Không cửa sổ phủ, không hẹn giờ; `npm run perf:check` không đổi |
| Bật, chuột ở xa | Không khung hình nào (đếm được); CPU tăng thêm không vượt ngưỡng nhiễu 0,15% một lõi của `perf:check` |
| Bật, đang giữ sợi | Tính + vẽ ≤ 4ms mỗi khung (đo trong lớp phủ); ≥ 95% khung của lớp phủ đúng hạn ở 60 khung/giây; tăng thêm ≤ 12% một lõi |
| Đảo trong lúc có sợi | Mở/thu đảo không chậm đi đo được so với khi tắt hiệu ứng |

Nếu vượt, hạ dần theo thứ tự rồi đo lại: bỏ tơ ngang → bớt sợi tơ → 30 khung/giây → vẽ ở
mật độ điểm ảnh 1. Nếu đã hạ hết mà vẫn vượt thì dừng và báo lại người đặt hàng, không tự
nới ngân sách.

## 9. Bước 0: bản thử để đo (làm trước, bỏ đi sau)

Bốn câu hỏi mà mã nguồn không trả lời được. Bản thử là mã vứt đi, không qua quy trình kiểm
thử, và không được giữ lại làm nền.

1. **Thứ tự chồng lớp.** Hai cửa sổ cùng mức `screen-saver`: giữ được lớp phủ nằm **dưới**
   đảo một cách ổn định không (để thân che gốc sợi)? Nếu không, lớp phủ nằm trên và gốc sợi
   phải dừng đúng mép thân.
2. **Hiện/ẩn.** Hiện một cửa sổ trong suốt có nháy không? Nếu có thì giữ nó hiện sẵn và
   trống. Một cửa sổ trong suốt hiện sẵn, không vẽ gì, có tốn CPU không?
3. **Chi phí vẽ.** Canvas 2D với số sợi ở mục 6, trên cửa sổ trong suốt cỡ 720×215 và
   400×400, có đạt ngân sách mục 8 không?
4. **Chi phí theo dõi chuột** ở 10 và 60 lần/giây, và độ trễ cảm nhận được khi vị trí chuột
   đi qua IPC.

Kết quả đo ghi lại trong kế hoạch. Nếu câu 3 không đạt kể cả sau khi hạ bậc, quay lại người
đặt hàng trước khi dựng tiếp.

## 10. Bản quyền

- Không chép `venom-button.tsx` của Nexus UI. Thành phần đó chỉ có trên trang web và theo
  điều khoản của trang (không cho phân phối lại mã nguồn), không hợp với GPL-3.0-or-later.
  Đây là cách người viết hiểu điều khoản, không phải tư vấn pháp lý.
- Bản exteestudio là MIT. Thiết kế này viết lại từ mô tả thuật toán, không cần chép. Nếu
  người dựng có chuyển thể đoạn mã nào từ đó thì phải thêm thông báo MIT vào
  `THIRD_PARTY_NOTICES.md`. Không dùng hình con trỏ của họ.

## 11. Kiểm thử và tài liệu

- Test đơn vị cho phần thuần trong `src/core/`: hình học viên thuốc (điểm gần nhất, điểm theo
  độ dài cung, trường hợp tròn w = h, trường hợp cỡ chữ lớn r ≠ h/2), máy trạng thái (các
  ngưỡng 150/70/110/170 và độ trễ), bước mô phỏng (ổn định với `dt` lớn, kết thúc được sau
  khi đứt), phép chọn mức theo dõi chuột.
- Cập nhật các test cài đặt bị ảnh hưởng: `normalizeUi`, danh sách xuất, đặt lại mục Giao
  diện, wiring guard, danh sách kênh của preload.
- `npm run visual:update` cho trang Giao diện (có thêm một hàng); ảnh `pill-idle`/`pill-busy`
  phải **không đổi** vì chúng chụp ở chế độ giảm chuyển động. `npm run layout:pages`.
- Kiểm tay, ghi vào `docs/qa-manual.md`: bấm xuyên qua sợi xuống ứng dụng bên dưới; rê-để-mở
  vẫn như cũ; kéo bóng; hai màn hình khác tỉ lệ; viên thuốc lệch trái/phải; hai bong bóng;
  kính mờ và nhuộm bìa nhạc; toàn màn hình; tiết kiệm pin; giảm chuyển động; bật/tắt công
  tắc khi sợi đang bám.
- `docs/user-guide.md`, `docs/features.md`, `CHANGELOG.md`.

## 12. Để người dựng quyết

- Tên tệp, tên kênh IPC, cách chia mô-đun (trừ: phần thuần ở `src/core/`, cửa sổ theo mẫu
  `pointer-window.ts`).
- Cách vẽ sợi cụ thể (đa giác thuôn hay nét có độ rộng đổi dần), miễn không dùng bộ lọc,
  không `shadowBlur`, và đạt ngân sách.
- Mọi tham số chuyển động ở mục 6, miễn giữ đúng bốn ngưỡng khoảng cách và trình tự trạng thái.
- Lớp phủ nằm dưới hay trên đảo, và giữ hiện sẵn hay ẩn/hiện: theo số đo ở bước 0.

## 13. Sửa sau lượt soát độc lập (2026-12-25)

Người soát đối chiếu bản này với mã nguồn. Các chỗ đã sửa so với bản được duyệt:

- Bóng không phải lúc nào cũng là quả cầu 60px: bóng chat và bóng khi trợ lý đang hoạt động
  là `VoiceSphere` trong hộp 90px. Thân của bóng giờ đo từ DOM (mục 3, 5.1, 6).
- Cửa sổ bóng chat là 520×424 chứ không phải 104 (mục 3, 5.2).
- Màu nhuộm bìa nhạc không nằm trong màu nền của thân, nên sợi dùng `--bg` đục (mục 3, 5.1).
- Bóng do Smart Island tự thu vì trò chơi/toàn màn hình không có hiệu ứng (mục 5.1).
- Bỏ điều kiện "người dùng rảnh thì dừng": Electron không có sự kiện báo người dùng hoạt động
  lại, nên chỉ dừng khi khóa máy, ngủ, hoặc không đủ điều kiện (mục 5.2).
- Ngân sách CPU được định nghĩa rõ là phần tăng thêm, tổng mọi tiến trình (mục 8).
- Cách C vẫn đang dùng cho bóng; chỉ bị bỏ cho viên thuốc (mục 4).
- `preload.ts` và `index.ts` cũng là tệp dùng chung; làm với quyền người tích hợp (mục 3).

**Đã chốt với người đặt hàng (2026-12-25):** nút "Thu thành bóng chat" giữ cuộc trò chuyện
đang có và thu nó thành bóng, không tự mở mic; phím tắt cũ giữ nguyên (mục 7).
