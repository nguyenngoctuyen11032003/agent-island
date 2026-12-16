import { describe, expect, it } from "vitest";
import { runLines, stripAnsi } from "../../src/main/providers/spawn";

const NODE = process.execPath;
const js = (code: string) => ["-e", code];
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("stripAnsi", () => {
  it("bỏ mã màu/điều khiển", () => {
    expect(stripAnsi("\u001b[31mđỏ\u001b[0m \u001b[2Kxong")).toBe("đỏ xong");
  });
});

describe("runLines (tiến trình giả)", () => {
  it("prompt qua stdin (lớn, có tiếng Việt) → đọc từng dòng, mã thoát 0", async () => {
    const big = "Xin chào ".repeat(30_000); // ~270 KB: vượt giới hạn dòng lệnh Windows (~32 KB)
    const lines: string[] = [];
    const r = await runLines({
      exe: NODE, args: js("let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>{console.log('len='+s.length);console.log('\\u001b[32mtail='+s.slice(-9)+'\\u001b[0m')})"),
      stdin: big, onLine: (l) => lines.push(l),
    });
    expect(r).toMatchObject({ code: 0, timedOut: false, cancelled: false, truncated: false });
    expect(lines).toEqual([`len=${big.length}`, "tail=Xin chào "]);
  });

  it("dòng bị cắt giữa các chunk vẫn ghép đúng; dòng cuối không có \\n vẫn được đọc", async () => {
    const lines: string[] = [];
    await runLines({ exe: NODE, args: js("process.stdout.write('ab');setTimeout(()=>{process.stdout.write('c\\nd')},30)"), onLine: (l) => lines.push(l) });
    expect(lines).toEqual(["abc", "d"]);
  });

  it("stderr được giữ (đã che secret), mã thoát khác 0", async () => {
    const r = await runLines({ exe: NODE, args: js("console.error('lỗi sk-ant-api03-'+'x'.repeat(40));process.exit(3)"), onLine: () => {} });
    expect(r.code).toBe(3);
    expect(r.stderr).toMatch(/lỗi/);
    expect(r.stderr).not.toMatch(/x{20}/);
  });

  it("timeout → giết tiến trình, timedOut=true", async () => {
    let pid = 0;
    const t0 = Date.now();
    // Timeout đủ dài để node kịp khởi động và in pid cả khi máy đang bận (nếu không pid=0 và kill(0,0) luôn "sống").
    const r = await runLines({ exe: NODE, args: js("console.log(process.pid);setInterval(()=>{},1000)"), timeoutMs: 2500, onLine: (l) => { pid = Number(l); } });
    expect(r.timedOut).toBe(true);
    expect(pid).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(8000);
    await wait(300);
    expect(alive(pid)).toBe(false);
  });

  it("hủy bằng AbortSignal → giết CẢ CÂY tiến trình (cháu cũng chết)", async () => {
    const ctl = new AbortController();
    const pids: number[] = [];
    const r = await runLines({
      exe: NODE,
      args: js("const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(process.pid);console.log(c.pid);setInterval(()=>{},1000)"),
      signal: ctl.signal,
      onLine: (l) => { pids.push(Number(l)); if (pids.length === 2) ctl.abort(); },
    });
    expect(r.cancelled).toBe(true);
    await wait(500);
    expect(pids).toHaveLength(2);
    for (const p of pids) expect(alive(p), `pid ${p}`).toBe(false);
  });

  it("signal đã hủy từ trước → không spawn", async () => {
    const ctl = new AbortController(); ctl.abort();
    const lines: string[] = [];
    const r = await runLines({ exe: NODE, args: js("console.log('ran')"), signal: ctl.signal, onLine: (l) => lines.push(l) });
    expect(r.cancelled).toBe(true);
    expect(lines).toEqual([]);
  });

  it("đầu ra vượt giới hạn → dừng tiến trình, truncated=true", async () => {
    let n = 0;
    const r = await runLines({ exe: NODE, args: js("const s='y'.repeat(1000)+'\\n';(function w(){while(process.stdout.write(s)){};process.stdout.once('drain',w)})()"), maxBytes: 200_000, onLine: () => { n++; } });
    expect(r.truncated).toBe(true);
    expect(n).toBeLessThanOrEqual(201);
  });

  it("một dòng quá dài bị bỏ (không làm phình bộ nhớ), các dòng sau vẫn đọc", async () => {
    const lines: string[] = [];
    await runLines({ exe: NODE, args: js("process.stdout.write('z'.repeat(50000)+'\\nok\\n')"), maxLineBytes: 10_000, onLine: (l) => lines.push(l) });
    expect(lines).toEqual(["ok"]);
  });

  it("không tìm thấy file chạy → error, không ném", async () => {
    const r = await runLines({ exe: "C:/khong/co/file-nay.exe", args: [], onLine: () => {} });
    expect(r.error).toMatch(/ENOENT/);
    expect(r.code).toBe(null);
  });
});
