# ui-settings (M7) — Trang Cài đặt

Nhánh: `feat/ui-settings`. Vùng: `Settings.tsx`, `settings.css`, `settings-ui.tsx`, `settings-tabs/**`, `ThemePicker.tsx`, `TabsEditor.tsx`, `tests/settings-ui/**` và các file mới `settings-*.ts(x)`.

## Đã làm

1. **11 nhóm** theo `SETTINGS_GROUPS`: Chung, Giao diện, Thông báo và Nguồn, Lịch, Hồ sơ, Media và Game, Agent, Phím tắt, Quyền riêng tư, Nâng cao, Giới thiệu. Thanh bên có tiêu đề nhóm. Không mất tab/section nào, chỉ đổi chỗ (ngôn ngữ về Chung; chủ đề, kính mờ, đảo về Giao diện; phím tắt về Phím tắt). Bảng trang -> nhóm nằm ở `settings-model.ts` (`GROUP_OF_PAGE`, `PAGE_ORDER`).
2. **Tìm kiếm** (`settings-ui-search.ts`, thuần, có test): `foldVi` bỏ dấu tiếng Việt (đ/Đ riêng), AND theo từ, tính điểm nhãn > từ khóa > mục > mô tả, `splitHighlight` đánh dấu `<mark>`, `shouldFilter(composing)` không lọc khi đang gõ IME. Chọn kết quả thì mở trang, cuộn tới dòng, focus và tô `.hit` 2,5 giây. `Ctrl+F` focus ô tìm. Mũi tên/Enter/Esc dùng được.
3. **Mô tả một dòng + mặc định**: `Row` nhận `def`, `kw`, `adv`; hiện dòng "Mặc định: ...". Giá trị mặc định ở `settings-defaults.ts` (có test đối chiếu với `src/main/settings.ts`).
4. **Đặt lại**: nút theo từng trang và "đặt lại tất cả" (có hộp thoại xác nhận `ResetAllSheet`, máy trạng thái `resetFlowReducer`/`runResetAll`). **Xuất/nhập**: xuất qua Blob, nhập qua `<input type=file>` đọc thành chuỗi (giới hạn 1 MB), main không nhận đường dẫn tùy ý; hiện báo cáo chấp nhận/bỏ qua. Lớp `cfgApi` (`settings-cfg.ts`) mỏng, giả được trong test.
5. **Chế độ Nâng cao**: ẩn cổng và thư mục log (dòng có `adv`). Quyết định: lưu `localStorage` khóa `ai.settings.advanced`, mặc định tắt (là tùy chọn của riêng cửa sổ này, không cần đồng bộ sang main). Công tắc ở chân thanh bên và ở trang Nâng cao; khi tìm kiếm có mục bị ẩn thì báo "n kết quả nâng cao đang ẩn".
6. **Token `--ai-*`**: `settings.css` viết lại; sáng/tối theo `data-scheme` trên `<html>`, `--ai-text-scale` và `data-text-big` (>= 150%) áp từ `features.ui`. forced-colors, reduced-motion, chữ 200% (kiểm bằng ảnh chụp). Chỉ animate `transform`/`opacity`.
7. **Ba trạng thái**: tải = `Skeleton`, lỗi = `ErrorState` kèm thử lại, trống = `EmptyState` (Settings chính, `inbox`, `profiles`, danh sách dự án).
8. **Trợ năng**: nút icon có `aria-label`, mũi tên của `TabsEditor` đổi sang icon `chev` có nhãn i18n, ký tự `✓ ✕ ⚠` trong tab thay bằng `Icon`.
9. **i18n**: `settings-i18n.ts` (`SETTINGS_STRINGS` vi + en, ~100 khóa, hàm `st(lang, key, vars)`).
10. **Trang Giới thiệu**: phiên bản, ghi chú dữ liệu cục bộ, mở lại tour chào mừng, thư mục dữ liệu, thoát.

## Số đo màu viết cứng (hex/rgb/rgba)

| File | Trước | Sau |
|---|---|---|
| `settings.css` | 245 | 13 dòng: hằng số minh họa `--st-*` + 1 dòng `-webkit-mask #000` |
| `Settings.tsx` | 46 | 0 |
| `ThemePicker.tsx` | 2 | 2 (xem trước đảo, giữ nguyên) |
| `settings-tabs/*` | 24 | 24 (cặp `c1/c2` ô icon, chưa đổi) |
| `settings-hues.ts` (mới) | — | 54 (dữ liệu màu trang trí cho ô icon, gom một chỗ) |

Test tĩnh `tests/settings-ui/static.test.ts` giữ cho `Settings.tsx`/`settings.css` không tái phát màu viết cứng.

## Quyết định kỹ thuật

- `Row` phải **không dùng hook**: test của agent khác (`tests/perm-rules`) gọi `Row` như hàm thường. Cờ Nâng cao đọc qua `<AdvancedCtx.Consumer>` chỉ cho dòng `adv`.
- Giữ lớp `.tg`, `.wz*`, `.feat`, `.step-card`, `.kbd`, `.chips`, `.hero` vì `Onboarding.tsx` dùng.
- Id section = id trang, dùng cho `cfg:resetSection`.
- Nút Đặt lại ẩn khi cầu nối `cfg` chưa có (`cfgApi.available()`), nên không có nút chết.
- `loading` của `inbox`/`profiles` vẫn có dòng chữ thấy được kèm `Skeleton` vì `tests/profiles-ui` kiểm chữ đó.

## Chưa xong / giới hạn (⚠️)

- ⚠️ Trang tab (Lịch, Hồ sơ, Agent, ...) chỉ tìm được ở mức trang (`PAGE_KEYWORDS` vi+en), vì hàng bên trong tab không liệt kê được; chưa có mặc định từng dòng cho tab.
- ⚠️ Chưa có `settings-tabs/appearance.tsx` (cỡ chữ/scheme) vì phân đoạn `ui` chưa đăng ký; hiện chỉ đọc `features.ui` nếu có.
- ⚠️ `settings-tabs/*` còn 24 màu `c1/c2`; `HotkeyInput` còn ký hiệu mac "⌘"; chưa đặt bí danh cho `--line` cũ.
- ⚠️ Chưa kiểm bằng ảnh các cảnh: about, loading, en, và forced-colors sau lần sửa cuối. Chưa chạy trên Electron thật, chỉ Chrome headless với `window.island` giả.
- ⚠️ `cfg` chưa có trong preload nên xuất/nhập/đặt lại chỉ chạy được sau khi tích hợp; hiện kiểm bằng `cfgApi` giả.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

1. Đăng ký namespace `cfg` trong `preload.ts` và `IslandNsName`, với kênh `export` (trả chuỗi JSON không có bí mật), `import` (nhận chuỗi, trả `{accepted, skipped}`), `resetSection`, `resetAll`, `sections`. Id section nên trùng id trang: `general, features, backup, appearance, assistant, voice, notify, hotkeys, privacy, advanced, about` (cộng id các tab).
2. Đăng ký nhóm **Giao diện**: thêm `InputSettings` và `PlacementSettings` của agent khác thành tab có `id: "appearance"` (nối vào cuối trang Giao diện) hoặc trang mới có `group: "appearance"` (`SettingsTab.group` đã thêm vào `settings-tabs/types.ts`). Cỡ chữ và scheme cũng vào nhóm này.
3. Đăng ký phân đoạn `ui` (`scheme`, `textScale`); `Settings.tsx` đã đọc `features.ui` và đặt `data-scheme`, `--ai-text-scale`. Cửa sổ khác cần tự đặt hai giá trị này nếu muốn theo cùng.
4. (Tùy chọn) gộp `SETTINGS_STRINGS` vào `i18n.ts` dưới namespace "settings".
5. Bảng trang -> nhóm nằm ở `settings-model.ts` (`GROUP_OF_PAGE`); trang tab mới nhận nhóm qua `tab.group`.

## Kiểm chứng

- ✅ `npm run typecheck`: sạch (sau lần sửa cuối).
- ✅ `npx vitest run tests/settings-ui tests/codex tests/rails tests/integrate`: 24 file, 247 test đạt.
- ✅ Chạy lại sau sửa cuối: `tests/perf/settings-ui-labels.test.ts tests/profiles-ui tests/inbox-ui tests/controls tests/ent-ui tests/calendar-ui tests/peeks-media tests/perm-rules`: 49 file, 1066 test đạt.
- ✅ Ảnh chụp Chrome headless (cửa sổ giả): chung tối/sáng, chữ 200%, tìm kiếm, nhảy tới dòng, giao diện, phím tắt, nâng cao, sao lưu, hộp thoại đặt lại tất cả, lỗi tải, trạng thái lỗi inbox, hẹp 760px, forced-colors.
- ✅ IME qua CDP: đang composition không lọc, sau commit mới có kết quả; ArrowDown/Enter/Esc đúng.
