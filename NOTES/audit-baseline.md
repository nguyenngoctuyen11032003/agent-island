# Baseline kiểm kê (nhánh chore/polish-audit, từ main @ 53429ab)

| Mục | Kết quả (đã chạy thật) |
| --- | --- |
| `npm run typecheck` | ✅ sạch (~20 s) |
| `npx vitest run` (chạy một mình) | ✅ 439 file đạt, 2 bỏ qua (cần phần cứng thật); 8030 test đạt, 11 bỏ qua; 91 s |
| `npm run build` | ✅ 5,3 s (vite), cảnh báo chunk lớn |
| Bộ cài `release/Agent-Island-Setup-0.1.0.exe` | 100 MB |
| Số file được theo dõi | 1822 (sau dọn Microsoft/) |
| NOTES/ | 105 file |

Trạng thái thực tế khác với prompt: `feat/ui-wire` và M7–M10 đã merge vào `main`; cây làm việc sạch.
Số đo RAM/CPU/khung hình (`npm run perf`) và ảnh chụp: xem `NOTES/audit-perf.md` khi có.
