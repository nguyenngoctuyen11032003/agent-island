# Venom: số đo bản thử (Task 0, 2026-12-25)

Máy của chủ dự án, màn 1536x864 ở 125%, Electron 45.7.0, GPU tắt. Bản thử là script Electron
độc lập (cửa sổ giả đảo 660x820 + cửa sổ phủ), không phải app thật, vì bản cài đang chạy.
CPU = tổng mọi tiến trình, phần trăm một lõi. Máy đang dùng việc khác nên số dao động vài phần trăm.

| Câu hỏi | Kết quả |
|---|---|
| Lớp phủ nằm dưới đảo | Được: sau `show()` gọi `island.moveTop()`, 8/8 lần đúng; ẩn/hiện đảo 10 lần vẫn giữ |
| Cửa sổ phủ hiện sẵn, trống | Không tăng đo được (0,48% so với 0,59% chỉ có đảo) |
| Hẹn giờ đọc chuột | 100 ms: +0,2% (sát ngưỡng 0,15%, trong nhiễu); 16 ms + IPC: +2% |
| Chuỗi màu nền khi kính mờ | `color(srgb 0.0156863 0.0196078 0.0470588 / 0.72)` |
| Thời gian tính + vẽ mỗi khung | 0,1–0,4 ms (đạt, ngưỡng 4 ms) |
| Đường kính VoiceSphere | Chưa đo |
| Nháy khi showInactive | Không đo; không cần nếu giữ cửa sổ hiện sẵn |

CPU khi đang vẽ (cửa sổ 452x214):

| Nhịp thật | CPU một lõi |
|---|---|
| ~22 khung/giây | 10–13% |
| ~32 khung/giây | 15–20% |
| ~39 khung/giây | 23–24% |
| ~59 khung/giây | 29–34% |

- Khung trống (chỉ xóa, không vẽ sợi) cũng tốn ~20% ở 48 khung/giây: chi phí là đẩy cửa sổ trong
  suốt ra màn hình bằng CPU, không phải nét vẽ.
- Bớt sợi, bỏ vệt bóng, hạ mật độ điểm ảnh 1: không giảm đáng kể.
- Cửa sổ nhỏ hơn: không giảm đáng kể. Riêng vòng rAF không vẽ gì: 8%.

## Kết luận

Ngân sách "đang giữ sợi ≤ 12% một lõi" không đạt ở 30 khung/giây, kể cả sau mọi bậc hạ. Chỉ đạt
ở khoảng 22 khung/giây. Theo spec mục 8 và kế hoạch Task 0: dừng, chờ chủ dự án quyết.

STACK = "below". KEEP_SHOWN = true. SPHERE_D: chưa đo.
