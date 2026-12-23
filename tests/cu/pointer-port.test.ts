import { describe, expect, it } from "vitest";
import type { DisplayMap, PointerView, Rect } from "../../src/core/cu";
import { createPointerPort, FADE_MS, HURRY_MS, REST_MS, type PointerCue, type PointerEnv, type PointerWin } from "../../src/main/cu/pointer";

const MAP: DisplayMap = { phys: { x: 0, y: 0, width: 1920, height: 1080 }, dip: { x: 0, y: 0, width: 1536, height: 864 } }; // 125%
const FAR: DisplayMap = { phys: { x: -3840, y: 0, width: 3840, height: 2160 }, dip: { x: -1920, y: 0, width: 1920, height: 1080 } }; // 200%, toạ độ âm

/** Đồng hồ giả: chạy hẹn giờ theo đúng thứ tự, đếm số lần thức dậy. */
function rig(o: { still?: boolean; supported?: boolean; maps?: DisplayMap[] } = {}) {
  let t = 1000, id = 0, wakes = 0; const q = new Map<number, { at: number; f: () => void }>();
  const wins: Array<PointerWin & { log: string[]; rects: Rect[]; views: PointerView[]; shown: boolean; dead: boolean }> = [];
  const set = { enabled: true, still: o.still ?? false, supported: o.supported ?? true, textScale: 1 };
  const env: PointerEnv = {
    enabled: () => set.enabled, displays: () => o.maps ?? [MAP], cursor: () => ({ x: 100, y: 100 }), now: () => t,
    look: () => ({ lang: "vi", scheme: "dark", motion: "full", textScale: set.textScale, still: set.still }),
    setTimeout: (f, ms) => { q.set(++id, { at: t + ms, f }); return id; }, clearTimeout: (h) => { q.delete(h as number); },
    create: () => {
      if (!set.supported) return null;
      const w = { log: [] as string[], rects: [] as Rect[], views: [] as PointerView[], shown: false, dead: false, bounds: (r: Rect) => { w.log.push("b"); w.rects.push(r); }, show: () => { w.log.push("show"); w.shown = true; }, hide: () => { w.log.push("hide"); w.shown = false; }, send: (v: PointerView) => { w.log.push(`v:${v.phase}`); w.views.push(v); }, destroy: () => { w.dead = true; w.shown = false; }, alive: () => !w.dead };
      wins.push(w); return w;
    },
  };
  const port = createPointerPort(env);
  const run = (ms: number) => { const end = t + ms; for (;;) { const n = [...q.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0]; if (!n) break; q.delete(n[0]); t = Math.max(t, n[1].at); wakes++; n[1].f(); } t = end; };
  const hot = () => { const r = wins.at(-1)!.rects.at(-1)!; return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; };
  return { port, wins, set, run, hot, pending: () => q.size, wakes: () => wakes, w: () => wins.at(-1)! };
}
const cue = (x: number | null, y: number | null, c: Partial<PointerCue> = {}): PointerCue => ({ phase: "go", verb: "click", name: "", at: x === null || y === null ? null : { x, y }, ...c });

describe("dấu chỉ: vòng đời cửa sổ", () => {
  it("chỉ có cửa sổ khi có phiên: chưa open thì show không tạo gì; close hủy hẳn; gọi muộn sau close không dựng lại", () => {
    const r = rig(); r.port.show(cue(10, 10)); r.port.rest(); expect(r.wins).toHaveLength(0);
    r.port.open(); expect(r.wins).toHaveLength(1); expect(r.w().shown).toBe(false); // dựng sẵn, chưa hiện gì
    r.port.show(cue(500, 500)); expect(r.w().shown).toBe(true);
    r.port.close(); expect(r.w().dead).toBe(true); expect(r.pending()).toBe(0);
    r.port.show(cue(10, 10)); r.port.rest(); r.port.follow({ x: 1, y: 1 }); r.port.close(); expect(r.wins).toHaveLength(1); expect(r.pending()).toBe(0);
  });
  it("tắt trong Cài đặt: không tạo cửa sổ; tắt giữa phiên thì biến mất ngay; bật lại giữa phiên thì có lại", () => {
    const r = rig(); r.set.enabled = false; r.port.open(); r.port.show(cue(5, 5)); expect(r.wins).toHaveLength(0);
    r.set.enabled = true; r.port.show(cue(5, 5)); expect(r.wins).toHaveLength(1);
    r.set.enabled = false; r.port.refresh(); expect(r.w().dead).toBe(true); expect(r.pending()).toBe(0); r.port.show(cue(5, 5)); expect(r.wins).toHaveLength(1);
  });
  it("máy không giấu được cửa sổ khỏi ảnh chụp (create trả null): không vẽ, không thử lại mãi, không lỗi", () => {
    const r = rig({ supported: false }); r.port.open(); r.port.show(cue(5, 5)); r.port.show(cue(6, 6)); r.port.rest(); r.port.close(); expect(r.wins).toHaveLength(0); expect(r.pending()).toBe(0);
  });
  it("trang bị hủy ngang (renderer chết): lần sau dựng lại cửa sổ mới", () => {
    const r = rig(); r.port.open(); r.port.show(cue(5, 5)); r.w().dead = true; r.port.show(cue(300, 300)); expect(r.wins).toHaveLength(2); expect(r.w().shown).toBe(true);
  });
  it("nghỉ: đứng thêm REST_MS, mờ đi rồi ẩn hẳn; khi đã ẩn KHÔNG còn hẹn giờ nào", () => {
    const r = rig(); r.port.open(); r.port.show(cue(500, 500, { phase: "act" })); r.run(400); r.port.rest(); r.run(REST_MS - 1); expect(r.w().views.at(-1)!.phase).toBe("act");
    r.run(1); expect(r.w().views.at(-1)!.phase).toBe("off"); expect(r.w().shown).toBe(true); r.run(FADE_MS); expect(r.w().shown).toBe(false); expect(r.pending()).toBe(0);
    const n = r.wakes(); r.run(600_000); expect(r.wakes()).toBe(n);
  });
  it("gọi rest nhiều lần không kéo dài giờ nghỉ; thao tác mới trong lúc nghỉ/đang mờ thì hiện lại, không bị hẹn giờ cũ ẩn mất", () => {
    const r = rig(); r.port.open(); r.port.show(cue(500, 500)); r.run(300); r.port.rest(); r.run(REST_MS / 2); r.port.rest(); r.run(REST_MS / 2); expect(r.w().views.at(-1)!.phase).toBe("off");
    r.run(FADE_MS / 2); r.port.show(cue(700, 500)); r.run(5000); expect(r.w().shown).toBe(true); expect(r.w().views.at(-1)!.phase).toBe("go"); expect(r.pending()).toBe(0);
  });
  it("đang chờ duyệt: đứng yên bao lâu cũng được, không hẹn giờ; bị từ chối thì mờ đi NGAY (không để vòng khoanh còn trỏ vào nút)", () => {
    const r = rig(); r.port.open(); r.port.show(cue(500, 500)); r.port.show(cue(500, 500, { phase: "wait", name: "Gửi" })); r.run(60_000); expect(r.pending()).toBe(0); expect(r.w().shown).toBe(true); expect(r.w().views.at(-1)).toMatchObject({ phase: "wait", name: "Gửi" }); expect(r.hot()).toEqual({ x: 400, y: 400 });
    r.port.rest(); expect(r.w().views.at(-1)!.phase).toBe("off"); r.run(FADE_MS); expect(r.w().shown).toBe(false);
  });
  it("người dùng giành máy: rest(true) mờ đi ngay", () => { const r = rig(); r.port.open(); r.port.show(cue(500, 500, { phase: "act" })); r.port.rest(true); expect(r.w().views.at(-1)!.phase).toBe("off"); r.run(FADE_MS); expect(r.w().shown).toBe(false); expect(r.pending()).toBe(0); });
});

describe("dấu chỉ: chuyển động", () => {
  it("lần đầu đi từ con trỏ chuột, lần sau đi từ điểm trước; tới đúng điểm mới (vật lý → DIP) rồi dừng hẹn giờ", () => {
    const r = rig(); r.port.open(); r.port.show(cue(1000, 500)); expect(r.hot()).toEqual({ x: 100, y: 100 }); r.run(400); expect(r.hot()).toEqual({ x: 800, y: 400 }); expect(r.pending()).toBe(0);
    const n = r.w().rects.length; r.port.show(cue(500, 500)); r.run(16); expect(r.hot().x).toBeLessThan(800); expect(r.hot().x).toBeGreaterThan(400); r.run(400); expect(r.hot()).toEqual({ x: 400, y: 400 }); expect(r.w().rects.length - n).toBeGreaterThan(5);
  });
  it("gọi lại cùng điểm (biết thêm tên nút) không trượt lại từ đầu, chỉ đổi nhãn", () => {
    const r = rig(); r.port.open(); r.port.show(cue(1000, 500)); r.run(100); const at = r.hot(); r.port.show(cue(1000, 500, { name: "Lưu" })); expect(r.hot()).toEqual(at); r.run(130); expect(r.hot()).toEqual({ x: 800, y: 400 }); expect(r.w().views.at(-1)!.name).toBe("Lưu");
  });
  it("thao tác xảy ra khi còn đang trượt: phần còn lại rút xuống ≤ HURRY_MS, không bắt ai chờ", () => {
    const r = rig(); r.port.open(); r.port.show(cue(1900, 1000)); r.run(20); r.port.show(cue(1900, 1000, { phase: "act" })); r.run(HURRY_MS + 11); expect(r.hot()).toEqual({ x: 1520, y: 800 }); expect(r.pending()).toBe(0); expect(r.w().views.at(-1)).toMatchObject({ phase: "act", beat: 1 });
  });
  it("giảm chuyển động: tới thẳng điểm mới, không khung trung gian, không hẹn giờ", () => {
    const r = rig({ still: true }); r.port.open(); r.port.show(cue(1000, 500)); expect(new Set(r.w().rects.map((q) => q.x)).size).toBe(1); expect(r.hot()).toEqual({ x: 800, y: 400 }); expect(r.pending()).toBe(0);
  });
  it("sang màn hình khác tỉ lệ, toạ độ âm: nhảy thẳng tới đúng điểm", () => {
    const r = rig({ maps: [MAP, FAR] }); r.port.open(); r.port.show(cue(1000, 500)); r.run(400); r.port.show(cue(-1000, 600)); expect(r.hot()).toEqual({ x: -500, y: 300 }); expect(r.pending()).toBe(0);
  });
  it("kéo thả: khoanh điểm đầu, lúc làm thì trượt sang điểm cuối; vẽ: theo từng nét", () => {
    const r = rig(); r.port.open(); r.port.show(cue(500, 500, { verb: "drag" })); r.run(300); expect(r.hot()).toEqual({ x: 400, y: 400 }); r.port.show(cue(500, 500, { verb: "drag", phase: "act", to: { x: 1000, y: 500 } })); r.run(400); expect(r.hot()).toEqual({ x: 800, y: 400 });
    r.port.follow({ x: 250, y: 250 }); r.run(400); expect(r.hot()).toEqual({ x: 200, y: 200 });
  });
  it("không có toạ độ (tại con trỏ): khoanh đúng chỗ con trỏ chuột", () => { const r = rig(); r.port.open(); r.port.show(cue(null, null)); r.run(300); expect(r.hot()).toEqual({ x: 100, y: 100 }); });
  it("mỗi lần làm là một nhịp bấm mới (beat tăng); chữ to thì cửa sổ to theo, tâm vẫn đúng điểm", () => {
    const r = rig(); r.port.open(); for (let i = 1; i <= 3; i++) { r.port.show(cue(500, 500, { phase: "act" })); expect(r.w().views.at(-1)!.beat).toBe(i); }
    r.run(400); const w = r.w().rects.at(-1)!.width; r.set.textScale = 1.5; r.port.show(cue(500, 500)); expect(r.w().rects.at(-1)!.width).toBeGreaterThan(w); expect(r.hot()).toEqual({ x: 400, y: 400 });
  });
  it("cửa sổ ném lỗi giữa chừng: không văng ra ngoài, hẹn giờ được dọn", () => {
    const r = rig(); r.port.open(); r.w().bounds = () => { throw new Error("Object has been destroyed"); }; expect(() => r.port.show(cue(900, 900))).not.toThrow(); expect(() => r.run(1000)).not.toThrow(); expect(r.pending()).toBe(0);
  });
});
