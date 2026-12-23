import { describe, expect, it, vi } from "vitest";
import { CLOSE_GRACE_MS, closeHelperProcess, HelperError, openHelper, textArg, type Transport } from "../../src/main/cu/helper";
import { CU_HELPER_SCRIPT } from "../../src/main/cu/helper-script";

function fake() {
  const lines: Array<(l: string) => void> = []; const exits: Array<() => void> = [];
  const t = { written: [] as string[], line: (l: string) => lines.forEach((f) => f(l)), exit: () => exits.forEach((f) => f()), killed: 0 };
  const tr: Transport = { write: (l) => { t.written.push(l); }, onLine: (cb) => { lines.push(cb); }, onExit: (cb) => { exits.push(cb); }, kill: () => { t.killed++; } };
  return { t, tr };
}
const id = (t: { written: string[] }, i = -1) => t.written.at(i)!.split("\t")[0]!;

describe("helper client", () => {
  it("đợi ready; gửi 'id TAB lệnh TAB đối số'; ghép trả lời theo id", async () => {
    const { t, tr } = fake(); const p = openHelper({ transport: tr }); t.line("ready"); const h = await p;
    const a = h.call("click", [1, 2, "l", 1]); const b = h.call("state");
    expect(t.written).toEqual(["1\tclick\t1\t2\tl\t1\n", "2\tstate\n"]);
    t.line(`2\t{"ok":true,"user":false}`); t.line(`1\t{"ok":true,"x":1}`);
    expect(await b).toMatchObject({ user: false }); expect(await a).toMatchObject({ x: 1 });
  });
  it("chữ đi qua base64 (không tab/xuống dòng/ký tự lạ trên dây)", () => {
    const enc = textArg("Xin chào\t“Việt Nam” ❤\n"); expect(enc).toMatch(/^[A-Za-z0-9+/=]+$/); expect(Buffer.from(enc, "base64").toString("utf8")).toBe("Xin chào\t“Việt Nam” ❤\n");
  });
  it("quá hạn → HelperError timeout; trả lời đến muộn bị bỏ qua", async () => {
    vi.useFakeTimers(); try {
      const { t, tr } = fake(); const p = openHelper({ transport: tr }); t.line("ready"); const h = await p;
      const c = h.call("windows", [], 500); const caught = c.catch((e) => e); await vi.advanceTimersByTimeAsync(600);
      expect(await caught).toMatchObject({ kind: "timeout" }); t.line(`1\t{"ok":true}`); // muộn: không ném
      const d = h.call("ping"); t.line(`2\t{"ok":true}`); expect(await d).toMatchObject({ ok: true });
    } finally { vi.useRealTimers(); }
  });
  it("helper thoát khi đang chờ → mọi yêu cầu bị từ chối, onExit gọi, gọi tiếp bị từ chối", async () => {
    const { t, tr } = fake(); const p = openHelper({ transport: tr }); t.line("ready"); const h = await p; const exits = vi.fn(); h.onExit(exits);
    const c = h.call("state").catch((e) => e); t.exit(); expect(await c).toBeInstanceOf(HelperError); expect(exits).toHaveBeenCalledTimes(1); expect(h.alive).toBe(false);
    await expect(h.call("ping")).rejects.toMatchObject({ kind: "closed" });
  });
  it("thoát hoặc quá hạn trước khi ready → mở lỗi", async () => {
    const a = fake(); const pa = openHelper({ transport: a.tr }); a.t.exit(); await expect(pa).rejects.toMatchObject({ kind: "closed" });
    vi.useFakeTimers(); try { const b = fake(); const pb = openHelper({ transport: b.tr, readyTimeoutMs: 1000 }).catch((e) => e); await vi.advanceTimersByTimeAsync(1100); expect(await pb).toMatchObject({ kind: "timeout" }); expect(b.t.killed).toBe(1); } finally { vi.useRealTimers(); }
  });
  it("trả lời sai dạng → protocol; close() giết tiến trình và từ chối đang chờ", async () => {
    const { t, tr } = fake(); const p = openHelper({ transport: tr }); t.line("ready"); const h = await p;
    const a = h.call("x").catch((e) => e); t.line(`1\tnot json`); expect(await a).toMatchObject({ kind: "protocol" });
    const b = h.call("y").catch((e) => e); h.close(); expect(await b).toMatchObject({ kind: "closed" }); expect(t.killed).toBe(1); h.close(); expect(t.killed).toBe(1);
  });
});

describe("helper chết đột ngột: biết còn giữ gì để nhả giúp", () => {
  const open = async () => { const { t, tr } = fake(); const p = openHelper({ transport: tr }); t.line("ready"); const h = await p; return { t, h, ok: () => t.line(`${id(t)}\t{"ok":true}`) }; };
  it("giữ Ctrl qua nhiều lệnh, hoặc đang kéo dở với Shift: báo đủ; đã nhả hết: null", async () => {
    const a = await open(); void a.h.call("kdown", ["17"]).catch(() => 0); a.ok(); void a.h.call("drag", [1, 1, 9, 9, "l", "16"]).catch(() => 0); a.t.exit(); expect([...a.h.leftHeld!].sort()).toEqual([16, 17]);
    const b = await open(); void b.h.call("mbtn", [1, 1, "l", 1]).catch(() => 0); b.ok(); b.t.exit(); expect(b.h.leftHeld).toEqual([]);
    const c = await open(); void c.h.call("kdown", ["17"]); c.ok(); void c.h.call("kup", ["17"]); c.ok(); void c.h.call("mbtn", [1, 1, "l", 1]); c.ok(); void c.h.call("release"); c.ok(); void c.h.call("cap", [0, 0, 9, 9]).catch(() => 0); c.t.exit(); expect(c.h.leftHeld).toBeNull();
  });
  it("sự kiện helper tự gửi tới đúng người nghe, không lẫn vào trả lời lệnh; dừng khẩn là một dòng riêng", async () => {
    const a = await open(); const ev: string[] = []; a.h.onEvent!((n) => ev.push(n)); const r = a.h.call("fg"); a.t.line("!\tescape"); expect(ev).toEqual(["escape"]); a.ok(); expect((await r).ok).toBe(true);
    a.h.halt!(); expect(a.t.written.at(-1)).toBe("!halt\n"); a.h.close(); a.t.line("!\tescape"); expect(ev).toHaveLength(1);
  });
});

describe("đóng tiến trình helper", () => {
  const fake = () => { const log: string[] = []; const cbs: Array<() => void> = []; return { log, exit: () => cbs.forEach((c) => c()), p: { exitCode: null as number | null, stdin: { write: (l: string) => { log.push(`w:${l.trim()}`); return true; }, end: () => { log.push("end"); } }, kill: () => { log.push("kill"); return true; }, once: (_e: "exit", cb: () => void) => { cbs.push(cb); } } }; };
  it("cho helper kịp NHẢ phím/chuột: dừng khẩn → đóng đường vào → chỉ giết khi quá hạn; giết ngay thì Ctrl/chuột đang giữ sẽ kẹt trên máy người dùng", () => {
    vi.useFakeTimers(); try {
      const a = fake(); closeHelperProcess(a.p); expect(a.log).toEqual(["w:!halt", "end"]); vi.advanceTimersByTime(CLOSE_GRACE_MS - 10); expect(a.log).not.toContain("kill"); vi.advanceTimersByTime(20); expect(a.log.at(-1)).toBe("kill");
      const b = fake(); closeHelperProcess(b.p); b.exit(); vi.advanceTimersByTime(CLOSE_GRACE_MS * 2); expect(b.log).toEqual(["w:!halt", "end"]);
    } finally { vi.useRealTimers(); }
  });
  it("đường vào đã hỏng: vẫn không ném và vẫn giết khi quá hạn", () => {
    vi.useFakeTimers(); try { const a = fake(); a.p.stdin.write = () => { throw new Error("EPIPE"); }; expect(() => closeHelperProcess(a.p)).not.toThrow(); vi.advanceTimersByTime(CLOSE_GRACE_MS + 10); expect(a.log).toEqual(["end", "kill"]); } finally { vi.useRealTimers(); }
  });
});

describe("kịch bản helper (tĩnh)", () => {
  const s = CU_HELPER_SCRIPT;
  it("dùng SendInput + UNICODE, GetLastInputInfo, OpenInputDesktop, DPI per-monitor v2", () => {
    for (const k of ["SendInput", "KEYEVENTF", "GetLastInputInfo", "OpenInputDesktop", "SetProcessDpiAwarenessContext", "IsPasswordProperty", "AttachThreadInput"]) expect(s.includes(k) || k === "KEYEVENTF", k).toBe(true);
    expect(s).toMatch(/K\(0, c, 4\)/); // wScan = ký tự, cờ UNICODE (4)
  });
  it("giao thức ASCII: lệnh đủ bộ; thoát khi stdin đóng; không Invoke-Expression/-Command", () => {
    for (const c of ["'ping'", "'init'", "'mark'", "'state'", "'desktop'", "'move'", "'click'", "'drag'", "'wheel'", "'text'", "'keys'", "'focus'", "'windows'", "'raise'"]) expect(s).toContain(c);
    // Đường vào đọc ở luồng riêng (dừng khẩn không xếp hàng); hết đường vào thì vòng lệnh kết thúc VÀ tiến trình tự thoát dù lệnh đang chạy bị treo (chạy thật ở helper-stop.test.ts).
    expect(s).toMatch(/while \(\$null -ne \(\$line = \[CU\]::Next\(\)\)\)/); expect(s).toMatch(/while \(\(l = Console\.In\.ReadLine\(\)\) != null\)/); expect(s).toMatch(/if \(closed\) return null;/); expect(s).toMatch(/Environment\.Exit\(0\)/); expect(s).not.toMatch(/Invoke-Expression|\biex\b|-Command/i);
    expect(s).toMatch(/\\\\u/); // thoát \uXXXX cho JSON thuần ASCII
  });
});
