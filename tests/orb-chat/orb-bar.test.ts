// Thanh dưới quả cầu (OrbBubble + useOrbChat): trả bàn phím ở mọi lối ra, nút mic, trạng thái khi đang gõ.
// Dự án không có DOM giả: chạy component/hook bằng một bộ chạy tối giản thay cho React rồi bấm trên cây phần tử trả về.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import orbchatNs from "../../src/renderer/i18n/orbchat";
import type { OrbChatCtl } from "../../src/renderer/orb/useOrbChat";

const rt = vi.hoisted(() => {
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: () => null, setItem: () => undefined };
  type Effect = { deps?: unknown[]; cleanup?: void | (() => void) };
  type Inst = { slots: unknown[]; effects: Set<Effect>; i: number; dirty: boolean; queue: Array<() => void> };
  const s = { cur: null as unknown as Inst };
  const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  const effect = (fn: () => void | (() => void), deps?: unknown[]) => {
    const c = s.cur, k = c.i++;
    const prev = c.slots[k] as Effect | undefined;
    if (prev && same(prev.deps, deps)) return;
    const next: Effect = { deps };
    c.slots[k] = next;
    c.queue.push(() => { prev?.cleanup?.(); if (prev) c.effects.delete(prev); c.effects.add(next); next.cleanup = fn(); });
  };
  const hooks = {
    useState(init: unknown) {
      const c = s.cur, k = c.i++;
      if (!(k in c.slots)) c.slots[k] = typeof init === "function" ? (init as () => unknown)() : init;
      const set = (v: unknown) => { const n = typeof v === "function" ? (v as (p: unknown) => unknown)(c.slots[k]) : v; if (!Object.is(n, c.slots[k])) { c.slots[k] = n; c.dirty = true; } };
      return [c.slots[k], set];
    },
    useRef(init: unknown) { const c = s.cur, k = c.i++; if (!(k in c.slots)) c.slots[k] = { current: init }; return c.slots[k]; },
    useCallback: (fn: unknown) => fn,
    useMemo: (fn: () => unknown) => fn(),
    useContext: () => "vi",
    useEffect: effect,
    useLayoutEffect: effect,
  };
  /** Một cây độc lập: render() dựng lại tới khi ổn định, unmount() chạy mọi cleanup. */
  function mount<T>(fn: () => T) {
    const inst: Inst = { slots: [], effects: new Set(), i: 0, dirty: false, queue: [] };
    const h = {
      out: undefined as T,
      render() {
        for (let n = 0; n < 20; n++) {
          s.cur = inst; inst.i = 0; inst.dirty = false; inst.queue = [];
          h.out = fn();
          for (const run of inst.queue) run();
          if (!inst.dirty) return h.out;
        }
        throw new Error("vẽ lại không dừng");
      },
      unmount() { for (const e of inst.effects) e.cleanup?.(); inst.effects.clear(); },
    };
    h.render();
    return h;
  }
  return { hooks, mount };
});
vi.mock("react", async (orig) => ({ ...(await orig<typeof import("react")>()), ...rt.hooks }));

const { OrbBubble } = await import("../../src/renderer/orb/OrbBubble");
const { useOrbChat } = await import("../../src/renderer/orb/useOrbChat");

const L = orbchatNs.vi;
let keys: boolean[] = [];
/** Cửa sổ đang giữ bàn phím? (lệnh cuối cùng gửi main) */
const held = () => keys.at(-1) === true;
beforeEach(() => {
  keys = [];
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { island: { invoke: async (name: string, v: unknown) => { if (name === "island:keyboard") keys.push(v as boolean); return null; } } }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

type Node = { type: unknown; props: Record<string, unknown> };
function find(tree: unknown, cls: string): Node | undefined {
  if (Array.isArray(tree)) { for (const c of tree) { const f = find(c, cls); if (f) return f; } return undefined; }
  if (!tree || typeof tree !== "object" || !("props" in tree)) return undefined;
  const n = tree as Node;
  if (String(n.props.className ?? "").split(" ").includes(cls)) return n;
  return find(n.props.children, cls);
}

function bubble(o: Partial<OrbChatCtl> = {}) {
  const calls: string[] = [];
  const oc: OrbChatCtl = {
    open: true, on: true, closing: false, mode: "live", control: "idle", status: "idle", caption: null, captionShown: false, canEnd: true, tip: "", live: false, mic: () => { calls.push("mic"); },
    toggle() {}, close() {}, interrupt() {}, end() {}, dismiss() {}, hold() {}, release() {}, handleEnd: () => false, submit: async () => true, ...o,
  };
  const h = rt.mount(() => OrbBubble({ oc, spot: { side: "below", room: { left: 260, right: 260 } } }));
  const get = (cls: string) => find(h.out, cls);
  const click = (cls: string) => { (get(cls)!.props.onClick as () => void)(); h.render(); };
  const set = (p: Partial<OrbChatCtl>) => { Object.assign(oc, p); h.render(); };
  return { h, get, click, set, calls };
}

describe("thanh: bàn phím được trả ở mọi lối ra", () => {
  const typing = () => { const b = bubble({ live: true, status: "listening" }); b.click("ocb-label"); expect(held()).toBe(true); return b; };
  it("đang đóng (✕, phím tắt, Live tự thu)", () => { const b = typing(); b.set({ closing: true }); expect(held()).toBe(false); expect(b.get("ocb-input")).toBeUndefined(); });
  it("rời bóng để bung island (release)", () => { const b = typing(); b.set({ open: false }); expect(held()).toBe(false); });
  it("cụm bị gỡ", () => { const b = typing(); b.h.unmount(); expect(held()).toBe(false); });
  it("bắt đầu điều khiển máy", () => { const b = typing(); b.set({ control: "working" }); expect(held()).toBe(false); });
  it("không mở ô nhập thì không đụng tới bàn phím (khỏi giật của island vừa mở)", () => { const b = bubble(); b.set({ open: false }); b.h.unmount(); expect(keys).toEqual([]); });
});

describe("thanh: chế độ gõ và nút mic", () => {
  it("mở ở chế độ gõ: gõ được ngay, có nút mic; có chữ thì thành nút gửi", () => {
    const b = bubble({ mode: "text" });
    expect(b.get("ocb-input")).toBeDefined();
    expect(held()).toBe(true);
    expect(b.get("ocb-mic")).toBeDefined();
    (b.get("ocb-input")!.props.onChange as (e: unknown) => void)({ target: { value: "chào" } });
    b.h.render();
    expect(b.get("ocb-send")).toBeDefined();
    expect(b.get("ocb-mic")).toBeUndefined();
  });
  it("bấm mic để nói: ô đóng, còn chấm, nhãn, mic; bấm nhãn lại mở ô", () => {
    const b = bubble({ mode: "text" });
    b.click("ocb-mic");
    expect(b.calls).toEqual(["mic"]);
    expect(held()).toBe(false);
    for (const cls of ["ocb-dot", "ocb-label", "ocb-mic"]) expect(b.get(cls), cls).toBeDefined();
    b.click("ocb-label");
    expect(b.get("ocb-input")).toBeDefined();
    expect(held()).toBe(true);
  });
  it("tắt mic khi đang nói chuyện: mở ô nhập và nhận bàn phím, Esc đóng được bóng", () => {
    let closed = 0;
    const b = bubble({ live: true, status: "listening", close: () => { closed++; } });
    b.click("ocb-mic");
    b.set({ live: false, mode: "text", status: "idle" });
    expect(b.get("ocb-input")).toBeDefined();
    expect(held()).toBe(true);
    const esc = { key: "Escape", preventDefault() {}, stopPropagation() {}, nativeEvent: {} };
    (b.get("ocb-input")!.props.onKeyDown as (e: unknown) => void)(esc);
    (b.get("ocb")!.props.onKeyDown as (e: unknown) => void)(esc);
    expect(closed).toBe(1);
  });
  it("đang mở ô nhập trống: trạng thái nằm trong ô (không chen nhãn); đang gõ dở mới hiện nhãn", () => {
    const b = bubble({ mode: "text", status: "thinking" });
    const status = (cls: string) => b.get(cls)?.props;
    expect(status("ocb-state")).toBeUndefined();
    expect(status("ocb-who")).toMatchObject({ role: "status", children: L.thinking });
    expect(b.get("ocb-input")!.props.placeholder).toBe(L.thinking);
    (b.get("ocb-input")!.props.onChange as (e: unknown) => void)({ target: { value: "còn nữa" } });
    b.set({});
    expect(status("ocb-state")).toMatchObject({ role: "status", children: L.thinking });
    b.set({ status: "idle" });
    expect(status("ocb-state")).toBeUndefined();
    expect(b.get("ocb-input")!.props.placeholder).toBe(L.placeholder);
  });
});

describe("useOrbChat: kết thúc bóng chế độ giọng cũng trả bàn phím", () => {
  const act = { live: false, assistant: "idle" as const, busy: false, failed: false, you: "", ai: "", reply: "", level: 0, proposals: [] };
  const chat = () => {
    const d = { settings: { enabled: true, hotkey: "", listen: true, quickEnd: true, rate: 115 }, act: { ...act }, busyHold: false, prepare() {} };
    const h = rt.mount(() => useOrbChat(d as unknown as Parameters<typeof useOrbChat>[0]));
    h.out.toggle({ mode: "live" });
    return { d, h };
  };
  const settle = async (h: { render(): unknown }, ms: number) => { await vi.advanceTimersByTimeAsync(0); h.render(); await vi.advanceTimersByTimeAsync(ms); h.render(); };
  it("close()", async () => {
    const { h } = chat();
    await settle(h, 0);
    expect(h.out.open).toBe(true);
    h.out.close();
    await settle(h, 2000);
    expect(h.out.open).toBe(false);
    expect(keys).toEqual([false]);
  });
  it("Live tự dừng", async () => {
    const { d, h } = chat();
    await settle(h, 0);
    d.busyHold = true; h.render();
    d.busyHold = false; h.render();
    await settle(h, 5000);
    expect(h.out.open).toBe(false);
    expect(keys).toEqual([false]);
  });
});

describe("bóng trò chuyện khi bộ nhận dạng không chạy được (island đang ẩn nên bóng phải tự nói)", () => {
  const act = { live: false, assistant: "idle" as const, busy: false, failed: false, you: "", ai: "", reply: "", level: 0, proposals: [] };
  const missing = { state: "missing" as const, code: "0xC0000135" };
  let sent: string[] = [];
  let push: (ev: unknown) => void = () => undefined;
  const stub = (status: unknown) => {
    sent = [];
    vi.stubGlobal("window", Object.assign(new EventTarget(), { island: {
      invoke: async (name: string) => { sent.push(name); return name === "voice:status" ? status : null; },
      onVoice: (cb: (ev: unknown) => void) => { push = cb; return () => { push = () => undefined; }; },
    } }));
  };
  const chat = (listen = true) => {
    const d = { settings: { enabled: true, hotkey: "", listen, quickEnd: true, rate: 115 }, act: { ...act }, busyHold: false, prepare() {} };
    return rt.mount(() => useOrbChat(d as unknown as Parameters<typeof useOrbChat>[0]));
  };
  const open = async (h: ReturnType<typeof chat>) => { h.out.toggle(); for (let i = 0; i < 3; i++) { await vi.advanceTimersByTimeAsync(0); h.render(); } };

  it("đã biết là hỏng (bóng mở ở ô gõ): vẫn nói lý do và có nút sửa", async () => {
    stub({ ready: false, runtime: missing });
    const h = chat();
    await open(h);
    expect(h.out.mode).toBe("text");
    expect(h.out.fix).toMatchObject({ button: "Sửa ngay" });
    expect(h.out.fix!.text).toContain("Visual C++");
  });
  it("lượt đầu còn 'unknown' (mở Live), thử xong mới báo hỏng: lỗi tới qua sự kiện", async () => {
    stub({ ready: true, runtime: { state: "unknown" } });
    const h = chat();
    await open(h);
    expect(h.out.mode).toBe("live");
    expect(h.out.fix).toBeFalsy();
    push({ type: "voice", status: { ready: false, runtime: missing } }); h.render();
    expect(h.out.fix).toMatchObject({ button: "Sửa ngay" });
    push({ type: "voice", status: { ready: true, runtime: { state: "ok" } } }); h.render();
    expect(h.out.fix).toBeFalsy();
  });
  it("người dùng tắt 'nghe ngay' (chỉ gõ) hoặc bóng chưa mở: không nhắc", async () => {
    stub({ ready: false, runtime: missing });
    const h = chat(false);
    expect(h.out.fix).toBeFalsy();
    await open(h);
    expect(h.out.fix).toBeFalsy();
  });
  it("khung chữ hiện lỗi kèm nút bấm được; bấm thì gọi voice:repair; đang sửa thì chỉ còn tiến độ", () => {
    stub(null);
    const b = bubble({ fix: { text: "Thiếu Visual C++", button: "Sửa ngay", busy: null } });
    expect(b.get("ocb-fix")!.props["data-hit"]).toBe("");
    expect(b.get("ocb")!.props["data-shown"]).toBe("true");
    b.click("ocb-btn");
    expect(sent).toEqual(["voice:repair"]);
    b.set({ fix: { text: "Thiếu Visual C++", button: "Sửa ngay", busy: "Đang cài…" } });
    expect(b.get("ocb-btn")).toBeUndefined();
    expect(b.get("ocb-fix-busy")).toBeDefined();
  });
});
