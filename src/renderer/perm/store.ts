// Bộ điều khiển (state + hành động) cho giao diện quy tắc và nhật ký. Thuần TS: test được bằng window.island giả, React chỉ đăng ký lắng nghe.
import type { DecisionLogEntry, PermRule, RuleExpiry } from "../../core/agent-types";
import type { PermApi } from "./api";
import { NO_FILTER, type LogFilter } from "./model";
import type { PermKey, Vars } from "./i18n";

export type Status = "loading" | "ready" | "error";
export interface Notice { key: PermKey; vars?: Vars; tone: "ok" | "error" }

class Emitter {
  private subs = new Set<() => void>();
  subscribe = (fn: () => void): (() => void) => { this.subs.add(fn); return () => { this.subs.delete(fn); }; };
  protected emit() { for (const f of [...this.subs]) f(); }
}

// ---------------------------------------------------------------- quy tắc

export interface RulesState { status: Status; rules: PermRule[]; busy: string | null; notice: Notice | null }

export class RulesStore extends Emitter {
  private s: RulesState = { status: "loading", rules: [], busy: null, notice: null };
  private seq = 0;
  constructor(private readonly api: PermApi) { super(); }
  getState = (): RulesState => this.s;
  private set(p: Partial<RulesState>) { this.s = { ...this.s, ...p }; this.emit(); }

  async load(): Promise<void> {
    const my = ++this.seq;
    try {
      const rules = await this.api.rules();
      if (my === this.seq) this.set({ status: "ready", rules });
    } catch {
      if (my === this.seq) this.set({ status: this.s.status === "ready" ? "ready" : "error", notice: { key: "loadError", tone: "error" } });
    }
  }

  private async act(id: string, run: () => Promise<boolean>, okKey?: PermKey): Promise<boolean> {
    if (this.s.busy) return false; // một thao tác một lúc: chống bấm đúp
    this.set({ busy: id, notice: null });
    let ok = false;
    try { ok = await run(); } catch { ok = false; }
    this.set({ busy: null, notice: ok ? (okKey ? { key: okKey, tone: "ok" } : null) : { key: "actionFail", tone: "error" } });
    await this.load();
    return ok;
  }

  revoke = (id: string) => this.act(id, () => this.api.ruleRevoke(id), "revoked");
  setExpiry = (id: string, e: RuleExpiry) => this.act(id, () => this.api.ruleExpiry(id, e));
  remind = (id: string) => this.act(id, () => this.api.ruleRemind(id));
  dismissNotice = () => this.set({ notice: null });
}

// ---------------------------------------------------------------- nhật ký

export const LOG_PAGE = 50;
export interface LogState { status: Status; entries: DecisionLogEntry[]; filter: LogFilter; hasMore: boolean; busy: boolean; notice: Notice | null }

export class LogStore extends Emitter {
  private s: LogState = { status: "loading", entries: [], filter: NO_FILTER, hasMore: false, busy: false, notice: null };
  private seq = 0;
  constructor(private readonly api: PermApi) { super(); }
  getState = (): LogState => this.s;
  private set(p: Partial<LogState>) { this.s = { ...this.s, ...p }; this.emit(); }

  private query(before?: number) {
    const f = this.s.filter;
    return this.api.log({ limit: LOG_PAGE + 1, ...(before !== undefined ? { before } : {}), ...(f.result !== "all" ? { result: f.result } : {}), ...(f.agent !== "all" ? { agent: f.agent } : {}) });
  }

  async load(): Promise<void> {
    const my = ++this.seq;
    try {
      const rows = await this.query();
      if (my === this.seq) this.set({ status: "ready", entries: rows.slice(0, LOG_PAGE), hasMore: rows.length > LOG_PAGE });
    } catch {
      if (my === this.seq) this.set({ status: "error" });
    }
  }

  setFilter = (filter: LogFilter): Promise<void> => { this.set({ filter, status: "loading" }); return this.load(); };

  async more(): Promise<void> {
    const last = this.s.entries[this.s.entries.length - 1];
    if (!last || !this.s.hasMore || this.s.busy) return;
    const my = ++this.seq;
    this.set({ busy: true });
    try {
      const rows = await this.query(last.ts);
      if (my === this.seq) this.set({ entries: [...this.s.entries, ...rows.slice(0, LOG_PAGE)], hasMore: rows.length > LOG_PAGE, busy: false });
    } catch {
      if (my === this.seq) this.set({ busy: false, notice: { key: "loadError", tone: "error" } });
    }
  }

  async exportAll(): Promise<void> {
    if (this.s.busy) return;
    this.set({ busy: true, notice: null });
    try {
      const r = await this.api.logExport();
      this.set({ busy: false, notice: !r.ok ? { key: "actionFail", tone: "error" } : r.count === 0 ? { key: "logExportEmpty", tone: "ok" } : { key: "logExported", vars: { n: r.count, path: r.path ?? "" }, tone: "ok" } });
    } catch { this.set({ busy: false, notice: { key: "actionFail", tone: "error" } }); }
  }

  async clear(): Promise<void> {
    if (this.s.busy) return;
    this.set({ busy: true, notice: null });
    try {
      const n = await this.api.logClear();
      this.set({ busy: false, entries: [], hasMore: false, notice: { key: "logCleared", vars: { n }, tone: "ok" } });
      await this.load();
    } catch { this.set({ busy: false, notice: { key: "actionFail", tone: "error" } }); }
  }
  dismissNotice = () => this.set({ notice: null });
}
