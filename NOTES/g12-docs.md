# g12-docs — Tài liệu người dùng và trang Khắc phục sự cố (Gói 12)

Nhánh `feat/g12-docs`. Vùng: `README*.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `docs/**` (chỉ thêm), `src/renderer/trouble/**`, `src/core/trouble-*.ts`, `src/main/features/trouble.ts`, `tests/trouble/**`, `tests/docs/**`.

## Đã làm

### Tài liệu

| Tệp | Nội dung |
|---|---|
| `README.md` (vi) | Viết lại cho người dùng cuối: ảnh chuẩn (viên thuốc, bung ra, xin quyền), yêu cầu, cài đặt, kết nối Claude/Codex, cập nhật, gỡ cài đặt, dùng nhanh, hỏi nhanh, riêng tư một phút, bảo mật, bảng tài liệu. Còn khối chú thích SignPath và chữ "chưa ký số" mà `tests/supply/docs.test.ts` đòi. |
| `README.en.md` | Bản tiếng Anh cùng cấu trúc, dùng ảnh chuẩn `visual-baseline/en`. |
| `docs/user-guide.md` | Chuyển từ README cũ: kết nối agent (hook Claude/Codex), chọn provider/model, dùng island, không bỏ lỡ tin, cửa sổ Cài đặt (viết lại theo cây trang hiện tại), dữ liệu trên máy, bảng kết nối mạng. |
| `docs/features.md` | Bảng trạng thái ✅/⚠️ (thêm một dòng cho trang Khắc phục sự cố), so với Quiera Island, hạn chế đã biết. |
| `docs/development.md` | Chuyển từ README cũ: yêu cầu, chạy từ mã nguồn, trạng thái phiên, trọng tài, nguồn dữ liệu agent, phát hành, thư viện. |
| `docs/troubleshooting.md`, `docs/troubleshooting.en.md` | Cùng nội dung với trang trong app; bảng mã phát hiện **sinh từ chính chuỗi i18n của app** (có test chống lệch). |
| `docs/img/troubleshooting-{vi,en}.png` | Ảnh chụp thật trang sau khi bấm "Kiểm tra tất cả". |
| `CHANGELOG.md` | Keep a Changelog, tiếng Việt, từ M0 đến Gói UX và Gói 12, lấy từ `NOTES/report-*.md`, `electron-45.md` và lịch sử PR. Chưa có bản phát hành nào nên mọi thứ nằm dưới `[Chưa phát hành]`. |
| `CONTRIBUTING.md` | Thêm quy ước nhánh `feat/<slug>`, vùng sở hữu, quy tắc tài liệu đi cùng mã, trỏ bảng mạng sang `docs/user-guide.md`. |
| `SECURITY.md` | Đã đủ (kênh báo riêng, thời hạn, phạm vi, ghi công): **không sửa**. Hai chỗ `<địa-chỉ-email-bảo-mật>` và việc bật Private Vulnerability Reporting là việc của chủ dự án. |

**Lệch kế hoạch:** kế hoạch ghi `README.vi.md`; tôi giữ `README.md` là bản tiếng Việt (GitHub hiển thị mặc định, và `tests/supply/docs.test.ts` đọc `README.md`) và thêm `README.en.md`.

### Trang Cài đặt › Nâng cao › Khắc phục sự cố

Năm thẻ, mỗi thẻ một nút **Kiểm tra tự động** gọi `window.island.trouble.invoke("run", id)`; main thu **sự kiện thật** của máy, hàm thuần `src/core/trouble-eval.ts` biến thành danh sách phát hiện (mức ok/info/warn/bad, kèm cách sửa và nút). Có thêm **Kiểm tra tất cả** (tuần tự), **Kiểm tra sau 5 giây** (mục toàn màn hình) và nút sửa thật **Đưa island về đúng màn hình**. Không có nút nào không chạy được: những việc app không kiểm nổi (đăng nhập trợ lý, JSON hook hỏng, SmartScreen) được ghi là "Chưa có nút kiểm tra tự động" trong `docs/troubleshooting.md`.

| Mục | Sự kiện thật thu được | Nút / sửa |
|---|---|---|
| Thông báo không hiện | gửi MỘT thông báo thử rồi kiểm nó có trong danh sách; module; `SHQueryUserNotificationState` (Focus Assist, toàn màn hình); quyền đọc thông báo Windows; DND thủ công/module/tập trung; nguồn Hộp thư lỗi; chế độ riêng tư | mở trang Windows (`ms-settings:`), mở trang Tính năng/Thông báo/Hộp thư |
| Hook không hoạt động | `adapters.status()` từng agent; `node --version`; TCP tới `127.0.0.1:<cổng>`; kích thước `spool.ndjson`; lần cuối nhận sự kiện | mở trang Agent / Nâng cao / Sức khỏe |
| Island sai màn hình | danh sách màn hình Windows, màn hình đã chọn, vị trí cửa sổ island | **Đưa island về đúng màn hình** (`boundPlacement().refresh()`) |
| Trùng phím tắt | các phím tắt đang bật, trùng nhau, `globalShortcut.isRegistered` | mở trang Phím tắt |
| Game / toàn màn hình | một mẫu probe tiền cảnh (cùng PowerShell probe dùng chung), `fullscreenWatch.isFullscreen()`, công tắc "Nhường chỗ", ngoại lệ, Island thông minh | mở trang Peeks; **Kiểm tra sau 5 giây** |

Quyền riêng tư: không gửi gì ra mạng, tên ứng dụng phía trước không được ghi lại, kiểm tra không đổi cài đặt.

## Chạy thật (app cô lập: `AGENT_ISLAND_HOME` + `--user-data-dir` + `CLAUDE_CONFIG_DIR` + `CODEX_HOME` tạm, CDP riêng, thoát bằng `Browser.close`)

Máy chạy: Windows 11, một màn hình 1536×864 ở 125%. Các kịch bản lái bằng CDP qua `scripts/e2e/lib/*` (tệp kịch bản nằm ngoài kho).

| Kịch bản | Kết quả | Chi tiết |
|---|---|---|
| A. Bấm **Kiểm tra tất cả** trên giao diện thật (vi, en) | ✅ | cả 5 thẻ chạy xong trong khoảng 0,9 giây; banner tóm tắt đúng số vấn đề; 0 lỗi JS; thoát sạch |
| B. Kịch bản nhiều tình huống thật (vi **18/18**, en **18/18**) | ✅ | `hookMissing` → cài hook thật vào `CLAUDE_CONFIG_DIR` tạm bằng `adapters:install` → `hookOk`; `serverOk` qua TCP thật; không có `nodeMissing` khi PATH có Node; sự kiện hook thật tới `/event` (HTTP 200) → `lastEvent`; ghi tệp spool vào thư mục dữ liệu tạm → `spool`; hai phím cùng tổ hợp → `duplicate` + nút Mở trang Phím tắt; kéo island lệch rồi `trouble:fix replace-island` → island về đúng vị trí (436,0) và `{ok:true}`; đặt màn hình không tồn tại → `chosenMissing`; Edge `--kiosk` (tiến trình của mình, kết thúc bằng `taskkill /PID`) → `yielding`; tắt Edge → `noFullscreenNow` |
| C. Mục toàn màn hình qua giao diện: kiểm tức thì → `selfForeground`; **Kiểm tra sau 5 giây** + Edge kiosk → `yielding` | ✅ vi, ✅ en (lần cuối) | xem "Giới hạn" về độ nhạy với tiền cảnh |
| D. Bố cục (`npm run layout:pages`, trang 21) | ✅ | vi/en × sáng/tối × chữ 100/150/200%: 12 trạng thái, 0 lỗi, 0 cảnh báo; đã xem ảnh vi tối 100% và en sáng 200% |

Kết quả thật đáng chú ý khi chạy ở máy này: phím tắt mặc định bị báo `taken` vì **một bản Agent Island khác đang chạy cùng máy** (của agent khác) đang giữ chúng: phát hiện đúng, nhưng kết quả mục Phím tắt trên máy dev thay đổi theo những bản đang mở. Ảnh trong `docs/img/` có ghi chú này.

### Lỗi thật tìm được khi chạy thật và đã sửa

- `formatTime(NaN)` ném `RangeError` (test bắt) → chặn bằng `Number.isFinite`.
- Trạng thái nguồn hộp thư là `"needs-auth"`, không phải `needs_auth`.
- Quá nhiều dòng "agent không có trên PATH" → gộp thành một dòng; chữ mô tả rõ là "bỏ qua".
- Tiêu đề trang hiện đôi (khung Cài đặt đã vẽ tên trang) → tiêu đề của trang chỉ còn cho trình đọc màn hình.
- Chạy mục toàn màn hình ngay trong cửa sổ Cài đặt thì tiền cảnh **chính là Agent Island** nên kết quả "không có gì chặn" là sai lệch → thêm mã `selfForeground` và nút **Kiểm tra sau 5 giây** (đếm ngược để bạn chuyển sang game/video rồi mới dò).
- Câu tiếng Anh số ít/số nhiều ("1 shortcuts", "1 sessions") → viết lại không phụ thuộc số nhiều.
- Test kiểm liên kết bắt được 1 liên kết hỏng thật khi chuyển nội dung README sang `docs/` (`docs/releases/SIGNING.md`).

## Kiểm thử

| Lệnh | Kết quả |
|---|---|
| `npx vitest run tests/trouble` | 4 tệp, **101 test đạt** (eval, facts, ui, feature với máy chủ TCP thật) |
| `npx vitest run tests/docs` | 2 tệp, **36 test đạt** (kiểm liên kết tương đối + neo của 10 tài liệu; tài liệu khắc phục sự cố khớp từng mã/câu chữ với app, vi và en; README không lẫn lệnh phát triển) |
| `npm run typecheck` | sạch |
| `tests/design-gates tests/a11y tests/rails tests/integrate` (chạy một lần, vì có thay đổi đăng ký/CSS) | 23 tệp, 293 test đạt; đường cơ sở không tăng |
| `tests/supply/docs.test.ts tests/qa/ci/qa-docs.test.ts` | 27 test đạt |
| `node scripts/secret-scan.mjs` | "Không có phát hiện chưa được cho phép." |

Không chạy toàn bộ vitest theo luật chung.

## Giới hạn (⚠️)

- **Focus Assist bật thật, quyền thông báo Windows bị từ chối thật, game Direct3D độc quyền (qns 3/4):** không bật/tắt được mà không đụng registry HKCU hoặc cài game; các nhánh này được kiểm bằng test đơn vị với sự kiện giả (`tests/trouble/eval.test.ts`, `feature.test.ts`). Trên máy dev chỉ quan sát trạng thái hiện có (`winAccepts`, `qns 5`).
- **Mục toàn màn hình phụ thuộc tiền cảnh:** Windows có thể không cho cửa sổ do harness mở lấy foreground. Kịch bản C ở en từng thất bại 3 lần liên tiếp (tiền cảnh là `explorer`, kết quả báo đúng như vậy) rồi đạt ở lần sau; vi đạt 3/3 sau khi sửa. Đây là độ nhạy của môi trường chạy, không phải lỗi hiển thị.
- **Island kéo ra "ngoài mọi màn hình"** không dựng được bằng `window.moveTo` (bị kẹp lại trong màn hình), nên mã `offscreen` chỉ có test đơn vị; nút sửa được thử bằng cách kéo lệch rồi `replace-island`.
- **Thời gian island hiện lại sau khi thoát toàn màn hình:** trong lần chạy B, `yielding` còn báo sau 2,5 giây và hết ở khoảng 5 giây (mỗi lần hỏi cách nhau 1 giây). README cũ ghi "0,5 giây" từ E2E khác; chưa đối chiếu (ngoài vùng của tôi).
- Tài liệu chuyên sâu (user-guide, features, development, CHANGELOG, CONTRIBUTING) chỉ có tiếng Việt; README và Khắc phục sự cố có cả tiếng Anh.
- Ảnh `docs/visual-baseline/*` được dùng trong README là ảnh chuẩn hồi quy, dựng từ dữ liệu mẫu (README có ghi chú).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Mỗi mục là một dòng trong tệp chung; đã sửa trong nhánh này, người tích hợp chỉ cần giữ khi gộp:

1. `src/main/features/index.ts`: import `troubleF` + `{ id: "trouble", prefixes: ["trouble:"], register: troubleF.register }`.
2. `src/main/preload.ts`: thêm `"trouble"` vào `NAMESPACES`. `src/renderer/global.d.ts`: thêm `"trouble"` vào `IslandNsName`.
3. `src/renderer/i18n.ts`: `import { dict as trouble } …` và `trouble` trong `NAMESPACES`.
4. `src/renderer/settings-model.ts`: `GROUP_OF_PAGE.trouble = "advanced"`, `PAGE_ORDER` (sau `health`), `PAGE_KEYWORDS.trouble`.
5. `src/renderer/settings-tabs/index.ts`: import `tab as trouble` và thêm vào `SETTINGS_TABS` (sau `health`). Tệp `settings-tabs/trouble.tsx` là của gói này.
6. `tests/rails/i18n.test.ts`: thêm `"trouble"` vào `REQUIRED_NS` và đổi số namespace 19 → 20. **Tệp này nominal thuộc g12-onb**: nếu g12-onb cũng đổi, hai bên sẽ xung đột và cần cộng dồn (mỗi bên +1).
7. Số trang Cài đặt tăng 22 → 23 (Khắc phục sự cố là trang 21): ảnh chuẩn `docs/visual-baseline/*/settings-NN` đánh số theo vị trí nên **các ảnh sau trang 20 sẽ lệch số**; cần chạy `npm run visual:update` một lần sau khi gộp tất cả gói và xem lại bằng mắt (tôi **không** cập nhật ảnh chuẩn trong nhánh này).
8. `README.md` là tệp chung theo `OWNERSHIP.md` nhưng kế hoạch giao cho g12-docs viết lại: nếu gói khác (đóng gói/cài đặt) đổi số liệu bộ cài, tên tệp cài hay quy trình cập nhật, cập nhật mục Cài đặt/Cập nhật/Gỡ cài đặt trong `README.md` và `README.en.md`.
9. Khi bản phát hành đầu tiên được đăng: gỡ câu "chưa có bản phát hành nào" ở hai README (có test `tests/docs/troubleshooting-doc.test.ts` ghi nhận câu này: sửa test cùng lúc), chuyển mục `[Chưa phát hành]` của `CHANGELOG.md` thành phiên bản.
10. Phát hiện ngoài vùng (chưa sửa):
    - `src/renderer/profiles/settings/other-hotkeys.ts` đọc `feat("input").focusHotkey`, còn main dùng `features.ui.focusHotkey`: kiểm lại phím "Tập trung vào island" có được liệt kê đúng ở trang Phím tắt không.
    - Hook Claude chỉ được coi là đã cài nếu đường dẫn lệnh hook chứa chuỗi `agent-island` (MARK): đặt `AGENT_ISLAND_HOME` vào thư mục không chứa chuỗi đó thì `adapters:status` báo chưa cài dù đã cài (chỉ ảnh hưởng chạy cô lập/kiểm thử; kịch bản của tôi dùng tiền tố `ai-e2e-agent-island-`).
    - `SECURITY.md` còn hai chỗ chủ dự án phải điền (địa chỉ email bảo mật, bật Private Vulnerability Reporting).
11. `docs/img/troubleshooting-*.png` (khoảng 290 KB mỗi ảnh) là ảnh thật; nếu muốn ảnh nhẹ hơn thì chụp lại ở thư mục khác máy.

## Dọn dẹp

Thư mục tạm do kịch bản của tôi tạo (`ai-e2e-agent-island-*`, `ai-edge-*`, `ai-fakebin-*`) đã xóa; harness tự xóa dữ liệu cô lập khi thoát. Không dùng `taskkill` theo tên; các tiến trình Edge/Electron tôi mở được dừng theo PID hoặc `Browser.close`. Không chạm bản Agent Island đã cài, `~/.claude`, `~/.codex`, `~/.agent-island` thật, hay registry.
