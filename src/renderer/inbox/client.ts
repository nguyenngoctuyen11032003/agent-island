// Client IPC "inbox". Dùng cầu window.island.inbox trực tiếp (thay vì api("inbox") của ipc-ns.ts) vì "inbox" chưa có
// trong IslandNsName (global.d.ts, file chung). Khi người tích hợp thêm, có thể đổi sang api("inbox") mà không đổi chỗ gọi.
// Thiếu cầu (preload chưa có ns "inbox") → mọi lời gọi reject, giao diện hiện trạng thái lỗi thay vì vỡ.

type Methods = IslandApi["inbox"]["methods"];
type Events = IslandApi["inbox"]["events"];

function bridge(): IslandNsBridge | undefined {
  return (globalThis as unknown as { window?: { island?: { inbox?: IslandNsBridge } } }).window?.island?.inbox;
}

export const inbox: Methods = new Proxy({} as Methods, {
  get: (_t, name) => (typeof name === "string" && name !== "then"
    ? (...args: unknown[]) => { const b = bridge(); return b ? b.invoke(name, ...args) : Promise.reject(new Error("inbox bridge missing")); }
    : undefined),
});

export function onInboxChanged(cb: (d: Events["changed"]) => void): () => void {
  const b = bridge();
  return b ? b.on("changed", cb) : () => {};
}

// ---- Mã xác thực (M10, sec-redact) ----
// `src/renderer/types/inbox.d.ts` là file chung (không thuộc vùng sec-redact) nên chưa có `otp`/`copyCode`; khai báo kiểu cục bộ ở đây.
// Khi người tích hợp thêm hai phương thức vào inbox.d.ts thì có thể gộp vào `inbox`. Mã CHỈ đi qua `inbox:otp` (null khi đang ẩn).
import type { InboxOtpView } from "../../core/inbox-ipc";

export interface InboxOtpApi {
  otp(): Promise<InboxOtpView[]>;
  copyCode(id: string): Promise<boolean>;
}

export const inboxOtp: InboxOtpApi = {
  otp: () => { const b = bridge(); return b ? (b.invoke("otp") as Promise<InboxOtpView[]>) : Promise.reject(new Error("inbox bridge missing")); },
  copyCode: (id) => { const b = bridge(); return b ? (b.invoke("copyCode", id) as Promise<boolean>) : Promise.reject(new Error("inbox bridge missing")); },
};
