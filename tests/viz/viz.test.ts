import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Bars, Gauge, Track, cpuHistory, litTicks, noteCpu } from "../../src/renderer/viz";

describe("viz: hình vẽ số liệu nhỏ của island", () => {
  it("dãy vạch: 0 thì tắt hết, có chút tiến độ thì sáng một vạch, chưa xong thì chưa đầy, số lạ không vỡ", () => {
    expect([0, 0.001, 0.5, 0.999, 1, 2, -1, NaN].map((v) => litTicks(v, 48))).toEqual([0, 1, 24, 47, 48, 48, 0, 0]);
  });
  it("cột sóng: luôn đủ số cột, thiếu mẫu thì là chấm mờ, vượt ngưỡng đổi lớp cảnh báo", () => {
    const m = renderToStaticMarkup(h(Bars, { values: [20, 75, 95], n: 6 }));
    expect(m.match(/<i/g)).toHaveLength(6);
    expect(m.match(/class="none"/g)).toHaveLength(3);
    expect(m).toContain('class="warm"'); expect(m).toContain('class="hot"');
  });
  it("đường đi và cung đo kẹp trong 0..1; cung đo 0 không vẽ chấm thừa", () => {
    expect(renderToStaticMarkup(h(Track, { value: 3 }))).toContain("left:100%");
    expect(renderToStaticMarkup(h(Gauge, { value: 0 }, "0%"))).not.toContain("lz-g-fg");
  });
  it("lịch sử CPU: cùng một ảnh chụp không ghi hai lần, giữ tối đa 40 mẫu", () => {
    const s = { cpu: 10 }; noteCpu(s); noteCpu(s); noteCpu(undefined);
    expect(cpuHistory()).toEqual([10]);
    for (let i = 0; i < 60; i++) noteCpu({ cpu: i });
    expect(cpuHistory()).toHaveLength(40); expect(cpuHistory().at(-1)).toBe(59);
  });
});
