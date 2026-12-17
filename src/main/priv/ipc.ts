/**
 * Kênh `priv:*` (PRIV_CHANNELS trong core/m10-types.ts). Không import electron: hộp thoại, cài đặt, đồng hồ… đều truyền vào (`PrivDeps`),
 * nên thử được trong thư mục tạm. Mọi kênh chỉ chạy khi người dùng thao tác (không timer, không poll). Tham số luôn `unknown`, kiểm chặt.
 * Nhật ký KHÔNG ghi đường dẫn đầy đủ của người dùng, chỉ số lượng.
 */
import type { IpcMainInvokeEvent } from "electron";
import type { PrivChannel, PrivExportResult, PrivWipeResult } from "../../core/m10-types";
import { PRIV_CHANNELS } from "../../core/m10-types";
import { describeConnections, type ConnRuntime, type ConnSettingsSnapshot, type NetConnectionViewX } from "../../core/priv-connections";
import type { ExternalSnapshot, PrivDataItemX } from "../../core/priv-data";
import { exportData } from "./export";
import { dataInventory, type PrivEnv } from "./inventory";
import { wipeData, wipePreview, type WipeSecretStore } from "./wipe";

export interface PrivDeps {
  env: PrivEnv;
  now(): number;
  appVersion(): string;
  /** Cài đặt đã gộp (Settings của main). */
  settings(): ConnSettingsSnapshot & ExternalSnapshot;
  /** Cài đặt ĐÃ LỌC theo danh sách cho phép để đưa vào bản xuất (core/settings-export exportConfig). */
  settingsExport(): unknown;
  /** Tên máy chủ iCal/CalDAV, tài khoản lịch đã đăng nhập. Không bao giờ ném lỗi. */
  runtime(): ConnRuntime;
  /** Mở hộp thoại chọn thư mục (do người tích hợp nối dialog.showOpenDialog). null = người dùng hủy. */
  chooseDir(): Promise<string | null>;
  secretStore?: WipeSecretStore;
  /** Gọi sau khi xóa xong (khởi động lại app). Không có thì chỉ trả `restart: true`. */
  afterWipe?(): void;
  log(msg: string): void;
}

export interface PrivHost {
  handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown): void;
}

const DIR_MAX = 1000;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** `exportData` nhận: không có gì, hoặc `{ dir?: string }`. Trả null nếu sai dạng. `dir` rỗng = để hộp thoại hỏi. */
export function parseExportArg(arg: unknown): { dir?: string } | null {
  if (arg === undefined || arg === null) return {};
  if (!isObj(arg)) return null;
  const d = arg.dir;
  if (d === undefined || d === null || d === "") return {};
  if (typeof d !== "string" || d.length > DIR_MAX || d.includes("\u0000")) return null;
  return { dir: d };
}
/** `wipe` chỉ chạy khi đúng `{ confirm: true }` (boolean true, không phải chuỗi/số). */
export function parseWipeArg(arg: unknown): { confirm: true } | null {
  return isObj(arg) && arg.confirm === true ? { confirm: true } : null;
}

const fail = (error: string): PrivExportResult => ({ ok: false, error });

export function registerPrivChannels(h: PrivHost, d: PrivDeps): { channels: readonly PrivChannel[] } {
  let busy = false;
  const guard = async <T>(onBusy: T, fn: () => Promise<T> | T): Promise<T> => {
    if (busy) return onBusy;
    busy = true;
    try { return await fn(); } finally { busy = false; }
  };

  h.handle("priv:connections", (): NetConnectionViewX[] => {
    let rt: ConnRuntime = {};
    try { rt = d.runtime(); } catch { /* lịch chưa sẵn sàng: bỏ qua, danh sách vẫn đúng phần cố định */ }
    return describeConnections(d.settings(), rt);
  });

  h.handle("priv:dataInventory", (): PrivDataItemX[] => dataInventory(d.env));

  h.handle("priv:exportData", (_e, arg: unknown): Promise<PrivExportResult> => guard(fail("busy"), async () => {
    const a = parseExportArg(arg);
    if (!a) return fail("bad-arg");
    let dir = a.dir;
    if (!dir) {
      const picked = await d.chooseDir();
      if (!picked) return fail("cancelled");
      dir = picked;
    }
    const r = exportData(d.env, dir, { now: d.now(), appVersion: d.appVersion(), settingsJson: d.settingsExport() });
    d.log(r.ok ? `xuất dữ liệu: ${r.files} tệp, ${r.bytes} byte` : `xuất dữ liệu lỗi: ${r.error}`);
    return r;
  }));

  h.handle("priv:wipePreview", (): PrivDataItemX[] => wipePreview(d.env, d.settings()));

  h.handle("priv:wipe", (_e, arg: unknown): Promise<PrivWipeResult> => guard<PrivWipeResult>({ ok: false, removed: 0, bytes: 0, restart: false, error: "busy" }, async () => {
    const a = parseWipeArg(arg);
    if (!a) return { ok: false, removed: 0, bytes: 0, restart: false, error: "confirm-required" };
    const r = await wipeData(d.env, { confirm: a.confirm, ...(d.secretStore ? { secretStore: d.secretStore } : {}) });
    d.log(r.ok ? `xóa dữ liệu: ${r.removed} mục, ${r.bytes} byte, giữ ${r.kept}` : `xóa dữ liệu không hoàn tất: ${r.error ?? "?"} (lỗi ${r.failed})`);
    if (r.restart) { try { d.afterWipe?.(); } catch { /* không chặn kết quả */ } }
    const { kept: _k, failed: _f, ...pub } = r;
    return pub;
  }));

  return { channels: PRIV_CHANNELS };
}
