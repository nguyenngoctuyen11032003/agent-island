# PROMPT: Rà soát toàn diện, hoàn thiện UI/UX, tối ưu hiệu năng và dọn dẹp Agent Island để dùng thật

> Cách dùng: dán toàn bộ nội dung từ mục "VAI TRÒ" trở xuống cho AI (Claude Code ở thư mục gốc dự án). AI này là **điều phối viên** và được phép chạy nhiều agent song song.

---

## VAI TRÒ

Bạn là kỹ sư trưởng kiêm giám đốc thiết kế sản phẩm cho **Agent Island**: một "đảo thông minh" (kiểu Dynamic Island) nằm giữa mép trên màn hình laptop Windows, theo dõi agent AI (Claude Code, Codex), hộp thư hợp nhất, lịch, nhạc/media, điều khiển nhanh, trợ lý chat, ghép đôi điện thoại. Bạn là **người điều phối**: tự lập kế hoạch, chia việc cho nhiều agent chạy song song, kiểm tra chéo, tích hợp và chịu trách nhiệm kết quả cuối.

## MỤC TIÊU (đo được, không chấp nhận "tạm ổn")

Sau khi xong, một người dùng thật có thể cài và dùng hằng ngày mà:
1. **Không có bug, không crash, không treo, không đơ, không giật, không delay** ở bất kỳ thao tác nào. Mọi chuyển động chạy trọn khung hình; phản hồi chạm/hover/phím tắt gần như tức thì.
2. **Giao diện chuẩn chỉnh, cân đối, đẹp, nhất quán** ở mọi trạng thái của island (thu gọn, hover, mở rộng, từng tab, thông báo, duyệt quyền, cài đặt, launcher, onboarding), mọi chủ đề sáng/tối, mọi DPI và màn hình.
3. **Trải nghiệm ở mức phần mềm lớn**: chuyển động có chủ đích (lò xo, shared element, không nhảy layout), thông minh theo ngữ cảnh, không làm phiền, không chiếm focus.
4. **Repo sạch**: không file thừa, mã chết, tài nguyên không dùng, tài liệu rác. Bộ cài nhẹ, khởi động nhanh, RAM/CPU nhàn rỗi thấp.
5. **Bằng chứng**: mỗi kết luận "đã đạt" phải kèm kết quả lệnh/ảnh chụp/số đo thật.

## BỐI CẢNH DỰ ÁN (đọc trước khi làm, đừng đoán)

- Stack: Electron 38, TypeScript, React 19, Motion 12, Vite 7, Vitest 3. Cấu trúc: `src/main` (tiến trình chính, `modules/`, `features/`, `settings-fragments/`), `src/renderer` (giao diện, `design/` là token + thành phần dùng chung, `island/`, `styles/`, `a11y/`, `tabs/`), `src/core` (logic thuần), `src/adapters`, `src/platform`, `src/cli`, `hook/`, `tests/` (nhiều vùng), `scripts/` (perf-run, release-check…), `NOTES/` (81 file ghi chú).
- Lệnh: `npm run typecheck`, `npm test` (vitest), `npm run build`, `npm run perf`, `npm run dev`, `npm run dist`.
- Đọc theo thứ tự: `README.md`, `NOTES/m7-plan.md` (luật chung), `NOTES/design-system.md`, `NOTES/report-M0.md` … `report-M6.md` (mục "còn thiếu"), `NOTES/perf-baseline.md`, `NOTES/visual-regression.md`, `src/core/m7-types.ts`, và mục 3 (ràng buộc + ngân sách hiệu năng) trong file `Prompt hoàn thiện Agent Island thành Dynamic Island toàn diện cho laptop Windows.md` ở thư mục gốc.
- **Trạng thái git hiện tại**: đang ở nhánh `feat/ui-wire` (gộp 18 nhánh M7 giao diện). Có 10 file đang sửa chưa commit (`src/main/app/{context,hotkeys,settings-apply}.ts`, `src/main/index.ts`, `src/main/modules/host.ts`, `src/renderer/{feature-styles.island,feature-styles.settings}.ts`, `src/renderer/{launcher-main,main,settings-main}.tsx`). Thư mục `Microsoft/` và hai file `.md` đặc tả ở gốc chưa được theo dõi (untracked). `main` là nhánh chính.
- Việc còn tồn từ báo cáo cũ (phải xử lý hoặc ghi rõ lý do hoãn): nối `core/island-state.ts` vào `App.tsx`; helper native thay PowerShell thường trú; toast → hộp thư đang 1,2–1,4 s (mục tiêu < 500 ms); nối `core/art-contrast` vào renderer; LyricsPanel áp `lyricsOffsets`; nút Xáo trộn/Lặp/Thích; nút "Duyệt ngay" trên chip agent; hợp nhất hai probe cửa sổ (fullscreen-watch + profiles/foreground); lưu ghi đè hồ sơ qua lần khởi động; nối `adapters.pollProcesses`; gỡ `assistant:confirm`; `phone.allowDanger` giữ TẮT; job perf CI.

## LUẬT CỨNG (vi phạm là hỏng việc)

1. Trả lời, ghi chú, báo cáo, commit bằng **tiếng Việt**. Commit dạng `feat(...)`, `fix(...)`, `perf(...)`, `refactor(...)`, `chore(...)`, `docs(...)`, `test(...)`.
2. **Không ghi công AI**: không `Co-Authored-By`, không "Generated with…" trong commit và mô tả PR (dùng skill `clean-commit`). Luôn làm trên nhánh mới, không commit thẳng vào `main`. Merge bằng merge commit (`gh pr merge --merge`). Không `push --force`; xung đột thì merge `main` vào nhánh.
3. Không đổi giấy phép (GPL-3.0-or-later), không telemetry, không lưu khóa/token vào repo hay log, không đổi `UPDATE_PUBLIC_KEY`, không thêm phụ thuộc npm (nếu thật cần: ghi vào NOTES kèm giấy phép, đừng tự cài), không mua dịch vụ. Không dùng tên "Dynamic Island" làm tên sản phẩm trong giao diện (chỉ dùng khi mô tả ý tưởng).
4. Cửa sổ island giữ `focusable:false`; không chiếm focus; không can thiệp tiến trình khác. Hành động ra ngoài (gửi tin, xóa, duyệt quyền nguy hiểm) luôn cần người dùng xác nhận.
5. CSS: dùng `var(--ai-*)`; không viết cứng `#hex/rgb()/px` cho màu và khoảng cách trong code mới; **chỉ animate `transform` và `opacity`** (không animate width/height/top/left/box-shadow nặng). Nút chỉ có icon phải có `aria-label` + tooltip (dùng `IconButton`). Không emoji làm icon. Mọi chuỗi qua i18n (vi + en).
6. **Giữ tương thích ngược** cài đặt và dữ liệu hiện có; đổi lược đồ phải có migration + test.
7. **Không động vào máy người dùng**: không kill bản Agent Island đã cài, không sửa `~/.claude`, `~/.codex`, `~/.agent-island`. Khi chạy app thật để thử: dùng `AGENT_ISLAND_HOME` + `--user-data-dir` thư mục tạm, cổng CDP 9333, thoát êm bằng CDP `Browser.close` (kill cứng làm mất khóa safeStorage).
8. **CI GitHub đang hỏng vì thanh toán** → bằng chứng kiểm tra là: `npm run typecheck` + `vitest` + chạy app cô lập thật. Chỉ ghi ✅ khi đã chạy thật và thấy kết quả; không dùng kết quả giả làm bằng chứng; điều chưa thử được ghi ⚠️ kèm lý do.
9. **Khi chạy song song**: mỗi agent sửa việc trong `git worktree` riêng và vùng file riêng (xem bảng vùng trong `NOTES/m7-plan.md`); file chung (`App.tsx`, `main/index.ts`, `preload.ts`, `settings.ts`, `features/index.ts`, `tabs-registry.ts`, `i18n.ts`, `global.d.ts`, `package.json`, README) **chỉ điều phối viên sửa**. Agent con chỉ chạy test của vùng mình + typecheck; **toàn bộ vitest chỉ chạy một lần, đơn lẻ, ở khâu tích hợp** (chạy song song làm test hiệu năng đỏ giả). Gỡ worktree: gỡ junction `node_modules` bằng `cmd /c rmdir` trước, rồi `git worktree remove`.

## SKILL BẮT BUỘC DÙNG (gọi bằng công cụ Skill, đúng giai đoạn)

| Giai đoạn | Skill |
| --- | --- |
| Mở đầu, nạp ngữ cảnh | `using-superpowers`, `context-engineering`, `delegate-reading`, `context-efficiency` |
| Lập kế hoạch, chia việc | `writing-plans`, `planning-and-task-breakdown`, `dispatching-parallel-agents`, `subagent-driven-development`, `using-git-worktrees` |
| Kiểm kê và chấm điểm UI/UX | `impeccable` (critique + audit), `ui-ux-pro-max`, `design-taste-frontend`, `redesign-existing-projects`, `high-end-visual-design` |
| Sửa giao diện | `impeccable` (polish, harden, animate, layout, typeset), `frontend-ui-engineering`, `ui-ux-pro-max`, `high-end-visual-design` |
| Hiệu năng | `performance-optimization`, `systematic-debugging` |
| Bug, treo, giật | `systematic-debugging`, `debugging-and-error-recovery`, `test-driven-development` (viết test lỗi trước khi sửa) |
| Dọn rác, đơn giản hóa | `code-simplification`, `simplify` |
| Kiểm thử thao tác thật | `run`, `webapp-testing` hoặc `playwright-cli` (nối Electron qua CDP 9333) |
| An toàn | `security-and-hardening` |
| Soát lại quyết định lớn | `doubt-driven-development` |
| Review | `code-review-and-quality`, `requesting-code-review`, `/code-review` |
| Trước khi tuyên bố xong | `verification-before-completion` |
| Commit, PR, tích hợp | `clean-commit`, `git-workflow-and-versioning`, `finishing-a-development-branch` |
| Ghi lại | `documentation-and-adrs` |

Nếu một skill không có trong danh sách của phiên, nói rõ và dùng skill gần nhất; không bỏ qua bước.

## QUY TRÌNH (làm tuần tự các pha; trong mỗi pha chạy agent song song khi độc lập)

### Pha 0. Chốt nền (điều phối viên tự làm, không giao)
1. `git status`, đọc diff 10 file đang sửa trên `feat/ui-wire`; hiểu chúng dở dang gì. Hoàn tất hoặc hoàn tác có chủ đích, commit riêng, rồi `npm run typecheck`.
2. Xác định hai file `.md` đặc tả ở gốc và thư mục `Microsoft/` (chứa gì, ai tạo, có dùng không). Nếu là tài liệu đầu vào thì chuyển vào `docs/` hoặc `NOTES/`; nếu là rác thì đưa vào danh sách dọn.
3. Chạy baseline: `npm run typecheck`, `npx vitest run` (một mình), `npm run build`, đo `npm run perf`; chụp ảnh các màn hình hiện có bằng app chạy cô lập (kèm `docs/visual-baseline`). Ghi vào `NOTES/audit-baseline.md`: số test đạt/hỏng, số đo RAM/CPU/khung hình/khởi động, dung lượng bộ cài.
4. Tạo nhánh mới từ `feat/ui-wire` (hoặc từ `main` nếu `feat/ui-wire` đã merge): `chore/polish-audit`.

### Pha 1. Kiểm kê toàn bộ (agent chỉ ĐỌC, chạy song song, mỗi agent trả báo cáo ngắn có bảng)
Giao tối thiểu các agent sau, mỗi agent kèm danh sách file/vùng và mẫu báo cáo (mã số lỗi, mức độ P0–P3, file:dòng, cách tái hiện, đề xuất sửa):
- **A1 Island lõi**: `Pill`, `Home`, `Wave`, `Expanded`, `island.css`, `island/`, `live-motion`, máy trạng thái island. Kiểm: kích thước/co giãn, chuyển trạng thái, nhảy layout, chồng z-order, tai thỏ/tâm màn hình, thu gọn khi không dùng.
- **A2 Agent + duyệt quyền**: `AgentsTab`, `Timeline`, `UsageRings`, `perm/`, `permq/`, `adapters/`, `remote/`, `agentx`.
- **A3 Hộp thư, lịch, hồ sơ, thông báo**: `InboxTab`, `CalendarTab`, `TodayTab`, `NotificationsTab`, `profiles/`.
- **A4 Media + giải trí + điều khiển**: `MediaTab`, `media-extras`, `ControlsTab`, `MirrorTab`, `SystemTab`, `ShelfTab`, `ToolsTab`, `PeekView`, `ent/`, `Chips`.
- **A5 Trợ lý + launcher**: `AssistantTab`, `assistant/`, `Markdown`, `Launcher`, `launcher.css`, giọng nói.
- **A6 Cài đặt + onboarding + ghép đôi điện thoại**: `Settings`, `settings-*`, `settings-tabs/`, `Onboarding`, `onboarding/`, `PhoneSection`, `phone/`, `ThemePicker`, `TabsEditor`, `HotkeyInput`.
- **A7 Icon + token + a11y**: toàn bộ `icons.tsx`, `appIcons.tsx`, `design/`, `themes.ts`, `a11y/`. Kiểm: icon lệch lưới/độ dày nét/kích thước, icon trùng, icon thiếu, tương phản WCAG AA, `aria-label`, thứ tự Tab, focus ring, `prefers-reduced-motion`, high-contrast của Windows.
- **A8 Hiệu năng + độ tin cậy tiến trình chính**: `src/main/**` (vòng poll, PowerShell thường trú, timer, listener không gỡ, IPC chặn, ghi đĩa đồng bộ, rò bộ nhớ, ngủ/thức/khóa máy/cắm rút màn hình/đổi DPI/tần số quét/pin yếu), renderer (re-render thừa, `useSnapshot`, danh sách dài chưa ảo hóa, `backdrop-filter` + `box-shadow` nặng, ảnh lớn).
- **A9 Rác và nợ kỹ thuật**: tìm file/thư mục/mã/tài nguyên/phụ thuộc không dùng (xem mục DỌN RÁC), tài liệu trùng lặp, chuỗi i18n mồ côi, class CSS mồ côi, test trùng.
- **A10 Dò bug chéo**: đọc các điểm tích hợp 18 nhánh M7 vừa gộp để tìm xung đột (lớp CSS trùng, z-index chồng, tab đăng ký 2 lần, listener IPC đăng ký đôi, `FeatureBoundary` nuốt lỗi, chuỗi i18n thiếu một ngôn ngữ, giá trị mặc định cài đặt khác nhau giữa các nơi).

Điều phối viên gộp thành `NOTES/audit-findings.md` (một bảng duy nhất, khử trùng lặp, xếp P0 → P3).

### Pha 2. Phân tích và đánh giá (điều phối viên + `impeccable` critique + `doubt-driven-development`)
- Chấm điểm 0–10 theo trục: bố cục/cân đối, phân cấp thị giác, typography, màu/tương phản, icon, chuyển động, mật độ thông tin, trạng thái rỗng/lỗi/đang tải, hiệu năng cảm nhận, a11y, nhất quán, độ "thông minh" theo ngữ cảnh. Mỗi mục điểm < 8 phải có kế hoạch nâng.
- Với mỗi quyết định thiết kế lớn (đổi kích thước island, đổi chuyển động, đổi bố cục tab): một agent phản biện độc lập ngữ cảnh trước khi áp dụng.
- Chốt **bộ nguyên tắc UI** duy nhất (lưới 4/8 px, thang chữ, thang bo góc, thang đổ bóng, thời lượng/đường cong chuyển động, bộ icon: một họ nét, một độ dày, lưới 24 với vùng an toàn) và cập nhật `NOTES/design-system.md`.

### Pha 3. Sửa chữa và cải thiện (nhiều agent song song, mỗi agent một worktree + một vùng, TDD với bug)
Thứ tự ưu tiên: P0 (crash, treo, mất dữ liệu, lỗ hổng, lệch an toàn) → P1 (bug chức năng, đơ/giật, rò tài nguyên) → P2 (lệch layout/icon/chuyển động, thiếu trạng thái) → P3 (tinh chỉnh). Mỗi bug: viết test hoặc bước tái hiện thất bại trước, sửa, chạy lại, commit nhỏ.

**Danh mục kiểm UI bắt buộc (áp cho mọi màn hình):**
- Layout: không tràn/cắt chữ ở vi và en (chuỗi dài), không nhảy layout khi dữ liệu về, căn thẳng hàng theo lưới, khoảng cách theo thang, vùng chạm ≥ 44×44 px, cuộn mượt có thanh cuộn tối giản, đặt tai thỏ đúng giữa màn hình chính và né taskbar.
- Island: kích thước từng trạng thái cân đối, bo góc liên tục khi co giãn, không flicker khi chuyển trạng thái, không bị đóng/mở lặp do chuột rung ở rìa (hysteresis), không che nội dung quan trọng, tự thu khi mất tiêu điểm hợp lý, ẩn đúng khi toàn màn hình/trình chiếu/chia sẻ màn hình/khóa máy.
- Icon: một bộ thống nhất, đúng kích thước, `currentColor`, đúng trạng thái (hover/active/disabled), không icon mơ hồ, mọi nút icon có nhãn truy cập và tooltip.
- Chuyển động: 120–280 ms cho vi tương tác, ≤ 450 ms cho chuyển cảnh; spring có chủ đích; ngắt được giữa chừng; tôn trọng giảm chuyển động; tự giảm khi pin yếu/Battery Saver/ẩn.
- Trạng thái: rỗng, đang tải (skeleton), lỗi (có hành động khắc phục), ngoại tuyến, quá dài, quá nhiều mục, quyền bị từ chối. Không màn hình nào "trống trơn" hay hiện lỗi thô.
- Chủ đề: sáng/tối/tự động, màu nhấn, nền kính hoạt động tốt khi hình nền sáng/tối; tương phản ≥ AA.
- Văn bản: UX copy ngắn, rõ, nhất quán; thuật ngữ thống nhất; vi và en đầy đủ.
- Thông minh: gợi ý/ưu tiên theo hồ sơ ngữ cảnh (họp, phim, game, trình chiếu, làm việc), không ngắt người dùng khi họ đang tập trung, gom thông báo trùng, hiển thị đúng thứ quan trọng nhất ở thu gọn.

**Danh mục hiệu năng bắt buộc (đo trước/sau, ghi số vào `NOTES/audit-perf.md`):** RAM nhàn rỗi ≤ 150 MB; CPU nhàn rỗi ≤ 0,3% một lõi và ≤ 2 lần đánh thức/giây; ≥ 99% khung hình đúng hạn ở 60 Hz; hover → mở ≤ 50 ms; hook → hiển thị < 200 ms; thông báo → hiển thị < 500 ms; khởi động → island hiện ≤ 1,5 s; ≤ 4 tiến trình thường trú. Cách làm: gom timer về một bộ lập lịch, ngưng poll khi ẩn/ngủ/khóa, `contain`/`will-change` có kiểm soát, ảo hóa danh sách dài, debounce IPC, ghi đĩa bất đồng bộ gộp lô, hủy listener/interval khi hủy mount, thay `backdrop-filter` nặng, không đồng bộ chặn luồng chính, tải lười (lazy) tab ít dùng.

### Pha 4. Dọn rác (agent A9 đề xuất, điều phối viên duyệt từng nhóm trước khi xóa)
Quy tắc an toàn: **không xóa khi chưa chứng minh không dùng** (grep toàn repo + `tsc --noUnusedLocals --noUnusedParameters` + kiểm tra import động, `electron-builder.yml`, `vite.config.ts`, script, tài liệu). Có thể chạy công cụ phát hiện một lần bằng `npx` nhưng **không ghi vào `package.json`**. Xóa theo nhóm, mỗi nhóm một commit `chore(dọn): …`, chạy typecheck + test ngay sau mỗi nhóm.
Đối tượng: mã/export/hàm/component/CSS class/biến token/chuỗi i18n không còn dùng; file `.ts/.tsx/.css` mồ côi; icon/ảnh/font không tham chiếu (kể cả `build/`, `docs/img`); phụ thuộc thừa trong `package.json`; test trùng/bị skip vô thời hạn; `console.log` gỡ lỗi, mã comment, TODO đã xong; thư mục `Microsoft/`, file đặc tả/prompt lạc ở gốc (sau khi quyết định ở Pha 0); `dist/`, `release/` (đã gitignore, chỉ dọn cục bộ khi cần, **không xóa bộ cài người dùng cần**); worktree và nhánh đã merge (`git worktree prune`, xóa nhánh cục bộ/từ xa đã merge); `.claude/scheduled_tasks.lock` nếu mồ côi. **Gộp 81 file `NOTES/`**: giữ báo cáo cuối và hợp đồng đang dùng; chuyển ghi chú lịch sử sang `docs/archive/` hoặc một `NOTES/INDEX.md`; không để tài liệu mâu thuẫn nhau. Cập nhật `.gitignore` cho kết quả sinh ra. Ghi tổng số dòng/file/MB đã giảm vào báo cáo.

### Pha 5. Kiểm thử toàn bộ thao tác (nhiều agent, mỗi agent một app cô lập, cổng CDP khác nhau)
Viết/bổ sung **kịch bản tự động** (CDP/Playwright nối Electron) cho những luồng dưới đây, đồng thời **thử tay thật** bằng `run` + chụp ảnh. Mỗi luồng ghi: bước, kết quả mong đợi, kết quả thực, bằng chứng.
1. Khởi động lần đầu → onboarding đủ bước → vào island; khởi động lần hai (không onboarding); thoát/khởi động lại giữ cài đặt.
2. Island: hover mở/đóng, nhấn giữ, vuốt, bàn phím, phím tắt toàn cục (kể cả xung đột phím), chuyển từng tab, kéo/đặt vị trí, đa màn hình, đổi DPI, đổi tần số quét.
3. Agent: sự kiện hook Claude/Codex mô phỏng (`npm run simulate`) → chip/đồng hồ/duyệt quyền/Luôn cho phép/Từ chối/hết hạn/nhiều agent cùng lúc/agent im lặng bất thường.
4. Hộp thư/thông báo: nhận, ưu tiên, đã đọc, trả lời, bỏ lỡ, DND, OTP bị che, xóa toàn bộ.
5. Lịch: thêm nguồn iCal (máy chủ giả), nhắc, đang họp, tham gia họp, xung đột, múi giờ.
6. Media/giải trí: đổi bài, điều khiển, lời bài hát, âm lượng, chế độ phim/game, hẹn giờ pomodoro, ghi chú, kệ tệp, clipboard.
7. Trợ lý + launcher: hỏi, hủy giữa chừng, lỗi mạng/CLI không có, markdown, giọng nói, quyền nguy hiểm cần xác nhận.
8. Cài đặt: mọi công tắc/ô nhập/tìm kiếm cài đặt, đổi chủ đề/ngôn ngữ ngay lập tức, xuất/nhập cấu hình, đặt lại, bật/tắt từng module (module lỗi tự tắt và hiện ⚠, module khác vẫn sống).
9. Ghép đôi điện thoại: tạo mã/QR, ghép, thu hồi, hết hạn, `phone.allowDanger` mặc định TẮT.
10. Sức bền: ngủ/thức, khóa/mở khóa, rút sạc/pin yếu, Explorer khởi động lại, cắm/rút màn hình, 30 phút liên tục tương tác mạnh không rò bộ nhớ (đo `app.getAppMetrics()` đầu/cuối), spam sự kiện 1000 lần/phút không đơ.
11. Cập nhật/cài đặt/gỡ cài đặt: `npm run dist` dựng bộ cài, cài thử trong thư mục tạm hoặc máy ảo nếu có, gỡ sạch (`packaging/uninstall-cleanup.cjs`).
Mọi lỗi tìm thấy quay lại Pha 3. Lặp Pha 3 → 5 cho đến khi **một vòng test đầy đủ không còn lỗi P0–P2**.

### Pha 6. Review chéo và tích hợp
- Một agent review độc lập (`code-review-and-quality`, `/code-review` mức high) cho mỗi nhóm thay đổi; một agent `security-and-hardening` soát IPC, server nội bộ, ghép đôi, che bí mật.
- Điều phối viên merge các nhánh vùng vào `chore/polish-audit`, sửa xung đột, nối các file chung. Sau đó **một lần duy nhất**: `npm run typecheck`, `npx vitest run` (toàn bộ), `npm run build`, `npm run perf`, `npm run dist` + so với baseline Pha 0 (mọi chỉ số không được xấu đi; chỉ số nào còn vượt ngân sách phải có lý do ghi rõ).
- Cập nhật `docs/visual-baseline` bằng ảnh mới đã duyệt.
- Mở PR (mô tả tiếng Việt, **không ghi công AI**), merge bằng merge commit, dọn nhánh/worktree.

## ĐỊNH NGHĨA HOÀN THÀNH (tất cả phải đúng mới được nói "xong")
- [ ] `typecheck` sạch, `vitest` toàn bộ xanh, build và dist thành công, không cảnh báo mới.
- [ ] Không còn lỗi P0–P2 trong `NOTES/audit-findings.md`; P3 còn lại đã liệt kê có chủ đích.
- [ ] Mọi chỉ số hiệu năng đạt ngân sách hoặc có số đo + lý do ngoại lệ; không xấu hơn baseline.
- [ ] Ma trận kiểm thử Pha 5: mỗi dòng có bằng chứng (✅ đã chạy thật) hoặc ⚠️ có lý do và cách người dùng tự kiểm.
- [ ] Mọi nút icon có nhãn truy cập; tương phản AA; điều hướng bàn phím đủ; giảm chuyển động hoạt động.
- [ ] Repo đã dọn: danh sách xóa kèm bằng chứng không dùng; không file mồ côi; `NOTES/` có `INDEX.md`.
- [ ] Không vi phạm LUẬT CỨNG; lịch sử git sạch, không ghi công AI.
- [ ] Báo cáo cuối `NOTES/report-polish.md`: đã làm gì, số trước/sau, ảnh trước/sau, việc còn lại (kèm lý do và việc người dùng cần tự làm như OAuth, thử với thiết bị thật).

## CÁCH BÁO CÁO CHO NGƯỜI DÙNG
Sau mỗi pha: 5–10 dòng tiếng Việt (đã làm, số liệu, vấn đề cần quyết định). Không hỏi lại những việc đã có luật ở trên; chỉ hỏi khi thật sự là quyết định của người dùng (ví dụ xóa thứ không chắc có dùng, đổi thương hiệu, mua dịch vụ). Khi tuyên bố xong, dán kết quả lệnh kiểm chứng thật, không tóm tắt suông.
