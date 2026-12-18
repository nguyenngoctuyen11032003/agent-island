# Gói I — "Vào YouTube thì island biến mất" (nhánh feat/i-yt)

## Nguyên nhân (có bằng chứng trong mã)
Hai cơ chế, cả hai kích hoạt bởi YouTube/trình duyệt toàn màn hình (F11, nút toàn màn hình của YouTube) hoặc cửa sổ phóng to đang phát media:

1. **(a) "Tránh toàn màn hình" — nguyên nhân chính, ẨN HẲN cửa sổ island.**
   `peeks.avoidFullscreen` có mặc định **true** (`src/main/settings-fragments/peeks.ts`). `decideFullscreen` (`src/main/modules/fullscreen-watch.ts`)
   coi mọi cửa sổ phủ kín màn hình mà không "zoomed" là toàn màn hình, KHÔNG phân biệt game với trình duyệt/trình phát video
   (chú thích gốc còn ghi "game, video, F11, trình chiếu"). `index.ts` `applyFullscreen` → `ctx.island.hide()`.
   Công tắc nằm ở Cài đặt › Peeks (trang ít ai mở), nên người dùng không biết có.
2. **(b) Hồ sơ "Xem phim" — island mờ gần như tàng hình.**
   `movieEv` (`src/core/profile-detect.ts`) cho trình duyệt đang phát media + `covers` (cửa sổ phóng to cũng có khung phủ màn hình trên Windows
   vì viền ~8 px; `covers` không kiểm `zoomed`) → hồ sơ Movie → `display: "edge-reveal"` → renderer thêm lớp `prf-ghost` = `opacity: 0.04`
   (`src/renderer/styles/profiles.css`), chỉ hiện lại khi rê chuột. Suy ra từ mã (chưa quan sát trên máy thật): Chrome phóng to/toàn màn hình đang phát YouTube thỏa điều kiện này.
3. (c) ẩn khỏi ảnh chụp/quay: KHÔNG liên quan. `CAPTURE_TOOLS` không chứa trình duyệt; mặc định `captureAction: "protect"` (island vẫn hiện với người dùng).
   Chia sẻ màn hình của trình duyệt không bị coi là công cụ quay. Không đổi ngữ nghĩa.
4. (d) DND/Focus: không liên quan (Island thông minh chỉ thu Orb khi game hoặc trợ lý bỏ ghim; `isGameApp` đã loại trình duyệt/trình phát).

## Đã sửa
- **Mặc định mới: island LUÔN hiện.** `avoidFullscreen` mặc định **false**; thêm `fullscreenIncludeMedia` (mặc định false).
- **Trình duyệt/trình phát video không bao giờ là "toàn màn hình chặn island"** (kể cả khi bật tính năng): `decideFullscreen` bỏ qua
  `isMediaApp` (BROWSER_APPS + playerApps mặc định: vlc, mpv, PotPlayer…) trừ khi người dùng bật "Cả trình duyệt và trình phát video". Game thật vẫn nhường chỗ khi bật.
- **Hồ sơ Xem phim không còn nhận trình duyệt** (`movieEv`): YouTube/Netflix web không đổi island thành "ma". Trình phát chuyên dụng (vlc…) vẫn là Movie;
  người dùng muốn tính trình duyệt thì tự thêm vào playerApps (Cài đặt › Hồ sơ). `.prf-ghost` opacity 0.04 → 0.35 (mờ nhưng thấy được; rê chuột = 1).
- **Công tắc chuyển sang Cài đặt › Island thông minh** (nhóm "Ẩn khi ứng dụng khác toàn màn hình": công tắc chính, "Cả trình duyệt và trình phát video",
  danh sách ứng dụng không bao giờ làm island ẩn). Dữ liệu vẫn ở `features.peeks` (tương thích). Đã bỏ nhóm trùng ở trang Peeks và 5 khóa i18n thừa.
- **Migration một lần** (`migrateFullscreenAvoidOff1`, cờ `fullscreenAvoidOff1`, thêm vào `TOP_FORBIDDEN/PROTECTED_TOP`): config cũ lưu `avoidFullscreen:true`
  → `false`. ⚠️ Không phân biệt được "mặc định chưa chỉnh" với "tự bật" (config luôn lưu cả mảnh), nên coi `true` cũ là mặc định cũ. Từ sau migration, người dùng tự bật thì được giữ.
- **Trang "Khắc phục sự cố"**: `avoidOff` hạ từ "Cần xem" xuống "Lưu ý" (tắt là mặc định, không phải lỗi); thêm mã `mediaExempt`; nút sửa → `goto-smart`; chữ vi/en + `docs/troubleshooting*.md` khớp.

## Bằng chứng
- Test thuần mới: `tests/i-yt/always-visible.test.ts` (mặc định, migration, nạp config thật, giao diện); `tests/peeks-media/fullscreen-watch.test.ts` (chrome/msedge/firefox… F11, vlc/mpv, exclusive, includeMedia, game thật vẫn nhường);
  `tests/profiles/core-detect.test.ts` (trình duyệt không phải Movie). Test cũ dùng chrome làm bằng chứng Movie đã chuyển sang app trung tính (`somevideoapp`).
- E2E cô lập `scripts/e2e/scenarios/s12-i-yt-always-visible.mjs`: 12/12 — config cũ true → tắt, giữ showMs, island hiện, trang Island thông minh có nhóm, công tắc phụ bị vô hiệu khi tắt, bấm bật lưu đúng, thoát êm.
- Ảnh chuẩn (xem bằng mắt): `NOTES/img/i-yt-smart-fullscreen-off.png`, `NOTES/img/i-yt-smart-fullscreen-on.png`.
- Typecheck sạch; i18n 0 lỗi; vitest toàn bộ: chỉ 14 ca hỏng ở `tests/providers/claude-live`, `tests/notes/store`, `tests/la-core/fuzz`, `tests/qa/fuzz/hook-server` — **hỏng y hệt trên nhánh gốc** (đã kiểm bằng stash), không liên quan.

## ⚠️ Còn nợ / lưu ý
- Không mô phỏng được cửa sổ tiền cảnh toàn màn hình thật trong e2e cô lập (probe PowerShell không có điểm cắm giả) → quyết định kiểm bằng test thuần; hành vi thật trên Chrome F11 chưa quan sát trên máy.
- Game Direct3D độc quyền thật vẫn che island (giới hạn của Windows) dù tắt tính năng; người dùng cần Borderless.
- Yêu cầu cho renderer (người tích hợp, `App.tsx` do i-live giữ): không có thay đổi bắt buộc. Tùy chọn: `ghost` ở `App.tsx:387` còn áp cho hồ sơ `hidden` (Ngủ/Vắng/Trình chiếu) — đó là chủ ý, không đổi.
- Tệp đã sửa: `src/main/modules/fullscreen-watch.ts`, `src/main/settings-fragments/peeks.ts`, `src/main/settings.ts`, `src/main/index.ts`, `src/main/features/trouble.ts`,
  `src/core/{profile-detect,trouble-eval,trouble-model,settings-export}.ts`, `src/renderer/{smart/SmartSettings.tsx,smart/i18n.ts,settings-tabs/smart.tsx,settings-tabs/peeks.tsx,i18n/peeks.ts,trouble/i18n.ts,styles/profiles.css}`, docs/troubleshooting*.md, tests nêu trên.
