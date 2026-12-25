# Hiệu ứng Venom — Kế hoạch triển khai

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sợi nhớt vươn theo con trỏ khi chuột lại gần viên thuốc thu nhỏ hoặc bóng trợ lý, bật/tắt bằng `features.ui.venom`, không chặn click và không làm đảo giật.

**Architecture:** Đảo (renderer) báo hình thân cho main khi nó đổi. Main giữ một cửa sổ phủ trong suốt, click xuyên, và một bộ hẹn giờ ba mức đọc vị trí chuột. Cửa sổ phủ là một trang canvas 2D riêng chạy mô phỏng dây Verlet; phần tính toán thuần nằm trong `src/core/`.

**Tech Stack:** Electron 45, TypeScript, React 19 (chỉ ở hook của đảo), Vite đa trang, vitest. Không thêm gói npm.

**Spec:** `docs/superpowers/specs/2026-12-25-venom-effect-design.md`

**Phạm vi của kế hoạch này:** mục 1–6, 8–12 của spec và phần công tắc ở mục 7. Nút "Thu thành bóng chat" (nửa sau mục 7) là một hệ con độc lập và nằm trong vùng mã mà một phiên khác đang viết lại (`src/renderer/orb`, `useOrbChat`). Nó sẽ có **kế hoạch riêng**, viết sau khi nhánh `feat/voice-bubble-and-session-fixes` vào `main`.

## Global Constraints

- Làm trong git worktree riêng tách từ `origin/main`, nhánh `feat/venom-effect`. Không checkout, stash, reset hay commit ở thư mục chính `d:\Code\ICS\ICS\Agent_Island\Agent_Island`.
- Số dòng trong kế hoạch này lấy từ `origin/main` tại `fa81a3bf`. Trước mỗi task, mở tệp và tìm theo tên/chuỗi được nêu, không tin số dòng.
- Commit tiếng Việt, dạng `feat(venom): ...` / `test(venom): ...` / `docs: ...`. **Không** thêm dòng `Co-Authored-By`.
- Chạy test bằng `npm run test:win -- <đường dẫn>`. Không dùng `npx vitest` hay `npm test`.
- Không thêm gói npm. Không chép mã từ `venom-button.tsx` của Nexus UI.
- Bốn ngưỡng khoảng cách (px, tính từ mép thân): cảm nhận `150`, vồ `70`, đứt `110`, rút khi đang mò `170`. Lề cửa sổ phủ `170`.
- Mức theo dõi chuột: dừng hẳn / `100` ms (xa) / `16` ms (gần); vào gần ở `400` px, ra xa ở `460` px.
- Trần 60 khung/giây. `dt` kẹp trong `[1/240, 1/30]`.
- `src/core/**` thuần: không `electron`, không DOM, không `Date.now()`/`Math.random()` trực tiếp (nhận từ ngoài).
- Tệp `.css`/`.tsx` mới không có màu viết cứng, không `@keyframes` ngoài transform/opacity. Mã canvas trong `.ts` cũng không viết cứng màu: màu sợi lấy từ báo cáo của đảo, màu vệt bóng lấy từ token `--ai-wash`.
- Tệp dùng chung (`App.tsx`, `preload.ts`, `global.d.ts`, `features/index.ts`, `vite.config.ts`, `tests/rails/**`, `tests/security/**`): chỉ thêm dòng, không sửa dòng có sẵn, nêu rõ trong PR.
- `docs/features.md` ghi trạng thái ⚠️ cho tới khi chạy thật trên máy.
- Viết lại từ mô tả thuật toán trong spec. Nếu có chuyển thể đoạn mã nào từ bản exteestudio (MIT) thì thêm thông báo MIT vào `THIRD_PARTY_NOTICES.md` trong cùng commit.

## Review Focus

1. **Bấm xuyên qua sợi.** Khi sợi đang quấn con trỏ, bấm chuột phải tới được ứng dụng bên dưới. Không test tự động nào chứng minh điều này; Task 10 có bước kiểm tay bắt buộc.
2. **Đảo di chuyển khi đang có sợi** (kéo bóng, trượt bám cạnh 180 ms, đổi màn hình). Sợi phải rút, lớp phủ chỉ dời khi đảo đứng yên. Test ở Task 4 (`đảo đổi vị trí thì ngừng và chỉ đặt lại sau khi đứng yên`).
3. **Báo cáo đầu tiên tới trước khi main đăng ký kênh.** `invoke` bị từ chối; hook phải gửi lại khi main hỏi. Test tĩnh ở Task 5 (feature chứa `"venom:ask"`) và Task 8 (hook nghe `"ask"`); kiểm tay ở Task 10 mục 11.
4. **Chuỗi màu lạ.** Kính mờ trả về dạng `color(srgb r g b / a)`; hai bong bóng trả về `transparent` ở thân. Test ở Task 2 (`opaqueColor`).
5. **Một khung hình trễ dài** (máy bận, cửa sổ vừa hiện). Mô phỏng không được nổ hay để sợi văng ra ngoài canvas. Test ở Task 3 (`dt rất lớn vẫn hữu hạn và trong tầm`).

---

### Task 0: Bản thử để đo (vứt đi)

Spec mục 9. Mã ở task này **không** vào nhánh tính năng; làm trên nhánh `spike/venom-measure` trong cùng worktree, xong thì bỏ nhánh. Chỉ kết quả đo được giữ lại.

**Files:**
- Create (vứt đi): `src/renderer/venom-spike.html`, `src/renderer/venom-spike-main.ts`, vài dòng tạm trong `src/main/index.ts`
- Create (giữ lại): `NOTES/venom-measure.md`

- [ ] **Step 1: Dựng cửa sổ thử**

Một `BrowserWindow` chép từ `src/main/cu/pointer-window.ts:20-32` (bỏ hai dòng `setContentProtection`/`isContentProtected`), 720×215, đặt quanh viên thuốc; main gửi `screen.getCursorScreenPoint()` qua `webContents.send`. Trang vẽ 9 đường cong (5 dày 2,5→1 px, 4 mảnh 0,7 px, mỗi đường 10 điểm) từ mép trên canvas tới con trỏ bằng canvas 2D, có trần 60 khung/giây, in ra console thời gian vẽ trung bình và tỉ lệ khung trễ (> 25 ms).

- [ ] **Step 2: Đo và ghi `NOTES/venom-measure.md`**

Chạy `npm run build && npx electron .` (bản build, không phải dev). Ghi từng mục kèm số:

| # | Câu hỏi | Cách đo | Ngưỡng |
|---|---|---|---|
| 1 | Lớp phủ giữ được **dưới** đảo không? | Tạo lớp phủ trước rồi `island.moveTop()`; bấm, mở/thu đảo, đổi cửa sổ 20 lần, quan sát | ổn định 20/20 thì chọn "dưới", ngược lại "trên" |
| 2 | `showInactive()` trên cửa sổ trong suốt có nháy không? | Ẩn/hiện 20 lần, quay màn hình | có nháy thì chọn "luôn hiện, canvas trống" |
| 3 | Cửa sổ phủ hiện sẵn, không vẽ: CPU tăng thêm? | `npm run perf` với và không có cửa sổ | ≤ 0,15% một lõi |
| 4 | Vẽ 9 sợi, cửa sổ 720×215 và 430×430 | số in ra console + `npm run perf` khi rê chuột liên tục 60 giây | ≤ 4 ms/khung, ≥ 95% đúng hạn, tăng thêm ≤ 12% một lõi |
| 5 | Hẹn giờ 100 ms và 16 ms gọi `getCursorScreenPoint` | `npm run perf` | 100 ms: ≤ 0,15% một lõi |
| 6 | Chuỗi `getComputedStyle(.iv-clip).backgroundColor` khi bật kính mờ | DevTools của đảo | ghi nguyên chuỗi |
| 7 | Đường kính quả cầu thấy được của `VoiceSphere` trong hộp 90 px | chụp màn hình bóng chat, đo | ghi số px (làm tròn chẵn) |

- [ ] **Step 3: Ra quyết định và dừng nếu cần**

Ghi vào cuối `NOTES/venom-measure.md` ba giá trị mà các task sau dùng: `STACK = "below" | "above"`, `KEEP_SHOWN = true | false`, `SPHERE_D = <số>`. Nếu mục 4 không đạt: thử lần lượt bỏ tơ ngang (không áp dụng ở bản thử), bớt còn 5 sợi, 30 khung/giây, mật độ điểm ảnh 1; ghi bậc đạt được. **Nếu vẫn không đạt, dừng và báo người đặt hàng. Không làm Task 1.**

- [ ] **Step 4: Giữ kết quả, bỏ mã**

```bash
git checkout -b feat/venom-effect origin/main
git checkout spike/venom-measure -- NOTES/venom-measure.md
git add NOTES/venom-measure.md
git commit -m "docs(venom): số đo bản thử lớp phủ và chi phí vẽ"
git branch -D spike/venom-measure
```

---

### Task 1: Hình học thân (`src/core/venom-geometry.ts`)

**Files:**
- Create: `src/core/venom-geometry.ts`
- Test: `tests/venom/geometry.test.ts`

**Interfaces:**
- Produces:

```ts
export interface VenomPoint { x: number; y: number }
export interface VenomRect { x: number; y: number; w: number; h: number }
/** Hình chữ nhật bo góc. r được kẹp về [0, min(w,h)/2]. Tròn khi w === h === 2r. */
export interface VenomBody extends VenomRect { r: number }
export function perimeter(b: VenomBody): number;
/** s đo theo chiều kim đồng hồ từ điểm (x + r, y), tự cuộn vòng. (nx, ny) là pháp tuyến đơn vị hướng ra ngoài. */
export function pointAt(b: VenomBody, s: number): { x: number; y: number; nx: number; ny: number };
/** dist âm khi p ở trong thân. */
export function nearest(b: VenomBody, p: VenomPoint): { s: number; dist: number };
/** Hiệu cung có dấu ngắn nhất từ `from` tới `to`, trong (-P/2, P/2]. */
export function loopDiff(b: VenomBody, from: number, to: number): number;
/** Chỉ số thân gần p nhất; -1 nếu mảng rỗng. */
export function nearestBody(bodies: readonly VenomBody[], p: VenomPoint): number;
export function inRects(rects: readonly VenomRect[], p: VenomPoint): boolean;
```

- [ ] **Step 1: Viết test (thất bại)**

```ts
import { describe, expect, it } from "vitest";
import { inRects, loopDiff, nearest, nearestBody, perimeter, pointAt, type VenomBody } from "../../src/core/venom-geometry";

const PILL: VenomBody = { x: 100, y: 8, w: 112, h: 36, r: 18 };
const ORB: VenomBody = { x: 0, y: 0, w: 60, h: 60, r: 30 };
const TALL: VenomBody = { x: 0, y: 0, w: 200, h: 48, r: 18 }; // cỡ chữ 200%: r < h/2

describe("hình học thân venom", () => {
  it("chu vi: viên thuốc = 2*(w-2r) + 2*pi*r; tròn = 2*pi*r; bo góc nhỏ có thêm hai cạnh đứng", () => {
    expect(perimeter(PILL)).toBeCloseTo(2 * 76 + 2 * Math.PI * 18, 6);
    expect(perimeter(ORB)).toBeCloseTo(2 * Math.PI * 30, 6);
    expect(perimeter(TALL)).toBeCloseTo(2 * 164 + 2 * 12 + 2 * Math.PI * 18, 6);
  });
  it("pointAt(0) là đầu cạnh trên, pháp tuyến hướng lên; nửa chu vi là điểm đối xứng", () => {
    expect(pointAt(PILL, 0)).toMatchObject({ x: 118, y: 8, nx: 0, ny: -1 });
    const half = pointAt(PILL, perimeter(PILL) / 2);
    expect(half.x).toBeCloseTo(194, 6); expect(half.y).toBeCloseTo(44, 6); expect(half.ny).toBeCloseTo(1, 6);
  });
  it("pointAt cuộn vòng với s âm và s lớn hơn chu vi", () => {
    const P = perimeter(PILL);
    expect(pointAt(PILL, -10).x).toBeCloseTo(pointAt(PILL, P - 10).x, 6);
    expect(pointAt(PILL, P + 5).y).toBeCloseTo(pointAt(PILL, 5).y, 6);
  });
  it("nearest: dưới giữa viên thuốc 50 px cho dist 50; trong thân cho dist âm; ngoài góc đo theo cung", () => {
    expect(nearest(PILL, { x: 156, y: 94 }).dist).toBeCloseTo(50, 6);
    expect(nearest(PILL, { x: 156, y: 26 }).dist).toBeLessThan(0);
    expect(nearest(ORB, { x: 30 + 80, y: 30 }).dist).toBeCloseTo(50, 6);
  });
  it("nearest().s khớp với pointAt: điểm trả về cách p đúng bằng dist", () => {
    for (const p of [{ x: 300, y: 100 }, { x: 60, y: 0 }, { x: 156, y: 200 }, { x: -40, y: 30 }]) {
      for (const b of [PILL, ORB, TALL]) {
        const n = nearest(b, p), q = pointAt(b, n.s);
        expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(Math.abs(n.dist), 4);
      }
    }
  });
  it("loopDiff đi đường ngắn qua điểm nối 0/P", () => {
    const P = perimeter(PILL);
    expect(loopDiff(PILL, P - 5, 5)).toBeCloseTo(10, 6);
    expect(loopDiff(PILL, 5, P - 5)).toBeCloseTo(-10, 6);
  });
  it("r lớn hơn nửa cạnh ngắn được kẹp lại, không ra NaN", () => {
    const b = { x: 0, y: 0, w: 40, h: 20, r: 99 };
    expect(Number.isFinite(perimeter(b))).toBe(true);
    expect(perimeter(b)).toBeCloseTo(2 * 20 + 2 * Math.PI * 10, 6);
  });
  it("nearestBody chọn bong bóng gần hơn; mảng rỗng trả -1", () => {
    const a: VenomBody = { x: 0, y: 0, w: 128, h: 36, r: 18 }, b: VenomBody = { x: 136, y: 0, w: 36, h: 36, r: 18 };
    expect(nearestBody([a, b], { x: 160, y: 80 })).toBe(1);
    expect(nearestBody([], { x: 0, y: 0 })).toBe(-1);
  });
  it("inRects: mép tính là trong", () => {
    expect(inRects([{ x: 0, y: 0, w: 10, h: 10 }], { x: 10, y: 10 })).toBe(true);
    expect(inRects([{ x: 0, y: 0, w: 10, h: 10 }], { x: 11, y: 5 })).toBe(false);
  });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/geometry.test.ts`
Expected: FAIL, không tìm thấy module `venom-geometry`.

- [ ] **Step 3: Viết `src/core/venom-geometry.ts`** theo chữ ký ở trên

Chu vi gồm tám đoạn theo thứ tự kim đồng hồ: cạnh trên (`w-2r`), cung phải-trên, cạnh phải (`h-2r`), cung phải-dưới, cạnh dưới, cung trái-dưới, cạnh trái, cung trái-trên. `nearest` kẹp p vào hình chữ nhật lõi (thân co vào `r`), rồi `dist = hypot(p - lõi) - r`; khi p nằm trong lõi thì `dist = -(r + khoảng cách tới mép lõi gần nhất)`.

- [ ] **Step 4: Chạy, xác nhận đạt**

Run: `npm run test:win -- tests/venom/geometry.test.ts`
Expected: PASS, 9 test.

- [ ] **Step 5: Commit**

```bash
git add src/core/venom-geometry.ts tests/venom/geometry.test.ts
git commit -m "feat(venom): hình học thân bo góc cho gốc sợi"
```

---

### Task 2: Giao thức và điều kiện (`src/core/venom-scene.ts`)

**Files:**
- Create: `src/core/venom-scene.ts`
- Test: `tests/venom/scene.test.ts`

**Interfaces:**
- Consumes: `VenomBody`, `VenomRect`, `VenomPoint`, `nearest` từ Task 1.
- Produces:

```ts
export const VENOM = { sense: 150, reach: 70, release: 110, seekExit: 170, halo: 170, nearIn: 400, nearOut: 460, farMs: 100, nearMs: 16, settleMs: 250 } as const;
export type VenomKind = "pill" | "orb";
/** Đảo gửi lên main. Toạ độ là px trong vùng nội dung của cửa sổ đảo. */
export interface VenomReport { kind: VenomKind; bodies: VenomBody[]; color: string; avoid: VenomRect[]; eligible: boolean }
/** Main gửi xuống lớp phủ. Toạ độ là px trong cửa sổ phủ. */
export interface VenomScene { kind: VenomKind; bodies: VenomBody[]; color: string; avoid: VenomRect[]; active: boolean }
export function parseVenomReport(v: unknown): VenomReport | null;
export function sameVenomReport(a: VenomReport | null, b: VenomReport | null): boolean;
/** Trả "rgb(r g b)" đục, hoặc null nếu không đọc được hay hoàn toàn trong suốt. */
export function opaqueColor(css: string): string | null;
export interface VenomGate { on: boolean; mode: "pill" | "notice" | "expanded"; orbPhase: string; orbReason: "none" | "live" | "chat" | "assistant-unpinned" | "user" | "game" | "fullscreen" | "cu"; flipping: boolean; dragging: boolean; reduced: boolean; saving: boolean; forcedColors: boolean; ghost: boolean; hidden: boolean; cuBusy: boolean }
export function venomEligible(g: VenomGate): boolean;
export function venomKind(g: Pick<VenomGate, "orbPhase">): VenomKind;
/** Hình bao các thân (toạ độ màn hình) nới `halo`, cắt gọn trong `display`. null nếu không có thân. */
export function overlayBounds(bodies: readonly VenomBody[], display: VenomRect, halo?: number): VenomRect | null;
export function shift<T extends VenomRect>(r: T, dx: number, dy: number): T;
export function distToBodies(bodies: readonly VenomBody[], p: VenomPoint): number;
```

- [ ] **Step 1: Viết test (thất bại)**

```ts
import { describe, expect, it } from "vitest";
import { VENOM, distToBodies, opaqueColor, overlayBounds, parseVenomReport, sameVenomReport, venomEligible, venomKind, type VenomGate } from "../../src/core/venom-scene";

const OK: VenomGate = { on: true, mode: "pill", orbPhase: "off", orbReason: "none", flipping: false, dragging: false, reduced: false, saving: false, forcedColors: false, ghost: false, hidden: false, cuBusy: false };
const R = { kind: "pill", bodies: [{ x: 274, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [], eligible: true };

describe("ngưỡng", () => {
  it("giữ đúng số của spec", () => {
    expect(VENOM).toMatchObject({ sense: 150, reach: 70, release: 110, seekExit: 170, halo: 170, nearIn: 400, nearOut: 460, farMs: 100, nearMs: 16 });
  });
});
describe("parseVenomReport", () => {
  it("nhận báo cáo hợp lệ", () => expect(parseVenomReport(R)).toEqual(R));
  it("từ chối: không phải object, kind lạ, hơn 2 thân, hơn 8 vùng tránh, số không hữu hạn, kích thước âm, khóa thừa", () => {
    for (const bad of [null, [], "x", { ...R, kind: "blob" }, { ...R, bodies: [R.bodies[0], R.bodies[0], R.bodies[0]] }, { ...R, avoid: Array(9).fill({ x: 0, y: 0, w: 1, h: 1 }) },
      { ...R, bodies: [{ ...R.bodies[0], x: NaN }] }, { ...R, bodies: [{ ...R.bodies[0], w: -1 }] }, { ...R, extra: 1 }, { ...R, eligible: "yes" }])
      expect(parseVenomReport(bad)).toBeNull();
  });
  it("từ chối màu dài quá 64 ký tự hoặc chứa ký tự ngoài [\\w\\s.,()%/#-]", () => {
    expect(parseVenomReport({ ...R, color: "x".repeat(65) })).toBeNull();
    expect(parseVenomReport({ ...R, color: "url(javascript:1)" })).toBeNull();
    expect(parseVenomReport({ ...R, color: "red;}" })).toBeNull();
  });
  it("eligible với 0 thân bị hạ thành không đủ điều kiện", () => expect(parseVenomReport({ ...R, bodies: [] })?.eligible).toBe(false));
});
describe("sameVenomReport", () => {
  it("lệch dưới 0,5 px coi là giống; đổi màu hay eligible là khác", () => {
    const a = parseVenomReport(R)!;
    expect(sameVenomReport(a, { ...a, bodies: [{ ...a.bodies[0]!, x: 274.3 }] })).toBe(true);
    expect(sameVenomReport(a, { ...a, bodies: [{ ...a.bodies[0]!, x: 276 }] })).toBe(false);
    expect(sameVenomReport(a, { ...a, color: "rgb(4 5 12)" })).toBe(false);
    expect(sameVenomReport(a, { ...a, eligible: false })).toBe(false);
    expect(sameVenomReport(null, a)).toBe(false);
  });
});
describe("opaqueColor", () => {
  it("bỏ alpha ở mọi dạng Chromium trả về", () => {
    expect(opaqueColor("rgb(4, 5, 12)")).toBe("rgb(4 5 12)");
    expect(opaqueColor("rgba(0, 0, 0, 0.72)")).toBe("rgb(0 0 0)");
    expect(opaqueColor("color(srgb 0.0157 0.0196 0.0471 / 0.72)")).toBe("rgb(4 5 12)");
    expect(opaqueColor(" #04050c ")).toBe("rgb(4 5 12)");
    expect(opaqueColor("#000")).toBe("rgb(0 0 0)");
  });
  it("trong suốt hoàn toàn hoặc không đọc được thì null", () => {
    for (const s of ["transparent", "rgba(0, 0, 0, 0)", "color(srgb 0 0 0 / 0)", "", "Canvas", "var(--bg)"]) expect(opaqueColor(s)).toBeNull();
  });
});
describe("venomEligible", () => {
  it("viên thuốc đứng yên, công tắc bật: đủ điều kiện", () => expect(venomEligible(OK)).toBe(true));
  it("mỗi điều kiện chặn đều tắt được", () => {
    for (const k of ["flipping", "dragging", "reduced", "saving", "forcedColors", "ghost", "hidden", "cuBusy"] as const) expect(venomEligible({ ...OK, [k]: true }), k).toBe(false);
    expect(venomEligible({ ...OK, on: false })).toBe(false);
    expect(venomEligible({ ...OK, mode: "notice" })).toBe(false);
    expect(venomEligible({ ...OK, mode: "expanded" })).toBe(false);
  });
  it("bóng: chỉ pha 'orb'; bóng vì trò chơi, toàn màn hình hay điều khiển máy thì không", () => {
    const orb = { ...OK, orbPhase: "orb", orbReason: "chat" as const };
    expect(venomEligible(orb)).toBe(true);
    expect(venomKind(orb)).toBe("orb");
    for (const p of ["shrink", "fadeout", "entering", "leaving", "restoring", "grow"]) expect(venomEligible({ ...orb, orbPhase: p }), p).toBe(false);
    for (const r of ["game", "fullscreen", "cu"] as const) expect(venomEligible({ ...orb, orbReason: r }), r).toBe(false);
    for (const r of ["live", "assistant-unpinned", "user"] as const) expect(venomEligible({ ...orb, orbReason: r }), r).toBe(true);
  });
});
describe("overlayBounds", () => {
  const D = { x: 0, y: 0, w: 1920, h: 1080 };
  it("viên thuốc sát mép trên: nới 170 mỗi phía, cắt ở mép màn hình", () => {
    expect(overlayBounds([{ x: 904, y: 8, w: 112, h: 36, r: 18 }], D)).toEqual({ x: 734, y: 0, w: 452, h: 214 });
  });
  it("hai bong bóng: bao cả hai", () => {
    expect(overlayBounds([{ x: 800, y: 8, w: 128, h: 36, r: 18 }, { x: 936, y: 8, w: 36, h: 36, r: 18 }], D)).toEqual({ x: 630, y: 0, w: 512, h: 214 });
  });
  it("bóng ở góc dưới phải màn hình phụ: không tràn sang màn hình khác", () => {
    expect(overlayBounds([{ x: 3776, y: 998, w: 60, h: 60, r: 30 }], { x: 1920, y: 0, w: 1920, h: 1080 })).toEqual({ x: 3606, y: 828, w: 234, h: 252 });
  });
  it("không có thân thì null", () => expect(overlayBounds([], D)).toBeNull());
});
describe("distToBodies", () => {
  it("lấy thân gần nhất; không có thân trả Infinity", () => {
    expect(distToBodies([{ x: 0, y: 0, w: 60, h: 60, r: 30 }], { x: 130, y: 30 })).toBeCloseTo(70, 6);
    expect(distToBodies([], { x: 0, y: 0 })).toBe(Infinity);
  });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/scene.test.ts`
Expected: FAIL, không tìm thấy module `venom-scene`.

- [ ] **Step 3: Viết `src/core/venom-scene.ts`** theo chữ ký ở trên

`parseVenomReport` theo khuôn `parseOrbReport` (`src/core/orb-report.ts`): chỉ nhận object thuần, đúng năm khóa. `venomEligible`: `on && !flipping && !dragging && !reduced && !saving && !forcedColors && !ghost && !hidden && !cuBusy`, và hoặc (`orbPhase === "off"` và `mode === "pill"`), hoặc (`orbPhase === "orb"` và `orbReason` không thuộc `game`/`fullscreen`/`cu`). `venomKind`: `"orb"` khi `orbPhase !== "off"`.

- [ ] **Step 4: Chạy, xác nhận đạt**

Run: `npm run test:win -- tests/venom/scene.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/core/venom-scene.ts tests/venom/scene.test.ts
git commit -m "feat(venom): giao thức báo thân, điều kiện bật và vùng phủ"
```

---

### Task 3: Máy trạng thái và mô phỏng (`src/core/venom-sim.ts`)

**Files:**
- Create: `src/core/venom-sim.ts`
- Test: `tests/venom/sim.test.ts`

**Interfaces:**
- Consumes: Task 1 (`VenomBody`, `VenomPoint`, `VenomRect`, `nearest`, `pointAt`, `loopDiff`, `perimeter`), Task 2 (`VENOM`).
- Produces:

```ts
export type VenomPhase = "idle" | "seek" | "grab" | "snap" | "retract";
/** live = có con trỏ, không ở vùng tránh, cảnh đang active. settled = mọi sợi đã co hết. */
export function nextPhase(prev: VenomPhase, i: { d: number; live: boolean; settled: boolean }): VenomPhase;
export interface VenomCount { thick: number; hairs: number; webs: boolean }
export const VENOM_PILL: VenomCount; // { thick: 5, hairs: 4, webs: true }
export const VENOM_ORB: VenomCount;  // { thick: 4, hairs: 3, webs: true }
export const VENOM_POINTS = 10;
export interface VenomStrand { hair: boolean; pts: Float32Array /* x0,y0,x1,y1,... dài 2*VENOM_POINTS */; rad: Float32Array /* dài VENOM_POINTS */ }
export interface VenomSpike { x: number; y: number; nx: number; ny: number; len: number; base: number }
export interface VenomWeb { ax: number; ay: number; bx: number; by: number }
export interface VenomMound { x: number; y: number; nx: number; ny: number; height: number; width: number }
export interface VenomSim {
  readonly phase: VenomPhase;
  readonly strands: readonly VenomStrand[];
  readonly webs: readonly VenomWeb[];
  readonly spikes: readonly VenomSpike[];
  readonly mound: VenomMound | null;
  /** Hình bao mọi thứ sẽ vẽ, đã nới 6 px; null khi không có gì để vẽ. */
  bounds(): VenomRect | null;
  /** true khi phase là idle và không còn gai: vòng vẽ được phép dừng. */
  atRest(): boolean;
  step(i: { dt: number; t: number; body: VenomBody; cursor: VenomPoint | null; live: boolean; room: VenomRect }): void;
}
export function createVenom(count: VenomCount, rand: () => number): VenomSim;
```

`room` là hình chữ nhật canvas: gai và sợi không được vẽ ra ngoài nó.

- [ ] **Step 1: Viết test (thất bại)**

```ts
import { describe, expect, it } from "vitest";
import { VENOM_ORB, VENOM_PILL, VENOM_POINTS, createVenom, nextPhase, type VenomSim } from "../../src/core/venom-sim";
import type { VenomBody } from "../../src/core/venom-geometry";

const BODY: VenomBody = { x: 170, y: 8, w: 112, h: 36, r: 18 };
const ROOM = { x: 0, y: 0, w: 452, h: 214 };
const rng = (seed = 1) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const run = (s: VenomSim, sec: number, cursor: { x: number; y: number } | null, live = true, t0 = 0, dt = 1 / 60) => {
  let t = t0; for (let i = 0; i < Math.round(sec / dt); i++) { t += dt; s.step({ dt, t, body: BODY, cursor, live, room: ROOM }); } return t;
};
const below = (d: number) => ({ x: 226, y: 44 + d }); // cách mép dưới thân d px

describe("nextPhase", () => {
  it("idle -> seek dưới 150; không live thì đứng yên", () => {
    expect(nextPhase("idle", { d: 149, live: true, settled: true })).toBe("seek");
    expect(nextPhase("idle", { d: 150, live: true, settled: true })).toBe("idle");
    expect(nextPhase("idle", { d: 10, live: false, settled: true })).toBe("idle");
  });
  it("seek: dưới 70 thì vồ; trên 170 hoặc mất live thì rút êm; 150..170 vẫn mò", () => {
    expect(nextPhase("seek", { d: 69, live: true, settled: false })).toBe("grab");
    expect(nextPhase("seek", { d: 160, live: true, settled: false })).toBe("seek");
    expect(nextPhase("seek", { d: 171, live: true, settled: false })).toBe("retract");
    expect(nextPhase("seek", { d: 100, live: false, settled: false })).toBe("retract");
  });
  it("grab: trên 110 thì đứt; mất live thì rút êm, không đứt", () => {
    expect(nextPhase("grab", { d: 110, live: true, settled: false })).toBe("grab");
    expect(nextPhase("grab", { d: 111, live: true, settled: false })).toBe("snap");
    expect(nextPhase("grab", { d: 300, live: false, settled: false })).toBe("retract");
  });
  it("snap chạy hết rồi mới về idle; retract quay lại seek nếu chuột trở lại", () => {
    expect(nextPhase("snap", { d: 20, live: true, settled: false })).toBe("snap");
    expect(nextPhase("snap", { d: 20, live: true, settled: true })).toBe("idle");
    expect(nextPhase("retract", { d: 100, live: true, settled: false })).toBe("seek");
    expect(nextPhase("retract", { d: 500, live: true, settled: true })).toBe("idle");
  });
});

describe("mô phỏng", () => {
  it("số sợi: viên thuốc 5 dày + 4 tơ, bóng 4 + 3, mỗi sợi 10 điểm", () => {
    const p = createVenom(VENOM_PILL, rng()); run(p, 0.5, below(100));
    expect(p.strands.filter((s) => !s.hair)).toHaveLength(5);
    expect(p.strands.filter((s) => s.hair)).toHaveLength(4);
    expect(p.strands[0]!.pts).toHaveLength(2 * VENOM_POINTS);
    const o = createVenom(VENOM_ORB, rng()); run(o, 0.5, below(100));
    expect(o.strands).toHaveLength(7);
  });
  it("mới tạo và chuột ở xa: nghỉ, không có gì để vẽ", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(400));
    expect(s.phase).toBe("idle"); expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull(); expect(s.strands).toHaveLength(0);
  });
  it("mò: sợi mọc ra nhưng đầu sợi chưa tới con trỏ; có chỗ phồng", () => {
    const s = createVenom(VENOM_PILL, rng()); const c = below(110); run(s, 1.5, c);
    expect(s.phase).toBe("seek"); expect(s.mound).not.toBeNull();
    for (const st of s.strands) { const tx = st.pts[2 * VENOM_POINTS - 2]!, ty = st.pts[2 * VENOM_POINTS - 1]!; expect(Math.hypot(tx - c.x, ty - c.y)).toBeGreaterThan(8); }
  });
  it("vồ: sau 0,6 giây mọi đầu sợi dày nằm trong 8 px quanh con trỏ; có tơ ngang", () => {
    const s = createVenom(VENOM_PILL, rng()); const c = below(50); run(s, 1, below(100)); run(s, 0.6, c, true, 1);
    expect(s.phase).toBe("grab"); expect(s.webs.length).toBeGreaterThan(0);
    for (const st of s.strands.filter((x) => !x.hair)) { const tx = st.pts[2 * VENOM_POINTS - 2]!, ty = st.pts[2 * VENOM_POINTS - 1]!; expect(Math.hypot(tx - c.x, ty - c.y)).toBeLessThanOrEqual(8); }
  });
  it("sợi thuôn: bán kính gốc sợi dày trong 1,5..3,2 px, đầu sợi dưới 1,5 px; kéo dãn thì mảnh hơn", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    const near = s.strands.find((x) => !x.hair)!.rad[0]!;
    expect(near).toBeGreaterThanOrEqual(1.5); expect(near).toBeLessThanOrEqual(3.2);
    expect(s.strands.find((x) => !x.hair)!.rad[VENOM_POINTS - 1]!).toBeLessThan(1.5);
    run(s, 0.5, below(105), true, 1.6);
    expect(s.strands.find((x) => !x.hair)!.rad[0]!).toBeLessThan(near);
  });
  it("đứt: có gai (tối đa 5, dài 5..12), rồi mọi thứ lặn hết trong 2,5 giây", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1); run(s, 0.1, below(140), true, 1.6);
    expect(s.phase).toBe("snap");
    run(s, 0.4, below(400), true, 1.7);
    expect(s.spikes.length).toBeGreaterThan(0); expect(s.spikes.length).toBeLessThanOrEqual(5);
    for (const k of s.spikes) { expect(k.len).toBeGreaterThanOrEqual(0); expect(k.len).toBeLessThanOrEqual(12); }
    run(s, 2.5, below(400), true, 2.1);
    expect(s.atRest()).toBe(true); expect(s.bounds()).toBeNull();
  });
  it("gai ở mép trên không vượt khỏi room (chỉ có 8 px tới mép màn hình)", () => {
    const s = createVenom(VENOM_PILL, rng(7)); const above = { x: 226, y: 2 };
    run(s, 1, above); run(s, 0.1, { x: 226, y: 200 }, true, 1); run(s, 0.4, { x: 226, y: 400 }, true, 1.1);
    for (const k of s.spikes) expect(k.y + k.ny * k.len).toBeGreaterThanOrEqual(ROOM.y);
  });
  it("mất live khi đang giữ: rút êm, không gai, về nghỉ trong 0,5 giây", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    run(s, 0.05, below(50), false, 1.6); expect(s.phase).toBe("retract");
    run(s, 0.5, null, false, 1.65); expect(s.spikes).toHaveLength(0); expect(s.atRest()).toBe(true);
  });
  it("chuột nằm trong thân: đầu sợi kẹp trên mép thân, không chui vào trong", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1); run(s, 0.6, { x: 226, y: 26 }, true, 1.6);
    for (const st of s.strands) { const ty = st.pts[2 * VENOM_POINTS - 1]!; expect(ty).toBeGreaterThanOrEqual(BODY.y - 1); const tx = st.pts[2 * VENOM_POINTS - 2]!; const inside = tx > BODY.x + 2 && tx < BODY.x + BODY.w - 2 && ty > BODY.y + 2 && ty < BODY.y + BODY.h - 2; expect(inside).toBe(false); }
  });
  it("dt rất lớn vẫn hữu hạn và trong tầm (kẹp về 1/30 giây)", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100));
    s.step({ dt: 5, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    s.step({ dt: 0, t: 6, body: BODY, cursor: below(50), live: true, room: ROOM });
    for (const st of s.strands) for (const v of st.pts) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThan(-50); expect(v).toBeLessThan(600); }
  });
  it("bounds() bao mọi điểm sợi và nằm trong room", () => {
    const s = createVenom(VENOM_PILL, rng()); run(s, 1, below(100)); run(s, 0.6, below(50), true, 1);
    const b = s.bounds()!;
    for (const st of s.strands) for (let i = 0; i < VENOM_POINTS; i++) { expect(st.pts[2 * i]!).toBeGreaterThanOrEqual(b.x); expect(st.pts[2 * i + 1]!).toBeLessThanOrEqual(b.y + b.h); }
    expect(b.x).toBeGreaterThanOrEqual(ROOM.x); expect(b.y + b.h).toBeLessThanOrEqual(ROOM.y + ROOM.h);
  });
  it("cùng hạt giống cho cùng kết quả", () => {
    const a = createVenom(VENOM_PILL, rng(3)), b = createVenom(VENOM_PILL, rng(3)); run(a, 1.2, below(90)); run(b, 1.2, below(90));
    expect(Array.from(a.strands[0]!.pts)).toEqual(Array.from(b.strands[0]!.pts));
  });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/sim.test.ts`
Expected: FAIL, không tìm thấy module `venom-sim`.

- [ ] **Step 3: Viết `src/core/venom-sim.ts`**

Dùng mô hình ở spec mục 6 "Mô hình chuyển động". Các lựa chọn mà test và chữ ký chưa xác định:

- Sợi sinh ra khi vào `seek`, bị bỏ khi về `idle`. Thứ tự xen kẽ dày/tơ; độ xòe của gốc dọc chu vi = `(k/(n-1)*2-1) * min(perimeter/4, 46)` quanh `nearest(body, cursor).s`; gốc trượt về đích theo `loopDiff * min(1, dt*6)` (`dt*1.5` khi `snap`).
- Đầu sợi khi `grab` nhắm vào `cursor + offset_k`, `offset_k` nằm trên vòng bán kính 5 px, chia đều theo chỉ số sợi dày; sợi tơ nhắm thẳng con trỏ.
- Chuột trong thân (`nearest().dist <= 0`): đích của đầu sợi là `pointAt(body, nearest().s)`.
- Bán kính: sợi dày `w*(2.6 - 1.7*f)*thin*grow`, `w` ngẫu nhiên trong `[0.8, 1.15]`, `f = i/(n-1)`, `thin = 1 - 0.5*min(1, d/110)` khi giữ; tối thiểu 0,5. Sợi tơ cố định 0,35.
- Gai: một gai cho mỗi gốc sợi dày khi vào `snap`, tối đa 5, dài `5 + rand*7`, sống `1.1 + rand*0.6` giây; `len` theo đường bao: lên trong 15% đầu, giữ tới 45%, rồi lặn. Cắt `len` để `y + ny*len` (và tương tự theo x) không ra khỏi `room`.
- Tơ ngang: chỉ khi `count.webs` và pha `grab` đã qua 0,3 giây; một đoạn cho mỗi cặp sợi kề nhau, nối điểm chỉ số 4 của sợi này với điểm 5 của sợi kia.
- Chỗ phồng: lò xo `v += ((target - h)*150 - v*9)*dt`, `target = 3 + 9*mức gần` khi mò, `5 + 10*min(1, d/110)` khi giữ, 0 khi khác; vào `snap` thì `v -= 90`. `mound` là null khi `|h| < 0.3` và `|v| < 1`.

- [ ] **Step 4: Chạy, xác nhận đạt**

Run: `npm run test:win -- tests/venom/sim.test.ts`
Expected: PASS.

- [ ] **Step 5: Kiểm cổng lõi và commit**

Run: `npm run gate:core`
Expected: không báo `venom-geometry`, `venom-scene`, `venom-sim` thiếu test.

```bash
git add src/core/venom-sim.ts tests/venom/sim.test.ts
git commit -m "feat(venom): máy trạng thái và mô phỏng dây cho sợi"
```

---

### Task 4: Bộ điều khiển phía main, không dính Electron (`src/main/venom/controller.ts`)

**Files:**
- Create: `src/main/venom/controller.ts`
- Test: `tests/venom/controller.test.ts`

**Interfaces:**
- Consumes: Task 2 (`VENOM`, `VenomReport`, `VenomScene`, `overlayBounds`, `shift`, `distToBodies`, `sameVenomReport`).
- Produces:

```ts
export interface VenomWin { bounds(r: { x: number; y: number; width: number; height: number }): void; show(): void; hide(): void; scene(s: VenomScene): void; cursor(p: { x: number; y: number } | null): void; destroy(): void; alive(): boolean }
export interface VenomEnv {
  open(): VenomWin | null;                                   // tạo cửa sổ phủ; null nếu không tạo được
  cursor(): { x: number; y: number };                        // DIP màn hình
  island(): { x: number; y: number; width: number; height: number } | null; // getContentBounds của đảo; null nếu đảo chết hoặc đang ẩn
  display(r: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } | null; // bounds của màn hình chứa r
  locked(): boolean;                                         // máy khóa hoặc đang ngủ
  keepShown: boolean;                                        // KEEP_SHOWN từ NOTES/venom-measure.md
  setTimer(fn: () => void, ms: number): unknown; clearTimer(h: unknown): void;
}
export interface VenomController {
  setEnabled(on: boolean): void;
  report(r: VenomReport | null): void;   // null = đảo không còn gì để báo
  refresh(): void;                       // đảo hiện/ẩn/dời, khóa/mở máy
  dispose(): void;
  readonly tier: "off" | "far" | "near";
}
export function createVenomController(env: VenomEnv): VenomController;
```

Hành vi phải có:

- Tắt (`setEnabled(false)`), hoặc `dispose()`: hủy cửa sổ, không còn hẹn giờ.
- Bật nhưng chưa có báo cáo `eligible`, hoặc `island()` null, hoặc `locked()`: không hẹn giờ; nếu có cửa sổ thì gửi `scene` với `active:false` và `cursor(null)`.
- Đủ điều kiện: tạo cửa sổ nếu chưa có, đặt `bounds` theo `overlayBounds`, gửi `scene` (toạ độ đã trừ gốc cửa sổ phủ), chạy hẹn giờ mức `far` (100 ms). Mỗi nhịp đo `distToBodies`; dưới 400 chuyển `near` (16 ms) và gửi `cursor` mỗi nhịp; trên 460 về `far` và gửi `cursor(null)` một lần.
- Mỗi nhịp so `island()` với lần trước. Nếu đổi: gửi `active:false`, không đặt lại `bounds`; chỉ khi `island()` giữ nguyên đủ `VENOM.settleMs` (250 ms) mới đặt `bounds` mới và gửi `active:true`.
- Báo cáo trùng (`sameVenomReport`) không gây lệnh nào xuống cửa sổ.
- `env.keepShown` true: `show()` một lần khi tạo, không bao giờ `hide()`. False: `show()` khi lên `near`, `hide()` 600 ms sau khi rời `near`.

- [ ] **Step 1: Viết test (thất bại)**

Theo khuôn `tests/cu/pointer-port.test.ts`: env giả với đồng hồ giả tự viết (`advance(ms)` chạy các hẹn giờ tới hạn), đếm `pending()`, ghi lại mọi lệnh vào một mảng `log`.

```ts
import { describe, expect, it } from "vitest";
import { createVenomController, type VenomEnv } from "../../src/main/venom/controller";
import type { VenomReport } from "../../src/core/venom-scene";

const REP: VenomReport = { kind: "pill", bodies: [{ x: 274, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [], eligible: true };
function setup(over: Partial<{ keepShown: boolean }> = {}) {
  const st = { cursor: { x: 0, y: 900 }, island: { x: 630, y: 0, width: 660, height: 820 } as { x: number; y: number; width: number; height: number } | null, locked: false, now: 0, opened: 0 };
  const log: string[] = []; let timers: { at: number; fn: () => void; id: number }[] = []; let seq = 0;
  const env: VenomEnv = {
    open: () => { st.opened++; return { bounds: (r) => log.push(`bounds ${r.x},${r.y},${r.width},${r.height}`), show: () => log.push("show"), hide: () => log.push("hide"), scene: (s) => log.push(`scene ${s.active ? "on" : "off"} ${s.bodies[0]?.x ?? "-"},${s.bodies[0]?.y ?? "-"}`), cursor: (p) => log.push(p ? `cursor ${p.x},${p.y}` : "cursor null"), destroy: () => log.push("destroy"), alive: () => true }; },
    cursor: () => st.cursor, island: () => st.island, display: () => ({ x: 0, y: 0, width: 1920, height: 1080 }), locked: () => st.locked, keepShown: over.keepShown ?? true,
    setTimer: (fn, ms) => { const id = ++seq; timers.push({ at: st.now + ms, fn, id }); return id; }, clearTimer: (h) => { timers = timers.filter((t) => t.id !== h); },
  };
  const advance = (ms: number) => { const end = st.now + ms; for (;;) { const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; timers = timers.filter((t) => t !== next); st.now = next.at; next.fn(); } st.now = end; };
  return { st, log, env, advance, pending: () => timers.length, c: createVenomController(env) };
}

describe("bộ điều khiển venom", () => {
  it("tắt: không cửa sổ, không hẹn giờ, kể cả khi có báo cáo", () => {
    const k = setup(); k.c.report(REP); k.advance(1000);
    expect(k.st.opened).toBe(0); expect(k.pending()).toBe(0); expect(k.c.tier).toBe("off");
  });
  it("bật và đủ điều kiện: mở cửa sổ đúng vùng, gửi thân theo toạ độ cửa sổ phủ, chạy mức xa 100 ms", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    expect(k.log).toContain("bounds 734,0,452,214"); expect(k.log).toContain("scene on 170,8");
    expect(k.c.tier).toBe("far"); expect(k.pending()).toBe(1);
    const n = k.log.length; k.advance(1000); expect(k.log.slice(n).filter((l) => l.startsWith("cursor"))).toHaveLength(0);
  });
  it("chuột vào trong 400 px: lên mức gần, gửi vị trí theo toạ độ cửa sổ phủ mỗi 16 ms; ra ngoài 460 px: về xa và gửi null một lần", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    k.st.cursor = { x: 960, y: 244 }; k.advance(100); expect(k.c.tier).toBe("near");
    const n = k.log.length; k.advance(160);
    const sent = k.log.slice(n).filter((l) => l.startsWith("cursor")); expect(sent).toHaveLength(10); expect(sent[0]).toBe("cursor 226,244");
    k.st.cursor = { x: 960, y: 470 }; k.advance(32); expect(k.c.tier).toBe("near"); // 426 px: còn trong vùng trễ
    k.st.cursor = { x: 960, y: 520 }; k.advance(32); expect(k.c.tier).toBe("far");
    expect(k.log.filter((l) => l === "cursor null")).toHaveLength(1);
  });
  it("báo cáo không đủ điều kiện: gửi scene off, dừng hẹn giờ, giữ cửa sổ", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.report({ ...REP, eligible: false });
    expect(k.log.at(-2)).toMatch(/^scene off/); expect(k.pending()).toBe(0); expect(k.log).not.toContain("destroy");
  });
  it("báo cáo trùng không gửi gì thêm", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const n = k.log.length; k.c.report({ ...REP }); expect(k.log).toHaveLength(n);
  });
  it("đảo đổi vị trí thì ngừng và chỉ đặt lại sau khi đứng yên 250 ms", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const n = k.log.length;
    k.st.island = { x: 700, y: 0, width: 660, height: 820 }; k.advance(100);
    expect(k.log.slice(n).some((l) => l.startsWith("scene off"))).toBe(true); expect(k.log.slice(n).some((l) => l.startsWith("bounds"))).toBe(false);
    k.advance(200); expect(k.log.slice(n).some((l) => l.startsWith("bounds"))).toBe(false);
    k.advance(200); expect(k.log).toContain("bounds 804,0,452,214"); expect(k.log.at(-1)).toMatch(/^scene on|^cursor/);
  });
  it("đảo ẩn hoặc máy khóa: dừng hẳn; refresh() sau khi hiện lại thì chạy tiếp", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    k.st.island = null; k.c.refresh(); expect(k.pending()).toBe(0); expect(k.c.tier).toBe("off");
    k.st.island = { x: 630, y: 0, width: 660, height: 820 }; k.st.locked = true; k.c.refresh(); expect(k.pending()).toBe(0);
    k.st.locked = false; k.c.refresh(); expect(k.c.tier).toBe("far");
  });
  it("tắt công tắc khi đang chạy: hủy cửa sổ, không còn hẹn giờ; bật lại mở cửa sổ mới", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.setEnabled(false);
    expect(k.log).toContain("destroy"); expect(k.pending()).toBe(0);
    k.c.setEnabled(true); expect(k.st.opened).toBe(2);
  });
  it("keepShown=false: hiện khi lên mức gần, ẩn 600 ms sau khi rời", () => {
    const k = setup({ keepShown: false }); k.c.setEnabled(true); k.c.report(REP); expect(k.log).not.toContain("show");
    k.st.cursor = { x: 960, y: 244 }; k.advance(100); expect(k.log).toContain("show");
    k.st.cursor = { x: 960, y: 900 }; k.advance(100); expect(k.log).not.toContain("hide"); k.advance(600); expect(k.log).toContain("hide");
  });
  it("open() trả null: không ném lỗi, không hẹn giờ", () => {
    const k = setup(); k.env.open = () => null; const c = createVenomController(k.env); c.setEnabled(true); c.report(REP);
    expect(k.pending()).toBe(0);
  });
  it("dispose() dọn hết", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.dispose(); expect(k.pending()).toBe(0); expect(k.log).toContain("destroy");
  });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/controller.test.ts`
Expected: FAIL, không tìm thấy module.

- [ ] **Step 3: Viết `src/main/venom/controller.ts`** theo hành vi và chữ ký ở trên

Dùng một hẹn giờ dạng `setTimer` lặp lại bằng tay (hẹn lại sau mỗi nhịp với chu kỳ của mức hiện tại), không dùng `setInterval`, để đổi mức không để sót hẹn giờ cũ.

- [ ] **Step 4: Chạy, xác nhận đạt**

Run: `npm run test:win -- tests/venom/controller.test.ts`
Expected: PASS, 11 test.

- [ ] **Step 5: Commit**

```bash
git add src/main/venom/controller.ts tests/venom/controller.test.ts
git commit -m "feat(venom): bộ điều khiển lớp phủ và theo dõi chuột ba mức"
```

---

### Task 5: Cửa sổ phủ, feature và kênh IPC

**Files:**
- Create: `src/main/venom/overlay-window.ts`, `src/main/features/venom.ts`
- Create (trang tạm, hoàn thiện ở Task 6): `src/renderer/venom-overlay.html`, `src/renderer/venom-overlay-main.ts`
- Modify: `src/main/features/index.ts` (thêm import và một dòng trong `FEATURES`), `src/main/preload.ts` (thêm `"venom"` vào cuối mảng `NAMESPACES`), `src/renderer/global.d.ts` (thêm `| "venom"` vào `IslandNsName`), `vite.config.ts` (hai chỗ)
- Modify test: `tests/security/window-prefs.test.ts`, `tests/security/code-scan.test.ts`
- Test: `tests/venom/static.test.ts`

**Interfaces:**
- Consumes: Task 4 (`createVenomController`, `VenomWin`, `VenomEnv`), Task 2 (`parseVenomReport`).
- Produces:
  - Kênh đảo → main: `window.island.venom.invoke("body", report)` → `handle("venom:body")`, trả `{ ok: true }` hoặc `{ ok: false, error: "bad-args" }`.
  - Sự kiện main → đảo: `"venom:ask"` (không dữ liệu): đảo phải gửi lại báo cáo hiện tại.
  - Sự kiện main → lớp phủ: `"venom:scene"` (`VenomScene`), `"venom:cursor"` (`{x,y} | null`).
  - `createVenomWindow(o: { url: string; preload: string; below: () => BrowserWindow | null; stack: "below" | "above" }): VenomWin | null`

- [ ] **Step 1: Viết test tĩnh (thất bại)**

`tests/venom/static.test.ts`, đọc mã nguồn dạng văn bản như `tests/cu-ui/static.test.ts`:

```ts
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (p: string) => readFileSync(p, "utf8");

describe("nối dây venom", () => {
  it("vite có trang venom-overlay và trang đó không có media-src", () => {
    const v = read("vite.config.ts");
    expect(v).toMatch(/venomOverlay:\s*resolve\(__dirname,\s*"src\/renderer\/venom-overlay\.html"\)/);
    expect(v).toContain("launcher|cu-pointer|venom-overlay");
  });
  it("trang phủ không tự đặt CSP, không script nội tuyến, trỏ đúng tệp vào", () => {
    const h = read("src/renderer/venom-overlay.html");
    expect(h).not.toMatch(/Content-Security-Policy/i); expect(h).not.toMatch(/<script(?![^>]*src=)/);
    expect(h).toContain('src="./venom-overlay-main.ts"');
  });
  it("cửa sổ phủ: trong suốt, không nhận chuột và không chuyển tiếp, không lấy tiêu điểm, giữ trong suốt", () => {
    const w = read("src/main/venom/overlay-window.ts");
    for (const s of ["transparent: true", "focusable: false", "skipTaskbar: true", "hasShadow: false", "keepTransparent(", "secureWebPreferences(", '"screen-saver"']) expect(w, s).toContain(s);
    expect(w).toMatch(/setIgnoreMouseEvents\(true\)/); expect(w).not.toMatch(/forward:\s*true/);
    expect(w).not.toContain("setContentProtection");
  });
  it("feature không gọi Electron ở mức module và không tạo cửa sổ khi đăng ký", () => {
    const f = read("src/main/features/venom.ts");
    const top = f.split(/export function register/)[0]!;
    expect(top).not.toMatch(/\b(new BrowserWindow|screen\.|powerMonitor\.|app\.)/);
    for (const ch of ['"venom:body"', '"venom:ask"']) expect(f).toContain(ch);
  });
  it("tên sự kiện gửi xuống lớp phủ là chuỗi nguyên văn (cổng ipc-contract đòi vậy)", () => {
    const w = read("src/main/venom/overlay-window.ts");
    expect(w).toContain('"venom:scene"'); expect(w).toContain('"venom:cursor"');
  });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/static.test.ts`
Expected: FAIL, thiếu tệp.

- [ ] **Step 3: Tạo trang tạm**

`src/renderer/venom-overlay.html`: chép khung của `src/renderer/cu-pointer.html`, tiêu đề `Agent Island — Venom overlay`, thân chỉ có `<canvas id="venom" aria-hidden="true"></canvas>` và `<script type="module" src="./venom-overlay-main.ts"></script>`.
`src/renderer/venom-overlay-main.ts`: tạm thời chỉ `window.island.venom.on("scene", () => {}); window.island.venom.on("cursor", () => {});`.

- [ ] **Step 4: Viết `src/main/venom/overlay-window.ts`**

Chép `src/main/cu/pointer-window.ts:20-37`, bỏ `setContentProtection`/`isContentProtected`. Tiêu đề `Agent Island — Venom overlay`. `backgroundThrottling: false`. `scene()` nhớ giá trị cuối và gửi lại khi `did-finish-load`. `show()` gọi `setAlwaysOnTop(true, "screen-saver")` rồi `showInactive()`; nếu `o.stack === "below"` thì ngay sau đó gọi `o.below()?.moveTop()`.

- [ ] **Step 5: Viết `src/main/features/venom.ts`**

`export function register(ctx: FeatureContext): void`. Theo khuôn `src/main/features/cu.ts:40-47,120-127`:

- `enabled = () => fragmentOf(ctx.settings(), uiFragment).venom === true` (trường này có từ Task 7; trước đó ép kiểu `(… as { venom?: boolean }).venom === true`).
- `env.open`: `createVenomWindow({ url: rendererUrl("venom-overlay.html"), preload: join(__dirname, "../preload.js"), below: island, stack: STACK })` với `STACK` và `keepShown` là hai hằng đặt theo `NOTES/venom-measure.md`.
- `env.island`: đảo còn sống **và** `isVisible()` thì `getContentBounds()`, ngược lại null.
- `env.display`: `screen.getDisplayMatching(r).bounds`. `env.cursor`: `screen.getCursorScreenPoint()`.
- `env.locked`: cờ cục bộ, đổi bởi `powerMonitor` `lock-screen`/`suspend` (true) và `unlock-screen`/`resume` (false), mỗi lần đổi gọi `controller.refresh()`.
- `ctx.handle("venom:body", (_e, raw) => …)`: `raw === null` thì `controller.report(null)`; ngược lại `parseVenomReport`, sai trả `{ ok: false, error: "bad-args" }`. Trước khi `report`, cộng gốc `getContentBounds()` của đảo vào `bodies` và `avoid` để ra toạ độ màn hình. Nếu đảo đang ẩn hoặc chết thì `report(null)`.
- Gắn `show`/`hide`/`move`/`resize` của cửa sổ đảo vào `controller.refresh()`.
- `ctx.onSettings((next, prev) => …)`: khi `venom` đổi thì `controller.setEnabled(...)`; khi vừa bật thì `ctx.send("venom:ask")`.
- Cuối `register`: `controller.setEnabled(enabled())`, rồi `ctx.send("venom:ask")` nếu đang bật.
- `app.once("before-quit", () => controller.dispose())`.

- [ ] **Step 6: Sửa bốn tệp dùng chung**

- `src/main/features/index.ts`: `import * as venomF from "./venom";` và thêm `{ id: "venom", prefixes: ["venom:"], register: venomF.register },` vào cuối `FEATURES`.
- `src/main/preload.ts`: thêm `, "venom"` vào cuối mảng `NAMESPACES`. Không đụng `RAW_INVOKE`.
- `src/renderer/global.d.ts`: thêm `| "venom"` vào cuối `IslandNsName`.
- `vite.config.ts`: thêm `venomOverlay: resolve(__dirname, "src/renderer/venom-overlay.html")` vào `rollupOptions.input`; đổi biểu thức chính quy thành `/^(launcher|cu-pointer|venom-overlay)\.html$/i`.

- [ ] **Step 7: Cập nhật hai test bảo mật**

- `tests/security/window-prefs.test.ts`: mảng mong đợi thành `["src/main/cu/pointer-window.ts", "src/main/launcher.ts", "src/main/venom/overlay-window.ts", "src/main/window.ts", "src/main/window.ts"]`; sửa tiêu đề test thành 5 cửa sổ và nhắc lớp phủ venom.
- `tests/security/code-scan.test.ts`: thêm `/^src\/main\/venom\/overlay-window\.ts :: loadURL\(o\.url\)/,` vào `allowed`; `expect(sites.length).toBe(6)`.

- [ ] **Step 8: Chạy các cổng liên quan**

Run: `npm run typecheck`
Expected: không lỗi.

Run: `npm run test:win -- tests/venom tests/security tests/rails/ipc-registry.test.ts tests/rails/ipc-contract.test.ts tests/transparent-window.test.ts tests/cu-ui/static.test.ts tests/hardening/preload-allowlist.test.ts`
Expected: PASS toàn bộ.

- [ ] **Step 9: Commit**

```bash
git add src/main/venom/overlay-window.ts src/main/features/venom.ts src/main/features/index.ts src/main/preload.ts src/renderer/global.d.ts src/renderer/venom-overlay.html src/renderer/venom-overlay-main.ts vite.config.ts tests/venom/static.test.ts tests/security/window-prefs.test.ts tests/security/code-scan.test.ts
git commit -m "feat(venom): cửa sổ phủ click xuyên và kênh venom"
```

---

### Task 6: Trang phủ: vòng vẽ và nét vẽ

**Files:**
- Create: `src/renderer/venom/overlay.css`, `src/renderer/venom/draw.ts`, `src/renderer/venom/loop.ts`
- Modify: `src/renderer/venom-overlay-main.ts`
- Test: `tests/venom/loop.test.ts`, thêm vào `tests/venom/static.test.ts`

**Interfaces:**
- Consumes: Task 3 (`createVenom`, `VenomSim`, `VENOM_PILL`, `VENOM_ORB`), Task 2 (`VenomScene`), Task 1 (`nearestBody`, `inRects`).
- Produces:

```ts
// loop.ts — không đụng DOM, kiểm thử được
export interface LoopHost { raf(cb: (ms: number) => void): number; cancel(id: number): void; rand(): number; clear(r: VenomRect): void; paint(sim: VenomSim, scene: VenomScene): void; size(): VenomRect }
export interface VenomLoop { scene(s: VenomScene): void; cursor(p: VenomPoint | null): void; readonly running: boolean; dispose(): void }
export function createVenomLoop(host: LoopHost): VenomLoop;
// draw.ts
export function drawVenom(c: CanvasRenderingContext2D, sim: VenomSim, color: string, gloss: string): void;
```

Hành vi của `createVenomLoop`:
- Không có khung hình nào khi `sim.atRest()` và (không có con trỏ, hoặc cảnh không active). Bắt đầu vòng khi nhận `cursor` khác null lúc cảnh active.
- Bỏ khung nếu chưa đủ 15 ms kể từ khung trước (trần 60 khung/giây trên màn 144 Hz).
- Mỗi khung: `clear` hình bao của khung trước, `step`, `paint`, nhớ `sim.bounds()`. Khi vòng dừng: `clear` lần cuối.
- `live` = cảnh active, có con trỏ, và con trỏ không nằm trong `scene.avoid`. Thân dùng cho `step` là `scene.bodies[nearestBody(...)]`.
- Đổi `scene.kind` thì tạo lại mô phỏng với `VENOM_PILL` hoặc `VENOM_ORB`, nhưng chỉ khi mô phỏng đang nghỉ.

- [ ] **Step 1: Viết test cho vòng vẽ (thất bại)**

`tests/venom/loop.test.ts`, host giả ghi lại lệnh, `raf` xếp hàng callback và test tự gọi `tick(ms)`:

```ts
import { describe, expect, it } from "vitest";
import { createVenomLoop, type LoopHost } from "../../src/renderer/venom/loop";
import type { VenomScene } from "../../src/core/venom-scene";

const SCENE: VenomScene = { kind: "pill", bodies: [{ x: 170, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [{ x: 0, y: 150, w: 100, h: 60 }], active: true };
function setup() {
  let q: ((ms: number) => void)[] = []; const log: string[] = []; let seed = 1; let now = 0;
  const host: LoopHost = { raf: (cb) => (q.push(cb), q.length), cancel: () => { q = []; }, rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647, clear: () => log.push("clear"), paint: (sim) => log.push(`paint ${sim.phase}`), size: () => ({ x: 0, y: 0, w: 452, h: 214 }) };
  const tick = (dms: number) => { now += dms; const cbs = q; q = []; for (const cb of cbs) cb(now); };
  const spin = (ms: number, step = 16.7) => { for (let t = 0; t < ms; t += step) tick(step); };
  return { loop: createVenomLoop(host), log, tick, spin, queued: () => q.length };
}

describe("vòng vẽ lớp phủ", () => {
  it("có cảnh nhưng chưa có con trỏ: không xin khung hình nào", () => { const k = setup(); k.loop.scene(SCENE); expect(k.queued()).toBe(0); expect(k.loop.running).toBe(false); });
  it("con trỏ tới: bắt đầu vẽ; con trỏ ở xa và mô phỏng nghỉ: dừng, xóa lần cuối", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); expect(k.loop.running).toBe(true);
    k.spin(1000); expect(k.log.some((l) => l === "paint seek")).toBe(true);
    k.loop.cursor(null); k.spin(1500); expect(k.loop.running).toBe(false); expect(k.queued()).toBe(0); expect(k.log.at(-1)).toBe("clear");
  });
  it("trần 60 khung/giây: nhịp 6,9 ms (144 Hz) trong 1 giây vẽ không quá 62 lần", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(1000, 6.9);
    expect(k.log.filter((l) => l.startsWith("paint")).length).toBeLessThanOrEqual(62);
  });
  it("con trỏ trong vùng tránh coi như không có: không rời nghỉ", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 50, y: 180 }); k.spin(500);
    expect(k.log.filter((l) => l === "paint seek" || l === "paint grab")).toHaveLength(0);
  });
  it("cảnh thành không active khi đang giữ: rút êm rồi dừng, không qua pha đứt", () => {
    const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.spin(800); k.loop.cursor({ x: 226, y: 90 }); k.spin(700);
    expect(k.log.at(-1)).toBe("paint grab"); const n = k.log.length;
    k.loop.scene({ ...SCENE, active: false }); k.spin(900);
    expect(k.log.slice(n)).not.toContain("paint snap"); expect(k.loop.running).toBe(false);
  });
  it("dispose hủy khung đang chờ", () => { const k = setup(); k.loop.scene(SCENE); k.loop.cursor({ x: 226, y: 140 }); k.loop.dispose(); expect(k.queued()).toBe(0); });
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/loop.test.ts`
Expected: FAIL, không tìm thấy module.

- [ ] **Step 3: Viết `src/renderer/venom/loop.ts`** theo hành vi ở trên

- [ ] **Step 4: Chạy, xác nhận đạt**

Run: `npm run test:win -- tests/venom/loop.test.ts`
Expected: PASS, 6 test.

- [ ] **Step 5: Viết `draw.ts`, `overlay.css`, hoàn thiện `venom-overlay-main.ts`**

- `overlay.css`: `html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; }` và `#venom { position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; }`. Không màu, không keyframes.
- `drawVenom`: theo thứ tự chỗ phồng, sợi dày, gai, sợi tơ, tơ ngang. Sợi dày vẽ thành **một** đa giác thuôn kín cho mỗi sợi (hai mép lệch theo pháp tuyến bằng `rad[i]`, nối bằng `quadraticCurveTo` qua trung điểm), `fill` bằng `color`; rồi một nét dọc sống sợi, `lineWidth = 0.6`, `strokeStyle = gloss`, `globalAlpha = 0.14`. Sợi tơ và tơ ngang là nét `color`, rộng 0,7 và 0,5. Gai là tam giác từ đáy rộng `base` tới đỉnh `(x + nx*len, y + ny*len)`. Không `shadowBlur`, không `filter`, không `globalCompositeOperation` khác mặc định.
- `venom-overlay-main.ts`: import `./design/tokens.css` và `./venom/overlay.css`; canvas đặt kích thước theo `devicePixelRatio` (trần 2, hoặc theo bậc đã ghi trong `NOTES/venom-measure.md`), đặt lại khi `resize`; `gloss` đọc một lần bằng `getComputedStyle(document.documentElement).getPropertyValue("--ai-wash").trim()`; `host.clear(r)` gọi `clearRect` với hình chữ nhật đã nới 2 px; `host.rand = Math.random`; nối `window.island.venom.on("scene", loop.scene)` và `on("cursor", loop.cursor)`.

- [ ] **Step 6: Thêm test tĩnh cho nét vẽ**

Thêm vào `tests/venom/static.test.ts`:

```ts
it("mã vẽ không viết cứng màu, không dùng bộ lọc hay bóng nhòe", () => {
  for (const p of ["src/renderer/venom/draw.ts", "src/renderer/venom/loop.ts", "src/renderer/venom-overlay-main.ts", "src/renderer/venom/overlay.css"]) {
    const t = read(p).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(t, p).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/);
    expect(t, p).not.toMatch(/shadowBlur|\.filter\s*=|@keyframes|backdrop-filter/);
  }
});
it("trang phủ không dùng lại tệp vào của con trỏ trợ lý", () => expect(read("src/renderer/venom-overlay-main.ts")).not.toContain("cu-pointer"));
```

- [ ] **Step 7: Chạy và commit**

Run: `npm run typecheck && npm run test:win -- tests/venom tests/design-gates tests/a11y/css.test.ts`
Expected: PASS.

```bash
git add src/renderer/venom tests/venom/loop.test.ts tests/venom/static.test.ts src/renderer/venom-overlay-main.ts
git commit -m "feat(venom): trang phủ vẽ sợi bằng canvas, chỉ chạy khi có chuột gần"
```

---

### Task 7: Công tắc `features.ui.venom`

**Files:**
- Modify: `src/core/m7-types.ts`, `src/main/settings-fragments/ui.ts`, `src/renderer/design/apply.ts`, `src/renderer/settings-tabs/appearance.tsx`, `src/renderer/settings-tabs/appearance-i18n.ts`, `src/core/settings-export.ts`, `src/renderer/settings-model.ts`, `scripts/e2e/settings-controls.json`
- Modify test: `tests/design/apply.test.ts`, `tests/settings-ui/reset-scope.test.ts`
- Test: `tests/venom/setting.test.ts`

**Interfaces:**
- Produces: `UiSettings.venom: boolean` (mặc định `false`), đọc ở đảo bằng `uiState.ui.venom`, ở main bằng `fragmentOf(settings, uiFragment).venom`.

- [ ] **Step 1: Viết test (thất bại)**

`tests/venom/setting.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { DEFAULT_UI_SETTINGS } from "../../src/core/m7-types";
import { FEATURE_EXPORT } from "../../src/core/settings-export";
import { normalizeUi } from "../../src/renderer/design/apply";
import uiFragment from "../../src/main/settings-fragments/ui";
import { appearanceNs } from "../../src/renderer/settings-tabs/appearance-i18n";

describe("công tắc venom", () => {
  it("mặc định tắt", () => expect(DEFAULT_UI_SETTINGS.venom).toBe(false));
  it("main giữ giá trị khi lưu, giá trị rác rơi về giá trị cũ", () => {
    expect(uiFragment.validate({ ...DEFAULT_UI_SETTINGS, venom: true }, DEFAULT_UI_SETTINGS).venom).toBe(true);
    expect(uiFragment.validate({ ...DEFAULT_UI_SETTINGS, venom: "yes" }, { ...DEFAULT_UI_SETTINGS, venom: true }).venom).toBe(true);
  });
  it("đảo giữ giá trị khi chuẩn hóa", () => {
    expect(normalizeUi({ venom: true }).venom).toBe(true);
    expect(normalizeUi({ venom: 1 }).venom).toBe(false);
    expect(normalizeUi(undefined).venom).toBe(false);
  });
  it("được xuất, nhập", () => expect(FEATURE_EXPORT.ui).toContain("venom"));
  it("chữ hiển thị đúng như spec, đủ hai ngôn ngữ", () => {
    expect(appearanceNs.dict.vi.venom).toBe("Hiệu ứng Venom");
    expect(appearanceNs.dict.vi.venomD).toBe("Sợi nhớt vươn theo con trỏ khi chuột lại gần đảo thu nhỏ hoặc bóng trợ lý. Mặc định tắt.");
    expect(appearanceNs.dict.en.venom).toBe("Venom effect");
    expect(appearanceNs.dict.en.venomD).toBe("Gooey strands reach for the pointer when it comes near the collapsed island or the assistant orb. Off by default.");
  });
});
```

Tên xuất `appearanceNs` và `uiFragment.validate(raw, fallback)` là giả định theo khuôn của tệp; mở `appearance-i18n.ts` và `settings-fragments/ui.ts`, sửa import và lời gọi trong test cho khớp tên thật trước khi chạy.

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/setting.test.ts`
Expected: FAIL ở `venom` không tồn tại.

- [ ] **Step 3: Thêm trường ở ba nơi** (mỗi nơi một dòng, ngay sau dòng `bubbles`)

- `src/core/m7-types.ts`: trong `UiSettings` thêm `/** Sợi nhớt vươn theo con trỏ khi đảo thu nhỏ hoặc ở dạng bóng. */ venom: boolean;`; trong `DEFAULT_UI_SETTINGS` thêm `venom: false,`.
- `src/main/settings-fragments/ui.ts` trong `validate`: `venom: bool(r.venom, fb.venom),`
- `src/renderer/design/apply.ts` trong `normalizeUi`: `venom: bool(r.venom, d.venom),`

- [ ] **Step 4: Thêm hàng trong Cài đặt, chữ, xuất/nhập, tìm kiếm, bảng e2e**

- `appearance.tsx`, ngay dưới hàng `bubbles` trong `<Group title={k.motionGroup}>`:
  `<Row title={k.venom} desc={k.venomD}><Toggle on={ui.venom} onChange={(v) => save({ venom: v })} label={k.venom} /></Row>`
- `appearance-i18n.ts`: thêm `venom` và `venomD` vào `vi` và `en`, đúng bốn chuỗi trong test ở Step 1.
- `settings-export.ts`: thêm `"venom"` sau `"bubbles"` trong `FEATURE_EXPORT.ui` và trong `features: { ui: [...] }` của mục `appearance`; thêm `"venom", "sợi", "hiệu ứng"` vào `keywords` của mục đó.
- `settings-model.ts`: thêm `"venom", "sợi", "hiệu ứng"` vào `PAGE_KEYWORDS.appearance`.
- `scripts/e2e/settings-controls.json`, ngay sau dòng `hai-bong-bong`: `"Giao diện / - / hieu-ung-venom / Hiệu ứng Venom / công tắc": ["features.ui.venom"],`

- [ ] **Step 5: Cập nhật hai test có sẵn**

- `tests/design/apply.test.ts`, cạnh khẳng định về `bubbles`: thêm `expect(normalizeUi({ venom: true }).venom).toBe(true);`
- `tests/settings-ui/reset-scope.test.ts`, trong ca đặt lại mục `appearance`: thêm `venom: true` vào dữ liệu vào và `"features.ui.venom"` vào danh sách mong đợi.

- [ ] **Step 6: Bỏ ép kiểu tạm ở `src/main/features/venom.ts`**

Đổi `enabled` thành `fragmentOf(ctx.settings(), uiFragment).venom` (không còn `as`).

- [ ] **Step 7: Chạy và commit**

Run: `npm run typecheck && npm run test:win -- tests/venom tests/design/apply.test.ts tests/settings-ui tests/cfg tests/rails/settings-fragments.test.ts tests/design-gates/i18n-parity.test.ts tests/i18n/dicts.test.ts && npm run gate:core`
Expected: PASS.

```bash
git add src/core/m7-types.ts src/main/settings-fragments/ui.ts src/renderer/design/apply.ts src/renderer/settings-tabs/appearance.tsx src/renderer/settings-tabs/appearance-i18n.ts src/core/settings-export.ts src/renderer/settings-model.ts scripts/e2e/settings-controls.json src/main/features/venom.ts tests/venom/setting.test.ts tests/design/apply.test.ts tests/settings-ui/reset-scope.test.ts
git commit -m "feat(venom): công tắc Hiệu ứng Venom trong Cài đặt, mặc định tắt"
```

---

### Task 8: Đảo báo thân (`useVenomBody`) và nối vào `App.tsx`

**Files:**
- Create: `src/renderer/venom/useVenomBody.ts`
- Modify: `src/renderer/App.tsx` (thêm đúng hai dòng: một import, một lời gọi)
- Test: thêm vào `tests/venom/static.test.ts`

**Interfaces:**
- Consumes: Task 2 (`VenomReport`, `VenomGate`, `venomEligible`, `venomKind`, `opaqueColor`, `sameVenomReport`); kênh `venom:body` và sự kiện `venom:ask` từ Task 5; `uiState.ui.venom` từ Task 7.
- Produces:

```ts
export interface VenomBodyInput { on: boolean; mode: "pill" | "notice" | "expanded"; bubbles: boolean; radius: number; orbPhase: string; orbReason: VenomGate["orbReason"]; sphereD: number; reduced: boolean; saving: boolean; ghost: boolean; hidden: boolean; cuBusy: boolean; ready: boolean }
export function useVenomBody(refs: { box: RefObject<HTMLElement | null>; orb: RefObject<HTMLElement | null>; bubble: RefObject<HTMLElement | null>; stage: RefObject<HTMLElement | null> }, i: VenomBodyInput): void;
```

- [ ] **Step 1: Thêm test tĩnh (thất bại)**

```ts
it("App.tsx gọi useVenomBody đúng một lần và đọc công tắc venom", () => {
  const a = read("src/renderer/App.tsx");
  expect(a.match(/useVenomBody\(/g)).toHaveLength(1);
  expect(a).toContain('from "./venom/useVenomBody"'); expect(a).toMatch(/on:\s*uiState\.ui\.venom/);
});
it("hook: công tắc tắt thì không gắn bộ quan sát nào; gửi bằng kênh nguyên văn; nghe venom:ask", () => {
  const h = read("src/renderer/venom/useVenomBody.ts");
  expect(h).toMatch(/island\??\.venom\??\.invoke\(\s*"body"/); expect(h).toMatch(/\.on\(\s*"ask"/);
  expect(h).toMatch(/if\s*\(\s*!i\.on\s*\)/);
  expect(h).not.toMatch(/screenX|screenY/); // main cộng gốc cửa sổ, renderer chỉ gửi toạ độ trong cửa sổ
});
```

- [ ] **Step 2: Chạy, xác nhận thất bại**

Run: `npm run test:win -- tests/venom/static.test.ts`
Expected: FAIL ở hai test mới.

- [ ] **Step 3: Viết `src/renderer/venom/useVenomBody.ts`**

Theo khuôn `src/renderer/island/useIslandShape.ts:12-33`. Một `useLayoutEffect` phụ thuộc vào mọi trường nguyên thủy của `i`.

- `if (!i.on || !i.ready)`: gửi `null` một lần nếu lần trước đã gửi báo cáo, rồi thoát; không gắn bộ quan sát, không hẹn giờ.
- `measure()` dựng `VenomReport`:
  - Bóng (`i.orbPhase !== "off"`): tâm là tâm của `refs.orb.current.getBoundingClientRect()`; đường kính `i.sphereD` khi `.sorb-root` gần nhất có thuộc tính `data-sphere`, ngược lại `60` (`ORB_BODY`). `color = opaqueColor(getComputedStyle(refs.stage.current).getPropertyValue("--bg"))`.
  - Hai bong bóng (`i.bubbles`): một thân cho mỗi `.iv-bubble` trong `refs.box.current`, `r = h/2`; `color` từ `backgroundColor` đã tính của bong bóng đầu.
  - Viên thuốc: `refs.box.current.getBoundingClientRect()`, `r = min(i.radius, h/2, w/2)`; `color` từ `backgroundColor` đã tính của `refs.box.current`.
  - `avoid`: khi `refs.bubble.current?.dataset.shown === "true"`, lấy rect của cả `refs.bubble.current` (toàn bộ bong bóng hội thoại), nới 6 px.
  - `eligible = venomEligible({...})` với `flipping = refs.box.current.parentElement.hasAttribute("data-flip")`, `dragging = .sorb-root[data-drag="true"]`, `forcedColors = matchMedia("(forced-colors: active)").matches`, `hidden = i.hidden || document.hidden`; và `color !== null`.
  - Hai bong bóng chưa đứng yên: nếu rect của bong bóng khác lần đo trước thì `eligible = false` và hẹn đo lại sau 120 ms (hẹn giờ này phải được dọn khi cleanup).
- Chỉ gửi khi `!sameVenomReport(last, next)`. `invoke` bị từ chối thì nuốt lỗi; main sẽ hỏi lại bằng `venom:ask`.
- Bộ quan sát: `ResizeObserver` trên `.iv-frame` và từng `.iv-bubble`; `MutationObserver` trên `.iv-frame` (`data-flip`, `style`), trên `.sorb-root` (`data-drag`, `data-sphere`, `data-chat`, `data-side`), trên gốc bong bóng (`data-shown`); `window` `resize`; `matchMedia` `change`; `document` `visibilitychange`; `window.island.venom.on("ask", …)` đặt `last = null` rồi đo lại. Cleanup gỡ tất cả.

- [ ] **Step 4: Nối vào `App.tsx`**

Thêm import cạnh các import `./orb`: `import { useVenomBody } from "./venom/useVenomBody";`

Thêm một dòng ngay sau lời gọi `useHitRetest(` (sau định nghĩa `size`, trước `if (!snap || !arb || !shownPill) return null;`):

```ts
useVenomBody({ box: boxRef, orb: orbHitRef, bubble: bubbleHitRef, stage: stageRef }, { on: uiState.ui.venom, mode, bubbles: bubblesOn, radius: size.r, orbPhase: orb.phase, orbReason: cuHold ? "cu" : ocOpen ? "chat" : liveOrb ? "live" : smart.mode === "orb" ? smart.reason : "none", sphereD: VENOM_SPHERE_D, reduced: reduce, saving: saving || savingHard, ghost, hidden: smartHidden, cuBusy, ready: !!snap });
```

`VENOM_SPHERE_D` xuất từ `useVenomBody.ts`, giá trị là `SPHERE_D` trong `NOTES/venom-measure.md`. `smart.reason` có kiểu `SmartReason` (`src/core/smart-decide.ts`); nếu nó có giá trị ngoài sáu giá trị của `VenomGate["orbReason"]` (ví dụ `"capture"`), ánh xạ giá trị đó thành `"fullscreen"` trong chính biểu thức này.

- [ ] **Step 5: Chạy và commit**

Run: `npm run typecheck && npm run test:win -- tests/venom tests/core/hit-zone.test.ts tests/island-views tests/cu/control-shield.test.ts tests/qa-ux/perm-queue-key.test.ts tests/hotkeys/registry.test.ts tests/settings-ui/wiring-guard.test.ts`
Expected: PASS.

```bash
git add src/renderer/venom/useVenomBody.ts src/renderer/App.tsx tests/venom/static.test.ts
git commit -m "feat(venom): đảo báo hình thân, màu và điều kiện cho lớp phủ"
```

---

### Task 9: Tài liệu và ảnh chuẩn

**Files:**
- Modify: `CHANGELOG.md`, `docs/features.md`, `docs/user-guide.md`, `docs/qa-manual.md`, `docs/visual-baseline/**` (sinh bằng lệnh)

- [ ] **Step 1: Viết tài liệu**

- `CHANGELOG.md`, đầu mục `## [Chưa phát hành]`: `### Hiệu ứng Venom cho đảo thu nhỏ và bóng trợ lý (2026-12-25)`, một câu trạng thái ("Kiểm bằng test tự động và bản thử đo; **chưa kiểm trên app đang chạy**." — sửa lại sau Task 10), rồi các gạch đầu dòng mở bằng cụm in đậm: công tắc ở đâu và mặc định tắt; khi nào tự tắt; không chặn click; chi phí khi bật.
- `docs/features.md`: một hàng `| Hiệu ứng Venom (sợi nhớt theo con trỏ ở viên thuốc và bóng; tắt mặc định) | ⚠️ | Có test. Chưa kiểm đủ trên máy thật. |`
- `docs/user-guide.md`: một đoạn ngắn dưới phần Giao diện: bật ở đâu, hiệu ứng tự tắt khi nào (giảm chuyển động, tiết kiệm pin, toàn màn hình, đang chơi game, đang điều khiển máy).
- `docs/qa-manual.md`: một mục mới theo khuôn `### <Chữ><số>. …`, các bước đánh số đúng theo danh sách kiểm tay ở spec mục 11, kèm ô "(dán kết quả …)".

- [ ] **Step 2: Cập nhật ảnh chuẩn**

Run: `npm run build && npm run visual:update && npm run layout:pages`
Expected: chỉ ảnh trang Giao diện (vi/en, hai mật độ) đổi. Chạy `git status --short docs/visual-baseline` và xác nhận **không** có `pill-idle` hay `pill-busy` trong danh sách; nếu có, hiệu ứng đang vẽ ở chế độ giảm chuyển động: quay lại sửa trước khi commit.

- [ ] **Step 3: Chạy cổng tài liệu và commit**

Run: `npm run test:win -- tests/docs`
Expected: PASS.

```bash
git add CHANGELOG.md docs/features.md docs/user-guide.md docs/qa-manual.md docs/visual-baseline
git commit -m "docs: ghi hiệu ứng Venom, công tắc và các bước kiểm tay"
```

---

### Task 10: Kiểm trên app thật, đo ngân sách, mở PR

**Files:**
- Modify: `NOTES/venom-measure.md` (thêm số đo cuối), `docs/qa-manual.md` (dán kết quả), `CHANGELOG.md` (câu trạng thái)

- [ ] **Step 1: Chạy toàn bộ cổng**

Run: `npm run qa`
Expected: typecheck, toàn bộ test, `gate:core`, quét bí mật, kiểm đóng gói đều đạt. Giữ lại phần tóm tắt để dán vào PR.

- [ ] **Step 2: Kiểm tay trên bản build**

Run: `npm run build && npx electron .`, bật công tắc, làm lần lượt và ghi đạt/không đạt vào `docs/qa-manual.md`:

1. Rê chuột lại gần viên thuốc: mò ở khoảng 150 px, vồ ở khoảng 70, đứt ở khoảng 110, có gai rồi lặn.
2. **Khi sợi đang quấn con trỏ, bấm vào một tab trình duyệt nằm dưới: tab đổi.** Bấm phải, kéo-thả, cuộn cũng tới được ứng dụng bên dưới.
3. Rê vào viên thuốc: đảo mở sau 120 ms như cũ, sợi rút trước khi đảo đổi hình rõ rệt.
4. Tắt "mở khi rê chuột": chỗ phồng giữ nguyên khi chuột nằm trên thân.
5. Hai bong bóng: sợi mọc từ bong bóng gần chuột.
6. Bóng trợ lý (Live, bóng chat, trợ lý không ghim): sợi mọc từ quả cầu đang thấy; ở cạnh dưới mọc lên trên.
7. Bóng chat: đưa chuột vào bong bóng hội thoại để gõ, sợi không bám.
8. Kéo bóng sang cạnh khác: không có sợi khi kéo và khi trượt bám cạnh; sau khi đứng yên có lại.
9. Hai màn hình khác tỉ lệ; viên thuốc căn trái và căn phải: lớp phủ không tràn màn hình, sợi không lệch gốc quá 1 px.
10. Bật giảm chuyển động, tiết kiệm pin, ứng dụng toàn màn hình, trò chơi: không có sợi.
11. Tắt công tắc khi sợi đang bám: sợi biến mất; Trình quản lý tác vụ không còn cửa sổ phủ. Khởi động lại app với công tắc bật: hiệu ứng chạy ngay không cần đổi gì (kiểm đường `venom:ask`).
12. Kính mờ bật/tắt, có bìa nhạc: màu sợi khớp nền thân, không loang lổ.

- [ ] **Step 3: Đo ngân sách (spec mục 8)**

Chạy `npm run perf` ba lần cho mỗi kịch bản và ghi trung bình vào `NOTES/venom-measure.md`: (a) công tắc tắt; (b) bật, không đụng chuột; (c) bật, rê chuột quanh viên thuốc liên tục 60 giây; (d) như (c) với bóng chat. Ngưỡng: `(a)` bằng mức chuẩn của `npm run perf:check`; `(b) − (a) ≤ 0,15%` một lõi; `(c) − (a) ≤ 12%` và `(d)` so với bóng chat khi tắt hiệu ứng `≤ 12%`; số in của vòng vẽ ≤ 4 ms và ≥ 95% khung đúng hạn.

Nếu vượt: hạ theo thứ tự `VENOM_PILL.webs = false` → bớt sợi tơ → 30 khung/giây → mật độ điểm ảnh 1, đo lại sau mỗi bậc, ghi bậc đang dùng. **Đã hạ hết mà vẫn vượt thì dừng và báo người đặt hàng.**

- [ ] **Step 4: Cập nhật trạng thái và commit**

Sửa câu trạng thái trong `CHANGELOG.md` theo kết quả thật. Chỉ đổi `docs/features.md` thành ✅ nếu cả 12 mục đạt.

```bash
git add NOTES/venom-measure.md docs/qa-manual.md CHANGELOG.md docs/features.md
git commit -m "docs(venom): kết quả kiểm tay và số đo ngân sách"
```

- [ ] **Step 5: Đẩy nhánh và mở PR**

```bash
git fetch origin && git rebase origin/main
npm run qa
git push -u origin feat/venom-effect
```

Mở PR theo `.github/pull_request_template.md`. Trong phần "Thay đổi gì và vì sao" liệt kê rõ các tệp dùng chung đã chạm và mỗi tệp thêm gì: `App.tsx` (2 dòng), `preload.ts` (1 phần tử), `global.d.ts` (1 phần tử), `features/index.ts` (2 dòng), `vite.config.ts` (2 chỗ), `tests/security/*` (2 tệp). Dán tóm tắt `npm run qa`, bảng kiểm tay, và số đo. Không tự merge.
