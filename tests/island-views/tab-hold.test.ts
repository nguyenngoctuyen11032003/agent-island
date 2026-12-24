// Bấm tab dock sang trang thấp hơn: island giữ chiều cao tới khi con trỏ rời đi hoặc đổi tab lần nữa, để dock không tụt khỏi con trỏ.
import { readFileSync } from "node:fs";
import type { ReactElement, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../../src/core/types";
import { Expanded } from "../../src/renderer/Expanded";
import { heldCap, TAB_HOLD_RELEASE_MS, TabHold } from "../../src/renderer/island/tab-hold";
import { HOVER_CLOSE_MS, SOFT_CLOSE_MS } from "../../src/renderer/live-motion";
import { findHost, mount } from "../i18n/ime-harness";

// Khung hook giả không có useSyncExternalStore.
vi.mock("../../src/renderer/holds", async (orig) => ({ ...(await orig<object>()), useHolds: () => [] }));

afterEach(() => { vi.useRealTimers(); });

function setup() {
  vi.useFakeTimers();
  const seen: number[] = [];
  return { seen, hold: new TabHold((h) => seen.push(h)) };
}

describe("TabHold", () => {
  it("giữ tới khi đổi tab lần nữa; trang đã chọn thì không nhả", () => {
    const { seen, hold } = setup();
    hold.start("notes", 560);
    hold.view("notes");
    expect(seen).toEqual([560]);
    hold.view("agents");
    expect(seen).toEqual([560, 0]);
  });
  it("con trỏ rời đủ lâu thì nhả; quay lại kịp thì giữ tiếp", () => {
    const { seen, hold } = setup();
    hold.start("notes", 560);
    hold.pointer(false);
    vi.advanceTimersByTime(TAB_HOLD_RELEASE_MS - 1);
    hold.pointer(true);
    vi.advanceTimersByTime(TAB_HOLD_RELEASE_MS * 3);
    expect(seen).toEqual([560]);
    hold.pointer(false);
    vi.advanceTimersByTime(TAB_HOLD_RELEASE_MS);
    expect(seen).toEqual([560, 0]);
  });
  it("bắt đầu giữ khi con trỏ đã ở ngoài thì vẫn nhả, không kẹt cao", () => {
    const { seen, hold } = setup();
    hold.pointer(false);
    hold.start("notes", 560);
    vi.advanceTimersByTime(TAB_HOLD_RELEASE_MS);
    expect(seen).toEqual([560, 0]);
  });
  it("chưa giữ gì thì không báo", () => {
    const { seen, hold } = setup();
    hold.view("agents"); hold.pointer(false); vi.advanceTimersByTime(5_000); hold.release();
    expect(seen).toEqual([]);
  });
  it("island sắp tự thu thì thu trước khi nhả (không co hai nhịp)", () => {
    expect(TAB_HOLD_RELEASE_MS).toBeGreaterThan(Math.max(HOVER_CLOSE_MS, SOFT_CLOSE_MS));
  });
  it("trần khung nới tới mức đang giữ, không quá trần của cửa sổ; không giữ thì như cũ", () => {
    expect(heldCap(468, 0, 560)).toBe(468);
    expect(heldCap(468, 410, 560)).toBe(468);
    expect(heldCap(468, 560, 560)).toBe(560);
    expect(heldCap(468, 700, 560)).toBe(560);
  });
});

type El = ReactElement<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
const snap = { sessions: [], permissions: [], shelf: [], data: {}, settings: { language: "vi", theme: "classic", modules: {}, hiddenTabs: [], tabOrder: [] } } as unknown as Snapshot;

/** Dựng Expanded thật (khung hook giả) rồi trả các handler của dock. */
function dock(pinned: boolean) {
  const onTabHold = vi.fn(), setView = vi.fn();
  const c = mount(() => Expanded({ snap, pinned, view: "agents", setView, focusSignal: 0, autoListen: 0, onHeight: () => {}, onPin: () => {}, toast: null, setToast: () => {}, tabHeld: 0, onTabHold }) as ReactNode);
  const tree = c.render() as El;
  (tree.props as { ref: { current: unknown } }).ref.current = { offsetHeight: 560, matches: () => false };
  const bar = findHost(tree, (e) => e.props.role === "toolbar")! as El;
  const tab = findHost(bar, (e) => e.props["data-dock-id"] === "system" || e.props["data-dock-id"] === "home") as El | undefined
    ?? findHost(bar, (e) => !!e.props["data-dock-id"] && !["agents", "settings", "pin"].includes(e.props["data-dock-id"])) as El;
  return { onTabHold, setView, bar, tab, id: tab.props["data-dock-id"] as string };
}

describe("Expanded: cú bấm tab ở dock", () => {
  it("bấm chuột khi không ghim cứng: xin giữ đúng chiều cao đang có cho trang sắp hiện", () => {
    const d = dock(false);
    d.bar.props.onPointerDown();
    d.tab.props.onClick();
    expect(d.setView).toHaveBeenCalledWith(d.id);
    expect(d.onTabHold).toHaveBeenCalledWith(d.id, 560);
  });
  it("bấm bằng bàn phím: không giữ", () => {
    const d = dock(false);
    d.bar.props.onPointerDown();
    d.bar.props.onKeyDown({ key: "Enter" });
    d.tab.props.onClick();
    expect(d.setView).toHaveBeenCalled();
    expect(d.onTabHold).not.toHaveBeenCalled();
  });
  it("đang ghim cứng: không giữ", () => {
    const d = dock(true);
    d.bar.props.onPointerDown();
    d.tab.props.onClick();
    expect(d.onTabHold).not.toHaveBeenCalled();
  });
  it("App nối đủ: nhả theo trang, con trỏ, lúc thu gọn; khung được cao bằng mức giữ", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    for (const s of ["tabHold.view(view)", "tabHold.pointer(inside)", 'if (mode !== "expanded") tabHold.release();', "heldCap(MAX_H, tabHeld, tallMax)", "tabHeld={tabHeld} onTabHold={tabHold.start}"]) expect(app).toContain(s);
  });
  it("CSS giữ chiều cao theo biến, nới trần, và popover hồ sơ không làm thấp đi", () => {
    const css = readFileSync("src/renderer/island-compact.css", "utf8");
    expect(css).toMatch(/\.expanded\[data-tab-hold\] \{[^}]*min-height: var\(--tab-hold\);[^}]*max-height: max\(468px, var\(--tab-hold\)\)/);
    expect(css).toMatch(/\.expanded\[data-prof-hold\] \{[^}]*var\(--tab-hold/);
    expect(css.indexOf(".expanded[data-prof-hold] {")).toBeGreaterThan(css.indexOf(".expanded[data-tab-hold] {")); // cùng độ ưu tiên: luật sau thắng
  });
});
