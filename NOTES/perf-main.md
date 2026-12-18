# perf-main — tối ưu tiến trình chính (nhánh feat/perf-main)

## Số đo (`node scripts/perf-run.mjs --secs 60 --warm 20`, hồ sơ sạch, Electron 38.8.6)
Máy dùng chung với tác tử khác nên số dao động mạnh; so A/B chỉ có nghĩa khi đo liền nhau.

| Lần đo | RAM private | CPU 1 lõi | Tiến trình | Chi tiết |
| --- | --- | --- | --- | --- |
| Trước (main sạch, máy yên) | 180,4 MB | 0,13 % | 4 | Browser 101,1; GPU 28,4; Utility 13,6; Tab 36,6 |
| Trước (main sạch, máy ồn, liền sau) | 199,6 MB | 1,79 % | 5 | Browser 101,4; GPU 28,8; Utility x2 25,4; Tab 57,2 |
| Sau (nhánh này, máy ồn) | 196,1 / 198,1 MB | 0,55 / 0,41 % | 5 | Browser 99,5-100,2; GPU 28,5; Utility x2 25,3; Tab 42,3 |

Kết luận trung thực: RAM Electron KHÔNG đổi đo được (thay đổi nằm ở PowerShell con và kích thước gói, không nằm trong `getAppMetrics`); trong cùng điều kiện ồn, CPU sau ≤ trước. Không đạt ngân sách 150 MB (Electron trần ~117 MB; xem `audit-perf.md`).
Cây tiến trình (`scripts/measure-process-tree.ps1`, hồ sơ chưa onboard): 8 tiến trình, thường trú `profile-foreground.ps1` + `media.ps1` (+2 conhost); media.ps1 working set ~98 MB (WinRT + .NET).

## Đã làm
- `modules/media.ts`: nhịp đọc SMTC thích ứng. Đang phát 1,5 s; không có gì phát quá ~30 s thì 3 s; tiết kiệm pin vẫn 4 s. Lệnh điều khiển vẫn xử lý ngay (vòng ngủ 100 ms dừng khi hàng đợi có việc). Đánh đổi: nhạc bắt đầu sau lúc nghỉ lâu có thể hiện trễ tối đa ~3 s thay vì ~1,5 s.
- `app/snapshot.ts`: `pushState` có trần chờ 200 ms (trước: debounce reset mỗi lần gọi nên bão sự kiện liên tục có thể làm đói snapshot).
- `electron-builder.yml`: `electronLanguages: [vi, en-US]` (bỏ 53/55 tệp locale ≈ 40 MB trong thư mục cài), loại `*.map`, `*.d.ts` khỏi asar (dist hiện không có map; phòng ngừa). CHƯA dựng bộ cài để đo (không đóng gói trong lượt này).
- Test mới: `tests/perf/main-perf-guards.test.ts`. Đã chạy: typecheck sạch; `tests/perf tests/media-pro tests/supply tests/rails` 228 đạt, 2 bỏ qua.

## Đã rà, không đổi (có lý do)
- setInterval trong main: đều có điều kiện bật (module bật, pointer-watch chỉ khi chuột trên island, v.v.); đánh thức nhàn rỗi 0/s.
- Ghi đĩa chính (`store.ts`) đã debounce 1 s; `safe-fs` ghi tạm→đổi tên.
- Lazy hóa module main / `in-process-gpu` / `js-flags`: đã thử ở đợt trước, lãi ≤ vài MB, rủi ro cao.

## Việc dở / ý tưởng tiếp
- Thay vòng poll media.ps1 bằng sự kiện SMTC (SessionsChanged/MediaPropertiesChanged) để nghỉ hẳn khi không có phiên; gộp media vào probe PowerShell dùng chung để bỏ 1 PowerShell + 1 conhost (~98 MB WS).
- Dedupe snapshot gửi renderer (bỏ trường `now`) cần xác nhận renderer không dùng `now` để đồng bộ đồng hồ: thuộc vùng renderer.
- `npm run perf:check` chưa chạy: máy đang ồn, sẽ cho "hồi quy" giả (xem `qa-e2e.md`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
Không có (không sửa ngoài vùng).
