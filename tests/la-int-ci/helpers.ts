import { LA_ID_RE, LA_KINDS, LA_LIMITS, LA_PRIORITIES, LA_PRIVACY, LA_TONES, type LaConnectorDeps, type LaResult, type LaSecretStore, type LiveActivityInput } from "../../src/core/m9-types";

/** Bộ kiểm tối thiểu theo m9-types/Prompt 13.1 (validator thật của la-core do agent khác làm). Trả danh sách lỗi (rỗng = hợp lệ). */
export function checkInput(a: unknown): string[] {
  const bad: string[] = [];
  if (!a || typeof a !== "object") return ["không phải đối tượng"];
  const x = a as LiveActivityInput;
  if (typeof x.id !== "string" || !LA_ID_RE.test(x.id)) bad.push(`id sai: ${String(x.id)}`);
  if (typeof x.id === "string" && x.id.length > LA_LIMITS.idMax) bad.push("id quá dài");
  if (!LA_KINDS.includes(x.kind)) bad.push("kind sai");
  const text = (k: "title" | "subtitle", max: number, required: boolean) => {
    const v = x[k];
    if (v === undefined) { if (required) bad.push(`${k} thiếu`); return; }
    if (typeof v !== "string") { bad.push(`${k} không phải chuỗi`); return; }
    if (required && v.trim() === "") bad.push(`${k} rỗng`);
    if (Array.from(v).length > max) bad.push(`${k} quá dài`);
    if (/[\u0000-\u001F\u007F-\u009F\u2028\u2029\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF<>]/.test(v)) bad.push(`${k} chứa ký tự cấm`);
    if (v !== v.trim() || /\s{2,}/.test(v)) bad.push(`${k} chưa gọn khoảng trắng`);
  };
  text("title", LA_LIMITS.titleMax, true);
  text("subtitle", LA_LIMITS.subtitleMax, false);
  if (!Number.isInteger(x.expiresIn) || x.expiresIn < LA_LIMITS.minExpiresInSec || x.expiresIn > LA_LIMITS.maxExpiresInSec) bad.push("expiresIn sai");
  if (x.privacy !== undefined && !LA_PRIVACY.includes(x.privacy)) bad.push("privacy sai");
  if (x.tone !== undefined && !LA_TONES.includes(x.tone)) bad.push("tone sai");
  if (x.priority !== undefined && !LA_PRIORITIES.includes(x.priority)) bad.push("priority sai");
  if (x.progress !== undefined && x.progress !== null && !(typeof x.progress === "number" && x.progress >= 0 && x.progress <= 1)) bad.push("progress sai");
  if (x.actions && x.actions.length > LA_LIMITS.maxActions) bad.push("quá nhiều actions");
  if (Buffer.byteLength(JSON.stringify(x), "utf8") > LA_LIMITS.maxActivityBytes) bad.push("vượt 4 KB");
  return bad;
}

export function memorySecrets(init: Record<string, string> = {}): LaSecretStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, available: () => true, get: (k) => data.get(k), set: (k, v) => { data.set(k, v); }, delete: (k) => { data.delete(k); } };
}

export interface FakeDeps extends LaConnectorDeps { pushed: LiveActivityInput[]; removed: string[]; failed: string[]; logs: string[]; setNow(t: number): void; rejectPush: boolean }
export function fakeDeps(opts: { secrets?: LaSecretStore; now?: number } = {}): FakeDeps {
  let t = opts.now ?? 1_700_000_000_000;
  const d: FakeDeps = {
    pushed: [], removed: [], failed: [], logs: [], rejectPush: false,
    push(input: unknown): LaResult<{ id: string }> {
      if (d.rejectPush) return { ok: false, error: { code: "quota_exceeded", message: "đầy" } };
      d.pushed.push(input as LiveActivityInput);
      return { ok: true, value: { id: (input as LiveActivityInput).id } };
    },
    remove: (id) => { d.removed.push(id); },
    fetch: (() => { throw new Error("không được gọi mạng"); }) as unknown as typeof fetch,
    secrets: opts.secrets ?? memorySecrets(),
    now: () => t,
    log: (m) => { d.logs.push(m); },
    fail: (r) => { d.failed.push(r); },
    setNow: (n) => { t = n; },
  };
  return d;
}

export function ok<T>(r: LaResult<T>): T {
  if (!r.ok) throw new Error(`mong ok nhưng lỗi ${r.error.code}`);
  return r.value;
}
