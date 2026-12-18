/** Khởi tạo khóa dữ liệu thật (DPAPI qua safeStorage Async). Gọi MỘT lần ở đầu `boot()`, TRƯỚC khi nạp `sessions.json`/`conversations.json`. */
import { join } from "node:path";
import { DATA_DIR } from "../paths";
import { bindDataVault } from "./data-codec";
import { seal } from "./electron-seal";
import { Vault, type VaultState } from "./vault";

export async function initDataVault(log: (m: string) => void = () => {}): Promise<VaultState> {
  const v = new Vault({ seal, keyFile: join(DATA_DIR, "vault.key"), log: (m) => log(`[vault] ${m}`) });
  const st = await v.init();
  bindDataVault(v);
  return st;
}
