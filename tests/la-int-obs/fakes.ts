/** Đồ giả dùng chung cho test connector OBS/HA: WebSocket có kịch bản + LaConnectorDeps ghi lại mọi thứ. */
import { LA_ID_RE, LA_KINDS, LA_LIMITS, LA_TONES, type LaConnectorDeps, type LaResult, type LiveActivityInput } from "../../src/core/m9-types";

type Fn = (e: unknown) => void;
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static reset() { FakeWebSocket.instances = []; }
  static last(): FakeWebSocket { const l = FakeWebSocket.instances[FakeWebSocket.instances.length - 1]; if (!l) throw new Error("chưa có socket"); return l; }
  readyState = 0;
  sent: string[] = [];
  closed = false;
  private ls = new Map<string, Set<Fn>>();
  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  addEventListener(t: string, f: Fn) { let s = this.ls.get(t); if (!s) this.ls.set(t, (s = new Set())); s.add(f); }
  removeEventListener(t: string, f: Fn) { this.ls.get(t)?.delete(f); }
  send(d: string) { if (this.closed) throw new Error("socket đã đóng"); this.sent.push(d); }
  close() { this.closed = true; this.readyState = 3; }
  private emit(t: string, e: unknown) { for (const f of [...(this.ls.get(t) ?? [])]) f(e); }
  // ─ phía "máy chủ"
  open() { this.readyState = 1; this.emit("open", { type: "open" }); }
  serverSend(m: unknown) { this.emit("message", { type: "message", data: typeof m === "string" ? m : JSON.stringify(m) }); }
  serverClose(code = 1006) { this.readyState = 3; this.emit("close", { type: "close", code }); }
  sentJson(): Record<string, unknown>[] { return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>); }
}

export const SECRET_PW = "s3cret-OBS-pw-9f1";
export const SECRET_TOKEN = "eyJ.fake-HA-token.zzTOP";

/** Kiểm đúng các ràng buộc mà la-core sẽ áp (id, title, expiresIn, 4 KB, độ dài trường, số dòng). Trả lỗi giống LaResult. */
export function violations(i: LiveActivityInput): string[] {
  const v: string[] = [];
  if (!LA_ID_RE.test(i.id)) v.push("id");
  if (!(LA_KINDS as readonly string[]).includes(i.kind)) v.push("kind");
  if (typeof i.title !== "string" || i.title.length < 1 || i.title.length > LA_LIMITS.titleMax) v.push("title");
  if (i.subtitle !== undefined && i.subtitle.length > LA_LIMITS.subtitleMax) v.push("subtitle");
  if (!Number.isInteger(i.expiresIn) || i.expiresIn < LA_LIMITS.minExpiresInSec || i.expiresIn > LA_LIMITS.maxExpiresInSec) v.push("expiresIn");
  if (i.tone !== undefined && !(LA_TONES as readonly string[]).includes(i.tone)) v.push("tone");
  if (i.items && i.items.length > LA_LIMITS.maxListItems) v.push("items.length");
  for (const it of i.items ?? []) if (it.label.length > LA_LIMITS.itemMax || (it.value ?? "").length > LA_LIMITS.itemMax) v.push("item.len");
  if (i.actions) v.push("actions"); // connector chỉ-đọc không có nút
  if (Buffer.byteLength(JSON.stringify(i), "utf8") > LA_LIMITS.maxActivityBytes) v.push("4KB");
  const text = [i.title, i.subtitle ?? "", ...(i.items ?? []).flatMap((x) => [x.label, x.value ?? ""])].join("");
  if (/[<>]/.test(text) || /[\u0000-\u001f\u007f]/.test(text)) v.push("plain-text");
  return v;
}

export interface Harness {
  deps: LaConnectorDeps;
  pushed: { at: number; input: LiveActivityInput }[];
  removed: string[];
  logs: string[];
  fails: string[];
  bad: string[];
  secrets: Map<string, string>;
  live(): Map<string, LiveActivityInput>;
  /** Số lần đẩy trong cửa sổ trượt 1 giây lớn nhất. */
  maxPerSecond(): number;
}
export function makeHarness(secrets: Record<string, string> = {}, opts: { noWs?: boolean } = {}): Harness {
  const pushed: Harness["pushed"] = [], removed: string[] = [], logs: string[] = [], fails: string[] = [], bad: string[] = [];
  const sec = new Map(Object.entries(secrets));
  const liveMap = new Map<string, LiveActivityInput>();
  const deps: LaConnectorDeps = {
    push(input): LaResult<{ id: string }> {
      const i = input as LiveActivityInput;
      const vs = violations(i);
      if (vs.length) { bad.push(`${i.id}: ${vs.join(",")}`); return { ok: false, error: { code: "bad_schema", message: "x" } }; }
      pushed.push({ at: Date.now(), input: i });
      liveMap.set(i.id, i);
      return { ok: true, value: { id: i.id } };
    },
    remove(id) { removed.push(id); liveMap.delete(id); },
    fetch: (() => { throw new Error("không được gọi fetch"); }) as unknown as typeof fetch,
    ...(opts.noWs ? {} : { WebSocket: FakeWebSocket as unknown as typeof WebSocket }),
    secrets: { available: () => true, get: (k) => sec.get(k), set: (k, v) => { sec.set(k, v); }, delete: (k) => { sec.delete(k); } },
    now: () => Date.now(),
    log: (m) => { logs.push(m); },
    fail: (r) => { fails.push(r); },
  };
  return {
    deps, pushed, removed, logs, fails, bad, secrets: sec,
    live: () => liveMap,
    maxPerSecond() {
      let max = 0;
      for (let i = 0; i < pushed.length; i++) { let n = 0; for (let j = i; j < pushed.length && pushed[j].at - pushed[i].at < 1000; j++) n++; max = Math.max(max, n); }
      return max;
    },
  };
}
