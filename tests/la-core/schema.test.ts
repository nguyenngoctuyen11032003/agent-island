import { describe, expect, it } from "vitest";
import { validateActivity, type LaValidateCtx } from "../../src/core/la-schema";
import { LA_LIMITS, type LiveActivity } from "../../src/core/m9-types";

const NOW = 1_700_000_000_000;
const ctx = (over: Partial<LaValidateCtx> = {}): LaValidateCtx => ({ source: "demo", now: NOW, grants: ["liveActivity.write"], ...over });
const base = () => ({ id: "build-1", kind: "progress", title: "Build", progress: 0.5, expiresIn: 60 });
const okv = (input: unknown, c = ctx()): LiveActivity => {
  const r = validateActivity(input, c);
  if (!r.ok) throw new Error(`mong ok, nhận ${r.error.code}/${r.error.field}`);
  return r.value;
};
const err = (input: unknown, c = ctx()) => {
  const r = validateActivity(input, c);
  if (r.ok) throw new Error("mong lỗi");
  return r.error;
};

describe("validateActivity: cơ bản", () => {
  it("chuẩn hóa activity hợp lệ, source/thời gian từ ctx", () => {
    const a = okv(base());
    expect(a).toMatchObject({ v: 1, id: "build-1", source: "demo", kind: "progress", title: "Build", progress: 0.5, tone: "run", priority: "normal", privacy: "public", actions: [], createdAt: NOW, updatedAt: NOW, expiresAt: NOW + 60_000 });
  });
  it("tone mặc định theo kind", () => {
    expect(okv({ ...base(), kind: "status" }).tone).toBe("info");
    expect(okv({ ...base(), kind: "alert" }).tone).toBe("warn");
    expect(okv({ ...base(), kind: "timer", endsAt: NOW + 5000 }).tone).toBe("run");
    expect(okv({ ...base(), kind: "list", items: [{ label: "a" }] }).tone).toBe("info");
    expect(okv({ ...base(), tone: "danger" }).tone).toBe("danger");
  });
  it("thiếu quyền ghi → forbidden (kể cả grants rỗng)", () => {
    expect(err(base(), ctx({ grants: [] })).code).toBe("forbidden");
    expect(err(base(), ctx({ grants: ["network"] })).code).toBe("forbidden");
  });
  it("input không phải object thuần → bad_schema", () => {
    for (const x of [null, undefined, 1, "x", [], [base()], new Date(), new Map(), () => 1, Symbol("s")]) expect(err(x).code).toBe("bad_schema");
  });
  it("createdAt giữ từ previous, updatedAt/expiresAt tính lại", () => {
    const first = okv(base());
    const second = okv({ ...base(), expiresIn: 10 }, ctx({ now: NOW + 5000, previous: first }));
    expect(second.createdAt).toBe(NOW);
    expect(second.updatedAt).toBe(NOW + 5000);
    expect(second.expiresAt).toBe(NOW + 15_000);
  });
  it("lỗi không chứa nội dung activity", () => {
    const secret = "BÍ-MẬT-12345";
    const e = err({ ...base(), title: secret, ["khoa" + secret]: 1 });
    expect(e.message).not.toContain(secret); // field là tên khóa lạ (theo hợp đồng) nhưng message thì không
    const e2 = err({ ...base(), title: secret, progress: 7 });
    expect(JSON.stringify(e2)).not.toContain(secret);
  });
});

describe("validateActivity: khóa và phiên bản", () => {
  it("khóa lạ → bad_schema với field = tên khóa", () => {
    const e = err({ ...base(), extra: 1 });
    expect(e).toMatchObject({ code: "bad_schema", field: "extra" });
  });
  it("source/createdAt trong input bị từ chối (không ghi đè được)", () => {
    expect(err({ ...base(), source: "builtin:ci" })).toMatchObject({ code: "bad_schema", field: "source" });
    expect(err({ ...base(), createdAt: 1 }).field).toBe("createdAt");
    expect(err({ ...base(), expiresAt: 1 }).field).toBe("expiresAt");
  });
  it("__proto__ / constructor làm khóa", () => {
    const parsed = JSON.parse('{"id":"a","kind":"status","title":"t","expiresIn":5,"__proto__":{"isAdmin":true}}');
    expect(err(parsed)).toMatchObject({ code: "bad_schema", field: "__proto__" });
    expect(err({ ...base(), constructor: { prototype: {} } }).field).toBe("constructor");
    expect(({} as Record<string, unknown>)["isAdmin"]).toBeUndefined();
  });
  it("id là __proto__ hoặc constructor", () => {
    expect(err({ ...base(), id: "__proto__" }).field).toBe("id");
    expect(okv({ ...base(), id: "constructor" }).id).toBe("constructor");
  });
  it("v vắng = 1; v = 1 ok; khác → unsupported_version", () => {
    expect(okv({ ...base(), v: 1 }).v).toBe(1);
    expect(err({ ...base(), v: 2 }).code).toBe("unsupported_version");
    expect(err({ ...base(), v: 0 }).code).toBe("unsupported_version");
    expect(err({ ...base(), v: 2, hoTro: "moi" }).code).toBe("unsupported_version");
    expect(err({ ...base(), v: "1" }).code).toBe("bad_schema");
  });
});

describe("validateActivity: id, kind, title", () => {
  it("id khớp LA_ID_RE, biên 64", () => {
    expect(okv({ ...base(), id: "a".repeat(64) }).id).toHaveLength(64);
    expect(err({ ...base(), id: "a".repeat(65) }).field).toBe("id");
    for (const id of ["", " a", "a b", "-a", ".a", "a/b", "a\n", 5, null, undefined]) expect(err({ ...base(), id }).field).toBe("id");
    expect(okv({ ...base(), id: "x:y_z.1-2" }).id).toBe("x:y_z.1-2");
  });
  it("kind sai/thiếu", () => {
    expect(err({ ...base(), kind: "video" }).field).toBe("kind");
    expect(err({ ...base(), kind: undefined }).field).toBe("kind");
    expect(err({ ...base(), kind: 3 }).field).toBe("kind");
  });
  it("title bắt buộc, trim, rỗng sau trim → lỗi", () => {
    expect(okv({ ...base(), title: "  Xin chào  " }).title).toBe("Xin chào");
    for (const t of ["", "   ", "\u202e\u200b", "\n\t", undefined, null, 5]) expect(err({ ...base(), title: t }).field).toBe("title");
  });
  it("title: giới hạn đúng bằng 120 ok, 121 lỗi (không cắt ngầm)", () => {
    expect(okv({ ...base(), title: "a".repeat(LA_LIMITS.titleMax) }).title).toHaveLength(120);
    expect(err({ ...base(), title: "a".repeat(LA_LIMITS.titleMax + 1) })).toMatchObject({ code: "bad_schema", field: "title" });
  });
  it("ký tự điều khiển bị loại trước khi đếm độ dài", () => {
    const t = "a".repeat(120) + "\u0000\u0007\u202e\u200b";
    expect(okv({ ...base(), title: t }).title).toBe("a".repeat(120));
  });
  it("bidi override/isolate, điều khiển, vô hình bị loại; xuống dòng thành khoảng trắng", () => {
    const a = okv({ ...base(), title: "ab\u202ecd\u2066ef\u2069gh\u0001ij\u200bkl\ufeffmn\u00adop\u2060qr\ndong\ttab" });
    expect(a.title).toBe("abcdefghijklmnopqr dong tab");
    expect(a.title).not.toMatch(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f]/);
  });
  it("emoji (kể cả chuỗi ZWJ) và dấu tổ hợp được giữ; NFC", () => {
    expect(okv({ ...base(), title: "Xong 🎉 👨‍👩‍👧" }).title).toBe("Xong 🎉 👨‍👩‍👧");
    expect(okv({ ...base(), title: "Tie\u0302\u0301ng Vie\u0323\u0302t" }).title).toBe("Tie\u0302\u0301ng Vie\u0323\u0302t".normalize("NFC"));
    // emoji tính 1 ký tự khi đếm: 120 emoji ok
    expect(okv({ ...base(), title: "😀".repeat(120) }).title).toBe("😀".repeat(120));
    expect(err({ ...base(), title: "😀".repeat(121) }).field).toBe("title");
  });
  it("dấu tổ hợp chồng (zalgo) bị giới hạn", () => {
    const z = "a" + "\u0301".repeat(50);
    expect(okv({ ...base(), title: z }).title.length).toBeLessThanOrEqual(5);
  });
  it("surrogate lẻ bị loại", () => {
    expect(okv({ ...base(), title: "a\ud800b" }).title).toBe("ab");
  });
});

describe("validateActivity: subtitle, progress, endsAt", () => {
  it("subtitle tùy chọn, biên 200", () => {
    expect(okv(base()).subtitle).toBeUndefined();
    expect(okv({ ...base(), subtitle: "x".repeat(200) }).subtitle).toHaveLength(200);
    expect(err({ ...base(), subtitle: "x".repeat(201) }).field).toBe("subtitle");
    expect(err({ ...base(), subtitle: 5 }).field).toBe("subtitle");
    expect(okv({ ...base(), subtitle: "   " }).subtitle).toBeUndefined();
  });
  it("progress 0..1, biên, null/vắng", () => {
    expect(okv({ ...base(), progress: 0 }).progress).toBe(0);
    expect(okv({ ...base(), progress: 1 }).progress).toBe(1);
    expect(okv({ ...base(), progress: null }).progress).toBeUndefined();
    const { progress: _p, ...noP } = base(); void _p;
    expect(okv(noP).progress).toBeUndefined();
    for (const p of [-0.0001, 1.0001, 2, -1, "0.5", true, {}, [], 1e308]) expect(err({ ...base(), progress: p }).code).toBe("bad_schema");
    expect(err({ ...base(), progress: Number.NaN }).code).toBe("bad_schema");
    expect(err({ ...base(), progress: Infinity }).code).toBe("bad_schema");
    expect(err({ ...base(), progress: -Infinity }).code).toBe("bad_schema");
  });
  it("BigInt, hàm, symbol, undefined lồng: lỗi chứ không ném", () => {
    expect(err({ ...base(), progress: 1n }).code).toBe("bad_schema");
    expect(err({ ...base(), title: () => 1 }).code).toBe("bad_schema");
    expect(err({ ...base(), title: Symbol("x") }).code).toBe("bad_schema");
  });
  it("endsAt: epoch ms và ISO", () => {
    expect(okv({ ...base(), endsAt: NOW + 1000 }).endsAt).toBe(NOW + 1000);
    expect(okv({ ...base(), endsAt: "2030-01-02T03:04:05Z" }).endsAt).toBe(Date.UTC(2030, 0, 2, 3, 4, 5));
    expect(okv({ ...base(), endsAt: "2030-01-02T03:04:05.123+07:00" }).endsAt).toBe(Date.UTC(2030, 0, 1, 20, 4, 5, 123));
    expect(okv({ ...base(), endsAt: "2030-01-02T03:04Z" }).endsAt).toBe(Date.UTC(2030, 0, 2, 3, 4));
    expect(okv({ ...base(), endsAt: "2030-01-02" }).endsAt).toBe(Date.UTC(2030, 0, 2));
    expect(okv({ ...base(), endsAt: 12.9 }).endsAt).toBe(12);
  });
  it("endsAt sai: NaN, Infinity, âm, khổng lồ, ISO sai", () => {
    for (const e of [Number.NaN, Infinity, -Infinity, -1, 9e15, 1e300, "", "abc", "2030-02-30", "2030-13-01", "2030-01-01T25:00:00Z", "2030-01-01T10:00:00", "2030-01-01 10:00:00Z", "2030-01-01T10:00:60Z", "2030-01-01T10:00:00+24:00", "x".repeat(100), true, {}, []]) {
      expect(err({ ...base(), endsAt: e }).field).toBe("endsAt");
    }
    expect(okv({ ...base(), endsAt: "2024-02-29" }).endsAt).toBe(Date.UTC(2024, 1, 29));
    expect(err({ ...base(), endsAt: "2023-02-29" }).field).toBe("endsAt");
  });
  it("timer bắt buộc có endsAt", () => {
    expect(err({ ...base(), kind: "timer", progress: undefined })).toMatchObject({ code: "bad_schema", field: "endsAt" });
    expect(okv({ ...base(), kind: "timer", endsAt: NOW + 1 }).kind).toBe("timer");
  });
});

describe("validateActivity: items và actions", () => {
  it("list bắt buộc ≥ 1 item, ≤ 8, label/value ≤ 80", () => {
    expect(err({ ...base(), kind: "list" }).field).toBe("items");
    expect(err({ ...base(), kind: "list", items: [] }).field).toBe("items");
    const eight = Array.from({ length: 8 }, (_, i) => ({ label: `m${i}`, value: String(i) }));
    expect(okv({ ...base(), kind: "list", items: eight }).items).toHaveLength(8);
    expect(err({ ...base(), kind: "list", items: [...eight, { label: "x" }] }).field).toBe("items");
    expect(okv({ ...base(), kind: "list", items: [{ label: "a".repeat(80), value: "b".repeat(80) }] }).items?.[0]?.label).toHaveLength(80);
    expect(err({ ...base(), kind: "list", items: [{ label: "a".repeat(81) }] }).field).toBe("items[0].label");
    expect(err({ ...base(), kind: "list", items: [{ label: "a", value: "b".repeat(81) }] }).field).toBe("items[0].value");
    expect(err({ ...base(), kind: "list", items: [{ label: "" }] }).field).toBe("items[0].label");
    expect(err({ ...base(), kind: "list", items: [{ label: "a", x: 1 }] }).field).toBe("items[0].x");
    expect(err({ ...base(), kind: "list", items: ["a"] }).field).toBe("items[0]");
    expect(err({ ...base(), kind: "list", items: "a" }).field).toBe("items");
  });
  it("items chỉ cho list", () => {
    expect(err({ ...base(), items: [{ label: "a" }] }).field).toBe("items");
    expect(err({ ...base(), kind: "status", items: [] }).field).toBe("items");
  });
  it("actions bị bỏ (không lỗi) khi thiếu actions.callback", () => {
    const a = okv({ ...base(), actions: [{ id: "ok", label: "OK" }] });
    expect(a.actions).toEqual([]);
  });
  it("actions giữ khi có quyền; giới hạn, trùng id, label", () => {
    const g = ctx({ grants: ["liveActivity.write", "actions.callback"] });
    expect(okv({ ...base(), actions: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }] }, g).actions).toHaveLength(3);
    expect(err({ ...base(), actions: [1, 2, 3, 4].map((i) => ({ id: `a${i}`, label: "x" })) }, g).field).toBe("actions");
    expect(err({ ...base(), actions: [{ id: "a", label: "A" }, { id: "a", label: "B" }] }, g).field).toBe("actions[1].id");
    expect(err({ ...base(), actions: [{ id: "a b", label: "A" }] }, g).field).toBe("actions[0].id");
    expect(okv({ ...base(), actions: [{ id: "a", label: "x".repeat(40) }] }, g).actions[0]?.label).toHaveLength(40);
    expect(err({ ...base(), actions: [{ id: "a", label: "x".repeat(41) }] }, g).field).toBe("actions[0].label");
    expect(err({ ...base(), actions: [{ id: "a", label: "" }] }, g).field).toBe("actions[0].label");
    expect(err({ ...base(), actions: [{ id: "a", label: "A", url: "x" }] }, g).field).toBe("actions[0].url");
    expect(err({ ...base(), actions: "x" }, g).field).toBe("actions");
  });
});

describe("validateActivity: priority, privacy, expiresIn", () => {
  it("priority: mặc định normal; high bị hạ nếu thiếu quyền", () => {
    expect(okv(base()).priority).toBe("normal");
    expect(okv({ ...base(), priority: "low" }).priority).toBe("low");
    expect(okv({ ...base(), priority: "high" }).priority).toBe("normal");
    expect(okv({ ...base(), priority: "high" }, ctx({ grants: ["liveActivity.write", "priority.high"] })).priority).toBe("high");
    for (const p of ["urgent", "critical", 4, "HIGH"]) expect(err({ ...base(), priority: p }).field).toBe("priority");
  });
  it("tone/privacy sai", () => {
    expect(err({ ...base(), tone: "rainbow" }).field).toBe("tone");
    expect(err({ ...base(), privacy: "secret" }).field).toBe("privacy");
    expect(okv({ ...base(), privacy: "private" }).privacy).toBe("private");
  });
  it("expiresIn bắt buộc, nguyên, trong [1, 86400]", () => {
    expect(okv({ ...base(), expiresIn: 1 }).expiresAt).toBe(NOW + 1000);
    expect(okv({ ...base(), expiresIn: 86_400 }).expiresAt).toBe(NOW + 86_400_000);
    for (const e of [0, 86_401, -5, 1.5, Number.NaN, Infinity, "60", null, undefined, 1e21, true]) expect(err({ ...base(), expiresIn: e }).field).toBe("expiresIn");
  });
});

describe("validateActivity: icon", () => {
  it("tên icon hợp lệ/sai", () => {
    expect(okv({ ...base(), icon: "git-branch" }).icon).toEqual({ name: "git-branch" });
    expect(okv({ ...base(), icon: "a".repeat(32) }).icon).toEqual({ name: "a".repeat(32) });
    for (const i of ["", "A", "1a", "a".repeat(33), "a b", "../x", "a_b", 5]) expect(err({ ...base(), icon: i })).toMatchObject({ code: "bad_icon" });
  });
  it("SVG qua bộ lọc, lỗi → bad_icon", () => {
    const a = okv({ ...base(), icon: '  <svg viewBox="0 0 24 24"><path d="M0 0L10 10"/></svg> ' });
    expect(a.icon).toEqual({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0L10 10"/></svg>' });
    expect(err({ ...base(), icon: '<svg onload="x()"></svg>' }).code).toBe("bad_icon");
    expect(err({ ...base(), icon: "<svg><script>1</script></svg>" }).code).toBe("bad_icon");
  });
});

describe("validateActivity: kích thước và đầu vào quái", () => {
  const big = (n: number) => ({ ...base(), title: "x".repeat(n) });
  it("quá 4096 byte → too_large (đo trước khi duyệt sâu)", () => {
    expect(err({ ...base(), subtitle: "x".repeat(5000) }).code).toBe("too_large");
    expect(err({ ...base(), note: "y".repeat(5000) }).code).toBe("too_large");
  });
  it("biên kích thước: đúng giới hạn qua, +1 vượt (đo bằng byte UTF-8 của JSON)", () => {
    // Dùng title ≤ 120 để không dính lỗi độ dài; padding bằng items không dùng được → dùng nhiều trường dài.
    const mk = (pad: number) => ({ id: "a", kind: "list", title: "t", expiresIn: 5, items: Array.from({ length: 8 }, () => ({ label: "x".repeat(10), value: "y".repeat(pad) })) });
    // Tìm pad lớn nhất còn ≤ 4096.
    let lo = 0, hi = 80;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (Buffer.byteLength(JSON.stringify(mk(mid))) <= 4096) lo = mid; else hi = mid - 1; }
    // 8 mục × 80 ký tự không đủ chạm trần 4096 → kiểm tra ngược: hợp lệ tối đa vẫn dưới trần.
    expect(Buffer.byteLength(JSON.stringify(mk(lo)))).toBeLessThanOrEqual(4096);
    expect(validateActivity(mk(lo), ctx()).ok).toBe(true);
    // Trần thật: chuỗi lạ làm vượt.
    const over = { ...mk(80), junk: "z".repeat(4096) };
    expect(err(over).code).toBe("too_large");
  });
  it("đúng 4096 byte qua tầng đo, 4097 → too_large (kiểm bằng khóa lạ để cô lập tầng kích thước)", () => {
    // Với khóa lạ + kích thước hợp lệ → bad_schema (đã qua tầng kích thước); vượt → too_large.
    const shell = JSON.stringify({ ...base(), z: "" });
    const padTo = (total: number) => ({ ...base(), z: "q".repeat(total - Buffer.byteLength(shell)) });
    expect(Buffer.byteLength(JSON.stringify(padTo(4096)))).toBe(4096);
    expect(err(padTo(4096)).code).toBe("bad_schema");
    expect(Buffer.byteLength(JSON.stringify(padTo(4097)))).toBe(4097);
    expect(err(padTo(4097)).code).toBe("too_large");
  });
  it("chuỗi 1 MB trả nhanh", () => {
    const s = "a".repeat(1_000_000);
    const t0 = performance.now();
    expect(err(big(1_000_000)).code).toBe("too_large");
    expect(err({ ...base(), subtitle: s }).code).toBe("too_large");
    expect(err(`${s}`).code).toBe("bad_schema");
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it("Unicode nhiều byte tính theo byte", () => {
    // 1500 ký tự 3 byte = 4500 byte > 4096 dù chỉ 1500 ký tự
    expect(err({ ...base(), z: "あ".repeat(1500) }).code).toBe("too_large");
  });
  it("vòng tham chiếu không crash", () => {
    const o: Record<string, unknown> = { ...base() };
    o["self"] = o;
    expect(["bad_schema", "too_large"]).toContain(err(o).code);
    const items: unknown[] = []; items.push(items);
    expect(["bad_schema", "too_large"]).toContain(err({ ...base(), kind: "list", items }).code);
  });
  it("toJSON lạ, getter ném, Proxy ném: không crash", () => {
    expect(err({ ...base(), toJSON: () => ({}) }).code).toBe("bad_schema");
    const g = { ...base() };
    Object.defineProperty(g, "title", { enumerable: true, get() { throw new Error("boom"); } });
    expect(["bad_schema", "internal"]).toContain(err(g).code);
    const p = new Proxy({}, { ownKeys() { throw new Error("boom"); }, getPrototypeOf() { throw new Error("boom"); } });
    expect(err(p).code).toBe("internal");
  });
  it("ctx hỏng → internal, không ném", () => {
    expect(validateActivity(base(), null as unknown as LaValidateCtx).ok).toBe(false);
    expect(validateActivity(base(), { source: "a", now: Number.NaN, grants: ["liveActivity.write"] }).ok).toBe(false);
  });
  it("đầu vào bị đóng băng không bị sửa", () => {
    const i = Object.freeze({ ...base() });
    expect(validateActivity(i, ctx()).ok).toBe(true);
  });
});
