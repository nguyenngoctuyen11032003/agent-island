import { vi } from "vitest";
import { LA_ID_RE, LA_LIMITS, type LaConnectorDeps, type LaResult, type LaSecretStore, type LiveActivityInput } from "../../src/core/m9-types";

/** Kiểm các ràng buộc mà lõi la-core sẽ áp: id, title, expiresIn, 4 KB, văn bản thuần, độ dài. Trả danh sách lỗi (rỗng = hợp lệ). */
export function violations(a: LiveActivityInput): string[] {
  const v: string[] = [];
  const bad = /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200B-\u200F]/;
  if (!LA_ID_RE.test(a.id)) v.push("id");
  if (!a.title || Array.from(a.title).length > LA_LIMITS.titleMax) v.push("title");
  if (!(Number.isInteger(a.expiresIn) && a.expiresIn >= LA_LIMITS.minExpiresInSec && a.expiresIn <= LA_LIMITS.maxExpiresInSec)) v.push("expiresIn");
  if (Buffer.byteLength(JSON.stringify(a), "utf8") > LA_LIMITS.maxActivityBytes) v.push("size");
  if (a.subtitle !== undefined && (Array.from(a.subtitle).length > LA_LIMITS.subtitleMax || bad.test(a.subtitle))) v.push("subtitle");
  if (bad.test(a.title) || /[<>]/.test(a.title)) v.push("title-chars");
  if (a.items && a.items.length > LA_LIMITS.maxListItems) v.push("items-count");
  for (const it of a.items ?? []) {
    if (!it.label || Array.from(it.label).length > LA_LIMITS.itemMax || bad.test(it.label)) v.push("item-label");
    if (it.value !== undefined && (Array.from(it.value).length > LA_LIMITS.itemMax || bad.test(it.value))) v.push("item-value");
  }
  if (a.kind !== "list" && a.items) v.push("items-on-nonlist");
  return v;
}

export interface Harness {
  deps: LaConnectorDeps;
  pushed: LiveActivityInput[];
  removed: string[];
  logs: string[];
  fails: string[];
  secrets: Map<string, string>;
  fetch: ReturnType<typeof vi.fn>;
}

export function makeDeps(fetchImpl: (url: string, init: RequestInit) => Promise<Response>, opts: { secret?: Record<string, string>; pushResult?: (i: unknown) => LaResult<{ id: string }> } = {}): Harness {
  const pushed: LiveActivityInput[] = [], removed: string[] = [], logs: string[] = [], fails: string[] = [];
  const secrets = new Map<string, string>(Object.entries(opts.secret ?? {}));
  const store: LaSecretStore = { available: () => true, get: (k) => secrets.get(k), set: (k, v) => { secrets.set(k, v); }, delete: (k) => { secrets.delete(k); } };
  const fetch = vi.fn((u: unknown, i: unknown) => fetchImpl(String(u), (i ?? {}) as RequestInit));
  const deps: LaConnectorDeps = {
    push: (i) => { if (opts.pushResult) return opts.pushResult(i); pushed.push(i as LiveActivityInput); return { ok: true, value: { id: (i as LiveActivityInput).id } }; },
    remove: (id) => { removed.push(id); },
    fetch: fetch as unknown as typeof globalThis.fetch,
    secrets: store,
    now: () => Date.now(),
    log: (m) => { logs.push(m); },
    fail: (r) => { fails.push(r); },
  };
  return { deps, pushed, removed, logs, fails, secrets, fetch };
}

export const jsonRes = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

/** fetch treo mãi; nghe tín hiệu hủy nếu `honor`. */
export const hang = (honor = true) => (_u: string, init: RequestInit): Promise<Response> =>
  new Promise((_res, rej) => { if (honor) init.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))); });

export const JIRA_SAMPLE = {
  issues: [
    { id: "10001", key: "ABC-12", self: "https://x.atlassian.net/rest/api/3/issue/10001", fields: { summary: "Sửa lỗi đăng nhập", duedate: "2026-06-10", status: { name: "In Progress" }, priority: { name: "High" } } },
    { id: "10002", key: "ABC-7", fields: { summary: "Viết tài liệu", duedate: "2026-06-12", status: { name: "To Do" }, priority: { name: "Low" } } },
    { id: "10003", key: "ABC-30", fields: { summary: "Không có hạn", duedate: null, status: { name: "To Do" }, priority: null } },
  ],
  isLast: true,
};
