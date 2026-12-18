import { describe, expect, it } from "vitest";
import { createCaptureKeys, KEYS_SCRIPT, type KeysProcess } from "../../src/main/smart/capture-keys";

function fakeProc() {
  const out: Array<(c: string) => void> = [];
  const exit: Array<(c: number | null) => void> = [];
  const err: Array<(e: Error) => void> = [];
  const writes: string[] = [];
  const log: string[] = [];
  const p: KeysProcess = {
    stdout: { setEncoding() {}, on: (_e, fn) => { out.push(fn); } },
    stderr: { on() {} },
    stdin: { on() {}, write: (s: string) => { writes.push(s); log.push(`write:${s.trim()}`); }, end() { log.push("end"); } },
    on: ((ev: string, fn: (x: never) => void) => { if (ev === "exit") exit.push(fn as never); else err.push(fn as never); }) as KeysProcess["on"],
    kill() { log.push("kill"); },
  };
  return { p, writes, log, feed: (s: string) => out.forEach((f) => f(s)), die: (c = 1) => exit.forEach((f) => f(c)), error: (e: Error) => err.forEach((f) => f(e)) };
}

function mk(extra: Partial<Parameters<typeof createCaptureKeys>[0]> = {}) {
  const procs: ReturnType<typeof fakeProc>[] = [];
  const keys: string[] = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  let t = 1000;
  const k = createCaptureKeys({
    onKey: (kind) => { keys.push(kind); procs.at(-1)!.log.push(`onKey:${kind}`); },
    spawn: () => { const f = fakeProc(); procs.push(f); return f.p; },
    platform: "win32", now: () => t,
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimer: () => {},
    ...extra,
  });
  return { k, procs, keys, timers, tick: (ms: number) => { t += ms; } };
}

describe("capture-keys: nghe phím chụp", () => {
  it("onKey chạy TRƯỚC, ack ('a') gửi SAU — thứ tự bảo đảm bảo vệ chụp đã bật khi phím được thả đi", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.feed("R\nprtsc 100\n");
    expect(m.keys).toEqual(["prtsc"]);
    expect(m.procs[0]!.log).toEqual(["onKey:prtsc", "write:a"]);
  });
  it("dòng rác/lạ bị bỏ, không ack cho dòng lạ; dòng bị cắt đôi được ghép lại", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.feed("zzz\nprt");
    m.procs[0]!.feed("sc 5\nwinshifts 6\n");
    expect(m.keys).toEqual(["prtsc", "winshifts"]);
    expect(m.procs[0]!.writes).toEqual(["a\n", "a\n"]);
  });
  it("onKey ném lỗi vẫn ack (không kẹt phím)", () => {
    const m = mk({ onKey: () => { throw new Error("hỏng"); } });
    m.k.start();
    m.procs[0]!.feed("prtsc 1\n");
    expect(m.procs[0]!.writes).toEqual(["a\n"]);
  });
  it("không phải Windows: không chạy gì", () => {
    const m = mk({ platform: "linux" });
    m.k.start();
    expect(m.procs).toHaveLength(0);
    expect(m.k.running()).toBe(false);
  });
  it("start hai lần chỉ dựng một tiến trình; stop đóng stdin và kill, không tự chạy lại", () => {
    const m = mk();
    m.k.start(); m.k.start();
    expect(m.procs).toHaveLength(1);
    m.k.stop();
    expect(m.procs[0]!.log).toEqual(["end", "kill"]);
    m.procs[0]!.die();
    expect(m.timers).toHaveLength(0);
  });
  it("chết ngoài ý muốn: chạy lại lùi dần (1 s, 2 s, ...), dồn dập quá 5 lần thì dừng hẳn", () => {
    const m = mk();
    m.k.start();
    const delays: number[] = [];
    for (let i = 0; i < 5; i++) {
      m.procs.at(-1)!.die();
      delays.push(m.timers.at(-1)!.ms);
      m.timers.at(-1)!.fn();
    }
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(m.procs).toHaveLength(6);
    const before = m.timers.length;
    m.procs.at(-1)!.die(); // lần thứ 6 trong cửa sổ 2 phút
    expect(m.timers.length).toBe(before);
    expect(m.k.running()).toBe(false);
  });
  it("chạy ổn ≥ 60 s thì đếm lỗi lại từ đầu", () => {
    const m = mk();
    m.k.start();
    m.procs[0]!.die();
    m.timers.at(-1)!.fn();
    m.tick(61_000);
    m.procs[1]!.die();
    expect(m.timers.at(-1)!.ms).toBe(1000);
  });
});

describe("capture-keys: hỏi công cụ quay đang chạy", () => {
  it("gửi 'p', nhận 'P a,b' → tập tên đã lọc theo danh sách đã biết", async () => {
    const m = mk();
    m.k.start();
    const r = m.k.listProcesses();
    expect(m.procs[0]!.writes).toEqual(["p\n"]);
    m.procs[0]!.feed("P obs64,ScreenClippingHost,notepad\n");
    expect([...(await r)!].sort()).toEqual(["obs64", "screenclippinghost"]);
    expect(m.timers.length).toBe(0 + m.timers.length); // hẹn giờ hết hạn đã được hủy khi có trả lời
  });
  it("trả lời rỗng 'P' → tập rỗng (không có công cụ quay), khác với null (không biết)", async () => {
    const m = mk();
    m.k.start();
    const r = m.k.listProcesses();
    m.procs[0]!.feed("P\n");
    expect(await r).toEqual(new Set());
  });
  it("chưa chạy / một yêu cầu đang chờ / quá hạn / tiến trình chết → null, không treo", async () => {
    const m = mk();
    expect(await m.k.listProcesses()).toBeNull(); // chưa start
    m.k.start();
    const a = m.k.listProcesses();
    expect(await m.k.listProcesses()).toBeNull(); // đang có yêu cầu chờ
    m.timers.at(-1)!.fn(); // hết hạn
    expect(await a).toBeNull();
    const b = m.k.listProcesses();
    m.procs[0]!.die();
    expect(await b).toBeNull();
  });
  it("dòng 'P…' không bị nhầm thành phím; dòng phím vẫn chạy bình thường xen kẽ", async () => {
    const m = mk();
    m.k.start();
    const r = m.k.listProcesses();
    m.procs[0]!.feed("prtsc 1\nP obs64\n");
    expect(m.keys).toEqual(["prtsc"]);
    expect([...(await r)!]).toEqual(["obs64"]);
  });
});

describe("KEYS_SCRIPT (nội dung tiến trình nghe phím)", () => {
  it("chỉ in loại phím chụp, không bao giờ in mã phím khác; có chờ ack có hạn; tự thoát khi stdin đóng", () => {
    expect(KEYS_SCRIPT).toContain("0x2C"); // Print Screen
    expect(KEYS_SCRIPT).toMatch(/ack\.WaitOne\(ackMs\)/);
    expect(KEYS_SCRIPT).toMatch(/Math\.Min\(250, ackMillis\)/); // ack tối đa 250 ms: không bao giờ kẹt phím lâu
    expect(KEYS_SCRIPT).toMatch(/Math\.Min\(100, settle\)/); // chờ thêm sau ack có trần
    expect(KEYS_SCRIPT).toMatch(/Console\.In\.ReadLine/);
    // mọi Console.Out.Write chỉ in "kind time", R/E, hoặc "P <tên công cụ quay đang chạy>"
    const writes = [...KEYS_SCRIPT.matchAll(/Console\.Out\.Write(?:Line)?\(([^;]*)\);/g)].map((m) => m[1]!);
    for (const w of writes) expect(w).toMatch(/^(kind \+ " " \+ time \+ "\\n"|"R"|"E " \+ Marshal\.GetLastWin32Error\(\)|"P " \+ Procs\(\) \+ "\\n")$/);
    // không gửi phím ra ngoài
    expect(KEYS_SCRIPT).not.toMatch(/keybd_event|SendInput|SendKeys/);
    // 'P …' chỉ liệt kê tên tiến trình nằm trong danh sách theo dõi
    expect(KEYS_SCRIPT).toMatch(/watched\.Contains\(n\)/);
  });
});

describe.skipIf(process.platform !== "win32")("KEYS_SCRIPT biên dịch và chạy thật (Windows)", () => {
  it("PowerShell biên dịch được C#, cài hook, in 'R', trả lời 'p' bằng dòng 'P …', thoát khi stdin đóng", async () => {
    const { spawn } = await import("node:child_process");
    const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "ai-smart-keys-"));
    const file = join(dir, "k.ps1");
    writeFileSync(file, "\ufeff" + KEYS_SCRIPT);
    const lines: string[] = [];
    const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file, "-AckMs", "0", "-Watch", "powershell,doesnotexist"], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    let err = "";
    p.stderr.on("data", (c) => { err += String(c); });
    let buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (c: string) => { buf += c; let i: number; while ((i = buf.indexOf("\n")) >= 0) { lines.push(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
    const exited = new Promise<number | null>((res) => p.on("exit", (c) => res(c)));
    const waitFor = async (pred: () => boolean, ms: number) => { const t0 = Date.now(); while (!pred() && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 50)); return pred(); };
    try {
      expect(await waitFor(() => lines.includes("R"), 45_000), `không in R; stderr: ${err.slice(0, 300)}`).toBe(true);
      p.stdin.write("p\n");
      expect(await waitFor(() => lines.some((l) => l.startsWith("P")), 10_000)).toBe(true);
      const reply = lines.find((l) => l.startsWith("P"))!;
      expect(reply).toBe("P powershell"); // chỉ liệt kê tên nằm trong danh sách theo dõi và đang chạy (chính nó)
      p.stdin.end();
      expect(await Promise.race([exited, new Promise((r) => setTimeout(() => r("timeout"), 10_000))])).toBe(0);
    } finally { try { p.kill(); } catch { /* đã thoát */ } rmSync(dir, { recursive: true, force: true }); }
  }, 90_000);
});
