// Chủ dự án báo: chuột đi từ phải sang trái, từ dưới lên trên mà bấm thì con vật chạy sang bên kia rồi mới vỗ; gõ phím thì nó to nhỏ.
import { describe, expect, it } from "vitest";
import { createBeast, type BeastKind } from "../../src/core/symbi/beast";
import { BRAIN, createSymbiBrain } from "../../src/core/symbi/brain";
import { createVenomPet } from "../../src/core/symbi/venom-pet";
import { SYMBI_KINDS, type SymbiFrame, type SymbiKind } from "../../src/core/symbi/types";

const BEASTS = ["cat", "dog"] as const, NAMES = ["phải", "phải xuống", "xuống", "trái xuống", "trái", "trái lên", "lên", "phải lên"], MODES = ["thường", "có chữ", "gõ phím", "làm việc lâu"] as const;
/** đi theo chuột, và thú cưng làm con trỏ */ const WAYS = [["đi theo", false], ["làm con trỏ", true]] as const;
const seeded = (q: number) => () => (q = (q * 16807) % 2147483647) / 2147483647, FEET = BRAIN.feet;
function hand(kind: SymbiKind, seed: number, asCursor = false, x = 1280, y = 720) {
  const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, asCursor, rand: seeded(seed) }); b.room({ x: 0, y: 0, width: 2560, height: 1440 }); b.pointer(x, y, 0); let t = 0;
  const go = (s: number, each?: (f: SymbiFrame) => void) => { for (let i = 0; i < Math.round(s * 60); i++) { t += 1000 / 60; const f = b.step(1 / 60); each?.(f); } };
  const move = (s: number, dx: number, dy: number, each?: (f: SymbiFrame) => void) => { const x0 = b.frame.cx, y0 = b.frame.cy, n = Math.round(s * 60); for (let i = 1; i <= n; i++) { const e = (i / n) ** 2 * (3 - (2 * i) / n); b.pointer(Math.round(x0 + dx * e), Math.round(y0 + dy * e), t); go(1 / 60, each); } };
  return { b, go, move, click() { b.button("left", true); b.button("left", false); } };
}
/** đưa chuột 0,45 giây theo hướng d rồi bấm sau `wait` giây */
function tap(kind: SymbiKind, d: number, mode: (typeof MODES)[number], wait: number, seed: number, asCursor = false) {
  const h = hand(kind, seed, asCursor), ux = Math.cos((d * Math.PI) / 4), uy = Math.sin((d * Math.PI) / 4); h.go(1.2);
  if (mode === "làm việc lâu") for (let i = 0; i < 12; i++) { h.move(0.9, i % 2 ? -200 : 200, 0); h.go(0.8); } else if (mode !== "thường") h.b.shape(mode === "có chữ" ? "text" : "hidden");
  h.move(0.45, ux * 340, uy * 340); h.go(wait); const { cx, cy } = h.b.frame; h.click(); let hit = 9, k = 0, past = -99, path = 0, { x, y } = h.b.frame;
  h.go(1.2, (f) => { k++; if (f.hits.length && hit > 8) hit = k / 60; past = Math.max(past, (f.x - cx) * ux + (f.y + FEET - cy) * uy); path += Math.hypot(f.x - x, f.y - y); x = f.x; y = f.y; });
  return { hit, past, path, dx: x - cx, dy: y + FEET - cy };
}

describe.each(WAYS)("%s: chuột tới từ hướng nào cũng vỗ ngay tại chỗ", (_way, asCursor) => {
  for (const kind of BEASTS) it.each(MODES)(`${kind}, %s: vỗ trong 0,1 giây, không chạy vượt sang bên kia con trỏ`, (mode) => {
    for (let d = 0; d < 8; d++) for (const wait of [0, 0.05, 0.2, 0.6]) { const r = tap(kind, d, mode, wait, 3 + d, asCursor), at = `${NAMES[d]}, bấm sau ${wait}s`; expect(r.hit, at).toBeLessThanOrEqual(0.1); expect(r.past, at).toBeLessThan(4); expect(r.path, at).toBeLessThan(75); }
  });
  it.each(BEASTS)("%s: bên trái và bên phải là ảnh gương của nhau", (kind) => {
    for (const mode of MODES) for (const [a, b] of [[0, 4], [1, 3], [7, 5]] as const) { const p = tap(kind, a, mode, 0.3, 5, asCursor), q = tap(kind, b, mode, 0.3, 5, asCursor), at = `${mode}: ${NAMES[a]} và ${NAMES[b]}`; expect(Math.abs(p.dx + q.dx), at).toBeLessThan(12); expect(Math.abs(p.dy - q.dy), at).toBeLessThan(12); }
  });
  it.each(BEASTS)("%s: đang chạy theo mà bấm giữa đường cũng không vượt lên trước", (kind) => {
    for (let d = 0; d < 8; d++) { const h = hand(kind, 9, asCursor), ux = Math.cos((d * Math.PI) / 4), uy = Math.sin((d * Math.PI) / 4); h.go(1.2); let k = 0, past = -99; h.move(1.2, ux * 600, uy * 600, (f) => { if (++k % 18 === 0) h.click(); if (k > 30) past = Math.max(past, (f.x - f.cx) * ux + (f.y + FEET - f.cy) * uy); }); expect(past, NAMES[d]).toBeLessThan(4); }
  });
});

describe.each(WAYS)("%s: đổi hướng", (_way, asCursor) => {
  it.each(BEASTS)("%s: vừa tới nơi đã quay đầu, đi ngược qua người: nằm lại phía sau, không chạy trước con trỏ", (kind) => {
    for (let d = 0; d < 8; d++) for (const rest of [0, 0.2, 0.5]) for (const len of [70, 160]) for (const sec of [0.25, 0.9]) { const h = hand(kind, 5, asCursor), ux = Math.cos((d * Math.PI) / 4), uy = Math.sin((d * Math.PI) / 4); h.go(1.2); h.move(0.4, -ux * 300, -uy * 300); h.go(rest); h.move(sec, ux * len, uy * len); h.click(); h.go(1); const f = h.b.frame; expect((f.x - f.cx) * ux + (f.y + FEET - f.cy) * uy, `${NAMES[d]} nghỉ ${rest} đi ${len}/${sec}`).toBeLessThan(0); }
  });
  it.each(BEASTS)("%s: rê rất chậm về phía mình thì để con trỏ đi qua, không bị đẩy lùi suốt đường, không dính trên con trỏ", (kind) => {
    for (const speed of [20, 40, 70, 110]) for (const way of [1, -1] as const) { const h = hand(kind, 5, asCursor); let front = 0, on = 0, n = 0; h.b.options({ scale: 1, sleepSec: 300, mode: "follow", calm: true, kind, asCursor }); /* đang rình thì cố ý lùi lấy đà trước con mồi bò chậm, nên tắt việc tự làm */ h.go(1.2); h.move(0.45, -way * 300, 0); h.go(1.5); const { cx, cy } = h.b.frame, all = Math.round((200 / speed) * 60); for (let i = 1; i <= all; i++) { h.b.pointer(Math.round(cx + (way * 200 * i) / all), cy, 5000 + i * 16.7); h.go(1 / 60, (f) => { n++; if ((f.x - f.cx) * way > 3) front++; if (Math.hypot(f.x - f.cx, f.y + FEET - f.cy) < 4) on++; }); } expect((front / n) * 200, `${speed}`).toBeLessThan(40); expect(on / 60, `${speed}`).toBeLessThan(0.6); }
  });
});

describe("chuyện nhỏ quanh con trỏ", () => {
  it.each(BEASTS)("%s: hất chuột ngắn chưa qua người thì ở nguyên bên đang đứng", (kind) => {
    for (const way of [1, -1] as const) for (const len of [10, 18, 22]) for (const sec of [0.08, 0.12]) { const h = hand(kind, 5); h.go(1.2); h.move(0.45, -way * 300, 0); h.go(1.5); h.move(sec, way * len, 0); h.click(); h.go(1.2); expect((h.b.frame.x - h.b.frame.cx) * way, `${len}/${sec}`).toBeGreaterThan(10); }
  });
  it.each(BEASTS)("%s: đứng ngay dưới hay ngay trên con trỏ mà chuột nhích ngang vài px thì không quay qua quay lại", (kind) => {
    for (const way of [1, -1] as const) for (const size of [6, 14]) for (const first of [1, -1]) { const h = hand(kind, 5), c = createBeast(kind, seeded(5)); let side = 0, turns = 0; h.b.options({ scale: 1, sleepSec: 300, mode: "follow", calm: true, kind }); h.go(1.2, (f) => c.step(f, 1)); h.move(0.45, 0, way * 300, (f) => c.step(f, 1)); h.go(1.5, (f) => c.step(f, 1)); const see = (f: SymbiFrame) => { c.step(f, 1); const q = Math.cos(c.yaw); if (Math.abs(q) > 0.4) { if (side && Math.sign(q) !== side) turns++; side = Math.sign(q); } }; for (let i = 0; i < 6; i++) { h.move(0.2, (i % 2 ? -1 : 1) * first * size, 0, see); h.go(0.2, see); } expect(turns, `${way} ${size}`).toBeLessThanOrEqual(1); }
  });
  it.each(BEASTS)("%s: con trỏ lướt ngược qua người rồi dừng thì quay lại nhìn ngay, không đứng quay lưng", (kind) => {
    for (const way of [1, -1] as const) for (const len of [45, 75, 120]) for (const sec of [0.2, 0.5]) { const h = hand(kind, 5), c = createBeast(kind, seeded(5)), see = (f: SymbiFrame) => c.step(f, 1); let away = 0, k = 0; h.go(1.2, see); h.move(0.45, -way * 300, 0, see); h.go(1.5, see); h.move(sec, way * len, 0, see); h.go(1.8, (f) => { see(f); if (++k > 30 && Math.cos(c.yaw) * Math.sign(f.cx - f.x) < -0.3) away++; }); expect(away / 60, `${len}/${sec}`).toBeLessThan(0.4); }
  });
  it.each(BEASTS)("%s làm con trỏ, sát mép trên màn hình: đổi hướng ngang vẫn theo sau", (kind) => {
    for (const y of [2, 15, 40]) for (const way of [1, -1] as const) for (const [len, sec] of [[80, 0.3], [200, 0.8], [500, 1.2]] as const) { const h = hand(kind, 5, true, 1280, y); h.go(1.2); h.move(0.4, -way * 300, 0); h.go(0.5); h.move(sec, way * len, 0); h.go(0.3); expect((h.b.frame.x - h.b.frame.cx) * way, `y=${y} ${len}`).toBeLessThan(3); }
  });
  it.each(BEASTS)("%s: bấm lúc chuột còn đang đi lên rồi mới dừng: thân không bị kéo giật lùi về chỗ vừa vỗ", (kind) => {
    for (const [, asCursor] of WAYS) for (const speed of [300, 600, 1000]) for (const more of [0.05, 0.1, 0.15, 0.2]) { const h = hand(kind, 5, asCursor), c = createBeast(kind, seeded(5)); let top = Infinity, back = 0; const see = (f: SymbiFrame) => { c.step(f, 1); top = Math.min(top, c.ground); back = Math.max(back, c.ground - top); }; h.go(1.5, see); h.move(0.35, 0, -speed * 0.35, see); h.click(); top = Infinity; back = 0; h.move(more, 0, -speed * more, see); h.go(0.6, see); expect(back, `${asCursor} ${speed} ${more}`).toBeLessThan(15); }
  });
  it.each(SYMBI_KINDS)("%s làm con trỏ, lướt ngang đều sát mép trên: thân đi đều theo, không tụt lại rồi giật tới", (kind) => {
    for (const y of [0, 8, 20]) for (const speed of [300, 800, 1200]) { const h = hand(kind, 5, true, 600, y); h.go(1.2); let x = h.b.frame.x, most = 0; const from = h.b.frame.cx; for (let i = 1; i <= 60; i++) { h.b.pointer(Math.round(from + (speed * i) / 60), y, 2000 + i * 16.7); h.go(1 / 60, (f) => { if (i > 25) most = Math.max(most, Math.abs(f.x - x)); x = f.x; }); } expect(most, `y=${y} ${speed}`).toBeLessThan((speed / 60) * 1.35 + 1); }
  });
  it.each(BEASTS)("%s làm con trỏ: bấm phải xong không bỏ con trỏ quá bốn giây dù menu đã đóng", (kind) => {
    const h = hand(kind, 5, true); h.go(1.2); h.b.button("right", true); h.b.button("right", false); h.go(0.5); h.move(0.6, 150, 200); for (let i = 0; i < 12; i++) { h.move(0.2, i % 2 ? -3 : 3, 0); h.go(0.2); } expect(Math.hypot(h.b.frame.x - h.b.frame.cx, h.b.frame.y + FEET - h.b.frame.cy)).toBeLessThan(40);
  });
});

describe.each(WAYS)("%s: đi thẳng lên, đi thẳng xuống", (_way, asCursor) => {
  /** đi dọc rồi bấm; trả về mọi khung sau cú bấm */
  const vertical = (kind: BeastKind, way: 1 | -1, button: "left" | "right", mode: "arrow" | "text" | "hidden", len = 330) => { const h = hand(kind, 6, asCursor), c = createBeast(kind, seeded(6)), see = (f: SymbiFrame) => c.step(f, 1); h.go(1.2, see); h.b.shape(mode); h.move(0.5, 0, way * len, see); h.go(0.06, see); h.b.button(button, true); h.b.button(button, false);
    const out: { t: number; dx: number; dy: number; yaw: number; head: number; reach: number; side: number; miss: number }[] = []; let k = 0; h.go(2.4, (f) => { c.step(f, 1); const p = c.paws.find((q) => q.strike >= 0); out.push({ t: ++k / 60, dx: f.x - f.cx, dy: f.y + FEET - f.cy, yaw: Math.sin(c.yaw), head: Math.sin(c.headYaw), reach: p ? Math.abs(p.px - c.chest.x) : 0, side: p ? Math.sign(p.px - c.chest.x) : 0, miss: p ? Math.hypot(p.px - f.cx, p.py - f.cy) : 99 }); }); return out; };
  it.each(BEASTS)("%s: đứng thẳng ngay sau con trỏ, không lệch hẳn sang bên; vỗ trúng", (kind) => {
    for (const way of [1, -1] as const) for (const mode of ["arrow", "text", "hidden"] as const) for (const len of [120, 330]) { const r = vertical(kind, way, "left", mode, len), at = `${way > 0 ? "xuống" : "lên"} ${len} ${mode}`; for (const f of r) { expect(Math.abs(f.dx), at).toBeLessThan(len > 200 ? 9 : 18); if (f.t > 0.2) expect(-f.dy * way, at).toBeGreaterThan(5); } expect(Math.min(...r.map((f) => f.miss)), at).toBeLessThan(4); }
  });
  it.each(BEASTS)("%s: đi lên thì quay lưng mà vỗ, vỗ xong một lúc mới quay mặt ra; đi xuống thì mặt luôn hướng ra ngoài", (kind) => {
    const up = vertical(kind, -1, "left", "arrow"); for (const f of up) if (f.t < 0.6) { expect(f.yaw, `${f.t}`).toBeLessThan(-0.6); expect(f.head, `${f.t}`).toBeLessThan(-0.3); } expect(up.at(-1)!.yaw).toBeGreaterThan(0.3);
    for (const f of vertical(kind, 1, "left", "arrow")) { expect(f.yaw).toBeGreaterThan(0.3); expect(f.head).toBeGreaterThan(0.2); }
  });
  it.each(BEASTS)("%s: quay lưng mà vỗ thì tay giơ hẳn ra ngoài thân, chuột trái tay trái, chuột phải tay phải", (kind) => {
    for (const [button, side] of [["left", -1], ["right", 1]] as const) { const raised = vertical(kind, -1, button, "arrow").filter((f) => f.t < 0.08).reduce((a, b) => (b.reach > a.reach ? b : a)); expect(raised.side, button).toBe(side); expect(raised.reach, button).toBeGreaterThan(14); }
  });
});

describe("giữ nguyên cỡ đã chỉnh", () => {
  /** kéo dài xương đùi khi thân nghiêng thì không tính: đo bán kính đầu, thứ không đổi theo dáng */
  const head = (kind: BeastKind, mode: string) => { const h = hand(kind, 4), c = createBeast(kind, seeded(4)); let lo = 99, hi = 0; const see = (f: SymbiFrame) => { c.step(f, 1); lo = Math.min(lo, c.head.r); hi = Math.max(hi, c.head.r); };
    h.go(1, see); if (mode === "text" || mode === "hidden") h.b.shape(mode); if (mode === "menu") { h.b.button("right", true); h.b.button("right", false); } h.go(1.5, see); h.move(0.5, -300, 0, see); h.b.shape("arrow"); h.click(); h.go(1.5, see); if (mode === "work") for (let i = 0; i < 12; i++) { h.move(0.9, i % 2 ? -200 : 200, 0, see); h.go(0.8, see); } h.b.alive(false); h.go(0.6, see); h.b.alive(true); h.go(0.6, see); return hi / lo; };
  it.each(BEASTS)("%s làm con trỏ: con trỏ lao xuyên qua người thì theo sau, không bị đẩy chạy trước", (kind) => {
    for (const len of [60, 150, 400]) for (const way of [1, -1] as const) { const h = hand(kind, 8, true); h.go(1.2); h.move(0.25, -way * 200, 0); h.go(0.6); h.move(0.3, way * len, 0); h.go(0.4); expect((h.b.frame.x - h.b.frame.cx) * way, `${way * len}`).toBeLessThan(-15); }
  });
  it.each(BEASTS)("%s: gõ phím, có chữ, mở menu, làm việc lâu, hiện ra và tan đi đều một cỡ", (kind) => { for (const mode of ["text", "hidden", "menu", "work"]) expect(head(kind, mode), mode).toBeLessThan(1.001); });
  it("venom: gõ phím, rê qua chữ thì thân và đầu không lún xuống, không nhỏ đi", () => {
    const tall = (shape: "arrow" | "text" | "hidden") => { const h = hand("venom", 4), c = createVenomPet(8, seeded(4)); let sum = 0, n = 0, s = 0; h.go(1, (f) => c.step(f, 1)); h.b.shape(shape); h.go(3, (f) => { c.step(f, 1); if (++n > 90) { sum += c.ground - c.hy; s = Math.max(s, Math.abs(c.s - 1)); } }); expect(s).toBe(0); return sum / (n - 90); };
    const usual = tall("arrow"); for (const shape of ["text", "hidden"] as const) expect(Math.abs(tall(shape) - usual), shape).toBeLessThan(2);
  });
  it.each(SYMBI_KINDS)("%s: khung của não không còn số nào bảo thu nhỏ", (kind) => { const h = hand(kind, 4); h.b.shape("text"); h.go(2); expect(h.b.frame).not.toHaveProperty("small"); });
});
