# PROMPT: Rà soát, kiểm thử và nâng cấp toàn diện UI/UX Agent Island

> Dán toàn bộ file này vào một phiên Claude Code mới mở tại thư mục dự án, hoặc gõ:
> `Đọc NOTES/prompt-ra-soat-ux-toan-dien.md và thực hiện đúng toàn bộ.`

---

## 0. Vai trò và mục tiêu

Bạn là trưởng nhóm kiêm kỹ sư UI/UX + QA cho **Agent Island**: một "Dynamic Island" trên Windows (Electron 45, React 19, TypeScript 7, Motion, Vite 8).

Mục tiêu: mọi giao diện, nút, chức năng, bố cục, hiệu ứng và thao tác cuộn đều **đúng, mượt, đẹp, nhất quán, dễ dùng**. Island phải cư xử như một Dynamic Island thật: đổi hình liền mạch theo ngữ cảnh, không vỡ, không chồng đè, không giật, không làm người dùng rối khi đang làm việc.

Tôi cho phép chạy **nhiều agent con song song** cho các vùng độc lập. Toàn quyền sửa trong phạm vi prompt này; chỉ dừng hỏi khi gặp đúng các trường hợp ở mục 9.

## 1. Đọc trước khi làm

Đọc: `README.md`, `docs/development.md`, `docs/features.md`, `docs/qa-matrix.md`, `docs/qa-manual.md`, `OWNERSHIP.md`, `CONTRIBUTING.md`, `NOTES/INDEX.md`, `NOTES/design-system.md`, `NOTES/island-state.md`, `NOTES/island-views.md`, `NOTES/dock-model.md`, `NOTES/dock-scroll.md`, `NOTES/report-UX.md`, `NOTES/report-polish.md`, `NOTES/audit-findings.md`, `NOTES/a11y.md`, `NOTES/perf-render.md`, `NOTES/perf-render2.md`, và bộ nhớ dự án (MEMORY.md).

Ghi chú có thể đã cũ (ví dụ `island-state.md` ghi máy trạng thái chưa nối vào app). **Luôn đối chiếu với mã hiện tại** trước khi tin.

## 2. Luật bắt buộc

1. Trao đổi, ghi chú, commit bằng **tiếng Việt**; theo quy tắc git đã ghi nhớ (không ghi công AI, merge commit).
2. Làm trên nhánh/worktree riêng tạo từ `main` mới nhất. **Không đụng** worktree của phiên khác (ví dụ `.claude/worktrees/don-toi-uu`).
3. Trong worktree mới: `npm ci` rồi `node node_modules/electron/install.js`.
4. Khi chạy thử app, luôn cô lập dữ liệu (`AGENT_ISLAND_HOME`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `--user-data-dir` tạm). Thoát êm (CDP `Browser.close` hoặc menu khay). Không kill tiến trình theo tên; không đụng bản đã cài hay dữ liệu thật của tôi.
5. Không thêm thư viện mới khi chưa hỏi. Không bật mặc định module đang tắt. Không làm yếu bảo mật/riêng tư để lấy tốc độ hay độ đẹp.
6. **Không báo "xong/đạt" nếu chưa chạy lệnh và thấy kết quả.** Không tắt, bỏ qua hay nới ngưỡng test để cho xanh. Ảnh chuẩn chỉ được cập nhật sau khi đã mở xem từng ảnh khác biệt.
7. Giữ phong cách thiết kế và token sẵn có (`src/renderer/design/tokens.css`). Đây là nâng cấp, không phải thiết kế lại từ đầu.

## 3. Skill dùng theo giai đoạn (gọi bằng công cụ Skill, đúng lúc)

| Giai đoạn | Skill |
|---|---|
| Khởi động | `using-superpowers`, `context-efficiency`, `delegate-reading` |
| Lập kế hoạch | `writing-plans`, `planning-and-task-breakdown`, `using-git-worktrees` |
| Đánh giá UX/thị giác | `impeccable` (critique, audit, polish, harden, animate, adapt), `ui-ux-pro-max` (chuẩn UX, a11y, motion, desktop) |
| Sửa giao diện | `frontend-ui-engineering`, `impeccable` |
| Hiệu năng, giật lag | `performance-optimization` |
| Sửa lỗi | `systematic-debugging` rồi `test-driven-development` (test đỏ trước, sửa sau) |
| Chạy song song | `dispatching-parallel-agents`, `subagent-driven-development` |
| Lái app thật | `run`; harness CDP sẵn có trong `scripts/`; `anthropic-skills:computer-use` cho chuột/phím thật |
| Soát lại | `requesting-code-review`, `code-review`, `doubt-driven-development` |
| Kết thúc | `verification-before-completion`, `clean-commit`, `finishing-a-development-branch` |

Không dùng các skill cho landing page/marketing (`design-taste-frontend`, `high-end-visual-design`, `gpt-taste`, …): đây là tiện ích desktop nhỏ, ưu tiên gọn, rõ, nhanh. `impeccable` cần PRODUCT.md/DESIGN.md (repo chưa có): dựng từ README và `design-system.md`, ngắn gọn.

## 4. Giai đoạn A: Đo hiện trạng (chưa sửa gì)

1. Chạy và ghi lại kết quả thật: `npm run typecheck`, `npm run build`, `npm run test:win`, `npm run qa`, `npm run e2e`, `npm run layout:island`, `npm run layout:pages`, `npm run layout:probe`, `npm run visual`, `npm run perf`, `npm run soak`.
2. `npm run visual` từng hỏng trên main ("Hết giờ đợi: về trang chủ"). Kiểm lại; nếu còn hỏng thì **sửa đầu tiên**, vì không có nó thì không bắt được hồi quy hình ảnh.
3. Lập **bản kiểm kê** `NOTES/ux-qa/inventory.md`: mọi cửa sổ, màn hình, tab, nút, công tắc, ô nhập, menu, popover, hộp thoại, cử chỉ, phím tắt; mỗi dòng có trạng thái cần thử và kết quả. Sinh từ mã (registry, IPC, handler), không viết theo trí nhớ.

Phạm vi tối thiểu:
- **Island:** viên thuốc, bong bóng đôi, thông báo, peek, rê chuột nở chi tiết, bung, full, ghim, ẩn khi toàn màn hình, chip khẩn.
- **Dock/tab:** assistant, timer, notes, system, agents, clip, shelf, lyrics, inbox, liveact, today/calendar, controls/mirror, study, quick.
- **Khác:** Orb và bong bóng Orb, Live/giọng nói, thẻ xin quyền và hàng đợi quyền, lớp phủ Điều khiển máy, Launcher, Onboarding, toàn bộ trang Cài đặt và ô tìm kiếm, menu khay, giao diện điện thoại.

## 5. Giai đoạn B: Rà soát theo từng trục

Với **mỗi** mục trong bản kiểm kê:

**5.1 Chức năng.** Mỗi nút làm đúng việc nhãn nói; phản hồi thấy được ≤100 ms; việc lâu có trạng thái đang xử lý; lỗi có lời giải thích và cách thử lại; không nút chết, không tính năng hiện ra mà không dùng được; bấm đúp/bấm dồn không chạy hai lần; việc phá hủy có xác nhận hoặc hoàn tác.

**5.2 Trạng thái.** Trống, đang tải, một mục, rất nhiều mục (500+), chữ cực dài không khoảng trắng, emoji, tiếng Việt có dấu chồng, mất mạng, thiếu CLI, chưa cấp quyền, module lỗi, dữ liệu hỏng.

**5.3 Bố cục.** Ma trận: vi/en × tối/sáng × chữ 100/150/200% × DPR 1/1.25/1.5/2 (laptop của tôi chạy 125%) × kính bật/tắt. Cửa sổ island 560×500. Không tràn, cắt chữ, chồng đè, lệch hàng, khoảng đen/trống lạ, nút đổi chỗ khi rê chuột (đã từng gặp ở hàng phiên agent), thanh cuộn thừa. Thiếu tỷ lệ 1.25/1.5 trong harness thì bổ sung.

**5.4 Hành vi Dynamic Island.** Đổi hình liền một mạch (không nhảy, không nháy khung trống, nội dung không méo khi co giãn); ngắt giữa chừng và đảo chiều mượt; rê vào/ra liên tục và ở sát mép không rung; thông báo đến đúng lúc đang bung, đang gõ, đang kéo thả không cướp focus, không làm mất chữ đang nhập; nhiều sự kiện cùng lúc theo đúng ưu tiên của `core/arbiter.ts`; không bao giờ kẹt ở trạng thái bung; vùng xuyên chuột không chặn cú bấm xuống ứng dụng phía sau; Esc và phím tắt luôn có tác dụng.

**5.5 Cuộn.** Con lăn, touchpad, kéo, bàn phím; quán tính tự nhiên; cuộn lồng nhau không "lọt" ra ngoài; giữ vị trí khi dữ liệu mới đến; tự bám đáy trong chat nhưng ngừng khi tôi kéo lên; danh sách dài được ảo hóa; mờ mép đúng phía; mục đang focus luôn trong tầm nhìn.

**5.6 Chuyển động.** Thời lượng và easing thống nhất qua token; ưu tiên `transform`/`opacity`; rà các `transition` trên `width/height/top/left`; "giảm chuyển động" hoạt động ở mọi chỗ; hoạt ảnh dừng khi bị ẩn.

**5.7 Hiệu năng.** Đo, đừng đoán:
- Phản hồi bấm/gõ ≤100 ms.
- Khung hình p95 không vượt một nhịp của màn hình (16,7 ms ở 60 Hz, ~7 ms ở 145 Hz) khi mở/đóng/đổi tab/cuộn.
- Không long task >50 ms trong lúc tương tác.
- CPU khi rảnh và RAM không tệ hơn số đo giai đoạn A.
- Sau 500 lần mở/đóng và 30 phút chạy: không rò listener, timer, tiến trình PowerShell phụ, bộ nhớ.
- Soát: render lại thừa, đọc layout xen ghi trong một khung, `setInterval` chạy khi ẩn, IPC đồng bộ, việc nặng ở tiến trình chính.

**5.8 Truy cập và ngôn ngữ.** Dùng hết bằng bàn phím, thứ tự Tab hợp lý, viền focus rõ, không bẫy focus; tên/role cho trình đọc màn hình; tương phản ≥4.5:1; vùng bấm ≥32 px; forced-colors; gõ tiếng Việt bằng IME (Unikey/Telex) không mất chữ, Enter không gửi giữa lúc ghép; không chuỗi cứng, không thiếu khóa i18n, không trộn ngôn ngữ.

**5.9 Thân thiện.** Người mới hiểu trong vài giây việc gì đang xảy ra và phải bấm gì; nhãn ngắn, rõ; một việc một chỗ; ít bước; thông báo không làm phiền khi đang tập trung. Chạy `impeccable critique` cho từng vùng và ghi điểm trước/sau.

## 6. Giai đoạn C: Ghi lỗi, phân loại, sửa

- Ghi vào `NOTES/ux-qa/findings.md`: ID, vùng, mức, bước tái hiện, mong đợi/thực tế, bằng chứng (ảnh, số đo), nguyên nhân gốc, cách sửa, test chặn hồi quy.
- Mức: **P0** treo/mất dữ liệu/không dùng được; **P1** chức năng sai, vỡ bố cục, giật rõ; **P2** khó dùng, lệch, thiếu trạng thái; **P3** trau chuốt.
- Sửa theo thứ tự P0 → P3. Mỗi lỗi: tái hiện → tìm nguyên nhân gốc → viết test đỏ (khi test được) → sửa → test xanh → đo/chụp lại. Không chữa triệu chứng bằng `setTimeout`, `!important` hay `overflow:hidden` che lỗi.
- Commit nhỏ theo từng nhóm lỗi.
- Ý tưởng tính năng mới hoặc thay đổi lớn về luồng dùng: chỉ ghi vào `NOTES/ux-qa/proposals.md` kèm ảnh/mô tả, chờ tôi duyệt.

Chia agent song song theo vùng không trùng file: (1) island + chuyển động, (2) dock + các tab, (3) trợ lý + Orb + Live, (4) Cài đặt + Onboarding + Launcher, (5) hiệu năng tiến trình chính. File dùng chung (`App.tsx`, `island.css`, `settings.css`, `i18n.ts`, …, xem `OWNERSHIP.md`) chỉ một người tích hợp được sửa. Chỉ một app chạy thử dùng chuột thật tại một thời điểm.

## 7. Giai đoạn D: Kiểm thử chuyên sâu

1. Bổ sung test cho mọi lỗi đã sửa; thêm E2E cho các luồng chính chưa có.
2. Stress: bơm sự kiện dồn dập (`npm run simulate` và mở rộng), bung/thu liên tục, đổi tab khi đang chuyển động, rút/cắm màn hình, đổi DPI, ngủ/thức, toàn màn hình, khóa máy.
3. Chạy `npm run test:loss`, `npm run test:fuzz`, `npm run soak`.
4. Thử bằng **chuột và phím thật** trên bản build: hit-test, rê chuột, kéo thả, xuyên chuột (CDP không bắt được các lỗi này).
5. Nhờ một agent bối cảnh mới soát diff và cố phá kết quả.

## 8. Tiêu chí hoàn thành (phải đạt hết)

- [ ] 100% dòng trong `inventory.md` có kết quả; dòng không thử được ghi rõ lý do.
- [ ] 0 lỗi P0, P1, P2 còn mở; P3 còn lại được liệt kê.
- [ ] `typecheck`, `test:win`, `qa`, `e2e`, `visual` xanh; `layout:island|pages|probe` 0 lỗi.
- [ ] Số đo hiệu năng trước/sau đạt ngưỡng 5.7.
- [ ] **Hai vòng rà liên tiếp** không phát hiện thêm P0–P2. Chưa đạt thì quay lại mục 5.
- [ ] Build được bộ cài bằng `npm run dist`. Không cài đè máy tôi trước khi sao lưu dữ liệu.

## 9. Khi nào phải hỏi tôi

Thêm thư viện; xóa tính năng; đổi định dạng dữ liệu; thay đổi lớn về thiết kế/luồng; push, mở PR, merge; bất cứ thao tác nào đụng dữ liệu thật hoặc cần tôi đăng nhập/cấp quyền. Việc không bị chặn thì cứ làm tiếp.

## 10. Báo cáo cuối

`NOTES/ux-qa/report.md`, gồm: đã sửa gì (theo mức), ảnh trước/sau, bảng số đo, lệnh đã chạy và kết quả, **những gì CHƯA kiểm được** (giọng nói thật, IME thật, nhiều màn hình, điện thoại, tài khoản ngoài…) kèm danh sách bước ngắn để tôi tự thử. Không tuyên bố "không còn bug"; nói đúng phạm vi đã kiểm.
