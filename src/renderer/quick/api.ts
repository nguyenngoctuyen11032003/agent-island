// Client IPC "qt" (kênh = QT_CHANNELS trong core/m8-types.ts). Dùng cầu window.island.qt; thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi).
import type { QuickToolInfo } from "../../core/m8-types";
import type { CaptureOpts, CaptureReply, ClocksReply, ColorReply, QuickAction, QuickConvertResult, QuickRunResult } from "../../core/quick-types";

export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;

export interface QuickApi {
  list(): Promise<QuickToolInfo[]>;
  run(id: string, args?: Record<string, unknown>): Promise<QuickRunResult>;
  convert(q: string): Promise<QuickConvertResult>;
  clocks(): Promise<ClocksReply>;
  pickColor(hex?: string): Promise<ColorReply>;
  capture(opts?: CaptureOpts): Promise<CaptureReply>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

export function defaultInvoke(): Invoke {
  const b = (globalThis as unknown as { window?: { island?: { qt?: { invoke?: Invoke } } } }).window?.island?.qt;
  if (!b || typeof b.invoke !== "function") return () => Promise.reject(new Error("qt bridge missing"));
  return b.invoke.bind(b);
}

export function parseAction(v: unknown): QuickAction {
  const a = rec(v);
  switch (a.kind) {
    case "ui": return { kind: "ui", tool: a.tool as never };
    case "openTab": return typeof a.tab === "string" ? { kind: "openTab", tab: a.tab } : { kind: "none" };
    case "spawned": return { kind: "spawned", dir: str(a.dir), shell: a.shell === "wt" ? "wt" : "powershell" };
    case "pickRepo": return { kind: "pickRepo", repos: Array.isArray(a.repos) ? a.repos.map(rec).filter((r) => typeof r.dir === "string").map((r) => ({ name: str(r.name) || str(r.dir), dir: str(r.dir) })) : [] };
    case "dir": return typeof a.dir === "string" ? { kind: "dir", dir: a.dir } : { kind: "none" };
    default: return { kind: "none" };
  }
}

export function parseRun(v: unknown): QuickRunResult {
  const r = rec(v);
  return { ok: r.ok === true, action: parseAction(r.action), message: str(r.message), ...(typeof r.code === "string" ? { code: r.code as QuickRunResult["code"] } : {}) };
}

export function createQuickApi(invoke: Invoke = defaultInvoke()): QuickApi {
  return {
    async list() {
      const v = await invoke("list");
      if (!Array.isArray(v)) throw new Error("bad list");
      return v.filter((t) => typeof rec(t).id === "string" && Array.isArray(rec(t).groups)) as QuickToolInfo[];
    },
    async run(id, args) { return parseRun(await invoke("run", id, args)); },
    async convert(q) {
      const r = rec(await invoke("convert", q));
      return { ok: r.ok === true, ...(typeof r.text === "string" ? { text: r.text } : {}), ...(typeof r.error === "string" ? { error: r.error } : {}) };
    },
    async clocks() {
      const r = rec(await invoke("clocks"));
      return { ok: r.ok === true, clocks: Array.isArray(r.clocks) ? (r.clocks as ClocksReply["clocks"]) : [], invalid: Array.isArray(r.invalid) ? r.invalid.filter((x): x is string => typeof x === "string") : [], localZone: str(r.localZone), now: typeof r.now === "number" ? r.now : Date.now() };
    },
    async pickColor(hex) {
      const r = rec(await invoke("pickColor", ...(hex === undefined ? [] : [hex])));
      return { ok: r.ok === true, recent: Array.isArray(r.recent) ? r.recent.filter((x): x is string => typeof x === "string") : [], ...(r.color ? { color: r.color as ColorReply["color"] } : {}), ...(typeof r.copied === "boolean" ? { copied: r.copied } : {}), ...(typeof r.code === "string" ? { code: r.code as ColorReply["code"] } : {}), ...(typeof r.message === "string" ? { message: r.message } : {}) };
    },
    async capture(opts) {
      const r = rec(await invoke("capture", ...(opts ? [opts] : [])));
      return { ok: r.ok === true, message: str(r.message), ...(typeof r.path === "string" ? { path: r.path } : {}), ...(typeof r.width === "number" ? { width: r.width } : {}), ...(typeof r.height === "number" ? { height: r.height } : {}), ...(typeof r.code === "string" ? { code: r.code as CaptureReply["code"] } : {}) };
    },
  };
}
