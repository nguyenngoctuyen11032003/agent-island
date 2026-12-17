// Trạng thái giao diện môi trường từ xa, thuần (không React): test bằng client giả. Token/kịch bản chỉ nằm trong RAM của `created`
// cho tới khi người dùng đóng; không ghi localStorage, không log.
import type { RemoteEnv, RemoteKind } from "../../core/agent-types";
import type { CreateResult, RemoteStatus } from "../../core/remote-env";
import type { RemoteClient } from "./client";

export type CreatedSecret = Extract<CreateResult, { ok: true }>;
export interface RemoteUiState {
  load: "loading" | "ready" | "error";
  status: RemoteStatus | null;
  envs: RemoteEnv[];
  busy: boolean;
  /** Mã lỗi của lần tạo gần nhất ("limit" | "kind" | "wsl-unsupported" | "internal"). */
  createError: string | null;
  /** Bí mật vừa tạo: hiện MỘT lần. */
  created: CreatedSecret | null;
}

export interface RemoteStore {
  get(): RemoteUiState;
  subscribe(cb: () => void): () => void;
  refresh(): Promise<void>;
  create(kind: RemoteKind, label: string): Promise<boolean>;
  revoke(id: string): Promise<boolean>;
  /** Người dùng đã lưu: xóa token/kịch bản khỏi RAM. */
  dismissCreated(): void;
}

export const initialState: RemoteUiState = { load: "loading", status: null, envs: [], busy: false, createError: null, created: null };

export function createRemoteStore(client: RemoteClient): RemoteStore {
  let state: RemoteUiState = initialState;
  const subs = new Set<() => void>();
  const set = (p: Partial<RemoteUiState>) => { state = { ...state, ...p }; for (const s of [...subs]) s(); };
  let seq = 0;

  async function refresh() {
    const my = ++seq;
    try {
      const [status, envs] = await Promise.all([client.status(), client.list()]);
      if (my !== seq) return;
      set({ load: "ready", status, envs: Array.isArray(envs) ? envs : [] });
    } catch {
      if (my === seq) set({ load: state.status ? "ready" : "error" });
    }
  }

  return {
    get: () => state,
    subscribe(cb) { subs.add(cb); return () => { subs.delete(cb); }; },
    refresh,
    async create(kind, label) {
      if (state.busy) return false;
      set({ busy: true, createError: null });
      try {
        const r = await client.create({ kind, label });
        if (r && r.ok) { set({ busy: false, created: r }); await refresh(); return true; }
        set({ busy: false, createError: r && !r.ok ? r.error : "internal" });
      } catch {
        set({ busy: false, createError: "internal" });
      }
      return false;
    },
    async revoke(id) {
      try {
        const ok = await client.revoke(id);
        await refresh();
        return !!ok;
      } catch { return false; }
    },
    dismissCreated() { set({ created: null }); },
  };
}

/** "Thấy vừa xong / N phút / N giờ / N ngày trước" → khóa i18n + số. */
export function lastSeenKey(at: number | undefined, now: number): { key: "neverSeen" | "seenJust" | "seenMin" | "seenHour" | "seenDay"; n?: number } {
  if (at === undefined || !Number.isFinite(at)) return { key: "neverSeen" };
  const m = Math.floor(Math.max(0, now - at) / 60_000);
  if (m < 1) return { key: "seenJust" };
  if (m < 60) return { key: "seenMin", n: m };
  const h = Math.floor(m / 60);
  if (h < 24) return { key: "seenHour", n: h };
  return { key: "seenDay", n: Math.floor(h / 24) };
}
