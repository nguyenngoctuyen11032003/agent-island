// Hai lỗi giao diện đo được trên app thật:
//  1) Đổi tab khi bật chuyển động: island kẹt ở cỡ to, để khoảng đen 84–258 px dưới dock. Phép đo chiều cao dùng scrollHeight,
//     mà scrollHeight tính cả phần tràn của dock đang bị dịch xuống (translateY) trong lúc FLIP.
//  2) Ba thanh trượt "Hiệu ứng kính lỏng" không có tác dụng: live-look.css ép nền 90–100% và tắt lớp ánh sáng/viền phản quang.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { heightReporter, LOAD_HOLD_MS, naturalHeight, PageHold, type MeasureBox, type MeasureEnv } from "../../src/renderer/useMeasured";

const ROOT = join(__dirname, "..", "..");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");

type Box = MeasureBox & { pos?: string; children: Box[] };
const box = (top: number, h: number, extra: Partial<Box> = {}): Box => ({ offsetTop: top, offsetHeight: h, offsetParent: null, scrollHeight: h, clientHeight: h, children: [], ...extra });
const env = (inset = 10): MeasureEnv => ({ position: (k) => (k as Box).pos ?? "static", bottomInset: () => inset, scroll: (el) => (el.children as Box[]).find((k) => (k as Box & { isScroll?: boolean }).isScroll) ?? null });
function panel(kids: Box[], frameH: number, scrollH: number): Box {
  const el = box(0, frameH, { scrollHeight: scrollH, children: kids });
  for (const k of kids) k.offsetParent = el;
  return el;
}

describe("naturalHeight: chiều cao tự nhiên của khung mở rộng", () => {
  const head = () => box(12, 32), dock = () => box(352, 34);
  const scroll = () => Object.assign(box(52, 282), { isScroll: true });

  it("bằng đáy con cuối + lề dưới, không phụ thuộc chiều cao khung hiện tại", () => {
    const el = panel([head(), scroll(), dock()], 460, 460); // khung đang cao 460 (cũ), nội dung chỉ tới 386
    expect(naturalHeight(el, env())).toBe(352 + 34 + 10);
  });
  it("dock đang bị dịch xuống (scrollHeight phồng) KHÔNG làm chiều cao phồng theo", () => {
    const el = panel([head(), scroll(), dock()], 396, 396 + 180); // translateY(180px) chỉ đổi scrollHeight, không đổi offsetTop
    expect(naturalHeight(el, env())).toBe(396);
  });
  it("cộng phần cuộn còn ẩn của .scroll", () => {
    const sc = Object.assign(box(52, 282, { scrollHeight: 500, clientHeight: 282 }), { isScroll: true });
    const el = panel([head(), sc, dock()], 396, 396);
    expect(naturalHeight(el, env())).toBe(396 + (500 - 282));
  });
  it("bỏ qua con position absolute/fixed (vd lớp phủ)", () => {
    const overlay = Object.assign(box(0, 900), { pos: "absolute" });
    const el = panel([head(), scroll(), dock(), overlay], 396, 900);
    expect(naturalHeight(el, env())).toBe(396);
  });
  it("khung không phải gốc định vị của con: quay về cách đo cũ thay vì đoán", () => {
    const sc = Object.assign(box(52, 282, { scrollHeight: 300, clientHeight: 282 }), { isScroll: true });
    const el = panel([head(), sc, dock()], 396, 396);
    sc.offsetParent = null;
    expect(naturalHeight(el, env())).toBe(396 - 282 + 300);
  });
});

describe("live-look.css: thanh trượt kính lỏng có tác dụng", () => {
  const live = strip(readFileSync(join(ROOT, "src/renderer/live-look.css"), "utf8"));
  const island = strip(readFileSync(join(ROOT, "src/renderer/island.css"), "utf8"));
  it("nền kính dùng đúng --g-tint, không ép về gần đặc", () => {
    const bg = live.match(/\.stage\.glass \.island,[^{]*\{\s*background:([^;]*);/)!;
    expect(bg[1]).toMatch(/var\(--bg\) var\(--g-tint\)/);
    expect(live).not.toMatch(/calc\(\s*\d+%\s*\+\s*var\(--g-tint\)/);
  });
  it("không tắt lớp ánh sáng nhòe (::after, --g-blur) và viền phản quang (::before, --g-shine)", () => {
    expect(live).not.toMatch(/\.stage\.glass \.island::(before|after)[^{]*\{[^}]*display:\s*none/);
    expect(live).not.toMatch(/\.stage\.glass \.island \.content::before[^{]*\{[^}]*display:\s*none/);
    expect(island).toMatch(/\.stage\.glass \.island::after \{[^}]*var\(--g-blur\)/); // độ nhòe làm bằng điểm dừng gradient (không filter, đỡ tốn khi đổi cỡ)
    expect(island).toMatch(/\.stage\.glass \.island::before \{[^}]*var\(--g-shine\)/);
  });
  it("nút phụ của hàng phiên không bị ẩn bằng display:none (xô chỗ khi rê)", () => {
    expect(live).not.toMatch(/\.ab-soft[^{]*\{[^}]*display:\s*none/);
  });
});

describe("heightReporter: đổi chiều cao nội dung thì khung và dock theo kịp trong cùng khung hình", () => {
  it("lần đầu để React tự vẽ, các lần sau vẽ lại ngay; chiều cao không đổi thì không vẽ lại", () => {
    const log: string[] = [];
    const report = heightReporter((h) => log.push(`h${h}`), (run) => { log.push("["); run(); log.push("]"); });
    report(400, true); report(400); report(520); report(520); report(400);
    expect(log).toEqual(["h400", "[", "h520", "]", "[", "h400", "]"]);
  });
  it("khung bung và thông báo đang mờ đi không bị luật hàng ngang của viên thuốc bóp hẹp", () => {
    const css = strip(readFileSync(join(ROOT, "src/renderer/styles/pill-slots.css"), "utf8"));
    const flex = [...css.matchAll(/([^{}]*\.content[^{}]*)\{\s*display: flex/g)].map((m) => m[1]!.trim());
    expect(flex).toEqual([":where(.island.pill) .content:not(:has(> .expanded, > .notice))"]);
  });
});

describe("PageHold: đổi sang trang còn đang tải thì khung không nhún (co rồi lại phình)", () => {
  const make = (loading: boolean) => { const s = { loading, expired: 0 }; const el = { style: { minHeight: "" }, querySelector: () => (s.loading ? {} : null) }; return { s, el, hold: new PageHold(el, () => { s.expired++; }) }; };
  it("đang tải: giữ chiều cao cũ, dữ liệu tới thì nhả ngay", () => {
    const { s, el, hold } = make(true);
    hold.swap(410); expect(el.style.minHeight).toBe("410px");
    hold.check(); expect(el.style.minHeight).toBe("410px");
    s.loading = false; hold.check(); expect(el.style.minHeight).toBe("");
  });
  it("trang có sẵn nội dung thì không giữ, co lại ngay", () => { const { el, hold } = make(false); hold.swap(410); expect(el.style.minHeight).toBe(""); });
  it("tải quá lâu thì thôi chờ và đo lại; gỡ khung giữa chừng thì không còn hẹn giờ", () => {
    vi.useFakeTimers();
    try {
      const { s, el, hold } = make(true);
      hold.swap(410); vi.advanceTimersByTime(LOAD_HOLD_MS + 1);
      expect([el.style.minHeight, s.expired]).toEqual(["", 1]);
      hold.swap(300); hold.release(); vi.advanceTimersByTime(LOAD_HOLD_MS * 2);
      expect([el.style.minHeight, s.expired]).toEqual(["", 1]);
    } finally { vi.useRealTimers(); }
  });
});
