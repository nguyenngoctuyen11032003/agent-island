// Trí nhớ vị trí cuộn theo tab (ân hạn sau khi thu gọn), hình học giữ dock khi khung đổi bề rộng, và nhịp đổi tab "ra rồi vào".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { DUR } from "../../src/renderer/design/tokens";
import { dockScrollCap, dockShift } from "../../src/renderer/island/dock-hold";
import { TAB_GRACE_MS, createTabMemory } from "../../src/renderer/island/tab-memory";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TAB_OUT_MS, useTabSwap } from "../../src/renderer/island/useTabSwap";

const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("tabMemory", () => {
  it("nhớ theo từng trang; chưa có thì 0; về 0 thì bỏ mục", () => {
    const m = createTabMemory();
    expect(m.get("home")).toBe(0);
    m.set("home", 120); m.set("agents:s1", 40);
    expect(m.get("home")).toBe(120);
    expect(m.get("agents:s1")).toBe(40);
    expect(m.get("agents")).toBe(0);
    m.set("home", 0);
    expect(m.get("home")).toBe(0);
    m.set("home", Number.NaN);
    expect(m.get("home")).toBe(0);
  });
  it("ân hạn mặc định 15 giây", () => expect(TAB_GRACE_MS).toBe(15_000));
  it("bung lại trong ân hạn: còn nguyên (tính cả đúng mốc hết hạn)", () => {
    const m = createTabMemory(15_000);
    m.set("notes", 300);
    m.leave(1_000);
    expect(m.resume(16_000)).toBe(true);
    expect(m.get("notes")).toBe(300);
  });
  it("bung lại sau ân hạn: quên hết, như lần bung đầu", () => {
    const m = createTabMemory(15_000);
    m.set("notes", 300); m.set("home", 50);
    m.leave(1_000);
    expect(m.resume(16_001)).toBe(false);
    expect(m.get("notes")).toBe(0);
    expect(m.get("home")).toBe(0);
  });
  it("chưa từng thu gọn thì dựng lại không xóa gì; mốc thu cũ không tính cho lần sau", () => {
    const m = createTabMemory(1_000);
    m.set("home", 10);
    expect(m.resume(999_999)).toBe(true);
    m.leave(0);
    expect(m.resume(500)).toBe(true);
    // đã bung lại: mốc 0 không còn hiệu lực dù rất lâu sau mới dựng lại lần nữa mà không qua leave()
    expect(m.resume(999_999)).toBe(true);
    expect(m.get("home")).toBe(10);
  });
  it("khung cũ gỡ muộn (đang mờ đi) sau khi khung mới đã dựng: lần thu thật sau đó ghi đè mốc", () => {
    const m = createTabMemory(1_000);
    m.set("home", 10);
    m.resume(50);   // khung mới dựng
    m.leave(140);   // khung cũ mới gỡ xong
    m.leave(60_000); // lần thu thật
    expect(m.resume(60_500)).toBe(true);
    expect(m.get("home")).toBe(10);
  });
  it("clear xóa cả vị trí lẫn mốc thu", () => {
    const m = createTabMemory(1_000);
    m.set("home", 10); m.leave(0); m.clear();
    expect(m.get("home")).toBe(0);
    expect(m.resume(999_999)).toBe(true);
  });
});

describe("dock khi khung bung đổi bề rộng", () => {
  it("mỗi cụm nút dịch vào nửa phần chênh giữa bố cục và phần đang thấy", () => {
    expect(dockShift(560, 460)).toBe(50);
    expect(dockShift(560, 510)).toBe(25);
    expect(dockShift(560, 559.5)).toBe(0.25);
  });
  it("phần đang thấy rộng bằng hoặc hơn bố cục, hoặc số rác: không dịch", () => {
    expect(dockShift(560, 560)).toBe(0);
    expect(dockShift(460, 500)).toBe(0);
    expect(dockShift(Number.NaN, 460)).toBe(0);
    expect(dockShift(560, Number.NaN)).toBe(0);
  });
  it("hai chiều đối xứng: cùng một bề rộng đang thấy cho cùng một độ dịch", () => {
    // rộng ra: bố cục = cỡ đích 560; hẹp lại: bố cục được giữ ở cỡ cũ 560
    for (const seen of [460, 480, 520, 560]) expect(dockShift(560, seen)).toBe((560 - seen) / 2);
  });
  it("đủ chỗ giữa hai cụm: không cần trần", () => {
    expect(dockScrollCap(214, 220, 100)).toBeNull();
    expect(dockScrollCap(214, 100, 100)).toBeNull();
    expect(dockScrollCap(214, 0, 0)).toBeNull();
  });
  it("nhiều tab (≥ 11): cụm tab bị giữ ở cỡ của bố cục hẹp nên không đè lên cụm Cài đặt/Ghim", () => {
    // 11 tab, bố cục 560: cụm tab chiếm hết 434 px, không còn khoảng trống → ở bố cục 460 nó chỉ còn 334 px
    expect(dockScrollCap(434, 0, 100)).toBe(334);
    // 8 tab: dài 352 px, còn trống 82 px → thiếu 18 px
    expect(dockScrollCap(352, 82, 100)).toBe(334);
    expect(dockScrollCap(40, 0, 100)).toBe(0);
    expect(dockScrollCap(434, -5, 100)).toBe(334);
  });
});

describe("đổi tab: ra rồi vào", () => {
  const css = read("src/renderer/island.css").replace(/\/\*[\s\S]*?\*\//g, "");
  it("thời gian mờ ra lấy từ token và tổng với nhịp mờ vào không quá 200 ms", () => {
    expect(TAB_OUT_MS).toBe(DUR.instant);
    expect(TAB_OUT_MS + DUR.fast).toBeLessThanOrEqual(200);
  });
  it("lượt dựng đầu và lúc không bật nhịp (vừa bung, giảm chuyển động): trang = tab vừa chọn, không có pha mờ ra", () => {
    const Probe = ({ view, live }: { view: string; live: boolean }) => { const s = useTabSwap(view, live); return h("i", null, `${s.page}|${s.leaving}`); };
    expect(renderToStaticMarkup(h(Probe, { view: "notes", live: false }))).toBe("<i>notes|false</i>");
    expect(renderToStaticMarkup(h(Probe, { view: "notes", live: true }))).toBe("<i>notes|false</i>");
  });
  it("bấm dồn dập: hẹn giờ đổi trang và cú bấm kế tiếp rơi vào cùng một lượt dựng thì trang cũ không kẹt ở trạng thái mờ", () => {
    vi.useFakeTimers();
    try {
      // Khung hook tối thiểu CÓ chạy effect theo deps như React (repo không có jsdom).
      const internals = (React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE as { H: unknown }; // eslint-disable-line @typescript-eslint/no-explicit-any
      const slots: any[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
      let i = 0, view = "a", out = { page: "a", leaving: false };
      let effects: Array<() => void> = [];
      const dispatcher = {
        useState: (init: unknown) => { const s = (slots[i++] ??= { v: init }); return [s.v, (n: unknown) => { s.v = n; }]; },
        useRef: (init: unknown) => (slots[i++] ??= { current: init }),
        useEffect: (f: () => void | (() => void), deps: unknown[]) => {
          const s = (slots[i++] ??= {});
          if (s.deps && deps.every((d, k) => Object.is(d, s.deps[k]))) return;
          s.deps = deps;
          effects.push(() => { s.off?.(); s.off = f(); });
        },
      };
      const render = () => {
        i = 0; effects = [];
        const prev = internals.H; internals.H = dispatcher;
        try { out = useTabSwap(view, true); } finally { internals.H = prev; }
        for (const e of effects) e();
      };
      render();
      view = "b"; render();
      expect(out).toEqual({ page: "a", leaving: true });
      vi.advanceTimersByTime(TAB_OUT_MS); // hẹn giờ đặt trang = b ...
      view = "c"; render();               // ... và trước khi kịp dựng lại thì người dùng bấm sang c
      expect(out).toEqual({ page: "b", leaving: true });
      vi.advanceTimersByTime(TAB_OUT_MS); render();
      expect(out).toEqual({ page: "c", leaving: false });
    } finally { vi.useRealTimers(); }
  });
  it("CSS mờ trang cũ chỉ bằng opacity, cùng token; giảm chuyển động thì không mờ", () => {
    expect(css).toMatch(/\.scroll\.is-leaving \{ opacity: 0; transition: opacity var\(--ai-dur-instant\) linear; \}/);
    expect(css).toMatch(/html\[data-motion="reduced"\] \.stage \.scroll\.is-leaving \{ opacity: 1 !important; transition: none !important; \}/);
    expect(css).toMatch(/html:not\(\[data-motion="full"\]\) \.stage \.scroll\.is-leaving \{ opacity: 1 !important/);
  });
  it("nhả cắt ngang chỉ ở hộp .expanded bên trong .content, không đụng cửa sổ nền .island.expanded", () => {
    expect(css).toContain(".iv-frame[data-dock-wide] .content > .expanded { overflow-x: visible; overflow-y: clip; }");
    expect(css).not.toMatch(/\[data-dock-wide\] \.expanded/);
  });
  it("khung đang co thấp lại thì hộp nội dung không cắt dock đang bám mép ngoài nó; cửa sổ nền vẫn cắt", () => {
    const at = css.indexOf(".iv-frame[data-flip] .content > .expanded { overflow: visible; }");
    expect(at).toBeGreaterThan(css.indexOf(".iv-frame[data-dock-wide] .content > .expanded")); // cùng độ ưu tiên: phải đứng sau
    expect(css).not.toMatch(/\[data-flip\] \.iv-clip[^{]*\{[^}]*overflow/);
  });
  it("quy tắc .ai.morph đã chết thì không còn", () => {
    expect(css).not.toMatch(/\.morph\b/);
    expect(read("src/renderer/assistant/AssistantView.tsx")).not.toMatch(/\bmorph\b/);
  });
  it("App giữ tab trong ân hạn rồi mới về trang chủ; Expanded lấy vị trí cuộn từ trí nhớ ngoài cây React", () => {
    const app = read("src/renderer/App.tsx"), exp = read("src/renderer/Expanded.tsx");
    expect(app).toMatch(/setView\("home"\); tabMemory\.clear\(\); \} \}, TAB_GRACE_MS\)/);
    expect(app).toMatch(/useTabSwap\(view, cmode === "expanded" && treeWas && !reduce\)/);
    expect(exp).toContain("tabMemory.resume(Date.now())");
    expect(exp).toContain("tabMemory.leave(Date.now())");
    expect(exp).not.toMatch(/scrollTops/);
  });
});
