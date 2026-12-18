# Dock cuộn ngang (feat/dock-scroll)

## Cách hoạt động
- JSX: `.dock[role=toolbar]` gồm `.dock-scroll` (vùng cuộn, chứa `.dock-track` với các nút tab) và `.dock-fixed` (huy hiệu hồ sơ, Cài đặt, Ghim) luôn cố định bên phải. Cuộn bằng ←/→ (roving tabindex cũ) vẫn dùng chung `onDockKey`.
- `src/renderer/dock-scroll.ts`: logic thuần (wheel theo deltaMode, ngưỡng kéo 5 px, theo dõi vận tốc, quán tính nghiệm đóng độc lập tần số khung hình, làm mượt wheel, trạng thái mờ mép, tính cuộn nút vào vùng nhìn). Test: `tests/dock-scroll.test.ts` (16 test).
- `src/renderer/useDockScroll.ts`: một vòng rAF duy nhất, chỉ ghi `scrollLeft` (không đọc layout trong vòng; kích thước đo qua ResizeObserver); vòng dừng hẳn khi đứng yên. Wheel dọc → cuộn ngang mượt (touchpad ngang dùng deltaX). Kéo chuột có quán tính; cảm ứng/bút dùng cuộn gốc (`touch-action: pan-x`). Cú click sau khi kéo bị nuốt; nhấp xê dịch dưới 5 px vẫn là nhấp. Focus (←/→, Tab) và đổi tab đang bật tự cuộn nút vào vùng nhìn (có đệm 14 px). Giảm chuyển động (`html[data-motion]`, `.stage.rm`, prefers-reduced-motion): không quán tính, không làm mượt, nhảy thẳng.
- `src/renderer/styles/dock.css` (tự nạp qua glob `styles/*.css`): ẩn thanh cuộn, mask mờ mép 22 px chỉ ở phía còn nội dung bị che (`data-fade-l/r`), nút cỡ cố định 38 px (không còn co theo số nút), padding/margin âm để bóng nút đang chọn không bị cắt mà bố cục dock không đổi. Không sửa island.css (các quy tắc `.dock:has(> .dock-btn:nth-child(..))` cũ nay không còn khớp, vô hại).

## Đo thật (app đã build, CDP, màn hình ~145 Hz)
- 3/8/16 nút × vi/en × chữ 100%/200% × DPR 1/2 (24 tổ hợp mỗi ngôn ngữ): dock luôn cao 52 px, island 460 px, không tràn, Ghim/Cài đặt luôn nằm trong dock. Ảnh mẫu: `NOTES/dock-scroll/*.png` (n16 đầu/giữa/cuối, en chữ 200% DPR2, n8).
- Wheel 5×100 px: tới cuối (363 px) mượt; ngược lại về 0. Kéo chuột: theo con trỏ, thả nhanh có quán tính (112 → 221 px), click lọt vào nút = 0; nhấp xê dịch 2 px vẫn kích hoạt nút. Phím → ×15: nút cuối nằm trong vùng nhìn.
- Khung hình khi thao tác: trung vị 6,9 ms, p95 7,0–7,1 ms (bằng nhịp màn hình), có/không giảm chuyển động. Island không đổi kích thước khi cuộn/kéo.
- Giảm chuyển động: kéo không quán tính (dừng ở 112), wheel nhảy thẳng.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
- Sau khi gộp `feat/dock-model`: JSX dock chỉ đổi phần bên trong `.dock`, khối tính `dock`/`dockIds` không đổi nên hunk tách biệt. Nếu dock-model đổi tên `.dock-btn`/`data-dock-id`, giữ lớp `.dock-btn` và `.on` (hook dùng `.dock-btn.on` để cuộn tab đang bật).
- Có thể xóa các dòng `.dock:has(> .dock-btn:nth-child(..))` và `.dock .grow` trong island.css (dòng ~215, 891–895, 938–939) vì không còn tác dụng; chưa xóa để tránh xung đột.
- Không cập nhật baseline hình ảnh chung: dock đổi hình (nút không co nữa, thêm mờ mép) nên `npm run visual:update` cần xem lại bằng mắt khi tích hợp.
