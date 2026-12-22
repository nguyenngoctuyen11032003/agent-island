import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_HOTKEYS } from "../../src/core/hotkey";
import { createHotkeyRegistry } from "../../src/core/hotkey-registry";

const st = { agents: true, jumped: 0, features: {} as Record<string, unknown> };
vi.mock("electron", () => ({ globalShortcut: { register: () => true, unregister: () => {}, isRegistered: () => true, unregisterAll: () => {} } }));
vi.mock("../../src/main/launcher", () => ({ toggleLauncher: () => {} }));
vi.mock("../../src/main/integrate", () => ({ safeSend: () => true }));
vi.mock("../../src/main/features/input", () => ({ applyFocusHotkey: () => {} }));
vi.mock("../../src/main/features/note", () => ({ applyNoteHotkey: () => {} }));
vi.mock("../../src/main/modules/profile", () => ({ profileApi: { cycle: () => {} } }));
vi.mock("../../src/main/app/windows", () => ({ rendererUrl: () => "", toggleOrbChat: () => {}, toggleTab: () => {} }));
vi.mock("../../src/main/app/session-focus", () => ({ jumpToNextNeeds: async () => { st.jumped++; return null; } }));
vi.mock("../../src/main/app/context", () => ({
  ctx: { get settings() { return { hotkey: DEFAULT_HOTKEYS.hotkey, assistantHotkey: DEFAULT_HOTKEYS.assistantHotkey, liveHotkey: DEFAULT_HOTKEYS.liveHotkey, voiceHotkey: DEFAULT_HOTKEYS.voiceHotkey, launcherHotkey: DEFAULT_HOTKEYS.launcherHotkey, features: st.features, modules: {} }; } },
  launcherIndex: {}, modOn: (id: string) => (id === "agents" ? st.agents : false),
}));

import { hotkeySpecs } from "../../src/main/app/hotkeys";

describe("G2-3 phím tắt toàn cục 'nhảy tới phiên cần tôi'", () => {
  beforeEach(() => { st.agents = true; st.jumped = 0; st.features = {}; });
  it("có trong danh sách phím, bật khi module Agent bật, mặc định không trùng bất kỳ phím mặc định hiện có", () => {
    const specs = hotkeySpecs();
    const spec = specs.find((s) => s.id === "nextNeedsHotkey")!;
    expect(spec).toBeTruthy();
    expect(spec.enabled).toBe(true);
    expect(spec.accelerator).not.toBe("");
    const reg = createHotkeyRegistry({ gs: { register: () => true, unregister: () => {}, isRegistered: () => true }, now: () => 0 });
    reg.sync(specs.filter((s) => s.accelerator));
    const all = reg.status();
    expect(all.filter((x) => x.state === "duplicate" || x.state === "invalid")).toEqual([]);
    expect(all.find((x) => x.id === "nextNeedsHotkey")!.state).toBe("registered");
  });
  it("bấm phím thì chạy jumpToNextNeeds", () => {
    hotkeySpecs().find((s) => s.id === "nextNeedsHotkey")!.run();
    expect(st.jumped).toBe(1);
  });
  it("module Agent tắt → phím tắt tắt (không đăng ký) với lý do module-agents", () => {
    st.agents = false;
    const spec = hotkeySpecs().find((s) => s.id === "nextNeedsHotkey")!;
    expect(spec.enabled).toBe(false);
    expect(spec.accelerator).toBe("");
    expect(spec.offReason).toBe("module-agents");
  });
  it("người dùng đổi phím trong cài đặt thì phím mới được dùng; để trống thì tắt", () => {
    st.features = { agents: { sessions: { nextNeedsHotkey: "CommandOrControl+Alt+Shift+N" } } };
    expect(hotkeySpecs().find((s) => s.id === "nextNeedsHotkey")!.accelerator).toBe("CommandOrControl+Alt+Shift+N");
    st.features = { agents: { sessions: { nextNeedsHotkey: "" } } };
    expect(hotkeySpecs().find((s) => s.id === "nextNeedsHotkey")!.accelerator).toBe("");
  });
});
