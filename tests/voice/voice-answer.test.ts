// Nối trả lời bằng giọng nói (renderer/assistant/voice-answer.ts): tự mở đúng một lượt nghe, mở lại khi thẻ đổi, lời nhắc, dòng gợi ý.
// Không có DOM giả trong dự án: chạy hook bằng một bộ chạy tối giản thay cho React (state/ref/effect theo thứ tự gọi).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CuPromptView } from "../../src/core/cu/types";

const rt = vi.hoisted(() => {
  type Effect = { deps?: unknown[]; cleanup?: void | (() => void) };
  const s = { slots: [] as unknown[], i: 0, queue: [] as Array<() => void>, dirty: false };
  const same = (a?: unknown[], b?: unknown[]) => !!a && !!b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
  return {
    s,
    react: {
      useState(init: unknown) {
        const k = s.i++;
        if (!(k in s.slots)) s.slots[k] = typeof init === "function" ? (init as () => unknown)() : init;
        const set = (v: unknown) => { const n = typeof v === "function" ? (v as (p: unknown) => unknown)(s.slots[k]) : v; if (!Object.is(n, s.slots[k])) { s.slots[k] = n; s.dirty = true; } };
        return [s.slots[k], set];
      },
      useRef(init: unknown) { const k = s.i++; if (!(k in s.slots)) s.slots[k] = { current: init }; return s.slots[k]; },
      useCallback(fn: unknown) { s.i++; return fn; },
      useEffect(fn: () => void | (() => void), deps?: unknown[]) {
        const k = s.i++;
        const prev = s.slots[k] as Effect | undefined;
        if (prev && same(prev.deps, deps)) return;
        const next: Effect = { deps };
        s.slots[k] = next;
        s.queue.push(() => { prev?.cleanup?.(); next.cleanup = fn(); });
      },
    },
  };
});
vi.mock("react", () => rt.react);
const hints: Array<[string, boolean]> = [];
vi.mock("../../src/renderer/cu/client", () => ({ cuClient: { voiceHint: (id: string, on: boolean) => { hints.push([id, on]); return Promise.resolve(true); }, onState: () => () => undefined, status: () => Promise.resolve(null) } }));

const { noteTypedRequest, noteVoiceRequest, useAnswerTurns, useVoiceAsk } = await import("../../src/renderer/assistant/voice-answer");

const prompt = (id: string, o: Partial<CuPromptView> = {}): CuPromptView => ({ id, kind: "action", risk: "medium", title: "Nhấp chuột", reasons: ["medium"], preview: null, textLength: null, expiresAt: 9e12, ...o });

/** Một "khung trợ lý" tối giản: trạng thái đổi được, dựng lại tới khi ổn định. */
function view() {
  const world = { cu: null as CuPromptView | null, live: false, speaking: false, busy: false, micState: "idle", heard: false };
  const micMode = { current: null as "live" | "oneshot" | "dictate" | null };
  const listened: string[] = [], notices: string[] = [];
  let cancels = 0;
  let api!: ReturnType<typeof useVoiceAsk>, turns!: ReturnType<typeof useAnswerTurns>;
  const render = () => {
    for (let n = 0; n < 20; n++) {
      rt.s.i = 0; rt.s.dirty = false; rt.s.queue = [];
      api = useVoiceAsk({ cu: world.cu, perms: [], chat: null, appAskedAt: 0 }, world.speaking, { ttsBusy: () => world.speaking, capturing: () => micMode.current !== null });
      turns = useAnswerTurns(api, {
        mic: { state: world.micState, heard: () => world.heard, cancel: () => { cancels++; world.micState = "idle"; } },
        micMode,
        listen: (mode) => { listened.push(mode); micMode.current = mode; api.begin(0, null); world.micState = "listening"; rt.s.dirty = true; return true; },
        live: world.live, voiceReady: true, speaking: world.speaking, busy: world.busy, dictating: false,
        notice: (k) => notices.push(k),
      });
      for (const run of rt.s.queue) run();
      if (!rt.s.dirty) return;
    }
    throw new Error("vẽ lại không dừng");
  };
  const set = (o: Partial<typeof world>) => { Object.assign(world, o); render(); };
  const wait = (ms: number) => { vi.advanceTimersByTime(ms); render(); };
  /** Lượt nghe kết thúc (đã chép lời hoặc không nghe thấy gì). */
  const end = () => { micMode.current = null; api.turn.current = null; set({ micState: "idle", heard: false }); };
  return { world, micMode, listened, notices, cancels: () => cancels, set, wait, end, render, api: () => api, turns: () => turns };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }); vi.advanceTimersByTime(5000); rt.s.slots = []; hints.length = 0; noteTypedRequest(); });
afterEach(() => { vi.useRealTimers(); });

describe("tự mở lượt nghe câu trả lời", () => {
  it("vừa nói bằng giọng, thẻ hiện lúc mic rảnh: chờ đủ 700 ms rồi mở đúng MỘT lượt; hết lượt không mở lại", () => {
    noteVoiceRequest();
    const v = view(); v.set({ cu: prompt("p-a") });
    expect(v.notices).toEqual(["voiceCardAsk"]);
    v.wait(600); expect(v.listened).toEqual([]);
    v.wait(200); expect(v.listened).toEqual(["oneshot"]);
    expect(v.api().turn.current).toMatchObject({ askId: "cu:p-a", auto: true });
    expect(v.turns().answering).toBe(true);
    expect(hints).toEqual([["p-a", true]]);
    expect(v.api().judge("đồng ý", v.api().turn.current, false)).toMatchObject({ kind: "allow" });
    v.end(); v.wait(5000);
    expect(v.listened).toEqual(["oneshot"]);
    expect(v.turns().answering).toBe(false);
    expect(hints.at(-1)).toEqual(["p-a", false]);
  });
  it("câu không tính được (again): thêm đúng một lượt, không hơn", () => {
    noteVoiceRequest();
    const v = view(); v.set({ cu: prompt("p-b") }); v.wait(800); v.end();
    v.turns().again("cu:p-b"); v.render(); v.wait(800); expect(v.listened).toHaveLength(2);
    v.end(); v.turns().again("cu:p-b"); v.render(); v.wait(800); expect(v.listened).toHaveLength(2);
  });
  it("yêu cầu gần nhất là gõ chữ: không mở mic, không đọc nhắc, không gợi ý", () => {
    const v = view(); v.set({ cu: prompt("p-c") }); v.wait(3000);
    expect(v.listened).toEqual([]); expect(v.notices).toEqual([]); expect(hints).toEqual([]);
  });
  it("trợ lý đang đọc thì chờ đọc xong và thêm đuôi tiếng vọng", () => {
    noteVoiceRequest();
    const v = view(); v.set({ cu: prompt("p-d"), speaking: true }); v.wait(2000); expect(v.listened).toEqual([]);
    v.set({ speaking: false }); v.wait(250); expect(v.listened).toEqual([]);
    v.wait(100); expect(v.listened).toEqual(["oneshot"]);
  });
  it("thẻ chỉ bấm nút (mật khẩu): đọc lời nhắc nhưng không mở mic, không gợi ý", () => {
    noteVoiceRequest();
    const v = view(); v.set({ cu: prompt("p-e", { risk: "high", reasons: ["high:password"] }) }); v.wait(3000);
    expect(v.notices).toEqual(["voiceCardButton"]); expect(v.listened).toEqual([]); expect(hints).toEqual([]);
  });
  it("thẻ mất trước khi ai nói: hủy lượt tự mở", () => {
    noteVoiceRequest();
    const v = view(); v.set({ cu: prompt("p-f") }); v.wait(800); expect(v.listened).toHaveLength(1);
    v.set({ cu: null }); expect(v.cancels()).toBe(1); expect(v.micMode.current).toBeNull();
  });
});

describe("Live đang nghe mà thẻ hiện", () => {
  const listening = (heard: boolean) => {
    const v = view(); v.set({ live: true });
    v.micMode.current = "live"; v.api().begin(0, null); v.set({ micState: "listening", heard });
    v.set({ cu: prompt(heard ? "p-g" : "p-h") });
    return v;
  };
  it("chưa nghe ra tiếng: mở lại lượt cho đúng thẻ (tăng seq để vòng nghe chạy lại)", () => {
    const v = listening(false);
    expect(v.cancels()).toBe(1); expect(v.turns().seq).toBe(1); expect(v.micMode.current).toBeNull();
    expect(v.listened, "Live có vòng nghe riêng").toEqual([]);
  });
  it("người dùng đang nói dở: không cắt, và câu trả lời của lượt đó không duyệt được thẻ mới", () => {
    const v = listening(true);
    expect(v.cancels()).toBe(0);
    v.wait(1000);
    expect(v.api().judge("đồng ý", v.api().turn.current, false)).toEqual({ kind: "refused", why: "stale" });
  });
  it("đoạn lấy lại phía trước không ăn vào lúc thẻ chưa hiện", () => {
    const v = view(); v.set({ cu: prompt("p-i") });
    expect(v.api().begin(600, null)).toBe(0);
    v.wait(900); expect(v.api().begin(600, null)).toBe(200);
  });
});
