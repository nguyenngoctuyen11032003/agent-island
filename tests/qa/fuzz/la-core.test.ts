// M11 / 15.1 Fuzz — lõi thuần của Live Activity: la-text, la-schema, la-svg, la-url, la-manifest, la-token (src/core/la-*.ts).
// Bổ sung cho tests/la-core/fuzz.test.ts (đã có ~vài nghìn ca): đây là quy mô lớn hơn + bất biến mạnh hơn + hạn thời gian mỗi ca (ReDoS/treo)
// + bí mật giả sinh lúc chạy gieo vào MỌI trường rồi quét thông báo lỗi. Hạt giống: QA_SEED (mặc định cố định); QA_RUNS nhân quy mô.
import { describe, expect, it } from "vitest";
import { sanitizeSvg } from "../../../src/core/la-svg";
import { validateActivity, type LaValidateCtx } from "../../../src/core/la-schema";
import { cleanText, codePointLength } from "../../../src/core/la-text";
import { byteLength } from "../../../src/core/la-limits";
import { isPublicHostname, slugToId, validateManifest } from "../../../src/core/la-manifest";
import { looksLikeToken, redactTokens } from "../../../src/core/la-token";
import { parseIslandUrl } from "../../../src/core/la-url";
import { LA_ID_RE, LA_LIMITS, LA_PERMISSIONS, LA_URL_HOSTS, type LaPermission } from "../../../src/core/m9-types";
import { forAll, type Gen } from "../_pbt";
import { fakeSecrets, HOSTILE, leakedAny, makeRng, scale, SEED, TimeBudget, type Rng } from "./_lib";

/** QA_ONE=1: chạy đúng 1 ca (dùng để tái hiện một ca lỗi: QA_SEED=<hạt in ra trừ độ lệch của test> QA_ONE=1). */
const N = (n: number): number => (process.env.QA_ONE ? 1 : Math.round(n * scale()));
const NOW = 1_800_000_000_000;

// ───────────────────────── bộ sinh ─────────────────────────
function hostileString(r: Rng, maxLen: number): string {
  const n = r.int(0, maxLen);
  let s = "";
  for (let i = 0; i < n; i++) {
    const k = r.int(0, 9);
    s += k <= 2 ? r.pick(HOSTILE) : k === 3 ? String.fromCharCode(r.int(0, 0xffff)) : k === 4 ? String.fromCodePoint(r.int(0x10000, 0x10ffff)) : k === 5 ? String.fromCharCode(r.int(0, 0x2f)) : k === 6 ? String.fromCharCode(r.int(0x300, 0x36f)) : String.fromCharCode(r.int(0x20, 0x7e));
  }
  return s;
}
const hostile = (maxLen = 40): Gen<string> => ({ gen: (r, size) => hostileString(r, Math.min(maxLen, size * 3 + 2)), shrink: (v) => (v.length ? [v.slice(0, Math.floor(v.length / 2)), v.slice(1), v.slice(0, -1)] : []) });

const WEIRD: Array<() => unknown> = [() => null, () => undefined, () => true, () => 0, () => -1, () => 1, () => 0.5, () => 1e308, () => -1e308, () => NaN, () => Infinity, () => 2 ** 53, () => "", () => "5", () => [], () => {}, () => ({}), () => [[]], () => [{}], () => "x".repeat(70_000)];
function jsonish(r: Rng, depth = 0): unknown {
  const k = r.int(0, depth > 3 ? 4 : 8);
  if (k === 0) return r.pick(WEIRD)();
  if (k === 1) return hostileString(r, 60);
  if (k === 2) return r.next() * 4 - 1;
  if (k === 3) return r.int(-5, 100_000);
  if (k === 4) return r.pick(["progress", "timer", "status", "list", "alert", "low", "high", "run", "private", "ail_x"]);
  if (k <= 6) return Array.from({ length: r.int(0, 6) }, () => jsonish(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = r.int(0, 6); i > 0; i--) o[r.pick(["id", "kind", "title", "subtitle", "items", "label", "value", "actions", "progress", "icon", "endsAt", "expiresIn", "priority", "tone", "privacy", "v", ...HOSTILE.slice(0, 20)])] = jsonish(r, depth + 1);
  return o;
}
function validActivity(r: Rng, sec: string): Record<string, unknown> {
  const kind = r.pick(["progress", "timer", "status", "list", "alert"] as const);
  const a: Record<string, unknown> = { id: `id-${r.int(0, 999)}`, kind, title: `Tiêu đề ${sec}`, expiresIn: r.int(1, 86_400) };
  if (r.bool()) a.subtitle = `phụ đề ${sec}`;
  if (r.bool()) a.progress = r.next();
  if (kind === "timer" || r.bool(0.3)) a.endsAt = r.bool() ? NOW + r.int(0, 1e7) : "2031-05-06T07:08:09+07:00";
  if (kind === "list") a.items = Array.from({ length: r.int(1, 8) }, (_, i) => ({ label: `m${i} ${sec}`, value: `v${i}` }));
  if (r.bool()) a.actions = Array.from({ length: r.int(0, 3) }, (_, i) => ({ id: `act${i}`, label: `Nút ${i}` }));
  if (r.bool()) a.icon = r.pick(["bell", "activity", "<svg viewBox=\"0 0 24 24\"><path d=\"M1 1L5 5\" fill=\"none\" stroke=\"currentColor\"/></svg>"]);
  if (r.bool()) a.priority = r.pick(["low", "normal", "high"]);
  if (r.bool()) a.tone = r.pick(["run", "wait", "done", "warn", "danger", "info"]);
  if (r.bool()) a.privacy = r.pick(["public", "private"]);
  return a;
}
const GRANTS: LaPermission[][] = [[], ["liveActivity.write"], ["liveActivity.write", "actions.callback"], ["liveActivity.write", "priority.high"], [...LA_PERMISSIONS]];
const ctxOf = (g: LaPermission[]): LaValidateCtx => ({ source: "fuzz-plugin", now: NOW, grants: g });

// Các lớp ký tự KHÔNG được còn trong văn bản đã làm sạch.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180f\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2060-\u206f\u2800\u3164\ufe00-\ufe0d\ufeff\uffa0\ufff9-\ufffc\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]|\u{e0000}|[\u{e0001}-\u{e0fff}]/u;

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe(`fuzz la-text (QA_SEED=${SEED})`, () => {
  it("cleanText: không ném, luôn NFC, không còn ký tự điều khiển/bidi/vô hình/surrogate lẻ, không khoảng trắng đôi/đầu/cuối, lũy đẳng — ngẫu nhiên thù địch", async () => {
    const budget = new TimeBudget(50, "cleanText");
    await forAll(hostile(200), (s) => {
      const out = budget.run(() => JSON.stringify(s).slice(0, 200), () => cleanText(s));
      if (typeof out !== "string") throw new Error("không trả chuỗi");
      if (FORBIDDEN_CHARS.test(out)) throw new Error(`còn ký tự cấm: ${JSON.stringify(out).slice(0, 80)}`);
      if (out !== out.normalize("NFC")) throw new Error("không NFC");
      if (/ {2}/.test(out) || out !== out.trim()) throw new Error("khoảng trắng thừa");
      if (cleanText(out) !== out) throw new Error(`không lũy đẳng: ${JSON.stringify(out).slice(0, 60)} → ${JSON.stringify(cleanText(out)).slice(0, 60)}`);
      if (out.length > s.length * 3 + 3) throw new Error("nở bất thường");
    }, { runs: N(6000), seed: SEED, name: "cleanText" });
    console.log(`[fuzz-la] ${budget.summary()}`);
  });

  it("cleanText: emoji ZWJ/VS16/cờ/da và chữ có dấu tiếng Việt được giữ nguyên; dấu tổ hợp bị chặn ở 3; không ném với non-string", () => {
    for (const e of ["👨‍👩‍👧‍👦", "🏳️‍🌈", "👍🏽", "🇻🇳", "❤️", "Việt Nam đẹp quá 🎉", "ệ", "Ặ", "e\u0301\u0302\u0303", "日本語", "한국어", "العربية"]) expect(cleanText(e), e).toBe(e.normalize("NFC"));
    expect(codePointLength(cleanText("a" + "\u0301".repeat(50)))).toBeLessThanOrEqual(4);
    for (const v of [null, undefined, 5, {}, [], Symbol.iterator, true] as unknown[]) expect(cleanText(v as string)).toBe("");
  });

  it("TÁI HIỆN LỖI: U+0344 nở thành 2 dấu khi NFC → trước đây cleanText không lũy đẳng và vượt trần 3 dấu liên tiếp", () => {
    for (const input of ["a" + "\u0344".repeat(3), "\u0367\u0351\u0344\u200e\u001b\u00eb\u0301", "x\u0344\u0344\u0344\u0344\u0344"]) {
      const o = cleanText(input);
      expect(cleanText(o), JSON.stringify(input)).toBe(o);
      expect(/\p{M}{4,}/u.test(o), "không được còn quá 3 dấu tổ hợp liên tiếp: " + JSON.stringify(o)).toBe(false);
    }
  });

  it("cleanText/codePointLength/byteLength trên chuỗi 1 MB thù địch: tuyến tính, mỗi ca ≤ hạn", () => {
    const budget = new TimeBudget(3000, "chuỗi 1 MB");
    const M = 1_000_000;
    const shapes: Array<[string, string]> = [
      ["dấu tổ hợp", "a" + "\u0301".repeat(M)], ["khoảng trắng", " ".repeat(M)], ["xen khoảng trắng/chữ", "a ".repeat(M / 2)], ["ZWJ", "\u200d".repeat(M)], ["bidi", "\u202e".repeat(M)],
      ["surrogate lẻ", "\ud800".repeat(M)], ["cặp surrogate", "😀".repeat(M / 2)], ["điều khiển", "\u0000".repeat(M)], ["NFC nặng", "\u1100\u1161\u11a8".repeat(M / 3)], ["Hangul/Latin xen", "ǅ\u0344".repeat(M / 2)],
      ["ZWNJ giữa chữ", "a\u200cb".repeat(M / 3)], ["tag chars", "\u{e0041}".repeat(M / 2)], ["CRLF", "\r\n".repeat(M / 2)], ["ngẫu nhiên", hostileString(makeRng(SEED), 5000).repeat(200)],
    ];
    for (const [name, s] of shapes) {
      const out = budget.run(`cleanText ${name}`, () => cleanText(s));
      expect(out.length, name).toBeLessThanOrEqual(s.length * 3 + 3);
      budget.run(`codePointLength ${name}`, () => codePointLength(s));
      expect(budget.run(`byteLength ${name}`, () => byteLength(s)), name).toBe(new TextEncoder().encode(s).length);
    }
    console.log(`[fuzz-la] ${budget.summary()}`);
  });

  it("byteLength khớp TextEncoder với mọi chuỗi (kể cả surrogate lẻ)", async () => {
    await forAll(hostile(120), (s) => { if (byteLength(s) !== new TextEncoder().encode(s).length) throw new Error("lệch"); }, { runs: N(4000), seed: SEED + 1, name: "byteLength" });
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz la-schema — validateActivity", () => {
  const checkOk = (a: ReturnType<typeof validateActivity> & { ok: true }, g: LaPermission[]): void => {
    const v = a.value;
    if (!LA_ID_RE.test(v.id)) throw new Error("id sai");
    if (v.source !== "fuzz-plugin") throw new Error("source bị ghi đè");
    if (v.title.length === 0 || codePointLength(v.title) > LA_LIMITS.titleMax || cleanText(v.title) !== v.title) throw new Error("title sai");
    if (v.subtitle !== undefined && (codePointLength(v.subtitle) > LA_LIMITS.subtitleMax || cleanText(v.subtitle) !== v.subtitle)) throw new Error("subtitle sai");
    if (v.progress !== undefined && !(v.progress >= 0 && v.progress <= 1)) throw new Error("progress ngoài 0..1");
    if (v.endsAt !== undefined && !(Number.isFinite(v.endsAt) && v.endsAt >= 0)) throw new Error("endsAt sai");
    if (v.actions.length > LA_LIMITS.maxActions || (!g.includes("actions.callback") && v.actions.length > 0)) throw new Error("actions sai/không có quyền");
    if (v.priority === "high" && !g.includes("priority.high")) throw new Error("priority high không có quyền");
    if (v.items && (v.items.length < 1 || v.items.length > LA_LIMITS.maxListItems)) throw new Error("items sai số lượng");
    if (v.kind !== "list" && v.items !== undefined) throw new Error("items ở loại khác list");
    if (v.kind === "timer" && v.endsAt === undefined) throw new Error("timer thiếu endsAt");
    const life = v.expiresAt - v.updatedAt;
    if (!(life >= 1000 && life <= LA_LIMITS.maxExpiresInSec * 1000)) throw new Error("hạn sống ngoài khoảng");
    if (v.icon && "svg" in v.icon) { const s = sanitizeSvg(v.icon.svg); if (!s.ok || s.value !== v.icon.svg) throw new Error("svg trong activity không lũy đẳng"); }
    if (v.icon && "name" in v.icon && !/^[a-z][a-z0-9-]{0,31}$/.test(v.icon.name)) throw new Error("tên icon sai");
    if (JSON.stringify(v).includes("\u0000")) throw new Error("NUL trong kết quả");
  };

  it("ngẫu nhiên hoàn toàn + biến dị từ activity hợp lệ (đủ quyền khác nhau): không ném, không bao giờ 'internal', kết quả hợp lệ thỏa mọi bất biến, thông báo lỗi không chứa nội dung", async () => {
    const budget = new TimeBudget(60, "validateActivity");
    const stats = { ok: 0, err: 0 };
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const S = fakeSecrets(r);
      const g = r.pick(GRANTS);
      let input: unknown;
      const mode = r.int(0, 5);
      if (mode === 0) input = jsonish(r);
      else {
        const a = validActivity(r, S.sk);
        const keys = Object.keys(a);
        if (mode === 1) a[r.pick(keys)] = jsonish(r, 2);
        else if (mode === 2) delete a[r.pick(keys)];
        else if (mode === 3) a[S.aws] = r.pick(WEIRD)();               // khóa lạ mang bí mật
        else if (mode === 4) { a[r.pick(["title", "subtitle", "id", "kind", "tone", "priority", "privacy", "icon", "endsAt"])] = S.sk + hostileString(r, 30); }
        else for (let i = r.int(1, 3); i > 0; i--) a[r.pick(keys)] = jsonish(r, 2);
        input = a;
      }
      const res = budget.run(() => `#${n} ${JSON.stringify(input)?.slice(0, 160)}`, () => validateActivity(input, ctxOf(g)));
      if (res.ok) { stats.ok++; checkOk(res, g); return; }
      stats.err++;
      if (res.error.code === "internal") throw new Error(`mã 'internal' với đầu vào JSON: ${JSON.stringify(input)?.slice(0, 160)}`);
      const wire = JSON.stringify(res.error);
      const leaked = leakedAny(wire, S.all); // gồm cả khóa bí mật dùng làm TÊN KHÓA lạ (field của lỗi)
      if (leaked.length) throw new Error(`lỗi chứa nội dung gieo vào: ${leaked.join(",")} → ${wire.slice(0, 120)}`);
      if (res.error.message.length > 200) throw new Error("thông báo lỗi dài bất thường");
    }, { runs: N(12_000), seed: SEED + 10, name: "validateActivity" });
    expect(stats.ok, "phải có cả ca hợp lệ").toBeGreaterThan(300);
    expect(stats.err).toBeGreaterThan(300);
    console.log(`[fuzz-la] ${budget.summary()}; hợp lệ ${stats.ok}, bị từ chối ${stats.err}`);
  });

  it("ma trận trường × giá trị sai kiểu × quyền: không ném, không 'internal', bị từ chối đúng mã (bad_schema/too_large/forbidden/bad_icon)", () => {
    const keys = ["v", "id", "kind", "title", "subtitle", "icon", "progress", "endsAt", "items", "actions", "priority", "tone", "expiresIn", "privacy", "source", "createdAt", "__proto__", "constructor"];
    const vals: Array<[string, unknown]> = [
      ["null", null], ["true", true], ["0", 0], ["-1", -1], ["1.5", 1.5], ["NaN→null", null], ["1e308", 1e308], ["2^53", 2 ** 53], ["rỗng", ""], ["dài 70000", "x".repeat(70_000)], ["[]", []], ["[[]]", [[]]], ["{}", {}], ["lồng 7", { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } }],
      ["mảng 3000", Array.from({ length: 3000 }, (_, i) => i)], ["__proto__", JSON.parse('{"__proto__":{"x":1}}')], ["unicode", "\u202e\ud800\u0000"], ["svg", "<svg onload=alert(1)>"], ["mảng items dài 9", Array.from({ length: 9 }, () => ({ label: "a" }))],
      ["actions 4", Array.from({ length: 4 }, (_, i) => ({ id: "a" + i, label: "x" }))], ["ISO tương lai xa", "9999-12-31T23:59:59Z"], ["ISO lạ", "2026-02-30"], ["epoch âm", -1], ["epoch lớn", 8.64e15 + 1],
    ];
    const bad: string[] = [];
    const budget = new TimeBudget(60, "ma trận activity");
    let n = 0;
    for (const g of GRANTS) for (const k of keys) for (const [name, v] of vals) {
      const a: Record<string, unknown> = { id: "a1", kind: "list", title: "T", items: [{ label: "x" }], expiresIn: 60 };
      Object.defineProperty(a, k, { value: v, enumerable: true, writable: true, configurable: true }); // defineProperty để "__proto__" thành khóa sở hữu như JSON.parse
      const res = budget.run(`${g.length} quyền, ${k}=${name}`, () => validateActivity(a, ctxOf(g)));
      n++;
      if (!res.ok && res.error.code === "internal") bad.push(`${k}=${name}: internal`);
      if (!res.ok && !["bad_schema", "too_large", "forbidden", "bad_icon", "unsupported_version"].includes(res.error.code)) bad.push(`${k}=${name}: mã ${res.error.code}`);
      if (res.ok) checkOk(res, g);
    }
    expect(bad).toEqual([]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    console.log(`[fuzz-la] ${budget.summary()} (${n} ca)`);
  });

  it("khổng lồ/độc: chuỗi 1 MB, 100k mục, lồng 20k tầng, vòng tham chiếu, getter ném, BigInt/Symbol/hàm, mảng thưa 4 tỷ, toJSON — luôn trả LaResult nhanh", () => {
    const budget = new TimeBudget(250, "activity độc");
    const base = (): Record<string, unknown> => ({ id: "a1", kind: "status", title: "T", expiresIn: 60 });
    const deep = (n: number): unknown => { let o: unknown = "x"; for (let i = 0; i < n; i++) o = [o]; return o; };
    const cyc: Record<string, unknown> = base(); cyc.self = cyc;
    const getter = base(); Object.defineProperty(getter, "subtitle", { enumerable: true, get() { throw new Error("getter"); } });
    const cases: Array<[string, unknown]> = [
      ["title 1 MB", { ...base(), title: "x".repeat(1_000_000) }], ["title 1 MB điều khiển", { ...base(), title: "\u0000".repeat(1_000_000) }], ["subtitle ZWSP 190k", { ...base(), subtitle: "\u200b".repeat(190_000) }],
      ["items 100k", { ...base(), kind: "list", items: Array.from({ length: 100_000 }, () => ({ label: "a" })) }], ["lồng 20k", { ...base(), title: deep(20_000) }], ["lồng 20k ở items", { ...base(), kind: "list", items: deep(20_000) }],
      ["vòng tham chiếu", cyc], ["getter ném", getter], ["BigInt", { ...base(), progress: 1n }], ["Symbol", { ...base(), title: Symbol("x") }], ["hàm", { ...base(), title: () => 1 }],
      ["mảng thưa 4 tỷ", { ...base(), kind: "list", items: new Array(4_000_000_000 - 1) }], ["mảng thưa 1e6 có 1 phần tử", { ...base(), kind: "list", items: Object.assign(new Array(1_000_000), { 0: { label: "a" } }) }],
      ["toJSON", { ...base(), toJSON() { throw new Error("x"); } }], ["khóa 1 MB", { ...base(), ["k".repeat(1_000_000)]: 1 }], ["20k khóa", Object.fromEntries(Array.from({ length: 20_000 }, (_, i) => [`k${i}`, i]))],
      ["Date", new Date()], ["Map", new Map()], ["class", new (class X { id = "a1"; kind = "status"; title = "T"; expiresIn = 60; })()], ["mảng", [base()]], ["chuỗi JSON", JSON.stringify(base())], ["null proto", Object.assign(Object.create(null), base())],
      ["Proxy ném", new Proxy({}, { getPrototypeOf() { throw new Error("trap"); }, ownKeys() { throw new Error("trap"); }, get() { throw new Error("trap"); } })],
      ["số xấu ở progress", { ...base(), progress: -0 }], ["expiresIn 1e21", { ...base(), expiresIn: 1e21 }],
    ];
    for (const [name, input] of cases) {
      const res = budget.run(name, () => validateActivity(input, ctxOf([...LA_PERMISSIONS])));
      expect(typeof res.ok, name).toBe("boolean");
      if (name === "null proto") expect(res.ok, name).toBe(true);
      if (["title 1 MB", "title 1 MB điều khiển", "items 100k", "khóa 1 MB", "20k khóa", "mảng thưa 4 tỷ"].includes(name)) expect(res.ok, name).toBe(false);
    }
    console.log(`[fuzz-la] ${budget.summary()}`);
  });

  it("ctx.previous giữ createdAt; ctx lỗi/quyền thiếu/thân không phải object luôn là lỗi có mã, không ném", () => {
    const a = { id: "a1", kind: "status", title: "T", expiresIn: 60 };
    const r1 = validateActivity(a, { ...ctxOf([...LA_PERMISSIONS]), previous: { createdAt: 5 } as never });
    expect(r1.ok && r1.value.createdAt).toBe(5);
    for (const c of [undefined, null, {}, { source: 1, now: 1, grants: [] }, { source: "x", now: NaN, grants: [] }, { source: "x", now: 1, grants: "liveActivity.write" }] as unknown[]) expect(() => validateActivity(a, c as never)).not.toThrow();
    for (const x of [null, undefined, 5, "x", [], true, () => 1]) { const r = validateActivity(x, ctxOf([...LA_PERMISSIONS])); expect(r.ok).toBe(false); }
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
const SVG_OK = [
  `<svg viewBox="0 0 24 24"><path d="M1 1L5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>`,
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="#fff" opacity="0.5"><circle cx="12" cy="12" r="5"/><rect x="1" y="1" width="4" height="4" rx="1"/></g></svg>`,
  `<svg viewBox="0 0 10 10"><polygon points="0,0 10,0 5,10" fill="red"/><line x1="0" y1="0" x2="1" y2="1" stroke="#abc"/><ellipse cx="1" cy="1" rx="2" ry="3"/><polyline points="1 1 2 2"/></svg>`,
  `<svg viewBox="0 0 24 24"><g transform="translate(1 2) rotate(45)"><path d="M0 0h4v4z"/></g></svg>`,
];
const SVG_EVIL = [
  `<svg><script>alert(1)</script></svg>`, `<svg onload="alert(1)"></svg>`, `<svg><g onclick="x"/></svg>`, `<svg><a xlink:href="javascript:alert(1)"><circle r="1"/></a></svg>`, `<svg><use href="#a"/></svg>`, `<svg><image href="http://e/x.png"/></svg>`,
  `<svg><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject></svg>`, `<svg><style>*{background:url(http://e)}</style></svg>`, `<svg><path d="M0 0" style="fill:url(http://e)"/></svg>`, `<svg><animate attributeName="href" values="javascript:alert(1)"/></svg>`,
  `<svg><set attributeName="onmouseover" to="alert(1)"/></svg>`, `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>`, `<svg>&#x3c;script&#x3e;</svg>`, `<svg><![CDATA[<script>]]></svg>`, `<?xml version="1.0"?><svg/>`,
  `<svg><!-- c --></svg>`, `<svg><path d="M0 0" fill="url(#a)"/></svg>`, `<svg><path d="M0 0" fill="javascript:alert(1)"/></svg>`, `<svg><path d="M0 0" fill="data:image/svg+xml;base64,AAAA"/></svg>`, `<SVG><SCRIPT>alert(1)</SCRIPT></SVG>`,
  `<svg><scr<script>ipt>alert(1)</scr</script>ipt></svg>`, `<svg><path d=M0 0/></svg>`, `<svg><path d='M0 0' d='M1 1'/></svg>`, `<svg><path/ d="x"/></svg>`, `<svg><iframe src="javascript:1"/></svg>`, `<svg><embed src="x"/></svg>`, `<svg><object data="x"/></svg>`,
  `<svg><filter id="f"><feImage href="x"/></filter></svg>`, `<svg><mask><circle r="1"/></mask></svg>`, `<svg><pattern id="p"/></svg>`, `<svg><defs><g/></defs></svg>`, `<svg><text>hi</text></svg>`, `<svg><switch/></svg>`, `<svg xmlns:x="http://evil"><g/></svg>`,
  `<svg><g>` + "<g>".repeat(20) + "</g>".repeat(21) + `</svg>`, `<svg>` + "<g/>".repeat(70) + `</svg>`, `<svg>text</svg>`, `<svg></svg><svg></svg>`, `<svg></g></svg>`, `<svg><g></svg>`, `<svg`, `<svg>`, `</svg>`, ``, `   `, `<svg viewBox="0 0 24 24" ` + `a="1" `.repeat(50) + `/>`,
  `<svg><path d="M0 0" onload=alert(1) /></svg>`, `<svg><path d="M0 0"\u0000onload="1"/></svg>`, `<svg><path d="M0 0" xlink:href="x"/></svg>`, `<svg width="1e999"/>`, `<svg width="--1"/>`, `<svg viewBox="0 0 1e400 1"/>`, `<svg><path d="é"/></svg>`, `<svg title="😀"/>`,
  `<svg><path d="M0 0" fill="expression(alert(1))"/></svg>`, `<svg><path d="M0 0" fill="#12"/></svg>`, `<svg><g transform="evil(1)"/></svg>`, `<svg><g transform="translate(1,2,3)"/></svg>`, `<svg><g transform="translate(javascript:1)"/></svg>`,
  `<svg><path d="M0 0" opacity="2"/></svg>`, `<svg><path d="M0 0" stroke-linecap="square;fill:red"/></svg>`, `<svg/>\u0000`, `<svg><path d="M 0 0 L 1 1" /></svg ><svg/>`,
];
const strictSvg = (out: string): string | null => {
  if (!out.startsWith("<svg ") || !out.endsWith("</svg>") && !out.endsWith("/>")) return "không bắt đầu bằng <svg";
  // eslint-disable-next-line no-control-regex
  if (/[^\x20-\x7e]/.test(out)) return "ký tự ngoài ASCII in được";
  if (Buffer.byteLength(out) > LA_LIMITS.svgMaxBytes) return "vượt 2048 byte";
  if (/<script|<style|<foreignobject|<image|<use\b|<a\b|<animate|<set\b|<filter|<mask|<pattern|<defs|<text|<iframe|<embed|<object|<switch|<!|<\?|&|javascript:|data:|url\(|expression\(|@import|xlink|href|\bon[a-z]+\s*=/i.test(out)) return "chứa thành phần cấm";
  for (const m of out.matchAll(/<\/?([A-Za-z][A-Za-z0-9]*)/g)) if (!["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon"].includes(m[1]!)) return `phần tử lạ ${m[1]}`;
  for (const m of out.matchAll(/ ([A-Za-z:-]+)="/g)) if (!["xmlns", "viewBox", "width", "height", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "fill-opacity", "stroke-opacity", "fill-rule", "clip-rule", "transform", "d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "points"].includes(m[1]!)) return `thuộc tính lạ ${m[1]}`;
  return null;
};
function mutateSvg(r: Rng, s: string): string {
  const evilBits = ["<script>alert(1)</script>", " onload=\"x\"", " href=\"javascript:1\"", "&#60;", "<!--", "<![CDATA[", " style=\"x\"", "url(#a)", "<use/>", "\u0000", "é", " xlink:href=\"x\"", "<foreignObject/>", "<style>", "javascript:", "data:", "expression(", "<?x", "<!DOCTYPE"];
  let t = s;
  for (let i = r.int(1, 4); i > 0; i--) {
    const k = r.int(0, 9), p = r.int(0, t.length);
    if (k === 0) t = t.slice(0, p) + r.pick(evilBits) + t.slice(p);
    else if (k === 1) t = t.slice(0, p) + t.slice(p + r.int(1, 6));
    else if (k === 2) t = t.slice(0, p) + t.slice(p, p + r.int(1, 12)) + t.slice(p);
    else if (k === 3) t = t.replace(/"/g, r.pick(["'", "", "\"\""]));
    else if (k === 4) t = t.slice(0, p) + String.fromCharCode(r.int(0, 255)) + t.slice(p);
    else if (k === 5) t = t.replace(/[a-z]+/, (m) => m.toUpperCase());
    else if (k === 6) t = t.replace(/ /, r.pick(["\n", "\t", "\r\n", "  ", "/", ""]));
    else if (k === 7) t = t.replace(/>/, r.pick(["/>", " >", "\n>", ">>", ""]));
    else if (k === 8) t = t.slice(0, p) + " " + r.pick(["fill", "d", "r", "width", "viewBox", "transform", "points"]) + "=\"" + hostileString(r, 12) + "\"" + t.slice(p);
    else t = t.replace(/<\/?[a-z]+/, (m) => m + r.pick(["", "x", "\u0000", ":a"]));
  }
  return t;
}

describe("fuzz la-svg — sanitizeSvg", () => {
  it("kho vector XSS/độc (≈ 65): TẤT CẢ bị từ chối; SVG hợp lệ chuẩn được nhận và lũy đẳng", () => {
    const budget = new TimeBudget(20, "svg corpus");
    const leaks = SVG_EVIL.filter((s) => budget.run(s.slice(0, 40), () => sanitizeSvg(s)).ok);
    expect(leaks, "vector độc lọt qua").toEqual([]);
    for (const s of SVG_OK) {
      const a = sanitizeSvg(s);
      expect(a.ok, s).toBe(true);
      if (a.ok) { expect(strictSvg(a.value)).toBeNull(); const b = sanitizeSvg(a.value); expect(b.ok && b.value).toBe(a.value); }
    }
    for (const x of [null, undefined, 5, {}, [], true] as unknown[]) expect(sanitizeSvg(x as string).ok).toBe(false);
  });

  it("biến dị 20.000 ca từ SVG hợp lệ + vector độc: nếu được nhận thì đầu ra qua bộ kiểm độc lập (chỉ phần tử/thuộc tính cho phép, ASCII, ≤ 2 KB), lũy đẳng; mỗi ca ≤ hạn", async () => {
    const budget = new TimeBudget(25, "sanitizeSvg");
    let accepted = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const input = mutateSvg(r, r.bool(0.8) ? r.pick(SVG_OK) : r.pick(SVG_EVIL));
      const res = budget.run(() => JSON.stringify(input).slice(0, 200), () => sanitizeSvg(input));
      if (!res.ok) { if (res.error.code !== "bad_icon") throw new Error(`mã lỗi ${res.error.code}`); return; }
      accepted++;
      const why = strictSvg(res.value);
      if (why) throw new Error(`đầu ra không qua kiểm độc lập (${why}): ${res.value.slice(0, 160)} ← ${JSON.stringify(input).slice(0, 160)}`);
      const again = sanitizeSvg(res.value);
      if (!again.ok || again.value !== res.value) throw new Error("không lũy đẳng");
    }, { runs: N(20_000), seed: SEED + 20, name: "sanitizeSvg" });
    expect(accepted, "phải có ca được nhận").toBeGreaterThan(200);
    console.log(`[fuzz-la] ${budget.summary()}; được nhận ${accepted}`);
  });

  it("đầu vào cực đoan trong giới hạn 2 KB và ngoài giới hạn (đến 5 MB): từ chối/nhận nhanh, không treo (ReDoS/tuyến tính)", () => {
    const budget = new TimeBudget(40, "svg cực đoan");
    const huge: Array<[string, string]> = [
      ["5 MB", "<svg>" + "<g/>".repeat(1_250_000) + "</svg>"], ["5 MB a", "a".repeat(5_000_000)], ["2 KB lồng 8", "<svg>" + "<g>".repeat(8) + "</g>".repeat(8) + "</svg>"],
      ["d 2 KB số", `<svg><path d="${"1.1.1.1.".repeat(250)}"/></svg>`], ["d dấu trừ", `<svg><path d="${"-".repeat(2000)}"/></svg>`], ["d 1e", `<svg><path d="${"1e".repeat(1000)}"/></svg>`], ["points dài", `<svg><polygon points="${"1,".repeat(1000)}"/></svg>`],
      ["points 300 số", `<svg><polygon points="${"1 ".repeat(300)}"/></svg>`], ["transform lặp", `<svg><g transform="${"translate(1) ".repeat(150)}"/></svg>`], ["khoảng trắng 2 KB", "<svg" + " ".repeat(2000) + "/>"],
      ["thuộc tính lặp 2 KB", `<svg ${"fill=\"red\" ".repeat(170)}/>`], ["tên dài", "<svg " + "a".repeat(2000) + "=\"1\"/>"], ["'<' lặp", "<".repeat(2040)], ["viewBox số dài", `<svg viewBox="${"9".repeat(400)} 0 1 1"/>`],
      ["64 nút", "<svg>" + "<circle r=\"1\"/>".repeat(63) + "</svg>"], ["65 nút", "<svg>" + "<g/>".repeat(64) + "</svg>"], ["màu", `<svg fill="#${"f".repeat(2000)}"/>`], ["màu tên dài", `<svg fill="${"a".repeat(2000)}"/>`],
    ];
    for (const [name, s] of huge) budget.run(name, () => sanitizeSvg(s));
    expect(sanitizeSvg("<svg>" + "<g/>".repeat(64) + "</svg>").ok).toBe(false);
    console.log(`[fuzz-la] ${budget.summary()}`);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz la-url — parseIslandUrl", () => {
  const canon = (h: string, a?: string): string => `island://${h}${a ? `/${a}` : ""}`;
  it("kho URL nguy hiểm: mọi mục đều bị từ chối", () => {
    const evil = [
      "javascript:alert(1)", "file:///c:/windows/system32", "http://evil.example", "https://evil.example/", "island:/open/x", "island:open/x", "island//open/x", "island://", "island:///open/x", "island://open", "island://open/", "island://open//x", "island://open/x/",
      "island://open/x/y", "island://open/..", "island://open/.", "island://open/%2e%2e", "island://open/a%2fb", "island://open/x?y=1", "island://open/x#y", "island://open/x@evil", "island://user:pw@open/x", "island://open:80/x", "island://open/x\\y",
      "island://open/x\n", "island://open/x\r\nHost: evil", "island://open/x ", " island://open/x", "island://open/ x", "island://open/x\u0000", "island://open/\u202esettings", "island://open/é", "island://open/設定", "island://ореn/x", "іsland://open/x",
      "ｉｓｌａｎｄ://open/x", "island://OPEN/UPPER", "island://open/-x", "island://open/1x", "island://open/" + "a".repeat(33), "island://activity/" + "a".repeat(65), "island://activity/.x", "island://activity/-x", "island://activity/a b", "island://activity/a/b",
      "island://focus/x", "island://focus/", "island://unknown/x", "island://exec/calc", "island://shell/cmd", "island://open/settings;calc", "island://open/settings&x", "island://open/settings|x", "island://open/$(id)", "island://open/`id`", "island://" + "a".repeat(300), "x".repeat(1_000_000),
      "island://activity/%41", "island://activity/a%00", "island://open/%00", "island://open/%", "ISLAND:/open/x", "island://open\u2215x", "island://open/x\u2028",
    ];
    const budget = new TimeBudget(5, "island url");
    const bad = evil.filter((u) => budget.run(u.slice(0, 40), () => parseIslandUrl(u)).ok);
    expect(bad).toEqual([]);
    for (const [u, host, arg] of [["island://focus", "focus"], ["ISLAND://FOCUS", "focus"], ["island://open/settings", "open", "settings"], ["Island://Open/tab-1", "open", "tab-1"], ["island://activity/a1.b:c_d-e", "activity", "a1.b:c_d-e"]] as const) {
      const r = parseIslandUrl(u);
      expect(r.ok, u).toBe(true);
      if (r.ok) { expect(r.value.host).toBe(host); expect(r.value.arg).toBe(arg); }
    }
    for (const x of [null, undefined, 5, {}, []] as unknown[]) expect(parseIslandUrl(x as string).ok).toBe(false);
  });

  it("ngẫu nhiên + biến dị 15.000 ca: được nhận ⇒ đúng dạng chuẩn island://host[/arg] (chỉ ASCII in được, host trong danh sách, arg khớp), phân tích lại dạng chuẩn cho cùng kết quả", async () => {
    const seeds = ["island://open/settings", "island://activity/abc-1", "island://focus", "ISLAND://Open/x"];
    let accepted = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      let u = r.bool(0.7) ? r.pick(seeds) : "island://" + r.pick([...LA_URL_HOSTS]) + "/" + hostileString(r, 20);
      for (let i = r.int(0, 3); i > 0; i--) { const p = r.int(0, u.length); u = r.pick([() => u.slice(0, p) + hostileString(r, 4) + u.slice(p), () => u.slice(0, p) + u.slice(p + 1), () => u.slice(0, p) + "/" + u.slice(p), () => u.toUpperCase(), () => u + hostileString(r, 3)])(); }
      const res = parseIslandUrl(u);
      if (!res.ok) return;
      accepted++;
      // eslint-disable-next-line no-control-regex
      if (/[^\x21-\x7e]/.test(u)) throw new Error("nhận URL có ký tự ngoài ASCII in được");
      if (!(LA_URL_HOSTS as readonly string[]).includes(res.value.host)) throw new Error("host ngoài danh sách");
      if (res.value.host === "focus" ? res.value.arg !== undefined : typeof res.value.arg !== "string") throw new Error("arg sai");
      const c = canon(res.value.host, res.value.arg);
      if (c.toLowerCase() !== u.toLowerCase().replace(/^island:\/\/[a-z]+/, (m) => m) && !u.toLowerCase().startsWith("island://")) throw new Error("không phải dạng island://");
      const again = parseIslandUrl(c);
      if (!again.ok || again.value.host !== res.value.host || again.value.arg !== res.value.arg) throw new Error("dạng chuẩn không cho cùng kết quả");
    }, { runs: N(15_000), seed: SEED + 30, name: "parseIslandUrl" });
    expect(accepted).toBeGreaterThan(500);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════
describe("fuzz la-manifest + la-token", () => {
  const goodManifest = (): Record<string, unknown> => ({ name: "my-plugin", displayName: "Của tôi", version: "1.2.3", author: "Tác giả", description: "Mô tả", permissions: ["liveActivity.write"], network: ["api.example.com"] });

  it("isPublicHostname: kho tên máy nội bộ/IP/dạng lạ đều bị từ chối; tên công khai hợp lệ được nhận; ngẫu nhiên không ném và nếu nhận thì đúng định dạng", async () => {
    const no = ["localhost", "127.0.0.1", "[::1]", "::1", "169.254.169.254", "10.0.0.1", "192.168.1.1", "0.0.0.0", "metadata.google.internal", "foo.local", "foo.internal", "foo.localhost", "foo.lan", "foo.home", "foo.corp", "a.arpa", "0x7f.1", "2130706433", "1.1.1.1", "a.b", "evil.com.", "EVIL.com", "evil.com:80", "evil.com/path", "user@evil.com", "*.evil.com", "evil..com", "-evil.com", "evil-.com", ".evil.com", "例え.jp", "xn--.com1", "a_b.com", "a.com\n", "a.com\u0000", "a.com ", " a.com", "a.b.example", "a.c0m", "a.123", "".padEnd(300, "a.") + "com", "a".repeat(64) + ".com", ""];
    for (const h of no) expect(isPublicHostname(h), JSON.stringify(h)).toBe(false);
    for (const h of ["api.example.com", "a-b.co", "sub.domain.example.org", "xn--e1afmkfd.xn--p1ai", "x.io", "api.github.com"]) expect(isPublicHostname(h), h).toBe(true);
    const budget = new TimeBudget(5, "isPublicHostname");
    await forAll(hostile(80), (s) => {
      const v = budget.run(() => JSON.stringify(s), () => isPublicHostname(s.toLowerCase()));
      if (v && !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(s.toLowerCase())) throw new Error("nhận tên sai định dạng");
    }, { runs: N(6000), seed: SEED + 40, name: "isPublicHostname" });
  });

  it("validateManifest: ngẫu nhiên + biến dị 10.000 ca không ném/không 'internal'; lỗi không chứa nội dung/bí mật gieo vào; hợp lệ thì thỏa giới hạn", async () => {
    const budget = new TimeBudget(40, "validateManifest");
    let ok = 0;
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const S = fakeSecrets(r);
      let input: unknown;
      const mode = r.int(0, 5);
      const m = goodManifest();
      if (mode === 0) input = jsonish(r);
      else {
        if (mode === 1) m[r.pick(Object.keys(m))] = jsonish(r, 2);
        else if (mode === 2) delete m[r.pick(Object.keys(m))];
        else if (mode === 3) m[S.aws] = S.sk;
        else if (mode === 4) { m[r.pick(["name", "displayName", "author", "description", "version"])] = S.sk + hostileString(r, 20); m.network = [S.gh + ".com", ...(r.bool() ? ["ok.example.com"] : [])]; }
        else { m.network = Array.from({ length: r.int(0, 10) }, () => r.pick(["api.example.com", "Evil.COM", "x.y", "127.0.0.1", hostileString(r, 12), S.sk])); m.permissions = Array.from({ length: r.int(0, 10) }, () => r.pick([...LA_PERMISSIONS, "root", "", 5 as unknown as string])); }
        input = r.bool(0.3) ? JSON.stringify(m) : m;
      }
      const res = budget.run(() => `#${n}`, () => validateManifest(input));
      if (res.ok) {
        ok++;
        const v = res.value;
        if (!/^[a-z][a-z0-9-]{1,31}$/.test(v.name) || v.permissions.length > 8 || (v.network?.length ?? 0) > 8) throw new Error("manifest hợp lệ vi phạm giới hạn");
        for (const h of v.network ?? []) if (!isPublicHostname(h)) throw new Error("network có host không công khai");
        return;
      }
      if (res.error.code === "internal") throw new Error(`'internal' với đầu vào JSON: ${JSON.stringify(input)?.slice(0, 160)}`);
      const wire = JSON.stringify(res.error);
      const leaked = leakedAny(wire, S.all);
      if (leaked.length) throw new Error(`lỗi chứa nội dung gieo vào ${leaked.join(",")}: ${wire.slice(0, 120)}`);
    }, { runs: N(10_000), seed: SEED + 41, name: "validateManifest" });
    expect(ok).toBeGreaterThan(100);
  });

  it("validateManifest: chuỗi JSON 8 KB lồng sâu/cực đoan, BOM, mảng khổng lồ, khóa trùng — từ chối nhanh, đúng mã", () => {
    const budget = new TimeBudget(60, "manifest cực đoan");
    const j = (o: unknown): string => JSON.stringify(o);
    const cases: Array<[string, unknown, boolean]> = [
      ["BOM + hợp lệ", "\uFEFF" + j(goodManifest()), true], ["lồng 8000 tầng", "[".repeat(8000) + "]".repeat(8000), false], ["8 KB + 1", "x".repeat(8193), false], ["object nhiều khóa", j(Object.fromEntries(Array.from({ length: 2000 }, (_, i) => ["k" + i, i]))), false],
      ["permissions 100k", { ...goodManifest(), permissions: new Array(100_000).fill("network") }, false], ["network 100k", { ...goodManifest(), network: new Array(100_000).fill("a.example.com") }, false], ["description 1 MB", { ...goodManifest(), description: "d".repeat(1_000_000) }, false],
      ["khóa trùng JSON", '{"name":"aa","name":"bb","version":"1.0.0","author":"a","description":"d","permissions":[]}', true], ["__proto__", '{"__proto__":{"x":1},"name":"aa","version":"1.0.0","author":"a","description":"d","permissions":[]}', false],
      ["mảng", "[]", false], ["null", "null", false], ["rỗng", "", false], ["số", "5", false], ["chuỗi JSON của chuỗi", '"x"', false], ["vòng", (() => { const o = goodManifest(); (o as Record<string, unknown>).self = o; return o; })(), false],
    ];
    for (const [name, input, wantOk] of cases) {
      const r = budget.run(name, () => validateManifest(input));
      if (name === "khóa trùng JSON") expect(typeof r.ok).toBe("boolean");
      else expect(r.ok, name).toBe(wantOk);
    }
    console.log(`[fuzz-la] ${budget.summary()}`);
  });

  it("slugToId luôn ra slug hợp lệ cho mọi chuỗi (kể cả 1 MB); redactTokens/looksLikeToken: tuyến tính, che hết dạng token, lũy đẳng, không ném", async () => {
    const NAME_RE = /^[a-z][a-z0-9-]{1,31}$/;
    await forAll(hostile(300), (s) => { const id = slugToId(s); if (!NAME_RE.test(id)) throw new Error(`slug sai: ${id}`); }, { runs: N(5000), seed: SEED + 50, name: "slugToId" });
    for (const x of [null, undefined, 5, {}] as unknown[]) expect(NAME_RE.test(slugToId(x as string))).toBe(true);
    expect(NAME_RE.test(slugToId("x".repeat(1_000_000)))).toBe(true);
    const budget = new TimeBudget(1500, "redactTokens 1 MB");
    const M = 1_000_000;
    for (const [name, s] of [["ail_ lặp", "ail_".repeat(M / 4)], ["Bearer lặp", "Bearer ".repeat(M / 7)], ["Bearer + khoảng trắng", "Bearer" + " ".repeat(M)], ["ail_ + 1 MB ký tự token", "ail_" + "a".repeat(M)], ["tab", "Bearer\t".repeat(M / 7)], ["dấu = dài", "Bearer " + "=".repeat(M)], ["ngẫu nhiên", hostileString(makeRng(SEED), 5000).repeat(200)]] as const) {
      budget.run(name, () => redactTokens(s));
      budget.run(name + " looksLikeToken", () => looksLikeToken(s));
    }
    await forAll<number>({ gen: (r) => r.int(0, 2 ** 30) }, (n) => {
      const r = makeRng(n);
      const S = fakeSecrets(r);
      const text = [hostileString(r, 30), `Authorization: Bearer ${S.sk}`, S.ail, S.ail.slice(0, r.int(4, 30)), `x ${S.gh} y`, hostileString(r, 30), "Bearer " + hostileString(r, 12)].sort(() => r.next() - 0.5).join(r.pick([" ", "\n", "", "="]));
      const out = redactTokens(text);
      if (/ail_[A-Za-z0-9_-]{8,}/.test(out)) throw new Error("còn dạng token ail_");
      if (out.includes(S.ail) || out.includes(S.sk)) throw new Error("còn token/khóa sau Bearer");
      if (redactTokens(out) !== out) throw new Error("không lũy đẳng");
    }, { runs: N(4000), seed: SEED + 51, name: "redactTokens" });
    console.log(`[fuzz-la] ${budget.summary()}`);
  });
});
