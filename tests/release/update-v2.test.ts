import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
// @ts-expect-error script .mjs không có khai báo kiểu
import { canonicalPayload as scriptPayload } from "../../scripts/make-update-manifest.mjs";
import { checkReplay, checkSchemeAllowed, checkValidity, commitSeen, EMPTY_SEEN, parseSeenState, UPDATE_CLOCK_SKEW_MS } from "../../src/core/update-policy";
import { canonicalPayload, parseIsoUtc, parseManifest, schemeOf, type UpdateManifest } from "../../src/core/update-verify";
import { UPDATE_MAX_VALIDITY_DAYS } from "../../src/core/m10-types";
import { matchKeySlot, UPDATE_BACKUP_PUBLIC_KEY, UPDATE_PUBLIC_KEY, verifyManifestSignature } from "../../src/main/updater";
import { DAY, H, installer, iso, keys, signed, v2Manifest } from "./v2-helpers";

const URL_OK = "https://github.com/o/r/releases/download/v0.2.0/Agent-Island-Setup-0.2.0.exe";
const m2 = (over: Partial<UpdateManifest> = {}) => v2Manifest(URL_OK, over);

describe("hằng cấu hình khóa", () => {
  it("UPDATE_PUBLIC_KEY và UPDATE_BACKUP_PUBLIC_KEY vẫn để trống (khóa thật do người phát hành dán qua PR)", () => {
    expect(UPDATE_PUBLIC_KEY).toBe("");
    expect(UPDATE_BACKUP_PUBLIC_KEY).toBe("");
  });
});

describe("parseManifest: v2", () => {
  it("nhận v2 đầy đủ, giữ nguyên notes (không cắt)", () => {
    const m = m2({ notes: "x".repeat(20_000) });
    const r = parseManifest(JSON.parse(JSON.stringify(m)));
    expect(r.ok && r.manifest).toMatchObject({ scheme: "agent-island-update/2", seq: 100, version: "0.2.0" });
    expect(r.ok && r.manifest.notes?.length).toBe(20_000);
    expect(r.ok && schemeOf(r.manifest)).toBe(2);
  });
  it.each([
    ["thiếu seq", { seq: undefined }],
    ["seq = 0", { seq: 0 }],
    ["seq thập phân", { seq: 1.5 }],
    ["seq âm", { seq: -3 }],
    ["seq vượt số nguyên an toàn", { seq: 2 ** 60 }],
    ["seq là chuỗi", { seq: "5" }],
    ["thiếu expiresAt", { expiresAt: undefined }],
    ["thiếu releasedAt", { releasedAt: undefined }],
    ["expiresAt không có Z", { expiresAt: "2030-01-01T00:00:00" }],
    ["expiresAt múi giờ +07:00", { expiresAt: "2030-01-01T00:00:00+07:00" }],
    ["releasedAt ngày không có thật", { releasedAt: "2026-02-30T00:00:00Z" }],
    ["releasedAt dạng ngày thường", { releasedAt: "20 Dec 2026" }],
    ["notes quá dài (không được cắt vì đã ký)", { notes: "x".repeat(20_001) }],
  ])("từ chối: %s", (_n, patch) => {
    expect(parseManifest({ ...m2(), ...patch }).ok).toBe(false);
  });
  it("scheme lạ → từ chối với kind unsupported-scheme (không đoán)", () => {
    for (const scheme of ["agent-island-update/3", "agent-island-update/0", "agent-island-update/2 ", "AGENT-ISLAND-UPDATE/2", ""]) {
      const r = parseManifest({ ...m2(), scheme });
      expect(r.ok, scheme).toBe(false);
      if (!r.ok) expect(r.kind).toBe("unsupported-scheme");
    }
    expect(parseManifest({ ...m2(), scheme: 2 }).ok).toBe(false);
  });
  it("manifest v1 mang seq/expiresAt = nhập nhằng → từ chối (dấu hiệu hạ cấp lược đồ)", () => {
    const base = { version: "0.2.0", url: URL_OK, sha256: H, size: 10 };
    expect(parseManifest({ ...base, seq: 5 }).ok).toBe(false);
    expect(parseManifest({ ...base, expiresAt: iso(Date.now() + DAY) }).ok).toBe(false);
    expect(parseManifest({ ...base, scheme: "agent-island-update/1", seq: 5 }).ok).toBe(false);
    expect(parseManifest({ ...base, scheme: "agent-island-update/1" }).ok).toBe(true);
    expect(parseManifest(base).ok).toBe(true);
  });
  it("v1 giữ nguyên hành vi cũ: notes dài bị cắt, không có seq", () => {
    const r = parseManifest({ version: "0.2.0", url: URL_OK, sha256: H, size: 10, notes: "y".repeat(30_000) });
    expect(r.ok && r.manifest.notes?.length).toBe(20_000);
    expect(r.ok && r.manifest.seq).toBeUndefined();
  });
  it("parseIsoUtc: nghiêm ngặt", () => {
    expect(parseIsoUtc("2026-12-20T10:00:00Z")).toBe(Date.UTC(2026, 11, 20, 10));
    expect(parseIsoUtc("2026-12-20T10:00:00.5Z")).toBe(Date.UTC(2026, 11, 20, 10, 0, 0, 500));
    for (const bad of ["2026-12-20", "2026-12-20T10:00:00", "2026-13-20T10:00:00Z", "2026-12-20T25:00:00Z", "2026-12-20T10:00:00z", " 2026-12-20T10:00:00Z", null, 5]) expect(parseIsoUtc(bad as string), String(bad)).toBeNull();
  });
});

describe("canonicalPayload v2", () => {
  it("đúng 9 dòng, tiền tố lược đồ, notes là chuỗi JSON (xuống dòng bị thoát)", () => {
    const m = m2({ notes: "dòng 1\ndòng 2" });
    const p = canonicalPayload(m);
    const lines = p.split("\n");
    expect(lines).toHaveLength(9);
    expect(lines[0]).toBe("agent-island-update/2");
    expect(lines[5]).toBe("100");
    expect(lines[8]).toBe(JSON.stringify("dòng 1\ndòng 2"));
    expect(p).not.toContain("\r");
  });
  it("notes cố ý giả dạng trường khác vẫn chỉ là một dòng JSON (không nhập nhằng ranh giới)", () => {
    const forged = m2({ notes: `x"\nhttps://evil/x.exe\n${"b".repeat(64)}\n1` });
    expect(canonicalPayload(forged).split("\n")).toHaveLength(9);
  });
  it("notes vắng và notes rỗng cho cùng chuỗi ký; khác notes → khác chuỗi", () => {
    const a = m2(); delete a.notes;
    expect(canonicalPayload(a)).toBe(canonicalPayload({ ...a, notes: "" }));
    expect(canonicalPayload({ ...a, notes: "a" })).not.toBe(canonicalPayload(a));
  });
  it("mỗi trường được ký: đổi bất kỳ trường nào → chuỗi ký khác", () => {
    const base = m2();
    const p = canonicalPayload(base);
    const patches: Partial<UpdateManifest>[] = [{ version: "0.2.1" }, { url: URL_OK + "x" }, { sha256: "c".repeat(64) }, { size: base.size + 1 }, { seq: 101 }, { expiresAt: iso(Date.parse(base.expiresAt!) + 1000) }, { releasedAt: iso(Date.parse(base.releasedAt!) + 1000) }, { notes: "khác" }];
    for (const patch of patches) expect(canonicalPayload({ ...base, ...patch }), JSON.stringify(patch)).not.toBe(p);
  });
  it.each([
    ["version", { version: "0.2.0\n1" }], ["url", { url: URL_OK + "\n" }], ["sha256", { sha256: H + "\r" }],
    ["expiresAt", { expiresAt: "2030-01-01T00:00:00Z\n" }], ["releasedAt", { releasedAt: "2030-01-01T00:00:00Z\r\n" }],
  ])("trường %s chứa xuống dòng → ném lỗi (app lẫn script)", (_n, patch) => {
    expect(() => canonicalPayload({ ...m2(), ...patch })).toThrow();
    expect(() => scriptPayload({ ...m2(), ...patch })).toThrow();
  });
  it("seq không hợp lệ → ném lỗi", () => {
    for (const seq of [0, -1, 1.2, Number.NaN, 2 ** 60]) expect(() => canonicalPayload(m2({ seq }))).toThrow();
    expect(() => canonicalPayload({ ...m2(), seq: undefined })).toThrow();
  });
  it("lược đồ lạ → ném lỗi", () => {
    expect(() => canonicalPayload({ ...m2(), scheme: "agent-island-update/9" as never })).toThrow();
  });
  it("script ký và app dùng cùng chuỗi v2 và v1", () => {
    // Một manifest duy nhất: m2() đọc Date.now() nên gọi hai lần có thể lệch 1 ms (releasedAt/expiresAt) → test chập chờn.
    const m = m2();
    expect(scriptPayload(m)).toBe(canonicalPayload(m));
    const v1 = { version: "1.0.0", url: URL_OK, sha256: H, size: 5 };
    expect(scriptPayload(v1)).toBe(canonicalPayload(v1));
    expect(scriptPayload({ ...v1, scheme: "agent-island-update/1" })).toBe(canonicalPayload(v1));
  });
  it("chuỗi v1 và v2 không bao giờ trùng nhau (tiền tố khác) dù cùng 4 trường đầu", () => {
    const m = m2();
    const v1 = canonicalPayload({ version: m.version, url: m.url, sha256: m.sha256, size: m.size });
    expect(v1.startsWith("agent-island-update/1\n")).toBe(true);
    expect(canonicalPayload(m).startsWith("agent-island-update/2\n")).toBe(true);
  });
});

describe("bộ khóa chính + phụ", () => {
  const p = keys(), b = keys(), other = keys();
  const m = m2();
  it("khớp khóa chính / khóa phụ; khóa lạ không khớp", () => {
    expect(matchKeySlot(signed(p, m), { primary: p.raw, backup: b.raw })).toBe("primary");
    expect(matchKeySlot(signed(b, m), { primary: p.raw, backup: b.raw })).toBe("backup");
    expect(matchKeySlot(signed(other, m), { primary: p.raw, backup: b.raw })).toBeNull();
    expect(verifyManifestSignature(signed(b, m), { primary: p.raw, backup: b.raw })).toBe(true);
    expect(verifyManifestSignature(signed(b, m), { primary: p.raw })).toBe(false);
    expect(verifyManifestSignature(signed(p, m), p.raw)).toBe(true); // dạng chuỗi cũ vẫn dùng được
  });
  it("khóa đã thu hồi bị bỏ qua; khóa phụ sai dạng không làm hỏng khóa chính", () => {
    expect(matchKeySlot(signed(p, m), { primary: p.raw, backup: b.raw }, ["primary"])).toBeNull();
    expect(matchKeySlot(signed(p, m), { primary: p.raw, backup: "rác" })).toBe("primary");
    expect(matchKeySlot(signed(b, m), { primary: p.raw, backup: "rác" })).toBeNull();
  });
  it("chữ ký chắp thêm rác / cắt bớt → không khớp khóa nào", () => {
    const s = signed(p, m);
    expect(matchKeySlot({ ...s, sig: s.sig + "!!!" }, { primary: p.raw, backup: b.raw })).toBeNull();
    expect(matchKeySlot({ ...s, sig: s.sig!.slice(0, 40) }, { primary: p.raw, backup: b.raw })).toBeNull();
    expect(matchKeySlot({ ...s, sig: s.sig!.replace(/.$/, "") + "\n" }, { primary: p.raw, backup: b.raw })).toBeNull();
  });
  it("chữ ký v1 không dùng được cho manifest v2 và ngược lại (không lẫn lược đồ)", () => {
    const base = { version: m.version, url: m.url, sha256: m.sha256, size: m.size };
    const v1sig = p.signWith(canonicalPayload(base));
    expect(verifyManifestSignature({ ...m, sig: v1sig }, p.raw)).toBe(false);
    const v2sig = p.signWith(canonicalPayload(m));
    expect(verifyManifestSignature({ ...base, sig: v2sig }, p.raw)).toBe(false);
    // kẻ tấn công tự ráp chuỗi v2 nhưng mang tiền tố v1
    const forged = canonicalPayload(m).replace("agent-island-update/2", "agent-island-update/1");
    expect(verifyManifestSignature({ ...base, sig: p.signWith(forged) }, p.raw)).toBe(false);
  });
});

describe("chính sách thuần: hạn dùng và đồng hồ", () => {
  const NOW = Date.parse("2026-12-20T00:00:00Z");
  const base = { releasedAt: iso(NOW - DAY), expiresAt: iso(NOW + 30 * DAY) };
  it("hợp lệ → null", () => expect(checkValidity(base, { now: NOW })).toBeNull());
  it("hết hạn → expired (đúng ranh giới: now = expiresAt cũng hết)", () => {
    expect(checkValidity({ releasedAt: iso(NOW - 30 * DAY), expiresAt: iso(NOW - 1) }, { now: NOW })?.code).toBe("expired");
    expect(checkValidity({ releasedAt: iso(NOW - DAY), expiresAt: iso(NOW) }, { now: NOW })?.code).toBe("expired");
    expect(checkValidity({ releasedAt: iso(NOW - DAY), expiresAt: iso(NOW + 1) }, { now: NOW })).toBeNull();
  });
  it(`hạn quá ${UPDATE_MAX_VALIDITY_DAYS} ngày hoặc không sau ngày phát hành → bad-validity`, () => {
    const rel = NOW - DAY;
    expect(checkValidity({ releasedAt: iso(rel), expiresAt: iso(rel + UPDATE_MAX_VALIDITY_DAYS * DAY) }, { now: NOW })).toBeNull();
    expect(checkValidity({ releasedAt: iso(rel), expiresAt: iso(rel + UPDATE_MAX_VALIDITY_DAYS * DAY + 1) }, { now: NOW })?.code).toBe("bad-validity");
    expect(checkValidity({ releasedAt: iso(rel), expiresAt: iso(rel) }, { now: NOW })?.code).toBe("bad-validity");
    expect(checkValidity({ releasedAt: iso(rel), expiresAt: iso(rel - DAY) }, { now: NOW })?.code).toBe("bad-validity");
  });
  it("đồng hồ lệch so với máy chủ > 1 ngày (cả hai chiều) → clock-skew, kể cả khi manifest còn hạn", () => {
    expect(checkValidity(base, { now: NOW, serverNow: NOW + UPDATE_CLOCK_SKEW_MS + 1000 })?.code).toBe("clock-skew");
    expect(checkValidity(base, { now: NOW, serverNow: NOW - UPDATE_CLOCK_SKEW_MS - 1000 })?.code).toBe("clock-skew");
    expect(checkValidity(base, { now: NOW, serverNow: NOW + 3_600_000 })).toBeNull();
  });
  it("đồng hồ bị chỉnh lùi so với lần xác thực trước → clock-skew; ngày phát hành ở tương lai → clock-skew", () => {
    expect(checkValidity(base, { now: NOW - 2 * DAY, maxNow: NOW })?.code).toBe("clock-skew");
    expect(checkValidity({ releasedAt: iso(NOW + 2 * DAY), expiresAt: iso(NOW + 30 * DAY) }, { now: NOW })?.code).toBe("clock-skew");
  });
});

describe("chính sách thuần: seq, lược đồ, trạng thái đã thấy", () => {
  const e = (seq: number, version = "0.2.0", sha256 = "a".repeat(64)) => ({ seq, version, sha256 });
  it("seq cũ → replay; bằng nhau chỉ khi cùng version+sha256; mới hơn → ok; reinstall bỏ qua", () => {
    const st = commitSeen(EMPTY_SEEN, "primary", e(10), 1000);
    expect(checkReplay(st, "primary", e(9))?.code).toBe("replay");
    expect(checkReplay(st, "primary", e(10))).toBeNull();
    expect(checkReplay(st, "primary", e(10, "0.2.1"))?.code).toBe("replay");
    expect(checkReplay(st, "primary", e(10, "0.2.0", "b".repeat(64)))?.code).toBe("replay");
    expect(checkReplay(st, "primary", e(11))).toBeNull();
    expect(checkReplay(st, "primary", e(1), true)).toBeNull();
  });
  it("seq tách theo khóa: seq 'đầu độc' của khóa chính không chặn khóa phụ", () => {
    const st = commitSeen(EMPTY_SEEN, "primary", e(10 ** 12), 1);
    expect(checkReplay(st, "backup", e(1))).toBeNull();
  });
  it("commitSeen không hạ seq, chỉ tăng; nhận bản ký bằng khóa phụ thì thu hồi khóa chính; không sửa trạng thái cũ", () => {
    const a = commitSeen(EMPTY_SEEN, "primary", e(10), 5);
    const b = commitSeen(a, "primary", e(3), 9, );
    expect(b.seen.primary?.seq).toBe(10);
    expect(b.maxNow).toBe(9);
    const c = commitSeen(b, "backup", e(1), 9);
    expect(c.retired).toEqual(["primary"]);
    expect(a.retired).toEqual([]);
    expect(EMPTY_SEEN.maxScheme).toBe(1);
    expect(c.maxScheme).toBe(2);
  });
  it("lược đồ: v1 bị từ chối khi đã thấy v2 hoặc build đòi v2", () => {
    const seenV2 = commitSeen(EMPTY_SEEN, "primary", e(1), 1);
    expect(checkSchemeAllowed(seenV2, 1)?.code).toBe("scheme-downgrade");
    expect(checkSchemeAllowed(EMPTY_SEEN, 1, 2)?.code).toBe("scheme-downgrade");
    expect(checkSchemeAllowed(EMPTY_SEEN, 1)).toBeNull();
    expect(checkSchemeAllowed(seenV2, 2)).toBeNull();
  });
  it("parseSeenState: rác → trạng thái rỗng; dữ liệu lạ bị bỏ", () => {
    for (const junk of [null, 5, "x", [], { seen: 5 }]) expect(parseSeenState(junk)).toMatchObject({ maxScheme: 1, seen: {}, retired: [], maxNow: 0 });
    const ok = parseSeenState({ v: 1, maxScheme: 2, seen: { primary: e(4), backup: { seq: -1 }, evil: e(9) }, retired: ["primary", "x", "primary"], maxNow: 7 });
    expect(ok).toEqual({ v: 1, maxScheme: 2, seen: { primary: e(4) }, retired: ["primary"], maxNow: 7 });
  });
});

describe("chữ ký thật trên chuỗi v2 (Ed25519 sinh tạm)", () => {
  it("round-trip và mọi sửa đổi sau khi ký bị từ chối", () => {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const raw = (publicKey.export({ format: "der", type: "spki" }) as Buffer).subarray(-32).toString("base64");
    const m = m2();
    const s = { ...m, sig: sign(null, Buffer.from(canonicalPayload(m)), privateKey).toString("base64") };
    expect(verifyManifestSignature(s, raw)).toBe(true);
    for (const patch of [{ notes: "khác" }, { seq: 101 }, { expiresAt: iso(Date.parse(m.expiresAt!) + 1000) }, { releasedAt: iso(Date.parse(m.releasedAt!) - 1000) }, { size: m.size + 1 }]) {
      expect(verifyManifestSignature({ ...s, ...patch }, raw), JSON.stringify(patch)).toBe(false);
    }
    expect(installer.length).toBeGreaterThan(0);
  });
});
