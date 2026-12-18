// Tiến trình con cho tests/qa/recover/process-inbox.test.ts: nhận tin vào hộp thư SQLite THẬT trong lúc bị bắn lỗi chưa bắt
// (uncaughtException + unhandledRejection, gồm cả giá trị thù địch) với installProcessHandlers đã cài như ở app thật.
// Giao thức stdout: "ACK i" sau khi ingest i đã commit; "FLUSH" mỗi lần hàm flush chạy; "DONE" cuối.
import { writeSync } from "node:fs";
import { join } from "node:path";
import { InboxStore } from "../../../src/main/inbox/store";
import { installProcessHandlers, RotatingLog } from "../../../src/main/crash-recovery";
import { CHILD_NOW, fakeWrapper, genEvents, mulberry32, utcDay } from "../../inbox/store-helpers";

const [dir = "", logDir = "", seedS = "1", nS = "300", every = "7"] = process.argv.slice(2);
const KEY = process.env.QA_FAKE_KEY ?? "";
const out = (s: string) => writeSync(1, s + "\n");
const tick = () => new Promise<void>((r) => setImmediate(r));

async function main(): Promise<void> {
  const store = await InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: () => CHILD_NOW, dayOf: utcDay, busyTimeoutMs: 300 });
  out(`MODE ${store.mode}`);
  const log = new RotatingLog(logDir, { home: process.env.QA_FAKE_HOME });
  let nonce = 0;
  installProcessHandlers(process, log, () => out("NOTIFY"), Date.now, { flush: [() => out("FLUSH")], flushEveryMs: 50 });
  const hostile = { toString() { throw new Error("toString nổ"); }, get stack(): string { throw new Error("stack nổ"); } };
  const faults: Array<() => void> = [
    () => setTimeout(() => { throw new Error(`gọi API với khóa ${KEY} thất bại`); }, 0),
    () => { void Promise.reject(new Error(`từ chối với khóa ${KEY}`)); },
    () => { void Promise.reject(Object.create(null)); },       // String(err) ném TypeError ở bộ xử lý cũ
    () => { void Promise.reject(hostile); },
    () => setImmediate(() => { throw hostile; }),              // getter ném ở bộ xử lý cũ → thoát mã 7
    () => setTimeout(() => { throw "chuỗi thuần"; }, 0),
    () => { void Promise.reject(undefined); },
  ];
  const g = genEvents(mulberry32(Number(seedS)), Number(nS));
  out(`EVENTS ${g.events.length}`);
  let faultsFired = 0;
  for (let i = 0; i < g.events.length; i++) {
    const r = store.ingest(g.events[i]!.input);
    out(`ACK ${i} ${r.outcome}`);
    if (i % Number(every) === 0) { faults[nonce++ % faults.length]!(); faultsFired++; await tick(); await tick(); }
  }
  await new Promise((r) => setTimeout(r, 100)); // cho các lỗi hẹn giờ nổ nốt
  out(`FAULTS ${faultsFired}`);
  out(`LOGICALS ${g.logicals}`);
  store.close();
  out("DONE");
}
main().catch((e) => { out(`ERR ${(e as Error).message}`); process.exit(1); });
