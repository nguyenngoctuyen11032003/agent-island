# Spec: Điều khiển nhanh + Mirror webcam (Agent E, `controls`)

## Mục tiêu
Tab island kiểu Control Center trên Windows 11: Wi-Fi, Bluetooth, âm thanh (tổng, tắt tiếng, thiết bị ra, từng ứng dụng)
và tab Mirror xem webcam. Người dùng bật module `controls` ở Cài đặt › Tính năng (mặc định tắt).

## Tiêu chí chấp nhận
1. Wi-Fi: bật/tắt radio; danh sách mạng (SSID, % tín hiệu, có khoá, đã lưu); mạng đang nối + cường độ;
   nối lại mạng **đã lưu hồ sơ**, ngắt kết nối. Không bao giờ hỏi/nhận mật khẩu; mạng chưa lưu chỉ hiển thị.
2. Bluetooth: bật/tắt radio; thiết bị đã ghép (tên, loại, đang kết nối, % pin nếu Windows biết).
   Không tự kết nối/ngắt thiết bị (WinRT không có API công khai cho mọi loại thiết bị) — chỉ hiển thị.
3. Âm thanh: âm lượng tổng 0–100, tắt tiếng, chọn thiết bị đầu ra mặc định, âm lượng (và tắt tiếng nếu hệ cho phép)
   từng ứng dụng. Poll 1 s chỉ khi tab đang mở (lease từ renderer), Wi-Fi/BT 5 s.
4. Mỗi phần độc lập: không khả dụng → `{ available:false, reason }` (không có card Wi-Fi, BT tắt quyền, PowerShell chết,
   timeout 8 s…); một phần lỗi không làm mất phần khác; không treo.
5. UI: ô bật/tắt lớn, thanh trượt mượt (xem trước khi kéo, gửi có điều tiết), optimistic update + hoàn tác khi lỗi,
   aria/tooltip, phím tắt (M tắt tiếng, ↑/↓ âm lượng ±5, W Wi-Fi, B Bluetooth), trạng thái rỗng/lỗi/đang tải,
   6 theme qua biến có sẵn, i18n vi/en, prefers-reduced-motion.
6. Mirror: getUserMedia chỉ khi tab Mirror mở; dừng mọi track khi rời tab / thu gọn island / cửa sổ ẩn;
   chấm đỏ "camera đang bật"; lật gương (lưu ở cài đặt); xử lý không có camera / bị chặn / bị app khác giữ;
   không ghi, không lưu khung hình. Quyền media cấp ở main → hàm `configureMediaPermissions(session)` trong
   `features/controls.ts`, người tích hợp gọi trong `index.ts`.

## Kiến trúc
- `src/main/modules/controls-win/` — Windows: `script.ts` (PowerShell + C# Add-Type: Core Audio COM, wlanapi,
  WinRT Radio/DeviceInformation), `worker.ts` (RPC dòng JSON qua PowerShell thường trú `spawnPs` của ps.ts, id + timeout,
  tự khởi động lại), `wifi.ts`/`bluetooth.ts`/`audio.ts` (parser + chuẩn hoá thuần, có test fixture), `mock.ts` (adapter giả).
- `src/platform/windows-controls.ts` — `ControlsAdapter` thật cho Windows (ghép worker + parser).
- `src/main/modules/controls.ts` — `ControlsService` (poll theo lease, cache, lệnh có validate) + `mainModule`.
- `src/main/features/controls.ts` — IPC `controls:*` (validate kiểu/độ dài/whitelist), sự kiện `controls:state`,
  `configureMediaPermissions`.
- Renderer: `ControlsTab.tsx`, `MirrorTab.tsx`, `controls/` (optimistic.ts thuần, format.ts, icons, hooks),
  `tabs/controls.ts`, `styles/controls.css`, `i18n/controls.ts`, `types/controls.d.ts`, `settings-tabs/controls.tsx`.

## Phương án đã cân nhắc (quyết định của Agent E)
| Phương án | Đánh giá |
|---|---|
| `netsh wlan show …` + parse văn bản | Bị loại: đầu ra dịch theo ngôn ngữ Windows, dễ vỡ. |
| **wlanapi P/Invoke (C# Add-Type) + Core Audio COM + WinRT trong một PowerShell thường trú** | **Chọn**: không phụ thuộc ngôn ngữ, không thêm dependency, biên dịch C# một lần (~0,3–0,9 s), lệnh sau vài ms. |
| Helper native (.exe Rust/C++) | Tốt hơn về tốc độ, nhưng cần build pipeline + ký → chỉ đề xuất trong NOTES. |
| WinRT `WiFiAdapter` | Cần quyền vị trí cho app đóng gói; wlanapi đủ dùng. |

Phát hiện khi kiểm trên máy (Windows 11 build 26300): phiên âm thanh của ứng dụng **không** trả `ISimpleAudioVolume`
qua QueryInterface (E_NOINTERFACE, cả STA lẫn MTA), nhưng có `IChannelAudioVolume` → dùng `ISimpleAudioVolume` nếu có,
ngược lại đặt mọi kênh qua `IChannelAudioVolume` (khi đó không có tắt tiếng từng app: `canMute=false`).

## Lệnh
`npm run typecheck` · `npm test` · `npm run build` · `node scripts/check-ownership.mjs controls HEAD`

## Kiểm thử
Vitest, `tests/controls/**`: parser fixture (JSON từ worker thật), chuẩn hoá thiết bị, máy trạng thái optimistic/hoàn tác,
RPC worker (timeout, chết giữa chừng, dòng rác) bằng tiến trình giả, service (lease poll, validate lệnh) bằng adapter mock,
validate IPC, fragment cài đặt.

## Ranh giới
- Luôn: chỉ sửa file sở hữu; validate tham số IPC; spawn bằng mảng tham số; tên thiết bị không ghi log.
- Hỏi trước (→ NOTES): sửa file chung (index.ts cho quyền media, DEFAULTS.modules).
- Không bao giờ: tắt Wi-Fi/BT thật của máy host khi kiểm; nhận mật khẩu Wi-Fi; ghi/lưu khung hình camera.
