// Dịch vụ âm thanh: helper chết → giám sát + chạy lại có backoff + trạng thái "đang khôi phục" (có dữ liệu cũ) thay vì trống (M11 / 15.4).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAudioService, type AudioDeps, type AudioStateRecovering } from "../../../src/main/audio/audio";
import { fakeLauncher, listMsg, APP_A } from "../../audio/fake";
import type { AudioState } from "../../../src/core/ent-types";
import { forAll, g } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 1107);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(2_000_000); });
afterEach(() => { vi.useRealTimers(); });

function make(over: Partial<AudioDeps> = {}) {
  const f = fakeLauncher();
  const svc = createAudioService({ launch: f.launch, now: () => Date.now(), platform: "win32", ...over });
  const events: AudioState[] = [];
  svc.onChange((s) => events.push(JSON.parse(JSON.stringify(s)) as AudioState));
  svc.start();
  return { svc, f, events };
}
const rec = (s: AudioState | null) => (s as AudioStateRecovering | null)?.recovering;

describe("trạng thái 'đang khôi phục'", () => {
  it("helper chết: giữ dữ liệu cũ + gắn recovering (lần 1/3, thử lại sau 500 ms) + phát onChange; recovery() cùng thông tin", () => {
    const { svc, f, events } = make();
    f.helpers[0]!.say(listMsg());
    expect(rec(svc.state())).toBeUndefined();
    expect(svc.recovery().phase).toBe("running");
    const n = events.length;
    f.helpers[0]!.die(1, "boom");
    vi.advanceTimersByTime(110); // qua khoảng giãn phát (100 ms)
    const s = svc.state()!;
    expect(s.available).toBe(true);                 // dữ liệu cũ còn (không trống)
    expect(s.apps[0]).toMatchObject({ id: APP_A.id });
    expect(rec(s)).toMatchObject({ phase: "recovering", attempt: 1, maxAttempts: 3 });
    expect(events.length).toBeGreaterThan(n);        // giao diện được báo
    expect(rec(events.at(-1) ?? null)).toBeDefined();
    expect(svc.recovery()).toMatchObject({ phase: "recovering", attempt: 1 });
    expect(svc.recovery().retryInMs).toBeLessThanOrEqual(500 - 110);
    // lệnh khi đang khôi phục bị từ chối nhưng không ném
    expect(svc.setVolume("master", 0.2)).toBe(false);
  });
  it("chạy lại sau 500 ms; có dữ liệu mới thì cờ recovering biến mất", () => {
    const { svc, f } = make();
    f.helpers[0]!.say(listMsg());
    f.helpers[0]!.die(1);
    vi.advanceTimersByTime(500);
    expect(f.helpers.length).toBe(2);
    expect(svc.recovery().phase).toBe("starting");
    expect(rec(svc.state())).toBeDefined();          // chưa có dữ liệu mới: vẫn 'đang khôi phục'
    f.helpers[1]!.say(listMsg({ master: { volume: 0.9, muted: false, peak: 0 } }));
    expect(rec(svc.state())).toBeUndefined();
    expect(svc.state()).toMatchObject({ available: true, master: { volume: 0.9 } });
    expect(svc.recovery().phase).toBe("running");
  });
  it("chưa từng có dữ liệu: available:false, reason 'recovering' (không phải trống không rõ lý do)", () => {
    const { svc, f } = make();
    f.helpers[0]!.die(1);
    expect(svc.state()).toMatchObject({ available: false, reason: "recovering" });
    expect(rec(svc.state())).toMatchObject({ phase: "recovering" });
    vi.advanceTimersByTime(500);
    f.helpers[1]!.say(listMsg());
    expect(svc.state()).toMatchObject({ available: true });
    expect(svc.state()).not.toHaveProperty("reason");
  });
  it("lùi dần 500 → 1500 → 4000 ms đúng bảng rồi bỏ cuộc: helper-failed (dữ liệu rỗng), recovery().phase = failed; start() lại thì chạy từ đầu", () => {
    const { svc, f } = make();
    f.helpers[0]!.say(listMsg());
    const waits: number[] = [];
    f.helpers[0]!.die(1);
    for (const w of [500, 1500, 4000]) {
      waits.push(svc.recovery().retryInMs!);
      vi.advanceTimersByTime(w - 1); expect(f.helpers.length).toBe(waits.length);
      vi.advanceTimersByTime(1); expect(f.helpers.length).toBe(waits.length + 1);
      f.helpers.at(-1)!.die(1);
    }
    expect(waits).toEqual([500, 1500, 4000]);
    expect(svc.state()).toMatchObject({ available: false, reason: "helper-failed", apps: [], devices: [] });
    expect(svc.recovery()).toMatchObject({ phase: "failed" });
    vi.advanceTimersByTime(600_000); expect(f.helpers.length).toBe(4);
    svc.stop(); svc.start();
    expect(svc.recovery().phase).toBe("starting");
    expect(f.helpers.length).toBe(5);
  });
  it("sống >60 s sau khi có dữ liệu thì bộ đếm về 0: lần chết kế lại chờ 500 ms", () => {
    const { svc, f } = make();
    f.helpers[0]!.say(listMsg()); f.helpers[0]!.die(1);
    vi.advanceTimersByTime(500); f.helpers[1]!.say(listMsg()); f.helpers[1]!.die(1);   // lần 2 → 1500
    vi.advanceTimersByTime(1500); f.helpers[2]!.say(listMsg());
    vi.advanceTimersByTime(61_000);
    f.helpers[2]!.die(1);
    expect(svc.recovery()).toMatchObject({ phase: "recovering", attempt: 1, retryInMs: 500 });
  });
  it("tùy biến bảng độ trễ (restartDelaysMs) được tôn trọng", () => {
    const { svc, f } = make({ restartDelaysMs: [10, 20] });
    f.helpers[0]!.die(1);
    expect(svc.recovery().maxAttempts).toBe(2);
    vi.advanceTimersByTime(10); f.helpers[1]!.die(1);
    expect(svc.recovery().retryInMs).toBe(20);
  });
  it("launch ném lỗi: cũng 'đang khôi phục' rồi bỏ cuộc đúng số lần", () => {
    const launch = vi.fn(() => { throw new Error("không có powershell"); });
    const { svc } = make({ launch });
    expect(svc.recovery()).toMatchObject({ phase: "recovering", attempt: 1 });
    expect(svc.state()).toMatchObject({ reason: "recovering" });
    for (const w of [500, 1500, 4000]) vi.advanceTimersByTime(w);
    expect(launch).toHaveBeenCalledTimes(4);
    expect(svc.state()).toMatchObject({ reason: "helper-failed" });
  });
  it("stop() khi đang khôi phục: hủy hẹn, không sinh helper nào nữa, state null", () => {
    const { svc, f } = make();
    f.helpers[0]!.say(listMsg()); f.helpers[0]!.die(1);
    svc.stop();
    vi.advanceTimersByTime(60_000);
    expect(f.helpers.length).toBe(1);
    expect(svc.state()).toBeNull();
    expect(svc.recovery().phase).toBe("idle");
  });
  it("[thuộc tính] chuỗi sự kiện ngẫu nhiên: không ném, số helper sinh ra ≤ 1 + số lần chết, không bao giờ 'sống lại' sau bỏ cuộc nếu không start()", async () => {
    type Ev = "say" | "die" | "adv" | "adv-long" | "stop" | "start";
    await forAll(g.array(g.oneOf<Ev>("say", "say", "die", "die", "adv", "adv-long", "stop", "start"), 0, 60), (evs) => {
      const { svc, f } = make();
      let deaths = 0, starts = 1;
      for (const e of evs) {
        const h = f.helpers.at(-1);
        if (e === "say") h?.say(listMsg());
        else if (e === "die") { if (h) { h.die(1); deaths++; } }
        else if (e === "adv") vi.advanceTimersByTime(400);
        else if (e === "adv-long") vi.advanceTimersByTime(70_000);
        else if (e === "stop") svc.stop();
        else { svc.start(); starts++; }
        const i = svc.recovery();
        if (i.attempt > i.maxAttempts + 1) throw new Error("attempt vượt");
        if (i.phase === "failed" && svc.state()?.reason !== "helper-failed") throw new Error("failed mà state không báo");
      }
      svc.stop();
      return f.helpers.length <= starts + deaths + 1;
    }, { seed: SEED, runs: 150, name: "audio recovery chuỗi sự kiện" });
  });
});
