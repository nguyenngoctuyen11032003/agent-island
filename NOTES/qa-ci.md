# M11 / qa-ci: cổng chất lượng CI, quét bí mật, ma trận kiểm tay

Vùng: Prompt 15.3 + 15.5 + 15.6. Nhánh `feat/qa-ci` (worktree riêng). Chạy 2026-12-18 trên Windows 11 Pro for Workstations `10.0.26300`, Node 24.19.0, Electron 45.7.0 (cài sẵn, không chạy app ở vùng này).

## Đã làm

| Hạng mục | Tệp |
| --- | --- |
| Chạy Vitest với chữ ổ đĩa viết hoa | `scripts/test-win.mjs` |
| Cổng "mỗi module lõi có test" + bảng chốt + `--diff` | `scripts/core-test-gate.mjs`, `scripts/core-test-baseline.json` |
| Quét bí mật tự viết + danh sách cho phép | `scripts/secret-scan.mjs`, `scripts/secret-scan-allowlist.json` |
| Test cho cả ba + workflow + tài liệu | `tests/qa/ci/*.test.ts`, `tests/qa/ci/helpers.ts` |
| CI | `.github/workflows/ci.yml` (job `quality` dùng `test:win`; job mới `gates`, `ci-ok`) |
| Quy trình | `.github/pull_request_template.md`, `CONTRIBUTING.md` |
| Ma trận + bài thử tay | `docs/qa-matrix.md` (66 hàng máy thật + 6 cổng tự động; 15 ✅ gồm 4 cổng tự động, 55 ⚠️, 2 ❌), `docs/qa-manual.md` (40 bài A1–G7, mỗi bài có ô dán kết quả) |
| Cập nhật test cũ | `tests/supply/workflows.test.ts`: job `quality` nay đòi `npm run test:win` (không còn `npm test`) |

### `scripts/test-win.mjs`
`node scripts/test-win.mjs [tham số vitest]` (= `npm run test:win -- …`). Đặt cwd về gốc repo với chữ ổ đĩa viết hoa (`D:\…`), gọi `node node_modules/vitest/vitest.mjs`, tự thêm `run` khi không có lệnh con (không bao giờ vào chế độ watch trong CI), giữ nguyên thứ tự/nội dung tham số, mã thoát của vitest được truyền ra (tín hiệu → 1, không khởi động được → 2). `--print-plan` in cwd + lệnh rồi thoát 0. Trên Linux/macOS không đổi gì. Chính script này đã chạy toàn bộ các lượt test của vùng.

### `scripts/core-test-gate.mjs`
- Mặc định: in báo cáo + kiểm bảng chốt, thoát 1 nếu **module mới chưa test**. Chỉ tính tham chiếu thật: `import/export … from`, `import "x"`, `import()`, `require()`, `vi.mock/doMock/importActual/importMock/unmock`; **bỏ** `import type`, chú thích và chuỗi thường. Module chỉ có kiểu (không export chạy thật) được miễn.
- Bảng chốt `scripts/core-test-baseline.json` chỉ được giảm: module trong bảng nay đã có test hoặc đã bị xóa cũng làm cổng đỏ nhẹ ("bảng cũ") để bậc thang không lùi được; `--write-baseline` rút gọn và **từ chối thêm** (`--write-baseline --init` chỉ để tạo lần đầu).
- `--diff <base>`: PR sửa `src/core/**` (thêm/sửa, không tính xóa) mà không thêm/sửa tệp nào dưới `tests/` thì đỏ. Miễn trừ hiếm: dòng `Miễn test core: <lý do ≥ 10 ký tự>` trong mô tả PR qua biến `CORE_GATE_WAIVER`; lý do được in ra log.
- `--json`, ghi tóm tắt vào `GITHUB_STEP_SUMMARY`. Thoát 0 đạt · 1 vi phạm · 2 sai tham số/không chạy được git.

### `scripts/secret-scan.mjs`
- Quét mọi tệp `git ls-files` (hoặc `--diff <base>`: chỉ tệp thêm/sửa); 23 mẫu (PEM, AWS, token GitHub/GitLab/Slack/npm/Hugging Face/Stripe/SendGrid/Telegram/DigitalOcean/Azure, khóa Anthropic/kiểu `sk-`/Google/OAuth Google, JWT, URL có mật khẩu, header Authorization, gán `api_key/secret/token/password = chuỗi entropy cao`) + 3 luật tên tệp (`.env`, `*.key/*.pfx/…`, khóa SSH). `--list-rules` liệt kê.
- **Không bao giờ in giá trị**: chỉ `tệp:dòng`, mã luật, nhãn và dấu vân (8 hex đầu SHA-256 của giá trị). Có thuộc tính kiểm (400 ca ngẫu nhiên) rằng không đoạn 8 ký tự nào của giá trị lọt vào báo cáo/JSON.
- Giảm dương tính giả: PEM chỉ báo khi có THÂN khóa theo sau (tiêu đề trơ trọi trong tài liệu/biểu thức chính quy thì không); giá trị "giả hiển nhiên" (có `EXAMPLE`, `abcdefg…`, `123456789`, một ký tự lặp ≥ 10 lần) bị bỏ qua; luật chung chung bỏ giữ chỗ/entropy thấp.
- Cho phép: `scripts/secret-scan-allowlist.json` (mỗi mục BẮT BUỘC `reason` ≥ 10 ký tự, `path` glob, và `rule` hoặc `fingerprint`; sai cấu trúc → thoát 2) hoặc ghi chú `// secret-scan:allow <lý do>` ngay tại dòng/dòng trên. Mục allowlist không còn khớp gì được cảnh báo.
- GitHub Actions: in thêm `::error file=…,line=…::` (không có giá trị). Thoát 0 sạch · 1 có phát hiện · 2 lỗi cấu hình/git.

## Đã chạy thật

| | KQ | Số liệu |
| --- | --- | --- |
| `npm run typecheck` | ✅ | thoát 0, ~31 s |
| `node scripts/test-win.mjs tests/qa tests/supply` | ✅ | 12 tệp, **195 đạt / 1 bỏ qua** (bỏ qua có sẵn ở `tests/supply/fuses.test.ts`); riêng `tests/qa/ci`: **113 test** (test-win 16, core-test-gate 27, secret-scan 46, ci-workflow 10, qa-docs 14). Hạt giống cố định `1503` (đổi bằng `QA_SEED`). |
| Lặp với hạt giống khác, nhiều ca hơn | ✅ | `QA_SEED=1/77/424242/9` + `QA_RUNS=1500` trên secret-scan + core-test-gate: 73/73 đạt mỗi lần |
| `node scripts/core-test-gate.mjs` trên repo | ✅ | 151 module: 139 có test, 1 chỉ kiểu (`chat-types`), **11 chưa test** (bảng chốt: `inbox-types`, `la-text`, `lai-dl-tracker`, `lai-jira-work`, `path`, `provider-types`, `quick-types`, `rmd-types`, `roster-timing`, `task-remote`, `task-source`; 5 trong số đó chỉ có `import type` nên không tính). 0,9 s. |
| `node scripts/core-test-gate.mjs --diff main` | ✅ | "PR không sửa src/core", thoát 0 |
| `node scripts/secret-scan.mjs` trên repo | ✅ | 2024 tệp được theo dõi (119 nhị phân bỏ qua), **0 phát hiện chưa được cho phép**, 74 giá trị giả được cho phép (13 tệp, 30 mục allowlist), ~6 s |
| YAML `ci.yml` | ✅ | parse đúng 4 job (`quality`, `gates`, `supply`, `ci-ok`); logic `ci-ok` chạy thử với `NEEDS` giả: tất cả `success` → 0, có `failure/skipped` → 1 |
| CI trên runner GitHub thật | ⚠️ | **chưa**: chỉ chạy được khi mở PR. Đã kiểm bằng test văn bản + chạy từng lệnh cục bộ |
| Chạy script trên Linux/macOS thật | ⚠️ | chưa có máy; mã chỉ dùng `node:*`, `git`, đường dẫn qua `path`/chuyển `\`→`/`, nhánh `platform` có test; job `gates` của CI sẽ chạy trên `ubuntu-latest` lần đầu khi mở PR |

### Chạy thật trên repo: các phát hiện của quét bí mật và cách xử lý
Lần quét đầu: **142 phát hiện**, không có khóa thật. Phân loại bằng bản che (6 ký tự đầu … 2 cuối, độ dài) rồi xem ngữ cảnh từng dòng:
1. **19 dương tính giả của luật PEM** (chỉ là chuỗi tiêu đề `-----BEGIN … PRIVATE KEY-----` trong tài liệu, biểu thức chính quy, test kiểm `redact`) → sửa luật: chỉ báo khi có thân khóa.
2. **49 chuỗi mẫu hiển nhiên** (`AKIA…EXAMPLE`, `ghp_abcdef…789`, `sk-abcdefg…`) → bỏ qua tự động bằng `obviousFake`.
3. **74 giá trị giả có chủ đích** còn lại (đều là dữ liệu cho test lớp che bí mật/bộ điều hợp: ví dụ công khai của nhà cung cấp như khóa thử Stripe, token ví dụ GitHub, JWT ví dụ `sub=1234567890`, khóa PEM mẫu cắt cụt; hoặc dựng tay kiểu `Ab1Cd2…`, `S3cr3tPass`) → allowlist, theo **dấu vân từng giá trị** cho tệp test thường (một khóa thật lọt vào cùng tệp vẫn bị bắt), theo **path+luật** chỉ cho hai tệp toàn dữ liệu giả: `tests/redact/corpus/positive.json` (43 URL giả sinh bởi `generate.ts`) và khóa thử.
4. **`tests/calendar/fixtures/test-127.key`** (khóa riêng PEM được git theo dõi; cả luật tên tệp lẫn luật PEM): là khóa của chứng chỉ **tự ký CN=127.0.0.1** sinh riêng cho `tests/calendar/fetch.test.ts` (máy chủ HTTPS cục bộ), không bảo vệ gì → cho phép kèm lý do. Nên cân nhắc sinh khóa lúc chạy thay vì commit (không bắt buộc).
Không phát hiện khóa/token thật nào trong tệp được theo dõi. **Lịch sử git KHÔNG được quét** (xem giới hạn).

## Lỗi tìm thấy

| # | Ở đâu | Mô tả | Xử lý |
| --- | --- | --- | --- |
| 1 | `scripts/secret-scan.mjs` (của chính tôi) | Luật SendGrid và Telegram kết thúc bằng `\b` sau bảng ký tự có `-`: khóa kết thúc bằng `-` không khớp (`\b` không tồn tại giữa `-` và hết dòng) → bỏ sót. Test sinh khóa ngẫu nhiên bắt được ở lần chạy đầu. | Đã sửa bằng `(?![A-Za-z0-9_-])`, test sinh 20 khóa/luật ở mọi luật (sửa trước, rồi đạt). |
| 2 | `scripts/core-test-gate.mjs` (của tôi) | `--write-baseline` ném ENOENT khi thư mục `scripts/` chưa có (cây tạm). | Đã sửa (`mkdirSync` đệ quy); test cây tạm. |
| 3 | `README.md` (**không sửa được, vùng chung**) | Dòng 59 vẫn nói `npm test` và dòng 44 nói "Node.js 20+ (CI chạy Node 20 và 24)"; thực tế CI chạy **Node 22 và 24** (`ci.yml`) và Windows nên dùng `npm run test:win`. | Ghi ở YÊU CẦU bên dưới. |
| 4 | Giả định của Prompt/plan | Prompt 15.5 nói "độ phủ dòng `core/*` ≥ 90%, gitleaks, lint, Playwright, `npm run perf` trong CI". Không làm đúng như vậy (chưa duyệt phụ thuộc, không có ESLint, runner chưa thử). Mọi chỗ lệch ghi ở cuối `docs/qa-matrix.md`. | Đã ghi rõ, không làm theo bản mô tả sai. |
| 5 | Số liệu cũ | Trong repo, ô RAM nhàn rỗi vượt ngân sách (177,8 MB > 150) và khung hình < 95% pha pill → bung vẫn mở; ghi ở `docs/qa-matrix.md` (WK-4, DP-9) là ❌/⚠️, không phải lỗi của vùng này. | Ghi nhận. |

## Giới hạn
- `gate:core` là phủ theo TÊN MODULE: một test `import` module nhưng chỉ kiểm một hàm vẫn tính "có test". Độ phủ dòng cần `@vitest/coverage-v8` (chưa duyệt).
- Quét bí mật bằng mẫu + entropy: có thể bỏ sót khóa dạng lạ/không có tiền tố; không quét lịch sử git (khóa đã lỡ commit rồi xóa vẫn còn trong lịch sử), không quét tệp nhị phân hay tệp > 2 MB. Chạy `gitleaks` tay một lần để quét lịch sử nếu cần.
- `core-test-gate --diff` yêu cầu CÓ đụng `tests/`, không kiểm test đó thật sự liên quan tới thay đổi (người duyệt vẫn phải đọc).
- E2E/perf/soak **không** nằm trong CI (lý do dưới đây). Chưa chạy `ci.yml` trên runner thật.
- `docs/qa-matrix.md`: máy duy nhất là máy dev (một màn hình, Windows 11 build 26300, S3 không có Modern Standby, SSD). Mọi hàng cần máy/màn/ứng dụng khác là ⚠️.

## Vì sao CHƯA có job E2E/perf trong CI
- **perf:check**: so với baseline đo trên một máy; runner dùng chung biến động nên cổng "xấu đi > 10%" sẽ đỏ/xanh ngẫu nhiên (đúng cổng chập chờn cần tránh). Cần đo độ dao động trên runner trước khi đặt ngưỡng.
- **e2e** (`scripts/e2e/run.mjs`, nhánh `qa-e2e`): chưa có trong nhánh này lẫn chưa được thử trên `windows-latest` (Electron + CDP, cần phiên giao diện). Không thêm bước gọi script chưa tồn tại.
- `ci.yml` có test chặn bước `npm run e2e|perf:check|soak|perf` lọt vào CI nhầm (`tests/qa/ci/ci-workflow.test.ts`) và ghi lý do ở cuối tệp.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. **Đặt check bắt buộc** ở GitHub Settings › Branches › main: chọn `CI đạt` (job `ci-ok`; gom `quality` 22/24 + `gates` + `supply`). Đây là cách duy nhất để "mỗi PR đạt đủ mới được gộp" (cấu hình GitHub, không nằm trong mã).
2. **Sau khi gộp các nhánh M11 khác**, chạy lần lượt và commit kết quả:
   - `node scripts/core-test-gate.mjs --write-baseline`: nhánh khác thêm test cho module trong bảng chốt (ví dụ `la-text` do `qa-fuzz`, `lai-dl-tracker`) sẽ làm cổng báo "bảng cũ"; lệnh này rút bảng (không bao giờ thêm). Module `src/core/recovery-*.ts` mới của `qa-recover`, `safe-json` của `qa-store` phải có test nhập chúng, nếu không `gate:core` đỏ.
   - `node scripts/secret-scan.mjs`: nếu có phát hiện mới do test các nhánh khác gõ chuỗi giống khóa, đọc `tệp:dòng`, xác nhận là giả, rồi thêm mục vào `scripts/secret-scan-allowlist.json` (lấy `fp` từ báo cáo) kèm lý do; ưu tiên yêu cầu họ sinh chuỗi lúc chạy.
3. **`README.md`** (tệp chung): dòng 59 đổi `npm test` → `npm run test:win` (kèm câu về chữ ổ đĩa viết hoa), dòng 44 "Node.js 20+ (CI chạy Node 20 và 24)" → "Node 22+ (CI chạy 22 và 24)", và thêm một dòng trỏ tới `CONTRIBUTING.md` và `docs/qa-matrix.md`.
4. **`docs/qa-matrix.md`** cần điền khi tích hợp (chỉ khi có số đo thật):
   - FX-14 (renderer sập): dán số đo của `NOTES/qa-recover.md` rồi mới được đổi ⚠️ → ✅.
   - AU-2: số test toàn bộ khi người tích hợp chạy toàn bộ vitest; AU-6/WK-4/DP-9: số đo của `qa-e2e` (perf-check, soak, đo khung hình lại trên Electron 45).
   - AU-5: sau khi PR đầu chạy trên runner thật.
5. **E2E trong CI (tùy chọn, sau khi `qa-e2e` đã vào main và thử được trên runner):** thêm vào `ci.yml`, KHÔNG đưa vào `needs` của `ci-ok` cho tới khi ≥ 20 lần chạy liên tiếp ổn định, rồi bỏ `continue-on-error`. Đoạn mẫu (đã ghim SHA như phần còn lại, không action mới):
   (tên thư mục báo cáo `e2e-report/` là ví dụ: theo đúng nơi `scripts/e2e/run.mjs` ghi.)
   ```yaml
     e2e:
       name: E2E cô lập (Electron thật, không chặn)
       runs-on: windows-latest
       timeout-minutes: 30
       continue-on-error: true
       steps:
         - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
           with:
             persist-credentials: false
         - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
           with:
             node-version: "24"
             cache: npm
         - run: npm ci
         - run: node node_modules/electron/install.js
         - run: npm run build
         - run: npm run e2e
         - if: always()
           uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
           with:
             name: e2e-report
             path: e2e-report/
             if-no-files-found: ignore
   ```
   Test `tests/qa/ci/ci-workflow.test.ts` hiện CẤM `npm run e2e` trong `ci.yml`: khi thêm job, sửa test đó (bỏ `e2e` khỏi biểu thức chặn và sửa câu lý do) trong cùng PR.
6. **ARM64** (OS-5): để làm được cần `electron-builder.yml` thêm kiến trúc cho `win.target` (hiện chỉ `nsis` → x64) và CI dựng thêm; ngoài vùng của tôi.
7. `package.json`: các script `test:win`, `gate:core`, `scan:secrets`, `qa` đã đủ; **không cần thêm script mới**.
