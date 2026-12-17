import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { createAppScheduling } from "../../src/main/app/schedule";
import { FakeClock } from "../../src/core/scheduler";

function setup(saving = false) {
  const clock = new FakeClock(1_000_000);
  const power = new EventEmitter();
  const listeners = new Set<(on: boolean) => void>();
  let isSaving = saving;
  const calls = { sweep: 0, dnd: 0, codex: 0 };
  const app = createAppScheduling({
    clock, power,
    isPowerSaving: () => isSaving,
    onPowerSaving: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    sweep: () => { calls.sweep++; }, dndExpiry: () => { calls.dnd++; }, codexSweep: () => { calls.codex++; },
    log: () => {},
  });
  return { clock, power, calls, app, setSaving: (on: boolean) => { isSaving = on; for (const l of [...listeners]) l(on); } };
}

describe("lập lịch của app (thay 3 setInterval)", () => {
  it("giữ chu kỳ cũ: quét phiên 20 s, hết hạn DND 30 s, quét Codex 30 s; quét phiên chạy ngay lượt đầu", () => {
    const s = setup(); s.app.start();
    s.clock.advance(1);
    expect(s.calls.sweep).toBe(1);
    s.clock.advance(60_000);
    expect(s.calls.sweep).toBeGreaterThanOrEqual(3);
    expect(s.calls.sweep).toBeLessThanOrEqual(4);
    expect(s.calls.dnd).toBe(2);
    expect(s.calls.codex).toBe(2);
  });

  it("tiết kiệm pin: quét phiên giãn ra ~60 s như cũ, còn DND/Codex giữ 30 s (không đổi hành vi)", () => {
    const s = setup(true); s.app.start();
    s.clock.advance(1);
    const first = s.calls.sweep;
    s.clock.advance(120_000);
    expect(s.calls.sweep - first).toBeGreaterThanOrEqual(2);
    expect(s.calls.sweep - first).toBeLessThanOrEqual(3);
    expect(s.calls.dnd).toBe(4);
    expect(s.calls.codex).toBe(4);
  });

  it("đổi chế độ tiết kiệm pin khi đang chạy có hiệu lực ngay", () => {
    const s = setup(); s.app.start(); s.clock.advance(1);
    s.setSaving(true);
    expect(s.app.scheduler.getMode()).toBe("eco");
    s.setSaving(false);
    expect(s.app.scheduler.getMode()).toBe("normal");
  });

  it("máy ngủ: không tác vụ nào chạy và không còn bộ hẹn nào treo (0 lần đánh thức)", () => {
    const s = setup(); s.app.start(); s.clock.advance(1);
    const before = { ...s.calls };
    s.power.emit("suspend");
    expect(s.app.scheduler.getMode()).toBe("paused");
    expect(s.clock.pending).toBe(0);
    s.clock.advance(10 * 60_000);
    expect(s.calls).toEqual(before);
  });

  it("máy dậy: chạy bù đúng MỘT lần mỗi tác vụ đã lỡ hạn, rồi trở lại nhịp cũ", () => {
    const s = setup(); s.app.start(); s.clock.advance(1);
    s.power.emit("suspend");
    s.clock.jump(30 * 60_000); // giờ thực đi 30 phút trong lúc ngủ
    const before = { ...s.calls };
    s.power.emit("resume");
    s.clock.advance(10_000);
    expect(s.calls.sweep - before.sweep).toBe(1);
    expect(s.calls.dnd - before.dnd).toBe(1);
    expect(s.calls.codex - before.codex).toBe(1);
    expect(s.app.scheduler.getMode()).toBe("normal");
    s.clock.advance(60_000);
    expect(s.calls.sweep - before.sweep).toBeGreaterThanOrEqual(3);
  });

  it("dậy khi đang ở chế độ tiết kiệm pin thì về eco, không về normal", () => {
    const s = setup(true); s.app.start();
    s.power.emit("suspend"); s.power.emit("resume");
    expect(s.app.scheduler.getMode()).toBe("eco");
  });

  it("đang ngủ mà trạng thái pin đổi thì không tự bật lại (vẫn paused)", () => {
    const s = setup(); s.app.start();
    s.power.emit("suspend");
    s.setSaving(true);
    expect(s.app.scheduler.getMode()).toBe("paused");
    s.power.emit("resume");
    expect(s.app.scheduler.getMode()).toBe("eco");
  });

  it("một tác vụ ném lỗi không làm hỏng tác vụ khác; stop() gỡ hết bộ hẹn và listener", () => {
    const clock = new FakeClock(0), power = new EventEmitter();
    let ok = 0;
    const app = createAppScheduling({ clock, power, isPowerSaving: () => false, onPowerSaving: () => () => {}, sweep: () => { throw new Error("hỏng"); }, dndExpiry: () => { ok++; }, codexSweep: () => {}, log: () => {} });
    app.start(); clock.advance(65_000);
    expect(ok).toBe(2);
    app.stop();
    expect(clock.pending).toBe(0);
    expect(power.listenerCount("suspend")).toBe(0);
    expect(power.listenerCount("resume")).toBe(0);
  });
});
