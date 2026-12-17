# Controls + Mirror Implementation Plan

> Thực thi: tự làm trong phiên (executing-plans), TDD cho mọi logic thuần.

**Goal:** Tab Control Center (Wi-Fi/BT/âm thanh) + tab Mirror webcam cho Agent Island trên Windows 11.
**Architecture:** PowerShell thường trú chạy C# Add-Type (Core Audio, wlanapi) + WinRT; RPC dòng JSON; parser thuần chuẩn hoá;
service ở main poll theo lease; renderer optimistic với hoàn tác.
**Spec:** NOTES/controls-spec.md

## Global Constraints
- Chỉ file trong OWNERSHIP mục E; IPC `controls:*`, `mirror:*`; không dependency mới.
- Timeout RPC mặc định 8000 ms; poll âm thanh 1000 ms, Wi-Fi/BT 5000 ms; lease 6000 ms.
- Tham số IPC: level số nguyên 0–100; chuỗi id ≤ 512 ký tự; kind ∈ {"wifi","bluetooth"}.

## Review Focus
1. PowerShell chết giữa lệnh → mọi lệnh đang chờ trả lỗi ngay, lần sau tự spawn lại (test worker).
2. Kéo thanh trượt nhanh → không dồn hàng trăm lệnh (throttle ~80 ms, chỉ gửi giá trị cuối) (test throttle).
3. Optimistic + poll trả về giá trị cũ trong lúc đang chờ → không nhảy ngược (pending che giá trị poll) (test optimistic).
4. SSID rỗng/ẩn, tên thiết bị Unicode, JSON đơn phần tử (PowerShell gộp mảng 1 phần tử thành object) (test parser).
5. Không có camera / NotAllowedError / NotReadableError → thông điệp riêng (test mapMediaError).

### Task 1: Kiểu + parser thuần (controls-win/{types,wifi,bluetooth,audio}.ts)
Produces: `ControlsState`, `parseWifi(raw): WifiState`, `parseBluetooth(raw): BluetoothState`, `parseAudio(raw): AudioState`,
`asArray(x)`. Test: tests/controls/parsers.test.ts với fixture JSON lấy từ worker thật.

### Task 2: Worker RPC (controls-win/worker.ts) + script PowerShell (controls-win/script.ts)
Produces: `class PsRpc { call(op, args?, timeoutMs?): Promise<unknown>; stop() }` nhận `spawn` giả được.
Test: tests/controls/worker.test.ts (ghép id, timeout, chết tiến trình, dòng rác, ready).

### Task 3: Adapter (platform/windows-controls.ts, controls-win/mock.ts)
Produces: `interface ControlsAdapter { readAudio(); readWifi(); readBluetooth(); setRadio(kind,on); wifiConnect(profile);
wifiDisconnect(); setVolume(n); setMute(b); setOutput(id); setAppVolume(key,n); setAppMute(key,b); stop() }`.

### Task 4: Service + module (modules/controls.ts)
Produces: `createControlsService(adapter, opts)` với `watch(on)`, `state()`, `command(cmd)`; `validateCommand(raw)`;
`mainModule`. Test: tests/controls/service.test.ts (lease, poll dừng khi hết lease, lệnh sai bị từ chối, lỗi phần nào giữ phần đó).

### Task 5: Feature IPC + fragment cài đặt (features/controls.ts, settings-fragments/controls.ts)
`controls:state`, `controls:watch`, `controls:cmd`, `controls:config`, sự kiện `controls:state`; `configureMediaPermissions`.
Test: tests/controls/feature.test.ts + fragment.test.ts.

### Task 6: Renderer logic thuần (controls/optimistic.ts, controls/format.ts, controls/media.ts)
Test: tests/controls/optimistic.test.ts, format.test.ts, media.test.ts.

### Task 7: UI (ControlsTab, MirrorTab, tabs, css, i18n, types, settings tab)
Kiểm bằng typecheck + build + chạy app thật (cổng 47704, dữ liệu cô lập).

### Task 8: Kiểm chứng + NOTES/controls.md + review + commit.
