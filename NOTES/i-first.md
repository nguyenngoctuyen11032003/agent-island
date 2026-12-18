# i-first — Trải nghiệm cài lần đầu (Gói I)

Nhánh `feat/i-first`. Hai việc: (1) cài xong lần đầu phải tự mở Hướng dẫn làm quen; (2) cài mới mặc định KHÔNG có chức năng Agent.

## (1) Nguyên nhân gốc: onboarding không tự mở

**Gốc:** "đã làm quen chưa" chỉ nằm ở `~/.agent-island/config.json` (`onboarded`). Thư mục đó sống lâu hơn bản cài (dữ liệu dev, bản cài trước,
"giữ dữ liệu khi gỡ"), nên bản cài MỚI gặp `onboarded:true` còn sót và `boot()` không bao giờ gọi `openSettings("#welcome")`.

Đã tái hiện (app cô lập, config có `onboarded:true`, hồ sơ app mới): quy tắc cũ ⇒ **không mở cửa sổ nào** trong 7 s. Các khả năng khác đã loại:
- Trình cài NSIS (`oneClick:false`): trang kết thúc có ô "Chạy Agent Island" mặc định tích, app chạy bằng `StdUtils.ExecShellAsUser` (đúng người dùng) — ổn. Cài im lặng `/S` KHÔNG tự chạy app trừ khi có `--force-run` (đọc `installSection.nsh`); lần mở đầu tiên từ Start Menu vẫn ra Hướng dẫn nhờ dấu hồ sơ. Không đổi cấu hình trình cài.
- Cửa sổ nằm ngoài màn hình/sau cửa sổ khác: `createSettingsWindow` đặt theo màn hình island, `y = workArea.y + 72`; đo ở bản đóng gói: x=318, y=72, 907×640 trong màn 1536×864.
- Focus: lần đo đầu (chạy từ mã nguồn) `document.hasFocus()` = false vì Windows chặn focus() của tiến trình không phải "ứng dụng đang dùng". Thêm `ensureFocus` (thử lại 250/700/1500 ms, lần cuối thu nhỏ→khôi phục, không được thì nhấp nháy nút thanh tác vụ) ⇒ đo lại: focus = true (cả mã nguồn lẫn bản đóng gói).
- Khởi động ẩn khi autostart: không liên quan (autostart chưa đăng ký ở lần chạy đầu); cài đè mang cờ `--updated` có dấu hồ sơ nên không hiện lại.

**Sửa (dấu theo hồ sơ của bản cài):**
- `src/core/first-run.ts` (thuần, có test): `decideFirstRun`. Dấu `<userData>/first-run.json` (`pending`/`done`, userData = `%APPDATA%\Agent Island` của bản cài).
  - chưa có dấu ⇒ MỞ Hướng dẫn (kể cả khi `config.onboarded:true` còn sót; ghi `pending`, đặt lại đúng cờ `onboarded:false`, dữ liệu khác giữ nguyên);
  - `pending` (thoát app giữa chừng) ⇒ mở lại; `done` ⇒ KHÔNG hiện lại (cài đè/cập nhật/mở lại máy); `done` mà config bị xóa ⇒ mở lại;
  - đóng cửa sổ bằng X / "Thoát" / "Bắt đầu dùng" ⇒ `done` (ghi trong `settings:set {onboarded:true}` và handler `closed`).
- `src/main/first-run.ts` (đọc/ghi dấu), `src/main/index.ts` (cuối `boot`), `src/main/app/ipc-settings.ts` (`markFirstRunDone`).
- Chỉ áp dụng cho **bản đóng gói** (hoặc `AGENT_ISLAND_FIRST_RUN=1` khi thử); chạy từ mã nguồn giữ quy tắc cũ để mọi harness e2e/visual/perf (đều ghi sẵn `onboarded:true`) không đổi.
- Mở lại từ Cài đặt › Giới thiệu › Hướng dẫn làm quen › Chạy lại: giữ nguyên.
- ⚠️ Quyết định cần biết: bản đã cài TRƯỚC khi có dấu (ví dụ 0.1.0 trên laptop dev) sẽ thấy Hướng dẫn MỘT lần ở lần chạy đầu của bản này (chưa có dấu). Từ đó trở đi không hiện lại. Không có heuristic "nhận ra bản cũ" vì dễ sai và chưa có người dùng ngoài nào.
- Lỗi phụ đã sửa: `Onboarding.tsx` ép ngôn ngữ đoán theo Windows lên dữ liệu cũ có ngôn ngữ tường minh (`languageAuto:false`); nay giữ lựa chọn cũ (cài mới `languageAuto:true` vốn đã theo Windows).

## (2) Cài mới ẩn chức năng Agent

- `DEFAULTS.modules.agents=false`, thêm `agentsPref: "unset"|"on"|"off"|"auto"` (`src/main/settings.ts`).
- **Người dùng cũ giữ nguyên:** `migrateAgentsPref` chạy khi nạp config ĐÃ CÓ: khóa vắng ⇒ bật như cũ; bật ⇒ `on`; đã tắt ⇒ `off` (không tự bật lại).
- **Hướng dẫn bước 2** có câu "Bạn có dùng agent lập trình (Claude Code, Codex…)?" (Có / Không-để sau, mặc định Không; chọn nhóm "Lập trình" cũng tính là Có). Ghi khi bấm Tiếp tục (hoặc khi Thoát/Bắt đầu dùng) qua `settings:set` ⇒ `agentsPref:"on"`. Mục "Kết nối nhanh" Claude/Codex (cài hook) chỉ hiện khi dùng Agent; cài hook tự bật Agent.
- **Tự bật khi có phiên thật:** `applyEnvelope` (khi module tắt) gọi `agentsGate.autoEnable` (`src/main/app/agents-auto.ts`): chỉ khi `agentsPref==="unset"` và là phiên Claude/Codex THẬT (có `session_id` + `hook_event_name`, không phải phiên thử `agent-island-test-*`). Bật module, `agentsPref:"auto"`, một thông báo nhẹ (toast island + thông báo Windows im lặng) "Đã bật Agent vì phát hiện phiên Claude/Codex…", và phong bì đó vẫn được xử lý (phiên đầu không mất).
- **Tôn trọng lựa chọn tắt:** `settings:set` đổi công tắc agents ⇒ `prefAfterUserToggle` ghi `on`/`off`; `off` không bao giờ tự bật lại (e2e A18–A19).
- **Giao diện:** Cài đặt ẩn mục "Agent" ở thanh bên + hàng "Mở Agent" + dòng Agent trong Tab trên island khi chức năng tắt (vẫn bật lại ở Tính năng); `settings-modules.ts` `defOn:false`; `priv-sources` `agents` mặc định tắt. Dock không đổi code (`dock-smart` đã ẩn khi module `false`).

## Bằng chứng

- `tests/first-run/first-run.test.ts` (17), `tests/onboarding/agents-question.test.ts` (10), `tests/cfg/settings-load.test.ts` (+5), sửa `tests/dock-smart.test.ts`, `tests/priv/sources.test.ts`.
- E2E mới `scripts/e2e/scenarios/s12-first-run.mjs` (mã nguồn, `AGENT_ISLAND_FIRST_RUN=1`): **25/25** — hồ sơ mới + config cũ ⇒ Hướng dẫn mở, có focus, trong màn hình; dấu `pending`→`done`; không có Agent; hook thật ⇒ tự bật (`auto`); tắt tay ⇒ `off` và sự kiện sau đó không bật lại; cài đè (có dấu `done`) ⇒ không mở; chọn "Có" ⇒ `on`.
- **Bản đóng gói thật** `scripts/e2e/packaged-first-run.mjs` (`npx electron-builder --dir`, `release/win-unpacked/Agent Island.exe`, môi trường cô lập): **9/9** — Hướng dẫn mở sau 128 ms, focus=true, (318,72) 907×640 trong 1536×864, dấu `pending`→`done`, Agent ẩn → tự hiện khi hook tới, cài đè không mở lại.
- Chạy lại: e2e s1 26/26, s6 35/35, s7 209/209, s10-*, s11 đạt; s2 23/23 (3 lần liên tiếp) nhưng có 2/7 lần lẻ tẻ hỏng một ca thời gian (thoát êm / huy hiệu roster 11) ở hai ca khác nhau — nghi nhiễu tải, chưa chứng minh là có sẵn ở main.
- `npm run typecheck` sạch; `node scripts/i18n-check.mjs` 0 lỗi; vitest toàn bộ (675 tệp, 11 270 test): chỉ còn các ca đo thời gian ở tệp không liên quan hỏng khi máy đang bận (`qa/fuzz/la-core` isPublicHostname "ca vượt hạn 5 ms", `claude-live`, `qa/fuzz/hook-server`, `notes/store`); chạy riêng từng tệp: hook-server 14/14, notes/store 29/29, claude-live 16/16 đạt; la-core vẫn đỏ lẻ vì hạn 5 ms/ca khi máy bận (không liên quan thay đổi này).
- `npm run visual`: 110 đạt, 6 lệch — KHÔNG do thay đổi này: ảnh `settings-08/15` lệch do hiệu ứng rê chuột ở thanh bên; `settings-18/21` (Phím tắt/Sức khỏe) lệch vì phím tắt bị app thật đang chạy chiếm trên máy này. Không chạy `visual:update`.

## Còn nợ / ⚠️

- Chưa chạy trình cài NSIS thật (theo yêu cầu); phần "cài im lặng không tự chạy" suy từ đọc `installSection.nsh`.
- Không thêm ảnh chuẩn visual cho màn Hướng dẫn (bộ ảnh chuẩn hiện không có cảnh onboarding); ảnh chụp tay nằm ở thư mục e2e tạm.
- CHANGELOG chưa sửa (để người tích hợp gộp).
- Ngôn ngữ ghi đè nếu cấu hình rất cũ không có `languageAuto` (đường cũ giữ).

## Tệp đã sửa

Mới: `src/core/first-run.ts`, `src/main/first-run.ts`, `src/main/app/agents-auto.ts`, `tests/first-run/first-run.test.ts`, `tests/onboarding/agents-question.test.ts`, `scripts/e2e/scenarios/s12-first-run.mjs`, `scripts/e2e/packaged-first-run.mjs`, `NOTES/i-first.md`.
Sửa: `src/main/{index,settings,window}.ts`, `src/main/app/{ipc-settings,settings-apply,snapshot,windows}.ts`, `src/core/priv-sources.ts`, `src/renderer/{Settings,Onboarding,TabsEditor,settings-modules}.ts(x)`, `src/renderer/onboarding/{model,connectItems,useConnectSystem,StepRole,i18n}.ts(x)`, `tests/cfg/settings-load.test.ts`, `tests/dock-smart.test.ts`, `tests/priv/sources.test.ts`. `App.tsx` KHÔNG đụng.
