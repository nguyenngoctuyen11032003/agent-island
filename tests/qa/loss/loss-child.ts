// Tiến trình con cho tests/qa/loss/loss-kill.test.ts (esbuild đóng gói rồi chạy bằng node).
// Mô phỏng MỘT NGUỒN thật: đọc luồng sự kiện theo con trỏ (cursor) lưu CÙNG giao dịch với tin; khởi động lại thì
// lùi một khoảng ("lề" ≥ 5 phút như hợp đồng nguồn) rồi đọc lại — nên mỗi lần chết là một lần phát lại có chủ đích.
// Giao thức stdout: mỗi dòng ghi bằng writeSync SAU khi lệnh tương ứng đã COMMIT:
//   MODE <mode>            kho đã mở
//   RESUME <từ> <con-trỏ>  bắt đầu đọc từ chỉ số nào
//   ACK <đầu> <cuối> <stored> <merged> <replayed> <rejected>   một lô đã commit (kèm con trỏ = <cuối>)
//   DEC <n>                đã ghi quyết định cho n item của lô vừa rồi (TXN B)
//   DONE
import { writeSync } from "node:fs";
import { InboxStore } from "../../../src/main/inbox/store";
import { fakeWrapper, utcDay } from "../../inbox/store-helpers";
import { NOW, genStream } from "./stream";
import { makeRng } from "../_pbt";

const [dir = "", seedS = "1", nS = "1000", runS = "0"] = process.argv.slice(2);
const out = (s: string) => writeSync(1, s + "\n");
const ctx = { at: NOW, dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false, rulesVersion: 1, builtinRulesVersion: 1 };
const SOURCE = "qa-loss";

async function main(): Promise<void> {
  const seed = Number(seedS), n = Number(nS), run = Number(runS);
  const rng = makeRng(seed * 1000 + run);
  const s = await InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: () => NOW, dayOf: utcDay, busyTimeoutMs: 600, maxItems: 100_000 });
  out(`MODE ${s.mode} ${s.memoryReason ?? "-"}`);
  const stream = genStream(seed, n);
  const cur = s.cursor(SOURCE);
  // lề lùi 0..400 sự kiện (≈ "lùi ≥ 5 phút" của nguồn thật); lần đầu bắt đầu từ 0
  const start = cur === undefined ? 0 : Math.max(0, Number(cur) + 1 - rng.int(0, 400));
  out(`RESUME ${start} ${cur ?? "-"}`);
  for (let i = start; i < stream.events.length;) {
    const size = rng.int(40, 160);
    const slice = stream.events.slice(i, i + size);
    const last = i + slice.length - 1;
    const res = s.ingestBatch(SOURCE, slice.map((e) => e.input), { cursor: String(last) });
    const c = { stored: 0, merged: 0, replayed: 0, rejected: 0 };
    for (const r of res) c[r.outcome]++;
    out(`ACK ${i} ${last} ${c.stored} ${c.merged} ${c.replayed} ${c.rejected}`);
    // TXN B cho 2/3 item mới của lô; phần còn lại để "pending" như khi chết giữa A và B (reconcile xử lý sau).
    let dec = 0;
    res.forEach((r, j) => {
      if (r.outcome !== "stored" || !r.itemId || j % 3 === 0) return;
      s.recordDecision(r.itemId, { at: NOW, verdict: "inbox-only", priority: s.get(r.itemId)!.priority, score: 0, reasons: [{ code: "default-inbox-only" }], ctx });
      dec++;
    });
    out(`DEC ${dec}`);
    i += slice.length;
  }
  out("DONE");
  s.close();
}
main().catch((e) => { out(`ERR ${(e as Error).message}`); process.exit(1); });
