import { describe, expect, it } from "vitest";
import { decideSource, looksTruncated, parseJsonText, recoveryMessage, stripBom, type Attempts, type AttemptState } from "../../../src/core/safe-json";
import { forAll, g } from "../_pbt";

const SEED = Number(process.env.QA_SEED ?? 20261218);
const DOCS = [
  JSON.stringify({ a: 1, b: [1, 2, { c: "x" }], s: "Tiếng Việt: ăâđêôơư \"nháy\" \\ gạch" }),
  JSON.stringify([{ id: "1", t: "a,b:c{d}[e]" }, { id: "2", t: "\u0000\n\t" }], null, 2) + "\n",
  JSON.stringify({ v: 1, items: [] }),
  JSON.stringify({ emoji: "😀🙂", nested: { deep: { deeper: [[[]]] } } }),
];

describe("parseJsonText", () => {
  it("ok / BOM / NUL cuối / khoảng trắng", () => {
    expect(parseJsonText('{"a":1}')).toMatchObject({ ok: true, value: { a: 1 }, bom: false, nulTrimmed: false });
    expect(parseJsonText('\ufeff{"a":1}')).toMatchObject({ ok: true, value: { a: 1 }, bom: true });
    expect(parseJsonText('{"a":1}\u0000\u0000\u0000')).toMatchObject({ ok: true, nulTrimmed: true });
    expect(parseJsonText(' \n{"a":1}\r\n ')).toMatchObject({ ok: true });
    expect(stripBom("\ufeffx")).toBe("x");
  });
  it("rỗng: chuỗi rỗng, chỉ khoảng trắng, chỉ BOM, toàn NUL", () => {
    for (const t of ["", "   \n\t", "\ufeff", "\u0000\u0000\u0000\u0000", "\ufeff \u0000"]) expect(parseJsonText(t), JSON.stringify(t)).toMatchObject({ ok: false, kind: "empty" });
  });
  it("sai cú pháp khác với cụt", () => {
    for (const t of ["{a:1}", "{\"a\":1}}", "{\"a\":1,}", "garbage", "{\"a\" 1}", "[1 2]", "}{"]) expect(parseJsonText(t), t).toMatchObject({ ok: false, kind: "syntax" });
    for (const t of ["{\"a\":", "{\"a\":1,", "[1,2", "{\"a\":\"abc", "{\"a\":[{\"b\":"]) expect(parseJsonText(t), t).toMatchObject({ ok: false, kind: "truncated" });
  });
  it("sai hình dạng: shape trả undefined hoặc ném", () => {
    const isArr = (v: unknown) => (Array.isArray(v) ? v : undefined);
    expect(parseJsonText("[1]", isArr)).toMatchObject({ ok: true, value: [1] });
    expect(parseJsonText("{}", isArr)).toMatchObject({ ok: false, kind: "shape" });
    expect(parseJsonText("1", () => { throw new Error("x"); })).toMatchObject({ ok: false, kind: "shape" });
  });
  it("KHÔNG ném với bất kỳ chuỗi nào (kể cả ký tự lạ, rất dài)", async () => {
    await forAll(g.string(80, "{}[]\",:\\ \n\u0000\ufeffabc123-.eE+tfnul"), (s) => { parseJsonText(s); }, { seed: SEED, runs: 400 });
    expect(parseJsonText("[".repeat(100_000)).ok).toBe(false); // lồng quá sâu: không sập
  });
  it("cắt cụt ở MỌI vị trí (theo ký tự) của tài liệu mẫu: không bao giờ 'ok' sai", () => {
    let cases = 0;
    for (const doc of DOCS) {
      const full = parseJsonText(doc);
      expect(full.ok).toBe(true);
      for (let k = 0; k < doc.length; k++) {
        const r = parseJsonText(doc.slice(0, k));
        cases++;
        // Một tiền tố chỉ hợp lệ nếu phần bị cắt chỉ là khoảng trắng cuối.
        if (doc.slice(k).trim() === "") { expect(r.ok, `${k}`).toBe(true); continue; }
        expect(r.ok, `${doc.slice(0, 20)}… @${k}`).toBe(false);
        if (!r.ok) expect(["empty", "truncated"]).toContain(r.kind);
      }
    }
    expect(cases).toBeGreaterThan(200);
  });
  it("cắt cụt ở MỌI vị trí BYTE (cắt giữa ký tự UTF-8 nhiều byte → ký tự thay thế)", () => {
    for (const doc of DOCS) {
      const buf = Buffer.from(doc, "utf8");
      for (let k = 0; k < buf.length; k++) {
        const r = parseJsonText(buf.subarray(0, k).toString("utf8"));
        if (buf.subarray(k).toString("utf8").trim() === "") { expect(r.ok).toBe(true); continue; }
        expect(r.ok, `@${k}`).toBe(false);
      }
    }
  });
  it("looksTruncated", () => {
    expect(looksTruncated("{\"a\":[1,")).toBe(true);
    expect(looksTruncated("{\"a\":\"x\\\"")).toBe(true);
    expect(looksTruncated("{\"a\":1}")).toBe(false);
  });
  it("thuộc tính: tài liệu sinh ngẫu nhiên parse lại đúng, mọi tiền tố thực sự là cụt/rỗng", async () => {
    const doc = g.record({ s: g.string(12), n: g.int(-1000, 1000), arr: g.array(g.string(6), 0, 5), b: g.bool() });
    await forAll(doc, (v) => {
      const text = JSON.stringify(v);
      const r = parseJsonText(text);
      if (!r.ok || JSON.stringify(r.value) !== text) return false;
      for (let k = 0; k < text.length; k++) if (parseJsonText(text.slice(0, k)).ok) return false;
      return true;
    }, { seed: SEED, runs: 150 });
  });
});

const A = (main: AttemptState, tmp?: AttemptState, bak?: AttemptState): Attempts => ({ main: { state: main }, ...(tmp ? { tmp: { state: tmp } } : {}), ...(bak ? { bak: { state: bak } } : {}) });

describe("decideSource", () => {
  it("file chính tốt: dùng, không báo gì (kể cả khi tmp/bak khác)", () => {
    expect(decideSource(A("ok", "ok", "ok"))).toMatchObject({ use: "main", restored: false, lost: false, quarantineMain: false });
  });
  it("file chính không tồn tại = cài mới/đặt lại: KHÔNG sống lại từ .bak/.tmp", () => {
    expect(decideSource(A("missing", "ok", "ok"))).toMatchObject({ use: "none", fresh: true, restored: false, lost: false });
  });
  it("file chính hỏng (mọi kiểu) + bak tốt → khôi phục từ bak, cách ly + sửa file chính", () => {
    for (const bad of ["empty", "truncated", "syntax", "shape", "too-large"] as const)
      expect(decideSource(A(bad, undefined, "ok")), bad).toMatchObject({ use: "bak", restored: true, quarantineMain: true, repairMain: true, problem: bad });
  });
  it("tmp hợp lệ mới hơn bak: ưu tiên tmp", () => {
    expect(decideSource(A("truncated", "ok", "ok"))).toMatchObject({ use: "tmp", restored: true });
    expect(decideSource(A("truncated", "truncated", "ok"))).toMatchObject({ use: "bak" });
  });
  it("hỏng hết → mất (lost), cách ly file chính", () => {
    expect(decideSource(A("syntax", "empty", "truncated"))).toMatchObject({ use: "none", lost: true, quarantineMain: true, restored: false });
    expect(decideSource(A("empty"))).toMatchObject({ use: "none", lost: true });
  });
  it("file chính bị khóa (không phải hỏng): dùng bak trong bộ nhớ nhưng KHÔNG cách ly, KHÔNG ghi đè; không có bak thì không 'mất'", () => {
    expect(decideSource(A("unreadable", undefined, "ok"))).toMatchObject({ use: "bak", restored: true, quarantineMain: false, repairMain: false });
    expect(decideSource(A("unreadable"))).toMatchObject({ use: "none", lost: false, quarantineMain: false });
  });
});

describe("recoveryMessage", () => {
  it("vi/en, nêu lý do, không chứa đường dẫn/nội dung", () => {
    const m = recoveryMessage({ kind: "restored", label: "Cài đặt", from: "bak", problem: "truncated" }, true);
    expect(m).toContain("Cài đặt"); expect(m).toContain("bị cắt cụt"); expect(m).toContain("bản sao lưu");
    expect(recoveryMessage({ kind: "restored", label: "Settings", from: "bak", problem: "syntax" }, false)).toMatch(/restored from the backup/);
    expect(recoveryMessage({ kind: "lost", label: "Tasks", problem: "empty" }, false)).toMatch(/starting empty/);
    expect(recoveryMessage({ kind: "lost", label: "Việc", problem: "empty" }, true)).toMatch(/bắt đầu lại từ trống/);
  });
});
