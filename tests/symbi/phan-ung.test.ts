// Chủ dự án: mười ba hành động (Di chuyển … Tự chơi) phải đúng với thao tác và đáp ngay, không trễ.
// Đo từ lúc tin chuột tới bộ điều khiển đến khung đầu tiên mang phản ứng, hẹn giờ làm tròn 15,6 ms như Windows, lớp phủ gọi beat ở 144 Hz.
import { describe, expect, it } from "vitest";
import { createBeast } from "../../src/core/symbi/beast";
import { BRAIN, createSymbiBrain, type BrainOptions, type SymbiBrain } from "../../src/core/symbi/brain";
import { createCues } from "../../src/core/symbi/cues";
import { ShakeDetector } from "../../src/core/symbi/shake";
import { DEFAULT_SYMBI, SYMBI_DEMOS, SYMBI_KINDS, type SymbiDemo, type SymbiFrame, type SymbiKind, type SymbiSettings } from "../../src/core/symbi/types";
import { createSymbiController, type SymbiEnv, type SymbiShot } from "../../src/main/symbi/controller";
import { parseSignal } from "../../src/main/symbi/input";
import { INPUT_SCRIPT } from "../../src/main/symbi/input-script";

const TICK = 15.625, BEAT = 1000 / 144;
type Path = (t: number) => readonly [number, number];
type Seen = SymbiShot & { t: number };

function rig(s: SymbiSettings) {
  let now = 0, at: [number, number] = [700, 400], path: Path | null = null, timer: { at: number; fn: () => void; id: number } | null = null, seq = 0, live = false, next = BEAT;
  const shots: Seen[] = [], cursor = () => { if (path) { const [x, y] = path(now); at = [Math.round(x), Math.round(y)]; } return { x: at[0], y: at[1] }; };
  const got = (f: SymbiShot) => { shots.push({ ...f, hits: [...f.hits], t: now }); live = f.live; };
  const env: SymbiEnv = {
    open: () => ({ bounds: () => {}, raise: () => {}, look: () => {}, press: () => {}, frame: (f) => { got(f); c.place(f.wx, f.wy); }, show: () => {}, hide: () => {}, destroy: () => {}, alive: () => true }),
    cursor, display: () => ({ x: 0, y: 0, width: 1536, height: 864, hz: 144, k: 1.25 }), blocked: () => false, calm: () => false, lang: () => "vi", now: () => now,
    setTimer: (fn, ms) => { const id = ++seq; timer = { at: Math.ceil((now + Math.max(1, ms)) / TICK) * TICK, fn, id }; return id; }, clearTimer: (h) => { if (timer?.id === h) timer = null; },
  };
  const c = createSymbiController(env);
  /** chạy tới mốc `end`; trả về sớm khi `done` đúng */
  const to = (end: number, done?: () => boolean): void => {
    while (now < end && !done?.()) {
      const t = timer?.at ?? Infinity;
      now = Math.max(now, Math.min(end, t, next));
      if (timer && timer.at <= now) { const fn = timer.fn; timer = null; fn(); }
      if (now >= next) { next += BEAT; if (live) { const f = c.beat(now); if (f) { got(f); c.place(f.wx, f.wy); } } }
    }
  };
  c.apply(s);
  return {
    c, shots, to, get now() { return now; },
    /** đi từ chỗ đang đứng theo `p` (dời so với chỗ đó, giây tính từ bây giờ); đang đứng yên mà đi thì tiến trình phụ báo "P" */
    move(p: ((sec: number) => readonly [number, number]) | null) { const [x, y] = [cursor().x, cursor().y], t0 = now; path = p && ((t) => { const [dx, dy] = p((t - t0) / 1000); return [x + dx, y + dy]; }); if (p) { to(now + 2); c.signal({ kind: "moved" }); } },
    button: (b: "left" | "right" | "middle", down = true) => c.signal({ kind: "button", button: b, down }),
  };
}
type Rig = ReturnType<typeof rig>;

const PET = (kind: SymbiKind, o: Partial<SymbiSettings> = {}): SymbiSettings => ({ ...DEFAULT_SYMBI, pet: true, hideCursor: true, kind, size: 50, sound: "subtle", sleepSec: 10, ...o });
/** đã rê chuột một đoạn rồi để yên `idle` ms */
function settled(kind: SymbiKind, idle: number, o: Partial<SymbiSettings> = {}): Rig {
  const r = rig(PET(kind, o)); r.to(1000); r.move((t) => [300 * t, 0]); r.to(1400); r.move(null); r.to(1400 + idle); return r;
}
/** ms từ lúc thao tác tới khung đầu tiên thỏa `seen`; -1 = không bao giờ */
function react(r: Rig, act: (r: Rig) => void, seen: (f: Seen, was: Seen) => boolean, most = 3000): number {
  const t0 = r.now, n = r.shots.length, was = r.shots.at(-1)!, hit = () => r.shots.slice(n).find((f) => seen(f, was));
  act(r); r.to(t0 + most, () => !!hit());
  return (hit()?.t ?? t0 - 1) - t0;
}
const zig = (amp: number, hz: number) => (r: Rig) => r.move((t) => { const u = (t * hz) % 1; return [amp * (u < 0.5 ? u * 2 : 2 - u * 2), 0]; });

/** mỗi dòng: tên nút trong Cài đặt, thao tác thật, dấu hiệu thấy trên hình, hạn chót (ms) */
const TABLE: readonly (readonly [SymbiDemo, string, (r: Rig) => void, (f: Seen, was: Seen) => boolean, number])[] = [
  ["move", "Di chuyển", (r) => r.move((t) => [400 * t, 0]), (f, was) => Math.abs(f.x - was.x) > 1, 40],
  ["left", "Bấm trái", (r) => r.button("left"), (f) => f.hits.includes("left"), 20],
  ["right", "Bấm phải", (r) => r.button("right"), (f) => f.hits.includes("right"), 20],
  ["middle", "Bấm giữa", (r) => r.button("middle"), (f) => f.hits.includes("middle"), 20],
  ["grip", "Kéo", (r) => { r.button("left"); r.move((t) => [400 * t, 0]); }, (f) => f.act === "grip", 50],
  ["charge", "Nhấn giữ", (r) => r.button("left"), (f) => f.act === "charge", BRAIN.chargeAfter * 1000 + 30],
  ["scroll", "Cuộn", (r) => r.c.signal({ kind: "wheel", notches: -0.1 }), (f) => f.act === "scroll", 40],
  ["load", "Chờ máy", (r) => r.c.signal({ kind: "shape", shape: "wait" }), (f) => f.act === "load", 40],
  ["roar", "Âm lượng", (r) => r.c.signal({ kind: "volume" }), (f) => f.act === "roar", 40],
  // lắc thì phải thấy vài lượt qua lại mới biết là lắc: hạn này là số lượt cần có (lắc nhẹ 3 lần/giây, lắc mạnh 4 lần/giây)
  ["purr", "Lắc nhẹ", zig(70, 3), (f) => f.act === "purr", 750],
  ["dizzy", "Lắc mạnh", zig(150, 4), (f) => f.act === "dizzy", 600],
];
const STATES = [["đang thức", 600], ["đang ngủ", 20_000], ["ngủ sâu", 90_000]] as const;

it("bảng phản ứng đủ mười ba hành động của Cài đặt", () => expect([...TABLE.map((r) => r[0]), "sleep", "play"].sort()).toEqual([...SYMBI_DEMOS].sort()));

describe.each(SYMBI_KINDS)("thao tác thật → phản ứng: %s", (kind) => {
  it.each(TABLE)("%s (%s): đúng hành động và kịp hạn, thức hay ngủ", (_demo, _name, act, seen, most) => {
    for (const [state, idle] of STATES) { const ms = react(settled(kind, idle), act, seen); expect(ms, `${state}: không thấy`).toBeGreaterThanOrEqual(0); expect(ms, `${state}: trễ`).toBeLessThanOrEqual(most); }
  });
  it("Ngủ: nằm xuống trước, ngủ đúng số giây đã đặt", () => {
    const r = settled(kind, 0), from = r.now; r.to(from + 12_000);
    const first = (a: string) => r.shots.find((f) => f.t >= from && f.act === a)!.t - from;
    expect(first("rest")).toBeGreaterThan(5500); expect(first("rest")).toBeLessThan(7000); expect(Math.abs(first("sleep") - 10_000)).toBeLessThan(250);
  });
  it("Tự chơi: để yên vài giây là tự làm trò, chuột đi thật thì bỏ ngay", () => {
    const r = settled(kind, 0), from = r.now; r.to(from + 6000, () => !!r.shots.at(-1)!.whim);
    expect(r.shots.at(-1)!.whim).toBeTruthy(); expect(r.now - from).toBeLessThan(4500);
    expect(react(r, (q) => q.move((t) => [400 * t, 0]), (f) => !f.whim)).toBeLessThanOrEqual(120);
  });
});

describe("bộ điều khiển", () => {
  it("bấm ngay sau khi rê, con trỏ đã đi tiếp từ lần hỏi trước: không bị đọc thành kéo", () => {
    for (const kind of SYMBI_KINDS) {
      const r = settled(kind, 3000); // đang hẹn thưa: chỗ con trỏ trong não là chỗ cũ
      r.move((t) => [Math.min(t * 20_000, 60), 0]); r.to(r.now + 1); const n = r.shots.length; r.button("left"); r.to(r.now + 60); r.button("left", false); r.to(r.now + 300);
      expect(r.shots.slice(n).filter((f) => f.act === "grip"), kind).toEqual([]); expect(r.shots.slice(n).flatMap((f) => f.hits)).toEqual(["left"]);
    }
  });
  it("chuột nhúc nhích lúc ngủ sâu mà tiến trình phụ báo: vẽ ngay, không đợi nhịp hỏi 110 ms", () => {
    const r = settled("cat", 90_000), n = r.shots.length; r.move((t) => [400 * t, 0]); expect(r.shots.length).toBeGreaterThan(n); r.to(r.now + 20); expect(r.shots.at(-1)!.cx).toBeGreaterThan(r.shots[n - 1]!.cx);
  });
  it("tin báo tới trước khi con trỏ kịp dời: hỏi dày một lúc rồi mới nghỉ lại", () => {
    const r = settled("cat", 90_000), n = r.shots.length; r.c.signal({ kind: "moved" }); r.to(r.now + 40); expect(r.shots.length).toBe(n);
    r.move(null); const t = r.now; r.move((s) => [400 * s, 0]); expect(r.shots.at(-1)!.t).toBeLessThanOrEqual(t + 20);
  });
  it("đọc dòng mới của tiến trình phụ, và script có gửi chúng", () => {
    expect(parseSignal("P")).toEqual({ kind: "moved" }); expect(parseSignal("H -120")).toEqual({ kind: "wheel", notches: -1, side: true }); expect(parseSignal("W 120")).toEqual({ kind: "wheel", notches: 1 });
    for (const s of [`Say("P")`, `Say("H "`, "SetTimer(win, (IntPtr)1, 30,"]) expect(INPUT_SCRIPT, s).toContain(s);
  });
});

const seeded = (q = 7) => () => (q = (q * 16807) % 2147483647) / 2147483647;
const make = (kind: SymbiKind, o: Partial<BrainOptions> = {}) => { const b = createSymbiBrain({ scale: 1, sleepSec: 300, mode: "follow", calm: false, kind, asCursor: true, rand: seeded(), ...o }); b.room({ x: 0, y: 0, width: 1920, height: 1080 }); b.pointer(900, 500, 0); run(b, 1); return b; };
const run = (b: SymbiBrain, sec: number, each?: (f: SymbiFrame, t: number) => void) => { for (let i = 1; i <= Math.round(sec * 60); i++) { const f = b.step(1 / 60); each?.(f, i / 60); } return b.frame; };
const click = (b: SymbiBrain, button: "left" | "right" | "middle" = "left") => { b.button(button, true); b.button(button, false); };
/** đưa thú cưng vào một màn đang diễn dở */
const SHOWS = { roar: (b: SymbiBrain) => b.volume(), purr: (b: SymbiBrain) => b.demo("purr"), dizzy: (b: SymbiBrain) => b.demo("dizzy") } as const;

describe.each(SYMBI_KINDS)("thao tác mới chen ngang việc đang diễn: %s", (kind) => {
  it.each(Object.keys(SHOWS) as (keyof typeof SHOWS)[])("đang %s mà bấm, cuộn, kéo, giữ: theo việc mới ngay", (show) => {
    const start = () => { const b = make(kind); SHOWS[show](b); run(b, 0.4); expect(b.frame.act).toBe(show); return b; };
    for (const button of ["left", "right", "middle"] as const) { const b = start(); click(b, button); const f = b.step(1 / 60); expect(f.hits, button).toEqual([button]); expect(f.act).not.toBe(show); }
    { const b = start(); b.wheel(1); expect(b.step(1 / 60).act).toBe("scroll"); }
    { const b = start(); b.button("left", true); b.pointer(940, 500, 9000); expect(b.step(1 / 60).act).toBe("grip"); }
    { const b = start(); b.button("left", true); run(b, BRAIN.chargeAfter + 0.05); expect(b.frame.act).toBe("charge"); }
  });
  it("đang choáng mà vặn âm lượng thì kêu; đang gào mà lắc nhẹ thì gừ", () => {
    const b = make(kind); b.demo("dizzy"); run(b, 0.4); b.volume(); expect(b.step(1 / 60).act).toBe("roar");
    const c = make(kind); c.volume(); run(c, 0.2); let t = 5000, x = 900, seen = false; for (let i = 0; i < 90; i++) { t += 1000 / 60; const u = ((i / 60) * 3) % 1; c.pointer(Math.round(x + 70 * (u < 0.5 ? u * 2 : 2 - u * 2)), 500, t); if (c.step(1 / 60).act === "purr") seen = true; } expect(seen).toBe(true);
  });
  it("lăn trên biểu tượng loa (vừa cuộn vừa đổi âm lượng): không nhấp nháy giữa cuộn và gọi", () => {
    const b = make(kind); let flips = 0, was = ""; for (let i = 0; i < 60; i++) { if (i % 6 === 0) { b.wheel(1); b.volume(); } const a = b.step(1 / 60).act; if (a !== was) flips++; was = a; } expect(flips).toBeLessThanOrEqual(2);
  });
  it("một vạch bàn di chuột cũng cuộn ngay và đủ lâu để thấy; đổi chiều thì quay theo ngay; lăn ngang cũng tính", () => {
    for (const [n, side] of [[0.1, false], [-0.25, false], [0.5, true]] as const) { const b = make(kind); b.wheel(n, side); let shown = 0; const f = b.step(1 / 60); expect(f.act).toBe("scroll"); expect(Math.sign(f.spin)).toBe(Math.sign(n)); run(b, 1.5, (g) => { if (g.act === "scroll") shown += 1 / 60; }); expect(shown, `${n}`).toBeGreaterThan(0.4); expect(shown).toBeLessThan(0.8); expect(b.frame.act).not.toBe("scroll"); }
    const b = make(kind); for (let i = 0; i < 8; i++) { b.wheel(1); run(b, 0.05); } b.wheel(-1); expect(b.step(1 / 60).spin).toBeLessThan(0);
    // vạch ngang lẫn vào khi đang lăn dọc không lật chiều
    const c = make(kind); c.wheel(1); run(c, 0.05); c.wheel(-0.2, true); expect(c.step(1 / 60).spin).toBeGreaterThan(0);
  });
  it("lăn chậm hai nấc mỗi giây: cuộn liền một mạch", () => {
    const b = make(kind); let gaps = 0; b.wheel(1); for (let i = 1; i < 180; i++) { if (i % 30 === 0) b.wheel(1); if (b.step(1 / 60).act !== "scroll") gaps++; } expect(gaps).toBe(0);
  });
  it("đang ngủ mà lăn một nấc: tỉnh một nhịp rồi cuộn, không mất vào lúc vươn vai", () => {
    const b = make(kind, { sleepSec: 10 }); run(b, 13); expect(b.frame.act).toBe("sleep"); b.wheel(1); expect(b.step(1 / 60).act).toBe("wake"); let shown = 0; run(b, 1.5, (f) => { if (f.act === "scroll") shown += 1 / 60; }); expect(shown).toBeGreaterThan(0.4);
  });
  it("đang ngủ mà chỉ nhích một cái: vẫn vươn vai; đi tiếp thì thôi ngay", () => {
    const b = make(kind, { sleepSec: 10 }); run(b, 13); b.pointer(912, 500, 20_000); run(b, 0.6); expect(b.frame.act).toBe("wake");
    b.pointer(940, 500, 20_700); expect(b.step(1 / 60).act).not.toBe("wake");
  });
});

describe("bấm phải khi thú cưng là con trỏ", () => {
  it.each(SYMBI_KINDS)("%s: chuột rời chỗ bấm là theo ngay, không đứng cạnh menu", (kind) => {
    const b = make(kind); run(b, 0.5); click(b, "right"); run(b, 0.5); let far = 0;
    for (let i = 1; i <= 30; i++) { b.pointer(900 + i * 6, 500 + i * 8, 9000 + i * 16.7); const f = b.step(1 / 60); if (i > 8) far = Math.max(far, Math.hypot(f.x - f.cx, f.y + BRAIN.feet - f.cy)); }
    expect(far).toBeLessThan(90); expect(b.frame.aside).toBe(false); // trong tầm dây căng (đứng cạnh menu thì cách hàng trăm px)
  });
});

describe("Tự chơi nhường tay người", () => {
  it.each(SYMBI_KINDS)("%s: chuột rê đều 300 px/s thì thôi rình, không vồ giữa chừng", (kind) => {
    for (const tied of [true, false]) {
      const c = make(kind, { asCursor: tied, rand: seeded(3) }); let t = 4000, x = 900, started = false, stalk = 0;
      // rình tự nhiên: con mồi nhúc nhích rồi chuột đi thật
      for (let i = 0; i < 4000 && !started; i++) { if (i % 40 === 0) c.pointer((x = 900 + ((i / 40) % 2) * 6), 500, (t += 660)); if (c.step(1 / 60).whim === "stalk") started = true; }
      expect(started, `${tied}: có rình`).toBe(true);
      for (let i = 1; i <= 90; i++) { c.pointer(Math.round(x + i * 5), 500, t + i * 16.7); if (c.step(1 / 60).whim === "stalk" && i > 12) stalk++; }
      expect(stalk, `${tied}`).toBe(0);
    }
  });
});

describe("nút thử trong Cài đặt: trạng thái nào bấm cũng diễn", () => {
  const BEFORE: Record<string, (b: SymbiBrain) => void> = {
    "đang ngủ": (b) => { b.demo("sleep"); run(b, 2); }, "đang choáng": (b) => { b.demo("dizzy"); run(b, 0.5); }, "đang cuộn": (b) => { b.demo("scroll"); run(b, 0.5); }, "đang gào": (b) => { b.demo("roar"); run(b, 0.3); },
  };
  const SEE: Record<SymbiDemo, (f: SymbiFrame) => boolean> = {
    move: (f) => Math.hypot(f.cx - 900, f.cy - 500) > 5, left: (f) => f.hits.includes("left"), right: (f) => f.hits.includes("right"), middle: (f) => f.hits.includes("middle"),
    grip: (f) => f.act === "grip", charge: (f) => f.act === "charge", scroll: (f) => f.act === "scroll", load: (f) => f.act === "load", roar: (f) => f.act === "roar", purr: (f) => f.act === "purr", dizzy: (f) => f.act === "dizzy",
    sleep: (f) => f.act === "sleep", play: (f) => f.whim !== null,
  };
  it.each(SYMBI_KINDS)("%s: mười ba nút", (kind) => {
    for (const [name, before] of Object.entries(BEFORE)) for (const d of SYMBI_DEMOS) {
      const b = make(kind, { asCursor: false }); before(b); b.demo(d); let at = -1; run(b, 1.5, (f, t) => { if (at < 0 && SEE[d](f)) at = t; });
      expect(at, `${name} → ${d}`).toBeGreaterThanOrEqual(0); expect(at, `${name} → ${d}`).toBeLessThan(d === "sleep" ? 0.6 : 0.2);
    }
  });
});

describe("bấm chậm tay không thành cú nhảy", () => {
  it.each(SYMBI_KINDS)("%s: giữ 0,3 giây rồi buông thì im; giữ đủ lâu mới bật nhảy", (kind) => {
    const leaps = (sec: number) => { const b = make(kind), c = createCues(true), out: string[] = []; let t = 0; const go = (s: number) => run(b, s, (f) => out.push(...c(f, "full", (t += 1000 / 60)))); b.button("left", true); go(sec); b.button("left", false); go(0.5); return out.filter((x) => x.startsWith("leap")).length; };
    expect(leaps(0.3)).toBe(0); expect(leaps(0.8)).toBe(1);
  });
  it.each(["cat", "dog"] as const)("%s: thân cũng không chồm lên sau cú bấm chậm", (kind) => {
    const up = (sec: number) => { const b = make(kind), c = createBeast(kind, seeded()); let high = 0; const go = (s: number) => run(b, s, (f) => { c.step(f, 1); if (f.act !== "charge") high = Math.max(high, c.high); }); go(1); high = 0; b.button("left", true); go(sec); b.button("left", false); go(0.5); return high; };
    expect(up(0.8)).toBeGreaterThan(up(0.3) + 5);
  });
});

describe("lắc chuột không nhận nhầm", () => {
  /** các nét thẳng [dài px, ms], đổi chiều mỗi nét, lấy mẫu chừng 16 ms */
  const read = (strokes: readonly (readonly [number, number])[], pause = 0) => {
    const s = new ShakeDetector(), got: string[] = []; let t = 1000, x = 500, dir = 1;
    for (const [len, ms] of strokes) { const n = Math.max(2, Math.round(ms / 16)); for (let i = 1; i <= n; i++) { t += ms / n; const r = s.add(x + (dir * len * i) / n, 300, t); if (r) got.push(r); } x += dir * len; dir = -dir; t += pause; }
    return got;
  };
  it("một cú vung xa rồi chỉnh tay vài px không phải lắc mạnh", () => expect(read([[90, 133], [21, 117], [727, 450], [99, 133], [20, 80]])).not.toContain("hard"));
  it("trỏ qua trỏ lại hai nút, mỗi đầu dừng một nhịp: không gừ", () => expect(read(Array.from({ length: 10 }, () => [120, 220] as const), 130)).toEqual([]));
  it("lắc thật thì bốn lượt là nhận", () => { expect(read(Array.from({ length: 8 }, () => [70, 165] as const))[0]).toBe("soft"); expect(read(Array.from({ length: 8 }, () => [150, 125] as const))[0]).toBe("hard"); });
});

describe("lắc nhẹ tay, đầu nét quay êm", () => {
  /** toạ độ nguyên, chỉ báo khi đổi chỗ như não làm; trả loại lắc nhận được đầu tiên trong 3 giây */
  const shaken = (path: (sec: number) => number, dt: number) => { const s = new ShakeDetector(); let was: number | null = null; for (let t = 0; t <= 3000; t += dt) { const x = Math.round(path(t / 1000)); if (x === was) continue; was = x; const got = s.add(x, 500, 1000 + t); if (got) return got; } return null; };
  /** đi - hãm êm (minimum jerk) giữa hai chỗ cách nhau `dist`, mỗi đầu nghỉ `dwell` giây */
  const jerk = (dist: number, move: number, dwell: number) => (t: number) => { const c = move + dwell, i = Math.floor(t / c), u = Math.min(1, (t - i * c) / move), s = u * u * u * (10 - 15 * u + 6 * u * u); return 800 + dist * (i % 2 ? 1 - s : s); };
  const sine = (amp: number, period: number) => (t: number) => 800 + amp * Math.sin((t * 2 * Math.PI) / period);
  it.each([16, 31])("lấy mẫu %i ms: vẫn là lắc nhẹ", (dt) => {
    for (const [dist, move, dwell] of [[100, 0.3, 0], [40, 0.3, 0], [100, 0.2, 0.03], [40, 0.15, 0.03]] as const) expect(shaken(jerk(dist, move, dwell), dt), `${dist} ${move} ${dwell}`).toBe("soft");
    for (const [amp, period] of [[15, 0.7], [15, 0.6], [25, 0.45], [40, 0.6], [60, 0.7]] as const) expect(shaken(sine(amp, period), dt), `${amp} ${period}`).toBe("soft");
  });
  it.each([16, 31])("lấy mẫu %i ms: trỏ qua trỏ lại, mỗi đầu dừng 0,2 giây thì không", (dt) => {
    for (const dist of [40, 100, 180]) for (const move of [0.2, 0.3]) expect(shaken(jerk(dist, move, 0.2), dt), `${dist} ${move}`).toBeNull();
  });
});

describe.each(SYMBI_KINDS)("lăn trên biểu tượng loa từng nấc thưa: %s", (kind) => {
  it("tin âm lượng tới sau nấc lăn: gọi một mạch, không chen cuộn, không diễn lại", () => {
    for (const asCursor of [true, false]) {
      const b = make(kind, { asCursor }), acts: string[] = [];
      for (let i = 0; i < 75; i++) { if (i % 30 === 0) b.wheel(1); if (i % 30 === 3) b.volume(); const a = b.step(1 / 60).act; if (a !== acts.at(-1)) acts.push(a); }
      expect(acts.filter((a) => a === "roar" || a === "scroll"), acts.join()).toEqual(["scroll", "roar"]);
    }
  });
  it("vặn bằng phím rồi mới lăn chỗ khác: cuộn ngay", () => {
    const b = make(kind); b.volume(); run(b, 0.5); b.wheel(1); expect(b.step(1 / 60).act).toBe("scroll");
  });
  it("đang gọi vì lăn trên loa mà bấm: theo cú bấm ngay", () => {
    const b = make(kind); b.wheel(1); run(b, 0.05); b.volume(); run(b, 0.3); click(b); const f = b.step(1 / 60); expect(f.hits).toEqual(["left"]); expect(f.act).not.toBe("roar");
  });
});

describe("tiếng dồn sức chỉ kêu khi đã giữ thật", () => {
  it.each(SYMBI_KINDS)("%s: kéo hay bấm chậm chừng 0,26 giây không kêu; giữ lâu thì kêu một lần", (kind) => {
    const charges = (sec: number, drag: boolean) => { const b = make(kind), c = createCues(true), out: string[] = []; let t = 0; const go = (s: number) => run(b, s, (f) => out.push(...c(f, "full", (t += 1000 / 60)))); go(0.2); b.button("left", true); go(sec); if (drag) b.pointer(940, 500, 9000); go(0.1); b.button("left", false); go(0.3); return out.filter((x) => /^charge(:soft)?$/.test(x)).length; };
    expect(charges(0.26, true)).toBe(0); expect(charges(0.17, false)).toBe(0); expect(charges(0.9, false)).toBe(1);
  });
});
