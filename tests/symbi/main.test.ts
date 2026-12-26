import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_EXPORT } from "../../src/core/settings-export";
import { DEFAULT_SYMBI, type SymbiSettings } from "../../src/core/symbi/types";
import { looseArgs } from "../../src/main/modules/ps";
import { createSymbiController, WINDOW, type SymbiEnv, type SymbiShot } from "../../src/main/symbi/controller";
import { createSymbiInput, parseSignal, type InputProcess } from "../../src/main/symbi/input";
import dict from "../../src/renderer/symbi/i18n";

const ON: SymbiSettings = { ...DEFAULT_SYMBI, pet: true };
function setup() {
  const st = { cursor: { x: 900, y: 500 }, blocked: false, now: 0, opened: 0, alive: true }, covers: string[] = [], log: string[] = [], shots: SymbiShot[] = [];
  let timers: { at: number; fn: () => void; id: number }[] = [], seq = 0;
  const env: SymbiEnv = {
    open: () => { st.opened++; st.alive = true; return { bounds: (b) => log.push(`bounds ${b.width}`), look: (l) => log.push(`look ${l.kind}`), frame: (f) => shots.push({ ...f }), show: () => log.push("show"), hide: () => log.push("hide"), destroy: () => log.push("destroy"), alive: () => st.alive }; },
    cursor: () => st.cursor, display: () => ({ x: 0, y: 0, width: 1920, height: 1080 }), blocked: () => st.blocked, calm: () => false, lang: () => "vi", cover: (c) => covers.push(c), unride: () => log.push("unride"), now: () => st.now,
    setTimer: (fn, ms) => { const id = ++seq; timers.push({ at: st.now + ms, fn, id }); return id; }, clearTimer: (h) => { timers = timers.filter((t) => t.id !== h); },
  };
  const advance = (ms: number) => { const end = st.now + ms; for (;;) { const n = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!n) break; timers = timers.filter((t) => t !== n); st.now = Math.max(st.now, n.at); n.fn(); } st.now = end; };
  const c = createSymbiController(env);
  /** chạy như thật: lớp phủ gọi beat mỗi khung màn hình 60 Hz */
  const live = (ms: number) => { for (let t = 0; t < ms; t += 16) { advance(16); c.beat(); } };
  return { st, log, covers, shots, c, advance, live, pending: () => timers.length };
}

describe("vòng đời thú cưng", () => {
  it("tắt: không cửa sổ, không hẹn giờ", () => { const k = setup(); k.c.apply(DEFAULT_SYMBI); k.advance(1000); expect([k.st.opened, k.pending()]).toEqual([0, 0]); });
  it("bật: mở một cửa sổ, một hẹn giờ; tắt: tan rồi đóng, hết hẹn giờ", () => {
    const k = setup(); k.c.apply(ON); k.live(1500); expect(k.st.opened).toBe(1); expect(k.pending()).toBe(1); expect(k.log).toContain("show");
    k.c.apply(DEFAULT_SYMBI); k.live(2000); expect(k.log).toContain("destroy"); expect(k.pending()).toBe(0); expect(k.c.running).toBe(false);
  });
  it("nhịp theo lớp phủ khi đang chạy; beat dồn không vẽ dồn; mất beat vẫn chạy bằng hẹn giờ", () => {
    const k = setup(); k.c.apply(ON); k.live(1000);
    let n = k.shots.length; for (let i = 0; i < 60; i++) { k.st.cursor = { x: 900 + i * 5, y: 500 }; k.advance(16); k.c.beat(); k.c.beat(); } expect(k.shots.length - n).toBeGreaterThanOrEqual(58); expect(k.shots.length - n).toBeLessThanOrEqual(62); expect(k.shots.at(-1)!.live).toBe(true);
    n = k.shots.length; for (let i = 0; i < 50; i++) { k.st.cursor = { x: 1200 - i * 5, y: 500 }; k.advance(20); } expect(k.shots.length - n).toBeGreaterThan(48);
  });
  it("chuột đứng yên: vẽ thưa dần, ngủ sâu thì ngừng, beat không đánh thức", () => {
    const k = setup(); k.c.apply(ON); k.live(80_000); const n = k.shots.length; k.live(5000); expect(k.shots.length).toBe(n);
    k.st.cursor = { x: 960, y: 520 }; k.advance(200); expect(k.shots.at(-1)!.act).toBe("wake");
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
  it("đổi cỡ và nhân vật tại chỗ, không mở lại cửa sổ; trang vẽ chết thì mở lại", () => {
    const k = setup(); k.c.apply(ON); k.live(300); k.c.apply({ ...ON, size: 200, kind: "cat" }); k.live(100);
    expect(k.log).toContain(`bounds ${WINDOW * 2}`); expect(k.log).toContain("look cat"); expect(k.st.opened).toBe(1);
    k.st.alive = false; k.live(100); expect(k.st.opened).toBe(2);
  });
  it("ẩn con trỏ: chỉ giấu khi thú cưng đang hiện; bị che, tắt công tắc, tắt thú cưng, đóng app đều trả lại ngay", () => {
    const k = setup(), HIDE = { ...ON, hideCursor: true }; k.c.apply(ON); k.live(500); expect(k.covers).toEqual([]);
    k.c.apply(HIDE); k.live(2000); expect(k.covers.at(-1)).toBe("here"); k.st.cursor = { x: 1700, y: 200 }; k.live(32); expect(k.covers.at(-1)).toBe("away"); k.live(3000); expect(k.covers.at(-1)).toBe("here");
    k.st.blocked = true; k.c.refresh(); k.advance(50); expect(k.covers.at(-1)).toBe("off"); k.st.blocked = false; k.c.refresh(); k.live(1000); expect(k.covers.at(-1)).toBe("here");
    k.c.apply(ON); k.live(50); expect(k.covers.at(-1)).toBe("off"); k.c.apply(HIDE); k.live(500); k.c.apply({ ...HIDE, pet: false }); expect(k.covers.at(-1)).toBe("off"); k.live(1500); expect(k.covers.at(-1)).toBe("off");
    k.c.apply(HIDE); k.live(1500); k.c.dispose(); expect(k.covers.at(-1)).toBe("off");
  });
  it("con trỏ vào menu Start: chuyển sang vẽ bằng con trỏ, ra ngoài hoặc bị ẩn thì thôi", () => {
    const k = setup(); k.c.apply(ON); k.live(1000); k.c.signal({ kind: "above", on: true }); k.live(300); expect([k.c.riding, k.shots.at(-1)!.ride]).toEqual([true, true]);
    k.c.signal({ kind: "above", on: false }); k.live(50); expect(k.c.riding).toBe(false); expect(k.log).toContain("unride"); k.c.signal({ kind: "above", on: true }); k.live(100); k.st.blocked = true; k.c.refresh(); k.advance(50); expect(k.c.riding).toBe(false);
    const c = setup(); c.c.apply({ ...ON, mode: "corner" }); c.c.signal({ kind: "above", on: true }); c.live(500); expect(c.c.riding).toBe(false);
  });
  it("bị ẩn đột ngột: gửi khung chót để tiếng đang kêu tắt theo", () => { const k = setup(); k.c.apply(ON); k.live(500); k.st.blocked = true; k.c.refresh(); k.advance(50); expect(k.shots.at(-1)!.life).toBe(0); });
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
    const h = helper(); expect(h.made).toHaveLength(0); h.i.watch(true); h.i.cursors(32); expect(h.made).toHaveLength(1); expect(h.made[0]!.sent).toEqual(["watch 1", "cur 32"]);
    h.made[0]!.out("L1\nR"); h.made[0]!.out("1\n"); expect(h.got).toHaveLength(2);
    h.i.watch(false); expect(h.made[0]!.ended).toBe(false); h.i.cursors(null); expect(h.made[0]!.ended).toBe(true); expect(h.i.running()).toBe(false);
  });
  it("tiến trình phụ bị giết khi đang đổi con trỏ: tắt công tắc, thoát app hay hết lượt chạy lại đều trả con trỏ gốc", () => {
    const D = 32;
    for (const pet of [false, true]) { const h = helper(); h.i.watch(pet); h.i.cursors(D); h.made[0]!.exit(); expect(h.restored.n).toBe(1); h.i.cursors(null); expect(h.restored.n).toBe(1); }
    const q = helper(); q.i.cursors(D); q.made[0]!.exit(); q.i.dispose(); expect(q.restored.n).toBe(1);
    const x = helper(); x.i.cursors(D); for (let k = 0; k < 12; k++) { x.made.at(-1)!.exit(); x.timers.shift()?.(); } expect(x.restored.n).toBeGreaterThanOrEqual(1);
    const r = helper(); r.i.cursors(D); r.i.cursors(null); r.made[0]!.exit(); expect(r.restored.n).toBe(1);
  });
  it("thú cưng đã đứng sẵn chỗ con trỏ thì vừa giấu là báo luôn để chấm tan", () => { const h = helper(); h.i.watch(true); h.i.near(true); h.i.cursors(32); expect(h.made[0]!.sent).toEqual(["watch 1", "cur 32", "near 1"]); });
  it("tắt lúc con trỏ đang ở trên menu Start: báo thôi, lần bật sau không vẽ nhầm bằng con trỏ", () => { const h = helper(); h.i.watch(true); h.made[0]!.out("A 1\n"); h.i.watch(false); expect(h.got.at(-1)).toEqual({ kind: "above", on: false }); });
  it.runIf(process.platform === "win32")("app chết đột ngột thì script vẫn thấy stdin đóng và dọn dẹp xong", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ai-loose-")), done = join(dir, "xong.txt"), ps = join(dir, "don dep.ps1"), ready = join(dir, "san-sang.txt");
    writeFileSync(ps, `Set-Content -LiteralPath '${ready}' 1; while ($null -ne [Console]::In.ReadLine()) {}; Set-Content -LiteralPath '${done}' 1`);
    const parent = spawn(process.execPath, ["-e", `require("child_process").spawn("cmd.exe", ${JSON.stringify(looseArgs(ps))}, { windowsHide: true, windowsVerbatimArguments: true, stdio: ["pipe","pipe","pipe"] }); setInterval(() => {}, 1000)`], { stdio: "ignore" });
    const until = async (p: string) => { for (let i = 0; i < 200 && !existsSync(p); i++) await new Promise((r) => setTimeout(r, 100)); return existsSync(p); };
    expect(await until(ready)).toBe(true); expect(existsSync(done)).toBe(false); parent.kill("SIGKILL"); expect(await until(done)).toBe(true);
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }, 60_000);
  it("tắt êm thì không cần trả thêm lần nữa", () => { const h = helper(); h.i.cursors(32); h.i.cursors(null); h.made[0]!.exit(0); h.i.dispose(); expect(h.restored.n).toBe(0); });
  it("vẽ bằng con trỏ: gửi đúng khung, xong khi Windows báo đã nhận; tiến trình chết giữa chừng thì trả con trỏ gốc và báo thôi", async () => {
    const h = helper(); h.i.watch(true); let done = 0; const px = new Uint8Array(32 * 32 * 4).fill(7), wait = h.i.picture({ n: 32, hx: 3, hy: 4, px }).then(() => { done++; });
    const line = h.made[0]!.sent.at(-1)!.split(" "); expect(line.slice(0, 4)).toEqual(["img", "32", "3", "4"]); expect(Buffer.from(line[4]!, "base64")).toEqual(Buffer.from(px)); await Promise.resolve(); expect(done).toBe(0);
    h.made[0]!.out("I\n"); await wait; expect(done).toBe(1); await h.i.picture(null); expect(h.made[0]!.sent.at(-1)).toBe("img 0");
    const p = h.i.picture({ n: 32, hx: 3, hy: 4, px }); h.made[0]!.exit(); await p; expect(h.restored.n).toBe(1); expect(h.got.at(-1)).toEqual({ kind: "above", on: false });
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
