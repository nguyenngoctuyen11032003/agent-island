/** Khởi tạo khóa dữ liệu thật (DPAPI qua safeStorage Async). Gọi MỘT lần ở đầu `boot()`, TRƯỚC khi nạp `sessions.json`/`conversations.json`. */
import { basename, join } from "node:path";
import { DATA_DIR } from "../paths";
import { app } from "electron";
import { readFileSync } from "node:fs";
import { bindDataVault, dataVault } from "./data-codec";
import { createDpapi } from "./dpapi";
import { seal } from "./electron-seal";
import { localStateFiles } from "./os-key";
import { rescueSetAside, type RescueResult, type RescueStore } from "./rescue";
import { pruneUnreadable } from "./unreadable-cleanup";
import { hasQuitFlush, runQuitFlush } from "./quit";
import { createSyncBox } from "./sync-box";
import { ENC_PREFIX, Vault, type VaultState } from "./vault";

/** Hộp mã hóa đồng bộ cho lịch sử clipboard (xem sync-box.ts). */
export const syncBox = createSyncBox({ seal, vault: dataVault });

/** Giải mã trước các blob safeStorage CŨ trong clip.bin (lưu bằng bản đồng bộ) để `syncBox.decrypt` đọc được đồng bộ. */
async function primeLegacy(): Promise<void> {
  const blobs: string[] = [];
  try {
    const b = readFileSync(join(DATA_DIR, "clip.bin"));
    if (b.length > 0 && b.subarray(0, ENC_PREFIX.length).toString("utf8") !== ENC_PREFIX) blobs.push(b.toString("base64"));
  } catch { /* chưa có */ }
  if (blobs.length) await syncBox.prime(blobs);
}

const dpapi = process.platform === "win32" ? createDpapi() : undefined;
const localStates = (): string[] => localStateFiles({
  dataDir: DATA_DIR, packagesDir: process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Packages") : undefined, appName: basename(app.getPath("userData")),
});

/**
 * Gọi MỘT lần sau khi các kho đã nạp, chạy nền (không chặn island): (1) bọc thêm khóa dữ liệu bằng DPAPI để hồ sơ userData khác/mới vẫn mở được,
 * (2) gộp lại dữ liệu từng bị gạt sang `.unreadable-*` nếu khóa của nó nay mở được. Không ném.
 */
export async function keepDataReachable(stores: readonly RescueStore[], log: (m: string) => void = () => {}): Promise<RescueResult> {
  const v = dataVault();
  if (!v?.active()) return { recovered: 0, items: 0, pending: 0 };
  if (dpapi && !(await v.ensureEscrow())) log("[vault] chưa tạo được bản bọc DPAPI cho khóa dữ liệu, sẽ thử lại lần mở sau");
  return rescueSetAside({ dir: DATA_DIR, seal, vault: v, dpapi, localStates, stores, log: (m) => log(`[vault] ${m}`) });
}

let quitBound = false;
/** will-quit: còn việc ghi bất đồng bộ (token lịch…) thì chờ tối đa ~1,5 giây rồi thoát hẳn. Các before-quit/will-quit khác đã chạy trước, không chạy lại. */
function bindQuitFlush(): void {
  if (quitBound) return;
  quitBound = true;
  let done = false;
  app.on("will-quit", (e) => {
    if (done || !hasQuitFlush()) return;
    done = true;
    e.preventDefault();
    void runQuitFlush().finally(() => app.exit(0));
  });
}

export async function initDataVault(log: (m: string) => void = () => {}): Promise<VaultState> {
  const v = new Vault({ seal, keyFile: join(DATA_DIR, "vault.key"), log: (m) => log(`[vault] ${m}`), dpapi, localStates });
  const st = await v.init();
  // Khóa Windows đổi (userData tạo lại) để lại các `.unreadable-<ts>`: giữ vài bản mới nhất, dọn bản cũ để không phình mãi. Chỉ khi khóa đã sẵn sàng.
  if (st === "ready") { try { const r = pruneUnreadable(DATA_DIR); if (r.removed.length) log(`[vault] đã dọn ${r.removed.length} tệp .unreadable cũ`); } catch { /* không chặn khởi động */ } }
  bindDataVault(v);
  bindQuitFlush();
  try { await primeLegacy(); } catch { /* không chặn khởi động */ }
  return st;
}
