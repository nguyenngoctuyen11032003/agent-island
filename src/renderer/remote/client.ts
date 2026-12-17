// Client IPC của vùng M6-remote: window.island.remote.invoke("list"|"create"|"revoke"|"script"|"status", …).
// Dùng helper kiểu cục bộ (namespace "remote" do người tích hợp đăng ký; chưa có trong IslandNsName của global.d.ts).
// Thiếu cầu → mọi lời gọi reject; giao diện hiện lỗi thay vì vỡ.
import type { RemoteEnv, RemoteKind } from "../../core/agent-types";
import type { CreateResult, RemoteStatus } from "../../core/remote-env";

export interface RemoteClient {
  status(): Promise<RemoteStatus>;
  list(): Promise<RemoteEnv[]>;
  create(args: { kind: RemoteKind; label: string }): Promise<CreateResult>;
  revoke(id: string): Promise<boolean>;
}

interface Bridge { invoke(name: string, ...args: unknown[]): Promise<unknown> }

function bridge(): Bridge | undefined {
  return (globalThis as unknown as { window?: { island?: { remote?: Bridge } } }).window?.island?.remote;
}

const call = <T,>(name: string, ...args: unknown[]): Promise<T> => {
  const b = bridge();
  return b ? (b.invoke(name, ...args) as Promise<T>) : Promise.reject(new Error("remote bridge missing"));
};

/** Client thật (qua cầu preload). */
export const remoteClient: RemoteClient = {
  status: () => call("status"),
  list: () => call("list"),
  create: (a) => call("create", a),
  revoke: (id) => call("revoke", id),
};
