// Cầu IPC cho bí mật connector: window.island.la.invoke("setSecret" | "hasSecret" | "clearSecret"). KHÔNG bao giờ đọc lại giá trị bí mật.
export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;
export type SecretConnector = "jira" | "linear";

export interface SecretApi {
  has(): Promise<boolean>;
  set(value: string): Promise<void>;
  clear(): Promise<void>;
}

function bridge(): Invoke | null {
  const b = (globalThis as unknown as { window?: { island?: { la?: { invoke?: Invoke } } } }).window?.island?.la;
  return b && typeof b.invoke === "function" ? b.invoke.bind(b) : null;
}

/** Tên bí mật: luôn "token". `invoke` có thể tiêm để test; mặc định dùng cầu thật, thiếu cầu thì mọi lời gọi reject. */
export function createSecretApi(connector: SecretConnector, invoke?: Invoke): SecretApi {
  const call = (name: string, extra: Record<string, unknown> = {}): Promise<unknown> => {
    const inv = invoke ?? bridge();
    return inv ? inv(name, { connector, name: "token", ...extra }) : Promise.reject(new Error("no_bridge"));
  };
  return {
    has: async () => (await call("hasSecret")) === true,
    set: async (value) => { await call("setSecret", { value }); },
    clear: async () => { await call("clearSecret"); },
  };
}
