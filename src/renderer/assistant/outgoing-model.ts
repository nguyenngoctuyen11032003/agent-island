import type { ContextChoice, OutgoingItem, OutgoingPreviewResult, OutgoingSource, Redaction, RedactionKind, SourceInfo } from "../../core/prompt-guard";

/** Hàm thuần cho hàng "Sẽ gửi: …" (kiểm tra dữ liệu từ main, gộp theo nhóm, tạo lựa chọn ngữ cảnh). */
export type SourceGroup = "history" | "question" | "agents" | "calendar" | "memory" | "inbox" | "attachment";

const KINDS: readonly RedactionKind[] = ["otp", "password", "recovery-code", "card", "token", "secret-key", "id-number", "iban"];
const REASONS = ["off", "not-relevant", "not-selected", "inbox-opt-out", "empty"];
const SOURCE_IDS = ["agents", "calendar", "inbox", "memory"];

export const groupOf = (id: OutgoingSource): SourceGroup => (id.startsWith("inbox:") ? "inbox" : id.startsWith("attachment:") ? "attachment" : (id as SourceGroup));

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

function parseRed(v: unknown): Redaction[] | null {
  if (!Array.isArray(v)) return null;
  const out: Redaction[] = [];
  for (const r of v.slice(0, 16)) {
    if (!isObj(r) || !KINDS.includes(r.kind as RedactionKind) || !num(r.count)) return null;
    out.push({ kind: r.kind as RedactionKind, count: r.count });
  }
  return out;
}

/** Không tin dữ liệu từ main (kênh có thể chưa nối, hoặc trả sai hình): kiểm tra chặt, sai thì null → giao diện ẩn hàng "Sẽ gửi". */
export function parsePreview(raw: unknown): OutgoingPreviewResult | null {
  if (!isObj(raw) || !Array.isArray(raw.items) || !num(raw.total) || !Array.isArray(raw.sources)) return null;
  const items: OutgoingItem[] = [];
  for (const it of raw.items.slice(0, 100)) {
    if (!isObj(it) || typeof it.id !== "string" || it.id.length > 120 || typeof it.label !== "string" || !num(it.chars) || typeof it.included !== "boolean") return null;
    const redactions = parseRed(it.redactions);
    if (!redactions) return null;
    const ok = it.id === "history" || it.id === "question" || it.id === "agents" || it.id === "calendar" || it.id === "memory" || /^(inbox|attachment):/.test(it.id);
    if (!ok) return null;
    items.push({
      id: it.id as OutgoingSource, label: it.label.slice(0, 120), chars: it.chars, included: it.included, redactions,
      ...(typeof it.reason === "string" && REASONS.includes(it.reason) ? { reason: it.reason as OutgoingItem["reason"] } : {}),
      ...(typeof it.sample === "string" ? { sample: it.sample.slice(0, 300) } : {}),
    });
  }
  const sources: SourceInfo[] = [];
  for (const s of raw.sources.slice(0, 8)) {
    if (!isObj(s) || !SOURCE_IDS.includes(s.id as string) || typeof s.available !== "boolean" || typeof s.on !== "boolean") return null;
    const rows = Array.isArray(s.items)
      ? s.items.slice(0, 50).filter((i): i is Record<string, unknown> => isObj(i) && typeof i.id === "string" && typeof i.label === "string").map((i) => ({ id: i.id as string, label: (i.label as string).slice(0, 120), selected: i.selected === true, ...(i.sensitive === true ? { sensitive: true } : {}) }))
      : undefined;
    sources.push({ id: s.id as SourceInfo["id"], available: s.available, on: s.on, ...(typeof s.relevant === "boolean" ? { relevant: s.relevant } : {}), ...(rows ? { items: rows } : {}) });
  }
  return { items, total: raw.total, sources };
}

/** Các nhóm đang được gửi, theo thứ tự xuất hiện, không trùng (ví dụ: question, agents, calendar). */
export function includedGroups(items: readonly OutgoingItem[]): SourceGroup[] {
  const out: SourceGroup[] = [];
  for (const i of items) if (i.included) { const g = groupOf(i.id); if (!out.includes(g)) out.push(g); }
  return out;
}

/** Tổng số chỗ đã che trong những phần ĐƯỢC gửi. */
export const maskedCount = (items: readonly OutgoingItem[]): number => items.reduce((a, i) => a + (i.included ? i.redactions.reduce((b, r) => b + r.count, 0) : 0), 0);

export interface CtxPrefs { agents: boolean; calendar: boolean; /** Chỉ có tác dụng khi cài đặt "Ghi nhớ" đã bật (mặc định tắt). */ memory?: boolean }
export const DEFAULT_CTX: CtxPrefs = { agents: true, calendar: true };

/** Lựa chọn gửi kèm chat:send / chat:preview. Chỉ ghi những gì khác mặc định; hộp thư luôn là danh sách chọn tay của lượt này. */
export function toChoice(ctx: CtxPrefs, inbox: readonly string[]): ContextChoice {
  return { ...(ctx.agents ? {} : { agents: false }), ...(ctx.calendar ? {} : { calendar: false }), ...(ctx.memory === false ? { memory: false } : {}), ...(inbox.length ? { inbox: [...inbox] } : {}) };
}

export function toggleId(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id].slice(-5);
}

export const fmtChars = (n: number): string => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
