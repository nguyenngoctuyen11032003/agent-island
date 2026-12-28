// Thư viện dùng chung của tầng Fuzz (M11, Prompt 15.1). Không import electron; không phụ thuộc npm.
//  - SEED: mặc định CỐ ĐỊNH (xác định trong CI); chạy tay đổi bằng QA_SEED=<số>, QA_RUNS=<hệ số> (xem `scale`).
//  - Bí mật giả sinh NGẪU NHIÊN LÚC CHẠY (không có chuỗi trông như khóa thật trong mã nguồn → không vướng quét bí mật).
//  - capture(): bắt mọi thứ in ra (console/stdout/stderr) + lỗi không bắt được, để quét rò bí mật.
//  - Hạn thời gian mỗi ca: `timed`/`TimeBudget` ghi lại ca chậm nhất để phát hiện treo/ReDoS (đo sau ca; ca treo vô hạn sẽ bị timeout của test).
import { connect, type Socket } from "node:net";
import { performance } from "node:perf_hooks";
import { envRuns, envSeed, makeRng, type Rng } from "../_pbt";

export { makeRng, envSeed, envRuns };
export type { Rng };

/** Hạt giống mặc định cố định cho CI; QA_SEED đổi khi chạy tay. */
export const SEED = envSeed() ?? 20261218;
/** Hệ số quy mô: QA_RUNS=300 → ×3 so với mặc định 100. Mặc định 1. */
export const scale = (): number => Math.max(1, envRuns(100) / 100);
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── Bí mật giả (sinh lúc chạy) ─────────────────────────
const ALNUM = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const UPPER_NUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const body = (r: Rng, n: number, alpha = ALNUM): string => { let s = ""; for (let i = 0; i < n; i++) s += alpha[r.int(0, alpha.length - 1)]; return s; };

export interface FakeSecrets {
  /** Dạng khóa API kiểu `sk-…`. */ sk: string;
  /** Dạng khóa Anthropic `sk-ant-…`. */ ant: string;
  /** Dạng AWS access key. */ aws: string;
  /** Dạng token GitHub. */ gh: string;
  /** Dạng token Live Activity (`ail_` + 43 ký tự). */ ail: string;
  /** Dạng token môi trường từ xa của hook (`aie_…`). */ aie: string;
  /** Nội dung riêng tư thường (không phải khóa): không được lọt vào thông báo lỗi/log. */ private: string;
  all: string[];
}
export function fakeSecrets(r: Rng): FakeSecrets {
  const sk = "sk-" + body(r, 48);
  const ant = "sk-" + "ant-" + body(r, 80);
  const aws = "AK" + "IA" + body(r, 16, UPPER_NUM);
  const gh = "gh" + "p_" + body(r, 36);
  const ail = "ail" + "_" + body(r, 43, ALNUM + "-_");
  const aie = "aie" + "_" + body(r, 42);
  const priv = "PRIV-" + body(r, 20);
  return { sk, ant, aws, gh, ail, aie, private: priv, all: [sk, ant, aws, gh, ail, aie, priv] };
}
/** Các mẩu bí mật rò dạng cắt cụt (log hay cắt/đệm): đầu, giữa. Chỉ dùng ≥ 12 ký tự để không trùng ngẫu nhiên. */
export function leakedAny(haystack: string, secrets: readonly string[]): string[] {
  const out: string[] = [];
  for (const s of secrets) {
    if (haystack.includes(s)) { out.push(s.slice(0, 8) + "…"); continue; }
    const mid = s.slice(Math.max(0, Math.floor(s.length / 2) - 8), Math.floor(s.length / 2) + 8);
    if (mid.length >= 12 && haystack.includes(mid)) out.push(s.slice(0, 8) + "…(giữa)");
  }
  return out;
}

// ───────────────────────── Bắt đầu ra + lỗi không bắt được ─────────────────────────
export interface Capture { text(): string; uncaught: unknown[]; stop(): void }
export function capture(): Capture {
  const lines: string[] = [];
  const o = { so: process.stdout.write, se: process.stderr.write, ...Object.fromEntries((["log", "info", "warn", "error", "debug"] as const).map((k) => [k, console[k]])) } as unknown as Record<string, never>;
  const take = (...a: unknown[]): boolean => { lines.push(a.map((x) => (typeof x === "string" ? x : Buffer.isBuffer(x) ? x.toString("utf8") : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(" ")); return true; };
  (process.stdout as unknown as { write: unknown }).write = take;
  (process.stderr as unknown as { write: unknown }).write = take;
  for (const k of ["log", "info", "warn", "error", "debug"] as const) (console as unknown as Record<string, unknown>)[k] = take;
  const uncaught: unknown[] = [];
  const onU = (e: unknown): void => { uncaught.push(e); };
  process.on("uncaughtException", onU);
  process.on("unhandledRejection", onU);
  let stopped = false;
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    (process.stdout as unknown as { write: unknown }).write = o.so;
    (process.stderr as unknown as { write: unknown }).write = o.se;
    for (const k of ["log", "info", "warn", "error", "debug"] as const) (console as unknown as Record<string, unknown>)[k] = o[k];
    process.off("uncaughtException", onU);
    process.off("unhandledRejection", onU);
  };
  return { text: () => lines.join("\n"), uncaught, stop };
}

// ───────────────────────── Hạn thời gian mỗi ca ─────────────────────────
export class TimeBudget {
  worst = { ms: 0, label: "" };
  count = 0;
  constructor(readonly limitMs: number, readonly name: string) {}
  /** Chạy một ca, ghi thời gian; vượt hạn → ném lỗi nêu rõ nhãn (ví dụ ReDoS/treo). */
  run<T>(label: string | (() => string), fn: () => T): T {
    // Ca đồng bộ chỉ có thể lâu vì tính toán (treo, ReDoS, bậc hai) nên giờ CPU của tiến trình cũng phải tăng theo; giờ đồng hồ mà vượt còn giờ CPU thì
    // không là máy bận. Lấy số NHỎ hơn: ca treo thật vẫn vượt hạn, ca bị hệ điều hành chen ngang thì không.
    const t0 = performance.now(), c0 = process.cpuUsage();
    try { return fn(); } finally { const c = process.cpuUsage(c0); this.note(performance.now() - Math.min(performance.now() - t0, (c.user + c.system) / 1000), label); }
  }
  async runAsync<T>(label: string | (() => string), fn: () => Promise<T>): Promise<T> {
    const t0 = performance.now();
    try { return await fn(); } finally { this.note(t0, label); }
  }
  private note(t0: number, label: string | (() => string)): void {
    const ms = performance.now() - t0;
    this.count++;
    if (ms > this.worst.ms) this.worst = { ms, label: typeof label === "function" ? label() : label };
    if (ms > this.limitMs) throw new Error(`[${this.name}] ca vượt hạn ${this.limitMs} ms (${ms.toFixed(0)} ms): ${typeof label === "function" ? label() : label}`);
  }
  summary(): string { return `${this.name}: ${this.count} ca, chậm nhất ${this.worst.ms.toFixed(1)} ms (hạn ${this.limitMs} ms)`; }
}

// ───────────────────────── Socket thô có lịch gửi ─────────────────────────
export type Step = Buffer | string | { wait: number } | { chunks: Buffer | string; size: number; every: number } | { end: true } | { destroy: true };
export interface RawResult { status: number | null; statuses: number[]; head: string; body: string; all: string; closed: boolean; ms: number }
/**
 * Mở kết nối tới 127.0.0.1:port và thực hiện `steps` lần lượt (gửi, chờ, gửi từng mẩu nhỏ, đóng ngang). Chờ tối đa `maxMs`
 * hoặc đến khi máy chủ đóng. Trả toàn bộ byte nhận được (latin1) để quét rò bí mật.
 */
export function rawSession(port: number, steps: Step[], o: { maxMs?: number; settleMs?: number } = {}): Promise<RawResult> {
  const maxMs = o.maxMs ?? 4000;
  const settle = o.settleMs ?? 120;
  return new Promise((resolve) => {
    const t0 = performance.now();
    const s: Socket = connect(port, "127.0.0.1");
    let buf = "";
    let closed = false;
    let finished = false;
    let settleTimer: NodeJS.Timeout | undefined;
    let sent = false;
    // Đếm quãng lặng từ khi ĐÃ có phản hồi cuối (không tính 100 Continue): máy bận trả lời chậm không bị đọc nhầm là "không phản hồi".
    // Máy chủ im hẳn mà không đóng thì dừng ở maxMs.
    const arm = (): void => {
      if (!sent || finished || !/HTTP\/1\.[01] [2-5]\d\d/.test(buf)) return;
      if (settleTimer) clearTimeout(settleTimer);
      settleTimer = setTimeout(finish, settle);
    };
    const finish = (): void => {
      if (finished) return;
      finished = true;
      clearTimeout(hard);
      if (settleTimer) clearTimeout(settleTimer);
      s.destroy();
      const i = buf.indexOf("\r\n\r\n");
      const m = /^HTTP\/1\.[01] (\d{3})/.exec(buf);
      const statuses = [...buf.matchAll(/HTTP\/1\.[01] (\d{3})/g)].map((x) => Number(x[1]));
      resolve({ status: m ? Number(m[1]) : null, statuses, head: i >= 0 ? buf.slice(0, i) : buf, body: i >= 0 ? buf.slice(i + 4) : "", all: buf, closed, ms: performance.now() - t0 });
    };
    const hard = setTimeout(finish, maxMs);
    s.on("data", (c) => { buf += c.toString("latin1"); arm(); });
    s.on("error", () => {});
    s.on("close", () => { closed = true; finish(); });
    s.once("connect", () => {
      void (async () => {
        try {
          for (const st of steps) {
            if (s.destroyed || finished) return;
            if (typeof st === "string" || Buffer.isBuffer(st)) s.write(st);
            else if ("wait" in st) await sleep(st.wait);
            else if ("chunks" in st) {
              const b = Buffer.isBuffer(st.chunks) ? st.chunks : Buffer.from(st.chunks, "latin1");
              for (let i = 0; i < b.length && !s.destroyed && !finished; i += st.size) { s.write(b.subarray(i, i + st.size)); await sleep(st.every); }
            } else if ("end" in st) s.end();
            else if ("destroy" in st) { s.destroy(); return; }
          }
        } catch { /* socket đã đóng */ }
        sent = true;
        arm();
      })();
    });
  });
}

export async function eachBatch<T>(items: T[], n: number, f: (x: T, i: number) => Promise<void>): Promise<void> {
  for (let i = 0; i < items.length; i += n) await Promise.all(items.slice(i, i + n).map((x, j) => f(x, i + j)));
}

/** Chuỗi Unicode "thù địch" dùng chung (điều khiển, bidi, surrogate lẻ, emoji ZWJ, dấu tổ hợp, ký tự không dùng…). */
export const HOSTILE: readonly string[] = [
  "", " ", "\t", "\u0000", "\u0001", "\u007f", "\u0085", "\u2028", "\u2029", "\u202e", "\u202d", "\u2066", "\u2067", "\u2069", "\u200b", "\u200c", "\u200d", "\u200e", "\u200f",
  "\u2060", "\ufeff", "\ufffe", "\uffff", "\ufffd", "\ud800", "\udc00", "\ud83d", "\ude00", "😀", "👨‍👩‍👧‍👦", "🏳️‍🌈", "e\u0301", "a" + "\u0301".repeat(40), "\u0344", "\u1100\u1161\u11a8", "\u0958",
  "\u{e0001}\u{e0041}", "\u{10ffff}", "\u2800", "\u3164", "\u00ad", "\u034f", "\u180e", "ǅ", "İ", "ß", "ﬃ", "Å", "Ω", "𝕏", "\u0000".repeat(50), "\r\n", "\n\n\n", "A\u200bB", "а" /* cyrillic a */, "ｉｓｌａｎｄ",
  "__proto__", "constructor", "prototype", "toString", "hasOwnProperty", "<script>alert(1)</script>", "javascript:alert(1)", "\"'`${}", "%00", "%0d%0a", "../../etc/passwd", "..\\..\\windows", "C:\\Windows\\System32", "\\\\?\\C:\\", "NUL", "CON", "$(id)", "`id`", "; rm -rf /", "' OR 1=1 --",
];

/** Mẫu giá trị sai kiểu dùng cho ma trận "trường × giá trị". Tạo mới mỗi lần gọi (một số là đối tượng có thể bị sửa). */
export function wrongTypes(): Array<[string, unknown]> {
  return [
    ["null", null], ["true", true], ["false", false], ["0", 0], ["-0", -0], ["1", 1], ["-1", -1], ["0.5", 0.5], ["1e308", 1e308], ["2^53", 2 ** 53], ["chuỗi rỗng", ""], ["chuỗi số", "5"],
    ["chuỗi dài 5000", "x".repeat(5000)], ["mảng rỗng", []], ["mảng [null]", [null]], ["mảng lồng", [[[[[[[[1]]]]]]]]], ["object rỗng", {}], ["object lồng", { a: { b: { c: { d: { e: { f: { g: { h: 1 } } } } } } } }],
    ["__proto__ sở hữu", JSON.parse('{"__proto__":{"polluted":true}}')], ["object có toString", { toString: "x", valueOf: 1 }], ["mảng 3000 phần tử", Array.from({ length: 3000 }, (_, i) => i)],
    ["unicode điều khiển", "\u0000\u202e\ud800"], ["emoji ZWJ", "👨‍👩‍👧‍👦".repeat(60)],
  ];
}

export const median = (a: number[]): number => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)]! : 0; };
