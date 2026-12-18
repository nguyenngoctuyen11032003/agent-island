// Tiến trình con cho safe-fs.test.ts: ghi file rồi DỪNG ở một bước để cha kill (theo PID của chính nó).
// Giao thức: in "READY <bước>" bằng writeSync rồi ngủ rất lâu; cha kill tiến trình khi thấy dòng này.
import { writeSync } from "node:fs";
import { nodeOps, writeAtomic, type SafeFsOps } from "../../../src/main/safe-fs";

const [step = "", file = "", data = ""] = process.argv.slice(2);
const hang = (s: string): never => {
  writeSync(1, `READY ${s}\n`);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 600_000);
  return process.exit(1) as never;
};
const ops: SafeFsOps = { ...nodeOps };
if (step === "before-rename") ops.renameSync = (a, b) => { if (b === file) hang(step); nodeOps.renameSync(a, b); };
if (step === "half-tmp") ops.writeFileSync = (p, d, o) => { if (p.endsWith(".tmp") && !p.endsWith(".bak.tmp")) { nodeOps.writeFileSync(p, String(d).slice(0, Math.floor(String(d).length / 2)), o); hang(step); } nodeOps.writeFileSync(p, d, o); };
if (step === "after-bak") ops.renameSync = (a, b) => { nodeOps.renameSync(a, b); if (b.endsWith(".bak")) hang(step); };
writeAtomic(file, data, { fs: ops });
writeSync(1, "DONE\n");
