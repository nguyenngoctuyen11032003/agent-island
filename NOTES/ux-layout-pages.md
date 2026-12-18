# ux-layout-pages — bố cục mọi trang ngoài island (UX-C)

Nhánh `feat/ux-layout-pages` (rẽ từ `feat/ux-integration`). Vùng: 21 trang Cài đặt (NAV thật có **21** trang, không phải 23), Launcher, Onboarding 5 bước, các trang phụ (Hộp thư, Live Activity, Sức khỏe & chẩn đoán đều là trang Cài đặt). Mục tiêu: không còn tràn ngang, chữ bị cắt, phần tử đè/dính nhau, hàng điều khiển tràn thẻ; không còn nút/mục giả.

## 1. Công cụ đo (mới, không cần thư viện mới)
| Tệp | Việc |
|---|---|
| `scripts/layout/pages-measure.mjs` | Hàm `measureLayout(opts)` chạy TRONG trang (tiêm bằng `toString`). Đo bằng `getBoundingClientRect` + `Range.getClientRects` (chữ), có tính vùng cắt (`overflow:hidden/clip`) và vùng cuộn (auto/scroll không cắt). |
| `scripts/layout/pages.mjs` | Trình chạy: mở app CÔ LẬP (`scripts/e2e/lib`, thư mục tạm, cổng CDP riêng, thoát bằng `Browser.close`), duyệt mọi trang × ngôn ngữ × tối/sáng × chữ 100/150/200%, chụp ảnh các trạng thái lỗi, xuất JSON. |
| `scripts/layout/pages-selftest.mjs` | Tự kiểm dụng cụ đo trên trang giả có lỗi cố ý (huy hiệu đè chữ, ô nhập tràn thẻ, hộp bị cắt, ba nút dính nhau, khoảng cách lệch, khối sạch, `data-overlap-ok`). **7/7 kiểm tra đạt.** |
| `scripts/layout/pages-probe.mjs` | Dò điều khiển "chết": bấm thật từng nút/công tắc của 21 trang (trừ nhãn nguy hiểm/tốn mạng/mở cửa sổ ngoài), xem có đổi DOM/aria/hash/focus không; tự quay lại trang nếu nút chuyển trang; stub `confirm/alert/prompt/open`. |

Cách chạy (cần Electron, đã `npm run build`):
```
node scripts/layout/pages.mjs                       # toàn bộ: vi+en × tối+sáng × 100/150/200 (≈ 456 trạng thái, ~9 phút)
node scripts/layout/pages.mjs --scenes settings --only 03,04 --langs vi --scales 200 --shots all --out <thư mục>
node scripts/layout/pages-probe.mjs [--only 07,08] [--json tệp]
node scripts/layout/pages-selftest.mjs
```
Loại phát hiện: `page-hscroll`, `hscroll-box`, `clipped`, `escapes-parent`, `overflow-card`, `overlap`, `touching` (đều là LỖI); `truncated`, `wide-gap`, `v-gap`, `tiny-hit`, `placeholder-text` (CẢNH BÁO); cũng có `uneven-gap`, `row-misaligned`, `empty-page`. Ngoại lệ có lý do: thuộc tính `data-overlap-ok="<lý do>"`, `data-hscroll-ok`, `data-clip-ok`, `data-gap-ok`, `data-touch-ok`. Phần tử `sr-only` không bị tính. Cảnh: `settings` (21 trang + thanh bên + tìm kiếm có/không kết quả), `onboarding` (5 bước + bước 2 đã chọn, 5 tổ hợp tối/sáng/chữ), `launcher` (10 trạng thái: rỗng, tính, đổi đơn vị, lệnh `>`, nháp task/note/mail/event, không kết quả, truy vấn rất dài).

## 2. Số đo trước/sau
Ma trận đầy đủ, mỗi lần đo cùng bộ cấu hình: vi + en × tối + sáng × chữ 100/150/200%.

| | Trạng thái | LỖI | CẢNH BÁO |
|---|---|---|---|
| TRƯỚC | 432 | **144** | 48 |
| SAU | 456 | **0** | 14 |

(SAU có 24 trạng thái nhiều hơn vì thêm trạng thái tìm kiếm, bước 2 đã chọn, trạng thái Launcher.)

Phân loại TRƯỚC: escapes-parent 48 · overflow-card 36 · overlap 26 · hscroll-box 20 · touching 14 · (cảnh báo: tiny-hit 20, truncated 18, placeholder-text 10).
SAU: lỗi 0; cảnh báo còn 14 = `truncated` ở Launcher khi truy vấn dài 70 ký tự (tiêu đề dòng kết quả cắt bằng dấu "…" — chủ ý, chưa kiểm có tooltip đầy đủ). `tiny-hit` (a.adp-doc 87×15) hết vì đã có vùng bấm mở rộng bằng `::after` (đo giờ nhận ra).
Lưu ý trung thực: số "TRƯỚC" đo bằng bản đầu của dụng cụ đo (có lỗi bỏ sót chữ ẩn cho sr-only trong vài cảnh, nên Onboarding/Launcher bị đo thiếu) → con số thật trước đó chỉ có thể LỚN HƠN, không nhỏ hơn. Dụng cụ sau đó được sửa và tự kiểm bằng `pages-selftest.mjs` rồi đo lại cả hai bên.

## 3. Danh sách sửa (gốc rễ)
1. **Không có `box-sizing:border-box` toàn cục trong cửa sổ Cài đặt** (island có, settings thì không) → mọi `input/textarea` `width:100%` có padding đều tràn thẻ (Công cụ `#fcs-block`, Live Activity `.lva-input` ×2, `#lio-ha-entities`). Sửa tận gốc: `#root *, ::before, ::after { box-sizing: border-box }` đầu `styles/pages-layout.css`. (Thuộc loại sửa `settings.css` nhưng đặt ở tệp riêng của mình để không đụng tệp người khác; xem YÊU CẦU 1.)
2. **Hai "phương ngữ" thẻ**: Công cụ / Live Activity / Sức khỏe / Riêng tư dùng `Section`/`Card` của design-system, các trang còn lại dùng `Group`/`Row` → tiêu đề không bọc `Group`, hai kiểu thẻ, tiêu đề kép. `pages-layout.css` đưa chúng về cùng một dáng: tiêu đề nhỏ dạng caption, thân là một thẻ (`--fill`+`--ai-surface-1`, viền `--rim`, bo `--ai-r-lg`), hàng `.ai-srow` sát mép, thẻ lồng được làm phẳng, tiêu đề trùng bên trong khối được ẩn (`.fcs-title`, `.shf-set-title`, `.qkt-title`, `.lva-s-title` đầu trang…).
3. **Bảng Sức khỏe/Riêng tư cuộn ngang** ở chữ ≥150% (`.hl-scroll`, `.prv-scroll`): bảng ăn tràn thẻ (full-bleed trong thẻ), đệm ngang giảm ở chữ lớn (`html[data-text-big]`), cột "Kích thước" được xuống dòng ở chữ lớn, tiêu đề cột xuống dòng.
4. **Cột số lệch** ở bảng Sức khỏe (`.hl-num` bị `th, td {text-align:start}` đè do độ đặc hiệu) → `td.hl-num, th.hl-num {text-align:end}` + `HealthPage.tsx` thêm `className="hl-num"` cho cột PID.
5. **Thẻ lồng thẻ** ở trang Cập nhật (`.card-box > .upd-wrap .upd-card`) → làm phẳng.
6. **Icon dính chữ** "Không tìm thấy Node." ở trang Agent (`.err` có `svg` đầu) → `.err:has(> svg:first-child){display:inline-flex; gap}`.
7. **`.lic-url`** (Giới thiệu/Cập nhật…) chữ dài không co → `min-width: min(100%, 26em)` + ellipsis.
8. **Onboarding bước 3**: xóa thẻ "Sắp có" (Google/Microsoft/Telegram/trình duyệt — tính năng chưa tồn tại, chỉ là danh sách giả). Bỏ khóa i18n `soon*` (vi+en) và `.ob-soon` khỏi CSS.
9. **Launcher**: nhãn trường nháp hiện thô `DurationMin` → thêm `fieldDurationMin` ("Thời lượng (phút)" / "Duration (min)") vào i18n vi+en.

Tệp đã sửa/thêm ngoài công cụ: `src/renderer/styles/pages-layout.css` (mới, tự nạp vì `feature-styles.settings.ts` nạp cả `styles/*.css`), `health/HealthPage.tsx`, `onboarding/{StepConnect.tsx,i18n.ts,onboarding.css}`, `launcher/i18n.ts`. KHÔNG sửa `tokens.css`/`settings.css`/`launcher.css`.

## 4. Chức năng giả / nút không dùng được
- ✅ Chạy thật `pages-probe.mjs` trên 21 trang (vi): bấm **133 nút + 168 công tắc**, bỏ qua có chủ đích 135 mục (xóa/đặt lại/tải/cài/gỡ/đăng nhập/nhập/xuất/chọn tệp/mở ngoài, công tắc ổ đĩa/mic/khởi động…, mục khóa, mục đang chọn). Không ngoại lệ JS.
- ✅ Kết quả: **0 điều khiển chết**. Hai ứng viên lúc đầu đã xác minh là đúng chủ ý: công tắc "Lưu tin sau khi tắt ứng dụng" (Hộp thư) và "Chép thông báo Windows" mở hàng xác nhận/đồng ý chứ không đổi ngay (thiết kế đồng ý rõ ràng); nút "Thêm" iCal khi ô trống hiện lỗi "Hãy dán link iCal." (kiểm riêng bằng CDP).
- ✅ Đã gỡ: thẻ "Sắp có" Onboarding (mục 8). `tests/design-gates/pages-layout.test.ts` cấm chữ "Sắp có/Coming soon" quay lại trong `src/renderer`.
- ⚠️ Chưa dò nút trong Launcher/Onboarding bằng probe (đã duyệt bằng mắt từng trạng thái ở harness); nút nguy hiểm bị bỏ qua có chủ đích nên chỉ kiểm bằng đọc mã/test hiện có.

## 5. Đã chạy thật ✅ / không kiểm ⚠️
- ✅ Ma trận đầy đủ 456 trạng thái (vi+en, tối+sáng, 100/150/200%) → 0 lỗi (mục 2). Ảnh trạng thái lỗi/đã sửa đã xem bằng mắt: Công cụ, Live Activity, Sức khỏe, Riêng tư, Cập nhật, Agent, Onboarding bước 3–4, Launcher (các trạng thái).
- ✅ `npm run typecheck` sạch. Vitest vùng mình + cổng chất lượng: 60 tệp / 824 test (tests/design-gates, a11y, integrate, rails, onboarding, launcher-ui, launcher-v2, launcher*, settings-ui, priv) + 3 tệp qa (health/recovery) 35 test — tất cả đạt.
- ✅ Test mới `tests/design-gates/pages-layout.test.ts` (10 test): box-sizing toàn cục, CSS chỉ token (không màu, không px khác 1px, không animation), căn lề cột số, `.err`, quy tắc tls/lva, không "Sắp có/Coming soon", Onboarding không còn `soon`/`.ob-soon`, khóa i18n Launcher, harness khai báo đủ loại phát hiện và cảnh.
- ✅ Sửa 2 test cũ theo thay đổi chủ ý: `tests/onboarding/render.test.ts` (bước 3 nay KHÔNG có Google/Microsoft/Telegram/"Sắp có"), `tests/integrate/cross-check.test.ts` (thêm `card-box`, `err`, `ai-card` vào danh sách lớp lõi được phép tinh chỉnh vì `pages-layout.css` cố ý làm vậy).
- ⚠️ Chỉ chạy ngôn ngữ vi cho probe nút; harness bố cục chạy cả vi và en.
- ⚠️ Không chạy với DPI hệ điều hành 125/150% (chỉ cỡ chữ ứng dụng 100/150/200% qua `textScale`); `--dpr 2` có trong tuỳ chọn nhưng chưa chạy ma trận đầy đủ.
- ⚠️ Harness cần Electron + build, nên KHÔNG chạy trong CI; test tĩnh bảo vệ phần cốt lõi.
- ⚠️ Không chụp lại ảnh chuẩn `docs/visual-baseline` (người tích hợp làm).

## 6. Giới hạn / phát hiện ngoài vùng (không sửa)
- **Lỗi phân tích nháp sự kiện** (`src/core/lnc-parse.ts`, ngoài vùng): "c họp nhóm 3 giờ chiều mai" ra 03:00 và tiêu đề "hop nhóm chiều" (không hiểu "giờ chiều", mất dấu tiếng Việt).
- Nháp "Bắt đầu" ở Launcher hiện chuỗi ISO thô; nên định dạng theo ngôn ngữ (người sở hữu Launcher/lnc-model).
- Trang **Điều khiển & Gương** vẫn hiện hàng khi module tắt (có biểu ngữ giải thích) — thuộc ux-ctl.
- Trang Phím tắt hiện "Không đăng ký được" khi máy có bản Agent Island khác chiếm phím — hành vi đúng, không phải lỗi.
- Cảnh báo `truncated` của Launcher (truy vấn rất dài) là cắt "…" có chủ ý.
- Số "trước" xem mục 2 (đo bằng dụng cụ đo chưa hoàn thiện, là cận dưới).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **`settings.css` (ux-set-visual):** nên chuyển `#root *, ::before, ::after { box-sizing: border-box }` vào `settings.css`/`tokens`-lớp nền khi tiện; hiện nằm ở đầu `src/renderer/styles/pages-layout.css` nên vẫn hoạt động mà không cần sửa. Nếu chuyển thì giữ một bản thôi (đã có test `pages-layout.test.ts` kiểm sự tồn tại ở tệp này — sửa test theo).
2. **Ảnh chuẩn:** sau khi gộp, chạy `npm run visual:update` — các trang Công cụ, Live Activity, Sức khỏe, Riêng tư, Cập nhật, Onboarding bước 3 đổi hình thật. Mình không chụp lại.
3. **`tests/integrate/cross-check.test.ts`**: mình đã thêm `card-box`, `err`, `ai-card` vào tập lớp lõi được phép tinh chỉnh (ghi chú trong tệp). Giữ khi gộp.
4. **`tests/onboarding/render.test.ts`**: bước 3 không còn thẻ "Sắp có" — giữ kỳ vọng mới.
5. **`package.json`:** có thể thêm script `"layout:pages": "node scripts/layout/pages.mjs"` và `"layout:probe": "node scripts/layout/pages-probe.mjs"` (mình không sửa `package.json`). Nếu `ux-layout-island` đẩy `scripts/layout-check.mjs`, hai bộ công cụ độc lập, không ghi đè nhau; có thể gom API đo vào một chỗ sau.
6. **Lỗi ngoài vùng:** `src/core/lnc-parse.ts` (giờ chiều/dấu), ISO "Bắt đầu" ở nháp Launcher — xem mục 6.
7. Các tệp CSS của tính năng chỉ-Cài-đặt (`focus.css`, `live.css`, `health.css`, `priv.css`…) KHÔNG bị sửa; mọi chỉnh bố cục đặt ở `pages-layout.css` (nạp sau) để dễ gỡ. Nếu muốn dọn, có thể dời quy tắc vào tệp gốc.
