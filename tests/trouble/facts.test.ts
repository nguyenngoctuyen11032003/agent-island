import { describe, expect, it, vi } from "vitest";
import { buildDisplayFacts, buildHotkeyFacts, displayContaining, hookAgentFacts, hotkeyList, sampleOnce } from "../../src/core/trouble-facts";

const DISPLAYS = [
  { id: 1, label: "Chính", primary: true, scaleFactor: 1.5, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, internal: true },
  { id: 2, label: "", primary: false, scaleFactor: 1, bounds: { x: 1920, y: -200, width: 2560, height: 1440 } },
];

describe("hotkeyList", () => {
  const settings = {
    hotkey: "CommandOrControl+Alt+K", assistantHotkey: "CommandOrControl+Alt+G", voiceHotkey: "CommandOrControl+Alt+W", liveHotkey: "", launcherHotkey: "CommandOrControl+Alt+Space",
    features: { lnc: { enabled: true }, profiles: { hotkey: "CommandOrControl+Alt+P" }, notes: { quickHotkey: "CommandOrControl+Alt+N" }, ui: { focusHotkey: "CommandOrControl+Alt+I" } },
  };
  it("đọc đủ các phím toàn cục từ cài đặt, đánh dấu active theo module", () => {
    const l = hotkeyList(settings, () => true);
    expect(l.map((x) => x.key)).toEqual(["hotkey", "assistantHotkey", "voiceHotkey", "liveHotkey", "launcherHotkey", "profileHotkey", "noteHotkey", "focusHotkey"]);
    expect(l.every((x) => x.active)).toBe(true);
    expect(l.find((x) => x.key === "focusHotkey")?.accelerator).toBe("CommandOrControl+Alt+I");
  });
  it("module tắt → phím của nó không active; launcher theo cờ enabled; phím focus chỉ trên Windows", () => {
    const l = hotkeyList({ ...settings, features: { ...settings.features, lnc: { enabled: false } } }, (id) => id !== "assistant" && id !== "profile");
    const by = Object.fromEntries(l.map((x) => [x.key, x.active]));
    expect(by).toMatchObject({ hotkey: true, assistantHotkey: false, voiceHotkey: false, liveHotkey: false, launcherHotkey: false, profileHotkey: false, noteHotkey: true });
    expect(hotkeyList(settings, () => true, "darwin").some((x) => x.key === "focusHotkey")).toBe(false);
  });
  it("cài đặt thiếu/sai kiểu không làm sập", () => {
    expect(() => hotkeyList({ hotkey: 5, features: "x" } as never, () => true)).not.toThrow();
    expect(hotkeyList({} as never, () => true)[0]).toEqual({ key: "hotkey", accelerator: "", active: true });
  });
});

describe("buildHotkeyFacts", () => {
  it("hỏi isRegistered chỉ cho phím active + hợp lệ + không trống", () => {
    const asked: string[] = [];
    const f = buildHotkeyFacts([
      { key: "hotkey", accelerator: "CommandOrControl+Alt+K", active: true },
      { key: "assistantHotkey", accelerator: "CommandOrControl+Alt+G", active: false },
      { key: "liveHotkey", accelerator: "", active: true },
      { key: "voiceHotkey", accelerator: "KHONG-HOP-LE", active: true },
    ], ["CommandOrControl+Alt+G"], (a) => { asked.push(a); return a.endsWith("K"); }, true);
    expect(asked).toEqual(["CommandOrControl+Alt+K"]);
    expect(f.items.map((i) => [i.key, i.valid, i.registered])).toEqual([["hotkey", true, true], ["assistantHotkey", true, null], ["liveHotkey", true, null], ["voiceHotkey", false, null]]);
    expect(f.failed).toEqual(["CommandOrControl+Alt+G"]);
    expect(f.doubleCtrl).toBe(true);
  });
});

describe("màn hình", () => {
  it("displayContaining: theo TÂM cửa sổ, hỗ trợ tọa độ âm, null khi ở ngoài", () => {
    expect(displayContaining({ x: 700, y: 0, width: 520, height: 300 }, DISPLAYS)).toBe(1);
    expect(displayContaining({ x: 2400, y: -150, width: 520, height: 300 }, DISPLAYS)).toBe(2);
    expect(displayContaining({ x: 5000, y: 0, width: 520, height: 300 }, DISPLAYS)).toBeNull();
    // đúng biên phải của màn 1: tâm = 1920 thuộc màn 2 (nửa mở)
    expect(displayContaining({ x: 1920 - 260, y: 10, width: 520, height: 300 }, DISPLAYS)).toBe(2);
  });
  it("buildDisplayFacts: nhãn rỗng → #id, cửa sổ không còn → islandDisplayId null", () => {
    const f = buildDisplayFacts({ island: { alive: true, visible: true, bounds: { x: 700, y: 0, width: 520, height: 300 } }, displays: DISPLAYS, choice: "primary", placed: { displayId: 1, fellBack: false } });
    expect(f.displays.map((d) => d.label)).toEqual(["Chính", "#2"]);
    expect(f).toMatchObject({ islandDisplayId: 1, placedId: 1, fellBack: false, choice: "primary" });
    const gone = buildDisplayFacts({ island: { alive: false, visible: false }, displays: DISPLAYS, choice: 2 });
    expect(gone.islandDisplayId).toBeNull();
    expect(gone).not.toHaveProperty("placedId");
  });
});

describe("hookAgentFacts", () => {
  it("map trạng thái adapter, bỏ dòng lạ, cắt chuỗi dài", () => {
    const out = hookAgentFacts([
      { id: "claude", name: "Claude Code", found: true, caps: { install: true }, hooksInstalled: true, hookState: { outdated: true } },
      { id: "codex", caps: { install: false }, hooksInstalled: false, error: "x".repeat(500) },
      { name: "không id" }, 5, null,
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]).toEqual({ id: "claude", name: "Claude Code", found: true, canInstall: true, installed: true, outdated: true });
    expect(out[1]).toMatchObject({ id: "codex", name: "codex", found: null, canInstall: false, installed: false, outdated: false });
    expect(out[1]!.error).toHaveLength(160);
    expect(hookAgentFacts("x")).toEqual([]);
  });
});

describe("sampleOnce", () => {
  const mk = (lines: string[], opt: { exit?: boolean; throws?: boolean } = {}) => {
    const stops = { n: 0 };
    let fire: (() => void) | undefined;
    let cancelled = 0;
    const deps = {
      start: (onLine: (l: string) => void, onExit: (e: Error) => void) => {
        if (opt.throws) throw new Error("spawn");
        queueMicrotask(() => { if (opt.exit) onExit(new Error("died")); else for (const l of lines) onLine(l); });
        return () => { stops.n++; };
      },
      parse: (l: string) => (l.startsWith("ok:") ? l.slice(3) : undefined),
      after: (_ms: number, fn: () => void) => { fire = fn; return () => { cancelled++; }; },
      timeoutMs: 1000,
    };
    return { deps, stops, fire: () => fire?.(), cancelled: () => cancelled };
  };
  it("trả mẫu hợp lệ đầu tiên, bỏ dòng hỏng, dừng probe đúng một lần và hủy hẹn giờ", async () => {
    const m = mk(["rác", "ok:A", "ok:B"]);
    await expect(sampleOnce(m.deps)).resolves.toBe("A");
    expect(m.stops.n).toBe(1);
    expect(m.cancelled()).toBe(1);
  });
  it("quá hạn → null và vẫn dừng probe", async () => {
    const m = mk([]);
    const p = sampleOnce(m.deps);
    m.fire();
    await expect(p).resolves.toBeNull();
    expect(m.stops.n).toBe(1);
  });
  it("probe chết → null; start ném lỗi → null (không treo)", async () => {
    const dead = mk([], { exit: true });
    await expect(sampleOnce(dead.deps)).resolves.toBeNull();
    const boom = mk([], { throws: true });
    await expect(sampleOnce(boom.deps)).resolves.toBeNull();
  });
  it("mẫu đến đồng bộ trước khi start() trả hàm dừng vẫn dừng được", async () => {
    const stop = vi.fn();
    const deps = { start: (onLine: (l: string) => void) => { onLine("ok:X"); return stop; }, parse: (l: string) => (l.startsWith("ok:") ? l.slice(3) : undefined), after: () => () => {}, timeoutMs: 5 };
    await expect(sampleOnce(deps)).resolves.toBe("X");
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
