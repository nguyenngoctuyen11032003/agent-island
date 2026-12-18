# Khởi động nhanh (nhánh feat/startup-fast)

## Số đo TRƯỚC (cơ sở, main @ 4f18e4e)
Lệnh: `npm run build:main && npm run build:renderer && node scripts/startup-measure.mjs --runs 5` (hồ sơ tạm, `--user-data-dir` mới mỗi lần = khởi động nguội về dữ liệu app; Windows 11, Electron 45). Mốc là ms kể từ lúc tiến trình main bắt đầu.

| mốc | khởi động tay (trung vị 5) | `--autostart` (trung vị 3) |
|---|---|---|
| main-loaded (xong import) | 854 | 860 |
| boot-start | 1080 | 989 |
| island-create | 1201 | 1047 |
| boot-done | 1723 | 1485 |
| island-loaded | 2546 | 2009 |
| **island-shown** | **2550** | **2012** |
