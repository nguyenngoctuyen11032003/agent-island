// P2 (sập giữa chừng bằng tiến trình con bị kill), P18 (hai tiến trình), smoke trong Electron-as-node.
import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createRequire } from "node:module";
import { InboxStore } from "../../src/main/inbox/store";
import { CHILD_NOW, fakeWrapper, genEvents, mulberry32, storeSignature, utcDay } from "./store-helpers";

const req = createRequire(import.meta.url);
const work = mkdtempSync(join(tmpdir(), "inbox-proc-"));
const bundle = join(work, "child.cjs");
const ctx = { at: CHILD_NOW, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };

beforeAll(() => {
  // esbuild đã có sẵn (phụ thuộc của vite); chỉ dùng để đóng gói TS thành một file CJS cho tiến trình con.
  const { buildSync } = req("esbuild") as typeof import("esbuild");
  buildSync({
    entryPoints: [join(__dirname, "store-child.ts")], bundle: true, platform: "node", format: "cjs", target: "node22",
    outfile: bundle, external: ["node:*"], logLevel: "silent",
  });
});
afterAll(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows: file còn bị giữ khi test trước lỗi */ } });

interface Child { p: ChildProcessWithoutNullStreams; lines: string[]; exited: Promise<number | null>; waitFor(pred: (l: string) => boolean): Promise<string> }
function run(args: string[], opts: { exe?: string; env?: NodeJS.ProcessEnv; onLine?: (l: string, c: Child) => void } = {}): Child {
  const p = spawn(opts.exe ?? process.execPath, [bundle, ...args], { env: { ...process.env, ...opts.env }, stdio: "pipe" });
  const lines: string[] = [];
  const waiters: Array<{ pred: (l: string) => boolean; res: (l: string) => void }> = [];
  let buf = "";
  const c: Child = {
    p, lines,
    exited: new Promise((res) => p.on("exit", (code) => res(code))),
    waitFor: (pred) => new Promise((res, rej) => {
      const hit = lines.find(pred);
      if (hit) return res(hit);
      waiters.push({ pred, res });
      void c.exited.then(() => rej(new Error(`tiến trình con đã thoát; dòng cuối: ${lines.slice(-3).join(" | ")}`)));
    }),
  };
  p.stdout.setEncoding("utf8");
  p.stdout.on("data", (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      lines.push(l);
      opts.onLine?.(l, c);
      for (const w of waiters.splice(0)) { if (w.pred(l)) w.res(l); else waiters.push(w); }
    }
  });
  p.stderr.resume();
  return c;
}
async function openDisk(dir: string): Promise<InboxStore> {
  return InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: () => CHILD_NOW, dayOf: utcDay, busyTimeoutMs: 300 });
}

/** Nhường event loop của worker vitest giữa các lô: 3000 ingest đồng bộ lên SQLite đĩa mất >60 giây trên runner CI,
 *  worker không trả lời RPC nên vitest báo `[vitest-worker]: Timeout calling "onTaskUpdate"` dù mọi test đều xanh. */
const nhuongLoop = () => new Promise<void>((r) => setImmediate(r));

/** Runner CI (Windows) chậm gấp 3–5 lần máy dev ở phần mã hóa/ghi đĩa: nới hạn riêng của test (đã nhường event loop nên không còn khối đồng bộ quá 60 giây). */
const HAN_TEST = process.env.CI ? 420_000 : 180_000;

describe("P2 sập giữa chừng: tiến trình con bị SIGKILL ở điểm ngẫu nhiên", () => {
  it("mọi sự kiện đã ack đều có sau khi mở lại; reconcile hết pending; phát lại (catch-up) cho kết quả như P1", async () => {
    const N = 3000;
    let killedMidway = 0;
    for (const seed of [11, 23, 37, 51]) {
      const dir = join(work, `crash-${seed}`);
      // Kill theo THỜI GIAN ngẫu nhiên sau khi kho mở (không theo số dòng ack: stdout có đệm nên con có thể đi trước cha).
      const delayMs = 5 + Math.floor(mulberry32(seed * 7)() * 150);
      const acked = new Map<number, { outcome: string; id: string }>();
      const c = run(["crash", dir, String(seed), String(N)], {
        onLine: (l, ch) => {
          if (l.startsWith("MODE")) setTimeout(() => ch.p.kill("SIGKILL"), delayMs);
          const m = /^ACK (\d+) (\w+) (\S+)$/.exec(l);
          if (m) acked.set(Number(m[1]), { outcome: m[2]!, id: m[3]! });
        },
      });
      await c.exited;
      expect(c.lines[0], `seed ${seed}`).toBe("MODE disk -");
      if (!c.lines.includes("DONE")) killedMidway++;

      const s = await openDisk(dir);
      expect(s.mode).toBe("disk");
      for (const [i, a] of acked) {
        if (a.outcome === "rejected") continue;
        expect(s.get(a.id), `seed ${seed}: sự kiện ${i} đã ack nhưng mất`).toBeDefined();
      }
      expect(s.verifyInvariants(), `seed ${seed}`).toEqual([]);
      // reconcile: quyết lại mọi item pending trước khi mở nguồn
      const pending = s.listPending();
      for (const p of pending) s.recordDecision(p.id, { at: CHILD_NOW, verdict: "hold", priority: p.priority, score: 0, reasons: [{ code: "locked" }], ctx });
      expect(s.listPending()).toEqual([]);
      // catch-up: nguồn phát lại toàn bộ (kể cả phần chưa ack)
      const g = genEvents(mulberry32(seed), N);
      for (const [k, e] of g.events.entries()) { s.ingest(e.input); if (k % 100 === 99) await nhuongLoop(); }
      const ref = await InboxStore.open({ persist: false, now: () => CHILD_NOW, dayOf: utcDay });
      for (const e of g.events) ref.ingest(e.input);
      expect(storeSignature(s), `seed ${seed}`).toEqual(storeSignature(ref));
      expect(s.exportAll().length).toBe(g.logicals);
      expect(s.verifyInvariants()).toEqual([]);
      ref.close();
      s.close();
    }
    console.log(`[P2] số lần kill giữa chừng: ${killedMidway}/4`);
    expect(killedMidway).toBeGreaterThanOrEqual(1);
  }, HAN_TEST);
});

describe("P18 hai tiến trình cùng thư mục dữ liệu (Windows thật)", () => {
  it("tiến trình con giữ DB ⇒ tiến trình cha nhận 'locked' (chế độ RAM), không hỏng dữ liệu của con", async () => {
    const dir = join(work, "two-a");
    const c = run(["hold", dir, "1", "20"]);
    await c.waitFor((l) => l === "READY");
    expect(c.lines[0]).toBe("MODE disk -");
    const s = await openDisk(dir);
    expect(s.mode).toBe("memory");
    expect(s.memoryReason).toBe("locked");
    s.close();
    c.p.stdin.end();
    await c.waitFor((l) => l === "BYE");
    await c.exited;
    const s2 = await openDisk(dir);
    expect(s2.mode).toBe("disk");
    expect(s2.query({ filter: "all", limit: 50 }).total).toBe(20);
    expect(s2.verifyInvariants()).toEqual([]);
    s2.close();
  }, 30_000);

  it("tiến trình cha giữ DB ⇒ tiến trình con báo 'locked'", async () => {
    const dir = join(work, "two-b");
    const s = await openDisk(dir);
    s.ingest({ ...(await import("./store-helpers")).input({ receivedAt: CHILD_NOW - 5 }) });
    const c = run(["count", dir]);
    await c.exited;
    expect(c.lines[0]).toBe("MODE memory locked");
    expect(c.lines[1]).toBe("COUNT 0");
    expect(s.query({ filter: "all", limit: 5 }).total).toBe(1);
    s.close();
  }, 30_000);

  it("sau khi tiến trình giữ khóa bị KILL (không đóng sạch), tiến trình sau mở lại được, dữ liệu còn", async () => {
    const dir = join(work, "two-c");
    const c = run(["hold", dir, "1", "15"]);
    await c.waitFor((l) => l === "READY");
    c.p.kill("SIGKILL");
    await c.exited;
    const s = await openDisk(dir);
    expect(s.mode).toBe("disk");
    expect(s.query({ filter: "all", limit: 50 }).total).toBe(15);
    expect(s.integrityCheck()).toBe("ok");
    s.close();
  }, 30_000);
});

/** Đường tới electron.exe nếu đã cài (node_modules/electron/dist). */
function electronExe(): string | undefined {
  try {
    const exe = join(dirname(req.resolve("electron/package.json")), "dist", process.platform === "win32" ? "electron.exe" : "electron");
    return existsSync(exe) ? exe : undefined;
  } catch { return undefined; }
}
const exe = electronExe();

describe.skipIf(!exe)("Smoke trong Node của Electron (ELECTRON_RUN_AS_NODE)", () => {
  it("InboxStore chạy thật bằng node:sqlite của Electron: mở đĩa, nhập lũy đẳng, bất biến sạch", async () => {
    const dir = join(work, "electron");
    const c = run(["smoke", dir], { exe, env: { ELECTRON_RUN_AS_NODE: "1" } });
    const code = await c.exited;
    const line = c.lines.find((l) => l.startsWith("SMOKE")) ?? c.lines.join(" | ");
    console.log(`[electron smoke] ${line}`);
    expect(code).toBe(0);
    expect(c.lines[0]).toBe("MODE disk -");
    expect(line).toMatch(/electron=\d+\.\d+\.\d+/);
    expect(line).toMatch(/invariants=0 integrity=ok/);
    const m = /items=(\d+) logicals=(\d+)/.exec(line)!;
    expect(m[1]).toBe(m[2]);
  }, 60_000);

  it.skipIf(!process.env.INBOX_BENCH)("bench 10 000 item trong Node của Electron", async () => {
    const c = run(["bench", join(work, "electron-bench"), "1", "10000"], { exe, env: { ELECTRON_RUN_AS_NODE: "1" } });
    await c.exited;
    const line = c.lines.find((l) => l.startsWith("BENCH")) ?? c.lines.join(" | ");
    console.log(`[electron bench] ${line}`);
    expect(line).toMatch(/^BENCH /);
  }, 300_000);
});
