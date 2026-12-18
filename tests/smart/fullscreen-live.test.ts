import { describe, expect, it } from "vitest";
import { decideSmart, EXIT_DELAY_MS, initialSmartMemory, type SmartInput, type SmartMemory } from "../../src/core/smart-decide";
import { DEFAULT_SMART_SETTINGS, type SmartSettings } from "../../src/core/smart-settings";
import { createSmartService, parseSmartInput, type SmartDeps } from "../../src/main/smart/service";
import type { SmartState } from "../../src/core/smart-types";

const S = (p: Partial<SmartSettings> = {}): SmartSettings => ({ ...DEFAULT_SMART_SETTINGS, ...p });
const IN = (p: Partial<SmartInput> = {}): SmartInput => ({ settings: S(), fgExe: "", game: false, pinned: false, assistant: "idle", captureNow: false, ...p });
function run(steps: Array<{ at: number; input: Partial<SmartInput> }>) {
  let mem: SmartMemory | undefined = initialSmartMemory(0);
  let last!: ReturnType<typeof decideSmart>;
  for (const st of steps) { last = decideSmart(IN(st.input), mem, st.at); mem = last.memory; }
  return last;
}

describe("toàn màn hình + trợ lý đang chạy → Orb (không ẩn hẳn)", () => {
  it("Live đang mở (kể cả giữa hai lượt, assistant idle) + toàn màn hình → orb ngay, lý do fullscreen", () => {
    const r = run([{ at: 0, input: { fullscreen: true, assistantLive: true } }]);
    expect(r.state).toMatchObject({ mode: "orb", reason: "fullscreen" });
  });
  it("đang nghe/nói (assistant ≠ idle) + toàn màn hình → orb, kể cả khi island đang ghim", () => {
    expect(run([{ at: 0, input: { fullscreen: true, assistant: "speaking", pinned: true } }]).state).toMatchObject({ mode: "orb", reason: "fullscreen" });
  });
  it("toàn màn hình mà trợ lý rảnh → KHÔNG đổi (nơi gọi vẫn ẩn island như cũ)", () => {
    expect(run([{ at: 0, input: { fullscreen: true } }]).state.mode).toBe("normal");
  });
  it("hết toàn màn hình hoặc hết Live: ra khỏi orb sau độ trễ chống nhấp nháy", () => {
    const a = run([{ at: 0, input: { fullscreen: true, assistantLive: true } }, { at: 100, input: { assistantLive: true } }]);
    expect(a.state.mode).toBe("orb");
    const b = run([{ at: 0, input: { fullscreen: true, assistantLive: true } }, { at: 100, input: { assistantLive: true } }, { at: 100 + EXIT_DELAY_MS.fullscreen + 1, input: { assistantLive: true } }]);
    expect(b.state.mode).toBe("orb"); // vẫn Live: quy tắc "trợ lý bỏ ghim" giữ Orb thay vì island bật lại đè lên
    const c = run([{ at: 0, input: { fullscreen: true, assistantLive: true } }, { at: 100, input: {} }, { at: 100 + EXIT_DELAY_MS.fullscreen + 1, input: {} }]);
    expect(c.state.mode).toBe("normal");
  });
  it("ghi đè 'luôn bình thường' theo ứng dụng vẫn thắng; công tắc tổng tắt thì vô hiệu", () => {
    const s = S({ overrides: [{ app: "vlc", mode: "normal" }] });
    expect(run([{ at: 0, input: { settings: s, fgExe: "vlc", fullscreen: true, assistantLive: true } }]).state.mode).toBe("normal");
    expect(run([{ at: 0, input: { settings: S({ enabled: false }), fullscreen: true, assistantLive: true } }]).state.mode).toBe("normal");
  });
  it("Live giữa hai lượt (assistant idle, chưa ghim) cũng giữ Orb thay vì bung island", () => {
    expect(run([{ at: 0, input: { assistantLive: true } }]).state).toMatchObject({ mode: "orb", reason: "assistant-unpinned" });
  });
});

describe("parseSmartInput: cờ mới", () => {
  it("nhận assistantLive/fullscreen kiểu boolean; sai kiểu bị từ chối", () => {
    expect(parseSmartInput({ assistantLive: true, fullscreen: false })).toEqual({ assistantLive: true, fullscreen: false });
    expect(parseSmartInput({ fullscreen: "yes" })).toBeNull();
    expect(parseSmartInput({ assistantLive: 1 })).toBeNull();
  });
});

describe("service: toàn màn hình + Live", () => {
  function mk() {
    let t = 1_000;
    const timers = new Map<number, { at: number; fn: () => void }>();
    let nid = 1;
    const emits: SmartState[] = [];
    const settings = S({ hideOnCapture: false, captureKeys: false, orbOnGame: false });
    const d: SmartDeps = {
      now: () => t, setTimer: (fn, ms) => { const id = nid++; timers.set(id, { at: t + ms, fn }); return id; }, clearTimer: (h) => { timers.delete(h as number); },
      settings: () => settings, watchForeground: () => () => undefined, readProfile: () => ({ game: false, pendingAt: null }), listProcesses: async () => null,
      startKeys: () => null, paused: () => false, applyProtection: () => undefined, applyHidden: () => undefined, emit: (s) => emits.push(s), log: () => undefined,
    };
    const svc = createSmartService(d);
    const advance = (ms: number) => { const end = t + ms; for (;;) { const n = [...timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!n) break; timers.delete(n[0]); t = Math.max(t, n[1].at); n[1].fn(); } t = end; };
    return { svc, emits, advance };
  }
  it("chỉ toàn màn hình: không đổi; thêm Live: sang orb (lý do fullscreen) và phát sự kiện đúng một lần", () => {
    const h = mk();
    h.svc.start();
    h.svc.input({ fullscreen: true });
    expect(h.svc.state().mode).toBe("normal");
    h.svc.input({ assistantLive: true });
    expect(h.svc.state()).toMatchObject({ mode: "orb", reason: "fullscreen" });
    const n = h.emits.length;
    h.svc.input({ assistantLive: true });
    expect(h.emits.length).toBe(n); // không phát lại sự kiện thừa
  });
  it("hết Live giữa lúc toàn màn hình: về normal sau độ trễ chống nhấp nháy (để nơi gọi ẩn island như cũ)", () => {
    const h = mk();
    h.svc.start();
    h.svc.input({ fullscreen: true, assistantLive: true });
    expect(h.svc.state().mode).toBe("orb");
    h.svc.input({ assistantLive: false });
    expect(h.svc.state().mode).toBe("orb");
    h.advance(EXIT_DELAY_MS.fullscreen + 50);
    expect(h.svc.state().mode).toBe("normal");
  });
});
