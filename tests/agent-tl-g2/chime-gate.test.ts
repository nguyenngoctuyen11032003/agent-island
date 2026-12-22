import { describe, expect, it } from "vitest";
import { CHIME_GAP_MS, createChimeGate } from "../../src/core/chime-gate";

function rig() {
  const st = { now: 10_000, timers: [] as Array<{ at: number; fn: () => void; dead: boolean }>, played: [] as Array<[number, string]> };
  const gate = createChimeGate({
    now: () => st.now,
    setTimer: (fn, ms) => { const t = { at: st.now + ms, fn, dead: false }; st.timers.push(t); return t; },
    clearTimer: (h) => { (h as { dead: boolean }).dead = true; },
    emit: (k) => st.played.push([st.now, k]),
  });
  const advance = (ms: number) => { st.now += ms; for (const t of [...st.timers].sort((a, b) => a.at - b.at)) if (!t.dead && t.at <= st.now) { t.dead = true; st.now = Math.max(st.now, t.at); t.fn(); } };
  return { st, gate, advance };
}

describe("G2-6 cổng chuông CHUNG giữa các phiên", () => {
  it("20 phiên xong cùng lúc → đúng 1 tiếng trong 2 giây", () => {
    const { st, gate } = rig();
    for (let i = 0; i < 20; i++) gate.request("done", false);
    expect(st.played).toHaveLength(1);
  });
  it("hết cửa sổ 2 giây thì tiếng kế tiếp được phát", () => {
    const { st, gate, advance } = rig();
    gate.request("done", false);
    advance(CHIME_GAP_MS - 1);
    expect(gate.request("done", false)).toBe("dropped");
    advance(1);
    expect(gate.request("done", false)).toBe("played");
    expect(st.played).toHaveLength(2);
  });
  it("tin Cần bạn mức chặn luôn có ít nhất 1 tiếng: tiếng 'xong' vừa phát thì tiếng chặn hoãn tới hết cửa sổ rồi phát", () => {
    const { st, gate, advance } = rig();
    gate.request("done", false);
    expect(gate.request("waiting", true)).toBe("deferred");
    expect(st.played).toHaveLength(1);
    advance(CHIME_GAP_MS);
    expect(st.played.map((p) => p[1])).toEqual(["done", "waiting"]);
    expect(st.played[1]![0] - st.played[0]![0]).toBeGreaterThanOrEqual(CHIME_GAP_MS);
  });
  it("20 tin chặn cùng lúc → 1 tiếng (không dồn 20 lần hoãn); tin chặn kế sau trong cửa sổ không thêm tiếng", () => {
    const { st, gate, advance } = rig();
    for (let i = 0; i < 20; i++) gate.request("waiting", true);
    expect(st.played).toHaveLength(1);
    advance(10_000);
    expect(st.played).toHaveLength(1);
  });
  it("không bao giờ quá 1 tiếng mỗi 2 giây, dù hỗn hợp chặn/xong dồn dập", () => {
    const { st, gate, advance } = rig();
    for (let i = 0; i < 200; i++) { gate.request(i % 3 === 0 ? "waiting" : "done", i % 3 === 0); advance(137); }
    advance(10_000);
    for (let i = 1; i < st.played.length; i++) expect(st.played[i]![0] - st.played[i - 1]![0]).toBeGreaterThanOrEqual(CHIME_GAP_MS);
    expect(st.played.length).toBeGreaterThan(1);
  });
  it("dispose hủy tiếng đang hoãn", () => {
    const { st, gate, advance } = rig();
    gate.request("done", false);
    gate.request("waiting", true);
    gate.dispose();
    advance(10_000);
    expect(st.played).toHaveLength(1);
  });
});

describe("cổng chuông: hẹn giờ trễ", () => {
  it("yêu cầu mới tới khi cửa sổ đã mở mà tiếng hoãn chưa phát: tiếng hoãn phát trước, không có hai tiếng sát nhau", () => {
    const { st, gate } = rig();
    gate.request("done", false);
    gate.request("waiting", true); // hoãn
    st.now += CHIME_GAP_MS + 5; // hẹn giờ chưa kịp chạy
    gate.request("done", false);
    expect(st.played.map((p) => p[1])).toEqual(["done", "waiting"]);
  });
});
