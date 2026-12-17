# Script tự viết: giao hàng, chuyến bay, tải xuống

Island **không** gọi dịch vụ giao hàng hay hãng bay thay bạn. Nhưng với CLI `island` (xem [live-activity-api.md](../live-activity-api.md), mục 9; cú pháp hiện hành: `island help`) bạn viết được vài dòng script để đẩy những thứ đó lên island. Các script dưới đây **không có dữ liệu thật**: bạn tự cấp mốc thời gian/tiến độ (từ email, ứng dụng, API mà *bạn* có quyền dùng).

Điều kiện: đã bật cổng Live Activity, đã tạo plugin chỉ có quyền `liveActivity.write`, đã đặt `ISLAND_TOKEN` (hoặc chạy `island login` một lần). Đừng đưa token vào script.

## Giao hàng: đếm ngược tới giờ dự kiến

PowerShell:

```powershell
# usage: .\giaohang.ps1 -Ma "SPX123" -Den "2026-12-20T15:00:00+07:00"
param([string]$Ma, [string]$Den)
island push --id "ship-$Ma" --kind timer --title "Giao hàng $Ma" --subtitle "dự kiến" --ends-at $Den --icon package --tone info --expires 43200
```

Khi hàng đến:

```powershell
island push --id "ship-$Ma" --kind status --title "Đã giao $Ma" --tone done --expires 120
```

## Chuyến bay: mốc khởi hành và cổng

bash:

```bash
# usage: ./chuyenbay.sh VN123 2026-12-20T09:30:00+07:00 "Cổng A5"
island push --id "flight-$1" --kind timer --title "Chuyến bay $1" \
  --subtitle "$3" --ends-at "$2" --tone wait --expires 21600
```

Đổi cổng/trễ chuyến: chạy lại với **cùng id** (cập nhật), ví dụ thêm `--tone warn --subtitle "Trễ 30 phút"`.

## Tải xuống: tiến độ theo kích thước tệp

Script này theo dõi **một tệp cục bộ bạn chỉ định** và so với kích thước tổng bạn biết trước. Nó không quét thư mục nào khác.

PowerShell:

```powershell
# usage: .\taixuong.ps1 -Tep "D:\Downloads\big.iso.part" -Tong 4700000000
param([string]$Tep, [long]$Tong)
while (Test-Path -LiteralPath $Tep) {
  $p = [math]::Min(1.0, (Get-Item -LiteralPath $Tep).Length / $Tong)
  island push --id dl-iso --title "Tải big.iso" --progress ([string]::Format([cultureinfo]::InvariantCulture, "{0:0.00}", $p)) --expires 30 --quiet
  if ($p -ge 1) { break }
  Start-Sleep -Seconds 2        # ≤ 2 lần/giây là giới hạn; 2 giây là dư dả
}
island push --id dl-iso --kind status --title "Tải xong" --tone done --expires 60
```

Lưu ý khi viết script của bạn:

- Dùng **cùng `id`** cho mỗi việc để cập nhật thay vì tạo thêm (tối đa 5 activity sống/plugin).
- Luôn đặt `--expires` đủ ngắn: nếu script chết, activity tự biến mất.
- Đừng gửi quá 2 lần/giây; gặp `429` thì chờ `retryAfterSec`.
- Nội dung là văn bản thuần; đừng đưa dữ liệu nhạy cảm (số theo dõi, địa chỉ nhà) vào nếu bạn chia sẻ màn hình, hoặc đặt `--privacy private`.
- Đừng dán token trực tiếp vào lệnh; dùng `ISLAND_TOKEN` hoặc `island login`.

Tự động hóa chạy định kỳ: dùng Task Scheduler của Windows để gọi script, và đặt `--expires` bằng khoảng chu kỳ cộng chút dư.
