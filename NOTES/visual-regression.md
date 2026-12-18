# Cổng chất lượng giao diện (M7, vùng ui-gates)

Gồm ba phần: **cổng tĩnh** (test Vitest), **hồi quy hình ảnh** (`scripts/visual/run.mjs`) và **đo khung hình** (`scripts/visual/frames.mjs`).
Ký hiệu: ✅ đã chạy thật trên máy này và đạt · ⚠️ chạy một phần hoặc có giới hạn · ⬜ chưa chạy.

Máy chạy: Windows 11, Node 24.19, Electron 38 (từ `node_modules`), màn hình thật ~145 Hz, DPI hệ điều hành 125%. Bản app: build từ mã của nhánh này (main + `ui-contract`, chưa có thay đổi giao diện của các agent khác).

## 1. Cổng tĩnh (`tests/design-gates/`)

Chạy: `D=$(pwd -W | sed 's#^d:#D:#'); cd "$D" && npx vitest run tests/design-gates`

| Cổng | Tệp | Kết quả |
| --- | --- | --- |
| Không emoji thật (U+1F000+, U+FE0F) trong `src/renderer/**` (ts, tsx, css, html, đã bỏ chú thích) | `static-gates.test.ts` | ✅ bằng 0, không có đường cơ sở |
| Ký tự đặc biệt làm icon (mũi tên U+2190–21FF, kỹ thuật U+2300–23FF, hình học + dingbats U+25A0–27BF, U+2B00–2BFF) chỉ được GIẢM | `static-gates.test.ts` + `baseline-symbols.json` | ✅ xanh nhờ đường cơ sở. **Hiện còn vi phạm**, xem mục 6 |
| Màu viết cứng (`#hex`, `rgb(`, `rgba(`, `hsl(`, `hsla(`) theo từng file `.css`/`.tsx` chỉ được GIẢM, trừ `design/tokens.css` | `static-gates.test.ts` + `baseline-colors.json` | ✅ xanh: 1354 chỗ ở 42 file lúc đặt đường cơ sở |
| `THIRD_PARTY_NOTICES.md` có mục cho bộ icon | `static-gates.test.ts` | ⚠️ **ĐỎ cho tới khi người tích hợp thêm mục** (mục 7). Đỏ là chủ ý: cổng đúng, thiếu nội dung |
| Không có gói icon bên thứ ba trong phụ thuộc hay mã mà chưa ghi giấy phép | `static-gates.test.ts` | ✅ không phát hiện gói nào |
| vi/en: mọi tệp từ điển trong `src/renderer` (kể cả `perm`, `permq`, `adapters`, `remote`, `agentx` chưa đăng ký vào `NAMESPACES`) có cùng khóa, không rỗng, cùng biến `{tên}` | `i18n-parity.test.ts` (bổ sung cho `tests/rails/i18n.test.ts`) | ✅ 20 tệp |
| Lõi: `stripComments`, đếm ký tự/màu, `ratchetViolations`, `iconNoticeSection` | `gates-lib.test.ts` | ✅ |
| Lõi: giải/mã PNG, so điểm ảnh, quy tắc ngưỡng | `png-diff.test.ts` (PNG tổng hợp tự tạo) | ✅ |
| Lõi: thống kê khung hình, quy tắc chỗ giữ ảnh chuẩn | `frame-stats.test.ts` | ✅ |

Kết quả lần chạy cuối: 83 đạt, 1 đỏ (mục icon trong THIRD_PARTY_NOTICES).

**Đường cơ sở chỉ giảm.** Sau khi sửa bớt màu/ký tự, siết lại: `node scripts/visual/gates-baseline.mjs` (từ chối nếu có file TĂNG; `--check` chỉ in tổng; `--force` ghi lại đúng số hiện tại, dùng khi đổi tên/di chuyển file và phải xem kỹ `git diff`). Test không đỏ khi đường cơ sở cao hơn thực tế, nên người tích hợp nên chạy lệnh này sau khi gộp để khóa phần đã giảm.

Ngoại lệ ký tự (`ALLOWED_SYMBOLS` trong `scripts/visual/gates-lib.mjs`): `…`, `×`, `·`, `‹`, `›`, mỗi mục có lý do. Không ký tự nào trong số này nằm trong khối bị cấm nên hiện không có tác dụng; để sẵn phòng khi mở rộng khối quét.

### Bộ icon: đã kiểm thật
- Không có gói icon nào trong `package.json`; không có chuỗi Lucide, Phosphor, Feather, Tabler, Heroicons, Font Awesome, Material… trong `src/renderer`.
- `src/renderer/icons.tsx` (bảng `PATHS`, `StateIcon`, `FocusIcon`…) và `agents/icons.tsx`, `controls/icons.tsx`, `inbox/icons.tsx` là SVG viết tay trong repo (lưới 24, nét bo tròn). `NOTES/inbox-ui.md` và `NOTES/assistant-ui.md` cũng ghi là tự vẽ. Icon ứng dụng do `scripts/make-icon.mjs` sinh ra.
- ⚠️ Không chứng minh được từng đường path là gốc. Phong cách trùng quy ước Lucide/Feather (24x24, nét 1,5–2 bo tròn) và vài hình (`history`, `compose`, `expand`/`shrink`) rất gần Lucide (ISC). Người duy trì cần xác nhận; nếu từng tham khảo thì thêm Lucide (ISC) vào mục (mẫu ở mục 7).

## 2. Hồi quy hình ảnh (`scripts/visual/run.mjs`)

Không thêm phụ thuộc npm: CDP qua `WebSocket` có sẵn của Node, giải/mã PNG bằng `zlib` (`scripts/visual/png.mjs`).

### Chạy
```
npm run build                                   # cần dist/main và dist/renderer
node scripts/visual/run.mjs                     # so với ảnh chuẩn
node scripts/visual/run.mjs --update            # ghi đè ảnh chuẩn (xem lại bằng mắt trước khi commit)
node scripts/visual/run.mjs --only pill,tab-02 --langs vi --dprs 1     # chạy một phần (~15 s)
```
Tùy chọn: `--langs vi,en` `--dprs 1,2` `--schemes dark,light` `--scenes island,settings` `--only <chuỗi con của mã ảnh>` `--baseline <thư mục>` `--out <thư mục>` `--keep` (giữ dữ liệu tạm) `--strict`.
Chạy đầy đủ mất khoảng 2 phút 40 giây (mỗi ngôn ngữ khởi động app một lần).

Mã thoát: `0` đạt · `1` có ảnh vượt ngưỡng hoặc chưa có ảnh chuẩn · `2` lỗi hạ tầng (chưa build, app không lên, CDP lỗi).

### Môi trường cô lập
App chạy bằng `electron <ROOT> --user-data-dir=<tạm> --remote-debugging-port=<cổng tự chọn>`, cwd ở thư mục tạm. `AGENT_ISLAND_HOME`, `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` đều trỏ vào thư mục tạm; cổng `/event` và CDP do hệ điều hành cấp (không đụng 47631 của bản thật). `PATH` rút gọn (System32, PowerShell) để trang Cài đặt không thấy `claude`/`codex`/`node` của máy. Không chạm `~/.claude`, `~/.codex`, `~/.agent-island`. Thoát bằng CDP `Browser.close` (không await), quá 8 s thì `taskkill /T`.

Cấu hình tạm (`lib.mjs: baseConfig`): đã làm quen, `approveFromIsland` bật, `motion: "reduced"`, tắt âm, `collapseSec: 1`, `staleSec: 3600`; tắt các module đọc trạng thái máy thật (`media`, `calls`, `system`, `profile`, `game`…) vì làm ảnh khác nhau giữa các lần chạy.

### Dữ liệu mẫu và trạng thái
- `/event` (token chính): hai phiên. `api-server` đã xong lượt, `web-app` đang chạy (có công cụ mở). Mốc giờ tính lùi từ đồng hồ đóng băng của trang.
- `/permission` giữ kết nối mở: thông báo xin quyền (Bash `npm test`). Sau đó `perm:decide` (từ chối) qua `window.island.invoke` và gửi `PostToolUse` để phiên về "đang chạy".
- Bung island bằng cú bấm chuột CDP (`Input.dispatchMouseEvent`) chỉ khi viên thuốc đã yên 2 s; đi qua từng nút dock; mở Cài đặt bằng `app:settings` và bấm lần lượt từng `button.nav`.

| Mã ảnh (`<ngôn ngữ>/<tên>@<dpi>x`) | Nội dung |
| --- | --- |
| `pill-idle` | viên thuốc, không phiên |
| `pill-busy` | viên thuốc, hai phiên |
| `notice-perm` | thông báo xin quyền |
| `expanded-home` | bung ra, trang chủ |
| `tab-01`…`tab-05` | từng nút dock (hiện: Hỏi, Agent, Tập trung, Ghi chú, Hộp thư). Số thứ tự theo vị trí; nhãn ghi trong `manifest.json` |
| `settings-01`…`settings-16` | từng trang Cài đặt (phần nhìn thấy ngay, không cuộn), theo thứ tự thanh bên |

Tổng 100 ảnh = (4 + 5 + 16) × 2 DPI × 2 ngôn ngữ. Thêm/bớt tab hay trang thì số lượng đổi, `--update` đầy đủ sẽ xóa ảnh chuẩn không còn được tạo ra.

### Làm cho ảnh xác định
Đồng hồ trang đóng băng (`Date.now`/`new Date()`), múi giờ `Asia/Ho_Chi_Minh`, `prefers-reduced-motion: reduce` + `motion: reduced`, tiêm CSS đưa mọi hoạt ảnh về trạng thái cuối và bỏ chuyển tiếp, nền trang một màu cố định (kính mờ lấy nền này), đợi `document.fonts.ready` và kích thước phần tử không đổi trong 4 lần đo liên tiếp, thay đường dẫn thư mục tạm trong chữ bằng `%TMP%`. Hai lần chạy liên tiếp trên cùng máy cho **0 điểm ảnh khác** ở cả 100 ảnh (✅ đã kiểm).

### Chụp
`Emulation.setDeviceMetricsOverride` (đúng kích thước CSS cửa sổ, `deviceScaleFactor` 1 và 2) rồi `Page.captureScreenshot` vùng `.island` cộng lề (island) hoặc toàn khung nhìn (Cài đặt). Cài đặt sáng/tối: nếu `--schemes light`, đặt `data-scheme="light"` và so với tối; giống hệt thì coi là trang chưa hỗ trợ và bỏ qua. Trang Cài đặt hiện **chưa** có giao diện sáng (không `prefers-color-scheme`, `Settings.tsx` chưa đặt `data-scheme`), nên mặc định chỉ chụp tối. Island luôn tối theo `design/tokens.css`.

### Ngưỡng (một chỗ duy nhất: `thresholdFor` trong `png.mjs`, có test)
- Khác kích thước: luôn trượt.
- Một điểm ảnh "khác" khi chênh > `tolerance` ở bất kỳ kênh RGBA nào: 8 (DPI 1), 10 (DPI 2).
- Trượt khi số điểm khác > `max(24·dpi², ceil(tỉ lệ · tổng điểm))`, tỉ lệ 0,2% (DPI 1), 0,3% (DPI 2). Sàn để ảnh rất nhỏ (viên thuốc) không đỏ vì vài điểm chữ.
- Ví dụ: viên thuốc rỗng 1x (~150×90) cho 30 điểm; trang Cài đặt 1x (890×603) cho 1074 điểm.

### Đọc kết quả
Tiêu chuẩn đầu ra: `LỖI <mã ảnh>: <lý do>`, tổng hợp, và `docs/visual-baseline/.out/` (bỏ qua git): `report.json` (từng ảnh: trạng thái, số điểm khác, chênh lệch lớn nhất, hộp bao vùng khác, ngưỡng), `actual/` (ảnh thực), `diff/` (ảnh khác biệt: đỏ hồng = điểm khác, còn lại là ảnh chuẩn mờ). Trạng thái: `PASS`, `FAIL`, `NEW` (chưa có ảnh chuẩn, cũng làm thoát mã 1), `SKIP` (ảnh chuẩn cục bộ chưa có trên máy này và băm khác), `UPDATED`.

### Chỗ giữ ảnh chuẩn (ngân sách repo < 5 MB)
- `docs/visual-baseline/<lang>/*.png` + `manifest.json` nằm trong git: **4,33 MB** (ảnh DPI 1, và island lõi `pill`, `notice`, `expanded-home` ở DPI 2).
- Ảnh DPI 2 của `tab-*` và `settings-*` (~8 MB) chỉ ở `docs/visual-baseline/_local/` (bỏ qua git bằng `docs/visual-baseline/.gitignore`). Trong git vẫn có băm điểm ảnh của chúng ở `manifest.json` (`store: "local"`). Trên máy chưa có ảnh cục bộ: băm khớp thì `PASS`, băm khác thì `SKIP` kèm cảnh báo (`--strict` biến thành lỗi). Muốn kiểm đầy đủ trên máy mới: chạy `--update` một lần ở bản đã biết là đúng.
- Ảnh chuẩn phụ thuộc máy (cỡ chữ ClearType, GPU/phần mềm vẽ, phông). Ảnh trong repo chụp trên máy ghi ở đầu tài liệu; trên máy khác có thể cần ngưỡng rộng hơn hoặc ảnh chuẩn riêng.

### Kết quả đã chạy thật ✅
- `--update` đầy đủ (100 ảnh), rồi hai lần so liền nhau: **100/100 đạt, 0 điểm khác**, thoát mã 0.
- Thử cố ý làm hỏng một ảnh chuẩn (khối đỏ 40×20): `LỖI vi/pill-idle@1x: khác 800 điểm ảnh (5.411%), vượt 30`, thoát mã 1, ghi ảnh khác biệt ✅.
- Lần chạy đầu phát hiện hai nguồn không xác định (đường dẫn tạm có hậu tố ngẫu nhiên hiện ở trang Codex; bấm vào thông báo "xong lượt" mở nhầm trang con) và đã sửa trong script.

## 3. Đo khung hình (`scripts/visual/frames.mjs`)

```
node scripts/visual/frames.mjs [--cycles 8] [--lang vi] [--json out.json] [--enforce]
```
Chạy app cô lập với `motion: "full"` (hoạt ảnh thật), một vòng `requestAnimationFrame` ghi mốc từng khung, `PerformanceObserver` cho `longtask` và `layout-shift`, CDP `Performance.getMetrics` cho số lần dàn trang/tính lại kiểu. Mỗi chu kỳ: pill → bung (bấm) → pill (bỏ ghim). "Đúng hạn" = khoảng cách tới khung trước ≤ 1,5 chu kỳ làm tươi (trung vị lúc nhàn rỗi). Ngân sách (Prompt 3.3): ≥ 99% ở 60 Hz, ≥ 95% từ ~120 Hz. Chỉ đo và báo; `--enforce` mới đặt mã thoát 1.

Số đo thật (✅ chạy thật; màn hình ~145 Hz nên ngân sách 95%; app tắt tăng tốc phần cứng nên đây là đường vẽ phần mềm; 10 chu kỳ mỗi lần):

| Lần | Pha | Khung | Đúng hạn | Rớt | Khung dài nhất | Tác vụ dài | Dịch bố cục | Dàn trang/lần |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 6 chu kỳ | pill → bung | 836 | 88,64% | 135 | 27,9 ms | 0 | 0 | 46 |
| 6 chu kỳ | bung → pill | 1443 | 97,51% | 45 | 27,8 ms | 0 | 0,060 | 79 |
| 10, tiếng Anh | pill → bung | 1840 | 97,28% | 52 | 27,7 ms | 0 | 0 | 70 |
| 10, tiếng Anh | bung → pill | 2459 | 99,88% | 3 | 13,9 ms | 0 | 0,057 | 74 |
| 10, tiếng Việt | pill → bung | 1819 | 95,88% | 78 | 20,9 ms | 0 | 0 | 68 |
| 10, tiếng Việt | bung → pill | 2460 | 99,84% | 4 | 13,9 ms | 0 | 0,058 | 74 |

Nhận xét:
- Số đo dao động nhiều giữa các lần (pill → bung: 88,6% đến 97,3%); lần đầu (6 chu kỳ, lúc máy còn bận) **không đạt** 95%, hai lần sau đạt. Cần đo nhiều lần trên máy rảnh và máy 60 Hz trước khi kết luận.
- Pha **pill → bung** luôn tệ hơn: khung dài nhất 21–28 ms (khoảng 3–4 khung ở 145 Hz), ~46–70 lần dàn trang mỗi chuyển trạng thái. Nguyên nhân đáng nghi: `App.tsx` animate `width`/`height`/`borderRadius` (dàn trang mỗi khung) thay vì `transform`, trái luật "chỉ animate transform và opacity".
- Không có tác vụ dài (> 50 ms) nào.
- **Dịch bố cục ~0,058 ở pha bung → pill** (lặp lại ở mọi lần): có nội dung nhảy chỗ khi thu lại. Prompt 11.8 yêu cầu "không nhấp nháy khi đổi kích thước": đây là số liệu để agent ui-island xử lý.
- Chưa đo trên màn 60 Hz và chưa đo độ trễ hover.

## 4. Giới hạn (⚠️)
- ⚠️ **DPI 200% chỉ giả lập** bằng `deviceScaleFactor`. Không kiểm hành vi thật của Windows ở 200%: làm tròn kích thước cửa sổ theo DIP, nén ClearType, icon theo cỡ, cửa sổ Electron đổi màn hình khác DPI. Cần thử tay trên màn hình 200% thật (mục "Việc cần bạn làm" của 11.8).
- ⚠️ Giao diện **sáng** chưa có ở trang Cài đặt, island luôn tối: `--schemes light` đã có nhưng tự bỏ qua. Khi ui-settings đặt `data-scheme="light"` thì bật bằng `--schemes dark,light` và chạy `--update`.
- ⚠️ Chỉ chụp trạng thái tĩnh sau khi ổn định; không bắt được lỗi giữa chuyển động (đó là việc của `frames.mjs`) và không kiểm "chữ nhảy".
- ⚠️ Trang Cài đặt chỉ chụp phần nhìn thấy ngay (khung nhìn 890×603), không cuộn; phần dưới các trang dài không được bảo vệ.
- ⚠️ Module đọc máy thật (nhạc, mic/camera, CPU/RAM, hồ sơ theo cửa sổ, lịch, Wi-Fi…) bị tắt hoặc không có dữ liệu: các tab Nhạc, Hệ thống, Lịch, Điều khiển, Giải trí không có ảnh chuẩn. Thêm khi có dữ liệu giả cho chúng.
- ⚠️ Tab dock đặt tên theo vị trí (`tab-01`…): đổi thứ tự dock thì ảnh chuẩn lệch tên (nhãn thật nằm ở `manifest.json`).
- ⚠️ Chỉ Windows; chỉ một cửa sổ island 660×820 như app dựng, một màn hình.
- ⚠️ Chưa nối vào CI. Ảnh phụ thuộc máy nên không nên chặn PR trên runner khác máy chụp ảnh chuẩn khi chưa chụp lại ảnh chuẩn trên runner đó.

## 5. Phát hiện khi chạy (chuyển cho agent liên quan)
1. **Trang Cài đặt luôn hiện tiếng Việt ở các mục dùng `LangContext`, kể cả khi `language: "en"`.** `Settings.tsx`/`settings-main.tsx` không bọc `<LangContext.Provider value={d.settings.language}>`, mà `perm/*`, `permq/*`, `adapters/*`, `remote/*`… đọc `useContext(LangContext)` (mặc định `"vi"`). Thấy ở `en/settings-06` ("Quy tắc “Luôn cho phép”", "Lệnh an toàn tự duyệt" trong trang Agent tiếng Anh). Thuộc vùng ui-settings (`Settings.tsx` là file chung của người tích hợp). Sửa xong phải `--update` ảnh `en/settings-*`.
2. Chuỗi tạo ở main/core không qua i18n: trang Hộp thư tiếng Anh hiện "Claude xin quyền: Bash", "Claude đã xong việc"; dòng thời gian hiện "Xong lượt". Ảnh `en/tab-05`, `en/expanded-home` đang ghi nhận hiện trạng này.
3. Đường cơ sở ký tự đặc biệt còn 47 chỗ ở 20 file (mục 6); `design/components.css` đã có 3 màu viết cứng.

## 6. Ký tự đặc biệt còn dùng làm icon (đường cơ sở `baseline-symbols.json`)
Thống kê lúc đặt (không tính chú thích): `✓` 12 (Onboarding 6, Settings 4, codex, notifications), `→` 9 (i18n/assistant 6, auto-model 2, TzBanner), `↑`/`↓` (Launcher, TabsEditor, i18n/controls, i18n/models), `↵` 4 (Launcher, ToolsTab), `⚠` 3 (FeatureBoundary, PermParts, codex), `♪` 2 (MediaTab, LyricsPanel), `⌘` (HotkeyInput), `✕` (settings-tabs/assistant), `↗` (Timeline), `↻` (ToolsTab), `⌄` (calendar-m3.css). Thay bằng `<Icon/>` hoặc chữ rồi chạy `node scripts/visual/gates-baseline.mjs`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **`package.json` — thêm script** (file chung, không sửa ở nhánh này):
   ```json
   "visual": "node scripts/visual/run.mjs",
   "visual:update": "node scripts/visual/run.mjs --update",
   "visual:frames": "node scripts/visual/frames.mjs"
   ```
   Cả ba cần `npm run build` trước (có thể ghép `npm run build && node …`).
2. **`THIRD_PARTY_NOTICES.md` — thêm mục** (cổng `static-gates.test.ts` đang đỏ vì thiếu), ví dụ đặt sau mục "Tham khảo thiết kế":
   ```md
   ## Bộ icon

   Toàn bộ icon trong giao diện (`src/renderer/icons.tsx`, `agents/icons.tsx`, `controls/icons.tsx`, `inbox/icons.tsx`, `assistant/ProviderIcon.tsx`) là SVG tự thiết kế trong dự án này, theo giấy phép GPL-3.0-or-later của Agent Island. Không dùng gói icon bên thứ ba và không đi kèm phông icon. Logo và icon ứng dụng do `scripts/make-icon.mjs` sinh ra. Biểu tượng Claude/Codex trong `ProviderIcon.tsx` là hình vẽ đơn giản, không phải logo gốc.
   ```
   Nếu người duy trì xác nhận có chép hình từ Lucide, thêm một dòng "một số hình tham khảo Lucide (ISC, https://github.com/lucide-icons/lucide)" kèm văn bản giấy phép ISC; cổng vẫn đạt.
3. **Sau khi gộp các nhánh ui-\***: `npm run build`, rồi `npm run visual` để thấy ảnh nào đổi, xem `docs/visual-baseline/.out/diff/`; nếu đúng chủ ý, `npm run visual:update` và commit `docs/visual-baseline/` (ảnh trong git + `manifest.json`). Tiếp theo `node scripts/visual/gates-baseline.mjs` để khóa phần màu/ký tự đã giảm (nếu có file bị tăng thì sửa mã, không nới đường cơ sở).
4. **Sửa mục 5.1** (LangContext ở trang Cài đặt) rồi chụp lại ảnh `en/settings-*`.
5. CI (nếu muốn): chạy `npx vitest run tests/design-gates` ở mọi PR; `npm run visual` chỉ nên là bước thủ công hoặc bước không chặn cho tới khi có ảnh chuẩn chụp trên đúng runner.

## 8. Cập nhật A1-01 / A7-01 (island)

- Cổng island chạy được lại: `run.mjs` và `frames.mjs` nay ghim cứng island bằng nút Ghim ngay sau cú bấm (con trỏ CDP không phải con trỏ thật nên tiến trình chính báo "chuột rời" và island tự thu), và duyệt tab theo `data-dock-id`.
- Ảnh chuẩn island (36 ảnh: vi/en, DPI 1/2) làm lại sau A1-01 (island đổi cỡ bằng IslandFrame/FLIP) và A7-01 (màu qua token). Hai lần chạy liên tiếp: 36/36 đạt, 0 điểm khác.
- Khác biệt có chủ ý so với ảnh trước: chữ lệch tối đa 1 px (khung căn giữa ở tọa độ lẻ); các màu lẻ của island gộp về token gần nhất (nút Cho phép/Từ chối, khối lệnh, nền hàng khi rê chuột), lệch vài đơn vị RGB.
- Island luôn tối (`resolveScheme` theo surface) và nền island lấy từ chủ đề (`--bg`); ép `data-scheme="light"` chỉ đổi màu chữ/token, không đổi nền island, nên cổng chỉ chụp tối.
