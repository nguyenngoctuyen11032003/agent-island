// Tiện ích dùng chung cho tests/inbox/store-*.test.ts (không phải file test).
import type { KeyWrapper } from "../../src/main/inbox/crypto";

/** KeyWrapper giả: XOR với khóa cố định + base64 (KHÔNG an toàn; chỉ để test không cần Electron). */
export function fakeWrapper(): KeyWrapper {
  const k = Buffer.from("khoa-gia-cho-test-inbox-0123456789");
  const xor = (b: Buffer) => Buffer.from(b.map((x, i) => x ^ k[i % k.length]));
  return {
    available: () => true,
    wrap: (s) => "fake1:" + xor(Buffer.from(s, "utf8")).toString("base64"),
    unwrap: (blob) => {
      if (!blob.startsWith("fake1:")) throw new Error("không bọc bằng khóa này");
      return xor(Buffer.from(blob.slice(6), "base64")).toString("utf8");
    },
  };
}
/** Mô phỏng đổi người dùng Windows / mất DPAPI master key: unwrap luôn lỗi. */
export function brokenWrapper(): KeyWrapper {
  return { available: () => true, wrap: (s) => fakeWrapper().wrap(s), unwrap: () => { throw new Error("DPAPI: không giải mã được"); } };
}
export function unavailableWrapper(): KeyWrapper {
  return { available: () => false, wrap: () => { throw new Error("x"); }, unwrap: () => { throw new Error("x"); } };
}

/** PRNG có hạt giống (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Đồng hồ giả đẩy tay được. */
export function fakeClock(start = Date.UTC(2026, 11, 17, 8, 0, 0)) {
  let t = start;
  return { now: () => t, set: (v: number) => { t = v; }, advance: (ms: number) => { t += ms; } };
}

// ---------------- Dữ liệu đầu vào ----------------
import type { IngestInput } from "../../src/main/inbox/store";

let seq = 0;
/** Một tin đã chuẩn hóa tối thiểu; ghi đè trường bằng `o`. */
export function input(o: Partial<IngestInput> = {}): IngestInput {
  seq++;
  const title = o.title ?? `Tiêu đề ${seq}`;
  const preview = o.preview ?? `Nội dung số ${seq}`;
  return {
    sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", routeHint: "Zalo.App",
    logicalSource: "zalo", externalId: `toast-${seq}`, kind: "message", receivedAt: Date.UTC(2026, 11, 17, 8, 0, 0),
    sender: { name: "Nguyễn Văn A" }, title, preview, matchText: `${title} ${preview}`,
    priority: 2, sensitivity: "none",
    ...o,
  };
}

/** Một bản sao "cùng tin, đường API" của `base` (khác nguồn/kênh/id, lệch thời gian `dt`). */
export function apiCopy(base: IngestInput, dt: number, o: Partial<IngestInput> = {}): IngestInput {
  return {
    ...base, sourceId: "zalo:acc1", channel: "api", reliability: "high", routeHint: undefined,
    externalId: `api-${base.externalId}`, receivedAt: base.receivedAt + dt, title: base.title + " (đủ)",
    deepLink: { kind: "uri", uri: "https://chat.zalo.me/x" }, ...o,
  };
}

export interface GenEvent { input: IngestInput; logical: string; role: "first" | "copy" | "dup" | "bad" }
export interface GenResult { events: GenEvent[]; logicals: number; copies: number; dups: number; bad: number }

/**
 * Sinh luồng sự kiện cho P1/P2/P4: mỗi tin logic có chữ riêng; 40% có bản sao đường API lệch ≤ 40 s (gộp được);
 * 10% là "cặp sinh đôi" cùng chữ/cùng người/cùng đường (phải là HAI item); 10% nhạy cảm (không gộp);
 * nhân đôi ngẫu nhiên cùng id (phát lại); vài bản hỏng (bị từ chối).
 */
export function genEvents(rnd: () => number, n: number, base = Date.UTC(2026, 11, 17, 8, 0, 0)): GenResult {
  const senders = ["Lan", "Minh", "Hùng", "Đức", "Thảo"];
  const sources = ["zalo", "telegram", "gmail"];
  const out: GenEvent[] = [];
  let logicals = 0, copies = 0, dups = 0, bad = 0;
  for (let k = 0; out.length < n; k++) {
    const ls = sources[Math.floor(rnd() * sources.length)];
    const sender = senders[Math.floor(rnd() * senders.length)];
    const t = base + Math.floor(rnd() * 3_600_000);
    const text = `tin ${k} ${Math.floor(rnd() * 1e9).toString(36)} về việc số ${k}`;
    const sensitive = rnd() < 0.1;
    const first: IngestInput = {
      sourceId: "windows-toast", channel: "windows-toast", reliability: "best-effort", routeHint: `${ls}.App`,
      logicalSource: ls, externalId: `toast|${ls}|${k}|${t}`, kind: "message", receivedAt: t,
      sender: { name: sender }, title: sensitive ? "" : `${sender}: ${text}`, preview: sensitive ? "" : text, matchText: text,
      conversation: sensitive ? undefined : { key: `${ls}|${sender}`, kind: "dm", keyQuality: "derived", title: sender },
      priority: (Math.floor(rnd() * 5) as 0 | 1 | 2 | 3 | 4), sensitivity: sensitive ? "otp" : "none",
      otpCode: sensitive ? String(100000 + k) : undefined,
    };
    const group: GenEvent[] = [{ input: first, logical: `L${k}`, role: "first" }];
    logicals++;
    const r = rnd();
    if (!sensitive && r < 0.4) {
      const dt = Math.floor(rnd() * 80_000) - 40_000;
      group.push({
        input: { ...first, sourceId: `${ls}:acc1`, channel: "api", reliability: "high", routeHint: undefined,
          externalId: `api|${ls}|${k}`, receivedAt: t + dt, title: `${sender}: ${text} (API)`,
          conversation: { key: `conv-${ls}-${sender}`, kind: "dm", keyQuality: "exact", title: sender } },
        logical: `L${k}`, role: "copy",
      });
      copies++;
    } else if (!sensitive && r < 0.5) {
      // cặp sinh đôi: cùng chữ, cùng người, cùng đường, khác externalId, cách ≤ 60 s ⇒ hai tin thật
      group.push({ input: { ...first, externalId: `toast|${ls}|${k}b|${t}`, receivedAt: t + Math.floor(rnd() * 60_000) }, logical: `L${k}b`, role: "first" });
      logicals++;
    }
    for (const g of group.slice()) {
      const nd = rnd() < 0.3 ? 1 + Math.floor(rnd() * 2) : 0;
      for (let i = 0; i < nd; i++) { group.push({ input: { ...g.input }, logical: g.logical, role: "dup" }); dups++; }
    }
    if (rnd() < 0.03) {
      group.push({ input: { ...first, externalId: `bad-${k}`, kind: "bogus" as never }, logical: `X${k}`, role: "bad" });
      bad++;
    }
    out.push(...group);
  }
  return { events: out, logicals, copies, dups, bad };
}

/** Chữ ký trạng thái độc lập khóa: mỗi item = lớp id (id + alias) + nội dung hợp nhất (đã giải mã). */
export function storeSignature(s: import("../../src/main/inbox/store").InboxStore): string[] {
  return s.exportAll({ includeAliases: true }).map((r) => JSON.stringify([
    [r.id, ...r.aliases].sort(), r.title, r.preview, r.channels, r.routes, r.receivedAt, r.priority, r.state,
    r.sourceId, r.externalId ?? null, r.kind, r.sensitivity, r.conversationTitle ?? null,
  ])).sort();
}
export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Giờ cố định dùng chung cho tiến trình con và cha (sau mọi receivedAt của genEvents). */
export const CHILD_NOW = Date.UTC(2026, 11, 17, 10, 0, 0);
