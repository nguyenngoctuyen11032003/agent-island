import { describe, expect, it } from "vitest";
import vm from "node:vm";
import { HOLD_MS, PAGE_CLIENT_LOGIC, PAGE_STYLE, pageCsp, pickLang, renderPage } from "../../src/main/phone/page";

const FP = "AAAA BBBB CCCC DDDD EEEE FFFF 0000 1111 2222 3333 4444 5555 6666 7777 8888 9999";
const html = (lang: "vi" | "en" = "vi", nonce = "abc123==") => renderPage({ lang, nonce, fingerprint: FP });
const scriptOf = (h: string) => /<script nonce="[^"]*">([\s\S]*)<\/script>/.exec(h)![1]!;

describe("trang điện thoại", () => {
  it("chọn ngôn ngữ theo Accept-Language", () => {
    expect(pickLang("vi-VN,vi;q=0.9,en;q=0.8")).toBe("vi");
    expect(pickLang("en-US,en;q=0.9,vi;q=0.8")).toBe("en");
    expect(pickLang(undefined)).toBe("en");
    expect(pickLang("")).toBe("en");
  });
  it("không có tài nguyên ngoài: không link/img/iframe/src/href/@import/url()/CDN", () => {
    for (const lang of ["vi", "en"] as const) {
      const h = html(lang);
      expect(h).not.toMatch(/<(link|img|iframe|frame|object|embed|audio|video|source|base|form)\b/i);
      expect(h).not.toMatch(/\s(src|href|action|srcset|poster|data)=/i);
      expect(h).not.toMatch(/@import|url\(/i);
      expect(h).not.toMatch(/https?:\/\//i);
      expect(h).not.toMatch(/\/\/[a-z0-9.-]+\.[a-z]{2,}/i);
      expect(h).not.toMatch(/\b(XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts|eval\(|new Function|document\.write)\b/);
    }
  });
  it("chỉ gọi lại chính máy chủ bằng đường dẫn tương đối", () => {
    const js = scriptOf(html());
    const urls = [...js.matchAll(/api\("(GET|POST)","([^"]+)"/g)].map((m) => m[2]);
    expect([...new Set(urls)].sort()).toEqual(["/decide", "/hold", "/nonce", "/pair", "/perms"]);
    expect(js).not.toMatch(/fetch\(["']https?:/);
  });
  it("không bao giờ dùng innerHTML/outerHTML/insertAdjacentHTML; không đặt bí mật trong URL", () => {
    const js = scriptOf(html());
    expect(js).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML/);
    expect(js).not.toMatch(/location\.(search|href)\s*=|\?secret|\?id=/);
    expect(js).toContain("localStorage");
    expect(js).toContain('"authorization"');
  });
  it("CSP chặt, dùng nonce, không unsafe-inline", () => {
    const csp = pageCsp("N0nce");
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'nonce-N0nce'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toMatch(/unsafe-(inline|eval)|\*/);
    const h = html("vi", "N0nce");
    expect(h.match(/nonce="N0nce"/g)).toHaveLength(2);
    expect(h).not.toMatch(/\sstyle=/); // thuộc tính style inline bị CSP chặn
    expect(h).not.toMatch(/\son[a-z]+=/i); // không có onclick=… inline
  });
  it("nonce và dấu vân tay được thoát an toàn", () => {
    const h = renderPage({ lang: "vi", nonce: '"><script>alert(1)</script>', fingerprint: "</script><b>x" });
    expect(h).not.toContain("<script>alert(1)");
    expect(h.match(/<\/script>/g)).toHaveLength(1);
  });
  it("script nội tuyến biên dịch được (vi và en) và khai báo đủ hàm chính", () => {
    for (const lang of ["vi", "en"] as const) {
      const js = scriptOf(html(lang));
      expect(() => new vm.Script(js)).not.toThrow();
      for (const fn of ["showPair", "showMain", "reconcile", "holdButton", "decide", "refresh"]) expect(js).toContain(`function ${fn}(`);
    }
  });
  it("hiện dấu vân tay, mô hình đe dọa trung thực, không hứa bảo mật tuyệt đối", () => {
    const vi = html("vi"), en = html("en");
    expect(vi).toContain(FP);
    expect(vi).toContain("KHÔNG bảo vệ khi điện thoại hoặc máy tính đã bị chiếm quyền");
    expect(en).toContain("does NOT protect you if the phone or the computer is already compromised");
    expect(vi + en).not.toMatch(/tuyệt đối an toàn|an toàn tuyệt đối|100% secure|completely secure|unhackable|bất khả xâm phạm/i);
    expect(vi).toContain("chỉ để tham khảo");
    expect(en).toContain("for reference only");
    expect(vi).toContain('lang="vi"');
    expect(en).toContain('lang="en"');
  });
  it("tiếng Việt và tiếng Anh có đúng cùng bộ khóa", () => {
    const keys = (h: string) => [...new Set([...scriptOf(h).matchAll(/"(\w+)":/g)].map((m) => m[1]))].sort();
    expect(keys(html("vi"))).toEqual(keys(html("en")));
  });
  it("giữ nút khớp hằng của máy chủ", () => {
    expect(HOLD_MS).toBe(1500);
    expect(scriptOf(html())).toContain(`HOLDWAIT=${HOLD_MS + 100}`);
  });
});

describe("khả năng tiếp cận", () => {
  const css = PAGE_STYLE;
  it("nút và ô nhập cao ≥ 44px, có focus-visible, hỗ trợ giảm chuyển động", () => {
    expect(/button\{[^}]*min-height:(\d+)px/.exec(css)![1]).toSatisfy((v: string) => Number(v) >= 44);
    expect(/input\{[^}]*min-height:(\d+)px/.exec(css)![1]).toSatisfy((v: string) => Number(v) >= 44);
    expect(css).toContain("focus-visible");
    expect(css).toContain("prefers-reduced-motion:reduce");
    expect(css).toMatch(/prefers-color-scheme:light/);
  });
  it("chỉ animate transform", () => {
    expect([...css.matchAll(/transition:([a-z-]+)/g)].map((m) => m[1]).filter((v) => v !== "none")).toEqual(["transform"]);
  });
  it("trang có vùng thông báo (aria-live) và role=alert cho lỗi; nút hủy/giữ có nhãn chữ", () => {
    const js = scriptOf(html());
    expect(html()).toContain('aria-live="polite"');
    expect(js).toContain('setAttribute("role","alert")');
    expect(html()).toContain('name="viewport"');
  });

  // Tương phản WCAG AA (≥ 4.5:1) cho mọi cặp chữ/nền trong cả hai chế độ.
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  const vars = (block: string) => Object.fromEntries([...block.matchAll(/--([a-z-]+):(#[0-9a-f]{6})/gi)].map((m) => [m[1]!, m[2]!]));
  const dark = vars(/:root\{([^}]*)\}/.exec(css)![1]!);
  const light = { ...dark, ...vars(/prefers-color-scheme:light\)\{:root\{([^}]*)\}/.exec(css)![1]!) };
  const pairs: Array<[string, string]> = [
    ["fg", "bg"], ["fg", "card"], ["muted", "bg"], ["muted", "card"], ["accent", "card"], ["danger", "card"], ["fg", "btn"], ["prim-fg", "prim"],
    ["dbtn-fg", "dbtn"], ["fg", "code"], ["fg", "field"], ["muted", "code"], ["danger", "bg"],
  ];
  for (const [name, t] of [["tối", dark], ["sáng", light]] as const) {
    it(`tương phản AA (${name})`, () => {
      for (const [a, b] of pairs) expect(ratio(t[a]!, t[b]!), `${a} trên ${b}`).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t.focus!, t.card!), "focus trên card").toBeGreaterThanOrEqual(3); // thành phần giao diện ≥ 3:1
      expect(ratio(t.focus!, t.bg!), "focus trên nền").toBeGreaterThanOrEqual(3);
    });
  }
});

describe("logic thuần reconcile (chạy lại trong vm)", () => {
  const ctx: { reconcile: (c: unknown[], i: unknown[], n: number, k: number) => { cards: Array<Record<string, unknown>>; fresh: number[] }; fmtLeft: (n: number) => string; fmtWait: (n: number) => string } = {} as never;
  vm.runInNewContext(`${PAGE_CLIENT_LOGIC};this.reconcile=reconcile;this.fmtLeft=fmtLeft;this.fmtWait=fmtWait`, ctx);
  const it1 = (o: Record<string, unknown> = {}) => ({ id: 1, tool: "Bash", what: "ls", mode: "tap", ...o });
  it("yêu cầu mới → fresh; mode mặc định an toàn là pc", () => {
    const r = ctx.reconcile([], [it1(), { id: 2, tool: "X", what: "y" }], 1000, 8000);
    expect(r.fresh).toEqual([1, 2]);
    expect(r.cards.map((c) => c.mode)).toEqual(["tap", "pc"]);
  });
  it("biến mất → thẻ hết hạn, giữ keepMs rồi xóa", () => {
    let r = ctx.reconcile([], [it1()], 1000, 8000);
    r = ctx.reconcile(r.cards, [], 2000, 8000);
    expect(r.cards[0]!.gone).toBe(true);
    r = ctx.reconcile(r.cards, [], 2000 + 7999, 8000);
    expect(r.cards).toHaveLength(1);
    r = ctx.reconcile(r.cards, [], 2000 + 8000, 8000);
    expect(r.cards).toHaveLength(0);
  });
  it("ttl chỉ được rút ngắn; hết ttl → hết hạn", () => {
    let r = ctx.reconcile([], [it1({ ttl: 5000 })], 1000, 8000);
    expect(r.cards[0]!.until).toBe(6000);
    r = ctx.reconcile(r.cards, [it1({ ttl: 9000 })], 2000, 8000); // làm tươi chậm không "sống lại" thẻ
    expect(r.cards[0]!.until).toBe(6000);
    r = ctx.reconcile(r.cards, [it1({ ttl: 9000 })], 6000, 8000);
    expect(r.cards[0]!.gone).toBe(true);
  });
  it("định dạng thời gian", () => {
    expect(ctx.fmtLeft(65_000)).toBe("1:05");
    expect(ctx.fmtLeft(-5)).toBe("0:00");
    expect(ctx.fmtWait(30_000)).toBe("30 s");
    expect(ctx.fmtWait(120_000)).toBe("2 min");
  });
});
