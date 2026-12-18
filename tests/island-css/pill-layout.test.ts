// Cổng bố cục viên thuốc (UX-C, vùng ux-layout-island): bảo vệ quy tắc "cụm giữa + gap token + vùng đệm cho huy hiệu neo",
// để không quay lại lỗi người dùng báo (hai mục cách xa, dính sát, chấm đè lên huy hiệu).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { noticeHeightFor, permMaxHeightFor, pillHeightFor, readTextScale } from "../../src/renderer/island/text-scale-size";

const ROOT = join(__dirname, "..", "..");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const island = strip(readFileSync(join(ROOT, "src/renderer/island.css"), "utf8"));
// Khối vùng đệm của huy hiệu/chấm neo nằm ở styles/pill-slots.css (lõi island.css không được nhắc lớp của tính năng khác).
const slots = strip(readFileSync(join(ROOT, "src/renderer/styles/pill-slots.css"), "utf8"));
const rules = (css: string) => [...css.matchAll(/([^{}@][^{}]*)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim().replace(/\s+/g, " "), decl: m[2]!.trim() }));
const pillRules = rules(island).filter((r) => /(^|[ ,>+~])\.(pill|pl|pr|pill-count|pill-empty)\b/.test(r.sel));

describe("viên thuốc: quy tắc bố cục chung", () => {
  it("không còn space-between / space-around / space-evenly ở bất kỳ quy tắc nào của viên thuốc (cụm nằm giữa, cách nhau bằng gap)", () => {
    const bad = pillRules.filter((r) => /justify-content:\s*space-(between|around|evenly)/.test(r.decl)).map((r) => r.sel);
    expect(bad).toEqual([]);
  });

  it("không còn phần tử đệm co giãn .pill-gap (CSS lẫn Pill.tsx)", () => {
    expect(island).not.toMatch(/\.pill-gap/);
    expect(readFileSync(join(ROOT, "src/renderer/Pill.tsx"), "utf8")).not.toMatch(/className="pill-gap"/);
  });

  it(".pill căn giữa cụm nội dung và dùng gap theo token --ai-sp-*", () => {
    const decls = pillRules.filter((r) => r.sel === ".pill").map((r) => r.decl).join(";");
    expect(decls).toMatch(/justify-content:\s*center/);
    expect(decls).toMatch(/gap:\s*var\(--ai-sp-\d+\)/);
  });

  it("khoảng cách trong viên thuốc là token: không margin/gap/padding px viết cứng ở .pill .pl .pr .pill-count", () => {
    const bad: string[] = [];
    for (const r of pillRules.filter((q) => !/\.src-ic/.test(q.sel))) for (const d of r.decl.split(";")) {
      const [p, ...v] = d.split(":");
      if (!/^\s*(margin|margin-inline|margin-inline-start|margin-inline-end|margin-left|margin-right|gap|column-gap|padding|padding-inline-end)\s*$/.test(p ?? "")) continue;
      const val = v.join(":").replace(/var\([^)]*\)/g, "");
      if (/\b[1-9]\d*(\.\d+)?px/.test(val)) bad.push(`${r.sel} { ${d.trim()} }`);
    }
    // Ngoại lệ có chủ đích: .pl .src-ic + .src-ic (xếp chồng biểu tượng nguồn, -6px) không nằm trong danh sách vì selector không bắt đầu bằng lớp viên thuốc.
    expect(bad).toEqual([]);
  });

  it("mỗi phần tử neo tuyệt đối đặt trên viên thuốc đều có vùng đệm trong pill-slots.css", () => {
    // Danh sách đã được cấp vùng đệm. Thêm huy hiệu/chấm neo mới (position:absolute, tên chứa -pill hoặc island-rec) phải thêm vùng đệm rồi thêm vào đây.
    const RESERVED = [".inb-pill", ".nte-island-rec", ".lva-pill-prog", ".lva-pill-fill"];
    for (const sel of RESERVED.slice(0, 2)) expect(slots, sel).toContain(`:has(${sel})`);
    expect(slots).toMatch(/:where\(\.island\.pill\) button\.pill \{ padding-inline-end: calc\(/);
    const found = new Set<string>();
    const dir = join(ROOT, "src/renderer/styles");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".css"))) {
      for (const r of rules(strip(readFileSync(join(dir, f), "utf8")))) {
        if (!/position:\s*absolute/.test(r.decl)) continue;
        for (const m of r.sel.matchAll(/\.([\w-]*(?:-pill|island-rec)[\w-]*)/g)) found.add(`.${m[1]}`);
      }
    }
    expect([...found].filter((x) => !RESERVED.includes(x))).toEqual([]);
  });

  it("huy hiệu hộp thư trên viên thuốc rộng cố định (số 9→10 không làm viên thuốc nhảy bề rộng) khớp ô đệm", () => {
    expect(slots).toMatch(/:where\(\.island\.pill\) \.inb-badge\.inb-pill \{ min-width: calc\(var\(--ai-sp-6\) \+ var\(--ai-sp-1\)\)/);
    expect(slots).toMatch(/--pill-slot-badge: calc\(var\(--ai-sp-6\) \+ var\(--ai-sp-1\) \+ var\(--ai-sp-3\)\)/);
  });
});

describe("chiều cao theo cỡ chữ (text-scale-size)", () => {
  it("100% giữ nguyên giá trị gốc; 200% lớn hơn; luôn là số chẵn", () => {
    expect(pillHeightFor(1)).toBe(36);
    expect(noticeHeightFor(1)).toBe(46);
    expect(permMaxHeightFor(1, 900)).toBe(336);
    for (const s of [1, 1.25, 1.5, 1.75, 2]) {
      for (const h of [pillHeightFor(s), noticeHeightFor(s), permMaxHeightFor(s, 900)]) expect(h % 2).toBe(0);
    }
    expect(pillHeightFor(2)).toBeGreaterThan(pillHeightFor(1));
    expect(noticeHeightFor(2)).toBeGreaterThan(noticeHeightFor(1.5));
    expect(permMaxHeightFor(2, 900)).toBeGreaterThan(permMaxHeightFor(1, 900));
  });
  it("hệ số ngoài khoảng / không phải số bị kẹp về 1–2; trần thông báo xin quyền không vượt cửa sổ trừ lề", () => {
    expect(pillHeightFor(5)).toBe(pillHeightFor(2));
    expect(pillHeightFor(0.2)).toBe(36);
    expect(pillHeightFor(Number.NaN)).toBe(36);
    expect(permMaxHeightFor(2, 500)).toBeLessThanOrEqual(476);
    expect(permMaxHeightFor(2, 200)).toBe(336);
  });
  it("readTextScale đọc --ai-text-scale từ <html>, không có thì 1", () => {
    const mk = (v: string) => ({ style: { getPropertyValue: () => v } }) as unknown as HTMLElement;
    expect(readTextScale(mk("1.5"))).toBe(1.5);
    expect(readTextScale(mk(""))).toBe(1);
    expect(readTextScale(mk("9"))).toBe(2);
  });
});
