# Island views: 5 trạng thái hiển thị và chuyển động (M7, Prompt 11.1–11.2)

Vùng `ui-views`. **CHƯA nối vào `App.tsx`** (người tích hợp nối theo mục cuối). Lõi thuần + thành phần dùng được + CSS + test.

## Đã làm

| File | Nội dung |
| --- | --- |
| `src/core/island-view.ts` | Lõi thuần: `chooseView`, `viewSize`, `transitionKind`, `durationFor`, `sizeDistance`, `bubblesFit`, hằng `VIEW_SIZE`/`BUBBLE`/`VIEW_DUR`. Không import electron/renderer, không đồng hồ, không đột biến đầu vào. |
| `src/renderer/island/IslandFrame.tsx` | Khung island ĐẶC, đổi cỡ bằng FLIP (`transform: scale` + bù ngược nội dung + bù bo góc). |
| `src/renderer/island/ViewSwitch.tsx` | Cross-fade nội dung (mờ + dịch 4 px, token `CROSSFADE`; giảm chuyển động: fade 120 ms, không dịch). |
| `src/renderer/island/BubblePair.tsx` | Hai bong bóng kiểu iPhone: nút thật, `aria-label`, `onActivate` (bong bóng chính), `onSwap` (bong bóng phụ), `renderBubble` tùy biến. |
| `src/renderer/island/SecondaryChip.tsx` | Chip hoạt động phụ / "+N". Nút thật, `aria-label` + tooltip kể cả khi chỉ có icon. |
| `src/renderer/island/{flip,labels,reduced,index}.ts` | Hình học FLIP, chuỗi vi/en (`IV_STRINGS`), hook `useReducedPref`, điểm vào. |
| `src/renderer/styles/island-views.css` | Lớp `iv-*`, chỉ token `--ai-*`, chỉ transition `opacity`/`visibility`. Tự nạp qua `feature-styles.island.ts` (glob `./styles/*.css`), không cần import tay. |
| `tests/island-views/*.test.ts` | 70 test: ca cụ thể, thuộc tính (PRNG mulberry32 có seed), dựng tĩnh (react-dom/server), quét tĩnh CSS/mã nguồn. |

## Máy trạng thái hiển thị

`chooseView(input) → { view, primary, secondary?, chips, count, overflow, urgent, reason }`

```
                    ┌────────────── ghim / open=full ──────────────┐
                    │                                              ▼
 hidden ◄──────── pill ◄──────────────────────────────────────► expanded
   ▲  fullscreen /  │ ▲  notice (trọng tài)        open=peek        ▲ │
   │  hồ sơ yên     │ └────────────► medium ──── open=full ─────────┘ │
   │  lặng + rỗng   │                                                  │
   │                └─── đúng 2 hoạt động, đủ chỗ, ui.bubbles ──► bubbles
   └─ KHÔNG BAO GIỜ khi có việc khẩn (mức 4 / cờ khẩn): tối thiểu là pill
```

Thứ tự quyết định (cái đầu tiên khớp thắng):

| # | Điều kiện | View | `reason` |
| --- | --- | --- | --- |
| 1 | `pinned` | expanded | `pinned` |
| 2 | `open === "full"` | expanded | `open-full` |
| 3 | `open === "peek"` có hoạt động | medium | `open-peek` (không có hoạt động: pill/hidden, `peek-empty`) |
| 4 | Không hoạt động; có việc khẩn (cờ) | pill | `urgent` |
| 5 | Không hoạt động; toàn màn hình / hồ sơ yên lặng | hidden | `fullscreen` / `profile-hidden` |
| 6 | Không hoạt động | pill | `idle` |
| 7 | Toàn màn hình, có việc khẩn | pill | `urgent-fullscreen` |
| 8 | Toàn màn hình, không khẩn | hidden | `fullscreen` |
| 9 | Trọng tài `mode === "notice"` | medium | `notice` / `urgent` |
| 10 | Có phụ, `count === 2`, `ui.bubbles`, không chip-only, đủ chỗ (trễ 160 vào / 144 giữ) | bubbles | `bubbles` |
| 11 | còn lại | pill | `pill`, hoặc `bubbles-off` / `bubbles-no-room` / `bubbles-chip-only` / `bubbles-count` (ghi lý do không thành bong bóng) |

Luật 11.1 được cưỡng chế và có test thuộc tính (3000+ đầu vào ngẫu nhiên mỗi thuộc tính, seed cố định):
- **Một** hoạt động chính (`primary`); mọi hoạt động khác nằm ở `chips` (phụ ở đầu), không bao giờ chứa `primary`; `secondary.moduleId !== primary.moduleId` (như trọng tài).
- Việc khẩn (mức 4) luôn là `primary`, và `view !== "hidden"` bất kể toàn màn hình/hồ sơ/ghim/tùy chọn. Việc khẩn nằm nhầm trong `queue` (kết quả trọng tài không nhất quán) vẫn được đưa lên làm chính.
- `bubbles` ⇒ đúng 2 hoạt động, `ui.bubbles` bật, đủ chỗ, không ghim/toàn màn hình/notice/mở. Tắt `ui.bubbles` ⇒ không bao giờ bong bóng.
- Trễ chống nhấp nháy: quét chỗ trống tăng rồi giảm chỉ đổi trạng thái đúng 2 lần.
- `swap` (người dùng bấm bong bóng phụ) đổi chính/phụ nhưng không bao giờ hạ việc khẩn xuống dưới việc thường.

### Nội dung viên thu gọn (`src/core/pill-compose.ts`)

Chỉ là trình bày: trọng tài, DND, hồ sơ và âm báo không đổi. `composePill` chọn cái gì vào viên chính, cái gì vào bong bóng phụ; `pillPair` đưa cặp đó cho `chooseView` (luật 10), `PillBubbles` vẽ khi tách, `Pill` vẽ khi gộp.

| Phần | Luật |
| --- | --- |
| Viên chính | cái đầu tiên có: việc khẩn (mức 4) > cuộc gọi > việc khác mức 3 (lời nhắc đến giờ) > đồng hồ > việc khác từ mức 2 và không thấp hơn "cần bạn" > agent cần bạn > nhạc > việc khác mức 1 (bản cập nhật, tin chờ) > agent chạy/xong |
| Bong bóng phụ | cái đầu tiên có, trừ cái đã làm chính: nhạc > đồng hồ > dấu agent (tối đa hai: cần bạn > đang chạy > đã xong) > việc khác |
| Kèm viên chính | mọi dấu agent mà phụ không vẽ, chip hộp thư, `+k` cho việc không vẽ ở đâu; khi tách thêm vòng phiên chưa giao việc và chấm ghi âm |
| Trăng DND | chỉ khi đang DND và viên chính không phải cuộc gọi hay phiên tập trung |
| Huy hiệu hồ sơ | ẩn khi viên chính là cuộc gọi hoặc đồng hồ |
| Nhạc | đang phát thì luôn hiện, kể cả khi trọng tài đã lọc (DND, hồ sơ chỉ hiện đồng hồ); ẩn khi module nhạc tắt hoặc hồ sơ ẩn island; hồ sơ che nội dung riêng thì không hiện tên bài |
| Tách | có phụ, `ui.bubbles` bật, đủ chỗ, không chỉ có chip; tắt `ui.bubbles` thì mọi thứ nằm trong một viên |

Nút ⏯ ⏭ đi theo nhạc (ở viên chính hoặc bong bóng). Bấm bìa trong bong bóng phụ thì đổi chỗ; bấm dấu agent thì mở trang Agent. Bong bóng phụ rộng 40 tới `BUBBLE.secondaryMax` (168), khi đang mở nút thì theo nội dung.

### Kích thước đích `viewSize(view, content)` (px)

Mọi cạnh chia hết cho 4; medium/expanded chia hết cho 8. Ngoại lệ có chủ đích: pill cao 36 (giữ diện mạo hiện có). Không bao giờ vượt `widthAvailable`; `r ≤ min(w,h)/2`.

| View | w | h | r |
| --- | --- | --- | --- |
| hidden | 0 | 0 | 0 |
| pill | đo tự nhiên, kẹp [112 (rỗng) / 152 (có việc), 380], làm tròn lên 4, ≥ notch + 120 | 36 | 18 |
| medium (một dòng) | 384 | 48 | 24 |
| medium (`panel`: xin quyền…) | 464 (cùng nấc expanded: bấm mở ra không đổi bề rộng) | 128–336 theo nội dung, lên 8 | 28 |
| expanded | 464 (`wide`: 600) | 152–464 theo nội dung (`wide`: tới 680 và ≤ 72% chiều cao màn hình), lên 8 | 32 |
| bubbles | bong bóng chính 72–224 + khe 8 + bong bóng phụ 40–168 | 40 | 20 |

So với `App.tsx` hiện tại: bề rộng 380/460 thành 384/464, cao 46 thành 48, 468 thành 464, 340 thành 336 (lưới 8 điểm). Chênh tối đa 4 px.

### Bảng chuyển tiếp

`transitionKind`: gần nếu chênh bậc ≤ 1 (hidden 0 · pill/bubbles 1 · medium 2 · expanded 3), còn lại xa. Cùng trạng thái = gần.

| Từ → Đến | Kiểu | Chuyển động khung | Nội dung |
| --- | --- | --- | --- |
| pill ↔ medium, medium ↔ expanded, medium ↔ bubbles | gần | FLIP lò xo `SPRING.snappy` | cross-fade 120 ms |
| pill ↔ expanded, bubbles ↔ expanded, hidden ↔ medium/expanded | xa | FLIP lò xo `SPRING.smooth` | cross-fade 120 ms |
| pill ↔ bubbles | gần | FLIP `SPRING.bubble` (nảy nhẹ); nền khung mờ ra/vào 120 ms; bong bóng hiện scale 0,6 → 1 | cross-fade |
| ↔ hidden | gần/xa | KHÔNG FLIP: khung mờ 120 ms rồi `visibility: hidden` (giữ cỡ cuối) | — |
| mọi cặp, **giảm chuyển động** | — | đổi cỡ TỨC THÌ | chỉ fade 120 ms |

`durationFor(from, to, { reduced, distancePx })`: 220 ms (gần) / 380 ms (xa) / nội suy 220–380 theo khoảng cách (đủ ở 400 px) / 120 ms khi giảm chuyển động. Đây là thời lượng *cảm nhận* để tài liệu/kiểm thử trực quan; chuyển động thực chạy bằng lò xo của `tokens.ts` (không có timer riêng). Đo thật (Electron, 60 Hz): pill → expanded tới 99% kích thước ở ~320 ms.

## Cách IslandFrame đổi cỡ mà không animate width/height

```
.iv-frame            width/height = cỡ ĐÍCH (đặt một lần mỗi lần đổi trạng thái), đứng giữa-trên
 └ .iv-clip          nền đặc + overflow hidden, scale(sx, sy) quanh mép trên-giữa: FLIP từ "cỡ đang thấy / cỡ đích" về 1
    ├ .iv-bg         lớp nền (mờ ra khi bong bóng)
    └ .iv-comp       đúng cỡ đích, scale(1/sx, 1/sy) bù ngược  →  nội dung ở cỡ thật, không méo, không dàn lại chữ
       └ ViewSwitch  cross-fade nội dung theo khóa
```

- Một motion value `progress` 0 → 1 (lò xo) điều khiển `sx`, `sy`, bù ngược và bán kính. Bán kính nhìn thấy nội suy từ `r` cũ đến `r` mới và được bù `r/sx / r/sy` nên bo góc không bị bẹt (đây là thuộc tính `border-radius` duy nhất đổi theo khung hình, trên đúng một phần tử đặc; không có width/height/box-shadow/filter).
- Bị ngắt giữa chừng (đổi trạng thái liên tiếp): FLIP tiếp từ cỡ đang THẤY, không giật về cỡ cũ.
- Khung không tự thay đổi cỡ cửa sổ Electron: cửa sổ island đã đủ lớn, khung chỉ nằm trong đó.
- ĐÃ CHẠY THẬT (✅, Electron + Chromium, cửa sổ tạm): kích thước nhìn thấy nội suy đơn điệu tới đích đúng (112×36 ↔ 464×304 ↔ 384×48 ↔ 176×40); chiều cao chữ không đổi (42,4) và bề rộng chữ bằng cỡ đích suốt quá trình; giảm chuyển động (`html[data-motion="reduced"]`) đổi cỡ tức thì, chỉ nội dung fade. Chạy thật phát hiện và đã sửa lỗi lò xo văng ngược do `progress.set(0)` để lại vận tốc âm (nay dùng `jump()`, có test tĩnh chặn).

## API

```ts
chooseView({ arb, widthAvailable, bubbles, profileHidden?, fullscreen?, pinned?, open?: "none"|"peek"|"full", swap?, prev? }): ViewChoice
viewSize(view, { widthAvailable?, heightAvailable?, contentH?, naturalW?, busy?, notchWidth?, panel?, wide? }): { w, h, r }
transitionKind(from, to): "near" | "far";  durationFor(from, to, { reduced?, distancePx? }): number

<IslandFrame view size contentKey? reduced? flatTop? className? clipClassName? frameRef? onClick? onContextMenu?>…</IslandFrame>
<ViewSwitch viewKey reduced? blur?>…</ViewSwitch>
<BubblePair primary secondary onActivate?(a, role) onSwap?() renderBubble?(a, role) reduced? labels? />
<SecondaryChip activity? count? compact? onActivate?(a, e) labels? />
useReducedPref(override?)   // prop > html[data-motion] > prefers-reduced-motion
```

Nhập từ `./island/index` (KHÔNG viết `"./island"`: esbuild và một số công cụ chọn `island.css` trước thư mục `island/`).

## YÊU CẦU CHO NGƯỜI TÍCH HỢP

Mục tiêu: thay `type Mode`/`mode` và cụm `motion.div` + `AnimatePresence` trong `App.tsx` bằng `chooseView` + `IslandFrame`, **giữ nguyên** mọi hành vi đã ổn định (hover/ghim, bắt chuột, peek, notice xin quyền, đo pill). Các `mode === "pill" | "notice" | "expanded"` cũ vẫn còn dùng được: suy ra từ `view`.

**1. Import**
```tsx
import { chooseView, viewSize, VIEW_SIZE } from "../core/island-view";
import type { IslandView } from "../core/m7-types";
import { IslandFrame, BubblePair, SecondaryChip } from "./island/index";
```

**2. State (cạnh các `useState` hiện có)**
```tsx
const [swap, setSwap] = useState(false);
const prevView = useRef<IslandView>("pill");
// Bộ hoạt động đổi thì bỏ đổi-chính-phụ của người dùng.
useEffect(() => setSwap(false), [arb?.primary?.key, arb?.secondary?.key]);
```

**3. Thay dòng `const mode: Mode = ...` (đặt SAU `expanded`, `profDisplay`, `layout`)**
```tsx
const widthAvailable = window.innerWidth - 2 * VIEW_SIZE.edge;
const choice = chooseView({
  arb: arb ?? { overflow: 0, mode: "none", queue: [] },   // ArbiterResult(M4) của snapshot (các hook chạy trước `if (!snap) return null`)
  widthAvailable,
  bubbles: snap?.settings.ui?.bubbles === true,   // fragment `ui` (UiSettings.bubbles); tên trường theo cách snapshot đưa fragment ra; xem lưu ý (a)
  profileHidden: profDisplay === "hidden" || profDisplay === "edge-reveal",
  fullscreen: false,                              // main đã tự ẩn cửa sổ khi toàn màn hình (fullscreen-watch); xem lưu ý (b)
  pinned,
  open: expanded && !pinned ? "full" : "none",    // `expanded` cũ = pinned || hoverOpen…
  swap,
  prev: prevView.current,
});
useEffect(() => { prevView.current = choice.view; }, [choice.view]);
const view = choice.view;
// Mã cũ dùng `mode` để đo/chọn nội dung: giữ nguyên bằng phép suy ra này (bubbles/hidden coi như pill).
const mode: Mode = view === "expanded" ? "expanded" : view === "medium" ? "notice" : "pill";
```
Hành vi tương đương cũ khi `ui.bubbles` tắt và `profileHidden` chỉ ảnh hưởng khi rỗng (ca `ghost` cũ vẫn xử lý bằng lớp `prf-ghost`; nếu muốn ẩn hẳn thì truyền `view === "hidden"` cho `IslandFrame`).

**4. Thay khối tính `size`**
```tsx
const content = {
  widthAvailable, heightAvailable: window.screen?.availHeight || winH,
  contentH, naturalW: pillNat || undefined, busy: !!arb.primary, notchWidth: layout.notchWidth,
  panel: perms.length > 0, wide: tall,
};
const size = viewSize(view, view === "medium" ? { ...content, contentH: noticeH } : content);
```
Xóa các hằng `SIZE`, `even`, `tallMax` tương ứng (hoặc để `tallMax` cho biến CSS `--tall-h`). Xóa `spring`/`fade`/`br` (khung tự lo).

**5. Thay phần dựng khung** (từ `<motion.div ref={boxRef} className="island …" animate=…>` tới `</motion.div>` đóng của nó)
```tsx
<IslandFrame
  frameRef={boxRef}
  view={view}
  size={size}
  reduced={reduce}                                   // `shouldReduceMotion(...)` đã có trong App
  flatTop={!layout.floating}
  contentKey={view === "bubbles" || view === "hidden" ? view : mode}
  clipClassName={`island ${mode}${ghost ? " prf-ghost" : ""}`}   // lớp chủ đề cũ chạy trên cửa sổ nền co giãn
  onClick={onBackground}
  onContextMenu={(e) => { e.preventDefault(); void window.island.invoke("menu:context"); }}
>
  {view === "bubbles" && choice.primary && choice.secondary ? (
    <BubblePair
      primary={choice.primary}
      secondary={choice.secondary}
      onActivate={(a) => openActivity(a)}
      onSwap={() => setSwap((s) => !s)}
      reduced={reduce}
    />
  ) : (
    <div ref={contentRef} className="content">
      {/* nguyên các dòng con hiện có: Pill, InboxBadge, ProfileBadge, MovieEdge, ProgressChips, AgentNotice/Notice, Expanded */}
    </div>
  )}
</IslandFrame>
```
- `contentBox` (căn giữa theo `size.w`) không còn cần: `.iv-comp` đã đúng cỡ đích. Bỏ `style={contentBox}`.
- Ở `view === "expanded"` có thể thêm `choice.chips[0]` ra thành `SecondaryChip` trong Home nếu muốn (không bắt buộc).
- Pill hiện tự vẽ chip phụ (`arb.secondary`) bên phải; giữ nguyên, hoặc thay bằng `<SecondaryChip activity={choice.secondary} count={choice.overflow} compact />`.
- Hit-test `island:hit` đang đọc `boxRef.current.getBoundingClientRect()`: `frameRef` là `.iv-frame` (cỡ ĐÍCH, đứng yên suốt hoạt ảnh), vùng nhận chuột nhảy sang cỡ mới ngay khi đổi trạng thái (khác khung cũ co giãn dần). Nếu cần bám cỡ đang thấy, đo `.iv-clip` (`boxRef.current?.firstElementChild`).
- `useEffect` đo pill (`button.pill`) và đo notice (`.notice`) vẫn đúng vì chúng nằm trong `.content` như cũ.

**6. Lưu ý**
- (a) `DEFAULT_UI_SETTINGS.bubbles` là `true` trong `m7-types.ts`; nếu muốn giữ hành vi cũ khi chưa có UI cài đặt thì truyền `bubbles: false` cho tới khi tab Cài đặt › Giao diện sẵn sàng (luật 2: tính năng mới mặc định tắt/nhẹ nhất).
- (b) Tín hiệu toàn màn hình: hiện do tiến trình chính (`modules/fullscreen-watch`) tự ẩn cửa sổ. Nếu muốn island còn hiện việc khẩn như một pill khi toàn màn hình (đúng 11.1/`island-state.ts`), main phải giữ cửa sổ hiện và đưa cờ `fullscreen` vào snapshot; khi đó truyền `fullscreen: snap.fullscreen`.
- (c) Chuỗi: `labels.ts` tự chứa vi/en (đọc `LangContext`). Muốn gom vào `i18n.ts`: thêm `island: defineNs({ vi: IV_STRINGS.vi, en: IV_STRINGS.en })` vào `NAMESPACES` rồi đổi `useIvLabels` sang `useT()`.
- (d) Bong bóng mặc định chỉ vẽ icon (+ chữ ngắn). Để có ảnh bìa nhạc/vòng xoay agent như Pill, truyền `renderBubble` (cần export `Left`/`Right` hoặc tách một `ActivityGlyph` từ `Pill.tsx`; Pill thuộc vùng ui-island nên chưa làm ở đây).
- (e) `html[data-motion]` phải được đặt bởi nơi áp cài đặt giao diện (đã quy ước trong `tokens.css`); `IslandFrame` còn nhận `reduced` trực tiếp từ App nên không phụ thuộc vào đó.

## Chưa làm / giới hạn (⚠️)

- ⚠️ Chưa nối vào `App.tsx` (đúng phân vùng); đoạn nối ở trên CHƯA được chạy trong app thật, chỉ kiểm lõi + khung bằng test và một harness Electron riêng.
- ⚠️ Chưa có kiểm thử trực quan từng chuyển tiếp (ảnh chụp) — thuộc vùng ui-gates; `IslandFrame` có `data-view`, `data-motion`, `data-kind` để gate bám vào.
- ⚠️ Bong bóng chưa có ảnh bìa/vòng xoay agent như Pill (mục 6d).
- ⚠️ Hoán đổi chính/phụ: bong bóng đổi chỗ bằng `layout="position"` (chỉ dịch chuyển); bề rộng hai bong bóng không nội suy khi đổi vai (chỉ lò xo của khung ngoài).
- ⚠️ `durationFor` là số mô tả, không phải bộ hẹn; thời gian thật do lò xo trong `tokens.ts` (≈ 200–320 ms đo được).
- ⚠️ Chưa thử giảm chuyển động bằng cờ hệ điều hành `prefers-reduced-motion` thật (chỉ qua `data-motion` và prop); nhánh này dùng `useReducedMotion` của motion.
- ⚠️ Chưa đo hiệu năng khung hình khi tỉ lệ FLIP lớn (pill → khung lớn 600×680 ≈ 5–19 lần); tỉ lệ bị kẹp ở 24.
- Không chạy toàn bộ vitest (luật 6); đã chạy `tests/island-views`, `tests/integrate/cross-check.test.ts` (lớp CSS không trùng lõi) và `npm run typecheck`.
