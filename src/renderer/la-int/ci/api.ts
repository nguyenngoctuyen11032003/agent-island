// Cầu IPC cho bí mật connector (kênh la:setSecret / la:hasSecret / la:clearSecret). Giá trị bí mật chỉ đi MỘT chiều (renderer → main), không bao giờ đọc lại.
export type Invoke = (name: string, ...args: unknown[]) => Promise<unknown>;

export interface LaSecretApi {
  has(connector: string, name: string): Promise<boolean>;
  set(connector: string, name: string, value: string): Promise<void>;
  clear(connector: string, name: string): Promise<void>;
}

/** Tên bí mật cho phép của connector ci (khớp khóa kho "la.ci.<tên>" ở main). */
export const CI_SECRET_NAMES = { github: "github.secret", gitlab: "gitlab.token" } as const;
export const SECRET_MAX = 200;

export function createLaSecretApi(invoke?: Invoke): LaSecretApi {
  const call: Invoke = invoke ?? ((name, ...args) => {
    const b = (globalThis as unknown as { window?: { island?: { la?: { invoke?: Invoke } } } }).window?.island?.la;
    return b && typeof b.invoke === "function" ? b.invoke(name, ...args) : Promise.reject(new Error("Không có cầu IPC la"));
  });
  return {
    has: async (connector, name) => (await call("hasSecret", { connector, name })) === true,
    set: async (connector, name, value) => { await call("setSecret", { connector, name, value }); },
    clear: async (connector, name) => { await call("clearSecret", { connector, name }); },
  };
}

export type SecretOutcome = "saved" | "empty" | "error";
/** Lưu bí mật: cắt khoảng trắng đầu/cuối (dán thừa dòng mới), từ chối rỗng/quá dài. KHÔNG trả lại giá trị. */
export async function saveSecret(api: LaSecretApi, connector: string, name: string, raw: string): Promise<SecretOutcome> {
  const value = raw.trim();
  if (value === "" || value.length > SECRET_MAX) return "empty";
  try { await api.set(connector, name, value); return "saved"; } catch { return "error"; }
}
export async function removeSecret(api: LaSecretApi, connector: string, name: string): Promise<"cleared" | "error"> {
  try { await api.clear(connector, name); return "cleared"; } catch { return "error"; }
}
