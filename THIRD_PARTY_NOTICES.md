# Thông báo bên thứ ba — Agent Island

Agent Island phát hành theo **GPL-3.0-or-later** (xem `LICENSE`). Tệp này liệt kê mã và tài liệu bên thứ ba mà bản phát hành dùng hoặc tham khảo.

## Tham khảo thiết kế: Quiera Island

- Nguồn: https://github.com/quierapro/quiera-island
- Giấy phép: GPL-3.0
- Cách dùng: đối chiếu hành vi, giao diện và ý tưởng. Gồm viên thuốc bung/thu, hold-to-allow cho lệnh nguy hiểm, hook Claude/Codex, peeks, lịch, lời bài hát, đóng gói và cập nhật. Mã Agent Island viết lại bằng TypeScript/Electron, không chép mã Rust/Tauri. Vì dựa trên một dự án GPL-3.0, Agent Island cũng theo GPL-3.0-or-later.

## Thư viện đi kèm bản phát hành (dependencies)

Các thư viện dưới đây được đóng gói trong `app.asar` của trình cài. Phiên bản lấy từ `package-lock.json` lúc viết.

| Thư viện | Phiên bản | Giấy phép | Nguồn |
|---|---|---|---|
| react | 19.3.1 | MIT | https://github.com/react/react |
| react-dom | 19.3.1 | MIT | https://github.com/react/react |
| scheduler | 0.28.0 | MIT | https://github.com/react/react |
| motion | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| framer-motion | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| motion-dom | 12.43.0 | MIT | https://github.com/motiondivision/motion |
| motion-utils | 12.39.0 | MIT | https://github.com/motiondivision/motion |
| qrcode-generator | 1.5.2 | MIT | https://github.com/kazuhikoarase/qrcode-generator |
| tslib | 2.9.1 | 0BSD | https://github.com/microsoft/tslib |

## Môi trường chạy

| Thành phần | Phiên bản | Giấy phép | Nguồn |
|---|---|---|---|
| Electron (gồm Chromium, Node.js) | 38.8.6 | MIT; thành phần Chromium và Node.js theo giấy phép riêng, kèm trong `LICENSES.chromium.html` của bản cài | https://github.com/electron/electron |

## Công cụ build (không đi kèm bản phát hành)

| Công cụ | Giấy phép |
|---|---|
| TypeScript | Apache-2.0 |
| Vite, @vitejs/plugin-react, Vitest | MIT |
| electron-builder | MIT |
| concurrently, cross-env, wait-on | MIT |

## Dịch vụ bên ngoài (chỉ khi người dùng bật)

- **LRCLIB** (https://lrclib.net): lời bài hát. API công khai, không cần khóa. Chỉ gửi tên bài, nghệ sĩ và thời lượng.
- **GitHub Releases**: kiểm tra và tải bản cập nhật. Chỉ chạy khi người dùng bật hoặc bấm "Kiểm tra ngay".

Cập nhật bảng này mỗi khi thêm dependency. Danh sách đầy đủ của bản đang cài: `npm ls --omit=dev --all`.
