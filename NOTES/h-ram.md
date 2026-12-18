# h-ram: kết quả thử áp `--lite-mode` từ mã và hoãn Launcher (KHÔNG giữ thay đổi mã nào)

Nhánh `feat/h-ram`. Kết luận: **không có thay đổi mã app nào đạt ngưỡng "giảm ≥ 10 MB"**, nên không giữ gì trong `src/`. Chỉ có tài liệu này và một dòng chú thích ở `docs/qa-matrix.md` (WK-4, vẫn ❌).

## #121 (origin/feat/integ-final) đã làm gì
`git diff origin/main...origin/feat/integ-final -- src/main scripts tests/perf`: dựng island trước mọi việc nặng, hàng đợi khởi động theo tầng (`core/startup-plan`), compile-cache V8 cho mã main, nạp `./features` lười, `mark()` thời điểm khởi động. **Không** đụng cờ V8/`js-flags` và **không** đụng prewarm Launcher (`features/lnc.ts` vẫn tạo sẵn cửa sổ ẩn sau 3 s). Không có phần nào trùng với việc của gói này, nên không bỏ việc nào vì trùng.

## Đo (Electron 45, `scripts/ram-ab.mjs --rounds 3 --warm 20 --samples 3`, xen kẽ, trung vị private MB)
Mã thử: `src/main/app/v8-flags.ts` (import đầu `index.ts`, `setFlagsFromString` + `appendSwitch("js-flags")`, công tắc `AGENT_ISLAND_V8_FLAGS=off`), biến thể tách riêng từng đường bằng một env tạm; đã gỡ sau khi đo.

| Biến thể | Elec. priv (3 vòng) | Browser | Tab |
| --- | --- | --- | --- |
| A nền (`V8_FLAGS=off`) | 174,8 (197/173/175) | 100,8 | 42,3 |
| B cả hai đường (mã thử) | 171,6 (186/172/171) | 100,1 | 40,7 |
| C chỉ `setFlagsFromString` (main) | 172,1 (203/170/172) | 102,8 | 39,0 |
| D chỉ `appendSwitch("js-flags")` | 176,6 (177/176/178) | 100,2 | 45,4 |
| E cờ trên dòng lệnh exe (tham chiếu) | 163,8 (154/188/164) | **85,3** | 47,2 |

Lần đo khác (A so với tắt Launcher bằng `features.lnc.enabled=false`): 172,4 → 166,8 (167/167/167), tức cận trên của "hoãn Launcher" là **−5,6 MB**.

Cờ có hiệu lực ở đâu (kiểm bằng dòng lệnh tiến trình con): `appendSwitch("js-flags")` chỉ được truyền tới **renderer** (GPU và utility không nhận), và ở renderer không cho khoản giảm đo được (Tab 40,7 so 42,3, trong nhiễu ±4). Tiến trình **Browser** chỉ giảm (100→85) khi cờ nằm trên dòng lệnh lúc exe khởi động; `v8.setFlagsFromString` ở runtime không đổi gì (V8 đã khởi tạo, cấu hình heap/biên dịch không đổi sau đó).

## Vì sao không giữ
1. Đường trong mã (cả hai) = 0 MB ở Browser, ≈ 0 ở Tab: dưới ngưỡng 10 MB.
2. Hoãn dựng Launcher: cận trên −5,6 MB (kể cả bỏ hẳn), < 10 MB; trong khi lần mở đầu (chưa prewarm) đã đo 105–200 ms, 3/5 lần > 150 ms (`NOTES/report-M8.md`), hoãn tới lần dùng đầu sẽ làm xấu thêm. Không làm.
3. Đường duy nhất còn lại để có −15 MB ở Browser là đưa `--js-flags=--lite-mode` vào dòng lệnh exe: (a) app tự chạy lại chính nó với cờ ngay đầu `main` (thêm một lần khởi động Electron ≈ vài trăm ms, `--remote-debugging-port`/`--user-data-dir`/khóa một-bản/`second-instance`/gỡ cài đặt phải xử lý lại, vỡ công cụ e2e), hoặc (b) thêm `--js-flags` vào lối tắt và mục tự khởi động (không bao phủ chạy trực tiếp exe, cập nhật tại chỗ, portable). Cả hai rủi ro cao ngay trước khi dùng thật hằng ngày nên KHÔNG làm; chưa đo CPU/khung với cờ trên dòng lệnh vì không áp dụng.

Với ~−15 (cờ dòng lệnh) và −5,6 (Launcher) cộng lại nền 172 → ~152 MB, vẫn > 150. Đạt ngân sách vẫn cần bỏ PowerShell thường trú (~250 MB ngoài số đo Electron) hoặc giảm Browser theo hướng khác.

## Chưa chạy
`npm run perf:check -- --run --runs 3`, `scripts/visual/frames.mjs`, `npm run e2e -- --only s1,s6`: không chạy vì không có thay đổi mã để kiểm. `scripts/perf-baseline.json` không đổi. Không thêm test (không có mã mới).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
- Giữ WK-4 ở ❌ (đã thêm chú thích). Muốn thử đường (a)/(b) ở mục 3 thì cần quyết định sản phẩm; số liệu để so: Browser −15 MB.
- Số nền Electron lần này 172–175 MB (A), 3 vòng ±3 MB; một số vòng đơn nhảy lên 186–203 MB do máy dùng chung với các agent khác.
