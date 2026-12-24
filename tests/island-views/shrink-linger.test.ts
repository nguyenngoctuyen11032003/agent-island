// Khung bung co ĐÚNG theo nội dung (không còn giữ chiều cao của trang trước, từng để một khoảng đen dưới nội dung). Con trỏ đứng yên mà bị
// khung bỏ lại (nút dock vừa bấm đã tụt lên) thì island không tự thu: neo vị trí con trỏ lúc đó, và chỉ thôi giữ khi người dùng ĐƯA CHUỘT ĐI
// chỗ khác (không phải về phía khung).
import { readFileSync } from "node:fs";
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Snapshot } from "../../src/core/types";
import { LINGER_SLACK, ShrinkLinger, type Leash } from "../../src/core/shrink-linger";
import { createPointerWatch } from "../../src/main/app/pointer-watch";
import { Expanded } from "../../src/renderer/Expanded";
import { findHost, mount } from "../i18n/ime-harness";

// Khung hook giả không có useSyncExternalStore.
vi.mock("../../src/renderer/holds", async (orig) => ({ ...(await orig<object>()), useHolds: () => [] }));
vi.mock("electron", () => ({ app: { isPackaged: true }, BrowserWindow: class {}, screen: {} }));

const TALL = { left: 100, top: 8, right: 560, bottom: 568 };
const MID = { left: 100, top: 8, right: 560, bottom: 494 };
const SHORT = { left: 100, top: 8, right: 560, bottom: 234 };
/** Con trỏ đang trên dock của khung CAO. */
const ON_DOCK = { x: 330, y: 542 };

function setup() {
  const seen: Array<Leash | null> = [];
  return { seen, linger: new ShrinkLinger((z) => seen.push(z)) };
}
/** Đã bỏ lại con trỏ ở dock sau khi khung co TALL → SHORT. */
function left() {
  const s = setup();
  s.linger.resize(SHORT, ON_DOCK);
  return s;
}

describe("ShrinkLinger: con trỏ đứng yên", () => {
  it("khung co làm con trỏ rơi ra ngoài: vẫn coi là đang trên island, bao lâu cũng được", () => {
    const { seen, linger } = left();
    expect(seen).toEqual([{ ...ON_DOCK, frame: SHORT }]);
    for (let i = 0; i < 100; i++) expect(linger.keeps(ON_DOCK.x, ON_DOCK.y)).toBe(true);
    expect(linger.keeps(ON_DOCK.x + 20, ON_DOCK.y + 20)).toBe(true); // tay run
    expect(seen).toHaveLength(1);
  });
  it("không chờ khi con trỏ không ở trên island; chưa chờ gì thì clear() không báo", () => {
    const { seen, linger } = setup();
    linger.resize(SHORT, null);
    linger.clear();
    expect(seen).toEqual([]);
    expect(linger.keeps(ON_DOCK.x, ON_DOCK.y)).toBe(false);
  });
  it("vào lại khung (đích và phần đang thấy) thì bỏ: ra khỏi khung lần sau là rời hẳn", () => {
    const { seen, linger } = left();
    expect(linger.track(SHORT, 330, 200, true, false)).toBe(false); // trên khung thật: phép xét thường lo
    expect(seen.at(-1)).toBeNull();
    expect(linger.keeps(ON_DOCK.x, ON_DOCK.y)).toBe(false);
  });
});

describe("ShrinkLinger: đổi cỡ giữa lúc đang FLIP (bấm nhanh nhiều tab)", () => {
  it("con trỏ ngoài cỡ đích CŨ nhưng còn trên phần đang thấy: lần đổi cỡ kế tiếp vẫn neo", () => {
    const { linger } = setup();
    // Đích đang là SHORT, dock còn đang trượt ở y=509: người dùng bấm vào dock ĐANG THẤY, khung đổi đích sang MID (đệm 14 → 508).
    linger.resize(MID, { x: 330, y: 509 });
    expect(linger.keeps(330, 509)).toBe(true);
  });
  it("chuột đi ngang dock đang trượt: điểm neo đi theo, FLIP trượt qua rồi vẫn giữ", () => {
    const { linger } = left();
    expect(linger.track(SHORT, 500, 500, true, true)).toBe(false); // còn trên phần đang thấy
    expect(linger.keeps(500, 500)).toBe(true); // phần đang thấy đã trượt qua
  });
  it("vào phần đang thấy (ngoài cỡ đích) khi khung đang co: neo luôn, dù trước đó đã bỏ neo", () => {
    const { linger } = setup();
    expect(linger.track(SHORT, 330, 450, true, true)).toBe(false);
    expect(linger.keeps(330, 450)).toBe(true);
  });
  it("khung đứng yên và chưa neo gì: dải đệm quanh khung không tự sinh ra vùng chờ", () => {
    const { seen, linger } = setup();
    linger.track(SHORT, 330, 244, true, false);
    expect(seen).toEqual([]);
  });
});

describe("ShrinkLinger: biên đáy và co rồi lớn lại", () => {
  const AT = SHORT.bottom + 14; // đúng biên: renderer coi là trong, pointer-watch của main coi là ngoài
  it.each([5, 10, 14])("con trỏ cách đáy khung mới %i px: không bị bỏ vùng chờ", (d) => {
    const { linger } = setup();
    const y = SHORT.bottom + d;
    linger.resize(SHORT, { x: 330, y });
    expect(linger.track(SHORT, 330, y, true, true)).toBe(false); // phép xét thường còn thấy
    expect(linger.keeps(330, y)).toBe(true);
  });
  it("đúng biên y = đáy + 14", () => {
    const { linger } = setup();
    linger.resize(SHORT, { x: 330, y: AT });
    expect(linger.keeps(330, AT)).toBe(true);
  });
  it("co rồi lớn lại tới sát con trỏ (FLIP chưa lớn tới nơi): vẫn giữ tới khi thật sự nằm trong khung đang thấy", () => {
    const { linger } = left();
    const REGROWN = { ...TALL, bottom: 536 }; // con trỏ 542: cách đáy 6 px
    linger.resize(REGROWN, ON_DOCK);
    expect(linger.keeps(ON_DOCK.x, ON_DOCK.y)).toBe(true);
    linger.resize(TALL, ON_DOCK); // khung đích phủ con trỏ nhưng phần đang thấy chưa tới
    expect(linger.track(TALL, ON_DOCK.x, ON_DOCK.y, false, true)).toBe(true);
    expect(linger.track(TALL, ON_DOCK.x, ON_DOCK.y, true, false)).toBe(false); // tới rồi: bỏ
  });
});

describe("ShrinkLinger: chỉ dành cho chuột đứng yên", () => {
  it("đi lên khung (kể cả chéo tới một góc) thì vẫn giữ", () => {
    for (const to of [{ x: 330, y: 234 }, { x: 110, y: 230 }, { x: 550, y: 100 }]) {
      const { linger } = left();
      for (let t = 0.1; t <= 1; t += 0.1) expect(linger.keeps(ON_DOCK.x + (to.x - ON_DOCK.x) * t, ON_DOCK.y + (to.y - ON_DOCK.y) * t)).toBe(true);
    }
  });
  it.each([
    ["đi ngang", 420, 542], ["đi xuống", 330, 542 + LINGER_SLACK + 8], ["đi chéo ra xa", 200, 450], ["sang phải dưới", 500, 520],
  ])("%s quá ngưỡng thì thôi giữ, không quay lại được", (_n, x, y) => {
    const { seen, linger } = left();
    expect(linger.keeps(x, y)).toBe(false);
    expect(seen.at(-1)).toBeNull();
    expect(linger.keeps(ON_DOCK.x, ON_DOCK.y)).toBe(false);
  });
  it("đã tới sát khung rồi lại đi ra xa: thôi giữ", () => {
    const { linger } = left();
    expect(linger.keeps(330, 300)).toBe(true);
    expect(linger.keeps(330, 400)).toBe(false);
  });
  it("khung hẹp lại (rời khung rộng của Trợ lý) cũng được chờ", () => {
    const { linger } = setup();
    linger.resize({ left: 100, top: 8, right: 560, bottom: 468 }, { x: 60, y: 100 });
    expect(linger.keeps(60, 100)).toBe(true);
  });
});

describe("main: pointer-watch dùng điểm neo, hình dạng cửa sổ thì không nới", () => {
  const setupMain = async () => {
    const w = await import("../../src/main/window");
    const shapes: Array<Array<{ height: number }>> = [];
    const win = { isDestroyed: () => false, setShape: (s: never) => shapes.push(s), setIgnoreMouseEvents: () => {}, getBounds: () => ({ x: 1000, y: 0, width: 660, height: 820 }) } as never;
    let cursor = { x: 1000 + ON_DOCK.x, y: ON_DOCK.y }, outs = 0;
    const pw = createPointerWatch({ isAlive: () => true, isVisible: () => true, cursor: () => cursor, bounds: () => w.islandHitBounds(win), held: (p) => w.islandPointerHeld(win, p), sendOut: () => { outs++; }, intervalMs: 100 });
    return { w, win, shapes, pw, outs: () => outs, move: (x: number, y: number) => { cursor = { x: 1000 + x, y }; } };
  };
  it("đứng yên dưới khung mới: không báo rời; đưa chuột đi chỗ khác: báo rời", async () => {
    vi.useFakeTimers();
    try {
      const m = await setupMain();
      m.w.setIslandShape(m.win, SHORT);
      m.w.setIslandLeash({ ...ON_DOCK, frame: SHORT });
      expect(m.shapes.at(-1)![0]!.height).toBe(SHORT.bottom + 16); // vùng chờ không chặn cú bấm
      m.pw.set({ hit: true });
      vi.advanceTimersByTime(2000);
      expect(m.outs()).toBe(0);
      m.move(200, 450);
      vi.advanceTimersByTime(100);
      expect(m.outs()).toBe(1);
      m.move(ON_DOCK.x, ON_DOCK.y); // đã rời là rời
      vi.advanceTimersByTime(100);
      expect(m.outs()).toBe(2);
      m.pw.stop();
      m.w.setIslandShape(m.win, null);
    } finally { vi.useRealTimers(); }
  });
  it("renderer gỡ neo, hoặc bỏ hình dạng, thì main thôi giữ; dữ liệu hỏng bị bỏ qua", async () => {
    const m = await setupMain();
    const p = { x: 1000 + ON_DOCK.x, y: ON_DOCK.y };
    m.w.setIslandShape(m.win, SHORT);
    m.w.setIslandLeash({ ...ON_DOCK, frame: SHORT });
    expect(m.w.islandPointerHeld(m.win, p)).toBe(true);
    m.w.setIslandLeash(null);
    expect(m.w.islandPointerHeld(m.win, p)).toBe(false);
    for (const bad of [undefined, 3, {}, { x: 1, y: NaN, frame: SHORT }, { x: 1, y: 2 }, { x: 1, y: 2, frame: { left: "a" } }]) {
      m.w.setIslandLeash(bad);
      expect(m.w.islandPointerHeld(m.win, p)).toBe(false);
    }
    m.w.setIslandLeash({ ...ON_DOCK, frame: SHORT });
    m.w.setIslandShape(m.win, null);
    m.w.setIslandShape(m.win, SHORT);
    expect(m.w.islandPointerHeld(m.win, p)).toBe(false);
    m.w.setIslandShape(m.win, null);
  });
});

type El = ReactElement<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
const snap = { sessions: [], permissions: [], shelf: [], data: {}, settings: { language: "vi", theme: "classic", modules: {}, hiddenTabs: [], tabOrder: [] } } as unknown as Snapshot;

describe("khung bung không giữ chiều cao của trang trước", () => {
  it("bấm tab ở dock bằng chuột: không gắn chiều cao tối thiểu nào", () => {
    const setView = vi.fn();
    const c = mount(() => Expanded({ snap, pinned: false, view: "agents", setView, focusSignal: 0, autoListen: 0, onHeight: () => {}, onPin: () => {}, toast: null, setToast: () => {} }) as ReactNode);
    const tree = c.render() as El;
    (tree.props as { ref: { current: unknown } }).ref.current = { offsetHeight: 560, matches: () => true };
    const bar = findHost(tree, (e) => e.props.role === "toolbar")! as El;
    const tab = findHost(bar, (e) => !!e.props["data-dock-id"] && !["agents", "settings", "pin"].includes(e.props["data-dock-id"])) as El;
    bar.props.onPointerDown?.();
    tab.props.onClick();
    expect(setView).toHaveBeenCalled();
    const after = c.render() as El;
    expect(after.props.style).toBeUndefined();
    expect(Object.keys(after.props).filter((k) => k.startsWith("data-") && k.includes("hold") && after.props[k] !== undefined)).toEqual([]);
  });
  it("App chỉ neo khi đang ở khung bung: đang co về viên thuốc mà neo thì island tưởng chuột còn trên mình", () => {
    expect(readFileSync("src/renderer/App.tsx", "utf8")).toContain("treeUp.current && linger.track(");
  });
  it("CSS và App không còn đường nào ép khung cao hơn nội dung sau khi đổi trang", () => {
    const css = readFileSync("src/renderer/island-compact.css", "utf8");
    expect(css).not.toContain("--tab-hold");
    expect(css).not.toContain("data-tab-hold");
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    expect(app).not.toMatch(/heldCap|tabHeld|TabHold/);
    expect(app).toContain("h: even(Math.min(MAX_H, Math.max(150, contentH)))");
  });
  it("App nối đủ điểm neo: lúc khung đổi cỡ, di chuột, hẹn mở, chuột rời, báo main", () => {
    const app = readFileSync("src/renderer/App.tsx", "utf8");
    for (const s of ["\"island:leash\"", "linger.resize(", "linger.track(", "linger.keeps(", "linger.clear()", "data-flip", "}, [cmode, size.w, size.h]);"]) expect(app).toContain(s);
    expect(readFileSync("src/main/index.ts", "utf8")).toContain("held: (p) => islandPointerHeld(");
    expect(readFileSync("src/main/app/ipc-core.ts", "utf8")).toContain("h(\"island:leash\"");
  });
});

describe("Chế độ làm việc trong khung bung", () => {
  it("nhật ký dài lấp đúng phần còn trống và cuộn bên trong; hai nút cuối không bị đẩy ra ngoài", () => {
    const css = readFileSync("src/renderer/island-compact.css", "utf8"); // lớp chồng nạp SAU CSS tính năng
    // `.ai > *` là flex: none: không nới riêng cho .wk thì nó giữ nguyên trần riêng (32rem > khung 560) và bị cắt mất phần đáy.
    expect(css).toMatch(/\.scroll > \.assistant-mount > \.ai > \.wk \{[^}]*flex: 0 1 auto;[^}]*min-height: 0;[^}]*max-height: none;/);
    // Luật `.ai > *` phải còn yếu hơn (ít lớp hơn) luật riêng của .wk.
    expect(readFileSync("src/renderer/island.css", "utf8")).toContain(".scroll > .assistant-mount > .ai > * { flex: none; }");
  });
});
