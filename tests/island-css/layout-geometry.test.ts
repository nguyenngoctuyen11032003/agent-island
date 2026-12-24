// Kiểm thử phần phân tích bố cục THUẦN của khung kiểm tra (scripts/layout/geometry.mjs) bằng hộp bao giả:
// phải bắt đúng các lỗi người dùng báo (khoảng trống giữa hai mục, dính sát, chấm đè huy hiệu) và KHÔNG báo nhầm bố cục đúng.
import { describe, expect, it } from "vitest";
// @ts-expect-error — mô-đun .mjs không có kiểu
import { analyze, findGaps, findOverlaps, findOffCenter, ROUND_END, findClipped, findSqueezed, findUnscaled } from "../../scripts/layout/geometry.mjs";

type R = { x: number; y: number; w: number; h: number };
interface N { id: number; parent: number; label: string; tag: string; rect: R; tr: R | null; vb: R | null; display: string; position: string; dir: string; wrap: string; grow: number; justify: string; gap: number; ml: number; mr: number; opacity: number; paint: boolean; icon: boolean; hasText: boolean; ox: string; oy: string; tov: string; clamp: string; sw: number; cw: number; sh: number; ch: number; aria: boolean; okOverlap: string | null; okGap: string | null; okAlign: string | null; okEdge: string | null; okClip: string | null; pe: string }

let nodes: N[] = [];
const node = (parent: number, label: string, rect: R, o: Partial<N> = {}): number => {
  const id = nodes.length;
  nodes.push({ id, parent, label, tag: label.split(".")[0]!, rect, tr: null, vb: o.paint || o.icon || o.hasText ? rect : null, display: "block", position: "static", dir: "row", wrap: "nowrap", grow: 0, justify: "normal", gap: 0, ml: 0, mr: 0, opacity: 1, paint: false, icon: false, hasText: false, ox: "visible", oy: "visible", tov: "clip", clamp: "", sw: 0, cw: 0, sh: 0, ch: 0, aria: false, okOverlap: null, okGap: null, okAlign: null, okEdge: null, okClip: null, pe: "auto", ...o });
  return id;
};
const frame = (w = 200, h = 36): { root: number; pill: number } => {
  nodes = [];
  const root = node(-1, "div.iv-frame", { x: 0, y: 0, w, h });
  const pill = node(root, "button.pill", { x: 0, y: 0, w, h }, { display: "flex", justify: "center" });
  return { root, pill };
};
const chip = (parent: number, x: number, w = 30, label = "span.pill-count") => node(parent, label, { x, y: 8, w, h: 20 }, { paint: true, hasText: true, tr: { x: x + 4, y: 10, w: w - 8, h: 16 } });
const run = () => analyze({ frame: nodes[0]!.rect, root: nodes[0]!.rect, nodes });
const kinds = () => run().issues.map((i: { kind: string }) => i.kind);

describe("layout geometry: khoảng cách giữa các mục cùng hàng", () => {
  it("hai chip cách nhau 80px trong viên thuốc (lỗi (a) người dùng báo) bị báo 'wide'", () => {
    const { pill } = frame(200);
    chip(pill, 10); chip(pill, 160);
    expect(findGaps(nodes).map((g: { kind: string }) => g.kind)).toContain("wide");
  });
  it("hai mục đứng ở hai đầu viên 112 px là đúng (has-lead tới 56, viên thường tới 58); thưa hơn thì báo; ba mục trở lên phải dồn sát", () => {
    const at = (label: string, gap: number) => { const { pill } = frame(130); nodes[pill]!.label = label; chip(pill, 12, 20); chip(pill, 32 + gap, 24); return findGaps(nodes).map((g: { kind: string }) => g.kind); };
    expect(at("button.pill.has-lead", 52)).toEqual([]);
    expect(at("button.pill.has-lead", 60)).toEqual(["wide"]);
    expect(at("button.pill", 56)).toEqual([]);
    expect(at("button.pill", 64)).toEqual(["wide"]);
    const { pill } = frame(200);
    chip(pill, 12, 20); chip(pill, 63, 24); chip(pill, 95, 24);
    expect(findGaps(nodes).map((g: { kind: string }) => g.kind)).toEqual(["wide"]);
  });
  it("hai chip cách nhau 8px (gap token) không bị báo", () => {
    const { pill } = frame(200);
    chip(pill, 60); chip(pill, 98);
    expect(findGaps(nodes)).toEqual([]);
  });
  it("hai huy hiệu dính sát (gap 0–1px, lỗi (b)) bị báo 'tight'", () => {
    const { pill } = frame(200);
    chip(pill, 100, 20); chip(pill, 121, 28);
    const g = findGaps(nodes);
    expect(g.map((x: { kind: string }) => x.kind)).toEqual(["tight"]);
  });
  it("data-gap-ok bỏ qua cặp dính có chủ đích", () => {
    const { pill } = frame(200);
    chip(pill, 100, 20); const b = chip(pill, 120, 28); nodes[b]!.okGap = "ghép liền có chủ đích";
    expect(findGaps(nodes)).toEqual([]);
  });
  it("vạch trang trí dày (sóng âm) không bị coi là dính sát", () => {
    const { pill } = frame(200);
    const w = node(pill, "span.wave", { x: 100, y: 10, w: 20, h: 16 }, { display: "inline-flex" });
    for (let i = 0; i < 4; i++) node(w, "i", { x: 100 + i * 5.5, y: 10, w: 3, h: 16 }, { paint: true });
    expect(findGaps(nodes).filter((g: { kind: string }) => g.kind === "tight")).toEqual([]);
  });
});

describe("layout geometry: chồng đè", () => {
  it("chấm xanh định vị tuyệt đối đè lên chip cam (lỗi (d)) bị báo 'overlap'", () => {
    const { pill } = frame(200);
    const c = chip(pill, 120, 30, "span.ros-chip");
    const dot = node(pill, "span.inb-badge", { x: 138, y: 9, w: 18, h: 18 }, { paint: true, hasText: true, tr: { x: 142, y: 11, w: 10, h: 14 }, position: "absolute" });
    const o = findOverlaps(nodes);
    expect(o.length).toBe(1);
    expect(o[0].ids.sort()).toEqual([c, dot].sort());
  });
  it("hai mục kề nhau không giao nhau thì không báo; chạm cạnh (≤0.75px) không tính", () => {
    const { pill } = frame(200);
    chip(pill, 100, 30); chip(pill, 130.5, 30);
    expect(findOverlaps(nodes)).toEqual([]);
  });
  it("con nằm trong cha (chip chứa icon + số) không bị coi là chồng đè", () => {
    const { pill } = frame(200);
    const c = chip(pill, 100, 40, "span.ros-chip");
    node(c, "svg", { x: 104, y: 11, w: 14, h: 14 }, { icon: true });
    node(c, "b", { x: 122, y: 10, w: 14, h: 16 }, { hasText: true, tr: { x: 122, y: 10, w: 14, h: 16 } });
    expect(findOverlaps(nodes)).toEqual([]);
  });
  it("data-overlap-ok miễn cặp; 'own:' chỉ miễn với mục cùng cha", () => {
    const { pill } = frame(200);
    const a = node(pill, "span.dock-btn", { x: 100, y: 0, w: 38, h: 36 }, { display: "flex" });
    node(a, "svg", { x: 110, y: 9, w: 18, h: 18 }, { icon: true });
    const badge = node(a, "i.badge-n", { x: 122, y: 2, w: 16, h: 16 }, { paint: true, okOverlap: "own:huy hiệu số bám góc" });
    expect(findOverlaps(nodes)).toEqual([]);
    // đè lên icon của nút KHÁC (khác cha) vẫn bị báo
    const b = node(pill, "span.dock-btn", { x: 140, y: 0, w: 38, h: 36 }, { display: "flex" });
    node(b, "svg", { x: 140, y: 9, w: 18, h: 18 }, { icon: true });
    nodes[badge]!.rect = { x: 130, y: 2, w: 20, h: 16 };
    expect(findOverlaps(nodes).length).toBe(1);
  });
});

describe("layout geometry: giữa, cắt chữ, tràn khung", () => {
  it("cụm nội dung lệch trái trong viên thuốc rộng bị báo 'offcenter'; căn giữa thì không", () => {
    const { pill } = frame(200);
    chip(pill, 10, 40);
    expect(findOffCenter(nodes).length).toBe(1);
    frame(200);
    chip(1, 80, 40);
    expect(findOffCenter(nodes)).toEqual([]);
  });
  it("vòng đếm ở một đầu được phép sát mép hơn chữ (đồng tâm), nhưng không quá mức đó", () => {
    expect(ROUND_END["ros-ring"]).toBe(6);
    expect(ROUND_END["ros-ring"]).toBeLessThan(12);
  });
  it("chữ bị cắt cứng (không có …) bị báo; có dấu … thì không", () => {
    const { pill } = frame(200);
    const t = node(pill, "span.chip-text", { x: 20, y: 8, w: 60, h: 16 }, { hasText: true, tr: { x: 20, y: 8, w: 60, h: 16 }, ox: "hidden", sw: 90, cw: 60 });
    expect(findClipped(nodes).length).toBe(1);
    nodes[t]!.tov = "ellipsis";
    expect(findClipped(nodes)).toEqual([]);
  });
  it("mục tràn ra ngoài khung bị báo 'outside'", () => {
    const { pill } = frame(200);
    chip(pill, 180, 40);
    expect(kinds()).toContain("outside");
  });
});

describe("layout geometry: chữ mất hẳn, chữ cắt cứng trong khung flex, chữ không theo cỡ chữ người dùng", () => {
  it("chữ bị ép còn 0 px (tên phiên ở Trang chủ, chữ 200%) bị báo 'squeezed'", () => {
    frame();
    const r = analyze({ frame: nodes[0]!.rect, root: nodes[0]!.rect, nodes, squeezed: [{ label: "span.nm", near: "div.title", cw: 0, sw: 92 }] });
    expect(r.issues).toContainEqual({ kind: "squeezed", where: "span.nm@div.title", client: 0, scroll: 92 });
    expect(findSqueezed(undefined)).toEqual([]);
  });
  it("text-overflow: ellipsis trên khung flex không vẽ dấu …: vẫn là cắt cứng; khung block thì được", () => {
    const { root } = frame();
    const o = { hasText: true, tr: { x: 0, y: 0, w: 40, h: 16 }, ox: "hidden", tov: "ellipsis", sw: 60, cw: 40 };
    node(root, "span.ab-proj", { x: 0, y: 0, w: 40, h: 16 }, { ...o, display: "flex" });
    expect(findClipped(nodes).map((x: { where: string }) => x.where)).toEqual(["span.ab-proj"]);
    nodes[2]!.display = "block";
    expect(findClipped(nodes)).toEqual([]);
  });
  it("đúng 3 px mà trình duyệt trả 2,99 thì không báo dính sát; 2,9 thì vẫn báo", () => {
    const { root } = frame();
    const strip = node(root, "span.lz-strip", { x: 0, y: 0, w: 60, h: 4 }, { display: "inline-flex" });
    node(strip, "i.running", { x: 0, y: 0, w: 12, h: 4 }, { paint: true });
    const q = node(strip, "i.done", { x: 14.99, y: 0, w: 12, h: 4 }, { paint: true });
    expect(findGaps(nodes)).toEqual([]);
    nodes[q]!.rect.x = 14.9; nodes[q]!.vb = { ...nodes[q]!.rect };
    expect(findGaps(nodes).map((x: { kind: string }) => x.kind)).toEqual(["tight"]);
  });
  it("chữ 200% mà vẫn 11 px bị báo 'unscaled'; số trong vòng có trần thì không; chữ 100% không xét", () => {
    const { root } = frame();
    const t = (label: string, fs: number) => { node(root, label, { x: 0, y: 0, w: 40, h: 16 }, { hasText: true, tr: { x: 0, y: 0, w: 40, h: 16 } }); (nodes.at(-1) as unknown as { fs: number }).fs = fs; };
    t("p.rmd-hint", 11); t("p.tsk-hint", 22); t("i.badge-n", 11);
    expect(findUnscaled(nodes, 2).map((x: { where: string }) => x.where)).toEqual(["p.rmd-hint"]);
    expect(findUnscaled(nodes, 1)).toEqual([]);
  });
});
