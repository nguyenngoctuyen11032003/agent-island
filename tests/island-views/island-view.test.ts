import { describe, expect, it } from "vitest";
import type { Activity, ArbiterResult, Priority } from "../../src/core/activity";
import { arbitrate } from "../../src/core/arbiter";
import { ISLAND_VIEWS, type IslandView } from "../../src/core/m7-types";
import {
  BUBBLE, VIEW_DUR, VIEW_SIZE, bubblesFit, chooseView, durationFor, sizeDistance, transitionKind, viewSize,
  type ArbView, type ViewInput,
} from "../../src/core/island-view";
import { DUR } from "../../src/renderer/design/tokens";

// ---------------------------------------------------------------- Dựng dữ liệu

let seq = 0;
const act = (moduleId: string, priority: Priority, over: Partial<Activity> = {}): Activity => ({
  moduleId, key: over.key ?? `${moduleId}:${++seq}`, priority, persistent: true, createdAt: 1000 + seq,
  summary: { icon: "agent", text: moduleId }, ...over,
});
const arbOf = (acts: Activity[], over: Partial<ArbiterResult> = {}): ArbView => {
  const r = arbitrate({ activities: acts, now: 100_000, dnd: false });
  return { ...r, ...over };
};
const input = (acts: Activity[], over: Partial<ViewInput> = {}, arbOver: Partial<ArbiterResult> = {}): ViewInput => ({
  arb: arbOf(acts, arbOver), widthAvailable: 1200, bubbles: true, ...over,
});

/** PRNG có hạt giống (mulberry32): lỗi tìm được tái hiện được bằng cùng seed. */
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const deepFreeze = <T,>(o: T): T => {
  if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o as object)) deepFreeze(v); }
  return o;
};

// ---------------------------------------------------------------- Ví dụ cụ thể

describe("chooseView: các ca cụ thể", () => {
  it("không có gì: pill rỗng; hồ sơ yên lặng hoặc toàn màn hình thì ẩn", () => {
    expect(chooseView(input([])).view).toBe("pill");
    expect(chooseView(input([])).reason).toBe("idle");
    expect(chooseView(input([], { profileHidden: true }))).toMatchObject({ view: "hidden", reason: "profile-hidden" });
    expect(chooseView(input([], { fullscreen: true }))).toMatchObject({ view: "hidden", reason: "fullscreen" });
  });

  it("một hoạt động thường: pill, không phụ", () => {
    const r = chooseView(input([act("media", 1)]));
    expect(r).toMatchObject({ view: "pill", count: 1, overflow: 0, urgent: false });
    expect(r.secondary).toBeUndefined();
  });

  it("hai hoạt động đáng hiển thị, đủ chỗ, bật cài đặt: hai bong bóng", () => {
    const m = act("media", 1), t = act("timer", 1);
    const r = chooseView(input([m, t]));
    expect(r.view).toBe("bubbles");
    expect(r.primary).toBeDefined();
    expect(r.secondary).toBeDefined();
    expect(r.primary).not.toBe(r.secondary);
    expect(r.overflow).toBe(0);
  });

  it("tắt ui.bubbles, thiếu chỗ, hay quá hai hoạt động: pill kèm chip phụ", () => {
    const two = [act("media", 1), act("timer", 1)];
    expect(chooseView(input(two, { bubbles: false }))).toMatchObject({ view: "pill", reason: "bubbles-off" });
    expect(chooseView(input(two, { widthAvailable: 150 }))).toMatchObject({ view: "pill", reason: "bubbles-no-room" });
    const three = chooseView(input([...two, act("calendar", 1)]));
    expect(three).toMatchObject({ view: "pill", reason: "bubbles-count", count: 3, overflow: 1 });
    expect(three.secondary).toBeDefined();
  });

  it("hồ sơ chỉ cho phép chip: không thành bong bóng", () => {
    const m = act("media", 1, { key: "np" }), t = act("timer", 1);
    expect(chooseView(input([m, t], {}, { chips: ["np"] }))).toMatchObject({ view: "pill", reason: "bubbles-chip-only" });
  });

  it("trễ chống nhấp nháy: vào bong bóng cần 160, giữ tới 144", () => {
    const two = [act("media", 1), act("timer", 1)];
    expect(chooseView(input(two, { widthAvailable: 152 })).view).toBe("pill");
    expect(chooseView(input(two, { widthAvailable: 152, prev: "bubbles" })).view).toBe("bubbles");
    expect(chooseView(input(two, { widthAvailable: 140, prev: "bubbles" })).view).toBe("pill");
    expect(bubblesFit(BUBBLE.enterWidth)).toBe(true);
    expect(bubblesFit(Number.NaN)).toBe(false);
  });

  it("trọng tài báo notice (mức 2 mới / mức 4): mở vừa, không bong bóng", () => {
    const fresh = act("calendar", 2, { createdAt: 99_000 });
    const r = chooseView(input([fresh, act("media", 1)]));
    expect(r).toMatchObject({ view: "medium", reason: "notice" });
    expect(r.secondary).toBeDefined(); // hoạt động khác thu thành chip phụ
    const urgent = chooseView(input([act("agents", 4)]));
    expect(urgent).toMatchObject({ view: "medium", reason: "urgent", urgent: true });
  });

  it("ghim thắng mọi thứ; mở rộng theo yêu cầu; mở vừa theo yêu cầu", () => {
    const two = [act("media", 1), act("timer", 1)];
    expect(chooseView(input(two, { pinned: true, fullscreen: true }))).toMatchObject({ view: "expanded", reason: "pinned" });
    expect(chooseView(input(two, { open: "full" }))).toMatchObject({ view: "expanded", reason: "open-full" });
    expect(chooseView(input(two, { open: "peek" }))).toMatchObject({ view: "medium", reason: "open-peek" });
    expect(chooseView(input([], { open: "peek" }))).toMatchObject({ view: "pill", reason: "peek-empty" });
  });

  it("mở rộng: chỉ một hoạt động chính, còn lại là chip", () => {
    const r = chooseView(input([act("media", 3), act("timer", 2), act("calendar", 1)], { open: "full" }));
    expect(r.view).toBe("expanded");
    expect(r.primary?.moduleId).toBe("media");
    expect(r.chips.map((a) => a.moduleId)).toEqual(["timer", "calendar"]);
    expect(r.chips).not.toContain(r.primary);
  });

  it("toàn màn hình: việc thường ẩn, việc khẩn vẫn còn (pill)", () => {
    expect(chooseView(input([act("media", 1)], { fullscreen: true })).view).toBe("hidden");
    expect(chooseView(input([act("media", 2, { createdAt: 99_900 })], { fullscreen: true })).view).toBe("hidden");
    expect(chooseView(input([act("agents", 4)], { fullscreen: true }))).toMatchObject({ view: "pill", reason: "urgent-fullscreen" });
  });

  it("hồ sơ yên lặng không ẩn khi đang có hoạt động; việc khẩn không bao giờ ẩn", () => {
    expect(chooseView(input([act("media", 1)], { profileHidden: true })).view).toBe("pill");
    expect(chooseView(input([act("agents", 4)], { profileHidden: true, fullscreen: true })).view).not.toBe("hidden");
  });

  it("cờ khẩn không nội dung (urgentFlag) vẫn có chỗ đứng", () => {
    const r = chooseView({ arb: { overflow: 0, mode: "compact", queue: [], urgentFlag: { count: 2 } }, widthAvailable: 900, bubbles: true, fullscreen: true });
    expect(r.view).toBe("pill");
    expect(r.urgent).toBe(true);
  });

  it("việc khẩn nằm trong hàng đợi (kết quả không nhất quán) vẫn được đưa lên làm chính", () => {
    const low = act("media", 1), hi = act("agents", 4);
    const r = chooseView({ arb: { primary: low, secondary: undefined, overflow: 1, mode: "compact", queue: [hi] }, widthAvailable: 900, bubbles: true });
    expect(r.primary).toBe(hi);
    expect(r.secondary).toBe(low);
  });

  it("đổi chính/phụ (swap) nhưng không hạ việc khẩn", () => {
    const m = act("media", 1), t = act("timer", 1, { createdAt: 5 });
    const base = chooseView(input([m, t]));
    const sw = chooseView(input([m, t], { swap: true }));
    expect(sw.primary).toBe(base.secondary);
    expect(sw.secondary).toBe(base.primary);
    const u = chooseView(input([act("agents", 4), act("media", 1)], { swap: true }));
    expect(u.primary?.priority).toBe(4);
  });

  it("không đột biến đầu vào", () => {
    const i = deepFreeze(input([act("media", 3), act("timer", 2), act("agents", 1)]));
    expect(() => chooseView(i)).not.toThrow();
  });
});

// ---------------------------------------------------------------- Kích thước

describe("viewSize", () => {
  it("ẩn = 0; pill cao 36, bo tròn nửa chiều cao", () => {
    expect(viewSize("hidden")).toEqual({ w: 0, h: 0, r: 0 });
    expect(viewSize("pill")).toEqual({ w: VIEW_SIZE.pillMin, h: 36, r: 18 });
    expect(viewSize("pill", { busy: true }).w).toBe(VIEW_SIZE.pillMinBusy);
  });
  it("pill co giãn theo nội dung nhưng kẹp [min, max] và theo notch", () => {
    expect(viewSize("pill", { naturalW: 203 }).w).toBe(204);
    expect(viewSize("pill", { naturalW: 9999 }).w).toBe(VIEW_SIZE.pillMax);
    expect(viewSize("pill", { naturalW: 130, notchWidth: 200 }).w).toBe(320);
    expect(viewSize("pill", { naturalW: 300, widthAvailable: 200 }).w).toBe(200);
  });
  it("mở vừa: thông báo gọn hoặc panel cao theo nội dung", () => {
    expect(viewSize("medium")).toEqual({ w: 384, h: 48, r: 24 });
    expect(viewSize("medium", { panel: true, contentH: 9999 })).toMatchObject({ w: 464, h: 336, r: 28 });
    expect(viewSize("medium", { panel: true, contentH: 10 }).h).toBe(128);
  });
  it("mở rộng: bề rộng chuẩn cùng nấc với panel xin quyền; khung lớn bị giới hạn theo màn hình", () => {
    expect(viewSize("expanded", { contentH: 300 })).toEqual({ w: 464, h: 304, r: 32 });
    expect(viewSize("expanded", { contentH: 9999 }).h).toBe(464);
    expect(viewSize("expanded", { wide: true, contentH: 9999, heightAvailable: 768 }).h).toBe(552);
    expect(viewSize("expanded", { wide: true, contentH: 9999, heightAvailable: 2000 }).h).toBe(680);
    expect(viewSize("expanded", { wide: true }).w).toBe(600);
    expect(viewSize("medium", { panel: true, contentH: 200 }).w).toBe(viewSize("expanded").w);
  });
  it("hai bong bóng: rộng = chính + khe + phụ, cao 36 như viên thuốc (cỡ chữ lớn thì theo bubbleH)", () => {
    expect(viewSize("bubbles")).toEqual({ w: 128 + 8 + 36, h: 36, r: 18 });
    expect(viewSize("bubbles", { naturalW: 5000 }).w).toBe(BUBBLE.primaryMax + 8 + 36);
    expect(viewSize("bubbles", { naturalW: 1 }).w).toBe(BUBBLE.round + 8 + 36); // chỉ có vòng đếm: hình tròn
    expect(viewSize("bubbles", { naturalW: 50 }).w).toBe(BUBBLE.primaryMin + 8 + 36);
    expect(viewSize("bubbles", { naturalW: 1, bubbleH: 48 })).toEqual({ w: 48 + 8 + 48, h: 48, r: 24 });
    expect(viewSize("bubbles", { naturalW: 1, bubbleH: 10 }).h).toBe(36); // không thấp hơn viên thuốc
  });
  it("bong bóng phụ đủ chỗ cho ảnh bìa + chữ báo âm lượng (đo thật: 139 px ở chữ 100%, 219 px ở 200%), không bóp viên chính", () => {
    expect(viewSize("bubbles", { naturalW: 176, secondaryW: 139 }).w).toBe(176 + 8 + 140);
    expect(viewSize("bubbles", { naturalW: 208, secondaryW: 219, bubbleH: 48 }).w).toBe(208 + 8 + 220);
  });
  it("giá trị rác không làm hỏng kích thước", () => {
    for (const v of ISLAND_VIEWS) {
      const s = viewSize(v, { widthAvailable: Number.NaN, contentH: Number.NaN, naturalW: Number.POSITIVE_INFINITY, heightAvailable: -5 });
      expect([s.w, s.h, s.r].every((n) => Number.isFinite(n) && n >= 0)).toBe(true);
    }
  });
});

// ---------------------------------------------------------------- Chuyển tiếp

describe("transitionKind / durationFor", () => {
  it("gần: pill↔mở vừa, mở vừa↔mở rộng, pill↔bong bóng, ẩn↔pill; xa: pill↔mở rộng, ẩn↔mở vừa, bong bóng↔mở rộng", () => {
    const near: [IslandView, IslandView][] = [["pill", "medium"], ["medium", "expanded"], ["pill", "bubbles"], ["hidden", "pill"], ["bubbles", "medium"], ["pill", "pill"]];
    const far: [IslandView, IslandView][] = [["pill", "expanded"], ["hidden", "medium"], ["bubbles", "expanded"], ["hidden", "expanded"]];
    for (const [a, b] of near) { expect(transitionKind(a, b)).toBe("near"); expect(transitionKind(b, a)).toBe("near"); }
    for (const [a, b] of far) { expect(transitionKind(a, b)).toBe("far"); expect(transitionKind(b, a)).toBe("far"); }
  });
  it("thời lượng 220 (gần) / 380 (xa) / 120 (giảm chuyển động), nội suy theo khoảng cách", () => {
    expect(durationFor("pill", "medium")).toBe(220);
    expect(durationFor("pill", "expanded")).toBe(380);
    expect(durationFor("pill", "expanded", { reduced: true })).toBe(120);
    expect(durationFor("pill", "medium", { distancePx: 0 })).toBe(220);
    expect(durationFor("pill", "medium", { distancePx: 200 })).toBe(300);
    expect(durationFor("pill", "medium", { distancePx: 9999 })).toBe(380);
    expect(durationFor("pill", "expanded", { distancePx: 10 })).toBe(380);
  });
  it("sizeDistance lấy chênh lệch lớn nhất", () => {
    expect(sizeDistance({ w: 100, h: 36, r: 18 }, { w: 464, h: 200, r: 32 })).toBe(364);
  });
  it("hằng thời lượng khớp token thiết kế", () => {
    expect(VIEW_DUR).toEqual({ fast: DUR.fast, base: DUR.base, slow: DUR.slow });
  });
});

// ---------------------------------------------------------------- Thuộc tính (PRNG hạt giống cố định)

const MODULES = ["agents", "media", "timer", "calendar", "notifications", "system", "peeks", "profile"];

function randomActs(r: () => number): Activity[] {
  const n = Math.floor(r() * 6);
  const out: Activity[] = [];
  for (let i = 0; i < n; i++) {
    const p = Math.floor(r() * 5) as Priority;
    out.push({
      moduleId: MODULES[Math.floor(r() * MODULES.length)]!, key: `k${Math.floor(r() * 4)}`, priority: p, persistent: r() < 0.8,
      ...(r() < 0.2 ? { expiresAt: 100_000 + Math.floor(r() * 5000) - 2500 } : {}),
      createdAt: 90_000 + Math.floor(r() * 12_000), summary: { icon: "agent", text: "x" }, ...(r() < 0.15 ? { breakThrough: true } : {}),
    });
  }
  return out;
}
function randomInput(r: () => number): { acts: Activity[]; inp: ViewInput } {
  const acts = randomActs(r);
  const dnd = r() < 0.2;
  const arb = arbitrate({ activities: acts, now: 100_000, dnd, manual: r() < 0.2 });
  const chips = r() < 0.2 ? acts.filter(() => r() < 0.5).map((a) => a.key) : undefined;
  const views: IslandView[] = [...ISLAND_VIEWS];
  const inp: ViewInput = {
    arb: { ...arb, ...(chips ? { chips } : {}) },
    widthAvailable: [0, 100, 144, 152, 160, 300, 900, 1920, Number.NaN][Math.floor(r() * 9)]!,
    bubbles: r() < 0.7,
    profileHidden: r() < 0.3, fullscreen: r() < 0.3, pinned: r() < 0.1,
    open: (["none", "none", "none", "peek", "full"] as const)[Math.floor(r() * 5)],
    swap: r() < 0.2,
    ...(r() < 0.5 ? { prev: views[Math.floor(r() * views.length)]! } : {}),
  };
  return { acts, inp };
}
function forAll(seed: number, n: number, body: (inp: ViewInput, acts: Activity[], i: number) => void) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) { const { acts, inp } = randomInput(r); body(inp, acts, i); }
}

describe("chooseView: thuộc tính (bộ sinh ngẫu nhiên có seed)", () => {
  const N = 3000;
  it("luôn trả trạng thái hợp lệ, xác định (cùng đầu vào → cùng đầu ra) và không đột biến đầu vào", () => {
    forAll(0xa11ce, N, (inp) => {
      deepFreeze(inp);
      const a = chooseView(inp), b = chooseView(inp);
      expect(ISLAND_VIEWS).toContain(a.view);
      expect(a).toEqual(b);
    });
  });
  it("KHÔNG BAO GIỜ ẩn việc khẩn (mức 4 hoặc cờ khẩn), bất kể toàn màn hình/hồ sơ/ghim/tùy chọn", () => {
    let checked = 0;
    forAll(0xdeadbeef, N, (inp) => {
      const pool = [inp.arb.primary, inp.arb.secondary, ...(inp.arb.queue ?? [])].filter(Boolean) as Activity[];
      if (!pool.some((a) => a.priority >= 4)) return;
      checked++;
      const c = chooseView(inp);
      expect(c.view).not.toBe("hidden");
      expect(c.urgent).toBe(true);
      expect(c.primary?.priority).toBe(4); // việc khẩn luôn là hoạt động chính
    });
    expect(checked).toBeGreaterThan(200);
  });
  it("chỉ MỘT hoạt động chính; phụ/chip không chứa nó; secondary khác module với primary (như trọng tài)", () => {
    forAll(0xfeed, N, (inp) => {
      const c = chooseView(inp);
      if (c.view === "hidden") { expect(c.chips).toEqual([]); expect(c.secondary).toBeUndefined(); return; }
      if (c.primary) expect(c.chips).not.toContain(c.primary);
      expect(new Set(c.chips).size).toBe(c.chips.length);
      if (c.secondary) {
        expect(c.secondary).not.toBe(c.primary);
        expect(c.chips[0]).toBe(c.secondary);
        expect(c.secondary.moduleId).not.toBe(c.primary?.moduleId);
      }
      expect(c.overflow).toBeGreaterThanOrEqual(0);
      expect(c.overflow).toBe(Math.max(0, c.count - (c.primary ? 1 : 0) - (c.secondary ? 1 : 0)));
    });
  });
  it("bong bóng chính: phần không co được rộng hơn trần thì trần nới theo, chữ dài thì vẫn dừng ở trần", () => {
    const w = (o: object) => viewSize("bubbles", { widthAvailable: 600, naturalW: 263, secondaryW: 72, ...o }).w - BUBBLE.gap - 72;
    expect(w({})).toBe(BUBBLE.primaryMax);
    expect(w({ fixedW: 263 })).toBe(264);
    expect(w({ naturalW: 400, fixedW: 120 })).toBe(BUBBLE.primaryMax);
  });
  it("hai bong bóng ⇒ đúng hai hoạt động, cài đặt bật, đủ chỗ, không có gì đang bung/ghim/toàn màn hình", () => {
    let seen = 0;
    forAll(0xb0bb1e, N * 2, (inp) => {
      const c = chooseView(inp);
      if (c.view !== "bubbles") return;
      seen++;
      expect(inp.bubbles).toBe(true);
      expect(c.count).toBe(2);
      expect(c.primary && c.secondary).toBeTruthy();
      expect(c.overflow).toBe(0);
      expect(inp.widthAvailable).toBeGreaterThanOrEqual(BUBBLE.keepWidth);
      expect(inp.pinned).not.toBe(true);
      expect(inp.fullscreen).not.toBe(true);
      expect(inp.arb.mode).not.toBe("notice");
      expect(inp.open ?? "none").toBe("none");
    });
    expect(seen).toBeGreaterThan(20);
  });
  it("ghim/mở rộng theo yêu cầu ⇒ expanded; expanded chỉ khi ghim hoặc open=full", () => {
    forAll(0xc0ffee, N, (inp) => {
      const c = chooseView(inp);
      const wantsFull = inp.pinned === true || inp.open === "full";
      expect(c.view === "expanded").toBe(wantsFull);
      if (!wantsFull && inp.open === "peek" && c.primary) expect(c.view).toBe("medium");
    });
  });
  it("tắt ui.bubbles ⇒ không bao giờ hai bong bóng", () => {
    forAll(0x5eed, N, (inp) => expect(chooseView({ ...inp, bubbles: false }).view).not.toBe("bubbles"));
  });
  it("không nhấp nháy: quét chỗ trống tăng rồi giảm, trạng thái đổi tối đa 2 lần", () => {
    const two = [act("media", 1), act("timer", 1)];
    const base = input(two);
    const widths: number[] = [];
    for (let w = 100; w <= 220; w += 4) widths.push(w);
    for (let w = 220; w >= 100; w -= 4) widths.push(w);
    let prev: IslandView | undefined;
    const seq: IslandView[] = [];
    for (const w of widths) { const v = chooseView({ ...base, widthAvailable: w, ...(prev ? { prev } : {}) }).view; seq.push(v); prev = v; }
    let changes = 0;
    for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) changes++;
    expect(changes).toBe(2);
    // Jitter nhỏ quanh ngưỡng: không đổi trạng thái liên tục.
    prev = "pill"; let flips = 0;
    const r = rng(7);
    for (let i = 0; i < 500; i++) { const w = 152 + Math.floor(r() * 16) - 8; const v = chooseView({ ...base, widthAvailable: w, prev }).view; if (v !== prev) flips++; prev = v; }
    expect(flips).toBeLessThanOrEqual(2);
  });
});

describe("viewSize: thuộc tính", () => {
  it("hữu hạn, không vượt chỗ trống, r ≤ nửa cạnh ngắn, đúng lưới", () => {
    const r = rng(0x512e);
    function rr() { return r(); }
    for (let i = 0; i < 4000; i++) {
      const view = ISLAND_VIEWS[Math.floor(rr() * ISLAND_VIEWS.length)]!;
      const widthAvailable = rr() < 0.15 ? undefined : Math.floor(rr() * 1400);
      const content = {
        ...(widthAvailable === undefined ? {} : { widthAvailable }),
        ...(rr() < 0.7 ? { contentH: Math.floor(rr() * 900) - 50 } : {}),
        ...(rr() < 0.6 ? { naturalW: Math.floor(rr() * 700) - 50 } : {}),
        ...(rr() < 0.5 ? { heightAvailable: Math.floor(rr() * 1200) } : {}),
        ...(rr() < 0.2 ? { notchWidth: Math.floor(rr() * 300) } : {}),
        busy: rr() < 0.5, panel: rr() < 0.5, wide: rr() < 0.5,
      };
      const s = viewSize(view, content);
      expect([s.w, s.h, s.r].every((n) => Number.isFinite(n) && n >= 0)).toBe(true);
      expect(s.r).toBeLessThanOrEqual(Math.floor(Math.min(s.w, s.h) / 2));
      if (widthAvailable !== undefined && !(view === "pill" && content.notchWidth)) expect(s.w).toBeLessThanOrEqual(widthAvailable!);
      expect(s.w % 4).toBe(0);
      expect(s.h % 4).toBe(0);
      if (view === "medium" || view === "expanded") { expect(s.w % 8).toBe(0); expect(s.h % 8 === 0 || s.h === VIEW_SIZE.noticeH).toBe(true); }
      if (view === "hidden") expect(s).toEqual({ w: 0, h: 0, r: 0 });
      if (view === "pill" && content.widthAvailable === undefined) expect(s.w).toBeGreaterThanOrEqual(VIEW_SIZE.pillMin);
    }
  });
  it("transitionKind đối xứng; durationFor luôn trong [120, 380]", () => {
    for (const a of ISLAND_VIEWS) for (const b of ISLAND_VIEWS) {
      expect(transitionKind(a, b)).toBe(transitionKind(b, a));
      for (const reduced of [false, true]) for (const d of [undefined, 0, 50, 400, 5000, Number.NaN]) {
        const ms = durationFor(a, b, { reduced, ...(d === undefined ? {} : { distancePx: d }) });
        expect(ms).toBeGreaterThanOrEqual(120);
        expect(ms).toBeLessThanOrEqual(380);
        if (reduced) expect(ms).toBe(120);
      }
    }
  });
});
