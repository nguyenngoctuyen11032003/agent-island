# Âm thanh (M5, gói "audio")

Vùng mã: `src/main/audio/**` (electron-free), `tests/audio/**`. Hợp đồng: `src/core/ent-types.ts` (AudioApp, AudioDevice, AudioState, AUDIO_CHANNELS, EntSettings.audio).

## Cấu trúc

| File | Vai trò |
|---|---|
| `src/main/audio/helper.ts` | Script PowerShell + C# (Add-Type, COM Core Audio), `createRealLauncher()`, `writeHelperScript()` |
| `src/main/audio/audio.ts` | `createAudioService(deps)`, `parseAudioLine`, `mergeState`, `sanitizeId` |
| `src/main/audio/index.ts` | Xuất lại tất cả |

Export chính: `createAudioService`, `parseAudioLine`, `mergeState`, `sanitizeId`, `AUDIO_HELPER_SCRIPT`, `createRealLauncher`, `writeHelperScript`; kiểu `AudioService`, `AudioDeps`, `AudioMsg`, `AudioHelperHandle`, `AudioLauncher`.

## Giao diện dịch vụ

```ts
const audio = createAudioService({ allowSwitch: () => settings.ent.audio.allowDeviceSwitch });
audio.start();                       // nạp lười: chỉ lúc này mới sinh powershell.exe
audio.state();                       // AudioState | null (cache)
audio.setVolume(id | "master", 0..1) // boolean (kẹp 0..1, id đã kiểm; cập nhật lạc quan)
audio.setMute(id | "master", bool)   // boolean
await audio.setDevice(deviceId)      // { ok, error? }  (cần allowSwitch)
audio.meter(on)                      // boolean; bật CHỈ khi island bung và nhìn thấy
audio.refresh();                     // đọc lại ngay (vd. khi island vừa bung)
audio.applySettings();               // đổi allowSwitch lúc chạy -> khởi động lại helper với cờ mới
const off = audio.onChange((s) => ...); // ≤ 10 lần/giây, bỏ phát khi dữ liệu không đổi
audio.stop();                        // dừng hẳn helper (đóng stdin, ép kill sau 1,5 s)
```

Mã lỗi `setDevice`: `bad-id`, `switch-disabled`, `not-running`, `device-not-found`, `timeout`, `helper-exited`, `stopped`, hoặc lỗi của helper (`hresult-0x…`).
`reason`: `not-windows` (ngoài Windows, không sinh helper), `helper-failed` (chết quá 3 lần: chờ 0,5 s, 1,5 s, 4 s rồi bỏ cuộc; `start()` lại sẽ thử lại từ đầu; sống > 60 s thì đếm lại từ 0).

## Giao thức helper (một tiến trình, JSON theo dòng)

Vào: `list` | `vol:<id>:<0..1>` | `mute:<id>:<0|1>` | `meter:1|0` | `device:<id>` (`master` = thiết bị mặc định).
Ra: `ready`, `list`, `peak` (chỉ khi meter bật; chỉ app có mức > 0.001; bỏ dòng giống dòng trước), `ack` (device luôn có; vol/mute có), `err`.
Helper tự gộp lệnh `vol`/`mute` cùng id trong một đợt (kéo thanh trượt), tự thoát (mã 0) khi stdin đóng. Khi meter bật, mỗi ~2 s đọc lại danh sách phiên và phát `list` nếu đổi.
Id app: `${exe chữ thường bỏ .exe}|${FNV-1a 8 hex của SessionInstanceIdentifier}`; phiên hệ thống: `system-sounds|…`. Tên hiển thị = FileDescription nếu đọc được, không thì tên exe. Phiên hết hạn (expired) bị bỏ; phiên không phát vẫn có (`active:false`).

## API không chính thức (ghi rõ)

- `device:<id>` dùng COM `IPolicyConfig` (CLSID `870AF99C-171D-4F9E-AF0D-E63DF40C2BC9`, IID `F8679F50-850A-41CF-9C72-430F290290C8`): KHÔNG có trong tài liệu/SDK của Microsoft, có thể đổi hoặc biến mất ở bản Windows sau. Ba lớp chặn: (1) service từ chối khi `allowSwitch` tắt, (2) helper chỉ được sinh với `-AllowSwitch 1` mới chạy lệnh, (3) test tĩnh khẳng định cổng nằm trước lời gọi. Đặt cả ba vai trò (console, multimedia, communications).
- Pin Bluetooth: SetupAPI đọc `DEVPKEY_Bluetooth_Battery` `{104EA319-6EE2-4701-BD47-8DDBF425BBE5},2` (kiểu byte) trên các nút `BTHENUM`/`BTHLE`, ghép với endpoint âm thanh qua ContainerId. Cache 60 s; chỉ chạy khi có endpoint Bluetooth. Không có thuộc tính thì để trống (không bịa số).
- Không mở micro: chỉ `EnumAudioEndpoints(eRender)`; không dùng IAudioClient. Không phát âm thanh.

## Kết quả thử THẬT trên máy này (Windows 11, PowerShell 5.1)

Cấu trúc `list` thật: master 0.11 (chưa tắt tiếng), **5 app** (zalo, system-sounds, claude, rtkauduservice64, chrome; tất cả `active:false` lúc đo vì không phát gì), **2 thiết bị phát** (Speakers Realtek mặc định, Speakers tranScreen), **0 thiết bị Bluetooth, 0 pin** (máy không có tai nghe BT ghép đôi).

Đo (helper chạy trong tiến trình `powershell.exe`, đo bằng TotalProcessorTime):

| Trạng thái | CPU | Bộ nhớ |
|---|---|---|
| Khởi động tới `ready` / tới `list` | 0,47 s / 0,55 s (biên dịch C# ~0,5 s) | |
| Nhàn rỗi (meter tắt), 10 s | **0,000%** | WorkingSet ~74 MB, private ~60 MB |
| Meter 100 ms bật, 15 s | **0,61%** (< 1%) | WorkingSet ~74 MB |
| Sau `meter:0`, 5 s | **0,000%**, không còn dòng nào | |
| stdin đóng | thoát mã 0 | |

Nhàn rỗi bằng 0 vì vòng chính chặn vô hạn trên `BlockingCollection` (không có vòng ngủ định kỳ); chỉ khi meter bật mới dậy mỗi 100 ms.

Đã kiểm trên helper thật (kênh thật, nhưng KHÔNG đổi giá trị của người dùng):
- `vol:master:<giá trị hiện tại>`, `mute:master:<giá trị hiện tại>`, `vol`/`mute` của app đầu tiên với đúng giá trị hiện có: `ack ok:true` (đường ghi chạy được, giá trị không đổi).
- `vol:` id không tồn tại: `ack ok:false not-found`. Lệnh lạ: `err unknown-command`.
- `device:` khi `allowSwitch=0`: `ack ok:false switch-disabled`.
- `device:<thiết bị đang là mặc định>` khi `allowSwitch=1`: `ack ok:true`, mặc định sau đó vẫn là Speakers Realtek (xác nhận vtable IPolicyConfig đúng mà không đổi thiết bị).

## Điều CHƯA kiểm được (⚠️)

- ⚠️ Mức đỉnh khác 0: lúc đo không có app nào phát tiếng (và đã cấm tự phát âm thanh), nên chỉ thấy `peak:0`; luồng `peak` có số liệu thật chưa được quan sát. Cần người tích hợp thử khi đang phát nhạc.
- ⚠️ Pin Bluetooth: máy này không có thiết bị BT; `Batteries()` (SetupAPI) đã chạy được và trả 0 mục nhưng đường đọc giá trị thật chưa kiểm.
- ⚠️ Đổi sang một thiết bị KHÁC mặc định chưa thử (sẽ đổi thiết bị thật).
- ⚠️ Đặt âm lượng khác giá trị hiện tại chưa thử (sẽ đổi âm lượng thật); chỉ đã kiểm ghi cùng giá trị.
- Bộ nhớ ~74 MB do `powershell.exe` + trình biên dịch C# (Add-Type); không giảm được nếu không biên dịch sẵn DLL. Vì nạp lười nên chỉ tốn khi người dùng dùng tới âm thanh.

## Giới hạn

- Chỉ liệt kê phiên của thiết bị phát MẶC ĐỊNH (như bảng trộn âm của Windows); tối đa 128 phiên, 32 thiết bị.
- Mức đỉnh của app = đỉnh của phiên đó (nhiều phiên cùng exe là nhiều dòng).
- Thiết bị mặc định đổi từ ngoài (người dùng bấm trong Windows) chỉ thấy ở lần `list` sau (meter bật thì ≤ 2 s; còn lại khi gọi `refresh()`/`start()`).
- Test: `tests/audio/*.test.ts` (giả helper qua `AudioLauncher`); test thật `tests/audio/real.test.ts` bật bằng `AUDIO_REAL=1`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. Tạo service một lần ở main: `createAudioService({ allowSwitch: () => settings.ent.audio.allowDeviceSwitch, log })`; KHÔNG `start()` lúc khởi động app. Gọi `start()` khi lần đầu giao diện cần âm thanh (mở bảng âm thanh / bật visualizer) và `stop()` khi không còn dùng (hoặc khi tiết kiệm pin kéo dài).
2. Đăng ký IPC theo `AUDIO_CHANNELS` (tiền tố do bạn chọn): `state` -> `audio.state()`, `setVolume` -> `audio.setVolume`, `setMute` -> `audio.setMute`, `setDevice` -> `await audio.setDevice` (trả `{ok,error?}`), `meter` -> `audio.meter`. Đẩy `audio.onChange` ra renderer (đã giảm nhịp ≤ 10/s).
3. `meter(true)` chỉ khi island đang bung VÀ nhìn thấy (cửa sổ hiện, không bị ẩn/minimize, không ở chế độ tiết kiệm pin); `meter(false)` ngay khi thu gọn/ẩn. Khi tắt, helper không chạy vòng nào.
4. Khi người dùng đổi `EntSettings.audio.allowDeviceSwitch` lúc đang chạy, gọi `audio.applySettings()`.
5. Trước khi quit app gọi `audio.stop()` (helper cũng tự thoát khi stdin đóng nên không mồ côi nếu app bị kill).
6. `writeHelperScript()` ghi `audio-helper.ps1` vào `~/.agent-island/` (DATA_DIR); nếu muốn thư mục khác, truyền `createRealLauncher(dir)` qua `deps.launch`.
7. Trình cài đặt/đóng gói: không cần thêm DLL (không native module); cần `powershell.exe` có trong PATH (mặc định của Windows).
