import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PsRpc, type ProcLike } from "../../src/main/modules/controls-win/worker";

/** Tiến trình PowerShell giả: ghi lại dòng gửi vào, test tự đẩy dòng trả lời. */
function fakeProc() {
  const sent: Array<Record<string, unknown>> = [];
  let onLine: (l: string) => void = () => {};
  let onExit: () => void = () => {};
  let killed = false;
  const proc: ProcLike = {
    stdin: { write: (s: string) => { sent.push(JSON.parse(s)); return true; } },
    kill: () => { killed = true; onExit(); },
    on: (_ev, cb) => { onExit = cb; },
  };
  return {
    proc, sent,
    spawner: vi.fn((cb: (l: string) => void) => { onLine = cb; return proc; }),
    line: (o: unknown) => onLine(typeof o === "string" ? o : JSON.stringify(o)),
    exit: () => onExit(),
    get killed() { return killed; },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PsRpc", () => {
  it("chờ ready rồi mới gửi, ghép trả lời theo id", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    const p = rpc.call("audio");
    expect(f.sent).toEqual([]);
    f.line({ ready: true });
    expect(f.sent).toEqual([{ id: 1, op: "audio" }]);
    f.line({ id: 1, ok: true, data: { master: null } });
    await expect(p).resolves.toEqual({ master: null });
  });

  it("gửi tham số cùng op, trả lỗi của worker thành RpcError có code", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    f.line({ ready: true });
    const p = rpc.call("set-radio", { kind: "Bluetooth", on: true });
    f.line({ ready: true });
    expect(f.sent[0]).toEqual({ id: 1, op: "set-radio", kind: "Bluetooth", on: true });
    f.line({ id: 1, ok: false, error: "access:DeniedByUser" });
    await expect(p).rejects.toMatchObject({ code: "access:DeniedByUser" });
  });

  it("bỏ qua dòng rác và id lạ", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    const p = rpc.call("ping");
    f.line({ ready: true });
    f.line("WARNING: không phải JSON");
    f.line({ id: 99, ok: true, data: 1 });
    f.line({ id: 1, ok: true, data: "pong" });
    await expect(p).resolves.toBe("pong");
  });

  it("quá hạn → reject 'timeout', giết worker, lần sau tự spawn lại", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner, { defaultTimeoutMs: 1000 });
    f.line({ ready: true });
    const p = rpc.call("wifi");
    f.line({ ready: true });
    vi.advanceTimersByTime(1001);
    await expect(p).rejects.toMatchObject({ code: "timeout" });
    expect(f.killed).toBe(true);
    void rpc.call("ping").catch(() => {});
    expect(f.spawner).toHaveBeenCalledTimes(2);
  });

  // PowerShell chạy lần lượt từng lệnh. Đồng hồ hạn chót phải tính từ lúc lệnh THẬT SỰ tới lượt, không từ lúc xếp hàng:
  // trước đây lần dò âm thanh (hạn 8 s) xếp sau lệnh bật hotspot (hạn 30 s) làm worker bị giết giữa chừng, hotspot báo lỗi oan.
  it("lệnh chậm đang chạy đúng hạn của nó không bị lệnh ngắn xếp sau giết oan", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner, { defaultTimeoutMs: 8000 });
    const slow = rpc.call("set-hotspot", { on: true }, 30_000);
    f.line({ ready: true });
    vi.advanceTimersByTime(1000);
    const poll = rpc.call("audio");
    vi.advanceTimersByTime(20_000);
    expect(f.killed).toBe(false);
    f.line({ id: 1, ok: true, data: "On" });
    await expect(slow).resolves.toBe("On");
    vi.advanceTimersByTime(7000); // còn trong hạn 8 s tính từ khi tới lượt
    f.line({ id: 2, ok: true, data: 5 });
    await expect(poll).resolves.toBe(5);
    expect(f.killed).toBe(false);
  });

  it("lệnh kẹt quá hạn của chính nó vẫn bị giết, lệnh xếp sau được báo ngay chứ không treo", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner, { defaultTimeoutMs: 1000 });
    const a = rpc.call("wifi"); const b = rpc.call("audio", {}, 60_000);
    f.line({ ready: true });
    vi.advanceTimersByTime(1001);
    await expect(a).rejects.toMatchObject({ code: "timeout" });
    await expect(b).rejects.toMatchObject({ code: "timeout" });
    expect(f.killed).toBe(true);
  });

  it("worker không ready kịp → mọi lệnh chờ bị reject 'worker-failed'", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner, { readyTimeoutMs: 500 });
    const a = rpc.call("audio"); const b = rpc.call("wifi");
    vi.advanceTimersByTime(501);
    await expect(a).rejects.toMatchObject({ code: "worker-failed" });
    await expect(b).rejects.toMatchObject({ code: "worker-failed" });
  });

  it("PowerShell chết giữa lệnh → lệnh đang chờ bị reject ngay", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    const p = rpc.call("audio");
    f.line({ ready: true });
    f.exit();
    await expect(p).rejects.toMatchObject({ code: "worker-failed" });
  });

  it("chết liên tục ≥3 lần trong 60 s → tạm ngưng spawn 30 s", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    for (let i = 0; i < 3; i++) { const p = rpc.call("ping"); f.exit(); await expect(p).rejects.toBeTruthy(); }
    await expect(rpc.call("ping")).rejects.toMatchObject({ code: "worker-failed" });
    expect(f.spawner).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(30_001);
    void rpc.call("ping").catch(() => {});
    expect(f.spawner).toHaveBeenCalledTimes(4);
  });

  it("spawn ném lỗi (không có powershell.exe) → 'worker-failed', không ném ra ngoài", async () => {
    const rpc = new PsRpc(() => { throw new Error("ENOENT"); });
    await expect(rpc.call("ping")).rejects.toMatchObject({ code: "worker-failed" });
  });

  it("stop() reject lệnh đang chờ và giết tiến trình", async () => {
    const f = fakeProc();
    const rpc = new PsRpc(f.spawner);
    const p = rpc.call("audio");
    rpc.stop();
    await expect(p).rejects.toMatchObject({ code: "worker-failed" });
    expect(f.killed).toBe(true);
  });
});
