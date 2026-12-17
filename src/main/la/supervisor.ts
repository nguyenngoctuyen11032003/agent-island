/**
 * Supervisor của connector nội bộ (13.3/13.4). Mỗi connector chạy trong try/catch riêng; lỗi (ném, reject, hoặc `deps.fail`)
 * → dừng connector, gỡ activity `builtin:<id>`, khởi động lại với lùi dần tối đa `LA_CONNECTOR_MAX_RESTARTS` lần, rồi TẮT và
 * hiện `reason` (không chứa token/nội dung). Một connector hỏng không kéo theo connector khác hay island.
 * Không timer nào chạy khi connector tắt; timer chỉ tồn tại trong lúc chờ khởi động lại.
 */
import { redactTokens } from "../../core/la-token";
import { LA_CONNECTOR_IDS, LA_CONNECTOR_MAX_RESTARTS, type LaConnector, type LaConnectorDeps, type LaConnectorId, type LaConnectorView, type LaResult, type LaSecretStore, type LaSettings, type LaWebhookHandler } from "../../core/m9-types";
import { builtinSource, type LaService } from "./service";

export const LA_BACKOFF_BASE_MS = 1000;
export const LA_BACKOFF_MAX_MS = 30_000;
export const LA_STOP_TIMEOUT_MS = 5000;
/** Lần lỗi cách lần trước quá lâu thì coi như đã ổn định: đếm lại số lần khởi động lại. */
export const LA_STABLE_MS = 10 * 60_000;
const REASON_MAX = 160;

export interface SupervisorOpts {
  service: LaService;
  secrets: LaSecretStore;
  fetch: typeof fetch;
  WebSocket?: typeof WebSocket;
  now?: () => number;
  log?: (msg: string) => void;
  /** Gọi khi trạng thái connector đổi (để đẩy sự kiện `connectors`). */
  onChange?: () => void;
  backoffBaseMs?: number;
}
export interface LaSupervisor {
  /** Thay danh sách connector (connector đang chạy mà bị bỏ khỏi danh sách sẽ bị dừng). */
  setConnectors(list: readonly LaConnector[]): void;
  /** Áp cài đặt: bật/tắt từng connector theo `integrations.<id>.enabled` VÀ cổng `enabled`. */
  apply(settings: LaSettings): Promise<void>;
  /** Thử lại một connector đã "stopped" (người dùng bấm). */
  retry(id: LaConnectorId): Promise<void>;
  stopAll(): Promise<void>;
  views(): LaConnectorView[];
  /** Handler webhook của connector đang chạy. */
  findWebhook(provider: string): { connector: LaConnectorId; handler: LaWebhookHandler } | undefined;
  onChange(cb: () => void): () => void;
}

interface State {
  connector: LaConnector;
  want: boolean;
  status: LaConnectorView["status"];
  restarts: number;
  reason?: string;
  /** Tăng mỗi lần (khởi động|dừng): callback của phiên cũ bị bỏ qua. */
  gen: number;
  retryTimer?: NodeJS.Timeout;
  lastFailAt?: number;
}

const cleanReason = (r: unknown): string => {
  const raw = typeof r === "string" ? r : r instanceof Error ? r.message : "Lỗi không rõ";
  const t = redactTokens(raw).replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  return (t.length === 0 ? "Lỗi không rõ" : t).slice(0, REASON_MAX);
};

export function createSupervisor(o: SupervisorOpts): LaSupervisor {
  const now = o.now ?? (() => Date.now());
  const log = (m: string): void => { try { o.log?.(redactTokens(m)); } catch { /* bỏ qua */ } };
  const base = o.backoffBaseMs ?? LA_BACKOFF_BASE_MS;
  const states = new Map<LaConnectorId, State>();
  const listeners = new Set<() => void>();
  if (o.onChange) listeners.add(o.onChange);
  const changed = (): void => { for (const cb of [...listeners]) { try { cb(); } catch { /* bỏ qua */ } } };

  const withTimeout = async (p: Promise<void> | void, ms: number): Promise<void> => {
    let t: NodeJS.Timeout | undefined;
    try {
      await Promise.race([Promise.resolve(p), new Promise<void>((resolve) => { t = setTimeout(resolve, ms); t.unref(); })]);
    } finally { if (t) clearTimeout(t); }
  };
  const safeStop = async (st: State): Promise<void> => {
    try { await withTimeout(st.connector.stop(), LA_STOP_TIMEOUT_MS); } catch { log(`[${st.connector.id}] stop() ném lỗi (bỏ qua)`); }
    o.service.purgeSource(builtinSource(st.connector.id));
  };
  const clearRetry = (st: State): void => { if (st.retryTimer) { clearTimeout(st.retryTimer); st.retryTimer = undefined; } };

  const depsFor = (st: State, gen: number): LaConnectorDeps => {
    const id = st.connector.id;
    const live = (): boolean => st.gen === gen && (st.status === "starting" || st.status === "running");
    return {
      push: (input) => (live() ? o.service.pushConnector(id, input) : { ok: false, error: { code: "disabled", message: "Connector đã dừng" } } as LaResult<{ id: string }>),
      remove: (aid) => { if (live()) o.service.remove(builtinSource(id), aid); },
      fetch: o.fetch,
      ...(o.WebSocket ? { WebSocket: o.WebSocket } : {}),
      secrets: o.secrets,
      now,
      log: (m) => { if (live()) log(`[${id}] ${String(m)}`); },
      fail: (reason) => { if (st.gen === gen) void onFailure(st, gen, reason); },
    };
  };

  async function onFailure(st: State, gen: number, reason: unknown): Promise<void> {
    if (st.gen !== gen || st.status === "off" || st.status === "stopped" || st.status === "retrying") return;
    st.gen++; // vô hiệu callback của phiên đang lỗi
    const id = st.connector.id;
    const text = cleanReason(reason);
    log(`[${id}] lỗi: ${text}`);
    await safeStop(st);
    const t = now();
    if (st.lastFailAt !== undefined && t - st.lastFailAt > LA_STABLE_MS) st.restarts = 0;
    st.lastFailAt = t;
    if (!st.want) { st.status = "off"; changed(); return; }
    if (st.restarts >= LA_CONNECTOR_MAX_RESTARTS) {
      st.status = "stopped"; st.reason = text; changed();
      log(`[${id}] đã tắt sau ${st.restarts} lần khởi động lại`);
      return;
    }
    st.restarts++;
    st.status = "retrying"; st.reason = text;
    changed();
    const delay = Math.min(LA_BACKOFF_MAX_MS, base * 2 ** (st.restarts - 1));
    clearRetry(st);
    st.retryTimer = setTimeout(() => { st.retryTimer = undefined; if (st.want && st.status === "retrying") void startOne(st); }, delay);
    st.retryTimer.unref();
  }

  async function startOne(st: State): Promise<void> {
    const gen = ++st.gen;
    st.status = "starting";
    changed();
    try {
      await st.connector.start(depsFor(st, gen));
    } catch (e) {
      await onFailure(st, gen, e);
      return;
    }
    if (st.gen !== gen) return; // đã lỗi/dừng trong lúc start
    st.status = "running";
    st.reason = undefined;
    changed();
  }

  async function stopOne(st: State): Promise<void> {
    st.gen++;
    clearRetry(st);
    const was = st.status;
    st.status = "off";
    st.reason = undefined;
    st.restarts = 0;
    if (was !== "off") await safeStop(st);
    changed();
  }

  return {
    setConnectors(list) {
      const keep = new Set<LaConnectorId>();
      for (const c of list) {
        if (!(LA_CONNECTOR_IDS as readonly string[]).includes(c.id)) { log(`connector id lạ "${String(c.id)}": bỏ qua`); continue; }
        keep.add(c.id);
        const cur = states.get(c.id);
        if (cur) { cur.connector = c; continue; }
        states.set(c.id, { connector: c, want: false, status: "off", restarts: 0, gen: 0 });
      }
      for (const [id, st] of [...states]) if (!keep.has(id)) { st.want = false; void stopOne(st); states.delete(id); }
      changed();
    },
    async apply(settings) {
      const jobs: Promise<void>[] = [];
      for (const [id, st] of states) {
        const want = settings.enabled && (settings.integrations as unknown as Record<string, { enabled?: boolean } | undefined>)[id]?.enabled === true;
        st.want = want;
        if (want && st.status === "off") jobs.push(startOne(st));
        else if (!want && st.status !== "off") jobs.push(stopOne(st));
      }
      await Promise.all(jobs);
      changed();
    },
    async retry(id) {
      const st = states.get(id);
      if (!st || !st.want || st.status !== "stopped") return;
      st.restarts = 0; st.reason = undefined; st.status = "off";
      await startOne(st);
    },
    async stopAll() {
      await Promise.all([...states.values()].map((st) => { st.want = false; return stopOne(st); }));
    },
    views() {
      return LA_CONNECTOR_IDS.map((id): LaConnectorView => {
        const st = states.get(id);
        if (!st) return { id, enabled: false, status: "off", restarts: 0 };
        return { id, enabled: st.want, status: st.status, restarts: st.restarts, ...(st.reason !== undefined ? { reason: st.reason } : {}) };
      });
    },
    findWebhook(provider) {
      for (const st of states.values()) {
        const w = st.connector.webhooks;
        if (st.status === "running" && w && Object.prototype.hasOwnProperty.call(w, provider) && typeof w[provider] === "function") {
          return { connector: st.connector.id, handler: w[provider] as LaWebhookHandler };
        }
      }
      return undefined;
    },
    onChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
}
