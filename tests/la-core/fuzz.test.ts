import { describe, expect, it } from "vitest";
import { validateActivity } from "../../src/core/la-schema";
import { sanitizeSvg } from "../../src/core/la-svg";
import { validateManifest } from "../../src/core/la-manifest";
import { parseIslandUrl } from "../../src/core/la-url";
import { byteLength } from "../../src/core/la-limits";
import { LA_ID_RE, LA_LIMITS, LA_PERMISSIONS, LA_URL_HOSTS, type LaPermission } from "../../src/core/m9-types";

/** mulberry32: bộ sinh giả ngẫu nhiên có hạt giống cố định (không phụ thuộc ngoài). */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number): number => Math.floor(next() * n);
  const pick = <T,>(xs: readonly T[]): T => xs[int(xs.length)] as T;
  return { next, int, pick };
}
type R = ReturnType<typeof rng>;

const NOW = 1_700_000_000_000;
const GRANTS: LaPermission[][] = [[], ["liveActivity.write"], ["liveActivity.write", "actions.callback"], ["liveActivity.write", "priority.high"], [...LA_PERMISSIONS]];
const CTRL_RE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f]/;

const NASTY = ["", " ", "\u0000", "\u202e", "\u2066", "\u200b", "\ufeff", "__proto__", "constructor", "toString", "\ud800", "😀", "👨‍👩‍👧", "e\u0301", "<script>", "javascript:", "<svg", "../", "%2f", "\n", "\t", "'", '"', "\\", "あ", "x".repeat(130), "-1", "NaN", "Infinity", "1e999"];
const WEIRD: unknown[] = [null, undefined, true, false, 0, -0, 1, -1, 0.5, 1e308, -1e308, Number.NaN, Infinity, -Infinity, 2 ** 53, 1n, [], {}, [[]], () => 1, Symbol("s")];

function rstr(r: R, maxLen = 40): string {
  const n = r.int(maxLen);
  let s = "";
  for (let i = 0; i < n; i++) {
    const k = r.int(6);
    s += k === 0 ? String.fromCharCode(r.int(128)) : k === 1 ? String.fromCharCode(r.int(0x10000)) : k === 2 ? String.fromCodePoint(0x10000 + r.int(0x100000)) : k === 3 ? r.pick(NASTY) : String.fromCharCode(97 + r.int(26));
  }
  return s;
}
function rval(r: R, depth = 0): unknown {
  const k = r.int(depth > 2 ? 4 : 7);
  if (k === 0) return r.pick(WEIRD);
  if (k === 1) return rstr(r);
  if (k === 2) return r.next() * 2 - 0.5;
  if (k === 3) return r.int(100000);
  if (k === 4) return Array.from({ length: r.int(5) }, () => rval(r, depth + 1));
  const o: Record<string, unknown> = {};
  for (let i = r.int(5); i > 0; i--) o[r.pick(["id", "kind", "title", "items", "label", "value", "actions", "progress", ...NASTY]) as string] = rval(r, depth + 1);
  return o;
}

function validActivity(r: R): Record<string, unknown> {
  const kind = r.pick(["progress", "timer", "status", "list", "alert"] as const);
  const a: Record<string, unknown> = { id: `id-${r.int(1000)}`, kind, title: `Tiêu đề ${r.int(100)} 🎉`, expiresIn: 1 + r.int(86_400) };
  if (r.int(2)) a["subtitle"] = "phụ đề";
  if (r.int(2)) a["progress"] = r.next();
  if (kind === "timer" || r.int(3) === 0) a["endsAt"] = r.int(2) ? NOW + r.int(1e7) : "2031-05-06T07:08:09Z";
  if (kind === "list") a["items"] = Array.from({ length: 1 + r.int(8) }, (_, i) => ({ label: `m${i}`, value: String(i) }));
  if (r.int(2)) a["actions"] = Array.from({ length: r.int(4) }, (_, i) => ({ id: `act${i}`, label: `Nút ${i}` }));
  if (r.int(2)) a["priority"] = r.pick(["low", "normal", "high"]);
  if (r.int(2)) a["tone"] = r.pick(["run", "wait", "done", "warn", "danger", "info"]);
  if (r.int(2)) a["privacy"] = r.pick(["public", "private"]);
  if (r.int(3) === 0) a["icon"] = "git-branch";
  if (r.int(5) === 0) a["icon"] = '<svg viewBox="0 0 24 24"><path d="M0 0L9 9" fill="none" stroke="currentColor"/></svg>';
  return a;
}
function mutate(r: R, v: unknown, depth = 0): unknown {
  if (Array.isArray(v)) {
    const c = v.map((x) => (r.int(4) === 0 ? mutate(r, x, depth + 1) : x));
    if (r.int(6) === 0) c.push(rval(r, 2));
    if (r.int(8) === 0) c.splice(r.int(c.length + 1), 1);
    return c;
  }
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = { ...(v as Record<string, unknown>) };
    const keys = Object.keys(o);
    if (keys.length && r.int(3) === 0) o[r.pick(keys)] = rval(r, 2);
    if (keys.length && r.int(5) === 0) delete o[r.pick(keys)];
    if (r.int(6) === 0) o[r.pick(NASTY)] = rval(r, 2);
    for (const k of keys) if (r.int(5) === 0) o[k] = mutate(r, o[k], depth + 1);
    return o;
  }
  if (typeof v === "string") {
    const k = r.int(5);
    if (k === 0) return v + r.pick(NASTY);
    if (k === 1) return r.pick(NASTY) + v;
    if (k === 2) return v.repeat(1 + r.int(30));
    if (k === 3) return v.slice(0, r.int(v.length + 1));
    return rstr(r, 10);
  }
  if (typeof v === "number") return r.int(3) === 0 ? r.pick(WEIRD) : v * (r.next() * 4 - 1);
  return r.pick(WEIRD);
}

function checkActivity(input: unknown, g: LaPermission[], r: R): void {
  const prev = r.int(4) === 0 ? undefined : undefined;
  const res = validateActivity(input, { source: "src-fixed", now: NOW, grants: g, ...(prev ? { previous: prev } : {}) });
  if (!res.ok) {
    expect(res.error.code).toBeTruthy();
    expect(typeof res.error.message).toBe("string");
    return;
  }
  const a = res.value;
  expect(g).toContain("liveActivity.write");
  expect(a.source).toBe("src-fixed");
  expect(LA_ID_RE.test(a.id)).toBe(true);
  expect(a.title.length).toBeGreaterThan(0);
  for (const t of [a.title, a.subtitle ?? "", ...(a.items ?? []).flatMap((i) => [i.label, i.value ?? ""]), ...a.actions.map((x) => x.label)]) expect(CTRL_RE.test(t)).toBe(false);
  expect([...a.title].length).toBeLessThanOrEqual(LA_LIMITS.titleMax);
  if (a.subtitle) expect([...a.subtitle].length).toBeLessThanOrEqual(LA_LIMITS.subtitleMax);
  expect(byteLength(JSON.stringify(a))).toBeLessThan(LA_LIMITS.maxActivityBytes * 4); // chuẩn hóa không phình vô hạn
  expect(a.createdAt).toBe(NOW);
  expect(a.expiresAt).toBeGreaterThanOrEqual(NOW + LA_LIMITS.minExpiresInSec * 1000);
  expect(a.expiresAt).toBeLessThanOrEqual(NOW + LA_LIMITS.maxExpiresInSec * 1000);
  if (a.progress !== undefined) { expect(a.progress).toBeGreaterThanOrEqual(0); expect(a.progress).toBeLessThanOrEqual(1); }
  if (a.endsAt !== undefined) expect(Number.isFinite(a.endsAt)).toBe(true);
  if (a.kind === "timer") expect(a.endsAt).toBeDefined();
  if (a.kind === "list") { expect(a.items?.length).toBeGreaterThanOrEqual(1); expect(a.items?.length).toBeLessThanOrEqual(LA_LIMITS.maxListItems); } else expect(a.items).toBeUndefined();
  expect(a.actions.length).toBeLessThanOrEqual(LA_LIMITS.maxActions);
  if (!g.includes("actions.callback")) expect(a.actions).toEqual([]);
  if (!g.includes("priority.high")) expect(a.priority).not.toBe("high");
  if (a.icon && "svg" in a.icon) expectSafeSvg(a.icon.svg);
  if (a.icon && "name" in a.icon) expect(a.icon.name).toMatch(/^[a-z][a-z0-9-]{0,31}$/);
  expect(Object.getPrototypeOf(a)).toBe(Object.prototype);
}

function expectSafeSvg(s: string): void {
  expect(byteLength(s)).toBeLessThanOrEqual(LA_LIMITS.svgMaxBytes);
  expect(s).not.toMatch(/<script|\son[a-z]+\s*=|href|url\(|javascript:|data:|<!|<\?|&|<style|<foreignobject|<use|<image/i);
  expect(s.startsWith("<svg ")).toBe(true);
}

describe("fuzz (hạt giống cố định)", () => {
  it("validateActivity: ngẫu nhiên hoàn toàn + biến dị từ mẫu hợp lệ", () => {
    const t0 = performance.now();
    const r = rng(0xc0ffee);
    let okCount = 0;
    const N = 12_000;
    for (let i = 0; i < N; i++) {
      const mode = i % 4;
      let input: unknown;
      if (mode === 0) input = rval(r);
      else if (mode === 1) input = validActivity(r);
      else if (mode === 2) input = mutate(r, validActivity(r));
      else input = mutate(r, mutate(r, validActivity(r)));
      const g = mode === 1 ? [...GRANTS[1 + r.int(4)] as LaPermission[]] : [...(r.pick(GRANTS) as LaPermission[])];
      expect(() => checkActivity(input, g, r)).not.toThrow();
      if (mode === 1 && validateActivity(input, { source: "s", now: NOW, grants: ["liveActivity.write"] }).ok) okCount++;
    }
    expect(okCount).toBeGreaterThan(1000); // mẫu hợp lệ thật sự được chấp nhận (không phải test rỗng)
    expect(performance.now() - t0).toBeLessThan(6000);
  });

  it("validateActivity: ctx.previous giữ createdAt, source không bị đầu vào ghi đè", () => {
    const r = rng(7);
    for (let i = 0; i < 1000; i++) {
      const a = validActivity(r);
      a["source"] = "evil";
      expect(validateActivity(a, { source: "good", now: NOW, grants: [...LA_PERMISSIONS] }).ok).toBe(false);
      delete a["source"];
      const first = validateActivity(a, { source: "good", now: NOW, grants: [...LA_PERMISSIONS] });
      if (!first.ok) continue;
      const second = validateActivity(a, { source: "good", now: NOW + 5000, grants: [...LA_PERMISSIONS], previous: first.value });
      expect(second.ok && second.value.createdAt === NOW && second.value.source === "good").toBe(true);
    }
  });

  it("sanitizeSvg: ngẫu nhiên + biến dị", () => {
    const t0 = performance.now();
    const r = rng(0x5eed);
    const SEEDS = [
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 12h14"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><g transform="translate(1 2)"><circle cx="5" cy="5" r="4" fill="#f00"/><rect x="0" y="0" width="3" height="3"/></g></svg>',
      "<svg><polyline points='0,0 5,5'/><line x1='0' y1='0' x2='1' y2='1'/></svg>",
    ];
    const FRAGS = ["<script>", "</svg>", "<g>", "</g>", " onload=\"x\"", " href=\"#a\"", " fill=\"url(#a)\"", "&amp;", "<!--", "<![CDATA[", "<?xml", "<use/>", "\"", "'", "<", ">", "/", "=", " ", "javascript:", "data:", "xlink:href", "<style>", "<image/>", "<a>", "\u0000", "é"];
    let okCount = 0;
    const N = 5000;
    for (let i = 0; i < N; i++) {
      let s: string;
      const m = i % 3;
      if (m === 0) s = rstr(r, 120);
      else {
        s = r.pick(SEEDS);
        for (let k = 1 + r.int(4); k > 0; k--) {
          const pos = r.int(s.length + 1);
          const op = r.int(3);
          if (op === 0) s = s.slice(0, pos) + r.pick(FRAGS) + s.slice(pos);
          else if (op === 1) s = s.slice(0, pos) + s.slice(pos + 1 + r.int(5));
          else s = s.slice(0, pos) + rstr(r, 6) + s.slice(pos);
        }
        if (m === 2 && r.int(3) === 0) s = s.repeat(1 + r.int(40));
      }
      let res!: ReturnType<typeof sanitizeSvg>;
      expect(() => { res = sanitizeSvg(s); }).not.toThrow();
      if (res.ok) { okCount++; expectSafeSvg(res.value); expect(sanitizeSvg(res.value)).toEqual(res); /* lũy đẳng */ } else expect(res.error.code).toBe("bad_icon");
    }
    expect(okCount).toBeGreaterThan(20);
    expect(performance.now() - t0).toBeLessThan(4000);
  });

  it("validateManifest: ngẫu nhiên + biến dị", () => {
    const r = rng(0xabc123);
    const valid = (): Record<string, unknown> => ({ name: "plug-" + r.int(100), version: `${r.int(9)}.${r.int(9)}.${r.int(9)}`, author: "Tác giả", description: "Mô tả", permissions: LA_PERMISSIONS.filter(() => r.int(2) === 0), ...(r.int(2) ? { network: ["api.example.com", "x.org"].slice(0, r.int(3)) } : {}), ...(r.int(2) ? { apiVersion: 1 } : {}) });
    let okCount = 0;
    const N = 4000;
    for (let i = 0; i < N; i++) {
      const m = i % 4;
      let input: unknown = m === 0 ? rval(r) : m === 1 ? valid() : mutate(r, valid());
      if (m === 3 && r.int(2)) { try { input = JSON.stringify(input) ?? ""; } catch { /* giữ nguyên object (BigInt…) */ } }
      let res!: ReturnType<typeof validateManifest>;
      expect(() => { res = validateManifest(input); }).not.toThrow();
      if (!res.ok) continue;
      okCount++;
      const v = res.value;
      expect(v.name).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
      expect(v.permissions.length).toBeLessThanOrEqual(8);
      expect(new Set(v.permissions).size).toBe(v.permissions.length);
      for (const p of v.permissions) expect(LA_PERMISSIONS).toContain(p);
      for (const h of v.network ?? []) { expect(h).toMatch(/^[a-z0-9.-]+$/); expect(h).not.toMatch(/localhost|^\d|\*/); expect(h.includes(".")).toBe(true); }
      expect(CTRL_RE.test(v.author + v.description + (v.displayName ?? ""))).toBe(false);
      expect(v.description.length).toBeLessThanOrEqual(1100);
    }
    expect(okCount).toBeGreaterThan(500);
  });

  it("parseIslandUrl: ngẫu nhiên + biến dị", () => {
    const r = rng(0xd00d);
    const SEEDS = ["island://focus", "island://open/live", "island://activity/build-1"];
    const FRAGS = ["/", "//", "@", ":", "%2f", "%", "?", "#", "..", ".", "\\", " ", "\n", "open", "focus", "activity", "x", "\u00e9", "island://"];
    let okCount = 0;
    const N = 5000;
    for (let i = 0; i < N; i++) {
      let s = i % 2 === 0 ? rstr(r, 60) : r.pick(SEEDS);
      if (i % 2) for (let k = r.int(4); k > 0; k--) { const pos = r.int(s.length + 1); s = r.int(3) === 0 ? s.slice(0, pos) + s.slice(pos + 1 + r.int(3)) : s.slice(0, pos) + r.pick(FRAGS) + s.slice(pos); }
      let res!: ReturnType<typeof parseIslandUrl>;
      expect(() => { res = parseIslandUrl(s); }).not.toThrow();
      if (!res.ok) continue;
      okCount++;
      expect(LA_URL_HOSTS).toContain(res.value.host);
      expect(s.length).toBeLessThanOrEqual(200);
      expect(s).not.toMatch(/[%?#@\\\s]|\/\/.*\/\//);
      expect(s.slice(0, 9).toLowerCase()).toBe("island://");
      if (res.value.host === "focus") expect(res.value.arg).toBeUndefined();
      else expect(res.value.arg).toMatch(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/);
    }
    expect(okCount).toBeGreaterThan(100);
  });
});

describe("hiệu năng", () => {
  it("validateActivity < 0,2 ms trung vị với activity điển hình", () => {
    const input = { id: "build-42", kind: "progress", title: "Đang build dự án", subtitle: "nhánh main", icon: "git-branch", progress: 0.42, endsAt: NOW + 60_000, actions: [{ id: "cancel", label: "Hủy" }], priority: "normal", tone: "run", privacy: "public", expiresIn: 300 };
    const ctx = { source: "ci", now: NOW, grants: [...LA_PERMISSIONS] as LaPermission[] };
    for (let i = 0; i < 300; i++) validateActivity(input, ctx); // khởi động JIT
    const times: number[] = [];
    for (let i = 0; i < 2000; i++) { const t = performance.now(); validateActivity(input, ctx); times.push(performance.now() - t); }
    times.sort((a, b) => a - b);
    const median = times[times.length >> 1] as number;
    expect(median).toBeLessThan(0.2);
  });
});
