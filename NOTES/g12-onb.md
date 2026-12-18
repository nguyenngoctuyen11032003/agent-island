# g12-onb — Onboarding, i18n, OTP/VIP tiếng Việt, IME, dấu tiếng Việt

Nhánh `feat/g12-onb`. Vùng: `src/renderer/onboarding/**`, `src/renderer/i18n/**` + `i18n.ts`, `src/main/features/onb.ts`, `scripts/i18n-check.mjs` (mới), nhận diện OTP/VIP, `tests/onboarding/**`, `tests/i18n/**`. Việc ngoài vùng xem mục "YÊU CẦU CHO NGƯỜI TÍCH HỢP".

## Đã làm

### 1. Onboarding (mục 16.2)
- **Lỗi gốc đã sửa: preset không bao giờ có hiệu lực.** `onb:applyPreset` chỉ TÍNH bản vá (`{ok, ids, patch}`); `onbApi.applyPreset` bỏ bản vá đó. Nay ghi qua `settings:set` rồi `reload()`. Có test (`call-api.test.ts`) và kiểm CDP (module của preset thật sự bật trong `config.json`).
- Ngôn ngữ lần đầu **đoán theo hệ thống** (`guessLanguage`), lưu một lần (`language` + `languageAuto:false`); chạy lại onboarding từ Cài đặt thì giữ ngôn ngữ đang dùng.
- Bước 3 (Kết nối): mỗi mục bỏ qua được, nói rõ đọc gì / lưu đâu; **Thử ngay thật** cho: Thông báo Windows, Codex, và **hook Claude Code** (mới: `onb:tryClaudeHook` chạy hook thật `node hook.js` với 5 sự kiện giả, phiên `agent-island-test-*` tự đóng sau ~6 s, báo lỗi cụ thể: thiếu hook / thiếu node / sai cấu hình / spool). Nội dung `nReads` nêu Telegram/Zalo/Teams/Gmail đọc qua thông báo Windows (không có kết nối một chạm riêng nên không hiện).
- Bước 4 (Cảm nhận): dùng `PlacementSettings` thật của Cài đặt (vị trí/màn hình), độ nhạy, âm thanh, sáng/tối; lưu qua `ctx.save`.
- Bước 5 (Thử): họp/tin nhắn/nhạc giả. Mỗi lần thử **chỉ một mục** (trial module gỡ mục thử khác), và `Thử ngay` đọc `state:get`: nếu hồ sơ ngữ cảnh (ví dụ "Vắng mặt") đang ẩn mục thử thì hiện cảnh báo `tryHidden` thay vì báo thành công giả. Mô tả của 3 nút đã sửa đúng thứ island hiện (nhạc giả chỉ là bong bóng "Thử: bài hát mẫu", không có nút).
- Mô hình thời gian người (`estimateSeconds` trong `model.ts`) giữ nguyên; xem "Đã chạy thật".

### 2. i18n
- `src/renderer/i18n/format.ts`: `localeOf`, `plural`, `interp` (ICU rút gọn `{n, plural, one {# x} other {# xs}}`), `formatNumber/Percent/Currency/Bytes/Date/Time/DateTime/Relative/List` qua `Intl` (có nhớ lại), `varsOf`, `pluralProblems`. Hàm thuần, không ném lỗi.
- `src/renderer/i18n/check.ts` (thuần) + `scripts/i18n-check.mjs`: thiếu/thừa khóa vi↔en, chuỗi rỗng, biến `{x}` lệch, plural hỏng, khóa có dấu chấm, quên dịch (cảnh báo), **chuỗi viết cứng trong JSX** (mức nền `tests/i18n/hardcoded-baseline.json`, chỉ được giảm), nghi thiếu số nhiều (`--plural`).
- **Khung thêm ngôn ngữ bằng JSON** (`src/renderer/i18n/locales.ts`): `registerLocale` / `overlayLookup`; `t(lang, k)` rơi về en nếu thiếu. Cách thêm (≈10 dòng):
  1. `node scripts/i18n-check.mjs --template fr.json` → khung `{ "meta": {"code","name","tag"}, "strings": { "ns.khóa": "bản en", … } }`.
  2. Dịch phần `strings` (giữ nguyên `{biến}` và khối plural; ngôn ngữ có nhiều dạng số nhiều thì thêm `few`/`many`).
  3. `node scripts/i18n-check.mjs --locale fr.json` kiểm thiếu khóa/biến lệch/plural thiếu `other`.
  4. Muốn **bật** làm ngôn ngữ giao diện còn phải mở rộng kiểu `Lang` và schema `language` (`oneOf("vi","en")`) — ngoài vùng, xem yêu cầu (a).
- Onboarding dùng `interp` (hết `plTitle/plBody/plLink` viết tay); `rCounts` en có số ít/số nhiều.

### 3. OTP/VIP
- `src/core/otp-detect.ts` (hộp thư): nhận thêm lời mời dùng mã — "Nhập/Dùng/Sử dụng/Điền mã … để xác thực/đăng nhập…", "Enter … to verify", "Use code … to sign in"; chuẩn hóa NFC (chữ gõ dạng NFD không làm lệch vị trí che mã).
- `src/core/notif-rules.ts` (thông báo Windows): loại dương tính giả "zip/promo/error code" khỏi từ khóa mạnh `code`.
- `tests/i18n/otp-vi.test.ts`: 124 ca chạy cho CẢ HAI bộ nhận diện (40 ca dương tính vi có dấu/không dấu/NFD + en, 21 ca âm tính, VIP có dấu/không dấu/NFC/NFD).

### 4. IME
- `src/renderer/i18n/ime.ts`: `isImeKey` / `isRealKey` (isComposing, keyCode 229, key "Process") dùng chung cho phím Enter/Esc.
- Test `tests/i18n/ime.test.ts`: máy trạng thái `design/search.ts` (Telex, pinyin/kana, xóa giữa lúc soạn), `shouldFilter`, và **bộ đếm** các chỗ `key === "Enter"` thiếu guard (`tests/i18n/ime-baseline.json`, chỉ được giảm; vùng onboarding sạch).
- Kiểm thật qua CDP (`tests/i18n/manual/ime-probe.mjs`, vi+en, `Input.imeSetComposition`): **Cài đặt › tìm kiếm ĐÚNG** (đang soạn không lọc, chốt thì lọc). **Launcher SAI** (ngoài vùng, mục "yêu cầu" (d)). Ghi chú (NotesPanel/ToolsTab) chỉ lưu bằng Ctrl+Enter nên an toàn.

### 5. Dấu tiếng Việt / chữ dài
- `tests/i18n/css-lineheight.test.ts`: mọi `line-height` cố định < 1.2 trong CSS renderer bị bắt (đã sạch).
- Harness `layout:pages`: xem "Đã chạy thật".

## Đã chạy thật (số đo thật)
- ✅ **Thời gian hoàn tất onboarding, đo qua CDP** (`tests/onboarding/manual/onboarding-timing.mjs`, app cô lập; 18/18 kiểm đạt cho cả vi và en). Đây là **thời gian MÁY** (người không bấm), phần người đọc/chọn tính bằng mô hình:
  | | vi | en |
  |---|---|---|
  | đường tối thiểu (Tiếp, Tiếp, … Xong), tổng từ bước 1 | 281 ms | 286 ms |
  | đường đầy đủ (preset, bật thông báo + Thử ngay + cài hook Claude, thử 3 mục giả), tổng | 2510 ms | 2634 ms |
  | mở onboarding kể từ lúc app chạy | 258–277 ms | 264–310 ms |
  | "Thử ngay" thông báo → hiện trên island | 57 ms | 63 ms |
  Lần đo trước (vi): tối thiểu 953 ms, đầy đủ 3093 ms (máy đang bận hơn). **Ước lượng người** (`estimateSeconds`): đường tối thiểu ≈ 116 s, điển hình < 180 s — là MÔ HÌNH, chưa có người thật đo.
  Kiểm thật kèm theo: `onboarded:true`, preset ghi thật (module bật trong `config.json`), thông báo + đồng ý, độ trễ/sáng-tối lưu, hook Claude ghi vào `CLAUDE_CONFIG_DIR` tạm, hook giả hiện phiên sau ~194 ms và tự đóng ~6 s, ngôn ngữ đoán theo hệ thống (máy thử `en-US` → "Welcome to Agent Island").
- ✅ `node scripts/i18n-check.mjs --warn --plural`: 50 từ điển, **4144 khóa vi, 0 lỗi** thiếu/rỗng/biến lệch, 10 cảnh báo "cùng văn bản" (nhãn sản phẩm). `--hardcoded`: còn **8 chuỗi viết cứng** (4 tệp ngoài vùng); vùng Gói 12 sạch.
- ✅ OTP vi/en: 124 test pass (xem trên); trước khi vá: 3 ca bỏ sót ở hộp thư + 1 dương tính giả ở thông báo.
- ✅ Bố cục (`layout:pages`, app cô lập): onboarding vi+en × tối/sáng × 100/150/200 % = **60 trạng thái, 0 lỗi, 0 cảnh báo**. Cài đặt + Launcher vi+en × tối/sáng × 100/200 % = **272 trạng thái, 0 lỗi, 10 cảnh báo `truncated`**: toàn bộ là dòng tiêu đề "Tìm “…” trên web" của Launcher với truy vấn RẤT dài cố ý (cắt bằng dấu …, đúng thiết kế) + 2 ca "Search the web for “zzzzqqqqxx”" ở chữ 200 %.
- ✅ Test: `tests/onboarding` + `tests/i18n` = 11 file, 298 test đạt; thêm `tests/rails/i18n.test.ts`, `tests/cfg`, `tests/redact/otp-detect.test.ts`, `tests/peeks-media/notif-rules.test.ts`: tổng 18 file, 492 test đạt; `npm run typecheck` sạch.
- ✅ Ảnh đã xem bằng mắt: bước 1–5 onboarding, island khi thử thông báo/họp/nhạc (thư mục scratch của phiên).

## Giới hạn
- ⚠️ Chưa đo **người thật** (<3 phút là mô hình + thời gian máy); chưa thử Narrator/NVDA; chưa máy sạch/VM.
- ⚠️ Trên máy thật, hồ sơ ngữ cảnh có thể ẩn mục thử (đã báo bằng `tryHidden`, không báo thành công giả).
- Không có kết nối một chạm cho Google/Microsoft lịch (cần OAuth Client ID → Cài đặt › Lịch), Telegram/Zalo (đọc qua thông báo Windows), tiện ích trình duyệt: nên onboarding KHÔNG hiện các mục này.
- Hook Claude "Thử ngay" tạo phiên giả `agent-island-test-*` (cwd `<DATA_DIR>/claude-test`), tự đóng ~6 s.
- Ngôn ngữ thứ 3 chỉ có khung + kiểm; chưa bật được (kiểu `Lang`/schema).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
a. **Ngoài vùng đã sửa (cần xem khi gộp):** `src/core/m7-types.ts` thêm `"tryClaudeHook"` vào `ONB_CHANNELS` (test `tests/cfg/features.test.ts` so handler với danh sách này); `src/renderer/Onboarding.tsx` (khung onboarding: đoán ngôn ngữ, `reload` sau preset, `onboarded`/`display`); `src/core/notif-rules.ts` (OTP). Muốn bật ngôn ngữ thứ 3: mở rộng kiểu `Lang` + schema `language` oneOf("vi","en") trong `settings-export`/`settings.ts`/`settings-apply`.
b. `Settings.tsx` không còn cần truyền `openSettings` cho Onboarding (nút liên kết cũ đã thay bằng `PlacementSettings`).
c. **Vá IME Launcher (SAI, đã đo):** truy vấn "Tìm “…” trên web" được dựng ngay giữa lúc đang soạn. `launcher/controller.ts` `setQuery(q, composing)` chỉ `set({q})` mà không `ask()` khi đang soạn và khi `compositionend` thì `text === state.q` nên return sớm → cần thêm đường "chốt". `Launcher.tsx`: `onChange` truyền `e.nativeEvent.isComposing`, thêm `onCompositionStart/End` gọi lại `ask` với giá trị cuối (có thể dùng `isRealKey` cho Enter).
d. **Handler Enter còn thiếu guard IME** (đã có bộ đếm trong `tests/i18n/ime-baseline.json`, 20 tệp ~ 24 chỗ): `AgentsTab.tsx`, `ModelPicker.tsx`, `EntSettingsView.tsx`, `FocusView.tsx`, `HotkeyInput.tsx`, `CiSettings.tsx`, `LauncherParts.tsx`, `LauncherSettings.tsx`, `LiveSettings.tsx`, `NotesPanel.tsx`, `NotesSettings.tsx`, `Notice.tsx`, `SafeListView.tsx`, `Pill.tsx`, `WipeDialog.tsx`, `AppList.tsx`, `QuickSettings.tsx`, `assistant-core.tsx`, `settings-ui.tsx`, `ToolsTab.tsx`. Cách vá: `if (isRealKey(e)) …` từ `src/renderer/i18n/ime`; sau khi vá hạ baseline.
e. **~19 chuỗi en nghi thiếu số nhiều** (`node scripts/i18n-check.mjs --plural`): assistant.tokens/chars/totalChars/s_apiLoaded/s_cleared, calendar.attendeesN, inbox.more/expand/missedSummary/missedReadDone/healthIssues, profiles.s_correctionRow/RowAny, ent.showMore/breakSnoozeAria/chipMore/rvDone/importDone/pauseHead, quick.zoneFull, live.p_activities → dùng khối `{n, plural, one {…} other {…}}` với `interp`.
f. **8 chuỗi viết cứng** (`--hardcoded`): `Settings.tsx` 3, `assistant-core.tsx` 1, `settings-tabs/inbox.tsx` 3, `settings-tabs/notifications.tsx` 1 (placeholder tên mẫu, tên nghệ sĩ mẫu, "Liquid Glass"…); đưa vào từ điển rồi hạ `hardcoded-baseline.json`.
g. Cảnh báo `truncated` của Launcher với truy vấn rất dài: chấp nhận được (dấu …); nếu muốn 0 cảnh báo, thêm `title`/`aria-label` đầy đủ cho `.lnc-title`.
