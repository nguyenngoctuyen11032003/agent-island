import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateToken, hashToken, looksLikeToken, redactTokens, tokenPrefix, verifyToken } from "../../src/core/la-token";
import { permissionLevel, slugToId, validateManifest } from "../../src/core/la-manifest";
import { parseIslandUrl } from "../../src/core/la-url";
import { maskPrivate, toActivity, toView } from "../../src/core/la-map";
import { LA_PERMISSIONS, type LiveActivity } from "../../src/core/m9-types";

describe("token", () => {
  const rand = (n: number) => new Uint8Array(randomBytes(n));
  it("sinh: tiền tố + 43 ký tự base64url, mỗi lần khác", () => {
    const a = generateToken(rand), b = generateToken(rand);
    expect(a).toMatch(/^ail_[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(looksLikeToken(a)).toBe(true);
  });
  it("bộ sinh giả cho kết quả xác định; sai độ dài thì ném", () => {
    expect(generateToken((n) => new Uint8Array(n))).toBe("ail_" + "A".repeat(43));
    expect(() => generateToken(() => new Uint8Array(5))).toThrow();
  });
  it("băm sha256 hex, xác minh, so sánh", () => {
    const t = generateToken(rand);
    const h = hashToken(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(verifyToken(t, h)).toBe(true);
    expect(verifyToken(generateToken(rand), h)).toBe(false);
    expect(verifyToken(t, h.toUpperCase())).toBe(false);
    expect(verifyToken(t, h.slice(1))).toBe(false);
  });
  it("verify không ném với đầu vào lạ", () => {
    for (const x of [undefined, null, 5, {}, [], "", "ail_", "ail_" + "A".repeat(44), "x".repeat(1_000_000)]) {
      expect(verifyToken(x as unknown as string, "0".repeat(64))).toBe(false);
      expect(looksLikeToken(x as unknown as string)).toBe(false);
    }
    expect(verifyToken("ail_" + "A".repeat(43), null as unknown as string)).toBe(false);
  });
  it("tokenPrefix: 8 ký tự đầu sau tiền tố", () => {
    const t = "ail_" + "ABCDEFGH" + "x".repeat(35);
    expect(tokenPrefix(t)).toBe("ABCDEFGH");
    expect(tokenPrefix("khong-phai")).toBe("");
    expect(tokenPrefix(5 as unknown as string)).toBe("");
  });
  it("redactTokens che token đầy đủ, cắt cụt và Bearer", () => {
    const t = generateToken(rand);
    const out = redactTokens(`gọi với ${t} và ${t.slice(0, 14)} Authorization: Bearer abcdefgh12345 xong`);
    expect(out).not.toContain(t.slice(4, 20));
    expect(out).toContain("ail_***");
    expect(out).toContain("Bearer ***");
    expect(out).toContain("xong");
    expect(redactTokens("không có gì")).toBe("không có gì");
    expect(redactTokens(5 as unknown as string)).toBe("");
    const t0 = performance.now();
    redactTokens("Bearer" + " ".repeat(200_000) + "ail_".repeat(100_000));
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

const man = () => ({ name: "my-plugin", version: "1.2.3", author: "Ai đó", description: "Mô tả", permissions: ["liveActivity.write"] });
const mok = (x: unknown) => { const r = validateManifest(x); if (!r.ok) throw new Error(`${r.error.code}/${r.error.field}`); return r.value; };
const merr = (x: unknown) => { const r = validateManifest(x); if (r.ok) throw new Error("mong lỗi"); return r.error; };

describe("manifest", () => {
  it("hợp lệ (object và chuỗi JSON)", () => {
    expect(mok(man())).toMatchObject({ name: "my-plugin", version: "1.2.3", permissions: ["liveActivity.write"] });
    expect(mok(JSON.stringify(man())).name).toBe("my-plugin");
    expect(mok("\ufeff" + JSON.stringify(man())).name).toBe("my-plugin");
    const full = { ...man(), displayName: "Tên", apiVersion: 1, network: ["API.example.com", "a.b.org"], permissions: [...LA_PERMISSIONS] };
    expect(mok(full).network).toEqual(["api.example.com", "a.b.org"]);
    expect(mok({ ...man(), version: "1.0.0-beta.1" }).version).toBe("1.0.0-beta.1");
  });
  it("JSON hỏng → bad_json; > 8 KB → too_large", () => {
    expect(merr("{không").code).toBe("bad_json");
    expect(merr("x".repeat(9000)).code).toBe("too_large");
    expect(merr({ ...man(), description: "d".repeat(9000) }).code).toBe("too_large");
    expect(merr("[]").code).toBe("bad_schema");
    for (const x of [null, 5, [], undefined]) expect(merr(x).code).toBe("bad_schema");
  });
  it("name là slug", () => {
    for (const n of ["a", "A-b", "1ab", "a_b", "a".repeat(33), "", "a b", "../x", 5]) expect(merr({ ...man(), name: n }).field).toBe("name");
    expect(mok({ ...man(), name: "a".repeat(32) }).name).toHaveLength(32);
    expect(mok({ ...man(), name: "ab" }).name).toBe("ab");
  });
  it("version semver đơn giản", () => {
    for (const v of ["1", "1.2", "v1.2.3", "1.2.3.4", "1.2.x", "", 1]) expect(merr({ ...man(), version: v }).field).toBe("version");
  });
  it("giới hạn độ dài author/description/displayName; thiếu", () => {
    expect(mok({ ...man(), author: "a".repeat(80) }).author).toHaveLength(80);
    expect(merr({ ...man(), author: "a".repeat(81) }).field).toBe("author");
    expect(merr({ ...man(), description: "d".repeat(281) }).field).toBe("description");
    expect(merr({ ...man(), displayName: "d".repeat(49) }).field).toBe("displayName");
    const { author: _a, ...noAuthor } = man(); void _a;
    expect(merr(noAuthor).field).toBe("author");
    expect(mok({ ...man(), author: "A\u202eB" }).author).toBe("AB");
  });
  it("permissions: tập con LA_PERMISSIONS, không trùng, ≤ 8", () => {
    expect(merr({ ...man(), permissions: ["root"] }).field).toBe("permissions");
    expect(merr({ ...man(), permissions: ["network", "network"] }).field).toBe("permissions");
    expect(merr({ ...man(), permissions: "network" }).field).toBe("permissions");
    expect(merr({ ...man(), permissions: Array(9).fill("network") }).field).toBe("permissions");
    expect(merr({ ...man(), permissions: [5] }).field).toBe("permissions");
    expect(mok({ ...man(), permissions: [] }).permissions).toEqual([]);
  });
  it("network: tên miền công khai; từ chối IP/localhost/wildcard/ký tự lạ", () => {
    const bad = ["localhost", "127.0.0.1", "10.0.0.1", "192.168.1.1", "[::1]", "*.example.com", "*", "a.local", "foo.internal", "http://a.com", "a.com:80", "a.com/x", "a b.com", "-a.com", "a-.com", "a..com", "đ.com", "a.c", "1.2.3.4.5", "", " a.com", "a.com ", "x.localhost", "a.lan", "a.corp", 5];
    for (const h of bad) expect(merr({ ...man(), network: [h] }).field, String(h)).toBe("network");
    expect(merr({ ...man(), network: Array.from({ length: 9 }, (_, i) => `a${i}.com`) }).field).toBe("network");
    expect(merr({ ...man(), network: ["a.com", "A.com"] }).field).toBe("network");
    expect(merr({ ...man(), network: "a.com" }).field).toBe("network");
    expect(mok({ ...man(), network: ["xn--p1ai.xn--p1ai"] }).network).toHaveLength(1);
    expect(mok({ ...man(), network: [] }).network).toEqual([]);
  });
  it("apiVersion", () => {
    expect(merr({ ...man(), apiVersion: 2 }).code).toBe("unsupported_version");
    expect(merr({ ...man(), apiVersion: 0 }).code).toBe("bad_schema");
    expect(merr({ ...man(), apiVersion: 1.5 }).code).toBe("bad_schema");
    expect(merr({ ...man(), apiVersion: "1" }).code).toBe("bad_schema");
  });
  it("khóa lạ, __proto__", () => {
    expect(merr({ ...man(), scripts: { run: "calc" } })).toMatchObject({ code: "bad_schema", field: "scripts" });
    expect(merr(`{"name":"ab","version":"1.0.0","author":"a","description":"d","permissions":[],"__proto__":{"x":1}}`).field).toBe("__proto__");
    expect(merr({ ...man(), main: "index.js" }).field).toBe("main");
  });
  it("lỗi không chứa nội dung", () => {
    const e = merr({ ...man(), description: "BÍMẬT".repeat(100) });
    expect(JSON.stringify(e)).not.toContain("BÍMẬT");
  });
  it("vòng tham chiếu / BigInt không ném", () => {
    const o: Record<string, unknown> = { ...man() }; o["self"] = o;
    expect(validateManifest(o).ok).toBe(false);
    expect(validateManifest({ ...man(), version: 1n }).ok).toBe(false);
  });
  it("permissionLevel / slugToId", () => {
    expect(permissionLevel("liveActivity.write")).toBe("basic");
    for (const p of ["network", "actions.callback", "priority.high", "notifications.write"] as const) expect(permissionLevel(p)).toBe("sensitive");
    for (const [i, o] of [["My Plugin!", "my-plugin"], ["Đồng hồ Việt", "dong-ho-viet"], ["123", "p-123"], ["", "plugin"], ["a", "a-p"], ["---", "plugin"], ["x".repeat(100), "x".repeat(32)], ["Ünïcode", "unicode"]] as const) expect(slugToId(i)).toBe(o);
    for (const x of ["😀😀", "a b c d e f g h i j k l m n o p q r s t u v w x y z 0 1", "__", 5 as unknown as string]) expect(slugToId(x)).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
  });
});

describe("island://", () => {
  const okp = (u: string) => { const r = parseIslandUrl(u); if (!r.ok) throw new Error(u); return r.value; };
  it("hợp lệ", () => {
    expect(okp("island://focus")).toEqual({ host: "focus" });
    expect(okp("island://open/live")).toEqual({ host: "open", arg: "live" });
    expect(okp("island://open/focus-mode")).toEqual({ host: "open", arg: "focus-mode" });
    expect(okp("island://activity/build-1")).toEqual({ host: "activity", arg: "build-1" });
    expect(okp("island://activity/a:b_c.d")).toEqual({ host: "activity", arg: "a:b_c.d" });
    expect(okp("ISLAND://OPEN/live")).toEqual({ host: "open", arg: "live" });
    expect(okp("island://Focus")).toEqual({ host: "focus" });
  });
  it("tấn công / dạng sai", () => {
    const bad = [
      "island://open/..%2f..", "island://open/%2e%2e", "island://open/../x", "island://x@open", "island://user:pw@open/live", "island:open/live", "island:/open/live", "island:open", "island://",
      "island://open", "island://open/", "island://open/live/", "island://open//live", "island:///open/live", "island://open/live/extra", "island://open/Live", "island://open/1live",
      "island://focus/x", "island://focus/", "island://focus:80", "island://open:80/live", "island://open/live?x=1", "island://open/live#f", "island://activity/", "island://activity/-a", "island://activity/a b",
      "island://activity/a\nb", "island://open/live\u0000", "island://open/liv\u00e9", "island://open\\live", "island://evil/x", "island://open.evil.com/live", "island://exec/calc", "island://run/cmd",
      "http://open/live", "file:///c:/x", "javascript:alert(1)", "data:text/html,x", "island://open/" + "a".repeat(33), "island://activity/" + "a".repeat(65), "island://open/live " , " island://focus",
      "x".repeat(201), "island://activity/" + "a".repeat(200), "", "island//open/live", "island://open/%6cive", "island://open/live%00", "island://open/live%",
    ];
    for (const u of bad) expect(parseIslandUrl(u).ok, JSON.stringify(u.slice(0, 40))).toBe(false);
    for (const x of [null, undefined, 5, {}, []]) expect(parseIslandUrl(x as unknown as string).ok).toBe(false);
  });
  it("biên độ dài 200", () => {
    expect(parseIslandUrl("island://activity/" + "a".repeat(64)).ok).toBe(true);
    expect(parseIslandUrl("island://focus" + "/".repeat(200)).ok).toBe(false);
  });
  it("chuỗi 1 MB trả nhanh", () => {
    const t0 = performance.now();
    expect(parseIslandUrl("island://" + "a/".repeat(500_000)).ok).toBe(false);
    expect(performance.now() - t0).toBeLessThan(50);
  });
});

const act = (over: Partial<LiveActivity> = {}): LiveActivity => ({
  v: 1, id: "b1", source: "ci", kind: "progress", title: "Build", subtitle: "main", icon: { name: "git-branch" }, progress: 0.4, endsAt: 99_000,
  actions: [{ id: "cancel", label: "Hủy" }], priority: "normal", tone: "run", privacy: "public", createdAt: 1000, updatedAt: 2000, expiresAt: 60_000, ...over,
});

describe("ánh xạ", () => {
  it("toActivity: key, priority, class, summary", () => {
    const m = toActivity(act());
    expect(m).toMatchObject({ key: "la:ci:b1", priority: 2, persistent: false, expiresAt: 60_000, createdAt: 1000, class: "normal" });
    expect(m.summary).toEqual({ icon: "git-branch", text: "Build", sub: "main", tone: "run", countdownTo: 99_000, progress: 0.4 });
    expect(m.data).toEqual(act());
  });
  it("priority low/normal/high → 1/2/3, không bao giờ 4", () => {
    expect(toActivity(act({ priority: "low" })).priority).toBe(1);
    expect(toActivity(act({ priority: "high" })).priority).toBe(3);
    expect(toActivity(act({ priority: "weird" as never })).priority).toBe(2);
    expect(toActivity(act({ priority: "high", kind: "alert", tone: "danger" })).class).toBe("normal");
  });
  it("icon SVG/thiếu → 'activity'; list → 'N mục'; thiếu progress/endsAt", () => {
    expect(toActivity(act({ icon: { svg: "<svg/>" } })).summary.icon).toBe("activity");
    expect(toActivity(act({ icon: undefined })).summary.icon).toBe("activity");
    const l = toActivity(act({ kind: "list", subtitle: undefined, items: [{ label: "a" }, { label: "b" }], progress: undefined, endsAt: undefined }));
    expect(l.summary.sub).toBe("2 mục");
    expect("progress" in l.summary).toBe(false);
    expect("countdownTo" in l.summary).toBe(false);
    expect(toActivity(act({ subtitle: undefined })).summary.sub).toBeUndefined();
  });
  it("toView + maskPrivate", () => {
    const v = toView(act(), "CI \u202eBot");
    expect(v.sourceName).toBe("CI Bot");
    expect(toView(act(), "").sourceName).toBe("ci");
    expect(maskPrivate(v)).toBe(v);
    const p = maskPrivate(toView(act({ privacy: "private", kind: "list", items: [{ label: "bí mật", value: "x" }, { label: "y" }], icon: { svg: "<svg/>" } }), "CI"));
    const s = JSON.stringify(p);
    for (const w of ["Build", "main", "bí mật", "Hủy", "<svg"]) expect(s).not.toContain(w);
    expect(p.title).toBe("****");
    expect(p.items).toEqual([{ label: "****", value: "****" }, { label: "****" }]);
    expect(p.actions).toEqual([{ id: "cancel", label: "****" }]);
    expect(p.icon).toBeUndefined();
    expect(p.progress).toBe(0.4);
    expect(maskPrivate(toView(act({ privacy: "private" }), "CI")).icon).toEqual({ name: "git-branch" });
  });
});

describe("token: SHA-256 và base64url tự cài đặt khớp node:crypto", () => {
  it("vector chuẩn và độ dài biên khối (0..200 byte, Unicode)", () => {
    expect(hashToken("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(hashToken("a".repeat(1000))).toBe(createHash("sha256").update("a".repeat(1000)).digest("hex"));
    for (let n = 0; n <= 200; n++) {
      const s = "x".repeat(n);
      expect(hashToken(s)).toBe(createHash("sha256").update(s).digest("hex"));
    }
    for (const s of ["xin chào 🎉", "あいう", "a\ud800b"]) expect(hashToken(s)).toBe(createHash("sha256").update(s, "utf8").digest("hex"));
  });
  it("base64url khớp Buffer cho 32 byte ngẫu nhiên", () => {
    for (let i = 0; i < 200; i++) {
      const b = new Uint8Array(randomBytes(32));
      expect(generateToken(() => b)).toBe("ail_" + Buffer.from(b).toString("base64url"));
    }
  });
});
