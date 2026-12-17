// Client IPC của mục Điện thoại: window.island.pair.invoke("status"|"start"|…) (namespace `pair` do người tích hợp đăng ký trong preload NAMESPACES).
// Lớp mỏng, có thể giả trong test. Thiếu cầu → mọi lời gọi reject (giao diện hiện lỗi thay vì vỡ).
import type { NetIface, PairStatus, PairingLogEntry, PairingSettings, PhoneDevice } from "../../core/m7-types";

export interface PairApi {
  status(): Promise<PairStatus>;
  /** Tạo mã ghép mới (hủy mã cũ). Trả trạng thái mới; chấp nhận cả `{ ok:false, … }` khi lõi từ chối (đang bị khóa…). */
  start(): Promise<PairStatus | { ok: false; reason?: string }>;
  cancel(): Promise<unknown>;
  devices(): Promise<PhoneDevice[]>;
  rename(id: string, name: string): Promise<boolean>;
  revoke(id: string): Promise<boolean>;
  revokeAll(): Promise<unknown>;
  interfaces(): Promise<NetIface[]>;
  setIface(iface: string): Promise<unknown>;
  /** Hồ sơ mạng hiện tại: boolean hoặc `{ publicNetwork }` (xem normalizePublicNetwork). */
  network(): Promise<unknown>;
  log(limit?: number): Promise<PairingLogEntry[]>;
  logClear(): Promise<unknown>;
  /** Lưu cài đặt `pairing` (enabled/allowDanger/logKeepDays) khi trang cha không tự lưu. */
  saveSettings(patch: Partial<PairingSettings>): Promise<unknown>;
}

interface Bridge { invoke(name: string, ...args: unknown[]): Promise<unknown> }
type W = { window?: { island?: { pair?: Bridge; invoke?: (ch: string, ...a: unknown[]) => Promise<unknown> } } };
const island = () => (globalThis as unknown as W).window?.island;

const call = <T,>(name: string, ...args: unknown[]): Promise<T> => {
  const b = island()?.pair;
  return b ? (b.invoke(name, ...args) as Promise<T>) : Promise.reject(new Error("pair bridge missing"));
};

/** Client thật (qua cầu preload). */
export const pairApi: PairApi = {
  status: () => call("status"),
  start: () => call("start"),
  cancel: () => call("cancel"),
  devices: () => call("devices"),
  rename: (id, name) => call("rename", id, name),
  revoke: (id) => call("revoke", id),
  revokeAll: () => call("revokeAll"),
  interfaces: () => call("interfaces"),
  setIface: (iface) => call("setIface", iface),
  network: () => call("network"),
  log: (limit = 200) => call("log", limit),
  logClear: () => call("logClear"),
  saveSettings: (patch) => {
    const inv = island()?.invoke;
    return inv ? inv("settings:set", { features: { pairing: patch } }) : Promise.reject(new Error("settings bridge missing"));
  },
};
