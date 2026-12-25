import { describe, expect, it } from "vitest";
import { createVenomController, type VenomEnv } from "../../src/main/venom/controller";
import type { VenomReport } from "../../src/core/venom-scene";

const REP: VenomReport = { kind: "pill", bodies: [{ x: 274, y: 8, w: 112, h: 36, r: 18 }], color: "rgb(0 0 0)", avoid: [], eligible: true };
function setup(over: Partial<{ keepShown: boolean }> = {}) {
  const st = { cursor: { x: 0, y: 900 }, island: { x: 630, y: 0, width: 660, height: 820 } as { x: number; y: number; width: number; height: number } | null, locked: false, now: 0, opened: 0 };
  const log: string[] = []; let timers: { at: number; fn: () => void; id: number }[] = []; let seq = 0;
  const env: VenomEnv = {
    open: () => { st.opened++; return { bounds: (r) => log.push(`bounds ${r.x},${r.y},${r.width},${r.height}`), show: () => log.push("show"), hide: () => log.push("hide"), scene: (s) => log.push(`scene ${s.active ? "on" : "off"} ${s.bodies[0]?.x ?? "-"},${s.bodies[0]?.y ?? "-"}`), cursor: (p) => log.push(p ? `cursor ${p.x},${p.y}` : "cursor null"), destroy: () => log.push("destroy"), alive: () => true }; },
    cursor: () => st.cursor, island: () => st.island, display: () => ({ x: 0, y: 0, width: 1920, height: 1080 }), locked: () => st.locked, keepShown: over.keepShown ?? true,
    setTimer: (fn, ms) => { const id = ++seq; timers.push({ at: st.now + ms, fn, id }); return id; }, clearTimer: (h) => { timers = timers.filter((t) => t.id !== h); },
  };
  const advance = (ms: number) => { const end = st.now + ms; for (;;) { const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; timers = timers.filter((t) => t !== next); st.now = next.at; next.fn(); } st.now = end; };
  return { st, log, env, advance, pending: () => timers.length, c: createVenomController(env) };
}

describe("bộ điều khiển venom", () => {
  it("dời đảo nhiều lần vẫn chỉ còn một hẹn giờ, tắt thì hết", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    for (let i = 1; i <= 5; i++) { k.st.island = { x: 630 + i * 20, y: 0, width: 660, height: 820 }; k.c.refresh(); expect(k.pending()).toBe(1); k.advance(1000); expect(k.pending()).toBe(1); }
    k.c.report({ ...REP, eligible: false }); expect(k.pending()).toBe(0);
  });
  it("tắt: không cửa sổ, không hẹn giờ, kể cả khi có báo cáo", () => {
    const k = setup(); k.c.report(REP); k.advance(1000);
    expect(k.st.opened).toBe(0); expect(k.pending()).toBe(0); expect(k.c.tier).toBe("off");
  });
  it("bật và đủ điều kiện: mở cửa sổ đúng vùng, gửi thân theo toạ độ cửa sổ phủ, chạy mức xa 100 ms", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    expect(k.log).toContain("bounds 734,0,452,214"); expect(k.log).toContain("scene on 170,8");
    expect(k.c.tier).toBe("far"); expect(k.pending()).toBe(1);
    const n = k.log.length; k.advance(1000); expect(k.log.slice(n).filter((l) => l.startsWith("cursor"))).toHaveLength(0);
  });
  it("chuột vào trong 400 px: lên mức gần, gửi vị trí theo toạ độ cửa sổ phủ mỗi 16 ms; ra ngoài 460 px: về xa và gửi null một lần", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    k.st.cursor = { x: 960, y: 244 }; k.advance(100); expect(k.c.tier).toBe("near");
    const n = k.log.length;
    for (let i = 0; i < 10; i++) { k.advance(16); k.st.cursor = { x: 960 + ((i + 1) % 2), y: 244 }; }
    const sent = k.log.slice(n).filter((l) => l.startsWith("cursor")); expect(sent).toHaveLength(10); expect(sent[0]).toBe("cursor 226,244");
    k.st.cursor = { x: 960, y: 470 }; k.advance(32); expect(k.c.tier).toBe("near"); // 426 px: còn trong vùng trễ
    k.st.cursor = { x: 960, y: 520 }; k.advance(32); expect(k.c.tier).toBe("far");
    expect(k.log.filter((l) => l === "cursor null")).toHaveLength(1);
  });
  it("báo cáo không đủ điều kiện: gửi scene off, dừng hẹn giờ, giữ cửa sổ", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.report({ ...REP, eligible: false });
    expect(k.log.at(-2)).toMatch(/^scene off/); expect(k.pending()).toBe(0); expect(k.log).not.toContain("destroy");
  });
  it("báo cáo trùng không gửi gì thêm", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const n = k.log.length; k.c.report({ ...REP }); expect(k.log).toHaveLength(n);
  });
  it("đảo đổi vị trí thì ngừng và chỉ đặt lại sau khi đứng yên 250 ms", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const n = k.log.length;
    k.st.island = { x: 700, y: 0, width: 660, height: 820 }; k.advance(100);
    expect(k.log.slice(n).some((l) => l.startsWith("scene off"))).toBe(true); expect(k.log.slice(n).some((l) => l.startsWith("bounds"))).toBe(false);
    k.advance(200); expect(k.log.slice(n).some((l) => l.startsWith("bounds"))).toBe(false);
    k.advance(200); expect(k.log).toContain("bounds 804,0,452,214"); expect(k.log.at(-1)).toMatch(/^scene on|^cursor/);
  });
  it("đảo ẩn hoặc máy khóa: dừng hẳn; refresh() sau khi hiện lại thì chạy tiếp", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    k.st.island = null; k.c.refresh(); expect(k.pending()).toBe(0); expect(k.c.tier).toBe("off");
    k.st.island = { x: 630, y: 0, width: 660, height: 820 }; k.st.locked = true; k.c.refresh(); expect(k.pending()).toBe(0);
    k.st.locked = false; k.c.refresh(); expect(k.c.tier).toBe("far");
  });
  it("tắt công tắc khi đang chạy: hủy cửa sổ, không còn hẹn giờ; bật lại mở cửa sổ mới", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.setEnabled(false);
    expect(k.log).toContain("destroy"); expect(k.pending()).toBe(0);
    k.c.setEnabled(true); expect(k.st.opened).toBe(2);
  });
  it("keepShown=false: hiện khi lên mức gần, ẩn 600 ms sau khi rời", () => {
    const k = setup({ keepShown: false }); k.c.setEnabled(true); k.c.report(REP); expect(k.log).not.toContain("show");
    k.st.cursor = { x: 960, y: 244 }; k.advance(100); expect(k.log).toContain("show");
    k.st.cursor = { x: 960, y: 900 }; k.advance(100); expect(k.log).not.toContain("hide"); k.advance(600); expect(k.log).toContain("hide");
  });
  it("đảo dời liên tục (kéo bóng): refresh() không đặt lại cửa sổ phủ từng khung, chỉ đặt một lần khi đứng yên", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const n = k.log.length;
    for (let i = 1; i <= 30; i++) { k.st.island = { x: 630 + i * 4, y: 0, width: 660, height: 820 }; k.c.refresh(); k.advance(16); }
    expect(k.log.slice(n).filter((l) => l.startsWith("bounds"))).toHaveLength(0);
    expect(k.log.slice(n).filter((l) => l.startsWith("scene"))).toEqual(["scene off 170,8"]);
    k.advance(500);
    expect(k.log.slice(n).filter((l) => l.startsWith("bounds"))).toEqual(["bounds 854,0,452,214"]);
    expect(k.log.at(-1)).toMatch(/^scene on/);
  });
  it("đảo dời rồi quay về đúng chỗ cũ trước khi đứng yên: cảnh được bật lại", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); const home = k.st.island!;
    k.st.island = { ...home, x: 700 }; k.c.refresh(); k.st.island = home; k.advance(100);
    expect(k.log.at(-1)).toMatch(/^scene on/);
  });
  it("viên thuốc bung ra khi đang có sợi: rút về thân đủ điều kiện cuối, không theo khung đang phình", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    k.c.report({ ...REP, eligible: false, bodies: [{ x: 120, y: 8, w: 420, h: 300, r: 32 }] });
    expect(k.log.filter((l) => l.startsWith("scene")).at(-1)).toBe("scene off 170,8");
  });
  it("chuột đỗ yên trong vùng gần: chỉ gửi một lần, hỏi thưa lại, động đậy thì gửi ngay trong 50 ms", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP);
    let asked = 0; const at = { x: 960, y: 244 }; k.env.cursor = () => { asked++; return k.st.cursor; }; k.st.cursor = at;
    k.advance(2000); expect(k.log.filter((l) => l.startsWith("cursor"))).toHaveLength(1);
    const a = asked; k.advance(1000); expect(asked - a).toBeLessThanOrEqual(21);
    const n = k.log.length; k.st.cursor = { x: 970, y: 244 }; k.advance(50); expect(k.log.slice(n)).toEqual(["cursor 236,244"]);
    const b = asked; k.advance(160); expect(asked - b).toBeGreaterThanOrEqual(9);
  });
  it("đảo ẩn hoặc máy khóa ngay sau cú đứt: gửi cảnh không còn thân, kể cả khi đã báo không đủ điều kiện", () => {
    for (const gone of ["island", "locked"] as const) {
      const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.report({ ...REP, eligible: false });
      if (gone === "island") k.st.island = null; else k.st.locked = true;
      k.c.refresh();
      expect(k.log.filter((l) => l.startsWith("scene")).at(-1)).toBe("scene off -,-");
    }
  });
  it("open() trả null: không ném lỗi, không hẹn giờ", () => {
    const k = setup(); k.env.open = () => null; const c = createVenomController(k.env); c.setEnabled(true); c.report(REP);
    expect(k.pending()).toBe(0);
  });
  it("dispose() dọn hết", () => {
    const k = setup(); k.c.setEnabled(true); k.c.report(REP); k.c.dispose(); expect(k.pending()).toBe(0); expect(k.log).toContain("destroy");
  });
});
