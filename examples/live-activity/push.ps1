# Đẩy một activity "progress" lên Agent Island bằng Invoke-RestMethod.
# Cần: biến môi trường ISLAND_TOKEN (token plugin có quyền liveActivity.write).
# Tùy chọn: ISLAND_PORT (mặc định 47841). Host cố định 127.0.0.1.
$ErrorActionPreference = "Stop"

if (-not $env:ISLAND_TOKEN) { throw "Hãy đặt `$env:ISLAND_TOKEN (token plugin, KHÔNG ghi vào repo)" }
$port = if ($env:ISLAND_PORT) { $env:ISLAND_PORT } else { "47841" }

$activity = @{
  id        = "example-ps1"
  kind      = "progress"
  title     = "Ví dụ push.ps1"
  subtitle  = "từ PowerShell"
  progress  = 0.4
  expiresIn = 120
}
$json = $activity | ConvertTo-Json -Compress -Depth 5
# Gửi UTF-8 rõ ràng: PowerShell 5.1 mặc định có thể làm hỏng tiếng Việt.
$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)

try {
  $res = Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$port/v1/activities" `
    -Headers @{ Authorization = "Bearer $($env:ISLAND_TOKEN)" } `
    -ContentType "application/json; charset=utf-8" -Body $bytes
  Write-Host "Đã gửi."
  if ($null -ne $res) { $res | ConvertTo-Json -Depth 5 }
} catch {
  # Thông điệp lỗi của máy chủ không chứa token/nội dung, nhưng KHÔNG in $json ra đây.
  $resp = $_.Exception.Response
  if ($resp) { Write-Error "Máy chủ trả HTTP $([int]$resp.StatusCode)" } else { Write-Error "Không kết nối được tới island (đã bật cổng Live Activity chưa?)" }
  exit 1
}
