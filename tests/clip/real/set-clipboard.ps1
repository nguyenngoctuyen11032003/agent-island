<#
  Đặt nội dung GIẢ vào clipboard Windows, kèm (tùy chọn) định dạng "riêng tư" như trình quản lý mật khẩu làm.
  Dùng cho thử nghiệm thật 12.6 (tests/clip/real/run.mjs). KHÔNG đặt dữ liệu thật vào đây.
  Tham số:
    -TextFile  đường dẫn tệp UTF-8 chứa chữ cần đặt (tránh lỗi nháy/ký tự đặc biệt trên dòng lệnh)
    -Mode      none | exclude (ExcludeClipboardContentFromMonitorProcessing = 1, như KeePass/Bitwarden/1Password)
               | viewerignore ("Clipboard Viewer Ignore") | canzero (CanIncludeInClipboardHistory = 0) | canone (= 1)
#>
param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [ValidateSet("none", "exclude", "viewerignore", "canzero", "canone")][string]$Mode = "none"
)
Add-Type -AssemblyName System.Windows.Forms
$text = [System.IO.File]::ReadAllText($TextFile, [System.Text.Encoding]::UTF8)
$d = New-Object System.Windows.Forms.DataObject
$d.SetText($text, [System.Windows.Forms.TextDataFormat]::UnicodeText)
function New-Dword([uint32]$v) {
  $ms = New-Object System.IO.MemoryStream
  $b = [BitConverter]::GetBytes($v)
  $ms.Write($b, 0, 4) | Out-Null
  $ms.Position = 0
  return $ms
}
switch ($Mode) {
  "exclude"      { $d.SetData("ExcludeClipboardContentFromMonitorProcessing", (New-Dword 1)) }
  "viewerignore" { $d.SetData("Clipboard Viewer Ignore", (New-Dword 1)) }
  "canzero"      { $d.SetData("CanIncludeInClipboardHistory", (New-Dword 0)) }
  "canone"       { $d.SetData("CanIncludeInClipboardHistory", (New-Dword 1)) }
}
# copy = $true: dữ liệu còn trong clipboard sau khi tiến trình PowerShell thoát.
[System.Windows.Forms.Clipboard]::SetDataObject($d, $true, 10, 100)
