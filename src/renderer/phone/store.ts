/**
 * Kho trạng thái của mục Điện thoại (không phụ thuộc React: test bằng PairApi giả). Một hành động chạy MỘT lúc (`busy`) để không bấm đúp.
 * Không giữ khóa/bí mật: chỉ mã ghép (hết hạn 2 phút) và dấu vân tay do lõi trả về.
 */
import type { NetIface, PairStatus, PairingLogEntry, PhoneDevice } from "../../core/m7-types";
import type { PairApi } from "./client";
import { normalizePublicNetwork, validateDeviceName, validCode, type NameError } from "./model";

export type ErrorCode = "start" | "cancel" | "rename" | "revoke" | "revokeAll" | "revokeSave" | "iface" | "logClear" | "settings" | "refresh";
export type NoticeKind = "paired" | "renamed" | "revoked" | "revokedAll" | "cancelled" | "logCleared";
export interface Notice { seq: number; kind: NoticeKind; name?: string }
export interface PhoneUiState {
  load: "loading" | "ready" | "error";
  status: PairStatus | null;
  devices: PhoneDevice[];
  devicesError: boolean;
  ifaces: NetIface[];
  ifacesError: boolean;
  log: PairingLogEntry[];
  logLoad: "idle" | "loading" | "ready" | "error";
  busy: string | null;
  error: ErrorCode | null;
  notice: Notice | null;
}
export const INITIAL_STATE: PhoneUiState = { load: "loading", status: null, devices: [], devicesError: false, ifaces: [], ifacesError: false, log: [], logLoad: "idle", busy: null, error: null, notice: null };

export interface PhoneStore {
  get(): PhoneUiState;
  subscribe(fn: () => void): () => void;
  refresh(): Promise<void>;
  start(): Promise<void>;
  cancel(): Promise<void>;
  rename(id: string, raw: string): Promise<{ ok: true } | { ok: false; reason: NameError | "failed" }>;
  revoke(id: string): Promise<void>;
  revokeAll(): Promise<void>;
  setIface(value: string): Promise<boolean>;
  loadLog(): Promise<void>;
  clearLog(): Promise<void>;
  dismissError(): void;
  /** Ghi một lỗi từ ngoài (ví dụ lưu cài đặt thất bại ở trang cha). */
  fail(code: ErrorCode): void;
}

const hasTls = (x: unknown): x is PairStatus => !!x && typeof x === "object" && typeof (x as PairStatus).tlsOk === "boolean";
const asArray = <T,>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

export function createPhoneStore(api: PairApi): PhoneStore {
  let st: PhoneUiState = INITIAL_STATE;
  let seq = 0;
  const subs = new Set<() => void>();
  const set = (p: Partial<PhoneUiState>) => { st = { ...st, ...p }; subs.forEach((f) => f()); };
  const notify = (kind: NoticeKind, name?: string): Notice => ({ seq: ++seq, kind, name });
  /** Trạng thái mới; mã không hợp lệ bị bỏ (không bao giờ hiện chuỗi lạ như một mã). */
  const clean = (s: PairStatus): PairStatus => (validCode(s.code) ? s : { ...s, code: undefined, codeExpiresAt: undefined });

  async function refresh(): Promise<void> {
    const [s, d, i, n] = await Promise.allSettled([api.status(), api.devices(), api.interfaces(), api.network()]);
    if (s.status === "rejected" || !hasTls(s.value)) {
      if (st.status === null) set({ load: "error" }); else set({ error: st.error ?? "refresh" });
      return;
    }
    let status = clean(s.value);
    if (status.publicNetwork === undefined && n.status === "fulfilled") {
      const pub = normalizePublicNetwork(n.value);
      if (pub !== undefined) status = { ...status, publicNetwork: pub };
    }
    const prevDevices = st.devices;
    const devices = d.status === "fulfilled" ? asArray<PhoneDevice>(d.value) : prevDevices;
    let notice = st.notice;
    // Đang có mã mà mã biến mất và có thiết bị MỚI → ghép thành công.
    if (st.status?.code && !status.code && d.status === "fulfilled") {
      const known = new Set(prevDevices.map((x) => x.id));
      const fresh = devices.find((x) => !known.has(x.id) && !x.revoked);
      if (fresh) notice = notify("paired", fresh.name);
    }
    set({
      load: "ready", status, devices, devicesError: d.status === "rejected",
      ifaces: i.status === "fulfilled" ? asArray<NetIface>(i.value) : st.ifaces, ifacesError: i.status === "rejected",
      notice, error: st.error === "refresh" ? null : st.error,
    });
  }

  /** Chạy một hành động có khóa `busy`; lỗi → `error` mã tương ứng. */
  async function act(key: string, code: ErrorCode, fn: () => Promise<boolean | void>, onOk?: () => Notice | null): Promise<boolean> {
    if (st.busy) return false;
    set({ busy: key, error: null });
    try {
      const ok = await fn();
      if (ok === false) { set({ busy: null, error: code }); await refresh(); return false; }
      const notice = onOk?.() ?? st.notice;
      set({ busy: null, notice });
      await refresh();
      return true;
    } catch {
      set({ busy: null, error: code });
      return false;
    }
  }

  /** Thu hồi đã có hiệu lực trong bộ nhớ nhưng lõi chưa ghi được ra đĩa: báo để người dùng biết thiết bị có thể sống lại sau khi khởi động lại (A6-08). */
  const flagUnsaved = () => { if (st.status?.devicesPersisted === false) set({ error: "revokeSave" }); };

  return {
    get: () => st,
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn); }; },
    refresh,
    start: async () => {
      await act("start", "start", async () => {
        const r = await api.start();
        if (hasTls(r)) { set({ status: clean(r) }); return true; }
        return (r as { ok?: boolean })?.ok !== false;
      });
    },
    cancel: async () => { await act("cancel", "cancel", async () => { await api.cancel(); }, () => notify("cancelled")); },
    rename: async (id, raw) => {
      const v = validateDeviceName(raw, st.devices, id);
      if (!v.ok) return v;
      const cur = st.devices.find((d) => d.id === id);
      if (cur && cur.name === v.name) return { ok: true };
      const ok = await act(`rename:${id}`, "rename", async () => (await api.rename(id, v.name)) !== false, () => notify("renamed", v.name));
      return ok ? { ok: true } : { ok: false, reason: "failed" };
    },
    revoke: async (id) => {
      const name = st.devices.find((d) => d.id === id)?.name;
      const ok = await act(`revoke:${id}`, "revoke", async () => (await api.revoke(id)) !== false, () => notify("revoked", name));
      if (ok) flagUnsaved();
    },
    revokeAll: async () => {
      const ok = await act("revokeAll", "revokeAll", async () => { await api.revokeAll(); }, () => notify("revokedAll"));
      if (ok) flagUnsaved();
    },
    setIface: async (value) => act("iface", "iface", async () => (await api.setIface(value)) !== false),
    loadLog: async () => {
      set({ logLoad: "loading" });
      try { set({ log: asArray<PairingLogEntry>(await api.log(200)), logLoad: "ready" }); } catch { set({ logLoad: "error" }); }
    },
    clearLog: async () => {
      const ok = await act("logClear", "logClear", async () => { await api.logClear(); }, () => notify("logCleared"));
      if (ok) await (async () => { try { set({ log: asArray<PairingLogEntry>(await api.log(200)), logLoad: "ready" }); } catch { set({ logLoad: "error" }); } })();
    },
    dismissError: () => set({ error: null }),
    fail: (code) => set({ error: code }),
  };
}
