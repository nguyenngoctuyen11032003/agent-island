// Bớt việc thừa lúc chuyển động: chữ đang tuôn khi không ai hiện, làm mờ dưới thẻ đã đặc, hàng danh sách dựng lại khi cuộn.
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const seen: { act?: { reply: string; busy: boolean } } = {};
vi.mock("react", async (orig) => ({
  ...(await orig<object>()),
  useState: (init: never) => [init, (f: (p: never) => never) => { seen.act = f(init); }],
  useEffect: (f: () => unknown) => { f(); },
}));

import { ItemRow } from "../../src/renderer/inbox/ItemRow";
import { useAssistantActivity } from "../../src/renderer/orb/activity";

function read(wantText: boolean) {
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const root = {
    querySelector: (sel: string) => (sel.startsWith(".ai-thread") ? {} : null),
    querySelectorAll: (sel: string) => (sel.startsWith(".aix-row") ? [{ textContent: "chữ đang tuôn" }] : []),
  };
  useAssistantActivity({ current: root as never }, true, false, wantText);
  return seen.act!;
}
afterEach(() => { vi.unstubAllGlobals(); delete seen.act; });

describe("chữ trợ lý khi không có Orb/bong bóng", () => {
  it("không cần chữ: bỏ chữ (không render lại App theo từng đoạn), vẫn báo đang trả lời", () => {
    expect(read(false)).toMatchObject({ reply: "", busy: true });
  });
  it("cần chữ: vẫn đọc như cũ", () => { expect(read(true).reply).toBe("chữ đang tuôn"); });
  it("App chỉ xin chữ khi Orb đang dựng hoặc bóng trò chuyện mở", () => {
    expect(readFileSync("src/renderer/App.tsx", "utf8")).toContain("orb.view.orbMounted || ocOpen);");
  });
});

describe("hàng Hộp thư khi cuộn", () => {
  const same = (ItemRow as unknown as { compare: (a: object, b: object) => boolean }).compare;
  const props = () => ({ row: {}, index: 1, selected: false, style: { top: 56, height: 56 } });
  it("style là đối tượng mới nhưng cùng chỗ: không dựng lại", () => {
    const a = props();
    expect(same(a, { ...a, style: { ...a.style } })).toBe(true);
  });
  it("đổi chỗ, đổi cỡ hay đổi prop khác: dựng lại", () => {
    const a = props();
    for (const b of [{ ...a, style: { top: 112, height: 56 } }, { ...a, style: { top: 56, height: 112 } }, { ...a, selected: true }, { ...a, row: {} }]) expect(same(a, b)).toBe(false);
  });
});

describe("thẻ thông báo ngắn", () => {
  it("không dùng backdrop-filter: nền đặc nên làm mờ phía sau chỉ tốn CPU mỗi khung hình", () => {
    const css = readFileSync("src/renderer/island.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const rule of css.matchAll(/\.toast[^{};]*\{[^}]*\}/g)) expect(rule[0]).not.toContain("backdrop-filter");
  });
});
