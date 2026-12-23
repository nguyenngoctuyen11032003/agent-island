import type { IpcMainInvokeEvent } from "electron";
import type { ClipItem } from "../../core/m8-types";
import type { FeatureContext } from "../ipc-registry";
import { getClipService, type ClipboardModule } from "../modules/clipboard";
import type { ClipStatusEx, SendPaste } from "../clip/types";

/**
 * Feature "clip" (M8, Prompt 12.4): lịch sử clipboard. TIỀN TỐ IPC `clip:`, nhóm kênh CLIP_CHANNELS trong core/m8-types.ts.
 *   list → ClipItem[] · search(q) → ClipItem[] · copy(id) → {ok} · pastePlain(id) → {ok, pasted, message} · pin(id, on) → {ok}
 *   remove(id) → {ok} · clear → {ok} · status → ClipStatusEx (ClipStatus + persistWanted, watching)
 * Sự kiện main → mọi cửa sổ: `clip:changed` { count, pinned, enabled, lastSkip? } (KHÔNG kèm nội dung; renderer gọi lại clip:list).
 * Nội dung clipboard chỉ trả cho cửa sổ island/Cài đặt (trustedSender). Chỉ ĐỌC ctx (như features/input.ts); không ghi nội dung ra log.
 *
 * LƯU Ý: kênh `clip:copy` và `clip:clear` cũ đăng ký trong app/ipc-core.ts (dòng h("clip:copy"…), h("clip:clear"…)); người tích hợp phải
 * GỠ hai dòng đó (ipcMain không cho đăng ký hai lần). Hợp đồng cũ giữ nguyên: invoke("clip:copy", id), invoke("clip:clear").
 */
export interface ClipFeatureDeps {
  service?: () => ClipboardModule | undefined;
  sendPaste?: SendPaste;
  trustedSender?: (e: IpcMainInvokeEvent) => boolean | Promise<boolean>;
}

let pasteSender: SendPaste | undefined;
/** Người tích hợp cắm hàm gửi Ctrl+V (vào ứng dụng đang ở tiền cảnh). Không cắm → `pastePlain` chỉ ghi vào clipboard. */
export function setClipPasteSender(fn: SendPaste | undefined): void { pasteSender = fn; }

const MAX_QUERY = 200;
const isId = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v > 0 && v <= 0x7fffffff;

async function defaultTrusted(e: IpcMainInvokeEvent): Promise<boolean> {
  const id = (e as { sender?: { id?: number } } | null)?.sender?.id;
  if (typeof id !== "number") return false;
  const { ctx } = await import("../app/context");
  return [ctx.island, ctx.settingsWin].some((w) => !!w && !w.isDestroyed() && w.webContents.id === id);
}

export function register(f: FeatureContext, deps: ClipFeatureDeps = {}): void {
  const svc = deps.service ?? getClipService;
  const trusted = deps.trustedSender ?? defaultTrusted;
  let subscribed: ClipboardModule | undefined;

  const ensure = (): ClipboardModule | undefined => {
    const s = svc();
    if (s && s !== subscribed) {
      subscribed = s;
      s.onChange(() => {
        const st = s.status();
        f.broadcast("clip:changed", { enabled: st.enabled, count: st.count, pinned: st.pinned, ...(st.lastSkip ? { lastSkip: st.lastSkip } : {}) });
      });
    }
    return s;
  };
  ensure();

  /** Bọc kênh: kiểm người gọi tin cậy, rồi chạy với dịch vụ (nếu có). */
  const guarded = <T>(name: string, fallback: T, fn: (s: ClipboardModule, args: unknown[]) => T | Promise<T>) =>
    f.handle(`clip:${name}`, async (e, ...args) => {
      if (!(await trusted(e))) throw new Error("không được phép");
      const s = ensure();
      if (!s) return fallback;
      return fn(s, args);
    });

  const offStatus: ClipStatusEx = { enabled: false, count: 0, pinned: 0, persisted: false, encrypted: false, persistWanted: false, watching: false };
  guarded<ClipItem[]>("list", [], (s) => s.list());
  guarded<ClipItem[]>("search", [], (s, [q]) => {
    if (typeof q !== "string") throw new Error("q phải là chuỗi");
    return s.search(q.slice(0, MAX_QUERY));
  });
  guarded("copy", { ok: false }, async (s, [id]) => {
    if (!isId(id)) throw new Error("id không hợp lệ");
    return { ok: s.copy(id) && (await s.written()) };
  });
  guarded<{ ok: boolean; pasted: boolean; message: "pasted" | "copied" | "missing" }>("pastePlain", { ok: false, pasted: false, message: "missing" }, async (s, [id]) => {
    if (!isId(id)) throw new Error("id không hợp lệ");
    // Ghi chữ THUẦN (không HTML/định dạng) hoặc ảnh vào clipboard, CHỜ ghi xong, rồi dán nếu đã có hàm gửi phím.
    if (!s.copy(id) || !(await s.written())) return { ok: false, pasted: false, message: "missing" };
    const send = deps.sendPaste ?? pasteSender;
    if (!send) return { ok: true, pasted: false, message: "copied" };
    try { const sent = await send(); return { ok: true, pasted: sent === true, message: sent === true ? "pasted" : "copied" }; }
    catch { return { ok: true, pasted: false, message: "copied" }; }
  });
  guarded("pin", { ok: false }, (s, [id, on]) => {
    if (!isId(id)) throw new Error("id không hợp lệ");
    if (typeof on !== "boolean") throw new Error("on phải là boolean");
    return { ok: s.pin(id, on) };
  });
  guarded("remove", { ok: false }, (s, [id]) => {
    if (!isId(id)) throw new Error("id không hợp lệ");
    return { ok: s.remove(id) };
  });
  guarded("clear", { ok: true }, (s) => { s.clear(); return { ok: true }; });
  guarded<ClipStatusEx>("status", offStatus, (s) => s.status());

  // Cài đặt `clip` đổi (bật/tắt, giới hạn, lưu đĩa): dịch vụ đọc lại và bật/tắt bộ theo dõi.
  f.onSettings((next, prev) => {
    if (JSON.stringify(next.features?.clip) !== JSON.stringify(prev.features?.clip)) svc()?.refresh();
  });
}
