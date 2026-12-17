// Client IPC của vùng M6-adapters: window.island.adapters.invoke("status"|"install"|"uninstall"|"refresh", …).
// Namespace "adapters" do người tích hợp đăng ký trong preload; thiếu cầu → mọi lời gọi reject, giao diện hiện trạng thái lỗi thay vì vỡ.
import type { AdapterActionResult, AdapterStatusEx } from "../../adapters/adapter-ui-types";
import type { AgentId } from "../../core/agent-types";

export type { AdapterActionResult, AdapterStatusEx };

interface Bridge { invoke<T = unknown>(name: string, ...args: unknown[]): Promise<T> }

function bridge(): Bridge | undefined {
  return (globalThis as unknown as { window?: { island?: { adapters?: Bridge } } }).window?.island?.adapters;
}

function call<T>(name: string, ...args: unknown[]): Promise<T> {
  const b = bridge();
  return b ? b.invoke<T>(name, ...args) : Promise.reject(new Error("adapters bridge missing"));
}

/** Chữ ký khớp ADAPTERS_CHANNELS = ["status", "install", "uninstall", "refresh"]. */
export interface AdaptersApi {
  status(): Promise<AdapterStatusEx[]>;
  install(id: AgentId): Promise<AdapterActionResult>;
  uninstall(id: AgentId): Promise<AdapterActionResult>;
  refresh(): Promise<AdapterStatusEx[]>;
}

export const adaptersApi: AdaptersApi = {
  status: () => call("status"),
  install: (id) => call("install", id),
  uninstall: (id) => call("uninstall", id),
  refresh: () => call("refresh"),
};
