import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const state = vi.hoisted(() => ({ save: { canceled: false, filePath: "" }, open: { canceled: false, filePaths: [] as string[] }, downloads: "" }));
vi.mock("electron", () => ({
  app: { getPath: () => state.downloads },
  dialog: { showSaveDialog: async () => state.save, showOpenDialog: async () => state.open },
}));

import { CFG_CHANNELS, ONB_CHANNELS } from "../../src/core/m7-types";
import { DEFAULTS } from "../../src/main/settings";
import { loadFeatures } from "../../src/main/settings-fragments";
import { register as registerCfg } from "../../src/main/features/cfg";
import { checkNotifAccess, createTrialModule, decideNotifAccess, parseRegDword, register as registerOnb, trialActivity, TRY_MODULE_ID, TRY_TTL_MS } from "../../src/main/features/onb";
import { ModuleHost } from "../../src/main/modules/host";
import { arbitrate } from "../../src/core/arbiter";
import type { Settings } from "../../src/main/settings";
import type { FeatureContext } from "../../src/main/ipc-registry";

function ctxOf(settings: Settings, host: ModuleHost = new ModuleHost(() => settings)) {
  const handlers = new Map<string, (...a: unknown[]) => unknown>();
  const f: FeatureContext = {
    id: "t", settings: () => settings, host,
    handle: (ch, fn) => { handlers.set(ch, (...a) => fn({} as never, ...a)); },
    send: vi.fn(), broadcast: vi.fn(), log: vi.fn(), onSettings: () => () => {},
  };
  return { f, call: (ch: string, ...a: unknown[]) => handlers.get(ch)!(...a), handlers, host };
}
const mk = (over: Partial<Settings> = {}): Settings => ({ ...structuredClone(DEFAULTS), features: loadFeatures(undefined), ...over });

describe("feature cfg", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "ai-cfg-")); state.downloads = dir; state.save = { canceled: false, filePath: "" }; state.open = { canceled: false, filePaths: [] }; return () => rmSync(dir, { recursive: true, force: true }); });

  it("đăng ký đúng CFG_CHANNELS, không kênh thừa", () => {
    const { handlers, f } = ctxOf(mk());
    registerCfg(f);
    expect([...handlers.keys()].sort()).toEqual(CFG_CHANNELS.map((c) => `cfg:${c}`).sort());
  });
  it("sections trả danh sách mục", () => {
    const { f, call } = ctxOf(mk()); registerCfg(f);
    expect((call("cfg:sections") as { id: string }[]).map((s) => s.id)).toContain("calendar");
  });
  it("export ghi tệp ở chỗ người dùng chọn qua hộp thoại, không chứa bí mật", async () => {
    const s = mk();
    (s.features as Record<string, Record<string, unknown>>).calendar!.googleClientSecret = "GOCSPX-bi-mat-1234";
    s.notesDir = "D:\\rieng-tu";
    const { f, call } = ctxOf(s); registerCfg(f);
    state.save.filePath = join(dir, "out.json");
    const r = await call("cfg:export") as { ok: boolean; path: string };
    expect(r.ok).toBe(true);
    const text = readFileSync(r.path, "utf8");
    expect(text).not.toMatch(/GOCSPX|rieng-tu|notesDir|googleClient/);
    expect(JSON.parse(text).version).toBe(1);
  });
  it("export bị hủy thì không ghi gì; renderer không thể truyền đường dẫn", async () => {
    const { f, call } = ctxOf(mk()); registerCfg(f);
    state.save = { canceled: true, filePath: "" };
    expect(await call("cfg:export", { path: join(dir, "x.json") })).toMatchObject({ ok: false, canceled: true });
    state.save = { canceled: false, filePath: join(dir, "chon.json") };
    const r = await call("cfg:export", { path: join(dir, "renderer-chon.json"), filePath: "C:\\evil" }) as { path: string };
    expect(r.path).toBe(join(dir, "chon.json"));
  });
  it("import từ văn bản dán: trả bản vá, không tự ghi; khóa nguy hiểm bị bỏ", async () => {
    const { f, call } = ctxOf(mk()); registerCfg(f);
    const text = JSON.stringify({ version: 1, data: { sound: false, approveFromIsland: true, features: { calendar: { googleClientSecret: "x", remindMin: 11 } } } });
    const r = await call("cfg:import", { text }) as { ok: boolean; patch: Record<string, unknown>; skipped: { key: string }[] };
    expect(r.ok).toBe(true);
    expect(r.patch).toEqual({ sound: false, features: { calendar: { remindMin: 11 } } });
    expect(r.skipped.map((x) => x.key)).toEqual(expect.arrayContaining(["approveFromIsland", "features.calendar.googleClientSecret"]));
  });
  it("import từ tệp chọn bằng hộp thoại (main chọn), tệp quá lớn bị từ chối, bỏ chọn thì canceled", async () => {
    const { f, call } = ctxOf(mk()); registerCfg(f);
    const p = join(dir, "in.json"); writeFileSync(p, JSON.stringify({ version: 1, data: { glassBlur: 7 } }));
    state.open = { canceled: false, filePaths: [p] };
    expect(await call("cfg:import")).toMatchObject({ ok: true, patch: { glassBlur: 7 } });
    const big = join(dir, "big.json"); writeFileSync(big, "x".repeat(300_000));
    state.open = { canceled: false, filePaths: [big] };
    expect(await call("cfg:import")).toMatchObject({ ok: false, error: "too-large" });
    state.open = { canceled: true, filePaths: [] };
    expect(await call("cfg:import")).toMatchObject({ ok: false, canceled: true });
    // `text` sai kiểu (không phải chuỗi) → rơi về hộp thoại, không đọc đường dẫn nào từ renderer
    state.open = { canceled: false, filePaths: [] };
    expect(await call("cfg:import", { text: 5, path: p })).toMatchObject({ ok: false, canceled: true }) // đường dẫn renderer đưa vào bị lờ đi;
  });
  it("resetSection kiểm id; resetAll cần xác nhận true", () => {
    const s = mk({ sound: false, accent: "#000000" });
    const { f, call } = ctxOf(s); registerCfg(f);
    expect(call("cfg:resetSection", "appearance")).toMatchObject({ ok: true, patch: { accent: DEFAULTS.accent } });
    for (const bad of [undefined, 5, "khong-co", {}, "__proto__"]) expect(call("cfg:resetSection", bad)).toMatchObject({ ok: false, patch: {} });
    for (const bad of [undefined, 1, "true", {}]) expect(call("cfg:resetAll", bad)).toMatchObject({ ok: false, patch: {} });
    expect(call("cfg:resetAll", true)).toMatchObject({ ok: true, patch: { sound: true, accent: DEFAULTS.accent } });
  });
});

describe("feature onb", () => {
  it("đăng ký đúng ONB_CHANNELS và module thử qua host", () => {
    const { handlers, f, host } = ctxOf(mk());
    const reg = vi.spyOn(host, "register");
    registerOnb(f);
    expect([...handlers.keys()].sort()).toEqual(ONB_CHANNELS.map((c) => `onb:${c}`).sort());
    expect(reg).toHaveBeenCalledOnce();
    // Module thử là ngầm: host.status() (trang trạng thái module) phải ẩn nó khỏi người dùng (id "onb-*").
    expect(Object.keys(host.status())).not.toContain(TRY_MODULE_ID);
  });
  it("presets trả 6 preset", () => {
    const { f, call } = ctxOf(mk()); registerOnb(f);
    expect((call("onb:presets") as unknown[]).length).toBe(6);
  });
  it("applyPreset: kiểm tham số chặt; trả bản vá; chỉ ẩn tab khác khi chưa tùy chỉnh dock", () => {
    const { f, call } = ctxOf(mk()); registerOnb(f);
    for (const bad of [undefined, "coder", 5, {}, [], ["khong-co"], [1, null]]) expect(call("onb:applyPreset", bad)).toMatchObject({ ok: false, patch: {} });
    const r = call("onb:applyPreset", ["coder", "coder", "x"]) as { ok: boolean; ids: string[]; patch: { modules: Record<string, boolean>; hiddenTabs: string[]; tabOrder: string[] } };
    expect(r.ok).toBe(true);
    expect(r.ids).toEqual(["coder"]);
    expect(r.patch.modules).toMatchObject({ codex: true });
    expect(r.patch.hiddenTabs).toContain("calendar");
    const custom = ctxOf(mk({ hiddenTabs: ["clip"] })); registerOnb(custom.f);
    const r2 = custom.call("onb:applyPreset", ["coder"]) as { patch: { hiddenTabs?: string[] } };
    expect(r2.patch.hiddenTabs ?? ["clip"]).not.toContain("calendar");
  });
  it("tryNotification/tryMeeting/tryMusic: đẩy đúng MỘT hoạt động thử vào host, có hạn, không ghi nguồn thật", async () => {
    const s = mk();
    const { f, call, host } = ctxOf(s); registerOnb(f);
    for (const [ch, key] of [["onb:tryNotification", "try:notification"], ["onb:tryMeeting", "try:meeting"], ["onb:tryMusic", "try:music"]] as const) {
      const r = await call(ch) as { ok: boolean; expiresAt: number };
      expect(r.ok, ch).toBe(true);
      expect(r.expiresAt).toBeGreaterThan(Date.now());
      expect(r.expiresAt - Date.now()).toBeLessThanOrEqual(TRY_TTL_MS);
      const mine = host.allActivities().filter((a) => a.key === key);
      expect(mine, ch).toHaveLength(1);
      expect(mine[0]).toMatchObject({ moduleId: TRY_MODULE_ID, persistent: false });
      expect(mine[0]!.expiresAt).toBeDefined();
      expect(mine[0]!.summary.text).toMatch(/^Thử/);
    }
    // gọi lại liên tiếp: vẫn một hoạt động mỗi loại
    await call("onb:tryNotification"); await call("onb:tryNotification");
    expect(host.allActivities().filter((a) => a.key === "try:notification")).toHaveLength(1);
    // không đụng module thật
    expect(host.allActivities().every((a) => a.moduleId === TRY_MODULE_ID)).toBe(true);
    await host.stopAll();
  });
  it("nhãn theo ngôn ngữ; hết hạn thì trọng tài loại bỏ", () => {
    const vi_ = trialActivity("notification", "vi", 1000), en = trialActivity("meeting", "en", 1000);
    expect(vi_.summary.text).toMatch(/^Thử/); expect(en.summary.text).toMatch(/^Test/);
    expect(vi_.persistent).toBe(false);
    const live = { ...vi_, moduleId: TRY_MODULE_ID };
    expect(arbitrate({ activities: [live], now: 1000 + 100, dnd: false }).primary?.key).toBe("try:notification");
    expect(arbitrate({ activities: [live], now: 1000 + TRY_TTL_MS + 1, dnd: false }).primary).toBeUndefined();
  });
  it("module thử tự gỡ hoạt động sau TTL và dọn timer khi dừng", () => {
    vi.useFakeTimers();
    try {
      const removed: string[] = []; const emitted: string[] = [];
      const t = createTrialModule();
      expect(t.emit("music", "vi")).toBeUndefined(); // chưa chạy
      void t.mod.start({ emit: (a: { key: string }) => emitted.push(a.key), remove: (k: string) => removed.push(k) } as never);
      expect(t.emit("music", "vi", Date.now())).toBeDefined();
      expect(emitted).toEqual(["try:music"]);
      vi.advanceTimersByTime(TRY_TTL_MS + 300);
      expect(removed).toEqual(["try:music"]);
      t.emit("meeting", "vi"); void t.mod.stop();
      vi.advanceTimersByTime(TRY_TTL_MS * 2);
      expect(removed).toEqual(["try:music"]); // timer đã bị dọn
      expect(t.ready()).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});

describe("checkNotifAccess", () => {
  const out = (name: string, v: number) => `\r\nHKEY_CURRENT_USER\\Software\\X\r\n    ${name}    REG_DWORD    0x${v.toString(16)}\r\n\r\n`;
  it("parseRegDword", () => {
    expect(parseRegDword(out("ToastEnabled", 0), "ToastEnabled")).toBe(0);
    expect(parseRegDword(out("ToastEnabled", 1), "ToastEnabled")).toBe(1);
    expect(parseRegDword(out("Other", 1), "ToastEnabled")).toBeUndefined();
    expect(parseRegDword("ERROR: The system was unable to find the specified registry key or value.", "ToastEnabled")).toBeUndefined();
  });
  it("decideNotifAccess", () => {
    expect(decideNotifAccess([0, 1])).toEqual({ state: "off", reason: "toasts-disabled" });
    expect(decideNotifAccess([undefined, 0])).toEqual({ state: "off", reason: "toasts-disabled" });
    expect(decideNotifAccess([1, undefined])).toEqual({ state: "on" });
    expect(decideNotifAccess([undefined, undefined])).toEqual({ state: "unknown" });
  });
  it("không phải Windows hoặc truy vấn lỗi → unknown; có kết quả → on/off", async () => {
    expect(await checkNotifAccess("linux")).toEqual({ state: "unknown" });
    expect(await checkNotifAccess("win32", async () => { throw new Error("x"); })).toEqual({ state: "unknown" });
    expect(await checkNotifAccess("win32", async () => "")).toEqual({ state: "unknown" });
    expect(await checkNotifAccess("win32", async (_k, v) => out(v, 0))).toMatchObject({ state: "off" });
    expect(await checkNotifAccess("win32", async (_k, v) => out(v, 1))).toEqual({ state: "on" });
  });
  it("kênh onb:checkNotifAccess trả đúng dạng", async () => {
    const { f, call } = ctxOf(mk()); registerOnb(f);
    const r = await call("onb:checkNotifAccess") as { state: string };
    expect(["on", "off", "unknown"]).toContain(r.state);
  });
});
