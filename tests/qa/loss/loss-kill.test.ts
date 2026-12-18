// Gạch 1 của Prompt 15.2: 10.000 sự kiện nhiều nguồn, TRỘN thứ tự / TRÙNG / TRỄ, tiến trình bị KILL giữa chừng nhiều lần rồi
// khởi động lại bằng tiến trình con thật (SQLite đĩa tạm). Mỗi sự kiện phải có mặt ĐÚNG MỘT LẦN trong hộp thư.
// Khác tests/inbox/store-process.test.ts (3.000 sự kiện, kill rồi phát lại TOÀN BỘ ở cha): ở đây chính tiến trình con
// tiếp tục đọc nguồn theo con trỏ lưu cùng giao dịch (đúng cách nguồn thật khôi phục), kill lặp nhiều vòng trên CÙNG thư mục.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { InboxStore } from "../../../src/main/inbox/store";
import { createInboxService } from "../../../src/main/inbox/service";
import { DEFAULT_INBOX_SETTINGS } from "../../../src/core/inbox-ipc";
import { fakeWrapper, storeSignature, utcDay } from "../../inbox/store-helpers";
import { makeRng } from "../_pbt";
import { NOW, genStream, idOf } from "./stream";

const req = createRequire(import.meta.url);
const work = mkdtempSync(join(tmpdir(), "agent-island-qa-loss-"));
const bundle = join(work, "loss-child.cjs");
const SEED = Number(process.env.QA_SEED ?? 20261218);
const N = Number(process.env.QA_LOSS_EVENTS ?? 10_000);
const KILLS = Number(process.env.QA_LOSS_KILLS ?? 10);
const HAN_TEST = process.env.CI ? 900_000 : 600_000;

beforeAll(() => {
  const { buildSync } = req("esbuild") as typeof import("esbuild");
  buildSync({ entryPoints: [join(__dirname, "loss-child.ts")], bundle: true, platform: "node", format: "cjs", target: "node22", outfile: bundle, external: ["node:*"], logLevel: "silent" });
});
afterAll(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* Windows: tệp còn bị giữ */ } });

interface RunResult { lines: string[]; killed: boolean; code: number | null; done: boolean }
/** Chạy một tiến trình con; nếu killAfterAcks > 0 thì SIGKILL sau ngần ấy dòng ACK (+ độ trễ ngẫu nhiên ngắn để trúng giữa lô/giữa quyết định). */
function runChild(dir: string, seed: number, n: number, run: number, killAfterAcks: number, killDelayMs: number): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [bundle, dir, String(seed), String(n), String(run)], { stdio: ["ignore", "pipe", "pipe"] });
    const lines: string[] = [];
    let buf = "", acks = 0, killed = false;
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d: string) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        lines.push(l);
        if (l.startsWith("ACK ") && killAfterAcks > 0 && ++acks === killAfterAcks && !killed) {
          killed = true;
          setTimeout(() => { try { p.kill("SIGKILL"); } catch { /* đã thoát */ } }, killDelayMs);
        }
      }
    });
    p.stderr.resume();
    p.on("error", reject);
    p.on("close", (code) => resolve({ lines, killed, code, done: lines.includes("DONE") }));
  });
}

describe("mất tin = 0 — gạch 1: 10.000 sự kiện trộn/trùng/trễ + kill giữa chừng (tiến trình con thật)", () => {
  it(`${N} sự kiện, ${KILLS} lần SIGKILL, khởi động lại theo con trỏ: mỗi sự kiện đúng một lần; reconcile; bất biến`, async () => {
    const t0 = performance.now();
    const dir = join(work, "kill");
    const stream = genStream(SEED, N);
    const rng = makeRng(SEED ^ 0x9e3779b9);

    // ---- vòng kill / khởi động lại trên CÙNG thư mục dữ liệu
    let kills = 0, runs = 0, ackedBatches = 0, ackedEvents = 0, killedMidDecisions = 0;
    const ackedUpTo = { max: -1 };
    const outcomes = { stored: 0, merged: 0, replayed: 0, rejected: 0 };
    let finished = false;
    while (!finished && runs < 80) {
      const wantKill = kills < KILLS;
      const r = await runChild(dir, SEED, N, runs, wantKill ? rng.int(2, 12) : 0, rng.int(0, 25));
      runs++;
      expect(r.lines[0], `vòng ${runs}`).toBe("MODE disk -");
      for (const l of r.lines) {
        const m = /^ACK (\d+) (\d+) (\d+) (\d+) (\d+) (\d+)$/.exec(l);
        if (!m) continue;
        ackedBatches++; ackedEvents += Number(m[2]) - Number(m[1]) + 1;
        ackedUpTo.max = Math.max(ackedUpTo.max, Number(m[2]));
        outcomes.stored += Number(m[3]); outcomes.merged += Number(m[4]); outcomes.replayed += Number(m[5]); outcomes.rejected += Number(m[6]);
      }
      if (r.done) { finished = true; break; }
      if (r.killed) { kills++; if (r.lines[r.lines.length - 1]?.startsWith("ACK ")) killedMidDecisions++; }
      else expect(r.code, `vòng ${runs} thoát bất thường: ${r.lines.slice(-3).join(" | ")}`).toBe(0);
    }
    expect(finished, "tiến trình con phải chạy xong sau các lần kill").toBe(true);
    expect(kills, "phải kill đủ số lần đã định").toBe(KILLS);

    // ---- kiểm tra trên kho đã qua kill
    const s = await InboxStore.open({ persist: true, dir, keyWrapper: fakeWrapper(), now: () => NOW, dayOf: utcDay, busyTimeoutMs: 600, maxItems: 100_000 });
    expect(s.mode).toBe("disk");
    expect(s.integrityCheck()).toBe("ok");

    // ---- đúng một lần, kiểm ĐỘC LẬP với store
    const recs = s.exportAll({ includeAliases: true });
    const recOfId = new Map<string, number>();
    recs.forEach((rec, i) => { for (const id of [rec.id, ...rec.aliases]) { expect(recOfId.has(id), `id ${id} thuộc hai item`).toBe(false); recOfId.set(id, i); } });
    const recsOfLabel = new Map<string, Set<number>>();
    const labelsOfRec = new Map<number, Set<string>>();
    let validEvents = 0, rejectedEvents = 0;
    for (const e of stream.events) {
      if (e.role === "bad") { rejectedEvents++; expect(recOfId.has(idOf(e.input.sourceId, e.input.externalId!)), "tin hỏng không được thành item").toBe(false); continue; }
      validEvents++;
      const i = recOfId.get(idOf(e.input.sourceId, e.input.externalId!));
      expect(i, `sự kiện ${e.label} (${e.role}) bị MẤT`).toBeDefined();
      (recsOfLabel.get(e.label) ?? recsOfLabel.set(e.label, new Set()).get(e.label)!).add(i!);
      (labelsOfRec.get(i!) ?? labelsOfRec.set(i!, new Set()).get(i!)!).add(e.label);
    }
    for (const [label, set] of recsOfLabel) expect(set.size, `tin ${label} bị nhân thành ${set.size} item`).toBe(1);
    for (const [i, set] of labelsOfRec) expect(set.size, `item ${recs[i]!.id} nuốt ${[...set].join(",")}`).toBe(1);
    expect(recs.length, "số item = số tin logic").toBe(stream.logicals);
    expect(recs.length).toBe(recsOfLabel.size);

    // ---- chữ ký trạng thái = kho tham chiếu RAM nhập luồng đúng một lần (thứ tự gốc, không kill)
    const ref = await InboxStore.open({ persist: false, now: () => NOW, dayOf: utcDay, maxItems: 100_000 });
    for (let i = 0; i < stream.events.length; i += 200) ref.ingestBatch("ref", stream.events.slice(i, i + 200).map((e) => e.input));
    expect(storeSignature(s), "chữ ký kho sau kill = chữ ký kho tham chiếu").toEqual(storeSignature(ref));
    ref.close();

    // reconcile như service.start() (nguồn không có để khỏi phát thêm tin)
    const pendingBefore = s.listPending().length;
    const logs: string[] = [];
    const svc = createInboxService({
      store: s, sources: [], settings: () => DEFAULT_INBOX_SETTINGS, saveSettings: () => DEFAULT_INBOX_SETTINGS, now: () => NOW,
      log: (m) => logs.push(m), context: () => ({ dnd: false, dndOwners: [], locked: false, screenShare: false, fullscreen: false }),
      onChanged: () => {}, remind: () => {}, openLink: () => true, openFix: () => {},
    });
    await svc.start();
    expect(s.listPending(), "sau reconcile không còn item pending").toEqual([]);
    expect(s.verifyInvariants()).toEqual([]);

    // ---- bộ đếm "X vào = X ra": mọi lô đã ack đều được đếm; tin đã commit mà chưa kịp ack ≤ 1 lô/lần kill
    const tot = s.totals();
    expect(tot.received).toBeGreaterThanOrEqual(ackedEvents);
    expect(tot.received).toBeLessThanOrEqual(ackedEvents + kills * 160);
    expect(tot.storedNew).toBe(recs.length);
    expect(tot.rejected).toBeGreaterThanOrEqual(rejectedEvents);
    // mọi tin đến từ nguồn đã ack (≤ ackedUpTo) đã có mặt: chốt bằng con trỏ
    expect(Number(s.cursor("qa-loss"))).toBe(stream.events.length - 1);
    s.close();

    const secs = Math.round((performance.now() - t0) / 100) / 10;
    console.log(
      `[qa-loss/kill] sự kiện=${N} (first=${stream.counts.first} copy=${stream.counts.copy} twin=${stream.counts.twin} dup=${stream.counts.dup} late=${stream.counts.late} bad=${stream.counts.bad}) ` +
      `tin logic=${stream.logicals} item=${recs.length} | vòng chạy=${runs} kill=${kills} (giữa quyết định=${killedMidDecisions}) lô đã ack=${ackedBatches} sự kiện đã ack (gồm phát lại)=${ackedEvents} ` +
      `| ack: stored=${outcomes.stored} merged=${outcomes.merged} replayed=${outcomes.replayed} rejected=${outcomes.rejected} | pending trước reconcile=${pendingBefore} | ${secs}s`,
    );
    expect(validEvents + rejectedEvents).toBe(N);
    expect(pendingBefore).toBeGreaterThan(0); // 1/3 item cố ý để pending ⇒ reconcile thật sự có việc
  }, HAN_TEST);
});
