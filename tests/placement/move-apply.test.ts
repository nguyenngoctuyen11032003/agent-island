// Lưu cài đặt vị trí: Orb chuyển theo màn hình mới; đổi căn lề thì gửi bố cục ngay, không đợi nhịp gộp.
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ moveTo: vi.fn(), send: vi.fn(), ctx: {} as Record<string, unknown> }));
vi.mock("electron", () => ({ app: { getPreferredSystemLanguages: () => [] } }));
vi.mock("../../src/main/settings", () => ({ saveSettings: () => {} }));
vi.mock("../../src/main/settings-fragments", () => ({ fragmentOf: () => ({}) }));
vi.mock("../../src/main/settings-fragments/peeks", () => ({ default: {} }));
vi.mock("../../src/main/window", () => ({ positionWindow: () => {}, pickDisplay: (s: { display: unknown }) => ({ id: s.display }), layoutFor: (_d: unknown, s: { align: string }) => ({ contentAlign: s.align }) }));
vi.mock("../../src/main/placement", () => ({ boundOrb: () => ({ active: true, moveTo: h.moveTo }) }));
vi.mock("../../src/main/integrate", () => ({ alive: () => true }));
vi.mock("../../src/main/autostart", () => ({ canRegisterAutostart: () => false, setUserAutostart: () => {} }));
vi.mock("../../src/main/app/context", () => ({ broker: {}, ctx: h.ctx, log: () => {}, modOn: () => false, mods: { host: {}, powerMod: { refresh: () => {} }, doubleCtrl: { stop: () => {}, start: () => {} } }, settingsListeners: new Set(), store: {} }));
vi.mock("../../src/main/app/hotkeys", () => ({ registerHotkeys: () => {} }));
vi.mock("../../src/main/app/snapshot", () => ({ pushState: () => {}, snapshot: () => "ảnh" }));

import { applySettings } from "../../src/main/app/settings-apply";

const base = { display: 1, align: "center", modules: {}, staleSec: 60 };
const apply = async (over: Record<string, unknown>) => {
  h.moveTo.mockClear(); h.send.mockClear();
  Object.assign(h.ctx, { settings: { ...base }, placement: { refresh: () => {} }, island: { setContentProtection: () => {}, webContents: { send: h.send } } });
  await applySettings({ ...base, ...over } as never);
};

describe("applySettings và vị trí island", () => {
  it("đổi màn hình lúc Orb đang hiện thì Orb chuyển theo", async () => {
    await apply({ display: 2 });
    expect(h.moveTo).toHaveBeenCalledWith(2);
    await apply({});
    expect(h.moveTo).not.toHaveBeenCalled();
  });
  it("đổi căn lề: gửi trạng thái ngay; không đổi thì để pushState lo", async () => {
    await apply({ align: "left" });
    expect(h.send).toHaveBeenCalledWith("state", "ảnh");
    await apply({});
    expect(h.send).not.toHaveBeenCalled();
  });
});
