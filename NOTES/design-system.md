# Hệ thống thiết kế (M7, vùng `ui-design`)

Nguồn: `src/renderer/design/` (token + thành phần + hỗ trợ), kiểm bằng `tests/design/`. Prompt mục 11.3, 11.4, 11.6, 11.7.

## Đã làm (✅ = đã chạy thật)
- ✅ `tokens.css`: chỉ THÊM token (kích thước điều khiển, nét viền, độ mờ khi vô hiệu, `--ai-knob`, `--ai-fg-on-deny`); sửa lỗi giảm chuyển động (`data-motion="full"` giờ thắng cài đặt hệ thống, trước đây chỉ khôi phục thời lượng mà không khôi phục lò xo/độ co); thêm bản tương phản cao cho token mới.
- ✅ `components.tsx/css`: đủ trạng thái nút (mặc định/rê/nhấn 0.96/vô hiệu/đang tải/lỗi), vòng focus 2 px, vùng bấm 44 px (nút nhỏ, chip, toggle, segmented có `::after`), `forced-colors`, giảm chuyển động, chữ 200% (min-height + wrap, không chiều cao cố định). Không còn #hex/rgb trong `components.css`; chỉ chuyển tiếp `transform`/`opacity`.
- ✅ Thành phần mới: `Segmented`, `SearchField`, `SettingRow`, `Section`, `Banner`, `Menu`, `MoreMenu`.
- ✅ `apply.ts` (`applyUiSettings`, `useUiSettings`, `normalizeUi`…), `motion.ts` (`useMotionPrefs`, `transitionFor`, `crossFade`), `nav.ts` (điều hướng bàn phím thuần), `search.ts` (máy trạng thái IME thuần).
- ✅ Test: `npx vitest run tests/design` (75 test) + `npm run typecheck`.
- ⚠️ Chưa chạy thật trên cửa sổ Electron: hành vi bàn phím của `Menu`/`Segmented`/`Sheet`, vị trí lật lên của `Menu`, IME thật (Telex/VNI), Narrator, `forced-colors` thật. Test hiện kiểm markup tĩnh + logic thuần (repo không có jsdom). ⚠️ Chưa có ảnh chụp trực quan (thuộc vùng `ui-gates`).

## Quy tắc "cấm giá trị viết cứng"
1. CSS màn hình mới/được di chuyển: màu, cỡ chữ, khoảng cách, bo góc, bóng, thời lượng, easing đều lấy từ `var(--ai-*)`. Không `#hex`, `rgb()`, `hsl()`; không `px` cho màu/khoảng cách/cỡ chữ.
2. Cỡ chữ luôn là `calc(var(--ai-fs-body) * var(--ai-text-scale))` (hoặc `--ai-fs-caption|title|headline|display`).
3. Chỉ animate `transform` và `opacity` (đổi màu nền là tức thì). `box-shadow` tĩnh. `filter: blur` chỉ 4 px trong một chuyển tiếp ngắn (`crossFade`), không bao giờ liên tục.
4. Chiều cao điều khiển dùng `min-height` (không `height` cố định) để chữ 200% không bị cắt; chuỗi dài dùng `overflow-wrap: anywhere`.
5. Nút chỉ icon dùng `IconButton` (bắt buộc `label`). Không emoji/ký tự đặc biệt làm icon.
6. Chuỗi hiển thị đi qua i18n và truyền vào thành phần bằng props (thành phần không tự viết chuỗi).
7. Cần giá trị chưa có? THÊM token vào `tokens.css` (và `tokens.ts` nếu JS cần, có test đồng bộ), không đổi tên/xóa token cũ.

## Token
Mọi token định nghĩa ở `:root` (tối); `[data-scheme="light"]` ghi đè màu cho trang Cài đặt/Launcher. Island KHÔNG đổi theo scheme.

| Nhóm | Token | Giá trị (tối) |
| --- | --- | --- |
| Chữ | `--ai-font`, `--ai-font-display`, `--ai-font-mono` | Segoe UI Variable / Cascadia Mono |
| Cỡ chữ | `--ai-fs-caption/body/title/headline/display` | 11 / 13 / 15 / 18 / 24 px |
| Dòng, độ đậm | `--ai-lh-tight/body`, `--ai-fw-regular/medium/semibold` | 1.2 / 1.4, 400 / 500 / 600 |
| Phóng chữ | `--ai-text-scale` | 1–2 (do `applyUiSettings` đặt) |
| Khoảng cách | `--ai-sp-1,2,3,4,5,6,8,10` | 4 8 12 16 20 24 32 40 px |
| Vùng bấm | `--ai-hit`, `--ai-hit-sm`, `--ai-chip-h` | 44 / 32 / 22 px |
| Kích thước điều khiển | `--ai-toggle-w/h`, `--ai-knob-size/inset`, `--ai-slider-w/track/thumb`, `--ai-menu-w`, `--ai-sheet-w`, `--ai-spin-size` | xem `tokens.css` |
| Nét | `--ai-stroke`, `--ai-stroke-strong` | 1 / 2 px |
| Bo góc | `--ai-r-xs/sm/md/lg/xl/pill` | 6 10 14 20 28 999 px |
| Bề mặt | `--ai-bg`, `--ai-surface-1/2/3`, `--ai-surface-hover`, `--ai-overlay`, `--ai-line`, `--ai-line-strong` | đen → xám than |
| Chữ màu | `--ai-fg`, `--ai-fg-muted`, `--ai-fg-faint`, `--ai-fg-on-accent`, `--ai-fg-on-deny` | đã kiểm AA |
| Ngữ nghĩa | `--ai-accent(-hover/-soft)`, `--ai-info`, `--ai-success(-soft)`, `--ai-warning(-soft)`, `--ai-danger(-soft)`, `--ai-stale`, `--ai-allow(-hover)`, `--ai-deny(-hover)` | xanh/xanh lá/cam/đỏ nhất quán; luôn kèm icon hoặc chữ |
| Bóng, focus | `--ai-shadow-1/2/3`, `--ai-ring`, `--ai-focus`, `--ai-focus-width/offset`, `--ai-knob` | focus 2 px, offset 2 px |
| Chuyển động | `--ai-dur-instant/fast/base/slow`, `--ai-ease-out/in/inout/spring`, `--ai-press-scale`, `--ai-disabled-opacity` | 80/120/220/380 ms; 0.96; 0.45 |
| Lớp | `--ai-z-base/raised/sheet/tooltip/toast` | 0 10 50 80 90 |

JS (`tokens.ts`, khớp CSS bằng `tests/design/tokens-sync.test.ts`): `DUR`, `SPRING`, `EASE`, `durForDistance`, `CROSSFADE`, `REDUCED`, `SPACING`, `HIT_MIN`, `HIT_SM`, `FOCUS_WIDTH`, `PRESS_SCALE`, `DISABLED_OPACITY`, `TYPE_SCALE`, `TEXT_SCALE`.

Chế độ trên `<html>`: `data-scheme="dark|light"`, `data-motion="system|reduced|full"`; `forced-colors` tự động (dùng màu hệ thống, bỏ nền mờ/bóng).

## API thành phần
Nhập từ `./design` (hoặc `../design`). Tất cả chuỗi (nhãn, mô tả) là props.

```tsx
<Button variant="primary" icon="check" loading={busy} invalid={failed} onClick={save}>{t("save")}</Button>
// loading: aria-busy + aria-disabled, vẫn giữ focus, bấm bị chặn. invalid: viền đỏ (kèm chữ báo lỗi cạnh nút).
<IconButton icon="trash" label={t("delete")} tone="danger" onClick={del} />        // label bắt buộc: aria-label + tooltip
<Chip tone="success" icon="check">{t("ok")}</Chip>            // có onClick thì là button, `pressed` → aria-pressed
<Toggle checked={on} onChange={setOn} label={t("sound")} />   // role=switch
<Slider value={v} min={100} max={200} step={5} onChange={setV} label={t("textScale")} format={(n) => `${n}%`} />
<Card tone="warning">…</Card>
<List label={t("devices")}><ListItem icon="phone" title="Điện thoại 1" sub="Hôm qua" trailing={<Chip>…</Chip>} onClick={open} /></List>
<Sheet open={o} title={t("pair")} closeLabel={t("close")} onClose={close} footer={…}>…</Sheet>   // role=dialog aria-modal, Esc, bẫy Tab, trả focus
<Tooltip text={t("hint")}><IconButton … /></Tooltip>          // chỉ là gợi ý thị giác; nhãn truy cập nằm ở điều khiển
{loading ? <Skeleton rows={4} label={t("loading")} /> : err ? <ErrorState title=… detail=… fix=… retryLabel={t("retry")} onRetry={reload} /> : empty ? <EmptyState title=… hint=… action={{label, onClick}} /> : …}
```

Mới ở M7:

```tsx
<Segmented label={t("scheme")} value={scheme} onChange={setScheme}
  options={[{ value: "system", label: t("system") }, { value: "dark", label: t("dark") }, { value: "light", label: t("light") }]} />
// radiogroup; một điểm dừng Tab; ←→↑↓/Home/End đổi và chọn; mục chỉ icon cần ariaLabel.

<SearchField value={q} onChange={setQ} label={t("search")} clearLabel={t("clear")} placeholder={t("searchPh")} onSubmit={go} />
// IME-safe: không gọi onChange khi đang soạn thảo (Telex/VNI/CJK), gọi một lần lúc compositionend. Esc xóa nếu có chữ.

<Section title={t("appearance")} description={t("appearanceHint")} actions={<Button …/>}>
  <SettingRow label={t("sound")} description={t("soundHint")} control={<Toggle … />} />
  <SettingRow label={t("textScale")} controlId="ts" control={<Slider id="ts" … />} />
  <SettingRow label={t("scheme")} control={({ labelId, descId }) => <div aria-labelledby={labelId} aria-describedby={descId}>…</div>}>{/* khối phụ dưới dòng */}</SettingRow>
</Section>
// SettingRow: nhãn + mô tả MỘT dòng bên trái, điều khiển bên phải; tự xuống dòng khi hẹp/chữ 200%. level mặc định h3.

<Banner tone="warning" title={t("publicNet")} action={{ label: t("openSettings"), onClick: go }} dismiss={{ label: t("hide"), onClick: hide }}>{t("publicNetBody")}</Banner>
// danger → role=alert; info/warning → role=status. Luôn có icon + chữ.

<MoreMenu label={t("moreActions")} items={[
  { id: "rename", label: t("rename"), icon: "compose", onSelect: rename },
  { id: "pin", label: t("pin"), checked: pinned, onSelect: togglePin },
  { id: "del", label: t("delete"), tone: "danger", separatorBefore: true, onSelect: del },
]} />
// Enter/Space/↓ mở (↑ = mục cuối); ↑↓ Home End; gõ chữ để nhảy; Enter/Space chọn; Esc/Tab đóng; luôn trả focus về nút; click ngoài đóng; tự lật lên nếu hết chỗ.
// Menu cho nút tùy biến: <Menu items label trigger={(p) => <Button {...p}>…</Button>} />
```

Hỗ trợ:
```ts
applyUiSettings(ui, { systemDark, reducedMotion: "system" | "reduced" | "full", surface?: "page" | "island" }) // đặt data-scheme, data-motion, --ai-text-scale
const { ui, scheme, reducedMotion } = useUiSettings();            // đọc settings.features.ui + matchMedia, tự áp lên <html>
const { reduced } = useMotionPrefs();                              // prefers-reduced-motion + cài đặt riêng
<motion.div layout transition={transitionFor("snappy", reduced)} />   // lò xo, hoặc REDUCED (fade 120 ms)
<AnimatePresence mode="wait" initial={false}><motion.div key={tab} {...crossFadeFor(reduced)} /></AnimatePresence>
```
`normalizeUi(raw)` hợp nhất giá trị thô với `DEFAULT_UI_SETTINGS` và chặn ngoài khoảng (dùng được ở bất kỳ nơi nào đọc fragment `ui`).

## Chuyển một màn hình sang token
1. Gom mọi màu/khoảng cách/cỡ chữ của màn hình, thay bằng token gần nhất (`#17171c` → `var(--ai-surface-1)`, `12px` → `var(--ai-sp-3)`, `13px` → `calc(var(--ai-fs-body) * var(--ai-text-scale))`). Nếu không khớp trong ±1 px, GIỮ giá trị cũ và ghi chú, không đổi diện mạo.
2. Thay nút/công tắc/chip/danh sách tự viết bằng thành phần dùng chung; mỗi nút icon → `IconButton` + `label`.
3. Thêm ba trạng thái: `Skeleton` / `EmptyState` / `ErrorState`.
4. Đổi `height` cố định thành `min-height`; kiểm ở `--ai-text-scale: 2` và ở chế độ `forced-colors`.
5. Chạy `npx vitest run tests/design` và thử `data-scheme="light"`.

## YÊU CẦU CHO NGƯỜI TÍCH HỢP
1. **Áp cài đặt giao diện ở gốc từng cửa sổ** (chưa có agent nào nối):
   - `settings-main.tsx` và `launcher-main.tsx` (hoặc component gốc `Settings`/`Launcher`): `import { useUiSettings } from "./design"; … useUiSettings();` (gọi một lần, ở component gốc). Hook tự dùng `useSnapshot()`; nếu component đã có `snap` thì `useUiSettings({ snapshot: snap })` để khỏi đăng ký `state:get` lần hai.
   - `App.tsx` (island): `useUiSettings({ snapshot: snap, surface: "island" })` (island luôn tối; vẫn nhận `--ai-text-scale` và `data-motion`). `data-motion` chỉ đổi biến thời lượng/độ co/hoạt ảnh trong `components.css`; CSS lõi của island vẫn dùng lớp `.rm` hiện có.
   - Thay `useReducedMotion()` + `shouldReduceMotion(...)` ở nơi cần bằng `const { reduced } = useMotionPrefs()` khi muốn một nguồn duy nhất (không bắt buộc).
2. **`settings.css` (người sở hữu `ui-settings`)**: nếu muốn trang Cài đặt sáng, dùng `var(--ai-bg/--ai-fg/--ai-surface-*)` thay màu cố định; `[data-scheme="light"]` mới có hiệu lực khi có nơi dùng token.
3. **i18n (`src/renderer/i18n.ts`, file chung)**: các thành phần không có chuỗi mặc định. Nên thêm namespace `design` (vi + en) cho chuỗi dùng lặp: `close` (Đóng/Close), `clear` (Xóa tìm kiếm/Clear search), `moreActions` (Thêm hành động/More actions), `retry` (Thử lại/Retry), `loading` (Đang tải/Loading), `dismiss` (Ẩn/Dismiss). Ví dụ: `export const design = { vi: { close: "Đóng", … }, en: { close: "Close", … } }` rồi `<SearchField clearLabel={t("design.clear")} …/>`. Màn hình có thể tự khai chuỗi riêng thay vì dùng chung.
4. **`icons.tsx` (file lõi)**: `search`, `more`, `info`, `error` hiện là icon cục bộ trong `design/components.tsx`. Nếu muốn gom về một bộ icon, thêm 4 icon này vào `PATHS` rồi xóa `LOCAL_GLYPHS` (icon cục bộ đang được ưu tiên nên thêm vào `PATHS` không làm đổi gì cho tới lúc đó).
5. **`index.ts` của design** đã export thêm `apply`, `motion`, `nav`, `search`. Không có export trùng tên với màn hình cũ (`Button`, `Card`, `List`… chỉ trùng nếu màn hình cũ cùng nhập từ `./design`).
6. **ui-a11y / ui-gates**: test quét aria-label của nút icon có thể bám vào `IconButton` (luôn có `aria-label`); lớp CSS mới đều có tiền tố `ai-` (`ai-seg`, `ai-search`, `ai-srow`, `ai-section`, `ai-banner`, `ai-menu`, `ai-spin`) nên không trùng CSS lõi (đã chạy `tests/integrate/cross-check.test.ts`: ✅).

## Giới hạn đã biết
- `Menu` định vị `position: absolute` trong hàng chứa nó: bị cắt nếu tổ tiên có `overflow: hidden`; chỉ tự lật theo chiều dọc (không tự dịch ngang). Chưa dùng portal để không đổi cây DOM/focus.
- `Tooltip` không gắn `aria-describedby` lên điều khiển con (nhận `ReactNode`); nhãn truy cập phải nằm ở điều khiển. `IconButton` còn có `title` gốc của Windows.
- `Button` bỏ `aria-invalid` (không hợp lệ cho vai trò button); trạng thái lỗi dùng `data-invalid` + lớp, màn hình tự thêm chữ báo lỗi (trong forced-colors viền chuyển sang nét đứt).
- `filter: blur` của `crossFade` là hoạt ảnh ngắn (120 ms) cỡ 4 px, theo Prompt 11.2; giảm chuyển động thì chỉ còn opacity.
- Cài đặt "Giảm chuyển động = reduced" làm tắt `transition`/`animation` của lớp `ai-*`; vòng quay `ai-spin` vẫn chậm lại thay vì dừng để còn báo "đang tải".
