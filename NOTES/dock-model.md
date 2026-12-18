# Mô hình dock thông minh (feat/dock-model)

## Nguyên tắc
1. Bộ lõi phổ quát, luôn hiện khi module bật: Trợ lý, Hẹn giờ, Ghi chú, Hệ thống. Mới cài chưa có dữ liệu: đúng 4 nút.
2. Tab ngữ cảnh tự hiện khi có lý do thật, hết thì tự ẩn (không cần nút thường trực). Thẻ nhạc luôn nằm ở trang chủ.
3. Tab theo lĩnh vực chỉ hiện khi người dùng bật module (Cài đặt) hoặc chọn nhóm ở Onboarding; chọn nhiều nhóm = hợp (union).
4. Chức năng trùng gộp thành MỘT nút chủ có công tắc `.seg` chuyển ngăn; không mất chức năng. Id cũ vẫn mở được bằng open-tab.

Quy tắc nằm ở `src/core/dock-smart.ts` (thuần, test: `tests/dock-smart.test.ts`); `src/renderer/dock-visibility.ts` dựng ngữ cảnh từ Snapshot.

## Bảng tab

| Tab | Mặc định hiện? | Điều kiện tự hiện | Lĩnh vực | Trùng với | Quyết định |
|---|---|---|---|---|---|
| assistant | có | module assistant | mọi người | - | lõi |
| timer | có | module pomodoro | mọi người | study (khác: môn/hạn nộp) | lõi |
| notes | có | module notes | mọi người | - | lõi |
| system | có | module system | mọi người | - | lõi |
| agents | không | có phiên agent (chấm = đang chạy) | lập trình | - | ngữ cảnh |
| clip | không | module clipboard bật VÀ có mục | lập trình, văn phòng, sáng tạo | - | ngữ cảnh (module clipboard mặc định tắt vì riêng tư) |
| shelf | không | có tệp trên kệ | sáng tạo, giải trí | - | ngữ cảnh |
| lyrics | không | module lyrics bật VÀ đang phát nhạc | giải trí | thẻ nhạc ở trang chủ | ngữ cảnh |
| inbox (chủ) | không | tin chưa đọc (module inbox) hoặc thông báo đang giữ (module notifications) | văn phòng | notifications | gộp: Hộp thư + Thông báo |
| liveact | không | bật cổng Live Activity hoặc có hoạt động | - | - | giữ nguyên |
| today (chủ) | không | module calendar bật (chấm = cuộc họp đang nhắc) | văn phòng, học sinh | calendar | gộp: Hôm nay + Lịch |
| controls (chủ) | không | module controls bật | sáng tạo, game, giải trí | mirror | gộp: Điều khiển + Gương |
| study | không | module study bật | học sinh | timer | giữ riêng |
| quick | không | đã bật ít nhất một công cụ nhanh | - | - | giữ nguyên |
| calendar / notifications / mirror | không bao giờ có nút riêng | - | - | đã gộp | alias (mergedInto): vẫn mở bằng open-tab, nhắc họp |

Số nút: mới cài 4. Tối đa theo từng nhóm khi chưa có dữ liệu: coder 5 (assistant, timer, notes, system + agents/clip khi có), office 5, student 5, creative 5, gamer 5, entertainment 5; chọn tất cả nhóm: 9 nút lĩnh vực + lõi, các nút ngữ cảnh chỉ cộng khi có dữ liệu.

## Preset
- Mỗi nhóm có bộ tab chuyên biệt (core/presets.ts); `KNOWN_TABS` chỉ gồm id có nút thật (today, inbox, controls thay cho 6 id cũ).
- `hideOthers` (chỉ lần chạy đầu, khi người dùng chưa sắp/ẩn tab) không ẩn tab ngữ cảnh (`CONTEXT_TABS`).
- Không đổi `DEFAULTS.modules` nên không cần migration: người dùng cũ giữ nguyên module; tab ngữ cảnh chỉ thay đổi cách hiện, không đụng cấu hình.

## Tương thích
- `hiddenTabs`/`tabOrder` cũ chứa `calendar`/`notifications`/`mirror` vẫn hợp lệ (id lạ được giữ) nhưng không còn tác dụng; người dùng muốn ẩn nút gộp thì tắt `today`/`inbox`/`controls` trong Cài đặt › Chung › Tab.
- Khi mở alias (vd. nhắc họp mở `calendar`), dock tạm hiện nút của tab đang mở (hành vi `tabVisible`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
Không có.
