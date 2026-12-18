// M11 / 15.4: "tiến trình chính bắt uncaughtException/unhandledRejection, không để mất dữ liệu hộp thư".
// Tiến trình con THẬT (node) mở hộp thư SQLite thật, cài installProcessHandlers y như app, ingest hàng trăm tin trong lúc bị bắn lỗi chưa bắt
// (gồm giá trị thù địch). Kỳ vọng: con sống tới cuối (mã 0), hộp thư có ĐÚNG số tin logic, đúng bất biến, log không rò khóa giả.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { InboxStore } from "../../../src/main/inbox/store";
import { CHILD_NOW, fakeWrapper, genEvents, mulberry32, storeSignature, utcDay } from "../../inbox/store-helpers";
import { makeRng } from "../_pbt";

const req = createRequire(import.meta.url);
const work = mkdtempSync(join(tmpdir(), "ai-recover-proc-"));
const bundle = join(work, "child.cjs");
const SEED = Number(process.env.QA_SEED ?? 1105);

beforeAll(() => {
  const { buildSync } = req("esbuild") as typeof import("esbuild");
  buildSync({ entryPoints: [join(__dirname, "process-child.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: bundle, external: ["node:*"], logLevel: "silent" });
});
afterAll(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows: file còn bị giữ */ } });

const fakeKey = (): string => { const r = makeRng(SEED), a = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"; let s = "sk-ant-api03-"; for (let i = 0; i < 40; i++) s += a[r.int(0, a.length - 1)]; return s; };
const open = (dir: string) => InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: () => CHILD_NOW, dayOf: utcDay, busyTimeoutMs: 300 });

function runChild(args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; lines: string[] }> {
  return new Promise((res) => {
    const p = spawn(process.execPath, [bundle, ...args], { env: { ...process.env, ...env }, stdio: "pipe" });
    const lines: string[] = []; let buf = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d: string) => { buf += d; let i: number; while ((i = buf.indexOf("\n")) >= 0) { lines.push(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } });
    p.stderr.resume();
    p.on("exit", (code) => res({ code, lines }));
  });
}

describe("lỗi chưa bắt không làm mất tin trong hộp thư (tiến trình con thật + SQLite thật)", () => {
  for (const [seed, n] of [[1, 300], [2, 500], [3, 200]] as const) {
    it(`seed ${seed}: ${n} sự kiện, lỗi chưa bắt xen kẽ → sống tới cuối, đủ tin, đúng bất biến`, async () => {
      const dir = join(work, `s${seed}`), logDir = join(work, `log${seed}`), key = fakeKey();
      const { code, lines } = await runChild([dir, logDir, String(seed), String(n), "5"], { QA_FAKE_KEY: key, QA_FAKE_HOME: "C:\\Users\\nguoi-dung" });
      expect(lines.at(-1), lines.slice(-3).join(" | ")).toBe("DONE");
      expect(code).toBe(0);
      const events = Number(/EVENTS (\d+)/.exec(lines.join("\n"))![1]);
      expect(lines.filter((l) => l.startsWith("ACK ")).length).toBe(events);
      const faults = Number(/FAULTS (\d+)/.exec(lines.join("\n"))![1]);
      expect(faults).toBeGreaterThanOrEqual(Math.floor(events / 5));
      expect(lines.filter((l) => l === "FLUSH").length).toBeGreaterThan(0);

      // Mở lại hộp thư từ đĩa: đủ tin, đúng bất biến, giống hệt bản tham chiếu nạp không lỗi.
      const s = await open(dir);
      const ref = await open(join(work, `ref${seed}`));
      const g = genEvents(mulberry32(seed), n);
      for (const e of g.events) ref.ingest(e.input);
      expect(s.exportAll().length).toBe(g.logicals);
      expect(s.verifyInvariants()).toEqual([]);
      expect(storeSignature(s)).toEqual(storeSignature(ref));
      s.close(); ref.close();

      // Log: có ghi lỗi, đã che khóa giả + đường dẫn home, không bị bão lỗi nuốt (≤ vài trăm dòng cho hàng trăm lỗi cùng kiểu).
      const logText = readdirSync(logDir).map((f) => readFileSync(join(logDir, f), "utf8")).join("\n");
      expect(logText).toContain("uncaughtException");
      expect(logText).toContain("unhandledRejection");
      expect(logText).not.toContain(key);
      expect(logText).not.toContain("nguoi-dung");
      expect(logText.split("\n").filter(Boolean).length).toBeLessThan(faults + 5);
    }, 120_000);
  }
});
