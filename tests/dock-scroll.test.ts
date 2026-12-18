import { describe, expect, it } from "vitest";
import {
  DRAG_THRESHOLD, INERTIA_MAX_V, VELOCITY_WINDOW, VelocityTracker, clamp, easeOutCubic, exceedsDragThreshold, fadeState,
  inertiaStep, maxScroll, revealTarget, smoothStep, wheelToPixels,
} from "../src/renderer/dock-scroll";

describe("dock-scroll: wheel", () => {
  it("bánh xe dọc đổi thành cuộn ngang theo pixel", () => {
    expect(wheelToPixels({ deltaX: 0, deltaY: 100, deltaMode: 0 }, 400)).toBe(100);
    expect(wheelToPixels({ deltaX: 0, deltaY: -53, deltaMode: 0 }, 400)).toBe(-53);
  });
  it("touchpad ngang dùng deltaX khi trội hơn", () => {
    expect(wheelToPixels({ deltaX: 40, deltaY: 6, deltaMode: 0 }, 400)).toBe(40);
  });
  it("deltaMode dòng và trang", () => {
    expect(wheelToPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 400)).toBe(48);
    expect(wheelToPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 300)).toBe(300);
  });
  it("không chuyển động hoặc NaN cho 0", () => {
    expect(wheelToPixels({ deltaX: 0, deltaY: 0, deltaMode: 0 }, 400)).toBe(0);
    expect(wheelToPixels({ deltaX: NaN, deltaY: 0, deltaMode: 0 }, 400)).toBe(0);
  });
});

describe("dock-scroll: ngưỡng kéo", () => {
  it("dưới ngưỡng là nhấp, từ ngưỡng trở lên là kéo (cả hai trục)", () => {
    expect(exceedsDragThreshold(0, 0)).toBe(false);
    expect(exceedsDragThreshold(DRAG_THRESHOLD - 1, 0)).toBe(false);
    expect(exceedsDragThreshold(DRAG_THRESHOLD, 0)).toBe(true);
    expect(exceedsDragThreshold(-DRAG_THRESHOLD, 0)).toBe(true);
    expect(exceedsDragThreshold(3, 4)).toBe(true);
    expect(exceedsDragThreshold(3, 3)).toBe(false);
  });
});

describe("dock-scroll: vận tốc và quán tính", () => {
  it("vận tốc đo trên cửa sổ ngắn", () => {
    const v = new VelocityTracker();
    v.add(0, 0); v.add(50, 100); v.add(100, 200);
    expect(v.velocity(100)).toBeCloseTo(2, 5);
  });
  it("dừng tay rồi thả: vận tốc 0", () => {
    const v = new VelocityTracker();
    v.add(0, 0); v.add(50, 100);
    expect(v.velocity(50 + VELOCITY_WINDOW + 1)).toBe(0);
  });
  it("kẹp vận tốc tối đa và reset", () => {
    const v = new VelocityTracker();
    v.add(0, 0); v.add(1, 1000);
    expect(v.velocity(1)).toBe(INERTIA_MAX_V);
    v.reset();
    expect(v.velocity(1)).toBe(0);
  });
  it("quán tính giảm dần, không phụ thuộc cách chia khung hình", () => {
    const one = inertiaStep(0, 2, 160);
    let p = 0, vel = 2;
    for (let i = 0; i < 10; i++) ({ pos: p, v: vel } = inertiaStep(p, vel, 16));
    expect(p).toBeCloseTo(one.pos, 6);
    expect(vel).toBeCloseTo(one.v, 6);
    expect(vel).toBeLessThan(2);
    expect(vel).toBeGreaterThan(0);
  });
  it("làm mượt tiến về đích, chốt khi gần, độc lập tần số", () => {
    const a = smoothStep(0, 100, 160);
    let p = 0;
    for (let i = 0; i < 10; i++) p = smoothStep(p, 100, 16);
    expect(p).toBeCloseTo(a, 6);
    expect(smoothStep(99.9, 100, 16)).toBe(100);
  });
});

describe("dock-scroll: mờ mép", () => {
  it("không tràn thì không mờ", () => {
    expect(fadeState(0, 300, 300)).toEqual({ left: false, right: false });
    expect(fadeState(0, 300, 300.6)).toEqual({ left: false, right: false });
  });
  it("đầu, giữa, cuối", () => {
    expect(fadeState(0, 300, 600)).toEqual({ left: false, right: true });
    expect(fadeState(120, 300, 600)).toEqual({ left: true, right: true });
    expect(fadeState(300, 300, 600)).toEqual({ left: true, right: false });
    expect(fadeState(299.5, 300, 600)).toEqual({ left: true, right: false });
  });
});

describe("dock-scroll: đưa nút vào vùng nhìn", () => {
  it("đã nằm trong vùng thì giữ nguyên", () => {
    expect(revealTarget(100, 300, 800, 150, 38)).toBe(100);
  });
  it("nút bị che bên phải/trái thì cuộn vừa đủ kèm đệm", () => {
    expect(revealTarget(0, 300, 800, 400, 38, 14)).toBe(400 + 38 + 14 - 300);
    expect(revealTarget(300, 300, 800, 200, 38, 14)).toBe(186);
  });
  it("kẹp trong [0, max]", () => {
    expect(revealTarget(0, 300, 800, 0, 38)).toBe(0);
    expect(revealTarget(0, 300, 800, 790, 38)).toBe(500);
    expect(maxScroll(200, 300)).toBe(0);
  });
  it("tiện ích", () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5);
  });
});
