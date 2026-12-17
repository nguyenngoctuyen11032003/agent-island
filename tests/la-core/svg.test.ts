import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../../src/core/la-svg";
import { LA_LIMITS } from "../../src/core/m9-types";

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const good = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>';
const okv = (s: string) => { const r = sanitizeSvg(s); if (!r.ok) throw new Error(`mong ok: ${r.error.message}`); return r.value; };
const isBad = (s: string) => { const r = sanitizeSvg(s); expect(r.ok).toBe(false); if (!r.ok) expect(r.error.code).toBe("bad_icon"); };

describe("sanitizeSvg: hợp lệ", () => {
  it("tuần tự hóa lại chuẩn và thêm xmlns", () => {
    expect(okv(good)).toBe(`<svg ${NS} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`);
  });
  it("chấp nhận xmlns chuẩn, nháy đơn, khoảng trắng thừa, mọi hình cơ bản", () => {
    const s = `  <svg  ${NS}  viewBox='0 0 10 10' width="24" height="24" >\n <g transform="translate(1,2) rotate(45 5 5)" opacity="0.5">\n<circle cx="5" cy="5" r="4" fill="#f00"/><ellipse cx="1" cy="1" rx="2" ry="3" fill="red"/>\n<rect x="0" y="0" width="5" height="5" rx="1" fill-opacity="0.3"/><line x1="0" y1="0" x2="5" y2="5" stroke-linecap="round"/>\n<polyline points="0,0 5,5 10,0" stroke-linejoin="round"/><polygon points="0 0 5 5 0 5" fill-rule="evenodd" clip-rule="nonzero"/></g></svg>  `;
    const out = okv(s);
    expect(out.startsWith(`<svg ${NS} viewBox="0 0 10 10"`)).toBe(true);
    expect(out).toContain('transform="translate(1 2) rotate(45 5 5)"');
    expect(out).toContain('points="0 0 5 5 10 0"');
    expect(okv(out)).toBe(out); // lũy đẳng
  });
  it("màu: currentColor/none/hex/tên", () => {
    for (const c of ["currentColor", "currentcolor", "none", "#fff", "#FFFF", "#a1b2c3", "#a1b2c3d4", "red", "Blue", "transparent"]) okv(`<svg><path d="M0 0" fill="${c}"/></svg>`);
  });
  it("lũy đẳng và ≤ svgMaxBytes", () => {
    const out = okv(good);
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(LA_LIMITS.svgMaxBytes);
  });
});

describe("sanitizeSvg: SVG độc", () => {
  const cases: Record<string, string> = {
    script: "<svg><script>alert(1)</script></svg>",
    scriptSelf: "<svg><script/></svg>",
    onload: '<svg onload="alert(1)"><path d="M0 0"/></svg>',
    onclick: '<svg><path d="M0 0" onclick="x()"/></svg>',
    onMixedCase: '<svg><path d="M0 0" OnClick="x()"/></svg>',
    href: '<svg><path d="M0 0" href="http://e.com"/></svg>',
    xlinkHref: '<svg><path d="M0 0" xlink:href="#a"/></svg>',
    use: '<svg><use href="#a"/></svg>',
    image: '<svg><image x="0" y="0"/></svg>',
    a: '<svg><a><path d="M0 0"/></a></svg>',
    foreign: "<svg><foreignObject><div/></foreignObject></svg>",
    style: "<svg><style>*{}</style></svg>",
    styleAttr: '<svg><path d="M0 0" style="fill:red"/></svg>',
    animate: '<svg><animate attributeName="x"/></svg>',
    animateTransform: "<svg><animateTransform/></svg>",
    set: "<svg><set/></svg>",
    filter: "<svg><filter/></svg>",
    mask: "<svg><mask/></svg>",
    pattern: "<svg><pattern/></svg>",
    defs: "<svg><defs/></svg>",
    title: "<svg><title>x</title></svg>",
    urlFill: '<svg><path d="M0 0" fill="url(#a)"/></svg>',
    urlUpper: '<svg><path d="M0 0" fill="URL(#a)"/></svg>',
    js: '<svg><path d="M0 0" fill="javascript:alert(1)"/></svg>',
    data: '<svg><path d="M0 0" fill="data:text/html,x"/></svg>',
    doctype: '<!DOCTYPE svg><svg><path d="M0 0"/></svg>',
    entity: '<!DOCTYPE svg [<!ENTITY x "y">]><svg/>',
    cdata: "<svg><![CDATA[x]]></svg>",
    comment: "<svg><!-- x --></svg>",
    pi: '<?xml version="1.0"?><svg/>',
    entityRef: '<svg><path d="M0 0" fill="&#x72;ed"/></svg>',
    entityNamed: '<svg><path d="M0 0" fill="&amp;"/></svg>',
    textInside: "<svg>hello</svg>",
    foreignNs: '<svg xmlns:x="http://evil"><path d="M0 0"/></svg>',
    wrongNs: '<svg xmlns="http://evil.example/svg"><path d="M0 0"/></svg>',
    prefixedEl: "<svg:svg><svg:path/></svg:svg>",
    notSvgRoot: "<g><path d='M0 0'/></g>",
    twoRoots: "<svg/><svg/>",
    trailing: "<svg/>junk",
    unclosed: "<svg><path d='M0 0'/>",
    mismatched: "<svg><g></svg></g>",
    badColor: '<svg><path d="M0 0" fill="notacolor"/></svg>',
    rgbColor: '<svg><path d="M0 0" fill="rgb(1,2,3)"/></svg>',
    badHex: '<svg><path d="M0 0" fill="#ggg"/></svg>',
    hex5: '<svg><path d="M0 0" fill="#12345"/></svg>',
    badTransform: '<svg><path d="M0 0" transform="evil(1)"/></svg>',
    transformUrl: '<svg><path d="M0 0" transform="translate(url(x))"/></svg>',
    dupAttr: '<svg><path d="M0 0" d="M1 1"/></svg>',
    unknownAttr: '<svg><path d="M0 0" foo="1"/></svg>',
    noQuotes: "<svg><path d=M0/></svg>",
    ltInAttr: '<svg><path d="M0<0"/></svg>',
    pathBadChars: '<svg><path d="M0 0 x"/></svg>',
    nonAscii: '<svg><path d="M0 0" fill="rеd"/></svg>',
    controlChar: '<svg><path d="M0\u0001 0"/></svg>',
    noSpaceAttrs: '<svg><path d="M0 0"fill="red"/></svg>',
    opacityRange: '<svg><path d="M0 0" opacity="2"/></svg>',
    negRadius: '<svg><circle r="-1"/></svg>',
    badViewBox: '<svg viewBox="0 0 0 0"/>',
    badUnit: '<svg width="10em"/>',
    expression: '<svg><path d="M0 0" fill="expression(1)"/></svg>',
    empty: "",
    onlyWs: "   ",
    text: "hello",
  };
  for (const [name, svg] of Object.entries(cases)) it(`từ chối: ${name}`, () => isBad(svg));

  it("lồng quá sâu (> 8) bị từ chối, đúng 8 thì qua", () => {
    const nest = (d: number) => "<svg>" + "<g>".repeat(d - 1) + "</g>".repeat(d - 1) + "</svg>";
    okv(nest(8));
    isBad(nest(9));
    isBad(nest(500));
  });
  it("quá 64 nút bị từ chối, đúng 64 thì qua", () => {
    const flat = (n: number) => "<svg>" + '<path d="M0 0"/>'.repeat(n - 1) + "</svg>";
    okv(flat(64));
    isBad(flat(65));
  });
  it("quá svgMaxBytes bị từ chối ngay (không parse)", () => {
    isBad("<svg>" + "<g/>".repeat(1000) + "</svg>");
    isBad("<svg " + "a".repeat(3000) + "/>");
  });
  it("đầu ra không chứa script/on*/href/url(", () => {
    const out = okv(good);
    expect(out).not.toMatch(/<script|\son\w+=|href|url\(|javascript:/i);
  });
  it("không ném với kiểu lạ", () => {
    for (const x of [null, undefined, 5, {}, [], Symbol("x")]) isBad(x as unknown as string);
  });
});

describe("sanitizeSvg: hiệu năng / ReDoS", () => {
  it("chuỗi chuyên gây backtracking trả nhanh", () => {
    const evil = ['<svg><path d="' + "1".repeat(2000), "<svg " + 'a="b" '.repeat(300), "<svg>" + "<".repeat(2000), '<svg><path d="' + "M0 ".repeat(600) + '"/></svg>', "<svg>" + " ".repeat(5000), "1".repeat(1_000_000), "<svg " + "x".repeat(1_000_000)];
    const t0 = performance.now();
    for (const e of evil) sanitizeSvg(e);
    expect(performance.now() - t0).toBeLessThan(500);
  });
  it("đầu vào 1 MB trả nhanh", () => {
    const t0 = performance.now();
    expect(sanitizeSvg("<svg>" + "<g/>".repeat(250_000) + "</svg>").ok).toBe(false);
    expect(performance.now() - t0).toBeLessThan(100);
  });
});
