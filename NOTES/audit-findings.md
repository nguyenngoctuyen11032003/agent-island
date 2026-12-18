# Phát hiện kiểm kê (gộp dần từ các agent chỉ-đọc)

## A4 Media / giải trí / điều khiển
Đã kiểm, không lỗi: `core/art-contrast` đã nối renderer; `lyricsOffsets` đã áp ở main; ControlsTab, MirrorTab, MediaEmpty đủ trạng thái.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A4-01 | P1 | media-extras/LyricsPanel.tsx:36 | Chỉnh offset ±0,5 s không dịch lời cho tới khi đổi bài | tăng nonce / áp offset ở renderer |
| A4-02 | P1 | MediaTab.tsx:168-174 | Thiếu nút Xáo trộn/Lặp (cần kênh IPC); "Thích" không có trong SMTC | thêm nút theo caps, ẩn Thích |
| A4-03 | P2 | MediaTab.tsx:171 | aria-label Phát/Tạm dừng không đổi theo trạng thái | đổi theo `playing` |
| A4-04 | P2 | ToolsTab.tsx:221 | `notes:save` không try/catch, timer không dọn | bọc lỗi, cleanup |
| A4-05 | P2 | SystemTab.tsx:233; main/modules/system.ts:129 | so sánh chuỗi tiếng Việt từ main | main trả mã, renderer dịch |
| A4-06 | P3 | MirrorTab.tsx:138 | camera đã rút → Thử lại lặp mãi | rơi về camera mặc định |
| A4-07 | P3 | ShelfTab.tsx:117,126 | aria-hidden + aria-label; QR thiếu nhãn | sửa ARIA |
| A4-08 | P3 | SystemTab.tsx:205,241,248 | meter thiếu valuetext, class lặp, snooze không phản hồi | sửa |
| A4-09 | P3 | ToolsTab.tsx:277,206 | locale cứng vi-VN/en-US; deps effect thiếu | dùng locale chung |
| A4-10 | P3 | Chips.tsx:304-316 | countdown thiếu role/fallback tone | thêm |
| A4-11 | P3 | PeekView.tsx:275 | ARIA đọc lặp | bỏ trùng |
| A4-12 | P3 | MediaTab.tsx:55 | khóa i18n ép `as never` | khai báo vào kiểu Key |

## A1 Island lõi
`IslandFrame`/`ViewSwitch`/`flip.ts` và `core/island-state.ts` chưa nối vào App.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A1-01 | P1 | App.tsx:318; island.css:152 | animate width/height/borderRadius bằng spring, `will-change: width,height` (cửa sổ vẽ phần mềm) | dùng IslandFrame (FLIP), bỏ will-change |
| A1-04 | P1 | App.tsx:198,307,133; index.ts:194 | island ghim bằng click có thể kẹt mở (không thu khi click ngoài/blur) | thu khi blur/click ngoài hoặc nối island-state |
| A1-02 | P2 | App.tsx:270,288,325 | pill đo lại sau commit → nhảy hai nhịp, chữ xuống dòng khi co giãn | đo bằng useLayoutEffect |
| A1-03 | P2 | App.tsx:103 | vùng chuột không phủ mép trên (marginTop 8) → thu nhầm; vào/ra cùng hình chữ nhật | mở top, vùng ra rộng hơn |
| A1-05 | P2 | core/placement.ts:188; island.css:151 | contentAlign không áp, island lệch ~330px khi đặt sát trái/phải | truyền contentAlign vào layout |
| A1-06 | P2 | placement.ts:193; window.ts:38 | taskbar ở mép trên bị đè (dùng bounds.y) | dùng workArea.y |
| A1-09 | P2 | island.css:266,450,803 | transition width trên thanh tiến độ | scaleX |
| A1-07 | P3 | window.ts:35 | notch chỉ darwin | ghi giới hạn |
| A1-08 | P3 | App.tsx:165,217 | innerWidth không lắng nghe resize | gộp winW |
| A1-10 | P3 | island.css:603 | glow-field blur + animate background-position | opacity/tĩnh |
| A1-11 | P3 | App.tsx:227 | noticeH đo bằng useEffect | useLayoutEffect |
| A1-12/13/14 | P3 | App.tsx / island.css | px và màu cứng nhân đôi giữa JS/CSS, palette `--is-*` ngoài `--ai-*` | gom biến |
| A1-15 | P3 | Pill.tsx:187 | cuộn âm lượng đổi bề rộng pill | min-width |
| A1-16 | P3 | App.tsx:141 | chính sách về home 800 ms khó đoán | ghi chú |

## A2 Agent + duyệt quyền
Server nội bộ, PermissionBroker, i18n: đã kiểm, ổn.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A2-01 | P1 | main/preload.ts:26 | `invoke` trần ngoài allowlist; handler không kiểm senderFrame | allowlist tường minh, kiểm senderFrame ở kênh nhạy cảm |
| A2-02 | P2 | AgentsTab.tsx:30 | launch không có busy → mở 2 terminal; không try/catch | busy + try/finally |
| A2-03 | P2 | Timeline.tsx:21,42 | thiếu class `sens` ở chế độ riêng tư | thêm |
| A2-04 | P2 | main/launch.ts:54; ipc-core.ts:28 | chuỗi launch tiếng Việt cứng từ main | trả mã reason |
| A2-05 | P2 | Notice.tsx:166 | một yêu cầu quyền không có Countdown | thêm |
| A2-06 | P2 | PermQueue.tsx:33; Notice.tsx:96 | hết hạn vẫn bật nút | vô hiệu nút khi expired |
| A2-07..14 | P3 | Notice.tsx:115; AgentsTab.tsx:128,78; remote/store.ts:178; remote/script.ts:117; LogView.tsx:27; UsageRings.tsx:82; Timeline.tsx:14 | timer không cleanup, xóa lịch sử không xác nhận, revoke lỗi im lặng, token không kiểm định dạng, sens/aria/i18n nhỏ | sửa theo từng dòng |

## A8 Hiệu năng / độ tin cậy (đọc tĩnh, chưa đo)
Ước tính 6–9 tiến trình thường trú (vượt 4), ~11 setInterval, 3–5 PowerShell thường trú.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A8-01 | P1 | main/index.ts:71; island.css:462 | tắt GPU nhưng glass dùng blur + animation 22 s vô hạn | tắt khi thu gọn/idle |
| A8-02 | P1 | modules/calls.ts:38 | spawn reg.exe ×2 mỗi 5 s | tăng chu kỳ, pause khi ẩn/khóa |
| A8-03 | P1 | modules/system.ts:108 | PowerShell đọc pin mỗi 60 s; tick 2 s luôn chạy | powerMonitor; tick theo expanded |
| A8-04 | P1 | profiles/foreground.ts:67 | PS poll 500 ms thường trú | nới chu kỳ khi lock/idle/pin |
| A8-05 | P2 | modules/peeks.ts:110; fullscreen-watch.ts:120 | PS poll 150/500 ms | ≥500–1000 ms; hợp nhất probe |
| A8-06 | P2 | modules/notifications.ts:391 | interval 2 s so cài đặt | dùng onSettingsChanged |
| A8-07 | P2 | app/schedule.ts | timer rải rác không pause khi suspend/lock | gom vào Scheduler |
| A8-08 | P2 | main/window.ts:62 | backgroundThrottling:false; interval renderer không dừng khi ẩn | dừng poll khi ẩn |
| A8-09 | P2 | renderer/useSnapshot.ts | toàn bộ Snapshot re-render | selector/so sánh nông |
| A8-10 | P2 | renderer/Expanded.tsx:3 | tab nặng import tĩnh | React.lazy |
| A8-11 | P2 | AgentsTab.tsx:130; ShelfTab | danh sách chưa ảo hóa | cắt N + xem thêm / content-visibility |
| A8-12 | P2 | ent.ts, la/ws.ts, phone/* | timer rải rác | gom Scheduler |
| A8-13..18 | P3 | ps.ts, ent.ts, schedule.ts:40, assistant.ts:261, tls.ts:193, tools-wire.ts:49, island.css | ghi đồng bộ/không nguyên tử, execFileSync icacls, backdrop-filter toast, animation vô hạn | sửa theo từng dòng |

## A7 Icon / token / a11y (số đếm xấp xỉ bằng grep)
183 hex/rgb cứng ngoài tokens.css (island.css 123, settings.css 13, assistant.css 10); 125 biến `--is-c-*` hex song song với `--ai-*`; 2 emoji-icon; 5 export icon không dùng; nút chỉ-icon thiếu nhãn: 0; vùng chạm <44px còn ở `prf-icon-btn`, 2 nút assistant.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A7-01 | P1 | island.css:9-133 | bảng màu `--is-c-*` hex ngoài `--ai-*`, đổi theme không đổi island | ánh xạ sang `--ai-*` |
| A7-03 | P1 | format.ts:7 | màu `ended` #55555c ≈2.8:1 trên nền đen | nâng ≥ #767680 |
| A7-02 | P2 | format.ts:7; themes.ts; ThemePicker | màu trạng thái hex trong TS, forced-colors không ghi đè | dùng `var(--ai-*)` |
| A7-04 | P2 | tokens.css:75,146 | `fg-faint` trên `surface-hover` 4.17/4.28 < 4.5 | chỉnh token + mở rộng test |
| A7-05 | P2 | tokens.css:100 | chữ trắng trên `allow-hover` 4.58:1 sát ngưỡng | làm đậm |
| A7-06 | P2 | tokens.css:149,70 | viền ô nhập `--ai-line` 1.1–1.9:1 | dùng line-strong, nâng tương phản |
| A7-07 | P2 | island.css:251,594,656,754; settings.css:134,241; assistant.css:40; inbox.css:17; launcher.css:10 | `outline:none` trên ô nhập | `:focus-within` / outline 2px |
| A7-09 | P2 | icons.tsx, agents/icons, roster/icons, ProviderIcon, LiveIcon | độ dày nét không thống nhất, không snapSize | một `<Svg>` chung |
| A7-15 | P2 | Pill.tsx:127; 10 lớp nút ngoài IconButton | không ép nhãn | chuyển sang IconButton + quét tĩnh |
| A7-16 | P2 | prf-icon-btn, aix-pick-btn, aix-think-btn | vùng chạm <44px | `::after` 44px |
| A7-19 | P2 | a11y.css:37 | forced-colors chưa kiểm bằng mắt | kiểm sau A7-01 |
| A7-08,10..14,17,18,20 | P3 | icons.tsx, controls/icons, appIcons, FeatureBoundary:19, MediaTab:25, LyricsPanel:109, a11y.css, NOTES/a11y.md | mã chết strokeWidth, icon lệch lưới/trùng, ký tự `⚠ ♪` làm icon, spinner reduced-motion, tài liệu lỗi thời | sửa/gom |

## A5 Trợ lý + launcher
Markdown không XSS; quyền CLI an toàn (`--tools ""`, `-s read-only`); i18n đủ vi/en.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A5-01 | P1 | main/index.ts:270; chat-controller.ts:247 | thoát app khi đang stream không hủy tiến trình con | gọi `chat.stop()` ở before-quit |
| A5-02 | P1 | main/app/actions.ts:20; ipc-assistant.ts:59 | xác nhận `open` tìm mờ lại và mở tệp bất kỳ (kể cả .exe/.bat/.lnk) | lưu path đã xem trước, từ chối đuôi thực thi |
| A5-03 | P2 | ipc-assistant.ts:49 | `assistant:confirm` chưa gỡ (đường chạy hành động thô, không caller); `assistant:send/stop/history/clear` cũng không caller | xóa handler |
| A5-04 | P2 | modules/tts.ts:135 | waiter hết hạn không gỡ → lệch âm thanh | splice / id yêu cầu |
| A5-05 | P2 | assistant/errors.ts:10 | hạn mức nội bộ bị coi là rate_limited; offline không khớp `fetch failed` | thêm mã/regex |
| A5-06 | P2 | core/voice-intent.ts:11; AssistantView.tsx:322 | giọng "ok/ừ" xác nhận được thẻ `open`/`search` | không cho giọng xác nhận `open`; cụm rõ ràng |
| A5-07 | P2 | modules/assistant.ts:291 | `send` cũ không hủy lượt trước (mã chết) | xóa cùng A5-03 |
| A5-08..13 | P3 | assistant.ts:100; voice.ts:186; chat-controller.ts:258; Markdown.tsx:57; styles/launcher.css; launcher.ts | streamApi không timeout, installZip không kiểm ok, `failed` là trạng thái cuối, table thiếu role, launcher cắt dòng, hai đường launcher song song | sửa theo từng dòng |

## A3 Hộp thư / lịch / hồ sơ / thông báo
i18n khớp khóa, đủ ba trạng thái, iCal xử lý TZID/DST: đã kiểm, ổn.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A3-01 | P1 | renderer/inbox/useInbox.ts:6,74; main/features/inbox.ts:37 | cuộn quá 400 tin: limit >500 rơi về 100, danh sách teo, tin cũ mất | dùng offset, nối trang |
| A3-02 | P1 | main/modules/notifications.ts:67; useInbox.ts:8,66 | toast→hộp thư 1,2–1,4 s (poll PS ≤1,5 s + throttle 400 ms cuối) | giảm chu kỳ ≤100 ms, throttle leading+trailing |
| A3-03 | P2 | modules/profile.ts:135; core/profile-engine.ts:187 | ghi đè hồ sơ mất khi khởi động lại | lưu override+until |
| A3-04 | P2 | notifications.ts:253; windows-toast.ts:86; store.ts:733 | đóng toast ở island bị tính "đã đọc" | bỏ qua `gone` do chính lệnh remove |
| A3-05 | P2 | main/features/profile.ts:29 | `patch()` không await/catch, báo ok giả | await + try/catch |
| A3-07 | P2 | NotificationsTab.tsx:91 | aria-label thay nội dung toast | label gồm app+tiêu đề+nội dung |
| A3-11 | P3 | notifications.ts:373 | OTP hiện nguyên ở pill 6 s; title có thể chứa mã | che mã ngay từ đầu |
| A3-06,08,09,10 | P3 | features/profile.ts:48; inbox.ts:132; calendar.ts:20; CalendarTab.tsx:39; useToday.ts:10 | builtinPatch đóng băng, chuỗi VN cứng ở main, ErrorState đè dữ liệu, ngày cũ qua nửa đêm | sửa |

## A6 Cài đặt / onboarding / điện thoại
`phone.allowDanger` mặc định TẮT (đã xác nhận); lõi ghép đôi (TTL 2 phút, khóa sai) ổn; i18n phone/onboarding khớp.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A6-01 | P0 | renderer/settings-cfg.ts:59 ↔ main/features/cfg.ts:26 | "Xuất cấu hình": main tự ghi file rồi trả `{ok,path,count}`, renderer đòi chuỗi → báo lỗi dù file đã ghi | thống nhất hợp đồng |
| A6-02 | P0 | settings-cfg.ts:65-68; Settings.tsx:245-259; cfg.ts:42 | Nhập/Đặt lại mục/Đặt lại tất cả: renderer bỏ qua `patch`, không gọi `settings:set`, vẫn báo xong → không đổi gì | áp `patch` qua `settings:set` |
| A6-03 | P1 | settings-cfg.ts:65 ↔ cfg.ts:43 | gửi chuỗi nhưng main đọc `arg.text` → mở hộp thoại chọn tệp ngoài ý muốn | gửi `{text}` |
| A6-04 | P1 | Settings.tsx:50; main/settings.ts:124; ent/EntSettingsView.tsx | module audio/chips/study mặc định tắt và không có công tắc; inbox/profile/game/liveactivity không tắt được | thêm công tắc module |
| A6-05..09 | P2 | main/settings.ts:176-185; Settings.tsx select; core/pairing.ts:236; profiles/ProfilesSettingsView.tsx:141 | config hỏng ghi đè không sao lưu/không schemaVersion; mất phím tùy chỉnh; select thiếu aria-label; revoke báo true khi ghi lỗi; HotkeyInput profile không phát hiện trùng | sửa |
| A6-10..16 | P3 | agent-types.ts:255; main/phone.ts:54; hotkeys.ts:22; settings-cfg.ts:32; Settings.tsx:199; main/index.ts:263; ThemePicker/HotkeyInput | `agents.phone.allowDanger` thừa, PhoneLink mặc định allowDanger=true (chỉ test), onboarded mất khi đóng bằng X,… | sửa |

## A10 Dò bug chéo
Không có IPC trùng kênh, preload/global.d.ts khớp 36 namespace, tab không đăng ký đôi, i18n 62/62 khớp.

| Mã | P | file:dòng | Vấn đề | Sửa |
| --- | --- | --- | --- | --- |
| A10-01 | ~~P1~~ sai | main/settings.ts:126; modules/host.ts:113 | `DEFAULTS.modules` thiếu `liveactivity`; host `!== false` nên module tự chạy | thêm `liveactivity:false` | — KIỂM LẠI: `liveactivity: true` đã có ở settings.ts:126, báo cáo nhầm |
| A10-02 | P1 | main/adapters/service.ts:129; agents-hub.ts:51 | `pollProcesses` không ai gọi → opencode/aider không bao giờ sinh sự kiện | nối vào vòng quét |
| A10-03 | P2 | fullscreen-watch.ts:120; profiles/foreground.ts:153 | hai PS thường trú trùng probe foreground | dùng chung một probe |
| A10-04..10 | P3 | controls.css:5; inbox.css:173/peeks.css:14; island.css mirror; assistant.css z-index; FeatureBoundary log; launcher.css glob | chú thích sai thứ tự nạp, `.ntf` định nghĩa đôi, z-index cứng, lỗi renderer không vào log main | sửa |

## A9 Ứng viên rác (cho Pha 4; chưa xóa gì)
- Mồ côi ở prod (chỉ test dùng): `renderer/a11y/*` (6 file), `core/contrast.ts`, `core/island-state.ts`, `renderer/profiles/Chips.tsx`, `main/profiles/system.ts`; barrel không ai import: `main/remind/index.ts`, `renderer/agents/index.ts`, `renderer/phone/index.ts`.
- Export hàm/component không dùng: các hook i18n (`useTa`, `useLic`, `useLid`, `useHt`, `useOt`, `useTr`, `useTk`), `BackIcon`, `FlipIcon`, `ControlsTabIcon`, `MirrorTabIcon`, `SourceIcon`, `AppIcon`, `LncRow`, `PermissionBoxes`, `ResultPill`, nhiều hàm core/ical.ts.
- Phụ thuộc: không có phụ thuộc rác. Test skip: đều có điều kiện, không trùng.
- `.gitkeep` thừa ở tests/{assistant-ui,calendar,codex,controls,hardening,peeks-media,providers,release} và NOTES/img/agent-roster.
- Khóa i18n mồ côi (cao): `askPh nowPlaying tapToTalk voiceDownload noVietVoice` (i18n.ts), `notChecked`, `islandAvailable`, `loadingAria`, `alwaysDangerNone`, `kSelect`, `placeGroup`, `repeatDaily`, `repeatWeekdays`, `phoneTitle`, `phoneDanger`, `scope_command`, `exp_session`, `devLoading`.
- CSS class mồ côi (vừa): nhóm `wz-*` của wizard cũ trong settings.css; `ai-hist*`, `gauge*`, `pill-dnd`… trong island.css.
- NOTES: giữ báo cáo cuối/hợp đồng; chuyển lịch sử (report-M0..M9, *-plan, prompt-ra-soat…) sang docs/archive; tham chiếu hỏng tới game-compat.md, notification-capture.md, redact-eval.md, x-spec.md; số liệu test mâu thuẫn giữa final-report/hardening-report/audit-baseline.

---
## Trạng thái sửa lỗi (cập nhật sau lượt P0–P1)
Đã sửa, có test: A6-01, A6-02 (P0); A6-03, A6-04, A5-01, A5-02, A5-03, A5-07, A4-01, A4-02, A4-03, A3-01, A3-02, A2-01 (một phần: danh sách đóng ở preload; kiểm `senderFrame` ở main chưa làm), A10-02, A8-01, A8-02, A8-03, A8-04, A1-03, A1-04, A1-09, A7-03.
Đính chính: A10-01 là báo cáo sai.
Hoãn có chủ đích: A1-01 (nối `IslandFrame`/FLIP đổi cấu trúc DOM, cần cổng ảnh chụp — làm riêng), A7-01 (chuyển cả bảng `--is-c-*` sang `--ai-*` — làm riêng, cần ảnh chụp trước/sau).
Kiểm chứng: `npm run typecheck` sạch; `npx vitest run` toàn bộ: 448 file đạt, 2 bỏ qua; 8075 test đạt, 11 bỏ qua; `npm run build` thành công.

## Trạng thái sửa lỗi — lượt P2
Đã sửa, có test: A2-02..06, A3-03, A3-04, A3-05, A3-07, A4-04, A4-05 (một phần), A5-04, A5-05, A5-06, A6-05 (không có schemaVersion), A6-06, A6-07, A6-08 (API lõi, chưa lên UI), A6-09, A7-04..07, A7-08, A7-09, A7-12, A7-14, A7-20, A8-06 (còn nhịp nền 2/10 s), A8-08 (mới `useNow`), A8-09, A8-10, A8-11, A1-02, A1-05, A1-06, A1-08, A1-11, A1-15, A10-10 (chỉ glob island).
Bỏ có chủ đích: A7-02 (STATE_COLOR giữ hex vì test tương phản tính trực tiếp), A7-16 (đã có ::after 44px).
Kiểm chứng sau merge: typecheck sạch; vitest toàn bộ 459 file đạt, 2 bỏ qua; build thành công.
Perf sau P1+P2: RAM 200,5 MB (trước 211,6), CPU 0,08 % (trước 0,16), 5 tiến trình — vẫn vượt ngân sách RAM và số tiến trình; đang điều tra.

Đợt polish-3 (bổ sung): A2-01 xong (guardIpcMain bọc toàn bộ ipcMain từ PR #108, có test), A6-05 (schemaVersion + migrateConfigSchema), A6-08 (UI báo `revokeSave`), A4-05/A3-08/E2E-05 (chữ theo ngôn ngữ), E2E-02/03/04, A6-12, A5-08/09/10. Chưa làm: A6-13/14/16, A1-01, A7-01.
