import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_EXPORT } from "../../src/core/settings-export";
import { DEFAULT_SYMBI, petScale, SYMBI_KINDS, type SymbiSettings } from "../../src/core/symbi/types";
import { looseArgs } from "../../src/main/modules/ps";
import { createSymbiController, WINDOW, type SymbiEnv, type SymbiShot } from "../../src/main/symbi/controller";
import { createSymbiInput, parseSignal, type InputProcess } from "../../src/main/symbi/input";
import dict from "../../src/renderer/symbi/i18n";

const ON: SymbiSettings = { ...DEFAULT_SYMBI, pet: true };
function setup() {
  const st = { reads: 0, deaf: false, cursor: { x: 900, y: 500 }, blocked: false, now: 0, opened: 0, alive: true, screens: [{ x: 0, y: 0, width: 1920, height: 1080, hz: 60, k: 1 }] }, log: string[] = [], shots: SymbiShot[] = [], boxes: { x: number; y: number; width: number }[] = [];
  let timers: { at: number; fn: () => void; id: number }[] = [], seq = 0;
  const env: SymbiEnv = {
    open: () => { st.opened++; st.alive = true; return { bounds: (b) => { boxes.push(b); log.push(`bounds ${b.width}`); }, raise: () => {}, look: (l) => log.push(`look ${l.kind}`), press: () => log.push("press"), frame: (f) => { paint(f); if (!st.deaf) c.place(f.wx, f.wy); }, show: () => log.push("show"), hide: () => log.push("hide"), destroy: () => log.push("destroy"), alive: () => st.alive }; },
    cursor: () => { st.reads++; return st.cursor; }, display: (p) => st.screens.find((b) => p.x < b.x + b.width) ?? st.screens.at(-1)!, blocked: () => st.blocked, calm: () => false, lang: () => "vi", now: () => st.now,
    setTimer: (fn, ms) => { const id = ++seq; timers.push({ at: st.now + ms, fn, id }); return id; }, clearTimer: (h) => { timers = timers.filter((t) => t.id !== h); },
  };
  const advance = (ms: number) => { const end = st.now + ms; for (;;) { const n = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!n) break; timers = timers.filter((t) => t !== n); st.now = Math.max(st.now, n.at); n.fn(); } st.now = end; };
  const c = createSymbiController(env), paint = (f: SymbiShot) => shots.push({ ...f });
  /** một nhịp màn hình: vẽ khung đang chờ, báo chỗ, hỏi khung kế, đúng thứ tự như lớp phủ */
  let next: SymbiShot | null = null;
  const beat = (stamp?: number) => { if (next) { paint(next); c.place(next.wx, next.wy); } next = c.beat(stamp); return next; };
  /** chạy như thật: lớp phủ gọi beat mỗi khung màn hình 60 Hz */
  const live = (ms: number, hz = 62.5) => { for (let t = 0; t < ms; t += 1000 / hz) { advance(1000 / hz); beat(); } };
  return { st, log, shots, boxes, c, advance, live, beat, pending: () => timers.length };
}

describe("vòng đời thú cưng", () => {
  it("tắt: không cửa sổ, không hẹn giờ", () => { const k = setup(); k.c.apply(DEFAULT_SYMBI); k.advance(1000); expect([k.st.opened, k.pending()]).toEqual([0, 0]); });
  it("bật: mở một cửa sổ, một hẹn giờ; tắt: tan rồi đóng, hết hẹn giờ", () => {
    const k = setup(); k.c.apply(ON); k.live(1500); expect(k.st.opened).toBe(1); expect(k.pending()).toBe(1); expect(k.log).toContain("show");
    k.c.apply(DEFAULT_SYMBI); k.live(2000); expect(k.log).toContain("destroy"); expect(k.pending()).toBe(0); expect(k.c.running).toBe(false);
  });
  it("nhịp theo lớp phủ khi đang chạy; beat dồn không vẽ dồn; mất beat vẫn chạy bằng hẹn giờ", () => {
    const k = setup(); k.c.apply(ON); k.live(1000);
    let n = k.shots.length; for (let i = 0; i < 60; i++) { k.st.cursor = { x: 900 + i * 5, y: 500 }; k.advance(16); k.beat(); k.beat(); } expect(k.shots.length - n).toBeGreaterThanOrEqual(58); expect(k.shots.length - n).toBeLessThanOrEqual(62); expect(k.shots.at(-1)!.live).toBe(true);
    n = k.shots.length; for (let i = 0; i < 50; i++) { k.st.cursor = { x: 1200 - i * 5, y: 500 }; k.advance(20); } expect(k.shots.length - n).toBeGreaterThan(48);
  });
  it("trang vẽ nghẹt, không hồi âm: main ngừng dồn khung cho tới khi trang lên tiếng lại", () => {
    const k = setup(); k.c.apply(ON); k.live(1000); k.st.deaf = true; let n = k.shots.length; for (let i = 0; i < 200; i++) { k.st.cursor = { x: 900 + (i % 100) * 5, y: 500 }; k.advance(10); } expect(k.shots.length - n).toBeLessThanOrEqual(12); expect(k.shots.length - n).toBeGreaterThan(5);
    k.st.deaf = false; n = k.shots.length; for (let i = 0; i < 62; i++) { k.st.cursor = { x: 900 + i * 5, y: 500 }; k.advance(16); k.beat(); } expect(k.shots.length - n).toBeGreaterThan(55);
  });
  it("chuột đứng yên: vẽ thưa dần, ngủ sâu thì ngừng, beat không đánh thức", () => {
    const k = setup(); k.c.apply(ON); k.live(100_000); const n = k.shots.length; k.live(5000); expect(k.shots.length).toBe(n);
    k.st.cursor = { x: 960, y: 520 }; k.advance(200); expect(k.shots.at(-1)!.act).toBe("wake");
  });
  it("đang ngủ khung tới thưa: giờ trong khung vẫn đủ bằng giờ thật, nhịp thở không trôi khỏi tiếng ngủ", () => {
    const k = setup(); k.c.apply({ ...ON, kind: "cat" }); k.live(40_000); expect(k.shots.at(-1)!.act).toBe("sleep");
    const n = k.shots.length, from = k.st.now; k.live(20_000); const s = k.shots.slice(n); expect(s.length).toBeLessThan(200); expect(Math.abs(s.reduce((a, f) => a + f.dt, 0) - (k.st.now - from) / 1000)).toBeLessThan(0.2);
  });
  it("bị chặn (toàn màn hình, khóa máy): ẩn và ngừng hẳn; hết chặn thì hiện lại", () => {
    const k = setup(); k.c.apply(ON); k.live(500); k.st.blocked = true; k.c.refresh(); k.advance(100); expect(k.log).toContain("hide"); expect(k.pending()).toBe(0);
    const n = k.shots.length; k.c.beat(); k.c.signal({ kind: "volume" }); k.advance(500); expect(k.shots.length).toBe(n);
    k.st.blocked = false; k.c.refresh(); k.advance(100); expect(k.log.filter((l) => l === "show")).toHaveLength(2);
  });
  it("đang ẩn vẫn nhận hình con trỏ và nhả nút: hiện lại không kẹt ở chờ máy hay đang kéo", () => {
    const k = setup(); k.c.apply(ON); k.live(1000); k.c.signal({ kind: "shape", shape: "wait" }); k.c.signal({ kind: "button", button: "left", down: true }); k.live(600);
    k.st.blocked = true; k.c.refresh(); k.advance(50); k.c.signal({ kind: "shape", shape: "arrow" }); k.c.signal({ kind: "button", button: "left", down: false }); expect(k.pending()).toBe(0);
    k.st.blocked = false; k.c.refresh(); k.live(3000); expect(k.shots.at(-1)!.act).toBe("idle");
  });
  it("đủ nhịp ở 60, 120, 144 Hz; bước theo dấu giờ của màn hình dù tin tới sớm muộn", () => {
    for (const hz of [60, 120, 144]) {
      const k = setup(); k.c.apply(ON); k.live(1000, hz); k.st.cursor = { x: 890, y: 500 }; k.live(100, hz); let n = 0; const dts: number[] = [];
      for (let i = 0; i < hz; i++) { k.st.cursor = { x: 900 + i * 3, y: 500 }; const late = i % 3; k.advance(1000 / hz + late - (i ? (i - 1) % 3 : 0)); const f = k.c.beat(50_000 + (i * 1000) / hz); if (f) { n++; if (i) dts.push(f.dt); } }
      expect(n).toBe(hz); for (const d of dts) expect(d).toBeCloseTo(1 / hz, 5);
    }
  });
  it("khựng nửa giây: chỉ bước một đoạn ngắn, không phóng đi", () => { const k = setup(); k.c.apply(ON); k.live(500); k.c.beat(9000); k.st.now += 10; expect(k.c.beat(9500)!.dt).toBeLessThanOrEqual(0.13); });
  it("cửa sổ chỉ dời khi lớp phủ đã vẽ khung của chỗ đó, và thân luôn cách mép đủ xa", () => {
    const k = setup(); k.c.apply(ON); k.live(1000); k.st.cursor = { x: 1300, y: 500 }; let moved = 0;
    for (let i = 0; i < 60; i++) { k.advance(16); const n = k.boxes.length, f = k.beat()!, now = k.boxes.at(-1), drawn = k.shots.at(-1)!; if (k.boxes.length > n) { moved++; expect([now!.x, now!.y]).toEqual([drawn.wx, drawn.wy]); } if (f) { expect(f.x - f.wx).toBeGreaterThanOrEqual(WINDOW / 2 - 1); expect(f.wx + WINDOW + 1 - f.x).toBeGreaterThanOrEqual(WINDOW / 2 - 1); } }
    expect(moved).toBeGreaterThan(10); const n = k.boxes.length; k.c.place(3, 4); expect(k.boxes.length).toBe(n);
  });
  it("màn hình 125%, 150%, 175%: góc cửa sổ luôn chẵn điểm ảnh thật, cỡ không đổi khi dời", () => {
    for (const k1 of [1.25, 1.5, 1.75]) { const k = setup(); k.st.screens = [{ x: 0, y: 0, width: 1536, height: 864, hz: 60, k: k1 }]; k.c.apply(ON); for (let i = 0; i < 40; i++) { k.st.cursor = { x: 700 + i * 7, y: 400 + i }; k.live(16); } expect(new Set(k.boxes.map((b) => b.width)).size).toBe(1); for (const b of k.boxes) for (const v of [b.x, b.y, b.width]) expect(Math.abs(v * k1 - Math.round(v * k1))).toBeLessThan(1e-6); }
  });
  it("sang màn hình thứ hai có tỉ lệ khác: cửa sổ đi theo, chẵn điểm ảnh từ góc màn hình đó, báo tần số quét mới", () => {
    const k = setup(); k.st.screens = [{ x: 0, y: 0, width: 1920, height: 1080, hz: 60, k: 1 }, { x: 1920, y: 0, width: 1536, height: 864, hz: 144, k: 1.25 }]; k.c.apply(ON); k.live(500); k.st.cursor = { x: 2500, y: 300 }; k.live(2500);
    expect(k.shots.at(-1)!.hz).toBe(144); const b = k.boxes.at(-1)!; expect((b.x - 1920) % 4).toBe(0); expect(b.x).toBeGreaterThan(1920); expect(k.st.opened).toBe(1);
  });
  it("đổi cỡ: trượt êm trong chừng 0,25 giây, cửa sổ chỉ đổi cỡ một lần", () => {
    const k = setup(); k.c.apply(ON); k.live(1000); const n = k.shots.length, wide = k.boxes.length; k.c.apply({ ...ON, size: 50 }); k.live(500);
    const s = k.shots.slice(n).map((f) => f.scale); expect(s.at(-1)).toBeCloseTo(0.5, 9); for (let i = 1; i < s.length; i++) { expect(s[i]!).toBeLessThanOrEqual(s[i - 1]! + 1e-9); expect(s[i - 1]! - s[i]!).toBeLessThan(0.1); }
    expect(s.filter((v) => v < 1 && v > 0.5 + 1e-9).length).toBeGreaterThan(10);
    const sizes = k.boxes.slice(wide).map((b) => b.width); expect(sizes.filter((w, i) => i && w !== sizes[i - 1]).length).toBeLessThanOrEqual(1); expect(sizes.at(-1)).toBeLessThan(WINDOW / 2 + 4);
    k.c.apply(ON); k.live(500); expect(k.shots.at(-1)!.scale).toBe(1); expect(k.boxes.at(-1)!.width).toBeGreaterThanOrEqual(WINDOW);
  });
  it("đang đổi cỡ: khung nào cũng báo đúng cạnh cửa sổ của mình và thân nằm trọn trong đó", () => {
    for (const [from, to] of [[ON, { ...ON, size: 50 }], [{ ...ON, size: 50 }, ON], [{ ...ON, size: 50 }, { ...ON, size: 200 }]] as const) {
      const k = setup(); k.c.apply(from); k.live(1500); k.c.apply(to); const n = k.shots.length; k.live(500); const s = k.shots.slice(n); expect(s.filter((f) => f.scale !== petScale(from) && f.scale !== petScale(to)).length).toBeGreaterThan(5);
      for (const f of s) { const box = k.boxes.findLast((b) => b.x === f.wx && b.y === f.wy); if (box) expect(f.side).toBe(box.width); expect(f.side).toBeGreaterThanOrEqual(WINDOW * f.scale); for (const v of [f.x - f.wx, f.wx + f.side - f.x]) expect(v).toBeGreaterThanOrEqual((WINDOW / 2) * f.scale - 1); expect(f.y - f.wy).toBeGreaterThanOrEqual((WINDOW / 2) * f.scale - 1); expect(f.wy + f.side - f.y).toBeGreaterThanOrEqual(WINDOW * 0.47 * f.scale - 1); }
    }
  });
  it("thú cưng làm con trỏ: giữ nguyên cỡ, bám sát theo chuột", () => {
    const k = setup(); k.c.apply(ON); k.live(3000); const wide = k.boxes.at(-1)!.width, x = k.shots.at(-1)!.x; k.c.apply({ ...ON, hideCursor: true }); k.live(1500);
    expect(k.shots.every((f) => f.scale === 1)).toBe(true); expect(k.boxes.at(-1)!.width).toBe(wide); expect(Math.abs(k.shots.at(-1)!.x - x)).toBeLessThan(30); { const c0 = k.st.cursor; for (let i = 1; i <= 30; i++) { k.st.cursor = { x: c0.x + i * 14, y: c0.y }; k.live(16); } const f = k.shots.at(-1)!; expect(Math.hypot(f.x - f.cx, f.y - f.cy)).toBeLessThan(80); } expect(petScale({ ...ON, size: 150, hideCursor: true })).toBe(1.5);
  });
  it("làm con trỏ mà chuột nghỉ: vẫn hỏi chuột chừng 60 lần mỗi giây để nhúc nhích là đi ngay; nằm góc thì không", () => {
    const reads = (kind: (typeof SYMBI_KINDS)[number], rest: number, mode: "follow" | "corner" = "follow") => { const k = setup(); k.c.apply({ ...ON, kind, mode, hideCursor: true }); k.live(1000); k.st.cursor = { x: 960, y: 500 }; k.live(100); k.live(rest); const n = k.st.reads; k.advance(500); return k.st.reads - n; };
    for (const kind of SYMBI_KINDS) { for (const rest of [1500, 20_000]) expect(reads(kind, rest), `${kind} ${rest}`).toBeGreaterThanOrEqual(28); expect(reads(kind, 20_000, "corner")).toBeLessThan(20); }
  });
  it("đổi cỡ và nhân vật tại chỗ, không mở lại cửa sổ; trang vẽ chết thì mở lại", () => {
    const k = setup(); k.c.apply(ON); k.live(300); k.c.apply({ ...ON, size: 200, kind: "cat" }); k.live(500);
    expect(k.boxes.at(-1)!.width).toBeGreaterThanOrEqual(WINDOW * 2); expect(k.log).toContain("look cat"); expect(k.st.opened).toBe(1);
    k.st.alive = false; k.live(100); expect(k.st.opened).toBe(2);
  });
  it("bấm: báo lớp phủ phát tiếng ngay trong lúc nhận tin, dù thú cưng còn ở xa hay đang ngủ; nhả nút, đang ẩn, đang né, đang tắt thì không", () => {
    const k = setup(), n = () => k.log.filter((l) => l === "press").length, hit = (down = true) => k.c.signal({ kind: "button", button: "left", down }); hit(); expect(n()).toBe(0);
    k.c.apply(ON); k.live(500); k.st.cursor = { x: 1800, y: 900 }; k.live(32); hit(); expect(n()).toBe(1); hit(false); expect(n()).toBe(1); k.live(90_000); hit(); expect(n()).toBe(2); hit(false);
    k.c.signal({ kind: "above", on: true }); hit(); expect(n()).toBe(2); k.c.signal({ kind: "above", on: false }); k.live(500); k.st.blocked = true; k.c.refresh(); k.advance(50); hit(); expect(n()).toBe(2);
    k.st.blocked = false; k.c.refresh(); k.live(200); k.c.apply(DEFAULT_SYMBI); hit(); expect(n()).toBe(2);
  });
  describe("con trỏ vào menu Start, Tìm kiếm", () => {
    const start = (k: ReturnType<typeof setup>, on: boolean) => k.c.signal({ kind: "above", on });
    it("thú cưng tan trong 0,15 giây, khung cuối trống, rồi ngừng hẳn", () => {
      for (const kind of SYMBI_KINDS) {
        const k = setup(); k.c.apply({ ...ON, kind }); k.live(2000); start(k, true);
        const n = k.shots.length; k.live(200); const s = k.shots.slice(n); expect(s.at(-1)).toMatchObject({ life: 0, live: false }); expect(s.length).toBeGreaterThan(5); expect(s.reduce((t, f) => t + f.dt, 0)).toBeLessThan(0.17); for (let i = 1; i < s.length; i++) expect(s[i]!.life).toBeLessThan(s[i - 1]!.life);
        const m = k.shots.length; expect(k.pending()).toBe(0); for (let i = 0; i < 50; i++) { k.st.cursor = { x: 400 + i * 9, y: 900 }; k.live(100); } k.c.signal({ kind: "wheel", notches: 2 }); k.c.signal({ kind: "volume" }); k.c.apply({ ...ON, kind, size: 120 }); k.live(200); expect(k.shots.length).toBe(m);
      }
    });
    it("ra ngoài: hiện lại trong 0,4 giây ngay cạnh con trỏ, không chạy từ chỗ cũ, quên các cú bấm trong menu", () => {
      const k = setup(); k.c.apply(ON); k.live(2000); start(k, true); k.live(100); k.c.signal({ kind: "button", button: "left", down: true }); k.live(900); k.c.signal({ kind: "button", button: "left", down: false }); k.c.signal({ kind: "button", button: "right", down: true });
      k.st.cursor = { x: 1500, y: 800 }; const n = k.shots.length; start(k, false); k.live(400); const s = k.shots.slice(n); expect(s.at(-1)!.life).toBe(1); expect(s[0]!.life).toBeLessThan(0.5);
      for (const f of s) { expect(Math.hypot(f.x - f.cx, f.y - f.cy)).toBeLessThan(60); expect(f.hits).toEqual([]); expect(f.act).toBe("idle"); } for (let i = 1; i < s.length; i++) expect(s[i]!.life).toBeGreaterThanOrEqual(s[i - 1]!.life);
      k.c.signal({ kind: "button", button: "left", down: true }); const m = k.shots.length; k.live(600); expect(k.shots.slice(m).flatMap((f) => f.hits)).toEqual(["left"]);
    });
    it("lướt qua lướt lại mép mười lần trong một giây: chỉ né một lần", () => {
      const k = setup(); k.c.apply(ON); k.live(2000); const m = k.shots.length; for (let i = 0; i < 20; i++) { start(k, i % 2 === 0); k.live(50); }
      const life = k.shots.slice(m).map((f) => f.life); for (let i = 1; i < life.length; i++) expect(life[i]!).toBeLessThanOrEqual(life[i - 1]!); k.live(500); expect(k.shots.at(-1)!.life).toBe(1);
    });
    it("nằm góc: thú cưng ở yên", () => {
      const k = setup(); k.c.apply({ ...ON, mode: "corner" }); k.live(3000); const f = k.shots.at(-1)!; start(k, true); k.live(500); expect(k.shots.at(-1)).toMatchObject({ x: f.x, y: f.y, life: 1 });
    });
    it("đang né mà khóa máy rồi tắt thú cưng: dừng hẳn; mở khóa mà con trỏ còn ở đó thì chưa hiện", () => {
      const k = setup(); k.c.apply(ON); k.live(2000); start(k, true); k.live(300); k.st.blocked = true; k.c.refresh(); k.advance(50); k.st.blocked = false; k.c.refresh(); const n = k.shots.length; k.live(500); expect(k.shots.length).toBe(n);
      k.c.apply(DEFAULT_SYMBI); expect(k.c.running).toBe(false); expect(k.pending()).toBe(0);
    });
  });
  it("bị ẩn đột ngột: gửi khung chót để tiếng đang kêu tắt theo", () => { const k = setup(); k.c.apply(ON); k.live(500); k.st.blocked = true; k.c.refresh(); k.advance(50); expect(k.shots.at(-1)!.life).toBe(0); expect(k.shots.at(-1)!.hz).toBe(k.shots.at(-2)!.hz); });
});

describe("tín hiệu chuột từ Windows", () => {
  it("đọc đúng dòng, bỏ dòng lạ", () => {
    expect(parseSignal("L1\r")).toEqual({ kind: "button", button: "left", down: true }); expect(parseSignal("W -240")).toEqual({ kind: "wheel", notches: -2 }); expect(parseSignal("C w")).toEqual({ kind: "shape", shape: "wait" }); expect(parseSignal("K 0")).toEqual({ kind: "cursors", on: false }); expect(parseSignal("A 1")).toEqual({ kind: "above", on: true });
    for (const s of ["", "L2", "W abc", "C z", "rm"]) expect(parseSignal(s)).toBeNull();
  });
  const helper = () => {
    const made: { sent: string[]; ended: boolean; out(s: string): void; exit(code?: number): void }[] = [], timers: (() => void)[] = [], got: unknown[] = [], restored = { n: 0 };
    const spawn = (): InputProcess => { let data = (_: string) => {}, exit = (_: number | null) => {}; const p = { sent: [] as string[], ended: false, out: (s: string) => data(s), exit: (code = 1) => exit(code) }; made.push(p);
      return { stdout: { setEncoding: () => 0, on: (_e, fn) => { data = fn; } }, stderr: { on: () => 0 }, stdin: { on: () => 0, write: (s: string) => p.sent.push(s.trim()), end: () => { p.ended = true; } }, on: ((e: string, fn: never) => { if (e === "exit") exit = fn; }) as InputProcess["on"] }; };
    return { made, timers, got, restored, i: createSymbiInput({ restore: () => { restored.n++; }, platform: "win32", spawn, onSignal: (s) => got.push(s), now: () => 0, setTimer: (fn) => timers.push(fn), clearTimer: () => { timers.length = 0; } }) };
  };
  it("chỉ chạy khi cần; tắt thì đóng stdin để tiến trình tự trả con trỏ", () => {
    const h = helper(); expect(h.made).toHaveLength(0); h.i.watch(true); h.i.cursors(true); expect(h.made).toHaveLength(1); expect(h.made[0]!.sent).toEqual(["watch 1", "cur 1"]);
    h.made[0]!.out("L1\nR"); h.made[0]!.out("1\n"); expect(h.got).toHaveLength(2);
    h.i.watch(false); expect(h.made[0]!.ended).toBe(false); h.i.cursors(false); expect(h.made[0]!.ended).toBe(true); expect(h.i.running()).toBe(false);
  });
  it("tiến trình phụ bị giết khi đang đổi con trỏ: tắt công tắc, thoát app hay hết lượt chạy lại đều trả con trỏ gốc", () => {
    for (const pet of [false, true]) { const h = helper(); h.i.watch(pet); h.i.cursors(true); h.made[0]!.exit(); expect(h.restored.n).toBe(1); h.i.cursors(false); expect(h.restored.n).toBe(1); }
    const q = helper(); q.i.cursors(true); q.made[0]!.exit(); q.i.dispose(); expect(q.restored.n).toBe(1);
    const x = helper(); x.i.cursors(true); for (let k = 0; k < 12; k++) { x.made.at(-1)!.exit(); x.timers.shift()?.(); } expect(x.restored.n).toBeGreaterThanOrEqual(1);
    const r = helper(); r.i.cursors(true); r.i.cursors(false); r.made[0]!.exit(); expect(r.restored.n).toBe(1);
  });
  it("thân to thì dò cửa sổ hệ thống xa hơn; tiến trình phụ chạy lại vẫn được báo", () => {
    const h = helper(); h.i.pad(30); h.i.watch(true); expect(h.made[0]!.sent).toEqual(["watch 1"]); h.i.pad(135); h.i.pad(135); h.i.pad(999); expect(h.made[0]!.sent.slice(1)).toEqual(["pad 135", "pad 200"]);
    h.made[0]!.exit(); h.timers.shift()!(); expect(h.made[1]!.sent).toEqual(["pad 200", "watch 1"]);
  });
  it("tắt hay chết lúc con trỏ đang ở trên menu Start: báo đã ra, thú cưng không kẹt ở chỗ né", () => { const h = helper(); h.i.watch(true); h.made[0]!.out("A 1\n"); h.i.watch(false); expect(h.got.at(-1)).toEqual({ kind: "above", on: false }); const d = helper(); d.i.watch(true); d.i.cursors(true); d.made[0]!.out("A 1\n"); d.made[0]!.exit(); expect(d.got.at(-1)).toEqual({ kind: "above", on: false }); expect(d.restored.n).toBe(1); });
  it.runIf(process.platform === "win32")("app chết đột ngột thì script vẫn thấy stdin đóng và dọn dẹp xong", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-loose-")), done = join(dir, "xong.txt"), ps = join(dir, "don dep.ps1"), ready = join(dir, "san-sang.txt");
    writeFileSync(ps, `Set-Content -LiteralPath '${ready}' 1; while ($null -ne [Console]::In.ReadLine()) {}; Set-Content -LiteralPath '${done}' 1`);
    const parent = spawn(process.execPath, ["-e", `require("child_process").spawn("cmd.exe", ${JSON.stringify(looseArgs(ps))}, { windowsHide: true, windowsVerbatimArguments: true, stdio: ["pipe","pipe","pipe"] }); setInterval(() => {}, 1000)`], { stdio: "ignore" });
    const until = async (p: string) => { for (let i = 0; i < 200 && !existsSync(p); i++) await new Promise((r) => setTimeout(r, 100)); return existsSync(p); };
    expect(await until(ready)).toBe(true); expect(existsSync(done)).toBe(false); parent.kill("SIGKILL"); expect(await until(done)).toBe(true);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }, 60_000);
  it("tắt êm thì không cần trả thêm lần nữa", () => { const h = helper(); h.i.cursors(true); h.i.cursors(false); h.made[0]!.exit(0); h.i.dispose(); expect(h.restored.n).toBe(0); });
  it("đang nhỏ mà thoát app, hay tắt rồi bật lại thật nhanh: tiến trình cũ đã tự trả, không gọi thêm tiến trình trả", () => {
    const h = helper(); h.i.cursors(true); h.i.dispose(); h.made[0]!.exit(0); expect(h.restored.n).toBe(0); expect(h.got.at(-1)).toEqual({ kind: "cursors", on: false });
    const q = helper(); q.i.cursors(true); q.i.cursors(false); q.i.cursors(true); expect(q.made).toHaveLength(2); q.made[0]!.exit(0); expect(q.restored.n).toBe(0); q.made[1]!.exit(1); expect(q.restored.n).toBe(1);
    const e = helper(); e.i.cursors(true); e.made[0]!.exit(0); expect(e.restored.n).toBe(1);
  });
  it("đặt lại: đang nhỏ thì gửi lại lệnh, đang tắt thì thôi; đã hết lượt chạy lại thì thử lại từ đầu", () => {
    const h = helper(); h.i.watch(true); h.i.reapply(); expect(h.made[0]!.sent).toEqual(["watch 1"]); h.i.cursors(true); h.i.reapply(); expect(h.made[0]!.sent).toEqual(["watch 1", "cur 1", "cur 1"]);
    for (let k = 0; k < 12; k++) { h.made.at(-1)!.exit(); h.timers.shift()?.(); } const n = h.made.length; expect(h.i.running()).toBe(false);
    // trả con trỏ xong cũng gọi đặt lại: không được thành vòng chạy lại vô tận
    h.i.reapply(); expect(h.made).toHaveLength(n); h.i.reapply(true); expect(h.made).toHaveLength(n + 1); expect(h.made.at(-1)!.sent).toEqual(["watch 1", "cur 1"]);
  });
  it("chết thì chạy lại có giới hạn", () => { const h = helper(); h.i.watch(true); for (let k = 0; k < 12; k++) { h.made.at(-1)!.exit(); h.timers.shift()?.(); } expect(h.made.length).toBeLessThanOrEqual(6); });
});

describe("nối dây", () => {
  const read = (p: string) => readFileSync(p, "utf8");
  it("cửa sổ: trong suốt, chuột xuyên qua, không lấy tiêu điểm, cấu hình an toàn", () => {
    const w = read("src/main/symbi/window.ts"); for (const s of ["transparent: true", "focusable: false", "skipTaskbar: true", "keepTransparent(", "secureWebPreferences(", "setIgnoreMouseEvents(true)"]) expect(w, s).toContain(s);
  });
  it("trang phủ có trong bản dựng, không script nội tuyến", () => { expect(read("vite.config.ts")).toContain("symbi-overlay.html"); expect(read("src/renderer/symbi-overlay.html")).not.toMatch(/<script(?![^>]*src=)/); });
  it("thoát app: tắt phần nghe chuột (con trỏ gốc được trả lại)", () => expect(read("src/main/features/symbi.ts")).toMatch(/before-quit[^\n]*input\.dispose\(\)/));
  it("được xuất, nhập; hai ngôn ngữ đủ chuỗi", () => { expect(FEATURE_EXPORT.symbi).toBeTruthy(); expect(Object.keys(dict.en).sort()).toEqual(Object.keys(dict.vi).sort()); });
});
