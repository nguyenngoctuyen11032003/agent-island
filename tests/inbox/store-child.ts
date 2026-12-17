// Tiến trình con cho tests/inbox/store-process.test.ts (được esbuild đóng gói rồi chạy bằng node hoặc Electron-as-node).
// Giao thức stdout: mỗi dòng ghi bằng writeSync SAU khi lệnh tương ứng đã COMMIT.
import { writeSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { InboxStore } from "../../src/main/inbox/store";
import { CHILD_NOW, fakeWrapper, genEvents, input, mulberry32, utcDay } from "./store-helpers";

const [mode = "", dir = "", seedS = "1", nS = "100"] = process.argv.slice(2);
const out = (s: string) => writeSync(1, s + "\n");
const ctx = { at: CHILD_NOW, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };

async function main(): Promise<void> {
  const s = await InboxStore.open({
    persist: true, dir, keyWrapper: fakeWrapper(), now: () => CHILD_NOW, dayOf: utcDay, busyTimeoutMs: Number(process.env.BUSY_MS ?? 300),
  });
  out(`MODE ${s.mode} ${s.memoryReason ?? "-"}`);
  if (mode === "crash") {
    const g = genEvents(mulberry32(Number(seedS)), Number(nS));
    g.events.forEach((e, i) => {
      const r = s.ingest(e.input);
      out(`ACK ${i} ${r.outcome} ${r.itemId ?? "-"}`);
      // 2/3 item mới được quyết ngay (TXN B); 1/3 để "pending" như khi chết giữa A và B.
      if (r.outcome === "stored" && i % 3 !== 0) {
        s.recordDecision(r.itemId!, { at: CHILD_NOW, verdict: "inbox-only", priority: e.input.priority, score: 0, reasons: [{ code: "default-inbox-only" }], ctx });
        out(`DEC ${i}`);
      }
    });
    out("DONE");
    s.close();
  } else if (mode === "hold") {
    for (let i = 0; i < Number(nS); i++) s.ingest(input({ externalId: `hold-${i}`, receivedAt: CHILD_NOW - 1000 }));
    out("READY");
    process.stdin.on("end", () => { s.close(); out("BYE"); process.exit(0); });
    process.stdin.resume();
  } else if (mode === "count") {
    out(`COUNT ${s.query({ filter: "all", limit: 1, includeHandled: true }).total}`);
    s.close();
  } else if (mode === "bench") {
    const n = Number(nS);
    const t0 = performance.now();
    for (let i = 0; i < n; i += 100) {
      s.ingestBatch("bench", Array.from({ length: Math.min(100, n - i) }, (_, j) => input({ externalId: `b-${i + j}`, priority: ((i + j) % 5) as 0, receivedAt: CHILD_NOW - (i + j) * 30_000, conversation: { key: `c${(i + j) % 40}`, kind: "dm", keyQuality: "exact", title: "Nhóm" } })));
    }
    const ingestMs = performance.now() - t0;
    const times: number[] = [];
    s.query({ filter: "all", limit: 100 });
    for (let k = 0; k < 50; k++) { const t = performance.now(); s.query({ filter: "all", limit: 100 }); times.push(performance.now() - t); }
    times.sort((a, b) => a - b);
    const f = (x: number) => x.toFixed(2);
    out(`BENCH node=${process.versions.node} electron=${process.versions.electron ?? "-"} items=${n} ingestMs=${Math.round(ingestMs)} queryAll100 p50=${f(times[24]!)} p95=${f(times[47]!)} max=${f(times[49]!)}`);
    s.close();
  } else if (mode === "smoke") {
    const raw = new DatabaseSync(":memory:");
    const v = (raw.prepare("select sqlite_version() v").get() as { v: string }).v;
    raw.close();
    const g = genEvents(mulberry32(5), 300);
    for (const e of g.events) s.ingest(e.input);
    for (const e of g.events) s.ingest(e.input);
    const inv = s.verifyInvariants();
    out(`SMOKE node=${process.versions.node} electron=${process.versions.electron ?? "-"} sqlite=${v} items=${s.exportAll().length} logicals=${g.logicals} invariants=${inv.length} integrity=${s.integrityCheck()}`);
    s.close();
  }
}
main().catch((e) => { out(`ERR ${(e as Error).message}`); process.exit(1); });
