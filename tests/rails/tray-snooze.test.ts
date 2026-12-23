// Khay hệ thống: nút "Bật lại thông báo" chỉ có khi CHÍNH NGƯỜI DÙNG tạm tắt; module (tập trung, cuộc gọi) giữ Không làm phiền thì nút đó không tắt được gì.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Item = { label?: string; click?: () => void };
const st = vi.hoisted(() => ({ held: false, menus: [] as Item[][], ctx: { settings: { language: "vi", dndUntil: 0 } as { language: string; dndUntil: number }, tray: undefined as unknown, island: null } }));
vi.mock("electron", () => ({ app: { isPackaged: false, quit() {} }, nativeImage: {}, Menu: { buildFromTemplate: (t: Item[]) => { st.menus.push(t); return t; } } }));
vi.mock("../../src/main/settings", () => ({ saveSettings: () => {} }));
vi.mock("../../src/main/integrate", () => ({ safeSend: () => true }));
vi.mock("../../src/main/app/windows", () => ({ openAssistant() {}, openLive() {}, openSettings() {} }));
vi.mock("../../src/main/app/snapshot", () => ({ agentBoard: () => ({}), pushState: () => {} }));
vi.mock("../../src/main/modules/inbox", () => ({ getInbox: () => undefined }));
vi.mock("../../src/main/app/context", () => ({
  ctx: st.ctx, modOn: () => false, store: { all: () => [] },
  manualDnd: () => Date.now() < st.ctx.settings.dndUntil,
  dnd: () => Date.now() < st.ctx.settings.dndUntil || st.held,
}));

import { buildMenu, expireSnooze, refreshTray } from "../../src/main/app/tray";
import { TRAY_TEXT } from "../../src/core/tray-text";

const T = TRAY_TEXT.vi;
const item = (m: Item[], label: string) => m.find((i) => i.label === label);
beforeEach(() => {
  st.held = false; st.menus.length = 0; st.ctx.settings = { language: "vi", dndUntil: 0 };
  st.ctx.tray = { setContextMenu: () => {}, setToolTip: () => {} };
});

describe("khay: tạm tắt / bật lại thông báo", () => {
  it("module giữ Không làm phiền: không hiện nút 'Bật lại' vô tác dụng, vẫn tạm tắt được", () => {
    st.held = true;
    const m = buildMenu() as unknown as Item[];
    expect(item(m, T.resume)).toBeUndefined();
    item(m, T.snooze30)!.click!();
    expect(st.ctx.settings.dndUntil).toBeGreaterThan(Date.now() + 29 * 60_000);
  });
  it("menu dựng lúc đang tạm tắt, bấm sau khi đã hết hạn: vẫn là 'bật lại', không tạm tắt thêm 30 phút", () => {
    st.ctx.settings.dndUntil = Date.now() + 60_000;
    const m = buildMenu() as unknown as Item[];
    st.ctx.settings.dndUntil = Date.now() - 1;
    item(m, T.resume)!.click!();
    expect(st.ctx.settings.dndUntil).toBe(0);
  });
  it("hết hạn tạm tắt trong lúc module còn giữ: mốc cũ vẫn được dọn và menu đổi lại", () => {
    st.ctx.settings.dndUntil = Date.now() + 60_000;
    buildMenu();
    expect(item(st.menus.at(-1)!, T.resume)).toBeTruthy();
    st.held = true; st.ctx.settings.dndUntil = Date.now() - 1;
    expect(expireSnooze()).toBe(true);
    expect(st.ctx.settings.dndUntil).toBe(0);
    refreshTray();
    expect(item(st.menus.at(-1)!, T.resume)).toBeUndefined();
  });
  it("chưa hết hạn hoặc không đặt: không đụng gì", () => {
    expect(expireSnooze()).toBe(false);
    st.ctx.settings.dndUntil = Date.now() + 60_000;
    expect(expireSnooze()).toBe(false);
  });
});
