// Cầu IPC bí mật của connector (kênh la:setSecret / la:hasSecret / la:clearSecret). Giá trị chỉ đi MỘT chiều (renderer → main); không có kênh đọc lại.
export type SecretConnector = "obs" | "ha";
export interface SecretApi {
  has(): Promise<boolean>;
  set(value: string): Promise<void>;
  clear(): Promise<void>;
}
type Bridge = { invoke?: (name: string, ...args: unknown[]) => Promise<unknown> };

function bridge(): Bridge | null {
  const b = (globalThis as unknown as { window?: { island?: { la?: Bridge } } }).window?.island?.la;
  return b && typeof b.invoke === "function" ? b : null;
}

/** `name`: "password" (OBS) hoặc "token" (Home Assistant). Thiếu cầu → mọi lời gọi reject. */
export function createSecretApi(connector: SecretConnector, name: "password" | "token"): SecretApi {
  const call = (channel: string, extra: Record<string, unknown> = {}): Promise<unknown> => {
    const b = bridge();
    return b?.invoke ? b.invoke(channel, { connector, name, ...extra }) : Promise.reject(new Error("no bridge"));
  };
  return {
    has: async () => (await call("hasSecret")) === true,
    set: async (value) => { await call("setSecret", { value }); },
    clear: async () => { await call("clearSecret"); },
  };
}
