// createHelperSupervisor: giám sát helper chung (M11 / 15.4). Đồng hồ giả, helper giả.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHelperSupervisor, type SupervisedHooks } from "../../../src/core/recovery-supervisor";
import type { RecoveryInfo } from "../../../src/core/recovery-backoff";
import { forAll, g } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 1108);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(5_000_000); });
afterEach(() => { vi.useRealTimers(); });

function rig(over: { throwOnStart?: number } = {}) {
  const runs: Array<{ hooks: SupervisedHooks; stopped: boolean }> = [];
  const states: RecoveryInfo[] = [];
  let calls = 0;
  const sup = createHelperSupervisor({
    start: (hooks) => { calls++; if (over.throwOnStart && calls <= over.throwOnStart) throw new Error("spawn lỗi"); const r = { hooks, stopped: false }; runs.push(r); return { stop: () => { r.stopped = true; } }; },
    backoff: { delaysMs: [100, 300, 900] },
    onState: (i) => states.push(i),
  });
  return { sup, runs, states };
}

describe("createHelperSupervisor", () => {
  it("chết → recovering → chạy lại đúng độ trễ; ready → running; thông báo trạng thái đủ bước", () => {
    const { sup, runs, states } = rig();
    sup.start();
    expect(sup.info().phase).toBe("starting");
    runs[0]!.hooks.ready();
    expect(sup.info().phase).toBe("running");
    runs[0]!.hooks.died("mã 1");
    expect(sup.info()).toMatchObject({ phase: "recovering", attempt: 1, retryInMs: 100, lastReason: "mã 1" });
    expect(runs[0]!.stopped).toBe(true);
    vi.advanceTimersByTime(99); expect(runs.length).toBe(1);
    vi.advanceTimersByTime(1); expect(runs.length).toBe(2);
    expect(states.map((s) => s.phase)).toEqual(["starting", "running", "recovering", "starting"]);
  });
  it("died gọi hai lần trong một lượt chỉ tính một; callback của lượt cũ bị bỏ qua", () => {
    const { sup, runs } = rig();
    sup.start();
    runs[0]!.hooks.died(); runs[0]!.hooks.died(); runs[0]!.hooks.ready();
    expect(sup.info()).toMatchObject({ phase: "recovering", attempt: 1 });
    vi.advanceTimersByTime(100);
    runs[0]!.hooks.ready(); runs[0]!.hooks.died("muộn"); // lượt 1 đã cũ
    expect(sup.info()).toMatchObject({ phase: "starting", attempt: 1 });
  });
  it("bỏ cuộc sau 3 lần chạy lại: failed, không hẹn thêm; retry() chạy lại từ đầu; stop() hủy hẹn", () => {
    const { sup, runs } = rig();
    sup.start();
    runs[0]!.hooks.died();
    for (const w of [100, 300, 900]) { vi.advanceTimersByTime(w); runs.at(-1)!.hooks.died(); }
    expect(runs.length).toBe(4);
    expect(sup.info().phase).toBe("failed");
    vi.advanceTimersByTime(600_000); expect(runs.length).toBe(4);
    sup.retry();
    expect(runs.length).toBe(5); expect(sup.info()).toMatchObject({ phase: "starting", attempt: 0 });
    runs[4]!.hooks.died();
    sup.stop();
    vi.advanceTimersByTime(60_000); expect(runs.length).toBe(5);
    expect(sup.info().phase).toBe("idle");
  });
  it("start() ném lỗi: được xử lý như chết (recovering → thử lại → bỏ cuộc)", () => {
    const { sup, runs } = rig({ throwOnStart: 2 });
    sup.start();
    expect(sup.info()).toMatchObject({ phase: "recovering", attempt: 1 });
    vi.advanceTimersByTime(100); expect(sup.info()).toMatchObject({ phase: "recovering", attempt: 2 });
    vi.advanceTimersByTime(300); expect(runs.length).toBe(1); expect(sup.info().phase).toBe("starting");
  });
  it("start() gọi lại khi đang chạy: không sinh thêm", () => {
    const { sup, runs } = rig();
    sup.start(); sup.start(); sup.start();
    expect(runs.length).toBe(1);
  });
  it("[thuộc tính] chuỗi sự kiện ngẫu nhiên: không ném; tối đa MỘT lượt đang chạy (chưa stopped) tại mọi thời điểm", async () => {
    type Ev = "ready" | "died" | "adv" | "adv-long" | "stop" | "start" | "retry";
    await forAll(g.array(g.oneOf<Ev>("ready", "died", "died", "adv", "adv-long", "stop", "start", "retry"), 0, 60), (evs) => {
      const { sup, runs } = rig();
      sup.start();
      for (const e of evs) {
        const r = runs.at(-1);
        if (e === "ready") r?.hooks.ready(); else if (e === "died") r?.hooks.died("x");
        else if (e === "adv") vi.advanceTimersByTime(250); else if (e === "adv-long") vi.advanceTimersByTime(70_000);
        else if (e === "stop") sup.stop(); else if (e === "start") sup.start(); else sup.retry();
        if (runs.filter((x) => !x.stopped).length > 1) throw new Error("hai lượt cùng sống");
      }
      sup.stop();
      return runs.every((x) => x.stopped);
    }, { seed: SEED, runs: 200, name: "supervisor một lượt" });
  });
});
