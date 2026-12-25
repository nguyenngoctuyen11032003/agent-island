import { describe, expect, it } from "vitest";
import {
  ORB_BODY, ORB_CHAT_EDGE, ORB_CHAT_H, ORB_CHAT_H_MIN, ORB_CHAT_W, ORB_CORNER_SNAP, ORB_EDGES, ORB_HIT, ORB_RIPPLE_MAX, ORB_WINDOW, anchorBounds, chatRect, chatWindow, clampRect, dragRect, easeOutCubic, insideOrb,
  nearestDisplay, orbBoxOf, orbCenter, parseAnchor, pickOrbDisplay, snapAnchor, snapFrames, snapToDevice, type OrbDisplay, type OrbRect,
} from "../../src/core/orb-geometry";
import { DEFAULT_ORB_REPORT, parseOrbReport, sameOrbReport } from "../../src/core/orb-report";

const D1: OrbDisplay = { id: 1, primary: true, scaleFactor: 1.25, bounds: { x: 0, y: 0, width: 1536, height: 864 }, workArea: { x: 0, y: 0, width: 1536, height: 824 } };
const D2: OrbDisplay = { id: 2, scaleFactor: 2, bounds: { x: -1920, y: -200, width: 1920, height: 1080 }, workArea: { x: -1920, y: -200, width: 1920, height: 1040 } };
const D4: OrbDisplay = { id: 4, scaleFactor: 1.75, bounds: { x: 0, y: 0, width: 1097, height: 617 }, workArea: { x: 0, y: 0, width: 1097, height: 577 } };
const D3: OrbDisplay = { id: 3, scaleFactor: 1, bounds: { x: 1536, y: 0, width: 1280, height: 720 }, workArea: { x: 1536, y: 0, width: 1280, height: 720 } };

describe("kích thước", () => {
  it("vùng bấm ≥ 44 px, khối cầu nằm trong vùng bấm, sóng lan tối đa nằm gọn trong cửa sổ", () => {
    expect(ORB_HIT).toBeGreaterThanOrEqual(44);
    expect(ORB_BODY).toBeLessThanOrEqual(ORB_HIT);
    expect(ORB_BODY).toBeGreaterThanOrEqual(56);
    expect(ORB_BODY).toBeLessThanOrEqual(64);
    expect(ORB_BODY * ORB_RIPPLE_MAX).toBeLessThanOrEqual(ORB_WINDOW);
    expect(ORB_WINDOW).toBeLessThanOrEqual(120);
  });
});

describe("parseAnchor", () => {
  it("dữ liệu hợp lệ giữ nguyên", () => {
    expect(parseAnchor({ edge: "left", t: 0.25, display: 3 })).toEqual({ edge: "left", t: 0.25, display: 3 });
    expect(parseAnchor({ edge: "bottom", t: 1 })).toEqual({ edge: "bottom", t: 1 });
  });
  it("rác → mặc định (trên, giữa); t kẹp [0,1]; display xấu bị bỏ", () => {
    for (const v of [null, undefined, 5, "x", [], { edge: "diagonal" }, { edge: 3, t: "a" }]) expect(parseAnchor(v)).toEqual({ edge: "top", t: 0.5 });
    expect(parseAnchor({ edge: "top", t: 9 }).t).toBe(1);
    expect(parseAnchor({ edge: "top", t: -3 }).t).toBe(0);
    expect(parseAnchor({ edge: "top", t: Number.NaN }).t).toBe(0.5);
    expect(parseAnchor({ edge: "top", t: 0.5, display: -1 }).display).toBeUndefined();
    expect(parseAnchor({ edge: "top", t: 0.5, display: 1.5 }).display).toBeUndefined();
    expect(parseAnchor({ edge: "top", t: 0.5, display: "1" }).display).toBeUndefined();
  });
  it("không bị ô nhiễm prototype", () => {
    const evil = JSON.parse('{"edge":"left","t":0.1,"__proto__":{"edge":"right"}}');
    expect(parseAnchor(evil)).toEqual({ edge: "left", t: 0.1 });
    expect(({} as Record<string, unknown>).edge).toBeUndefined();
  });
});

describe("anchorBounds", () => {
  it("dính sát cạnh vùng làm việc, kích thước ORB_WINDOW", () => {
    const wa = D1.workArea;
    expect(anchorBounds({ edge: "top", t: 0 }, D1)).toMatchObject({ x: 0, y: 0, width: ORB_WINDOW, height: ORB_WINDOW });
    const r = anchorBounds({ edge: "bottom", t: 1 }, D1);
    expect(r.x + r.width).toBeLessThanOrEqual(wa.x + wa.width);
    expect(r.y + r.height).toBe(wa.y + wa.height);
    expect(anchorBounds({ edge: "left", t: 0.5 }, D1).x).toBe(0);
    const right = anchorBounds({ edge: "right", t: 0.5 }, D1);
    expect(right.x + right.width).toBe(wa.x + wa.width);
  });
  it("neo giữa-trên căn giữa theo chiều ngang (khớp viên thuốc mặc định)", () => {
    const r = anchorBounds({ edge: "top", t: 0.5 }, D3);
    expect(Math.abs(r.x + r.width / 2 - (D3.workArea.x + D3.workArea.width / 2))).toBeLessThanOrEqual(1);
  });
  it("làm tròn theo điểm vật lý (125%, 200%) — không nhòe", () => {
    for (const d of [D1, D2, D3, D4, { ...D1, workArea: { x: 0, y: 0, width: 1537, height: 774 } }]) for (let i = 0; i <= 40; i++) {
      for (const edge of ["top", "bottom", "left", "right"] as const) {
        const r = anchorBounds({ edge, t: i / 40 }, d);
        const s = d.scaleFactor ?? 1;
        expect(Math.abs((r.x - d.workArea.x) * s - Math.round((r.x - d.workArea.x) * s))).toBeLessThan(1e-6);
        expect(Math.abs((r.y - d.workArea.y) * s - Math.round((r.y - d.workArea.y) * s))).toBeLessThan(1e-6);
        // Không bao giờ tràn ra ngoài vùng làm việc.
        expect(r.x).toBeGreaterThanOrEqual(d.workArea.x);
        expect(r.y).toBeGreaterThanOrEqual(d.workArea.y);
        expect(r.x + r.width).toBeLessThanOrEqual(d.workArea.x + d.workArea.width + 1e-9);
        expect(r.y + r.height).toBeLessThanOrEqual(d.workArea.y + d.workArea.height + 1e-9);
      }
    }
  });
  it("màn hình có tọa độ âm (màn phụ bên trái/trên)", () => {
    const r = anchorBounds({ edge: "top", t: 0 }, D2);
    expect(r).toMatchObject({ x: -1920, y: -200 });
  });
  it("vùng làm việc nhỏ hơn cửa sổ: co lại, không âm/NaN", () => {
    const tiny = { workArea: { x: 10, y: 20, width: 50, height: 40 }, scaleFactor: 1 };
    const r = anchorBounds({ edge: "right", t: 0.5 }, tiny);
    expect(r).toMatchObject({ x: 10, y: 20, width: 50, height: 40 });
    expect(Number.isFinite(anchorBounds({ edge: "top", t: Number.NaN }, tiny).x)).toBe(true);
  });
});

describe("snapToDevice", () => {
  it("làm tròn về bội 1/scale từ gốc", () => {
    expect(snapToDevice(10.3, 0, 1)).toBe(10);
    expect(snapToDevice(10.3, 0, 2)).toBe(10.5);
    expect(snapToDevice(8, 0, 1.25)).toBe(8);
    expect(snapToDevice(10, 0, 1.25)).toBe(10.4);
    expect(snapToDevice(10, 0, 1.25, "floor")).toBe(9.6);
    expect(snapToDevice(5, 5, 1.5)).toBe(5);
    expect(snapToDevice(7.2, 0, 0)).toBe(7);
    expect(snapToDevice(7.2, 0, Number.NaN)).toBe(7);
  });
});

describe("chọn màn hình", () => {
  const all = [D1, D2, D3];
  it("theo id nếu còn", () => { expect(pickOrbDisplay(all, 2)?.id).toBe(2); });
  it("id đã rút → màn gần điểm gợi ý nhất", () => {
    expect(pickOrbDisplay(all, 99, { x: 2000, y: 100 })?.id).toBe(3);
    expect(pickOrbDisplay(all, 99, { x: -500, y: 300 })?.id).toBe(2);
  });
  it("không có gợi ý → màn chính; không có màn nào → null", () => {
    expect(pickOrbDisplay(all, undefined)?.id).toBe(1);
    expect(pickOrbDisplay([D2, D3], 99)?.id).toBe(2);
    expect(pickOrbDisplay([], 1)).toBeNull();
    expect(nearestDisplay([], { x: 0, y: 0 })).toBeNull();
  });
  it("nearestDisplay: điểm nằm trong → màn đó; ở khe giữa → màn gần hơn", () => {
    expect(nearestDisplay(all, { x: 700, y: 400 })?.id).toBe(1);
    expect(nearestDisplay(all, { x: 1540, y: 100 })?.id).toBe(3);
    expect(nearestDisplay(all, { x: 5000, y: 5000 })?.id).toBe(3);
  });
});

describe("snapAnchor: dính cạnh/góc gần nhất", () => {
  const c = (x: number, y: number) => ({ x, y });
  it("gần cạnh nào dính cạnh đó", () => {
    expect(snapAnchor(c(700, 60), D1).edge).toBe("top");
    expect(snapAnchor(c(700, 800), D1).edge).toBe("bottom");
    expect(snapAnchor(c(40, 400), D1).edge).toBe("left");
    expect(snapAnchor(c(1500, 400), D1).edge).toBe("right");
  });
  it("gần góc (≤ ORB_CORNER_SNAP) → dính hẳn vào góc (t = 0 hoặc 1)", () => {
    expect(snapAnchor(c(ORB_WINDOW / 2 + ORB_CORNER_SNAP - 5, 20), D1)).toMatchObject({ edge: "top", t: 0 });
    expect(snapAnchor(c(1536 - ORB_WINDOW / 2 - ORB_CORNER_SNAP + 5, 20), D1)).toMatchObject({ edge: "top", t: 1 });
    expect(snapAnchor(c(20, 824 - 20), D1).t).toBeLessThanOrEqual(1);
  });
  it("giữa cạnh: t tỉ lệ vị trí; ghi nhận id màn hình", () => {
    const a = snapAnchor(c(768, 30), D1);
    expect(a.edge).toBe("top");
    expect(a.t).toBeCloseTo(0.5, 1);
    expect(a.display).toBe(1);
  });
  it("tâm nằm ngoài vùng làm việc vẫn ra neo hợp lệ", () => {
    const a = snapAnchor(c(-9999, -9999), D1);
    expect(["top", "left"]).toContain(a.edge);
    expect(a.t).toBeGreaterThanOrEqual(0);
    expect(a.t).toBeLessThanOrEqual(1);
  });
  it("vòng khứ hồi: anchorBounds(snapAnchor(tâm)) nằm trong vùng làm việc, tâm gần tâm cũ không quá nửa màn", () => {
    for (const d of [D1, D2, D3]) for (let i = 0; i < 25; i++) {
      const p = { x: d.workArea.x + (i * 137) % d.workArea.width, y: d.workArea.y + (i * 71) % d.workArea.height };
      const r = anchorBounds(snapAnchor(p, d), d);
      expect(r.x).toBeGreaterThanOrEqual(d.workArea.x);
      expect(r.y + r.height).toBeLessThanOrEqual(d.workArea.y + d.workArea.height + 1e-6);
    }
  });
});

describe("kéo", () => {
  it("clampRect giữ cửa sổ trong biên", () => {
    const b = { x: 0, y: 0, width: 500, height: 300 };
    expect(clampRect({ x: -50, y: 400, width: 100, height: 100 }, b)).toEqual({ x: 0, y: 200, width: 100, height: 100 });
    expect(clampRect({ x: 480, y: 10, width: 100, height: 100 }, b).x).toBe(400);
    expect(clampRect({ x: 5, y: 5, width: 900, height: 900 }, b)).toMatchObject({ x: 0, y: 0 });
  });
  it("dragRect: tâm theo con trỏ trừ độ lệch lúc nắm; không ra khỏi mọi màn hình", () => {
    const size = { width: ORB_WINDOW, height: ORB_WINDOW };
    const r = dragRect({ x: 700, y: 300 }, { x: 52, y: 52 }, size, [D1, D3]);
    expect(r).toMatchObject({ x: 648, y: 248 });
    const out = dragRect({ x: -500, y: 9000 }, { x: 52, y: 52 }, size, [D1, D3]);
    expect(out.x).toBeGreaterThanOrEqual(0);
    expect(out.y + out.height).toBeLessThanOrEqual(864);
    expect(dragRect({ x: 5, y: 5 }, { x: 0, y: 0 }, size, [])).toMatchObject({ x: 5, y: 5 });
  });
  it("snapFrames: đúng n khung, khung cuối đúng đích, tiến đơn điệu về đích, cỡ không đổi", () => {
    const from = { x: 100, y: 500, width: 104, height: 104 }, to = { x: 0, y: 0, width: 104, height: 104 };
    const fr = snapFrames(from, to, 11);
    expect(fr).toHaveLength(11);
    expect(fr[10]).toEqual(to);
    let prev = Infinity;
    for (const f of fr) { const d = Math.hypot(f.x - to.x, f.y - to.y); expect(d).toBeLessThanOrEqual(prev); prev = d; expect(f.width).toBe(104); }
    expect(snapFrames(from, to, 0)).toEqual([to]);
    expect(snapFrames(from, to, Number.NaN)).toEqual([to]);
  });
  it("easeOutCubic: 0→0, 1→1, đơn điệu, kẹp", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(2)).toBe(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
  it("orbCenter", () => { expect(orbCenter({ x: 10, y: 20, width: 104, height: 104 })).toEqual({ x: 62, y: 72 }); });
});

describe("insideOrb (vùng bấm tròn, có trễ)", () => {
  const rect = { left: 20, top: 20, right: 84, bottom: 84 };
  it("tâm trong, góc hộp vuông NGOÀI (vùng bấm tròn, không vuông)", () => {
    expect(insideOrb(rect, 52, 52, false)).toBe(true);
    expect(insideOrb(rect, 21, 21, false)).toBe(false);
    expect(insideOrb(rect, 52, 52 + 32 + 1, false)).toBe(true);
    expect(insideOrb(rect, 52, 52 + 32 + 3, false)).toBe(false);
  });
  it("trễ: đã ở trong thì ra chậm hơn (chống nháy ở biên)", () => {
    const x = 52 + 32 + 5;
    expect(insideOrb(rect, x, 52, false)).toBe(false);
    expect(insideOrb(rect, x, 52, true)).toBe(true);
    expect(insideOrb(rect, 52 + 32 + 9, 52, true)).toBe(false);
  });
});

describe("OrbReport", () => {
  it("hợp lệ; thiếu khóa → mặc định", () => {
    expect(parseOrbReport({})).toEqual(DEFAULT_ORB_REPORT);
    expect(parseOrbReport({ pinned: true, assistantLive: true, assistant: "speaking" })).toEqual({ pinned: true, expanded: false, assistantLive: true, assistant: "speaking", orbShown: false });
  });
  it("từ chối khóa lạ, sai kiểu, pha lạ, mảng/null/prototype lạ", () => {
    for (const v of [null, undefined, 1, "x", [], { x: 1 }, { pinned: "yes" }, { pinned: 1 }, { assistant: "shouting" }, { assistant: 5 }, { pinned: true, expanded: true, assistantLive: true, assistant: "idle", orbShown: true, extra: 1 }, Object.create({ pinned: true })]) {
      expect(parseOrbReport(v)).toBeNull();
    }
  });
  it("sameOrbReport", () => {
    const a = { ...DEFAULT_ORB_REPORT };
    expect(sameOrbReport(a, { ...a })).toBe(true);
    for (const k of ["pinned", "expanded", "assistantLive", "orbShown"] as const) expect(sameOrbReport(a, { ...a, [k]: true })).toBe(false);
    expect(sameOrbReport(a, { ...a, assistant: "thinking" })).toBe(false);
  });
});

describe("bóng trò chuyện: cửa sổ lớn quanh quả cầu, khung chữ xếp dọc", () => {
  const wa = D1.workArea;
  const box = (x: number, y: number): OrbRect => ({ x, y, width: ORB_WINDOW, height: ORB_WINDOW });
  const need = ORB_CHAT_H - ORB_WINDOW;
  const same = (a: OrbRect, b: OrbRect, msg = "") => { for (const k of ["x", "y", "width", "height"] as const) expect(Math.abs(a[k] - b[k]), `${msg} ${k}: ${a[k]} ≠ ${b[k]}`).toBeLessThan(1e-6); };

  it("xa mép trái/phải thì Orb đứng nguyên chỗ: giữa-trên → khung chữ ở dưới; sát đáy → ở trên", () => {
    const mid = box(716, 0);
    const a = chatRect(mid, wa);
    expect(a.side).toBe("below");
    expect(a.rect).toEqual({ x: 716 - (ORB_CHAT_W - ORB_WINDOW) / 2, y: 0, width: ORB_CHAT_W, height: ORB_CHAT_H });
    expect(a.rect).toEqual(chatWindow(mid, "below"));
    expect(orbBoxOf(a.rect, a.side)).toEqual(mid);
    const bottom = box(716, wa.height - ORB_WINDOW);
    const b = chatRect(bottom, wa);
    expect(b.side).toBe("above");
    expect(b.rect.y + b.rect.height).toBe(wa.y + wa.height);
    expect(orbBoxOf(b.rect, b.side)).toEqual(bottom);
  });
  it("orbBoxOf: không chat (side null/undefined) thì chính là cửa sổ", () => {
    expect(orbBoxOf(box(3, 4), null)).toEqual(box(3, 4));
    expect(orbBoxOf(box(3, 4), undefined)).toEqual(box(3, 4));
  });
  it("prefer được giữ khi còn đủ chỗ, bỏ khi thiếu (đúng ngưỡng, lệch 1 px là đổi)", () => {
    const mid = box(716, 360); // đủ chỗ cả hai phía
    expect(chatRect(mid, wa).side).toBe("below");
    expect(chatRect(mid, wa, "above").side).toBe("above");
    expect(chatRect(mid, wa, "below").side).toBe("below");
    expect(chatRect(box(716, need), wa, "above").side).toBe("above");
    expect(chatRect(box(716, need - 1), wa, "above").side).toBe("below");
    const last = wa.height - ORB_WINDOW - need; // vị trí thấp nhất còn đủ chỗ ở dưới
    expect(chatRect(box(716, last), wa, "below").side).toBe("below");
    expect(chatRect(box(716, last + 1), wa, "below").side).toBe("above");
  });
  it("màn hình quá thấp, không phía nào đủ chỗ → phía rộng hơn, kể cả khi prefer phía kia", () => {
    const low = { x: 0, y: 0, width: 800, height: 300 };
    expect(chatRect(box(300, 20), low, "above").side).toBe("below");
    expect(chatRect(box(300, 180), low, "below").side).toBe("above");
  });
  it("cửa sổ cao 424 để đủ chỗ cho thẻ duyệt, nhưng màn hình thấp thì co lại cho vừa phía đã chọn (không để nút duyệt lọt ngoài màn hình), sàn 304", () => {
    expect(ORB_CHAT_H).toBe(424);
    expect(ORB_CHAT_H_MIN).toBe(304);
    const laptop = { x: 0, y: 0, width: 1280, height: 672 }; // 1080p ở 150%
    for (let y = 0; y <= laptop.height - ORB_WINDOW; y++) {
      const { rect, side } = chatRect(box(500, y), laptop);
      expect(rect.y, `y=${y}`).toBeGreaterThanOrEqual(0);
      expect(rect.y + rect.height, `y=${y}`).toBeLessThanOrEqual(laptop.height);
      expect(rect.height % 4, `y=${y}`).toBe(0);
      expect(orbBoxOf(rect, side), `y=${y}`).toEqual(box(500, y));
    }
    expect(chatRect(box(500, 284), laptop).rect.height).toBe(ORB_WINDOW + 284);
    // Không phía nào đủ cả sàn: giữ cỡ nhỏ nhất như trước.
    expect(chatRect(box(300, 20), { x: 0, y: 0, width: 800, height: 300 }).rect.height).toBe(ORB_CHAT_H_MIN);
    expect(chatWindow(box(100, 0), "below", 340).height).toBe(340);
  });
  it("sát mép trái/phải: quả cầu dịch vào để khung chữ cân trên cùng trục; room hai bên đủ nửa khung", () => {
    const half = ORB_CHAT_W / 2;
    expect(ORB_CHAT_EDGE).toBe(184);
    expect(chatRect(box(716, 0), wa).room).toEqual({ left: half, right: half });
    const l = chatRect(box(0, 300), wa), r = chatRect(box(wa.width - ORB_WINDOW, 300), wa);
    expect(orbBoxOf(l.rect, l.side)).toEqual(box(132, 300));
    expect(l.room).toEqual({ left: ORB_CHAT_EDGE, right: half });
    expect(orbBoxOf(r.rect, r.side)).toEqual(box(wa.width - ORB_WINDOW - 132, 300));
    expect(r.room).toEqual({ left: half, right: ORB_CHAT_EDGE });
    // Màn hình hẹp hơn hai lần ORB_CHAT_EDGE: tâm về giữa (lệch tối đa bước 4).
    expect(chatRect(box(0, 0), { x: 0, y: 0, width: 300, height: 700 }).room).toEqual({ left: 152, right: 148 });
  });
  it("màn hình có gốc âm: room và phía tính theo gốc của màn hình đó", () => {
    const n = D2.workArea, dx = ORB_CHAT_EDGE - ORB_WINDOW / 2;
    const topLeft = chatRect(box(n.x, n.y), n);
    expect(topLeft).toEqual({ rect: { x: n.x + dx - (ORB_CHAT_W - ORB_WINDOW) / 2, y: n.y, width: ORB_CHAT_W, height: ORB_CHAT_H }, side: "below", room: { left: ORB_CHAT_EDGE, right: ORB_CHAT_W / 2 } });
    const br = box(n.x + n.width - ORB_WINDOW, n.y + n.height - ORB_WINDOW);
    const bottomRight = chatRect(br, n);
    expect(bottomRight.side).toBe("above");
    expect(bottomRight.room).toEqual({ left: ORB_CHAT_W / 2, right: ORB_CHAT_EDGE });
    expect(orbBoxOf(bottomRight.rect, bottomRight.side)).toEqual({ ...br, x: br.x - dx });
  });
  it("125/150/175%, mọi cạnh và vị trí: rơi đúng điểm ảnh vật lý, Orb cách mép đủ xa, không tràn trên/dưới, room nằm trong màn hình", () => {
    const areas: OrbRect[] = [D1.workArea, D2.workArea, D4.workArea, { x: 0, y: 0, width: 1537, height: 774 }, { x: -1280, y: -100, width: 1280, height: 680 }];
    for (const s of [1.25, 1.5, 1.75]) for (const area of areas) for (const edge of ORB_EDGES) for (let i = 0; i <= 40; i++) {
      const at = `${s} ${edge} ${i / 40} ${JSON.stringify(area)}`;
      const base = anchorBounds({ edge, t: i / 40 }, { workArea: area, scaleFactor: s });
      const { rect, side, room } = chatRect(base, area);
      for (const v of [rect.x - area.x, rect.y - area.y, rect.width, rect.height]) expect(Math.abs(v * s - Math.round(v * s)), at).toBeLessThan(1e-6);
      const orb = orbBoxOf(rect, side), cx = orb.x + orb.width / 2;
      same({ ...orb, x: base.x }, base, at);
      expect(cx - area.x, at).toBeGreaterThanOrEqual(ORB_CHAT_EDGE - 1e-6);
      expect(area.x + area.width - cx, at).toBeGreaterThanOrEqual(ORB_CHAT_EDGE - 1e-6);
      expect(rect.y, at).toBeGreaterThanOrEqual(area.y - 1e-6);
      expect(rect.y + rect.height, at).toBeLessThanOrEqual(area.y + area.height + 1e-6);
      expect(cx - room.left, at).toBeGreaterThanOrEqual(area.x - 0.5 - 1e-6);
      expect(cx + room.right, at).toBeLessThanOrEqual(area.x + area.width + 0.5 + 1e-6);
      for (const v of [room.left, room.right]) { expect(v, at).toBeGreaterThanOrEqual(181); expect(v, at).toBeLessThanOrEqual(ORB_CHAT_W / 2); }
    }
  });
});
