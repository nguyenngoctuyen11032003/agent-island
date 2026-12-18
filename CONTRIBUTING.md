# Đóng góp cho Agent Island

Cảm ơn bạn đã muốn giúp. Tài liệu này ngắn gọn: các quy tắc bắt buộc, cách chạy kiểm thử, và những gì CI kiểm tự động.
Giấy phép dự án là GPL-3.0-or-later; không telemetry, không phụ thuộc trả phí (xem [README](README.md), mục Riêng tư). Muốn chạy từ mã nguồn: [`docs/development.md`](docs/development.md).

## Quy tắc bắt buộc

1. **Sửa lỗi thì thêm test tái hiện lỗi TRƯỚC.** Viết test mô tả đúng lỗi, chạy và thấy nó **đỏ** trên mã cũ, rồi mới sửa cho nó **xanh**.
   Ghi tên test trong mô tả PR. Một bản sửa không có test tái hiện sẽ quay lại.
2. **PR sửa `src/core/**` phải kèm test.** `src/core` là lõi thuần (không import `electron`; đường dẫn, fs, đồng hồ, `fetch` được truyền vào),
   nên test được và phải được test. CI đỏ nếu PR sửa `src/core` mà không thêm/sửa tệp nào dưới `tests/` (xóa test không tính).
3. **Mỗi module `src/core/*.ts` có ít nhất một test nhập (import) nó.** Danh sách module còn thiếu test được chốt ở
   `scripts/core-test-baseline.json` và **chỉ được giảm**: module mới chưa test thì CI đỏ, hãy viết test thay vì thêm vào bảng.
   Khi bạn thêm test cho một module trong bảng, rút nó khỏi bảng bằng `node scripts/core-test-gate.mjs --write-baseline`
   (lệnh này từ chối thêm module mới vào bảng).
4. **Không đưa bí mật vào repo, log, báo cáo hay test.** Test cần chuỗi giống khóa/token thì **sinh lúc chạy** (ghép từ mảnh, có hạt giống),
   đừng gõ nguyên chuỗi giống khóa thật vào mã nguồn. `npm run scan:secrets` quét mọi tệp được git theo dõi; giá trị giả có chủ đích
   phải nằm trong `scripts/secret-scan-allowlist.json` kèm lý do (≥ 10 ký tự), hoặc có chú thích `secret-scan:allow <lý do>` ngay tại dòng.
   Khóa đã lỡ đẩy lên git coi như đã lộ: **thu hồi/xoay khóa**, đừng chỉ xóa khỏi tệp.
5. **Test phải xác định được.** Ngẫu nhiên thì có hạt giống cố định trong CI (`QA_SEED`; xem `tests/qa/_pbt/index.ts`), thời gian dùng đồng hồ giả,
   tránh `setTimeout` thật; nếu buộc phải chạm thời gian thật thì để biên rộng.
6. **Không thêm phụ thuộc npm** nếu chưa được duyệt (nêu giấy phép + lý do trong PR). Không đổi giấy phép. Không thêm kết nối mạng ra ngoài mà không ghi vào bảng kết nối mạng ở [`docs/user-guide.md`](docs/user-guide.md#riêng-tư-và-kết-nối-mạng) (và `docs/privacy.md`).
7. **Chỉ sửa tệp trong vùng của mình** nếu bạn là một agent trong `OWNERSHIP.md`; tệp chung do người tích hợp sửa.
8. **Tài liệu đi cùng mã.** Đổi tính năng người dùng thấy thì cập nhật tài liệu tương ứng ([`docs/user-guide.md`](docs/user-guide.md), [`docs/features.md`](docs/features.md), [`CHANGELOG.md`](CHANGELOG.md)). Mục trạng thái chỉ đánh ✅ khi đã chạy thật. Liên kết tương đối trong tài liệu phải trỏ tới tệp có thật (test `tests/docs/` kiểm). Thêm một mục kiểm hay một mã phát hiện cho trang Khắc phục sự cố thì phải thêm vào [`docs/troubleshooting.md`](docs/troubleshooting.md) và bản tiếng Anh.

Miễn trừ quy tắc 2 chỉ khi PR thật sự không đổi hành vi (sửa chú thích, đổi tên biến cục bộ): thêm vào mô tả PR một dòng
`Miễn test core: <lý do ≥ 10 ký tự>`. Cổng in lý do ra log; người duyệt PR có thể bác bỏ.

## Chạy kiểm thử

Cần Node 22 hoặc 24 và `npm ci`. Từ Electron 42, gói `electron` không tải binary khi cài: chạy thêm `node node_modules/electron/install.js` nếu bạn cần chạy app/E2E.

| Mục đích | Lệnh |
| --- | --- |
| Test đơn vị/tích hợp (Vitest) | `npm run test:win` |
| Một phần của bộ test | `npm run test:win -- tests/qa/ci` hoặc `npm run test:win -- tests/inbox --testTimeout=120000` |
| Kiểm kiểu | `npm run typecheck` |
| Cổng nhanh trước khi mở PR (typecheck, test, cổng core, quét bí mật) | `npm run qa` |
| Báo cáo module lõi chưa có test | `npm run gate:core` |
| Gate PR sửa core phải kèm test (so với nhánh gốc) | `node scripts/core-test-gate.mjs --diff origin/main` |
| Quét bí mật | `npm run scan:secrets` (chỉ PR: `node scripts/secret-scan.mjs --diff origin/main`) |
| End-to-end cô lập (Electron thật, qua CDP) | `npm run e2e` (cần `npm run build` trước; dùng thư mục dữ liệu tạm, không đụng dữ liệu thật) |
| Hồi quy hình ảnh | `npm run visual` (cập nhật ảnh chuẩn: `npm run visual:update`, rồi xem lại bằng mắt) |
| Hiệu năng so với baseline / soak | `npm run perf:check` / `npm run soak -- --help` |

**Vì sao `test:win`:** trên Windows, chạy Vitest từ đường dẫn có chữ ổ đĩa thường (`d:\…`) làm cùng một tệp có hai khóa module (`d:/x` và `D:/x`), dẫn tới lỗi
lạ ("No test suite found", mock không bắt trúng). `npm run test:win` (`scripts/test-win.mjs`) luôn chạy với chữ ổ đĩa viết hoa, truyền nguyên tham số cho vitest,
giữ mã thoát của vitest, và chạy bình thường trên Linux/macOS. Dùng nó thay cho `npx vitest` trong mọi trường hợp.

Chạy tay với hạt giống khác: `QA_SEED=123 npm run test:win -- tests/qa`; tăng số ca thuộc tính: `QA_RUNS=2000`. Test thuộc tính in
`QA_SEED` và ví dụ phản chứng đã co nhỏ khi thất bại, đủ để chạy lại.

## CI kiểm gì (`.github/workflows/ci.yml`)

- **quality** (Windows, Node 22 và 24): `typecheck`, `test:win`, `build`, và với PR từ nhánh `feat/*`: kiểm vùng sở hữu (`OWNERSHIP.md`).
- **gates** (Linux): `gate:core` (+ `--diff` trên PR) và `scan:secrets`.
- **supply**: `npm audit` (≥ high), giấy phép phụ thuộc, SBOM CycloneDX.
- **ci-ok**: gom ba job trên thành một check; đặt check này là **bắt buộc** ở Settings › Branches.

E2E và perf chưa là cổng CI (lý do trong `.github/workflows/ci.yml` và `NOTES/qa-ci.md`): chạy ở máy của bạn trước khi sửa phần giao diện/hiệu năng.

## Kiểm thử trên máy thật

Một số thứ test tự động không thay được (nhiều màn hình khác DPI, ngủ/dậy, trò chơi toàn màn hình, tài khoản thật…). Chúng nằm ở
[`docs/qa-matrix.md`](docs/qa-matrix.md) (kết quả, ✅/⚠️/❌ kèm bằng chứng) và [`docs/qa-manual.md`](docs/qa-manual.md) (các bước thử tay đánh số, có ô dán kết quả).
Nếu PR của bạn cần thử trên máy thật mà bạn không có máy, ghi rõ trong PR và giữ ⚠️ trong ma trận: **đừng đánh ✅ khi chưa chạy thật.**

## Nhánh, commit và PR

- **Nhánh:** `feat/<slug>` cho tính năng, `fix/<slug>` cho sửa lỗi, `docs/<slug>`, `chore/<slug>`, `test/<slug>` cho phần còn lại; `<slug>` ngắn, chữ thường, nối bằng dấu gạch (ví dụ `feat/g12-docs`). Tách nhánh từ `main`, không đẩy thẳng lên `main`. CI kiểm vùng sở hữu (`OWNERSHIP.md`) cho nhánh `feat/*`.
- **Vùng sở hữu:** [`OWNERSHIP.md`](OWNERSHIP.md) liệt kê ai giữ tệp nào. Tệp chung (đăng ký IPC, danh sách trang Cài đặt, `README.md`…) chỉ sửa một dòng cho việc đăng ký và nêu rõ trong mô tả PR.
- **Trước khi mở PR:** chạy `npm run qa` (typecheck, test, cổng core, quét bí mật). Sửa phần giao diện thì chạy thêm `npm run visual` và, với trang Cài đặt, `npm run layout:pages`.

- Commit nhỏ, viết bằng tiếng Việt, có tiền tố rõ nghĩa: `feat(...)`, `fix(...)`, `test(...)`, `docs(...)`, `chore(...)`.
- Mô tả PR theo mẫu `.github/pull_request_template.md` (đã có các ô kiểm bên trên).
- Báo lỗ hổng bảo mật theo `SECURITY.md`, **không** mở issue công khai.
