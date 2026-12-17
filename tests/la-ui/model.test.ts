import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LA_LIMITS, LA_PERMISSIONS, LA_TONES } from "../../src/core/m9-types";
import {
  ageOf, byteLength, clamp01, formatCountdown, iconNameFor, isMaskingContext, isSensitive, isValidPluginName, KIND_ICON, KNOWN_ICONS, losesWrite, MASK, maskActivity, needsTick, parseActivities, parseActivity,
  parseConnectors, parseHosts, parsePlugins, parsePort, parseSafeSvg, parseStatus, percentOf, permKey, pillProgressPercent, remainingMs, setPermission, sortActivities, startTicker, TONE_ICON, toneOf,
} from "../../src/renderer/live/model";
import { act, conn } from "./helpers";

const ROOT = resolve(__dirname, "..", "..");

describe("sắp xếp", () => {
  it("ưu tiên cao trước, trong cùng mức alert trước, rồi mới cập nhật gần nhất, rồi id; không đổi mảng gốc", () => {
    const list = [
      act({ id: "low", priority: "low", updatedAt: 9 }),
      act({ id: "n-old", updatedAt: 1 }),
      act({ id: "n-new", updatedAt: 5 }),
      act({ id: "n-alert", kind: "alert", updatedAt: 0 }),
      act({ id: "hi", priority: "high", updatedAt: 0 }),
      act({ id: "n-b", updatedAt: 5 }),
    ];
    const copy = [...list];
    expect(sortActivities(list).map((a) => a.id)).toEqual(["hi", "n-alert", "n-b", "n-new", "n-old", "low"]);
    expect(list).toEqual(copy);
  });
});

describe("che nội dung riêng tư", () => {
  const priv = act({
    privacy: "private", title: "Hợp đồng ACME", subtitle: "Giá 100k", icon: { svg: "<svg viewBox=\"0 0 24 24\"><path d=\"M0 0\"/></svg>" }, kind: "list",
    items: [{ label: "Khách", value: "ACME" }, { label: "Ghi chú" }], actions: [{ id: "ok", label: "Mở hợp đồng" }],
  });
  it("đang chia sẻ + private: title/subtitle/items thành ký tự che, bỏ SVG, vô hiệu nút và che nhãn nút", () => {
    const m = maskActivity(priv, true);
    expect(m.masked).toBe(true);
    expect(m.title).toBe(MASK);
    expect(m.subtitle).toBe(MASK);
    expect(m.icon).toBeUndefined();
    expect(m.items).toEqual([{ label: MASK, value: MASK }, { label: MASK }]);
    expect(m.actions).toEqual([{ id: "ok", label: MASK, disabled: true }]);
    expect(JSON.stringify(m)).not.toMatch(/ACME|Hợp đồng|100k|Khách|svg/);
  });
  it("giữ icon theo TÊN (không lộ nội dung); không đổi mảng/đối tượng gốc", () => {
    const named = act({ privacy: "private", icon: { name: "shield" } });
    expect(maskActivity(named, true).icon).toEqual({ name: "shield" });
    expect(priv.title).toBe("Hợp đồng ACME");
  });
  it("không chia sẻ, hoặc activity công khai: giữ nguyên", () => {
    expect(maskActivity(priv, false)).toMatchObject({ masked: false, title: "Hợp đồng ACME", actions: [{ id: "ok", label: "Mở hợp đồng" }] });
    const pub = act({ privacy: "public", title: "Công khai" });
    expect(maskActivity(pub, true)).toMatchObject({ masked: false, title: "Công khai" });
  });
  it("tín hiệu chia sẻ: lớp phủ hồ sơ private-share hoặc chế độ riêng tư thủ công", () => {
    expect(isMaskingContext({ profile: { state: { overlays: ["private-share"] } } })).toBe(true);
    expect(isMaskingContext({ profile: { state: { overlays: ["low-battery"] } } })).toBe(false);
    expect(isMaskingContext({ settings: { privacy: true } })).toBe(true);
    expect(isMaskingContext({})).toBe(false);
    expect(isMaskingContext(undefined)).toBe(false);
    expect(isMaskingContext({ profile: { state: { overlays: "private-share" } } })).toBe(false);
  });
});

describe("đếm ngược, tiến độ", () => {
  it("formatCountdown: m:ss, h:mm:ss, làm tròn lên, không âm", () => {
    expect(formatCountdown(0)).toBe("0:00");
    expect(formatCountdown(400)).toBe("0:01");
    expect(formatCountdown(59_000)).toBe("0:59");
    expect(formatCountdown(125_000)).toBe("2:05");
    expect(formatCountdown(3_600_000)).toBe("1:00:00");
    expect(formatCountdown(3_725_000)).toBe("1:02:05");
    expect(formatCountdown(-5000)).toBe("0:00");
  });
  it("remainingMs và percentOf", () => {
    expect(remainingMs(undefined, 5)).toBeUndefined();
    expect(remainingMs(10_000, 4000)).toBe(6000);
    expect(remainingMs(1000, 4000)).toBe(0);
    expect(percentOf(0.456)).toBe(46);
    expect(percentOf(2)).toBe(100);
    expect(percentOf(-1)).toBe(0);
    expect(percentOf(undefined)).toBeUndefined();
    expect(percentOf(null)).toBeUndefined();
    expect(percentOf(Number.NaN)).toBeUndefined();
    expect(clamp01(0.5)).toBe(0.5);
  });
  it("needsTick: chỉ khi có timer/progress còn đếm ngược chưa tới mốc", () => {
    expect(needsTick([], 0)).toBe(false);
    expect(needsTick([{ kind: "status" }], 0)).toBe(false);
    expect(needsTick([{ kind: "status", endsAt: 9999 }], 0)).toBe(false);
    expect(needsTick([{ kind: "timer", endsAt: 5000 }], 1000)).toBe(true);
    expect(needsTick([{ kind: "timer", endsAt: 5000 }], 5000)).toBe(false);
    expect(needsTick([{ kind: "progress", endsAt: 5000 }, { kind: "list" }], 1000)).toBe(true);
    expect(needsTick([{ kind: "timer" }], 0)).toBe(false);
  });
});

describe("đồng hồ giả: startTicker", () => {
  afterEach(() => { vi.useRealTimers(); });
  it("gọi ngay một lần rồi mỗi giây; stop dọn hết timer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    const seen: number[] = [];
    const stop = startTicker((n) => seen.push(n));
    expect(seen).toEqual([1_000_000]);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(3000);
    expect(seen).toEqual([1_000_000, 1_001_000, 1_002_000, 1_003_000]);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(seen).toHaveLength(4);
  });
  it("không bật = không có timer nào (cổng điều kiện dùng bởi hook)", () => {
    vi.useFakeTimers();
    const active = needsTick([{ kind: "status" }], 0);
    const stop = active ? startTicker(() => {}) : undefined;
    expect(stop).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("tone → icon + chữ, icon", () => {
  it("mọi tone có icon riêng nằm trong bộ icon island", () => {
    expect(Object.keys(TONE_ICON).sort()).toEqual([...LA_TONES].sort());
    expect(new Set(Object.values(TONE_ICON)).size).toBe(LA_TONES.length);
    for (const i of [...Object.values(TONE_ICON), ...Object.values(KIND_ICON)]) expect(KNOWN_ICONS.has(i), i).toBe(true);
    expect(toneOf({ tone: "danger" })).toBe("danger");
    expect(toneOf({ tone: "xx" })).toBe("info");
  });
  it("KNOWN_ICONS khớp đúng các khóa của icons.tsx", () => {
    const src = readFileSync(resolve(ROOT, "src/renderer/icons.tsx"), "utf8");
    const block = src.slice(src.indexOf("const PATHS"), src.indexOf("export function Icon("));
    const keys = [...block.matchAll(/^  ([a-zA-Z0-9_]+):/gm)].map((m) => m[1]!);
    expect(keys.length).toBeGreaterThan(40);
    expect([...KNOWN_ICONS].sort()).toEqual([...keys].sort());
  });
  it("iconNameFor: tên biết → giữ; tên lạ/SVG → icon mặc định theo loại", () => {
    expect(iconNameFor({ name: "bell" }, "status")).toBe("bell");
    expect(iconNameFor({ name: "khong-co" }, "timer")).toBe("timer");
    expect(iconNameFor({ svg: "<svg/>" }, "alert")).toBe("warn");
    expect(iconNameFor(undefined, "list")).toBe("grid");
  });
});

describe("parseActivity: dữ liệu chưa tin cậy", () => {
  it("bỏ cái sai cấu trúc, kẹp độ dài/số lượng, đưa giá trị lạ về mặc định an toàn", () => {
    expect(parseActivity(null)).toBeNull();
    expect(parseActivity({ id: "x", kind: "nope", title: "t" })).toBeNull();
    expect(parseActivity({ id: "", kind: "status", title: "t" })).toBeNull();
    expect(parseActivity({ id: "x", kind: "status", title: 5 })).toBeNull();
    const a = parseActivity({
      id: "x", kind: "list", title: "T".repeat(500), progress: 7, endsAt: "later", tone: "wat", priority: "ultra", privacy: "whatever",
      items: Array.from({ length: 20 }, (_, i) => ({ label: `l${i}`, value: "v".repeat(300) })),
      actions: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }, { id: "d", label: "D" }, { id: "", label: "bad" }],
      icon: { svg: "x".repeat(LA_LIMITS.svgMaxBytes + 1) }, sourceName: "S",
    })!;
    expect(a.title).toHaveLength(LA_LIMITS.titleMax);
    expect(a.progress).toBe(1);
    expect(a.endsAt).toBeUndefined();
    expect(a.tone).toBe("info");
    expect(a.priority).toBe("normal");
    expect(a.privacy).toBe("private");
    expect(a.items).toHaveLength(LA_LIMITS.maxListItems);
    expect(a.items![0]!.value).toHaveLength(LA_LIMITS.itemMax);
    expect(a.actions.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(a.icon).toBeUndefined();
  });
  it("parseActivities nhận {activities} hoặc mảng, bỏ trùng (nguồn+id), tối đa 50", () => {
    const one = { id: "x", source: "p", kind: "status", title: "t", privacy: "public" };
    expect(parseActivities({ activities: [one, one, { ...one, id: "y" }] }).map((a) => a.id)).toEqual(["x", "y"]);
    expect(parseActivities([one])).toHaveLength(1);
    expect(parseActivities(undefined)).toEqual([]);
    expect(parseActivities("x")).toEqual([]);
    expect(parseActivities(Array.from({ length: 120 }, (_, i) => ({ ...one, id: `i${i}` })))).toHaveLength(50);
  });
});

describe("parseSafeSvg: bộ phân tích an toàn", () => {
  const ok = `<svg viewBox="0 0 24 24" fill="none" stroke="#f00" xmlns="http://www.w3.org/2000/svg"><path d="M3 12h18M12 3v18" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="12" r="5" fill="red"/></svg>`;
  it("nhận SVG sạch; màu mọi nơi thành currentColor/none; bỏ thuộc tính ngoài danh sách (xmlns)", () => {
    const t = parseSafeSvg(ok)!;
    expect(t.tag).toBe("svg");
    expect(t.attrs).toEqual({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor" });
    expect(t.children.map((c) => c.tag)).toEqual(["path", "circle"]);
    expect(t.children[0]!.attrs).toEqual({ d: "M3 12h18M12 3v18", strokeWidth: "2", strokeLinecap: "round" });
    expect(t.children[1]!.attrs.fill).toBe("currentColor");
  });
  it("từ chối thẻ nguy hiểm/lạ, chú thích, thực thể, nhiều gốc, sai lồng nhau, quá lớn/sâu/nhiều nút", () => {
    const bad = [
      `<svg><script>alert(1)</script></svg>`, `<svg><style>*{}</style></svg>`, `<svg><foreignObject/></svg>`, `<svg><use href="#a"/></svg>`, `<svg><image href="x"/></svg>`, `<svg><a href="javascript:1"/></svg>`,
      `<svg><!-- c --><path d="M0 0"/></svg>`, `<svg><![CDATA[x]]></svg>`, `<?xml version="1.0"?><svg/>`, `<svg><path d="M0 0&#x41;"/></svg>`,
      `<svg/><svg/>`, `<svg><g></svg></g>`, `<path d="M0 0"/>`, `<svg><path d="M0 0"`, ``, `no svg`, `<svg><path d=M0/></svg>`, `<svg><path disabled d="M0 0"/></svg>`,
      `<svg>${"<g>".repeat(10)}${"</g>".repeat(10)}</svg>`, `<svg>${"<path/>".repeat(70)}</svg>`, `<svg>${" ".repeat(LA_LIMITS.svgMaxBytes)}</svg>`,
    ];
    for (const s of bad) expect(parseSafeSvg(s), s.slice(0, 50)).toBeNull();
  });
  it("bỏ thuộc tính nguy hiểm thay vì giữ: onload, style, href, giá trị d lạ, giá trị số lạ", () => {
    const t = parseSafeSvg(`<svg onload="alert(1)" style="x"><path d="M0 0 alert(1)" onclick="x()" stroke-width="2px" fill="url(#x)"/><rect x="1" y="javascript:1" width="3" height="4"/></svg>`)!;
    expect(t.attrs).toEqual({});
    expect(t.children[0]!.attrs).toEqual({ fill: "currentColor" });
    expect(t.children[1]!.attrs).toEqual({ x: "1", width: "3", height: "4" });
  });
  it("không bao giờ sinh thẻ ngoài danh sách trắng (quét cây kết quả)", () => {
    const tags = new Set<string>();
    const walk = (n: { tag: string; children: any[] }) => { tags.add(n.tag); n.children.forEach(walk); };
    walk(parseSafeSvg(`<svg><g><path d="M0 0"/><polyline points="0,0 1,1"/><ellipse cx="1" cy="1" rx="1" ry="1"/><line x1="0" y1="0" x2="1" y2="1"/><polygon points="0,0 1,1 2,0"/><rect/></g></svg>`)!);
    expect([...tags].sort()).toEqual(["ellipse", "g", "line", "path", "polygon", "polyline", "rect", "svg"]);
  });
  it("byteLength đếm byte UTF-8", () => {
    expect(byteLength("abc")).toBe(3);
    expect(byteLength("é")).toBe(2);
    expect(byteLength("€")).toBe(3);
    expect(byteLength("😀")).toBe(4);
  });
});

describe("cài đặt cổng, plugin, connector", () => {
  it("parsePort: chỉ 1024..65535 là số nguyên thuần chữ số", () => {
    for (const [s, n] of [["1024", 1024], ["47841", 47841], [" 65535 ", 65535]] as const) expect(parsePort(s)).toBe(n);
    for (const s of ["1023", "65536", "0", "-1", "4.5", "1e3", "abc", "", " ", "0x400", "123456", "٤٧٨٤١"]) expect(parsePort(s), s).toBeNull();
  });
  it("quyền: bật/tắt từng cái, không tự bật quyền khác, giữ thứ tự; quyền nhạy cảm; mất quyền ghi", () => {
    expect(setPermission([], "network", true)).toEqual(["network"]);
    expect(setPermission(["network"], "liveActivity.write", true)).toEqual(["liveActivity.write", "network"]);
    expect(setPermission(["network", "priority.high"], "network", false)).toEqual(["priority.high"]);
    expect(setPermission([], "actions.callback", true)).not.toContain("network");
    expect(LA_PERMISSIONS.filter(isSensitive).sort()).toEqual(["actions.callback", "network", "notifications.write", "priority.high"]);
    expect(isSensitive("liveActivity.write")).toBe(false);
    expect(losesWrite(["liveActivity.write", "network"], ["network"])).toBe(true);
    expect(losesWrite(["network"], [])).toBe(false);
    expect(losesWrite(["liveActivity.write"], ["liveActivity.write"])).toBe(false);
    expect(permKey("liveActivity.write")).toBe("perm_liveActivity_write");
    expect(permKey("priority.high", "_d")).toBe("perm_priority_high_d");
  });
  it("tên plugin là slug 2..32", () => {
    for (const s of ["ab", "build-bot", "a1", "x".repeat(32), "a-b-c"]) expect(isValidPluginName(s), s).toBe(true);
    for (const s of ["a", "x".repeat(33), "Build", "-ab", "ab-", "a b", "a_b", "tên", "", "a.b"]) expect(isValidPluginName(s), s).toBe(false);
  });
  it("parseHosts: tách, thường hóa, bỏ trùng và giá trị lạ", () => {
    expect(parseHosts("API.Example.com, example.org;x  api.example.com")).toEqual(["api.example.com", "example.org", "x"]);
    expect(parseHosts("http://x.com, a_b, <script>, ok.io")).toEqual(["ok.io"]);
    expect(parseHosts("")).toEqual([]);
  });
  it("parsePlugins: lọc rác, kẹp, suy trạng thái, không lộ trường lạ (tokenHash)", () => {
    const [p] = parsePlugins([{ id: "p", name: "P", tokenHash: "SECRET", tokenPrefix: "ail_xxxx", permissions: ["network", "bad", "liveActivity.write"], enabled: false, activeCount: -3, lastSeenAt: 5 }, { nope: 1 }, null]);
    expect(p).toMatchObject({ id: "p", state: "disabled", permissions: ["liveActivity.write", "network"], activeCount: 0, lastSeenAt: 5, origin: "manual" });
    expect(JSON.stringify(p)).not.toContain("SECRET");
    expect(parsePlugins("x")).toEqual([]);
    expect(parsePlugins([{ id: "q", state: "revoked" }])[0]!.state).toBe("revoked");
  });
  it("ageOf", () => {
    expect(ageOf(1000, 1000)).toEqual({ unit: "now" });
    expect(ageOf(0, 30_000)).toEqual({ unit: "s", n: 30 });
    expect(ageOf(0, 5 * 60_000)).toEqual({ unit: "m", n: 5 });
    expect(ageOf(0, 3 * 3_600_000)).toEqual({ unit: "h", n: 3 });
    expect(ageOf(0, 2 * 86_400_000)).toEqual({ unit: "d", n: 2 });
    expect(ageOf(5000, 1000)).toEqual({ unit: "now" });
  });
  it("parseStatus", () => {
    expect(parseStatus(null)).toBeNull();
    expect(parseStatus({ enabled: true, listening: true, port: 47841, activityCount: 2, pluginCount: 1, protocol: false })).toMatchObject({ listening: true, port: 47841, activityCount: 2 });
    expect(parseStatus({ enabled: false })).toMatchObject({ enabled: false, listening: false, activityCount: 0 });
  });
  it("parseConnectors: luôn đủ 6 connector theo thứ tự, thiếu = off", () => {
    const l = parseConnectors([{ id: "obs", enabled: true, status: "retrying", restarts: 2, reason: "Sai mật khẩu" }, { id: "zzz" }, { id: "ci", status: "bogus" }]);
    expect(l.map((c) => c.id)).toEqual(["ci", "downloads", "obs", "ha", "jira", "linear"]);
    expect(l.find((c) => c.id === "obs")).toEqual({ id: "obs", enabled: true, status: "retrying", restarts: 2, reason: "Sai mật khẩu" });
    expect(l.find((c) => c.id === "ci")!.status).toBe("off");
    expect(l.find((c) => c.id === "jira")).toEqual(conn({ id: "jira", enabled: false, status: "off", restarts: 0 }));
    expect(parseConnectors(undefined)).toHaveLength(6);
  });
});

describe("viên thuốc", () => {
  it("pillProgressPercent: chỉ nhận số hữu hạn, kẹp 0..100; vắng → undefined", () => {
    expect(pillProgressPercent({ progress: 0.5 })).toBe(50);
    expect(pillProgressPercent({ progress: 0 })).toBe(0);
    expect(pillProgressPercent({ progress: 1.4 })).toBe(100);
    expect(pillProgressPercent({ progress: undefined })).toBeUndefined();
    expect(pillProgressPercent({ progress: "0.5" })).toBeUndefined();
    expect(pillProgressPercent({ progress: Number.NaN })).toBeUndefined();
    expect(pillProgressPercent(undefined)).toBeUndefined();
  });
});
