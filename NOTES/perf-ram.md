# perf-ram: giảm RAM nhàn rỗi (kết quả đo, CHƯA áp dụng thay đổi mã nào)

Kết luận ngắn: **chưa giữ thay đổi nào trong mã app**. Đã có công cụ đo A/B toàn cây tiến trình và một ứng viên rõ ràng (`--js-flags=--lite-mode`, −18 MB) nhưng chưa kiểm CPU/độ mượt và chưa kiểm cách áp dụng trong mã, nên không đưa vào. RAM vẫn ⚠️/❌ so với ngân sách 150 MB.

## Công cụ
- `scripts/ram-ab.mjs` + `scripts/ram-ab-tree.ps1`: chạy app cô lập (thư mục tạm, `scripts/e2e/lib/app.mjs`, cấu hình mặc định của app, CDP cổng riêng, thoát bằng `Browser.close`), đợi khởi động 20 s, lấy 3 mẫu, **xen kẽ A,B,A,B…** 3 vòng, lấy trung vị. Ghi private (commit, cùng cơ sở với `npm run perf`), working set, working set riêng, theo từng loại tiến trình (Browser/GPU/Utility/Tab/từng script PowerShell/conhost).
- Dùng: `node scripts/ram-ab.mjs --variants v.json --rounds 3 --warm 20 --samples 3` với `v.json` = `[{"name":"A"},{"name":"B","args":["--js-flags=--lite-mode"]}]` (mỗi biến thể có thể có `env`, `appDir`, `config`).

## Bảng phân rã nhàn rỗi (trung vị, MB; private / working set / working set riêng)
| Tiến trình | private | ws | ws riêng |
| --- | --- | --- | --- |
| Browser (main) | 99,4 | 140,8 | 58,3 |
| Tab (renderer island + launcher ẩn dùng chung) | 41,8 | 97,2 | 30,7 |
| GPU | 18,6 | 77,4 | 12,4 |
| Utility (mạng) | 11,7 | 54,0 | 7,4 |
| **Cộng Electron (cái `perf:check` tính)** | **171,6** | 369,1 | 108,8 |
| PowerShell profile-foreground.ps1 | 78,2 | 91,2 | 43,8 |
| PowerShell media.ps1 | 91,7 | 116 | 57,6 |
| PowerShell smart-capture-keys.ps1 | 82,8 | 95 | 48,4 |
| conhost ×3 | 3,6 | 21,8 | 2,4 |
| **Cả cây** | **428** | 693 | 261 |

Lưu ý: ba PowerShell thường trú (~250 MB private) lớn hơn cả phần Electron; chúng không nằm trong số đo ngân sách 150 MB (chỉ Electron). Cấu hình mặc định của app bật các module này; không thể tắt khi module bật mà không đổi chức năng.

## Thử nghiệm A/B (3 vòng xen kẽ, trung vị private của Electron, MB)
| Biến thể | Electron priv | Kết luận |
| --- | --- | --- |
| nền (không cờ) | 171,6 – 174,4 | — |
| `--js-flags=--lite-mode` | **153,6 – 156,0** (3/3 vòng 153–157) | **−18 MB**; chủ yếu Browser 99→84, Tab −3, Utility/GPU ít đổi. Ứng viên tốt nhất |
| `--js-flags=--max-lazy --optimize-for-size` | 160,7 | −14 MB |
| `--js-flags=--no-opt` | 173,6 | không đổi |
| `--js-flags=--no-opt --no-sparkplug` | 171,2 | không đổi (−3, dưới ngưỡng 2 MB có ý nghĩa) |
| `--js-flags="--single-threaded-gc --max-lazy"` | 170,8 | không đổi |
| tắt site isolation (`--disable-site-isolation-trials`) | 171,6 | không đổi, Browser còn +1 |
| `--disable-features=Translate,BackForwardCache,MediaRouter,OptimizationHints,…` + `--disable-component-update --disable-background-networking` | 176,7 (một vòng 213 do thêm tiến trình) | không có lợi, có vòng sinh thêm tiến trình: bỏ |

Nhiễu: cùng cấu hình dao động ±3 MB giữa các vòng; một agent khác chạy song song trên máy. Cả hai biến thể trong mỗi vòng chạy liền nhau nên so sánh trong cùng vòng đáng tin hơn số tuyệt đối. Một lần đo ban đầu từ bản sao `dist` ở thư mục khác ra nền 153–159 MB (Browser 85) thay vì ~172 (Browser 99): chưa giải thích được chênh lệch đó (khả năng liên quan đường dẫn/ thư mục app); không dùng để kết luận.

## Vì sao chưa đưa `--lite-mode` vào mã
1. **Chưa đo CPU/độ mượt**: lite-mode tắt trình biên dịch tối ưu của V8; island vẽ bằng phần mềm nên không được phép tăng CPU khi hoạt ảnh/tương tác. Cần `npm run perf:check` (CPU nhàn rỗi) và `scripts/visual/frames.mjs` (tỉ lệ khung đúng hạn) với/không có cờ.
2. **Chưa chứng minh cách áp dụng trong mã giữ được mức giảm ở Browser**: khoản giảm nằm chủ yếu ở tiến trình main (Browser), mà `app.commandLine.appendSwitch("js-flags", …)` gọi trong index.ts chạy SAU khi V8 của main đã khởi tạo nên có thể chỉ tác động renderer. Cần thử `require("node:v8").setFlagsFromString("--lite-mode")` ở dòng đầu tiên của index.ts (trước mọi import nặng) + `appendSwitch("js-flags")` cho renderer và đo lại bằng `ram-ab.mjs`. Bản đóng gói không thể thêm cờ vào dòng lệnh exe/shortcut nên không có đường nào khác.
3. Bản thử lần trước (`audit-perf.md`) chỉ thử `semi-space=1`, chưa thử lite-mode.

Đã hoàn tác bản nháp `src/main/app/v8-flags.ts` (chưa build, chưa đo) để không đưa mã chưa kiểm vào nhánh.

## Không làm được / không làm trong lượt này
- Nạp lười module main, không nạp renderer launcher: lãi ước ≤ 3–5 MB, rủi ro rộng (đã ghi ở `audit-perf.md`); không còn thời gian đo.
- PowerShell thường trú (~250 MB): thay bằng helper native là việc lớn (Prompt 5.3); chưa làm.
- `scripts/perf-baseline.json` KHÔNG đổi (không có số tốt hơn do thay đổi mã). `docs/qa-matrix.md` dòng WK-4 thêm số đo thật, vẫn ❌.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. (Ưu tiên) Làm tiếp ứng viên `--lite-mode`: thêm module `src/main/app/v8-flags.ts` import đầu `src/main/index.ts` (`setFlagsFromString` + `appendSwitch("js-flags")`, có công tắc env `AGENT_ISLAND_V8_FLAGS=off`), build, rồi `node scripts/ram-ab.mjs` (nền so cờ, qua `env`), `npm run perf:check -- --run --runs 3` để kiểm CPU, và `scripts/visual/frames.mjs` kiểm độ mượt. Giữ nếu Elec.priv giảm ≥ 10 MB, CPU nhàn rỗi và khung đúng hạn không xấu đi; khi đó cập nhật `scripts/perf-baseline.json` và WK-4 (≈ 154–156 MB vẫn > 150: ghi ⚠️).
2. Không mở rộng `disable-features`/`site isolation`/`no-opt`: đã đo không có lợi.
3. Muốn đạt ≤ 150 MB cần thêm ~6 MB sau lite-mode: ứng viên kế là hoãn dựng renderer launcher cho tới lần mở đầu hoặc bỏ cache ảnh/icon lúc nhàn rỗi (chưa đo).
