import { afterEach, describe, expect, it } from "vitest";
import { at, makeRig, T0, type Rig } from "./rig";

/**
 * Bộ lập lịch gộp nhịp (±250 ms) nên một lời nhắc có thể được gọi SỚM vài trăm ms khi có tác vụ khác đánh thức gần giờ hẹn.
 * Nhắc lặp phải vẫn dời sang lần kế và chỉ báo MỘT lần (trước đây `trigger.at <= t` sai → gắn lại đúng mốc cũ → báo hai lần).
 */
let rig: Rig | undefined;
afterEach(() => { rig?.cleanup(); rig = undefined; });

describe("rv3: nhắc lặp bị gọi sớm do gộp nhịp", () => {
  it("nhắc mỗi ngày chỉ báo một lần và dời sang ngày kế", async () => {
    rig = makeRig();
    const due = at(2026, 12, 17, 15, 0);
    const r = rig.svc.add({ text: "uống thuốc", trigger: { kind: "time", at: due }, repeat: "daily" });
    expect(r.ok).toBe(true);
    // Một tác vụ khác của bộ lập lịch thức dậy 100 ms trước giờ hẹn → kéo nhắc vào cùng lượt (cửa sổ gộp 250 ms).
    rig.sched.once("other", () => {}, { at: due - 100 });
    await rig.run(due - T0 + 5000, 50);
    expect(rig.fired.length).toBe(1);
    const p = rig.svc.list().pending[0]!;
    expect(p.trigger.kind === "time" && p.trigger.at).toBe(at(2026, 12, 18, 15, 0));
  });

  it("nhắc lặp đang hoãn cũng chỉ báo một lần khi hết hoãn bị gọi sớm", async () => {
    rig = makeRig();
    const due = at(2026, 12, 18, 9, 0);
    const r = rig.svc.add({ text: "họp", trigger: { kind: "time", at: due }, repeat: "daily" });
    if (!r.ok) throw new Error("add");
    const s = rig.svc.snooze(r.reminder.id, 10)!;
    const until = s.snoozeUntil!;
    rig.sched.once("other", () => {}, { at: until - 100 });
    await rig.run(until - T0 + 5000, 50);
    expect(rig.fired.length).toBe(1);
  });
});
