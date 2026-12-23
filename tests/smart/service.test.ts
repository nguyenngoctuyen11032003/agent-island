import { describe, expect, it } from "vitest";
import { DEFAULT_SMART_SETTINGS, type SmartSettings } from "../../src/core/smart-settings";
import type { CaptureKeyKind } from "../../src/core/smart-keys";
import type { SmartState } from "../../src/core/smart-types";
import { createSmartService, parseSmartInput, type SmartDeps } from "../../src/main/smart/service";

/** Đồng hồ giả + hẹn giờ tay: kiểm soát hoàn toàn thứ tự, không chập chờn. */
function harness(init: Partial<SmartSettings> = {}) {
  let t = 100_000;
  let settings: SmartSettings = { ...DEFAULT_SMART_SETTINGS, hideOnCapture: true, ...init };
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nid = 1;
  const log = { protect: [] as boolean[], hidden: [] as boolean[], emit: [] as SmartState[], order: [] as string[], listCalls: 0, fgSubs: 0, fgUnsubs: 0, keysStarted: 0, keysStopped: 0 };
  let fgCb: ((f: { exe: string; ignored: boolean } | null) => void) | undefined;
  let keyCb: ((k: CaptureKeyKind) => void) | undefined;
  let profile: { game: boolean; pendingAt: number | null } = { game: false, pendingAt: null };
  let procs: Set<string> | null = new Set();
  let paused = false;
  const d: SmartDeps = {
    now: () => t,
    setTimer: (fn, ms) => { const id = nid++; timers.set(id, { at: t + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
    settings: () => settings,
    watchForeground: (cb) => { log.fgSubs++; fgCb = cb; return () => { log.fgUnsubs++; fgCb = undefined; }; },
    readProfile: () => profile,
    listProcesses: async () => { log.listCalls++; return procs; },
    startKeys: (cb) => { log.keysStarted++; keyCb = cb; return { stop: () => { log.keysStopped++; keyCb = undefined; } }; },
    paused: () => paused,
    applyProtection: (on) => { log.order.push(`protect:${on}`); log.protect.push(on); },
    applyHidden: (h) => { log.order.push(`hidden:${h}`); log.hidden.push(h); },
    emit: (s) => { log.order.push(`emit:${s.mode}/${s.captureProtected}`); log.emit.push(s); },
    log: () => {},
    pollMs: () => 5000,
  };
  const svc = createSmartService(d);
  /** Tiến đồng hồ, chạy mọi hẹn giờ đến hạn theo thứ tự (kể cả hẹn giờ do chính chúng đặt thêm). */
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      const next = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]);
      t = Math.max(t, next[1].at);
      next[1].fn();
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    }
    t = end;
  };
  return {
    svc, log, timers, advance,
    fg: (exe: string, ignored = false) => fgCb?.(exe ? { exe, ignored } : null),
    key: (k: CaptureKeyKind) => keyCb?.(k),
    setProfile: (p: typeof profile) => { profile = p; },
    setProcs: (p: Set<string> | null) => { procs = p; },
    setSettings: (s: Partial<SmartSettings>) => { settings = { ...settings, ...s }; svc.refresh(); },
    setPaused: (p: boolean) => { paused = p; },
    now: () => t,
  };
}

describe("service: tài nguyên khi tắt", () => {
  it("công tắc tổng tắt: không nghe tiền cảnh, không dò tiến trình, không nghe phím, không timer", async () => {
    const h = harness({ enabled: false });
    h.svc.start();
    await h.advance(60_000);
    expect(h.log.fgSubs + h.log.listCalls + h.log.keysStarted).toBe(0);
    expect(h.timers.size).toBe(0);
    h.svc.input({ assistant: "speaking" });
    expect(h.svc.state().mode).toBe("normal"); // tắt → không phản ứng
    expect(h.timers.size).toBe(0);
  });
  it("stop(): dỡ hết (hủy nghe, hủy timer) và tắt bảo vệ", async () => {
    const h = harness();
    h.svc.start();
    h.key("prtsc");
    expect(h.svc.state().captureProtected).toBe(true);
    h.svc.stop();
    expect(h.timers.size).toBe(0);
    expect(h.log.fgUnsubs).toBe(1);
    expect(h.log.keysStopped).toBe(1);
    expect(h.log.protect.at(-1)).toBe(false);
  });
  it("tắt từng quy tắc thì dỡ phần tương ứng; bật lại thì dựng lại, không dựng đôi", async () => {
    const h = harness();
    h.svc.start();
    await h.advance(0);
    expect([h.log.fgSubs, h.log.keysStarted]).toEqual([1, 1]);
    h.svc.refresh(); h.svc.refresh();
    expect([h.log.fgSubs, h.log.keysStarted]).toEqual([1, 1]);
    h.setSettings({ captureKeys: false });
    expect([h.log.keysStopped]).toEqual([1]);
    h.setSettings({ hideOnCapture: false, orbOnGame: false });
    expect(h.log.fgUnsubs).toBe(1); // không còn quy tắc nào cần tiền cảnh (không ghi đè)
    const calls = h.log.listCalls;
    await h.advance(30_000);
    expect(h.log.listCalls).toBe(calls); // đã ngừng dò tiến trình
  });
  it("không có quy tắc nào cần tiền cảnh nhưng có bảng ghi đè → vẫn nghe tiền cảnh", () => {
    const h = harness({ hideOnCapture: false, orbOnGame: false, overrides: [{ app: "code", mode: "orb" }] });
    h.svc.start();
    expect(h.log.fgSubs).toBe(1);
    h.fg("code");
    expect(h.svc.state()).toMatchObject({ mode: "orb", reason: "user" });
  });
});

describe("service: chụp/quay", () => {
  it("phím Print Screen → bảo vệ bật ĐỒNG BỘ trong lời gọi, trước khi phát sự kiện", () => {
    const h = harness();
    h.svc.start();
    h.log.order.length = 0;
    h.key("prtsc");
    expect(h.log.order.indexOf("protect:true")).toBeGreaterThanOrEqual(0);
    expect(h.log.order.indexOf("protect:true")).toBeLessThan(h.log.order.findIndex((x) => x.startsWith("emit:")));
  });
  it("bảo vệ tự tắt sau hạn phím + giữ (hẹn giờ duy nhất), rồi KHÔNG còn timer", async () => {
    const h = harness();
    h.svc.start();
    h.key("prtsc");
    expect(h.timers.size).toBeGreaterThan(0);
    await h.advance(2400);
    expect(h.svc.state().captureProtected).toBe(true);
    await h.advance(2000);
    expect(h.svc.state().captureProtected).toBe(false);
    // chỉ còn timer dò tiến trình (5 s), không còn hẹn giờ đánh thức
    expect(h.timers.size).toBe(1);
  });
  it("dò tiến trình thấy OBS → bảo vệ giữ nguyên tới khi OBS thoát", async () => {
    const h = harness();
    h.setProcs(new Set(["obs64"]));
    h.svc.start();
    await h.advance(10);
    expect(h.svc.state().captureProtected).toBe(true);
    expect(h.svc.sources().map((s) => s.id)).toEqual(["obs"]);
    await h.advance(60_000);
    expect(h.svc.state().captureProtected).toBe(true);
    h.setProcs(new Set());
    await h.advance(6000);
    await h.advance(2000);
    expect(h.svc.state().captureProtected).toBe(false);
  });
  it("Snipping Tool ở tiền cảnh → bảo vệ; rời đi thì hết sau thời gian giữ", async () => {
    const h = harness();
    h.svc.start();
    h.fg("snippingtool");
    expect(h.svc.state().captureProtected).toBe(true);
    h.fg("notepad");
    await h.advance(1600);
    expect(h.svc.state().captureProtected).toBe(false);
  });
  it("dò tiến trình tạm dừng khi máy khóa/ngủ (không gọi tasklist)", async () => {
    const h = harness();
    h.setPaused(true);
    h.svc.start();
    await h.advance(60_000);
    expect(h.log.listCalls).toBe(0);
    h.setPaused(false);
    await h.advance(6000);
    expect(h.log.listCalls).toBeGreaterThan(0);
  });
  it("captureAction=hide: ẩn cửa sổ thật khi chụp, hiện lại sau", async () => {
    const h = harness({ captureAction: "hide" });
    h.svc.start();
    h.key("winshifts");
    expect(h.log.hidden).toEqual([true]);
    await h.advance(10_000);
    expect(h.log.hidden).toEqual([true, false]);
    expect(h.svc.state().mode).toBe("normal");
  });
  it("lỗi tasklist (procs null) không làm hỏng: vẫn phản ứng với phím", async () => {
    const h = harness();
    h.setProcs(null);
    h.svc.start();
    await h.advance(10);
    h.key("prtsc");
    expect(h.svc.state().captureProtected).toBe(true);
  });
});

describe("service: game, trợ lý, bung", () => {
  it("hồ sơ game → orb sau trễ vào; hẹn giờ theo pendingAt của hồ sơ", async () => {
    const h = harness();
    h.svc.start();
    h.setProfile({ game: false, pendingAt: h.now() + 3000 });
    h.fg("hades");
    await h.advance(100);
    expect(h.svc.state().mode).toBe("normal");
    h.setProfile({ game: true, pendingAt: null });
    await h.advance(3100); // timer theo pendingAt đọc lại hồ sơ
    expect(h.svc.state()).toMatchObject({ mode: "orb", reason: "game" });
  });
  it("trợ lý nói + chưa ghim → orb; ghim → bung ngay; bấm Orb (expand) → bung ngay và nghỉ quy tắc", async () => {
    const h = harness();
    h.svc.start();
    h.svc.input({ assistant: "speaking", pinned: false });
    expect(h.svc.state()).toMatchObject({ mode: "orb", reason: "assistant-unpinned", assistant: "speaking" });
    h.svc.expand();
    expect(h.svc.state().mode).toBe("normal");
    await h.advance(5000);
    expect(h.svc.state().mode).toBe("normal"); // vẫn trong ân hạn
    await h.advance(6000);
    expect(h.svc.state().mode).toBe("orb"); // hết ân hạn, trợ lý vẫn nói và chưa ghim
    h.svc.input({ pinned: true });
    expect(h.svc.state().mode).toBe("normal");
  });
  it("chỉ emit khi trạng thái thật sự đổi (không bão sự kiện)", async () => {
    const h = harness();
    h.svc.start();
    const n = h.log.emit.length;
    for (let i = 0; i < 50; i++) h.svc.input({ pinned: false, assistant: "idle", attention: 0 });
    expect(h.log.emit.length).toBe(n);
    h.svc.input({ attention: 3 });
    expect(h.log.emit.length).toBe(n + 1);
  });
  it("ứng dụng gần đây: bỏ cửa sổ bị ignored, không trùng, tối đa 12, mới nhất đứng đầu", () => {
    const h = harness();
    h.svc.start();
    h.fg("explorer", true);
    for (let i = 0; i < 20; i++) h.fg(`app${i}`);
    h.fg("app5");
    const r = h.svc.recentApps();
    expect(r).toHaveLength(12);
    expect(r[0]).toBe("app5");
    expect(r).not.toContain("explorer");
    expect(new Set(r).size).toBe(12);
  });
});

describe("parseSmartInput", () => {
  it("nhận đúng kiểu, từ chối sai", () => {
    expect(parseSmartInput({ pinned: true, assistant: "listening", attention: 2 })).toEqual({ pinned: true, assistant: "listening", attention: 2 });
    expect(parseSmartInput({})).toEqual({});
    for (const bad of [null, 5, "x", [], { pinned: "yes" }, { assistant: "dancing" }, { attention: 5 }, { attention: -1 }, { attention: Number.NaN }, { attention: "2" }]) expect(parseSmartInput(bad)).toBeNull();
  });
});
