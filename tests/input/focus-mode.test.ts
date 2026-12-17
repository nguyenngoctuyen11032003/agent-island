import { describe, expect, it } from "vitest";
import { checkFocusInvariants, createFocusMode, decide, FOCUS_DEFAULTS, initialFocusState, type FocusEffect, type FocusEvent, type FocusPorts, type FocusState } from "../../src/main/input/focus-mode";

const cfg = FOCUS_DEFAULTS;
const types = (e: FocusEffect[]) => e.map((x) => x.type);
const active = (over: Partial<FocusState> = {}): FocusState => ({ phase: "active", since: 1000, lastActivity: 1000, prev: 111, lastReleaseAt: -Infinity, ...over });
const entering = (over: Partial<FocusState> = {}): FocusState => ({ ...active(), phase: "entering", ...over });

describe("decide — vào chế độ", () => {
  it("yêu cầu chủ động khi nghỉ: đi vào 'entering', xin focus và bật đồng hồ canh", () => {
    const d = decide(initialFocusState(), { type: "request", now: 5000, prev: 111, allowed: true, visible: true });
    expect(d.state).toMatchObject({ phase: "entering", prev: 111 });
    expect(d.effects).toEqual([{ type: "allow-focus" }, { type: "arm", ms: cfg.enterTimeoutMs }]);
  });
  it("từ chối khi không được phép, island đang ẩn, hoặc quá sát lần trước", () => {
    const s0 = initialFocusState();
    expect(decide(s0, { type: "request", now: 1, prev: 1, allowed: false, visible: true })).toMatchObject({ effects: [], note: "refused:not-allowed" });
    expect(decide(s0, { type: "request", now: 1, prev: 1, allowed: true, visible: false })).toMatchObject({ effects: [], note: "refused:hidden" });
    const recent = { ...s0, lastReleaseAt: 1000 };
    expect(decide(recent, { type: "request", now: 1200, prev: 1, allowed: true, visible: true })).toMatchObject({ effects: [], note: "refused:cooldown" });
    expect(decide(recent, { type: "request", now: 1000 + cfg.cooldownMs, prev: 1, allowed: true, visible: true }).state.phase).toBe("entering");
  });
  it("island nhận focus: active + báo renderer + canh nhàn rỗi", () => {
    const d = decide(entering(), { type: "focus-result", now: 2000, ok: true });
    expect(d.state.phase).toBe("active");
    expect(d.effects).toEqual([{ type: "notify", on: true }, { type: "arm", ms: cfg.idleMs }]);
  });
  it("không nhận được focus: khóa lại, KHÔNG trả focus (chưa từng lấy) và không báo renderer", () => {
    const d = decide(entering(), { type: "focus-result", now: 2000, ok: false });
    expect(d.state.phase).toBe("idle");
    expect(types(d.effects)).toEqual(["lock", "disarm"]);
  });
  it("focus-result lạc (không đang vào) bị bỏ qua", () => {
    expect(decide(initialFocusState(), { type: "focus-result", now: 1, ok: true }).effects).toEqual([]);
    expect(decide(active(), { type: "focus-result", now: 1, ok: true }).effects).toEqual([]);
  });
});

describe("decide — rời chế độ", () => {
  it("Esc khi island còn giữ focus: báo tắt, trả focus cho cửa sổ cũ, rồi khóa", () => {
    const d = decide(active(), { type: "release", now: 9000, reason: "escape", islandFocused: true });
    expect(d.effects).toEqual([{ type: "notify", on: false }, { type: "restore", hwnd: 111 }, { type: "lock" }, { type: "disarm" }]);
    expect(d.state).toMatchObject({ phase: "idle", prev: null, lastReleaseAt: 9000 });
  });
  it("island KHÔNG còn giữ focus (người dùng đã chuyển sang ứng dụng khác): không trả focus", () => {
    const d = decide(active(), { type: "release", now: 9000, reason: "escape", islandFocused: false });
    expect(types(d.effects)).toEqual(["notify", "lock", "disarm"]);
  });
  it("không biết cửa sổ cũ: chỉ khóa lại", () => {
    const d = decide(active({ prev: null }), { type: "release", now: 9000, reason: "ipc", islandFocused: true });
    expect(types(d.effects)).toEqual(["notify", "lock", "disarm"]);
  });
  it("mất focus (blur) TUYỆT ĐỐI không kéo cửa sổ cũ lên", () => {
    const d = decide(active(), { type: "blur", now: 9000 });
    expect(types(d.effects)).toEqual(["notify", "lock", "disarm"]);
    expect(d.state.phase).toBe("idle");
  });
  it("blur khi đang vào cũng chỉ khóa, không có notify (chưa báo bật)", () => {
    expect(types(decide(entering(), { type: "blur", now: 1500 }).effects)).toEqual(["lock", "disarm"]);
  });
  it("island ẩn: không trả focus dù đang giữ", () => {
    const d = decide(active(), { type: "release", now: 9000, reason: "hidden", islandFocused: true });
    expect(types(d.effects)).toEqual(["notify", "lock", "disarm"]);
  });
  it("bật lại phím tắt khi đang trong chế độ = tắt (toggle) và trả focus", () => {
    const d = decide(active(), { type: "request", now: 9000, prev: null, allowed: true, visible: true, islandFocused: true });
    expect(types(d.effects)).toEqual(["notify", "restore", "lock", "disarm"]);
  });
  it("tick: chưa hết nhàn rỗi thì hẹn lại đúng phần còn lại", () => {
    const d = decide(active({ lastActivity: 10_000 }), { type: "tick", now: 30_000, islandFocused: true }, cfg);
    expect(d.state.phase).toBe("active");
    expect(d.effects).toEqual([{ type: "arm", ms: cfg.idleMs - 20_000 }]);
  });
  it("tick: nhàn rỗi quá idleMs thì tự trả (có trả focus nếu còn giữ)", () => {
    const d = decide(active({ since: 0, lastActivity: 0 }), { type: "tick", now: cfg.idleMs, islandFocused: true }, cfg);
    expect(types(d.effects)).toEqual(["notify", "restore", "lock", "disarm"]);
  });
  it("tick: dù liên tục có phím, quá maxMs vẫn phải trả", () => {
    const d = decide(active({ since: 0, lastActivity: cfg.maxMs - 1000 }), { type: "tick", now: cfg.maxMs, islandFocused: false }, cfg);
    expect(d.state.phase).toBe("idle");
    expect(types(d.effects)).toEqual(["notify", "lock", "disarm"]);
  });
  it("tick khi đang vào quá hạn: coi như thất bại", () => {
    const d = decide(entering({ since: 0 }), { type: "tick", now: cfg.enterTimeoutMs, islandFocused: false }, cfg);
    expect(d.state.phase).toBe("idle");
    expect(types(d.effects)).toEqual(["lock", "disarm"]);
  });
  it("cửa sổ bị hủy: về nghỉ, tắt đồng hồ", () => {
    expect(decide(active(), { type: "gone", now: 1 }).effects).toEqual([{ type: "disarm" }]);
    expect(decide(initialFocusState(), { type: "gone", now: 1 }).effects).toEqual([]);
  });
});

describe("decide — thuộc tính trên chuỗi sự kiện ngẫu nhiên", () => {
  // Bộ sinh giả ngẫu nhiên cố định hạt giống (không phụ thuộc thư viện).
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

  it("bất biến đồng hồ canh luôn đúng; restore chỉ khi có cửa sổ cũ và island còn giữ focus; blur/hidden không bao giờ restore", () => {
    for (let run = 0; run < 300; run++) {
      let s = initialFocusState();
      let armed = false;
      let now = 1000;
      for (let i = 0; i < 60; i++) {
        now += Math.floor(rnd() * 30_000);
        const focused = rnd() < 0.7;
        const pick = Math.floor(rnd() * 8);
        const ev: FocusEvent =
          pick === 0 ? { type: "request", now, prev: rnd() < 0.8 ? 100 + i : null, allowed: rnd() < 0.9, visible: rnd() < 0.9, islandFocused: focused }
          : pick === 1 ? { type: "focus-result", now, ok: rnd() < 0.7 }
          : pick === 2 ? { type: "activity", now }
          : pick === 3 ? { type: "release", now, reason: (["escape", "ipc", "disabled", "hidden"] as const)[Math.floor(rnd() * 4)]!, islandFocused: focused }
          : pick === 4 ? { type: "blur", now }
          : pick === 5 ? { type: "gone", now }
          : { type: "tick", now, islandFocused: focused };
        const before = s;
        const d = decide(s, ev, cfg);
        s = d.state;
        for (const e of d.effects) { if (e.type === "arm") armed = true; if (e.type === "disarm") armed = false; }
        expect(checkFocusInvariants(s, armed)).toBeNull();
        for (const e of d.effects) {
          if (e.type !== "restore") continue;
          expect(before.prev).not.toBeNull();
          expect(before.phase).not.toBe("idle");
          if (ev.type === "release" || ev.type === "tick" || ev.type === "request") expect(ev.islandFocused).toBe(true);
          expect(ev.type).not.toBe("blur");
          expect(ev.type === "release" && ev.reason === "hidden").toBe(false);
        }
        // Rời chế độ (trừ khi cửa sổ đã bị hủy) luôn phải khóa lại: không bao giờ để island ở focusable:true.
        if (s.phase === "idle" && before.phase !== "idle" && ev.type !== "gone") expect(d.effects.some((e) => e.type === "lock")).toBe(true);
      }
    }
  });
});

// ---------------------------------------------------------------- Lớp mỏng với cổng giả

interface Harness {
  ports: FocusPorts;
  log: string[];
  calls: string[];
  set(o: { focused?: boolean; visible?: boolean; fgNow?: number | null | "hang" | "throw"; raiseOk?: boolean; focusOnAllow?: boolean; alive?: boolean }): void;
  advance(ms: number): Promise<void>;
  flush(): Promise<void>;
}
function harness(): Harness {
  let now = 100_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const o = { focused: false, visible: true, fgNow: 111 as number | null | "hang" | "throw", raiseOk: true, focusOnAllow: true, alive: true };
  const log: string[] = [];
  const calls: string[] = [];
  const ports: FocusPorts = {
    now: () => now,
    island: {
      alive: () => o.alive, visible: () => o.visible, focused: () => o.focused,
      allowFocus: () => { calls.push("allow"); if (o.focusOnAllow) o.focused = true; },
      lock: () => { calls.push("lock"); },
      handle: () => 999,
    },
    foreground: {
      current: () => (o.fgNow === "hang" ? new Promise<number | null>(() => undefined) : o.fgNow === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(o.fgNow)),
      raise: (h) => { calls.push(`raise:${h}`); o.focused = false; return Promise.resolve(o.raiseOk); },
    },
    setTimer: (fn, ms) => { const id = nextId++; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
    notify: (on) => { calls.push(`notify:${on}`); },
    log: (m) => { log.push(m); },
  };
  const flush = async () => { for (let i = 0; i < 6; i++) await new Promise<void>((r) => setImmediate(r)); };
  return {
    ports, log, calls,
    set: (x) => Object.assign(o, x),
    flush,
    async advance(ms) {
      const end = now + ms;
      while (now < end) {
        now = Math.min(end, now + 10);
        for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
        await flush();
      }
    },
  };
}

describe("createFocusMode (cổng giả)", () => {
  it("luồng chuẩn: phím tắt → focus → Esc trả focus về ứng dụng cũ rồi khóa lại", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    expect(await p).toBe(true);
    expect(fm.phase()).toBe("active");
    expect(h.calls).toEqual(["allow", "notify:true"]);
    await fm.release("escape");
    expect(h.calls).toEqual(["allow", "notify:true", "notify:false", "raise:111", "lock"]);
    expect(fm.phase()).toBe("idle");
  });
  it("island không nhận được focus (Windows chặn): khóa lại, không đụng tới ứng dụng khác, không báo renderer", async () => {
    const h = harness();
    h.set({ focusOnAllow: false });
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(1000);
    expect(await p).toBe(false);
    expect(h.calls).toEqual(["allow", "lock"]);
    expect(fm.phase()).toBe("idle");
  });
  it("bấm phím tắt lần nữa khi đang trong chế độ = thoát và trả focus", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    h.calls.length = 0;
    await h.advance(1000); // qua thời gian nghỉ
    await fm.request({ allowed: true });
    expect(h.calls).toEqual(["notify:false", "raise:111", "lock"]);
  });
  it("mất focus giữa chừng (người dùng bấm ứng dụng khác): chỉ khóa lại, KHÔNG raise", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    h.calls.length = 0;
    h.set({ focused: false });
    fm.blur();
    await h.flush();
    expect(h.calls).toEqual(["notify:false", "lock"]);
    expect(fm.phase()).toBe("idle");
  });
  it("Esc nhưng người dùng đã sang ứng dụng khác (island không còn focus): không raise", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    h.calls.length = 0;
    h.set({ focused: false });
    await fm.release("escape");
    expect(h.calls).toEqual(["notify:false", "lock"]);
  });
  it("nhàn rỗi quá hạn thì tự trả focus; có phím bấm thì kéo dài", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    await h.advance(30_000);
    fm.activity();
    await h.advance(30_000); // đã 60 s từ lúc vào nhưng mới 30 s từ phím cuối
    expect(fm.phase()).toBe("active");
    h.calls.length = 0;
    await h.advance(20_000);
    expect(fm.phase()).toBe("idle");
    expect(h.calls).toEqual(["notify:false", "raise:111", "lock"]);
  });
  it("giới hạn cứng: bấm phím đều đặn vẫn bị trả sau maxMs", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports, { ...FOCUS_DEFAULTS, idleMs: 10_000, maxMs: 40_000 });
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    for (let i = 0; i < 8 && fm.phase() === "active"; i++) { await h.advance(8_000); fm.activity(); }
    expect(fm.phase()).toBe("idle");
  });
  it("island đang ẩn hoặc không được phép: không xin focus", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    h.set({ visible: false });
    expect(await fm.request({ allowed: true })).toBe(false);
    h.set({ visible: true });
    expect(await fm.request({ allowed: false })).toBe(false);
    expect(h.calls).toEqual([]);
  });
  it("không đọc được cửa sổ cũ (treo/lỗi/trùng chính island): vẫn vào được nhưng khi thoát chỉ khóa lại", async () => {
    for (const fg of ["throw", 999, null] as const) {
      const h = harness();
      h.set({ fgNow: fg });
      const fm = createFocusMode(h.ports);
      const p = fm.request({ allowed: true });
      await h.advance(100);
      expect(await p).toBe(true);
      h.calls.length = 0;
      await fm.release("ipc");
      expect(h.calls).toEqual(["notify:false", "lock"]);
    }
  });
  it("hai yêu cầu dồn (phím tắt lặp) không vào hai lần", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const a = fm.request({ allowed: true });
    const b = fm.request({ allowed: true });
    await h.advance(100);
    expect(await b).toBe(false);
    expect(await a).toBe(true);
    expect(h.calls.filter((c) => c === "allow")).toHaveLength(1);
  });
  it("sau khi thoát, vào lại quá sát bị từ chối (chống vòng lặp giành focus)", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    await fm.release("escape");
    h.calls.length = 0;
    const q = fm.request({ allowed: true });
    await h.advance(100);
    expect(await q).toBe(false);
    expect(h.calls).toEqual([]);
  });
  it("cửa sổ bị hủy giữa chừng không ném lỗi và không còn đồng hồ", async () => {
    const h = harness();
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    h.set({ alive: false });
    fm.gone();
    await h.flush();
    expect(fm.phase()).toBe("idle");
    h.calls.length = 0;
    await h.advance(60_000);
    expect(h.calls).toEqual([]);
  });
  it("raise lỗi/treo không làm kẹt: vẫn khóa lại", async () => {
    const h = harness();
    h.set({ raiseOk: false });
    const fm = createFocusMode(h.ports);
    const p = fm.request({ allowed: true });
    await h.advance(100);
    await p;
    await fm.release("escape");
    expect(h.calls.at(-1)).toBe("lock");
    expect(fm.phase()).toBe("idle");
  });
});
