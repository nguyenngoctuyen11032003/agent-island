# qa-e2e — E2E cô lập, hiệu năng, soak, trợ năng (M11, Prompt 15.1)

Nhánh `feat/qa-e2e`. Vùng: `scripts/e2e/**`, `scripts/soak.mjs`, `scripts/perf-check.mjs`, `scripts/perf-baseline.json`, `tests/qa/e2e-lib/**`, `docs/soak.md`, `docs/soak-result.json`. Không sửa file chung; không thêm phụ thuộc; không đụng bản đã cài / `~/.claude` / `~/.codex` / registry.

## Đã làm và đã chạy thật

| Hạng mục | Trạng thái | Số liệu thật |
|---|---|---|
| (a) Thư viện E2E cô lập `scripts/e2e/lib/*` (launch, CDP, cô lập, đóng êm) | ✅ | 124 test thuần (6 tệp `tests/qa/e2e-lib`) xanh |
| (a) 6 kịch bản nâng từ M6–M10 + hành trình mới, `npm run e2e` | ✅ | s1 26, s2 23, s3 44, s4 47, s5 26, s6 35 — xem "Chạy đủ" bên dưới |
| (a) Kịch bản "mở island → đổi trạng thái → duyệt quyền → đổi hồ sơ → nhập cài đặt" (s6) | ✅ | 35/35; duyệt quyền bằng bấm nút DOM thật (allow/deny/terminal/luôn cho phép) |
| (a) Quét trợ năng DOM thật qua CDP (s7), island + Cài đặt, sáng + tối | ✅ | 17 bề mặt island (pill, thông báo quyền, home, 13 tab) + 22 trang Cài đặt × 2 giao diện; 200/200 ca đạt |
| (a) Kịch bản gói cài đặt (s8: fuse + CSP trên bản đóng gói) | ⚠️ chỉ xác minh nhánh bỏ qua | cần `AI_PACKED_EXE`; chưa dựng bản đóng gói của riêng tôi nên chưa chạy thật trên app đóng gói (exit 3, ghi rõ) |
| (b) `perf-check.mjs` + `scripts/perf-baseline.json` | ✅ (kèm cảnh báo nhiễu) | baseline = MỘT lần đo: RAM riêng 185,6 MB (đỉnh 200,3), CPU 2,34 % một lõi, 0 đánh thức/s, 4 tiến trình; máy i5-11400H 12 lõi 16 GB Win 10.0.26300 |
| (c) `soak.mjs` | ✅ chạy thật 2 lần ~27 phút | xem `docs/soak.md` — lần 1 phần tải đạt nhưng máy ngủ làm hỏng kiểm tra cuối; lần 2 **drift commit +16,8 %, handle +14,4 %** (theo số PowerShell phụ) |
| 72 giờ | ⚠️ cần người dùng chạy | `npm run soak -- --hours 72 --out docs/soak-72h.json` |

### Chạy đủ
`node scripts/e2e/run.mjs` (tất cả) lúc 06:48–06:52 UTC: **401/401 kiểm tra đạt**; 7 kịch bản đạt (s1 26 trong 6,1 s, s2 23 trong 11,6 s, s3 44 trong 24,4 s, s4 47 trong 33,4 s, s5 26 trong 12,4 s, s6 35 trong 14,3 s, s7 200 trong 66 s), 0 hỏng, 0 lỗi hạ tầng, 1 bỏ qua (s8).

## Lệnh / API xuất ra

```bash
npm run build                                   # trước hết (cần dist/)
npm run e2e                                     # chạy mọi kịch bản scripts/e2e/scenarios/*.mjs, mỗi cái một tiến trình, cô lập 100%
npm run e2e -- --only s6,s7 --out <thư mục> --timeout 240 --list
E2E_UPDATE_A11Y=1 npm run e2e -- --only s7      # ghi lại đường cơ sở nợ trợ năng (scripts/e2e/a11y-baseline.json)
AI_PACKED_EXE="<đường dẫn Agent Island.exe đóng gói>" npm run e2e -- --only s8
npm run perf:check -- --run --runs 3            # đo lại (trung vị 3 lần) và so với scripts/perf-baseline.json; thêm --update-baseline để ghi baseline
npm run soak -- --minutes 25                    # xem docs/soak.md
npx vitest run tests/qa/e2e-lib                 # 124 test thuần
```

Mã thoát `run.mjs`/kịch bản: 0 đạt, 1 hỏng, 2 hạ tầng, 3 bỏ qua có chủ đích.

Thư viện (`scripts/e2e/lib`): `cdp.mjs` (`Cdp`, `httpCall`, `browserClose` không await, `pressKey`), `isolate.mjs` (`makeIsolation`, `assertIsolated`), `app.mjs` (`launchApp`, `startScenario`, `killOwnTree` chỉ theo PID của mình), `hook.mjs` (phong bì hook thật, `runRealHook`), `a11y.mjs` (`collectInPage`, `evaluate`, `tabSequence`, `evaluateTabs`, `diffBaseline`), `soak-math.mjs`, `perf-compare.mjs` (`compare`, `medianResult`, `makeBaseline`), `ui.mjs`, `rng.mjs`.

Cô lập: mỗi lần chạy tạo `ai-e2e-*` trong thư mục tạm với `AGENT_ISLAND_HOME`, `--user-data-dir`, `USERPROFILE/HOME`, `APPDATA`, `LOCALAPPDATA`, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` riêng, PATH rút gọn, biến môi trường nhạy bị xóa, cổng 0, CDP cổng riêng; `assertIsolated` chặn khởi chạy nếu có đường dẫn trỏ ra ngoài thư mục tạm (đã có test); cấu hình `autostart:false` và không đăng ký giao thức (không ghi registry).

## Số liệu hiệu năng (perf)

Baseline (1 lần đo thật, 2026-12-18): RAM riêng TB 185,6 MB / đỉnh 200,3 MB; CPU 2,34 %; 4 tiến trình Electron. **Đo lặp trên cùng máy cho thấy dao động lớn**: RAM TB 185,6 / 209,2 / 177 / 228 / 251 MB; CPU 2,3 / 3,8 / 2,4 / 3,3 / 5,6 % (máy dùng chung với tác tử khác). Vì vậy `perf:check` trên máy dùng chung **cho kết quả "HỒI QUY" giả** (đã quan sát: +12,8 % và +23 % so với baseline lúc chưa đổi mã nào). Đã thêm `--runs N` (so trung vị) — vẫn không đủ khi máy ồn. Khuyến nghị: chỉ coi là chặn khi chạy trên máy yên, ≥ 3–5 lần đo; trên CI để `continue-on-error`.
Nợ ngân sách có sẵn (không phải hồi quy): RAM > 150 MB, CPU > 0,3 % (ghi trong `NOTES/perf-baseline.md`).

## Trợ năng: nợ đã biết (không sửa vì file sản phẩm thuộc vùng khác)

Đường cơ sở `scripts/e2e/a11y-baseline.json` ghi các phát hiện hiện có; kịch bản chỉ **hỏng khi có phát hiện MỚI** (mọi mức, kể cả critical). Danh sách nợ thật (đã lọc dương tính giả: cursor kế thừa, aria-controls của vùng đang thu gọn, thành phần vô hiệu hóa theo WCAG 1.4.3, chữ gradient không đo được):

1. **critical — `<select>` không có tên truy cập** ở `src/renderer/Settings.tsx:427` (hàng "Ngôn ngữ nói", trang Giọng nói): thiếu `aria-label` (các `<select>` khác cùng tệp đã có).
2. serious — huy hiệu số `i.badge-n` trên dock (`src/renderer/island.css:214`): chữ 10px/700 tương phản **2,82 : 1** < 4,5.
3. serious — nút `ai-btn` trong tab Hẹn giờ/Ghi chú (`span.ai-btn-label`) 2,7–3,8 : 1 ở trạng thái kích hoạt.
4. serious — `.ai-chip` dạng `<span>` không bấm được nhưng có `cursor:pointer` (`src/renderer/design/components.css:3`): con trỏ bàn tay gây hiểu nhầm (~110 chỗ ở trang Riêng tư); `li.row.agent-row` bấm bằng chuột nhưng không có đường Tab (nút hành động bên trong có).
5. serious — ô nhập khởi chạy (`div.launch input`, tab Agents) chỉ có placeholder làm tên.
6. minor — vùng bấm < 24 px: thanh trượt (`input` 4–6 px cao), liên kết tài liệu `a.adp-doc` 16 px, chip phím tắt 22 px, nút xóa phím `hk-x` 22×22.
7. Thứ tự Tab: island (thông báo quyền 4 điểm dừng, home 4) và Cài đặt (29 điểm dừng) đều **quay vòng, không kẹt**; Enter/Space kích hoạt nút dock và Enter chọn mục điều hướng — đạt.

Giới hạn quét: không phải axe-core đầy đủ (không phân tích ngữ nghĩa bảng/landmark nâng cao); chữ có nền ảnh/gradient được đánh dấu "không đo" thay vì đoán; island luôn tối nên chỉ quét một giao diện; Cài đặt quét cả hai.

## Lỗi/quan sát sản phẩm tìm thấy (chưa sửa — ngoài vùng; xin người tích hợp chuyển)

- **PowerShell phụ tăng 2 → 4 trong soak lần 2** kéo commit +16,8 %/handle +14,4 % (lần 1 không có). Nghi ngờ trình phụ trợ (`profile-foreground.ps1`, `media.ps1`, + một script `-NonInteractive`) khởi động lại/không thoát dưới tải. Cần người phụ trách xem trước khi chạy 72 giờ.
- **CPU cao dưới tải mô phỏng** (60–70 % một lõi với 3 sự kiện/giây; rảnh cuối vẫn ~57 % trong lần 2, 4,7 % trong lần 1).
- **Phiên đã kết thúc giữ 24 giờ** (`HISTORY_MS`), ~7,5 KB/phiên trong `state:get` ⇒ ảnh chụp lớn tuyến tính (460 KB sau 22 phiên).
- `Notification` chỉ chuyển phiên sang `waiting` với `permission_prompt`/`elicitation_dialog`/`elicitation_url_dialog`/`agent_needs_input` (đã đúng, chỉ ghi lại để kịch bản dùng đúng loại).
- Lỗi của chính bộ công cụ đã sửa trong lúc làm: soak tính CPU cộng dồn theo tiến trình (sai khi tiến trình đổi liên tục → viết lại theo từng PID, có test và kiểm đột biến); vòng Cài đặt trong soak không thức khi hết giờ (thêm `nap`); soak không chịu được máy ngủ (thêm giữ thức + phát hiện khựng + thử lại IPC); bộ quét trợ năng từng báo hàng nghìn dương tính giả (đã sửa 8 luật, có test).

## Giới hạn

- Ghép đôi qua LAN **không** được kiểm trong E2E (chỉ kiểm an toàn IPC) — tránh mở cổng ra mạng ngoài.
- s8 cần bản đóng gói: chưa chạy thật.
- Kiểm tra E2E phụ thuộc thời gian thực; các ngưỡng đã đặt biên rộng, nhưng khi nhiều tác tử chạy song song có thể chậm hơn.
- Một lần đo baseline duy nhất theo yêu cầu; dao động máy xem trên.
- Chưa có lần soak ngắn kết luận ĐẠT trọn vẹn; chưa chạy 72 giờ.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. `package.json` đã có `e2e`, `soak`, `perf:check`; không cần thêm. Nếu muốn CI: chạy `npm run e2e` (cần `npm run build` trước, runner Windows) ở job riêng **`continue-on-error`**; `perf:check` cũng `continue-on-error` (nhiễu máy).
2. Sửa nợ trợ năng mục 1 (`Settings.tsx:427` thêm `aria-label` cho `<select>` ngôn ngữ nói) và các mục 2–5; sau khi sửa chạy `E2E_UPDATE_A11Y=1 npm run e2e -- --only s7` để thu nhỏ đường cơ sở (commit `scripts/e2e/a11y-baseline.json`).
3. Điều tra các PowerShell phụ tăng dần và CPU cao dưới tải (mục "Lỗi/quan sát"), sau đó chạy `npm run soak -- --hours 72` trên máy cắm điện.
4. Thêm vào `docs/qa-matrix` (nếu vùng khác tạo) các dòng: E2E s1–s8, a11y s7, perf-check, soak.
5. Kịch bản gói cài đặt: sau `electron-builder --dir`, đặt `AI_PACKED_EXE=<...>\\win-unpacked\\Agent Island.exe` rồi chạy s8.
