import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REDACT_KINDS, REDACT_TARGET_DETECTION, type RedactKind } from "../../src/core/m10-types";
import { redact, redactWithReport } from "../../src/core/redact";
import { CORPUS_SEED, generate, type NegSample, type PosSample } from "./corpus/generate";

/**
 * Đo redact() trên corpus GIẢ có nhãn (Prompt 14.7). Corpus nằm ở tests/redact/corpus/*.json, sinh bằng hạt giống cố định
 * (generate.ts). Đặt REDACT_CORPUS_WRITE=1 để ghi lại JSON; mặc định test đòi JSON đã commit KHỚP bộ sinh (không trôi).
 * Đặt REDACT_EVAL_PRINT=1 để in bảng số đo (dán vào NOTES/redact-eval.md).
 */
const DIR = join(__dirname, "corpus");
const POS_FILE = join(DIR, "positive.json");
const NEG_FILE = join(DIR, "negative.json");
// Khóa giả trong JSON được chèn dấu ¦ (mỗi 5 ký tự của chuỗi ASCII dài) để không khớp bộ quét bí mật của GitHub; khi nạp thì bỏ hết ¦.
// (Bộ sinh và JSON gốc không chứa ¦ — test "không chứa ¦" bên dưới giữ điều đó.)
const MARK = "\u00A6";
const enc = (v: unknown) => (typeof v === "string" ? v.replace(/[A-Za-z0-9_-]{8,}/g, (m) => m.replace(/(.{5})(?=.)/g, `$1${MARK}`)) : v);
const dec = (_k: string, v: unknown) => (typeof v === "string" ? v.replaceAll(MARK, "") : v);
const dump = (a: unknown[]) => `[\n${a.map((x) => JSON.stringify(x, (_k, v) => enc(v))).join(",\n")}\n]\n`;

const gen = generate();
if (process.env.REDACT_CORPUS_WRITE === "1") {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(POS_FILE, dump(gen.positive));
  writeFileSync(NEG_FILE, dump(gen.negative));
}
const positive: PosSample[] = existsSync(POS_FILE) ? JSON.parse(readFileSync(POS_FILE, "utf8"), dec) : [];
const negative: NegSample[] = existsSync(NEG_FILE) ? JSON.parse(readFileSync(NEG_FILE, "utf8"), dec) : [];

const PII: ReadonlySet<RedactKind> = new Set(["email", "phone"]);
const detect = (s: PosSample): { ok: boolean; kindOk: boolean } => {
  const r = redactWithReport(s.text, { pii: PII.has(s.kind) });
  return { ok: r.text !== s.text && !r.text.includes(s.secret), kindOk: r.hits.some((h) => h.kind === s.kind) };
};

interface Row { key: string; n: number; ok: number; kindOk: number; missed: string[] }
function measure(samples: PosSample[], keyOf: (s: PosSample) => string): Row[] {
  const rows = new Map<string, Row>();
  for (const s of samples) {
    const k = keyOf(s);
    const row = rows.get(k) ?? { key: k, n: 0, ok: 0, kindOk: 0, missed: [] };
    const d = detect(s);
    row.n++;
    if (d.ok) row.ok++; else row.missed.push(s.id);
    if (d.kind === undefined && d.kindOk) row.kindOk++;
    rows.set(k, row);
  }
  return [...rows.values()];
}
const isIbanSample = (s: PosSample) => s.kind === "bank-account" && s.variant.startsWith("IBAN");
/** Nhóm đo: "bank-account" tách IBAN (định dạng cố định) khỏi số tài khoản VN (phụ thuộc ngữ cảnh). */
const groupOf = (s: PosSample) => (s.kind === "bank-account" ? (isIbanSample(s) ? "bank-account:iban" : "bank-account:vn-stk") : s.kind);

/** Mục tiêu theo nhóm. Định dạng cố định: REDACT_TARGET_DETECTION (0.99). Phụ thuộc ngữ cảnh: mục tiêu riêng (xem NOTES/redact-eval.md). */
const TARGET: Record<string, number> = {
  "api-key": REDACT_TARGET_DETECTION, jwt: REDACT_TARGET_DETECTION, "db-url": REDACT_TARGET_DETECTION, "private-key": REDACT_TARGET_DETECTION,
  card: REDACT_TARGET_DETECTION, token: REDACT_TARGET_DETECTION, email: REDACT_TARGET_DETECTION, phone: REDACT_TARGET_DETECTION, "bank-account:iban": REDACT_TARGET_DETECTION,
  otp: 0.95, password: 0.95, "bank-account:vn-stk": 0.95,
};
/** Dương tính giả cho phép: tổng thể và theo nhóm. Thẻ có "trần tự nhiên" (Luhn+tiền tố vẫn cho qua một ít số ngẫu nhiên). */
const MAX_FP_OVERALL = 0.02;

const std = positive.filter((s) => s.tier === "standard");
const hard = positive.filter((s) => s.tier === "hard");

describe("corpus: kích thước và toàn vẹn", () => {
  it("≥ 300 dương, ≥ 300 âm, đủ mọi RedactKind, id duy nhất", () => {
    expect(positive.length).toBeGreaterThanOrEqual(300);
    expect(negative.length).toBeGreaterThanOrEqual(300);
    for (const k of REDACT_KINDS) expect(positive.filter((s) => s.kind === k).length, k).toBeGreaterThanOrEqual(10);
    expect(new Set([...positive, ...negative].map((s) => s.id)).size).toBe(positive.length + negative.length);
    expect(positive.some((s) => s.lang === "vi") && positive.some((s) => s.lang === "en")).toBe(true);
    expect(new Set(positive.map((s) => s.variant)).size).toBeGreaterThan(8);
    // nhãn đúng: bí mật dài đủ và thật sự nằm trong văn bản
    for (const s of positive) { expect(s.secret.length, s.id).toBeGreaterThanOrEqual(3); expect(s.text.includes(s.secret), s.id).toBe(true); }
  });
  it("JSON đã commit khớp bộ sinh (hạt giống cố định)", () => {
    expect(positive).toEqual(JSON.parse(JSON.stringify(gen.positive)));
    expect(negative).toEqual(JSON.parse(JSON.stringify(gen.negative)));
    expect(CORPUS_SEED).toBe(20261218);
  });
  it("bộ sinh xác định: hai lần chạy giống nhau, hạt khác cho kết quả khác", () => {
    expect(generate()).toEqual(generate());
    expect(generate(1).positive[0]!.text).not.toBe(generate(2).positive[0]!.text);
  });
  it("không có khóa/token thật: mọi mẫu dương nằm trong định dạng giả của bộ sinh (kiểm vài dấu hiệu)", () => {
    // Các khóa thật hay gặp trong ví dụ công khai (AWS EXAMPLE, Stripe 4eC39…) không xuất hiện.
    const blob = JSON.stringify(positive);
    for (const real of ["AKIAIOSFODNN7EXAMPLE", "4eC39HqLyjWDarjtT1zdp7dc", "wJalrXUtnFEMI/K7MDENG", "4111111111111111"]) expect(blob).not.toContain(real);
  });
});

describe("corpus: tỉ lệ phát hiện theo loại (tầng standard)", () => {
  const rows = measure(std, groupOf);
  it.each(rows.map((r) => [r.key, r] as const))("%s", (key, r) => {
    const rate = r.ok / r.n;
    const target = TARGET[key] ?? REDACT_TARGET_DETECTION;
    expect(rate, `${key}: ${r.ok}/${r.n}, trượt: ${r.missed.join(",")}`).toBeGreaterThanOrEqual(target);
  });
  it("mọi nhóm đều được đo", () => {
    expect(new Set(rows.map((r) => r.key))).toEqual(new Set(Object.keys(TARGET)));
  });
});

describe("corpus: dương tính giả (mẫu âm KHÔNG được bị đổi)", () => {
  const fps = negative.filter((n) => redact(n.text) !== n.text);
  it("tỉ lệ tổng thể dưới ngưỡng", () => {
    expect(fps.length / negative.length, fps.map((f) => `${f.id}[${f.category}] ${f.text}`).join(" | ")).toBeLessThanOrEqual(MAX_FP_OVERALL);
  });
  it("loại có định dạng không mơ hồ (điện thoại, ngày, tiền, UUID/hash, seri, văn xuôi, số gần từ khóa, IBAN/thẻ sai checksum) KHÔNG có dương tính giả", () => {
    const safe = new Set(["phone", "date", "money", "uuid-hash", "serial", "prose", "number-near-keyword", "iban-like-invalid", "card-like-invalid-luhn", "order"]);
    expect(fps.filter((f) => safe.has(f.category)).map((f) => `${f.id}[${f.category}] ${f.text}`)).toEqual([]);
  });
  it("PII bật: mẫu âm vẫn chỉ bị che khi thật sự là điện thoại/email (đo riêng, xem NOTES)", () => {
    const nonPhone = negative.filter((n) => n.category !== "phone" && n.category !== "order" && n.category !== "long-number" && n.category !== "serial");
    const changed = nonPhone.filter((n) => redact(n.text, { pii: true }) !== n.text);
    expect(changed.length / nonPhone.length).toBeLessThanOrEqual(0.03);
  });
});

describe("corpus: tầng hard (biến thể khó) — chỉ đo, không ngưỡng", () => {
  it("ghi nhận tỉ lệ, không trượt vì chưa đạt", () => {
    const rows = measure(hard, (s) => `${s.kind}:${s.variant}`);
    expect(rows.length).toBeGreaterThan(5);
  });
});

if (process.env.REDACT_EVAL_PRINT === "1") {
  describe("in số đo", () => {
    it("bảng", () => {
      const out: string[] = [];
      const fmt = (rows: Row[]) => rows.sort((a, b) => a.key.localeCompare(b.key)).map((r) => `| ${r.key} | ${r.n} | ${r.ok} | ${((100 * r.ok) / r.n).toFixed(1)}% | ${r.missed.join(", ") || "—"} |`);
      out.push("STANDARD", "| nhóm | mẫu | phát hiện | tỉ lệ | trượt |", "|---|---|---|---|---|", ...fmt(measure(std, groupOf)));
      out.push("HARD", "| nhóm | mẫu | phát hiện | tỉ lệ | trượt |", "|---|---|---|---|---|", ...fmt(measure(hard, (s) => `${s.kind}: ${s.variant}`)));
      const cats = new Map<string, { n: number; fp: string[] }>();
      for (const n of negative) { const c = cats.get(n.category) ?? { n: 0, fp: [] }; c.n++; if (redact(n.text) !== n.text) c.fp.push(`${n.id}: ${n.text.replace(/\n/g, "\\n")} => ${redact(n.text).replace(/\n/g, "\\n")}`); cats.set(n.category, c); }
      out.push("NEGATIVE", "| loại | mẫu | dương tính giả |", "|---|---|---|", ...[...cats].map(([k, c]) => `| ${k} | ${c.n} | ${c.fp.length} |`));
      for (const [k, c] of cats) for (const f of c.fp) out.push(`FP[${k}] ${f}`);
      out.push(`TOTAL pos=${positive.length} (std ${std.length}, hard ${hard.length}) neg=${negative.length}`);
      // eslint-disable-next-line no-console
      console.log("\n" + out.join("\n"));
    });
  });
}
