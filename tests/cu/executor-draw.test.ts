/** Executor: nét vẽ nhiều đoạn, dừng tức thì, dùng lại cửa sổ đang mở, đi theo màn hình của cửa sổ, kiểm focus ngay trước khi gõ. */
import { describe, expect, it, vi } from "vitest";
import { imageToScreen, type CuAction, type DisplayGeom, type DrawStroke } from "../../src/core/cu";
import { matchOpenWindow, type AppMatch } from "../../src/main/cu/apps";
import { createExecutor, type ExecutorDeps } from "../../src/main/cu/executor";
import type { HelperClient, HelperReply } from "../../src/main/cu/helper";

const D1: DisplayGeom = { id: 1, x: 0, y: 0, width: 1920, height: 1080, scaleFactor: 1.25, primary: true };
const D2: DisplayGeom = { id: 2, x: -1920, y: 0, width: 1920, height: 1200, scaleFactor: 1, primary: false };
const PAINT: AppMatch = { kind: "builtin", label: "Paint", exe: "mspaint.exe" };
const win = (h: number, t: string, e: string, o: Record<string, number> = {}) => ({ h, t, e, m: 0, z: 0, l: 0, tp: 0, r: 800, b: 600, ...o });

function mk(over: Partial<ExecutorDeps> = {}, displays: DisplayGeom[] = [D1]) {
  const calls: Array<[string, ...Array<string | number>]> = [];
  const w = { fg: 100, exe: "mspaint.exe", title: "Untitled - Paint", wins: [win(100, "Untitled - Paint", "mspaint.exe")], alive: true, hook: null as null | ((cmd: string, n: number) => HelperReply | undefined) };
  const count: Record<string, number> = {};
  let t = 0;
  const helper: HelperClient = { alive: true, close: () => undefined, onExit: () => undefined, call: async (cmd, args = []) => {
    calls.push([cmd, ...args]); count[cmd] = (count[cmd] ?? 0) + 1;
    const h = w.hook?.(cmd, count[cmd]!); if (h) return h;
    if (cmd === "windows") return { ok: true, fg: w.fg, wins: w.wins };
    if (cmd === "fg") return { ok: true, title: w.title, exe: w.exe, hwnd: w.fg };
    if (cmd === "raise") { const x = w.wins.find((q) => q.h === args[0]); if (x) { w.fg = x.h; w.exe = x.e; w.title = x.t; } return { ok: true }; }
    if (cmd === "pdown") return { ok: true, hwnd: w.fg };
    if (cmd === "pmove") return { ok: true, user: false };
    return { ok: true };
  } };
  let shots = 0;
  const deps: ExecutorDeps = { helper, displays: () => displays, capture: vi.fn(async () => { const h = Math.floor(shots++ / 2); return { hash: h, encode: () => ({ data: "IMG", mimeType: "image/jpeg" as const }) }; }), captureRegion: async () => ({ data: "Z", mimeType: "image/jpeg", width: 1, height: 1 }),
    findApp: () => PAINT, openShortcut: vi.fn(async () => ""), spawnBuiltin: vi.fn(), sleep: async (ms) => { t += ms; }, now: () => t, alive: () => w.alive, ...over };
  return { ex: createExecutor(deps), calls, w, deps, cmds: () => calls.map((c) => c[0]).filter((c) => /^p(down|move|up)$/.test(c)) };
}
const line = (x: number, y: number, x2: number, y2: number): DrawStroke => ({ kind: "path", points: [{ x, y }, { x: x2, y: y2 }], smooth: false, closed: false });
const draw = (...strokes: DrawStroke[]): CuAction => ({ type: "draw", strokes });

describe("executor: draw", () => {
  it("nhiều nét trong một lời gọi: nhấn – di (từng đoạn ≤ ~100 ms) – nhả cho mỗi nét, MỘT ảnh kết quả, đúng pixel vật lý", async () => {
    const m = mk(); const r = await m.ex.execute(draw(line(100, 100, 700, 100), line(200, 200, 210, 260)));
    expect(r.image).toBeTruthy(); expect(r.text).toMatch(/Drew 2 strokes/);
    expect(m.cmds().join(" ")).toMatch(/^pdown (pmove )+pup pdown (pmove )+pup$/); expect(m.cmds().filter((c) => c === "pmove").length).toBeGreaterThan(3);
    const p = imageToScreen(m.ex.frame()!, 100, 100)!; const d = m.calls.find((c) => c[0] === "pdown")!; expect(Math.abs(Number(d[1]) - p.x)).toBeLessThanOrEqual(1); expect(Math.abs(Number(d[2]) - p.y)).toBeLessThanOrEqual(1);
    for (const c of m.calls.filter((q) => q[0] === "pmove")) expect(String(c[1]).split(";").reduce((a, q) => a + Number(q.split(",")[2]), 0)).toBeLessThanOrEqual(130);
    expect(m.calls.filter((c) => c[0] === "pdown").map((c) => c[3])).toEqual([0, 100]); // nét sau phải vẫn ở cửa sổ của nét đầu
  });
  it("phím dừng/hết phiên giữa nét: ngừng ngay sau đoạn đang chạy, luôn nhả nút, không vẽ nét sau", async () => {
    const m = mk(); m.w.hook = (c, n) => { if (c === "pmove" && n === 2) m.w.alive = false; return undefined; };
    await expect(m.ex.execute(draw(line(100, 100, 1300, 100), line(1, 1, 90, 90)))).rejects.toMatchObject({ code: "stopped" });
    expect(m.cmds()).toEqual(["pdown", "pmove", "pmove", "pup"]);
  });
  it("bên gọi hủy giữa nét: ngừng và nhả nút", async () => {
    const m = mk(); const ac = new AbortController(); m.w.hook = (c, n) => { if (c === "pmove" && n === 1) ac.abort(); return undefined; };
    await expect(m.ex.execute(draw(line(100, 100, 1300, 100)), { signal: ac.signal })).rejects.toMatchObject({ code: "cancelled" }); expect(m.cmds()).toEqual(["pdown", "pmove", "pup"]);
  });
  it("người dùng giành chuột: báo paused kèm đã vẽ tới đâu", async () => {
    const m = mk(); m.w.hook = (c, n) => (c === "pmove" && n === 1 ? undefined : c === "pmove" ? { ok: true, user: true } : undefined);
    await expect(m.ex.execute(draw(line(1, 1, 20, 20), line(100, 100, 900, 100)))).rejects.toMatchObject({ code: "paused", message: expect.stringMatching(/stroke 2 of 2/) }); expect(m.cmds().at(-1)).toBe("pup");
  });
  it("tắt nhường: helper được bảo vẽ tiếp dù người dùng đụng chuột", async () => {
    const m = mk({ yields: () => false }); await m.ex.execute(draw(line(1, 1, 90, 90)));
    for (const c of m.calls.filter((q) => q[0] === "pmove")) expect(c[2]).toBe("0");
    const k = mk(); await k.ex.execute(draw(line(1, 1, 90, 90))); expect(k.calls.find((q) => q[0] === "pmove")).toHaveLength(2);
  });
  it("điểm đầu nằm trên cửa sổ khác: thử lại một lần (lớp phủ đang tránh ra), vẫn vậy thì báo rõ; cửa sổ trước nhất đổi thì dừng", async () => {
    const m = mk(); m.w.hook = (c, n) => (c === "pdown" && n === 1 ? { ok: false, why: "other-window" } : undefined); await m.ex.execute(draw(line(1, 1, 20, 20))); expect(m.cmds()).toEqual(["pdown", "pdown", "pmove", "pup"]);
    const k = mk(); k.w.hook = (c) => (c === "pdown" ? { ok: false, why: "other-window", title: "Chrome", exe: "chrome.exe" } : undefined);
    await expect(k.ex.execute(draw(line(1, 1, 20, 20)))).rejects.toMatchObject({ code: "blocked", message: expect.stringMatching(/chrome\.exe.*focus_window/s) }); expect(k.cmds()).not.toContain("pmove");
    const f = mk(); f.w.hook = (c) => (c === "pdown" ? { ok: false, why: "focus-changed", title: "X", exe: "x.exe" } : undefined); await expect(f.ex.execute(draw(line(1, 1, 20, 20)))).rejects.toMatchObject({ code: "focus-changed" });
  });
  it("nét ra ngoài ảnh: từ chối cả bản vẽ TRƯỚC khi chạm chuột; lỗi helper giữa nét vẫn nhả nút", async () => {
    const m = mk(); await expect(m.ex.execute(draw(line(1, 1, 20, 20), line(1, 1, 5000, 20)))).rejects.toMatchObject({ code: "invalid" }); expect(m.cmds()).toEqual([]);
    const k = mk(); k.w.hook = (c) => (c === "pmove" ? { ok: false, why: "x" } : undefined); await expect(k.ex.execute(draw(line(1, 1, 20, 20)))).rejects.toMatchObject({ code: "failed" }); expect(k.cmds().at(-1)).toBe("pup");
  });
});

describe("mở ứng dụng: dùng lại cửa sổ đang mở", () => {
  it("nhận ra cửa sổ của ứng dụng theo tiến trình hoặc đuôi tiêu đề, không nhầm trang web cùng tên", () => {
    const chrome: AppMatch = { kind: "shortcut", label: "Google Chrome", path: "x.lnk" }, word: AppMatch = { kind: "shortcut", label: "Word", path: "w.lnk" }, calc: AppMatch = { kind: "builtin", label: "Calculator", exe: "calc.exe" }, ex: AppMatch = { kind: "builtin", label: "File Explorer", exe: "explorer.exe" };
    const wins = [win(1, "Tin tức - Google Chrome", "chrome.exe"), win(2, "mẹo Paint - Word - Google Chrome", "chrome.exe"), win(3, "Máy tính", "applicationframehost.exe"), win(4, "Untitled - Paint", "mspaint.exe"), win(5, "Program Manager", "explorer.exe")];
    expect(matchOpenWindow(PAINT, wins)?.h).toBe(4); expect(matchOpenWindow(chrome, wins)?.h).toBe(1); expect(matchOpenWindow(word, wins)).toBeNull(); expect(matchOpenWindow(calc, wins)?.h).toBe(3); expect(matchOpenWindow(ex, wins)).toBeNull();
    expect(matchOpenWindow(word, [win(9, "Tài liệu1 - Word", "winword.exe")])?.h).toBe(9);
  });
  it("Paint đang mở ('vẽ thêm con gà'): đưa cửa sổ cũ lên, KHÔNG mở bản trắng thứ hai; new_window thì mở thêm", async () => {
    const m = mk(); m.w.fg = 5; m.w.wins = [win(5, "Code", "code.exe"), win(100, "meo.png - Paint", "mspaint.exe")];
    const r = await m.ex.execute({ type: "open_app", name: "paint" }); expect(m.deps.spawnBuiltin).not.toHaveBeenCalled(); expect(m.calls).toContainEqual(["raise", 100]); expect(r.text).toMatch(/already open/);
    await m.ex.execute({ type: "open_app", name: "paint", newWindow: true }); expect(m.deps.spawnBuiltin).toHaveBeenCalledWith("mspaint.exe");
  });
  it("cửa sổ mới mở bị Windows giữ ở phía sau: tự đưa lên trước", async () => {
    const m = mk({ spawnBuiltin: () => { m.w.wins = [...m.w.wins, win(200, "Untitled - Paint", "mspaint.exe")]; } }); m.w.wins = [win(5, "Code", "code.exe")]; m.w.fg = 5;
    await m.ex.execute({ type: "open_app", name: "paint" }); expect(m.calls).toContainEqual(["raise", 200]);
  });
  it("cửa sổ nằm ở màn hình khác: ảnh và toạ độ chuyển sang màn hình đó, có báo", async () => {
    const m = mk({}, [D1, D2]); m.w.wins = [win(5, "Code", "code.exe"), win(100, "a - Paint", "mspaint.exe", { l: -1500, r: -300, tp: 100, b: 900 })]; m.w.fg = 5;
    const r = await m.ex.execute({ type: "focus_window", id: 100, title: null });
    expect(m.ex.frame()!.display.id).toBe(2); expect(r.text).toMatch(/display 1.*coordinates now refer/s); expect(r.image).toMatchObject({ width: m.ex.frame()!.imageWidth, height: m.ex.frame()!.imageHeight });
  });
});

describe("kiểm focus ngay trước khi gõ", () => {
  const type: CuAction = { type: "type_text", text: "xin chào" };
  it("ứng dụng trước nhất đã đổi kể từ kết quả gần nhất: không gõ, báo cửa sổ hiện tại; gọi lại (đã biết) thì gõ", async () => {
    const m = mk(); await m.ex.execute({ type: "click", x: 5, y: 5, button: "left", count: 1, mods: [] }); m.w.exe = "zalo.exe"; m.w.title = "Zalo";
    await expect(m.ex.execute(type)).rejects.toMatchObject({ code: "focus-changed", message: expect.stringMatching(/Zalo/) }); expect(m.calls.some((c) => c[0] === "text")).toBe(false);
    await expect(m.ex.execute({ type: "key", keys: ["enter"], then: [] })).resolves.toBeTruthy(); await m.ex.execute(type); expect(m.calls.some((c) => c[0] === "text")).toBe(true);
  });
  it("cùng ứng dụng, chỉ đổi tiêu đề hoặc mở hộp thoại Lưu: vẫn gõ", async () => {
    const m = mk(); await m.ex.execute({ type: "click", x: 5, y: 5, button: "left", count: 1, mods: [] }); m.w.title = "Save As"; await m.ex.execute(type); expect(m.calls.some((c) => c[0] === "text")).toBe(true);
  });
  it("focus mất giữa lúc gõ: báo đã gõ bao nhiêu ký tự", async () => {
    const m = mk(); m.w.hook = (c) => (c === "text" ? { ok: false, why: "focus-changed", sent: 3, title: "Zalo", exe: "zalo.exe" } : undefined);
    await expect(m.ex.execute(type)).rejects.toMatchObject({ code: "focus-changed", message: expect.stringMatching(/3 of 8/) });
  });
});
