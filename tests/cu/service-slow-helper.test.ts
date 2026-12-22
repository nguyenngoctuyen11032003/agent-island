/**
 * D-F1: helper PowerShell xử lý TUẦN TỰ từng dòng. Lệnh dài hợp lệ (hold_key tới 10 s, quét UIA 3,5 s, warm ~2 s) làm lệnh `state` của poll 150 ms
 * xếp hàng phía sau và quá hạn 3 s → trước đây phiên bị dừng oan (helper-died). Test dùng helper THẬT (openHelper) với transport tuần tự chậm giả.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tr } from "./tr";
import type { CuAuditRecord, CuStatusView } from "../../src/core/cu";
import type { CuExecutor, Guard } from "../../src/main/cu/guard";
import { openHelper, type HelperClient, type Transport } from "../../src/main/cu/helper";
import { createCuService, type CuService, type ServiceDeps } from "../../src/main/cu/service";

/** Transport tuần tự: mỗi lệnh chiếm helper `cost[cmd]` ms (mặc định 1 ms); lệnh `never` không bao giờ trả lời (helper treo). */
function slowTransport(cost: Record<string, number>) {
  const lines: Array<(l: string) => void> = []; const exits: Array<() => void> = [];
  const q: string[] = []; let busy = false; const seen: string[] = [];
  const pump = () => {
    if (busy) return; const l = q.shift(); if (l === undefined) return;
    busy = true; const [id, cmd] = l.trim().split("\t"); seen.push(cmd!);
    if (cmd === "never") return; // treo vĩnh viễn
    setTimeout(() => { for (const f of lines) f(`${id}\t{"ok":true,"user":false,"secure":false}`); busy = false; pump(); }, cost[cmd!] ?? 1);
  };
  const t: Transport = { write: (l) => { q.push(l); pump(); }, onLine: (cb) => { lines.push(cb); }, onExit: (cb) => { exits.push(cb); }, kill: () => undefined };
  return { t, seen, ready: () => lines.forEach((f) => f("ready")), exit: () => exits.forEach((f) => f()) };
}

function world(cost: Record<string, number>) {
  const audit: CuAuditRecord[] = []; const logs: string[] = [];
  const st = slowTransport(cost);
  let helper: HelperClient | null = null; let handle: Guard["handle"] | null = null; let n = 0;
  const makeExecutor = (h: HelperClient): CuExecutor => ({
    execute: async (a) => { if (a.type === "hold_key") await h.call("hold", ["17", a.ms], a.ms + 5000); return { text: "ok" }; },
    focusInfo: async () => null,
    userState: async () => { const r = await h.call("state", [], 3000); return { user: r.user === true, secure: r.secure === true }; },
    mark: async () => { await h.call("mark", [], 3000); },
    release: async () => undefined,
    info: () => ({ width: 1430, height: 804 }),
  });
  const deps: ServiceDeps = {
    platform: "win32", settings: () => ({ enabled: true, level: "ask-high", maxMinutes: 30, hotkey: "Ctrl+Alt+Shift+S", maxActionsPerMin: 60 }), lang: () => "en", now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)), newId: () => `id${++n}`,
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h), setInterval: (f, ms) => setInterval(f, ms), clearInterval: (h) => clearInterval(h),
    openHelper: async () => { const p = openHelper({ transport: st.t }); st.ready(); helper = await p; return helper; },
    makeExecutor: (h) => makeExecutor(h),
    startServer: async (h) => { handle = h; return { port: 1, token: "t".repeat(64), close: async () => undefined }; },
    registerHotkey: () => true, unregisterHotkey: () => undefined,
    overlay: { render: () => undefined, avoid: () => undefined, dispose: () => undefined },
    audit: (r) => audit.push(r), onPower: () => () => undefined, protect: () => undefined, emit: (_s: CuStatusView) => undefined, log: (m) => { logs.push(m); },
  };
  const svc: CuService = createCuService(deps);
  return { svc, audit, logs, st, handle: () => handle!, helper: () => helper! };
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-23T10:00:00Z").getTime()); });
afterEach(() => { vi.useRealTimers(); });
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** start() chờ các lệnh desktop/mark của helper (đồng hồ giả) nên phải quay đồng hồ trong lúc đợi. */
async function begin(x: ReturnType<typeof world>) { const p = x.svc.start({ level: "ask-high" }); await tick(50); return p; }

describe("D-F1: lệnh dài hợp lệ không làm phiên chết oan", () => {
  it("hold_key 9 s (helper bận 9 s): poll 150 ms không xếp hàng state phía sau → phiên VẪN sống, hold xong trả ok", async () => {
    const x = world({ hold: 9000 });
    expect((await begin(x)).ok).toBe(true);
    await tick(200);
    const p = x.handle()(...tr("computer", { action: "hold_key", text: "shift", duration: 9 }));
    await tick(9_500);
    expect(await p).toMatchObject({ ok: true });
    expect(x.svc.status().session?.state).not.toBe("stopped");
    expect(x.svc.status().lastStop).toBeNull();
    // Không có state nào bị xếp hàng trong lúc helper bận hold (poll bỏ qua khi còn lệnh đang chạy).
    const iHold = x.st.seen.indexOf("hold"); const iNext = x.st.seen.findIndex((c, i) => i > iHold && c === "state");
    expect(x.st.seen.slice(iHold + 1, iNext < 0 ? undefined : iNext).filter((c) => c === "state")).toEqual([]);
  });
  it("warm ~4 s ngay sau khi bắt đầu phiên (lệnh nền không qua người gác) cũng không làm chết phiên", async () => {
    const x = world({ warm: 4000 });
    await begin(x);
    await tick(9_000);
    expect(x.svc.status().session?.state).toBe("armed");
    expect(x.svc.status().lastStop).toBeNull();
  });
  it("lệnh dài 12 s (lâu hơn cả hạn chót 3 s lẫn 9 s của 3 lần thử) vẫn không giết phiên khi nó còn đang chạy", async () => {
    const x = world({ hold: 12_000 });
    await begin(x);
    const p = x.handle()(...tr("computer", { action: "hold_key", text: "shift", duration: 10 }));
    await tick(13_000);
    expect(await p).toMatchObject({ ok: true });
    expect(x.svc.status().lastStop).toBeNull();
  });
  it("helper THẬT SỰ treo khi rảnh (state không trả lời) → vẫn dừng helper-died, nhưng chỉ sau vài lần quá hạn liên tiếp", async () => {
    const x = world({});
    await begin(x);
    // helper treo: mọi lệnh sau đó không trả lời
    void x.helper().call("never", [], 5_000).catch(() => undefined);
    await tick(1_000);
    expect(x.svc.status().lastStop).toBeNull(); // một lần quá hạn chưa đủ để kết luận
    await tick(30_000);
    expect(x.svc.status().lastStop?.reason).toBe("helper-died");
  });
});
