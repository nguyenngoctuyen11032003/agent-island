# Tín hiệu Windows cho hồ sơ ngữ cảnh (M4, agent "signals")

Vùng: `src/main/profiles/**` (electron-free), `tests/profiles-signals/**`, file này. Không sửa `fullscreen-watch.ts` hay file nào ngoài vùng.
Hợp đồng dùng: `src/core/profile-types.ts` (`Signals`, `ForegroundFacts`, `ScreenShare`), không đổi.

## Xuất ra (export)

| File | Export chính |
| --- | --- |
| `foreground.ts` | `parseForeground(line)`, `createForegroundWatch({probe, onChange, intervalMs, islandMonitor, backoff})`, `powershellForegroundProbe({ownPid, writeScript, spawnFn})`, kiểu `ForegroundProbe`, `ForegroundSample`, `Rect` |
| `game-library.ts` | `createGameLibrary(deps)` (`get/refresh/cached`), `scanGameLibraries`, `exeInLibraries(path, libs)`, `normalizePath`, `parseVdf`, `parseSteamLibraryFolders`, `parseEpicManifest`, `parseRegDump` |
| `capture.ts` | `readCapture(deps)` → `{screenShare, apps}`, `parseCaptureConsent`, `classifyCapture`, `isMeetingApp`, `appNameFromKey` |
| `system.ts` | giao diện `IdleSource`, `LockSource`, `BatterySource`; `readIdleSeconds`, `readLocked`, `readBattery`; dự phòng `createProbeIdleSource` (GetLastInputInfo), `powershellBatterySource`, `parseBatteryJson` |
| `collector.ts` | `createSignalCollector(deps)` → `{start, stop, poke, refreshForeground, snapshot, getLibraries, refreshLibraries}` |
| `line-process.ts` | nội bộ: `spawnLineProcess`, `superviseLineProcess` (tiến trình dòng thường trú, khởi động lại lùi dần) |

## Cách cắm (người tích hợp)

```ts
const collector = createSignalCollector({
  onSignals: (s) => recognizer.update(s),           // gọi ngay khi tiền cảnh/chụp màn hình đổi, và nhịp tim ≤ 2 s
  islandMonitor: () => screen.dipToScreenRect(null, islandDisplay.bounds), // pixel vật lý; bỏ qua = mọi màn hình
  inputs: {
    calendarMeeting: () => cal.meetingCertainty,    // CalendarSignalSource
    callApps: () => calls.apps,                     // module Calls (ConsentStore mic/cam), ánh xạ {exe, kind}
    media: () => smtc.current,
    focusSession: () => pomodoro.running,
    idleSec: () => powerMonitor.getSystemIdleTime(),// rẻ nhất; không cần probe idle của tôi
    locked: () => isLocked,                         // powerMonitor "lock-screen" / "unlock-screen"
    battery: () => ({ percent, charging }),         // lấy từ module Hệ thống đã đọc sẵn (không spawn thêm)
    manualPrivacy: () => settings.privacyMode,
    scanLibraries: () => settings.profiles.scanLibraries,
    meetingApps: () => settings.profiles.meetingApps,
  },
});
collector.start(); // stop() khi thoát/ tắt tính năng
// Hồ sơ game: exeInLibraries(signals.foreground.path, collector.getLibraries())
```

Đầu vào kéo (idle, giờ, lịch) chỉ được đọc ở nhịp tim; nếu một đầu vào đổi cần phản ứng ngay thì gọi `collector.poke()`.

## Probe tiền cảnh (`foreground.ts`)

- MỘT tiến trình `powershell.exe` + C# (`Add-Type`), mỗi `intervalMs` (mặc định 500 ms) in MỘT dòng JSON nhưng chỉ khi dòng đổi. Script ghi ra `~/.agent-island/profile-foreground.ps1` (cùng `writeScript` của module `ps`).
- Dòng: `{"exe","path","cls","covers","zoomed","ignored","qns","mon":[l,t,r,b]}` hoặc `{"none":true,"qns":N}`.
- `path`: `OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION = 0x1000)` + `QueryFullProcessImageName`; không mở được thì rỗng và `exe` lấy từ `Process.ProcessName`. Không đọc/ghi bộ nhớ, không inject, không quyền cao hơn (có test chặn các API đó trong script). Không chạm anti-cheat vì chỉ truy vấn tên ảnh, giống Task Manager.
- Cửa sổ UWP (`ApplicationFrameWindow`): lấy tiến trình của `Windows.UI.Core.CoreWindow` con để `exe/path` là app thật (vd "video.ui", "netflix") thay vì `applicationframehost`. `cls` vẫn là lớp của cửa sổ ngoài.
- `ignored`: chính `OwnPid`, lớp shell (Progman, WorkerW, Shell_TrayWnd, CoreWindow…), hoặc cửa sổ `WS_EX_TOOLWINDOW`.
- `qns`: `SHQueryUserNotificationState` (1..7); lỗi → 0.
- Đóng stdin = probe tự thoát; `stop()` đóng stdin rồi mới `kill` sau 1,5 s. Probe chết thì watch phát `(null, 0)` rồi khởi động lại sau 1 s, 2 s, 4 s … tối đa 60 s; có dòng hợp lệ thì đặt lại bộ đếm.
- Mẫu thật (máy này): `{"exe":"chrome","path":"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe","cls":"Chrome_WidgetWin_1","covers":true,"zoomed":true,"ignored":false,"qns":5,"mon":[0,0,1920,1080]}`.
- ✅ Đã đo CPU: sau khi biên dịch xong (~0,4 s CPU lúc khởi động, ~70 MB working set), CPU ổn định ≈ 0 ms trên 10 s ở chu kỳ 500 ms.
- `onIslandMonitor` tính ở phía Node (so `mon` với `islandMonitor()`), nên đổi màn hình island chỉ cần `watch.refresh()`.

## Chia sẻ/quay màn hình (`capture.ts`) — kết quả KIỂM THẬT

Đọc bằng `reg query <khóa> /s` (như module Calls). Hai khóa:

```
HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\graphicsCaptureProgrammatic
HKCU\...\ConsentStore\graphicsCaptureWithoutBorder
```

Cấu trúc thật đọc trên máy này (Windows 11 26300):

- Khóa cha: chỉ `Value` (REG_SZ `Allow`) và `LastSetTime` (REG_QWORD).
- Khóa con theo app: gói UWP đặt tên `<PackageFamilyName>` (`Microsoft.ScreenSketch_8wekyb3d8bbwe`, `MicrosoftTeams_8wekyb3d8bbwe`), app Win32 nằm dưới `NonPackaged\<đường dẫn thay "\" bằng "#">` (cùng quy ước với `microphone`; ví dụ `C:#Program Files#obs-studio#bin#64bit#obs64.exe` có thật dưới `microphone\NonPackaged`).
- Giá trị: `Value` (`Allow`/`Prompt`/`Deny`), `LastSetTime`, và khi app từng chụp: `LastUsedTimeStart`, `LastUsedTimeStop` (REG_QWORD, FILETIME = số khoảng 100 ns từ 1601-01-01 UTC), kèm `LastUserAnnotatedLabel` và `PersistedInDatabase` (REG_DWORD).
- Bằng chứng có thật: `graphicsCaptureWithoutBorder\Microsoft.ScreenSketch_8wekyb3d8bbwe` có `LastUsedTimeStart = 0x1dd5b859732e29a` (2026-10-14 02:42:01.6455 UTC) và `LastUsedTimeStop = 0x1dd5b859736d9e9` (02:42:01.6715 UTC): đúng một lần chụp ảnh màn hình ngắn ~26 ms bằng Snipping Tool. Tức là khóa CÓ ghi thời điểm chụp qua Windows.Graphics.Capture, và Start < Stop khi đã kết thúc.
- `MicrosoftTeams_8wekyb3d8bbwe` có mặt ở cả hai khóa nhưng chỉ có `Value=Prompt` và `LastSetTime`, KHÔNG có Start/Stop; `NonPackaged` của `graphicsCaptureWithoutBorder` là khóa trống (chỉ `Value`/`LastSetTime`), không có khóa con app Win32 nào.

Quy tắc: đang chụp khi `Start > 0` và (`Stop = 0` hoặc `Start > Stop`; thiếu Stop coi như 0). Bỏ app có Start cũ hơn 12 giờ (khóa kẹt do tiến trình chết). Kết quả:

- `"yes"`: có app đang chụp VÀ tên app khớp danh sách app họp (`meetingApps`; token ≥ 4 ký tự khớp theo chuỗi con, ngắn hơn phải bằng nhau).
- `"maybe"`: có app lạ đang chụp (OBS, Snipping Tool ghi hình, trình duyệt…).
- `"no"`: không thấy dấu vết. KHÔNG có nghĩa chắc chắn không chia sẻ.
- Tên app trả về đã chuẩn hóa chữ thường: gói UWP bỏ hậu tố `_PublisherId`, có bảng đổi tên nhỏ (`microsoftteams` → `ms-teams`, `microsoft.screensketch` → `snippingtool`); app Win32 là tên exe bỏ `.exe`. Khi so với tên tiến trình nơi khác nên dùng `isMeetingApp(app, meetingApps)` chứ đừng so bằng nhau.

⚠️ CHƯA kiểm được (cần phần mềm thật, tôi không làm gì ảnh hưởng người dùng):
- Teams / Zoom / Meet chia sẻ màn hình thật có tạo khóa Start/Stop ở hai khóa này hay không. Máy này chưa có dấu vết nào của Teams (chỉ `Prompt`). Rất có thể app dùng DXGI Desktop Duplication hoặc cơ chế riêng thì KHÔNG để lại dấu; vì vậy `"no"` không đáng tin tuyệt đối. Nên giữ NÚT CHE RIÊNG TƯ THỦ CÔNG luôn sẵn sàng và coi `"yes"` là tín hiệu mạnh nhưng `"no"` là "không biết".
- Hành vi khi quay màn hình dài (Stop = 0 trong lúc đang quay) chưa quan sát trực tiếp; suy theo cách module Calls đọc mic/camera (Stop = 0 khi đang dùng) và theo việc cặp Start/Stop của Snipping Tool có đúng thứ tự ở trên.
- Win32 `NonPackaged` cho capture chưa từng thấy khóa con trên máy này; định dạng suy ra từ `microphone\NonPackaged`.

## Thư viện game (`game-library.ts`)

Chỉ đọc. Nguồn: Steam (`HKCU\Software\Valve\Steam` `SteamPath`, dự phòng `HKLM\...\WOW6432Node\Valve\Steam` `InstallPath`; `steamapps\libraryfolders.vdf` định dạng mới `"path"` và cũ `"1" "D:\\Lib"`; lấy `<thư viện>\steamapps\common`), Epic (`%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item` → `InstallLocation`), Xbox (`<ổ>:\XboxGames` cho C..Z + dữ liệu dạng đường dẫn ổ đĩa dưới `HKLM\SOFTWARE\Microsoft\GamingServices\PackageRepository\Root`), GOG (`HKLM\SOFTWARE\WOW6432Node\GOG.com\Games\*` giá trị `path`). Chỉ giữ thư mục tồn tại, không nhận gốc ổ đĩa (sẽ khớp mọi thứ), mỗi lần kiểm có hạn 3 s (ổ mạng treo không chặn). Cache 10 phút; các lệnh gọi đồng thời dùng chung một lần quét.

✅ Đã kiểm bằng dữ liệu mẫu (VDF Steam mới/cũ, manifest Epic, đầu ra reg.exe) và quét thật trên máy này: trả mảng rỗng, không ném lỗi.
⚠️ Máy này KHÔNG cài Steam/Epic/Xbox/GOG nên chưa quét được thư viện thật. Riêng nhánh Xbox GamingServices chưa biết cấu trúc registry chính xác, tôi lấy mọi giá trị REG_SZ dạng `X:\...` và bỏ qua nếu thư mục không tồn tại; nhánh `XboxGames` theo ổ đĩa là chắc chắn hơn.

## Hệ thống (`system.ts`)

- Idle: ưu tiên cắm `powerMonitor.getSystemIdleTime()` qua `inputs.idleSec`. Dự phòng electron-free: `createProbeIdleSource()` (PowerShell + `GetLastInputInfo`, 1 dòng/2 s, tự khởi động lại; dòng quá cũ thì `read()` trả null). Đây là MỘT tiến trình PowerShell nữa nên chỉ dùng khi không có Electron.
- Khóa máy: chỉ giao diện `LockSource`.
- Pin: ưu tiên dùng số đã có từ module Hệ thống. Dự phòng `powershellBatterySource()` (`Get-CimInstance Win32_Battery`, ~0,5 s mỗi lần: gọi ≥ 60 s/lần). `BatteryStatus` 2, 3, 6, 7, 8, 9, 11 tính là đang sạc/cắm điện; không có pin → null.
- ✅ Chạy thật: `{"percent":100,"charging":true}`, idle probe trả 0 s, không rò tiến trình.

## Kiểm thử

`tests/profiles-signals/**`: parse dòng probe (hỏng, thiếu trường, chuỗi dài bị cắt, qns lạ), watch với probe giả (chỉ phát khi đổi, lùi dần khi chết, đặt lại bộ đếm, `stop()` hủy hẹn, onIslandMonitor), tiến trình dòng (chunk, đệm quá lớn, stop êm), VDF/Epic/reg, quét tổng hợp bằng fs/registry giả, cache, registry capture (cấu trúc thật + FILETIME), idle/pin, collector hợp nhất. Test `real.test.ts` đọc thật registry/thư viện game (chỉ kiểm không ném lỗi); thêm `PROFILE_REAL=1` để chạy probe PowerShell thật.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. Hợp nhất với `fullscreen-watch.ts` để tránh hai tiến trình PowerShell cùng đọc cửa sổ tiền cảnh: dựng `decideFullscreen` từ mẫu của `createForegroundWatch` (`exclusive = qns === 3 || qns === 4`, `monitor` có trong `ForegroundSample`, `exe/covers/zoomed/ignored` giống). Sau khi hợp nhất, `fullscreen-watch.ts` có thể bỏ probe riêng. Tôi không sửa file đó.
2. Cắm `inputs.idleSec` bằng `powerMonitor.getSystemIdleTime()`, `locked` bằng sự kiện `lock-screen`/`unlock-screen`, `battery` từ module Hệ thống; không cần `createProbeIdleSource`/`powershellBatterySource`.
3. Cắm `islandMonitor` bằng `screen.dipToScreenRect(null, display.bounds)` (cùng hệ tọa độ pixel vật lý như fullscreen-watch) và gọi `collector.refreshForeground()` khi màn hình hoặc vị trí island đổi.
4. Tiết kiệm pin: `captureEveryMs` mặc định 5 s (một lần `reg.exe` x2 mỗi lượt); có thể tắt hẳn bằng `captureEnabled()` khi ở chế độ tiết kiệm pin, hoặc truyền chu kỳ theo `ecoMs(5000)` lúc dựng.
5. Hồ sơ Game: dùng `exeInLibraries(signals.foreground.path, collector.getLibraries())` và loại trừ chính các launcher (steam, epicgameslauncher...) nếu cần; `getLibraries()` rỗng khi `scanLibraries` tắt hoặc chưa quét xong (quét bắt đầu ở `start()`).
6. Hồ sơ Trình chiếu/Riêng tư: `screenShare === "yes"` mới nên tự bật lớp phủ riêng tư; `"maybe"` chỉ nên gợi ý (chip "Có phải bạn đang chia sẻ màn hình?"); luôn giữ nút che thủ công. Tên trong `captureApps` đã chuẩn hóa (xem trên).
7. `settings.profiles.meetingApps` đi qua `inputs.meetingApps()` để cả mic/camera và chụp màn hình dùng cùng một danh sách.
8. Hợp đồng `profile-types.ts` không cần đổi.
