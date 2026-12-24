// Dock chỉ có nút trọn: chọn mật độ, số nút hiện, vị trí cuộn theo đầu nút; chặn nhấp đúp; thứ tự mặc định; huy hiệu agent.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Snapshot } from "../src/core/types";
import { DOCK_MORE_W, DOCK_SIDE_PAD, DOCK_SIZES, PRESS_GUARD_MS, createPressGuard, fitDock, snapScroll, wheelSteps } from "../src/renderer/dock-scroll";
import { DEFAULT_DOCK_ORDER, allDockTabs, orderDock } from "../src/renderer/dock-tabs";
import { dockCtx } from "../src/renderer/dock-visibility";

const read = (f: string) => readFileSync(join(__dirname, "..", "src/renderer", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Khung bung 460px: dock trong lòng 430px; huy hiệu hồ sơ 28px + Cài đặt + Ghim.
describe("fitDock", () => {
  const fit = (n: number) => fitDock(430, n, 2, [28]);
  it("ít tab: cỡ thường, không tràn", () => expect(fit(9)).toMatchObject({ compact: false, visible: null, pitch: 0 }));
  it("10 tab + hồ sơ + Cài đặt + Ghim: thu gọn là vừa", () => expect(fit(10)).toMatchObject({ compact: true, visible: null }));
  it("vẫn thiếu chỗ: chỉ hiện số nút trọn, vừa đúng chỗ có cả mũi tên", () => {
    const f = fit(12);
    expect(f.compact).toBe(true);
    expect(f.visible).toBe(9);
    expect(f.width).toBe(9 * f.pitch - DOCK_SIZES.compact.gap + 2 * DOCK_SIDE_PAD);
    const d = DOCK_SIZES.compact, fixed = 2 * d.btn + 28 + 2 * d.gap;
    expect(f.width - 2 * DOCK_SIDE_PAD + fixed + DOCK_MORE_W + 2 * d.group).toBeLessThanOrEqual(430);
  });
  it("chưa có kích thước (đang ẩn, test không layout): không đụng gì", () => expect(fitDock(0, 10, 2, [28])).toMatchObject({ compact: false, visible: null }));
  it("đệm ngang không lớn hơn khe nút (lớn hơn thì lộ mép nút bên cạnh)", () => {
    expect(DOCK_SIDE_PAD).toBeLessThanOrEqual(DOCK_SIZES.compact.gap);
  });
  it("cỡ trong mã khớp CSS", () => {
    const css = read("island-compact.css"), dock = read("styles/dock.css");
    const { normal: n, compact: c } = DOCK_SIZES;
    expect(css).toContain(`.expanded .dock .dock-track, .expanded .dock .dock-fixed { gap: ${n.gap}px; }`);
    expect(css).toMatch(new RegExp(`\\.expanded \\.dock \\.dock-fixed \\.dock-btn \\{ width: ${n.btn}px; height: ${n.btn}px`));
    expect(css).toContain(`.expanded .dock[data-compact] { gap: ${c.group}px; }`);
    expect(css).toContain(`.expanded .dock[data-compact] .dock-track, .expanded .dock[data-compact] .dock-fixed { gap: ${c.gap}px; }`);
    expect(css).toMatch(new RegExp(`\\.expanded \\.dock\\[data-compact\\] \\.dock-fixed \\.dock-btn \\{ width: ${c.btn}px`));
    expect(dock).toContain(`.dock { min-width: 0; gap: ${n.group}px; }`);
    expect(dock).toContain(`padding: 8px ${DOCK_SIDE_PAD}px 16px`);
    expect(dock).toMatch(new RegExp(`\\.dock-more \\{[^}]*width: ${DOCK_MORE_W}px`));
  });
});

describe("cuộn theo đầu nút", () => {
  it("snapScroll làm tròn về bội số bước nút và kẹp trong [0, max]", () => {
    expect(snapScroll(40, 33, 99)).toBe(33);
    expect(snapScroll(60, 33, 99)).toBe(66);
    expect(snapScroll(500, 33, 99)).toBe(99);
    expect(snapScroll(-20, 33, 99)).toBe(0);
    expect(snapScroll(40, 0, 99)).toBe(40);
  });
  it("bánh xe: một nấc đi ít nhất một nút, touchpad cộng dồn, đổi chiều thì bỏ phần dồn", () => {
    expect(wheelSteps(0, 100, 33)).toEqual({ steps: 3, acc: 0 });
    expect(wheelSteps(0, 20, 33)).toEqual({ steps: 1, acc: 0 });
    expect(wheelSteps(0, 6, 33)).toEqual({ steps: 0, acc: 6 });
    expect(wheelSteps(12, 6, 33)).toEqual({ steps: 1, acc: 0 });
    expect(wheelSteps(12, -6, 33)).toEqual({ steps: 0, acc: -6 });
  });
});

describe("chặn nhấp đúp", () => {
  it("cùng nút trong cửa sổ thì bỏ (không gia hạn), nút khác hoặc đủ lâu thì nhận", () => {
    let t = 0;
    const ok = createPressGuard(PRESS_GUARD_MS, () => t);
    expect(ok("notes")).toBe(true);
    t = 120; expect(ok("notes")).toBe(false);
    expect(ok("inbox")).toBe(true);
    t = 300; expect(ok("inbox")).toBe(false);
    t = 120 + PRESS_GUARD_MS; expect(ok("inbox")).toBe(true);
  });
});

describe("thứ tự dock", () => {
  const items = allDockTabs();
  const ids = (saved: string[]) => orderDock(items, saved).map((x) => x.id);
  it("mặc định: agent, hộp thư, trợ lý trước; clip/kệ/lời bài hát cuối", () => {
    expect(ids([])).toEqual([...DEFAULT_DOCK_ORDER]);
  });
  it("thứ tự đã lưu thắng; phần còn lại theo mặc định", () => {
    expect(ids(["notes", "assistant"]).slice(0, 4)).toEqual(["notes", "assistant", "agents", "inbox"]);
  });
  it("mọi tab đều có chỗ trong thứ tự mặc định", () => {
    for (const x of items) expect(DEFAULT_DOCK_ORDER, x.id).toContain(x.id);
  });
});

describe("huy hiệu Agent không đếm phiên chạy nền đã ẩn", () => {
  const s = (id: string, extra: object = {}) => ({ id, state: "working", ...extra });
  const snap = (sessions: object[], permissions: object[] = []) => ({ sessions, permissions, data: {}, settings: { modules: {} }, shelf: [] }) as unknown as Snapshot;
  const bg = { host: { attended: false } };
  it("chỉ đếm phiên thấy được; phiên nền đang xin quyền thì đếm", () => {
    const list = [s("a"), s("b", bg), s("c", bg)];
    expect(dockCtx(snap(list))).toMatchObject({ sessionsVisible: 3, sessionsLive: 1 });
    expect(dockCtx(snap(list, [{ sessionId: "c" }])).sessionsLive).toBe(2);
  });
});
