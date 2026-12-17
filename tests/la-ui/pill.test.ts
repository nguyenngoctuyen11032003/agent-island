import { createElement as h } from "react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Activity, ArbiterResult } from "../../src/core/activity";
import { Pill } from "../../src/renderer/Pill";
import { html } from "./helpers";

const activity = (summary: Activity["summary"]): Activity => ({ moduleId: "liveactivity", key: "la:x", priority: 2, persistent: false, createdAt: 1, summary });
const arb = (primary?: Activity): ArbiterResult => ({ primary, overflow: 0 }) as unknown as ArbiterResult;
const pill = (a: ArbiterResult) => html(h(Pill, { arb: a, sessions: [], dnd: false, now: 1000, onOpen: () => {} }));

// Pill gọi document.hidden / documentElement.dataset khi vẽ (live-motion.ts); môi trường test là node nên dựng bản giả tối thiểu.
type G = { document?: unknown };
beforeAll(() => { (globalThis as G).document = { hidden: false, documentElement: { dataset: {} }, querySelector: () => null, addEventListener: () => {}, removeEventListener: () => {} }; });
afterAll(() => { delete (globalThis as G).document; });

describe("Pill: thanh tiến độ từ summary.progress (M9)", () => {
  it("có progress: thanh mỏng chỉ dùng transform, role=progressbar + aria, nhãn nút kèm phần trăm", () => {
    const m = pill(arb(activity({ icon: "download", text: "Build", tone: "run", progress: 0.4 })));
    expect(m).toContain("lva-pill-prog");
    expect(m).toContain('role="progressbar"');
    expect(m).toContain('aria-valuenow="40"');
    expect(m).toContain('aria-valuemin="0"');
    expect(m).toContain('aria-valuemax="100"');
    expect(m).toContain("transform:scaleX(0.4)");
    expect(m).toContain("lva-has-prog");
    expect(m).toContain('aria-label="Agent Island: Build, 40%"');
    expect(/lva-pill-fill" style="([^"]*)"/.exec(m)![1]).toBe("transform:scaleX(0.4);color:var(--ai-accent)");
  });
  it("progress = 0 vẫn vẽ (0%); progress > 1 kẹp 100%", () => {
    expect(pill(arb(activity({ icon: "download", text: "x", progress: 0 })))).toContain('aria-valuenow="0"');
    expect(pill(arb(activity({ icon: "download", text: "x", progress: 3 })))).toContain('aria-valuenow="100"');
  });
  it("vắng progress (hoặc không phải số): viên thuốc y như cũ, không thêm phần tử/lớp nào", () => {
    for (const s of [{ icon: "agent", text: "Đang chạy" }, { icon: "agent", text: "Đang chạy", progress: undefined }, { icon: "agent", text: "Đang chạy", progress: "0.5" as unknown as number }]) {
      const m = pill(arb(activity(s)));
      expect(m).not.toContain("lva-");
      expect(m).not.toContain("progressbar");
      expect(m).toContain('aria-label="Agent Island: Đang chạy"');
    }
    const empty = pill(arb(undefined));
    expect(empty).not.toContain("lva-");
    expect(empty).toContain('aria-label="Agent Island"');
  });
});
