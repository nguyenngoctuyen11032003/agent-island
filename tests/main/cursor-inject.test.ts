// mouseMove/mouseDown do main bơm phải mang toạ độ MÀN HÌNH (globalX/globalY). Thiếu thì sự kiện DOM có screenX = screenY = 0:
// island tự thu (hoặc xuyên chuột) dưới con trỏ đứng yên, và cú nhích chuột sau cú bấm được cứu trên Orb bị tính là kéo.
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const sent: Array<Record<string, unknown>> = [];
  const cursor = { x: 0, y: 0 };
  const bounds = { x: 700, y: 40, width: 600, height: 600 };
  const win = { isDestroyed: () => false, isVisible: () => true, isFocusable: () => false, getContentBounds: () => bounds, webContents: { sendInputEvent: (e: Record<string, unknown>) => { sent.push(e); }, on: () => {} } };
  return { handlers, sent, cursor, bounds, win };
});

vi.mock("electron", () => ({
  app: { quit: () => {} }, shell: {},
  ipcMain: { handle: (name: string, fn: (...a: unknown[]) => unknown) => { h.handlers.set(name, fn); } },
  screen: { getCursorScreenPoint: () => ({ ...h.cursor }) },
}));
vi.mock("../../src/platform", () => ({ prewarmFocus: () => {} }));
vi.mock("../../src/main/window", () => ({ islandShapeOn: () => false, setIslandShape: () => {}, setIslandTall: () => {} }));
vi.mock("../../src/main/integrate", () => ({ alive: (w: unknown) => !!w }));
vi.mock("../../src/main/modules/notes", () => ({ saveNote: () => {}, defaultNotesDir: () => "" }));
vi.mock("../../src/main/app/context", () => ({ broker: {}, ctx: { island: h.win }, modOn: () => false, mods: { host: {} }, store: {} }));
vi.mock("../../src/main/app/snapshot", () => ({ snapshot: () => ({}) }));
vi.mock("../../src/main/app/session-focus", () => ({ focusSession: () => ({}) }));
vi.mock("../../src/main/app/tray", () => ({ buildMenu: () => ({}), snooze: () => {} }));
vi.mock("../../src/main/app/windows", () => ({ keyboard: () => {}, openSettings: () => {} }));

import { registerCoreIpc } from "../../src/main/app/ipc-core";
import { attachClickRescue } from "../../src/main/click-rescue";

const platform = process.platform;
afterEach(() => { h.sent.length = 0; vi.useRealTimers(); Object.defineProperty(process, "platform", { value: platform }); });

describe("sự kiện chuột do main bơm mang toạ độ màn hình", () => {
  it("island:cursor: mouseMove có globalX/globalY đúng chỗ con trỏ", () => {
    registerCoreIpc();
    Object.assign(h.cursor, { x: 1000.4, y: 582 });
    h.handlers.get("island:cursor")!({}, true);
    expect(h.sent).toEqual([{ type: "mouseMove", x: 300, y: 542, globalX: 1000, globalY: 582 }]);
  });

  it("cứu cú bấm bị nuốt: mouseDown/mouseUp cũng có globalX/globalY", () => {
    vi.useFakeTimers();
    Object.defineProperty(process, "platform", { value: "win32" });
    Object.assign(h.cursor, { x: 750, y: 60 });
    const hooks = new Map<number, (w: Buffer, l: Buffer) => void>();
    attachClickRescue({ ...h.win, hookWindowMessage: (m: number, fn: (w: Buffer, l: Buffer) => void) => { hooks.set(m, fn); } } as never);
    const lParam = Buffer.alloc(8);
    lParam.writeUInt32LE(0x201 * 0x10000, 0); // WM_MOUSEACTIVATE do WM_LBUTTONDOWN
    hooks.get(0x21)!(Buffer.alloc(8), lParam);
    hooks.get(0x202)!(Buffer.alloc(8), Buffer.alloc(8)); // người dùng đã nhả
    vi.advanceTimersByTime(100);
    expect(h.sent.map((e) => [e.type, e.x, e.y, e.globalX, e.globalY])).toEqual([["mouseDown", 50, 20, 750, 60], ["mouseUp", 50, 20, 750, 60]]);
  });
});
