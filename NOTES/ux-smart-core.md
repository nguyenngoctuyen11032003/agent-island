# UX-B · ux-smart-core — Island thông minh (lõi + main + cài đặt)

Nhánh `feat/ux-smart-core`. Chú thích: ✅ = đã chạy và thấy đúng; ⚠️ = chưa kiểm chứng đầy đủ (kèm lý do).

## 1. Đã làm

**Hợp đồng với ux-smart-ui** (`src/core/smart-types.ts`, đã đẩy đầu tiên): `SmartMode`, `SmartReason`, `SmartState`, `SMART_CHANNELS`.
Kênh giữ nguyên tên: sự kiện `smart:state`; lệnh `smart:get`, `smart:expand`, `smart:set-override`.
Bổ sung (ux-smart-ui PHẢI dùng): `smart:input` (renderer báo `SmartReport {pinned?, assistant?, attention?}` — ghim/trợ lý/thông báo chỉ tồn tại ở renderer) và `smart:status`.
`level` (mức mic 0..1) KHÔNG đi qua main: main luôn gửi `level: 0`, renderer tự tính.

**Lõi thuần (không import electron)** — `src/core/`:
- `smart-decide.ts`: `decideSmart(input, prev, now)` → `{state, memory, wakeAt}`. Lệch có chủ ý so với "→ SmartState": `memory` mang trạng thái trễ (hysteresis), `wakeAt` cho đúng MỘT timer đánh thức. Vào Orb nhanh (chụp/trợ lý/người dùng 0 ms, game 300 ms), thoát chậm (game 3 s, trợ lý 2,5 s, chụp 1,5 s). Ưu tiên: ẩn-khi-chụp > ghi đè hidden/orb > ghi đè normal / ân hạn sau khi bấm Orb (10 s) / ghim → normal > game > trợ lý chưa ghim. `reason: "fullscreen"` có trong hợp đồng nhưng lõi không phát ra (peeks `avoidFullscreen` đã ẩn island khi toàn màn hình).
- `smart-settings.ts` (`SmartSettings`, mặc định an toàn: tất cả BẬT, `captureAction:"protect"`, bảng ghi đè rỗng; `normalizeSmartApp`, `sanitizeOverrides` tối đa 100, `applyOverride`, `overrideFor`).
- `smart-capture.ts`: danh mục công cụ quay/chụp (OBS, Streamlabs, XSplit, Bandicam, ScreenToGif, Loom, Camtasia, ScreenClippingHost / Snipping Tool, Game Bar, ShareX, Greenshot, Lightshot, Snagit, Flameshot, PicPick, Screenpresso) — `trigger:"process"` (đang chạy là coi như đang quay) hoặc `"foreground"` (chỉ khi cửa sổ trước); ghi đè `normal` miễn trừ một công cụ.
- `smart-keys.ts`: phân tích dòng phím (PrintScreen, Win+Shift+S, Win+G, Win+Alt+R), thời gian giữ bằng chứng (PrtSc 2,5 s, Win+Shift+S 3,5 s, Game Bar 4 s), quay Game Bar tối đa 3 h.

**Main** — `src/main/smart/`, `src/main/features/smart.ts`, `src/main/settings-fragments/smart.ts`:
- `service.ts` `createSmartService(deps)` (toàn bộ phụ thuộc tiêm vào được → test bằng đồng hồ giả) và `parseSmartInput(unknown)` kiểm tra chặt.
- `capture-keys.ts`: tiến trình PowerShell thường trú + móc phím mức thấp `WH_KEYBOARD_LL`. Giao thức: hook in `<kind> <ms>` rồi CHỜ ack tối đa 60 ms (main bật `setContentProtection(true)` đồng bộ rồi trả `a`), sau ack ngủ thêm 12 ms cho DWM áp dụng, rồi mới thả phím. Cũng trả lời `p` bằng `P tên1,tên2` (tiến trình công cụ quay đang chạy, ~10–20 ms).
- `process-list.ts`: dự phòng `tasklist` (~450–580 ms/lần) khi không có helper.
- Tái dùng nguồn có sẵn, KHÔNG thêm vòng dò nền riêng: `sharedForegroundProbe()` + `createForegroundWatch` (nhịp `foregroundIntervalMs`), `profileSnapshot()` (game), `isPowerSaving`.
- **Tắt tính năng → không timer, không dò, không helper** (kiểm tra bằng test). Chỉ dựng đúng phần cài đặt cần: theo dõi cửa sổ trước, dò tiến trình (5 s qua helper / 10 s qua tasklist, ×3 khi tiết kiệm pin, dừng khi khóa/ngủ), nghe phím, và MỘT timer `wakeAt`.
- Bảo vệ hiệu lực = `smartProtect || hideFromCapture`; `applyProtection` gọi ĐỒNG BỘ trước khi phát `smart:state`. Mỗi `onSettings` đặt lại (vì `applySettings` ghi đè theo `hideFromCapture`).
- `mode:"hidden"`: main chỉ `hide()/showInactive()` island nếu chính nó đã ẩn và đang không toàn màn hình. Hình dạng Orb do ux-smart-ui làm trên `mode:"orb"`.
- Cài đặt `smart`: `enabled`, `hideOnCapture`, `captureKeys`, `captureAction` (`protect`|`hide`), `orbOnGame`, `orbOnAssistantUnpinned`, `overrides[]`.

**Cài đặt UI** (file MỚI, thư mục chưa ai sở hữu — ngoài danh sách vùng, xin lưu ý): `src/renderer/smart/{i18n.ts, SmartSettings.tsx}`, `src/renderer/styles/smart.css` (tiền tố `smt-`, chỉ dùng `var(--ai-*)`, chỉ animate transform/opacity, i18n vi+en, nút chỉ-icon có aria-label). Gồm công tắc quy tắc, bảng ghi đè theo ứng dụng (Segmented + nút xoá), ô thêm có gợi ý từ ứng dụng gần đây, hàng trạng thái nguồn đang kích hoạt.

## 2. Quyết định về `hideFromCapture`

Đo thật trên Windows 11 (10.0.26300): `setContentProtection(true)` (`WDA_EXCLUDEFROMCAPTURE`) làm cửa sổ island trong suốt vắng hẳn khỏi ảnh chụp GDI `CopyFromScreen` (✅, xem §3). **Giữ mặc định `hideFromCapture = false`**: bật vĩnh viễn sẽ ẩn island khỏi cả các bản quay demo hợp lệ và đổi hành vi của người dùng hiện tại. Thay vào đó `smart.hideOnCapture` (mặc định BẬT) chỉ che khi phát hiện chụp/quay, island vẫn hiện bình thường cho người dùng. Không cần di trú.

## 3. Đã chạy thật & số đo

| Hạng mục | Kết quả |
|---|---|
| `npm run typecheck` | ✅ qua |
| `npx vitest run tests/smart` | ✅ 7 file, **95 test** qua (gồm biên dịch thật `KEYS_SCRIPT` trên Windows, ~3 s) |
| `tests/rails tests/integrate tests/cfg tests/qa/integ tests/design-gates tests/a11y` | ✅ 32 file, 373 qua, 1 bỏ qua (không vượt mốc nào) |
| `node scripts/core-test-gate.mjs`, `npm run build:main`, `npm run build:renderer` | ✅ exit 0 |
| Độ trễ ẩn khi bấm phím chụp (proxy F24 = 0x87, Electron cô lập, lấy mẫu GDI ~7 ms/lần; 20 lần, mặc định ack 60 + settle 12) | ✅ island vắng khỏi ảnh ở trung vị **4,6 ms** (p95 10 ms) sau phím; phím được thả ở trung vị **16,7 ms** (p95 47,7); lead = thả phím − vắng: min +8,9 / trung vị **+13,4 ms**; **20/20 lần đã bảo vệ trước khi phím tới ứng dụng**. `setContentProtection` tốn 0,2–0,4 ms |
| Đối chứng không có settle (chỉ ack), 12 lần | lead trung vị −2,9 ms, chỉ 2/12 kịp → đó là lý do thêm `SettleMs` 12 ms |
| Đối chứng không ack, 12 lần | lead trung vị −2,5 ms, 2/12 kịp |
| Main bận 100 ms | phím thả sau ~119 ms → xác nhận hook thật sự giữ phím |
| Phát hiện tiến trình quay, bản dùng `tasklist` (app thật cô lập, ảnh chụp GDI, tiến trình giả `obs64.exe` = bản sao PING.EXE) | ✅ island vắng khỏi ảnh sau **4145 ms** (bị chặn bởi nhịp dò 5 s); tắt tiến trình → hiện lại sau **5448 ms** (nhịp dò + giữ 1,5 s); `smart:status` có `sources=[{obs, process}]` |
| Cùng kiểm tra, bản dùng helper (`P`-query), chỉ ở mức TRẠNG THÁI | ✅ `captureProtected:true` + `sources=[obs]` sau 0,6–4,8 s trong 8 lần chạy (≤ nhịp 5 s); sau khi tắt tiến trình, `captureProtected:false` được ghi nhận trong vòng ~2,7–3,9 s ở các lần có số đo ổn định (≤ nhịp 5 s + giữ 1,5 s; số đo nhiễu bởi vòng đọc ảnh nên chỉ mang tính tham khảo) |
| Cùng kiểm tra, bản helper, XÁC NHẬN BẰNG ẢNH | ⚠️ không đạt do nhiễu: máy đang chạy nhiều ứng dụng/island khác của các phiên song song ở đúng vùng chụp (nhiễu nền 5k–155k điểm ảnh, đối chứng `hideFromCapture` cũng hỏng ở nhiều lần) — không phải lỗi tính năng; cơ chế `setContentProtection` cuối cùng giống hệt lần đo bằng ảnh thành công ở hai dòng trên |
| Tài nguyên | tiến trình helper PowerShell ≈ 70 MB working set (59 MB private), ~0 CPU lúc rảnh; `tasklist` ≈ 450–580 ms/lần (vì vậy helper trả lời thay) |

Harness (không do vitest chạy, nằm `tests/smart/harness/`): `sampler.mjs` (lấy mẫu GDI thường trú), `real-app.mjs` (app thật cô lập, kiểm soát bằng `hideFromCapture`, bảng chẩn đoán `SMART_SHOTS=<thư mục>` lưu PNG), `key-latency.mjs` + `key-latency-run.mjs` (đo phím trong Electron cô lập). Chạy lại: `npm run build:main && node tests/smart/harness/real-app.mjs` (nên chạy lúc màn hình yên tĩnh).

## 4. Giới hạn đã biết

- ⚠️ **PrtSc thật chưa kiểm chứng đầu-cuối bằng nội dung ảnh**: số đo dùng F24 chèn vào (cùng đường hook, cùng ack) làm proxy; không kích PrtSc thật vì Win11 mở lớp phủ Snipping trên máy người dùng.
- Hook chỉ giữ phím chụp thêm tối đa `AckMs + SettleMs` (72 ms), thường ~14 ms; phím khác không bị chạm. Có thể tắt bằng `captureKeys:false` (khi đó chỉ phát hiện theo tiến trình/cửa sổ trước).
- Phát hiện theo tiến trình: trễ tối đa ~5 s (helper) hoặc ~10 s (tasklist); chỉ nhận diện công cụ trong danh mục `smart-capture.ts`.
- Bật/tắt quay Game Bar (Win+Alt+R) suy ra bằng số lần bấm → có thể lệch pha nếu người dùng dừng bằng cách khác; hết hạn sau 3 h.
- Helper ~70 MB RAM khi `captureKeys` bật. Hướng sau: helper biên dịch sẵn (exe nhỏ) để giảm RAM.
- Không quét ổ đĩa, không telemetry, không thêm phụ thuộc npm. Chưa đo trên Windows 10 (chỉ có Win11 10.0.26300).

## 5. YÊU CẦU CHO NGƯỜI TÍCH HỢP

Đã tự thêm một dòng đăng ký (ngoài `main/index.ts` — file này KHÔNG sửa): `src/main/features/index.ts` (import + `{ id:"smart", prefixes:["smart:"] }`), `src/main/preload.ts` (`"smart"` vào `NAMESPACES`), `src/renderer/global.d.ts` (`| "smart"` vào `IslandNsName`, test `tests/rails/ipc-registry` bắt buộc khớp preload), `src/main/settings-fragments/index.ts` (import + vào `FRAGMENTS`). Ba file cuối vượt khỏi ba file được phép → khi gộp, giữ cả hai phía.

a. **Xung đột bảo vệ chụp**: `src/main/app/settings-apply.ts:67` (`setContentProtection(ctx.settings.hideFromCapture)`) và `src/main/index.ts:204` (lần gọi đầu) ghi đè bảo vệ của smart. Hiện `onSettings` của smart đặt lại ngay sau đó nên đúng, nhưng nên đổi cả hai thành logic gộp `smartProtect || hideFromCapture` (ví dụ xuất một `effectiveProtection()` từ `features/smart.ts`).
b. `src/main/modules/profile.ts`: xuất sự kiện `onProfileChange` để smart bỏ các timer đọc lại (hiện đọc lại 300 ms / 1,5 s sau khi cửa sổ trước đổi và một timer tại `pending.at + 60`).
c. `src/core/settings-export.ts` → `FEATURE_EXPORT`: thêm `smart: ["enabled","hideOnCapture","captureKeys","captureAction","orbOnGame","orbOnAssistantUnpinned"]` (`overrides` tuỳ chọn).
d. Gắn vào một trang Cài đặt (ux-set-frame sở hữu điều hướng/tìm kiếm/đăng ký i18n): `<SmartSettings vi={vi} settings={features.smart} onSettings={(n) => setFeature("smart", n)} />` từ `src/renderer/smart/SmartSettings.tsx`; `styles/smart.css` tự nạp.
e. **ux-smart-ui**: gọi `window.island.smart.invoke("input", { pinned, assistant, attention })` mỗi khi ghim/trợ lý/thông báo đổi (không cần gửi `level`); `invoke("get")` lúc khởi động; `on("state", cb)`; `invoke("expand")` khi người dùng bấm Orb; `invoke("set-override", app, mode)` với `mode ∈ "normal"|"orb"|"hidden"|"auto"`. Tự áp hình dạng Orb khi `mode:"orb"`; main chỉ ẩn/hiện island cho `mode:"hidden"`.
