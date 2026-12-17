# M4-core: lõi hồ sơ ngữ cảnh thuần (nhận diện và bộ máy trạng thái)

Vùng của agent core (Prompt mục 8.1, 8.2, 8.3, 8.5). Chỉ tạo file mới; không sửa `profile-types.ts`, `arbiter.ts`, `activity.ts`, `src/main/**`, `src/renderer/**`.
Mọi hàm THUẦN: không Electron, không I/O, không `Date.now()` (thời gian lấy từ `signals.now`), không đổi đầu vào, cùng đầu vào cùng đầu ra (kể cả khi đảo thứ tự mảng đầu vào).

| File | Nội dung |
|---|---|
| `src/core/profile-detect.ts` | `builtinProfiles`, `mergeProfiles`, `enabledProfiles`, `orderedPrimaries`, `evidenceFor`, `matches`, `normApp`, `normPath`, `isBrowser`, `BROWSER_APPS` |
| `src/core/profile-engine.ts` | `step`, `initialEngineState`, `setOverride`, `clearOverride`, `cycleOverride`, `explainBecause`, `explainOverlays`, `learnWrong`, `excludeApp`, `resolvePolicy`, `profileView` |
| `tests/profiles/core-detect.test.ts`, `core-engine.test.ts`, `core-helpers.ts` (tiện ích, không phải test) | 92 test |

## Cách dùng (người tích hợp)

```ts
let eng = initialEngineState(Date.now());                 // lưu được bằng JSON
// mỗi khi tín hiệu đổi, hoặc khi đến wakeAt:
const { state, next, wakeAt } = step(eng, signals, settings.profiles, libraries);
eng = next;                                               // state là ProfileState của hợp đồng
// lên lịch setTimeout(wakeAt - now) nếu wakeAt có mặt (hủy cái cũ)
```

- `libraries`: thư mục gốc thư viện game đã quét (chỉ cần khi `settings.scanLibraries`; người tích hợp truyền `[]` khi tắt).
- `ended` KHÔNG tự xóa: giữ tới khi có hồ sơ kết thúc mới hơn. Khử trùng bằng `ended.to` (nếu `to` đã xử lý thì bỏ qua) rồi tạo thẻ aftercare theo `policy.aftercare` của `ended.id`.
- Ghi đè: `eng = setOverride(eng, id, minutes, now)` / `clearOverride(eng)` / `cycleOverride(eng, settings, now)`; sau đó gọi `step` ngay để cập nhật `state`.
- "Sai rồi": `settings.corrections = learnWrong(settings, state, fgExe, now)`. "Không áp hồ sơ này cho ứng dụng này nữa": `settings.excludedApps = excludeApp(settings, profileId, exe)`.
- Chính sách đưa vào trọng tài: `profileView(state, mergeProfiles(settings))` trả `ProfileView` (policy đã hợp, lớp phủ chỉ siết).
- Dòng "Bật vì": `explainBecause(state)` trả `{ key: "profile.because.<kind>", kind, detail?, profile }[]`; renderer/người tích hợp dịch (ví dụ họp + calendar + call-app → "đang họp Teams (lịch và mic)"). Lớp phủ: `explainOverlays(eng)`.

## Quy tắc nhận diện đã cài (mục 8.1)

| Hồ sơ | Khớp khi (OR giữa các dòng; thứ tự bằng chứng cố định) |
|---|---|
| Họp | `calendar` certain; `calendar` possible chỉ khi có bất kỳ mic/cam; `call-app` mic/cam do app trong `meetingApps` (+`rule.apps`); `meeting-app-foreground` khi app họp ở tiền cảnh VÀ có bất kỳ mic/cam |
| Tập trung | `focusSession` |
| Trình chiếu | `qns==4`; `foreground.cls=="screenClass"` (không phân biệt hoa thường); `screenShare=="yes"` kèm `captureApps` (mỗi app một bằng chứng) |
| Xem phim | tiền cảnh `covers`, không phải game, và (media đang phát có video, hoặc exe trong `playerApps`, hoặc trình duyệt kèm media đang phát). Bằng chứng: `player-app`, `media-playing`, `fullscreen-video` |
| Chơi game | tiền cảnh exe trong `gameApps` (+`rule.apps`) hoặc đường dẫn nằm trong thư mục thư viện (`game-app`); hoặc `qns==3 && covers && không phải phim` (`qns-d3d`). Trình duyệt và trình phát phim không bao giờ là game, kể cả khi nằm trong `gameApps` |
| Ngủ | `rule.schedule` (qua nửa đêm khi start > end; phần sáng sớm tính theo ngày đã bắt đầu đêm đó; `days` rỗng hoặc start == end thì không khớp) |
| Vắng mặt | `locked`, hoặc `idleSec >= idleMinutes*60` (mặc định 5; `idleSec == null` thì không) |
| Pin yếu | `battery.percent < batteryBelow (20)` và không sạc |
| Riêng tư khi chia sẻ | `manualPrivacy`, hoặc `screenShare` là yes/maybe |
| Hồ sơ riêng | một trong: tiền cảnh thuộc `rule.apps`, `schedule`, `idleMinutes`, `batteryBelow` (OR; luật rỗng không bao giờ khớp) |

Chung: bỏ qua `foreground.ignored`; tên ứng dụng so khớp chữ thường bỏ ".exe"; `excludedApps[id]` loại cả hồ sơ khi tiền cảnh bị loại, và bỏ riêng bằng chứng nêu tên app bị loại (vd mic của Discord);
`corrections` (count >= 1, cùng hồ sơ, cùng exe tiền cảnh hoặc exe rỗng, cùng bằng chứng chính = bằng chứng đầu tiên) làm hồ sơ không khớp.

## Bộ máy trạng thái (mục 8.2)

- Hồ sơ chính = hồ sơ đầu tiên theo `settings.priority` (thiếu thì nối theo mặc định, hồ sơ riêng thiếu theo id, "normal" luôn có) mà đã khớp liên tục >= `enterMs`.
- Đang giữ hồ sơ X: giữ nếu X còn khớp, hoặc đã mất khớp < `exitMs`. Có hồ sơ ưu tiên cao hơn X đã ổn định thì chuyển ngay. Hồ sơ ưu tiên thấp hơn không giành chỗ của X.
- `pending`: `{mode:"exit", to, at}` khi đang chờ rời; `{mode:"enter", to, at}` cho hồ sơ ưu tiên cao hơn đang đếm 3 giây (chỉ ghi cái quan trọng nhất).
- Ghi đè chỉ che đầu ra; bộ máy tự động vẫn chạy ngầm, nên hết hạn là về đúng trạng thái tự động (không phải đếm lại trễ vào). `state.override` chỉ có khi ghi đè đang có hiệu lực. Ghi đè vào lớp phủ, hồ sơ tắt hoặc không tồn tại bị bỏ qua.
- Lớp phủ tính độc lập (kể cả khi bị ghi đè), theo `enterMs/exitMs` của chính nó (mặc định: tức thì, riêng "Riêng tư khi chia sẻ" rời sau 10 giây). Lớp phủ riêng (custom, kind overlay) chưa được hỗ trợ vì `ProfileState.overlays` chỉ chứa `BuiltinOverlayId`.
- `wakeAt` (luôn > now): hết trễ vào/ra đang chờ, hết ghi đè, hết trễ lớp phủ. KHÔNG tính các mốc phụ thuộc tín hiệu thay đổi theo thời gian (idle chạm 5 phút, đổi khung giờ Ngủ, mốc 60 giây của lịch): người tích hợp vẫn phải gọi `step` định kỳ (đề nghị 5 giây khi island mở, 30 giây khi ẩn) hoặc khi tín hiệu đổi.

## Giá trị mặc định đã chọn (Prompt không nêu rõ)

- `normal` của các hồ sơ yên lặng: theo bảng 8.3 là "vào hộp thư im lặng" nên dùng `inbox-silent` (Họp, Tập trung, Trình chiếu, Xem phim, Game, Ngủ); Vắng mặt dùng `inbox`.
- `permission`: `chip` ở Trình chiếu, Xem phim, Game; còn lại `auto-expand`. `hidePrivate`: Họp, Trình chiếu, Riêng tư khi chia sẻ. `sound`: Bình thường/Vắng mặt `normal`; Họp, Tập trung, Phim, Game `minimal`; Trình chiếu, Ngủ `off`; Pin yếu `minimal`; Riêng tư `minimal`.
- Pin yếu KHÔNG đặt `hidePrivate` (ẩn nội dung không giúp gì khi pin yếu); chỉ `sound: minimal`.
- Ngủ: bật sẵn nhưng chưa có khung giờ nên không bao giờ khớp cho đến khi người dùng đặt `rule.schedule` (qua `builtinPatch.sleep.rule`).
- Icon (tên trong `renderer/icons.tsx`): normal `sparkle`, meeting `camera`, focus `focus`, presenting `expand`, movie `play`, game `keyboard`, sleep `moon`, away `pause`, low-battery `battery`, private-share `shield`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. Hợp đồng không đổi. Gợi ý (không bắt buộc): thêm `EvidenceKind "custom-app"` cho hồ sơ riêng; hiện hồ sơ riêng khớp theo app tiền cảnh đang dùng `"player-app"` làm bằng chứng.
2. `Signals` thiếu cờ "màn hình mở rộng/máy chiếu": luật "màn hình mở rộng + cửa sổ toàn màn hình" của Trình chiếu chưa cài (tự nó không đủ làm bằng chứng, các tín hiệu khác đã khớp riêng). Nếu muốn dùng, thêm `Signals.extendedDisplay: boolean`.
3. `Signals` không có danh sách tiến trình đang chạy: Game/Phim chỉ xét cửa sổ TIỀN CẢNH (Alt+Tab giữ nhờ `exitMs`). Cờ Game Mode và mức dùng GPU chưa có trong `Signals` nên chưa dùng.
4. Người tích hợp phải: quét thư viện game thành `libraries` (thư mục gốc), gọi `step` định kỳ + theo `wakeAt`, lưu `EngineState` nếu muốn giữ qua khởi động lại (JSON thuần), lưu `corrections`/`excludedApps` do `learnWrong`/`excludeApp` trả về, và khử trùng `state.ended` theo `ended.to`.
5. `learnWrong` cần `now` (tham số thứ 4) để ghi `at`; trả `corrections` mới (không đổi settings cũ).
6. `qns == 6` (Focus/giờ yên lặng của Windows) chưa làm khớp hồ sơ nào (`EvidenceKind "windows-focus"` chưa dùng). Nếu muốn island "tuân theo", ánh xạ ở nơi tích hợp (vd coi như `focusSession`).
7. `resolvePolicy` chỉ siết `hidePrivate`, `sound`, `permission`; các trường còn lại lấy của hồ sơ chính. Nếu trọng tài cần ghép phức tạp hơn thì tự dựng từ `ProfileView.primary/overlays`.
