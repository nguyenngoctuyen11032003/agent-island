# Baseline (trước Phase 0)

- Ngày: 2026-12-16 · Commit: `dc0dcfa chore: baseline` (nhánh `main`)
- Máy: Windows 11 Pro for Workstations 10.0.26300 · Node v24.19.0 · npm 11.17.0 · git 2.56.0

| Lệnh | Kết quả |
|---|---|
| `npm install` | thoát 0 (npm cảnh báo `allow-scripts` cho electron/esbuild/electron-winstaller, không lỗi) |
| `npm run typecheck` | thoát 0 |
| `npm test` | thoát 0 — 23 file, 262 test đạt |
| `npm run build` | thoát 0 — vite build xong trong ~6 s |

Không cần sửa lỗi nền.

Ghi chú: ngay sau commit baseline, thư mục chính `Agent_Island/` có thay đổi chưa commit KHÔNG thuộc Phase 0
(nút mở rộng/thu nhỏ khung trợ lý ở App.tsx, AssistantTab.tsx, icons.tsx, liveBus.ts — sửa lúc 14:10).
Phase 0 không đụng tới; chủ của thay đổi đó cần commit trên nhánh riêng.
